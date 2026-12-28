package postgres

const (
	// ActorJoinSelectSQL selects creator, modifier, and deleter display fields joined from users.
	ActorJoinSelectSQL = `cu.name, cu.email, (cu.id IS NOT NULL AND cu.deleted_at IS NOT NULL),
		mu.name, mu.email, (mu.id IS NOT NULL AND mu.deleted_at IS NOT NULL),
		du.name, du.email, (du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`

	// CreatedModifiedJoinSelectSQL selects creator and modifier display fields for tables without deleted_by.
	CreatedModifiedJoinSelectSQL = `cu.name, cu.email, (cu.id IS NOT NULL AND cu.deleted_at IS NOT NULL),
		mu.name, mu.email, (mu.id IS NOT NULL AND mu.deleted_at IS NOT NULL)`

	actorJoinSelectSQL = ActorJoinSelectSQL
)

// ActorUsersJoinSQL builds LEFT JOIN clauses for created_by, last_modified_by, and deleted_by.
func ActorUsersJoinSQL(alias string) string {
	return `LEFT JOIN users cu ON cu.id = ` + alias + `.created_by
		LEFT JOIN users mu ON mu.id = ` + alias + `.last_modified_by
		LEFT JOIN users du ON du.id = ` + alias + `.deleted_by`
}

// CreatedModifiedUsersJoinSQL builds LEFT JOIN clauses for created_by and last_modified_by only.
func CreatedModifiedUsersJoinSQL(alias string) string {
	return `LEFT JOIN users cu ON cu.id = ` + alias + `.created_by
		LEFT JOIN users mu ON mu.id = ` + alias + `.last_modified_by`
}

func actorUsersJoinSQL(alias string) string {
	return ActorUsersJoinSQL(alias)
}
