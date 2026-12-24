package customers

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"billing-app/models"

	"gorm.io/gorm"
)

var (
	ErrCustomerNotFound        = errors.New("customer not found")
	ErrCustomerPaymentNotFound = errors.New("customer payment not found")
	ErrCustomerPaymentConflict = errors.New("idempotency key was already used for a different payment")
)

const (
	PaymentMethodCash         = "Cash"
	PaymentMethodUPI          = "UPI"
	PaymentMethodBankTransfer = "Bank Transfer"
	PaymentMethodCheque       = "Cheque"
	PaymentMethodOther        = "Other"
)

func IsValidCustomerPaymentMethod(value string) bool {
	switch value {
	case PaymentMethodCash, PaymentMethodUPI, PaymentMethodBankTransfer,
		PaymentMethodCheque, PaymentMethodOther:
		return true
	default:
		return false
	}
}

type Service struct {
	db *gorm.DB
}

func NewService(db *gorm.DB) *Service {
	return &Service{db: db}
}

func (s *Service) List(page, limit int, search string) ([]models.Customer, int64, error) {
	query := s.db.Model(&models.Customer{})
	if search != "" {
		pattern := "%" + strings.TrimSpace(search) + "%"
		query = query.Where(
			"`name` LIKE ? OR `mobile` LIKE ? OR `email` LIKE ?",
			pattern, pattern, pattern,
		)
	}

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	customers := make([]models.Customer, 0)
	err := query.Order("`customerId` ASC").
		Offset((page - 1) * limit).
		Limit(limit).
		Find(&customers).Error
	return customers, total, err
}

func (s *Service) Get(id int32) (models.Customer, error) {
	var customer models.Customer
	err := s.db.First(&customer, id).Error
	return customer, err
}

func (s *Service) Create(customer *models.Customer) error {
	return s.db.Create(customer).Error
}

func (s *Service) Update(id int32, fields map[string]any) (models.Customer, error) {
	var customer models.Customer
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&customer, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrCustomerNotFound
			}
			return err
		}
		if err := tx.Model(&customer).Updates(fields).Error; err != nil {
			return err
		}
		return tx.First(&customer, id).Error
	})
	return customer, err
}

func (s *Service) FinancialSummary(customerID int32) (models.Customer, models.CustomerFinancialSummary, error) {
	customer, err := s.Get(customerID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return models.Customer{}, models.CustomerFinancialSummary{}, ErrCustomerNotFound
		}
		return models.Customer{}, models.CustomerFinancialSummary{}, err
	}

	var totals struct {
		Billed   string `gorm:"column:total_billed"`
		Received string `gorm:"column:total_received"`
		TDS      string `gorm:"column:total_tds"`
	}
	err = s.db.Raw(`
		SELECT
			CAST(COALESCE((SELECT SUM(b.amount) FROM bills AS b WHERE b.customerId = ?), 0) AS CHAR) AS total_billed,
			CAST(COALESCE((SELECT SUM(p.amountReceived) FROM customer_payments AS p WHERE p.customerId = ?), 0) AS CHAR) AS total_received,
			CAST(COALESCE((SELECT SUM(p.tdsAmount) FROM customer_payments AS p WHERE p.customerId = ?), 0) AS CHAR) AS total_tds
	`, customerID, customerID, customerID).Scan(&totals).Error
	if err != nil {
		return models.Customer{}, models.CustomerFinancialSummary{}, err
	}
	billed, err := models.ParseMoney(totals.Billed)
	if err != nil {
		return models.Customer{}, models.CustomerFinancialSummary{}, fmt.Errorf("parse customer billed total: %w", err)
	}
	received, err := models.ParseMoney(totals.Received)
	if err != nil {
		return models.Customer{}, models.CustomerFinancialSummary{}, fmt.Errorf("parse customer received total: %w", err)
	}
	tds, err := models.ParseMoney(totals.TDS)
	if err != nil {
		return models.Customer{}, models.CustomerFinancialSummary{}, fmt.Errorf("parse customer TDS total: %w", err)
	}
	balance := billed - received - tds
	return customer, models.CustomerFinancialSummary{
		TotalBilled: billed, TotalReceived: received, TotalTDS: tds, Balance: balance,
	}, nil
}

func (s *Service) RecordPayment(
	customerID int32,
	payment models.CustomerPayment,
	idempotencyKey string,
) (models.CustomerPayment, bool, error) {
	if !models.HasValidCustomerPaymentAmounts(payment.AmountReceived, payment.TDSAmount) {
		return models.CustomerPayment{}, false, errors.New("amount_received or tds_amount must be greater than zero; both must be nonnegative")
	}

	payment.CustomerID = customerID
	payment.PaymentDate = dateOnly(payment.PaymentDate)
	payment.IdempotencyKey = idempotencyKey
	if payment.AmountReceived == 0 {
		payment.PaymentMethod = PaymentMethodOther
	}

	replayed := false
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var customer models.Customer
		if err := tx.Select("customerId").First(&customer, customerID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrCustomerNotFound
			}
			return err
		}

		var existing models.CustomerPayment
		err := tx.Where("idempotencyKey = ?", idempotencyKey).First(&existing).Error
		if err == nil {
			if !sameCustomerPayment(existing, payment) {
				return ErrCustomerPaymentConflict
			}
			payment = existing
			replayed = true
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if err := tx.Create(&payment).Error; err != nil {
			return err
		}
		return nil
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		var existing models.CustomerPayment
		if lookupErr := s.db.Where("idempotencyKey = ?", idempotencyKey).First(&existing).Error; lookupErr == nil {
			if !sameCustomerPayment(existing, payment) {
				return models.CustomerPayment{}, false, ErrCustomerPaymentConflict
			}
			return existing, true, nil
		}
	}
	if err != nil {
		return models.CustomerPayment{}, false, err
	}
	return payment, replayed, nil
}

func sameCustomerPayment(existing, requested models.CustomerPayment) bool {
	return existing.CustomerID == requested.CustomerID &&
		existing.AmountReceived == requested.AmountReceived &&
		existing.TDSAmount == requested.TDSAmount &&
		existing.PaymentDate.Format("2006-01-02") == requested.PaymentDate.Format("2006-01-02") &&
		existing.PaymentMethod == requested.PaymentMethod &&
		existing.Remarks == requested.Remarks
}

func (s *Service) UpdatePayment(
	customerID int32,
	paymentID uint64,
	payment models.CustomerPayment,
) (models.CustomerPayment, error) {
	return s.UpdatePaymentAsActor(customerID, paymentID, payment, nil)
}

func (s *Service) UpdatePaymentAsActor(
	customerID int32,
	paymentID uint64,
	payment models.CustomerPayment,
	_ *uint64,
) (models.CustomerPayment, error) {
	if !models.HasValidCustomerPaymentAmounts(payment.AmountReceived, payment.TDSAmount) {
		return models.CustomerPayment{}, errors.New("amount_received or tds_amount must be greater than zero; both must be nonnegative")
	}
	if payment.AmountReceived > 0 && !IsValidCustomerPaymentMethod(payment.PaymentMethod) {
		return models.CustomerPayment{}, errors.New("invalid customer payment method")
	}

	payment.CustomerID = customerID
	payment.PaymentID = paymentID
	payment.PaymentDate = dateOnly(payment.PaymentDate)
	if payment.AmountReceived == 0 {
		payment.PaymentMethod = PaymentMethodOther
	}

	err := s.db.Transaction(func(tx *gorm.DB) error {
		var customer models.Customer
		if err := tx.Select("customerId").First(&customer, customerID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrCustomerNotFound
			}
			return err
		}

		var existing models.CustomerPayment
		if err := tx.Where("customerId = ? AND paymentId = ?", customerID, paymentID).
			First(&existing).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrCustomerPaymentNotFound
			}
			return err
		}

		if err := tx.Model(&existing).Updates(map[string]any{
			"amountReceived": payment.AmountReceived,
			"tdsAmount":      payment.TDSAmount,
			"paymentDate":    payment.PaymentDate,
			"paymentMethod":  payment.PaymentMethod,
			"remarks":        payment.Remarks,
		}).Error; err != nil {
			return err
		}

		existing.AmountReceived = payment.AmountReceived
		existing.TDSAmount = payment.TDSAmount
		existing.PaymentDate = payment.PaymentDate
		existing.PaymentMethod = payment.PaymentMethod
		existing.Remarks = payment.Remarks
		payment = existing
		return nil
	})
	if err != nil {
		return models.CustomerPayment{}, err
	}
	return payment, nil
}

func (s *Service) ListPayments(
	customerID int32,
	page int,
	limit int,
	paymentID *uint64,
) ([]models.CustomerPaymentRecord, int64, error) {
	query := s.db.Model(&models.CustomerPayment{}).Where("customerId = ?", customerID)
	if paymentID != nil {
		query = query.Where("paymentId = ?", *paymentID)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	paymentQuery := s.db.Table("customer_payments AS p").
		Select(`
			CONCAT('REC/', LPAD(p.paymentId, 6, '0')) AS receipt_number,
			p.paymentDate AS payment_date,
			p.amountReceived AS amount_received,
			p.tdsAmount AS tds_amount,
			CASE WHEN p.amountReceived > 0 THEN p.paymentMethod ELSE '' END AS payment_method,
			p.remarks
		`).
		Where("p.customerId = ?", customerID).
		Order("p.paymentDate DESC, p.paymentId DESC")
	if paymentID != nil {
		paymentQuery = paymentQuery.Where("p.paymentId = ?", *paymentID)
	}
	var records []models.CustomerPaymentRecord
	err := paymentQuery.
		Offset((page - 1) * limit).
		Limit(limit).
		Scan(&records).Error
	return records, total, err
}

type customerLedgerSource struct {
	Date          time.Time `gorm:"column:ledger_date"`
	Particulars   string    `gorm:"column:particulars"`
	VoucherType   string    `gorm:"column:voucher_type"`
	VoucherNumber string    `gorm:"column:voucher_number"`
	Debit         string    `gorm:"column:debit"`
	Credit        string    `gorm:"column:credit"`
	SourceOrder   int       `gorm:"column:source_order"`
	SourceID      uint64    `gorm:"column:source_id"`
	RowOrder      int       `gorm:"column:row_order"`
}

func (s *Service) Ledger(
	customerID int32,
	startDate time.Time,
	endDate time.Time,
) (models.CustomerLedger, error) {
	customer, err := s.Get(customerID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return models.CustomerLedger{}, ErrCustomerNotFound
		}
		return models.CustomerLedger{}, err
	}
	startDate = dateOnly(startDate)
	endDate = dateOnly(endDate)
	if endDate.Before(startDate) {
		return models.CustomerLedger{}, errors.New("ledger end date must not be before start date")
	}

	sources := make([]customerLedgerSource, 0)
	err = s.db.Raw(`
		SELECT ledger_date, particulars, voucher_type, voucher_number, debit, credit,
			source_order, source_id, row_order
		FROM (
			SELECT DATE(b.date) AS ledger_date,
				COALESCE(
					NULLIF((
						SELECT GROUP_CONCAT(i.name ORDER BY i.itemId SEPARATOR ', ')
						FROM bill_items AS i
						WHERE i.billId = b.billId
							AND i.name NOT IN ('CGST (9%)', 'SGST (9%)')
					), ''),
					NULLIF(b.siteName, ''),
					'Purchase'
				) AS particulars,
				'Purchase' AS voucher_type,
				b.billNo AS voucher_number, CAST(b.amount AS CHAR) AS debit, '0.00' AS credit,
				0 AS source_order, b.billId AS source_id, 0 AS row_order
			FROM bills AS b
			WHERE b.customerId = ? AND b.amount > 0
			UNION ALL
			SELECT p.paymentDate AS ledger_date,
				COALESCE(NULLIF(TRIM(p.remarks), ''), 'Payment Received') AS particulars,
				'Payment' AS voucher_type,
				CONCAT('REC/', LPAD(p.paymentId, 6, '0')) AS voucher_number,
				'0.00' AS debit, CAST(p.amountReceived AS CHAR) AS credit,
				1 AS source_order, p.paymentId AS source_id, 0 AS row_order
			FROM customer_payments AS p
			WHERE p.customerId = ? AND p.amountReceived > 0
			UNION ALL
			SELECT p.paymentDate AS ledger_date,
				COALESCE(NULLIF(TRIM(p.remarks), ''), 'TDS Deducted') AS particulars,
				'Journal' AS voucher_type,
				CONCAT('REC/', LPAD(p.paymentId, 6, '0')) AS voucher_number,
				'0.00' AS debit, CAST(p.tdsAmount AS CHAR) AS credit,
				1 AS source_order, p.paymentId AS source_id, 1 AS row_order
			FROM customer_payments AS p
			WHERE p.customerId = ? AND p.tdsAmount > 0
		) AS ledger_rows
		WHERE ledger_date <= ?
		ORDER BY ledger_date ASC, source_order ASC, source_id ASC, row_order ASC
	`, customerID, customerID, customerID, endDate.Format("2006-01-02")).Scan(&sources).Error
	if err != nil {
		return models.CustomerLedger{}, err
	}

	entries := make([]models.CustomerLedgerEntry, 0, len(sources))
	var balance, openingBalance, currentDebit, currentCredit int64
	for _, source := range sources {
		debit, err := models.ParseMoney(source.Debit)
		if err != nil {
			return models.CustomerLedger{}, fmt.Errorf("parse customer ledger debit: %w", err)
		}
		credit, err := models.ParseMoney(source.Credit)
		if err != nil {
			return models.CustomerLedger{}, fmt.Errorf("parse customer ledger credit: %w", err)
		}
		var ok bool
		balance, ok = addLedgerAmount(balance, int64(debit))
		if !ok {
			return models.CustomerLedger{}, errors.New("customer ledger balance exceeds supported range")
		}
		balance, ok = addLedgerAmount(balance, -int64(credit))
		if !ok {
			return models.CustomerLedger{}, errors.New("customer ledger balance exceeds supported range")
		}
		if source.Date.Before(startDate) {
			openingBalance = balance
			continue
		}
		currentDebit, ok = addLedgerAmount(currentDebit, int64(debit))
		if !ok {
			return models.CustomerLedger{}, errors.New("customer ledger debit total exceeds supported range")
		}
		currentCredit, ok = addLedgerAmount(currentCredit, int64(credit))
		if !ok {
			return models.CustomerLedger{}, errors.New("customer ledger credit total exceeds supported range")
		}
		entries = append(entries, models.CustomerLedgerEntry{
			Date: source.Date, Particulars: source.Particulars, VoucherType: source.VoucherType,
			VoucherNumber: source.VoucherNumber, Debit: debit, Credit: credit, Balance: models.Money(balance),
		})
	}

	return models.CustomerLedger{
		Customer:           customer,
		StartDate:          startDate,
		EndDate:            endDate,
		OpeningBalance:     models.Money(openingBalance),
		CurrentTotalDebit:  models.Money(currentDebit),
		CurrentTotalCredit: models.Money(currentCredit),
		Entries:            entries,
		ClosingBalance:     models.Money(balance),
	}, nil
}

func addLedgerAmount(total, amount int64) (int64, bool) {
	if amount > 0 && total > math.MaxInt64-amount ||
		amount < 0 && total < math.MinInt64-amount {
		return 0, false
	}
	return total + amount, true
}

func dateOnly(date time.Time) time.Time {
	return time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, time.UTC)
}
