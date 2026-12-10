package events

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"
)

type CreateEventRequest struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Category    string `json:"category"`
	Location    string `json:"location"`
	PosterKey   string `json:"posterKey"`
	StartsAt    string `json:"startsAt"`
	EndsAt      string `json:"endsAt"`
	Capacity    *int   `json:"capacity"`
}

func DecodeJSON(w http.ResponseWriter, r *http.Request, target any) error {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		return NewAPIError(http.StatusBadRequest, "invalid_request", "Content-Type must be application/json.", nil)
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return NewAPIError(http.StatusBadRequest, "invalid_request", "Request body must contain valid JSON with supported fields.", nil)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return NewAPIError(http.StatusBadRequest, "invalid_request", "Request body must contain exactly one JSON value.", nil)
	}
	return nil
}

func DecodePatch(w http.ResponseWriter, r *http.Request) (Patch, error) {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		return Patch{}, NewAPIError(http.StatusBadRequest, "invalid_request", "Content-Type must be application/json.", nil)
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	var raw map[string]json.RawMessage
	if err := decoder.Decode(&raw); err != nil || raw == nil {
		return Patch{}, NewAPIError(http.StatusBadRequest, "invalid_request", "Request body must be a JSON object.", nil)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return Patch{}, NewAPIError(http.StatusBadRequest, "invalid_request", "Request body must contain exactly one JSON value.", nil)
	}

	allowed := map[string]bool{
		"title": true, "description": true, "category": true, "location": true,
		"startsAt": true, "endsAt": true, "capacity": true, "posterKey": true,
	}
	for key := range raw {
		if !allowed[key] {
			return Patch{}, NewAPIError(http.StatusBadRequest, "invalid_request", "Request body contains unsupported fields.", nil)
		}
	}

	var patch Patch
	if value, ok := raw["title"]; ok {
		var parsed string
		if err := json.Unmarshal(value, &parsed); err != nil {
			return Patch{}, invalidFieldType("title")
		}
		patch.Title = &parsed
	}
	if value, ok := raw["description"]; ok {
		var parsed string
		if err := json.Unmarshal(value, &parsed); err != nil {
			return Patch{}, invalidFieldType("description")
		}
		patch.Description = &parsed
	}
	if value, ok := raw["category"]; ok {
		var parsed string
		if err := json.Unmarshal(value, &parsed); err != nil {
			return Patch{}, invalidFieldType("category")
		}
		category := Category(parsed)
		patch.Category = &category
	}
	if value, ok := raw["location"]; ok {
		var parsed string
		if err := json.Unmarshal(value, &parsed); err != nil {
			return Patch{}, invalidFieldType("location")
		}
		patch.Location = &parsed
	}
	if value, ok := raw["posterKey"]; ok {
		var parsed string
		if err := json.Unmarshal(value, &parsed); err != nil {
			return Patch{}, invalidFieldType("posterKey")
		}
		patch.PosterKey = &parsed
	}
	if value, ok := raw["startsAt"]; ok {
		parsed, err := parseTimestamp(value)
		if err != nil {
			return Patch{}, invalidFieldType("startsAt")
		}
		patch.StartsAt = &parsed
	}
	if value, ok := raw["endsAt"]; ok {
		parsed, err := parseTimestamp(value)
		if err != nil {
			return Patch{}, invalidFieldType("endsAt")
		}
		patch.EndsAt = &parsed
	}
	if value, ok := raw["capacity"]; ok {
		patch.CapacitySet = true
		if !bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			var parsed int
			if err := json.Unmarshal(value, &parsed); err != nil {
				return Patch{}, invalidFieldType("capacity")
			}
			patch.Capacity = &parsed
		}
	}
	return patch, nil
}

func parseTimestamp(raw json.RawMessage) (time.Time, error) {
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return time.Time{}, err
	}
	if strings.TrimSpace(value) == "" {
		return time.Time{}, fmt.Errorf("timestamp is required")
	}
	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return time.Time{}, err
	}
	return parsed.UTC(), nil
}

func ParseTimestamp(value string) (time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, fmt.Errorf("timestamp is required")
	}
	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return time.Time{}, err
	}
	return parsed.UTC(), nil
}

func invalidFieldType(field string) error {
	return NewAPIError(http.StatusBadRequest, "invalid_request", "Field "+field+" has an invalid value type.", nil)
}
