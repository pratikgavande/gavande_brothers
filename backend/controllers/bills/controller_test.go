package bills

import (
	"encoding/json"
	"testing"
	"time"

	"billing-app/models"
)

func TestCreateBillRequestToModels(t *testing.T) {
	customerID := int32(7)
	date := time.Date(2026, 11, 10, 9, 0, 0, 0, time.FixedZone("IST", 5*60*60+30*60))
	gstStatus := int8(0)
	engineer, site, location := "Engineer", "Site", "Pune"
	name, rate, unit := "Service", int32(1000), 1.0
	request := createBillRequest{
		CustomerID: &customerID, Date: &date,
		GSTStatus:     &gstStatus,
		EngineersName: &engineer, SiteName: &site, Location: &location,
		Items: []createBillItemRequest{{
			Name: &name, Rate: &rate, Unit: &unit,
		}},
	}

	bill, items, includeCGSTSGST, ok := request.toModels()
	if !ok {
		t.Fatal("complete bill request was rejected")
	}
	if bill.BillNo != "" || bill.CustomerID != customerID || bill.Amount != 0 ||
		bill.ItemCount != 1 || includeCGSTSGST {
		t.Fatalf("unexpected bill mapping: %+v", bill)
	}
	if len(items) != 1 || items[0].Name != name ||
		items[0].Rate == nil || *items[0].Rate != rate ||
		items[0].Unit == nil || *items[0].Unit != unit {
		t.Fatalf("unexpected item mapping: %+v", items)
	}

	var requestWithIgnoredLegacyFields createBillRequest
	if err := json.Unmarshal([]byte(`{
		"bill_no":"26/01",
		"amount_received":100,
		"amount_pending":900,
		"payment_date":"2026-11-10",
		"payment_method":"UPI",
		"customer_id":7,
		"date":"2026-11-10T09:00:00+05:30",
		"gst_status":0,
		"gst_amount":999,
		"amount":9999,
		"engineers_name":"Engineer",
		"site_name":"Site",
		"location":"Pune",
		"item_count":99,
		"items":[{"name":" Service ","rate":1000,"unit":1,"amount":9999}]
	}`), &requestWithIgnoredLegacyFields); err != nil {
		t.Fatal(err)
	}
	created, createdItems, _, ok := requestWithIgnoredLegacyFields.toModels()
	if !ok || created.Amount != 0 || created.GSTAmount != 0 {
		t.Fatalf("client-supplied amounts affected the automatic calculation: %+v", created)
	}
	if created.ItemCount != 1 || createdItems[0].Name != "Service" {
		t.Fatalf("item count or item normalization failed: bill=%+v items=%+v", created, createdItems)
	}

	request.CustomerID = nil
	if _, _, _, ok := request.toModels(); ok {
		t.Fatal("bill with missing customer_id was accepted")
	}
	request.CustomerID = &customerID
	customerID = 0
	if _, _, _, ok := request.toModels(); ok {
		t.Fatal("bill with non-positive customer_id was accepted")
	}
	customerID = 7
	request.Items = nil
	if _, _, _, ok := request.toModels(); ok {
		t.Fatal("bill with no items was accepted")
	}
	request.Items = []createBillItemRequest{{Name: &name, Unit: &unit}}
	if _, _, _, ok := request.toModels(); ok {
		t.Fatal("bill with an item missing rate was accepted")
	}
	gstItemName := models.CGSTSummaryName
	request.Items = []createBillItemRequest{{Name: &gstItemName, Rate: &rate, Unit: &unit}}
	if _, _, _, ok := request.toModels(); ok {
		t.Fatal("GST summary label was accepted as a bill item")
	}
}

func TestBillPatchPreservesExplicitZeroAndRejectsOwnershipChanges(t *testing.T) {
	updates, err := billPatch(map[string]json.RawMessage{
		"gst_amount": json.RawMessage(`0`),
	})
	if err != nil {
		t.Fatal(err)
	}
	if updates["gstAmount"] != int32(0) {
		t.Fatalf("explicit zero values were not preserved: %#v", updates)
	}

	for _, field := range []string{"bill_id", "bill_no", "customer_id", "amount", "amount_received", "amount_pending", "status"} {
		if _, err := billPatch(map[string]json.RawMessage{field: json.RawMessage(`1`)}); err == nil {
			t.Errorf("expected %s to be rejected by bill PATCH", field)
		}
	}
}

func TestParseUpdateBillItems(t *testing.T) {
	items, err := parseUpdateBillItems(json.RawMessage(`[
		{"item_id":12,"name":" Service ","rate":1500,"unit":2.5,"date":"2026-12-09"},
		{"name":"New item","rate":300,"unit":1,"date":null}
	]`))
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 || items[0].ItemID != 12 || items[0].Name != "Service" ||
		items[0].Rate == nil || *items[0].Rate != 1500 ||
		items[0].Unit == nil || *items[0].Unit != 2.5 ||
		items[0].Date == nil || *items[0].Date != "2026-12-09" ||
		items[1].ItemID != 0 || items[1].Date != nil {
		t.Fatalf("unexpected parsed bill items: %+v", items)
	}

	for _, invalid := range []string{
		`[]`,
		`[{"item_id":0,"name":"Item","rate":1,"unit":1}]`,
		`[{"name":"Item","rate":1,"unit":1,"amount":1}]`,
		`[{"name":" ","rate":1,"unit":1}]`,
	} {
		if _, err := parseUpdateBillItems(json.RawMessage(invalid)); err == nil {
			t.Errorf("expected invalid item payload to be rejected: %s", invalid)
		}
	}
}

func TestBillResponseOmitsLegacyPaymentFields(t *testing.T) {
	response := newBillResponse(models.Bill{BillNo: "26/01", Amount: 100})
	data, err := json.Marshal(response)
	if err != nil {
		t.Fatal(err)
	}

	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"amount_received", "amount_pending", "payment_status"} {
		if _, ok := fields[field]; ok {
			t.Errorf("bill response must not contain the legacy %q field", field)
		}
	}
}

func TestCreatedBillResponseIncludesSavedItemIdentifiers(t *testing.T) {
	response := newCreatedBillResponse(
		models.Bill{BillID: 8, BillNo: "26/01", Amount: 100},
		[]models.BillItem{{ItemID: 12, BillID: 8, Name: "Service", Amount: 100}},
	)
	data, err := json.Marshal(response)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		t.Fatal(err)
	}
	var items []models.BillItem
	if err := json.Unmarshal(fields["items"], &items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].ItemID != 12 || items[0].BillID != 8 {
		t.Fatalf("creation response omitted saved item identifiers: %+v", items)
	}
}
