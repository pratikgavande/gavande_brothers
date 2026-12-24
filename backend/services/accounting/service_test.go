package accounting

import (
	"strings"
	"testing"
	"time"

	"billing-app/models"
)

func TestValidateExpenseInput(t *testing.T) {
	amount, err := models.ParseMoney("1250.75")
	if err != nil {
		t.Fatal(err)
	}
	valid := ExpenseInput{
		Amount: amount, Category: "Site Expenses", Description: "Site fuel",
		Date: time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC), PaymentMethod: "UPI",
	}
	if err := ValidateExpenseInput(valid); err != nil {
		t.Fatalf("ValidateExpenseInput(valid) error = %v", err)
	}

	tests := []struct {
		name  string
		input ExpenseInput
	}{
		{name: "zero amount", input: ExpenseInput{Category: valid.Category, Description: valid.Description, Date: valid.Date, PaymentMethod: valid.PaymentMethod}},
		{name: "amount exceeds decimal range", input: ExpenseInput{Amount: maxExpenseAmount + 1, Category: valid.Category, Description: valid.Description, Date: valid.Date, PaymentMethod: valid.PaymentMethod}},
		{name: "invalid category", input: ExpenseInput{Amount: valid.Amount, Category: "Unknown", Description: valid.Description, Date: valid.Date, PaymentMethod: valid.PaymentMethod}},
		{name: "empty description", input: ExpenseInput{Amount: valid.Amount, Category: valid.Category, Description: "  ", Date: valid.Date, PaymentMethod: valid.PaymentMethod}},
		{name: "invalid date", input: ExpenseInput{Amount: valid.Amount, Category: valid.Category, Description: valid.Description, PaymentMethod: valid.PaymentMethod}},
		{name: "invalid payment method", input: ExpenseInput{Amount: valid.Amount, Category: valid.Category, Description: valid.Description, Date: valid.Date, PaymentMethod: "Wire"}},
		{name: "description exceeds text limit", input: ExpenseInput{Amount: valid.Amount, Category: valid.Category, Description: strings.Repeat("x", 65536), Date: valid.Date, PaymentMethod: valid.PaymentMethod}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if err := ValidateExpenseInput(test.input); err == nil {
				t.Fatal("ValidateExpenseInput() accepted invalid input")
			}
		})
	}
}

func TestAccountingExpenseCategoryAndPaymentMethodOptions(t *testing.T) {
	for _, category := range []string{
		"Site Expenses", "Office Expenses", "Employee Salary",
		"Maintenance & Repairs", "Travel & Conveyance", "Other",
	} {
		if !IsValidExpenseCategory(category) {
			t.Errorf("IsValidExpenseCategory(%q) = false", category)
		}
	}
	for _, method := range []string{"Cash", "UPI", "Bank Transfer", "Cheque", "Other"} {
		if !IsValidPaymentMethod(method) {
			t.Errorf("IsValidPaymentMethod(%q) = false", method)
		}
	}
}

func TestAccountingHistoryUnionFiltersIncomeAndExpensesBySameDateRange(t *testing.T) {
	start := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2027, 3, 31, 0, 0, 0, 0, time.UTC)

	query, args := accountingHistoryUnion(TransactionFilters{
		StartDate: &start,
		EndDate:   &end,
	})

	wantArgs := []any{"2026-04-01", "2027-03-31", "expense", "2026-04-01", "2027-03-31"}
	if len(args) != len(wantArgs) {
		t.Fatalf("got %d query args, want %d: %#v", len(args), len(wantArgs), args)
	}
	for i := range wantArgs {
		if args[i] != wantArgs[i] {
			t.Errorf("query arg %d = %#v, want %#v", i, args[i], wantArgs[i])
		}
	}
	for _, fragment := range []string{
		"p.amountReceived > 0",
		"p.paymentDate >= ?",
		"p.paymentDate <= ?",
		"t.transactionType = ?",
		"t.transactionDate >= ?",
		"t.transactionDate <= ?",
		"CAST(p.amountReceived AS CHAR) AS amount",
	} {
		if !strings.Contains(query, fragment) {
			t.Errorf("history query does not contain %q", fragment)
		}
	}
}

func TestListTransactionsRejectsInvalidSortBeforeDatabaseAccess(t *testing.T) {
	service := NewService(nil)
	records, total, err := service.ListTransactions(1, 20, TransactionFilters{}, TransactionSort("invalid"))
	if err == nil {
		t.Fatal("ListTransactions accepted an invalid sort order")
	}
	if records != nil || total != 0 {
		t.Fatalf("invalid sort returned records or count: records=%v total=%d", records, total)
	}
}
