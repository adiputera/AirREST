package postgres

const (
	actorJoinSelectSQL = `cu.name, cu.email, (cu.id IS NOT NULL AND cu.deleted_at IS NOT NULL),
		mu.name, mu.email, (mu.id IS NOT NULL AND mu.deleted_at IS NOT NULL),
		du.name, du.email, (du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`
)

func actorUsersJoinSQL(alias string) string {
	return `LEFT JOIN users cu ON cu.id = ` + alias + `.created_by
		LEFT JOIN users mu ON mu.id = ` + alias + `.last_modified_by
		LEFT JOIN users du ON du.id = ` + alias + `.deleted_by`
}
