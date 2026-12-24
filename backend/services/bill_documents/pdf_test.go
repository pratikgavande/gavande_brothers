package bill_documents

import (
	"bytes"
	"compress/zlib"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"billing-app/models"
)

func TestRenderPDFUsesBillDocument(t *testing.T) {
	rate := int32(1234)
	unit := 1.0
	pdf, err := RenderPDF(Document{
		Bill: models.Bill{
			BillNo: "26/08",
			Date:   time.Date(2026, 11, 10, 9, 0, 0, 0, time.UTC),
			Amount: 1234,
		},
		Customer: models.Customer{Name: "Test Customer", Address: "Sangamner", GSTNo: "GST123"},
		Items: []models.BillItem{{
			Name: "Service", Rate: &rate, Unit: &unit, Amount: 1234,
		}},
	}, BankDetails{
		AccountName: "Gavande Brothers",
		IFSC:        "BANK000123",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatalf("generated output is not a PDF: %q", pdf[:min(len(pdf), 10)])
	}
	if !bytes.Contains(pdf, []byte("/Subtype /Image")) {
		t.Fatal("generated invoice does not contain the embedded Gavande Brothers logo")
	}
}

func TestRenderPDFShowsTotalButNotPaymentDetails(t *testing.T) {
	pdf, err := RenderPDF(Document{
		Bill: models.Bill{
			Amount: 1234,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	text := strings.ToLower(string(extractPDFStreams(pdf)))
	for _, prohibited := range []string{
		"amount received", "amount pending", "payment status",
		"pending", "partially paid", "paid",
	} {
		if strings.Contains(text, prohibited) {
			t.Errorf("customer invoice contains %q", prohibited)
		}
	}
	for _, required := range []string{"total amount", "1234", "one thousand two hundred thirty four"} {
		if !strings.Contains(text, required) {
			t.Errorf("customer invoice is missing %q", required)
		}
	}
}

func TestRenderPDFDisplaysOfficialBillNumber(t *testing.T) {
	pdf, err := RenderPDF(Document{Bill: models.Bill{BillNo: "26/01"}})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(extractPDFStreams(pdf)), "26/01") {
		t.Fatal("customer invoice does not show the official bill number")
	}
}

func TestRenderPDFDoesNotDisplayDatabaseIdentifiers(t *testing.T) {
	pdf, err := RenderPDF(Document{
		Bill: models.Bill{
			BillID:     321987654,
			BillNo:     "26/01",
			CustomerID: 123456789,
			Amount:     314,
		},
		Customer: models.Customer{
			CustomerID: 123456789,
			Name:       "Test Customer",
		},
		Items: []models.BillItem{{
			ItemID: 987654321,
			BillID: 321987654,
			Name:   "Service",
			Amount: 314,
		}},
	})
	if err != nil {
		t.Fatal(err)
	}

	text := string(extractPDFStreams(pdf))
	for _, identifier := range []string{"321987654", "123456789", "987654321"} {
		if strings.Contains(text, identifier) {
			t.Errorf("customer invoice contains database identifier %q", identifier)
		}
	}
	if !strings.Contains(text, "26/01") {
		t.Fatal("customer invoice does not show the official bill number")
	}
}

func TestRenderCustomerLedgerPDFIncludesLogoAndBalancesWithoutDatabaseIDs(t *testing.T) {
	ledger := models.CustomerLedger{
		Customer: models.Customer{
			CustomerID: 7654321,
			Name:       "Ledger Customer",
			Mobile:     "9876543210",
			Email:      "ledger@example.test",
			Address:    "Sangamner",
		},
		StartDate:          time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		EndDate:            time.Date(2027, 3, 31, 0, 0, 0, 0, time.UTC),
		OpeningBalance:     models.Money(250000),
		CurrentTotalDebit:  models.Money(10000000),
		CurrentTotalCredit: models.Money(2000000),
		Entries: []models.CustomerLedgerEntry{{
			Date:          time.Date(2026, 4, 2, 0, 0, 0, 0, time.UTC),
			Particulars:   "Purchase",
			VoucherType:   "Purchase",
			VoucherNumber: "26/01",
			Debit:         models.Money(10000000),
			Balance:       models.Money(10250000),
		}, {
			Date:          time.Date(2026, 4, 3, 0, 0, 0, 0, time.UTC),
			Particulars:   "Payment Received",
			VoucherType:   "Payment",
			VoucherNumber: "REC/000001",
			Credit:        models.Money(2000000),
			Balance:       models.Money(8250000),
		}},
		ClosingBalance: models.Money(8250000),
	}
	pdf, err := RenderCustomerLedgerPDF(ledger)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) || !bytes.Contains(pdf, []byte("/Subtype /Image")) {
		t.Fatal("customer ledger PDF is missing the PDF header or Gavande Bros logo")
	}
	if !bytes.Contains(pdf, []byte("/MediaBox [0 0 841.92 1191.12]")) {
		t.Fatal("customer ledger PDF does not match the invoice page dimensions")
	}
	text := string(extractPDFStreams(pdf))
	for _, required := range []string{
		"Ledger Vouchers", "Ledger Customer", "Debit (", "Credit (",
		"1-Apr-26", "31-Mar-27", "Opening Balance :", "Purchase", "Payment Received",
		"26/01", "REC/000001", "Current Total :", "Closing Balance :",
		"2,500.00", "20,000.00", "100,000.00", "82,500.00",
	} {
		if !strings.Contains(text, required) {
			t.Errorf("customer ledger PDF is missing %q", required)
		}
	}
	if strings.Contains(text, "7654321") {
		t.Fatal("customer ledger PDF contains a customer database identifier")
	}
	if amount := formatIndianAmount(models.Money(12345678)); amount != "1,23,456.78" {
		t.Fatalf("Indian amount grouping is incorrect: %q", amount)
	}
	debit, credit := customerFacingAmounts(models.Money(100000), models.Money(20000))
	if debit != models.Money(20000) || credit != models.Money(100000) {
		t.Fatalf("customer-facing amounts were not reversed: debit=%s credit=%s", debit, credit)
	}
	if customerFacingBalance(models.Money(102500), true) != "-" ||
		customerFacingBalance(models.Money(102500), false) != "1,025.00" ||
		customerFacingBalance(models.Money(-25000), true) != "250.00" ||
		customerFacingBalance(models.Money(-25000), false) != "-" {
		t.Fatal("customer-facing opening/closing balance sides were not reversed")
	}
}

func TestRenderCustomerLedgerPDFFitsReferenceLedgerOnOneInvoiceSizedPage(t *testing.T) {
	particulars := []string{
		"Pokhari haveli",
		"Plot Measurement Survey",
		"Plot Measurement Survey, Plot Measurement Survey 2",
		"Plot Measurement Survey",
		"Payment Received",
		"Payment Received",
		"Payment Received",
		"TDS Deducted",
		"Payment Received",
		"TDS Deducted",
	}
	entries := make([]models.CustomerLedgerEntry, len(particulars))
	for index, text := range particulars {
		entry := models.CustomerLedgerEntry{
			Date:          time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC),
			Particulars:   text,
			VoucherNumber: "REC/000001",
		}
		if index < 4 {
			entry.VoucherType = "Purchase"
			entry.Debit = models.Money(500000)
		} else if text == "TDS Deducted" {
			entry.VoucherType = "Journal"
			entry.Credit = models.Money(10000)
		} else {
			entry.VoucherType = "Payment"
			entry.Credit = models.Money(1000000)
		}
		entries[index] = entry
	}

	pdf, err := RenderCustomerLedgerPDF(models.CustomerLedger{
		Customer:  models.Customer{Name: "Ledger Customer"},
		StartDate: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		EndDate:   time.Date(2027, 3, 31, 0, 0, 0, 0, time.UTC),
		Entries:   entries,
	})
	if err != nil {
		t.Fatal(err)
	}
	pageCount := bytes.Count(pdf, []byte("/Type /Page")) - bytes.Count(pdf, []byte("/Type /Pages"))
	if pageCount != 1 {
		t.Fatalf("reference ledger should fit on one page, got %d pages", pageCount)
	}
	if !bytes.Contains(pdf, []byte("/MediaBox [0 0 841.92 1191.12]")) {
		t.Fatal("reference ledger does not match the invoice page dimensions")
	}
}

func TestRenderCustomerLedgerPDFRepeatsTableHeaderAcrossPages(t *testing.T) {
	entries := make([]models.CustomerLedgerEntry, 45)
	for index := range entries {
		balance := models.Money((index + 1) * 10000)
		entries[index] = models.CustomerLedgerEntry{
			Date:          time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
			Particulars:   "Purchase",
			VoucherType:   "Purchase",
			VoucherNumber: "26/01",
			Debit:         models.Money(10000),
			Balance:       balance,
		}
	}
	pdf, err := RenderCustomerLedgerPDF(models.CustomerLedger{
		Customer:          models.Customer{Name: "Ledger Customer"},
		StartDate:         time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		EndDate:           time.Date(2027, 3, 31, 0, 0, 0, 0, time.UTC),
		CurrentTotalDebit: models.Money(450000),
		Entries:           entries,
		ClosingBalance:    models.Money(450000),
	})
	if err != nil {
		t.Fatal(err)
	}
	text := string(extractPDFStreams(pdf))
	if count := strings.Count(text, "Vch Type"); count < 2 {
		t.Fatalf("voucher table header was not repeated on continuation pages: found %d", count)
	}
}

func TestRenderPDFMatchesReferencePageAndAlignsCustomerGSTWithHSN(t *testing.T) {
	pdf, err := RenderPDF(Document{
		Bill:     models.Bill{BillNo: "26/01"},
		Customer: models.Customer{Name: "Test Customer", GSTNo: "GST123"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(pdf, []byte("/MediaBox [0 0 841.92 1191.12]")) {
		t.Fatal("generated invoice does not use the reference page dimensions")
	}

	streams := extractPDFStreams(pdf)
	for _, row := range []string{
		"824.82 Td (HSN no.: 9015)",
		"824.82 Td (GST No.: GST123)",
	} {
		if !bytes.Contains(streams, []byte(row)) {
			t.Errorf("invoice is missing aligned tax row %q", row)
		}
	}
}

func TestRenderPDFIncludesConfiguredBankDetailsAndSiteLocation(t *testing.T) {
	pdf, err := RenderPDF(Document{
		Bill: models.Bill{
			SiteName:      "Test Site",
			EngineersName: "Test Engineer",
			Location:      "Nashik",
		},
	}, BankDetails{
		AccountName:   "Test Account",
		AccountNumber: "1234567890",
		IFSC:          "TEST0001234",
	})
	if err != nil {
		t.Fatal(err)
	}

	text := string(extractPDFStreams(pdf))
	for _, required := range []string{
		"Bank Details",
		"Account Name:",
		"Test Account",
		"Account No.:",
		"1234567890",
		"IFSC Code :",
		"TEST0001234",
		"Site Location:",
		"Nashik",
	} {
		if !strings.Contains(text, required) {
			t.Errorf("generated invoice is missing %q", required)
		}
	}
}

func TestRenderPDFUsesReferenceTableAndGSTSummaryRows(t *testing.T) {
	firstRate, secondRate := int32(5000), int32(2500)
	firstUnit, secondUnit := 2.0, 1.5
	firstDate, secondDate := "2026-12-01", "2026-12-02"
	pdf, err := RenderPDF(Document{
		Bill: models.Bill{BillNo: "26/42", Amount: 16226, GSTAmount: 2476},
		Items: []models.BillItem{
			{Name: "Excavation work", Rate: &firstRate, Unit: &firstUnit, Amount: 10000, Date: &firstDate},
			{Name: "Material work", Rate: &secondRate, Unit: &secondUnit, Amount: 3750, Date: &secondDate},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	streams := extractPDFStreams(pdf)
	text := string(streams)
	for _, heading := range []string{"Date", "Item", "Rate", "Unit", "Amount"} {
		if count := bytes.Count(streams, []byte("("+heading+")")); count != 1 {
			t.Errorf("table heading %q appeared %d times, want one", heading, count)
		}
	}
	for _, required := range []string{
		"2026-12-01", "Excavation work", "5000", "2.000", "10000",
		"2026-12-02", "Material work", "2500", "1.500", "3750",
		"CGST", "SGST", "9%", "1238", "Total Amount", "16226",
		"Sixteen Thousand Two Hundred Twenty Six Rupee",
		"Customer Signature", "For Gavande Brother's",
		"Thank's For Your Business, Please Visit Again!!!",
	} {
		if !strings.Contains(text, required) {
			t.Errorf("generated invoice is missing %q", required)
		}
	}
	if count := bytes.Count(streams, []byte("(1238)")); count != 2 {
		t.Errorf("GST summary amounts appeared %d times, want two equal rows", count)
	}
	if count := bytes.Count(streams, []byte("(16226)")); count != 1 {
		t.Errorf("complete bill total appeared %d times, want one", count)
	}
	if strings.Index(text, "Material work") > strings.Index(text, "CGST") ||
		strings.Index(text, "CGST") > strings.Index(text, "SGST") ||
		strings.Index(text, "SGST") > strings.Index(text, "Total Amount") {
		t.Fatal("GST rows or total are not ordered after the actual work items")
	}
	for _, footerText := range []string{
		"Customer Signature",
		"For Gavande Brother's",
		"Thank's For Your Business, Please Visit Again!!!",
	} {
		if count := strings.Count(text, footerText); count != 1 {
			t.Errorf("footer text %q appeared %d times, want once", footerText, count)
		}
	}
}

func TestRenderPDFOmitsGSTRowsWhenGSTIsDisabled(t *testing.T) {
	pdf, err := RenderPDF(Document{
		Bill:  models.Bill{Amount: 10000, GSTAmount: 0},
		Items: []models.BillItem{{Name: "Work", Amount: 10000}},
	})
	if err != nil {
		t.Fatal(err)
	}
	text := string(extractPDFStreams(pdf))
	if strings.Contains(text, "CGST") || strings.Contains(text, "SGST") {
		t.Fatal("GST rows were rendered when the stored GST amount is zero")
	}
}

func TestRenderPDFPaginatesManyItemsAndRepeatsTableHeader(t *testing.T) {
	const itemCount = 120
	items := make([]models.BillItem, itemCount)
	rate := int32(1)
	unit := 1.0
	for i := range items {
		items[i] = models.BillItem{
			Name:   fmt.Sprintf("item-row-%03d", i+1),
			Rate:   &rate,
			Unit:   &unit,
			Amount: 1,
		}
	}

	pdf, err := RenderPDF(Document{
		Bill:  models.Bill{BillNo: "26/42", Amount: itemCount + 18, GSTAmount: 18},
		Items: items,
	})
	if err != nil {
		t.Fatal(err)
	}
	if pages := bytes.Count(pdf, []byte("/Type /Page\n")); pages < 2 {
		t.Fatalf("generated invoice has %d pages, want multiple pages", pages)
	}

	streams := extractPDFStreams(pdf)
	for i := 1; i <= itemCount; i++ {
		if !bytes.Contains(streams, []byte(fmt.Sprintf("item-row-%03d", i))) {
			t.Errorf("generated invoice is missing item row %d", i)
		}
	}
	if headers := bytes.Count(streams, []byte("Item")); headers < 2 {
		t.Fatalf("item table header appeared %d times, want it repeated on later pages", headers)
	}
	text := string(streams)
	lastItem := strings.Index(text, "item-row-120")
	cgst := strings.Index(text, "CGST")
	sgst := strings.Index(text, "SGST")
	total := strings.Index(text, "Total Amount")
	if lastItem < 0 || lastItem > cgst || cgst > sgst || sgst > total {
		t.Fatal("final page summary does not follow all actual items in order")
	}
	for _, footerText := range []string{
		"Customer Signature",
		"For Gavande Brother's",
		"Thank's For Your Business, Please Visit Again!!!",
	} {
		if count := strings.Count(text, footerText); count != 1 {
			t.Errorf("multi-page footer text %q appeared %d times, want once", footerText, count)
		}
	}
}

func extractPDFStreams(pdf []byte) []byte {
	var content bytes.Buffer
	offset := 0
	for offset < len(pdf) {
		start := bytes.Index(pdf[offset:], []byte("stream\n"))
		if start < 0 {
			break
		}
		streamStart := offset + start + len("stream\n")
		end := bytes.Index(pdf[streamStart:], []byte("\nendstream"))
		if end < 0 {
			break
		}

		stream := pdf[streamStart : streamStart+end]
		reader, err := zlib.NewReader(bytes.NewReader(stream))
		if err != nil {
			content.Write(stream)
			offset = streamStart + end + len("\nendstream")
			continue
		}
		decoded, err := io.ReadAll(reader)
		reader.Close()
		if err == nil {
			content.Write(decoded)
		} else {
			content.Write(stream)
		}
		offset = streamStart + end + len("\nendstream")
	}
	return content.Bytes()
}

func TestAmountInWordsUsesIndianNumberGroups(t *testing.T) {
	tests := map[int32]string{
		0:       "Zero",
		1:       "One",
		53100:   "Fifty Three Thousand One Hundred",
		1234567: "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven",
		-250:    "Minus Two Hundred Fifty",
	}
	for amount, want := range tests {
		if got := amountInWords(amount); got != want {
			t.Errorf("amountInWords(%d) = %q, want %q", amount, got, want)
		}
	}
}
