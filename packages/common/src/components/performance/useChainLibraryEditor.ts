/**
 * Hook encapsulating chain step mutations, extractor additions from reports,
 * and saving chained runner configurations to the saved chains library.
 *
 * @author Yusuf F. Adiputera
 */

import { useState } from 'react';
import { t } from '../../i18n';
import type {
  ChainStepDefinition,
  ChainVariableExtractor,
  OpenPerformanceTab,
  SavedChain,
} from '../../types/api';

/**
 * Parameters required by `useChainLibraryEditor`.
 */
export interface UseChainLibraryEditorParams {
  tab: OpenPerformanceTab | undefined;
  chainSteps: ChainStepDefinition[];
  chainedConfig: NonNullable<OpenPerformanceTab['chainedConfig']>;
  savedChains: SavedChain[] | undefined;
  scopeKey: string;
  upsertSavedChain: (scopeKey: string, chain: SavedChain) => Promise<SavedChain>;
  updatePerformanceTab: (
    tabId: string,
    patch: Partial<OpenPerformanceTab> | ((prev: OpenPerformanceTab) => OpenPerformanceTab),
  ) => void;
}

/**
 * Manages chained runner editing actions and save-as-chain UI feedback state.
 *
 * @param params Active tab, chain configuration, and store mutators.
 * @return Save-chain UI state and step mutation handlers.
 */
export function useChainLibraryEditor({
  tab,
  chainSteps,
  chainedConfig,
  savedChains,
  scopeKey,
  upsertSavedChain,
  updatePerformanceTab,
}: UseChainLibraryEditorParams) {
  const [chainSaveFeedback, setChainSaveFeedback] = useState<string | null>(null);
  const [isSavingAsChain, setIsSavingAsChain] = useState(false);
  const [saveAsChainName, setSaveAsChainName] = useState('');

  const handleSaveChainToLibrary = async (explicitName?: string) => {
    if (!tab) return;
    const existingSaved = tab.chainId ? (savedChains || []).find((c) => c.id === tab.chainId) : undefined;
    const finalName =
      (explicitName || existingSaved?.name || tab.title.replace(/\s+—\s+(Chain|Functional|Runner|Performance)$/i, '')).trim() ||
      t('runner.tab.untitledChain');
    const now = Date.now();
    const chainPayload: SavedChain = {
      id: existingSaved?.id || `chain_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: finalName,
      description: existingSaved?.description,
      version: (existingSaved?.version || 0) + 1,
      steps: chainSteps,
      config: chainedConfig,
      createdAt: existingSaved?.createdAt || now,
      updatedAt: now,
    };
    const saved = await upsertSavedChain(scopeKey, chainPayload);
    updatePerformanceTab(tab.id, {
      chainId: saved.id,
      chainDirty: false,
      ...(tab.sourceType === 'chain' ? { title: saved.name } : {}),
    });
    setIsSavingAsChain(false);
    setSaveAsChainName('');
    setChainSaveFeedback(t('runner.tab.savedChainToast', { name: saved.name }));
    setTimeout(() => setChainSaveFeedback(null), 2500);
  };

  const handleUpdateChainSteps = (nextSteps: ChainStepDefinition[]) => {
    if (!tab) return;
    updatePerformanceTab(tab.id, { chainSteps: nextSteps, chainDirty: true });
  };

  const handleUpdateChainStep = (stepId: string, updater: (prev: ChainStepDefinition) => ChainStepDefinition) => {
    if (!tab) return;
    updatePerformanceTab(tab.id, (prev) => ({
      ...prev,
      chainSteps: (prev.chainSteps || []).map((s) => (s.stepId === stepId ? updater(s) : s)),
      chainDirty: true,
    }));
  };

  const handleAddExtractorFromReport = (stepId: string, extractor: Omit<ChainVariableExtractor, 'id'>) => {
    const newExt: ChainVariableExtractor = {
      ...extractor,
      id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
    handleUpdateChainStep(stepId, (prev) => ({
      ...prev,
      extractors: [...(prev.extractors || []), newExt],
    }));
  };

  return {
    chainSaveFeedback,
    isSavingAsChain,
    setIsSavingAsChain,
    saveAsChainName,
    setSaveAsChainName,
    handleSaveChainToLibrary,
    handleUpdateChainSteps,
    handleUpdateChainStep,
    handleAddExtractorFromReport,
  };
}
