package moderation

// ApproveRequest contains the optional admin comment attached to an approval.
// An empty comment is valid and is stored as NULL in moderation_logs.
type ApproveRequest struct {
	Comment string `json:"comment"`
}

// RejectRequest contains the mandatory reason for rejecting a pending event.
type RejectRequest struct {
	Reason string `json:"reason"`
}
