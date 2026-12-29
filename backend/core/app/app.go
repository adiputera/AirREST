package app

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/adiputera/airrest-backend/config"
	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/handler"
	"github.com/adiputera/airrest-backend/core/middleware"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/adiputera/airrest-backend/core/service"
	"github.com/adiputera/airrest-backend/pkg/releaseauth"
	"github.com/adiputera/airrest-backend/pkg/releasestorage"
	"github.com/adiputera/airrest-backend/pkg/response"
	"github.com/adiputera/airrest-backend/pkg/token"
	"github.com/go-chi/chi/v5"
	chiMiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"
)

// App encapsulates runtime configuration, database connection, and routing logic
type App struct {
	Config         *config.Config
	Pool           *pgxpool.Pool
	Router         chi.Router
	releaseService *service.ReleaseService
}

// Options configures assembly without changing the default HTTP contract.
type Options struct {
	// AuthenticatorFactory can replace password-based request authentication.
	// The supplied resolver continues to expose application users for RBAC.
	AuthenticatorFactory func(middleware.TokenVerifier, middleware.UserResolver) middleware.Authenticator
	// ReleaseStorageProvider optionally injects a concrete release storage provider, overriding config.
	ReleaseStorageProvider releasestorage.Provider
	// ReleaseStorageRegistry optionally overrides the registry used to construct providers from config.
	ReleaseStorageRegistry *releasestorage.Registry
	// ReleaseIntegrityProbe optionally overrides the HTTP(S) HEAD/GET probe used for integrity verification.
	ReleaseIntegrityProbe service.BlobProbe
	// ReleasePublisherVerifier optionally overrides the X-Release-Token verifier (static token or short-lived JWT).
	ReleasePublisherVerifier releaseauth.Verifier
	// CapabilityProvider optionally overrides the server capabilities map returned
	// in feature policy responses (for example, to advertise fork-only features).
	CapabilityProvider domain.ServerCapabilityProvider
}

// New initializes the entire AirREST backend application stack
func New(ctx context.Context) (*App, error) {
	return NewWithOptions(ctx, Options{})
}

// NewWithOptions assembles the same application with explicit dependencies.
func NewWithOptions(ctx context.Context, options Options) (*App, error) {
	cfg, err := config.Load()
	if err != nil {
		return nil, &StartupError{Stage: StageConfig, Err: fmt.Errorf("failed to load configuration: %w", err)}
	}

	pool, err := postgres.ConnectWithPoolConfig(
		ctx,
		cfg.DatabaseURL,
		cfg.DBMaxConns,
		cfg.DBMinConns,
		cfg.SkipMigrations,
	)
	if err != nil {
		stage := StageDatabase
		if errors.Is(err, postgres.ErrMigrationFailed) {
			stage = StageMigration
		}
		return nil, &StartupError{Stage: stage, Err: fmt.Errorf("failed to initialize database pool: %w", err)}
	}

	// Initialize Repositories
	userRepo := postgres.NewUserRepository(pool)
	workspaceRepo := postgres.NewWorkspaceRepository(pool)
	teamRepo := postgres.NewTeamRepository(pool)
	projectRepo := postgres.NewProjectRepository(pool)
	collectionRepo := postgres.NewCollectionRepository(pool)
	collectionRepo.SetMaxCloudReportsPerScope(cfg.MaxCloudReportsPerScope)
	duplicateRepo := postgres.NewDuplicateRepository(pool)
	envRepo := postgres.NewEnvironmentRepository(pool)
	featurePolicyRepo := postgres.NewFeaturePolicyRepository(pool)
	reportRepo := postgres.NewReportRepository(pool)
	retentionRepo := postgres.NewRetentionRepository(pool)
	releaseRepo := postgres.NewReleaseRepository(pool)
	trashRepo := postgres.NewTrashRepository(pool)
	auditLogRepo := postgres.NewAuditLogRepository(pool)

	// Initialize Services
	tokenManager := token.NewTokenManager(cfg.JWTSecret, cfg.JWTExpirationHours, cfg.JWTRefreshExpirationDays)
	authService := service.NewAuthService(userRepo, tokenManager)
	authService.SetAuditLogRepository(auditLogRepo)
	authenticator, err := selectAuthenticator(options, tokenManager, authService)
	if err != nil {
		pool.Close()
		return nil, &StartupError{Stage: StageConfig, Err: err}
	}
	workspaceService := service.NewWorkspaceService(workspaceRepo)
	teamService := service.NewTeamService(teamRepo, userRepo)
	teamService.SetAuditLogRepository(auditLogRepo)
	projectService := service.NewProjectService(projectRepo, teamRepo, teamService)
	projectService.SetAuditLogRepository(auditLogRepo)
	defaultSessionPolicy := domain.SessionPolicy{
		OfflineGraceMinutes:    cfg.SessionOfflineGraceMinutes,
		OfflineHardWipeHours:   cfg.SessionOfflineHardWipeHours,
		RequireOnlineOnStartup: cfg.SessionRequireOnlineOnStartup,
		RefreshExpirationDays:  cfg.JWTRefreshExpirationDays,
		Source:                 domain.PolicySourceEnv,
	}
	defaultRetentionPolicy := domain.RetentionPolicy{
		SoftDeleteDays: cfg.RetentionDays,
		ReceiptDays:    cfg.ReceiptRetentionDays,
		AuditLogDays:   cfg.AuditLogRetentionDays,
		Source:         domain.PolicySourceEnv,
	}
	featurePolicyService := service.NewFeaturePolicyService(featurePolicyRepo)
	featurePolicyService.SetDefaultSessionPolicy(defaultSessionPolicy)
	featurePolicyService.SetDefaultRetentionPolicy(defaultRetentionPolicy)
	featurePolicyService.SetAuditLogRepository(auditLogRepo)
	collectionService := service.NewCollectionService(collectionRepo, workspaceRepo, projectRepo, projectService, featurePolicyService)
	collectionService.SetAuditLogRepository(auditLogRepo)
	duplicateService := service.NewDuplicateService(duplicateRepo)
	envService := service.NewEnvironmentService(envRepo, collectionService, projectService)
	envService.SetAuditLogRepository(auditLogRepo)
	syncService := service.NewSyncService(pool, collectionService, envService)
	reportService := service.NewReportService(reportRepo, workspaceRepo, projectService, cfg.MaxCloudReportsPerScope, cfg.MaxCloudReportBytes)
	retentionService := service.NewRetentionService(retentionRepo, cfg.RetentionDays, cfg.ReceiptRetentionDays, cfg.AuditLogRetentionDays)
	retentionService.SetDefaultSessionPolicy(defaultSessionPolicy)
	retentionService.SetPolicyResolver(featurePolicyService)
	retentionService.SetAuditLogRepository(auditLogRepo)

	releaseStorageProvider := options.ReleaseStorageProvider
	if releaseStorageProvider == nil {
		storageReg := options.ReleaseStorageRegistry
		if storageReg == nil {
			storageReg = config.DefaultReleaseStorageRegistry()
		}
		releaseStorageProvider, err = storageReg.Build(cfg.ReleaseStorageConfig())
		if err != nil {
			pool.Close()
			return nil, &StartupError{Stage: StageConfig, Err: fmt.Errorf("failed to initialize release storage provider: %w", err)}
		}
	}
	releasePublisherVerifier := options.ReleasePublisherVerifier
	if releasePublisherVerifier == nil {
		releasePublisherVerifier, err = releaseauth.Build(cfg.ReleasePublisherAuthConfig())
		if err != nil {
			pool.Close()
			return nil, &StartupError{Stage: StageConfig, Err: fmt.Errorf("failed to initialize release publisher auth verifier: %w", err)}
		}
	}
	releaseService := service.NewReleaseService(releaseRepo, releaseStorageProvider, cfg.ReleasePublicPageURL)
	if releaseStorageProvider != nil {
		releaseService.SetDownloadBaseURL(cfg.ReleaseDownloadBaseURL)
		if releasestorage.SupportsIntegrityCheck(releaseStorageProvider) {
			releaseService.SetIntegrityChecker(service.ReleaseIntegrityConfig{
				Enabled:         cfg.ReleaseIntegrityCheckEnabled,
				CacheTTL:        cfg.ReleaseIntegrityCacheTTL,
				HeadTimeout:     cfg.ReleaseIntegrityHeadTimeout,
				FollowRedirects: cfg.ReleaseIntegrityFollowRedirects && !releaseStorageProvider.IsPrivate(),
				MaxRedirects:    cfg.ReleaseIntegrityMaxRedirects,
			}, options.ReleaseIntegrityProbe)
		}
	}
	releaseService.SetAuditLogRepository(auditLogRepo)

	trashService := service.NewTrashService(trashRepo, featurePolicyService, retentionService, defaultRetentionPolicy, defaultSessionPolicy)

	// Bootstrap initial Superadmin if not exists
	bootstrapCtx, bootstrapCancel := context.WithTimeout(ctx, 10*time.Second)
	if err := authService.BootstrapSuperadmin(bootstrapCtx, cfg.SuperadminEmail, cfg.SuperadminPassword, cfg.SuperadminName); err != nil {
		bootstrapCancel()
		pool.Close()
		return nil, &StartupError{Stage: StageBootstrap, Err: fmt.Errorf("failed to bootstrap superadmin account: %w", err)}
	}
	bootstrapCancel()

	// Initialize Handlers
	authHandler := handler.NewAuthHandler(authService)
	userHandler := handler.NewUserHandler(authService)
	adminHandler := handler.NewAdminHandler(authService)
	workspaceHandler := handler.NewWorkspaceHandler(workspaceService)
	teamHandler := handler.NewTeamHandler(teamService)
	projectHandler := handler.NewProjectHandler(projectService)
	collectionHandler := handler.NewCollectionHandler(collectionService)
	duplicateHandler := handler.NewDuplicateHandler(duplicateService)
	envHandler := handler.NewEnvironmentHandler(envService)
	syncHandler := handler.NewSyncHandler(syncService)
	featurePolicyHandler := handler.NewFeaturePolicyHandler(featurePolicyService)
	if options.CapabilityProvider != nil {
		featurePolicyHandler.SetCapabilityProvider(options.CapabilityProvider)
	}
	reportHandler := handler.NewReportHandler(reportService)
	retentionHandler := handler.NewRetentionHandler(retentionService)
	releaseHandler := handler.NewReleaseHandler(releaseService)
	trashHandler := handler.NewTrashHandler(trashService)

	// Build Chi Router
	r := chi.NewRouter()

	// Global Middlewares
	r.Use(chiMiddleware.Recoverer)
	r.Use(middleware.Logger)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   cfg.AllowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "Content-Encoding", "X-CSRF-Token"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: cfg.CORSAllowCredentials,
		MaxAge:           300,
	}))

	// Root Status and Health aliases (exempt from heavy RequestLimits slots so probes stay responsive)
	r.Get("/", func(w http.ResponseWriter, r *http.Request) {
		response.JSON(w, http.StatusOK, map[string]any{
			"service":    "AirREST Cloud API",
			"status":     "running",
			"serverless": cfg.IsServerless,
			"time":       time.Now().UTC().Format(time.RFC3339),
		})
	})

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		response.JSON(w, http.StatusOK, map[string]any{
			"status":     "healthy",
			"service":    "AirREST Cloud API",
			"serverless": cfg.IsServerless,
			"time":       time.Now().UTC().Format(time.RFC3339),
		})
	})

	// API Routes under /api/v1
	r.Route("/api/v1", func(r chi.Router) {
		// Health check
		r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
			response.JSON(w, http.StatusOK, map[string]any{
				"status":     "healthy",
				"service":    "AirREST Cloud API",
				"serverless": cfg.IsServerless,
				"time":       time.Now().UTC().Format(time.RFC3339),
			})
		})

		// Public Auth (isolated short-deadline/small-body limit pool)
		r.Route("/auth", func(r chi.Router) {
			r.Use(middleware.RequestLimits(middleware.AuthRequestBytes, middleware.MaxAuthConcurrentRequests, middleware.AuthRequestTimeout))
			r.Post("/register", authHandler.Register)
			r.Post("/login", authHandler.Login)
			r.Post("/refresh", authHandler.Refresh)
		})

		// Public Self-Hosted Release Feeds (Hub Landing Page, Desktop Tauri Updater, Android Updater)
		r.Route("/releases", func(r chi.Router) {
			r.Use(middleware.RequestLimits(middleware.MaxRequestBytes, middleware.MaxConcurrentRequests, middleware.RequestTimeout))
			r.Get("/latest", releaseHandler.GetPublicLatest)
			r.Get("/desktop/latest.json", releaseHandler.GetDesktopLatestJSON)
			r.Get("/download/{version}/{fileName}", releaseHandler.DownloadReleaseAsset)
		})

		// Internal CI Release Publisher (X-Release-Token static/JWT or Superadmin JWT)
		r.Route("/internal", func(r chi.Router) {
			r.Use(middleware.RequestLimits(middleware.MaxRequestBytes, middleware.MaxConcurrentRequests, middleware.RequestTimeout))
			r.With(
				middleware.RequireSuperadminOrReleaseVerifier(authenticator, releasePublisherVerifier),
				middleware.RequireSingleJSONDocument,
			).Post("/releases", releaseHandler.PublishInternal)
		})

		// Authenticated Routes
		r.Group(func(r chi.Router) {
			r.Use(middleware.RequestLimits(middleware.MaxRequestBytes, middleware.MaxConcurrentRequests, middleware.RequestTimeout))
			r.Use(middleware.AuthenticateWith(authenticator))

			// Auth profile & password management
			r.Get("/auth/me", authHandler.Me)
			r.Put("/auth/profile", authHandler.UpdateProfile)
			r.Put("/auth/password", authHandler.ChangePassword)

			// User lookup & search
			r.Route("/users", func(r chi.Router) {
				r.Get("/search", userHandler.Search)
			})

			// Global feature policy used by cloud clients to render capability controls.
			r.Get("/feature-policy", featurePolicyHandler.Get)

			// Workspaces
			r.Route("/workspaces", func(r chi.Router) {
				r.Get("/", workspaceHandler.List)
				r.Post("/", workspaceHandler.Create)
				r.Get("/{id}", workspaceHandler.Get)
				r.Put("/{id}", workspaceHandler.Update)
				r.Delete("/{id}", workspaceHandler.Delete)
			})

			// Teams
			r.Route("/teams", func(r chi.Router) {
				r.Get("/", teamHandler.List)
				r.Post("/", teamHandler.Create)
				r.Get("/{id}", teamHandler.Get)
				r.Put("/{id}", teamHandler.Update)
				r.Delete("/{id}", teamHandler.Delete)

				// Team members
				r.Get("/{id}/members", teamHandler.ListMembers)
				r.Post("/{id}/members", teamHandler.AddMember)
				r.Delete("/{id}/members/{userId}", teamHandler.RemoveMember)

				// Team projects
				r.Get("/{teamId}/projects", projectHandler.ListByTeam)
				r.Post("/{teamId}/projects", projectHandler.Create)
			})

			// Projects
			r.Route("/projects", func(r chi.Router) {
				r.Get("/{id}", projectHandler.Get)
				r.Put("/{id}", projectHandler.Update)
				r.Delete("/{id}", projectHandler.Delete)

				// Project members & isolation assignment
				r.Get("/{id}/members", projectHandler.ListMembers)
				r.Post("/{id}/members", projectHandler.AddMember)
				r.Delete("/{id}/members/{userId}", projectHandler.RemoveMember)
			})

			// Collections
			r.Route("/collections", func(r chi.Router) {
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/", collectionHandler.List)
				r.Post("/", collectionHandler.Create)
				r.With(middleware.DecodeGzipRequest(middleware.MaxGzipRequestBytes, middleware.MaxGzipDecodedRequestBytes), middleware.RequireSingleJSONDocument).Post("/import-duplicate", duplicateHandler.ImportDuplicateCollection)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/{id}", collectionHandler.Get)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/{id}/examples", collectionHandler.GetCollectionExamples)
				r.With(middleware.DecodeGzipRequest(middleware.MaxGzipRequestBytes, middleware.MaxGzipDecodedRequestBytes), middleware.RequireSingleJSONDocument).Post("/{id}/replace", collectionHandler.ReplaceCollection)
				r.Put("/{id}", collectionHandler.Update)
				r.Delete("/{id}", collectionHandler.Delete)
				r.Post("/{id}/move", collectionHandler.Move)
				r.Post("/{id}/duplicate", duplicateHandler.DuplicateCollection)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Put("/{id}/reorder", collectionHandler.ReorderItems)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Put("/{id}/items/reorder", collectionHandler.ReorderItems)
			})

			// Collection Items (Folders & Requests)
			r.Route("/items", func(r chi.Router) {
				r.Post("/", collectionHandler.CreateItem)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/{id}", collectionHandler.GetItem)
				r.Put("/{id}", collectionHandler.UpdateItem)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Patch("/{id}/examples", collectionHandler.PatchItemExamples)
				r.Post("/{id}/move", collectionHandler.MoveItem)
				r.Post("/{id}/duplicate", duplicateHandler.DuplicateItem)
				r.Delete("/{id}", collectionHandler.DeleteItem)
			})

			// Environments
			r.Route("/environments", func(r chi.Router) {
				r.Get("/", envHandler.List)
				r.Post("/", envHandler.Create)
				r.With(middleware.DecodeGzipRequest(middleware.MaxGzipRequestBytes, middleware.MaxGzipDecodedRequestBytes), middleware.RequireSingleJSONDocument).Post("/import-duplicate", duplicateHandler.ImportDuplicateEnvironment)
				r.Get("/{id}", envHandler.Get)
				r.Put("/{id}", envHandler.Update)
				r.Post("/{id}/duplicate", duplicateHandler.DuplicateEnvironment)
				r.Delete("/{id}", envHandler.Delete)
			})

			// Cloud Run Reports (Performance, Functional, Chained)
			r.Route("/reports", func(r chi.Router) {
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/", reportHandler.List)
				r.With(middleware.DecodeGzipRequest(cfg.MaxCloudReportGzipBytes, cfg.MaxCloudReportBytes), middleware.RequireSingleJSONDocument).Put("/", reportHandler.Upsert)
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/{id}", reportHandler.Get)
				r.Delete("/{id}", reportHandler.Delete)
			})

			// Stateless Delta Sync
			r.Route("/sync", func(r chi.Router) {
				r.With(middleware.GzipJSONResponse(middleware.MaxGzipResponseBytes, middleware.MaxIdentityResponseBytes)).Get("/pull", syncHandler.Pull)
				r.With(middleware.DecodeGzipRequest(middleware.MaxGzipRequestBytes, middleware.MaxGzipDecodedRequestBytes), middleware.RequireSingleJSONDocument).Post("/push", syncHandler.Push)
				r.With(middleware.DecodeGzipRequest(middleware.MaxGzipRequestBytes, middleware.MaxGzipDecodedRequestBytes), middleware.RequireSingleJSONDocument).Post("/import-batch", syncHandler.ImportBatch)
			})
		})

		// Superadmin & Cron Management (consolidated under single /admin subrouter)
		r.Route("/admin", func(r chi.Router) {
			r.Use(middleware.RequestLimits(middleware.MaxRequestBytes, middleware.MaxConcurrentRequests, middleware.RequestTimeout))

			r.With(middleware.RequireSuperadminOrCronSecret(authenticator, cfg.CronSecret)).
				Post("/retention/cleanup", retentionHandler.Cleanup)

			r.Group(func(r chi.Router) {
				r.Use(middleware.AuthenticateWith(authenticator))
				r.With(middleware.RequireCapability(domain.CapFeaturePolicyRead)).Get("/feature-policy", featurePolicyHandler.GetAdmin)
				r.With(middleware.RequireCapability(domain.CapSystemSettings)).Put("/feature-policy", featurePolicyHandler.Update)
				r.With(middleware.RequireCapability(domain.CapAuditRead)).Get("/audit-logs", adminHandler.ListAuditLogs)
				r.With(middleware.RequireCapability(domain.CapAuditRead)).Get("/audit-logs/filters", adminHandler.ListAuditLogFilters)
				r.With(middleware.RequireCapability(domain.CapTrashRead)).Get("/trash/summary", trashHandler.Summary)
				r.With(middleware.RequireCapability(domain.CapTrashRead)).Get("/trash/{entity}", trashHandler.List)
				r.With(middleware.RequireCapability(domain.CapSystemSettings)).Post("/trash/cleanup", trashHandler.Cleanup)
				r.With(middleware.RequireCapability(domain.CapUsersRead)).Get("/users", adminHandler.ListUsers)
				r.With(middleware.RequireCapability(domain.CapUsersRead)).Get("/users/{userId}/memberships", adminHandler.GetUserMemberships)
				r.With(middleware.RequireCapability(domain.CapUsersCreate)).Post("/users", adminHandler.CreateUser)
				r.With(middleware.RequireCapability(domain.CapUsersUpdate)).Put("/users/{userId}", adminHandler.UpdateUser)
				r.With(middleware.RequireCapability(domain.CapUsersUpdate)).Put("/users/{userId}/password", adminHandler.ResetUserPassword)
				r.With(middleware.RequireCapability(domain.CapUsersManageAll)).Put("/users/{userId}/role", adminHandler.UpdateUserRole)
				r.With(middleware.RequireCapability(domain.CapUsersDelete)).Post("/users/{userId}/reactivate", adminHandler.ReactivateUser)
				r.With(middleware.RequireCapability(domain.CapUsersDelete)).Delete("/users/{userId}", adminHandler.DeleteUser)

				r.Route("/releases", func(r chi.Router) {
					r.With(middleware.RequireCapability(domain.CapSystemSettings)).Get("/", releaseHandler.ListAdmin)
					r.With(middleware.RequireCapability(domain.CapSystemSettings)).Post("/{releaseId}/activate", releaseHandler.ActivateAdmin)
					r.With(middleware.RequireCapability(domain.CapSystemSettings)).Post("/{releaseId}/verify", releaseHandler.VerifyAdmin)
					r.With(middleware.RequireCapability(domain.CapSystemSettings), middleware.RequireSingleJSONDocument).Patch("/{releaseId}", releaseHandler.UpdateNotesAdmin)
					r.With(middleware.RequireCapability(domain.CapSystemSettings), middleware.RequireSingleJSONDocument).Patch("/{releaseId}/assets/{assetId}", releaseHandler.UpdateAssetVisibilityAdmin)
					r.With(middleware.RequireCapability(domain.CapSystemSettings)).Delete("/{releaseId}", releaseHandler.DeleteAdmin)
				})
			})
		})
	})

	return &App{
		Config:         cfg,
		Pool:           pool,
		Router:         r,
		releaseService: releaseService,
	}, nil
}

func selectAuthenticator(options Options, verifier middleware.TokenVerifier, users middleware.UserResolver) (middleware.Authenticator, error) {
	if options.AuthenticatorFactory == nil {
		return middleware.NewPasswordAuthenticator(verifier, users), nil
	}
	authenticator := options.AuthenticatorFactory(verifier, users)
	if authenticator == nil {
		return nil, errors.New("authenticator factory returned nil")
	}
	return authenticator, nil
}

// Close gracefully closes background workers and the underlying database pool
func (a *App) Close() {
	if a.releaseService != nil {
		a.releaseService.Close()
	}
	if a.Pool != nil {
		a.Pool.Close()
	}
}
