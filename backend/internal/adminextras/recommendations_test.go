package adminextras

import (
	"testing"
	"time"
)

func TestParseRecommendationPeriodDateOnlyIsInclusive(t *testing.T) {
	from, to, err := parseRecommendationPeriod("2026-12-01", "2026-12-10")
	if err != nil {
		t.Fatalf("parse period: %v", err)
	}
	if want := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC); !from.Equal(want) {
		t.Fatalf("from = %s, want %s", from, want)
	}
	if want := time.Date(2026, 12, 10, 23, 59, 59, 999999999, time.UTC); !to.Equal(want) {
		t.Fatalf("to = %s, want %s", to, want)
	}
}

func TestParseRecommendationPeriodRejectsInvalidRange(t *testing.T) {
	if _, _, err := parseRecommendationPeriod("2026-12-10", "2026-12-01"); err == nil {
		t.Fatal("expected reversed range to fail")
	}
	if _, _, err := parseRecommendationPeriod("2025-01-01", "2026-02-02"); err == nil {
		t.Fatal("expected period longer than 366 days to fail")
	}
}

func TestBuildRecommendationsReportWithNoEventsDoesNotInventMetrics(t *testing.T) {
	from := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	to := from.Add(24*time.Hour - time.Nanosecond)
	report := buildRecommendationsReport(from, to, "", nil, nil, to)
	if len(report.Findings) != 1 || len(report.Evidence) != 2 || len(report.Recommendations) != 0 {
		t.Fatalf("unexpected empty-data report: %#v", report)
	}
	if report.Mode != "rules_based_analytics" || report.Model != "campusflow-rules-v1" {
		t.Fatalf("unexpected analysis mode/model: %s / %s", report.Mode, report.Model)
	}
}
