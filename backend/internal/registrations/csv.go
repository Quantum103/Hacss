package registrations

import (
	"encoding/csv"
	"io"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

func writeCSV(w io.Writer, rows []CSVRecord) error {
	if _, err := io.WriteString(w, "\uFEFFsep=;\r\n"); err != nil {
		return err
	}

	writer := csv.NewWriter(w)
	writer.Comma = ';'
	writer.UseCRLF = true

	if err := writer.Write([]string{
		"student_name", "student_group", "email", "event_title",
		"status", "registered_at", "cancelled_at",
	}); err != nil {
		return err
	}

	for _, row := range rows {
		group := ""
		if row.StudentGroup != nil {
			group = *row.StudentGroup
		}
		cancelledAt := ""
		if row.CancelledAt != nil {
			cancelledAt = row.CancelledAt.UTC().Format(time.RFC3339)
		}
		record := []string{
			protectFormula(row.StudentName),
			protectFormula(group),
			protectFormula(row.StudentEmail),
			protectFormula(row.EventTitle),
			string(row.Status),
			row.RegisteredAt.UTC().Format(time.RFC3339),
			cancelledAt,
		}
		if err := writer.Write(record); err != nil {
			return err
		}
	}
	writer.Flush()
	return writer.Error()
}

func protectFormula(value string) string {
	trimmed := strings.TrimLeftFunc(value, func(r rune) bool {
		return unicode.IsSpace(r) || unicode.IsControl(r) || unicode.Is(unicode.Cf, r)
	})
	if trimmed == "" {
		return value
	}
	first, _ := utf8.DecodeRuneInString(trimmed)
	switch first {
	case '=', '+', '-', '@':
		return "'" + value
	default:
		return value
	}
}
