/**
 * Minimal, text-first public documentation page for AirREST Hub (/docs).
 * Displays a flat sidebar of features and a readable explanation + how-to article.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Menu } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { DocsArticle } from '../components/documentation/DocsArticle';
import { DocsSidebar } from '../components/documentation/DocsSidebar';
import { defaultAirrestDocsProvider } from '../data/appDocs';
import { useHubStore } from '../store/useHubStore';
import {
  resolveDocSelection,
  type DocSection,
  type DocsContentProvider,
} from '../types/docs';

export interface DocsViewProps {
  onNavigate?: (path: string, options?: { replace?: boolean }) => void;
  sections?: readonly DocSection[];
  provider?: DocsContentProvider;
  initialDocId?: string;
}

function readHashDocId(): string {
  if (typeof window === 'undefined') return '';
  return window.location.hash.replace(/^#/, '').trim();
}

export const DocsView: React.FC<DocsViewProps> = ({
  onNavigate,
  sections: sectionsProp,
  provider = defaultAirrestDocsProvider,
  initialDocId,
}) => {
  const token = useHubStore((state) => state.token);
  const isAuthenticated = Boolean(token);

  const sections = useMemo(
    () => sectionsProp ?? provider.getSections(),
    [sectionsProp, provider],
  );

  const [selectedId, setSelectedId] = useState<string>(
    () => initialDocId || readHashDocId(),
  );
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  const selection = useMemo(
    () => resolveDocSelection(sections, selectedId),
    [sections, selectedId],
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    const handleLocationChange = () => {
      setSelectedId(readHashDocId());
    };
    window.addEventListener('hashchange', handleLocationChange);
    window.addEventListener('popstate', handleLocationChange);
    return () => {
      window.removeEventListener('hashchange', handleLocationChange);
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, []);

  useEffect(() => {
    if (!isSidebarOpen || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSidebarOpen]);

  const handleSelectDoc = (docId: string) => {
    setSelectedId(docId);
    setIsSidebarOpen(false);
    if (typeof window !== 'undefined') {
      const nextHash = `#${docId}`;
      if (window.location.hash !== nextHash) {
        const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
        if (window.history?.pushState) {
          window.history.pushState(null, '', nextUrl);
        } else if (window.history?.replaceState) {
          window.history.replaceState(null, '', nextUrl);
        }
      }
      if (mainRef.current && typeof mainRef.current.scrollTo === 'function') {
        mainRef.current.scrollTo({ top: 0 });
      } else if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0 });
      }
    }
  };

  const handleBack = () => {
    onNavigate?.('/');
  };

  const handleOpenHub = () => {
    onNavigate?.(isAuthenticated ? '/teams' : '/login');
  };

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            aria-label={t('hub.docs.openMenuAria')}
            onClick={() => setIsSidebarOpen((prev) => !prev)}
            className="rounded p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          {onNavigate && (
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('hub.docs.backToHome')}</span>
            </button>
          )}

          <span className="hidden sm:inline text-zinc-700">|</span>
          <span className="truncate text-sm font-semibold text-white">
            AirREST {t('hub.docs.title')}
          </span>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={handleOpenHub}
            className="text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
          >
            {isAuthenticated ? t('hub.docs.openHub') : t('hub.docs.signIn')}
          </button>
        )}
      </header>

      <div className="relative flex flex-1 overflow-hidden">
        <DocsSidebar
          sections={sections}
          activeId={selection?.activeItem.id ?? ''}
          isOpen={isSidebarOpen}
          onSelect={handleSelectDoc}
          onClose={() => setIsSidebarOpen(false)}
        />

        <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto px-5 py-8 sm:px-10 sm:py-10">
          {selection ? (
            <DocsArticle
              item={selection.activeItem}
              previousItem={selection.previousItem}
              nextItem={selection.nextItem}
              onSelect={handleSelectDoc}
            />
          ) : (
            <p className="mx-auto max-w-3xl text-sm text-zinc-400">
              {t('hub.docs.empty')}
            </p>
          )}
        </main>
      </div>
    </div>
  );
};
