package bills

import (
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"billing-app/models"

	"gorm.io/driver/mysql"
	"gorm.io/gorm"
)

func TestMySQLBillNumberingConcurrencyRollbackAndIdempotency(t *testing.T) {
	dsn := os.Getenv("BILLING_TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("set BILLING_TEST_MYSQL_DSN to an isolated *_test database to run MySQL integration coverage")
	}
	databaseName := mysqlDatabaseName(dsn)
	if !strings.HasSuffix(databaseName, "_test") {
		t.Fatal("BILLING_TEST_MYSQL_DSN must target a database whose name ends in _test")
	}

	db, err := gorm.Open(mysql.Open(dsn), &gorm.Config{TranslateError: true})
	if err != nil {
		t.Fatal("could not open the isolated MySQL test database")
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal("could not obtain the isolated MySQL test database connection")
	}
	defer sqlDB.Close()

	firstYear, secondYear, err := findUnusedYearPair(db)
	if err != nil {
		t.Fatal(err)
	}
	rollbackYear := 10000
	years := []int{firstYear, secondYear, rollbackYear}
	priorSequences := make(map[int]sequenceSnapshot, len(years))
	for _, year := range years {
		priorSequences[year], err = readSequenceSnapshot(db, year)
		if err != nil {
			t.Fatal("could not inspect test sequence state")
		}
	}

	customer := models.Customer{
		Name:    "Bill numbering integration test",
		Mobile:  "0000000000",
		GSTNo:   "",
		Email:   "",
		Address: "",
	}
	if err := db.Create(&customer).Error; err != nil {
		t.Fatal("could not create the isolated test customer")
	}
	defer func() {
		if err := db.Where(
			"`billId` IN (?)",
			db.Model(&models.Bill{}).Select("billId").Where("`customerId` = ?", customer.CustomerID),
		).Delete(&models.BillItem{}).Error; err != nil {
			t.Errorf("could not clean up isolated test bill items: %v", err)
		}
		if err := db.Where("`customerId` = ?", customer.CustomerID).Delete(&models.Bill{}).Error; err != nil {
			t.Errorf("could not clean up isolated test bills: %v", err)
		}
		if err := db.Delete(&customer).Error; err != nil {
			t.Errorf("could not clean up isolated test customer: %v", err)
		}
		for year, snapshot := range priorSequences {
			if snapshot.exists {
				if err := db.Model(&models.BillNumberSequence{}).
					Where("calendar_year = ?", year).
					Update("last_number", snapshot.lastNumber).Error; err != nil {
					t.Errorf("could not restore isolated test sequence for year %d: %v", year, err)
				}
			} else if err := db.Where("calendar_year = ?", year).
				Delete(&models.BillNumberSequence{}).Error; err != nil {
				t.Errorf("could not remove isolated test sequence for year %d: %v", year, err)
			}
		}
	}()

	service := NewService(db)
	first := integrationBill(customer.CustomerID, firstYear)
	replayed, firstItems, err := service.CreateWithItemsAndIdempotency(
		&first, integrationSingleBillItem(), true, integrationKey(t),
	)
	if err != nil || replayed {
		t.Fatalf("first bill creation failed or was unexpectedly replayed: %v", err)
	}
	if want := fmt.Sprintf("%02d/01", firstYear%100); first.BillNo != want {
		t.Fatalf("first bill number = %q, want %q", first.BillNo, want)
	}
	if len(firstItems) != 1 || firstItems[0].BillID != first.BillID || firstItems[0].ItemID == 0 {
		t.Fatalf("saved bill items were not returned with generated identifiers: %+v", firstItems)
	}
	if first.GSTAmount != 18 || first.Amount != 118 || first.ItemCount != 1 {
		t.Fatalf("GST bill totals are inconsistent: %+v", first)
	}
	var createdPaymentCount int64
	if err := db.Model(&models.CustomerPayment{}).
		Where("`customerId` = ?", customer.CustomerID).
		Count(&createdPaymentCount).Error; err != nil {
		t.Fatal("could not check for payments created with the bill")
	}
	if createdPaymentCount != 0 {
		t.Fatalf("bill creation created %d customer payment records, want none", createdPaymentCount)
	}
	for _, item := range firstItems {
		if models.IsGSTSummaryName(item.Name) {
			t.Fatalf("GST summary was inserted as a bill item: %+v", item)
		}
	}
	var persistedItemCount int64
	if err := db.Model(&models.BillItem{}).Where("`billId` = ?", first.BillID).
		Count(&persistedItemCount).Error; err != nil {
		t.Fatal("could not count persisted work items")
	}
	if persistedItemCount != 1 {
		t.Fatalf("persisted %d bill-item rows, want only the one work item", persistedItemCount)
	}
	sequenceAfterFirst, err := readSequenceSnapshot(db, firstYear)
	if err != nil {
		t.Fatal("could not inspect sequence after first bill")
	}

	retry := integrationBill(customer.CustomerID, firstYear)
	replayed, retryItems, err := service.CreateWithItemsAndIdempotency(
		&retry, integrationSingleBillItem(), true, *first.CreateRequestKey,
	)
	if err != nil || !replayed || retry.BillID != first.BillID || retry.BillNo != first.BillNo {
		t.Fatalf("idempotent retry did not return the original bill: replayed=%t, err=%v", replayed, err)
	}
	if len(retryItems) != len(firstItems) || retryItems[0].ItemID != firstItems[0].ItemID {
		t.Fatalf("idempotent retry did not return existing item records: %+v", retryItems)
	}
	sequenceAfterRetry, err := readSequenceSnapshot(db, firstYear)
	if err != nil {
		t.Fatal("could not inspect sequence after idempotent retry")
	}
	if sequenceAfterFirst != sequenceAfterRetry {
		t.Fatalf("idempotent retry consumed a bill number: before=%+v after=%+v",
			sequenceAfterFirst, sequenceAfterRetry)
	}

	manyBill := integrationBill(customer.CustomerID, firstYear)
	const manyItemsCount = 500
	manyItems := make([]models.BillItem, manyItemsCount)
	for i := range manyItems {
		manyItems[i] = integrationBillItem(fmt.Sprintf("Integration item %03d", i+1), 1, 1)
	}
	_, savedManyItems, err := service.CreateWithItemsAndIdempotency(
		&manyBill, manyItems, false, integrationKey(t),
	)
	if err != nil || len(savedManyItems) != manyItemsCount {
		t.Fatalf("bill with many items was not saved atomically: saved=%d err=%v",
			len(savedManyItems), err)
	}
	if manyBill.GSTAmount != 0 || manyBill.Amount != manyItemsCount ||
		manyBill.ItemCount != manyItemsCount {
		t.Fatalf("GST-disabled bill totals are inconsistent: %+v", manyBill)
	}

	const concurrentBills = 8
	type creationResult struct {
		bill models.Bill
		err  error
	}
	results := make(chan creationResult, concurrentBills)
	keys := make([]string, concurrentBills)
	for i := range keys {
		keys[i] = integrationKey(t)
	}
	var workers sync.WaitGroup
	for i := 0; i < concurrentBills; i++ {
		key := keys[i]
		workers.Add(1)
		go func() {
			defer workers.Done()
			bill := integrationBill(customer.CustomerID, firstYear)
			_, _, err := service.CreateWithItemsAndIdempotency(&bill, integrationBillItems(), false, key)
			results <- creationResult{bill: bill, err: err}
		}()
	}
	workers.Wait()
	close(results)

	allocated := map[string]bool{first.BillNo: true, manyBill.BillNo: true}
	for result := range results {
		if result.err != nil {
			t.Errorf("concurrent bill creation failed: %v", result.err)
			continue
		}
		if allocated[result.bill.BillNo] {
			t.Errorf("duplicate concurrent bill number allocated: %s", result.bill.BillNo)
		}
		allocated[result.bill.BillNo] = true
	}
	if len(allocated) != concurrentBills+2 {
		t.Fatalf("got %d unique bill numbers, want %d", len(allocated), concurrentBills+2)
	}

	nextYearBill := integrationBill(customer.CustomerID, secondYear)
	if _, _, err := service.CreateWithItemsAndIdempotency(&nextYearBill, integrationBillItems(), false, integrationKey(t)); err != nil {
		t.Fatal("first bill of the next calendar year failed")
	}
	if want := fmt.Sprintf("%02d/01", secondYear%100); nextYearBill.BillNo != want {
		t.Fatalf("new-year bill number = %q, want %q", nextYearBill.BillNo, want)
	}

	beforeItemRollback, err := readSequenceSnapshot(db, firstYear)
	if err != nil {
		t.Fatal("could not inspect item rollback test sequence")
	}
	const failItemCallback = "billing_app_test_fail_bill_item_create"
	if err := db.Callback().Create().Before("gorm:create").Register(
		failItemCallback,
		func(tx *gorm.DB) {
			if tx.Statement.Table == "bill_items" {
				tx.AddError(errors.New("forced bill item insert failure"))
			}
		},
	); err != nil {
		t.Fatalf("could not register item-insert failure callback: %v", err)
	}
	defer func() {
		if err := db.Callback().Create().Remove(failItemCallback); err != nil {
			t.Errorf("could not remove item-insert failure callback: %v", err)
		}
	}()
	failedKey := integrationKey(t)
	failedBill := integrationBill(customer.CustomerID, firstYear)
	if _, _, err := service.CreateWithItemsAndIdempotency(&failedBill, integrationBillItems(), false, failedKey); err == nil {
		t.Fatal("bill creation unexpectedly succeeded when item insertion failed")
	}
	var failedBillCount int64
	if err := db.Model(&models.Bill{}).Where("`createRequestKey` = ?", failedKey).Count(&failedBillCount).Error; err != nil {
		t.Fatal("could not verify bill rollback after item failure")
	}
	if failedBillCount != 0 {
		t.Fatal("bill remained after its item insertion failed")
	}
	afterItemRollback, err := readSequenceSnapshot(db, firstYear)
	if err != nil {
		t.Fatal("could not inspect sequence after item insertion rollback")
	}
	if beforeItemRollback != afterItemRollback {
		t.Fatalf("sequence changed despite item insertion rollback: before=%+v after=%+v",
			beforeItemRollback, afterItemRollback)
	}

	beforeRollback, err := readSequenceSnapshot(db, rollbackYear)
	if err != nil {
		t.Fatal("could not inspect rollback test sequence")
	}
	invalidDateBill := integrationBill(customer.CustomerID, rollbackYear)
	invalidDateBill.Date = time.Date(rollbackYear, time.January, 1, 0, 0, 0, 0, time.UTC)
	if _, _, err := service.CreateWithItemsAndIdempotency(
		&invalidDateBill, integrationBillItems(), false, integrationKey(t),
	); err == nil {
		t.Fatal("bill with a MySQL-out-of-range issue date was unexpectedly created")
	}
	afterRollback, err := readSequenceSnapshot(db, rollbackYear)
	if err != nil {
		t.Fatal("could not inspect sequence after failed creation")
	}
	if beforeRollback != afterRollback {
		t.Fatalf("sequence changed despite bill creation rollback: before=%+v after=%+v", beforeRollback, afterRollback)
	}
}

type sequenceSnapshot struct {
	exists     bool
	lastNumber int32
}

func readSequenceSnapshot(db *gorm.DB, year int) (sequenceSnapshot, error) {
	var sequence models.BillNumberSequence
	err := db.Where("calendar_year = ?", year).First(&sequence).Error
	if err == gorm.ErrRecordNotFound {
		return sequenceSnapshot{}, nil
	}
	if err != nil {
		return sequenceSnapshot{}, err
	}
	return sequenceSnapshot{exists: true, lastNumber: sequence.LastNumber}, nil
}

func findUnusedYearPair(db *gorm.DB) (int, int, error) {
	for year := 9000; year < 9998; year++ {
		firstAvailable, err := isYearUnused(db, year)
		if err != nil {
			return 0, 0, err
		}
		secondAvailable, err := isYearUnused(db, year+1)
		if err != nil {
			return 0, 0, err
		}
		if firstAvailable && secondAvailable {
			return year, year + 1, nil
		}
	}
	return 0, 0, fmt.Errorf("no unused adjacent calendar years available in isolated test database")
}

func isYearUnused(db *gorm.DB, year int) (bool, error) {
	var sequenceCount int64
	if err := db.Model(&models.BillNumberSequence{}).
		Where("calendar_year = ?", year).
		Count(&sequenceCount).Error; err != nil {
		return false, err
	}
	var billCount int64
	billNoPrefix := fmt.Sprintf("%02d/%%", year%100)
	if err := db.Model(&models.Bill{}).
		Where("`billNo` LIKE ?", billNoPrefix).
		Count(&billCount).Error; err != nil {
		return false, err
	}
	return sequenceCount == 0 && billCount == 0, nil
}

func integrationBill(customerID int32, year int) models.Bill {
	return models.Bill{
		CustomerID:    customerID,
		Date:          time.Date(year, time.January, 1, 9, 0, 0, 0, time.UTC),
		GSTStatus:     0,
		GSTAmount:     0,
		Amount:        100,
		EngineersName: "Test Engineer",
		SiteName:      "Test Site",
		Location:      "Test Location",
		ItemCount:     1,
	}
}

func integrationBillItems() []models.BillItem {
	return []models.BillItem{
		integrationBillItem("Integration item one", 40, 1),
		integrationBillItem("Integration item two", 60, 1),
	}
}

func integrationSingleBillItem() []models.BillItem {
	return []models.BillItem{
		integrationBillItem("Integration item", 100, 1),
	}
}

func integrationBillItem(name string, rate int32, unit float64) models.BillItem {
	return models.BillItem{Name: name, Rate: &rate, Unit: &unit}
}

func integrationKey(t *testing.T) string {
	t.Helper()
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		t.Fatal("could not generate isolated test idempotency key")
	}
	return fmt.Sprintf("%x-%x-%x-%x-%x", value[0:4], value[4:6], value[6:8], value[8:10], value[10:16])
}

func mysqlDatabaseName(dsn string) string {
	separator := strings.Index(dsn, "/")
	if separator < 0 {
		return ""
	}
	databaseName := strings.SplitN(dsn[separator+1:], "?", 2)[0]
	return databaseName
}
