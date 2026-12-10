package administration

import "time"

type Organization struct {
	ID             string    `json:"id"`
	Name           string    `json:"name"`
	OrganizerCount int       `json:"organizerCount"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type CuratorSummary struct {
	ID       string `json:"id"`
	FullName string `json:"fullName"`
	Email    string `json:"email"`
}

type StudentGroup struct {
	ID           string          `json:"id"`
	Name         string          `json:"name"`
	StudentCount int             `json:"studentCount"`
	Curator      *CuratorSummary `json:"curator"`
	CreatedAt    time.Time       `json:"createdAt"`
	UpdatedAt    time.Time       `json:"updatedAt"`
}

type Curator struct {
	ID           string    `json:"id"`
	FullName     string    `json:"fullName"`
	GroupName    string    `json:"groupName"`
	Email        string    `json:"email"`
	StudentCount int       `json:"studentCount"`
	CreatedAt    time.Time `json:"createdAt"`
}

type Organizer struct {
	ID               string    `json:"id"`
	FullName         string    `json:"fullName"`
	Email            string    `json:"email"`
	OrganizationID   *string   `json:"organizationId"`
	OrganizationName *string   `json:"organizationName"`
	CreatedAt        time.Time `json:"createdAt"`
}

type CreateNameInput struct {
	Name string
}

type GroupOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type OrganizerInvite struct {
	ID               string     `json:"id"`
	OrganizationID   string     `json:"organizationId"`
	OrganizationName string     `json:"organizationName"`
	CreatedAt        time.Time  `json:"createdAt"`
	ExpiresAt        time.Time  `json:"expiresAt"`
	UsedAt           *time.Time `json:"usedAt"`
	AcceptedByUserID *string    `json:"acceptedByUserId"`
	RevokedAt        *time.Time `json:"revokedAt"`
	Status           string     `json:"status"`
}

type CreatedOrganizerInvite struct {
	Invite OrganizerInvite `json:"invite"`
	Token  string          `json:"token"`
}

// AttendanceDashboard contains attendance statistics across every student group.
// AttendanceDashboard uses active registrations on completed, approved events.
type AttendanceDashboard struct {
	Statistics AttendanceStatistics `json:"statistics"`
	Groups     []AttendanceGroup    `json:"groups"`
	Events     []AttendanceEvent    `json:"events"`
}

type AttendanceStatistics struct {
	GroupCount            int      `json:"groupCount"`
	StudentCount          int      `json:"studentCount"`
	UniqueRegisteredCount int      `json:"uniqueRegisteredCount"`
	RegisteredCount       int      `json:"registeredCount"`
	AttendedCount         int      `json:"attendedCount"`
	EngagementRate        *float64 `json:"engagementRate"`
	AttendanceRate        *float64 `json:"attendanceRate"`
}

type AttendanceGroup struct {
	ID                    string              `json:"id"`
	Name                  string              `json:"name"`
	StudentCount          int                 `json:"studentCount"`
	UniqueRegisteredCount int                 `json:"uniqueRegisteredCount"`
	RegisteredCount       int                 `json:"registeredCount"`
	AttendedCount         int                 `json:"attendedCount"`
	EngagementRate        *float64            `json:"engagementRate"`
	AttendanceRate        *float64            `json:"attendanceRate"`
	Events                []AttendanceEvent   `json:"events"`
	Students              []AttendanceStudent `json:"students"`
}

type AttendanceStudent struct {
	ID            string `json:"id"`
	FullName      string `json:"fullName"`
	Registrations int    `json:"registrations"`
	Visits        int    `json:"visits"`
}

type AttendanceEvent struct {
	EventID         string    `json:"eventId"`
	EventTitle      string    `json:"eventTitle"`
	Category        string    `json:"category"`
	EventStartsAt   time.Time `json:"eventStartsAt"`
	RegisteredCount int       `json:"registeredCount"`
	AttendedCount   int       `json:"attendedCount"`
	AttendanceRate  *float64  `json:"attendanceRate"`
}
