package models

import "testing"

func TestCalculateBillItemAmount(t *testing.T) {
	tests := []struct {
		name string
		rate int32
		unit float64
		want int32
	}{
		{name: "integer quantity", rate: 500, unit: 10, want: 5000},
		{name: "decimal quantity", rate: 10000, unit: 2.7, want: 27000},
		{name: "nearest rupee rounding", rate: 1, unit: 1.555, want: 2},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			amount, err := CalculateBillItemAmount(&test.rate, &test.unit)
			if err != nil {
				t.Fatal(err)
			}
			if amount != test.want {
				t.Fatalf("CalculateBillItemAmount() = %d, want %d", amount, test.want)
			}
		})
	}
}

func TestCalculateBillItemAmountRejectsInvalidInputs(t *testing.T) {
	rate := int32(10)
	unit := 1.0001
	if _, err := CalculateBillItemAmount(&rate, &unit); err != ErrInvalidBillItemMeasurement {
		t.Fatalf("excess unit precision error = %v, want %v", err, ErrInvalidBillItemMeasurement)
	}

	unit = 0
	if _, err := CalculateBillItemAmount(&rate, &unit); err != ErrInvalidBillItemMeasurement {
		t.Fatalf("zero unit error = %v, want %v", err, ErrInvalidBillItemMeasurement)
	}

	unit = 0.000000001
	if _, err := CalculateBillItemAmount(&rate, &unit); err != ErrInvalidBillItemMeasurement {
		t.Fatalf("sub-milli unit error = %v, want %v", err, ErrInvalidBillItemMeasurement)
	}

	unit = 1
	rate = -1
	if _, err := CalculateBillItemAmount(&rate, &unit); err != ErrInvalidBillItemMeasurement {
		t.Fatalf("negative rate error = %v, want %v", err, ErrInvalidBillItemMeasurement)
	}

	rate = 2_147_483_647
	unit = 2
	if _, err := CalculateBillItemAmount(&rate, &unit); err != ErrBillItemAmountOutOfRange {
		t.Fatalf("overflow error = %v, want %v", err, ErrBillItemAmountOutOfRange)
	}
}
