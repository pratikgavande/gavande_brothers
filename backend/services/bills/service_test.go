package bills

import (
	"errors"
	"testing"

	"billing-app/models"
)

func TestNextBillNumberUsesCalendarYearAndMinimumTwoDigitPadding(t *testing.T) {
	tests := []struct {
		name       string
		year       int
		lastNumber int32
		wantNumber string
		wantNext   int32
	}{
		{name: "first bill", year: 2026, lastNumber: 0, wantNumber: "26/01", wantNext: 1},
		{name: "next bill", year: 2026, lastNumber: 1, wantNumber: "26/02", wantNext: 2},
		{name: "new calendar year", year: 2027, lastNumber: 0, wantNumber: "27/01", wantNext: 1},
		{name: "above 99", year: 2026, lastNumber: 99, wantNumber: "26/100", wantNext: 100},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			gotNumber, gotNext, err := nextBillNumber(test.year, test.lastNumber)
			if err != nil {
				t.Fatal(err)
			}
			if gotNumber != test.wantNumber || gotNext != test.wantNext {
				t.Fatalf("nextBillNumber() = (%q, %d), want (%q, %d)",
					gotNumber, gotNext, test.wantNumber, test.wantNext)
			}
		})
	}
}

func TestNextBillNumberRejectsOutOfRangeSequence(t *testing.T) {
	if _, _, err := nextBillNumber(2026, -1); err == nil {
		t.Fatal("negative sequence value was accepted")
	}
	if _, _, err := nextBillNumber(2026, 2_147_483_647); err == nil {
		t.Fatal("sequence overflow was accepted")
	}
}

func TestCalculateBillItems(t *testing.T) {
	item := func(name string, rate int32, unit float64) models.BillItem {
		return models.BillItem{Name: name, Rate: &rate, Unit: &unit}
	}
	tests := []struct {
		name        string
		items       []models.BillItem
		includeGST  bool
		wantAmounts []int32
		wantTotal   int32
		wantGST     int32
		wantErr     error
	}{
		{
			name:        "one item",
			items:       []models.BillItem{item("Work", 25, 5)},
			wantAmounts: []int32{125},
			wantTotal:   125,
		},
		{
			name:        "multiple items",
			items:       []models.BillItem{item("One", 100, 2.5), item("Two", 250, 3)},
			wantAmounts: []int32{250, 750},
			wantTotal:   1000,
		},
		{
			name: "many items",
			items: func() []models.BillItem {
				items := make([]models.BillItem, 500)
				for i := range items {
					items[i] = item("Work", 1, 1)
				}
				return items
			}(),
			wantAmounts: func() []int32 {
				amounts := make([]int32, 500)
				for i := range amounts {
					amounts[i] = 1
				}
				return amounts
			}(),
			wantTotal: 500,
		},
		{
			name:        "optional CGST and SGST",
			items:       []models.BillItem{item("Work", 50, 2)},
			includeGST:  true,
			wantAmounts: []int32{100},
			wantTotal:   118,
			wantGST:     18,
		},
		{
			name:    "zero items",
			wantErr: ErrBillItemsRequired,
		},
		{
			name:    "invalid measurement",
			items:   []models.BillItem{{Name: "Work"}},
			wantErr: models.ErrInvalidBillItemMeasurement,
		},
		{
			name:    "GST summary is not a work item",
			items:   []models.BillItem{item(models.CGSTSummaryName, 50, 1)},
			wantErr: models.ErrInvalidBillItemMeasurement,
		},
		{
			name:    "int32 overflow",
			items:   []models.BillItem{item("One", 2_147_483_647, 1), item("Two", 1, 1)},
			wantErr: ErrBillTotalOutOfRange,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			items, total, gst, err := calculateBillItems(test.items, test.includeGST)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("calculateBillItems() error = %v, want %v", err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if total != test.wantTotal || gst != test.wantGST {
				t.Fatalf("calculateBillItems() total/GST = %d/%d, want %d/%d",
					total, gst, test.wantTotal, test.wantGST)
			}
			if len(items) != len(test.wantAmounts) {
				t.Fatalf("calculateBillItems() returned %d items, want %d", len(items), len(test.wantAmounts))
			}
			for i, want := range test.wantAmounts {
				if items[i].Amount != want {
					t.Errorf("item %d amount = %d, want %d", i, items[i].Amount, want)
				}
			}
			if test.includeGST && len(items) != 1 {
				t.Fatalf("GST summary lines were persisted as bill items; got %d item rows", len(items))
			}
		})
	}
}

func TestSameBillItemsComparesStoredPayloadFields(t *testing.T) {
	date := "2026-12-01"
	rate := int32(500)
	unit := 2.5
	request := []models.BillItem{{
		Name: "Excavation", Rate: &rate, Unit: &unit, Amount: 1250, Date: &date,
	}}
	existing := []models.BillItem{{
		ItemID: 4, BillID: 8,
		Name: "Excavation", Rate: &rate, Unit: &unit, Amount: 1250, Date: &date,
	}}
	if !sameBillItems(existing, request) {
		t.Fatal("identical item payload did not match persisted item")
	}
	differentUnit := 2.7
	request[0].Unit = &differentUnit
	if sameBillItems(existing, request) {
		t.Fatal("changed item unit matched persisted item")
	}
}
