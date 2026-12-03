import React, { useEffect, useState } from 'react';
import { isJwtExpired, SESSION_EXPIRED_MESSAGE } from '@airrest/common/cloud';
import { useHubStore } from './store/useHubStore';
import { hasSystemCapability } from './lib/permissions';
import { apiGetMe } from './lib/api';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { LoginView } from './pages/LoginView';
import { TeamsView } from './pages/TeamsView';
import { ProjectsView } from './pages/ProjectsView';
import { SuperadminView } from './pages/SuperadminView';
import { AuditLogsView } from './pages/AuditLogsView';

export const App: React.FC = () => {
  const token = useHubStore((state) => state.token);
  const refreshToken = useHubStore((state) => state.refreshToken);
  const apiUrl = useHubStore((state) => state.apiUrl);
  const updateUser = useHubStore((state) => state.updateUser);
  const selectedTab = useHubStore((state) => state.activeTab);
  const currentUser = useHubStore((state) => state.user);
  const activeTab =
    selectedTab === 'superadmin' && !hasSystemCapability(currentUser, 'users:read')
      ? 'teams'
      : selectedTab === 'audit' && !hasSystemCapability(currentUser, 'system:settings')
      ? 'teams'
      : selectedTab;

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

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

  const isAuthenticated = Boolean(token);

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

  if (!token) {
    return <LoginView />;
  }

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100 select-none">
      <Navbar onOpenSidebar={() => setIsSidebarOpen((prev) => !prev)} />

      <div className="relative flex flex-1 overflow-hidden">
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        <main className="flex flex-1 flex-col overflow-hidden bg-zinc-950">
          {activeTab === 'teams' && <TeamsView />}
          {activeTab === 'projects' && <ProjectsView />}
          {activeTab === 'superadmin' && <SuperadminView />}
          {activeTab === 'audit' && <AuditLogsView />}
        </main>
      </div>
    </div>
  );
};

export default App;
