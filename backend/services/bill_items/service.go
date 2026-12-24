package bill_items

import (
	"errors"
	"math"

	"billing-app/models"
	accountingservice "billing-app/services/accounting"
	billservice "billing-app/services/bills"

	"gorm.io/gorm"
)

var ErrBillNotFound = errors.New("bill not found")
var ErrBillItemNotFound = errors.New("bill item not found")

type Service struct {
	db *gorm.DB
}

func NewService(db *gorm.DB) *Service {
	return &Service{db: db}
}

func (s *Service) ListByBillID(billID int32) ([]models.BillItem, error) {
	var bill models.Bill
	if err := s.db.Select("billId").First(&bill, billID).Error; err != nil {
		return nil, err
	}

	items := make([]models.BillItem, 0)
	err := s.db.Where("`billId` = ?", billID).
		Where("`name` NOT IN ?", []string{models.CGSTSummaryName, models.SGSTSummaryName}).
		Order("`itemId` ASC").
		Find(&items).Error
	return items, err
}

func (s *Service) Get(id int32) (models.BillItem, error) {
	var item models.BillItem
	err := s.db.Where("`name` NOT IN ?", []string{models.CGSTSummaryName, models.SGSTSummaryName}).
		First(&item, id).Error
	return item, err
}

func (s *Service) CreateMany(billID int32, items []models.BillItem) ([]models.BillItem, error) {
	var createdItems []models.BillItem
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var bill models.Bill
		if err := tx.First(&bill, billID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillNotFound
			}
			return err
		}

		existingItems := make([]models.BillItem, 0)
		if err := tx.Where("`billId` = ?", billID).
			Where("`name` NOT IN ?", []string{models.CGSTSummaryName, models.SGSTSummaryName}).
			Order("`itemId` ASC").
			Find(&existingItems).Error; err != nil {
			return err
		}
		if int64(len(existingItems))+int64(len(items)) > math.MaxInt32 {
			return billservice.ErrBillTotalOutOfRange
		}

		for i := range items {
			if models.IsGSTSummaryName(items[i].Name) {
				return models.ErrInvalidBillItemMeasurement
			}
			items[i].BillID = billID
		}
		allItems := append(existingItems, items...)
		calculatedItems, total, gstAmount, err := billservice.CalculateBillItems(
			allItems,
			bill.GSTAmount > 0,
		)
		if err != nil {
			return err
		}
		items = calculatedItems[len(existingItems):]
		if err := tx.Create(&items).Error; err != nil {
			return err
		}
		createdItems = append([]models.BillItem(nil), items...)

		bill.Amount = total
		bill.GSTAmount = gstAmount
		bill.ItemCount = int32(len(calculatedItems))
		if err := tx.Model(&bill).
			Select("Amount", "GSTAmount", "ItemCount").
			Updates(&bill).Error; err != nil {
			return err
		}
		if err := accountingservice.SyncExistingBillInTransaction(tx, bill, nil); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return createdItems, nil
}

func (s *Service) Update(id int32, fields map[string]any) (models.BillItem, error) {
	var item models.BillItem
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("`name` NOT IN ?", []string{models.CGSTSummaryName, models.SGSTSummaryName}).
			First(&item, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillItemNotFound
			}
			return err
		}
		if name, ok := fields["name"].(string); ok && models.IsGSTSummaryName(name) {
			return models.ErrInvalidBillItemMeasurement
		}
		if hasField(fields, "amount") {
			return models.ErrInvalidBillItemMeasurement
		}

		if rateValue, changed := fields["rate"]; changed {
			switch rate := rateValue.(type) {
			case int32:
				item.Rate = &rate
			default:
				return models.ErrInvalidBillItemMeasurement
			}
		}
		if unitValue, changed := fields["unit"]; changed {
			switch unit := unitValue.(type) {
			case float64:
				item.Unit = &unit
			default:
				return models.ErrInvalidBillItemMeasurement
			}
		}

		measurementChanged := hasField(fields, "rate") || hasField(fields, "unit")
		if measurementChanged {
			amount, err := models.CalculateBillItemAmount(item.Rate, item.Unit)
			if err != nil {
				return err
			}
			fields["amount"] = amount
		}
		if err := tx.Model(&item).Updates(fields).Error; err != nil {
			return err
		}
		return tx.First(&item, id).Error
	})
	return item, err
}

func hasField(fields map[string]any, name string) bool {
	_, exists := fields[name]
	return exists
}
