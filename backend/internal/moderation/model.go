package moderation

import "time"

type ModerationLog struct {
	ID          string    `json:"id"`
	ActorUserID string    `json:"actorUserId"`
	ActorRole   string    `json:"actorRole"`
	FromStatus  string    `json:"fromStatus"`
	ToStatus    string    `json:"toStatus"`
	Comment     *string   `json:"comment"`
	CreatedAt   time.Time `json:"createdAt"`
}

type LogFilter struct {
	Page     int
	PageSize int
	Order    string
}

type LogPage struct {
	Data       []ModerationLog `json:"data"`
	Pagination Pagination      `json:"pagination"`
}

type Pagination struct {
	Page       int `json:"page"`
	PageSize   int `json:"pageSize"`
	TotalItems int `json:"totalItems"`
	TotalPages int `json:"totalPages"`
}
