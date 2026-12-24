package accounting

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"math/big"
	"regexp"
	"strings"
	"time"

	"billing-app/models"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrAccountNotFound        = errors.New("account not found")
	ErrAccountInUse           = errors.New("account is used by a voucher")
	ErrProtectedAccount       = errors.New("system account cannot be deleted or retyped")
	ErrInvalidAccount         = errors.New("invalid accounting account")
	ErrInvalidVoucher         = errors.New("invalid accounting voucher")
	ErrVoucherNotFound        = errors.New("voucher not found")
	ErrVoucherNotDraft        = errors.New("only draft vouchers can be changed or posted")
	ErrVoucherNotPosted       = errors.New("only posted vouchers can be reversed")
	ErrVoucherAlreadyReversed = errors.New("voucher has already been reversed")
	ErrVoucherSourceManaged   = errors.New("source vouchers must be corrected in the originating module")
	ErrVoucherUnbalanced      = errors.New("voucher debits and credits must be equal and positive")
	ErrIdempotencyConflict    = errors.New("idempotency key was already used for a different request")
	ErrPaymentMappingMissing  = errors.New("customer payment method has no active accounting account mapping")
	ErrBillRevenueDuplicate   = errors.New("bill revenue must not be recorded as manual income")
)

var accountCodePattern = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{1,31}$`)

const maxAccountingAmountCents int64 = 999_999_999_999_999

type VoucherLineInput struct {
	AccountID   uint64       `json:"account_id"`
	Description string       `json:"description"`
	Debit       models.Money `json:"debit"`
	Credit      models.Money `json:"credit"`
}

type VoucherInput struct {
	VoucherType     string                            `json:"voucher_type"`
	VoucherDate     time.Time                         `json:"voucher_date"`
	Description     string                            `json:"description"`
	Remarks         string                            `json:"remarks"`
	Status          string                            `json:"status"`
	Lines           []VoucherLineInput                `json:"lines"`
	ExpenseDetails  *models.AccountingExpenseDetails  `json:"expense_details,omitempty"`
	IncomeDetails   *models.AccountingIncomeDetails   `json:"income_details,omitempty"`
	TransferDetails *models.AccountingTransferDetails `json:"transfer_details,omitempty"`
	IdempotencyKey  string                            `json:"-"`
	RequestHash     string                            `json:"-"`
}

type VoucherRecord struct {
	models.AccountingVoucher
	Lines           []VoucherLineRecord               `json:"lines"`
	ExpenseDetails  *models.AccountingExpenseDetails  `json:"expense_details,omitempty"`
	IncomeDetails   *models.AccountingIncomeDetails   `json:"income_details,omitempty"`
	TransferDetails *models.AccountingTransferDetails `json:"transfer_details,omitempty"`
	SourceModule    string                            `json:"source_module,omitempty"`
}

type VoucherLineRecord struct {
	LineNumber  uint32       `json:"line_number"`
	AccountID   uint64       `json:"account_id"`
	AccountCode string       `json:"account_code"`
	AccountName string       `json:"account_name"`
	AccountType string       `json:"account_type"`
	Description string       `json:"description"`
	Debit       models.Money `json:"debit"`
	Credit      models.Money `json:"credit"`
}

type AccountInput struct {
	AccountCode     string  `json:"account_code"`
	AccountName     string  `json:"account_name"`
	AccountType     string  `json:"account_type"`
	AccountSubtype  string  `json:"account_subtype"`
	ParentAccountID *uint64 `json:"parent_account_id"`
	Description     string  `json:"description"`
}

type AccountUpdate struct {
	AccountName     *string `json:"account_name"`
	AccountSubtype  *string `json:"account_subtype"`
	ParentAccountID *uint64 `json:"parent_account_id"`
	Description     *string `json:"description"`
	IsActive        *bool   `json:"is_active"`
}

type ExpenseVoucherInput struct {
	VoucherDate         time.Time    `json:"voucher_date"`
	Description         string       `json:"description"`
	BaseAmount          models.Money `json:"base_amount"`
	GSTAmount           models.Money `json:"gst_amount"`
	ExpenseAccountID    uint64       `json:"expense_account_id"`
	SettlementAccountID uint64       `json:"settlement_account_id"`
	PaymentMode         string       `json:"payment_mode"`
	VendorName          *string      `json:"vendor_name"`
	InvoiceNumber       *string      `json:"invoice_number"`
	Remarks             string       `json:"remarks"`
	Status              string       `json:"status"`
	IdempotencyKey      string       `json:"-"`
}

type IncomeVoucherInput struct {
	VoucherDate        time.Time    `json:"voucher_date"`
	Description        string       `json:"description"`
	BaseAmount         models.Money `json:"base_amount"`
	GSTAmount          models.Money `json:"gst_amount"`
	IncomeAccountID    uint64       `json:"income_account_id"`
	ReceivingAccountID uint64       `json:"receiving_account_id"`
	ReceivedThrough    string       `json:"received_through"`
	ReceivedFrom       *string      `json:"received_from"`
	ReferenceNumber    *string      `json:"reference_number"`
	Remarks            string       `json:"remarks"`
	Status             string       `json:"status"`
	IdempotencyKey     string       `json:"-"`
}

type TransferVoucherInput struct {
	VoucherDate    time.Time    `json:"voucher_date"`
	Description    string       `json:"description"`
	FromAccountID  uint64       `json:"from_account_id"`
	ToAccountID    uint64       `json:"to_account_id"`
	Amount         models.Money `json:"amount"`
	Remarks        string       `json:"remarks"`
	Status         string       `json:"status"`
	IdempotencyKey string       `json:"-"`
}

func (s *Service) ListAccounts(activeOnly bool, accountType string) ([]models.AccountingAccount, error) {
	query := s.db.Model(&models.AccountingAccount{})
	if activeOnly {
		query = query.Where("isActive = ?", true)
	}
	if accountType != "" {
		if !validAccountType(accountType) {
			return nil, ErrInvalidAccount
		}
		query = query.Where("accountType = ?", accountType)
	}
	var accounts []models.AccountingAccount
	err := query.Order("accountCode ASC").Find(&accounts).Error
	return accounts, err
}

func (s *Service) CreateAccount(input AccountInput, actorID uint64) (models.AccountingAccount, error) {
	input.AccountCode = strings.ToUpper(strings.TrimSpace(input.AccountCode))
	input.AccountName = strings.TrimSpace(input.AccountName)
	input.AccountType = strings.ToLower(strings.TrimSpace(input.AccountType))
	input.AccountSubtype = strings.ToLower(strings.TrimSpace(input.AccountSubtype))
	input.Description = strings.TrimSpace(input.Description)
	if !accountCodePattern.MatchString(input.AccountCode) ||
		input.AccountName == "" || len(input.AccountName) > 120 ||
		!validAccountType(input.AccountType) || input.AccountSubtype == "" ||
		len(input.AccountSubtype) > 32 || len(input.Description) > 500 {
		return models.AccountingAccount{}, ErrInvalidAccount
	}
	creatorID := actorID
	account := models.AccountingAccount{
		AccountCode: input.AccountCode, AccountName: input.AccountName,
		AccountType: input.AccountType, AccountSubtype: input.AccountSubtype,
		ParentAccountID: input.ParentAccountID, Description: input.Description,
		IsActive: true, CreatedBy: &creatorID, UpdatedBy: &creatorID,
	}
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := validateAccountParent(tx, account.ParentAccountID, account.AccountType); err != nil {
			return err
		}
		if err := tx.Create(&account).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, nil, &account.AccountID, "account_created", actorID, nil, accountAuditSnapshot(account))
	})
	return account, err
}

func (s *Service) UpdateAccount(accountID uint64, input AccountUpdate, actorID uint64) (models.AccountingAccount, error) {
	var account models.AccountingAccount
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&account, accountID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrAccountNotFound
			}
			return err
		}
		old := accountAuditSnapshot(account)
		if input.AccountName != nil {
			name := strings.TrimSpace(*input.AccountName)
			if name == "" || len(name) > 120 {
				return ErrInvalidAccount
			}
			account.AccountName = name
		}
		if input.AccountSubtype != nil {
			subtype := strings.ToLower(strings.TrimSpace(*input.AccountSubtype))
			if subtype == "" || len(subtype) > 32 {
				return ErrInvalidAccount
			}
			account.AccountSubtype = subtype
		}
		if input.ParentAccountID != nil {
			if *input.ParentAccountID == account.AccountID {
				return ErrInvalidAccount
			}
			if err := validateAccountParent(tx, input.ParentAccountID, account.AccountType); err != nil {
				return err
			}
			account.ParentAccountID = input.ParentAccountID
		}
		if input.Description != nil {
			description := strings.TrimSpace(*input.Description)
			if len(description) > 500 {
				return ErrInvalidAccount
			}
			account.Description = description
		}
		if input.IsActive != nil {
			account.IsActive = *input.IsActive
		}
		updatedBy := actorID
		account.UpdatedBy = &updatedBy
		if err := tx.Save(&account).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, nil, &account.AccountID, "account_updated", actorID, old, accountAuditSnapshot(account))
	})
	return account, err
}

func (s *Service) DeleteAccount(accountID, actorID uint64) error {
	return s.db.Transaction(func(tx *gorm.DB) error {
		var account models.AccountingAccount
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&account, accountID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrAccountNotFound
			}
			return err
		}
		if account.IsSystem {
			return ErrProtectedAccount
		}
		old := accountAuditSnapshot(account)
		account.IsActive = false
		updatedBy := actorID
		account.UpdatedBy = &updatedBy
		if err := tx.Save(&account).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, nil, &account.AccountID, "account_archived", actorID, old, accountAuditSnapshot(account))
	})
}

func (s *Service) CreateVoucher(input VoucherInput, actorID uint64) (VoucherRecord, bool, error) {
	input.VoucherType = strings.ToLower(strings.TrimSpace(input.VoucherType))
	input.Status = strings.ToLower(strings.TrimSpace(input.Status))
	input.Description = strings.TrimSpace(input.Description)
	if !validVoucherType(input.VoucherType) ||
		(input.Status != "draft" && input.Status != "posted") ||
		input.Description == "" || len(input.Description) > 65535 ||
		input.IdempotencyKey == "" || len(input.IdempotencyKey) > 64 ||
		input.VoucherDate.IsZero() {
		return VoucherRecord{}, false, ErrInvalidVoucher
	}
	input.VoucherDate = dateOnly(input.VoucherDate)
	hash, err := hashVoucherInput(input)
	if err != nil {
		return VoucherRecord{}, false, err
	}
	if input.RequestHash != "" {
		hash = input.RequestHash
	}
	var record VoucherRecord
	replayed := false
	err = s.db.Transaction(func(tx *gorm.DB) error {
		record, replayed, err = createVoucherInTransaction(tx, input, actorID, hash)
		return err
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		record, replayed, err = s.idempotentVoucherReplay(input.IdempotencyKey, hash, err)
	}
	return record, replayed, err
}

func createVoucherInTransaction(
	tx *gorm.DB,
	input VoucherInput,
	actorID uint64,
	hash string,
) (VoucherRecord, bool, error) {
	var existing models.AccountingVoucher
	err := tx.Where("requestKey = ?", input.IdempotencyKey).First(&existing).Error
	if err == nil {
		if existing.RequestHash == nil || *existing.RequestHash != hash {
			return VoucherRecord{}, false, ErrIdempotencyConflict
		}
		record, err := loadVoucherRecord(tx, existing.VoucherID)
		return record, err == nil, err
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return VoucherRecord{}, false, err
	}
	if input.Status == "posted" {
		if err := validateVoucherLines(tx, input.Lines); err != nil {
			return VoucherRecord{}, false, err
		}
	} else if err := validateDraftVoucherLines(input.Lines); err != nil {
		return VoucherRecord{}, false, err
	}
	if err := validateVoucherAccounts(tx, input.Lines); err != nil {
		return VoucherRecord{}, false, err
	}
	fyStart := financialYearStart(input.VoucherDate)
	number, err := allocateVoucherNumber(tx, input.VoucherType, fyStart)
	if err != nil {
		return VoucherRecord{}, false, err
	}
	creatorID := actorID
	requestKey, requestHash := input.IdempotencyKey, hash
	voucher := models.AccountingVoucher{
		VoucherType: input.VoucherType, VoucherNumber: number,
		FinancialYearStart: fyStart, VoucherDate: input.VoucherDate,
		Description: input.Description, Remarks: input.Remarks,
		Status: "draft", CreatedBy: &creatorID, UpdatedBy: &creatorID,
		RequestKey: &requestKey, RequestHash: &requestHash,
	}
	if err := tx.Create(&voucher).Error; err != nil {
		return VoucherRecord{}, false, err
	}
	if err := replaceVoucherLines(tx, voucher.VoucherID, input.Lines); err != nil {
		return VoucherRecord{}, false, err
	}
	if err := addAccountingAudit(tx, &voucher.VoucherID, nil, "voucher_created", actorID, nil, voucherAuditSnapshot(voucher)); err != nil {
		return VoucherRecord{}, false, err
	}
	if input.Status == "posted" {
		if err := postVoucher(tx, &voucher, actorID); err != nil {
			return VoucherRecord{}, false, err
		}
	}
	record, err := loadVoucherRecord(tx, voucher.VoucherID)
	return record, false, err
}

func (s *Service) CreateExpenseVoucher(input ExpenseVoucherInput, actorID uint64) (VoucherRecord, bool, error) {
	input.Description = strings.TrimSpace(input.Description)
	input.Status = strings.ToLower(strings.TrimSpace(input.Status))
	if input.Description == "" || len(input.Description) > 65535 ||
		input.BaseAmount <= 0 || input.GSTAmount < 0 ||
		int64(input.BaseAmount) > maxAccountingAmountCents-int64(input.GSTAmount) ||
		input.ExpenseAccountID == 0 || input.SettlementAccountID == 0 ||
		!validPaymentMode(input.PaymentMode) || input.VoucherDate.IsZero() ||
		(input.Status != "draft" && input.Status != "posted") ||
		input.IdempotencyKey == "" || len(input.IdempotencyKey) > 64 {
		return VoucherRecord{}, false, ErrInvalidVoucher
	}
	input.VoucherDate = dateOnly(input.VoucherDate)
	input.Remarks = strings.TrimSpace(input.Remarks)
	if input.VendorName != nil {
		trimmed := strings.TrimSpace(*input.VendorName)
		input.VendorName = optionalString(trimmed)
		if len(trimmed) > 250 {
			return VoucherRecord{}, false, ErrInvalidVoucher
		}
	}
	if input.InvoiceNumber != nil {
		trimmed := strings.TrimSpace(*input.InvoiceNumber)
		input.InvoiceNumber = optionalString(trimmed)
		if len(trimmed) > 100 {
			return VoucherRecord{}, false, ErrInvalidVoucher
		}
	}
	total := input.BaseAmount + input.GSTAmount
	lines := []VoucherLineInput{
		{AccountID: input.ExpenseAccountID, Description: input.Description, Debit: input.BaseAmount},
		{AccountID: input.SettlementAccountID, Description: "Expense payment", Credit: total},
	}
	if input.GSTAmount > 0 {
		gstAccountID, err := s.accountIDForCode("ASSET-GST-IN")
		if err != nil {
			return VoucherRecord{}, false, err
		}
		lines = append(lines, VoucherLineInput{AccountID: gstAccountID, Description: "Input GST", Debit: input.GSTAmount})
	}
	details := models.AccountingExpenseDetails{
		ExpenseAccountID: input.ExpenseAccountID, SettlementAccountID: input.SettlementAccountID,
		PaymentMode: input.PaymentMode, VendorName: input.VendorName,
		InvoiceNumber: input.InvoiceNumber, BaseAmount: input.BaseAmount,
		GSTAmount: input.GSTAmount, Remarks: input.Remarks,
	}
	requestHash, err := hashRequest(struct {
		Input ExpenseVoucherInput
		Lines []VoucherLineInput
		Total models.Money
	}{Input: input, Lines: lines, Total: total})
	if err != nil {
		return VoucherRecord{}, false, err
	}
	voucherInput := VoucherInput{
		VoucherType: "expense", VoucherDate: input.VoucherDate,
		Description: input.Description, Remarks: input.Remarks,
		Status: input.Status, Lines: lines, IdempotencyKey: input.IdempotencyKey,
		RequestHash: requestHash,
	}
	var record VoucherRecord
	replayed := false
	err = s.db.Transaction(func(tx *gorm.DB) error {
		if err := validateConfiguredAccount(tx, input.ExpenseAccountID, "expense", nil); err != nil {
			return err
		}
		if err := validateConfiguredAccount(tx, input.SettlementAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return err
		}
		var createErr error
		record, replayed, createErr = createVoucherInTransaction(tx, voucherInput, actorID, requestHash)
		if createErr != nil || replayed {
			return createErr
		}
		details.VoucherID = record.VoucherID
		if err := tx.Create(&details).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, &record.VoucherID, nil, "expense_details_created", actorID, nil, details)
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		record, replayed, err = s.idempotentVoucherReplay(input.IdempotencyKey, requestHash, err)
	}
	if err != nil {
		return VoucherRecord{}, false, err
	}
	record, err = loadVoucherRecord(s.db, record.VoucherID)
	return record, replayed, err
}

func (s *Service) CreateIncomeVoucher(input IncomeVoucherInput, actorID uint64) (VoucherRecord, bool, error) {
	input.Description = strings.TrimSpace(input.Description)
	input.Status = strings.ToLower(strings.TrimSpace(input.Status))
	input.ReceivedThrough = strings.TrimSpace(input.ReceivedThrough)
	if input.Description == "" || len(input.Description) > 65535 ||
		input.BaseAmount <= 0 || input.GSTAmount < 0 ||
		int64(input.BaseAmount) > maxAccountingAmountCents-int64(input.GSTAmount) ||
		input.IncomeAccountID == 0 || input.ReceivingAccountID == 0 ||
		!validPaymentMode(input.ReceivedThrough) || input.VoucherDate.IsZero() ||
		(input.Status != "draft" && input.Status != "posted") ||
		input.IdempotencyKey == "" || len(input.IdempotencyKey) > 64 {
		return VoucherRecord{}, false, ErrInvalidVoucher
	}
	input.VoucherDate = dateOnly(input.VoucherDate)
	input.Remarks = strings.TrimSpace(input.Remarks)
	input.ReceivedFrom = normalizeOptionalText(input.ReceivedFrom)
	input.ReferenceNumber = normalizeOptionalText(input.ReferenceNumber)
	if (input.ReceivedFrom != nil && len(*input.ReceivedFrom) > 250) ||
		(input.ReferenceNumber != nil && len(*input.ReferenceNumber) > 100) {
		return VoucherRecord{}, false, ErrInvalidVoucher
	}
	total := input.BaseAmount + input.GSTAmount
	lines := []VoucherLineInput{
		{AccountID: input.ReceivingAccountID, Description: "Income received", Debit: total},
		{AccountID: input.IncomeAccountID, Description: input.Description, Credit: input.BaseAmount},
	}
	if input.GSTAmount > 0 {
		gstAccountID, err := s.accountIDForCode("LIAB-GST")
		if err != nil {
			return VoucherRecord{}, false, err
		}
		lines = append(lines, VoucherLineInput{AccountID: gstAccountID, Description: "Output GST", Credit: input.GSTAmount})
	}
	details := models.AccountingIncomeDetails{
		IncomeAccountID: input.IncomeAccountID, ReceivingAccountID: input.ReceivingAccountID,
		ReceivedThrough: input.ReceivedThrough, ReceivedFrom: input.ReceivedFrom,
		ReferenceNumber: input.ReferenceNumber, BaseAmount: input.BaseAmount,
		GSTAmount: input.GSTAmount, Remarks: input.Remarks,
	}
	requestHash, err := hashRequest(struct {
		Input IncomeVoucherInput
		Lines []VoucherLineInput
		Total models.Money
	}{Input: input, Lines: lines, Total: total})
	if err != nil {
		return VoucherRecord{}, false, err
	}
	voucherInput := VoucherInput{
		VoucherType: "income", VoucherDate: input.VoucherDate,
		Description: input.Description, Remarks: input.Remarks,
		Status: input.Status, Lines: lines, IdempotencyKey: input.IdempotencyKey,
		RequestHash: requestHash,
	}
	var record VoucherRecord
	replayed := false
	err = s.db.Transaction(func(tx *gorm.DB) error {
		if err := validateConfiguredAccount(tx, input.IncomeAccountID, "income", nil); err != nil {
			return err
		}
		if err := validateConfiguredAccount(tx, input.ReceivingAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return err
		}
		if input.ReferenceNumber != nil {
			var billCount int64
			if err := tx.Model(&models.Bill{}).Where("billNo = ?", *input.ReferenceNumber).Count(&billCount).Error; err != nil {
				return err
			}
			if billCount > 0 {
				return ErrBillRevenueDuplicate
			}
		}
		var createErr error
		record, replayed, createErr = createVoucherInTransaction(tx, voucherInput, actorID, requestHash)
		if createErr != nil || replayed {
			return createErr
		}
		details.VoucherID = record.VoucherID
		if err := tx.Create(&details).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, &record.VoucherID, nil, "income_details_created", actorID, nil, details)
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		record, replayed, err = s.idempotentVoucherReplay(input.IdempotencyKey, requestHash, err)
	}
	if err != nil {
		return VoucherRecord{}, false, err
	}
	record, err = loadVoucherRecord(s.db, record.VoucherID)
	return record, replayed, err
}

func (s *Service) CreateTransferVoucher(input TransferVoucherInput, actorID uint64) (VoucherRecord, bool, error) {
	input.Description = strings.TrimSpace(input.Description)
	input.Status = strings.ToLower(strings.TrimSpace(input.Status))
	input.Remarks = strings.TrimSpace(input.Remarks)
	if input.Description == "" || len(input.Description) > 65535 ||
		input.Amount <= 0 || input.FromAccountID == 0 || input.ToAccountID == 0 ||
		int64(input.Amount) > maxAccountingAmountCents ||
		input.FromAccountID == input.ToAccountID || input.VoucherDate.IsZero() ||
		(input.Status != "draft" && input.Status != "posted") ||
		input.IdempotencyKey == "" || len(input.IdempotencyKey) > 64 {
		return VoucherRecord{}, false, ErrInvalidVoucher
	}
	input.VoucherDate = dateOnly(input.VoucherDate)
	lines := []VoucherLineInput{
		{AccountID: input.ToAccountID, Description: "Transfer received", Debit: input.Amount},
		{AccountID: input.FromAccountID, Description: "Transfer sent", Credit: input.Amount},
	}
	details := models.AccountingTransferDetails{
		FromAccountID: input.FromAccountID, ToAccountID: input.ToAccountID,
		Amount: input.Amount, Remarks: input.Remarks,
	}
	requestHash, err := hashRequest(struct {
		Input TransferVoucherInput
		Lines []VoucherLineInput
	}{Input: input, Lines: lines})
	if err != nil {
		return VoucherRecord{}, false, err
	}
	voucherInput := VoucherInput{
		VoucherType: "contra", VoucherDate: input.VoucherDate,
		Description: input.Description, Remarks: input.Remarks,
		Status: input.Status, Lines: lines, IdempotencyKey: input.IdempotencyKey,
		RequestHash: requestHash,
	}
	var record VoucherRecord
	replayed := false
	err = s.db.Transaction(func(tx *gorm.DB) error {
		if err := validateConfiguredAccount(tx, input.FromAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return err
		}
		if err := validateConfiguredAccount(tx, input.ToAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return err
		}
		var createErr error
		record, replayed, createErr = createVoucherInTransaction(tx, voucherInput, actorID, requestHash)
		if createErr != nil || replayed {
			return createErr
		}
		details.VoucherID = record.VoucherID
		if err := tx.Create(&details).Error; err != nil {
			return err
		}
		return addAccountingAudit(tx, &record.VoucherID, nil, "transfer_details_created", actorID, nil, details)
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		record, replayed, err = s.idempotentVoucherReplay(input.IdempotencyKey, requestHash, err)
	}
	if err != nil {
		return VoucherRecord{}, false, err
	}
	record, err = loadVoucherRecord(s.db, record.VoucherID)
	return record, replayed, err
}

func (s *Service) idempotentVoucherReplay(key, requestHash string, duplicateErr error) (VoucherRecord, bool, error) {
	var voucher models.AccountingVoucher
	if err := s.db.Where("requestKey = ?", key).First(&voucher).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return VoucherRecord{}, false, duplicateErr
		}
		return VoucherRecord{}, false, err
	}
	if voucher.RequestHash == nil || *voucher.RequestHash != requestHash {
		return VoucherRecord{}, false, ErrIdempotencyConflict
	}
	record, err := loadVoucherRecord(s.db, voucher.VoucherID)
	return record, err == nil, err
}

func (s *Service) UpdateDraftVoucher(voucherID uint64, input VoucherInput, actorID uint64) (VoucherRecord, error) {
	var record VoucherRecord
	input.Status = strings.ToLower(strings.TrimSpace(input.Status))
	if input.Status != "" && input.Status != "draft" && input.Status != "posted" {
		return VoucherRecord{}, ErrInvalidVoucher
	}
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var voucher models.AccountingVoucher
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&voucher, voucherID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrVoucherNotFound
			}
			return err
		}
		if voucher.Status != "draft" {
			return ErrVoucherNotDraft
		}
		if input.VoucherType != "" && input.VoucherType != voucher.VoucherType {
			return ErrInvalidVoucher
		}
		old := voucherAuditSnapshot(voucher)
		if !input.VoucherDate.IsZero() {
			voucher.VoucherDate = dateOnly(input.VoucherDate)
			voucher.FinancialYearStart = financialYearStart(voucher.VoucherDate)
		}
		if input.Description != "" {
			voucher.Description = strings.TrimSpace(input.Description)
		}
		input.Description = voucher.Description
		voucher.Remarks = input.Remarks
		lines, detailsAudit, err := updateVoucherDetails(tx, voucher.VoucherID, voucher.VoucherType, input)
		if err != nil {
			return err
		}
		if lines != nil {
			input.Lines = lines
		}
		if input.Status == "posted" {
			if err := validateVoucherLines(tx, input.Lines); err != nil {
				return err
			}
		} else if err := validateDraftVoucherLines(input.Lines); err != nil {
			return err
		}
		if err := validateVoucherAccounts(tx, input.Lines); err != nil {
			return err
		}
		if err := replaceVoucherLines(tx, voucher.VoucherID, input.Lines); err != nil {
			return err
		}
		updatedBy := actorID
		voucher.UpdatedBy = &updatedBy
		if err := tx.Save(&voucher).Error; err != nil {
			return err
		}
		if err := addAccountingAudit(tx, &voucher.VoucherID, nil, "draft_updated", actorID, old, voucherAuditSnapshot(voucher)); err != nil {
			return err
		}
		if detailsAudit != nil {
			if err := addAccountingAudit(tx, &voucher.VoucherID, nil, "voucher_details_updated", actorID, detailsAudit[0], detailsAudit[1]); err != nil {
				return err
			}
		}
		if input.Status == "posted" {
			if err := postVoucher(tx, &voucher, actorID); err != nil {
				return err
			}
		}
		record, err = loadVoucherRecord(tx, voucher.VoucherID)
		return err
	})
	return record, err
}

func updateVoucherDetails(
	tx *gorm.DB,
	voucherID uint64,
	voucherType string,
	input VoucherInput,
) ([]VoucherLineInput, *[2]any, error) {
	switch voucherType {
	case "expense":
		if input.ExpenseDetails == nil {
			return nil, nil, ErrInvalidVoucher
		}
		details := *input.ExpenseDetails
		if details.BaseAmount <= 0 || details.GSTAmount < 0 ||
			int64(details.BaseAmount) > maxAccountingAmountCents-int64(details.GSTAmount) ||
			!validPaymentMode(details.PaymentMode) || details.ExpenseAccountID == 0 ||
			details.SettlementAccountID == 0 || len(details.Remarks) > 65535 {
			return nil, nil, ErrInvalidVoucher
		}
		if err := validateConfiguredAccount(tx, details.ExpenseAccountID, "expense", nil); err != nil {
			return nil, nil, err
		}
		if err := validateConfiguredAccount(tx, details.SettlementAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return nil, nil, err
		}
		details.VoucherID = voucherID
		details.VendorName = normalizeOptionalText(details.VendorName)
		details.InvoiceNumber = normalizeOptionalText(details.InvoiceNumber)
		if (details.VendorName != nil && len(*details.VendorName) > 250) ||
			(details.InvoiceNumber != nil && len(*details.InvoiceNumber) > 100) {
			return nil, nil, ErrInvalidVoucher
		}
		var old models.AccountingExpenseDetails
		if err := tx.First(&old, "voucherId = ?", voucherID).Error; err != nil {
			return nil, nil, err
		}
		total := details.BaseAmount + details.GSTAmount
		lines := []VoucherLineInput{
			{AccountID: details.ExpenseAccountID, Description: input.Description, Debit: details.BaseAmount},
			{AccountID: details.SettlementAccountID, Description: "Expense payment", Credit: total},
		}
		if details.GSTAmount > 0 {
			gstAccountID, err := accountIDByCode(tx, "ASSET-GST-IN")
			if err != nil {
				return nil, nil, err
			}
			lines = append(lines, VoucherLineInput{AccountID: gstAccountID, Description: "Input GST", Debit: details.GSTAmount})
		}
		if err := tx.Save(&details).Error; err != nil {
			return nil, nil, err
		}
		audit := &[2]any{old, details}
		return lines, audit, nil
	case "income":
		if input.IncomeDetails == nil {
			return nil, nil, ErrInvalidVoucher
		}
		details := *input.IncomeDetails
		if details.BaseAmount <= 0 || details.GSTAmount < 0 ||
			int64(details.BaseAmount) > maxAccountingAmountCents-int64(details.GSTAmount) ||
			!validPaymentMode(details.ReceivedThrough) || details.IncomeAccountID == 0 ||
			details.ReceivingAccountID == 0 || len(details.Remarks) > 65535 {
			return nil, nil, ErrInvalidVoucher
		}
		if err := validateConfiguredAccount(tx, details.IncomeAccountID, "income", nil); err != nil {
			return nil, nil, err
		}
		if err := validateConfiguredAccount(tx, details.ReceivingAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return nil, nil, err
		}
		details.VoucherID = voucherID
		details.ReceivedFrom = normalizeOptionalText(details.ReceivedFrom)
		details.ReferenceNumber = normalizeOptionalText(details.ReferenceNumber)
		if (details.ReceivedFrom != nil && len(*details.ReceivedFrom) > 250) ||
			(details.ReferenceNumber != nil && len(*details.ReferenceNumber) > 100) {
			return nil, nil, ErrInvalidVoucher
		}
		if details.ReferenceNumber != nil {
			var billCount int64
			if err := tx.Model(&models.Bill{}).Where("billNo = ?", *details.ReferenceNumber).Count(&billCount).Error; err != nil {
				return nil, nil, err
			}
			if billCount > 0 {
				return nil, nil, ErrBillRevenueDuplicate
			}
		}
		var old models.AccountingIncomeDetails
		if err := tx.First(&old, "voucherId = ?", voucherID).Error; err != nil {
			return nil, nil, err
		}
		total := details.BaseAmount + details.GSTAmount
		lines := []VoucherLineInput{
			{AccountID: details.ReceivingAccountID, Description: "Income received", Debit: total},
			{AccountID: details.IncomeAccountID, Description: input.Description, Credit: details.BaseAmount},
		}
		if details.GSTAmount > 0 {
			gstAccountID, err := accountIDByCode(tx, "LIAB-GST")
			if err != nil {
				return nil, nil, err
			}
			lines = append(lines, VoucherLineInput{AccountID: gstAccountID, Description: "Output GST", Credit: details.GSTAmount})
		}
		if err := tx.Save(&details).Error; err != nil {
			return nil, nil, err
		}
		audit := &[2]any{old, details}
		return lines, audit, nil
	case "contra":
		if input.TransferDetails == nil {
			return nil, nil, ErrInvalidVoucher
		}
		details := *input.TransferDetails
		if details.Amount <= 0 || details.FromAccountID == 0 ||
			details.ToAccountID == 0 || details.FromAccountID == details.ToAccountID ||
			len(details.Remarks) > 65535 {
			return nil, nil, ErrInvalidVoucher
		}
		if err := validateConfiguredAccount(tx, details.FromAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return nil, nil, err
		}
		if err := validateConfiguredAccount(tx, details.ToAccountID, "asset", []string{"cash", "bank"}); err != nil {
			return nil, nil, err
		}
		details.VoucherID = voucherID
		var old models.AccountingTransferDetails
		if err := tx.First(&old, "voucherId = ?", voucherID).Error; err != nil {
			return nil, nil, err
		}
		lines := []VoucherLineInput{
			{AccountID: details.ToAccountID, Description: "Transfer received", Debit: details.Amount},
			{AccountID: details.FromAccountID, Description: "Transfer sent", Credit: details.Amount},
		}
		if err := tx.Save(&details).Error; err != nil {
			return nil, nil, err
		}
		audit := &[2]any{old, details}
		return lines, audit, nil
	default:
		if input.ExpenseDetails != nil || input.IncomeDetails != nil || input.TransferDetails != nil {
			return nil, nil, ErrInvalidVoucher
		}
		return nil, nil, nil
	}
}

func (s *Service) PostVoucher(voucherID, actorID uint64) (VoucherRecord, error) {
	var record VoucherRecord
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var voucher models.AccountingVoucher
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&voucher, voucherID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrVoucherNotFound
			}
			return err
		}
		if err := postVoucher(tx, &voucher, actorID); err != nil {
			return err
		}
		var err error
		record, err = loadVoucherRecord(tx, voucherID)
		return err
	})
	return record, err
}

func (s *Service) ReverseVoucher(voucherID, actorID uint64, reversalDate time.Time, remarks string) (VoucherRecord, error) {
	var reversal VoucherRecord
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var original models.AccountingVoucher
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&original, voucherID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrVoucherNotFound
			}
			return err
		}
		if original.Status != "posted" {
			return ErrVoucherNotPosted
		}
		if original.SourceBillID != nil || original.SourceCustomerPaymentID != nil {
			return ErrVoucherSourceManaged
		}
		if original.ReversesVoucherID != nil {
			return ErrVoucherAlreadyReversed
		}
		var existing models.AccountingVoucher
		if err := tx.Where("reversesVoucherId = ?", voucherID).First(&existing).Error; err == nil {
			return ErrVoucherAlreadyReversed
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		lines, err := loadVoucherLines(tx, voucherID)
		if err != nil {
			return err
		}
		if reversalDate.IsZero() {
			reversalDate = time.Now()
		}
		reversalDate = dateOnly(reversalDate)
		reversalLines := make([]VoucherLineInput, len(lines))
		for i, line := range lines {
			reversalLines[i] = VoucherLineInput{
				AccountID: line.AccountID, Description: "Reversal: " + line.Description,
				Debit: line.Credit, Credit: line.Debit,
			}
		}
		fyStart := financialYearStart(reversalDate)
		number, err := allocateVoucherNumber(tx, "adjustment", fyStart)
		if err != nil {
			return err
		}
		creatorID := actorID
		originalID := original.VoucherID
		voucher := models.AccountingVoucher{
			VoucherType: "adjustment", VoucherNumber: number, FinancialYearStart: fyStart,
			VoucherDate: reversalDate, Description: "Reversal of " + original.VoucherNumber,
			Remarks: remarks, Status: "posted", ReversesVoucherID: &originalID,
			CreatedBy: &creatorID, UpdatedBy: &creatorID, PostedBy: &creatorID,
		}
		now := time.Now()
		voucher.PostedAt = &now
		if err := tx.Create(&voucher).Error; err != nil {
			return err
		}
		if err := replaceVoucherLines(tx, voucher.VoucherID, reversalLines); err != nil {
			return err
		}
		original.Status = "reversed"
		original.UpdatedBy = &creatorID
		if err := tx.Save(&original).Error; err != nil {
			return err
		}
		if err := addAccountingAudit(tx, &original.VoucherID, nil, "voucher_reversed", actorID, voucherAuditSnapshot(original), voucherAuditSnapshot(voucher)); err != nil {
			return err
		}
		reversal, err = loadVoucherRecord(tx, voucher.VoucherID)
		return err
	})
	return reversal, err
}

func (s *Service) ListVouchers(page, limit int, voucherType, status string, startDate, endDate *time.Time) ([]VoucherRecord, int64, error) {
	if page < 1 || limit < 1 || limit > 100 ||
		(voucherType != "" && !validVoucherType(voucherType)) ||
		(status != "" && status != "draft" && status != "posted" && status != "reversed") {
		return nil, 0, ErrInvalidVoucher
	}
	query := s.db.Model(&models.AccountingVoucher{})
	if voucherType != "" {
		query = query.Where("voucherType = ?", voucherType)
	}
	if status != "" {
		query = query.Where("status = ?", status)
	}
	if startDate != nil {
		query = query.Where("voucherDate >= ?", dateOnly(*startDate))
	}
	if endDate != nil {
		query = query.Where("voucherDate <= ?", dateOnly(*endDate))
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	vouchers := make([]models.AccountingVoucher, 0)
	if err := query.Order("voucherDate DESC, voucherId DESC").Offset((page - 1) * limit).Limit(limit).Find(&vouchers).Error; err != nil {
		return nil, 0, err
	}
	records := make([]VoucherRecord, len(vouchers))
	for i, voucher := range vouchers {
		record, err := loadVoucherRecord(s.db, voucher.VoucherID)
		if err != nil {
			return nil, 0, err
		}
		records[i] = record
	}
	return records, total, nil
}

func (s *Service) GetVoucherByNumber(number string) (VoucherRecord, error) {
	var voucher models.AccountingVoucher
	if err := s.db.Where("voucherNumber = ?", number).First(&voucher).Error; err != nil {
		return VoucherRecord{}, err
	}
	return loadVoucherRecord(s.db, voucher.VoucherID)
}

func PostBillInTransaction(tx *gorm.DB, bill models.Bill, actorID *uint64) error {
	if !tx.Migrator().HasTable(&models.AccountingVoucher{}) {
		log.Printf("skip automatic bill voucher posting: accounting_vouchers table is not installed")
		return nil
	}

	gross, err := wholeRupeesMoney(int64(bill.Amount))
	if err != nil {
		return err
	}
	tax, err := wholeRupeesMoney(int64(bill.GSTAmount))
	if err != nil || tax > gross {
		return ErrInvalidVoucher
	}
	income := gross - tax
	lines := []VoucherLineInput{
		{AccountID: 0, Description: "Bill " + bill.BillNo, Debit: gross},
	}
	lines[0].AccountID, err = accountIDByCode(tx, "ASSET-AR")
	if err != nil {
		return err
	}
	if income > 0 {
		accountID, accountErr := accountIDByCode(tx, "INC-SURVEY")
		if accountErr != nil {
			return accountErr
		}
		lines = append(lines, VoucherLineInput{AccountID: accountID, Description: "Surveying services", Credit: income})
	}
	if tax > 0 {
		accountID, accountErr := accountIDByCode(tx, "LIAB-GST")
		if accountErr != nil {
			return accountErr
		}
		lines = append(lines, VoucherLineInput{AccountID: accountID, Description: "GST on bill", Credit: tax})
	}
	if err := validateVoucherLines(tx, lines); err != nil {
		return err
	}
	if err := validateVoucherAccounts(tx, lines); err != nil {
		return err
	}
	hash := sha256.Sum256([]byte(fmt.Sprintf("%d|%d|%d|%d|%s", bill.BillID, bill.CustomerID, bill.Amount, bill.GSTAmount, bill.Date.Format("2006-01-02"))))
	hashText := hex.EncodeToString(hash[:])
	return postSourceVoucher(tx, "journal", bill.Date, "Bill "+bill.BillNo, "Automatic bill accounting", lines, &bill.BillID, nil, hashText, actorID)
}

func SyncExistingBillInTransaction(tx *gorm.DB, bill models.Bill, actorID *uint64) error {
	if !tx.Migrator().HasTable(&models.AccountingVoucher{}) {
		log.Printf("skip existing bill voucher sync: accounting_vouchers table is not installed")
		return nil
	}

	var count int64
	if err := tx.Model(&models.AccountingVoucher{}).
		Where("sourceBillId = ?", bill.BillID).Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return nil
	}
	return PostBillInTransaction(tx, bill, actorID)
}

func PostCustomerPaymentInTransaction(tx *gorm.DB, payment models.CustomerPayment, actorID *uint64) error {
	if payment.AmountReceived < 0 || payment.TDSAmount < 0 ||
		int64(payment.AmountReceived) > math.MaxInt64-int64(payment.TDSAmount) {
		return ErrInvalidVoucher
	}
	total := payment.AmountReceived + payment.TDSAmount
	if total <= 0 {
		return ErrInvalidVoucher
	}
	lines := make([]VoucherLineInput, 0, 3)
	if payment.AmountReceived > 0 {
		var account models.AccountingAccount
		err := tx.Table("accounting_payment_method_accounts AS m").
			Select("a.*").
			Joins("JOIN accounting_accounts AS a ON a.accountId = m.accountId").
			Where("m.paymentMethod = ? AND a.isActive = ? AND a.accountType = ? AND a.accountSubtype IN ?",
				payment.PaymentMethod, true, "asset", []string{"cash", "bank"}).
			First(&account).Error
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrPaymentMappingMissing
			}
			return err
		}
		lines = append(lines, VoucherLineInput{
			AccountID: account.AccountID, Description: payment.PaymentMethod + " received",
			Debit: payment.AmountReceived,
		})
	}
	if payment.TDSAmount > 0 {
		accountID, err := accountIDByCode(tx, "ASSET-TDS-REC")
		if err != nil {
			return err
		}
		lines = append(lines, VoucherLineInput{AccountID: accountID, Description: "TDS receivable", Debit: payment.TDSAmount})
	}
	receivableID, err := accountIDByCode(tx, "ASSET-AR")
	if err != nil {
		return err
	}
	lines = append(lines, VoucherLineInput{AccountID: receivableID, Description: "Customer receipt", Credit: total})
	if err := validateVoucherLines(tx, lines); err != nil {
		return err
	}
	if err := validateVoucherAccounts(tx, lines); err != nil {
		return err
	}
	hash := sha256.Sum256([]byte(fmt.Sprintf("%d|%d|%d|%d|%s|%s", payment.PaymentID, payment.CustomerID, payment.AmountReceived, payment.TDSAmount, payment.PaymentDate.Format("2006-01-02"), payment.PaymentMethod)))
	hashText := hex.EncodeToString(hash[:])
	return postSourceVoucher(tx, "receipt", payment.PaymentDate, "Customer receipt", payment.Remarks, lines, nil, &payment.PaymentID, hashText, actorID)
}

func HasCustomerPaymentPosting(tx *gorm.DB, paymentID uint64) (bool, error) {
	var count int64
	err := tx.Model(&models.AccountingVoucher{}).
		Where("sourceCustomerPaymentId = ?", paymentID).Count(&count).Error
	return count > 0, err
}

func postSourceVoucher(
	tx *gorm.DB,
	voucherType string,
	date time.Time,
	description string,
	remarks string,
	lines []VoucherLineInput,
	billID *int32,
	paymentID *uint64,
	sourceHash string,
	actorID *uint64,
) error {
	var latest models.AccountingVoucher
	query := tx.Clauses(clause.Locking{Strength: "UPDATE"})
	if billID != nil {
		query = query.Where("sourceBillId = ?", *billID)
	} else {
		query = query.Where("sourceCustomerPaymentId = ?", *paymentID)
	}
	err := query.Order("sourceRevision DESC").First(&latest).Error
	revision := uint32(1)
	if err == nil {
		if latest.SourceHash != nil && *latest.SourceHash == sourceHash {
			return nil
		}
		revision = latest.SourceRevision + 1
		if revision == 0 {
			return ErrInvalidVoucher
		}
		if err := reverseForSourceCorrection(tx, latest, actorID); err != nil {
			return err
		}
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	date = dateOnly(date)
	fyStart := financialYearStart(date)
	number, err := allocateVoucherNumber(tx, voucherType, fyStart)
	if err != nil {
		return err
	}
	now := time.Now()
	voucher := models.AccountingVoucher{
		VoucherType: voucherType, VoucherNumber: number, FinancialYearStart: fyStart,
		VoucherDate: date, Description: description, Remarks: remarks, Status: "posted",
		SourceBillID: billID, SourceCustomerPaymentID: paymentID,
		SourceRevision: revision, SourceHash: &sourceHash,
		CreatedBy: actorID, UpdatedBy: actorID, PostedBy: actorID, PostedAt: &now,
	}
	if err := tx.Create(&voucher).Error; err != nil {
		return err
	}
	if err := replaceVoucherLines(tx, voucher.VoucherID, lines); err != nil {
		return err
	}
	return addAccountingAudit(tx, &voucher.VoucherID, nil, "source_posted", actorIDValue(actorID), nil, voucherAuditSnapshot(voucher))
}

func reverseForSourceCorrection(tx *gorm.DB, original models.AccountingVoucher, actorID *uint64) error {
	if original.Status != "posted" {
		return ErrVoucherNotPosted
	}
	old := voucherAuditSnapshot(original)
	lines, err := loadVoucherLines(tx, original.VoucherID)
	if err != nil {
		return err
	}
	now := time.Now()
	reversalDate := dateOnly(now)
	fyStart := financialYearStart(reversalDate)
	number, err := allocateVoucherNumber(tx, "adjustment", fyStart)
	if err != nil {
		return err
	}
	originalID := original.VoucherID
	reversal := models.AccountingVoucher{
		VoucherType: "adjustment", VoucherNumber: number, FinancialYearStart: fyStart,
		VoucherDate: reversalDate, Description: "Correction reversal of " + original.VoucherNumber,
		Remarks: "Automatically reversed after a source transaction was updated.",
		Status:  "posted", ReversesVoucherID: &originalID,
		CreatedBy: actorID, UpdatedBy: actorID, PostedBy: actorID, PostedAt: &now,
	}
	if err := tx.Create(&reversal).Error; err != nil {
		return err
	}
	reversedLines := make([]VoucherLineInput, len(lines))
	for i, line := range lines {
		reversedLines[i] = VoucherLineInput{
			AccountID: line.AccountID, Description: "Reversal: " + line.Description,
			Debit: line.Credit, Credit: line.Debit,
		}
	}
	if err := replaceVoucherLines(tx, reversal.VoucherID, reversedLines); err != nil {
		return err
	}
	original.Status = "reversed"
	original.UpdatedBy = actorID
	if err := tx.Save(&original).Error; err != nil {
		return err
	}
	return addAccountingAudit(tx, &original.VoucherID, nil, "source_corrected", actorIDValue(actorID), old, voucherAuditSnapshot(reversal))
}

func postVoucher(tx *gorm.DB, voucher *models.AccountingVoucher, actorID uint64) error {
	if voucher.Status != "draft" {
		return ErrVoucherNotDraft
	}
	lines, err := loadVoucherLines(tx, voucher.VoucherID)
	if err != nil {
		return err
	}
	input := make([]VoucherLineInput, len(lines))
	for i, line := range lines {
		input[i] = VoucherLineInput{
			AccountID: line.AccountID, Description: line.Description,
			Debit: line.Debit, Credit: line.Credit,
		}
	}
	if err := validateVoucherLines(tx, input); err != nil {
		return err
	}
	if err := validateVoucherAccounts(tx, input); err != nil {
		return err
	}
	postedBy := actorID
	now := time.Now()
	old := voucherAuditSnapshot(*voucher)
	voucher.Status = "posted"
	voucher.PostedBy = &postedBy
	voucher.PostedAt = &now
	voucher.UpdatedBy = &postedBy
	if err := tx.Save(voucher).Error; err != nil {
		return err
	}
	return addAccountingAudit(tx, &voucher.VoucherID, nil, "voucher_posted", actorID, old, voucherAuditSnapshot(*voucher))
}

func validateVoucherLines(tx *gorm.DB, lines []VoucherLineInput) error {
	if len(lines) < 2 {
		return ErrVoucherUnbalanced
	}
	debits, credits := new(big.Int), new(big.Int)
	for _, line := range lines {
		if line.AccountID == 0 || line.Debit < 0 || line.Credit < 0 ||
			int64(line.Debit) > maxAccountingAmountCents || int64(line.Credit) > maxAccountingAmountCents ||
			(line.Debit == 0 && line.Credit == 0) ||
			(line.Debit > 0 && line.Credit > 0) ||
			len(line.Description) > 500 {
			return ErrInvalidVoucher
		}
		debits.Add(debits, big.NewInt(int64(line.Debit)))
		credits.Add(credits, big.NewInt(int64(line.Credit)))
	}
	if debits.Sign() <= 0 || debits.Cmp(credits) != 0 {
		return ErrVoucherUnbalanced
	}
	if debits.Cmp(big.NewInt(maxAccountingAmountCents)) > 0 {
		return ErrInvalidVoucher
	}
	return nil
}

func validateDraftVoucherLines(lines []VoucherLineInput) error {
	if len(lines) < 2 {
		return ErrInvalidVoucher
	}
	for _, line := range lines {
		if line.AccountID == 0 || line.Debit < 0 || line.Credit < 0 ||
			int64(line.Debit) > maxAccountingAmountCents || int64(line.Credit) > maxAccountingAmountCents ||
			(line.Debit == 0 && line.Credit == 0) ||
			(line.Debit > 0 && line.Credit > 0) ||
			len(line.Description) > 500 {
			return ErrInvalidVoucher
		}
	}
	return nil
}

func validateVoucherAccounts(tx *gorm.DB, lines []VoucherLineInput) error {
	ids := make([]uint64, 0, len(lines))
	seen := make(map[uint64]struct{}, len(lines))
	for _, line := range lines {
		if _, ok := seen[line.AccountID]; !ok {
			seen[line.AccountID] = struct{}{}
			ids = append(ids, line.AccountID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var count int64
	if err := tx.Model(&models.AccountingAccount{}).
		Where("accountId IN ? AND isActive = ?", ids, true).Count(&count).Error; err != nil {
		return err
	}
	if count != int64(len(ids)) {
		return ErrAccountNotFound
	}
	return nil
}

func replaceVoucherLines(tx *gorm.DB, voucherID uint64, lines []VoucherLineInput) error {
	if err := tx.Where("voucherId = ?", voucherID).Delete(&models.AccountingVoucherLine{}).Error; err != nil {
		return err
	}
	if len(lines) == 0 {
		return nil
	}
	records := make([]models.AccountingVoucherLine, len(lines))
	for i, line := range lines {
		records[i] = models.AccountingVoucherLine{
			VoucherID: voucherID, LineNumber: uint32(i + 1),
			AccountID: line.AccountID, Description: strings.TrimSpace(line.Description),
			Debit: line.Debit, Credit: line.Credit,
		}
	}
	return tx.Create(&records).Error
}

func loadVoucherRecord(db *gorm.DB, voucherID uint64) (VoucherRecord, error) {
	var voucher models.AccountingVoucher
	if err := db.First(&voucher, voucherID).Error; err != nil {
		return VoucherRecord{}, err
	}
	var lines []VoucherLineRecord
	err := db.Table("accounting_voucher_lines AS l").
		Select(`
			l.lineNumber AS line_number, l.accountId AS account_id,
			a.accountCode AS account_code, a.accountName AS account_name,
			a.accountType AS account_type, l.description,
			l.debit, l.credit
		`).
		Joins("JOIN accounting_accounts AS a ON a.accountId = l.accountId").
		Where("l.voucherId = ?", voucherID).
		Order("l.lineNumber ASC").Scan(&lines).Error
	if err != nil {
		return VoucherRecord{}, err
	}
	record := VoucherRecord{AccountingVoucher: voucher, Lines: lines}
	if voucher.SourceBillID != nil {
		record.SourceModule = "bills"
	} else if voucher.SourceCustomerPaymentID != nil {
		record.SourceModule = "customer_payments"
	}
	switch voucher.VoucherType {
	case "expense":
		var details models.AccountingExpenseDetails
		if err := db.First(&details, "voucherId = ?", voucherID).Error; err != nil {
			return VoucherRecord{}, err
		}
		record.ExpenseDetails = &details
	case "income":
		var details models.AccountingIncomeDetails
		if err := db.First(&details, "voucherId = ?", voucherID).Error; err != nil {
			return VoucherRecord{}, err
		}
		record.IncomeDetails = &details
	case "contra":
		var details models.AccountingTransferDetails
		if err := db.First(&details, "voucherId = ?", voucherID).Error; err != nil {
			return VoucherRecord{}, err
		}
		record.TransferDetails = &details
	}
	return record, nil
}

func loadVoucherLines(tx *gorm.DB, voucherID uint64) ([]models.AccountingVoucherLine, error) {
	var lines []models.AccountingVoucherLine
	err := tx.Where("voucherId = ?", voucherID).Order("lineNumber ASC").Find(&lines).Error
	return lines, err
}

func allocateVoucherNumber(tx *gorm.DB, voucherType string, fyStart time.Time) (string, error) {
	sequence := models.AccountingVoucherSequence{VoucherType: voucherType, FinancialYearStart: fyStart}
	if err := tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "voucherType"}, {Name: "financialYearStart"}},
		DoNothing: true,
	}).Create(&sequence).Error; err != nil {
		return "", err
	}
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("voucherType = ? AND financialYearStart = ?", voucherType, fyStart).
		First(&sequence).Error; err != nil {
		return "", err
	}
	if sequence.LastNumber == math.MaxUint64 {
		return "", ErrInvalidVoucher
	}
	sequence.LastNumber++
	if err := tx.Model(&sequence).Update("lastNumber", sequence.LastNumber).Error; err != nil {
		return "", err
	}
	startYear := fyStart.Year()
	prefix := map[string]string{
		"expense": "EXP", "income": "INC", "receipt": "REC", "payment": "PAY",
		"contra": "CON", "journal": "JRN", "opening": "OB", "adjustment": "ADJ",
	}[voucherType]
	if prefix == "" {
		return "", ErrInvalidVoucher
	}
	return fmt.Sprintf("%s/%02d-%02d/%06d", prefix, startYear%100, (startYear+1)%100, sequence.LastNumber), nil
}

func accountIDByCode(tx *gorm.DB, code string) (uint64, error) {
	var account models.AccountingAccount
	if err := tx.Where("accountCode = ? AND isActive = ?", code, true).First(&account).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return 0, ErrAccountNotFound
		}
		return 0, err
	}
	return account.AccountID, nil
}

func (s *Service) accountIDForCode(code string) (uint64, error) {
	return accountIDByCode(s.db, code)
}

func validateConfiguredAccount(tx *gorm.DB, accountID uint64, accountType string, subtypes []string) error {
	var account models.AccountingAccount
	if err := tx.First(&account, accountID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrAccountNotFound
		}
		return err
	}
	if !account.IsActive || account.AccountType != accountType {
		return ErrInvalidAccount
	}
	if len(subtypes) > 0 {
		for _, subtype := range subtypes {
			if account.AccountSubtype == subtype {
				return nil
			}
		}
		return ErrInvalidAccount
	}
	return nil
}

func optionalString(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}

func normalizeOptionalText(value *string) *string {
	if value == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*value)
	if len(trimmed) == 0 {
		return nil
	}
	return &trimmed
}

func validPaymentMode(value string) bool {
	switch value {
	case "Cash", "UPI", "Bank Transfer", "Cheque", "Other":
		return true
	default:
		return false
	}
}

func validateAccountParent(tx *gorm.DB, parentID *uint64, accountType string) error {
	if parentID == nil {
		return nil
	}
	var parent models.AccountingAccount
	if err := tx.First(&parent, *parentID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrAccountNotFound
		}
		return err
	}
	if parent.AccountType != accountType || !parent.IsActive {
		return ErrInvalidAccount
	}
	return nil
}

func accountAuditSnapshot(account models.AccountingAccount) map[string]any {
	return map[string]any{
		"account_code": account.AccountCode, "account_name": account.AccountName,
		"account_type": account.AccountType, "account_subtype": account.AccountSubtype,
		"parent_account_id": account.ParentAccountID, "description": account.Description,
		"is_active": account.IsActive,
	}
}

func voucherAuditSnapshot(voucher models.AccountingVoucher) map[string]any {
	return map[string]any{
		"voucher_number": voucher.VoucherNumber, "voucher_type": voucher.VoucherType,
		"voucher_date": voucher.VoucherDate.Format("2006-01-02"), "status": voucher.Status,
		"reverses_voucher_id": voucher.ReversesVoucherID,
	}
}

func addAccountingAudit(
	tx *gorm.DB,
	voucherID, accountID *uint64,
	action string,
	actorID uint64,
	oldValues, newValues any,
) error {
	var oldJSON, newJSON *string
	if oldValues != nil {
		value, err := json.Marshal(oldValues)
		if err != nil {
			return err
		}
		text := string(value)
		oldJSON = &text
	}
	if newValues != nil {
		value, err := json.Marshal(newValues)
		if err != nil {
			return err
		}
		text := string(value)
		newJSON = &text
	}
	var actor *uint64
	if actorID != 0 {
		actor = &actorID
	}
	audit := models.AccountingAuditLog{
		VoucherID: voucherID, AccountID: accountID, Action: action,
		ActorID: actor, OldValues: oldJSON, NewValues: newJSON,
	}
	return tx.Create(&audit).Error
}

func hashVoucherInput(input VoucherInput) (string, error) {
	payload := struct {
		VoucherType string
		VoucherDate string
		Description string
		Remarks     string
		Status      string
		Lines       []VoucherLineInput
	}{
		VoucherType: input.VoucherType,
		VoucherDate: input.VoucherDate.Format("2006-01-02"),
		Description: input.Description, Remarks: input.Remarks,
		Status: input.Status, Lines: input.Lines,
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(encoded)
	return hex.EncodeToString(hash[:]), nil
}

func hashRequest(value any) (string, error) {
	encoded, err := json.Marshal(value)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(encoded)
	return hex.EncodeToString(hash[:]), nil
}

func wholeRupeesMoney(value int64) (models.Money, error) {
	if value < 0 || value > math.MaxInt64/100 {
		return 0, ErrInvalidVoucher
	}
	return models.Money(value * 100), nil
}

func financialYearStart(date time.Time) time.Time {
	year := date.Year()
	if date.Month() < time.April {
		year--
	}
	return time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC)
}

func validAccountType(value string) bool {
	switch value {
	case "asset", "liability", "equity", "income", "expense":
		return true
	default:
		return false
	}
}

func validVoucherType(value string) bool {
	switch value {
	case "expense", "income", "receipt", "payment", "contra", "journal", "opening", "adjustment":
		return true
	default:
		return false
	}
}

func actorIDValue(value *uint64) uint64 {
	if value == nil {
		return 0
	}
	return *value
}
