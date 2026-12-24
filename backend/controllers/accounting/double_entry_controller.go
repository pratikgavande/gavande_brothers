package accounting

import (
	"errors"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"billing-app/controllers/response"
	"billing-app/middleware"
	accountingservice "billing-app/services/accounting"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var accountingIdempotencyKeyPattern = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

type paymentMethodAccountRequest struct {
	AccountID uint64 `json:"account_id"`
}

type voucherActionRequest struct {
	VoucherNumber string    `json:"voucher_number"`
	ReversalDate  time.Time `json:"reversal_date"`
	Remarks       string    `json:"remarks"`
}

type updateDraftVoucherRequest struct {
	VoucherNumber string `json:"voucher_number"`
	accountingservice.VoucherInput
}

func (c *Controller) ListAccounts(ctx *gin.Context) {
	activeOnly := true
	if raw := ctx.Query("active_only"); raw != "" {
		if raw != "true" && raw != "false" {
			response.Failure(ctx, http.StatusBadRequest, "active_only must be true or false")
			return
		}
		activeOnly = raw == "true"
	}
	accounts, err := c.service.ListAccounts(activeOnly, strings.TrimSpace(ctx.Query("account_type")))
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve accounts")
		return
	}
	response.Success(ctx, "Accounts retrieved successfully", accounts, nil)
}

func (c *Controller) CreateAccountV2(ctx *gin.Context) {
	var input accountingservice.AccountInput
	if err := ctx.ShouldBindJSON(&input); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid account request")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	account, err := c.service.CreateAccount(input, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not create account")
		return
	}
	response.Created(ctx, "Account created successfully", account)
}

func (c *Controller) UpdateAccountV2(ctx *gin.Context) {
	accountID, ok := parseAccountingID(ctx, "account_id")
	if !ok {
		return
	}
	var input accountingservice.AccountUpdate
	if err := ctx.ShouldBindJSON(&input); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid account request")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	account, err := c.service.UpdateAccount(accountID, input, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not update account")
		return
	}
	response.Success(ctx, "Account updated successfully", account, nil)
}

func (c *Controller) ArchiveAccountV2(ctx *gin.Context) {
	accountID, ok := parseAccountingID(ctx, "account_id")
	if !ok {
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	if err := c.service.DeleteAccount(accountID, user.ID); err != nil {
		writeAccountingError(ctx, err, "could not archive account")
		return
	}
	response.Success(ctx, "Account archived successfully", nil, nil)
}

func (c *Controller) ListPaymentMethodAccountsV2(ctx *gin.Context) {
	records, err := c.service.ListPaymentMethodAccounts()
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve payment mappings")
		return
	}
	response.Success(ctx, "Payment mappings retrieved successfully", records, nil)
}

func (c *Controller) UpdatePaymentMethodAccountV2(ctx *gin.Context) {
	var input paymentMethodAccountRequest
	if err := ctx.ShouldBindJSON(&input); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid payment mapping request")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	if err := c.service.SetPaymentMethodAccount(ctx.Param("method"), input.AccountID, user.ID); err != nil {
		writeAccountingError(ctx, err, "could not update payment mapping")
		return
	}
	response.Success(ctx, "Payment mapping updated successfully", nil, nil)
}

func (c *Controller) CreateJournalVoucherV2(ctx *gin.Context) {
	var input accountingservice.VoucherInput
	if err := ctx.ShouldBindJSON(&input); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid voucher request")
		return
	}
	if input.VoucherType != "journal" && input.VoucherType != "opening" {
		response.Failure(ctx, http.StatusBadRequest, "only journal and opening vouchers can be created here")
		return
	}
	if !setIdempotencyKey(ctx, &input.IdempotencyKey) {
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	record, replayed, err := c.service.CreateVoucher(input, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not create voucher")
		return
	}
	if replayed {
		response.Success(ctx, "Voucher already created", record, nil)
		return
	}
	response.Created(ctx, "Voucher created successfully", record)
}

func (c *Controller) CreateExpenseVoucherV2(ctx *gin.Context) {
	var input accountingservice.ExpenseVoucherInput
	if err := ctx.ShouldBindJSON(&input); err != nil || !setIdempotencyKey(ctx, &input.IdempotencyKey) {
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "invalid expense voucher request")
		}
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	record, replayed, err := c.service.CreateExpenseVoucher(input, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not create expense voucher")
		return
	}
	if replayed {
		response.Success(ctx, "Expense voucher already created", record, nil)
		return
	}
	response.Created(ctx, "Expense voucher created successfully", record)
}

func (c *Controller) CreateIncomeVoucherV2(ctx *gin.Context) {
	var input accountingservice.IncomeVoucherInput
	if err := ctx.ShouldBindJSON(&input); err != nil || !setIdempotencyKey(ctx, &input.IdempotencyKey) {
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "invalid income voucher request")
		}
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	record, replayed, err := c.service.CreateIncomeVoucher(input, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not create income voucher")
		return
	}
	if replayed {
		response.Success(ctx, "Income voucher already created", record, nil)
		return
	}
	response.Created(ctx, "Income voucher created successfully", record)
}

func (c *Controller) CreateTransferVoucherV2(ctx *gin.Context) {
	var input accountingservice.TransferVoucherInput
	if err := ctx.ShouldBindJSON(&input); err != nil || !setIdempotencyKey(ctx, &input.IdempotencyKey) {
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "invalid transfer voucher request")
		}
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	record, replayed, err := c.service.CreateTransferVoucher(input, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not create transfer voucher")
		return
	}
	if replayed {
		response.Success(ctx, "Transfer voucher already created", record, nil)
		return
	}
	response.Created(ctx, "Transfer voucher created successfully", record)
}

func (c *Controller) ListVouchersV2(ctx *gin.Context) {
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	startDate, endDate, valid := parseVoucherDateFilters(ctx)
	if !valid {
		return
	}
	records, total, err := c.service.ListVouchers(
		page, limit, strings.TrimSpace(ctx.Query("voucher_type")),
		strings.TrimSpace(ctx.Query("status")), startDate, endDate,
	)
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve vouchers")
		return
	}
	response.Success(ctx, "Vouchers retrieved successfully", records, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) GetVoucherByNumberV2(ctx *gin.Context) {
	number := strings.TrimSpace(ctx.Query("voucher_number"))
	if number == "" || len(number) > 40 {
		response.Failure(ctx, http.StatusBadRequest, "voucher_number is required")
		return
	}
	record, err := c.service.GetVoucherByNumber(number)
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve voucher")
		return
	}
	response.Success(ctx, "Voucher retrieved successfully", record, nil)
}

func (c *Controller) UpdateDraftVoucherV2(ctx *gin.Context) {
	var request updateDraftVoucherRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		response.Failure(ctx, http.StatusBadRequest, "invalid voucher request")
		return
	}
	if strings.TrimSpace(request.VoucherNumber) == "" {
		response.Failure(ctx, http.StatusBadRequest, "voucher_number is required")
		return
	}
	record, err := c.service.GetVoucherByNumber(strings.TrimSpace(request.VoucherNumber))
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve voucher")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	updated, err := c.service.UpdateDraftVoucher(record.VoucherID, request.VoucherInput, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not update voucher")
		return
	}
	response.Success(ctx, "Voucher updated successfully", updated, nil)
}

func (c *Controller) PostVoucherV2(ctx *gin.Context) {
	var request voucherActionRequest
	if err := ctx.ShouldBindJSON(&request); err != nil || strings.TrimSpace(request.VoucherNumber) == "" {
		response.Failure(ctx, http.StatusBadRequest, "voucher_number is required")
		return
	}
	record, err := c.service.GetVoucherByNumber(strings.TrimSpace(request.VoucherNumber))
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve voucher")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	posted, err := c.service.PostVoucher(record.VoucherID, user.ID)
	if err != nil {
		writeAccountingError(ctx, err, "could not post voucher")
		return
	}
	response.Success(ctx, "Voucher posted successfully", posted, nil)
}

func (c *Controller) ReverseVoucherV2(ctx *gin.Context) {
	var request voucherActionRequest
	if err := ctx.ShouldBindJSON(&request); err != nil || strings.TrimSpace(request.VoucherNumber) == "" {
		response.Failure(ctx, http.StatusBadRequest, "voucher_number is required")
		return
	}
	record, err := c.service.GetVoucherByNumber(strings.TrimSpace(request.VoucherNumber))
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve voucher")
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	reversed, err := c.service.ReverseVoucher(
		record.VoucherID, user.ID, request.ReversalDate, request.Remarks,
	)
	if err != nil {
		writeAccountingError(ctx, err, "could not reverse voucher")
		return
	}
	response.Success(ctx, "Voucher reversed successfully", reversed, nil)
}

func (c *Controller) DashboardV2(ctx *gin.Context) {
	startDate := time.Now()
	if raw := strings.TrimSpace(ctx.Query("financial_year_start")); raw != "" {
		parsed, err := time.Parse("2006-01-02", raw)
		if err != nil || parsed.Month() != time.April || parsed.Day() != 1 {
			response.Failure(ctx, http.StatusBadRequest, "financial_year_start must be an April 1 date")
			return
		}
		startDate = parsed
	} else {
		startDate = accountingFinancialYearStart(startDate)
	}
	endDate := startDate.AddDate(1, 0, -1)
	summary, err := c.service.DashboardV2(startDate, endDate)
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve accounting dashboard")
		return
	}
	response.Success(ctx, "Accounting dashboard retrieved successfully", summary, nil)
}

func (c *Controller) ReportV2(ctx *gin.Context) {
	startDate, endDate, ok := parseVoucherDateFilters(ctx)
	if !ok {
		return
	}
	filters := accountingservice.ReportFilters{StartDate: startDate, EndDate: endDate}
	if raw := strings.TrimSpace(ctx.Query("account_id")); raw != "" {
		accountID, err := strconv.ParseUint(raw, 10, 64)
		if err != nil || accountID == 0 {
			response.Failure(ctx, http.StatusBadRequest, "account_id must be a positive integer")
			return
		}
		filters.AccountID = &accountID
	}
	filters.VoucherType = strings.TrimSpace(ctx.Query("voucher_type"))
	report, err := c.service.Report(ctx.Param("report_type"), filters)
	if err != nil {
		writeAccountingError(ctx, err, "could not retrieve accounting report")
		return
	}
	response.Success(ctx, "Accounting report retrieved successfully", report, nil)
}

func parseVoucherDateFilters(ctx *gin.Context) (*time.Time, *time.Time, bool) {
	var startDate, endDate *time.Time
	if raw := strings.TrimSpace(ctx.Query("start_date")); raw != "" {
		parsed, err := time.Parse("2006-01-02", raw)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "start_date must use YYYY-MM-DD format")
			return nil, nil, false
		}
		startDate = &parsed
	}
	if raw := strings.TrimSpace(ctx.Query("end_date")); raw != "" {
		parsed, err := time.Parse("2006-01-02", raw)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "end_date must use YYYY-MM-DD format")
			return nil, nil, false
		}
		endDate = &parsed
	}
	if startDate != nil && endDate != nil && startDate.After(*endDate) {
		response.Failure(ctx, http.StatusBadRequest, "start_date cannot be after end_date")
		return nil, nil, false
	}
	return startDate, endDate, true
}

func parseAccountingID(ctx *gin.Context, name string) (uint64, bool) {
	id, err := strconv.ParseUint(ctx.Param(name), 10, 64)
	if err != nil || id == 0 {
		response.Failure(ctx, http.StatusBadRequest, name+" must be a positive integer")
		return 0, false
	}
	return id, true
}

func setIdempotencyKey(ctx *gin.Context, key *string) bool {
	value := strings.TrimSpace(ctx.GetHeader("Idempotency-Key"))
	if value == "" || !accountingIdempotencyKeyPattern.MatchString(value) {
		response.Failure(ctx, http.StatusBadRequest, "Idempotency-Key must be a UUID")
		return false
	}
	*key = value
	return true
}

func accountingFinancialYearStart(date time.Time) time.Time {
	startYear := date.Year()
	if date.Month() < time.April {
		startYear--
	}
	return time.Date(startYear, time.April, 1, 0, 0, 0, 0, date.Location())
}

func writeAccountingError(ctx *gin.Context, err error, message string) {
	switch {
	case errors.Is(err, accountingservice.ErrInvalidAccount),
		errors.Is(err, accountingservice.ErrInvalidVoucher),
		errors.Is(err, accountingservice.ErrVoucherUnbalanced),
		errors.Is(err, accountingservice.ErrReportFilter),
		errors.Is(err, accountingservice.ErrReportTooLarge),
		errors.Is(err, accountingservice.ErrBillRevenueDuplicate):
		response.Failure(ctx, http.StatusBadRequest, err.Error())
	case errors.Is(err, accountingservice.ErrAccountNotFound),
		errors.Is(err, accountingservice.ErrVoucherNotFound),
		errors.Is(err, gorm.ErrRecordNotFound):
		response.Failure(ctx, http.StatusNotFound, err.Error())
	case errors.Is(err, accountingservice.ErrAccountInUse),
		errors.Is(err, accountingservice.ErrProtectedAccount),
		errors.Is(err, accountingservice.ErrVoucherNotDraft),
		errors.Is(err, accountingservice.ErrVoucherNotPosted),
		errors.Is(err, accountingservice.ErrVoucherAlreadyReversed),
		errors.Is(err, accountingservice.ErrVoucherSourceManaged),
		errors.Is(err, accountingservice.ErrIdempotencyConflict),
		errors.Is(err, accountingservice.ErrPaymentMappingMissing):
		response.Failure(ctx, http.StatusConflict, err.Error())
	default:
		log.Printf("%s: %v", message, err)
		response.Failure(ctx, http.StatusInternalServerError, message)
	}
}
