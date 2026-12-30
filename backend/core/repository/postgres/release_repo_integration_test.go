package postgres

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/adiputera/airrest-backend/core/domain"
)

func TestReleaseRepositoryAtomicActivationAndDeleteGuard(t *testing.T) {
	scopedURL := isolatedTestSchema(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := ConnectWithPoolConfig(ctx, scopedURL, 25, 2, false)
	if err != nil {
		t.Fatalf("connect isolated schema: %v", err)
	}
	defer pool.Close()

	repo := NewReleaseRepository(pool)
	sha := strings.Repeat("a", 64)
	sig := "sig-content"

	rel1, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.0",
		Notes:       "Initial",
		PubDate:     time.Now().UTC(),
		PublishedBy: "ci",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "windows",
			Platform:          "windows-x86_64",
			InstallerType:     "nsis",
			ArchLabel:         "x64",
			FileName:          "AirREST_1.25.0_x64-setup.exe",
			StoragePath:       "releases/v1.25.0/AirREST_1.25.0_x64-setup.exe",
			Signature:         &sig,
			SizeBytes:         1024,
			SHA256:            sha,
			IsUpdaterArtifact: true,
			IsDownloadVisible: true,
		},
	}, true, domain.ReleasePublishModeUpsert)
	if err != nil {
		t.Fatalf("upsert v1.25.0: %v", err)
	}
	if !rel1.IsActive || len(rel1.Assets) != 1 {
		t.Fatalf("expected active v1.25.0 with 1 asset, got active=%v assets=%d", rel1.IsActive, len(rel1.Assets))
	}

	rel2, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.1",
		Notes:       "Second",
		PubDate:     time.Now().UTC().Add(time.Minute),
		PublishedBy: "ci",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "android",
			Platform:          "android-arm64",
			InstallerType:     "apk",
			ArchLabel:         "ARM64",
			FileName:          "airrest-1.25.1-android-arm64.apk",
			StoragePath:       "releases/v1.25.1/airrest-1.25.1-android-arm64.apk",
			SizeBytes:         2048,
			SHA256:            strings.Repeat("b", 64),
			IsUpdaterArtifact: false,
			IsDownloadVisible: true,
		},
	}, true, domain.ReleasePublishModeUpsert)
	if err != nil {
		t.Fatalf("upsert v1.25.1: %v", err)
	}

	active, err := repo.GetActive(ctx)
	if err != nil || active.Version != "1.25.1" {
		t.Fatalf("expected active v1.25.1, got %v (err=%v)", active, err)
	}
	if _, err := repo.Delete(ctx, rel2.ID); !errors.Is(err, ErrCannotDeleteActiveRelease) {
		t.Fatalf("expected ErrCannotDeleteActiveRelease, got %v", err)
	}

	// Verification metadata updates cleanly
	etag := "0x8DC00000"
	now := time.Now().UTC()
	if err := repo.UpdateAssetVerification(ctx, rel2.Assets[0].ID, domain.ReleaseAssetVerificationUpdate{
		VerifiedETag:       &etag,
		VerificationStatus: domain.ReleaseVerificationVerified,
		VerifiedAt:         &now,
		LastCheckedAt:      now,
	}); err != nil {
		t.Fatalf("update verification: %v", err)
	}
	fetched, err := repo.GetByID(ctx, rel2.ID)
	if err != nil {
		t.Fatalf("get updated release: %v", err)
	}
	if fetched.Assets[0].VerificationStatus != domain.ReleaseVerificationVerified || fetched.Assets[0].VerifiedETag == nil || *fetched.Assets[0].VerifiedETag != etag {
		t.Fatalf("unexpected verification state: %+v", fetched.Assets[0])
	}

	// Increment download count and verify re-publishing the identical asset preserves it
	if err := repo.IncrementAssetDownloadCount(ctx, rel2.Assets[0].ID); err != nil {
		t.Fatalf("increment download count: %v", err)
	}
	if err := repo.IncrementAssetDownloadCount(ctx, rel2.Assets[0].ID); err != nil {
		t.Fatalf("increment download count second time: %v", err)
	}
	counted, err := repo.GetByID(ctx, rel2.ID)
	if err != nil {
		t.Fatalf("get counted release: %v", err)
	}
	if counted.Assets[0].DownloadCount != 2 || counted.TotalDownloadCount != 2 {
		t.Fatalf("expected download_count=2 and total_download_count=2, got asset=%d total=%d", counted.Assets[0].DownloadCount, counted.TotalDownloadCount)
	}
	republished, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.1",
		Notes:       "Updated notes",
		PubDate:     time.Now().UTC().Add(2 * time.Minute),
		PublishedBy: "ci",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "android",
			Platform:          "android-arm64",
			InstallerType:     "apk",
			ArchLabel:         "ARM64",
			FileName:          "airrest-1.25.1-android-arm64.apk",
			StoragePath:       "releases/v1.25.1/airrest-1.25.1-android-arm64.apk",
			SizeBytes:         2048,
			SHA256:            strings.Repeat("b", 64),
			IsUpdaterArtifact: false,
			IsDownloadVisible: true,
		},
	}, true, domain.ReleasePublishModeUpsert)
	if err != nil {
		t.Fatalf("republish v1.25.1: %v", err)
	}
	if republished.Assets[0].DownloadCount != 2 || republished.TotalDownloadCount != 2 {
		t.Fatalf("expected preserved download counts after identical republish, got asset=%d total=%d", republished.Assets[0].DownloadCount, republished.TotalDownloadCount)
	}

	// Partial republish with only Windows asset and empty notes preserves existing Android asset & notes
	merged, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.1",
		Notes:       "",
		PubDate:     time.Now().UTC().Add(3 * time.Minute),
		PublishedBy: "ci-windows",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "windows",
			Platform:          "windows-x86_64",
			InstallerType:     "nsis",
			ArchLabel:         "x64",
			FileName:          "AirREST_1.25.1_x64-setup.exe",
			StoragePath:       "releases/v1.25.1/AirREST_1.25.1_x64-setup.exe",
			Signature:         &sig,
			SizeBytes:         4096,
			SHA256:            strings.Repeat("c", 64),
			IsUpdaterArtifact: true,
			IsDownloadVisible: true,
		},
	}, false, "")
	if err != nil {
		t.Fatalf("partial republish v1.25.1: %v", err)
	}
	if !merged.IsActive {
		t.Fatalf("expected active v1.25.1 to remain active on partial republish with activate=false")
	}
	if merged.Notes != "Updated notes" {
		t.Fatalf("expected existing notes to be preserved when incoming notes are empty, got %q", merged.Notes)
	}
	if len(merged.Assets) != 2 || merged.TotalDownloadCount != 2 {
		t.Fatalf("expected 2 merged assets and total_download_count=2, got assets=%d total=%d", len(merged.Assets), merged.TotalDownloadCount)
	}
	var androidAsset, winAsset domain.AppReleaseAsset
	for _, a := range merged.Assets {
		switch a.Platform {
		case "android-arm64":
			androidAsset = a
		case "windows-x86_64":
			winAsset = a
		}
	}
	if androidAsset.ID != republished.Assets[0].ID || androidAsset.DownloadCount != 2 {
		t.Fatalf("expected Android asset to remain intact (id=%s count=%d), got id=%s count=%d", republished.Assets[0].ID, 2, androidAsset.ID, androidAsset.DownloadCount)
	}
	if winAsset.SHA256 != strings.Repeat("c", 64) || winAsset.DownloadCount != 0 {
		t.Fatalf("unexpected inserted Windows asset: %+v", winAsset)
	}

	// Increment Windows download count, verify identical SHA-256 preserves it, changed SHA-256 resets it in place
	if err := repo.IncrementAssetDownloadCount(ctx, winAsset.ID); err != nil {
		t.Fatalf("increment windows download count: %v", err)
	}
	winSame, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.1",
		Notes:       "Updated notes",
		PubDate:     time.Now().UTC().Add(4 * time.Minute),
		PublishedBy: "ci-windows",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "windows",
			Platform:          "windows-x86_64",
			InstallerType:     "nsis",
			ArchLabel:         "x64",
			FileName:          "AirREST_1.25.1_x64-setup.exe",
			StoragePath:       "releases/v1.25.1/AirREST_1.25.1_x64-setup.exe",
			Signature:         &sig,
			SizeBytes:         4096,
			SHA256:            strings.Repeat("c", 64),
			IsUpdaterArtifact: true,
			IsDownloadVisible: true,
		},
	}, false, domain.ReleasePublishModeUpsert)
	if err != nil {
		t.Fatalf("republish identical windows asset: %v", err)
	}
	if winSame.TotalDownloadCount != 3 {
		t.Fatalf("expected total_download_count=3 after identical windows republish, got %d", winSame.TotalDownloadCount)
	}
	winChanged, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.1",
		Notes:       "Updated notes",
		PubDate:     time.Now().UTC().Add(5 * time.Minute),
		PublishedBy: "ci-windows",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "windows",
			Platform:          "windows-x86_64",
			InstallerType:     "nsis",
			ArchLabel:         "x64",
			FileName:          "AirREST_1.25.1_x64-setup.exe",
			StoragePath:       "releases/v1.25.1/AirREST_1.25.1_x64-setup-v2.exe",
			Signature:         &sig,
			SizeBytes:         4097,
			SHA256:            strings.Repeat("d", 64),
			IsUpdaterArtifact: true,
			IsDownloadVisible: true,
		},
	}, false, domain.ReleasePublishModeUpsert)
	if err != nil {
		t.Fatalf("republish changed windows asset: %v", err)
	}
	if len(winChanged.Assets) != 2 || winChanged.TotalDownloadCount != 2 {
		t.Fatalf("expected 2 assets and total_download_count=2 after changed windows sha256, got assets=%d total=%d", len(winChanged.Assets), winChanged.TotalDownloadCount)
	}
	for _, a := range winChanged.Assets {
		if a.Platform == "windows-x86_64" {
			if a.ID != winAsset.ID || a.SHA256 != strings.Repeat("d", 64) || a.DownloadCount != 0 {
				t.Fatalf("expected Windows asset updated in place with reset download_count, got %+v", a)
			}
		}
	}

	// Toggle public download visibility off and back on (targeting Android asset)
	hidden, err := repo.UpdateAssetVisibility(ctx, winChanged.ID, androidAsset.ID, false)
	if err != nil {
		t.Fatalf("hide asset visibility: %v", err)
	}
	for _, a := range hidden.Assets {
		if a.ID == androidAsset.ID && a.IsDownloadVisible {
			t.Fatalf("expected android asset is_download_visible=false after hide")
		}
	}
	shown, err := repo.UpdateAssetVisibility(ctx, winChanged.ID, androidAsset.ID, true)
	if err != nil {
		t.Fatalf("show asset visibility: %v", err)
	}
	for _, a := range shown.Assets {
		if a.ID == androidAsset.ID && !a.IsDownloadVisible {
			t.Fatalf("expected android asset is_download_visible=true after show")
		}
	}

	// Replace mode removes omitted assets while preserving download_count for identical retained assets
	replaced, err := repo.UpsertAndMaybeActivate(ctx, &domain.AppRelease{
		Version:     "1.25.1",
		Notes:       "Replaced notes",
		PubDate:     time.Now().UTC().Add(6 * time.Minute),
		PublishedBy: "ci-replace",
	}, []domain.AppReleaseAsset{
		{
			OSFamily:          "android",
			Platform:          "android-arm64",
			InstallerType:     "apk",
			ArchLabel:         "ARM64",
			FileName:          "airrest-1.25.1-android-arm64.apk",
			StoragePath:       "releases/v1.25.1/airrest-1.25.1-android-arm64.apk",
			SizeBytes:         2048,
			SHA256:            strings.Repeat("b", 64),
			IsUpdaterArtifact: false,
			IsDownloadVisible: true,
		},
	}, false, domain.ReleasePublishModeReplace)
	if err != nil {
		t.Fatalf("replace mode republish v1.25.1: %v", err)
	}
	if len(replaced.Assets) != 1 || replaced.Assets[0].ID != androidAsset.ID || replaced.Assets[0].DownloadCount != 2 || replaced.Notes != "Replaced notes" {
		t.Fatalf("expected replace mode to prune Windows asset and keep Android asset intact, got %+v", replaced)
	}

	// Roll back to v1.25.0 and delete inactive v1.25.1
	rolled, err := repo.Activate(ctx, rel1.ID)
	if err != nil || !rolled.IsActive {
		t.Fatalf("rollback failed: %v", err)
	}
	if _, err := repo.Delete(ctx, rel2.ID); err != nil {
		t.Fatalf("delete inactive release failed: %v", err)
	}
}
