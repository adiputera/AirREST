import React, { useState } from 'react';
import { AlertTriangle, Check, Link2 } from 'lucide-react';
import type { Collection, SavedChain } from '../../types/api';
import { t } from '../../i18n';

interface SessionOnlyReportBannerProps {
  reason?: string;
  availableCollections: Collection[];
  onAttachToCollection?: (collection: Collection) => void;
  availableChains?: SavedChain[];
  onAttachToChain?: (chain: SavedChain) => void;
}

export const SessionOnlyReportBanner: React.FC<SessionOnlyReportBannerProps> = ({
  reason,
  availableCollections,
  onAttachToCollection,
  availableChains = [],
  onAttachToChain,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const attachTargets = [
    ...(onAttachToChain
      ? availableChains.map((ch) => ({
          value: `chain:${ch.id}`,
          label: t('runner.sessionOnly.attachChainPrefix', { name: ch.name }),
          kind: 'chain' as const,
          chain: ch,
        }))
      : []),
    ...(onAttachToCollection
      ? availableCollections.map((c) => ({
          value: `col:${c.id}`,
          label:
            availableChains.length > 0 && onAttachToChain
              ? t('runner.sessionOnly.attachCollectionPrefix', { name: c.name })
              : c.name,
          kind: 'col' as const,
          col: c,
        }))
      : []),
  ];
  const [selectedTargetValue, setSelectedTargetValue] = useState<string>(
    () => attachTargets[0]?.value || ''
  );

  const handleConfirmAttach = () => {
    const chosen = attachTargets.find((t) => t.value === selectedTargetValue) || attachTargets[0];
    if (!chosen) return;
    setPickerOpen(false);
    if (chosen.kind === 'chain' && onAttachToChain) {
      onAttachToChain(chosen.chain);
    } else if (chosen.kind === 'col' && onAttachToCollection) {
      onAttachToCollection(chosen.col);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 shrink-0">
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
          <div className="min-w-0">
            <div className="font-semibold">
              {t('runner.sessionOnly.title')}
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-200/90">
              {t('runner.sessionOnly.body', { reasonPrefix: reason ? `${reason} ` : '' })}
            </p>
          </div>
        </div>

        {attachTargets.length > 0 && (
          <div className="shrink-0">
            {!pickerOpen ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedTargetValue(attachTargets[0]?.value || '');
                  setPickerOpen(true);
                }}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-amber-500/45 bg-surface px-2.5 text-[11px] font-semibold text-amber-700 dark:text-amber-200 hover:bg-amber-500/15 transition"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>
                  {onAttachToChain && availableChains.length > 0
                    ? t('runner.sessionOnly.attachChainOrCollection')
                    : t('runner.sessionOnly.attachCollection')}
                </span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={selectedTargetValue || attachTargets[0]?.value || ''}
                  onChange={(e) => setSelectedTargetValue(e.target.value)}
                  className="h-7 max-w-[220px] rounded-lg border border-amber-500/45 bg-surface px-2 text-[11px] text-tx-primary focus:outline-none focus:ring-1 focus:ring-amber-500"
                  aria-label={t('runner.sessionOnly.chooseTargetAria')}
                >
                  {attachTargets.map((target) => (
                    <option key={target.value} value={target.value}>
                      {target.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleConfirmAttach}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-amber-600 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-500 transition"
                >
                  <Check className="h-3 w-3" />
                  <span>{t('runner.sessionOnly.attachAndSave')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="h-7 rounded-lg px-2 text-[11px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
                >
                  {t('common.actions.cancel')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
