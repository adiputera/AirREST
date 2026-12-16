import React from 'react';
import { Check, Copy, Download, Link2, Pencil, Trash2 } from 'lucide-react';
import type { SavedChain } from '../../types/api';
import { t } from '../../i18n';

interface ChainsPanelProps {
  savedChains: SavedChain[];
  searchQuery: string;
  chainScopeKey: string;
  editingChainId: string | null;
  editingChainName: string;
  setEditingChainId: (id: string | null) => void;
  setEditingChainName: (name: string) => void;
  onUpsertSavedChain: (scopeKey: string, chain: SavedChain) => Promise<unknown> | void;
  onDuplicateSavedChain: (scopeKey: string, chainId: string) => Promise<unknown> | void;
  onOpenSavedChain: (chain: SavedChain) => void;
  onExportSavedChain: (chain: SavedChain) => Promise<void> | void;
  onRequestDeleteChain: (chain: SavedChain) => void;
}

export const ChainsPanel: React.FC<ChainsPanelProps> = ({
  savedChains,
  searchQuery,
  chainScopeKey,
  editingChainId,
  editingChainName,
  setEditingChainId,
  setEditingChainName,
  onUpsertSavedChain,
  onDuplicateSavedChain,
  onOpenSavedChain,
  onExportSavedChain,
  onRequestDeleteChain,
}) => {
  const q = searchQuery.trim().toLowerCase();
  const filteredChains = (savedChains || []).filter(
    (c) => !q || `${c.name} ${c.description || ''}`.toLowerCase().includes(q)
  );

  if (filteredChains.length === 0) {
    return (
      <div>
        <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-card text-violet-500 border border-line">
            <Link2 className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-xs font-semibold text-tx-secondary">
            {(savedChains || []).length === 0 ? t('sidebar.chains.emptyTitle') : t('sidebar.chains.noMatchTitle')}
          </h3>
          <p className="mt-1 text-[11px] text-tx-muted leading-relaxed">
            {t('sidebar.chains.emptyDescription')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="space-y-1.5">
        {filteredChains.map((chain) => {
          const isEditing = editingChainId === chain.id;
          return (
            <div
              key={chain.id}
              className="group rounded-lg border border-line bg-card/70 px-2.5 py-2 hover:border-violet-500/40 hover:bg-card transition"
            >
              {isEditing ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    autoFocus
                    value={editingChainName}
                    onChange={(e) => setEditingChainName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && editingChainName.trim()) {
                        void onUpsertSavedChain(chainScopeKey, {
                          ...chain,
                          name: editingChainName.trim(),
                          version: (chain.version || 1) + 1,
                        });
                        setEditingChainId(null);
                      } else if (e.key === 'Escape') {
                        setEditingChainId(null);
                      }
                    }}
                    className="min-w-0 flex-1 rounded border border-violet-500 bg-element px-1.5 py-0.5 text-xs text-tx-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (editingChainName.trim()) {
                        void onUpsertSavedChain(chainScopeKey, {
                          ...chain,
                          name: editingChainName.trim(),
                          version: (chain.version || 1) + 1,
                        });
                      }
                      setEditingChainId(null);
                    }}
                    className="rounded p-1 text-emerald-500 hover:bg-hover"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenSavedChain(chain)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-tx-primary">
                        {chain.name}
                      </div>
                      <div className="text-[10px] text-tx-muted">
                        {t('sidebar.chains.stepCount', {
                          count: chain.steps.length,
                          noun: chain.steps.length === 1
                            ? t('sidebar.chains.stepSingular')
                            : t('sidebar.chains.stepPlural'),
                        })}
                      </div>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-70 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChainId(chain.id);
                        setEditingChainName(chain.name);
                      }}
                      className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
                      title={t('sidebar.chains.renameChain')}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDuplicateSavedChain(chainScopeKey, chain.id)}
                      className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
                      title={t('sidebar.chains.duplicateChain')}
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onExportSavedChain(chain)}
                      className="rounded p-1 text-tx-muted hover:bg-hover hover:text-sky-500"
                      title={t('sidebar.chains.exportChainJson')}
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestDeleteChain(chain)}
                      className="rounded p-1 text-tx-muted hover:bg-hover hover:text-rose-500"
                      title={t('sidebar.chains.deleteChain')}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
