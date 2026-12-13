package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type ItemType string

const (
	ItemTypeFolder  ItemType = "folder"
	ItemTypeRequest ItemType = "request"
)

type SavedExampleHeader struct {
	Key         string  `json:"key"`
	Value       string  `json:"value"`
	Disabled    bool    `json:"disabled,omitempty"`
	Description *string `json:"description,omitempty"`
}

type SavedExample struct {
	ID              string               `json:"id"`
	Revision        int64                `json:"revision"`
	Name            string               `json:"name"`
	OriginalRequest *json.RawMessage     `json:"originalRequest,omitempty"`
	Status          string               `json:"status"`
	Code            int                  `json:"code"`
	Header          []SavedExampleHeader `json:"header"`
	Cookie          []any                `json:"cookie,omitempty"`
	Body            string               `json:"body"`
	PreviewLanguage *string              `json:"_postman_previewlanguage,omitempty"`
}

type SavedExampleSummary struct {
	ID              string  `json:"id"`
	Revision        int64   `json:"revision"`
	Name            string  `json:"name"`
	Code            int     `json:"code"`
	Status          string  `json:"status"`
	PreviewLanguage *string `json:"_postman_previewlanguage,omitempty"`
	BodySizeBytes   int     `json:"body_size_bytes"`
}

type CollectionItem struct {
	ID                        uuid.UUID             `json:"id"`
	CollectionID              uuid.UUID             `json:"collection_id"`
	ParentID                  *uuid.UUID            `json:"parent_id,omitempty"`
	Type                      ItemType              `json:"type"`
	Name                      string                `json:"name"`
	Description               *string               `json:"description,omitempty"`
	SortOrder                 int                   `json:"sort_order"`
	Method                    *string               `json:"method,omitempty"`
	URL                       *string               `json:"url,omitempty"`
	Params                    *json.RawMessage      `json:"params,omitempty"`
	PathVariables             *json.RawMessage      `json:"path_variables,omitempty"`
	Headers                   *json.RawMessage      `json:"headers,omitempty"`
	Auth                      *json.RawMessage      `json:"auth,omitempty"`
	BodyType                  *string               `json:"body_type,omitempty"`
	RawType                   *string               `json:"raw_type,omitempty"`
	BodyContent               *string               `json:"body_content,omitempty"`
	GraphQLQuery              *string               `json:"graphql_query,omitempty"`
	GraphQLVariables          *string               `json:"graphql_variables,omitempty"`
	BodyFormData              *json.RawMessage      `json:"body_form_data,omitempty"`
	PreRequestScript          *string               `json:"pre_request_script,omitempty"`
	PostResponseScript        *string               `json:"post_response_script,omitempty"`
	Settings                  *json.RawMessage      `json:"settings,omitempty"`
	Examples                  OptionalRawJSON       `json:"examples,omitzero"`
	ExampleSummaries          []SavedExampleSummary `json:"example_summaries,omitempty"`
	ExampleCount              *int                  `json:"example_count,omitempty"`
	ExampleSummariesTruncated *bool                 `json:"example_summaries_truncated,omitempty"`
	ExamplesLoaded            *bool                 `json:"examples_loaded,omitempty"`
	Version                   int64                 `json:"version"`
	CreatedBy                 *uuid.UUID            `json:"created_by,omitempty"`
	CreatedByName             *string               `json:"created_by_name,omitempty"`
	CreatedByEmail            *string               `json:"created_by_email,omitempty"`
	CreatedByInactive         bool                  `json:"created_by_inactive,omitempty"`
	LastModifiedBy            *uuid.UUID            `json:"last_modified_by,omitempty"`
	LastModifiedByName        *string               `json:"last_modified_by_name,omitempty"`
	LastModifiedByEmail       *string               `json:"last_modified_by_email,omitempty"`
	LastModifiedByInactive    bool                  `json:"last_modified_by_inactive,omitempty"`
	CreatedAt                 time.Time             `json:"created_at"`
	UpdatedAt                 time.Time             `json:"updated_at"`
	DeletedAt                 *time.Time            `json:"deleted_at,omitempty"`
	DeletedBy                 *uuid.UUID            `json:"deleted_by,omitempty"`
	DeletedByName             *string               `json:"deleted_by_name,omitempty"`
	DeletedByEmail            *string               `json:"deleted_by_email,omitempty"`
	DeletedByInactive         bool                  `json:"deleted_by_inactive,omitempty"`

	// Populated for nested folder tree
	Items []*CollectionItem `json:"items,omitempty"`
}

// ReorderItemPosition represents a target position and parent folder for an item
type ReorderItemPosition struct {
	ID        uuid.UUID  `json:"id"`
	ParentID  *uuid.UUID `json:"parent_id"`
	SortOrder int        `json:"sort_order"`
}

