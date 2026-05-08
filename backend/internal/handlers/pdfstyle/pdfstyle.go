// Package pdfstyle provides a professional theme layer on top of go-pdf/fpdf.
//
// It wraps fpdf with a consistent slate/indigo palette, a branded cover banner,
// opinionated table styling with zebra rows and right-aligned numerics, callouts,
// and running headers/footers with page numbers. All three export PDFs in this
// codebase (weekly team report, compensation invoice, cycle financial report)
// share this theme so styling improvements land in one place.
package pdfstyle

import (
	"bytes"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"math"
	"strings"
	"time"

	"github.com/go-pdf/fpdf"
)

type RGB struct{ R, G, B int }

// Slate + indigo palette (confirmed with user).
var (
	ColorBrand    = RGB{15, 23, 42}    // slate-900 — cover banner, table headers
	ColorAccent   = RGB{99, 102, 241}  // indigo-500 — underlines, highlights
	ColorText     = RGB{30, 41, 59}    // slate-800 — body copy
	ColorMuted    = RGB{100, 116, 139} // slate-500 — captions, footer
	ColorRowAlt   = RGB{248, 250, 252} // slate-50 — zebra row
	ColorBorder   = RGB{226, 232, 240} // slate-200 — thin rules
	ColorCallout  = RGB{238, 242, 255} // indigo-50 — info callout background
	ColorSuccess  = RGB{236, 253, 245} // emerald-50 — success callout background
	ColorWarnBg   = RGB{255, 251, 235} // amber-50 — warning callout background
	ColorWhite    = RGB{255, 255, 255}
	ColorBannerFg = RGB{241, 245, 249} // slate-100 — subtitle on banner
)

type Align int

const (
	AlignLeft Align = iota
	AlignRight
	AlignCenter
)

type Tone int

const (
	ToneInfo Tone = iota
	ToneSuccess
	ToneWarning
)

type KV struct {
	Label string
	Value string
}

type Column struct {
	Header string
	Width  float64
	Align  Align
	// MaxChars truncates long cell contents with "…" if > 0.
	MaxChars int
}

type TableConfig struct {
	Columns []Column
	Rows    [][]string
	// Footer is rendered with a top border and bold text. Use it for totals.
	// Must have the same length as Columns, or nil for none.
	Footer []string
	// ZebraStart alternates starting from index 0 (true = first row tinted).
	ZebraStart bool
}

// Doc is a thin wrapper around fpdf.Fpdf that tracks branding/theme state.
type Doc struct {
	PDF   *fpdf.Fpdf
	title string

	logoBytes []byte
	logoKind  string // "png" or "jpg"

	// Team display name used in running header + footer.
	brand string
}

// New builds a themed A4 portrait document. The title shows in the running
// header (from page 2 onward) and in the PDF metadata.
func New(title, brand string) *Doc {
	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(18, 22, 18)
	pdf.SetAutoPageBreak(true, 22)
	pdf.SetTitle(title, false)
	pdf.SetAuthor("Ascents Dialog", false)
	pdf.AliasNbPages("")

	d := &Doc{PDF: pdf, title: title, brand: strings.TrimSpace(brand)}

	pdf.SetHeaderFunc(func() {
		if pdf.PageNo() <= 1 {
			return
		}
		d.drawRunningHeader()
	})
	pdf.SetFooterFunc(func() {
		d.drawFooter()
	})

	return d
}

// SetLogo accepts raw PNG or JPEG bytes. SVG is not supported by fpdf and
// should be rejected upstream. The logo renders in the cover banner and in
// the running header from page 2 onward. Safe to call with nil bytes.
func (d *Doc) SetLogo(raw []byte, contentType string) {
	if len(raw) == 0 {
		return
	}
	ct := strings.ToLower(strings.TrimSpace(contentType))
	kind := ""
	switch {
	case strings.Contains(ct, "png"):
		kind = "png"
	case strings.Contains(ct, "jpeg") || strings.Contains(ct, "jpg"):
		kind = "jpg"
	default:
		// Try to sniff via image.Decode; if it fails, skip the logo.
		if _, format, err := image.Decode(bytes.NewReader(raw)); err == nil {
			if format == "png" {
				kind = "png"
			} else if format == "jpeg" {
				kind = "jpg"
			}
		}
	}
	if kind == "" {
		return
	}
	d.logoBytes = raw
	d.logoKind = kind

	// Register the image with fpdf using a stable name so we can re-use it.
	opt := fpdf.ImageOptions{ImageType: kind, ReadDpi: false}
	d.PDF.RegisterImageOptionsReader("teamLogo", opt, bytes.NewReader(raw))
}

// AddPage starts a fresh page (first call triggers the cover if used).
func (d *Doc) AddPage() { d.PDF.AddPage() }

// Bytes finalizes the document and returns the PDF bytes.
func (d *Doc) Bytes() ([]byte, error) {
	var out bytes.Buffer
	if err := d.PDF.Output(&out); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// --- Cover ---------------------------------------------------------------

// Cover paints a full-width brand-color banner at the top of the current page
// with the title, optional subtitle, and a 2- or 3-column meta grid beneath.
// Call this right after AddPage() on page 1.
func (d *Doc) Cover(title, subtitle string, meta []KV) {
	pageW, _ := d.PDF.GetPageSize()
	bannerH := 36.0

	// Banner background
	setFill(d.PDF, ColorBrand)
	d.PDF.Rect(0, 0, pageW, bannerH, "F")

	// Accent rule at banner bottom
	setFill(d.PDF, ColorAccent)
	d.PDF.Rect(0, bannerH, pageW, 1.2, "F")

	// Logo (if present) on the right side of banner
	logoW := 0.0
	if d.logoBytes != nil {
		imgH := 18.0
		imgW := 18.0
		d.PDF.ImageOptions("teamLogo", pageW-18-imgW, (bannerH-imgH)/2, imgW, imgH, false, fpdf.ImageOptions{ImageType: d.logoKind, ReadDpi: false}, 0, "")
		logoW = imgW + 6
	}

	// Title + subtitle
	d.PDF.SetY(8)
	d.PDF.SetX(18)
	setText(d.PDF, ColorWhite)
	d.PDF.SetFont("Helvetica", "B", 22)
	titleW := pageW - 36 - logoW
	d.PDF.CellFormat(titleW, 10, title, "", 1, "L", false, 0, "")
	if strings.TrimSpace(subtitle) != "" {
		d.PDF.SetX(18)
		setText(d.PDF, ColorBannerFg)
		d.PDF.SetFont("Helvetica", "", 11)
		d.PDF.CellFormat(titleW, 6, subtitle, "", 1, "L", false, 0, "")
	}

	// Move cursor below banner
	d.PDF.SetY(bannerH + 8)
	d.PDF.SetX(18)
	setText(d.PDF, ColorText)

	if len(meta) > 0 {
		d.KeyValueGrid(meta, 3)
		d.PDF.Ln(4)
	}
}

// --- Section title -------------------------------------------------------

func (d *Doc) SectionTitle(text string) {
	d.PDF.Ln(2)
	setText(d.PDF, ColorText)
	d.PDF.SetFont("Helvetica", "B", 13)
	d.PDF.CellFormat(0, 7, text, "", 1, "L", false, 0, "")

	// Accent underline
	x := d.PDF.GetX()
	y := d.PDF.GetY()
	setFill(d.PDF, ColorAccent)
	d.PDF.Rect(x, y, 20, 0.8, "F")
	setFill(d.PDF, ColorBorder)
	pageW, _ := d.PDF.GetPageSize()
	rightMargin := 18.0
	d.PDF.Rect(x+20, y, pageW-x-rightMargin-20, 0.4, "F")
	d.PDF.Ln(4)
	setText(d.PDF, ColorText)
}

// --- Key/value grid ------------------------------------------------------

// KeyValueGrid lays out meta pairs in `cols` columns. Labels render in muted
// uppercase small-caps-style above slate-bold values.
func (d *Doc) KeyValueGrid(pairs []KV, cols int) {
	if cols <= 0 {
		cols = 3
	}
	if len(pairs) == 0 {
		return
	}
	pageW, _ := d.PDF.GetPageSize()
	leftMargin, _, rightMargin, _ := d.PDF.GetMargins()
	usableW := pageW - leftMargin - rightMargin
	colW := usableW / float64(cols)

	startX := leftMargin
	rowH := 11.0
	for i := 0; i < len(pairs); i += cols {
		d.PDF.SetX(startX)
		y := d.PDF.GetY()
		for j := 0; j < cols && i+j < len(pairs); j++ {
			kv := pairs[i+j]
			x := startX + float64(j)*colW

			// Label
			d.PDF.SetXY(x, y)
			setText(d.PDF, ColorMuted)
			d.PDF.SetFont("Helvetica", "B", 7)
			d.PDF.CellFormat(colW-4, 4, strings.ToUpper(kv.Label), "", 0, "L", false, 0, "")

			// Value
			d.PDF.SetXY(x, y+4)
			setText(d.PDF, ColorText)
			d.PDF.SetFont("Helvetica", "B", 10)
			d.PDF.CellFormat(colW-4, 6, kv.Value, "", 0, "L", false, 0, "")
		}
		d.PDF.SetXY(startX, y+rowH)
	}
}

// --- Tables --------------------------------------------------------------

const (
	tableHeadH = 8.0
	tableRowH  = 7.0
)

// Table renders a themed table with a brand-color header row, zebra body, and
// an optional totals footer. Auto page-breaks repeat the header.
func (d *Doc) Table(cfg TableConfig) {
	if len(cfg.Columns) == 0 {
		return
	}
	d.drawTableHeader(cfg.Columns)
	setText(d.PDF, ColorText)
	d.PDF.SetFont("Helvetica", "", 8.5)

	for i, row := range cfg.Rows {
		// Repeat header on page break
		_, pageH := d.PDF.GetPageSize()
		if d.PDF.GetY()+tableRowH > pageH-20 {
			d.PDF.AddPage()
			d.drawTableHeader(cfg.Columns)
			setText(d.PDF, ColorText)
			d.PDF.SetFont("Helvetica", "", 8.5)
		}

		zebra := (i%2 == 0) == cfg.ZebraStart
		if zebra {
			setFill(d.PDF, ColorRowAlt)
		} else {
			setFill(d.PDF, ColorWhite)
		}

		for j, col := range cfg.Columns {
			value := ""
			if j < len(row) {
				value = row[j]
			}
			if col.MaxChars > 0 {
				value = trimCell(value, col.MaxChars)
			}
			align := "L"
			switch col.Align {
			case AlignRight:
				align = "R"
			case AlignCenter:
				align = "C"
			}
			d.PDF.CellFormat(col.Width, tableRowH, value, "", 0, align, zebra, 0, "")
		}
		d.PDF.Ln(-1)

		// Thin row separator
		x := d.PDF.GetX()
		y := d.PDF.GetY()
		setFill(d.PDF, ColorBorder)
		totalW := 0.0
		for _, col := range cfg.Columns {
			totalW += col.Width
		}
		d.PDF.Rect(x, y, totalW, 0.1, "F")
	}

	if cfg.Footer != nil && len(cfg.Footer) == len(cfg.Columns) {
		// Top rule
		x := d.PDF.GetX()
		y := d.PDF.GetY()
		totalW := 0.0
		for _, col := range cfg.Columns {
			totalW += col.Width
		}
		setFill(d.PDF, ColorBrand)
		d.PDF.Rect(x, y, totalW, 0.4, "F")
		d.PDF.Ln(0.6)

		d.PDF.SetFont("Helvetica", "B", 9)
		setText(d.PDF, ColorText)
		for j, col := range cfg.Columns {
			align := "L"
			switch col.Align {
			case AlignRight:
				align = "R"
			case AlignCenter:
				align = "C"
			}
			d.PDF.CellFormat(col.Width, tableRowH+0.5, cfg.Footer[j], "", 0, align, false, 0, "")
		}
		d.PDF.Ln(-1)
	}
	d.PDF.Ln(2)
}

func (d *Doc) drawTableHeader(cols []Column) {
	setFill(d.PDF, ColorBrand)
	setText(d.PDF, ColorWhite)
	d.PDF.SetFont("Helvetica", "B", 9.5)
	for _, col := range cols {
		align := "L"
		switch col.Align {
		case AlignRight:
			align = "R"
		case AlignCenter:
			align = "C"
		}
		d.PDF.CellFormat(col.Width, tableHeadH, col.Header, "", 0, align, true, 0, "")
	}
	d.PDF.Ln(-1)
}

// --- Callout -------------------------------------------------------------

// Callout renders a tinted box with an accent bar on the left, a bold label,
// and body text. Tone switches the tint + accent color.
func (d *Doc) Callout(label, body string, tone Tone) {
	bg := ColorCallout
	accent := ColorAccent
	switch tone {
	case ToneSuccess:
		bg = ColorSuccess
		accent = RGB{16, 185, 129} // emerald-500
	case ToneWarning:
		bg = ColorWarnBg
		accent = RGB{245, 158, 11} // amber-500
	}

	leftMargin, _, rightMargin, _ := d.PDF.GetMargins()
	pageW, _ := d.PDF.GetPageSize()
	usableW := pageW - leftMargin - rightMargin

	startY := d.PDF.GetY()
	// Measure body height first by using MultiCell with Split-less draw.
	d.PDF.SetFont("Helvetica", "", 9.5)
	lines := d.PDF.SplitLines([]byte(strings.TrimSpace(body)), usableW-10)
	bodyH := float64(len(lines)) * 5.5
	if bodyH < 5.5 {
		bodyH = 5.5
	}
	labelH := 0.0
	if strings.TrimSpace(label) != "" {
		labelH = 5.5
	}
	boxH := labelH + bodyH + 4

	// Background
	setFill(d.PDF, bg)
	d.PDF.Rect(leftMargin, startY, usableW, boxH, "F")
	// Accent bar
	setFill(d.PDF, accent)
	d.PDF.Rect(leftMargin, startY, 1.2, boxH, "F")

	// Label
	cursor := startY + 2
	if strings.TrimSpace(label) != "" {
		d.PDF.SetXY(leftMargin+6, cursor)
		setText(d.PDF, accent)
		d.PDF.SetFont("Helvetica", "B", 8)
		d.PDF.CellFormat(usableW-10, 4, strings.ToUpper(label), "", 0, "L", false, 0, "")
		cursor += labelH
	}

	d.PDF.SetXY(leftMargin+6, cursor)
	setText(d.PDF, ColorText)
	d.PDF.SetFont("Helvetica", "", 9.5)
	d.PDF.MultiCell(usableW-10, 5.5, strings.TrimSpace(body), "", "L", false)

	d.PDF.SetY(startY + boxH + 3)
}

// --- Header / footer -----------------------------------------------------

func (d *Doc) drawRunningHeader() {
	pageW, _ := d.PDF.GetPageSize()
	setText(d.PDF, ColorMuted)
	d.PDF.SetFont("Helvetica", "", 8)
	d.PDF.SetY(8)

	leftMargin, _, rightMargin, _ := d.PDF.GetMargins()

	// Optional logo mark on the left
	x := leftMargin
	if d.logoBytes != nil {
		d.PDF.ImageOptions("teamLogo", x, 7, 6, 6, false, fpdf.ImageOptions{ImageType: d.logoKind, ReadDpi: false}, 0, "")
		x += 8
	}

	// Brand label + title
	d.PDF.SetXY(x, 8)
	label := d.title
	if d.brand != "" {
		label = d.brand + " · " + d.title
	}
	d.PDF.CellFormat(pageW-x-rightMargin, 5, label, "", 0, "L", false, 0, "")

	// Separator
	setFill(d.PDF, ColorBorder)
	d.PDF.Rect(leftMargin, 15, pageW-leftMargin-rightMargin, 0.2, "F")
	d.PDF.SetY(22)
	setText(d.PDF, ColorText)
}

func (d *Doc) drawFooter() {
	pageW, pageH := d.PDF.GetPageSize()
	leftMargin, _, rightMargin, _ := d.PDF.GetMargins()

	// Thin rule above footer
	setFill(d.PDF, ColorBorder)
	d.PDF.Rect(leftMargin, pageH-14, pageW-leftMargin-rightMargin, 0.2, "F")

	setText(d.PDF, ColorMuted)
	d.PDF.SetFont("Helvetica", "", 8)
	d.PDF.SetY(pageH - 12)

	left := "Ascents Dialog · generated " + time.Now().UTC().Format("Jan 2, 2006 15:04 UTC")
	if d.brand != "" {
		left = d.brand + " · generated " + time.Now().UTC().Format("Jan 2, 2006 15:04 UTC")
	}
	d.PDF.SetX(leftMargin)
	d.PDF.CellFormat((pageW-leftMargin-rightMargin)/2, 5, left, "", 0, "L", false, 0, "")
	d.PDF.CellFormat((pageW-leftMargin-rightMargin)/2, 5, fmt.Sprintf("Page %d of {nb}", d.PDF.PageNo()), "", 0, "R", false, 0, "")
}

// --- Small helpers -------------------------------------------------------

func setFill(pdf *fpdf.Fpdf, c RGB) { pdf.SetFillColor(c.R, c.G, c.B) }
func setText(pdf *fpdf.Fpdf, c RGB) { pdf.SetTextColor(c.R, c.G, c.B) }

func trimCell(v string, max int) string {
	v = strings.TrimSpace(v)
	if max <= 0 || len(v) <= max {
		return v
	}
	if max <= 1 {
		return v[:max]
	}
	return strings.TrimRight(v[:max-1], " ") + "…"
}

// --- Formatting helpers --------------------------------------------------

// FormatCurrency renders "USD 1,234.56" with thousands separators. Common
// 3-letter ISO codes map to their symbol (USD→$, EUR→€, GBP→£); everything
// else keeps the code as-is.
func FormatCurrency(code string, amount float64) string {
	symbol := strings.TrimSpace(strings.ToUpper(code))
	switch symbol {
	case "USD":
		symbol = "$"
	case "EUR":
		symbol = "€"
	case "GBP":
		symbol = "£"
	}
	neg := ""
	if amount < 0 {
		neg = "-"
		amount = -amount
	}
	whole := int64(math.Floor(amount))
	frac := int64(math.Round((amount - float64(whole)) * 100))
	if frac == 100 {
		whole++
		frac = 0
	}
	return fmt.Sprintf("%s%s %s.%02d", neg, symbol, formatThousands(whole), frac)
}

func formatThousands(n int64) string {
	if n < 1000 {
		return fmt.Sprintf("%d", n)
	}
	s := fmt.Sprintf("%d", n)
	var b strings.Builder
	rem := len(s) % 3
	if rem > 0 {
		b.WriteString(s[:rem])
		if len(s) > rem {
			b.WriteByte(',')
		}
	}
	for i := rem; i < len(s); i += 3 {
		b.WriteString(s[i : i+3])
		if i+3 < len(s) {
			b.WriteByte(',')
		}
	}
	return b.String()
}

// FormatHours renders "12.50 h".
func FormatHours(h float64) string { return fmt.Sprintf("%.2f h", h) }

// FormatDuration renders a seconds count as "1h 23m" or "23m 05s".
func FormatDuration(seconds int64) string {
	if seconds < 0 {
		seconds = 0
	}
	h := seconds / 3600
	m := (seconds % 3600) / 60
	s := seconds % 60
	if h > 0 {
		return fmt.Sprintf("%dh %02dm", h, m)
	}
	if m > 0 {
		return fmt.Sprintf("%dm %02ds", m, s)
	}
	return fmt.Sprintf("%ds", s)
}

// FormatPercent renders a 0–1 ratio as "87%".
func FormatPercent(ratio float64) string { return fmt.Sprintf("%.0f%%", ratio*100) }

// FormatInt adds thousands separators to an integer.
func FormatInt(n int64) string { return formatThousands(n) }

// FormatDate renders "Apr 22, 2026".
func FormatDate(t time.Time) string { return t.Format("Jan 2, 2006") }

// FormatDateTime renders "Apr 22, 2026 14:05".
func FormatDateTime(t time.Time) string { return t.Format("Jan 2, 2006 15:04") }
