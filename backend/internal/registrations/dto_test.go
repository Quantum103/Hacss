package registrations

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

func TestToParticipantDTOPreservesAttendance(t *testing.T) {
	for _, attended := range []bool{false, true} {
		item := Participant{
			Registration: Registration{
				ID: "registration-1", EventID: "event-1", Status: StatusActive,
				CreatedAt: time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC),
				Attended:  attended,
			},
			Student: Student{ID: "student-1", FullName: "Иван Иванов"},
		}

		dto := toParticipantDTO(item)
		if dto.Attended != attended {
			t.Fatalf("ParticipantDTO.Attended = %t, want %t", dto.Attended, attended)
		}

		encoded, err := json.Marshal(dto)
		if err != nil {
			t.Fatalf("marshal participant DTO: %v", err)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(encoded, &fields); err != nil {
			t.Fatalf("decode participant DTO JSON: %v", err)
		}
		value, exists := fields["attended"]
		if !exists {
			t.Fatalf("participant JSON must always include attended; got %s", encoded)
		}
		var got bool
		if err := json.Unmarshal(value, &got); err != nil {
			t.Fatalf("decode attended flag: %v", err)
		}
		if got != attended {
			t.Fatalf("JSON attended = %t, want %t", got, attended)
		}
	}
}

func TestToMyRegistrationDTOIncludesRelatedEventCategory(t *testing.T) {
	categories := []events.Category{
		events.CategoryEducational,
		events.CategorySports,
		events.CategoryCultural,
		events.CategoryCareer,
	}

	for _, category := range categories {
		t.Run(string(category), func(t *testing.T) {
			item := MyRegistration{
				Registration: Registration{
					ID: "registration-1", EventID: "event-1", Status: StatusActive,
					CreatedAt: time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC),
				},
				Event: EventSummary{
					ID: "event-1", Title: "Related event", Category: category,
					StartsAt: time.Date(2026, 12, 11, 10, 0, 0, 0, time.UTC),
					EndsAt:   time.Date(2026, 12, 11, 12, 0, 0, 0, time.UTC),
					Location: "Campus", Status: "approved",
				},
			}

			dto := toMyRegistrationDTO(item)
			if dto.Event.ID != item.Registration.EventID {
				t.Fatalf("DTO event ID = %q, want registration event ID %q", dto.Event.ID, item.Registration.EventID)
			}
			if dto.Event.Category != category {
				t.Fatalf("DTO event category = %q, want %q", dto.Event.Category, category)
			}

			encoded, err := json.Marshal(dto)
			if err != nil {
				t.Fatalf("marshal student registration DTO: %v", err)
			}
			var decoded struct {
				Event struct {
					ID       string          `json:"id"`
					Title    string          `json:"title"`
					Category events.Category `json:"category"`
					Location string          `json:"location"`
				} `json:"event"`
			}
			if err := json.Unmarshal(encoded, &decoded); err != nil {
				t.Fatalf("decode student registration DTO: %v", err)
			}
			if decoded.Event.ID != "event-1" || decoded.Event.Category != category ||
				decoded.Event.Title != "Related event" || decoded.Event.Location != "Campus" {
				t.Fatalf("student registration DTO lost related event data: %s", encoded)
			}
		})
	}
}
