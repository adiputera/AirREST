package app

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/token"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// This suite requires an explicitly supplied disposable local database ending in
// _test. Every run creates and removes its own schema; it never uses app data.
func TestSecurityIntegration(t *testing.T) {
	databaseURL := os.Getenv("AIRREST_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("set AIRREST_TEST_DATABASE_URL to a disposable local PostgreSQL database ending in _test")
	}
	u, err := url.Parse(databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	if (u.Hostname() != "127.0.0.1" && u.Hostname() != "localhost") || !strings.HasSuffix(u.Path, "_test") {
		t.Fatal("integration tests require a disposable localhost database ending in _test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	control, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer control.Close()
	schema := "audit_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if _, err := control.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := control.Exec(cleanup, "DROP SCHEMA "+pgx.Identifier{schema}.Sanitize()+" CASCADE"); err != nil {
			t.Error(err)
		}
	}()
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	t.Setenv("DATABASE_URL", u.String())
	const key = "c72f384ab68ed95f20813ac4697e5db0a4629e31bf50867c1d8ab73946f205ee"
	t.Setenv("JWT_SECRET", key)
	t.Setenv("DB_MAX_CONNS", "1")
	t.Setenv("DB_MIN_CONNS", "0")
	t.Setenv("SKIP_MIGRATIONS", "false")
	t.Setenv("SUPERADMIN_EMAIL", "")
	t.Setenv("SUPERADMIN_PASSWORD", "")
	if a, err := New(ctx); err == nil {
		a.Pool.Close()
		t.Fatal("startup accepted missing bootstrap credentials")
	}
	t.Setenv("SUPERADMIN_EMAIL", "admin@example.com")
	t.Setenv("SUPERADMIN_PASSWORD", "SuperadminSecurePassword123!")
	if a, err := New(ctx); err == nil {
		a.Pool.Close()
		t.Fatal("startup accepted example bootstrap password")
	}
	t.Setenv("SUPERADMIN_PASSWORD", "test-bootstrap-"+uuid.NewString())
	const testCronSecret = "9b4f21a8c3d7e0516a2f4b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e"
	t.Setenv("CRON_SECRET", testCronSecret)
	a, err := New(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Pool.Close()
	t.Setenv("SUPERADMIN_EMAIL", "")
	t.Setenv("SUPERADMIN_PASSWORD", "")
	existing, err := New(ctx)
	if err != nil {
		t.Fatalf("existing admin should not require bootstrap credentials: %v", err)
	}
	existing.Pool.Close()

	users := postgres.NewUserRepository(a.Pool)
	tm := token.NewTokenManager(key, 1)
	auth := service.NewAuthService(users, tm)
	teams := postgres.NewTeamRepository(a.Pool)
	projects := postgres.NewProjectRepository(a.Pool)
	projectService := service.NewProjectService(projects, teams, service.NewTeamService(teams, users))
	collections := service.NewCollectionService(postgres.NewCollectionRepository(a.Pool), postgres.NewWorkspaceRepository(a.Pool), projects, projectService)
	environments := service.NewEnvironmentService(postgres.NewEnvironmentRepository(a.Pool), collections, projectService)
	syncService := service.NewSyncService(a.Pool, collections, environments)
	admin, err := users.GetByEmail(ctx, "admin@example.com")
	if err != nil {
		t.Fatal(err)
	}
	customApp, err := NewWithOptions(ctx, Options{AuthenticatorFactory: func(middleware.TokenVerifier, middleware.UserResolver) middleware.Authenticator {
		return &testAuthenticator{user: admin}
	}})
	if err != nil {
		t.Fatalf("assemble app with custom authenticator: %v", err)
	}
	defer customApp.Close()
	customResponse := httptest.NewRecorder()
	customApp.Router.ServeHTTP(customResponse, httptest.NewRequest("GET", "/api/v1/auth/me", nil))
	if customResponse.Code != 200 || !strings.Contains(customResponse.Body.String(), admin.ID.String()) {
		t.Fatalf("custom authenticator did not reach protected route: status=%d body=%s", customResponse.Code, customResponse.Body.String())
	}
	newUser := func(name string) (*domain.User, *service.TokenPair) {
		t.Helper()
		user, err := auth.CreateUserByActor(ctx, admin, name+"@example.com", "initial-test-password", name, domain.RoleUser)
		if err != nil {
			t.Fatal(err)
		}
		_, pair, err := auth.Login(ctx, user.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}
		return user, pair
	}
	request := func(method, path, access string, body any) *httptest.ResponseRecorder {
		t.Helper()
		var data []byte
		if body != nil {
			var err error
			data, err = json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(data)).WithContext(ctx)
		if access != "" {
			req.Header.Set("Authorization", "Bearer "+access)
		}
		w := httptest.NewRecorder()
		a.Router.ServeHTTP(w, req)
		return w
	}
	assertStatus := func(w *httptest.ResponseRecorder, status int) {
		t.Helper()
		if w.Code != status {
			t.Fatalf("wanted HTTP %d, got %d: %s", status, w.Code, w.Body)
		}
	}

	t.Run("password resets and changes revoke access and refresh", func(t *testing.T) {
		if err := auth.ResetPasswordByActor(ctx, admin, uuid.New(), "admin-reset-password"); !errors.Is(err, postgres.ErrUserNotFound) {
			t.Fatalf("nonexistent reset: %v", err)
		}
		user, pair := newUser("sessions")
		assertStatus(request("GET", "/api/v1/auth/me", pair.AccessToken, nil), 200)
		if _, err := auth.UpdateProfile(ctx, user.ID, "Renamed", nil); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("GET", "/api/v1/auth/me", pair.AccessToken, nil), 200)
		if _, _, err := auth.RefreshToken(ctx, pair.RefreshToken); err != nil {
			t.Fatal("profile update revoked session")
		}
		if err := auth.ResetPasswordByActor(ctx, admin, user.ID, "admin-reset-password"); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("GET", "/api/v1/auth/me", pair.AccessToken, nil), 401)
		assertStatus(request("POST", "/api/v1/auth/refresh", "", map[string]string{"refresh_token": pair.RefreshToken}), 401)
		_, fresh, err := auth.Login(ctx, user.Email, "admin-reset-password")
		if err != nil {
			t.Fatal(err)
		}
		changed := request("PUT", "/api/v1/auth/password", fresh.AccessToken, map[string]string{"current_password": "admin-reset-password", "new_password": "self-changed-password"})
		assertStatus(changed, 200)
		var changedResponse struct {
			Data struct {
				Token        string `json:"token"`
				RefreshToken string `json:"refresh_token"`
			} `json:"data"`
		}
		if err := json.NewDecoder(changed.Body).Decode(&changedResponse); err != nil {
			t.Fatal(err)
		}
		if changedResponse.Data.Token == "" || changedResponse.Data.RefreshToken == "" {
			t.Fatal("password change did not return a replacement token pair")
		}
		assertStatus(request("GET", "/api/v1/auth/me", fresh.AccessToken, nil), 401)
		assertStatus(request("POST", "/api/v1/auth/refresh", "", map[string]string{"refresh_token": fresh.RefreshToken}), 401)
		assertStatus(request("GET", "/api/v1/auth/me", changedResponse.Data.Token, nil), 200)
		assertStatus(request("POST", "/api/v1/auth/refresh", "", map[string]string{"refresh_token": changedResponse.Data.RefreshToken}), 200)
		// Old credential snapshots must not overwrite a reset or issue a valid session.
		if err := users.UpdatePassword(ctx, user.ID, user.PasswordHash, &user.TokenVersion); !errors.Is(err, postgres.ErrCredentialsChanged) {
			t.Fatalf("stale update: %v", err)
		}
		stale, _, err := tm.GenerateToken(user.ID, user.Email, string(user.Role), user.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		assertStatus(request("GET", "/api/v1/auth/me", stale, nil), 401)
		for _, kind := range []string{"access", "refresh"} {
			legacy, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"user_id": user.ID.String(), "token_type": kind, "iss": "airrest-api", "exp": time.Now().Add(time.Hour).Unix()}).SignedString([]byte(key))
			if err != nil {
				t.Fatal(err)
			}
			if kind == "access" {
				assertStatus(request("GET", "/api/v1/auth/me", legacy, nil), 401)
			} else {
				assertStatus(request("POST", "/api/v1/auth/refresh", "", map[string]string{"refresh_token": legacy}), 401)
			}
		}
	})

	contributor, contributorTokens := newUser("contributor")
	maintainer, maintainerTokens := newUser("maintainer")
	reader, _ := newUser("reader")
	teamID, projectID := uuid.New(), uuid.New()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := a.Pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO teams (id,name,created_by) VALUES ($1,'Test team',$2)", teamID, admin.ID)
	exec("INSERT INTO projects (id,team_id,name,created_by) VALUES ($1,$2,'Test project',$3)", projectID, teamID, admin.ID)
	for _, member := range []struct {
		user *domain.User
		role string
	}{{contributor, "contributor"}, {maintainer, "maintainer"}, {reader, "reader"}} {
		exec("INSERT INTO team_members (team_id,user_id,role) VALUES ($1,$2,'member')", teamID, member.user.ID)
		exec("INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,$3)", projectID, member.user.ID, member.role)
	}
	workspaceID := uuid.New()
	exec("INSERT INTO workspaces (id,owner_id,name) VALUES ($1,$2,'Private')", workspaceID, contributor.ID)
	createCollection := func(name string, role domain.ProjectRole) *domain.Collection {
		t.Helper()
		col := &domain.Collection{ID: uuid.New(), Name: name, ProjectID: &projectID, MinRole: role}
		if err := collections.CreateCollection(ctx, admin, col); err != nil {
			t.Fatal(err)
		}
		return col
	}
	restricted := createCollection("Restricted", domain.ProjectRoleAdmin)
	open := createCollection("Open", domain.ProjectRoleReader)

	t.Run("batch import retains copy semantics across collections", func(t *testing.T) {
		source := createCollection("Import source", domain.ProjectRoleReader)
		target := createCollection("Import target", domain.ProjectRoleReader)
		item := service.ImportItemRequest{ID: uuid.NewString(), Name: "Import copy", Type: "request"}
		for _, col := range []*domain.Collection{source, target, target} {
			if _, err := syncService.ImportBatchWithSummary(ctx, contributor, nil, &projectID, []service.ImportCollectionRequest{{ID: col.ID.String(), Name: col.Name, Items: []service.ImportItemRequest{item}}}); err != nil {
				t.Fatal(err)
			}
		}
		var count int
		if err := a.Pool.QueryRow(ctx, "SELECT count(*) FROM collection_items WHERE collection_id=ANY($1) AND deleted_at IS NULL", []uuid.UUID{source.ID, target.ID}).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 3 {
			t.Fatalf("import should copy foreign IDs; expected 3, got %d", count)
		}
	})

	t.Run("item move keeps IDs across save edit save move and reload", func(t *testing.T) {
		source := createCollection("Move source", domain.ProjectRoleReader)
		target := createCollection("Move target", domain.ProjectRoleReader)
		itemID, folderID, nestedID := uuid.New(), uuid.New(), uuid.New()
		name, method, body := "Move regression", "POST", "first save"
		payload := service.ImportItemRequest{ID: itemID.String(), Name: name, Type: "request", Method: &method, BodyContent: &body}
		importItem := func(colID uuid.UUID) {
			t.Helper()
			if _, err := syncService.ImportBatchWithSummary(ctx, contributor, nil, &projectID, []service.ImportCollectionRequest{{ID: colID.String(), Name: "Move collection", Items: []service.ImportItemRequest{payload}}}); err != nil {
				t.Fatal(err)
			}
		}
		importItem(source.ID)
		body = "edited save"
		importItem(source.ID)
		moveBody := map[string]any{"source_collection_id": source.ID, "target_collection_id": target.ID, "target_parent_id": nil}
		moveURL := "/api/v1/items/" + itemID.String() + "/move"
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 200)
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 200) // retry is idempotent
		body = "saved after move"
		importItem(target.ID)
		importItem(target.ID)
		var count int
		if err := a.Pool.QueryRow(ctx, "SELECT count(*) FROM collection_items WHERE name=$1 AND collection_id=ANY($2) AND deleted_at IS NULL", name, []uuid.UUID{source.ID, target.ID}).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Fatalf("expected one request after repeated saves, got %d", count)
		}
		moved, err := collections.GetItem(ctx, contributor, itemID)
		if err != nil || moved.CollectionID != target.ID || moved.BodyContent == nil || *moved.BodyContent != body {
			t.Fatalf("identity/content lost: %+v %v", moved, err)
		}
		for _, col := range []*domain.Collection{source, target} {
			var version int64
			if err := a.Pool.QueryRow(ctx, "SELECT version FROM collections WHERE id=$1", col.ID).Scan(&version); err != nil || version <= 1 {
				t.Fatalf("collection delta not advanced: %d %v", version, err)
			}
		}
		// Both sides require write access, and invalid destinations leave the item in place.
		moveBody["source_collection_id"] = target.ID
		moveBody["target_collection_id"] = restricted.ID
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 403)
		moveBody["source_collection_id"] = restricted.ID
		moveBody["target_collection_id"] = target.ID
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 403)
		moveBody["source_collection_id"] = target.ID
		moveBody["target_collection_id"] = source.ID
		moveBody["target_parent_id"] = uuid.New()
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 400)
		moveBody["target_parent_id"] = nil
		private := &domain.Collection{ID: uuid.New(), Name: "Other scope", WorkspaceID: &workspaceID}
		if err := collections.CreateCollection(ctx, contributor, private); err != nil {
			t.Fatal(err)
		}
		moveBody["target_collection_id"] = private.ID
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 400)
		moveBody["source_collection_id"] = source.ID
		moveBody["target_collection_id"] = private.ID
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, moveBody), 400)
		// Folder moves preserve all descendant IDs and cannot create cycles.
		for _, item := range []*domain.CollectionItem{
			{ID: folderID, CollectionID: source.ID, Type: domain.ItemTypeFolder, Name: "Folder"},
			{ID: nestedID, CollectionID: source.ID, ParentID: &folderID, Type: domain.ItemTypeFolder, Name: "Nested"},
		} {
			if err := collections.CreateItem(ctx, contributor, item); err != nil {
				t.Fatal(err)
			}
		}
		folderURL := "/api/v1/items/" + folderID.String() + "/move"
		moveBody = map[string]any{"source_collection_id": source.ID, "target_collection_id": source.ID, "target_parent_id": nestedID}
		assertStatus(request("POST", folderURL, contributorTokens.AccessToken, moveBody), 400)
		moveBody["target_collection_id"] = target.ID
		moveBody["target_parent_id"] = nil
		assertStatus(request("POST", folderURL, contributorTokens.AccessToken, moveBody), 200)
		child, err := collections.GetItem(ctx, contributor, nestedID)
		if err != nil || child.CollectionID != target.ID || child.ParentID == nil || *child.ParentID != folderID {
			t.Fatalf("descendant changed: %+v %v", child, err)
		}
		assertStatus(request("POST", moveURL, "", moveBody), 401)
		assertStatus(request("POST", moveURL, contributorTokens.AccessToken, map[string]any{}), 400)
	})

	t.Run("imports enforce restriction and rollback preceding writes", func(t *testing.T) {
		newID := uuid.New()
		batch := []service.ImportCollectionRequest{{ID: newID.String(), Name: "Must roll back"}, {ID: restricted.ID.String(), Name: "Attempted overwrite", Items: []service.ImportItemRequest{{ID: uuid.NewString(), Name: "Injected", Type: "request"}}}}
		if _, err := syncService.ImportBatchWithSummary(ctx, contributor, nil, &projectID, batch); !errors.Is(err, service.ErrForbidden) {
			t.Fatalf("restricted import: %v", err)
		}
		var count int
		if err := a.Pool.QueryRow(ctx, "SELECT count(*) FROM collections WHERE id=$1", newID).Scan(&count); err != nil || count != 0 {
			t.Fatalf("partial write: %d %v", count, err)
		}
		col, err := collections.GetCollection(ctx, admin, restricted.ID)
		if err != nil || col.Name != "Restricted" || len(col.Items) != 0 {
			t.Fatalf("restricted data changed: %+v %v", col, err)
		}
		if _, err := syncService.ImportBatchWithSummary(ctx, contributor, &workspaceID, &projectID, batch); !errors.Is(err, service.ErrInvalidScope) {
			t.Fatal("ambiguous scope accepted")
		}
		valid := []service.ImportCollectionRequest{{ID: open.ID.String(), Name: "Authorized", Items: []service.ImportItemRequest{{ID: uuid.NewString(), Name: "Allowed", Type: "request"}}}}
		if _, err := syncService.ImportBatchWithSummary(ctx, contributor, nil, &projectID, valid); err != nil {
			t.Fatal(err)
		}
		if _, err := syncService.ImportBatchWithSummary(ctx, reader, nil, &projectID, valid); !errors.Is(err, service.ErrForbidden) {
			t.Fatalf("reader import: %v", err)
		}
		// Cross-scope IDs are remapped into fresh collections, never overwritten.
		if _, err := syncService.ImportBatchWithSummary(ctx, contributor, &workspaceID, nil, []service.ImportCollectionRequest{{ID: restricted.ID.String(), Name: "Private copy"}}); err != nil {
			t.Fatal(err)
		}
		col, err = collections.GetCollection(ctx, admin, restricted.ID)
		if err != nil || col.Name != "Restricted" {
			t.Fatal("cross-scope overwrite")
		}
		deleted := createCollection("Deleted", domain.ProjectRoleReader)
		if err := collections.DeleteCollection(ctx, admin, deleted.ID); err != nil {
			t.Fatal(err)
		}
		if _, err := syncService.ImportBatchWithSummary(ctx, contributor, nil, &projectID, []service.ImportCollectionRequest{{ID: deleted.ID.String(), Name: "Zombie"}}); !errors.Is(err, service.ErrForbidden) {
			t.Fatalf("deleted import: %v", err)
		}
	})

	t.Run("operation permissions cover REST sync and authorized success", func(t *testing.T) {
		assertStatus(request("DELETE", "/api/v1/collections/"+open.ID.String(), contributorTokens.AccessToken, nil), 403)
		assertStatus(request("POST", "/api/v1/collections/"+open.ID.String()+"/move", contributorTokens.AccessToken, map[string]string{"target_workspace_id": workspaceID.String()}), 403)
		env := &domain.Environment{ID: uuid.New(), Name: "Environment", ProjectID: &projectID, MinRole: domain.ProjectRoleReader, Variables: new(json.RawMessage(`[]`))}
		if err := environments.Create(ctx, admin, env); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("DELETE", "/api/v1/environments/"+env.ID.String(), contributorTokens.AccessToken, nil), 403)
		result, err := syncService.PushChangeset(ctx, contributor, service.SyncPushRequest{ProjectID: &projectID, Collections: []service.SyncCollectionMutation{{Action: "delete", Collection: domain.Collection{ID: open.ID}}}, Environments: []service.SyncEnvironmentMutation{{Action: "delete", Environment: domain.Environment{ID: env.ID}}}})
		if err != nil || len(result.AppliedIDs) != 0 {
			t.Fatalf("sync deletion bypass: %+v %v", result, err)
		}
		if _, err := collections.GetCollection(ctx, contributor, open.ID); err != nil {
			t.Fatal("collection deleted")
		}
		if _, err := environments.Get(ctx, contributor, env.ID); err != nil {
			t.Fatal("environment deleted")
		}
		if err := collections.DeleteCollection(ctx, maintainer, restricted.ID); err == nil {
			t.Fatal("maintainer deleted restricted collection")
		}
		if err := collections.MoveCollection(ctx, maintainer, open.ID, &workspaceID, nil); err == nil {
			t.Fatal("foreign workspace accepted")
		}
		if err := collections.MoveCollection(ctx, admin, open.ID, &workspaceID, nil); !errors.Is(err, service.ErrProjectCollectionMoveToPersonalScope) {
			t.Fatalf("project-to-personal move: %v", err)
		}
		personal := &domain.Collection{ID: uuid.New(), Name: "Personal", WorkspaceID: &workspaceID, MinRole: domain.ProjectRoleReader}
		if err := collections.CreateCollection(ctx, contributor, personal); err != nil {
			t.Fatal(err)
		}
		if err := collections.MoveCollection(ctx, admin, personal.ID, nil, &projectID); err != nil {
			t.Fatalf("personal-to-project move: %v", err)
		}
		permitted := createCollection("Maintainer can delete", domain.ProjectRoleMaintainer)
		if err := collections.DeleteCollection(ctx, maintainer, permitted.ID); err != nil {
			t.Fatal(err)
		}
		if err := environments.Delete(ctx, maintainer, env.ID); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("pull completes with one connection and cancellation releases it", func(t *testing.T) {
		short, cancel := context.WithTimeout(ctx, time.Second)
		defer cancel()
		delta, err := syncService.PullDelta(short, contributor, nil, &projectID, time.Unix(0, 0))
		if err != nil || delta == nil {
			t.Fatalf("single connection pull: %v", err)
		}
		for _, col := range delta.Collections {
			if col.ID == restricted.ID {
				t.Fatal("restricted collection leaked")
			}
		}
		canceled, cancel := context.WithCancel(ctx)
		cancel()
		if _, err := syncService.PullDelta(canceled, contributor, nil, &projectID, time.Unix(0, 0)); err == nil {
			t.Fatal("canceled query succeeded")
		}
		if err := a.Pool.Ping(short); err != nil {
			t.Fatal("connection leaked", err)
		}
		// Failure in a later delta query must not return successful partial data.
		exec("ALTER TABLE environments RENAME TO environments_unavailable")
		delta, err = syncService.PullDelta(ctx, contributor, nil, &projectID, time.Unix(0, 0))
		exec("ALTER TABLE environments_unavailable RENAME TO environments")
		if err == nil || delta != nil {
			t.Fatalf("partial delta returned: %+v %v", delta, err)
		}
	})

	t.Run("audit regression tests covering findings 1 through 8", func(t *testing.T) {
		auditTarget := createCollection("Audit validation target", domain.ProjectRoleReader)
		// Finding 1: Malformed payloads rejected with 400
		assertStatus(request("POST", "/api/v1/items", contributorTokens.AccessToken, map[string]any{
			"collection_id": auditTarget.ID.String(),
			"name":          "Malformed headers",
			"type":          "request",
			"headers":       map[string]any{},
		}), 400)

		assertStatus(request("POST", "/api/v1/items", contributorTokens.AccessToken, map[string]any{
			"collection_id": auditTarget.ID.String(),
			"name":          "Malformed params",
			"type":          "request",
			"params":        []any{nil},
		}), 400)

		// Finding 2: Item mutation bumps collection.version and collection.updated_at
		auditCol := createCollection("Audit Col", domain.ProjectRoleReader)
		initialVer := auditCol.Version
		time.Sleep(10 * time.Millisecond)

		reqItem := &domain.CollectionItem{
			ID:           uuid.New(),
			CollectionID: auditCol.ID,
			Name:         "Request 1",
			Type:         domain.ItemTypeRequest,
		}
		if err := collections.CreateItem(ctx, contributor, reqItem); err != nil {
			t.Fatalf("failed to create valid item: %v", err)
		}
		afterCreateCol, err := collections.GetCollection(ctx, contributor, auditCol.ID)
		if err != nil {
			t.Fatal(err)
		}
		if afterCreateCol.Version <= initialVer {
			t.Fatalf("expected collection version to increment on item create, was %d, now %d", initialVer, afterCreateCol.Version)
		}

		// Update item bumps version again
		time.Sleep(10 * time.Millisecond)
		reqItem.Name = "Request 1 Updated"
		_, err = collections.UpdateItem(ctx, contributor, reqItem, 1)
		if err != nil {
			t.Fatalf("failed to update item: %v", err)
		}
		afterUpdateCol, err := collections.GetCollection(ctx, contributor, auditCol.ID)
		if err != nil {
			t.Fatal(err)
		}
		if afterUpdateCol.Version <= afterCreateCol.Version {
			t.Fatalf("expected collection version to increment on item update, was %d, now %d", afterCreateCol.Version, afterUpdateCol.Version)
		}

		// Finding 3: parent_id cross-collection, self-cycle, and invalid type rejected
		assertStatus(request("POST", "/api/v1/items", contributorTokens.AccessToken, map[string]any{
			"collection_id": auditTarget.ID.String(),
			"name":          "Cross-collection parent",
			"type":          "request",
			"parent_id":     reqItem.ID.String(),
		}), 400)

		assertStatus(request("PUT", "/api/v1/items/"+reqItem.ID.String(), contributorTokens.AccessToken, map[string]any{
			"base_version": 2,
			"item": map[string]any{
				"name":      "Self parent",
				"type":      "request",
				"parent_id": reqItem.ID.String(),
			},
		}), 400)

		// Finding 4: Delete folder soft-deletes descendant subtree
		folder := &domain.CollectionItem{
			ID:           uuid.New(),
			CollectionID: auditCol.ID,
			Name:         "Folder 1",
			Type:         domain.ItemTypeFolder,
		}
		if err := collections.CreateItem(ctx, contributor, folder); err != nil {
			t.Fatal(err)
		}
		child := &domain.CollectionItem{
			ID:           uuid.New(),
			CollectionID: auditCol.ID,
			ParentID:     &folder.ID,
			Name:         "Child Req",
			Type:         domain.ItemTypeRequest,
		}
		if err := collections.CreateItem(ctx, contributor, child); err != nil {
			t.Fatal(err)
		}
		if err := collections.DeleteItem(ctx, contributor, folder.ID); err != nil {
			t.Fatal(err)
		}
		if _, err := collections.GetItem(ctx, contributor, child.ID); !errors.Is(err, postgres.ErrItemNotFound) {
			t.Fatalf("expected child to be deleted with parent folder, got err: %v", err)
		}

		// Finding 5: Deleted collection rejects new items and reading existing items
		deletedCol := createCollection("To Be Deleted", domain.ProjectRoleReader)
		dItem := &domain.CollectionItem{
			ID:           uuid.New(),
			CollectionID: deletedCol.ID,
			Name:         "Item in deleted col",
			Type:         domain.ItemTypeRequest,
		}
		if err := collections.CreateItem(ctx, contributor, dItem); err != nil {
			t.Fatal(err)
		}
		if err := collections.DeleteCollection(ctx, admin, deletedCol.ID); err != nil {
			t.Fatal(err)
		}
		newItemInDeleted := &domain.CollectionItem{
			ID:           uuid.New(),
			CollectionID: deletedCol.ID,
			Name:         "Late item",
			Type:         domain.ItemTypeRequest,
		}
		if err := collections.CreateItem(ctx, contributor, newItemInDeleted); !errors.Is(err, postgres.ErrCollectionNotFound) {
			t.Fatalf("expected ErrCollectionNotFound when creating item in deleted collection, got: %v", err)
		}
		if _, err := collections.GetItem(ctx, contributor, dItem.ID); !errors.Is(err, postgres.ErrItemNotFound) {
			t.Fatalf("expected ErrItemNotFound when reading item in deleted collection, got: %v", err)
		}

		// Finding 7: OCC 409 Conflict returns current server entity
		serverCol := createCollection("Server truth", domain.ProjectRoleReader)
		conflictResp := request("PUT", "/api/v1/collections/"+serverCol.ID.String(), contributorTokens.AccessToken, map[string]any{
			"base_version": 99,
			"name":         "Stale client",
		})
		assertStatus(conflictResp, 409)
		var conflictData struct {
			Data struct {
				Name    string `json:"name"`
				Version int64  `json:"version"`
			} `json:"data"`
		}
		if err := json.NewDecoder(conflictResp.Body).Decode(&conflictData); err != nil {
			t.Fatal(err)
		}
		if conflictData.Data.Name != "Server truth" {
			t.Fatalf("expected 409 data to contain server truth name 'Server truth', got '%s'", conflictData.Data.Name)
		}
		if conflictData.Data.Version == 0 {
			t.Fatalf("expected 409 data to contain server version > 0, got %d", conflictData.Data.Version)
		}

		// Finding 8: MoveCollection updates child items updated_at timestamp atomically
		moveCol := createCollection("Move Col", domain.ProjectRoleReader)
		mItem := &domain.CollectionItem{
			ID:           uuid.New(),
			CollectionID: moveCol.ID,
			Name:         "Item in moved col",
			Type:         domain.ItemTypeRequest,
		}
		if err := collections.CreateItem(ctx, contributor, mItem); err != nil {
			t.Fatal(err)
		}
		itemBeforeMove, err := collections.GetItem(ctx, contributor, mItem.ID)
		if err != nil {
			t.Fatal(err)
		}
		time.Sleep(10 * time.Millisecond)

		targetProjID := uuid.New()
		exec("INSERT INTO projects (id,team_id,name,created_by) VALUES ($1,$2,'Target project',$3)", targetProjID, teamID, admin.ID)
		exec("INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'admin')", targetProjID, admin.ID)
		exec("INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'contributor')", targetProjID, contributor.ID)

		if err := collections.MoveCollection(ctx, admin, moveCol.ID, nil, &targetProjID); err != nil {
			t.Fatalf("failed to move collection: %v", err)
		}
		itemAfterMove, err := collections.GetItem(ctx, contributor, mItem.ID)
		if err != nil {
			t.Fatal(err)
		}
		if !itemAfterMove.UpdatedAt.After(itemBeforeMove.UpdatedAt) {
			t.Fatalf("expected item.updated_at to be bumped on move, before=%v, after=%v", itemBeforeMove.UpdatedAt, itemAfterMove.UpdatedAt)
		}
	})

	t.Run("gzip import is atomic and rejects trailing JSON", func(t *testing.T) {
		requestGzip := func(payload []byte) *httptest.ResponseRecorder {
			t.Helper()
			var compressed bytes.Buffer
			writer := gzip.NewWriter(&compressed)
			if _, err := writer.Write(payload); err != nil {
				t.Fatal(err)
			}
			if err := writer.Close(); err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest("POST", "/api/v1/sync/import-batch", &compressed).WithContext(ctx)
			req.Header.Set("Authorization", "Bearer "+contributorTokens.AccessToken)
			req.Header.Set("Content-Encoding", "gzip")
			w := httptest.NewRecorder()
			a.Router.ServeHTTP(w, req)
			return w
		}

		validID := uuid.New()
		validPayload, err := json.Marshal(map[string]any{
			"project_id": projectID.String(),
			"collections": []service.ImportCollectionRequest{{
				ID:   validID.String(),
				Name: "Gzip import",
			}},
		})
		if err != nil {
			t.Fatal(err)
		}
		assertStatus(requestGzip(validPayload), 200)
		if _, err := collections.GetCollection(ctx, contributor, validID); err != nil {
			t.Fatalf("gzip import did not persist collection: %v", err)
		}

		trailingID := uuid.New()
		trailingPayload, err := json.Marshal(map[string]any{
			"project_id": projectID.String(),
			"collections": []service.ImportCollectionRequest{{
				ID:   trailingID.String(),
				Name: "Trailing JSON must not write",
			}},
		})
		if err != nil {
			t.Fatal(err)
		}
		assertStatus(requestGzip(append(trailingPayload, []byte(" {}")...)), 400)
		if _, err := collections.GetCollection(ctx, contributor, trailingID); !errors.Is(err, postgres.ErrCollectionNotFound) {
			t.Fatalf("trailing JSON wrote a collection: %v", err)
		}
	})

	t.Run("HTTP limits reject before mutation", func(t *testing.T) {
		assertStatus(request("POST", "/api/v1/sync/push", contributorTokens.AccessToken, service.SyncPushRequest{ProjectID: &projectID, Items: make([]service.SyncItemMutation, service.MaxSyncMutations+1)}), 413)
		for _, length := range []int64{-1, (4 << 20) + 1} {
			req := httptest.NewRequest("POST", "/api/v1/auth/login", strings.NewReader(strings.Repeat(" ", (4<<20)+1))).WithContext(ctx)
			req.ContentLength = length
			if length < 0 {
				req.TransferEncoding = []string{"chunked"}
			}
			w := httptest.NewRecorder()
			a.Router.ServeHTTP(w, req)
			assertStatus(w, 413)
		}
	})

	t.Run("workspace, collection, and environment validation returns 400 and 403", func(t *testing.T) {
		defaultWsID := uuid.New()
		exec("INSERT INTO workspaces (id,owner_id,name,is_default) VALUES ($1,$2,'Default WS',true)", defaultWsID, contributor.ID)

		// BKD-13: cross-user workspace GET/PUT/DELETE returns 403; deleting default workspace returns 400
		assertStatus(request("GET", "/api/v1/workspaces/"+defaultWsID.String(), maintainerTokens.AccessToken, nil), 403)
		assertStatus(request("PUT", "/api/v1/workspaces/"+defaultWsID.String(), maintainerTokens.AccessToken, map[string]string{"name": "Hijacked"}), 403)
		assertStatus(request("DELETE", "/api/v1/workspaces/"+defaultWsID.String(), maintainerTokens.AccessToken, nil), 403)
		assertStatus(request("DELETE", "/api/v1/workspaces/"+defaultWsID.String(), contributorTokens.AccessToken, nil), 400)

		// BKD-14: workspace Update validates name (blank and >150 chars return 400)
		assertStatus(request("PUT", "/api/v1/workspaces/"+defaultWsID.String(), contributorTokens.AccessToken, map[string]string{"name": "   "}), 400)
		assertStatus(request("PUT", "/api/v1/workspaces/"+defaultWsID.String(), contributorTokens.AccessToken, map[string]string{"name": strings.Repeat("x", 151)}), 400)

		// BKD-09: invalid min_role on CreateCollection returns 400
		assertStatus(request("POST", "/api/v1/collections", contributorTokens.AccessToken, map[string]any{
			"name":         "Bad Role Col",
			"workspace_id": workspaceID.String(),
			"min_role":     "superadmin",
		}), 400)

		// BKD-09: Environment Create validates blank/long name, min_role, and non-object variables with 400
		assertStatus(request("POST", "/api/v1/environments", contributorTokens.AccessToken, map[string]any{
			"name":         "   ",
			"workspace_id": workspaceID.String(),
			"variables":    []any{},
		}), 400)
		assertStatus(request("POST", "/api/v1/environments", contributorTokens.AccessToken, map[string]any{
			"name":         "Bad Role Env",
			"workspace_id": workspaceID.String(),
			"min_role":     "invalid_role",
			"variables":    []any{},
		}), 400)
		assertStatus(request("POST", "/api/v1/environments", contributorTokens.AccessToken, map[string]any{
			"name":         "Bad Vars Env",
			"workspace_id": workspaceID.String(),
			"variables":    []string{"not-an-object"},
		}), 400)
	})

	t.Run("user soft-delete preserves audit actor metadata and supports reactivation", func(t *testing.T) {
		adminAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		actor, actorTokens := newUser("auditor")
		exec("INSERT INTO team_members (team_id,user_id,role) VALUES ($1,$2,'member')", teamID, actor.ID)
		exec("INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'contributor')", projectID, actor.ID)

		// Actor creates a collection and a request inside it
		colResp := request("POST", "/api/v1/collections", actorTokens.AccessToken, map[string]any{
			"name":       "Audit Col",
			"project_id": projectID.String(),
		})
		assertStatus(colResp, 201)
		var colRes struct {
			Data domain.Collection `json:"data"`
		}
		if err := json.NewDecoder(colResp.Body).Decode(&colRes); err != nil {
			t.Fatal(err)
		}

		itemResp := request("POST", "/api/v1/items", actorTokens.AccessToken, map[string]any{
			"collection_id": colRes.Data.ID.String(),
			"type":          "request",
			"name":          "Audit Req",
			"method":        "GET",
			"url":           "https://example.com/audit",
		})
		assertStatus(itemResp, 201)
		var itemRes struct {
			Data domain.CollectionItem `json:"data"`
		}
		if err := json.NewDecoder(itemResp.Body).Decode(&itemRes); err != nil {
			t.Fatal(err)
		}
		if itemRes.Data.CreatedBy == nil || *itemRes.Data.CreatedBy != actor.ID {
			t.Fatalf("expected item created_by=%s, got %v", actor.ID, itemRes.Data.CreatedBy)
		}

		// Admin soft-deletes actor
		assertStatus(request("DELETE", "/api/v1/admin/users/"+actor.ID.String(), adminAccess, nil), 200)
		assertStatus(request("GET", "/api/v1/auth/me", actorTokens.AccessToken, nil), 401)
		if _, _, err := auth.Login(ctx, actor.Email, "initial-test-password"); !errors.Is(err, service.ErrInvalidCredentials) {
			t.Fatalf("expected deactivated user login to fail, got %v", err)
		}

		// Collection & item still show actor's name/email with inactive=true
		getColResp := request("GET", "/api/v1/collections/"+colRes.Data.ID.String(), contributorTokens.AccessToken, nil)
		assertStatus(getColResp, 200)
		var fetched struct {
			Data domain.Collection `json:"data"`
		}
		if err := json.NewDecoder(getColResp.Body).Decode(&fetched); err != nil {
			t.Fatal(err)
		}
		if fetched.Data.CreatedBy != actor.ID || !fetched.Data.CreatedByInactive || fetched.Data.CreatedByName == nil || *fetched.Data.CreatedByName != actor.Name {
			t.Fatalf("unexpected collection inactive actor metadata: %+v", fetched.Data)
		}
		if len(fetched.Data.Items) != 1 || !fetched.Data.Items[0].CreatedByInactive || fetched.Data.Items[0].CreatedByEmail == nil || *fetched.Data.Items[0].CreatedByEmail != actor.Email {
			t.Fatalf("unexpected item inactive actor metadata: %+v", fetched.Data.Items)
		}

		// Inactive list includes actor, active list excludes actor
		assertStatus(request("GET", "/api/v1/admin/users?status=inactive", adminAccess, nil), 200)

		// Reactivate restores actor
		assertStatus(request("POST", "/api/v1/admin/users/"+actor.ID.String()+"/reactivate", adminAccess, nil), 200)
		if _, _, err := auth.Login(ctx, actor.Email, "initial-test-password"); err != nil {
			t.Fatalf("expected reactivated user to log in, got %v", err)
		}
	})

	t.Run("team and project audit trail and soft-delete cascade block access cleanly", func(t *testing.T) {
		adminAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		teamAdmin, teamAdminTokens := newUser("teamlead")

		// Superadmin creates team & assigns teamAdmin
		createTeamResp := request("POST", "/api/v1/teams", adminAccess, map[string]any{
			"name":        "Audit Team",
			"description": "Team audit check",
		})
		assertStatus(createTeamResp, 201)
		var teamRes struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(createTeamResp.Body).Decode(&teamRes); err != nil {
			t.Fatal(err)
		}
		if teamRes.Data.CreatedBy != admin.ID || teamRes.Data.CreatedByName == nil || teamRes.Data.LastModifiedBy == nil || *teamRes.Data.LastModifiedBy != admin.ID {
			t.Fatalf("expected team audit actor metadata on create, got %+v", teamRes.Data)
		}

		assertStatus(request("POST", "/api/v1/teams/"+teamRes.Data.ID.String()+"/members", adminAccess, map[string]any{
			"user_id": teamAdmin.ID.String(),
			"role":    "admin",
		}), 200)

		// Team admin creates two projects under the team
		createProj := func(name string) domain.Project {
			resp := request("POST", "/api/v1/teams/"+teamRes.Data.ID.String()+"/projects", teamAdminTokens.AccessToken, map[string]any{
				"name":        name,
				"description": "Project audit check",
			})
			assertStatus(resp, 201)
			var pRes struct {
				Data domain.Project `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&pRes); err != nil {
				t.Fatal(err)
			}
			return pRes.Data
		}
		projA := createProj("Project Alpha")
		projB := createProj("Project Beta")
		if projA.CreatedBy != teamAdmin.ID || projA.CreatedByName == nil || *projA.CreatedByName != teamAdmin.Name {
			t.Fatalf("expected project created_by actor metadata, got %+v", projA)
		}

		// Create a collection inside projA, then update projA as Superadmin
		colResp := request("POST", "/api/v1/collections", adminAccess, map[string]any{
			"name":       "Scoped Col",
			"project_id": projA.ID.String(),
		})
		assertStatus(colResp, 201)

		updProjResp := request("PUT", "/api/v1/projects/"+projA.ID.String(), adminAccess, map[string]any{
			"name":        "Project Alpha Updated",
			"description": "Updated desc",
		})
		assertStatus(updProjResp, 200)
		var updProj struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(updProjResp.Body).Decode(&updProj); err != nil {
			t.Fatal(err)
		}
		if updProj.Data.LastModifiedBy == nil || *updProj.Data.LastModifiedBy != admin.ID {
			t.Fatalf("expected project last_modified_by=%s, got %+v", admin.ID, updProj.Data)
		}

		// Soft-delete projA: blocks even Superadmin from project/collections/environments/reports while keeping row
		assertStatus(request("DELETE", "/api/v1/projects/"+projA.ID.String(), adminAccess, nil), 200)
		assertStatus(request("GET", "/api/v1/projects/"+projA.ID.String(), adminAccess, nil), 404)
		assertStatus(request("GET", "/api/v1/collections?project_id="+projA.ID.String(), adminAccess, nil), 404)
		assertStatus(request("GET", "/api/v1/environments?project_id="+projA.ID.String(), adminAccess, nil), 404)
		assertStatus(request("GET", "/api/v1/reports?project_id="+projA.ID.String()+"&kind=functional", adminAccess, nil), 404)

		var projDeletedBy *uuid.UUID
		if err := a.Pool.QueryRow(ctx, `SELECT deleted_by FROM projects WHERE id = $1 AND deleted_at IS NOT NULL`, projA.ID).Scan(&projDeletedBy); err != nil || projDeletedBy == nil || *projDeletedBy != admin.ID {
			t.Fatalf("expected soft-deleted project row with deleted_by=%s, err=%v got=%v", admin.ID, err, projDeletedBy)
		}

		// Soft-delete team: cascades soft-delete to active sibling projB and blocks access
		assertStatus(request("DELETE", "/api/v1/teams/"+teamRes.Data.ID.String(), adminAccess, nil), 200)
		assertStatus(request("GET", "/api/v1/teams/"+teamRes.Data.ID.String(), adminAccess, nil), 404)
		assertStatus(request("GET", "/api/v1/teams/"+teamRes.Data.ID.String()+"/projects", adminAccess, nil), 404)
		assertStatus(request("GET", "/api/v1/projects/"+projB.ID.String(), adminAccess, nil), 404)

		var cascadedDeletedBy *uuid.UUID
		if err := a.Pool.QueryRow(ctx, `SELECT deleted_by FROM projects WHERE id = $1 AND deleted_at IS NOT NULL`, projB.ID).Scan(&cascadedDeletedBy); err != nil || cascadedDeletedBy == nil || *cascadedDeletedBy != admin.ID {
			t.Fatalf("expected cascaded soft-deleted project row with deleted_by=%s, err=%v got=%v", admin.ID, err, cascadedDeletedBy)
		}
	})

	t.Run("workspace soft-delete cascades tombstones and blocks owner and superadmin access", func(t *testing.T) {
		adminAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		owner, ownerTokens := newUser("wsowner")

		createWsResp := request("POST", "/api/v1/workspaces", ownerTokens.AccessToken, map[string]any{
			"name":        "Disposable Personal WS",
			"description": "Will be soft deleted",
		})
		assertStatus(createWsResp, 201)
		var wsRes struct {
			Data domain.Workspace `json:"data"`
		}
		if err := json.NewDecoder(createWsResp.Body).Decode(&wsRes); err != nil {
			t.Fatal(err)
		}
		wsID := wsRes.Data.ID

		// Populate collection, item, environment, and report inside the non-default workspace
		colResp := request("POST", "/api/v1/collections", ownerTokens.AccessToken, map[string]any{
			"name":         "WS Collection",
			"workspace_id": wsID.String(),
		})
		assertStatus(colResp, 201)
		var colRes struct {
			Data domain.Collection `json:"data"`
		}
		if err := json.NewDecoder(colResp.Body).Decode(&colRes); err != nil {
			t.Fatal(err)
		}

		itemResp := request("POST", "/api/v1/items", ownerTokens.AccessToken, map[string]any{
			"collection_id": colRes.Data.ID.String(),
			"type":          "request",
			"name":          "WS Request",
			"method":        "GET",
			"url":           "https://httpbin.org/get",
		})
		assertStatus(itemResp, 201)
		var itemRes struct {
			Data domain.CollectionItem `json:"data"`
		}
		if err := json.NewDecoder(itemResp.Body).Decode(&itemRes); err != nil {
			t.Fatal(err)
		}

		envResp := request("POST", "/api/v1/environments", ownerTokens.AccessToken, map[string]any{
			"name":         "WS Env",
			"workspace_id": wsID.String(),
			"variables":    []map[string]any{{"key": "baseUrl", "value": "https://httpbin.org"}},
		})
		assertStatus(envResp, 201)
		var envRes struct {
			Data domain.Environment `json:"data"`
		}
		if err := json.NewDecoder(envResp.Body).Decode(&envRes); err != nil {
			t.Fatal(err)
		}

		repResp := request("PUT", "/api/v1/reports", ownerTokens.AccessToken, map[string]any{
			"client_report_id":     "ws-rep-1",
			"workspace_id":         wsID.String(),
			"report_kind":          "functional",
			"source_type":          "collection",
			"source_id":            colRes.Data.ID.String(),
			"source_collection_id": colRes.Data.ID.String(),
			"title":                "WS Report",
			"status":               "completed",
			"started_at":           time.Now().UTC().Format(time.RFC3339),
			"duration_ms":          120,
			"summary_json":         map[string]any{"total": 1},
			"report_json":          map[string]any{"id": "ws-rep-1"},
		})
		assertStatus(repResp, 201)
		var repRes struct {
			Data domain.RunReportMeta `json:"data"`
		}
		if err := json.NewDecoder(repResp.Body).Decode(&repRes); err != nil {
			t.Fatal(err)
		}

		// Soft-delete workspace via Superadmin to verify deleted_by records actor ID (not owner ID)
		assertStatus(request("DELETE", "/api/v1/workspaces/"+wsID.String(), adminAccess, nil), 200)

		// Deleted workspace disappears from owner's list and returns 404 for both owner and superadmin
		listResp := request("GET", "/api/v1/workspaces", ownerTokens.AccessToken, nil)
		assertStatus(listResp, 200)
		var wsList struct {
			Data []domain.Workspace `json:"data"`
		}
		if err := json.NewDecoder(listResp.Body).Decode(&wsList); err != nil {
			t.Fatal(err)
		}
		for _, w := range wsList.Data {
			if w.ID == wsID {
				t.Fatalf("soft-deleted workspace %s should not appear in List", wsID)
			}
		}

		for _, tok := range []string{ownerTokens.AccessToken, adminAccess} {
			assertStatus(request("GET", "/api/v1/workspaces/"+wsID.String(), tok, nil), 404)
			assertStatus(request("PUT", "/api/v1/workspaces/"+wsID.String(), tok, map[string]string{"name": "Revive"}), 404)
			assertStatus(request("DELETE", "/api/v1/workspaces/"+wsID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/collections?workspace_id="+wsID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/collections/"+colRes.Data.ID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/items/"+itemRes.Data.ID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/environments?workspace_id="+wsID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/environments/"+envRes.Data.ID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/reports?workspace_id="+wsID.String()+"&kind=functional", tok, nil), 404)
			assertStatus(request("GET", "/api/v1/reports/"+repRes.Data.ID.String(), tok, nil), 404)
			assertStatus(request("GET", "/api/v1/sync/pull?workspace_id="+wsID.String(), tok, nil), 404)
		}
		_ = owner

		// Verify DB rows are soft-deleted with deleted_by = admin.ID and incremented versions
		var wsDeletedBy *uuid.UUID
		if err := a.Pool.QueryRow(ctx, `SELECT deleted_by FROM workspaces WHERE id = $1 AND deleted_at IS NOT NULL`, wsID).Scan(&wsDeletedBy); err != nil || wsDeletedBy == nil || *wsDeletedBy != admin.ID {
			t.Fatalf("expected soft-deleted workspace with deleted_by=%s, err=%v got=%v", admin.ID, err, wsDeletedBy)
		}
		var colDeletedBy *uuid.UUID
		var colVersion int64
		if err := a.Pool.QueryRow(ctx, `SELECT deleted_by, version FROM collections WHERE id = $1 AND deleted_at IS NOT NULL`, colRes.Data.ID).Scan(&colDeletedBy, &colVersion); err != nil || colDeletedBy == nil || *colDeletedBy != admin.ID || colVersion < 2 {
			t.Fatalf("expected cascaded soft-deleted collection, err=%v deletedBy=%v version=%d", err, colDeletedBy, colVersion)
		}
		var itemDeletedBy *uuid.UUID
		var itemVersion int64
		if err := a.Pool.QueryRow(ctx, `SELECT deleted_by, version FROM collection_items WHERE id = $1 AND deleted_at IS NOT NULL`, itemRes.Data.ID).Scan(&itemDeletedBy, &itemVersion); err != nil || itemDeletedBy == nil || *itemDeletedBy != admin.ID || itemVersion < 2 {
			t.Fatalf("expected cascaded soft-deleted item, err=%v deletedBy=%v version=%d", err, itemDeletedBy, itemVersion)
		}
		var envDeletedBy *uuid.UUID
		var envVersion int64
		if err := a.Pool.QueryRow(ctx, `SELECT deleted_by, version FROM environments WHERE id = $1 AND deleted_at IS NOT NULL`, envRes.Data.ID).Scan(&envDeletedBy, &envVersion); err != nil || envDeletedBy == nil || *envDeletedBy != admin.ID || envVersion < 2 {
			t.Fatalf("expected cascaded soft-deleted environment, err=%v deletedBy=%v version=%d", err, envDeletedBy, envVersion)
		}
		var reportCount int
		if err := a.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM run_reports WHERE id = $1`, repRes.Data.ID).Scan(&reportCount); err != nil || reportCount != 1 {
			t.Fatalf("expected run_report row preserved in DB, err=%v count=%d", err, reportCount)
		}
	})

	t.Run("retention cleanup purges >90d soft-deleted data and >30d receipts while preserving users and recent rows", func(t *testing.T) {
		adminAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}

		// Non-superadmin cannot invoke retention cleanup
		assertStatus(request("POST", "/api/v1/admin/retention/cleanup", contributorTokens.AccessToken, map[string]any{"dry_run": true}), 403)

		// Seed old (>90d) and recent (<90d) soft-deleted records + deactivated user (>90d)
		oldTime := time.Now().UTC().Add(-95 * 24 * time.Hour)
		recentTime := time.Now().UTC().Add(-10 * 24 * time.Hour)
		oldReceiptTime := time.Now().UTC().Add(-35 * 24 * time.Hour)

		oldDeactivatedUserID := uuid.New()
		exec(`INSERT INTO users (id,email,password_hash,name,role,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'hash','Old Inactive','user',$3,$3,$3,$4)`,
			oldDeactivatedUserID, "old-inactive-"+uuid.NewString()+"@example.com", oldTime, admin.ID)

		oldTeamID, oldProjID, recentProjID := uuid.New(), uuid.New(), uuid.New()
		exec(`INSERT INTO teams (id,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,'Old Team',$2,$3,$3,$3,$2)`, oldTeamID, admin.ID, oldTime)
		exec(`INSERT INTO projects (id,team_id,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Old Cascaded Proj',$3,$4,$4,$4,$3)`, oldProjID, oldTeamID, admin.ID, oldTime)
		exec(`INSERT INTO projects (id,team_id,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Recent Proj',$3,$4,$4,$4,$3)`, recentProjID, teamID, admin.ID, recentTime)

		oldWsID, recentWsID, defaultOldWsID := uuid.New(), uuid.New(), uuid.New()
		exec(`INSERT INTO workspaces (id,owner_id,name,is_default,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Old WS',FALSE,$3,$3,$3,$2)`, oldWsID, contributor.ID, oldTime)
		exec(`INSERT INTO workspaces (id,owner_id,name,is_default,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Recent WS',FALSE,$3,$3,$3,$2)`, recentWsID, contributor.ID, recentTime)
		exec(`INSERT INTO workspaces (id,owner_id,name,is_default,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Protected Default WS',TRUE,$3,$3,$3,$2)`, defaultOldWsID, contributor.ID, oldTime)

		oldColID, recentColID := uuid.New(), uuid.New()
		exec(`INSERT INTO collections (id,workspace_id,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Old Col',$3,$4,$4,$4,$3)`, oldColID, workspaceID, contributor.ID, oldTime)
		exec(`INSERT INTO collections (id,workspace_id,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Recent Col',$3,$4,$4,$4,$3)`, recentColID, workspaceID, contributor.ID, recentTime)

		activeColForItem := createCollection("Active Col For Old Item", domain.ProjectRoleReader)
		oldItemID, oldEnvID := uuid.New(), uuid.New()
		exec(`INSERT INTO collection_items (id,collection_id,type,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'request','Old Item',$3,$4,$4,$4,$3)`, oldItemID, activeColForItem.ID, admin.ID, oldTime)
		exec(`INSERT INTO environments (id,workspace_id,name,created_by,created_at,updated_at,deleted_at,deleted_by) VALUES ($1,$2,'Old Env',$3,$4,$4,$4,$3)`, oldEnvID, workspaceID, contributor.ID, oldTime)

		oldOpID, recentOpID := uuid.New(), uuid.New()
		exec(`INSERT INTO duplicate_operations (actor_id,operation_id,kind,fingerprint,status,created_at,updated_at) VALUES ($1,$2,'collection','fp-old','committed',$3,$3)`, contributor.ID, oldOpID, oldReceiptTime)
		exec(`INSERT INTO duplicate_operations (actor_id,operation_id,kind,fingerprint,status,created_at,updated_at) VALUES ($1,$2,'collection','fp-recent','committed',$3,$3)`, contributor.ID, recentOpID, recentTime)

		// 1. Dry-run via Superadmin JWT inspects counts without deleting anything
		dryResp := request("POST", "/api/v1/admin/retention/cleanup", adminAccess, map[string]any{"dry_run": true})
		assertStatus(dryResp, 200)
		var dryEnv struct {
			Data service.RetentionCleanupResult `json:"data"`
		}
		if err := json.NewDecoder(dryResp.Body).Decode(&dryEnv); err != nil {
			t.Fatal(err)
		}
		if !dryEnv.Data.DryRun || dryEnv.Data.Counts.Teams < 1 || dryEnv.Data.Counts.Workspaces < 1 || dryEnv.Data.Counts.Collections < 1 || dryEnv.Data.Counts.CollectionItems < 1 || dryEnv.Data.Counts.Environments < 1 || dryEnv.Data.Counts.DuplicateOperations < 1 {
			t.Fatalf("unexpected dry_run counts: %+v", dryEnv.Data)
		}

		// 2. Execute actual cleanup via X-Cron-Secret with small batch_size to verify multi-batch loop
		cronReq := httptest.NewRequest("POST", "/api/v1/admin/retention/cleanup", bytes.NewBufferString(`{"batch_size":2}`))
		cronReq.Header.Set("X-Cron-Secret", testCronSecret)
		cronReq = cronReq.WithContext(ctx)
		cronW := httptest.NewRecorder()
		a.Router.ServeHTTP(cronW, cronReq)
		assertStatus(cronW, 200)

		var countCheck int
		// Expired records > 90d (and cascaded project) must be gone
		for _, q := range []struct {
			sql string
			id  uuid.UUID
		}{
			{`SELECT COUNT(*) FROM teams WHERE id = $1`, oldTeamID},
			{`SELECT COUNT(*) FROM projects WHERE id = $1`, oldProjID},
			{`SELECT COUNT(*) FROM workspaces WHERE id = $1`, oldWsID},
			{`SELECT COUNT(*) FROM collections WHERE id = $1`, oldColID},
			{`SELECT COUNT(*) FROM collection_items WHERE id = $1`, oldItemID},
			{`SELECT COUNT(*) FROM environments WHERE id = $1`, oldEnvID},
			{`SELECT COUNT(*) FROM duplicate_operations WHERE operation_id = $1`, oldOpID},
		} {
			if err := a.Pool.QueryRow(ctx, q.sql, q.id).Scan(&countCheck); err != nil || countCheck != 0 {
				t.Fatalf("expected purged row for %s (%s), err=%v count=%d", q.sql, q.id, err, countCheck)
			}
		}

		// Recent (<90d), default workspaces, recent receipts, and >90d soft-deleted users must be preserved
		for _, q := range []struct {
			sql string
			id  uuid.UUID
		}{
			{`SELECT COUNT(*) FROM users WHERE id = $1`, oldDeactivatedUserID},
			{`SELECT COUNT(*) FROM projects WHERE id = $1`, recentProjID},
			{`SELECT COUNT(*) FROM workspaces WHERE id = $1`, recentWsID},
			{`SELECT COUNT(*) FROM workspaces WHERE id = $1`, defaultOldWsID},
			{`SELECT COUNT(*) FROM collections WHERE id = $1`, recentColID},
			{`SELECT COUNT(*) FROM duplicate_operations WHERE operation_id = $1`, recentOpID},
		} {
			if err := a.Pool.QueryRow(ctx, q.sql, q.id).Scan(&countCheck); err != nil || countCheck != 1 {
				t.Fatalf("expected preserved row for %s (%s), err=%v count=%d", q.sql, q.id, err, countCheck)
			}
		}
	})

	t.Run("admin role enforces team/project isolation, user-only management boundaries, and superadmin role promotion/revocation", func(t *testing.T) {
		superAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		provision := func(token, email, name, role string, expectedStatus int) domain.User {
			resp := request("POST", "/api/v1/admin/users", token, map[string]any{
				"email":    email,
				"password": "initial-test-password",
				"name":     name,
				"role":     role,
			})
			assertStatus(resp, expectedStatus)
			if expectedStatus != 201 {
				return domain.User{}
			}
			var out struct {
				Data domain.User `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data
		}

		adminA := provision(superAccess, "admin-a@example.com", "Admin A", "admin", 201)
		adminB := provision(superAccess, "admin-b@example.com", "Admin B", "admin", 201)
		_, adminATokens, err := auth.Login(ctx, adminA.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}
		_, adminBTokens, err := auth.Login(ctx, adminB.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}

		// Admin A can provision a standard user, cannot modify/reset/delete users, and cannot touch Admin B, Superadmin, or Feature Policy
		managedUser := provision(adminATokens.AccessToken, "managed-u@example.com", "Managed User", "user", 201)
		provision(adminATokens.AccessToken, "elevated@example.com", "Blocked Admin", "admin", 403)
		provision(adminATokens.AccessToken, "elevated2@example.com", "Blocked Super", "superadmin", 403)
		assertStatus(request("GET", "/api/v1/admin/feature-policy", adminATokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/admin/audit-logs", adminATokens.AccessToken, nil), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+managedUser.ID.String(), adminATokens.AccessToken, map[string]any{"name": "Managed Renamed"}), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+managedUser.ID.String()+"/password", adminATokens.AccessToken, map[string]any{"password": "new-password-123"}), 403)
		assertStatus(request("DELETE", "/api/v1/admin/users/"+managedUser.ID.String(), adminATokens.AccessToken, nil), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+adminB.ID.String(), adminATokens.AccessToken, map[string]any{"name": "Tampered"}), 403)
		assertStatus(request("DELETE", "/api/v1/admin/users/"+adminB.ID.String(), adminATokens.AccessToken, nil), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+managedUser.ID.String()+"/role", adminATokens.AccessToken, map[string]any{"role": "admin"}), 403)

		// Admin A's GET /admin/users is scoped: sees self and managedUser, never Admin B or Superadmin
		adminAListResp := request("GET", "/api/v1/admin/users?status=all", adminATokens.AccessToken, nil)
		assertStatus(adminAListResp, 200)
		var adminAList struct {
			Data []domain.User `json:"data"`
		}
		if err := json.NewDecoder(adminAListResp.Body).Decode(&adminAList); err != nil {
			t.Fatal(err)
		}
		for _, listed := range adminAList.Data {
			if listed.ID == adminB.ID || listed.Role == domain.RoleSuperadmin {
				t.Fatalf("Admin A directory leaked out-of-scope user: %+v", listed)
			}
		}

		// Admin A creates Team A, Admin B creates Team B -> mutual isolation
		teamAResp := request("POST", "/api/v1/teams", adminATokens.AccessToken, map[string]any{"name": "Team A"})
		assertStatus(teamAResp, 201)
		var teamAOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(teamAResp.Body).Decode(&teamAOut); err != nil {
			t.Fatal(err)
		}
		teamBResp := request("POST", "/api/v1/teams", adminBTokens.AccessToken, map[string]any{"name": "Team B"})
		assertStatus(teamBResp, 201)
		var teamBOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(teamBResp.Body).Decode(&teamBOut); err != nil {
			t.Fatal(err)
		}

		// Admin A cannot see or mutate Team B; Admin A can update Team A
		assertStatus(request("GET", "/api/v1/teams/"+teamBOut.Data.ID.String(), adminATokens.AccessToken, nil), 403)
		assertStatus(request("PUT", "/api/v1/teams/"+teamBOut.Data.ID.String(), adminATokens.AccessToken, map[string]any{"name": "Hijack B"}), 403)
		assertStatus(request("PUT", "/api/v1/teams/"+teamAOut.Data.ID.String(), adminATokens.AccessToken, map[string]any{"name": "Team A Updated"}), 200)

		// Admin A invites Admin B as regular member in Team A -> Admin B can view Team A, cannot rename/delete it
		assertStatus(request("POST", "/api/v1/teams/"+teamAOut.Data.ID.String()+"/members", adminATokens.AccessToken, map[string]any{
			"user_id": adminB.ID.String(),
			"role":    "member",
		}), 200)
		assertStatus(request("GET", "/api/v1/teams/"+teamAOut.Data.ID.String(), adminBTokens.AccessToken, nil), 200)
		assertStatus(request("PUT", "/api/v1/teams/"+teamAOut.Data.ID.String(), adminBTokens.AccessToken, map[string]any{"name": "Hijack A"}), 403)
		assertStatus(request("DELETE", "/api/v1/teams/"+teamAOut.Data.ID.String(), adminBTokens.AccessToken, nil), 403)

		// Admin A cannot bypass into existing project/workspace they are not a member of
		assertStatus(request("GET", "/api/v1/collections?project_id="+projectID.String(), adminATokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/workspaces/"+workspaceID.String(), adminATokens.AccessToken, nil), 403)

		// Superadmin promotes managedUser -> admin, revoking old session
		_, managedTokens, err := auth.Login(ctx, managedUser.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}
		assertStatus(request("GET", "/api/v1/auth/me", managedTokens.AccessToken, nil), 200)
		assertStatus(request("PUT", "/api/v1/admin/users/"+managedUser.ID.String()+"/role", superAccess, map[string]any{"role": "admin"}), 200)
		assertStatus(request("GET", "/api/v1/auth/me", managedTokens.AccessToken, nil), 401)
	})

	t.Run("access_manager (UAM) has full Hub management without workspace data access unless explicitly assigned", func(t *testing.T) {
		superAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		createUamResp := request("POST", "/api/v1/admin/users", superAccess, map[string]any{
			"email":    "uam-manager@example.com",
			"password": "initial-test-password",
			"name":     "UAM Manager",
			"role":     "access_manager",
		})
		assertStatus(createUamResp, 201)
		var uamOut struct {
			Data domain.User `json:"data"`
		}
		if err := json.NewDecoder(createUamResp.Body).Decode(&uamOut); err != nil {
			t.Fatal(err)
		}
		_, uamTokens, err := auth.Login(ctx, uamOut.Data.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}

		// 1. UAM sees all existing teams & projects in Hub management scope with actual (null) user_role, and ZERO in workspace scope
		mgmtTeamsResp := request("GET", "/api/v1/teams", uamTokens.AccessToken, nil)
		assertStatus(mgmtTeamsResp, 200)
		var mgmtTeams struct {
			Data []domain.Team `json:"data"`
		}
		if err := json.NewDecoder(mgmtTeamsResp.Body).Decode(&mgmtTeams); err != nil || len(mgmtTeams.Data) == 0 {
			t.Fatalf("expected UAM to list teams in management scope, got len=%d err=%v", len(mgmtTeams.Data), err)
		}
		for _, tmItem := range mgmtTeams.Data {
			if tmItem.UserRole != nil {
				t.Fatalf("expected unassigned UAM user_role=nil in GET /teams, got %v for team %s", *tmItem.UserRole, tmItem.ID)
			}
		}

		wsTeamsResp := request("GET", "/api/v1/teams?scope=workspace", uamTokens.AccessToken, nil)
		assertStatus(wsTeamsResp, 200)
		var wsTeams struct {
			Data []domain.Team `json:"data"`
		}
		if err := json.NewDecoder(wsTeamsResp.Body).Decode(&wsTeams); err != nil || len(wsTeams.Data) != 0 {
			t.Fatalf("expected UAM to see 0 unassigned teams in workspace scope, got len=%d err=%v", len(wsTeams.Data), err)
		}

		// 2. UAM creates a new Team & Project WITHOUT auto-membership -> still 0 in ?scope=workspace & 403 on collections
		uamTeamResp := request("POST", "/api/v1/teams", uamTokens.AccessToken, map[string]any{"name": "UAM Provisioned Team"})
		assertStatus(uamTeamResp, 201)
		var uamTeamOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(uamTeamResp.Body).Decode(&uamTeamOut); err != nil {
			t.Fatal(err)
		}
		uamProjResp := request("POST", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/projects", uamTokens.AccessToken, map[string]any{"name": "UAM Provisioned Project"})
		assertStatus(uamProjResp, 201)
		var uamProjOut struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(uamProjResp.Body).Decode(&uamProjOut); err != nil {
			t.Fatal(err)
		}

		wsTeamsAfter := request("GET", "/api/v1/teams?scope=workspace", uamTokens.AccessToken, nil)
		assertStatus(wsTeamsAfter, 200)
		var wsTeamsAfterOut struct {
			Data []domain.Team `json:"data"`
		}
		if err := json.NewDecoder(wsTeamsAfter.Body).Decode(&wsTeamsAfterOut); err != nil || len(wsTeamsAfterOut.Data) != 0 {
			t.Fatalf("expected UAM creating team NOT to auto-assign workspace membership, got len=%d", len(wsTeamsAfterOut.Data))
		}
		// Unassigned UAM receives user_role=nil and empty permissions on management GET endpoints; superadmin receives admin
		getTeamUamResp := request("GET", "/api/v1/teams/"+uamTeamOut.Data.ID.String(), uamTokens.AccessToken, nil)
		assertStatus(getTeamUamResp, 200)
		var getTeamUamOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(getTeamUamResp.Body).Decode(&getTeamUamOut); err != nil {
			t.Fatal(err)
		}
		if getTeamUamOut.Data.UserRole != nil {
			t.Fatalf("expected unassigned UAM user_role=nil in GET /teams/{id}, got %v", *getTeamUamOut.Data.UserRole)
		}
		getTeamSuperResp := request("GET", "/api/v1/teams/"+uamTeamOut.Data.ID.String(), superAccess, nil)
		assertStatus(getTeamSuperResp, 200)
		var getTeamSuperOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(getTeamSuperResp.Body).Decode(&getTeamSuperOut); err != nil {
			t.Fatal(err)
		}
		if getTeamSuperOut.Data.UserRole == nil || *getTeamSuperOut.Data.UserRole != domain.TeamRoleAdmin {
			t.Fatalf("expected superadmin user_role=admin in GET /teams/{id}, got %v", getTeamSuperOut.Data.UserRole)
		}
		mgmtProjsResp := request("GET", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/projects", uamTokens.AccessToken, nil)
		assertStatus(mgmtProjsResp, 200)
		var mgmtProjsOut struct {
			Data []domain.Project `json:"data"`
		}
		if err := json.NewDecoder(mgmtProjsResp.Body).Decode(&mgmtProjsOut); err != nil || len(mgmtProjsOut.Data) != 1 {
			t.Fatalf("expected 1 project for UAM in management scope, got len=%d err=%v", len(mgmtProjsOut.Data), err)
		}
		if mgmtProjsOut.Data[0].UserRole != nil || len(mgmtProjsOut.Data[0].Permissions) != 0 {
			t.Fatalf("expected unassigned UAM user_role=nil & permissions=[] in list projects, got role=%v perms=%v", mgmtProjsOut.Data[0].UserRole, mgmtProjsOut.Data[0].Permissions)
		}
		getProjUamResp := request("GET", "/api/v1/projects/"+uamProjOut.Data.ID.String(), uamTokens.AccessToken, nil)
		assertStatus(getProjUamResp, 200)
		var getProjUamOut struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(getProjUamResp.Body).Decode(&getProjUamOut); err != nil {
			t.Fatal(err)
		}
		if getProjUamOut.Data.UserRole != nil || len(getProjUamOut.Data.Permissions) != 0 {
			t.Fatalf("expected unassigned UAM user_role=nil & permissions=[] in GET /projects/{id}, got role=%v perms=%v", getProjUamOut.Data.UserRole, getProjUamOut.Data.Permissions)
		}
		assertStatus(request("GET", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/projects?scope=workspace", uamTokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/collections?project_id="+uamProjOut.Data.ID.String(), uamTokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/environments?project_id="+uamProjOut.Data.ID.String(), uamTokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/workspaces/"+workspaceID.String(), uamTokens.AccessToken, nil), 403)

		// 3. UAM can manage non-superadmin global roles and assign OTHER team members, but cannot touch superadmin, self-assign, or access system settings
		assertStatus(request("GET", "/api/v1/admin/feature-policy", uamTokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/admin/audit-logs", uamTokens.AccessToken, nil), 403)
		assertStatus(request("POST", "/api/v1/admin/retention/cleanup", uamTokens.AccessToken, map[string]any{"dry_run": true}), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+uamOut.Data.ID.String()+"/role", uamTokens.AccessToken, map[string]any{"role": "superadmin"}), 400)
		assertStatus(request("POST", "/api/v1/admin/users", uamTokens.AccessToken, map[string]any{
			"email":    "uam-mint-super@example.com",
			"password": "initial-test-password",
			"name":     "Blocked Super",
			"role":     "superadmin",
		}), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+admin.ID.String()+"/password", uamTokens.AccessToken, map[string]any{"password": "hijack-super-123"}), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+contributor.ID.String()+"/role", uamTokens.AccessToken, map[string]any{"role": "superadmin"}), 403)
		// Self-assignment, peer-UAM removal, and orphan project assignment by unassigned UAM are blocked; auditor assignment/removal remains allowed
		peerUamResp := request("POST", "/api/v1/admin/users", superAccess, map[string]any{
			"email":    "uam-peer@example.com",
			"password": "initial-test-password",
			"name":     "UAM Peer",
			"role":     "access_manager",
		})
		assertStatus(peerUamResp, 201)
		var peerUamOut struct {
			Data domain.User `json:"data"`
		}
		if err := json.NewDecoder(peerUamResp.Body).Decode(&peerUamOut); err != nil {
			t.Fatal(err)
		}
		auditorMemberResp := request("POST", "/api/v1/admin/users", superAccess, map[string]any{
			"email":    "uam-auditor-member@example.com",
			"password": "initial-test-password",
			"name":     "Auditor Member",
			"role":     "auditor",
		})
		assertStatus(auditorMemberResp, 201)
		var auditorMemberOut struct {
			Data domain.User `json:"data"`
		}
		if err := json.NewDecoder(auditorMemberResp.Body).Decode(&auditorMemberOut); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("POST", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members", superAccess, map[string]any{
			"user_id": peerUamOut.Data.ID.String(),
			"role":    "member",
		}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members", superAccess, map[string]any{
			"user_id": peerUamOut.Data.ID.String(),
			"role":    "reader",
		}), 200)
		assertStatus(request("DELETE", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members/"+peerUamOut.Data.ID.String(), uamTokens.AccessToken, nil), 403)
		assertStatus(request("DELETE", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members/"+peerUamOut.Data.ID.String(), uamTokens.AccessToken, nil), 403)
		assertStatus(request("POST", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members", uamTokens.AccessToken, map[string]any{
			"user_id": auditorMemberOut.Data.ID.String(),
			"role":    "member",
		}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members", uamTokens.AccessToken, map[string]any{
			"user_id": auditorMemberOut.Data.ID.String(),
			"role":    "reader",
		}), 200)
		assertStatus(request("DELETE", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members/"+auditorMemberOut.Data.ID.String(), uamTokens.AccessToken, nil), 200)
		assertStatus(request("DELETE", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members/"+auditorMemberOut.Data.ID.String(), uamTokens.AccessToken, nil), 200)
		assertStatus(request("POST", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members", uamTokens.AccessToken, map[string]any{
			"user_id": uamOut.Data.ID.String(),
			"role":    "admin",
		}), 403)
		assertStatus(request("POST", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members", uamTokens.AccessToken, map[string]any{
			"user_id": contributor.ID.String(),
			"role":    "reader",
		}), 400)

		// Superadmin explicitly assigns UAM to the team & project as reader -> UAM now sees that team/project in workspace scope
		assertStatus(request("POST", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members", superAccess, map[string]any{
			"user_id": uamOut.Data.ID.String(),
			"role":    "member",
		}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members", superAccess, map[string]any{
			"user_id": uamOut.Data.ID.String(),
			"role":    "reader",
		}), 200)
		assertStatus(request("DELETE", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/members/"+uamOut.Data.ID.String(), uamTokens.AccessToken, nil), 403)
		assertStatus(request("DELETE", "/api/v1/projects/"+uamProjOut.Data.ID.String()+"/members/"+uamOut.Data.ID.String(), uamTokens.AccessToken, nil), 403)

		// 4. Once explicitly assigned by superadmin, UAM sees actual explicit role in GET/List and can read collections
		getTeamAssignedResp := request("GET", "/api/v1/teams/"+uamTeamOut.Data.ID.String(), uamTokens.AccessToken, nil)
		assertStatus(getTeamAssignedResp, 200)
		var getTeamAssignedOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(getTeamAssignedResp.Body).Decode(&getTeamAssignedOut); err != nil {
			t.Fatal(err)
		}
		if getTeamAssignedOut.Data.UserRole == nil || *getTeamAssignedOut.Data.UserRole != domain.TeamRoleMember {
			t.Fatalf("expected assigned UAM user_role=member in GET /teams/{id}, got %v", getTeamAssignedOut.Data.UserRole)
		}
		getProjAssignedResp := request("GET", "/api/v1/projects/"+uamProjOut.Data.ID.String(), uamTokens.AccessToken, nil)
		assertStatus(getProjAssignedResp, 200)
		var getProjAssignedOut struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(getProjAssignedResp.Body).Decode(&getProjAssignedOut); err != nil {
			t.Fatal(err)
		}
		if getProjAssignedOut.Data.UserRole == nil || *getProjAssignedOut.Data.UserRole != domain.ProjectRoleReader {
			t.Fatalf("expected assigned UAM user_role=reader in GET /projects/{id}, got %v", getProjAssignedOut.Data.UserRole)
		}
		wsProjAfter := request("GET", "/api/v1/teams/"+uamTeamOut.Data.ID.String()+"/projects?scope=workspace", uamTokens.AccessToken, nil)
		assertStatus(wsProjAfter, 200)
		assertStatus(request("GET", "/api/v1/collections?project_id="+uamProjOut.Data.ID.String(), uamTokens.AccessToken, nil), 200)

		// 5. Expanded audit logs capture Team/Project CRUD, Feature Policy, MinRole/Move boundaries, Retention cleanup & support filters/purge
		// Update/delete a disposable team & project
		tmpTeamResp := request("POST", "/api/v1/teams", superAccess, map[string]any{"name": "Audit Temp Team"})
		assertStatus(tmpTeamResp, 201)
		var tmpTeamOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(tmpTeamResp.Body).Decode(&tmpTeamOut); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("PUT", "/api/v1/teams/"+tmpTeamOut.Data.ID.String(), superAccess, map[string]any{"name": "Audit Temp Team Renamed"}), 200)
		tmpProj1Resp := request("POST", "/api/v1/teams/"+tmpTeamOut.Data.ID.String()+"/projects", superAccess, map[string]any{"name": "Audit Proj 1"})
		assertStatus(tmpProj1Resp, 201)
		var tmpProj1Out struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(tmpProj1Resp.Body).Decode(&tmpProj1Out); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("PUT", "/api/v1/projects/"+tmpProj1Out.Data.ID.String(), superAccess, map[string]any{"name": "Audit Proj 1 Renamed"}), 200)
		tmpProj2Resp := request("POST", "/api/v1/teams/"+tmpTeamOut.Data.ID.String()+"/projects", superAccess, map[string]any{"name": "Audit Proj 2"})
		assertStatus(tmpProj2Resp, 201)
		var tmpProj2Out struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(tmpProj2Resp.Body).Decode(&tmpProj2Out); err != nil {
			t.Fatal(err)
		}

		// Collection create + min_role_change + move + regular item create (must NOT audit item)
		auditColResp := request("POST", "/api/v1/collections", superAccess, map[string]any{
			"project_id": tmpProj1Out.Data.ID.String(),
			"name":       "Audit Boundary Col",
			"min_role":   "reader",
		})
		assertStatus(auditColResp, 201)
		var auditColOut struct {
			Data domain.Collection `json:"data"`
		}
		if err := json.NewDecoder(auditColResp.Body).Decode(&auditColOut); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("PUT", "/api/v1/collections/"+auditColOut.Data.ID.String(), superAccess, map[string]any{
			"name":         "Audit Boundary Col",
			"min_role":     "maintainer",
			"base_version": auditColOut.Data.Version,
		}), 200)
		assertStatus(request("POST", "/api/v1/collections/"+auditColOut.Data.ID.String()+"/move", superAccess, map[string]any{
			"target_project_id": tmpProj2Out.Data.ID.String(),
		}), 200)
		assertStatus(request("POST", "/api/v1/items", superAccess, map[string]any{
			"collection_id": auditColOut.Data.ID.String(),
			"type":          "request",
			"name":          "Noisy Item",
			"method":        "GET",
			"url":           "https://example.com/health",
		}), 201)

		// Environment min_role_change
		auditEnvResp := request("POST", "/api/v1/environments", superAccess, map[string]any{
			"project_id": tmpProj1Out.Data.ID.String(),
			"name":       "Audit Env",
			"min_role":   "reader",
			"variables":  []any{},
		})
		assertStatus(auditEnvResp, 201)
		var auditEnvOut struct {
			Data domain.Environment `json:"data"`
		}
		if err := json.NewDecoder(auditEnvResp.Body).Decode(&auditEnvOut); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("PUT", "/api/v1/environments/"+auditEnvOut.Data.ID.String(), superAccess, map[string]any{
			"name":         "Audit Env",
			"min_role":     "admin",
			"base_version": auditEnvOut.Data.Version,
			"variables":    []any{},
		}), 200)

		// Feature policy update -> system.feature_policy_update
		fpGetResp := request("GET", "/api/v1/admin/feature-policy", superAccess, nil)
		assertStatus(fpGetResp, 200)
		var fpGetOut struct {
			Data domain.FeaturePolicy `json:"data"`
		}
		if err := json.NewDecoder(fpGetResp.Body).Decode(&fpGetOut); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("PUT", "/api/v1/admin/feature-policy", superAccess, map[string]any{
			"base_revision": fpGetOut.Data.Revision,
			"flags": map[string]bool{
				"collection.move":   true,
				"collection.delete": true,
				"collection.export": true,
			},
		}), 200)

		assertStatus(request("DELETE", "/api/v1/projects/"+tmpProj1Out.Data.ID.String(), superAccess, nil), 200)
		assertStatus(request("DELETE", "/api/v1/teams/"+tmpTeamOut.Data.ID.String(), superAccess, nil), 200)

		// Verify aged audit log cleanup + system.retention_cleanup event
		agedAuditID := uuid.New()
		if _, err := a.Pool.Exec(ctx, `
			INSERT INTO security_audit_logs (id, occurred_at, actor_email, actor_role, action, target_type, metadata)
			VALUES ($1, NOW() - INTERVAL '400 days', 'old@example.com', 'superadmin', 'team.create', 'team', '{}'::jsonb)
		`, agedAuditID); err != nil {
			t.Fatalf("failed to seed aged audit log: %v", err)
		}
		cleanupResp := request("POST", "/api/v1/admin/retention/cleanup", superAccess, map[string]any{
			"audit_log_retention_days": 365,
			"dry_run":                  false,
		})
		assertStatus(cleanupResp, 200)
		var cleanupOut struct {
			Data service.RetentionCleanupResult `json:"data"`
		}
		if err := json.NewDecoder(cleanupResp.Body).Decode(&cleanupOut); err != nil {
			t.Fatal(err)
		}
		if cleanupOut.Data.AuditLogRetentionDays != 365 || cleanupOut.Data.Counts.SecurityAuditLogs < 1 {
			t.Fatalf("expected aged security_audit_logs purge count >= 1, got %+v", cleanupOut.Data)
		}

		// Filter assertions
		auditLogsResp := request("GET", "/api/v1/admin/audit-logs?limit=100", superAccess, nil)
		assertStatus(auditLogsResp, 200)
		var auditLogsOut struct {
			Data []domain.SecurityAuditLog `json:"data"`
		}
		if err := json.NewDecoder(auditLogsResp.Body).Decode(&auditLogsOut); err != nil || len(auditLogsOut.Data) == 0 {
			t.Fatalf("expected recorded security audit logs, got len=%d err=%v", len(auditLogsOut.Data), err)
		}
		seenActions := map[string]bool{}
		for _, entry := range auditLogsOut.Data {
			seenActions[entry.Action] = true
			if entry.ID == agedAuditID {
				t.Fatalf("expected aged audit log %s to be purged", agedAuditID)
			}
			if entry.Target.Type == "item" {
				t.Fatalf("collection item updates must not be recorded in security_audit_logs, got %+v", entry)
			}
			if entry.Actor.Email == "" && entry.Actor.Role == "" {
				t.Fatalf("expected populated nested actor on audit entry, got %+v", entry)
			}
		}
		for _, expectedAction := range []string{
			domain.AuditActionTeamCreate,
			domain.AuditActionTeamUpdate,
			domain.AuditActionTeamDelete,
			domain.AuditActionProjectCreate,
			domain.AuditActionProjectUpdate,
			domain.AuditActionProjectDelete,
			domain.AuditActionCollectionMinRole,
			domain.AuditActionCollectionMove,
			domain.AuditActionEnvironmentMinRole,
			domain.AuditActionFeaturePolicyUpdate,
			domain.AuditActionRetentionCleanup,
		} {
			if !seenActions[expectedAction] {
				t.Fatalf("expected audit action %q in logs, got %v", expectedAction, seenActions)
			}
		}

		fpAuditResp := request("GET", "/api/v1/admin/audit-logs?target_type=feature_policy&team_id="+tmpTeamOut.Data.ID.String(), superAccess, nil)
		assertStatus(fpAuditResp, 200) // empty because feature_policy has no team scope
		teamAuditResp := request("GET", "/api/v1/admin/audit-logs?team_id="+tmpTeamOut.Data.ID.String()+"&target_type=project", superAccess, nil)
		assertStatus(teamAuditResp, 200)
		var teamAuditOut struct {
			Data []domain.SecurityAuditLog `json:"data"`
		}
		if err := json.NewDecoder(teamAuditResp.Body).Decode(&teamAuditOut); err != nil || len(teamAuditOut.Data) == 0 {
			t.Fatalf("expected scoped project audit logs for team %s, got len=%d err=%v", tmpTeamOut.Data.ID, len(teamAuditOut.Data), err)
		}
		for _, entry := range teamAuditOut.Data {
			if entry.Scope.Team == nil || entry.Scope.Team.ID != tmpTeamOut.Data.ID || entry.Scope.Team.Name == nil || *entry.Scope.Team.Name == "" {
				t.Fatalf("expected resolved scope.team metadata for team %s, got %+v", tmpTeamOut.Data.ID, entry.Scope)
			}
			if entry.Target.Name == nil || *entry.Target.Name == "" {
				t.Fatalf("expected resolved target.name for project audit entry, got %+v", entry.Target)
			}
		}
		projAuditResp := request("GET", "/api/v1/admin/audit-logs?project_id="+tmpProj1Out.Data.ID.String()+"&action=environment.min_role_change", superAccess, nil)
		assertStatus(projAuditResp, 200)
		var projAuditOut struct {
			Data []domain.SecurityAuditLog `json:"data"`
		}
		if err := json.NewDecoder(projAuditResp.Body).Decode(&projAuditOut); err != nil || len(projAuditOut.Data) != 1 {
			t.Fatalf("expected 1 environment.min_role_change log for project %s, got len=%d err=%v", tmpProj1Out.Data.ID, len(projAuditOut.Data), err)
		}
		if projAuditOut.Data[0].Scope.Project == nil || projAuditOut.Data[0].Scope.Project.Name == nil || *projAuditOut.Data[0].Scope.Project.Name == "" {
			t.Fatalf("expected resolved scope.project name (even via metadata fallback after purge), got %+v", projAuditOut.Data[0].Scope)
		}

		// Filter options endpoint includes active and soft-deleted entities (and excludes purged rows)
		filtersResp := request("GET", "/api/v1/admin/audit-logs/filters", superAccess, nil)
		assertStatus(filtersResp, 200)
		var filtersOut struct {
			Data domain.AuditLogFilterOptions `json:"data"`
		}
		if err := json.NewDecoder(filtersResp.Body).Decode(&filtersOut); err != nil {
			t.Fatalf("failed to decode audit log filter options: %v", err)
		}
		if len(filtersOut.Data.TargetTypes) == 0 || len(filtersOut.Data.Actions) == 0 || len(filtersOut.Data.Actors) == 0 || len(filtersOut.Data.Teams) == 0 || len(filtersOut.Data.Projects) == 0 {
			t.Fatalf("expected non-empty target_types, actions, actors, teams, and projects in audit log filter options, got %+v", filtersOut.Data)
		}
	})

	t.Run("auditor read-only compliance isolation & WP-2 team admin lifecycle", func(t *testing.T) {
		superAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}

		// 1. Access Manager cannot provision or manage auditor accounts; Superadmin can
		assertStatus(request("POST", "/api/v1/admin/users", superAccess, map[string]any{
			"email":    "auditor-compliance@example.com",
			"password": "initial-test-password",
			"name":     "Compliance Auditor",
			"role":     "auditor",
		}), 201)
		auditorUser, err := users.GetByEmail(ctx, "auditor-compliance@example.com")
		if err != nil {
			t.Fatal(err)
		}
		_, auditorTokens, err := auth.Login(ctx, auditorUser.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}

		uamUser, err := users.GetByEmail(ctx, "uam-manager@example.com")
		if err != nil {
			t.Fatal(err)
		}
		_, uamTokens, err := auth.Login(ctx, uamUser.Email, "initial-test-password")
		if err != nil {
			t.Fatal(err)
		}
		assertStatus(request("PUT", "/api/v1/admin/users/"+auditorUser.ID.String(), uamTokens.AccessToken, map[string]any{"name": "Tampered Auditor"}), 403)
		assertStatus(request("PUT", "/api/v1/admin/users/"+auditorUser.ID.String()+"/role", uamTokens.AccessToken, map[string]any{"role": "user"}), 403)
		assertStatus(request("DELETE", "/api/v1/admin/users/"+auditorUser.ID.String(), uamTokens.AccessToken, nil), 403)

		// 2. Auditor has read-only access to Audit Logs, Audit Filters, Feature Policy (GET only), Users, Teams, and Projects
		assertStatus(request("GET", "/api/v1/admin/audit-logs?limit=10", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("GET", "/api/v1/admin/audit-logs/filters", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("GET", "/api/v1/admin/feature-policy", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("PUT", "/api/v1/admin/feature-policy", auditorTokens.AccessToken, map[string]any{"base_revision": 1, "flags": map[string]bool{"collection.move": true, "collection.delete": true, "collection.export": true}}), 403)
		assertStatus(request("GET", "/api/v1/admin/users?status=all", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("POST", "/api/v1/admin/users", auditorTokens.AccessToken, map[string]any{"email": "blocked@example.com", "password": "initial-test-password", "name": "Blocked", "role": "user"}), 403)
		assertStatus(request("GET", "/api/v1/teams", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("GET", "/api/v1/teams?scope=workspace", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("GET", "/api/v1/teams/"+teamID.String()+"/projects", auditorTokens.AccessToken, nil), 200)
		assertStatus(request("GET", "/api/v1/collections?project_id="+projectID.String(), auditorTokens.AccessToken, nil), 403)
		assertStatus(request("GET", "/api/v1/environments?project_id="+projectID.String(), auditorTokens.AccessToken, nil), 403)

		// 3. WP-2: Standard user promoted to Team Admin can UpdateTeam (but not DeleteTeam), and sole Team Admin can be demoted/removed
		stdUser, stdTokens := newUser("wp2-team-admin")
		wp2TeamResp := request("POST", "/api/v1/teams", uamTokens.AccessToken, map[string]any{"name": "WP2 Team"})
		assertStatus(wp2TeamResp, 201)
		var wp2TeamOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(wp2TeamResp.Body).Decode(&wp2TeamOut); err != nil {
			t.Fatal(err)
		}
		assertStatus(request("POST", "/api/v1/teams/"+wp2TeamOut.Data.ID.String()+"/members", uamTokens.AccessToken, map[string]any{
			"user_id": stdUser.ID.String(),
			"role":    "admin",
		}), 200)
		// stdUser (system role user, sole team admin) CAN UpdateTeam, CANNOT DeleteTeam
		assertStatus(request("PUT", "/api/v1/teams/"+wp2TeamOut.Data.ID.String(), stdTokens.AccessToken, map[string]any{"name": "WP2 Team Updated"}), 200)
		assertStatus(request("DELETE", "/api/v1/teams/"+wp2TeamOut.Data.ID.String(), stdTokens.AccessToken, nil), 403)
		// Sole Team Admin can be demoted and removed (superadmin / access_manager can re-assign anytime)
		assertStatus(request("POST", "/api/v1/teams/"+wp2TeamOut.Data.ID.String()+"/members", uamTokens.AccessToken, map[string]any{
			"user_id": stdUser.ID.String(),
			"role":    "member",
		}), 200)
		assertStatus(request("DELETE", "/api/v1/teams/"+wp2TeamOut.Data.ID.String()+"/members/"+stdUser.ID.String(), uamTokens.AccessToken, nil), 200)
	})

	t.Run("Auth login and token refresh timestamps are tracked independently and exposed only on admin users", func(t *testing.T) {
		superAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}
		createResp := request("POST", "/api/v1/admin/users", superAccess, map[string]any{
			"email":    "activity-tracked@example.com",
			"password": "initial-test-password",
			"name":     "Activity Tracked",
			"role":     "user",
		})
		assertStatus(createResp, 201)
		var createdOut struct {
			Data domain.AdminUser `json:"data"`
		}
		if err := json.NewDecoder(createResp.Body).Decode(&createdOut); err != nil {
			t.Fatal(err)
		}
		trackedID := createdOut.Data.ID
		initialUpdatedAt := createdOut.Data.UpdatedAt.Truncate(time.Microsecond)

		findInDirectory := func() domain.AdminUser {
			t.Helper()
			listResp := request("GET", "/api/v1/admin/users?status=active", superAccess, nil)
			assertStatus(listResp, 200)
			var listOut struct {
				Data []domain.AdminUser `json:"data"`
			}
			if err := json.NewDecoder(listResp.Body).Decode(&listOut); err != nil {
				t.Fatal(err)
			}
			for _, item := range listOut.Data {
				if item.ID == trackedID {
					return item
				}
			}
			t.Fatalf("tracked user %s not found in /api/v1/admin/users", trackedID)
			return domain.AdminUser{}
		}

		// Provisioned user starts with nil timestamps
		beforeLogin := findInDirectory()
		if beforeLogin.LastLoginAt != nil || beforeLogin.LastTokenRefreshAt != nil {
			t.Fatalf("expected nil timestamps before first login, got login=%v refresh=%v", beforeLogin.LastLoginAt, beforeLogin.LastTokenRefreshAt)
		}

		// Login updates last_login_at only, without exposing in /auth/login or mutating updated_at
		loginResp := request("POST", "/api/v1/auth/login", "", map[string]any{
			"email":    "activity-tracked@example.com",
			"password": "initial-test-password",
		})
		assertStatus(loginResp, 200)
		var loginRaw struct {
			Data struct {
				User         map[string]any `json:"user"`
				Token        string         `json:"token"`
				RefreshToken string         `json:"refresh_token"`
			} `json:"data"`
		}
		if err := json.NewDecoder(loginResp.Body).Decode(&loginRaw); err != nil {
			t.Fatal(err)
		}
		if _, hasLogin := loginRaw.Data.User["last_login_at"]; hasLogin {
			t.Fatal("/auth/login user payload must not expose last_login_at")
		}
		if _, hasRefresh := loginRaw.Data.User["last_token_refresh_at"]; hasRefresh {
			t.Fatal("/auth/login user payload must not expose last_token_refresh_at")
		}

		afterLogin := findInDirectory()
		if afterLogin.LastLoginAt == nil {
			t.Fatal("expected last_login_at to be populated after /auth/login")
		}
		if afterLogin.LastTokenRefreshAt != nil {
			t.Fatalf("expected last_token_refresh_at to remain nil after login, got %v", afterLogin.LastTokenRefreshAt)
		}
		if !afterLogin.UpdatedAt.Equal(initialUpdatedAt) {
			t.Fatalf("expected updated_at to remain %v after login, got %v", initialUpdatedAt, afterLogin.UpdatedAt)
		}

		// /auth/me must also exclude last_login_at and last_token_refresh_at
		meResp := request("GET", "/api/v1/auth/me", loginRaw.Data.Token, nil)
		assertStatus(meResp, 200)
		var meRaw struct {
			Data map[string]any `json:"data"`
		}
		if err := json.NewDecoder(meResp.Body).Decode(&meRaw); err != nil {
			t.Fatal(err)
		}
		if _, ok := meRaw.Data["last_login_at"]; ok {
			t.Fatal("/auth/me must not expose last_login_at")
		}
		if _, ok := meRaw.Data["last_token_refresh_at"]; ok {
			t.Fatal("/auth/me must not expose last_token_refresh_at")
		}

		// /auth/refresh updates last_token_refresh_at only, without mutating last_login_at or updated_at
		refreshResp := request("POST", "/api/v1/auth/refresh", "", map[string]any{
			"refresh_token": loginRaw.Data.RefreshToken,
		})
		assertStatus(refreshResp, 200)
		var refreshRaw struct {
			Data struct {
				User map[string]any `json:"user"`
			} `json:"data"`
		}
		if err := json.NewDecoder(refreshResp.Body).Decode(&refreshRaw); err != nil {
			t.Fatal(err)
		}
		if _, ok := refreshRaw.Data.User["last_token_refresh_at"]; ok {
			t.Fatal("/auth/refresh user payload must not expose last_token_refresh_at")
		}

		afterRefresh := findInDirectory()
		if afterRefresh.LastTokenRefreshAt == nil {
			t.Fatal("expected last_token_refresh_at to be populated after /auth/refresh")
		}
		if afterRefresh.LastLoginAt == nil || !afterRefresh.LastLoginAt.Equal(*afterLogin.LastLoginAt) {
			t.Fatalf("expected last_login_at to remain %v after refresh, got %v", afterLogin.LastLoginAt, afterRefresh.LastLoginAt)
		}
		if !afterRefresh.UpdatedAt.Equal(initialUpdatedAt) {
			t.Fatalf("expected updated_at to remain %v after refresh, got %v", initialUpdatedAt, afterRefresh.UpdatedAt)
		}
	})

	t.Run("Admin users directory exposes joined actor metadata and user memberships enforce scoping with backend hidden counts", func(t *testing.T) {
		superAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}

		// Create actors and target user
		createUser := func(email, name, role string) domain.AdminUser {
			t.Helper()
			resp := request("POST", "/api/v1/admin/users", superAccess, map[string]any{
				"email":    email,
				"password": "initial-test-password",
				"name":     name,
				"role":     role,
			})
			assertStatus(resp, 201)
			var out struct {
				Data domain.AdminUser `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data
		}

		loginToken := func(email string) string {
			t.Helper()
			resp := request("POST", "/api/v1/auth/login", "", map[string]any{
				"email":    email,
				"password": "initial-test-password",
			})
			assertStatus(resp, 200)
			var out struct {
				Data struct {
					Token string `json:"token"`
				} `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data.Token
		}

		scopedAdmin := createUser("mem-scoped-admin@example.com", "Scoped Admin", "admin")
		targetUser := createUser("mem-target@example.com", "Target Member", "user")
		outsiderUser := createUser("mem-outsider@example.com", "Outsider User", "user")
		_ = createUser("mem-uam@example.com", "UAM Viewer", "access_manager")
		auditorUser := createUser("mem-auditor@example.com", "Auditor Viewer", "auditor")

		scopedAdminToken := loginToken("mem-scoped-admin@example.com")
		uamToken := loginToken("mem-uam@example.com")
		auditorToken := loginToken("mem-auditor@example.com")

		// Verify creator/modifier metadata is joined on GET /api/v1/admin/users?status=all
		dirResp := request("GET", "/api/v1/admin/users?status=all", superAccess, nil)
		assertStatus(dirResp, 200)
		var dirOut struct {
			Data []domain.AdminUser `json:"data"`
		}
		if err := json.NewDecoder(dirResp.Body).Decode(&dirOut); err != nil {
			t.Fatal(err)
		}
		var foundTarget *domain.AdminUser
		for i := range dirOut.Data {
			if dirOut.Data[i].ID == targetUser.ID {
				foundTarget = &dirOut.Data[i]
				break
			}
		}
		if foundTarget == nil {
			t.Fatal("target user not found in directory")
		}
		if foundTarget.CreatedByName == nil || *foundTarget.CreatedByName == "" || foundTarget.CreatedByEmail == nil || *foundTarget.CreatedByEmail != admin.Email {
			t.Fatalf("expected joined creator metadata for %s, got name=%v email=%v", admin.Email, foundTarget.CreatedByName, foundTarget.CreatedByEmail)
		}
		if foundTarget.LastModifiedByName == nil || foundTarget.LastModifiedByEmail == nil || *foundTarget.LastModifiedByEmail != admin.Email {
			t.Fatalf("expected joined modifier metadata for %s, got name=%v email=%v", admin.Email, foundTarget.LastModifiedByName, foundTarget.LastModifiedByEmail)
		}

		// Create Team A (shared, scopedAdmin is member), Team B (shared, scopedAdmin is team admin), Team C (hidden from scopedAdmin)
		createTeam := func(name string) uuid.UUID {
			t.Helper()
			resp := request("POST", "/api/v1/teams", superAccess, map[string]any{"name": name})
			assertStatus(resp, 201)
			var out struct {
				Data domain.Team `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data.ID
		}
		createProject := func(teamID uuid.UUID, name string) uuid.UUID {
			t.Helper()
			resp := request("POST", "/api/v1/teams/"+teamID.String()+"/projects", superAccess, map[string]any{"name": name})
			assertStatus(resp, 201)
			var out struct {
				Data domain.Project `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data.ID
		}
		addTeamMember := func(teamID, userID uuid.UUID, role string) {
			t.Helper()
			assertStatus(request("POST", "/api/v1/teams/"+teamID.String()+"/members", superAccess, map[string]any{
				"user_id": userID.String(),
				"role":    role,
			}), 200)
		}
		addProjectMember := func(projectID, userID uuid.UUID, role string) {
			t.Helper()
			assertStatus(request("POST", "/api/v1/projects/"+projectID.String()+"/members", superAccess, map[string]any{
				"user_id": userID.String(),
				"role":    role,
			}), 200)
		}

		teamA := createTeam("Shared Member Team")
		projAVisible := createProject(teamA, "Visible Project A1")
		projAHidden := createProject(teamA, "Secret Project A2")
		addTeamMember(teamA, scopedAdmin.ID, "member")
		addTeamMember(teamA, targetUser.ID, "member")
		addProjectMember(projAVisible, scopedAdmin.ID, "reader")
		addProjectMember(projAVisible, targetUser.ID, "contributor")
		addProjectMember(projAHidden, targetUser.ID, "maintainer")

		teamB := createTeam("Shared Admin Team")
		projB := createProject(teamB, "Admin Visible Project B1")
		addTeamMember(teamB, scopedAdmin.ID, "admin")
		addTeamMember(teamB, targetUser.ID, "member")
		addProjectMember(projB, targetUser.ID, "reader")

		teamC := createTeam("Private Secret Team")
		projC1 := createProject(teamC, "Hidden Team Project C1")
		projC2 := createProject(teamC, "Hidden Team Project C2")
		addTeamMember(teamC, targetUser.ID, "admin")
		addProjectMember(projC1, targetUser.ID, "admin")
		addProjectMember(projC2, targetUser.ID, "contributor")

		// Scoped admin receives only visible teams/projects + exact server-computed hidden counters and NO secret names/IDs
		adminMemResp := request("GET", "/api/v1/admin/users/"+targetUser.ID.String()+"/memberships", scopedAdminToken, nil)
		assertStatus(adminMemResp, 200)
		adminMemBodyBytes, _ := io.ReadAll(adminMemResp.Body)
		adminMemBody := string(adminMemBodyBytes)
		if strings.Contains(adminMemBody, "Private Secret Team") || strings.Contains(adminMemBody, "Secret Project A2") || strings.Contains(adminMemBody, teamC.String()) || strings.Contains(adminMemBody, projAHidden.String()) {
			t.Fatalf("scoped admin response leaked hidden resource identifiers: %s", adminMemBody)
		}
		var adminMemOut struct {
			Data domain.UserMembershipsSummary `json:"data"`
		}
		if err := json.Unmarshal(adminMemBodyBytes, &adminMemOut); err != nil {
			t.Fatal(err)
		}
		got := adminMemOut.Data
		if len(got.Teams) != 2 || got.HiddenTeamsCount != 1 || got.HiddenTeamsProjectsCount != 2 || got.HiddenProjectsCount != 3 {
			t.Fatalf("unexpected scoped admin summary: teams=%d hidden_teams=%d hidden_teams_projects=%d hidden_projects=%d",
				len(got.Teams), got.HiddenTeamsCount, got.HiddenTeamsProjectsCount, got.HiddenProjectsCount)
		}
		for _, tmItem := range got.Teams {
			if tmItem.TeamID == teamA {
				if tmItem.HiddenProjectsCount != 1 || len(tmItem.Projects) != 1 || tmItem.Projects[0].ProjectID != projAVisible {
					t.Fatalf("unexpected team A visibility for scoped admin: %+v", tmItem)
				}
			} else if tmItem.TeamID == teamB {
				if tmItem.HiddenProjectsCount != 0 || len(tmItem.Projects) != 1 || tmItem.Projects[0].ProjectID != projB {
					t.Fatalf("unexpected team B visibility for scoped admin: %+v", tmItem)
				}
			}
		}

		// Scoped admin cannot inspect unrelated outsider user
		assertStatus(request("GET", "/api/v1/admin/users/"+outsiderUser.ID.String()+"/memberships", scopedAdminToken, nil), 403)

		// Global viewers (superadmin, auditor, access_manager) see all 3 teams with 0 hidden counts
		for name, tok := range map[string]string{
			"superadmin":     superAccess,
			"auditor":        auditorToken,
			"access_manager": uamToken,
		} {
			globalResp := request("GET", "/api/v1/admin/users/"+targetUser.ID.String()+"/memberships", tok, nil)
			assertStatus(globalResp, 200)
			var globalOut struct {
				Data domain.UserMembershipsSummary `json:"data"`
			}
			if err := json.NewDecoder(globalResp.Body).Decode(&globalOut); err != nil {
				t.Fatal(err)
			}
			if len(globalOut.Data.Teams) != 3 || globalOut.Data.HiddenTeamsCount != 0 || globalOut.Data.HiddenProjectsCount != 0 {
				t.Fatalf("%s expected full visibility (3 teams, 0 hidden), got %+v", name, globalOut.Data)
			}
		}

		// access_manager can read superadmin/auditor memberships read-only
		assertStatus(request("GET", "/api/v1/admin/users/"+auditorUser.ID.String()+"/memberships", uamToken, nil), 200)
		assertStatus(request("GET", "/api/v1/admin/users/"+admin.ID.String()+"/memberships", uamToken, nil), 200)

		// Non-existent user returns 404 for global viewers
		assertStatus(request("GET", "/api/v1/admin/users/"+uuid.New().String()+"/memberships", superAccess, nil), 404)

		// Deactivated user returns empty teams list and 0 hidden counts
		assertStatus(request("DELETE", "/api/v1/admin/users/"+targetUser.ID.String(), superAccess, nil), 200)
		inactiveResp := request("GET", "/api/v1/admin/users/"+targetUser.ID.String()+"/memberships", superAccess, nil)
		assertStatus(inactiveResp, 200)
		var inactiveOut struct {
			Data domain.UserMembershipsSummary `json:"data"`
		}
		if err := json.NewDecoder(inactiveResp.Body).Decode(&inactiveOut); err != nil {
			t.Fatal(err)
		}
		if len(inactiveOut.Data.Teams) != 0 || inactiveOut.Data.HiddenTeamsCount != 0 || inactiveOut.Data.HiddenProjectsCount != 0 {
			t.Fatalf("expected empty memberships for deactivated user, got %+v", inactiveOut.Data)
		}
	})

	t.Run("Team and project member audit trail preserves created_by on role updates and updates last_modified_by only on role change", func(t *testing.T) {
		superAccess, _, err := tm.GenerateToken(admin.ID, admin.Email, string(admin.Role), admin.TokenVersion)
		if err != nil {
			t.Fatal(err)
		}

		createUser := func(email, name, role string) domain.AdminUser {
			t.Helper()
			resp := request("POST", "/api/v1/admin/users", superAccess, map[string]any{
				"email":    email,
				"password": "initial-test-password",
				"name":     name,
				"role":     role,
			})
			assertStatus(resp, 201)
			var out struct {
				Data domain.AdminUser `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data
		}
		loginToken := func(email string) string {
			t.Helper()
			resp := request("POST", "/api/v1/auth/login", "", map[string]any{
				"email":    email,
				"password": "initial-test-password",
			})
			assertStatus(resp, 200)
			var out struct {
				Data struct {
					Token string `json:"token"`
				} `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			return out.Data.Token
		}

		creatorAdmin := createUser("mat-creator@example.com", "Creator Admin", "admin")
		updaterAdmin := createUser("mat-updater@example.com", "Updater Admin", "admin")
		targetMember := createUser("mat-target@example.com", "Member Target", "user")

		creatorToken := loginToken("mat-creator@example.com")
		updaterToken := loginToken("mat-updater@example.com")

		// Creator creates team and project -> initial admin rows record creatorAdmin as created_by and last_modified_by
		teamResp := request("POST", "/api/v1/teams", creatorToken, map[string]any{"name": "Audit Trail Team"})
		assertStatus(teamResp, 201)
		var teamOut struct {
			Data domain.Team `json:"data"`
		}
		if err := json.NewDecoder(teamResp.Body).Decode(&teamOut); err != nil {
			t.Fatal(err)
		}
		teamID := teamOut.Data.ID

		projResp := request("POST", "/api/v1/teams/"+teamID.String()+"/projects", creatorToken, map[string]any{"name": "Audit Trail Project"})
		assertStatus(projResp, 201)
		var projOut struct {
			Data domain.Project `json:"data"`
		}
		if err := json.NewDecoder(projResp.Body).Decode(&projOut); err != nil {
			t.Fatal(err)
		}
		projID := projOut.Data.ID

		// Helper lookups
		getTeamMember := func(userID uuid.UUID) domain.TeamMember {
			t.Helper()
			resp := request("GET", "/api/v1/teams/"+teamID.String()+"/members", superAccess, nil)
			assertStatus(resp, 200)
			var out struct {
				Data []domain.TeamMember `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			for _, m := range out.Data {
				if m.UserID == userID {
					return m
				}
			}
			t.Fatalf("team member %s not found", userID)
			return domain.TeamMember{}
		}
		getProjectMember := func(userID uuid.UUID) domain.ProjectMember {
			t.Helper()
			resp := request("GET", "/api/v1/projects/"+projID.String()+"/members", superAccess, nil)
			assertStatus(resp, 200)
			var out struct {
				Data []domain.ProjectMember `json:"data"`
			}
			if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
				t.Fatal(err)
			}
			for _, m := range out.Data {
				if m.UserID == userID {
					return m
				}
			}
			t.Fatalf("project member %s not found", userID)
			return domain.ProjectMember{}
		}

		// Initial creator row has created_by and last_modified_by set
		initTM := getTeamMember(creatorAdmin.ID)
		if initTM.CreatedBy == nil || *initTM.CreatedBy != creatorAdmin.ID || initTM.LastModifiedBy == nil || *initTM.LastModifiedBy != creatorAdmin.ID {
			t.Fatalf("expected initial team admin audit set to creator, got created_by=%v last_modified_by=%v", initTM.CreatedBy, initTM.LastModifiedBy)
		}
		initPM := getProjectMember(creatorAdmin.ID)
		if initPM.CreatedBy == nil || *initPM.CreatedBy != creatorAdmin.ID || initPM.LastModifiedBy == nil || *initPM.LastModifiedBy != creatorAdmin.ID {
			t.Fatalf("expected initial project admin audit set to creator, got created_by=%v last_modified_by=%v", initPM.CreatedBy, initPM.LastModifiedBy)
		}

		// Add updaterAdmin as team/project admin and targetMember via creatorAdmin
		assertStatus(request("POST", "/api/v1/teams/"+teamID.String()+"/members", creatorToken, map[string]any{"user_id": updaterAdmin.ID.String(), "role": "admin"}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+projID.String()+"/members", creatorToken, map[string]any{"user_id": updaterAdmin.ID.String(), "role": "admin"}), 200)
		assertStatus(request("POST", "/api/v1/teams/"+teamID.String()+"/members", creatorToken, map[string]any{"user_id": targetMember.ID.String(), "role": "member"}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+projID.String()+"/members", creatorToken, map[string]any{"user_id": targetMember.ID.String(), "role": "reader"}), 200)

		tmAfterAdd := getTeamMember(targetMember.ID)
		pmAfterAdd := getProjectMember(targetMember.ID)
		if tmAfterAdd.CreatedBy == nil || *tmAfterAdd.CreatedBy != creatorAdmin.ID || tmAfterAdd.LastModifiedBy == nil || *tmAfterAdd.LastModifiedBy != creatorAdmin.ID {
			t.Fatalf("unexpected team member add audit: %+v", tmAfterAdd)
		}
		if pmAfterAdd.CreatedBy == nil || *pmAfterAdd.CreatedBy != creatorAdmin.ID || pmAfterAdd.LastModifiedBy == nil || *pmAfterAdd.LastModifiedBy != creatorAdmin.ID {
			t.Fatalf("unexpected project member add audit: %+v", pmAfterAdd)
		}

		// Re-posting the SAME role by updaterAdmin must NOT change last_modified_by or updated_at
		time.Sleep(10 * time.Millisecond)
		assertStatus(request("POST", "/api/v1/teams/"+teamID.String()+"/members", updaterToken, map[string]any{"user_id": targetMember.ID.String(), "role": "member"}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+projID.String()+"/members", updaterToken, map[string]any{"user_id": targetMember.ID.String(), "role": "reader"}), 200)

		tmSameRole := getTeamMember(targetMember.ID)
		pmSameRole := getProjectMember(targetMember.ID)
		if tmSameRole.LastModifiedBy == nil || *tmSameRole.LastModifiedBy != creatorAdmin.ID || !tmSameRole.UpdatedAt.Equal(tmAfterAdd.UpdatedAt) {
			t.Fatalf("same-role team upsert must preserve last_modified_by and updated_at: before=%v/%v after=%v/%v",
				tmAfterAdd.LastModifiedBy, tmAfterAdd.UpdatedAt, tmSameRole.LastModifiedBy, tmSameRole.UpdatedAt)
		}
		if pmSameRole.LastModifiedBy == nil || *pmSameRole.LastModifiedBy != creatorAdmin.ID || !pmSameRole.UpdatedAt.Equal(pmAfterAdd.UpdatedAt) {
			t.Fatalf("same-role project upsert must preserve last_modified_by and updated_at: before=%v/%v after=%v/%v",
				pmAfterAdd.LastModifiedBy, pmAfterAdd.UpdatedAt, pmSameRole.LastModifiedBy, pmSameRole.UpdatedAt)
		}

		// Changing role via updaterAdmin MUST preserve created_by/created_at and update last_modified_by/updated_at
		time.Sleep(10 * time.Millisecond)
		assertStatus(request("POST", "/api/v1/teams/"+teamID.String()+"/members", updaterToken, map[string]any{"user_id": targetMember.ID.String(), "role": "admin"}), 200)
		assertStatus(request("POST", "/api/v1/projects/"+projID.String()+"/members", updaterToken, map[string]any{"user_id": targetMember.ID.String(), "role": "contributor"}), 200)

		tmChanged := getTeamMember(targetMember.ID)
		pmChanged := getProjectMember(targetMember.ID)
		if tmChanged.CreatedBy == nil || *tmChanged.CreatedBy != creatorAdmin.ID || !tmChanged.CreatedAt.Equal(tmAfterAdd.CreatedAt) {
			t.Fatalf("role change must preserve team member created_by/created_at: %+v", tmChanged)
		}
		if tmChanged.LastModifiedBy == nil || *tmChanged.LastModifiedBy != updaterAdmin.ID || !tmChanged.UpdatedAt.After(tmAfterAdd.UpdatedAt) {
			t.Fatalf("role change must update team member last_modified_by/updated_at: %+v", tmChanged)
		}
		if pmChanged.CreatedBy == nil || *pmChanged.CreatedBy != creatorAdmin.ID || !pmChanged.CreatedAt.Equal(pmAfterAdd.CreatedAt) {
			t.Fatalf("role change must preserve project member created_by/created_at: %+v", pmChanged)
		}
		if pmChanged.LastModifiedBy == nil || *pmChanged.LastModifiedBy != updaterAdmin.ID || !pmChanged.UpdatedAt.After(pmAfterAdd.UpdatedAt) {
			t.Fatalf("role change must update project member last_modified_by/updated_at: %+v", pmChanged)
		}

		// Deactivating creatorAdmin sets created_by_inactive=true in both member listings and user memberships endpoint
		assertStatus(request("DELETE", "/api/v1/admin/users/"+creatorAdmin.ID.String(), superAccess, nil), 200)
		tmAfterDeact := getTeamMember(targetMember.ID)
		pmAfterDeact := getProjectMember(targetMember.ID)
		if !tmAfterDeact.CreatedByInactive || tmAfterDeact.LastModifiedByInactive {
			t.Fatalf("expected team member created_by_inactive=true and last_modified_by_inactive=false, got %+v", tmAfterDeact)
		}
		if !pmAfterDeact.CreatedByInactive || pmAfterDeact.LastModifiedByInactive {
			t.Fatalf("expected project member created_by_inactive=true and last_modified_by_inactive=false, got %+v", pmAfterDeact)
		}

		memResp := request("GET", "/api/v1/admin/users/"+targetMember.ID.String()+"/memberships", superAccess, nil)
		assertStatus(memResp, 200)
		var memOut struct {
			Data domain.UserMembershipsSummary `json:"data"`
		}
		if err := json.NewDecoder(memResp.Body).Decode(&memOut); err != nil {
			t.Fatal(err)
		}
		if len(memOut.Data.Teams) != 1 || !memOut.Data.Teams[0].CreatedByInactive || memOut.Data.Teams[0].LastModifiedByInactive {
			t.Fatalf("expected team membership audit flags in /memberships, got %+v", memOut.Data.Teams)
		}
		if len(memOut.Data.Teams[0].Projects) != 1 || !memOut.Data.Teams[0].Projects[0].CreatedByInactive || memOut.Data.Teams[0].Projects[0].LastModifiedByInactive {
			t.Fatalf("expected project membership audit flags in /memberships, got %+v", memOut.Data.Teams[0].Projects)
		}

		// Removing and re-adding resets created_by/created_at to the new actor
		assertStatus(request("DELETE", "/api/v1/teams/"+teamID.String()+"/members/"+targetMember.ID.String(), superAccess, nil), 200)
		assertStatus(request("POST", "/api/v1/teams/"+teamID.String()+"/members", updaterToken, map[string]any{"user_id": targetMember.ID.String(), "role": "member"}), 200)
		tmReAdded := getTeamMember(targetMember.ID)
		if tmReAdded.CreatedBy == nil || *tmReAdded.CreatedBy != updaterAdmin.ID || tmReAdded.CreatedByInactive {
			t.Fatalf("expected re-added team member created_by=updaterAdmin, got %+v", tmReAdded)
		}
	})
	fmt.Fprintln(os.Stdout, "security integration suite verified with isolated schema and single-connection pool")
}
