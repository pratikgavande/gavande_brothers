package bills

import (
	"errors"
	"fmt"
	"math"
	"time"

	"billing-app/models"
	accountingservice "billing-app/services/accounting"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrCustomerNotFound = errors.New("customer not found")
var ErrBillNotFound = errors.New("bill not found")
var ErrBillItemNotFound = errors.New("bill item not found")
var ErrBillItemsRequired = errors.New("at least one bill item is required")
var ErrBillItemRemovalUnsupported = errors.New("removing existing bill items is not supported")
var ErrBillTotalOutOfRange = errors.New("bill item total is outside the supported range")
var ErrIdempotencyConflict = errors.New("idempotency key was already used for a different request")

type Filters struct {
	CustomerID *int32
	Date       *time.Time
	BillNo     *string
}

type Service struct {
	db *gorm.DB
}

func NewService(db *gorm.DB) *Service {
	return &Service{db: db}
}

func (s *Service) List(page, limit int, filters Filters) ([]models.Bill, int64, error) {
	query := s.db.Model(&models.Bill{})
	if filters.CustomerID != nil {
		query = query.Where("`customerId` = ?", *filters.CustomerID)
	}
	if filters.Date != nil {
		query = query.Where("DATE(`date`) = ?", filters.Date.Format("2006-01-02"))
	}
	if filters.BillNo != nil {
		query = query.Where("`billNo` = ?", *filters.BillNo)
	}

	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	bills := make([]models.Bill, 0)
	err := query.Order("`billId` DESC").
		Offset((page - 1) * limit).
		Limit(limit).
		Find(&bills).Error
	return bills, total, err
}

func (s *Service) Get(id int32) (models.Bill, error) {
	var bill models.Bill
	err := s.db.First(&bill, id).Error
	return bill, err
}

func (s *Service) CreateWithItemsAndIdempotency(
	bill *models.Bill,
	items []models.BillItem,
	includeCGSTSGST bool,
	idempotencyKey string,
) (bool, []models.BillItem, error) {
	return s.CreateWithItemsAndIdempotencyAsActor(bill, items, includeCGSTSGST, idempotencyKey, nil)
}

func (s *Service) CreateWithItemsAndIdempotencyAsActor(
	bill *models.Bill,
	items []models.BillItem,
	includeCGSTSGST bool,
	idempotencyKey string,
	actorID *uint64,
) (bool, []models.BillItem, error) {
	items, total, gstAmount, err := calculateBillItems(items, includeCGSTSGST)
	if err != nil {
		return false, nil, err
	}
	if int64(len(items)) > math.MaxInt32 {
		return false, nil, ErrBillTotalOutOfRange
	}
	bill.Amount = total
	bill.GSTAmount = gstAmount
	bill.ItemCount = int32(len(items))
	bill.CreateRequestKey = &idempotencyKey
	replayed := false

	err = s.db.Transaction(func(tx *gorm.DB) error {
		var existing models.Bill
		err := tx.Where("`createRequestKey` = ?", idempotencyKey).First(&existing).Error
		if err == nil {
			if !sameBillRequest(existing, *bill) {
				return ErrIdempotencyConflict
			}
			existingItems, err := loadBillItems(tx, existing.BillID)
			if err != nil {
				return err
			}
			if !sameBillItems(existingItems, items) {
				return ErrIdempotencyConflict
			}
			*bill = existing
			items = existingItems
			replayed = true
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		var customer models.Customer
		if err := tx.Select("customerId").First(&customer, bill.CustomerID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrCustomerNotFound
			}
			return err
		}
		billNo, err := allocateBillNumber(tx, bill.Date)
		if err != nil {
			return err
		}
		bill.BillNo = billNo
		if err := tx.Create(bill).Error; err != nil {
			return err
		}

		for i := range items {
			items[i].ItemID = 0
			items[i].BillID = bill.BillID
		}
		if err := tx.Create(&items).Error; err != nil {
			return err
		}
		return accountingservice.PostBillInTransaction(tx, *bill, actorID)
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		var existing models.Bill
		if lookupErr := s.db.Where("`createRequestKey` = ?", idempotencyKey).First(&existing).Error; lookupErr == nil {
			if sameBillRequest(existing, *bill) {
				existingItems, itemErr := loadBillItems(s.db, existing.BillID)
				if itemErr != nil {
					return false, nil, itemErr
				}
				if !sameBillItems(existingItems, items) {
					return false, nil, ErrIdempotencyConflict
				}
				*bill = existing
				return true, existingItems, nil
			}
			return false, nil, ErrIdempotencyConflict
		}
	}
	if err != nil {
		return false, nil, err
	}
	return replayed, items, nil
}

func calculateBillItems(
	items []models.BillItem,
	includeCGSTSGST bool,
) ([]models.BillItem, int32, int32, error) {
	if len(items) == 0 {
		return nil, 0, 0, ErrBillItemsRequired
	}
	var subtotal int64
	for i := range items {
		if models.IsGSTSummaryName(items[i].Name) {
			return nil, 0, 0, models.ErrInvalidBillItemMeasurement
		}
		amount, err := models.CalculateBillItemAmount(items[i].Rate, items[i].Unit)
		if err != nil {
			return nil, 0, 0, err
		}
		items[i].Amount = amount
		subtotal += int64(amount)
		if subtotal > math.MaxInt32 {
			return nil, 0, 0, ErrBillTotalOutOfRange
		}
	}

	var gstAmount int64
	if includeCGSTSGST {
		cgst := (subtotal*9 + 50) / 100
		sgst := (subtotal*9 + 50) / 100
		gstAmount = cgst + sgst
		if gstAmount > math.MaxInt32 {
			return nil, 0, 0, ErrBillTotalOutOfRange
		}
	}

	total := subtotal + gstAmount
	if total > math.MaxInt32 {
		return nil, 0, 0, ErrBillTotalOutOfRange
	}
	return items, int32(total), int32(gstAmount), nil
}

func CalculateBillItems(
	items []models.BillItem,
	includeCGSTSGST bool,
) ([]models.BillItem, int32, int32, error) {
	return calculateBillItems(items, includeCGSTSGST)
}

func loadBillItems(db *gorm.DB, billID int32) ([]models.BillItem, error) {
	items := make([]models.BillItem, 0)
	err := db.Where("`billId` = ?", billID).
		Where("`name` NOT IN ?", []string{models.CGSTSummaryName, models.SGSTSummaryName}).
		Order("`itemId` ASC").
		Find(&items).Error
	return items, err
}

func sameBillItems(existing, request []models.BillItem) bool {
	if len(existing) != len(request) {
		return false
	}
	for i := range existing {
		if existing[i].Name != request[i].Name ||
			!sameOptionalInt32(existing[i].Rate, request[i].Rate) ||
			!sameOptionalFloat64(existing[i].Unit, request[i].Unit) ||
			existing[i].Amount != request[i].Amount ||
			!sameOptionalString(existing[i].Date, request[i].Date) {
			return false
		}
	}
	return true
}

func sameOptionalInt32(left, right *int32) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func sameOptionalFloat64(left, right *float64) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func sameOptionalString(left, right *string) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func allocateBillNumber(tx *gorm.DB, billDate time.Time) (string, error) {
	year := billDate.Year()
	if year < 1 || year > 32767 {
		return "", fmt.Errorf("bill date year %d does not fit bill_number_sequences.calendar_year", year)
	}

	if err := tx.Exec(`
		INSERT INTO bill_number_sequences (calendar_year, last_number)
		VALUES (?, 0)
		ON DUPLICATE KEY UPDATE last_number = last_number
	`, year).Error; err != nil {
		return "", fmt.Errorf("ensure bill number sequence: %w", err)
	}

	var sequence models.BillNumberSequence
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("calendar_year = ?", year).
		First(&sequence).Error; err != nil {
		return "", fmt.Errorf("lock bill number sequence: %w", err)
	}

	lastNumber := sequence.LastNumber
	for {
		billNo, nextNumber, err := nextBillNumber(year, lastNumber)
		if err != nil {
			return "", err
		}
		var existingCount int64
		if err := tx.Model(&models.Bill{}).Where("`billNo` = ?", billNo).Count(&existingCount).Error; err != nil {
			return "", fmt.Errorf("check existing bill number: %w", err)
		}
		if existingCount == 0 {
			if err := tx.Model(&models.BillNumberSequence{}).
				Where("calendar_year = ?", year).
				Update("last_number", nextNumber).Error; err != nil {
				return "", fmt.Errorf("advance bill number sequence: %w", err)
			}
			return billNo, nil
		}
		lastNumber = nextNumber
	}
}

func nextBillNumber(year int, lastNumber int32) (string, int32, error) {
	if year < 1 || year > 32767 {
		return "", 0, fmt.Errorf("bill date year %d does not fit bill_number_sequences.calendar_year", year)
	}
	if lastNumber < 0 || lastNumber == math.MaxInt32 {
		return "", 0, errors.New("bill number sequence is outside the supported range")
	}
	nextNumber := lastNumber + 1
	return fmt.Sprintf("%02d/%02d", year%100, nextNumber), nextNumber, nil
}

func sameBillRequest(existing, request models.Bill) bool {
	return existing.CustomerID == request.CustomerID &&
		sameDateTime(existing.Date, request.Date) &&
		existing.GSTStatus == request.GSTStatus &&
		existing.GSTAmount == request.GSTAmount &&
		existing.Amount == request.Amount &&
		existing.EngineersName == request.EngineersName &&
		existing.SiteName == request.SiteName &&
		existing.Location == request.Location &&
		existing.ItemCount == request.ItemCount
}

func sameDateTime(left, right time.Time) bool {
	return left.Format("2006-01-02 15:04:05") == right.Format("2006-01-02 15:04:05")
}

func (s *Service) Update(id int32, fields map[string]any) (models.Bill, error) {
	return s.UpdateAsActor(id, fields, nil)
}

func (s *Service) UpdateAsActor(id int32, fields map[string]any, actorID *uint64) (models.Bill, error) {
	var bill models.Bill
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&bill, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillNotFound
			}
			return err
		}
		if err := tx.Model(&bill).Updates(fields).Error; err != nil {
			return err
		}
		if err := tx.First(&bill, id).Error; err != nil {
			return err
		}
		return accountingservice.SyncExistingBillInTransaction(tx, bill, actorID)
	})
	return bill, err
}

func (s *Service) UpdateWithItemsAsActor(
	id int32,
	fields map[string]any,
	requestedItems []models.BillItem,
	actorID *uint64,
) (models.Bill, error) {
	var bill models.Bill
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&bill, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillNotFound
			}
			return err
		}

		existingItems, err := loadBillItems(tx, id)
		if err != nil {
			return err
		}
		if len(requestedItems) == 0 {
			return ErrBillItemsRequired
		}

		existingByID := make(map[int32]models.BillItem, len(existingItems))
		for _, item := range existingItems {
			existingByID[item.ItemID] = item
		}
		seenIDs := make(map[int32]struct{}, len(existingItems))
		for i := range requestedItems {
			item := &requestedItems[i]
			item.BillID = id
			if item.ItemID == 0 {
				continue
			}
			if _, exists := existingByID[item.ItemID]; !exists {
				return ErrBillItemNotFound
			}
			if _, duplicate := seenIDs[item.ItemID]; duplicate {
				return models.ErrInvalidBillItemMeasurement
			}
			seenIDs[item.ItemID] = struct{}{}
		}
		if len(seenIDs) != len(existingItems) {
			return ErrBillItemRemovalUnsupported
		}
		if int64(len(requestedItems)) > math.MaxInt32 {
			return ErrBillTotalOutOfRange
		}

		calculatedItems, total, gstAmount, err := calculateBillItems(
			requestedItems,
			bill.GSTAmount > 0,
		)
		if err != nil {
			return err
		}
		for i := range calculatedItems {
			item := &calculatedItems[i]
			if item.ItemID == 0 {
				if err := tx.Create(item).Error; err != nil {
					return err
				}
				continue
			}
			updates := map[string]any{
				"name":   item.Name,
				"rate":   item.Rate,
				"unit":   item.Unit,
				"amount": item.Amount,
				"date":   item.Date,
			}
			if err := tx.Model(&models.BillItem{}).
				Where("`itemId` = ? AND `billId` = ?", item.ItemID, id).
				Updates(updates).Error; err != nil {
				return err
			}
		}

		updates := make(map[string]any, len(fields)+3)
		for key, value := range fields {
			updates[key] = value
		}
		updates["amount"] = total
		updates["gstAmount"] = gstAmount
		updates["itemCount"] = int32(len(calculatedItems))
		if err := tx.Model(&bill).Updates(updates).Error; err != nil {
			return err
		}
		if err := tx.First(&bill, id).Error; err != nil {
			return err
		}
		return accountingservice.SyncExistingBillInTransaction(tx, bill, actorID)
	})
	return bill, err
}
