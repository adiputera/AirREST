package domain

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"
)

func TestSystemRoleCapabilitiesAndMarshalJSON(t *testing.T) {
	super := &User{ID: uuid.New(), Role: RoleSuperadmin}
	uam := &User{ID: uuid.New(), Role: RoleAccessManager}
	admin := &User{ID: uuid.New(), Role: RoleAdmin}
	auditor := &User{ID: uuid.New(), Role: RoleAuditor}
	user := &User{ID: uuid.New(), Role: RoleUser}

	if !super.IsSuperadmin() {
		t.Fatal("expected superadmin IsSuperadmin() == true")
	}
	if uam.IsSuperadmin() {
		t.Fatal("expected access_manager IsSuperadmin() == false")
	}
	if admin.IsSuperadmin() {
		t.Fatal("expected admin IsSuperadmin() == false (legacy alias must be removed)")
	}
	if auditor.IsSuperadmin() {
		t.Fatal("expected auditor IsSuperadmin() == false")
	}
	if user.IsSuperadmin() {
		t.Fatal("expected user IsSuperadmin() == false")
	}

	if !IsValidSystemRole(RoleSuperadmin) || !IsValidSystemRole(RoleAccessManager) || !IsValidSystemRole(RoleAdmin) || !IsValidSystemRole(RoleAuditor) || !IsValidSystemRole(RoleUser) {
		t.Fatal("expected superadmin, access_manager, admin, auditor, user to be valid system roles")
	}
	if IsValidSystemRole(SystemRole("owner")) {
		t.Fatal("expected invalid role to return false")
	}

	// Superadmin has everything including workspace:bypass, audit:read, feature_policy:read, and system:settings
	for _, cap := range []SystemCapability{
		CapUsersRead, CapUsersReadAll, CapUsersCreate, CapUsersUpdate, CapUsersDelete, CapUsersManageAll,
		CapTeamsCreate, CapTeamsUpdate, CapTeamsDelete, CapTeamsReadAll, CapTeamsManageAll,
		CapProjectsCreate, CapProjectsUpdate, CapProjectsDelete, CapProjectsReadAll, CapProjectsManageAll,
		CapAuditRead, CapFeaturePolicyRead, CapWorkspaceBypass, CapSystemSettings,
	} {
		if !super.HasCapability(cap) {
			t.Fatalf("expected superadmin to have capability %s", cap)
		}
	}

	// Access Manager (UAM) has full user, team, and project management, WITHOUT audit/policy/workspace:bypass/system:settings
	for _, allowed := range []SystemCapability{
		CapUsersRead, CapUsersReadAll, CapUsersCreate, CapUsersUpdate, CapUsersDelete, CapUsersManageAll,
		CapTeamsCreate, CapTeamsUpdate, CapTeamsDelete, CapTeamsReadAll, CapTeamsManageAll,
		CapProjectsCreate, CapProjectsUpdate, CapProjectsDelete, CapProjectsReadAll, CapProjectsManageAll,
	} {
		if !uam.HasCapability(allowed) {
			t.Fatalf("expected access_manager to have capability %s", allowed)
		}
	}
	for _, denied := range []SystemCapability{
		CapAuditRead, CapFeaturePolicyRead, CapWorkspaceBypass, CapSystemSettings,
	} {
		if uam.HasCapability(denied) {
			t.Fatalf("expected access_manager NOT to have capability %s", denied)
		}
	}

	// Auditor has full read-only compliance capabilities and NO mutations or workspace bypass
	for _, allowed := range []SystemCapability{
		CapUsersRead, CapUsersReadAll, CapTeamsReadAll, CapProjectsReadAll, CapAuditRead, CapFeaturePolicyRead,
	} {
		if !auditor.HasCapability(allowed) {
			t.Fatalf("expected auditor to have capability %s", allowed)
		}
	}
	for _, denied := range []SystemCapability{
		CapUsersCreate, CapUsersUpdate, CapUsersDelete, CapUsersManageAll,
		CapTeamsCreate, CapTeamsUpdate, CapTeamsDelete, CapTeamsManageAll,
		CapProjectsCreate, CapProjectsUpdate, CapProjectsDelete, CapProjectsManageAll,
		CapWorkspaceBypass, CapSystemSettings,
	} {
		if auditor.HasCapability(denied) {
			t.Fatalf("expected auditor NOT to have capability %s", denied)
		}
	}

	// Admin has scoped user read/create and team/project capabilities, NOT users:update/delete, manage_all, workspace:bypass, or system:settings
	for _, allowed := range []SystemCapability{
		CapUsersRead, CapUsersCreate,
		CapTeamsCreate, CapTeamsUpdate, CapTeamsDelete,
		CapProjectsCreate, CapProjectsUpdate, CapProjectsDelete,
	} {
		if !admin.HasCapability(allowed) {
			t.Fatalf("expected admin to have capability %s", allowed)
		}
	}
	for _, denied := range []SystemCapability{
		CapUsersUpdate, CapUsersDelete,
		CapUsersManageAll, CapTeamsManageAll, CapProjectsManageAll,
		CapWorkspaceBypass, CapSystemSettings,
	} {
		if admin.HasCapability(denied) {
			t.Fatalf("expected admin NOT to have capability %s", denied)
		}
	}

	// Standard user has zero system capabilities
	if len(SystemPermissionsForRole(RoleUser)) != 0 {
		t.Fatalf("expected user role to have 0 system permissions, got %v", SystemPermissionsForRole(RoleUser))
	}

	// JSON marshaling populates permissions array (never null)
	rawAdmin, err := json.Marshal(admin)
	if err != nil {
		t.Fatal(err)
	}
	var decodedAdmin struct {
		Role        string   `json:"role"`
		Permissions []string `json:"permissions"`
	}
	if err := json.Unmarshal(rawAdmin, &decodedAdmin); err != nil {
		t.Fatal(err)
	}
	if decodedAdmin.Role != "admin" || len(decodedAdmin.Permissions) != 8 {
		t.Fatalf("unexpected marshaled admin payload: %+v", decodedAdmin)
	}

	// CanActorManageTargetRole hierarchy checks
	for _, role := range []SystemRole{RoleUser, RoleAdmin, RoleAuditor, RoleAccessManager, RoleSuperadmin} {
		if !CanActorManageTargetRole(super, role) {
			t.Fatalf("expected superadmin to manage %s", role)
		}
	}
	for _, allowed := range []SystemRole{RoleUser, RoleAdmin, RoleAccessManager} {
		if !CanActorManageTargetRole(uam, allowed) {
			t.Fatalf("expected access_manager to manage %s", allowed)
		}
	}
	for _, denied := range []SystemRole{RoleSuperadmin, RoleAuditor} {
		if CanActorManageTargetRole(uam, denied) {
			t.Fatalf("expected access_manager NOT to manage %s", denied)
		}
	}
	if !CanActorManageTargetRole(admin, RoleUser) {
		t.Fatal("expected admin to provision user role")
	}
	for _, denied := range []SystemRole{RoleAdmin, RoleAuditor, RoleAccessManager, RoleSuperadmin} {
		if CanActorManageTargetRole(admin, denied) {
			t.Fatalf("expected admin NOT to manage %s", denied)
		}
	}
	for _, role := range []SystemRole{RoleUser, RoleAdmin, RoleAuditor, RoleAccessManager, RoleSuperadmin} {
		if CanActorManageTargetRole(auditor, role) {
			t.Fatalf("expected auditor NOT to manage %s", role)
		}
	}
	if CanActorManageTargetRole(user, RoleUser) {
		t.Fatal("expected standard user NOT to manage any role")
	}

	rawUser, err := json.Marshal(user)
	if err != nil {
		t.Fatal(err)
	}
	if string(rawUser) == "" || !containsSubstring(string(rawUser), `"permissions":[]`) {
		t.Fatalf("expected empty JSON array for user permissions, got: %s", string(rawUser))
	}
}

func containsSubstring(haystack, needle string) bool {
	return len(needle) == 0 || (len(haystack) >= len(needle) && indexOf(haystack, needle) >= 0)
}

func indexOf(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}
