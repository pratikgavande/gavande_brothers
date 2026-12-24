package bill_documents

import (
	"bytes"
	_ "embed"
	"fmt"
	"strconv"
	"strings"

	"github.com/phpdave11/gofpdf"
)

//go:embed gavande-brothers-logo.png
var invoiceLogo []byte

const (
	invoicePageWidth       = 841.92
	invoicePageHeight      = 1191.12
	invoiceLeft            = 55.5
	invoiceTableStart      = 464.2
	invoiceTableRowHeight  = 26.3
	invoiceTableBottom     = 973.9
	invoiceContinuationTop = 80.0
	invoiceFooterGap       = 106.8
)

type BankDetails struct {
	AccountName   string
	AccountNumber string
	IFSC          string
}

type tableCell struct {
	title string
	width float64
}

var invoiceTableCells = []tableCell{
	{title: "Date", width: 114},
	{title: "Item", width: 438.7},
	{title: "Rate", width: 55.6},
	{title: "Unit", width: 51.7},
	{title: "Amount", width: 72},
}

func RenderPDF(document Document, bankDetails ...BankDetails) ([]byte, error) {
	pdf := gofpdf.NewCustom(&gofpdf.InitType{
		OrientationStr: "P",
		UnitStr:        "pt",
		Size:           gofpdf.SizeType{Wd: invoicePageWidth, Ht: invoicePageHeight},
	})
	pdf.SetMargins(0, 0, 0)
	pdf.SetAutoPageBreak(false, 0)
	pdf.AddPage()

	pdf.RegisterImageOptionsReader(
		"gavande-brothers-logo",
		gofpdf.ImageOptions{ImageType: "PNG", ReadDpi: true},
		bytes.NewReader(invoiceLogo),
	)
	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("register invoice logo: %w", err)
	}

	drawPageFrame(pdf)
	drawInvoiceHeader(pdf, document)

	tableY := drawInvoiceDetails(pdf, document)
	if len(bankDetails) > 0 {
		tableY = drawBankAndSite(pdf, tableY, document, bankDetails[0])
	} else {
		tableY = drawSiteDetails(pdf, tableY, document)
	}
	if tableY < invoiceTableStart {
		tableY = invoiceTableStart
	}

	drawItemTableHeader(pdf, tableY)
	tableY += invoiceTableRowHeight
	hasGST := document.Bill.GSTAmount > 0
	finalBlockHeight := finalInvoiceBlockHeight(hasGST)
	itemsOnPage := 0
	for _, item := range document.Items {
		date := ""
		if item.Date != nil {
			date = *item.Date
		}
		values := []string{
			date,
			item.Name,
			formatOptionalRate(item.Rate),
			formatOptionalUnit(item.Unit),
			strconv.FormatInt(int64(item.Amount), 10),
		}
		rowHeight := itemRowHeight(pdf, values)
		if itemsOnPage > 0 && tableY+rowHeight+finalBlockHeight > invoiceTableBottom {
			tableY = startContinuationPage(pdf)
			itemsOnPage = 0
		}
		drawItemRow(pdf, tableY, values, rowHeight)
		tableY += rowHeight
		itemsOnPage++
	}

	if tableY+finalBlockHeight > invoiceTableBottom {
		tableY = startContinuationPage(pdf)
	}
	if hasGST {
		cgstAmount := document.Bill.GSTAmount / 2
		sgstAmount := document.Bill.GSTAmount - cgstAmount
		drawItemRow(pdf, tableY, []string{"", "CGST (9%)", "", "", strconv.FormatInt(int64(cgstAmount), 10)}, invoiceTableRowHeight)
		tableY += invoiceTableRowHeight
		drawItemRow(pdf, tableY, []string{"", "SGST (9%)", "", "", strconv.FormatInt(int64(sgstAmount), 10)}, invoiceTableRowHeight)
		tableY += invoiceTableRowHeight
	}
	drawTotalAndWords(pdf, tableY, document.Bill.Amount)
	drawInvoiceFooter(pdf, tableY+18+27+26.3+invoiceFooterGap)

	var output bytes.Buffer
	if err := pdf.Output(&output); err != nil {
		return nil, fmt.Errorf("render bill PDF: %w", err)
	}
	return output.Bytes(), nil
}

func drawPageFrame(pdf *gofpdf.Fpdf) {
	pdf.SetDrawColor(235, 235, 235)
	pdf.SetLineWidth(0.7)
	pdf.Rect(28.5, 28.5, 785.3, 1134, "D")
	pdf.Rect(28.9, 34.9, 785.2, 939, "D")
}

func drawInvoiceHeader(pdf *gofpdf.Fpdf, document Document) {
	pdf.SetTextColor(85, 85, 85)
	pdf.SetFont("Arial", "", 18)
	drawTextAligned(pdf, "TAX INVOICE", 28.5, 80, 785.2, "C")
	pdf.ImageOptions("gavande-brothers-logo", 59.2, 102.8, 354.8, 0, false, gofpdf.ImageOptions{ImageType: "PNG"}, 0, "")

	pdf.SetFont("Arial", "", 12)
	address := []string{
		"Pokharkar Electronic's Building,",
		"First Floor,Maldad Road,",
		"Sangamner,",
		"Dist.:Ahmednagar,422605",
		"7350442744,9850179535",
		"gavandebrothers@gmail.com",
	}
	for i, line := range address {
		drawTextAligned(pdf, line, 517.5, 131.5+18*float64(i), 270, "R")
	}

	pdf.SetFont("Arial", "B", 12)
	x := 55.5
	pdf.Text(x, 259, "Prop")
	x += pdf.GetStringWidth("Prop")
	pdf.SetFont("Arial", "", 12)
	pdf.Text(x, 259, ":")
	x += pdf.GetStringWidth(":") + 2.5
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(x, 259, "Somnath Arun Gavande")

	pdf.SetDrawColor(230, 230, 230)
	pdf.SetLineWidth(0.7)
	pdf.Line(55.5, 276.8, 787.5, 276.8)
}

func drawInvoiceDetails(pdf *gofpdf.Fpdf, document Document) float64 {
	pdf.SetTextColor(75, 75, 75)
	pdf.SetFont("Arial", "", 12)
	pdf.Text(59.2, 312.3, "Invoice #: "+document.Bill.BillNo)
	pdf.Text(59.2, 330.3, "Date: "+document.Bill.Date.Format("Jan 2, 2006"))
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(59.2, 348.3, "GST.: 27BNUPG2300P1ZN")

	pdf.SetFont("Arial", "B", 12)
	drawTextAligned(pdf, "Customer Details", 517.5, 312.3, 270, "R")
	headingWidth := pdf.GetStringWidth("Customer Details")
	pdf.SetDrawColor(85, 85, 85)
	pdf.SetLineWidth(0.7)
	pdf.Line(787.5-headingWidth, 314.8, 787.5, 314.8)

	nameLines := splitText(pdf, document.Customer.Name, 270)
	for i, line := range nameLines {
		drawTextAligned(pdf, line, 517.5, 330.3+18*float64(i), 270, "R")
	}
	addressLines := splitText(pdf, strings.TrimSpace(document.Customer.Address), 270)
	addressStart := 330.3 + 18*float64(len(nameLines))
	pdf.SetFont("Arial", "", 12)
	for i, line := range addressLines {
		drawTextAligned(pdf, line, 517.5, addressStart+18*float64(i), 270, "R")
	}

	customerGSTY := 366.3
	customerDetailsEnd := addressStart + 18*float64(len(addressLines))
	if customerDetailsEnd > customerGSTY {
		customerGSTY = customerDetailsEnd
	}
	if document.Customer.GSTNo != "" {
		pdf.SetFont("Arial", "B", 12)
		drawTextAligned(pdf, "GST No.: "+document.Customer.GSTNo, 517.5, customerGSTY, 270, "R")
	}
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(59.2, customerGSTY, "HSN no.: 9015")

	separatorY := customerGSTY + 10.5
	pdf.SetDrawColor(230, 230, 230)
	pdf.Line(55.5, separatorY, 787.5, separatorY)
	return separatorY + 15.8
}

func drawBankAndSite(pdf *gofpdf.Fpdf, firstBaseline float64, document Document, details BankDetails) float64 {
	lastBaseline := firstBaseline
	pdf.SetTextColor(75, 75, 75)
	if hasBankDetails(details) {
		drawLabelValue(pdf, 55.5, lastBaseline, "Bank Details", "")
		lastBaseline += 18
		for _, field := range []struct{ label, value string }{
			{"Account Name:", details.AccountName},
			{"Account No.:", details.AccountNumber},
			{"IFSC Code :", details.IFSC},
		} {
			if strings.TrimSpace(field.value) == "" {
				continue
			}
			drawLabelValue(pdf, 55.5, lastBaseline, field.label, field.value)
			lastBaseline += 18
		}
		lastBaseline -= 18
	}
	siteLastBaseline := drawSiteDetails(pdf, firstBaseline, document)
	if siteLastBaseline > lastBaseline {
		lastBaseline = siteLastBaseline
	}
	return lastBaseline + 17.6
}

func drawSiteDetails(pdf *gofpdf.Fpdf, firstBaseline float64, document Document) float64 {
	lastBaseline := firstBaseline - 18
	for _, field := range []struct{ label, value string }{
		{"Site Name:", document.Bill.SiteName},
		{"Site Engineer's/Supervisor:", document.Bill.EngineersName},
		{"Site Location:", document.Bill.Location},
	} {
		if strings.TrimSpace(field.value) == "" {
			continue
		}
		drawRightLabelValue(pdf, 517.5, lastBaseline+18, 270, field.label, field.value)
		lastBaseline += 18
	}
	return lastBaseline
}

func drawLabelValue(pdf *gofpdf.Fpdf, x, baseline float64, label, value string) {
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(x, baseline, label)
	if value == "" {
		return
	}
	offset := pdf.GetStringWidth(label) + 2
	pdf.SetFont("Arial", "", 12)
	pdf.Text(x+offset, baseline, value)
}

func drawRightLabelValue(pdf *gofpdf.Fpdf, x, baseline, width float64, label, value string) {
	pdf.SetFont("Arial", "B", 12)
	labelWidth := pdf.GetStringWidth(label)
	pdf.SetFont("Arial", "", 12)
	valueWidth := pdf.GetStringWidth(value)
	gap := 2.0
	start := x + width - labelWidth - valueWidth - gap
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(start, baseline, label)
	pdf.SetFont("Arial", "", 12)
	pdf.Text(start+labelWidth+gap, baseline, value)
}

func finalInvoiceBlockHeight(hasGST bool) float64 {
	height := 18 + 27 + 26.3 + invoiceFooterGap + 25.5 + 14
	if hasGST {
		height += 2 * invoiceTableRowHeight
	}
	return height
}

func startContinuationPage(pdf *gofpdf.Fpdf) float64 {
	pdf.AddPage()
	drawPageFrame(pdf)
	pdf.SetTextColor(75, 75, 75)
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(55.5, 58, "TAX INVOICE")
	y := invoiceContinuationTop
	drawItemTableHeader(pdf, y)
	return y + invoiceTableRowHeight
}

func drawTotalAndWords(pdf *gofpdf.Fpdf, tableY float64, amount int32) {
	totalTop := tableY + 18
	pdf.SetDrawColor(220, 220, 220)
	pdf.SetLineWidth(0.7)
	pdf.Rect(invoiceLeft, totalTop, invoiceTableCells[0].width, 27, "D")
	pdf.Rect(invoiceLeft+invoiceTableCells[0].width, totalTop, invoiceTableWidth()-invoiceTableCells[0].width, 27, "D")
	pdf.SetTextColor(75, 75, 75)
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(invoiceLeft+4.5, totalTop+17.5, "Total Amount")
	pdf.SetFont("Arial", "", 12)
	drawTextAligned(pdf, strconv.FormatInt(int64(amount), 10), invoiceLeft+invoiceTableCells[0].width, totalTop+17.5, invoiceTableWidth()-invoiceTableCells[0].width-6, "R")

	wordsTop := totalTop + 27
	pdf.Rect(invoiceLeft, wordsTop, invoiceTableWidth(), 26.3, "D")
	drawTextAligned(pdf, amountInWords(amount)+" Rupee", invoiceLeft+4, wordsTop+17.5, invoiceTableWidth()-8, "R")
}

func drawInvoiceFooter(pdf *gofpdf.Fpdf, signatureBaseline float64) {
	pdf.SetTextColor(75, 75, 75)
	pdf.SetFont("Arial", "B", 12)
	pdf.Text(invoiceLeft, signatureBaseline, "Customer Signature")
	drawTextAligned(pdf, "For Gavande Brother's", 517.5, signatureBaseline, 270, "R")
	drawTextAligned(pdf, "Thank's For Your Business, Please Visit Again!!!", 28.5, signatureBaseline+25.5, 785.2, "C")
}

func invoiceTableWidth() float64 {
	width := 0.0
	for _, cell := range invoiceTableCells {
		width += cell.width
	}
	return width
}

func drawTextAligned(pdf *gofpdf.Fpdf, text string, x, baseline, width float64, alignment string) {
	textWidth := pdf.GetStringWidth(text)
	switch alignment {
	case "C":
		x += (width - textWidth) / 2
	case "R":
		x += width - textWidth
	}
	pdf.Text(x, baseline, text)
}

func splitText(pdf *gofpdf.Fpdf, text string, width float64) []string {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	return pdf.SplitText(text, width)
}

func formatOptionalRate(rate *int32) string {
	if rate == nil {
		return ""
	}
	return strconv.FormatInt(int64(*rate), 10)
}

func formatOptionalUnit(unit *float64) string {
	if unit == nil {
		return ""
	}
	return strconv.FormatFloat(*unit, 'f', 3, 64)
}

func hasBankDetails(details BankDetails) bool {
	return strings.TrimSpace(details.AccountName) != "" ||
		strings.TrimSpace(details.AccountNumber) != "" ||
		strings.TrimSpace(details.IFSC) != ""
}

func drawItemTableHeader(pdf *gofpdf.Fpdf, y float64) {
	pdf.SetFillColor(238, 238, 238)
	pdf.SetDrawColor(221, 221, 221)
	pdf.SetLineWidth(0.7)
	pdf.SetTextColor(75, 75, 75)
	pdf.SetFont("Arial", "B", 12)
	x := invoiceLeft
	for _, cell := range invoiceTableCells {
		pdf.Rect(x, y, cell.width, invoiceTableRowHeight, "FD")
		pdf.Text(x+4.5, y+16.5, cell.title)
		x += cell.width
	}
}

func itemRowHeight(pdf *gofpdf.Fpdf, values []string) float64 {
	lines := make([][]string, len(invoiceTableCells))
	rowLines := 1
	for i, cell := range invoiceTableCells {
		lines[i] = splitText(pdf, values[i], cell.width-9)
		if len(lines[i]) > rowLines {
			rowLines = len(lines[i])
		}
	}
	return invoiceTableRowHeight + float64(rowLines-1)*18
}

func drawItemRow(pdf *gofpdf.Fpdf, y float64, values []string, rowHeight float64) {
	pdf.SetFont("Arial", "", 12)
	pdf.SetDrawColor(221, 221, 221)
	pdf.SetLineWidth(0.7)
	x := invoiceLeft
	for i, cell := range invoiceTableCells {
		pdf.Rect(x, y, cell.width, rowHeight, "D")
		for line, text := range splitText(pdf, values[i], cell.width-9) {
			pdf.Text(x+4.5, y+16.5+18*float64(line), text)
		}
		x += cell.width
	}
}

var ones = []string{
	"Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
	"Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
	"Seventeen", "Eighteen", "Nineteen",
}

var tens = []string{
	"", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
}

func amountInWords(amount int32) string {
	if amount == 0 {
		return "Zero"
	}
	value := int64(amount)
	prefix := ""
	if value < 0 {
		prefix = "Minus "
		value = -value
	}

	parts := make([]string, 0, 5)
	for _, group := range []struct {
		value int64
		name  string
	}{
		{10_000_000, "Crore"},
		{100_000, "Lakh"},
		{1_000, "Thousand"},
		{100, "Hundred"},
	} {
		if value >= group.value {
			count := value / group.value
			parts = append(parts, twoDigitWords(count)+" "+group.name)
			value %= group.value
		}
	}
	if value > 0 {
		parts = append(parts, twoDigitWords(value))
	}
	return prefix + strings.Join(parts, " ")
}

func twoDigitWords(value int64) string {
	switch {
	case value < 20:
		return ones[value]
	case value%10 == 0:
		return tens[value/10]
	default:
		return tens[value/10] + " " + ones[value%10]
	}
}
