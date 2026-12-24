package accounting

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"billing-app/controllers/response"
	"billing-app/middleware"
	"billing-app/models"
	accountingservice "billing-app/services/accounting"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Controller struct {
	service *accountingservice.Service
}

func NewController(db *gorm.DB) *Controller {
	return &Controller{service: accountingservice.NewService(db)}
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

	records, total, err := c.service.List(page, limit, filters)
	if err != nil {
		log.Printf("list accounting records failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve accounting records")
		return
	}
	response.Success(ctx, "Accounting records retrieved successfully", records, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) Get(ctx *gin.Context) {
	id, ok := response.ParseID(ctx, "id")
	if !ok {
		return
	}
	record, err := c.service.Get(id)
	if err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			log.Printf("get accounting record failed: %v", err)
		}
		response.WriteDatabaseError(ctx, err, "could not retrieve accounting record")
		return
	}
	response.Success(ctx, "Accounting record retrieved successfully", record, nil)
}

func (c *Controller) Summary(ctx *gin.Context) {
	filters, ok := parseDateRange(ctx)
	if !ok {
		return
	}
	summary, err := c.service.Summary(filters)
	if err != nil {
		log.Printf("get accounting summary failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve accounting summary")
		return
	}
	response.Success(ctx, "Accounting summary retrieved successfully", summary, nil)
}

func (c *Controller) ListTransactions(ctx *gin.Context) {
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	filters, ok := parseDateRange(ctx)
	if !ok {
		return
	}
	sortOrder := accountingservice.TransactionSort(ctx.DefaultQuery("sort", string(accountingservice.SortRecent)))
	if sortOrder != accountingservice.SortRecent && sortOrder != accountingservice.SortOldest {
		response.Failure(ctx, http.StatusBadRequest, "sort must be recent or oldest")
		return
	}
	records, total, err := c.service.ListTransactions(page, limit, filters, sortOrder)
	if err != nil {
		log.Printf("list accounting transactions failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve accounting transactions")
		return
	}
	response.Success(ctx, "Accounting transactions retrieved successfully", records, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) ListIncome(ctx *gin.Context) {
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	filters, ok := parseIncomeFilters(ctx)
	if !ok {
		return
	}
	records, total, err := c.service.ListIncome(page, limit, filters)
	if err != nil {
		log.Printf("list income transactions failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve income transactions")
		return
	}
	response.Success(ctx, "Income transactions retrieved successfully", records, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) ListExpenses(ctx *gin.Context) {
	page, limit, ok := response.ParsePagination(ctx)
	if !ok {
		return
	}
	filters, ok := parseExpenseFilters(ctx)
	if !ok {
		return
	}
	records, total, err := c.service.ListExpenses(page, limit, filters)
	if err != nil {
		log.Printf("list expenses failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not retrieve expenses")
		return
	}
	response.Success(ctx, "Expenses retrieved successfully", records, &response.Pagination{
		Page: page, Limit: limit, Total: total,
	})
}

func (c *Controller) GetExpense(ctx *gin.Context) {
	id, err := strconv.ParseUint(ctx.Param("id"), 10, 64)
	if err != nil || id == 0 {
		response.Failure(ctx, http.StatusBadRequest, "id must be a positive 64-bit integer")
		return
	}
	record, err := c.service.GetExpense(id)
	if err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			log.Printf("get expense failed: %v", err)
		}
		response.WriteDatabaseError(ctx, err, "could not retrieve expense")
		return
	}
	response.Success(ctx, "Expense retrieved successfully", record, nil)
}

type expenseRequest struct {
	Description   *string `json:"description"`
	Amount        *string `json:"amount"`
	Category      *string `json:"category"`
	Date          *string `json:"date"`
	PaymentMethod *string `json:"payment_method"`
}

func (c *Controller) CreateExpense(ctx *gin.Context) {
	input, ok := bindExpenseInput(ctx)
	if !ok {
		return
	}
	user, ok := middleware.CurrentUser(ctx)
	if !ok {
		response.Failure(ctx, http.StatusUnauthorized, "authentication required")
		return
	}
	record, err := c.service.CreateExpense(input, user.ID)
	if err != nil {
		log.Printf("create expense failed: %v", err)
		response.Failure(ctx, http.StatusInternalServerError, "could not create expense")
		return
	}
	response.Created(ctx, "Expense created successfully", record)
}

func (c *Controller) UpdateExpense(ctx *gin.Context) {
	id, ok := parseExpenseID(ctx)
	if !ok {
		return
	}
	input, ok := bindExpenseInput(ctx)
	if !ok {
		return
	}
	record, err := c.service.UpdateExpense(id, input)
	if err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			log.Printf("update expense failed: %v", err)
		}
		response.WriteDatabaseError(ctx, err, "could not update expense")
		return
	}
	response.Success(ctx, "Expense updated successfully", record, nil)
}

func (c *Controller) DeleteExpense(ctx *gin.Context) {
	id, ok := parseExpenseID(ctx)
	if !ok {
		return
	}
	if err := c.service.DeleteExpense(id); err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			log.Printf("delete expense failed: %v", err)
		}
		response.WriteDatabaseError(ctx, err, "could not delete expense")
		return
	}
	response.Success(ctx, "Expense deleted successfully", gin.H{"transaction_id": id}, nil)
}

func bindExpenseInput(ctx *gin.Context) (accountingservice.ExpenseInput, bool) {
	var request expenseRequest
	if err := ctx.ShouldBindJSON(&request); err != nil ||
		request.Description == nil || request.Amount == nil ||
		request.Category == nil || request.Date == nil ||
		request.PaymentMethod == nil {
		response.Failure(ctx, http.StatusBadRequest, "amount, category, date, description, and payment_method are required")
		return accountingservice.ExpenseInput{}, false
	}
	amount, err := models.ParseMoney(strings.TrimSpace(*request.Amount))
	if err != nil {
		response.Failure(ctx, http.StatusBadRequest, "amount must be a positive decimal with at most two decimal places")
		return accountingservice.ExpenseInput{}, false
	}
	date, err := time.Parse("2006-01-02", *request.Date)
	if err != nil || date.Year() < 1000 {
		response.Failure(ctx, http.StatusBadRequest, "date must be a valid YYYY-MM-DD date")
		return accountingservice.ExpenseInput{}, false
	}
	input := accountingservice.ExpenseInput{
		Amount: amount, Category: strings.TrimSpace(*request.Category),
		Description: strings.TrimSpace(*request.Description), Date: date,
		PaymentMethod: strings.TrimSpace(*request.PaymentMethod),
	}
	if err := accountingservice.ValidateExpenseInput(input); err != nil {
		response.Failure(ctx, http.StatusBadRequest, err.Error())
		return accountingservice.ExpenseInput{}, false
	}
	return input, true
}

func parseExpenseID(ctx *gin.Context) (uint64, bool) {
	id, err := strconv.ParseUint(ctx.Param("id"), 10, 64)
	if err != nil || id == 0 {
		response.Failure(ctx, http.StatusBadRequest, "id must be a positive 64-bit integer")
		return 0, false
	}
	return id, true
}

func parseDateRange(ctx *gin.Context) (accountingservice.TransactionFilters, bool) {
	filters := accountingservice.TransactionFilters{}
	if raw := ctx.Query("start_date"); raw != "" {
		date, err := time.Parse("2006-01-02", raw)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "start_date must use YYYY-MM-DD format")
			return filters, false
		}
		filters.StartDate = &date
	}
	if raw := ctx.Query("end_date"); raw != "" {
		date, err := time.Parse("2006-01-02", raw)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "end_date must use YYYY-MM-DD format")
			return filters, false
		}
		filters.EndDate = &date
	}
	if filters.StartDate != nil && filters.EndDate != nil && filters.StartDate.After(*filters.EndDate) {
		response.Failure(ctx, http.StatusBadRequest, "start_date cannot be after end_date")
		return filters, false
	}
	return filters, true
}

func parseIncomeFilters(ctx *gin.Context) (accountingservice.TransactionFilters, bool) {
	filters, ok := parseDateRange(ctx)
	if !ok {
		return filters, false
	}
	filters.Search = strings.TrimSpace(ctx.Query("search"))
	if len(filters.Search) > 100 {
		response.Failure(ctx, http.StatusBadRequest, "search must not exceed 100 characters")
		return filters, false
	}
	return filters, true
}

func parseExpenseFilters(ctx *gin.Context) (accountingservice.TransactionFilters, bool) {
	filters, ok := parseDateRange(ctx)
	if !ok {
		return filters, false
	}
	filters.Category = strings.TrimSpace(ctx.Query("category"))
	if filters.Category != "" && !validExpenseCategory(filters.Category) {
		response.Failure(ctx, http.StatusBadRequest, "category is invalid")
		return filters, false
	}
	filters.Search = strings.TrimSpace(ctx.Query("search"))
	if len(filters.Search) > 100 {
		response.Failure(ctx, http.StatusBadRequest, "search must not exceed 100 characters")
		return filters, false
	}
	return filters, true
}

func validExpenseCategory(category string) bool {
	return accountingservice.IsValidExpenseCategory(category)
}

func parseFilters(ctx *gin.Context) (accountingservice.Filters, bool) {
	var filters accountingservice.Filters
	if raw := ctx.Query("date"); raw != "" {
		date, err := time.Parse("2006-01-02", raw)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "date must use YYYY-MM-DD format")
			return filters, false
		}
		filters.Date = &date
	}
	if raw := ctx.Query("status"); raw != "" {
		value, err := strconv.ParseInt(raw, 10, 8)
		if err != nil {
			response.Failure(ctx, http.StatusBadRequest, "status must be an integer from -128 to 127")
			return filters, false
		}
		status := int8(value)
		filters.Status = &status
	}
	return filters, true
}
