import React, { useEffect, useRef, useState } from 'react';
import { isJwtExpired, SESSION_EXPIRED_MESSAGE } from '@airrest/common/cloud';
import { useHubStore, HubTab } from './store/useHubStore';
import { resolveAuthorizedTab } from './lib/permissions';
import { apiGetMe } from './lib/api';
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

export const App: React.FC = () => {
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const apiUrl = useHubStore((state) => state.apiUrl);
  const updateUser = useHubStore((state) => state.updateUser);
  const selectedTab = useHubStore((state) => state.activeTab);
  const setActiveTab = useHubStore((state) => state.setActiveTab);
  const currentUser = useHubStore((state) => state.user);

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
    hubExtensions.extraTabs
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
      const authorizedTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs);
      navigateTo(tabToPath(authorizedTab, hubExtensions.extraTabs), {
        replace: true,
        preserveSearch: true,
        preserveHash: true,
      });
      return;
    }

    if (currentPath === '/login') {
      if (isAuthenticated) {
        const fallbackTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs);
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

      const authorizedRouteTab = resolveAuthorizedTab(routeTab, currentUser, hubExtensions.extraTabs);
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
        const authorizedSelectedTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs);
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
      const authorizedTab = resolveAuthorizedTab(selectedTab, currentUser, hubExtensions.extraTabs);
      navigateTo(tabToPath(authorizedTab, hubExtensions.extraTabs), {
        replace: true,
        preserveSearch: true,
        preserveHash: true,
      });
    }
  }, [currentPath, selectedTab, isAuthenticated, currentUser, matchedExtraRoute, routeTab, setActiveTab]);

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
    const checkExpiredRefresh = () => {
      const live = useHubStore.getState();
      if (live.token && live.refreshToken && isJwtExpired(live.refreshToken)) {
        live.logout(SESSION_EXPIRED_MESSAGE);
        return true;
      }
      return false;
    };
    if (checkExpiredRefresh()) return;

    let cancelled = false;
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

    const handleFocus = () => {
      checkExpiredRefresh();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleFocus);
    };
  }, [isAuthenticated, apiUrl]);

  if (matchedExtraRoute) {
    const ExtraRouteComponent = matchedExtraRoute.Component;
    return <ExtraRouteComponent onNavigate={navigateTo} />;
  }

  if (currentPath === '/' && hubExtensions.LandingView) {
    const LandingViewComponent = hubExtensions.LandingView;
    return (
      <LandingViewComponent
        isAuthenticated={isAuthenticated}
        onNavigateLogin={() => navigateTo('/login')}
        onNavigateApp={() => navigateTo('/teams')}
      />
    );
  }

  if (!token) {
    const ActiveLoginView = hubExtensions.LoginView ?? LoginView;
    return (
      <ActiveLoginView
        onBackToLanding={hubExtensions.LandingView ? () => navigateTo('/') : undefined}
      />
    );
  }

  const activeExtraTab = hubExtensions.extraTabs.find((tab) => tab.id === activeTab);

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100 select-none">
      <Navbar
        onOpenSidebar={() => setIsSidebarOpen((prev) => !prev)}
        onNavigateLanding={hubExtensions.LandingView ? () => navigateTo('/') : undefined}
      />

      <div className="relative flex flex-1 overflow-hidden">
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        <main className="flex flex-1 flex-col overflow-hidden bg-zinc-950">
          {activeTab === 'teams' && <TeamsView />}
          {activeTab === 'projects' && <ProjectsView />}
          {activeTab === 'users' && <UsersView />}
          {activeTab === 'feature-policy' && <FeaturePolicyView />}
          {activeTab === 'audit' && <AuditLogsView />}
          {activeExtraTab && <activeExtraTab.Component />}
        </main>
      </div>
    </div>
  );
};

export default App;
