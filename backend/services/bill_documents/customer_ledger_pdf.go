package bill_documents

import (
	"bytes"
	"fmt"
	"strings"

	"billing-app/models"

	"github.com/phpdave11/gofpdf"
)

const (
	ledgerPDFDesignWidth   = 864.0
	ledgerPDFDesignHeight  = 595.28
	ledgerPDFWidth         = invoicePageWidth
	ledgerPDFHeight        = invoicePageHeight
	ledgerPDFLeft          = 6.0
	ledgerPDFRight         = 858.0
	ledgerPDFBottom        = 589.0
	ledgerPDFSummaryGap    = 18.0
	ledgerPDFSummaryHeight = 81.0
	ledgerPDFBottomMargin  = 18.0
)

var ledgerPDFColumns = []float64{122, 273, 122, 101, 117, 117}

func RenderCustomerLedgerPDF(ledger models.CustomerLedger) ([]byte, error) {
	pdf := gofpdf.NewCustom(&gofpdf.InitType{
		OrientationStr: "P",
		UnitStr:        "pt",
		Size:           gofpdf.SizeType{Wd: ledgerPDFWidth, Ht: ledgerPDFHeight},
	})
	pdf.SetMargins(ledgerPDFLeft, 6, 6)
	pdf.SetAutoPageBreak(false, 0)
	pdf.RegisterImageOptionsReader(
		"gavande-brothers-logo",
		gofpdf.ImageOptions{ImageType: "PNG", ReadDpi: true},
		bytes.NewReader(invoiceLogo),
	)
	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("register ledger logo: %w", err)
	}

	drawFrame := func() {
		pdf.SetDrawColor(215, 220, 224)
		pdf.SetFillColor(215, 220, 224)
		pdf.Polygon([]gofpdf.PointType{
			{X: 642, Y: 7}, {X: 858, Y: 7}, {X: 858, Y: 30},
			{X: 810, Y: 18}, {X: 742, Y: 11}, {X: 642, Y: 7},
		}, "F")
		pdf.SetDrawColor(215, 220, 224)
		pdf.SetFillColor(215, 220, 224)
		pdf.Polygon([]gofpdf.PointType{
			{X: 7, Y: ledgerPDFY(547)}, {X: 51, Y: ledgerPDFY(564)}, {X: 115, Y: ledgerPDFY(577)},
			{X: 207, Y: ledgerPDFY(588)}, {X: 7, Y: ledgerPDFY(588)},
		}, "F")
		pdf.SetDrawColor(225, 15, 49)
		pdf.SetFillColor(225, 15, 49)
		pdf.Polygon([]gofpdf.PointType{
			{X: 665, Y: 7}, {X: 858, Y: 7}, {X: 858, Y: 43},
			{X: 824, Y: 29}, {X: 760, Y: 16}, {X: 665, Y: 7},
		}, "F")
		pdf.Polygon([]gofpdf.PointType{
			{X: 7, Y: ledgerPDFY(558)}, {X: 38, Y: ledgerPDFY(570)}, {X: 93, Y: ledgerPDFY(582)},
			{X: 181, Y: ledgerPDFY(588)}, {X: 7, Y: ledgerPDFY(588)},
		}, "F")
		pdf.SetDrawColor(50, 50, 50)
		pdf.SetLineWidth(0.7)
		pdf.Rect(ledgerPDFLeft, ledgerPDFY(ledgerPDFLeft), ledgerPDFRight-ledgerPDFLeft, ledgerPDFY(ledgerPDFBottom-ledgerPDFLeft), "D")
	}

	pageTransformActive := false
	drawHeader := func() float64 {
		if pageTransformActive {
			pdf.TransformEnd()
		}
		pdf.AddPage()
		pdf.TransformBegin()
		pdf.TransformScaleX(ledgerPDFWidth/ledgerPDFDesignWidth*100, 0, 0)
		pageTransformActive = true
		drawFrame()

		pdf.ImageOptions("gavande-brothers-logo", 37, 8, 290, 0, false, gofpdf.ImageOptions{ImageType: "PNG"}, 0, "")
		pdf.SetDrawColor(225, 15, 49)
		pdf.SetLineWidth(1.6)
		pdf.Line(539, 20, 539, 118)
		pdf.SetTextColor(25, 25, 25)
		pdf.SetFont("Arial", "", 10)
		pdf.SetFillColor(25, 25, 25)
		pdf.Polygon([]gofpdf.PointType{
			{X: 164, Y: 116}, {X: 171, Y: 116}, {X: 171, Y: 122},
			{X: 167.5, Y: 128}, {X: 164, Y: 122},
		}, "F")
		pdf.SetDrawColor(255, 255, 255)
		pdf.SetLineWidth(0.7)
		pdf.Line(165.8, 118, 169.2, 118)
		pdf.Text(176, 127, "First Floor, Maldad Road, Sangamner - 422605")
		pdf.SetFillColor(25, 25, 25)
		pdf.Polygon([]gofpdf.PointType{
			{X: 567, Y: 40}, {X: 571, Y: 37}, {X: 575, Y: 39},
			{X: 574, Y: 43}, {X: 580, Y: 49}, {X: 584, Y: 48},
			{X: 586, Y: 52}, {X: 583, Y: 56}, {X: 579, Y: 56},
			{X: 573, Y: 52}, {X: 569, Y: 47},
		}, "F")
		pdf.SetFont("Arial", "B", 11)
		pdf.Text(594, 52, "7350442744, 9850179535")
		pdf.SetDrawColor(25, 25, 25)
		pdf.SetLineWidth(0.8)
		pdf.Rect(567, 68, 17, 12, "D")
		pdf.Line(567, 68, 575.5, 74)
		pdf.Line(584, 68, 575.5, 74)
		pdf.SetFont("Arial", "", 11)
		pdf.Text(594, 80, "gavandebrothers@gmail.com")
		pdf.SetDrawColor(45, 45, 45)
		pdf.SetLineWidth(0.65)
		pdf.Line(ledgerPDFLeft, 135, ledgerPDFRight, 135)

		pdf.SetTextColor(20, 20, 20)
		pdf.SetFont("Arial", "B", 14)
		pdf.Text(16, 155, "Ledger Vouchers")
		pdf.Line(ledgerPDFLeft, 162, ledgerPDFRight, 162)

		pdf.SetFont("Arial", "", 13)
		pdf.Text(16, 184, "Ledger:")
		pdf.SetFont("Arial", "B", 14)
		nameLines := pdf.SplitText(ledger.Customer.Name, 440)
		customerName := nameLines[0]
		if len(nameLines) > 1 {
			customerName += "..."
		}
		pdf.Text(87, 184, customerName)
		pdf.SetFont("Arial", "B", 13)
		pdf.Text(676, 184, ledger.StartDate.Format("2-Jan-06")+" to "+ledger.EndDate.Format("2-Jan-06"))
		pdf.Line(ledgerPDFLeft, 194, ledgerPDFRight, 194)

		y := 194.0
		headers := []string{"Date", "Particulars", "Vch Type", "Vch No.", "Debit", "Credit"}
		pdf.SetFillColor(255, 255, 255)
		pdf.SetTextColor(15, 15, 15)
		pdf.SetFont("Arial", "B", 13)
		x := ledgerPDFLeft
		for i, label := range headers {
			pdf.SetXY(x, y)
			if i >= 4 {
				pdf.CellFormat(ledgerPDFColumns[i], 34, "", "1", 0, "C", true, 0, "")
				drawRupeeHeader(pdf, x, y, ledgerPDFColumns[i], label)
			} else {
				pdf.CellFormat(ledgerPDFColumns[i], 34, label, "1", 0, "C", true, 0, "")
			}
			x += ledgerPDFColumns[i]
		}
		pdf.SetDrawColor(45, 45, 45)
		return y + 34
	}

	drawEntry := func(y float64, entry models.CustomerLedgerEntry) float64 {
		debit, credit := customerFacingAmounts(entry.Debit, entry.Credit)
		values := []string{
			entry.Date.Format("2-Jan-06"),
			entry.Particulars,
			entry.VoucherType,
			entry.VoucherNumber,
			formatLedgerAmount(debit),
			formatLedgerAmount(credit),
		}
		pdf.SetFont("Arial", "", 12)
		lineCount := 1
		lines := make([][]string, len(values))
		for i, value := range values {
			lines[i] = pdf.SplitText(value, ledgerPDFColumns[i]-12)
			if len(lines[i]) > lineCount {
				lineCount = len(lines[i])
			}
		}
		rowHeight := float64(lineCount)*15 + 10
		x := ledgerPDFLeft
		pdf.SetTextColor(25, 25, 25)
		pdf.SetDrawColor(45, 45, 45)
		for i, valueLines := range lines {
			pdf.Rect(x, y, ledgerPDFColumns[i], rowHeight, "D")
			pdf.SetXY(x+6, y+(rowHeight-float64(len(valueLines))*15)/2)
			align := "C"
			if i == 1 {
				align = "L"
			}
			pdf.MultiCell(ledgerPDFColumns[i]-12, 15, strings.Join(valueLines, "\n"), "", align, false)
			x += ledgerPDFColumns[i]
		}
		return y + rowHeight
	}

	drawSummary := func(y float64) float64 {
		summaryHeight := 27.0
		y += ledgerPDFSummaryGap
		labelWidth := 170.0
		debitWidth := ledgerPDFColumns[4]
		creditWidth := ledgerPDFColumns[5]
		summaryStartX := ledgerPDFRight - labelWidth - debitWidth - creditWidth
		rows := []struct {
			label   string
			debit   string
			credit  string
			closing bool
		}{
			{label: "Opening Balance :", debit: customerFacingBalance(ledger.OpeningBalance, true), credit: customerFacingBalance(ledger.OpeningBalance, false)},
			{label: "Current Total :", debit: formatSummaryAmount(ledger.CurrentTotalCredit), credit: formatSummaryAmount(ledger.CurrentTotalDebit)},
			{label: "Closing Balance :", debit: customerFacingBalance(ledger.ClosingBalance, true), credit: customerFacingBalance(ledger.ClosingBalance, false), closing: true},
		}
		for _, row := range rows {
			fillMode := "D"
			pdf.SetFillColor(255, 255, 255)
			if row.closing {
				pdf.SetFillColor(250, 195, 205)
				fillMode = "FD"
				pdf.SetFont("Arial", "B", 14)
			} else {
				pdf.SetFont("Arial", "", 13)
			}
			pdf.SetDrawColor(45, 45, 45)
			pdf.Rect(summaryStartX, y, labelWidth, summaryHeight, fillMode)
			pdf.Rect(summaryStartX+labelWidth, y, debitWidth, summaryHeight, fillMode)
			pdf.Rect(summaryStartX+labelWidth+debitWidth, y, creditWidth, summaryHeight, fillMode)
			pdf.SetTextColor(20, 20, 20)
			pdf.SetXY(summaryStartX+5, y+5)
			pdf.CellFormat(labelWidth-12, summaryHeight-10, row.label, "", 0, "R", false, 0, "")
			pdf.SetXY(summaryStartX+labelWidth+5, y+5)
			pdf.CellFormat(debitWidth-10, summaryHeight-10, row.debit, "", 0, "R", false, 0, "")
			pdf.SetXY(summaryStartX+labelWidth+debitWidth+5, y+5)
			pdf.CellFormat(creditWidth-10, summaryHeight-10, row.credit, "", 0, "R", false, 0, "")
			y += summaryHeight
		}
		return y
	}

	y := drawHeader()
	for _, entry := range ledger.Entries {
		pdf.SetFont("Arial", "", 12)
		rowHeight := ledgerEntryHeight(pdf, entry, ledgerPDFColumns)
		if y+rowHeight+ledgerPDFSummaryGap+ledgerPDFSummaryHeight >
			ledgerPDFY(ledgerPDFBottom)-ledgerPDFBottomMargin {
			y = drawHeader()
		}
		y = drawEntry(y, entry)
	}
	pdf.SetDrawColor(45, 45, 45)
	pdf.SetLineWidth(0.65)
	pdf.Line(ledgerPDFLeft, y+ledgerPDFSummaryGap/2, ledgerPDFRight, y+ledgerPDFSummaryGap/2)
	drawSummary(y)
	pdf.TransformEnd()
	pageTransformActive = false

	var output bytes.Buffer
	if err := pdf.Output(&output); err != nil {
		return nil, fmt.Errorf("render customer ledger PDF: %w", err)
	}
	return output.Bytes(), nil
}

func drawRupeeHeader(pdf *gofpdf.Fpdf, x, y, width float64, label string) {
	pdf.SetFont("Arial", "B", 13)
	prefix := label + " ("
	suffix := ")"
	symbolWidth := 10.0
	totalWidth := pdf.GetStringWidth(prefix) + symbolWidth + pdf.GetStringWidth(suffix)
	startX := x + (width-totalWidth)/2
	baseline := y + 22
	pdf.Text(startX, baseline, prefix)

	symbolX := startX + pdf.GetStringWidth(prefix)
	pdf.SetFont("Arial", "B", 10)
	pdf.Text(symbolX, baseline, "R")
	pdf.SetDrawColor(15, 15, 15)
	pdf.SetLineWidth(0.8)
	pdf.Line(symbolX-0.2, baseline-8, symbolX+7.5, baseline-8)
	pdf.Line(symbolX-0.2, baseline-4.5, symbolX+7.5, baseline-4.5)

	pdf.SetFont("Arial", "B", 13)
	pdf.Text(symbolX+symbolWidth, baseline, suffix)
}

func ledgerEntryHeight(pdf *gofpdf.Fpdf, entry models.CustomerLedgerEntry, widths []float64) float64 {
	values := []string{
		entry.Date.Format("2-Jan-06"),
		entry.Particulars,
		entry.VoucherType,
		entry.VoucherNumber,
		formatLedgerAmount(entry.Debit),
		formatLedgerAmount(entry.Credit),
	}
	lineCount := 1
	for i, value := range values {
		if count := len(pdf.SplitText(value, widths[i]-12)); count > lineCount {
			lineCount = count
		}
	}
	return float64(lineCount)*15 + 10
}

func ledgerPDFY(y float64) float64 {
	return y * ledgerPDFHeight / ledgerPDFDesignHeight
}

func formatLedgerAmount(value models.Money) string {
	if value == 0 {
		return ""
	}
	return formatIndianAmount(value)
}

func formatSummaryAmount(value models.Money) string {
	if value == 0 {
		return "-"
	}
	return formatIndianAmount(value)
}

func ledgerBalanceSide(value models.Money, debit bool) string {
	if value == 0 {
		return "-"
	}
	if (value > 0) != debit {
		return "-"
	}
	return strings.TrimPrefix(formatIndianAmount(value), "-")
}

func customerFacingAmounts(systemDebit, systemCredit models.Money) (debit, credit models.Money) {
	return systemCredit, systemDebit
}

func customerFacingBalance(balance models.Money, debit bool) string {
	return ledgerBalanceSide(balance, !debit)
}

func formatIndianAmount(value models.Money) string {
	raw := value.String()
	negative := strings.HasPrefix(raw, "-")
	raw = strings.TrimPrefix(raw, "-")
	parts := strings.SplitN(raw, ".", 2)
	integer := parts[0]
	if len(integer) > 3 {
		lastThree := integer[len(integer)-3:]
		prefix := integer[:len(integer)-3]
		groups := make([]string, 0, (len(prefix)+1)/2)
		for len(prefix) > 2 {
			groups = append([]string{prefix[len(prefix)-2:]}, groups...)
			prefix = prefix[:len(prefix)-2]
		}
		if prefix != "" {
			groups = append([]string{prefix}, groups...)
		}
		integer = strings.Join(groups, ",") + "," + lastThree
	}
	sign := ""
	if negative {
		sign = "-"
	}
	return sign + integer + "." + parts[1]
}
