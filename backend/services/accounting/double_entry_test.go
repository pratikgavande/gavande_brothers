package accounting

import (
	"testing"

	"billing-app/models"
)

func TestValidateDraftVoucherLinesAllowsUnbalancedDraft(t *testing.T) {
	lines := []VoucherLineInput{
		{AccountID: 1, Debit: models.Money(10000)},
		{AccountID: 2, Credit: models.Money(2500)},
	}
	if err := validateDraftVoucherLines(lines); err != nil {
		t.Fatalf("valid unbalanced draft lines returned error: %v", err)
	}
}

func TestValidateDraftVoucherLinesRejectsInvalidSidesAndAmounts(t *testing.T) {
	tests := []struct {
		name  string
		lines []VoucherLineInput
	}{
		{
			name: "empty line",
			lines: []VoucherLineInput{
				{AccountID: 1, Debit: 0},
				{AccountID: 2, Credit: 1},
			},
		},
		{
			name: "both sides",
			lines: []VoucherLineInput{
				{AccountID: 1, Debit: 1, Credit: 1},
				{AccountID: 2, Credit: 1},
			},
		},
		{
			name: "amount exceeds decimal column",
			lines: []VoucherLineInput{
				{AccountID: 1, Debit: models.Money(maxAccountingAmountCents + 1)},
				{AccountID: 2, Credit: 1},
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if err := validateDraftVoucherLines(test.lines); err == nil {
				t.Fatal("invalid draft lines were accepted")
			}
		})
	}
}

func TestReportAccountBalancesUseDebitAndCreditSides(t *testing.T) {
	tests := []struct {
		name        string
		balance     models.Money
		normalDebit bool
		debit       models.Money
		credit      models.Money
	}{
		{name: "asset debit", balance: 12345, normalDebit: true, debit: 12345},
		{name: "asset credit", balance: -2345, normalDebit: true, credit: 2345},
		{name: "liability credit", balance: 500, normalDebit: false, credit: 500},
		{name: "liability debit", balance: -75, normalDebit: false, debit: 75},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			account := makeReportAccount(accountAggregate{AccountCode: "TEST"}, test.balance, test.normalDebit)
			if account.DebitBalance != test.debit || account.CreditBalance != test.credit {
				t.Fatalf("got debit %v and credit %v; want debit %v and credit %v",
					account.DebitBalance, account.CreditBalance, test.debit, test.credit)
			}
		})
	}
}
