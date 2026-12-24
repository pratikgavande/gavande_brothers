package models

type BillNumberSequence struct {
	CalendarYear int16 `gorm:"column:calendar_year;primaryKey"`
	LastNumber   int32 `gorm:"column:last_number;not null"`
}

func (BillNumberSequence) TableName() string {
	return "bill_number_sequences"
}
