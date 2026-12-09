package registrations

import (
	"bytes"
	"encoding/csv"
	"strings"
	"testing"
	"time"
)

func TestWriteCSVUsesExcelCompatibleFormatAndEscapesValues(t *testing.T) {
	group := "ИС;21"
	rows := []CSVRecord{{
		StudentName:  `=HYPERLINK("https://bad.example";"click")`,
		StudentGroup: &group,
		StudentEmail: "student@example.test",
		EventTitle:   "Кампус\nФорум",
		Status:       StatusActive,
		RegisteredAt: time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC),
	}}
	var output bytes.Buffer
	if err := writeCSV(&output, rows); err != nil {
		t.Fatal(err)
	}
	data := output.Bytes()
	if !bytes.HasPrefix(data, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatal("CSV must start with UTF-8 BOM")
	}
	text := string(data[3:])
	if !strings.HasPrefix(text, "sep=;\r\n") {
		t.Fatalf("CSV directive or CRLF missing: %q", text[:min(len(text), 20)])
	}
	if strings.Contains(strings.ReplaceAll(text, "\r\n", ""), "\n") {
		t.Fatal("CSV must use CRLF line endings")
	}
	if !strings.Contains(text, "'=HYPERLINK") {
		t.Fatalf("formula injection guard missing: %q", text)
	}
	if !strings.Contains(text, `"ИС;21"`) || !strings.Contains(text, `""https://bad.example""`) {
		t.Fatalf("CSV special values were not escaped: %q", text)
	}

	reader := csv.NewReader(strings.NewReader(strings.TrimPrefix(text, "sep=;\r\n")))
	reader.Comma = ';'
	records, err := reader.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 2 || records[1][0] != `'=HYPERLINK("https://bad.example";"click")` {
		t.Fatalf("unexpected CSV rows: %#v", records)
	}
}

func TestProtectFormulaSkipsLeadingWhitespaceAndControlCharacters(t *testing.T) {
	for _, value := range []string{"=1+1", "  =1+1", "\t@SUM(A1:A2)", "\r-1", "+cmd", "-2"} {
		if got := protectFormula(value); !strings.HasPrefix(got, "'") {
			t.Errorf("protectFormula(%q) = %q, want apostrophe prefix", value, got)
		}
	}
	for _, value := range []string{"plain text", "123", "", "  "} {
		if got := protectFormula(value); got != value {
			t.Errorf("protectFormula(%q) = %q, want unchanged", value, got)
		}
	}
}
