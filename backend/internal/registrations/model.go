package registrations

import "time"

type Status string

const (
	StatusActive    Status = "active"
	StatusCancelled Status = "cancelled"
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
	StartsAt time.Time
	EndsAt   time.Time
	Location string
	Status   string
}

type MyRegistration struct {
	Registration   Registration
	Event          EventSummary
	ReviewSubmitted bool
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
