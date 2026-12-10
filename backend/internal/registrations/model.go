package registrations

import (
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
)

type Status string

const (
	StatusActive    Status = "active"
	StatusCancelled Status = "cancelled"
	StatusAll       Status = "all"
)

type Scope uint8

const (
	ScopeOrganizer Scope = iota + 1
	ScopeAdmin
)

type Filter struct {
	Page     int
	PageSize int
	Status   Status
	Order    string
}

type ExportFilter struct {
	Status Status
	Search string
	Group  string
	Sort   string
}

const (
	ExportSortName = "name"
	ExportSortDate = "date"
)

type Registration struct {
	ID          string
	EventID     string
	Status      Status
	CreatedAt   time.Time
	UpdatedAt   time.Time
	CancelledAt *time.Time
	Attended    bool
}

type ReviewInput struct {
	Rating        int
	Advantages    string
	Disadvantages string
	Wishes        string
}

type EventSummary struct {
	ID       string
	Title    string
	Category events.Category
	StartsAt time.Time
	EndsAt   time.Time
	Location string
	Status   string
}

type MyRegistration struct {
	QRAttendedAt    *time.Time
	Registration    Registration
	Event           EventSummary
	ReviewSubmitted bool
}

type Certificate struct {
	StudentName string
	EventTitle  string
	StartsAt    time.Time
}

type Student struct {
	ID       string
	FullName string
	Group    *string
	Email    string
}

type Participant struct {
	Registration Registration
	Student      Student
}

type CSVRecord struct {
	StudentName  string
	StudentGroup *string
	StudentEmail string
	EventTitle   string
	Status       Status
	RegisteredAt time.Time
	CancelledAt  *time.Time
}
