import React from 'react';
import { t } from '@airrest/common/i18n';
import type { DocItem } from '../../types/docs';

export interface DocsArticleProps {
  item: DocItem;
  previousItem: DocItem | null;
  nextItem: DocItem | null;
  onSelect: (id: string) => void;
}

/**
 * Plain, text-first documentation article showing a feature explanation,
 * numbered how-to steps, optional example snippet, and practical notes.
 */
export const DocsArticle: React.FC<DocsArticleProps> = ({
  item,
  previousItem,
  nextItem,
  onSelect,
}) => {
  return (
    <article className="mx-auto w-full max-w-3xl space-y-8 text-zinc-200">
      <header className="space-y-2 border-b border-zinc-800 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {item.title}
        </h1>
        {item.platformNote && (
          <p className="text-xs text-zinc-400">
            {item.platformNote}
          </p>
        )}
        <p className="pt-1 text-base leading-relaxed text-zinc-300">
          {item.summary}
        </p>
      </header>

      <section className="space-y-4 text-sm leading-7 text-zinc-300">
        {item.description.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </section>

      {item.details && item.details.length > 0 && (
        <div className="space-y-6">
          {item.details.map((group) => (
            <section key={group.title} className="space-y-3">
              <h2 className="text-lg font-semibold text-white">
                {group.title}
              </h2>
              <dl className="divide-y divide-zinc-800/80 border-y border-zinc-800 text-sm">
                {group.items.map((row) => (
                  <div
                    key={`${group.title}:${row.label}`}
                    className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-12 sm:gap-4"
                  >
                    <dt className="font-medium text-zinc-100 sm:col-span-4">
                      {row.label}
                    </dt>
                    <dd className="leading-6 text-zinc-300 sm:col-span-8">
                      {row.detail}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">
          {t('hub.docs.howToUse')}
        </h2>
        <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-7 text-zinc-300">
          {item.howToUse.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      </section>

      {item.example && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-white">
            {item.example.label || t('hub.docs.example')}
          </h2>
          <pre className="overflow-x-auto rounded border border-zinc-800 bg-zinc-900 p-4 text-xs leading-6 text-zinc-200">
            <code>{item.example.code}</code>
          </pre>
        </section>
      )}

      {item.tips && item.tips.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">
            {t('hub.docs.notes')}
          </h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-7 text-zinc-400">
            {item.tips.map((tip, index) => (
              <li key={index}>{tip}</li>
            ))}
          </ul>
        </section>
      )}

      {(previousItem || nextItem) && (
        <nav
          aria-label="Article pagination"
          className="flex items-center justify-between gap-4 border-t border-zinc-800 pt-6 text-sm"
        >
          <div>
            {previousItem && (
              <a
                href={`#${previousItem.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  onSelect(previousItem.id);
                }}
                className="text-zinc-400 hover:text-white transition-colors"
              >
                <span className="block text-xs text-zinc-500">{t('hub.docs.previous')}</span>
                <span>{previousItem.title}</span>
              </a>
            )}
          </div>

          <div className="text-right">
            {nextItem && (
              <a
                href={`#${nextItem.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  onSelect(nextItem.id);
                }}
                className="text-zinc-400 hover:text-white transition-colors"
              >
                <span className="block text-xs text-zinc-500">{t('hub.docs.next')}</span>
                <span>{nextItem.title}</span>
              </a>
            )}
          </div>
        </nav>
      )}
    </article>
  );
};
