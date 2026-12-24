package models

import "time"

type Bill struct {
	BillID           int32     `json:"bill_id" gorm:"column:billId;type:int;primaryKey"`
	BillNo           string    `json:"bill_no" gorm:"column:billNo;type:varchar(20);not null"`
	CustomerID       int32     `json:"customer_id" gorm:"column:customerId;type:int;not null"`
	Date             time.Time `json:"date" gorm:"column:date;type:datetime;not null"`
	GSTStatus        int8      `json:"gst_status" gorm:"column:gstStatus;type:tinyint;not null"`
	GSTAmount        int32     `json:"gst_amount" gorm:"column:gstAmount;type:int;not null"`
	Amount           int32     `json:"amount" gorm:"column:amount;type:int;not null"`
	EngineersName    string    `json:"engineers_name" gorm:"column:engineersName;type:text;not null"`
	SiteName         string    `json:"site_name" gorm:"column:siteName;type:text;not null"`
	Location         string    `json:"location" gorm:"column:location;type:text;not null"`
	ItemCount        int32     `json:"item_count" gorm:"column:itemCount;type:int;not null"`
	CreateRequestKey *string   `json:"-" gorm:"column:createRequestKey;type:varchar(64);uniqueIndex:uq_bills_create_request_key"`
}

func (Bill) TableName() string {
	return "bills"
}
