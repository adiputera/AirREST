import React from 'react';
import { X } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import type { DocSection } from '../../types/docs';

export interface DocsSidebarProps {
  sections: readonly DocSection[];
  activeId: string;
  isOpen: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
}

/**
 * Plain documentation sidebar listing grouped feature links.
 * Collapses into a slide-over drawer on small viewports.
 */
export const DocsSidebar: React.FC<DocsSidebarProps> = ({
  sections,
  activeId,
  isOpen,
  onSelect,
  onClose,
}) => {
  return (
    <>
      {isOpen && (
        <button
          type="button"
          aria-label={t('hub.docs.closeMenuAria')}
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden cursor-default"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[85vw] overflow-y-auto border-r border-zinc-800 bg-zinc-950 p-4 transition-transform duration-150 lg:static lg:z-auto lg:h-full lg:w-64 lg:shrink-0 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3 lg:hidden">
          <span className="text-sm font-semibold text-zinc-100">{t('hub.docs.title')}</span>
          <button
            type="button"
            aria-label={t('hub.docs.closeMenuAria')}
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label={t('hub.docs.navAria')} className="space-y-6">
          {sections.map((section) => (
            <div key={section.id} className="space-y-1">
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {section.title}
              </div>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const isActive = item.id === activeId;
                  return (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={(event) => {
                          event.preventDefault();
                          onSelect(item.id);
                        }}
                        className={`block rounded px-2 py-1.5 text-sm transition-colors ${
                          isActive
                            ? 'bg-zinc-900 font-medium text-white'
                            : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                        }`}
                      >
                        {item.title}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
};
