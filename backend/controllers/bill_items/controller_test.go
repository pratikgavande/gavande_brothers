package bill_items

import (
	"encoding/json"
	"testing"

	"billing-app/models"
)

func TestCreateBillItemRequestToModel(t *testing.T) {
	name, rate, unit := "Installation", int32(500), 2.0
	date := "legacy-text-date"
	request := createBillItemRequest{
		Name: &name, Rate: &rate, Unit: &unit, Date: &date,
	}

	item, ok := request.toModel()
	if !ok {
		t.Fatal("complete bill item request was rejected")
	}
	if item.Name != name || item.Rate == nil || *item.Rate != rate ||
		item.Unit == nil || *item.Unit != unit || item.Amount != 1000 ||
		item.Date == nil || *item.Date != date {
		t.Fatalf("unexpected bill item mapping: %+v", item)
	}

	request.Date = nil
	if _, ok := request.toModel(); !ok {
		t.Fatal("nullable text date should be optional")
	}
	request.Unit = nil
	if _, ok := request.toModel(); ok {
		t.Fatal("bill item with only one measurement was accepted")
	}

	taxRowName := models.CGSTSummaryName
	taxRow := createBillItemRequest{
		Name: &taxRowName, Rate: &rate, Unit: &unit,
	}
	if _, ok := taxRow.toModel(); ok {
		t.Fatal("GST summary was accepted as an actual bill item")
	}
}

func TestBillItemPatchAllowsClearingNullableDate(t *testing.T) {
	rate := json.RawMessage(`500`)
	unit := json.RawMessage(`2.750`)
	updates, err := billItemPatch(map[string]json.RawMessage{
		"date": json.RawMessage(`null`),
		"rate": rate,
		"unit": unit,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updates["date"] != nil || updates["rate"] != int32(500) || updates["unit"] != 2.75 {
		t.Fatalf("unexpected patch values: %#v", updates)
	}
	if _, err := billItemPatch(map[string]json.RawMessage{"rate": json.RawMessage(`500.5`)}); err == nil {
		t.Fatal("fractional integer rate was accepted")
	}
	if _, err := billItemPatch(map[string]json.RawMessage{"amount": json.RawMessage(`500`)}); err == nil {
		t.Fatal("manual item amount update was accepted")
	}
	if _, err := billItemPatch(map[string]json.RawMessage{"unit": json.RawMessage(`null`)}); err == nil {
		t.Fatal("nullable unit update was accepted")
	}
	for _, field := range []string{"bill_id", "status"} {
		if _, err := billItemPatch(map[string]json.RawMessage{field: json.RawMessage(`9`)}); err == nil {
			t.Fatalf("%s must not be accepted by item PATCH", field)
		}
	}
}
