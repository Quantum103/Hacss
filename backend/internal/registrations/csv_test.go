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
	for _, value := range []string{"=1+1", "  =1+1", "\t@SUM(A1:A2)", "\r-1", "+cmd", "-2", "\uFEFF=1+1"} {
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

func TestWriteCSVIncludesRequiredFieldsEmptyGroupAndUTCDate(t *testing.T) {
	registeredAt := time.Date(2026, 12, 9, 13, 0, 0, 0, time.FixedZone("MSK", 3*60*60))
	row := CSVRecord{
		StudentName:  "Иван Иванов",
		StudentGroup: nil,
		StudentEmail: "ivan@example.test",
		EventTitle:   "День открытых дверей",
		Status:       StatusActive,
		RegisteredAt: registeredAt,
	}

	var output bytes.Buffer
	if err := writeCSV(&output, []CSVRecord{row}); err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(output.Bytes(), []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatal("CSV must include UTF-8 BOM")
	}

	payload := strings.TrimPrefix(output.String(), "\uFEFFsep=;\r\n")
	reader := csv.NewReader(strings.NewReader(payload))
	reader.Comma = ';'
	records, err := reader.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 2 {
		t.Fatalf("CSV must contain one header and one data row, got %d records", len(records))
	}
	if len(records[0]) != 7 || len(records[1]) != 7 {
		t.Fatalf("CSV must contain seven columns, got header=%d row=%d", len(records[0]), len(records[1]))
	}
	if strings.Join(records[0], "|") != "student_name|student_group|email|event_title|status|registered_at|cancelled_at" {
		t.Fatalf("unexpected CSV header: %#v", records[0])
	}
	if records[1][0] != "Иван Иванов" || records[1][1] != "" ||
		records[1][3] != "День открытых дверей" || records[1][5] != "2026-12-09T10:00:00Z" ||
		records[1][6] != "" {
		t.Fatalf("required CSV fields or empty values are incorrect: %#v", records[1])
	}
}

func TestWriteCSVRoundTripsCommaQuotesAndNewlines(t *testing.T) {
	row := CSVRecord{
		StudentName:  "Иван, \"Иваныч\"\nИванов",
		StudentEmail: "ivan,ivanov@example.test",
		EventTitle:   "Форум \"CAMPUS\"\n2026",
		Status:       StatusActive,
		RegisteredAt: time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC),
	}
	var output bytes.Buffer
	if err := writeCSV(&output, []CSVRecord{row}); err != nil {
		t.Fatal(err)
	}

	payload := strings.TrimPrefix(output.String(), "\uFEFFsep=;\r\n")
	reader := csv.NewReader(strings.NewReader(payload))
	reader.Comma = ';'
	records, err := reader.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 2 || records[1][0] != row.StudentName ||
		records[1][2] != row.StudentEmail || records[1][3] != row.EventTitle {
		t.Fatalf("CSV special characters did not round-trip: %#v", records)
	}
}
