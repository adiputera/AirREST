import React from 'react';
import { Clock, Trash2 } from 'lucide-react';
import type { ApiRequest, ApiResponse, HistoryItem } from '../../types/api';
import { MethodBadge } from '../MethodBadge';
import { t } from '../../i18n';

interface HistoryPanelProps {
  historyCount: number;
  filteredHistory: HistoryItem[];
  searchQuery: string;
  onClearSearch: () => void;
  onRequestClearAll: () => void;
  onOpenRequest: (request: ApiRequest, response?: ApiResponse) => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  historyCount,
  filteredHistory,
  searchQuery,
  onClearSearch,
  onRequestClearAll,
  onOpenRequest,
}) => {
  return (
    <div>
      {historyCount > 0 && (
        <div className="flex justify-end pb-1">
          <button
            onClick={onRequestClearAll}
            className="flex items-center gap-1 text-[11px] text-tx-muted hover:text-rose-500 dark:hover:text-rose-400 transition"
          >
            <Trash2 className="h-3 w-3" />
            {t('sidebar.actions.clearAllHistory')}
          </button>
        </div>
      )}

      {filteredHistory.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
          <Clock className="h-8 w-8 text-tx-faint" />
          <h3 className="mt-3 text-xs font-semibold text-tx-secondary">
            {historyCount === 0 ? t('sidebar.history.emptyTitle') : t('sidebar.history.noMatchTitle')}
          </h3>
          <p className="mt-1 text-[11px] text-tx-muted">
            {historyCount === 0
              ? t('sidebar.history.emptyDescription')
              : t('sidebar.history.noMatchDescription', { query: searchQuery })}
          </p>
          {historyCount > 0 && searchQuery && (
            <button
              type="button"
              onClick={onClearSearch}
              className="mt-2 text-[11px] text-sky-500 dark:text-sky-400 hover:underline"
            >
              {t('sidebar.search.clear')}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1">
          {filteredHistory.map((item) => {
            const status = item.response?.status;
            const isOk = status && status >= 200 && status < 300;

            return (
              <div
                key={item.id}
                onClick={() => onOpenRequest(item.request, item.response)}
                className="group flex flex-col gap-1 rounded-lg border border-line bg-card/60 p-2 hover:bg-hover hover:border-line-strong cursor-pointer transition"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MethodBadge method={item.request.method} size="sm" />
                    <span className="text-xs font-medium text-tx-primary truncate">
                      {item.request.name || item.request.url}
                    </span>
                  </div>
                  {status !== undefined && (
                    <span
                      className={`text-[10px] font-mono font-bold px-1 rounded ${
                        isOk
                          ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                          : 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                      }`}
                    >
                      {status || t('sidebar.history.errorBadge')}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between text-[10px] text-tx-muted font-mono">
                  <span className="truncate flex-1 min-w-0 mr-2">{item.request.url}</span>
                  <span>{item.response?.timeMs ? t('sidebar.history.durationMs', { ms: item.response.timeMs }) : ''}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
