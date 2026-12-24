package models

import (
	"errors"
	"math"
)

var ErrInvalidBillItemMeasurement = errors.New("rate must be non-negative and unit must be positive with at most three decimals")
var ErrBillItemAmountOutOfRange = errors.New("calculated bill item amount exceeds the supported range")

const (
	CGSTSummaryName = "CGST (9%)"
	SGSTSummaryName = "SGST (9%)"
)

type BillItem struct {
	ItemID int32    `json:"item_id" gorm:"column:itemId;type:int;primaryKey"`
	BillID int32    `json:"bill_id" gorm:"column:billId;type:int;not null"`
	Name   string   `json:"name" gorm:"column:name;type:varchar(250);not null"`
	Rate   *int32   `json:"rate" gorm:"column:rate;type:int"`
	Unit   *float64 `json:"unit" gorm:"column:unit;type:decimal(12,3)"`
	Amount int32    `json:"amount" gorm:"column:amount;type:int;not null"`
	Date   *string  `json:"date" gorm:"column:date;type:text"`
}

func (BillItem) TableName() string {
	return "bill_items"
}

func IsGSTSummaryName(name string) bool {
	return name == CGSTSummaryName || name == SGSTSummaryName
}

func CalculateBillItemAmount(rate *int32, unit *float64) (int32, error) {
	if rate == nil || unit == nil || *rate < 0 ||
		math.IsNaN(*unit) || math.IsInf(*unit, 0) ||
		*unit <= 0 || *unit > 999999999.999 {
		return 0, ErrInvalidBillItemMeasurement
	}

	unitMilliFloat := *unit * 1000
	unitMilli := math.Round(unitMilliFloat)
	if unitMilli < 1 || math.Abs(unitMilliFloat-unitMilli) > 0.000001 {
		return 0, ErrInvalidBillItemMeasurement
	}

	maxProductMilli := int64(math.MaxInt32)*1000 + 499
	if *rate > 0 && unitMilli > float64(maxProductMilli)/float64(*rate) {
		return 0, ErrBillItemAmountOutOfRange
	}
	productMilli := int64(*rate) * int64(unitMilli)
	amount := (productMilli + 500) / 1000
	if amount > math.MaxInt32 {
		return 0, ErrBillItemAmountOutOfRange
	}
	return int32(amount), nil
}
