package curator

import "time"

type Dashboard struct {
	Curator    CuratorProfile      `json:"curator"`
	Statistics DashboardStatistics `json:"statistics"`
	Groups     []Group             `json:"groups"`
}

type CuratorProfile struct {
	ID        string    `json:"id"`
	FullName  string    `json:"fullName"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"createdAt"`
}

type DashboardStatistics struct {
	GroupCount            int      `json:"groupCount"`
	StudentCount          int      `json:"studentCount"`
	UniqueRegisteredCount int      `json:"uniqueRegisteredCount"`
	RegisteredCount       int      `json:"registeredCount"`
	AttendedCount         int      `json:"attendedCount"`
	EngagementRate        *float64 `json:"engagementRate"`
	AttendanceRate        *float64 `json:"attendanceRate"`
}

type Group struct {
	ID                    string            `json:"id"`
	Name                  string            `json:"name"`
	StudentCount          int               `json:"studentCount"`
	UniqueRegisteredCount int               `json:"uniqueRegisteredCount"`
	RegisteredCount       int               `json:"registeredCount"`
	AttendedCount         int               `json:"attendedCount"`
	EngagementRate        *float64          `json:"engagementRate"`
	AttendanceRate        *float64          `json:"attendanceRate"`
	Events                []EventAttendance `json:"events"`
	Students              []Student         `json:"students"`
}

type EventAttendance struct {
	EventID         string    `json:"eventId"`
	EventTitle      string    `json:"eventTitle"`
	Category        string    `json:"category"`
	EventStartsAt   time.Time `json:"eventStartsAt"`
	RegisteredCount int       `json:"registeredCount"`
	AttendedCount   int       `json:"attendedCount"`
	AttendanceRate  *float64  `json:"attendanceRate"`
}

type Student struct {
	ID            string    `json:"id"`
	FullName      string    `json:"fullName"`
	CreatedAt     time.Time `json:"createdAt"`
	Registrations int       `json:"registrations"`
	Visits        int       `json:"visits"`
}
