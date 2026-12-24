package models

import "time"

type AccountingTransaction struct {
	TransactionID   uint64    `json:"transaction_id" gorm:"column:transactionId;type:bigint unsigned;primaryKey;autoIncrement"`
	TransactionType string    `json:"transaction_type" gorm:"column:transactionType;type:varchar(16);not null;default:expense"`
	Amount          Money     `json:"amount" gorm:"column:amount;type:decimal(12,2);not null"`
	ExpenseCategory string    `json:"category" gorm:"column:expenseCategory;type:varchar(50);not null"`
	Description     string    `json:"description" gorm:"column:description;type:text;not null"`
	TransactionDate time.Time `json:"date" gorm:"column:transactionDate;type:date;not null"`
	PaymentMethod   string    `json:"payment_method" gorm:"column:paymentMethod;type:varchar(32);not null"`
	CreatedBy       *uint64   `json:"-" gorm:"column:createdBy;type:bigint unsigned"`
	CreatedAt       time.Time `json:"created_at" gorm:"column:createdAt;type:datetime(3);not null"`
}

func (AccountingTransaction) TableName() string {
	return "accounting_transactions"
}

type IncomeRecord struct {
	CustomerName   *string   `json:"customer_name"`
	AmountReceived Money     `json:"amount_received"`
	PaymentDate    time.Time `json:"date" gorm:"column:date"`
	PaymentMethod  string    `json:"payment_method"`
}

type AccountingHistoryRecord struct {
	Type          string    `json:"type" gorm:"column:transaction_type"`
	Date          time.Time `json:"date" gorm:"column:transaction_date"`
	Particulars   string    `json:"particulars" gorm:"column:particulars"`
	CustomerName  *string   `json:"customer_name" gorm:"column:customer_name"`
	Description   string    `json:"description" gorm:"column:description"`
	PaymentMethod string    `json:"payment_method" gorm:"column:payment_method"`
	Amount        Money     `json:"amount" gorm:"column:amount"`
	TransactionID *string   `json:"transaction_id,omitempty" gorm:"column:transaction_id"`
	CustomerID    *int32    `json:"customer_id,omitempty" gorm:"column:customer_id"`
	PaymentID     *string   `json:"payment_id,omitempty" gorm:"column:payment_id"`
}

type ExpenseRecord struct {
	TransactionID uint64    `json:"transaction_id"`
	Amount        Money     `json:"amount"`
	Category      string    `json:"category"`
	Description   string    `json:"description"`
	ExpenseDate   time.Time `json:"date" gorm:"column:date"`
	PaymentMethod string    `json:"payment_method"`
	CreatedByName *string   `json:"created_by_name"`
	CreatedAt     time.Time `json:"created_at"`
}

type AccountingSummary struct {
	TotalIncome   string `json:"total_income"`
	TotalExpenses string `json:"total_expenses"`
	NetBalance    string `json:"net_balance"`
	IncomeCount   int64  `json:"income_count"`
	ExpenseCount  int64  `json:"expense_count"`
}
