package models

import "time"

type AccountingAccount struct {
	AccountID       uint64    `json:"account_id" gorm:"column:accountId;type:bigint unsigned;primaryKey;autoIncrement"`
	AccountCode     string    `json:"account_code" gorm:"column:accountCode;type:varchar(32);not null;uniqueIndex:uq_accounting_accounts_code"`
	AccountName     string    `json:"account_name" gorm:"column:accountName;type:varchar(120);not null"`
	AccountType     string    `json:"account_type" gorm:"column:accountType;type:enum('asset','liability','equity','income','expense');not null;index:idx_accounting_accounts_type_active,priority:1"`
	AccountSubtype  string    `json:"account_subtype" gorm:"column:accountSubtype;type:varchar(32);not null;default:other"`
	ParentAccountID *uint64   `json:"parent_account_id,omitempty" gorm:"column:parentAccountId;type:bigint unsigned;index:idx_accounting_accounts_parent"`
	Description     string    `json:"description" gorm:"column:description;type:varchar(500);not null;default:''"`
	IsSystem        bool      `json:"is_system" gorm:"column:isSystem;type:boolean;not null;default:false"`
	IsActive        bool      `json:"is_active" gorm:"column:isActive;type:boolean;not null;default:true;index:idx_accounting_accounts_type_active,priority:2"`
	CreatedBy       *uint64   `json:"-" gorm:"column:createdBy;type:bigint unsigned"`
	UpdatedBy       *uint64   `json:"-" gorm:"column:updatedBy;type:bigint unsigned"`
	CreatedAt       time.Time `json:"created_at" gorm:"column:createdAt;type:datetime(3);not null"`
	UpdatedAt       time.Time `json:"updated_at" gorm:"column:updatedAt;type:datetime(3);not null"`
}

func (AccountingAccount) TableName() string {
	return "accounting_accounts"
}

type AccountingVoucher struct {
	VoucherID               uint64     `json:"-" gorm:"column:voucherId;type:bigint unsigned;primaryKey;autoIncrement"`
	VoucherType             string     `json:"voucher_type" gorm:"column:voucherType;type:enum('expense','income','receipt','payment','contra','journal','opening','adjustment');not null;uniqueIndex:uq_accounting_vouchers_number,priority:1;index:idx_accounting_vouchers_date_status,priority:3"`
	VoucherNumber           string     `json:"voucher_number" gorm:"column:voucherNumber;type:varchar(40);not null;uniqueIndex:uq_accounting_vouchers_number,priority:3"`
	FinancialYearStart      time.Time  `json:"financial_year_start" gorm:"column:financialYearStart;type:date;not null;uniqueIndex:uq_accounting_vouchers_number,priority:2"`
	VoucherDate             time.Time  `json:"voucher_date" gorm:"column:voucherDate;type:date;not null;index:idx_accounting_vouchers_date_status,priority:1"`
	Description             string     `json:"description" gorm:"column:description;type:text;not null"`
	Remarks                 string     `json:"remarks" gorm:"column:remarks;type:text;not null"`
	Status                  string     `json:"status" gorm:"column:status;type:enum('draft','posted','reversed');not null;default:draft;index:idx_accounting_vouchers_date_status,priority:2"`
	SourceBillID            *int32     `json:"-" gorm:"column:sourceBillId;type:int;uniqueIndex:uq_accounting_vouchers_bill_revision,priority:1"`
	SourceCustomerPaymentID *uint64    `json:"-" gorm:"column:sourceCustomerPaymentId;type:bigint unsigned;uniqueIndex:uq_accounting_vouchers_payment_revision,priority:1"`
	SourceRevision          uint32     `json:"-" gorm:"column:sourceRevision;type:int unsigned;not null;default:1;uniqueIndex:uq_accounting_vouchers_bill_revision,priority:2;uniqueIndex:uq_accounting_vouchers_payment_revision,priority:2"`
	SourceHash              *string    `json:"-" gorm:"column:sourceHash;type:char(64)"`
	RequestKey              *string    `json:"-" gorm:"column:requestKey;type:varchar(64);uniqueIndex:uq_accounting_vouchers_request_key"`
	RequestHash             *string    `json:"-" gorm:"column:requestHash;type:char(64)"`
	ReversesVoucherID       *uint64    `json:"-" gorm:"column:reversesVoucherId;type:bigint unsigned;uniqueIndex:uq_accounting_vouchers_reversal"`
	CreatedBy               *uint64    `json:"-" gorm:"column:createdBy;type:bigint unsigned"`
	UpdatedBy               *uint64    `json:"-" gorm:"column:updatedBy;type:bigint unsigned"`
	PostedBy                *uint64    `json:"-" gorm:"column:postedBy;type:bigint unsigned"`
	PostedAt                *time.Time `json:"posted_at,omitempty" gorm:"column:postedAt;type:datetime(3)"`
	CreatedAt               time.Time  `json:"created_at" gorm:"column:createdAt;type:datetime(3);not null"`
	UpdatedAt               time.Time  `json:"updated_at" gorm:"column:updatedAt;type:datetime(3);not null"`
}

func (AccountingVoucher) TableName() string {
	return "accounting_vouchers"
}

type AccountingVoucherLine struct {
	LineID      uint64 `json:"-" gorm:"column:lineId;type:bigint unsigned;primaryKey;autoIncrement"`
	VoucherID   uint64 `json:"-" gorm:"column:voucherId;type:bigint unsigned;not null;uniqueIndex:uq_accounting_voucher_lines_number,priority:1;index:idx_accounting_voucher_lines_account,priority:2"`
	LineNumber  uint32 `json:"line_number" gorm:"column:lineNumber;type:int unsigned;not null;uniqueIndex:uq_accounting_voucher_lines_number,priority:2"`
	AccountID   uint64 `json:"account_id" gorm:"column:accountId;type:bigint unsigned;not null;index:idx_accounting_voucher_lines_account,priority:1"`
	Description string `json:"description" gorm:"column:description;type:varchar(500);not null;default:''"`
	Debit       Money  `json:"debit" gorm:"column:debit;type:decimal(15,2);not null;default:0.00"`
	Credit      Money  `json:"credit" gorm:"column:credit;type:decimal(15,2);not null;default:0.00"`
}

func (AccountingVoucherLine) TableName() string {
	return "accounting_voucher_lines"
}

type AccountingVoucherSequence struct {
	VoucherType        string    `json:"-" gorm:"column:voucherType;type:varchar(16);primaryKey"`
	FinancialYearStart time.Time `json:"-" gorm:"column:financialYearStart;type:date;primaryKey"`
	LastNumber         uint64    `json:"-" gorm:"column:lastNumber;type:bigint unsigned;not null;default:0"`
}

func (AccountingVoucherSequence) TableName() string {
	return "accounting_voucher_sequences"
}

type AccountingExpenseDetails struct {
	VoucherID           uint64  `json:"-" gorm:"column:voucherId;type:bigint unsigned;primaryKey"`
	ExpenseAccountID    uint64  `json:"expense_account_id" gorm:"column:expenseAccountId;type:bigint unsigned;not null"`
	SettlementAccountID uint64  `json:"settlement_account_id" gorm:"column:settlementAccountId;type:bigint unsigned;not null"`
	PaymentMode         string  `json:"payment_mode" gorm:"column:paymentMode;type:enum('Cash','UPI','Bank Transfer','Cheque','Other');not null"`
	VendorName          *string `json:"vendor_name,omitempty" gorm:"column:vendorName;type:varchar(250)"`
	InvoiceNumber       *string `json:"invoice_number,omitempty" gorm:"column:invoiceNumber;type:varchar(100)"`
	BaseAmount          Money   `json:"base_amount" gorm:"column:baseAmount;type:decimal(15,2);not null"`
	GSTAmount           Money   `json:"gst_amount" gorm:"column:gstAmount;type:decimal(15,2);not null;default:0.00"`
	Remarks             string  `json:"remarks" gorm:"column:remarks;type:text;not null"`
}

func (AccountingExpenseDetails) TableName() string {
	return "accounting_expense_details"
}

type AccountingIncomeDetails struct {
	VoucherID          uint64  `json:"-" gorm:"column:voucherId;type:bigint unsigned;primaryKey"`
	IncomeAccountID    uint64  `json:"income_account_id" gorm:"column:incomeAccountId;type:bigint unsigned;not null"`
	ReceivingAccountID uint64  `json:"receiving_account_id" gorm:"column:receivingAccountId;type:bigint unsigned;not null"`
	ReceivedThrough    string  `json:"received_through" gorm:"column:receivedThrough;type:enum('Cash','UPI','Bank Transfer','Cheque','Other');not null"`
	ReceivedFrom       *string `json:"received_from,omitempty" gorm:"column:receivedFrom;type:varchar(250)"`
	ReferenceNumber    *string `json:"reference_number,omitempty" gorm:"column:referenceNumber;type:varchar(100)"`
	BaseAmount         Money   `json:"base_amount" gorm:"column:baseAmount;type:decimal(15,2);not null"`
	GSTAmount          Money   `json:"gst_amount" gorm:"column:gstAmount;type:decimal(15,2);not null;default:0.00"`
	Remarks            string  `json:"remarks" gorm:"column:remarks;type:text;not null"`
}

func (AccountingIncomeDetails) TableName() string {
	return "accounting_income_details"
}

type AccountingTransferDetails struct {
	VoucherID     uint64 `json:"-" gorm:"column:voucherId;type:bigint unsigned;primaryKey"`
	FromAccountID uint64 `json:"from_account_id" gorm:"column:fromAccountId;type:bigint unsigned;not null"`
	ToAccountID   uint64 `json:"to_account_id" gorm:"column:toAccountId;type:bigint unsigned;not null"`
	Amount        Money  `json:"amount" gorm:"column:amount;type:decimal(15,2);not null"`
	Remarks       string `json:"remarks" gorm:"column:remarks;type:text;not null"`
}

func (AccountingTransferDetails) TableName() string {
	return "accounting_transfer_details"
}

type AccountingPaymentMethodAccount struct {
	PaymentMethod string    `json:"payment_method" gorm:"column:paymentMethod;type:varchar(32);primaryKey"`
	AccountID     uint64    `json:"account_id" gorm:"column:accountId;type:bigint unsigned;not null"`
	UpdatedBy     *uint64   `json:"-" gorm:"column:updatedBy;type:bigint unsigned"`
	UpdatedAt     time.Time `json:"updated_at" gorm:"column:updatedAt;type:datetime(3);not null"`
}

func (AccountingPaymentMethodAccount) TableName() string {
	return "accounting_payment_method_accounts"
}

type AccountingAuditLog struct {
	AuditID   uint64    `json:"-" gorm:"column:auditId;type:bigint unsigned;primaryKey;autoIncrement"`
	VoucherID *uint64   `json:"-" gorm:"column:voucherId;type:bigint unsigned;index:idx_accounting_audit_voucher"`
	AccountID *uint64   `json:"-" gorm:"column:accountId;type:bigint unsigned;index:idx_accounting_audit_account"`
	Action    string    `json:"action" gorm:"column:action;type:varchar(32);not null"`
	ActorID   *uint64   `json:"-" gorm:"column:actorId;type:bigint unsigned"`
	OldValues *string   `json:"-" gorm:"column:oldValues;type:json"`
	NewValues *string   `json:"-" gorm:"column:newValues;type:json"`
	CreatedAt time.Time `json:"created_at" gorm:"column:createdAt;type:datetime(3);not null"`
}

func (AccountingAuditLog) TableName() string {
	return "accounting_audit_log"
}
