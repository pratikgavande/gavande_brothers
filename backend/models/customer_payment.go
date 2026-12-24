package models

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

const maxCustomerPaymentCents int64 = 999_999_999_999

type Money int64

func ParseMoney(value string) (Money, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0, errors.New("money amount is required")
	}

	negative := strings.HasPrefix(value, "-")
	unsigned := strings.TrimPrefix(value, "-")
	if strings.ContainsAny(unsigned, "+-") {
		return 0, errors.New("money amount has an invalid sign")
	}
	parts := strings.Split(unsigned, ".")
	if len(parts) > 2 || parts[0] == "" {
		return 0, errors.New("money amount must have at most two decimal places")
	}
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || whole > math.MaxInt64/100 {
		return 0, errors.New("money amount is out of range")
	}
	fraction := "00"
	if len(parts) == 2 {
		if len(parts[1]) == 0 || len(parts[1]) > 2 {
			return 0, errors.New("money amount must have at most two decimal places")
		}
		for _, digit := range parts[1] {
			if digit < '0' || digit > '9' {
				return 0, errors.New("money amount must be numeric")
			}
		}
		fraction = parts[1]
		if len(fraction) == 1 {
			fraction += "0"
		}
	}
	centsPart, err := strconv.ParseInt(fraction, 10, 64)
	if err != nil {
		return 0, errors.New("money amount must be numeric")
	}
	if whole > (math.MaxInt64-centsPart)/100 {
		return 0, errors.New("money amount is out of range")
	}

	cents := whole*100 + centsPart
	if negative {
		cents = -cents
	}
	return Money(cents), nil
}

func (m Money) String() string {
	value := int64(m)
	negative := value < 0
	var absolute uint64
	if negative {
		absolute = uint64(-(value + 1)) + 1
	} else {
		absolute = uint64(value)
	}
	formatted := fmt.Sprintf("%d.%02d", absolute/100, absolute%100)
	if negative {
		return "-" + formatted
	}
	return formatted
}

func (m Money) Value() (driver.Value, error) {
	return m.String(), nil
}

func (m *Money) Scan(value any) error {
	var raw string
	switch typed := value.(type) {
	case []byte:
		raw = string(typed)
	case string:
		raw = typed
	case int64:
		raw = strconv.FormatInt(typed, 10)
	default:
		return fmt.Errorf("cannot scan %T into Money", value)
	}
	parsed, err := ParseMoney(raw)
	if err != nil {
		return err
	}
	*m = parsed
	return nil
}

func (m Money) MarshalJSON() ([]byte, error) {
	return json.Marshal(m.String())
}

func (m *Money) UnmarshalJSON(data []byte) error {
	var value string
	if err := json.Unmarshal(data, &value); err != nil {
		return errors.New("money amount must be a decimal string")
	}
	parsed, err := ParseMoney(value)
	if err != nil {
		return err
	}
	*m = parsed
	return nil
}

type CustomerPayment struct {
	PaymentID      uint64    `json:"-" gorm:"column:paymentId;type:bigint unsigned;primaryKey;autoIncrement"`
	CustomerID     int32     `json:"-" gorm:"column:customerId;type:int;not null"`
	AmountReceived Money     `json:"amount_received" gorm:"column:amountReceived;type:decimal(12,2);not null"`
	TDSAmount      Money     `json:"tds_amount" gorm:"column:tdsAmount;type:decimal(12,2);not null"`
	PaymentDate    time.Time `json:"payment_date" gorm:"column:paymentDate;type:date;not null"`
	PaymentMethod  string    `json:"payment_method" gorm:"column:paymentMethod;type:varchar(32);not null;default:Other"`
	Remarks        string    `json:"remarks" gorm:"column:remarks;type:text;not null"`
	CreatedBy      *uint64   `json:"-" gorm:"column:createdBy;type:bigint unsigned"`
	IdempotencyKey string    `json:"-" gorm:"column:idempotencyKey;type:varchar(64);not null;uniqueIndex:uq_customer_payments_idempotency_key"`
}

func (CustomerPayment) TableName() string {
	return "customer_payments"
}

type CustomerPaymentRecord struct {
	ReceiptNumber  string    `json:"receipt_number"`
	PaymentDate    time.Time `json:"payment_date"`
	AmountReceived Money     `json:"amount_received"`
	TDSAmount      Money     `json:"tds_amount"`
	PaymentMethod  string    `json:"payment_method"`
	Remarks        string    `json:"remarks"`
}

type CustomerFinancialSummary struct {
	TotalBilled   Money `json:"total_billed"`
	TotalReceived Money `json:"total_received"`
	TotalTDS      Money `json:"total_tds"`
	Balance       Money `json:"balance"`
}

type CustomerLedgerEntry struct {
	Date          time.Time `json:"date"`
	Particulars   string    `json:"particulars"`
	VoucherType   string    `json:"voucher_type"`
	VoucherNumber string    `json:"voucher_number"`
	Debit         Money     `json:"debit"`
	Credit        Money     `json:"credit"`
	Balance       Money     `json:"balance"`
}

type CustomerLedger struct {
	Customer           Customer              `json:"customer"`
	StartDate          time.Time             `json:"start_date"`
	EndDate            time.Time             `json:"end_date"`
	OpeningBalance     Money                 `json:"opening_balance"`
	CurrentTotalDebit  Money                 `json:"current_total_debit"`
	CurrentTotalCredit Money                 `json:"current_total_credit"`
	Entries            []CustomerLedgerEntry `json:"entries"`
	ClosingBalance     Money                 `json:"closing_balance"`
}

func (m Money) IsValidPaymentAmount() bool {
	value := int64(m)
	return value >= 0 && value <= maxCustomerPaymentCents
}

func HasValidCustomerPaymentAmounts(amountReceived, tdsAmount Money) bool {
	return amountReceived.IsValidPaymentAmount() &&
		tdsAmount.IsValidPaymentAmount() &&
		(amountReceived > 0 || tdsAmount > 0)
}
