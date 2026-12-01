package service

import (
	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
)

func setCollectionCreatedActor(c *domain.Collection, user *domain.User) {
	if c == nil || user == nil {
		return
	}
	name := user.Name
	email := user.Email
	c.CreatedBy = user.ID
	c.CreatedByName = &name
	c.CreatedByEmail = &email
	c.CreatedByInactive = false
}

func setCollectionModifiedActor(c *domain.Collection, user *domain.User) {
	if c == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	c.LastModifiedBy = &id
	c.LastModifiedByName = &name
	c.LastModifiedByEmail = &email
	c.LastModifiedByInactive = false
}

func copyCollectionCreatedActor(dst, src *domain.Collection) {
	if dst == nil || src == nil {
		return
	}
	dst.CreatedBy = src.CreatedBy
	dst.CreatedByName = src.CreatedByName
	dst.CreatedByEmail = src.CreatedByEmail
	dst.CreatedByInactive = src.CreatedByInactive
}

func setItemCreatedActor(item *domain.CollectionItem, user *domain.User) {
	if item == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	item.CreatedBy = &id
	item.CreatedByName = &name
	item.CreatedByEmail = &email
	item.CreatedByInactive = false
}

func setItemModifiedActor(item *domain.CollectionItem, user *domain.User) {
	if item == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	item.LastModifiedBy = &id
	item.LastModifiedByName = &name
	item.LastModifiedByEmail = &email
	item.LastModifiedByInactive = false
}

func copyItemCreatedActor(dst, src *domain.CollectionItem) {
	if dst == nil || src == nil {
		return
	}
	dst.CreatedBy = src.CreatedBy
	dst.CreatedByName = src.CreatedByName
	dst.CreatedByEmail = src.CreatedByEmail
	dst.CreatedByInactive = src.CreatedByInactive
}

func setEnvCreatedActor(env *domain.Environment, user *domain.User) {
	if env == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	env.CreatedBy = &id
	env.CreatedByName = &name
	env.CreatedByEmail = &email
	env.CreatedByInactive = false
}

func setEnvModifiedActor(env *domain.Environment, user *domain.User) {
	if env == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	env.LastModifiedBy = &id
	env.LastModifiedByName = &name
	env.LastModifiedByEmail = &email
	env.LastModifiedByInactive = false
}

func copyEnvCreatedActor(dst, src *domain.Environment) {
	if dst == nil || src == nil {
		return
	}
	dst.CreatedBy = src.CreatedBy
	dst.CreatedByName = src.CreatedByName
	dst.CreatedByEmail = src.CreatedByEmail
	dst.CreatedByInactive = src.CreatedByInactive
}

func setTeamCreatedActor(t *domain.Team, user *domain.User) {
	if t == nil || user == nil {
		return
	}
	name := user.Name
	email := user.Email
	t.CreatedBy = user.ID
	t.CreatedByName = &name
	t.CreatedByEmail = &email
	t.CreatedByInactive = false
}

func setTeamModifiedActor(t *domain.Team, user *domain.User) {
	if t == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	t.LastModifiedBy = &id
	t.LastModifiedByName = &name
	t.LastModifiedByEmail = &email
	t.LastModifiedByInactive = false
}

func setProjectCreatedActor(p *domain.Project, user *domain.User) {
	if p == nil || user == nil {
		return
	}
	name := user.Name
	email := user.Email
	p.CreatedBy = user.ID
	p.CreatedByName = &name
	p.CreatedByEmail = &email
	p.CreatedByInactive = false
}

func setProjectModifiedActor(p *domain.Project, user *domain.User) {
	if p == nil || user == nil {
		return
	}
	id := user.ID
	name := user.Name
	email := user.Email
	p.LastModifiedBy = &id
	p.LastModifiedByName = &name
	p.LastModifiedByEmail = &email
	p.LastModifiedByInactive = false
}

const syncActorJoinSelectSQL = `cu.name, cu.email, (cu.id IS NOT NULL AND cu.deleted_at IS NOT NULL),
		mu.name, mu.email, (mu.id IS NOT NULL AND mu.deleted_at IS NOT NULL),
		du.name, du.email, (du.id IS NOT NULL AND du.deleted_at IS NOT NULL)`

func syncActorUsersJoinSQL(alias string) string {
	return `LEFT JOIN users cu ON cu.id = ` + alias + `.created_by
		LEFT JOIN users mu ON mu.id = ` + alias + `.last_modified_by
		LEFT JOIN users du ON du.id = ` + alias + `.deleted_by`
}

// Keep uuid import referenced even if only pointer helpers are used later.
var _ = uuid.Nil
