package accounting

import (
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"billing-app/models"

	"gorm.io/gorm"
)

type Filters struct {
	Date   *time.Time
	Status *int8
}

type TransactionFilters struct {
	StartDate *time.Time
	EndDate   *time.Time
	Category  string
	Search    string
}

type ExpenseInput struct {
	Amount        models.Money
	Category      string
	Description   string
	Date          time.Time
	PaymentMethod string
}

type TransactionSort string

const (
	SortRecent TransactionSort = "recent"
	SortOldest TransactionSort = "oldest"
)

const maxExpenseAmount models.Money = 999_999_999_999

type Service struct {
	db *gorm.DB
}

func NewService(db *gorm.DB) *Service {
	return &Service{db: db}
}

func (s *Service) List(page, limit int, filters Filters) ([]models.Accounting, int64, error) {
	query := s.db.Model(&models.Accounting{})
	if filters.Date != nil {
		query = query.Where("`date` = ?", filters.Date.Format("2006-01-02"))
	}
	if filters.Status != nil {
		query = query.Where("`status` = ?", *filters.Status)
	}

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	records := make([]models.Accounting, 0)
	err := query.Order("`date` DESC, `accId` DESC").
		Offset((page - 1) * limit).
		Limit(limit).
		Find(&records).Error
	return records, total, err
}

func (s *Service) Get(id int32) (models.Accounting, error) {
	var record models.Accounting
	err := s.db.First(&record, id).Error
	return record, err
}

func (s *Service) ListIncome(
	page int,
	limit int,
	filters TransactionFilters,
) ([]models.IncomeRecord, int64, error) {
	query := s.db.Table("customer_payments AS p").
		Joins("LEFT JOIN customer AS c ON c.customerId = p.customerId").
		Where("p.amountReceived > 0")
	query = applyCustomerPaymentFilters(query, filters)
	if filters.Search != "" {
		term := "%" + strings.ToLower(filters.Search) + "%"
		query = query.Where(
			"LOWER(COALESCE(c.name, '')) LIKE ? OR LOWER(p.paymentMethod) LIKE ?",
			term, term,
		)
	}

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	records := make([]models.IncomeRecord, 0)
	err := query.Select(`
		c.name AS customer_name,
		p.amountReceived AS amount_received,
		p.paymentDate AS date,
		p.paymentMethod AS payment_method
	`).
		Order("p.paymentDate DESC, p.paymentId DESC").
		Offset((page - 1) * limit).
		Limit(limit).
		Scan(&records).Error
	return records, total, err
}

func (s *Service) ListTransactions(
	page int,
	limit int,
	filters TransactionFilters,
	sortOrder TransactionSort,
) ([]models.AccountingHistoryRecord, int64, error) {
	if sortOrder != SortRecent && sortOrder != SortOldest {
		return nil, 0, fmt.Errorf("invalid transaction sort order")
	}
	unionQuery, args := accountingHistoryUnion(filters)
	var total int64
	if err := s.db.Raw(
		"SELECT COUNT(*) AS record_count FROM ("+unionQuery+") AS accounting_history",
		args...,
	).Scan(&total).Error; err != nil {
		return nil, 0, err
	}

	direction := "DESC"
	if sortOrder == SortOldest {
		direction = "ASC"
	}
	query := fmt.Sprintf(`
		SELECT transaction_type, transaction_date, particulars, customer_name,
			description, payment_method, amount, transaction_id, customer_id, payment_id
		FROM (%s) AS accounting_history
		ORDER BY transaction_date %s, transaction_type ASC,
			COALESCE(CAST(payment_id AS UNSIGNED), CAST(transaction_id AS UNSIGNED)) %s
		LIMIT ? OFFSET ?
	`, unionQuery, direction, direction)
	queryArgs := append(append([]any{}, args...), limit, (page-1)*limit)
	records := make([]models.AccountingHistoryRecord, 0)
	err := s.db.Raw(query, queryArgs...).Scan(&records).Error
	return records, total, err
}

func accountingHistoryUnion(filters TransactionFilters) (string, []any) {
	incomeWhere := []string{"p.amountReceived > 0"}
	expenseWhere := []string{"t.transactionType = ?"}
	incomeArgs := make([]any, 0, 2)
	expenseArgs := []any{"expense"}
	if filters.StartDate != nil {
		start := filters.StartDate.Format("2006-01-02")
		incomeWhere = append(incomeWhere, "p.paymentDate >= ?")
		expenseWhere = append(expenseWhere, "t.transactionDate >= ?")
		incomeArgs = append(incomeArgs, start)
		expenseArgs = append(expenseArgs, start)
	}
	if filters.EndDate != nil {
		end := filters.EndDate.Format("2006-01-02")
		incomeWhere = append(incomeWhere, "p.paymentDate <= ?")
		expenseWhere = append(expenseWhere, "t.transactionDate <= ?")
		incomeArgs = append(incomeArgs, end)
		expenseArgs = append(expenseArgs, end)
	}
	args := append(incomeArgs, expenseArgs...)
	return `
		SELECT
			'income' AS transaction_type,
			p.paymentDate AS transaction_date,
			'Customer Payment' AS particulars,
			c.name AS customer_name,
			'Payment received' AS description,
			p.paymentMethod AS payment_method,
			CAST(p.amountReceived AS CHAR) AS amount,
			CAST(NULL AS CHAR) AS transaction_id,
			p.customerId AS customer_id,
			CAST(p.paymentId AS CHAR) AS payment_id
		FROM customer_payments AS p
		LEFT JOIN customer AS c ON c.customerId = p.customerId
		WHERE ` + strings.Join(incomeWhere, " AND ") + `
		UNION ALL
		SELECT
			'expense' AS transaction_type,
			t.transactionDate AS transaction_date,
			t.expenseCategory AS particulars,
			CAST(NULL AS CHAR) AS customer_name,
			t.description,
			t.paymentMethod AS payment_method,
			CAST(t.amount AS CHAR) AS amount,
			CAST(t.transactionId AS CHAR) AS transaction_id,
			CAST(NULL AS SIGNED) AS customer_id,
			CAST(NULL AS CHAR) AS payment_id
		FROM accounting_transactions AS t
		WHERE ` + strings.Join(expenseWhere, " AND "), args
}

func (s *Service) ListExpenses(
	page int,
	limit int,
	filters TransactionFilters,
) ([]models.ExpenseRecord, int64, error) {
	query := s.db.Table("accounting_transactions AS t").
		Joins("LEFT JOIN users AS u ON u.id = t.createdBy").
		Where("t.transactionType = ?", "expense")
	query = applyTransactionFilters(query, filters)
	if filters.Category != "" {
		query = query.Where("t.expenseCategory = ?", filters.Category)
	}
	if filters.Search != "" {
		term := "%" + strings.ToLower(filters.Search) + "%"
		query = query.Where(
			"LOWER(t.description) LIKE ? OR LOWER(t.expenseCategory) LIKE ? OR LOWER(t.paymentMethod) LIKE ?",
			term, term, term,
		)
	}

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	records := make([]models.ExpenseRecord, 0)
	err := query.Select(`
		t.transactionId AS transaction_id,
		t.expenseCategory AS category,
		t.description,
		CAST(t.amount AS CHAR) AS amount,
		t.transactionDate AS date,
		t.paymentMethod AS payment_method,
		u.full_name AS created_by_name,
		t.createdAt AS created_at
	`).
		Order("t.transactionDate DESC, t.transactionId DESC").
		Offset((page - 1) * limit).
		Limit(limit).
		Scan(&records).Error
	return records, total, err
}

func (s *Service) GetExpense(id uint64) (models.ExpenseRecord, error) {
	var record models.ExpenseRecord
	err := s.db.Table("accounting_transactions AS t").
		Select(`
			t.transactionId AS transaction_id,
			t.expenseCategory AS category,
			t.description,
			CAST(t.amount AS CHAR) AS amount,
			t.transactionDate AS date,
			t.paymentMethod AS payment_method,
			u.full_name AS created_by_name,
			t.createdAt AS created_at
		`).
		Joins("LEFT JOIN users AS u ON u.id = t.createdBy").
		Where("t.transactionId = ? AND t.transactionType = ?", id, "expense").
		Scan(&record).Error
	if err == nil && record.TransactionID == 0 {
		err = gorm.ErrRecordNotFound
	}
	return record, err
}

func ValidateExpenseInput(input ExpenseInput) error {
	if input.Amount <= 0 || input.Amount > maxExpenseAmount {
		return fmt.Errorf("amount must be greater than zero and fit DECIMAL(12,2)")
	}
	if !IsValidExpenseCategory(input.Category) {
		return fmt.Errorf("category is invalid")
	}
	if strings.TrimSpace(input.Description) == "" ||
		len(input.Description) > 65535 ||
		!utf8.ValidString(input.Description) {
		return fmt.Errorf("description is required and must fit the database text column")
	}
	if input.Date.IsZero() {
		return fmt.Errorf("date is required")
	}
	if !IsValidPaymentMethod(input.PaymentMethod) {
		return fmt.Errorf("payment method is invalid")
	}
	return nil
}

func IsValidExpenseCategory(category string) bool {
	switch category {
	case "Site Expenses", "Office Expenses", "Employee Salary",
		"Maintenance & Repairs", "Travel & Conveyance", "Other":
		return true
	default:
		return false
	}
}

func IsValidPaymentMethod(method string) bool {
	switch method {
	case "Cash", "UPI", "Bank Transfer", "Cheque", "Other":
		return true
	default:
		return false
	}
}

func (s *Service) CreateExpense(input ExpenseInput, createdBy uint64) (models.ExpenseRecord, error) {
	if err := ValidateExpenseInput(input); err != nil {
		return models.ExpenseRecord{}, err
	}
	creatorID := createdBy
	transaction := models.AccountingTransaction{
		TransactionType: "expense",
		Amount:          input.Amount,
		ExpenseCategory: input.Category,
		Description:     strings.TrimSpace(input.Description),
		TransactionDate: dateOnly(input.Date),
		PaymentMethod:   input.PaymentMethod,
		CreatedBy:       &creatorID,
	}
	if err := s.db.Create(&transaction).Error; err != nil {
		return models.ExpenseRecord{}, err
	}
	return s.GetExpense(transaction.TransactionID)
}

func (s *Service) UpdateExpense(id uint64, input ExpenseInput) (models.ExpenseRecord, error) {
	if err := ValidateExpenseInput(input); err != nil {
		return models.ExpenseRecord{}, err
	}
	var transaction models.AccountingTransaction
	if err := s.db.Where("transactionId = ? AND transactionType = ?", id, "expense").
		First(&transaction).Error; err != nil {
		return models.ExpenseRecord{}, err
	}
	if err := s.db.Model(&transaction).Updates(map[string]any{
		"amount":          input.Amount,
		"expenseCategory": input.Category,
		"description":     strings.TrimSpace(input.Description),
		"transactionDate": dateOnly(input.Date),
		"paymentMethod":   input.PaymentMethod,
	}).Error; err != nil {
		return models.ExpenseRecord{}, err
	}
	return s.GetExpense(id)
}

func (s *Service) DeleteExpense(id uint64) error {
	var transaction models.AccountingTransaction
	if err := s.db.Where("transactionId = ? AND transactionType = ?", id, "expense").
		First(&transaction).Error; err != nil {
		return err
	}
	return s.db.Delete(&transaction).Error
}

func (s *Service) Summary(filters TransactionFilters) (models.AccountingSummary, error) {
	incomeQuery := s.db.Table("customer_payments")
	incomeQuery = incomeQuery.Where("amountReceived > 0")
	if filters.StartDate != nil {
		incomeQuery = incomeQuery.Where("paymentDate >= ?", filters.StartDate.Format("2006-01-02"))
	}
	if filters.EndDate != nil {
		incomeQuery = incomeQuery.Where("paymentDate <= ?", filters.EndDate.Format("2006-01-02"))
	}

	var incomeAggregate struct {
		Total string `gorm:"column:total"`
		Count int64  `gorm:"column:record_count"`
	}
	if err := incomeQuery.Select(`
		CAST(COALESCE(SUM(amountReceived), 0) AS CHAR) AS total,
		COUNT(*) AS record_count
	`).Scan(&incomeAggregate).Error; err != nil {
		return models.AccountingSummary{}, err
	}

	expenseQuery := s.db.Table("accounting_transactions").Where("transactionType = ?", "expense")
	if filters.StartDate != nil {
		expenseQuery = expenseQuery.Where("transactionDate >= ?", filters.StartDate.Format("2006-01-02"))
	}
	if filters.EndDate != nil {
		expenseQuery = expenseQuery.Where("transactionDate <= ?", filters.EndDate.Format("2006-01-02"))
	}
	var expenseAggregate struct {
		Total string `gorm:"column:total"`
		Count int64  `gorm:"column:record_count"`
	}
	err := expenseQuery.Select(`
		CAST(COALESCE(SUM(amount), 0) AS CHAR) AS total,
		COUNT(*) AS record_count
	`).Scan(&expenseAggregate).Error
	if err != nil {
		return models.AccountingSummary{}, err
	}

	income, err := models.ParseMoney(incomeAggregate.Total)
	if err != nil {
		return models.AccountingSummary{}, fmt.Errorf("parse customer payment total: %w", err)
	}
	expenses, err := models.ParseMoney(expenseAggregate.Total)
	if err != nil {
		return models.AccountingSummary{}, fmt.Errorf("parse expense total: %w", err)
	}
	incomeCents, expenseCents := int64(income), int64(expenses)
	if expenseCents > 0 && incomeCents < math.MinInt64+expenseCents {
		return models.AccountingSummary{}, fmt.Errorf("accounting balance exceeds the supported range")
	}
	netBalance := incomeCents - expenseCents
	return models.AccountingSummary{
		TotalIncome:   income.String(),
		TotalExpenses: expenses.String(),
		NetBalance:    models.Money(netBalance).String(),
		IncomeCount:   incomeAggregate.Count,
		ExpenseCount:  expenseAggregate.Count,
	}, nil
}

func applyCustomerPaymentFilters(query *gorm.DB, filters TransactionFilters) *gorm.DB {
	if filters.StartDate != nil {
		query = query.Where("p.paymentDate >= ?", filters.StartDate.Format("2006-01-02"))
	}
	if filters.EndDate != nil {
		query = query.Where("p.paymentDate <= ?", filters.EndDate.Format("2006-01-02"))
	}
	return query
}

func applyTransactionFilters(query *gorm.DB, filters TransactionFilters) *gorm.DB {
	if filters.StartDate != nil {
		query = query.Where("t.transactionDate >= ?", filters.StartDate.Format("2006-01-02"))
	}
	if filters.EndDate != nil {
		query = query.Where("t.transactionDate <= ?", filters.EndDate.Format("2006-01-02"))
	}
	return query
}

func dateOnly(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}
