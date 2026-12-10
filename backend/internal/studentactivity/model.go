package studentactivity

import (
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type Group struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Student struct {
	ID       string `json:"id"`
	FullName string `json:"fullName"`
	GroupID  string `json:"groupId"`
}

type Statistics struct {
	Registrations  int     `json:"registrations"`
	Visits         int     `json:"visits"`
	AttendanceRate float64 `json:"attendanceRate"`
}

type HistoryItem struct {
	ID                 string          `json:"id"`
	EventID            string          `json:"eventId"`
	EventTitle         string          `json:"eventTitle"`
	Category           events.Category `json:"category"`
	EventStartsAt      time.Time       `json:"eventStartsAt"`
	RegistrationStatus string          `json:"registrationStatus"`
	Attended           bool            `json:"attended"`
	RegisteredAt       time.Time       `json:"registeredAt"`
}

type StudentActivity struct {
	Student    Student       `json:"student"`
	Group      Group         `json:"group"`
	Statistics Statistics    `json:"statistics"`
	History    []HistoryItem `json:"history"`
}

// Filter is built exclusively from validated query parameters.
type Filter struct {
	From        *time.Time
	ToExclusive *time.Time
	Category    *events.Category
}
