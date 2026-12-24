package accounting

import (
	"errors"
	"strings"
	"time"

	"billing-app/models"
)

var (
	ErrReportFilter   = errors.New("invalid accounting report filter")
	ErrReportTooLarge = errors.New("report has more than 5000 rows; narrow the date range")
)

type ReportFilters struct {
	StartDate   *time.Time
	EndDate     *time.Time
	AccountID   *uint64
	VoucherType string
}

type AccountingDashboard struct {
	FinancialYearStart string       `json:"financial_year_start"`
	FinancialYearEnd   string       `json:"financial_year_end"`
	TotalIncome        models.Money `json:"total_income"`
	TotalExpenses      models.Money `json:"total_expenses"`
	CashBalance        models.Money `json:"cash_balance"`
	BankBalance        models.Money `json:"bank_balance"`
	NetProfit          models.Money `json:"net_profit"`
}

type ReportAccountRow struct {
	AccountID     uint64       `json:"account_id"`
	AccountCode   string       `json:"account_code"`
	AccountName   string       `json:"account_name"`
	AccountType   string       `json:"account_type"`
	DebitBalance  models.Money `json:"debit_balance"`
	CreditBalance models.Money `json:"credit_balance"`
}

type ReportTransactionRow struct {
	VoucherDate   time.Time    `json:"voucher_date"`
	VoucherNumber string       `json:"voucher_number"`
	VoucherType   string       `json:"voucher_type"`
	Description   string       `json:"description"`
	AccountCode   string       `json:"account_code"`
	AccountName   string       `json:"account_name"`
	Debit         models.Money `json:"debit"`
	Credit        models.Money `json:"credit"`
}

type AccountingReport struct {
	ReportType       string                 `json:"report_type"`
	StartDate        *time.Time             `json:"start_date,omitempty"`
	EndDate          *time.Time             `json:"end_date,omitempty"`
	Accounts         []ReportAccountRow     `json:"accounts"`
	Transactions     []ReportTransactionRow `json:"transactions"`
	TotalDebit       models.Money           `json:"total_debit"`
	TotalCredit      models.Money           `json:"total_credit"`
	TotalIncome      models.Money           `json:"total_income"`
	TotalExpenses    models.Money           `json:"total_expenses"`
	NetProfit        models.Money           `json:"net_profit"`
	TotalAssets      models.Money           `json:"total_assets"`
	TotalLiabilities models.Money           `json:"total_liabilities"`
	TotalEquity      models.Money           `json:"total_equity"`
}

type accountAggregate struct {
	AccountID   uint64       `gorm:"column:account_id"`
	AccountCode string       `gorm:"column:account_code"`
	AccountName string       `gorm:"column:account_name"`
	AccountType string       `gorm:"column:account_type"`
	Subtype     string       `gorm:"column:account_subtype"`
	Debit       models.Money `gorm:"column:debit"`
	Credit      models.Money `gorm:"column:credit"`
}

func (s *Service) DashboardV2(startDate, endDate time.Time) (AccountingDashboard, error) {
	startDate = dateOnly(startDate)
	endDate = dateOnly(endDate)
	if endDate.Before(startDate) {
		return AccountingDashboard{}, ErrReportFilter
	}
	period, err := s.accountAggregates(&startDate, &endDate, nil, "")
	if err != nil {
		return AccountingDashboard{}, err
	}
	var income, expenses models.Money
	for _, row := range period {
		switch row.AccountType {
		case "income":
			income += row.Credit - row.Debit
		case "expense":
			expenses += row.Debit - row.Credit
		}
	}
	balances, err := s.accountAggregates(nil, &endDate, nil, "")
	if err != nil {
		return AccountingDashboard{}, err
	}
	var cash, bank models.Money
	for _, row := range balances {
		if row.AccountType != "asset" {
			continue
		}
		balance := row.Debit - row.Credit
		switch row.Subtype {
		case "cash":
			cash += balance
		case "bank":
			bank += balance
		}
	}
	net := income - expenses
	return AccountingDashboard{
		FinancialYearStart: startDate.Format("2006-01-02"),
		FinancialYearEnd:   endDate.Format("2006-01-02"),
		TotalIncome:        income, TotalExpenses: expenses, CashBalance: cash,
		BankBalance: bank, NetProfit: net,
	}, nil
}

func (s *Service) Report(reportType string, filters ReportFilters) (AccountingReport, error) {
	reportType = strings.ToLower(strings.TrimSpace(reportType))
	if filters.StartDate != nil {
		value := dateOnly(*filters.StartDate)
		filters.StartDate = &value
	}
	if filters.EndDate != nil {
		value := dateOnly(*filters.EndDate)
		filters.EndDate = &value
	}
	if filters.StartDate != nil && filters.EndDate != nil && filters.EndDate.Before(*filters.StartDate) {
		return AccountingReport{}, ErrReportFilter
	}
	if filters.VoucherType != "" && !validVoucherType(filters.VoucherType) {
		return AccountingReport{}, ErrReportFilter
	}
	report := AccountingReport{
		ReportType: reportType, StartDate: filters.StartDate, EndDate: filters.EndDate,
		Accounts: []ReportAccountRow{}, Transactions: []ReportTransactionRow{},
	}
	switch reportType {
	case "trial-balance":
		if filters.EndDate == nil {
			return AccountingReport{}, ErrReportFilter
		}
		rows, err := s.accountAggregates(nil, filters.EndDate, nil, "")
		if err != nil {
			return AccountingReport{}, err
		}
		report.Accounts = toReportAccounts(rows)
		for _, row := range report.Accounts {
			report.TotalDebit += row.DebitBalance
			report.TotalCredit += row.CreditBalance
		}
	case "profit-loss":
		if filters.StartDate == nil || filters.EndDate == nil {
			return AccountingReport{}, ErrReportFilter
		}
		rows, err := s.accountAggregates(filters.StartDate, filters.EndDate, nil, "")
		if err != nil {
			return AccountingReport{}, err
		}
		for _, row := range rows {
			switch row.AccountType {
			case "income":
				balance := row.Credit - row.Debit
				if balance != 0 {
					report.Accounts = append(report.Accounts, makeReportAccount(row, balance, false))
				}
				report.TotalIncome += balance
			case "expense":
				balance := row.Debit - row.Credit
				if balance != 0 {
					report.Accounts = append(report.Accounts, makeReportAccount(row, balance, true))
				}
				report.TotalExpenses += balance
			}
		}
		report.NetProfit = report.TotalIncome - report.TotalExpenses
	case "balance-sheet":
		if filters.EndDate == nil {
			return AccountingReport{}, ErrReportFilter
		}
		rows, err := s.accountAggregates(nil, filters.EndDate, nil, "")
		if err != nil {
			return AccountingReport{}, err
		}
		var currentEarnings models.Money
		for _, row := range rows {
			switch row.AccountType {
			case "asset":
				balance := row.Debit - row.Credit
				report.TotalAssets += balance
				if balance != 0 {
					report.Accounts = append(report.Accounts, makeReportAccount(row, balance, true))
				}
			case "liability", "equity":
				balance := row.Credit - row.Debit
				if balance != 0 {
					report.Accounts = append(report.Accounts, makeReportAccount(row, balance, false))
				}
				if row.AccountType == "liability" {
					report.TotalLiabilities += balance
				} else {
					report.TotalEquity += balance
				}
			case "income":
				currentEarnings += row.Credit - row.Debit
			case "expense":
				currentEarnings -= row.Debit - row.Credit
			}
		}
		report.NetProfit = currentEarnings
		report.TotalEquity += currentEarnings
		if currentEarnings != 0 {
			report.Accounts = append(report.Accounts, ReportAccountRow{
				AccountCode: "CURRENT-EARNINGS", AccountName: "Current earnings",
				AccountType: "equity",
			})
			last := &report.Accounts[len(report.Accounts)-1]
			if currentEarnings > 0 {
				last.CreditBalance = currentEarnings
			} else {
				last.DebitBalance = -currentEarnings
			}
		}
	case "cash-book", "bank-book", "general-ledger", "day-book",
		"expense-report", "income-report", "account-transactions":
		if filters.StartDate == nil || filters.EndDate == nil {
			return AccountingReport{}, ErrReportFilter
		}
		if reportType == "general-ledger" || reportType == "account-transactions" {
			if filters.AccountID == nil || *filters.AccountID == 0 {
				return AccountingReport{}, ErrReportFilter
			}
		}
		transactions, err := s.reportTransactions(reportType, filters)
		if err != nil {
			return AccountingReport{}, err
		}
		report.Transactions = transactions
		for _, row := range transactions {
			report.TotalDebit += row.Debit
			report.TotalCredit += row.Credit
		}
	default:
		return AccountingReport{}, ErrReportFilter
	}
	return report, nil
}

func (s *Service) accountAggregates(
	startDate, endDate *time.Time,
	accountID *uint64,
	accountType string,
) ([]accountAggregate, error) {
	joinConditions := "v.voucherId = l.voucherId AND v.status IN ('posted', 'reversed')"
	var joinValues []interface{}
	if startDate != nil {
		joinConditions += " AND v.voucherDate >= ?"
		joinValues = append(joinValues, *startDate)
	}
	if endDate != nil {
		joinConditions += " AND v.voucherDate <= ?"
		joinValues = append(joinValues, *endDate)
	}
	query := s.db.Table("accounting_accounts AS a").
		Select(`
			a.accountId AS account_id, a.accountCode AS account_code,
			a.accountName AS account_name, a.accountType AS account_type,
			a.accountSubtype AS account_subtype,
			CAST(COALESCE(SUM(CASE WHEN v.voucherId IS NOT NULL THEN l.debit ELSE 0 END), 0) AS CHAR) AS debit,
			CAST(COALESCE(SUM(CASE WHEN v.voucherId IS NOT NULL THEN l.credit ELSE 0 END), 0) AS CHAR) AS credit
		`).
		Joins(`LEFT JOIN accounting_voucher_lines AS l ON l.accountId = a.accountId`).
		Joins("LEFT JOIN accounting_vouchers AS v ON "+joinConditions, joinValues...)
	if accountID != nil {
		query = query.Where("a.accountId = ?", *accountID)
	}
	if accountType != "" {
		query = query.Where("a.accountType = ?", accountType)
	}
	var rows []accountAggregate
	err := query.Group("a.accountId, a.accountCode, a.accountName, a.accountType, a.accountSubtype").
		Order("a.accountCode ASC").Scan(&rows).Error
	return rows, err
}

func toReportAccounts(rows []accountAggregate) []ReportAccountRow {
	accounts := make([]ReportAccountRow, len(rows))
	for i, row := range rows {
		accounts[i] = makeReportAccount(row, row.Debit-row.Credit, true)
	}
	return accounts
}

func makeReportAccount(row accountAggregate, balance models.Money, normalDebit bool) ReportAccountRow {
	result := ReportAccountRow{
		AccountID: row.AccountID, AccountCode: row.AccountCode,
		AccountName: row.AccountName, AccountType: row.AccountType,
	}
	if (balance >= 0) == normalDebit {
		result.DebitBalance = balance
		if result.DebitBalance < 0 {
			result.DebitBalance = -result.DebitBalance
		}
	} else {
		result.CreditBalance = balance
		if result.CreditBalance < 0 {
			result.CreditBalance = -result.CreditBalance
		}
	}
	return result
}

func (s *Service) reportTransactions(reportType string, filters ReportFilters) ([]ReportTransactionRow, error) {
	query := s.db.Table("accounting_voucher_lines AS l").
		Select(`
			v.voucherDate AS voucher_date, v.voucherNumber AS voucher_number,
			v.voucherType AS voucher_type, v.description,
			a.accountCode AS account_code, a.accountName AS account_name,
			l.debit, l.credit
		`).
		Joins("JOIN accounting_vouchers AS v ON v.voucherId = l.voucherId").
		Joins("JOIN accounting_accounts AS a ON a.accountId = l.accountId").
		Where("v.status IN ?", []string{"posted", "reversed"})
	if filters.StartDate != nil {
		query = query.Where("v.voucherDate >= ?", *filters.StartDate)
	}
	if filters.EndDate != nil {
		query = query.Where("v.voucherDate <= ?", *filters.EndDate)
	}
	if filters.AccountID != nil {
		query = query.Where("l.accountId = ?", *filters.AccountID)
	}
	if filters.VoucherType != "" {
		query = query.Where("v.voucherType = ?", filters.VoucherType)
	}
	switch reportType {
	case "cash-book":
		query = query.Where("a.accountType = ? AND a.accountSubtype = ?", "asset", "cash")
	case "bank-book":
		query = query.Where("a.accountType = ? AND a.accountSubtype = ?", "asset", "bank")
	case "expense-report":
		query = query.Where("v.voucherType = ? AND a.accountType = ?", "expense", "expense")
	case "income-report":
		query = query.Where("v.voucherType = ? AND a.accountType = ?", "income", "income")
	case "account-transactions":
		if filters.AccountID == nil {
			return nil, ErrReportFilter
		}
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, err
	}
	if total > 5000 {
		return nil, ErrReportTooLarge
	}
	var rows []ReportTransactionRow
	err := query.Order("v.voucherDate ASC, v.voucherNumber ASC, l.lineNumber ASC").
		Scan(&rows).Error
	return rows, err
}
