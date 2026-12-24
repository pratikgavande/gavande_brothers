package bills

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"billing-app/config"
	"billing-app/controllers/response"
	"billing-app/middleware"
	"billing-app/models"
	"billing-app/services/bill_documents"
	"billing-app/services/bill_email"
	billservice "billing-app/services/bills"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var idempotencyKeyPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type Controller struct {
	service     *billservice.Service
	documents   *bill_documents.Service
	billEmail   *bill_email.Service
	bankDetails bill_documents.BankDetails
}

type billResponse struct {
	models.Bill
}

type createdBillResponse struct {
	billResponse
	Items []models.BillItem `json:"items"`
}

func newBillResponse(bill models.Bill) billResponse {
	return billResponse{Bill: bill}
}

func newCreatedBillResponse(bill models.Bill, items []models.BillItem) createdBillResponse {
	return createdBillResponse{
		billResponse: newBillResponse(bill),
		Items:        items,
	}
}

func newBillResponses(bills []models.Bill) []billResponse {
	responses := make([]billResponse, len(bills))
	for i, bill := range bills {
		responses[i] = newBillResponse(bill)
	}
	return responses
}

func NewController(db *gorm.DB, smtpConfig config.SMTPConfig, invoiceConfig config.InvoiceConfig) *Controller {
	return &Controller{
		service:   billservice.NewService(db),
		documents: bill_documents.NewService(db),
		billEmail: bill_email.NewService(smtpConfig),
		bankDetails: bill_documents.BankDetails{
			AccountName:   invoiceConfig.BankAccountName,
			AccountNumber: invoiceConfig.BankAccountNumber,
			IFSC:          invoiceConfig.BankIFSC,
		},
	}
}

func (c *Controller) List(ctx *gin.Context) {
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	filters, ok := parseFilters(ctx)
	if !ok {
		return
	}

	bills, total, err := c.service.List(page, limit, filters)
	if err != nil {
		log.Printf("list bills failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve bills")
		return
	}
	response.Success(ctx, "Bills retrieved successfully", newBillResponses(bills), &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) Get(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	bill, err := c.service.Get(id)
	if err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			log.Printf("get bill failed: %v", err)
		}
		response.WriteDatabaseError(ctx, err, "could not retrieve bill")
		return
	}
	response.Success(ctx, "Bill retrieved successfully", newBillResponse(bill), nil)
}

type createBillRequest struct {
	CustomerID      *int32                  `json:"customer_id"`
	Date            *time.Time              `json:"date"`
	GSTStatus       *int8                   `json:"gst_status"`
	EngineersName   *string                 `json:"engineers_name"`
	SiteName        *string                 `json:"site_name"`
	Location        *string                 `json:"location"`
	IncludeCGSTSGST bool                    `json:"include_cgst_sgst"`
	Items           []createBillItemRequest `json:"items"`
}

type createBillItemRequest struct {
	Name *string  `json:"name"`
	Rate *int32   `json:"rate"`
	Unit *float64 `json:"unit"`
	Date *string  `json:"date"`
}

func (r createBillItemRequest) toModel() (models.BillItem, bool) {
	if r.Name == nil || r.Rate == nil || r.Unit == nil ||
		strings.TrimSpace(*r.Name) == "" || utf8.RuneCountInString(*r.Name) > 250 ||
		models.IsGSTSummaryName(strings.TrimSpace(*r.Name)) {
		return models.BillItem{}, false
	}
	return models.BillItem{
		Name: strings.TrimSpace(*r.Name),
		Rate: r.Rate,
		Unit: r.Unit,
		Date: r.Date,
	}, true
}

func (r createBillRequest) toModels() (models.Bill, []models.BillItem, bool, bool) {
	if r.CustomerID == nil || r.Date == nil ||
		r.GSTStatus == nil ||
		r.EngineersName == nil || r.SiteName == nil || r.Location == nil ||
		*r.CustomerID < 1 || len(r.Items) == 0 {
		return models.Bill{}, nil, false, false
	}
	items := make([]models.BillItem, len(r.Items))
	for i, itemRequest := range r.Items {
		item, valid := itemRequest.toModel()
		if !valid {
			return models.Bill{}, nil, false, false
		}
		items[i] = item
	}

	return models.Bill{
		CustomerID:    *r.CustomerID,
		Date:          *r.Date,
		GSTStatus:     *r.GSTStatus,
		EngineersName: *r.EngineersName,
		SiteName:      *r.SiteName,
		Location:      *r.Location,
		ItemCount:     int32(len(items)),
	}, items, r.IncludeCGSTSGST, true
}

func (c *Controller) Create(ctx *gin.Context) {
	var request createBillRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid bill request; date must be RFC3339")
		return
	}
	bill, items, includeCGSTSGST, valid := request.toModels()
	if !valid {
		response.Failure(ctx, http.StatusBadRequest, "customer_id, date, GST status, bill fields, and at least one valid bill item are required")
		return
	}

	idempotencyKey, ok := parseIdempotencyKey(ctx.GetHeader("Idempotency-Key"))
	if !ok {
		response.Failure(ctx, http.StatusBadRequest, "a valid UUID Idempotency-Key header is required")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	creatorID := user.ID
	replayed, items, err := c.service.CreateWithItemsAndIdempotencyAsActor(
		&bill, items, includeCGSTSGST, idempotencyKey, &creatorID,
	)
	if err != nil {
		if errors.Is(err, billservice.ErrCustomerNotFound) {
			response.Failure(ctx, http.StatusNotFound, "customer not found")
			return
		}
		if errors.Is(err, billservice.ErrBillItemsRequired) ||
			errors.Is(err, billservice.ErrBillTotalOutOfRange) ||
			errors.Is(err, models.ErrInvalidBillItemMeasurement) ||
			errors.Is(err, models.ErrBillItemAmountOutOfRange) {
			response.Failure(ctx, http.StatusBadRequest, err.Error())
			return
		}
		if errors.Is(err, billservice.ErrIdempotencyConflict) {
			response.Failure(ctx, http.StatusConflict, err.Error())
			return
		}
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			response.Failure(ctx, http.StatusConflict, "bill conflicts with an existing unique value")
			return
		}
		log.Printf("create bill failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not create bill")
		return
	}
	if replayed {
		response.Success(ctx, "Bill creation request was already processed", newCreatedBillResponse(bill, items), nil)
		return
	}
	response.Created(ctx, "Bill created successfully", newCreatedBillResponse(bill, items))
}

func parseIdempotencyKey(value string) (string, bool) {
	if !idempotencyKeyPattern.MatchString(value) {
		return "", false
	}
	return value, true
}

func (c *Controller) Update(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}

	var fields map[string]json.RawMessage
	if err := ctx.ShouldBindJSON(&fields); err != nil || len(fields) == 0 {
		response.Failure(ctx, http.StatusBadRequest, "provide at least one permitted bill field to update")
		return
	}
	rawItems, hasItems := fields["items"]
	delete(fields, "items")
	updates, err := billPatch(fields)
	if err != nil {
		response.Failure(ctx, http.StatusBadRequest, err.Error())
		return
	}
	var items []models.BillItem
	if hasItems {
		items, err = parseUpdateBillItems(rawItems)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, err.Error())
			return
		}
	} else if len(fields) == 0 {
		response.Failure(ctx, http.StatusBadRequest, "provide at least one permitted bill field to update")
		return
	}

	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	actorID := user.ID
	var bill models.Bill
	if hasItems {
		bill, err = c.service.UpdateWithItemsAsActor(id, updates, items, &actorID)
	} else {
		bill, err = c.service.UpdateAsActor(id, updates, &actorID)
	}
	if err != nil {
		if errors.Is(err, billservice.ErrBillNotFound) {
			response.Failure(ctx, http.StatusNotFound, "bill not found")
			return
		}
		if errors.Is(err, billservice.ErrBillItemsRequired) ||
			errors.Is(err, billservice.ErrBillItemRemovalUnsupported) ||
			errors.Is(err, billservice.ErrBillTotalOutOfRange) ||
			errors.Is(err, models.ErrInvalidBillItemMeasurement) ||
			errors.Is(err, models.ErrBillItemAmountOutOfRange) {
			response.Failure(ctx, http.StatusBadRequest, err.Error())
			return
		}
		if errors.Is(err, billservice.ErrBillItemNotFound) {
			response.Failure(ctx, http.StatusNotFound, "bill item not found")
			return
		}
		log.Printf("update bill failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not update bill")
		return
	}
	response.Success(ctx, "Bill updated successfully", newBillResponse(bill), nil)
}

type updateBillItemRequest struct {
	ItemID *int32   `json:"item_id"`
	Name   *string  `json:"name"`
	Rate   *int32   `json:"rate"`
	Unit   *float64 `json:"unit"`
	Date   *string  `json:"date"`
}

func parseUpdateBillItems(raw json.RawMessage) ([]models.BillItem, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	var requests []updateBillItemRequest
	if err := decoder.Decode(&requests); err != nil {
		return nil, errors.New("items must be an array of valid bill item records")
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return nil, errors.New("items must contain only one array")
	}
	if len(requests) == 0 {
		return nil, billservice.ErrBillItemsRequired
	}

	items := make([]models.BillItem, len(requests))
	for index, request := range requests {
		if request.Name == nil || request.Rate == nil || request.Unit == nil ||
			strings.TrimSpace(*request.Name) == "" ||
			utf8.RuneCountInString(strings.TrimSpace(*request.Name)) > 250 ||
			models.IsGSTSummaryName(strings.TrimSpace(*request.Name)) ||
			request.ItemID != nil && *request.ItemID < 1 {
			return nil, errors.New("each item requires a valid name, rate, and unit")
		}
		item := models.BillItem{
			Name: strings.TrimSpace(*request.Name),
			Rate: request.Rate,
			Unit: request.Unit,
			Date: request.Date,
		}
		if request.ItemID != nil {
			item.ItemID = *request.ItemID
		}
		if _, err := models.CalculateBillItemAmount(item.Rate, item.Unit); err != nil {
			return nil, err
		}
		items[index] = item
	}
	return items, nil
}

func (c *Controller) DownloadPDF(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	document, err := c.documents.Load(id)
	if err != nil {
		c.writeDocumentError(ctx, err, "could not generate bill PDF")
		return
	}
	pdf, err := bill_documents.RenderPDF(document, c.bankDetails)
	if err != nil {
		log.Printf("render bill PDF failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not generate bill PDF")
		return
	}
	filename := "gavande-bros-bill-" + strings.ReplaceAll(document.Bill.BillNo, "/", "-") + ".pdf"
	ctx.Header("Content-Type", "application/pdf")
	ctx.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	ctx.Data(http.StatusOK, "application/pdf", pdf)
}

func (c *Controller) Send(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	document, err := c.documents.Load(id)
	if err != nil {
		c.writeDocumentError(ctx, err, "could not send bill")
		return
	}
	if _, err := mail.ParseAddress(document.Customer.Email); err != nil {
		response.Failure(ctx, http.StatusUnprocessableEntity, "customer does not have a valid email address")
		return
	}
	pdf, err := bill_documents.RenderPDF(document, c.bankDetails)
	if err != nil {
		log.Printf("render bill PDF for email failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not generate bill PDF")
		return
	}
	sendCtx, cancel := context.WithTimeout(ctx.Request.Context(), 30*time.Second)
	defer cancel()
	if err := c.billEmail.SendBill(sendCtx, document.Customer.Email, document.Bill.BillNo, pdf); err != nil {
		if errors.Is(err, bill_email.ErrNotConfigured) {
			response.Failure(ctx, http.StatusServiceUnavailable, "email service is not configured")
			return
		}
		if errors.Is(err, bill_email.ErrInvalidEmail) {
			response.Failure(ctx, http.StatusUnprocessableEntity, "customer does not have a valid email address")
			return
		}
		log.Printf("send bill email failed: %T", err)
		response.Failure(ctx, http.StatusBadGateway, "email provider did not confirm delivery")
		return
	}
	response.Success(ctx, "Bill email accepted by SMTP server", gin.H{
		"bill_id": document.Bill.BillID,
	}, nil)
}

func (c *Controller) writeDocumentError(ctx *gin.Context, err error, message string) {
	switch {
	case errors.Is(err, bill_documents.ErrBillNotFound):
		response.Failure(ctx, http.StatusNotFound, "bill not found")
	case errors.Is(err, bill_documents.ErrCustomerNotFound):
		response.Failure(ctx, http.StatusNotFound, "customer associated with bill not found")
	default:
		log.Printf("%s: %v", message, err)
		response.Failure(ctx, http.StatusInternalServerError, message)
	}
}

func billPatch(fields map[string]json.RawMessage) (map[string]any, error) {
	columns := map[string]string{
		"date": "date", "gst_status": "gstStatus", "gst_amount": "gstAmount",
		"engineers_name": "engineersName", "site_name": "siteName",
		"location": "location",
	}
	updates := make(map[string]any, len(fields))
	for key, raw := range fields {
		column, ok := columns[key]
		if !ok {
			return nil, errors.New("unsupported bill field: " + key)
		}
		if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
			return nil, errors.New(key + " cannot be null")
		}
		switch key {
		case "date":
			var value time.Time
			if err := json.Unmarshal(raw, &value); err != nil {
				return nil, errors.New("date must be an RFC3339 date-time")
			}
			updates[column] = value
		case "gst_status":
			var value int8
			if err := json.Unmarshal(raw, &value); err != nil {
				return nil, errors.New(key + " must be a signed TINYINT value")
			}
			updates[column] = value
		case "gst_amount":
			var value int32
			if err := json.Unmarshal(raw, &value); err != nil {
				return nil, errors.New("gst_amount must be a 32-bit integer")
			}
			updates[column] = value
		default:
			var value string
			if err := json.Unmarshal(raw, &value); err != nil {
				return nil, errors.New(key + " must be a string")
			}
			updates[column] = value
		}
	}
	return updates, nil
}

func parseFilters(ctx *gin.Context) (billservice.Filters, bool) {
	var filters billservice.Filters
	if raw := ctx.Query("customerId"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 32)
		if err != nil || value < 1 {
			response.Failure(ctx, http.StatusBadRequest, "customerId must be a positive 32-bit integer")
			return filters, false
		}
		customerID := int32(value)
		filters.CustomerID = &customerID
	}
	if raw := ctx.Query("billNo"); raw != "" {
		if len(raw) > 20 {
			response.Failure(ctx, http.StatusBadRequest, "billNo must not exceed 20 characters")
			return filters, false
		}
		value := raw
		filters.BillNo = &value
	}
	if raw := ctx.Query("date"); raw != "" {
		date, err := time.Parse("2006-01-02", raw)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "date must use YYYY-MM-DD format")
			return filters, false
		}
		filters.Date = &date
	}
	return filters, true
}
