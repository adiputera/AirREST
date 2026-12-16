import React from 'react';
import { Database, Cloud, Shield, Zap, Users, Check, ArrowRight, X } from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { useProductPolicy } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';

interface ModeSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCloud: () => void;
}

export const ModeSelectorModal: React.FC<ModeSelectorModalProps> = ({
  isOpen,
  onClose,
  onSelectCloud,
}) => {
  const productPolicy = useProductPolicy();
  const setWorkspaceMode = useApiStore((state) => state.setWorkspaceMode);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  useBackHandler(isOpen, onClose, 20);

  if (!isOpen) return null;

  const handleSelectOffline = () => {
    setWorkspaceMode('offline');
    onClose();
  };

  const handleSelectCloud = () => {
    onClose();
    onSelectCloud();
  };

  return (
    <div data-modal="true" role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-in fade-in duration-150">
      <div className="relative max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line-strong bg-card p-4 shadow-2xl shadow-black/80 md:p-6">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition"
          title={t('modeSelector.dismissTitle')}
        >
          <X className="h-4 w-4" />
        </button>

        {/* Header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-400 mb-2">
            {t('modeSelector.badge')}
          </div>
          <h2 className="text-xl font-bold text-tx-primary tracking-tight">
            {t('modeSelector.title')}
          </h2>
          <p className="text-xs text-tx-muted mt-1 max-w-md mx-auto">
            {productPolicy.workspace.offline && productPolicy.workspace.cloud
              ? t('modeSelector.subtitleBoth')
              : t('modeSelector.subtitleSingle')}
          </p>
        </div>

        {/* Options Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card 1: Offline Mode */}
          {productPolicy.workspace.offline !== false && (
          <div
            onClick={handleSelectOffline}
            className={`group relative flex flex-col justify-between rounded-xl border p-5 cursor-pointer transition-all duration-200 ${
              workspaceMode === 'offline'
                ? 'border-sky-500 bg-sky-950/20 shadow-md shadow-sky-500/10'
                : 'border-line bg-element/40 hover:border-line-strong hover:bg-element/80'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-element text-sky-400 group-hover:scale-105 transition">
                  <Database className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20">
                  {t('modeSelector.offline.badge')}
                </span>
              </div>

              <h3 className="text-sm font-semibold text-tx-primary flex items-center gap-1.5">
                {t('modeSelector.offline.title')}
                {workspaceMode === 'offline' && <Check className="h-4 w-4 text-sky-400" />}
              </h3>
              <p className="text-xs text-tx-muted mt-1.5 leading-relaxed">
                {t('modeSelector.offline.description')}
              </p>

              <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-[11px] text-tx-secondary">
                <div className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span>{t('modeSelector.offline.featureLaunch')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>{t('modeSelector.offline.featurePrivacy')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Database className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span>{t('modeSelector.offline.featurePostman')}</span>
                </div>
              </div>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                handleSelectOffline();
              }}
              className="mt-5 w-full flex items-center justify-center gap-1.5 rounded-lg border border-line bg-element py-2 text-xs font-semibold text-tx-secondary group-hover:bg-hover group-hover:text-tx-primary transition"
            >
              <span>{t('modeSelector.offline.action')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          )}

          {/* Card 2: Cloud Sync Mode */}
          {productPolicy.workspace.cloud && (
          <div
            onClick={handleSelectCloud}
            className={`group relative flex flex-col justify-between rounded-xl border p-5 cursor-pointer transition-all duration-200 ${
              workspaceMode === 'cloud'
                ? 'border-indigo-500 bg-indigo-950/20 shadow-md shadow-indigo-500/10'
                : 'border-line bg-element/40 hover:border-line-strong hover:bg-element/80'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-sky-600 to-indigo-600 text-white shadow-md shadow-sky-500/20 group-hover:scale-105 transition">
                  <Cloud className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-400 border border-indigo-500/20">
                  {t('modeSelector.cloud.badge')}
                </span>
              </div>

              <h3 className="text-sm font-semibold text-tx-primary flex items-center gap-1.5">
                {t('modeSelector.cloud.title')}
                {workspaceMode === 'cloud' && <Check className="h-4 w-4 text-indigo-400" />}
              </h3>
              <p className="text-xs text-tx-muted mt-1.5 leading-relaxed">
                {t('modeSelector.cloud.description')}
              </p>

              <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-[11px] text-tx-secondary">
                <div className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                  <span>{t('modeSelector.cloud.featureRbac')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Cloud className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span>{t('modeSelector.cloud.featureSync')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span>{t('modeSelector.cloud.featureSession')}</span>
                </div>
              </div>
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                handleSelectCloud();
              }}
              className="mt-5 w-full flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-600 to-indigo-600 py-2 text-xs font-semibold text-white shadow-md shadow-sky-500/20 hover:from-sky-500 hover:to-indigo-500 transition"
            >
              <span>{t('modeSelector.cloud.action')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          )}
        </div>

        {/* Footer Note */}
        <p className="text-center text-[11px] text-tx-faint mt-5">
          {t('modeSelector.footerNote')}
        </p>
      </div>
    </div>
  );
};
