package registrations

import (
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type RegistrationDTO struct {
	ID          string     `json:"id"`
	EventID     string     `json:"eventId"`
	Status      Status     `json:"status"`
	CreatedAt   time.Time  `json:"createdAt"`
	UpdatedAt   time.Time  `json:"updatedAt"`
	CancelledAt *time.Time `json:"cancelledAt"`
	Attended    bool       `json:"attended"`
}

type EventSummaryDTO struct {
	ID       string          `json:"id"`
	Title    string          `json:"title"`
	Category events.Category `json:"category"`
	StartsAt time.Time       `json:"startsAt"`
	EndsAt   time.Time       `json:"endsAt"`
	Location string          `json:"location"`
	Status   string          `json:"status"`
}

type MyRegistrationDTO struct {
	ID              string          `json:"id"`
	EventID         string          `json:"eventId"`
	Status          Status          `json:"status"`
	CreatedAt       time.Time       `json:"createdAt"`
	UpdatedAt       time.Time       `json:"updatedAt"`
	CancelledAt     *time.Time      `json:"cancelledAt"`
	Attended        bool            `json:"attended"`
	ReviewSubmitted bool            `json:"reviewSubmitted"`
	QRAttendedAt    *time.Time      `json:"qrAttendedAt,omitempty"`
	Event           EventSummaryDTO `json:"event"`
}

type StudentDTO struct {
	ID       string  `json:"id"`
	FullName string  `json:"fullName"`
	Group    *string `json:"group"`
	Email    string  `json:"email"`
}

type ParticipantDTO struct {
	ID          string     `json:"id"`
	Status      Status     `json:"status"`
	CreatedAt   time.Time  `json:"createdAt"`
	CancelledAt *time.Time `json:"cancelledAt"`
	Attended    bool       `json:"attended"`
	Student     StudentDTO `json:"student"`
}

type PageDTO struct {
	Data       any               `json:"data"`
	Pagination events.Pagination `json:"pagination"`
}

func toRegistrationDTO(item Registration) RegistrationDTO {
	return RegistrationDTO{
		ID: item.ID, EventID: item.EventID, Status: item.Status,
		CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt, CancelledAt: item.CancelledAt,
		Attended: item.Attended,
	}
}

func toMyRegistrationDTO(item MyRegistration) MyRegistrationDTO {
	return MyRegistrationDTO{
		ID: item.Registration.ID, EventID: item.Registration.EventID,
		Status: item.Registration.Status, CreatedAt: item.Registration.CreatedAt,
		UpdatedAt: item.Registration.UpdatedAt, CancelledAt: item.Registration.CancelledAt,
		Attended: item.Registration.Attended, ReviewSubmitted: item.ReviewSubmitted, QRAttendedAt: item.QRAttendedAt,
		Event: EventSummaryDTO{
			ID: item.Event.ID, Title: item.Event.Title, Category: item.Event.Category, StartsAt: item.Event.StartsAt,
			EndsAt: item.Event.EndsAt, Location: item.Event.Location, Status: item.Event.Status,
		},
	}
}

func toParticipantDTO(item Participant) ParticipantDTO {
	return ParticipantDTO{
		ID: item.Registration.ID, Status: item.Registration.Status,
		CreatedAt: item.Registration.CreatedAt, CancelledAt: item.Registration.CancelledAt,
		Attended: item.Registration.Attended,
		Student: StudentDTO{
			ID: item.Student.ID, FullName: item.Student.FullName,
			Group: item.Student.Group, Email: item.Student.Email,
		},
	}
}

func paginationFor(filter Filter, total int) events.Pagination {
	totalPages := 0
	if total > 0 {
		totalPages = (total + filter.PageSize - 1) / filter.PageSize
	}
	return events.Pagination{
		Page: filter.Page, PageSize: filter.PageSize,
		TotalItems: total, TotalPages: totalPages,
	}
}
