package postgres

import (
	"fmt"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/jackc/pgx/v5"
)

// CollectionSelectColumns returns the 15 base collections columns qualified with alias, plus ActorJoinSelectSQL.
func CollectionSelectColumns(alias string) string {
	return fmt.Sprintf(`%s.id, %s.workspace_id, %s.project_id, %s.name, %s.description, %s.variables, %s.auth, %s.min_role, %s.version,
		       %s.created_by, %s.last_modified_by, %s.created_at, %s.updated_at, %s.deleted_at, %s.deleted_by,
		       %s`,
		alias, alias, alias, alias, alias, alias, alias, alias, alias,
		alias, alias, alias, alias, alias, alias,
		ActorJoinSelectSQL,
	)
}

// ScanCollection scans a 24-column Collection + actor row from pgx.Row.
func ScanCollection(row pgx.Row) (*domain.Collection, error) {
	var c domain.Collection
	err := row.Scan(
		&c.ID, &c.WorkspaceID, &c.ProjectID, &c.Name, &c.Description, &c.Variables, &c.Auth, &c.MinRole,
		&c.Version, &c.CreatedBy, &c.LastModifiedBy, &c.CreatedAt, &c.UpdatedAt, &c.DeletedAt, &c.DeletedBy,
		&c.CreatedByName, &c.CreatedByEmail, &c.CreatedByInactive,
		&c.LastModifiedByName, &c.LastModifiedByEmail, &c.LastModifiedByInactive,
		&c.DeletedByName, &c.DeletedByEmail, &c.DeletedByInactive,
	)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

// CollectionItemSelectColumns returns the 30 base collection_items columns qualified with alias, plus ActorJoinSelectSQL.
func CollectionItemSelectColumns(alias string) string {
	return fmt.Sprintf(`%s.id, %s.collection_id, %s.parent_id, %s.type, %s.name, %s.description, %s.sort_order,
		       %s.method, %s.url, %s.params, %s.path_variables, %s.headers, %s.auth, %s.body_type, %s.raw_type,
		       %s.body_content, %s.graphql_query, %s.graphql_variables, %s.body_form_data,
		       %s.pre_request_script, %s.post_response_script, %s.settings, %s.examples, %s.version,
		       %s.created_by, %s.last_modified_by, %s.created_at, %s.updated_at, %s.deleted_at, %s.deleted_by,
		       %s`,
		alias, alias, alias, alias, alias, alias, alias,
		alias, alias, alias, alias, alias, alias, alias, alias,
		alias, alias, alias, alias,
		alias, alias, alias, alias, alias,
		alias, alias, alias, alias, alias, alias,
		ActorJoinSelectSQL,
	)
}

// ScanCollectionItem scans a 39-column CollectionItem + actor row (plus any extra trailing columns) from pgx.Row.
func ScanCollectionItem(row pgx.Row, extraDest ...any) (*domain.CollectionItem, error) {
	var item domain.CollectionItem
	var typeStr string
	dest := make([]any, 0, 39+len(extraDest))
	dest = append(dest,
		&item.ID, &item.CollectionID, &item.ParentID, &typeStr, &item.Name, &item.Description, &item.SortOrder,
		&item.Method, &item.URL, &item.Params, &item.PathVariables, &item.Headers, &item.Auth, &item.BodyType, &item.RawType,
		&item.BodyContent, &item.GraphQLQuery, &item.GraphQLVariables, &item.BodyFormData,
		&item.PreRequestScript, &item.PostResponseScript, &item.Settings, &item.Examples, &item.Version,
		&item.CreatedBy, &item.LastModifiedBy, &item.CreatedAt, &item.UpdatedAt, &item.DeletedAt, &item.DeletedBy,
		&item.CreatedByName, &item.CreatedByEmail, &item.CreatedByInactive,
		&item.LastModifiedByName, &item.LastModifiedByEmail, &item.LastModifiedByInactive,
		&item.DeletedByName, &item.DeletedByEmail, &item.DeletedByInactive,
	)
	dest = append(dest, extraDest...)
	if err := row.Scan(dest...); err != nil {
		return nil, err
	}
	item.Type = domain.ItemType(typeStr)
	return &item, nil
}

// CollectionItemInsertColumns lists the 28 columns for collection_items inserts and upserts.
const CollectionItemInsertColumns = `
			id, collection_id, parent_id, type, name, description, sort_order,
			method, url, params, path_variables, headers, auth, body_type, raw_type,
			body_content, graphql_query, graphql_variables, body_form_data,
			pre_request_script, post_response_script, settings, examples, version, created_by, last_modified_by,
			created_at, updated_at`

// CollectionItemUpsertSetClause is the shared ON CONFLICT (id) DO UPDATE SET body for collection_items.
const CollectionItemUpsertSetClause = `
			collection_id = EXCLUDED.collection_id,
			parent_id = EXCLUDED.parent_id,
			type = EXCLUDED.type,
			deleted_at = NULL,
			deleted_by = NULL,
			name = EXCLUDED.name,
			description = EXCLUDED.description,
			sort_order = EXCLUDED.sort_order,
			method = EXCLUDED.method,
			url = EXCLUDED.url,
			params = EXCLUDED.params,
			path_variables = EXCLUDED.path_variables,
			headers = EXCLUDED.headers,
			auth = EXCLUDED.auth,
			body_type = EXCLUDED.body_type,
			raw_type = EXCLUDED.raw_type,
			body_content = EXCLUDED.body_content,
			graphql_query = EXCLUDED.graphql_query,
			graphql_variables = EXCLUDED.graphql_variables,
			body_form_data = EXCLUDED.body_form_data,
			pre_request_script = EXCLUDED.pre_request_script,
			post_response_script = EXCLUDED.post_response_script,
			settings = EXCLUDED.settings,
			version = collection_items.version + 1,
			last_modified_by = EXCLUDED.last_modified_by,
			updated_at = EXCLUDED.updated_at`
