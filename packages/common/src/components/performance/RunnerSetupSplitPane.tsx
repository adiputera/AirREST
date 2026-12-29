/**
 * Split-pane setup body combining the sequence/pipeline column on the left with
 * mode-specific configuration, data file selector, and threshold rules on the right.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { t } from '../../i18n';
import type {
  ApiRequest,
  ChainedRunScopeMode,
  ChainStepDefinition,
  Collection,
  Environment,
  FunctionalRunnerConfig,
  OpenPerformanceTab,
  PerformanceSubMode,
  RunnerMode,
  StressTestConfig,
} from '../../types/api';
import type { PlatformAdapter } from '../../types/platform';
import { hasChainedSnapshotForStep } from '../../lib/chainSessionStore';
import { clearPerformanceTabDataRows, setPerformanceTabDataRows } from '../../lib/perfDataFile';
import { RunSequencePanel } from './RunSequencePanel';
import { LoadProfileEditor } from './LoadProfileEditor';
import { StressTestConfigPanel } from './StressTestConfigPanel';
import { FunctionalConfigPanel } from './FunctionalConfigPanel';
import { ChainStepPipelinePanel } from './ChainStepPipelinePanel';
import { ChainStepConfigPanel, type ChainConditionVariableOption } from './ChainStepConfigPanel';
import { DataFilePanel } from './DataFilePanel';
import { ThresholdRulesEditor } from './ThresholdRulesEditor';

/**
 * Props for `RunnerSetupSplitPane`.
 */
export interface RunnerSetupSplitPaneProps {
  tab: OpenPerformanceTab;
  runnerMode: RunnerMode;
  performanceSubMode: PerformanceSubMode;
  stressConfig: StressTestConfig;
  functionalConfig: FunctionalRunnerConfig;
  chainedConfig: NonNullable<OpenPerformanceTab['chainedConfig']>;
  isChainedMode: boolean;
  isFunctionalMode: boolean;
  isAnotherRunActive: boolean;
  isThisTabRunning: boolean;
  chainSteps: ChainStepDefinition[];
  selectedChainStepId: string | null;
  selectedChainStep: ChainStepDefinition | null;
  selectedChainStepLiveName?: string;
  availableConditionVariables: ChainConditionVariableOption[];
  collections: Collection[];
  openTabs: ApiRequest[];
  sourceCollection: Collection | null;
  activeEnvironment: Environment | null;
  initialItems: OpenPerformanceTab['items'];
  loopEndpoints: OpenPerformanceTab['items'];
  dataRowsInMemory: Record<string, string>[] | undefined;
  platformId: 'desktop' | 'extension' | 'android' | 'ios' | 'web';
  adapter: PlatformAdapter | null | undefined;
  onSelectChainStep: (stepId: string | null) => void;
  onUpdateChainSteps: (steps: ChainStepDefinition[]) => void;
  onUpdateChainStep: (stepId: string, updater: (prev: ChainStepDefinition) => ChainStepDefinition) => void;
  onStartChained: (options: { runMode: ChainedRunScopeMode; anchorStepId: string; sourceReportId?: string }) => void;
  onUpdateTab: (patch: Partial<OpenPerformanceTab>) => void;
  onValidationChange: (err: string | null) => void;
}

/**
 * Renders the responsive two-column setup workspace for all runner modes.
 *
 * @param props Tab state, selected chain step details, and update callbacks.
 * @return Split-pane setup element.
 */
export const RunnerSetupSplitPane: React.FC<RunnerSetupSplitPaneProps> = ({
  tab,
  runnerMode,
  performanceSubMode,
  stressConfig,
  functionalConfig,
  chainedConfig,
  isChainedMode,
  isFunctionalMode,
  isAnotherRunActive,
  isThisTabRunning,
  chainSteps,
  selectedChainStepId,
  selectedChainStep,
  selectedChainStepLiveName,
  availableConditionVariables,
  collections,
  openTabs,
  sourceCollection,
  activeEnvironment,
  initialItems,
  loopEndpoints,
  dataRowsInMemory,
  platformId,
  adapter,
  onSelectChainStep,
  onUpdateChainSteps,
  onUpdateChainStep,
  onStartChained,
  onUpdateTab,
  onValidationChange,
}) => {
  return (
    <div
      data-penulis="adiputera"
      className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden"
    >
      <div className="border-b border-line p-4 lg:col-span-5 lg:border-r lg:border-b-0 lg:overflow-hidden">
        {isChainedMode ? (
          <ChainStepPipelinePanel
            steps={chainSteps}
            selectedStepId={selectedChainStepId}
            collections={collections}
            openRequestDrafts={openTabs}
            isRunning={isAnotherRunActive || isThisTabRunning}
            hasSnapshotForStep={(stepId) =>
              hasChainedSnapshotForStep(
                tab.viewingChainedReportId,
                stepId,
                chainSteps.filter((s) => s.enabled).map((s) => s.stepId),
              )
            }
            onSelectStep={onSelectChainStep}
            onChangeSteps={onUpdateChainSteps}
            onRunUpToStep={(stepId) => onStartChained({ runMode: 'up_to', anchorStepId: stepId })}
            onRunFromStep={(stepId) =>
              onStartChained({
                runMode: 'from',
                anchorStepId: stepId,
                sourceReportId: tab.viewingChainedReportId || undefined,
              })
            }
          />
        ) : (
          <RunSequencePanel
            runnerMode={runnerMode}
            items={tab.items}
            initialItems={initialItems}
            executionMode={tab.executionMode}
            setupItemIds={tab.setupItemIds}
            setupRefresh={tab.setupRefresh}
            runInLoopScripts={tab.runInLoopScripts}
            platformId={platformId}
            sourceCollection={sourceCollection}
            onChangeItems={(items) => onUpdateTab({ items })}
            onChangeExecutionMode={(executionMode) => onUpdateTab({ executionMode })}
            onChangeSetupItemIds={(setupItemIds) => onUpdateTab({ setupItemIds })}
            onChangeSetupRefresh={(setupRefresh) => onUpdateTab({ setupRefresh })}
            onChangeRunInLoopScripts={(runInLoopScripts) => onUpdateTab({ runInLoopScripts })}
          />
        )}
      </div>

      <div className="space-y-4 p-4 lg:col-span-7 lg:overflow-y-auto">
        {isChainedMode ? (
          <ChainStepConfigPanel
            key={tab.id}
            selectedStep={selectedChainStep}
            selectedStepLiveName={selectedChainStepLiveName}
            config={chainedConfig}
            dataFile={tab.dataFile}
            activeEnvironmentName={activeEnvironment?.name || null}
            availableConditionVariables={availableConditionVariables}
            platformId={platformId}
            onUpdateStep={onUpdateChainStep}
            onChangeConfig={(nextCfg) => onUpdateTab({ chainedConfig: nextCfg, chainDirty: true })}
            onValidationChange={onValidationChange}
          />
        ) : isFunctionalMode ? (
          <FunctionalConfigPanel
            key={tab.id}
            config={functionalConfig}
            selectedRequestCount={(tab.items || []).filter((it) => it.selected).length}
            dataFile={tab.dataFile}
            activeEnvironmentName={activeEnvironment?.name || null}
            platformId={platformId}
            onChange={(nextCfg) => onUpdateTab({ functionalConfig: nextCfg })}
            onValidationChange={onValidationChange}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3.5 py-2">
              <div className="text-xs font-semibold text-tx-primary">{t('runner.tab.testModeLabel')}</div>
              <div className="flex rounded-lg border border-line bg-element p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={isThisTabRunning}
                  onClick={() => onUpdateTab({ performanceSubMode: 'load', stressConfig })}
                  className={`rounded-md px-2.5 py-0.5 font-semibold transition cursor-pointer ${
                    performanceSubMode === 'load'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('runner.tab.loadTestMode')}
                </button>
                <button
                  type="button"
                  disabled={isThisTabRunning}
                  onClick={() => onUpdateTab({ performanceSubMode: 'stress', stressConfig })}
                  className={`rounded-md px-2.5 py-0.5 font-semibold transition cursor-pointer ${
                    performanceSubMode === 'stress'
                      ? 'bg-rose-500 text-white shadow-xs'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('runner.tab.stressTestMode')}
                </button>
              </div>
            </div>

            {performanceSubMode === 'stress' ? (
              <StressTestConfigPanel
                key={`${tab.id}:stress`}
                config={stressConfig}
                network={tab.network}
                platformId={platformId}
                onChangeConfig={(nextStress) => onUpdateTab({ stressConfig: nextStress })}
                onChangeNetwork={(network) => onUpdateTab({ network })}
                onValidationChange={onValidationChange}
              />
            ) : (
              <LoadProfileEditor
                key={`${tab.id}:load`}
                loadProfile={tab.loadProfile}
                network={tab.network}
                platformId={platformId}
                onChangeLoadProfile={(loadProfile) => onUpdateTab({ loadProfile })}
                onChangeNetwork={(network) => onUpdateTab({ network })}
                onValidationChange={onValidationChange}
              />
            )}
          </div>
        )}

        <DataFilePanel
          runnerMode={isChainedMode ? 'functional' : runnerMode}
          platformId={platformId}
          dataFile={tab.dataFile}
          hasRowsInMemory={Boolean(dataRowsInMemory && dataRowsInMemory.length > 0)}
          onSelectNativeFile={
            adapter?.capabilities?.supportsNativeFileSystem && adapter.openFile
              ? () =>
                  adapter.openFile({
                    filters: [{ name: t('runner.tab.filterDataFile'), extensions: ['csv', 'json'] }],
                  })
              : undefined
          }
          onChangeDataFile={(meta, rows, rawRows) => {
            setPerformanceTabDataRows(tab.id, rows, rawRows);
            onUpdateTab({
              dataFile: meta,
              ...(isFunctionalMode && rows.length > 0
                ? { functionalConfig: { ...functionalConfig, iterations: rows.length } }
                : {}),
              ...(isChainedMode && rows.length > 0
                ? { chainedConfig: { ...chainedConfig, iterations: rows.length } }
                : {}),
            });
          }}
          onChangeReadMode={(readMode) => {
            if (!tab.dataFile) return;
            onUpdateTab({ dataFile: { ...tab.dataFile, readMode } });
          }}
          onClearDataFile={() => {
            clearPerformanceTabDataRows(tab.id);
            onUpdateTab({ dataFile: undefined });
          }}
        />

        {!isFunctionalMode && !isChainedMode && (
          <ThresholdRulesEditor
            thresholds={tab.thresholds}
            loopEndpoints={loopEndpoints}
            onChange={(thresholds) => onUpdateTab({ thresholds })}
          />
        )}
      </div>
    </div>
  );
};
