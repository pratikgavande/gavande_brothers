package customers

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"billing-app/controllers/response"
	"billing-app/middleware"
	"billing-app/models"
	"billing-app/services/bill_documents"
	customerservice "billing-app/services/customers"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var customerPaymentIdempotencyKeyPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type Controller struct {
	service *customerservice.Service
}

func NewController(db *gorm.DB) *Controller {
	return &Controller{service: customerservice.NewService(db)}
}

func (c *Controller) List(ctx *gin.Context) {
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	search := strings.TrimSpace(ctx.Query("search"))
	if len(search) > 250 {
		response.Failure(ctx, http.StatusBadRequest, "search must not exceed 250 characters")
		return
	}

	customers, total, err := c.service.List(page, limit, search)
	if err != nil {
		log.Printf("list customers failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve customers")
		return
	}
	response.Success(ctx, "Customers retrieved successfully", customers, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) Get(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	customer, err := c.service.Get(id)
	if err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			log.Printf("get customer failed: %v", err)
		}
		response.WriteDatabaseError(ctx, err, "could not retrieve customer")
		return
	}
	response.Success(ctx, "Customer retrieved successfully", customer, nil)
}

type createCustomerRequest struct {
	Name    *string `json:"name"`
	Mobile  *string `json:"mobile"`
	GSTNo   *string `json:"gst_no"`
	Email   *string `json:"email"`
	Address *string `json:"address"`
}

func (r createCustomerRequest) toModel() (models.Customer, bool) {
	if r.Name == nil || r.Mobile == nil || r.GSTNo == nil ||
		r.Email == nil || r.Address == nil ||
		strings.TrimSpace(*r.Name) == "" || strings.TrimSpace(*r.Mobile) == "" ||
		utf8.RuneCountInString(*r.Name) > 250 ||
		utf8.RuneCountInString(*r.Mobile) > 250 ||
		utf8.RuneCountInString(*r.GSTNo) > 250 ||
		utf8.RuneCountInString(*r.Email) > 250 {
		return models.Customer{}, false
	}
	return models.Customer{
		Name:    *r.Name,
		Mobile:  *r.Mobile,
		GSTNo:   *r.GSTNo,
		Email:   *r.Email,
		Address: *r.Address,
	}, true
}

func (c *Controller) Create(ctx *gin.Context) {
	var request createCustomerRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid customer request")
		return
	}
	customer, valid := request.toModel()
	if !valid {
		response.Failure(ctx, http.StatusBadRequest, "all customer fields are required, name and mobile must be non-empty, and varchar fields must not exceed 250 characters")
		return
	}

	if err := c.service.Create(&customer); err != nil {
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			response.Failure(ctx, http.StatusConflict, "customer conflicts with an existing unique value")
			return
		}
		log.Printf("create customer failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not create customer")
		return
	}
	response.Created(ctx, "Customer created successfully", customer)
}

func (c *Controller) Update(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}

	var fields map[string]json.RawMessage
	if err := ctx.ShouldBindJSON(&fields); err != nil || len(fields) == 0 {
		response.Failure(ctx, http.StatusBadRequest, "provide at least one customer field to update")
		return
	}
	updates, err := customerPatch(fields)
	if err != nil {
		response.Failure(ctx, http.StatusBadRequest, err.Error())
		return
	}

	customer, err := c.service.Update(id, updates)
	if err != nil {
		if errors.Is(err, customerservice.ErrCustomerNotFound) {
			response.Failure(ctx, http.StatusNotFound, "customer not found")
			return
		}
		log.Printf("update customer failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not update customer")
		return
	}
	response.Success(ctx, "Customer updated successfully", customer, nil)
}

func (c *Controller) FinancialSummary(ctx *gin.Context) {
	customerID, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	customer, summary, err := c.service.FinancialSummary(customerID)
	if err != nil {
		if errors.Is(err, customerservice.ErrCustomerNotFound) {
			response.Failure(ctx, http.StatusNotFound, "customer not found")
			return
		}
		log.Printf("get customer financial summary failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve customer financial summary")
		return
	}
	response.Success(ctx, "Customer financial summary retrieved successfully", gin.H{
		"customer": customer,
		"summary":  summary,
	}, nil)
}

func (c *Controller) ListPayments(ctx *gin.Context) {
	customerID, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	if _, err := c.service.Get(customerID); err != nil {
		response.WriteDatabaseError(ctx, err, "could not retrieve customer")
		return
	}
	var paymentID *uint64
	if raw := ctx.Query("payment_id"); raw != "" {
		value, err := strconv.ParseUint(raw, 10, 64)
		if err != nil || value == 0 {
			response.Failure(ctx, http.StatusBadRequest, "payment_id must be a positive 64-bit integer")
			return
		}
		paymentID = &value
	}
	payments, total, err := c.service.ListPayments(customerID, page, limit, paymentID)
	if err != nil {
		log.Printf("list customer payments failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve customer payments")
		return
	}
	response.Success(ctx, "Customer payments retrieved successfully", payments, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

type recordCustomerPaymentRequest struct {
	AmountReceived *models.Money `json:"amount_received"`
	TDSAmount      *models.Money `json:"tds_amount"`
	PaymentDate    *string       `json:"payment_date"`
	PaymentMethod  *string       `json:"payment_method"`
	Remarks        *string       `json:"remarks"`
}

func (c *Controller) RecordPayment(ctx *gin.Context) {
	customerID, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	key := ctx.GetHeader("Idempotency-Key")
	if !customerPaymentIdempotencyKeyPattern.MatchString(key) {
		response.Failure(ctx, http.StatusBadRequest, "a valid UUID Idempotency-Key header is required")
		return
	}
	var request recordCustomerPaymentRequest
	if err := ctx.ShouldBindJSON(&request); err != nil ||
		request.AmountReceived == nil || request.TDSAmount == nil || request.PaymentDate == nil {
		response.Failure(ctx, http.StatusBadRequest, "amount_received, tds_amount, and payment_date are required")
		return
	}
	paymentDate, err := time.Parse("2006-01-02", *request.PaymentDate)
	if err != nil {
		response.Failure(ctx, http.StatusBadRequest, "payment_date must use YYYY-MM-DD format")
		return
	}
	if dateOnly(paymentDate).After(dateOnly(time.Now().In(time.Local))) {
		response.Failure(ctx, http.StatusBadRequest, "payment_date cannot be in the future")
		return
	}
	if !models.HasValidCustomerPaymentAmounts(*request.AmountReceived, *request.TDSAmount) {
		response.Failure(ctx, http.StatusBadRequest, "amount_received or tds_amount must be greater than zero; both must be nonnegative (tds_amount may be zero)")
		return
	}
	method := ""
	if request.PaymentMethod != nil {
		method = strings.TrimSpace(*request.PaymentMethod)
	}
	if *request.AmountReceived > 0 && !customerservice.IsValidCustomerPaymentMethod(method) {
		response.Failure(ctx, http.StatusBadRequest, "a valid payment_method is required when amount_received is greater than zero")
		return
	}
	remarks := ""
	if request.Remarks != nil {
		remarks = *request.Remarks
	}
	if len(remarks) > 65535 || !utf8.ValidString(remarks) {
		response.Failure(ctx, http.StatusBadRequest, "remarks must fit the database text column")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	payment := models.CustomerPayment{
		AmountReceived: *request.AmountReceived,
		TDSAmount:      *request.TDSAmount,
		PaymentDate:    paymentDate,
		PaymentMethod:  method,
		Remarks:        remarks,
		CreatedBy:      &user.ID,
	}
	savedPayment, replayed, err := c.service.RecordPayment(customerID, payment, key)
	if err != nil {
		switch {
		case errors.Is(err, customerservice.ErrCustomerNotFound):
			response.Failure(ctx, http.StatusNotFound, "customer not found")
		case errors.Is(err, customerservice.ErrCustomerPaymentConflict):
			response.Failure(ctx, http.StatusConflict, err.Error())
		default:
			log.Printf("record customer payment failed: %v", err)
			response.Failure(ctx, http.StatusInternalServerError, "could not record customer payment")
		}
		return
	}
	record := gin.H{
		"receipt_number":  customerReceiptNumber(savedPayment.PaymentID),
		"payment_date":    savedPayment.PaymentDate.Format("2006-01-02"),
		"amount_received": savedPayment.AmountReceived,
		"tds_amount":      savedPayment.TDSAmount,
		"payment_method":  savedPayment.PaymentMethod,
		"remarks":         savedPayment.Remarks,
	}
	if replayed {
		response.Success(ctx, "Customer payment request was already processed", record, nil)
		return
	}
	response.Created(ctx, "Customer payment recorded successfully", record)
}

func (c *Controller) UpdatePayment(ctx *gin.Context) {
	customerID, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	paymentID, err := strconv.ParseUint(ctx.Param("paymentId"), 10, 64)
	if err != nil || paymentID == 0 {
		response.Failure(ctx, http.StatusBadRequest, "payment reference is invalid")
		return
	}

	var request recordCustomerPaymentRequest
	if err := ctx.ShouldBindJSON(&request); err != nil ||
		request.AmountReceived == nil || request.TDSAmount == nil || request.PaymentDate == nil {
		response.Failure(ctx, http.StatusBadRequest, "amount_received, tds_amount, and payment_date are required")
		return
	}
	paymentDate, err := time.Parse("2006-01-02", *request.PaymentDate)
	if err != nil {
		response.Failure(ctx, http.StatusBadRequest, "payment_date must use YYYY-MM-DD format")
		return
	}
	if dateOnly(paymentDate).After(dateOnly(time.Now().In(time.Local))) {
		response.Failure(ctx, http.StatusBadRequest, "payment_date cannot be in the future")
		return
	}
	if !models.HasValidCustomerPaymentAmounts(*request.AmountReceived, *request.TDSAmount) {
		response.Failure(ctx, http.StatusBadRequest, "amount_received or tds_amount must be greater than zero; both must be nonnegative (tds_amount may be zero)")
		return
	}
	method := ""
	if request.PaymentMethod != nil {
		method = strings.TrimSpace(*request.PaymentMethod)
	}
	if *request.AmountReceived > 0 && !customerservice.IsValidCustomerPaymentMethod(method) {
		response.Failure(ctx, http.StatusBadRequest, "a valid payment_method is required when amount_received is greater than zero")
		return
	}
	remarks := ""
	if request.Remarks != nil {
		remarks = *request.Remarks
	}
	if len(remarks) > 65535 || !utf8.ValidString(remarks) {
		response.Failure(ctx, http.StatusBadRequest, "remarks must fit the database text column")
		return
	}

	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	actorID := user.ID
	payment, err := c.service.UpdatePaymentAsActor(customerID, paymentID, models.CustomerPayment{
		AmountReceived: *request.AmountReceived,
		TDSAmount:      *request.TDSAmount,
		PaymentDate:    paymentDate,
		PaymentMethod:  method,
		Remarks:        remarks,
	}, &actorID)
	if err != nil {
		switch {
		case errors.Is(err, customerservice.ErrCustomerNotFound):
			response.Failure(ctx, http.StatusNotFound, "customer not found")
		case errors.Is(err, customerservice.ErrCustomerPaymentNotFound):
			response.Failure(ctx, http.StatusNotFound, "customer payment not found")
		default:
			log.Printf("update customer payment failed: %v", err)
			response.Failure(ctx, http.StatusInternalServerError, "could not update customer payment")
		}
		return
	}
	paymentMethod := payment.PaymentMethod
	if payment.AmountReceived == 0 {
		paymentMethod = ""
	}
	response.Success(ctx, "Customer payment updated successfully", gin.H{
		"receipt_number":  customerReceiptNumber(payment.PaymentID),
		"payment_date":    payment.PaymentDate.Format("2006-01-02"),
		"amount_received": payment.AmountReceived,
		"tds_amount":      payment.TDSAmount,
		"payment_method":  paymentMethod,
		"remarks":         payment.Remarks,
	}, nil)
}

func (c *Controller) Ledger(ctx *gin.Context) {
	customerID, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	startDate, endDate, valid := parseLedgerDateRange(ctx)
	if !valid {
		return
	}
	ledger, err := c.service.Ledger(customerID, startDate, endDate)
	if err != nil {
		if errors.Is(err, customerservice.ErrCustomerNotFound) {
			response.Failure(ctx, http.StatusNotFound, "customer not found")
			return
		}
		if strings.Contains(err.Error(), "ledger end date") {
			response.Failure(ctx, http.StatusBadRequest, err.Error())
			return
		}
		log.Printf("get customer ledger failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve customer ledger")
		return
	}
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	total := int64(len(ledger.Entries))
	start := (page - 1) * limit
	if start >= len(ledger.Entries) {
		ledger.Entries = []models.CustomerLedgerEntry{}
	} else {
		end := start + limit
		if end > len(ledger.Entries) {
			end = len(ledger.Entries)
		}
		ledger.Entries = ledger.Entries[start:end]
	}
	response.Success(ctx, "Customer ledger retrieved successfully", ledger, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) DownloadLedgerPDF(ctx *gin.Context) {
	customerID, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	startDate, endDate, valid := parseLedgerDateRange(ctx)
	if !valid {
		return
	}
	ledger, err := c.service.Ledger(customerID, startDate, endDate)
	if err != nil {
		if errors.Is(err, customerservice.ErrCustomerNotFound) {
			response.Failure(ctx, http.StatusNotFound, "customer not found")
			return
		}
		log.Printf("load customer ledger for PDF failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not generate customer ledger PDF")
		return
	}
	pdf, err := bill_documents.RenderCustomerLedgerPDF(ledger)
	if err != nil {
		log.Printf("render customer ledger PDF failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not generate customer ledger PDF")
		return
	}
	ctx.Header("Content-Type", "application/pdf")
	ctx.Header("Content-Disposition", `inline; filename="gavande-bros-customer-ledger.pdf"`)
	ctx.Data(http.StatusOK, "application/pdf", pdf)
}

func parseLedgerDateRange(ctx *gin.Context) (time.Time, time.Time, bool) {
	startValue, endValue := ctx.Query("start_date"), ctx.Query("end_date")
	now := time.Now().In(time.Local)
	if startValue == "" && endValue == "" {
		startYear := now.Year()
		if now.Month() < time.April {
			startYear--
		}
		return time.Date(startYear, time.April, 1, 0, 0, 0, 0, time.UTC),
			time.Date(startYear+1, time.March, 31, 0, 0, 0, 0, time.UTC), true
	}
	if startValue == "" || endValue == "" {
		response.Failure(ctx, http.StatusBadRequest, "start_date and end_date must both be provided")
		return time.Time{}, time.Time{}, false
	}
	startDate, startErr := time.Parse("2006-01-02", startValue)
	endDate, endErr := time.Parse("2006-01-02", endValue)
	if startErr != nil || endErr != nil {
		response.Failure(ctx, http.StatusBadRequest, "start_date and end_date must use YYYY-MM-DD format")
		return time.Time{}, time.Time{}, false
	}
	if endDate.Before(startDate) {
		response.Failure(ctx, http.StatusBadRequest, "end_date must not be before start_date")
		return time.Time{}, time.Time{}, false
	}
	return startDate, endDate, true
}

func dateOnly(date time.Time) time.Time {
	return time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, time.UTC)
}

func customerReceiptNumber(paymentID uint64) string {
	return fmt.Sprintf("REC/%06d", paymentID)
}

func customerPatch(fields map[string]json.RawMessage) (map[string]any, error) {
	columns := map[string]string{
		"name": "name", "mobile": "mobile", "gst_no": "gst_no",
		"email": "email", "address": "address",
	}
	updates := make(map[string]any, len(fields))
	for key, raw := range fields {
		column, ok := columns[key]
		if !ok {
			return nil, errors.New("unsupported customer field: " + key)
		}
		if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
			return nil, errors.New(key + " cannot be null")
		}
		var value string
		if err := json.Unmarshal(raw, &value); err != nil {
			return nil, errors.New(key + " must be a string")
		}
		if (key == "name" || key == "mobile") && strings.TrimSpace(value) == "" {
			return nil, errors.New(key + " must not be blank")
		}
		if key != "address" && utf8.RuneCountInString(value) > 250 {
			return nil, errors.New(key + " must not exceed 250 characters")
		}
		updates[column] = value
	}
	return updates, nil
}
