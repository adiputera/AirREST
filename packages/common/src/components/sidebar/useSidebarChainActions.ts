/**
 * Hook encapsulating saved-chain creation, opening, JSON import, and export
 * interactions inside the Sidebar.
 *
 * @author Yusuf F. Adiputera
 */

import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import type { SavedChain } from '../../types/api';
import type { PlatformAdapter } from '../../types/platform';
import {
  buildSavedChainLaunchConfig,
  createDefaultChainedRunnerConfig,
} from '../../lib/perfLaunch';
import { exportSavedChainJson, parseImportedChainJson } from '../../lib/chainStorage';

/**
 * Parameters required by `useSidebarChainActions`.
 */
export interface UseSidebarChainActionsParams {
  chainScopeKey: string;
  runtimeAdapter: PlatformAdapter | null | undefined;
  refreshSavedChains: (scopeKey: string) => Promise<unknown> | void;
  upsertSavedChain: (scopeKey: string, chain: SavedChain) => Promise<SavedChain>;
  openPerformanceTestTab: (config: ReturnType<typeof buildSavedChainLaunchConfig>) => void;
  onClose?: () => void;
}

/**
 * Manages saved-chain sidebar UI state and CRUD/import/export handlers.
 *
 * @param params Scope key, platform adapter, store actions, and optional drawer close callback.
 * @return Saved-chain state values, input ref, and action handlers.
 */
export function useSidebarChainActions({
  chainScopeKey,
  runtimeAdapter,
  refreshSavedChains,
  upsertSavedChain,
  openPerformanceTestTab,
  onClose,
}: UseSidebarChainActionsParams) {
  const [isCreatingChain, setIsCreatingChain] = useState(false);
  const [newChainTitle, setNewChainTitle] = useState('');
  const [editingChainId, setEditingChainId] = useState<string | null>(null);
  const [editingChainName, setEditingChainName] = useState('');
  const [chainToDelete, setChainToDelete] = useState<SavedChain | null>(null);
  const [chainImportError, setChainImportError] = useState<string | null>(null);
  const chainImportInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void refreshSavedChains(chainScopeKey);
  }, [chainScopeKey, refreshSavedChains]);

  const handleCreateNewChain = async (rawName: string) => {
    const name = rawName.trim() || t('sidebar.defaults.untitledChain');
    const now = Date.now();
    const newChain: SavedChain = {
      id: `chain_${now}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      version: 1,
      steps: [],
      config: createDefaultChainedRunnerConfig(),
      createdAt: now,
      updatedAt: now,
    };
    const saved = await upsertSavedChain(chainScopeKey, newChain);
    openPerformanceTestTab(buildSavedChainLaunchConfig(saved, runtimeAdapter?.platformId));
    setNewChainTitle('');
    setIsCreatingChain(false);
    onClose?.();
  };

  const handleOpenSavedChain = (chain: SavedChain) => {
    openPerformanceTestTab(buildSavedChainLaunchConfig(chain, runtimeAdapter?.platformId));
    onClose?.();
  };

  const handleExportSavedChain = async (chain: SavedChain) => {
    const content = exportSavedChainJson(chain);
    const slug = (chain.name || 'chain').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `${slug}.airrest-chain.json`;
    if (runtimeAdapter?.saveFile) {
      await runtimeAdapter.saveFile(filename, content, {
        filters: [{ name: t('sidebar.defaults.chainFileFilter'), extensions: ['json'] }],
        mimeType: 'application/json',
      });
      return;
    }
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportChainContent = async (rawText: string) => {
    setChainImportError(null);
    const parsed = parseImportedChainJson(rawText);
    if (!parsed.ok) {
      setChainImportError(parsed.error);
      return;
    }
    const saved = await upsertSavedChain(chainScopeKey, parsed.chain);
    openPerformanceTestTab(buildSavedChainLaunchConfig(saved, runtimeAdapter?.platformId));
    onClose?.();
  };

  const handleTriggerImportChain = async () => {
    setChainImportError(null);
    if (runtimeAdapter?.capabilities?.supportsNativeFileSystem && runtimeAdapter.openFile) {
      try {
        const picked = await runtimeAdapter.openFile({
          filters: [{ name: t('sidebar.defaults.chainFileFilter'), extensions: ['json'] }],
        });
        if (picked?.content) {
          await handleImportChainContent(picked.content);
        }
      } catch (err) {
        setChainImportError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    chainImportInputRef.current?.click();
  };

  return {
    isCreatingChain,
    setIsCreatingChain,
    newChainTitle,
    setNewChainTitle,
    editingChainId,
    setEditingChainId,
    editingChainName,
    setEditingChainName,
    chainToDelete,
    setChainToDelete,
    chainImportError,
    setChainImportError,
    chainImportInputRef,
    handleCreateNewChain,
    handleOpenSavedChain,
    handleExportSavedChain,
    handleImportChainContent,
    handleTriggerImportChain,
  };
}
