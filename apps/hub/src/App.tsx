import React, { useEffect, useRef, useState } from 'react';
import { isJwtExpired, SESSION_EXPIRED_MESSAGE } from '@airrest/common/cloud';
import {
  CLOCK_TAMPERED_MESSAGE,
  OFFLINE_HARD_WIPE_MESSAGE,
  evaluateOfflineSessionLease,
  getCloudLockMessage,
} from '@airrest/common/session-lease';
import { useHubStore, HubTab } from './store/useHubStore';
import { resolveAuthorizedTab } from './lib/permissions';
import { apiGetClientFeaturePolicy, apiGetMe } from './lib/api';
import { hubExtensions } from './extensions/hubExtensions';
import {
  getCurrentLogicalPath,
  navigateTo,
  normalizeLogicalPath,
  pathToTab,
  subscribeLocation,
  tabToPath,
} from './lib/routes';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { LoginView } from './pages/LoginView';
import { TeamsView } from './pages/TeamsView';
import { ProjectsView } from './pages/ProjectsView';
import { UsersView } from './pages/UsersView';
import { FeaturePolicyView } from './pages/FeaturePolicyView';
import { AuditLogsView } from './pages/AuditLogsView';
import { TrashView } from './pages/TrashView';

export const App: React.FC = () => {
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const apiUrl = useHubStore((state) => state.apiUrl);
  const updateUser = useHubStore((state) => state.updateUser);
  const selectedTab = useHubStore((state) => state.activeTab);
  const setActiveTab = useHubStore((state) => state.setActiveTab);
  const currentUser = useHubStore((state) => state.user);
  const featurePolicy = useHubStore((state) => state.featurePolicy);
  const serverCapabilities = featurePolicy?.capabilities;

  const [currentPath, setCurrentPath] = useState<string>(() => getCurrentLogicalPath());
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const isAuthenticated = Boolean(token);
  const intendedPathRef = useRef<string | null>(null);
  const prevPathRef = useRef<string>(currentPath);
  const prevTabRef = useRef<HubTab>(selectedTab);
  const prevAuthRef = useRef<boolean>(isAuthenticated);

  const matchedExtraRoute = hubExtensions.extraRoutes.find(
    (route) => normalizeLogicalPath(route.path) === currentPath
  );
  const routeTab = pathToTab(currentPath, hubExtensions.extraTabs);
  const activeTab = resolveAuthorizedTab(
    routeTab ?? selectedTab,
    currentUser,
    hubExtensions.extraTabs,
    serverCapabilities
  ) as HubTab;

  useEffect(() => {
    return subscribeLocation(() => {
      setCurrentPath(getCurrentLogicalPath());
    });
  }, []);

  useEffect(() => {
    const wasAuthenticated = prevAuthRef.current;
    const pathChanged = prevPathRef.current !== currentPath;
    const tabChanged = prevTabRef.current !== selectedTab;

    prevAuthRef.current = isAuthenticated;
    prevPathRef.current = currentPath;
    prevTabRef.current = selectedTab;

    if (wasAuthenticated && !isAuthenticated) {
      intendedPathRef.current = null;
    }

    if (matchedExtraRoute) {
      return;
    }

    if (currentPath === '/') {
      if (hubExtensions.LandingView) {
        return;
      }
      if (!isAuthenticated) {
        navigateTo('/login', { replace: true, preserveSearch: true, preserveHash: true });
        return;
      }
      const authorizedTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs, serverCapabilities);
      navigateTo(tabToPath(authorizedTab, hubExtensions.extraTabs), {
        replace: true,
        preserveSearch: true,
        preserveHash: true,
      });
      return;
    }

    if (currentPath === '/login') {
      if (isAuthenticated) {
        const fallbackTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs, serverCapabilities);
        const destination = intendedPathRef.current ?? tabToPath(fallbackTab, hubExtensions.extraTabs);
        intendedPathRef.current = null;
        navigateTo(destination, { replace: true });
      }
      return;
    }

    if (routeTab !== null) {
      if (!isAuthenticated) {
        const search = typeof window !== 'undefined' ? window.location.search : '';
        const hash = typeof window !== 'undefined' ? window.location.hash : '';
        intendedPathRef.current = `${currentPath}${search}${hash}`;
        navigateTo('/login', { replace: true });
        return;
      }

      const authorizedRouteTab = resolveAuthorizedTab(routeTab, currentUser, hubExtensions.extraTabs, serverCapabilities);
      if (authorizedRouteTab !== routeTab) {
        if (selectedTab !== authorizedRouteTab) {
          setActiveTab(authorizedRouteTab as HubTab);
        }
        navigateTo(tabToPath(authorizedRouteTab, hubExtensions.extraTabs), { replace: true });
        return;
      }

      if (pathChanged) {
        if (selectedTab !== authorizedRouteTab) {
          setActiveTab(authorizedRouteTab as HubTab);
        }
        return;
      }

      if (tabChanged) {
        const authorizedSelectedTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs, serverCapabilities);
        const nextPath = tabToPath(authorizedSelectedTab, hubExtensions.extraTabs);
        if (nextPath !== currentPath) {
          navigateTo(nextPath);
        }
      }
      return;
    }

    // Unknown path fallback
    if (hubExtensions.LandingView) {
      navigateTo('/', { replace: true, preserveSearch: true, preserveHash: true });
    } else if (!isAuthenticated) {
      navigateTo('/login', { replace: true, preserveSearch: true, preserveHash: true });
    } else {
      const authorizedTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs, serverCapabilities);
      navigateTo(tabToPath(authorizedTab, hubExtensions.extraTabs), {
        replace: true,
        preserveSearch: true,
        preserveHash: true,
      });
    }
  }, [currentPath, selectedTab, isAuthenticated, currentUser, serverCapabilities, matchedExtraRoute, routeTab, setActiveTab]);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSidebarOpen]);

  useEffect(() => {
    setIsSidebarOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    let verifyInFlight: Promise<boolean> | null = null;

    const verifyOnlineOrLogout = async (reasonMessage: string): Promise<boolean> => {
      if (verifyInFlight) return verifyInFlight;
      verifyInFlight = (async () => {
        const live = useHubStore.getState();
        if (!live.token) return false;
        try {
          const policy = await apiGetClientFeaturePolicy(
            live.apiUrl,
            live.token,
            live.refreshToken || undefined,
          );
          if (!cancelled && policy) {
            useHubStore.getState().setFeaturePolicy(policy);
            return true;
          }
          return true;
        } catch {
          if (!cancelled && useHubStore.getState().token) {
            useHubStore.getState().logout(reasonMessage);
          }
          return false;
        } finally {
          verifyInFlight = null;
        }
      })();
      return verifyInFlight;
    };

    const enforceHubLease = (options?: { startupCheckFailed?: boolean; networkUnavailable?: boolean }) => {
      const live = useHubStore.getState();
      if (!live.token) return true;
      if (live.refreshToken && isJwtExpired(live.refreshToken)) {
        live.logout(SESSION_EXPIRED_MESSAGE);
        return true;
      }

      const decision = evaluateOfflineSessionLease({
        lastOnlineVerifiedAt: live.lastOnlineVerifiedAt,
        maxSeenTimestamp: live.maxSeenTimestamp,
        lastKnownSessionPolicy: live.lastKnownSessionPolicy,
        sessionPolicyStatus: live.sessionPolicyStatus,
        verifiedThisBoot: live.verifiedThisBoot,
        token: live.token,
        startupCheckFailed: options?.startupCheckFailed,
        networkUnavailable: options?.networkUnavailable,
      });

      if (decision.action === 'hard_wipe') {
        live.logout(OFFLINE_HARD_WIPE_MESSAGE);
        return true;
      }
      if (decision.action === 'soft_lock') {
        if (decision.reason === 'clock_tampered') {
          live.logout(CLOCK_TAMPERED_MESSAGE);
          return true;
        }
        const reasonMessage = getCloudLockMessage(decision.reason);
        if (options?.networkUnavailable || options?.startupCheckFailed) {
          live.logout(reasonMessage);
          return true;
        }
        void verifyOnlineOrLogout(reasonMessage);
        return true;
      }

      live.recordTimestampWatermark(Date.now());
      return false;
    };

    if (enforceHubLease()) return;

    const live = useHubStore.getState();
    apiGetMe(apiUrl, live.token || token || '', live.refreshToken || refreshToken || undefined)
      .then((freshUser) => {
        if (!cancelled && freshUser) {
          updateUser(freshUser);
        }
      })
      .catch(() => {
        // Handled silently or evicted by fetchWithAuth if 401/expired refresh
      });

    apiGetClientFeaturePolicy(apiUrl, live.token || token || '', live.refreshToken || refreshToken || undefined)
      .then((policy) => {
        if (!cancelled && policy) {
          useHubStore.getState().setFeaturePolicy(policy);
        }
      })
      .catch(() => {
        if (!cancelled) {
          enforceHubLease({ startupCheckFailed: true, networkUnavailable: true });
        }
      });

    const handleFocus = () => {
      enforceHubLease();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        enforceHubLease();
      }
    };
    const intervalId = setInterval(() => {
      enforceHubLease();
    }, 60_000);

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, apiUrl]);

  if (matchedExtraRoute) {
    const ExtraRouteComponent = matchedExtraRoute.Component;
    return <ExtraRouteComponent onNavigate={navigateTo} />;
  }

  const hasDocsRoute = hubExtensions.extraRoutes.some(
    (route) => normalizeLogicalPath(route.path) === '/docs'
  );
  const navigateDocs = hasDocsRoute ? () => navigateTo('/docs') : undefined;

  if (currentPath === '/' && hubExtensions.LandingView) {
    const LandingViewComponent = hubExtensions.LandingView;
    return (
      <LandingViewComponent
        isAuthenticated={isAuthenticated}
        onNavigateLogin={() => navigateTo('/login')}
        onNavigateApp={() => navigateTo('/teams')}
        onNavigateDocs={navigateDocs}
      />
    );
  }

  if (!token) {
    const ActiveLoginView = hubExtensions.LoginView ?? LoginView;
    return (
      <ActiveLoginView
        onBackToLanding={hubExtensions.LandingView ? () => navigateTo('/') : undefined}
        onNavigateDocs={navigateDocs}
      />
    );
  }

  const activeExtraTab = hubExtensions.extraTabs.find((tab) => tab.id === activeTab);

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100 select-none">
      <Navbar
        onOpenSidebar={() => setIsSidebarOpen((prev) => !prev)}
        onNavigateLanding={hubExtensions.LandingView ? () => navigateTo('/') : undefined}
        onNavigateDocs={navigateDocs}
      />

      <div className="relative flex flex-1 overflow-hidden">
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        <main className="flex flex-1 flex-col overflow-hidden bg-zinc-950">
          {activeTab === 'teams' && <TeamsView />}
          {activeTab === 'projects' && <ProjectsView />}
          {activeTab === 'users' && <UsersView />}
          {activeTab === 'feature-policy' && <FeaturePolicyView />}
          {activeTab === 'audit' && <AuditLogsView />}
          {activeTab === 'trash' && <TrashView />}
          {activeExtraTab && <activeExtraTab.Component />}
        </main>
      </div>
    </div>
  );
};

export default App;
