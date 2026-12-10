package adminextras

import (
	"context"
	"net/http"
	"testing"
)

func TestReviewBatchesRespectLimitsAndKeepEveryReview(t *testing.T) {
	reviews := make([]reviewExcerpt, 23)
	for i := range reviews {
		reviews[i] = reviewExcerpt{
			Rating:        5,
			Advantages:    "понравилось мероприятие",
			Disadvantages: "добавить больше практики",
			Wishes:        "больше музыки",
		}
	}

	batches := reviewBatches(reviews)
	seen := 0
	for _, batch := range batches {
		if len(batch) > 8 {
			t.Fatalf("batch contains %d reviews; maximum is 8", len(batch))
		}
		seen += len(batch)
	}
	if seen != len(reviews) {
		t.Fatalf("batched %d of %d reviews", seen, len(reviews))
	}
}

func TestQwenPublicErrorExplainsTimeoutAndServerFailure(t *testing.T) {
	code, _ := qwenPublicError(context.DeadlineExceeded)
	if code != "qwen_timeout" {
		t.Fatalf("deadline error code = %q, want qwen_timeout", code)
	}

	code, message := qwenPublicError(&qwenHTTPError{StatusCode: http.StatusInternalServerError})
	if code != "qwen_server_error" {
		t.Fatalf("HTTP 500 error code = %q, want qwen_server_error", code)
	}
	if message == "" {
		t.Fatal("server error message must not be empty")
	}
}

func TestQwenPublicErrorKeepsModelNotFoundDistinct(t *testing.T) {
	code, _ := qwenPublicError(&qwenHTTPError{StatusCode: http.StatusNotFound})
	if code != "qwen_model_not_found" {
		t.Fatalf("HTTP 404 error code = %q, want qwen_model_not_found", code)
	}
}
