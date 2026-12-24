package models

import (
	"encoding/json"
	"sync"
	"testing"

	"gorm.io/gorm/schema"
)

func TestParseMoneyUsesExactCents(t *testing.T) {
	tests := map[string]Money{
		"0":             0,
		"12":            1200,
		"12.3":          1230,
		"12.34":         1234,
		"-12.34":        -1234,
		"9999999999.99": Money(maxCustomerPaymentCents),
	}
	for input, want := range tests {
		got, err := ParseMoney(input)
		if err != nil {
			t.Errorf("ParseMoney(%q) error = %v", input, err)
			continue
		}
		if got != want {
			t.Errorf("ParseMoney(%q) = %d, want %d", input, got, want)
		}
	}
}

func TestCustomerPaymentAmountsAllowZeroTDS(t *testing.T) {
	tests := []struct {
		name           string
		amountReceived Money
		tdsAmount      Money
		want           bool
	}{
		{name: "received payment without TDS", amountReceived: 12500, tdsAmount: 0, want: true},
		{name: "TDS-only entry", amountReceived: 0, tdsAmount: 500, want: true},
		{name: "both amounts zero", amountReceived: 0, tdsAmount: 0, want: false},
		{name: "negative TDS", amountReceived: 12500, tdsAmount: -1, want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := HasValidCustomerPaymentAmounts(tt.amountReceived, tt.tdsAmount); got != tt.want {
				t.Fatalf("HasValidCustomerPaymentAmounts(%d, %d) = %t, want %t",
					tt.amountReceived, tt.tdsAmount, got, tt.want)
			}
		})
	}
}

func TestCustomerPaymentMoneyFieldsDoNotDeclareDecimalDefaults(t *testing.T) {
	parsed, err := schema.Parse(&CustomerPayment{}, &sync.Map{}, schema.NamingStrategy{})
	if err != nil {
		t.Fatal(err)
	}
	for _, fieldName := range []string{"AmountReceived", "TDSAmount"} {
		field := parsed.LookUpField(fieldName)
		if field == nil {
			t.Fatalf("GORM schema is missing %s", fieldName)
		}
		if field.HasDefaultValue {
			t.Errorf("%s unexpectedly declares a GORM default of %q", fieldName, field.DefaultValue)
		}
	}
}

func TestLedgerBillPaymentsAndTDSUseConsistentPaise(t *testing.T) {
	billed, err := ParseMoney("7602600")
	if err != nil {
		t.Fatal(err)
	}
	received, err := ParseMoney("10000.00")
	if err != nil {
		t.Fatal(err)
	}
	tds, err := ParseMoney("1000.00")
	if err != nil {
		t.Fatal(err)
	}

	if got := billed.String(); got != "7602600.00" {
		t.Fatalf("bill amount = %s, want 7602600.00", got)
	}
	if got := (billed - received - tds).String(); got != "7591600.00" {
		t.Fatalf("customer balance = %s, want 7591600.00", got)
	}
}

func TestParseMoneyRejectsInvalidOrExcessPrecision(t *testing.T) {
	for _, input := range []string{"", ".50", "1.", "1.234", "1.2.3", "1e2", "+1", "--1", "92233720368547759"} {
		if _, err := ParseMoney(input); err == nil {
			t.Errorf("ParseMoney(%q) accepted invalid input", input)
		}
	}
}

func TestMoneyJSONUsesDecimalStrings(t *testing.T) {
	var amount Money
	if err := json.Unmarshal([]byte(`"123.45"`), &amount); err != nil {
		t.Fatal(err)
	}
	if amount != 12345 {
		t.Fatalf("decoded money = %d cents, want 12345", amount)
	}

	encoded, err := json.Marshal(amount)
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) != `"123.45"` {
		t.Fatalf("encoded money = %s, want %q", encoded, `"123.45"`)
	}
	if err := json.Unmarshal([]byte(`123.45`), &amount); err == nil {
		t.Fatal("money JSON accepted a floating-point number")
	}
}
