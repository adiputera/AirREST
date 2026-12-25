import type React from 'react';
import type { SystemCapability } from '../types';

export interface HubLandingViewProps {
  isAuthenticated: boolean;
  onNavigateLogin: () => void;
  onNavigateApp: () => void;
}

export interface HubLoginViewProps {
  onBackToLanding?: () => void;
}

export interface HubExtraTab {
  id: string;
  /** Logical route path (without base prefix), e.g. '/releases'. */
  path: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: string;
  requiredCapability?: SystemCapability;
  /** Optional server-advertised capability key (from feature-policy capabilities). Hidden when missing or false. */
  requiredServerCapability?: string;
  Component: React.FC;
}

export interface HubExtraRoute {
  /** Logical route path (without base prefix), e.g. '/auth/callback'. */
  path: string;
  /** Optional custom view rendered when pathname matches (e.g. SSO callback handler). */
  Component: React.FC<{ onNavigate: (path: string, options?: { replace?: boolean }) => void }>;
}

export interface HubExtensions {
  /** Optional public landing page rendered at `/`. When null, `/` redirects to `/login` or `/teams`. */
  LandingView: React.FC<HubLandingViewProps> | null;
  /** Optional custom login view (e.g. Entra SSO sign-in) rendered at `/login`. When null, renders upstream LoginView. */
  LoginView: React.FC<HubLoginViewProps> | null;
  /** Optional extra workspace tabs registered into Sidebar, useHubStore, routes, and App main content. */
  extraTabs: readonly HubExtraTab[];
  /** Optional extra standalone routes (e.g. OAuth/SSO callback routes in downstream forks). */
  extraRoutes: readonly HubExtraRoute[];
}

export const hubExtensions: HubExtensions = {
  LandingView: null,
  LoginView: null,
  extraTabs: [],
  extraRoutes: [],
};
