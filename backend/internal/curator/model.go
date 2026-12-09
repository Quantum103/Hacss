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
	GroupCount   int `json:"groupCount"`
	StudentCount int `json:"studentCount"`
}

type Group struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	StudentCount int       `json:"studentCount"`
	Students     []Student `json:"students"`
}

type Student struct {
	ID        string    `json:"id"`
	FullName  string    `json:"fullName"`
	CreatedAt time.Time `json:"createdAt"`
}
