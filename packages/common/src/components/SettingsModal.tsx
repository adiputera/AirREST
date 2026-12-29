import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  FileKey2,
  FolderOpen,
  GlobeLock,
  Info,
  Network,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { usePlatformAdapter } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import { formatAppVersionBadge, getAppVersion } from '../lib/appVersion';
import { MAX_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '../lib/fetcher';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';
import type {
  AndroidUpdaterStatusSnapshot,
  DesktopUpdaterStatusSnapshot,
  ProxyProtocol,
} from '../types/platform';
import { SettingsUpdatesTab } from './settings/SettingsUpdatesTab';
import { SettingsAndroidUpdatesTab } from './settings/SettingsAndroidUpdatesTab';

export interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: 'certificates' | 'proxy' | 'defaults' | 'updates';
  onClose: () => void;
  onOpenCookies?: () => void;
}

function basename(p?: string): string {
  if (!p) return '';
  return p.split(/[/\\]/).pop() || p;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'certificates',
  onClose,
  onOpenCookies,
}) => {
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const adapter = usePlatformAdapter();

  const proxySettings = activeStore((s) => s.proxySettings);
  const hasProxyPassword = activeStore((s) => s.hasProxyPassword);
  const clientCertificates = activeStore((s) => s.clientCertificates);
  const requestDefaults = activeStore((s) => s.requestDefaults);
  const updateProxySettings = activeStore((s) => s.updateProxySettings);
  const addClientCertificate = activeStore((s) => s.addClientCertificate);
  const updateClientCertificate = activeStore((s) => s.updateClientCertificate);
  const removeClientCertificate = activeStore((s) => s.removeClientCertificate);
  const updateRequestDefaults = activeStore((s) => s.updateRequestDefaults);

  const isDesktopNative = adapter?.platformId === 'desktop';
  const isAndroidNative = adapter?.platformId === 'android';
  const isIosNative = adapter?.platformId === 'ios';
  const isMobileNative = isAndroidNative || isIosNative;
  const desktopUpdater = isDesktopNative && adapter?.capabilities?.supportsAutoUpdate
    ? adapter.desktopUpdater
    : undefined;
  const androidUpdater = isAndroidNative ? adapter?.androidUpdater : undefined;
  const supportsUpdatesTab = Boolean(desktopUpdater || androidUpdater);
  const appVersionBadge = formatAppVersionBadge(getAppVersion());
  const resolveAllowedInitialTab = (): 'certificates' | 'proxy' | 'defaults' | 'updates' => {
    if (isMobileNative && (initialTab === 'certificates' || initialTab === 'proxy')) {
      return 'defaults';
    }
    if (initialTab === 'updates' && !supportsUpdatesTab) {
      return isMobileNative ? 'defaults' : 'certificates';
    }
    return initialTab;
  };

  const [activeTab, setActiveTab] = useState<'certificates' | 'proxy' | 'defaults' | 'updates'>(resolveAllowedInitialTab);
  const [certHost, setCertHost] = useState('');
  const [certPort, setCertPort] = useState('');
  const [certPath, setCertPath] = useState('');
  const [keyPath, setKeyPath] = useState('');
  const [caCertPath, setCaCertPath] = useState('');
  const [certLabel, setCertLabel] = useState('');
  const [certError, setCertError] = useState<string | null>(null);
  const [certSuccess, setCertSuccess] = useState<string | null>(null);
  const [isValidatingCert, setIsValidatingCert] = useState(false);

  const [proxyEnabled, setProxyEnabled] = useState(false);
  const [proxyProtocol, setProxyProtocol] = useState<ProxyProtocol>('http');
  const [proxyHost, setProxyHost] = useState('');
  const [proxyPort, setProxyPort] = useState('8080');
  const [proxyAuthEnabled, setProxyAuthEnabled] = useState(false);
  const [proxyUsername, setProxyUsername] = useState('');
  const [proxyPasswordInput, setProxyPasswordInput] = useState('');
  const [showProxyPassword, setShowProxyPassword] = useState(false);
  const [clearSavedPassword, setClearSavedPassword] = useState(false);
  const [proxyBypassText, setProxyBypassText] = useState('localhost, 127.0.0.1');
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [proxySavedNotice, setProxySavedNotice] = useState<string | null>(null);

  const [defaultTimeoutInput, setDefaultTimeoutInput] = useState('');
  const [defaultFollowRedirects, setDefaultFollowRedirects] = useState(true);
  const [defaultIgnoreSsl, setDefaultIgnoreSsl] = useState(false);
  const [defaultsSavedNotice, setDefaultsSavedNotice] = useState<string | null>(null);
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState<boolean>(() =>
    desktopUpdater ? desktopUpdater.getAutoUpdateEnabled() : true
  );
  const [updaterSnapshot, setUpdaterSnapshot] = useState<DesktopUpdaterStatusSnapshot>(() =>
    desktopUpdater ? desktopUpdater.getStatusSnapshot() : { phase: 'idle' }
  );
  const [androidUpdaterSnapshot, setAndroidUpdaterSnapshot] = useState<AndroidUpdaterStatusSnapshot>(() =>
    androidUpdater ? androidUpdater.getStatusSnapshot() : { phase: 'idle' }
  );

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(
      isMobileNative && (initialTab === 'certificates' || initialTab === 'proxy')
        ? 'defaults'
        : initialTab === 'updates' && !supportsUpdatesTab
          ? (isMobileNative ? 'defaults' : 'certificates')
          : initialTab
    );
    setCertError(null);
    setCertSuccess(null);
    setProxyError(null);
    setProxySavedNotice(null);
    setDefaultsSavedNotice(null);
    setProxyEnabled(Boolean(proxySettings?.enabled));
    setProxyProtocol(proxySettings?.protocol === 'https' ? 'https' : 'http');
    setProxyHost(proxySettings?.host || '');
    setProxyPort(String(proxySettings?.port || 8080));
    setProxyAuthEnabled(Boolean(proxySettings?.authEnabled));
    setProxyUsername(proxySettings?.username || '');
    setProxyPasswordInput('');
    setShowProxyPassword(false);
    setClearSavedPassword(false);
    setProxyBypassText((proxySettings?.bypassList || ['localhost', '127.0.0.1']).join(', '));
    setDefaultTimeoutInput(
      typeof requestDefaults?.timeoutMs === 'number' ? String(requestDefaults.timeoutMs) : ''
    );
    setDefaultFollowRedirects(requestDefaults?.followRedirects !== false);
    setDefaultIgnoreSsl(Boolean(requestDefaults?.ignoreSslErrors));
    if (desktopUpdater) {
      setAutoUpdateEnabled(desktopUpdater.getAutoUpdateEnabled());
      setUpdaterSnapshot(desktopUpdater.getStatusSnapshot());
    }
    if (androidUpdater) {
      setAndroidUpdaterSnapshot(androidUpdater.getStatusSnapshot());
    }
  }, [
    isOpen,
    initialTab,
    proxySettings,
    requestDefaults,
    supportsUpdatesTab,
    desktopUpdater,
    androidUpdater,
    isMobileNative,
  ]);

  useEffect(() => {
    if (!isOpen || !desktopUpdater) return;
    setUpdaterSnapshot(desktopUpdater.getStatusSnapshot());
    return desktopUpdater.subscribeStatus((snapshot) => {
      setUpdaterSnapshot(snapshot);
    });
  }, [isOpen, desktopUpdater]);

  useEffect(() => {
    if (!isOpen || !androidUpdater) return;
    setAndroidUpdaterSnapshot(androidUpdater.getStatusSnapshot());
    return androidUpdater.subscribeStatus((snapshot) => {
      setAndroidUpdaterSnapshot(snapshot);
    });
  }, [isOpen, androidUpdater]);

  if (!isOpen) return null;

  const supportsCerts = Boolean(adapter?.capabilities?.supportsClientCertificates);
  const supportsProxy = Boolean(adapter?.capabilities?.supportsCustomProxy);
  const supportsManualRedirects = Boolean(adapter?.capabilities?.supportsManualRedirectResponse);
  const supportsIgnoreSslErrors = Boolean(adapter?.capabilities?.supportsIgnoreSslErrors);

  const handleSaveRequestDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    setDefaultsSavedNotice(null);
    const trimmed = defaultTimeoutInput.trim();
    let parsedTimeout: number | undefined = undefined;
    if (trimmed !== '') {
      const n = Number(trimmed);
      if (Number.isFinite(n)) {
        const t = Math.trunc(n);
        parsedTimeout = t <= 0 ? 0 : Math.min(MAX_REQUEST_TIMEOUT_MS, t);
      }
    }
    await updateRequestDefaults({
      timeoutMs: parsedTimeout,
      followRedirects: defaultFollowRedirects,
      ignoreSslErrors: defaultIgnoreSsl,
    });
    setDefaultsSavedNotice(t('settings.defaults.savedNotice'));
  };

  const pickPemFile = async (setter: (path: string) => void) => {
    if (!adapter?.pickFilePath) {
      setCertError(t('settings.certs.desktopFilePickerOnly'));
      return;
    }
    const picked = await adapter.pickFilePath({
      filters: [{ name: t('settings.certs.fileFilterName'), extensions: ['pem', 'crt', 'cer', 'key'] }],
    });
    if (picked) {
      setter(picked);
      setCertError(null);
    }
  };

  const handleAddCert = async (e: React.FormEvent) => {
    e.preventDefault();
    setCertError(null);
    setCertSuccess(null);

    const trimmedHost = certHost.trim();
    const parsedPort = certPort.trim() ? Number(certPort.trim()) : undefined;
    if (parsedPort !== undefined && (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535)) {
      setCertError(t('settings.certs.invalidPort'));
      return;
    }

    if (adapter?.validateClientCertificate) {
      setIsValidatingCert(true);
      try {
        await adapter.validateClientCertificate({
          certPath: certPath.trim(),
          keyPath: keyPath.trim(),
          ...(caCertPath.trim() ? { caCertPath: caCertPath.trim() } : {}),
        });
      } catch (err) {
        setIsValidatingCert(false);
        setCertError(err instanceof Error ? err.message : String(err));
        return;
      }
      setIsValidatingCert(false);
    }

    const res = await addClientCertificate({
      host: trimmedHost,
      ...(parsedPort ? { port: parsedPort } : {}),
      enabled: true,
      certPath: certPath.trim(),
      keyPath: keyPath.trim(),
      ...(caCertPath.trim() ? { caCertPath: caCertPath.trim() } : {}),
      ...(certLabel.trim() ? { label: certLabel.trim() } : {}),
    });

    if (!res.success) {
      setCertError(res.error || t('settings.certs.addError'));
      return;
    }

    setCertHost('');
    setCertPort('');
    setCertPath('');
    setKeyPath('');
    setCaCertPath('');
    setCertLabel('');
    setCertSuccess(t('settings.certs.addSuccess'));
  };

  const handleSaveProxy = async (e: React.FormEvent) => {
    e.preventDefault();
    setProxyError(null);
    setProxySavedNotice(null);

    const bypassList = proxyBypassText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await updateProxySettings(
      {
        enabled: proxyEnabled,
        protocol: proxyProtocol,
        host: proxyHost.trim(),
        port: Number(proxyPort),
        authEnabled: proxyAuthEnabled,
        username: proxyUsername.trim(),
        bypassList,
      },
      clearSavedPassword
        ? { clearPassword: true }
        : proxyPasswordInput.length > 0
          ? { password: proxyPasswordInput }
          : undefined
    );

    if (!res.success) {
      setProxyError(res.error || t('settings.proxy.invalidError'));
      return;
    }

    setProxyPasswordInput('');
    setClearSavedPassword(false);
    setProxySavedNotice(t('settings.proxy.savedNotice'));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.title')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full max-w-3xl max-h-[88vh] rounded-2xl border border-line bg-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-line bg-element/40">
          <div className="flex items-center gap-2.5 min-w-0">
            <Settings className="h-4 w-4 text-sky-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-tx-primary">{t('settings.title')}</h2>
              <p className="text-[11px] text-tx-muted truncate sm:whitespace-normal">
                {isMobileNative
                  ? t('settings.subtitle.android')
                  : t('settings.subtitle.default')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenCookies && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCookies();
                }}
                className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer whitespace-nowrap"
              >
                {t('settings.actions.manageCookies')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
              aria-label={t('settings.actions.close')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-4 sm:px-5 pt-2.5 border-b border-line bg-element/20 overflow-x-auto whitespace-nowrap">
          {!isMobileNative && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('certificates')}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer shrink-0 ${
                  activeTab === 'certificates'
                    ? 'border-sky-500 text-sky-500'
                    : 'border-transparent text-tx-muted hover:text-tx-primary'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t('settings.tabs.certificates')}</span>
                {(clientCertificates?.length || 0) > 0 && (
                  <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-500">
                    {clientCertificates.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('proxy')}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer shrink-0 ${
                  activeTab === 'proxy'
                    ? 'border-sky-500 text-sky-500'
                    : 'border-transparent text-tx-muted hover:text-tx-primary'
                }`}
              >
                <Network className="h-3.5 w-3.5" />
                <span>{t('settings.tabs.proxy')}</span>
                {proxySettings?.enabled && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title={t('settings.tabs.proxyActiveTitle')} />
                )}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('defaults')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer shrink-0 ${
              activeTab === 'defaults'
                ? 'border-sky-500 text-sky-500'
                : 'border-transparent text-tx-muted hover:text-tx-primary'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>{t('settings.tabs.defaults')}</span>
            {(requestDefaults?.timeoutMs !== undefined ||
              requestDefaults?.followRedirects === false ||
              (supportsIgnoreSslErrors && requestDefaults?.ignoreSslErrors)) && (
              <span className="h-1.5 w-1.5 rounded-full bg-sky-500" title={t('settings.tabs.defaultsActiveTitle')} />
            )}
          </button>
          {supportsUpdatesTab && (
            <button
              type="button"
              onClick={() => setActiveTab('updates')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer shrink-0 ${
                activeTab === 'updates'
                  ? 'border-sky-500 text-sky-500'
                  : 'border-transparent text-tx-muted hover:text-tx-primary'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('settings.tabs.updates')}</span>
              {(updaterSnapshot.phase === 'available' ||
                updaterSnapshot.phase === 'downloading' ||
                updaterSnapshot.phase === 'ready' ||
                androidUpdaterSnapshot.phase === 'available') && (
                <span className="h-1.5 w-1.5 rounded-full bg-sky-500" title={t('settings.tabs.updatesStatusTitle')} />
              )}
            </button>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'certificates' && (
            <>
              <div className="flex items-start gap-2 rounded-xl border border-line bg-element/40 p-3 text-xs text-tx-secondary">
                <GlobeLock className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-tx-primary">
                    {t('settings.certs.bannerTitle')}
                  </div>
                  <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                    {t('settings.certs.bannerBody')}
                  </p>
                </div>
              </div>

              {(!isDesktopNative || !supportsCerts) && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{tRich('settings.certs.browserNotice')}</span>
                </div>
              )}

              {/* Existing Rules */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-tx-secondary">{t('settings.certs.configuredTitle')}</h3>
                {(clientCertificates || []).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-tx-muted">
                    {t('settings.certs.empty')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {clientCertificates.map((rule) => (
                      <div
                        key={rule.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-element/30 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) => void updateClientCertificate(rule.id, { enabled: e.target.checked })}
                            className="rounded border-line cursor-pointer"
                            title={t('settings.certs.toggleTitle')}
                          />
                          <FileKey2 className="h-4 w-4 text-sky-500 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-tx-primary truncate">
                              <span className="font-mono">{rule.host}{rule.port ? `:${rule.port}` : ''}</span>
                              {rule.label && (
                                <span className="rounded bg-card border border-line px-1.5 py-0.2 text-[10px] text-tx-muted">
                                  {rule.label}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-tx-muted truncate" title={`${rule.certPath} | ${rule.keyPath}`}>
                              CRT: {basename(rule.certPath)} · KEY: {basename(rule.keyPath)}
                              {rule.caCertPath ? ` · CA: ${basename(rule.caCertPath)}` : ''}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void removeClientCertificate(rule.id)}
                          className="rounded-lg p-1.5 text-tx-muted hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                          title={t('settings.certs.removeTitle')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add Certificate Form */}
              <form onSubmit={handleAddCert} className="space-y-3 rounded-xl border border-line bg-element/20 p-4">
                <h3 className="text-xs font-semibold text-tx-primary">{t('settings.certs.addTitle')}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.certs.hostLabel')}</label>
                    <input
                      type="text"
                      value={certHost}
                      onChange={(e) => setCertHost(e.target.value)}
                      placeholder={t('settings.certs.hostPlaceholder')}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.certs.portLabel')}</label>
                    <input
                      type="text"
                      value={certPort}
                      onChange={(e) => setCertPort(e.target.value)}
                      placeholder={t('settings.certs.portPlaceholder')}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.certs.certFileLabel')}</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={certPath}
                        onChange={(e) => setCertPath(e.target.value)}
                        placeholder={t('settings.certs.certFilePlaceholder')}
                        className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void pickPemFile(setCertPath)}
                        className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer shrink-0"
                        title={t('settings.certs.certFileTitle')}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.certs.keyFileLabel')}</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={keyPath}
                        onChange={(e) => setKeyPath(e.target.value)}
                        placeholder={t('settings.certs.keyFilePlaceholder')}
                        className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void pickPemFile(setKeyPath)}
                        className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer shrink-0"
                        title={t('settings.certs.keyFileTitle')}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.certs.caFileLabel')}</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={caCertPath}
                        onChange={(e) => setCaCertPath(e.target.value)}
                        placeholder={t('settings.certs.caFilePlaceholder')}
                        className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void pickPemFile(setCaCertPath)}
                        className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer shrink-0"
                        title={t('settings.certs.caFileTitle')}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.certs.labelLabel')}</label>
                    <input
                      type="text"
                      value={certLabel}
                      onChange={(e) => setCertLabel(e.target.value)}
                      placeholder={t('settings.certs.labelPlaceholder')}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                {certError && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                    {certError}
                  </div>
                )}
                {certSuccess && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
                    <Check className="h-3.5 w-3.5" />
                    <span>{certSuccess}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isValidatingCert}
                    className="flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3.5 py-1.5 text-xs font-medium text-white transition cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isValidatingCert ? t('settings.certs.validating') : t('settings.certs.submit')}</span>
                  </button>
                </div>
              </form>
            </>
          )}

          {activeTab === 'proxy' && (
            <form onSubmit={handleSaveProxy} className="space-y-4">
              <div className="flex items-start gap-2 rounded-xl border border-line bg-element/40 p-3 text-xs text-tx-secondary">
                <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-tx-primary">{t('settings.proxy.bannerTitle')}</div>
                  <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                    {t('settings.proxy.bannerBody')}
                  </p>
                </div>
              </div>

              {(!isDesktopNative || !supportsProxy) && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{tRich('settings.proxy.browserNotice')}</span>
                </div>
              )}

              <label className="flex items-center justify-between rounded-xl border border-line bg-element/30 px-3.5 py-2.5 text-xs cursor-pointer">
                <div>
                  <div className="font-medium text-tx-primary">{t('settings.proxy.enableTitle')}</div>
                  <div className="text-[11px] text-tx-muted">{t('settings.proxy.enableSubtitle')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={proxyEnabled}
                  onChange={(e) => setProxyEnabled(e.target.checked)}
                  className="rounded border-line cursor-pointer"
                />
              </label>

              <div className={`space-y-3 ${!proxyEnabled ? 'opacity-60' : ''}`}>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.proxy.protocolLabel')}</label>
                    <select
                      value={proxyProtocol}
                      onChange={(e) => setProxyProtocol(e.target.value as ProxyProtocol)}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    >
                      <option value="http">{t('settings.proxy.protocolHttp')}</option>
                      <option value="https">{t('settings.proxy.protocolHttps')}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.proxy.hostLabel')}</label>
                    <input
                      type="text"
                      value={proxyHost}
                      onChange={(e) => setProxyHost(e.target.value)}
                      placeholder={t('settings.proxy.hostPlaceholder')}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">{t('settings.proxy.portLabel')}</label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={proxyPort}
                      onChange={(e) => setProxyPort(e.target.value)}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-tx-primary cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={proxyAuthEnabled}
                    onChange={(e) => setProxyAuthEnabled(e.target.checked)}
                    className="rounded border-line cursor-pointer"
                  />
                  <span>{t('settings.proxy.authLabel')}</span>
                </label>

                {proxyAuthEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-line bg-element/20 p-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-tx-secondary">{t('settings.proxy.usernameLabel')}</label>
                      <input
                        type="text"
                        value={proxyUsername}
                        onChange={(e) => setProxyUsername(e.target.value)}
                        placeholder={t('settings.proxy.usernamePlaceholder')}
                        className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-tx-secondary">{t('settings.proxy.passwordLabel')}</label>
                        {hasProxyPassword && !clearSavedPassword && (
                          <button
                            type="button"
                            onClick={() => {
                              setClearSavedPassword(true);
                              setProxyPasswordInput('');
                            }}
                            className="text-[10px] text-rose-500 hover:underline cursor-pointer"
                          >
                            {t('settings.proxy.clearPassword')}
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showProxyPassword ? 'text' : 'password'}
                          value={proxyPasswordInput}
                          onChange={(e) => {
                            setProxyPasswordInput(e.target.value);
                            setClearSavedPassword(false);
                          }}
                          placeholder={
                            clearSavedPassword
                              ? t('settings.proxy.passwordPlaceholderCleared')
                              : hasProxyPassword
                                ? t('settings.proxy.passwordPlaceholderSaved')
                                : t('settings.proxy.passwordPlaceholderEmpty')
                          }
                          className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 pr-8 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProxyPassword((p) => !p)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-tx-muted hover:text-tx-primary cursor-pointer"
                          tabIndex={-1}
                        >
                          {showProxyPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-tx-secondary">{t('settings.proxy.bypassLabel')}</label>
                  <textarea
                    rows={2}
                    value={proxyBypassText}
                    onChange={(e) => setProxyBypassText(e.target.value)}
                    placeholder={t('settings.proxy.bypassPlaceholder')}
                    className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-mono text-tx-primary focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              {proxyError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                  {proxyError}
                </div>
              )}
              {proxySavedNotice && (
                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
                  <Check className="h-3.5 w-3.5" />
                  <span>{proxySavedNotice}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-1.5 text-xs font-medium text-white transition cursor-pointer"
                >
                  {t('settings.proxy.submit')}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'defaults' && (
            <form onSubmit={handleSaveRequestDefaults} className="space-y-4">
              <div className="flex items-start gap-2 rounded-xl border border-line bg-element/40 p-3 text-xs text-tx-secondary">
                <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-tx-primary">
                    {t('settings.defaults.bannerTitle')}
                  </div>
                  <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                    {t('settings.defaults.bannerBody')}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-3.5 space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 max-w-md">
                    <label htmlFor="global-default-timeout" className="font-semibold text-tx-primary block">
                      {t('settings.defaults.timeoutLabel')}
                    </label>
                    <p className="text-[11px] text-tx-muted">
                      {tRich(
                        'settings.defaults.timeoutHelp',
                        {
                          defaultTimeoutMs: REQUEST_TIMEOUT_MS.toLocaleString(),
                          maxTimeoutMs: MAX_REQUEST_TIMEOUT_MS.toLocaleString(),
                        },
                        {
                          code: (c) => <code className="font-mono">{c}</code>,
                        },
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="global-default-timeout"
                      type="number"
                      min={0}
                      max={MAX_REQUEST_TIMEOUT_MS}
                      step={500}
                      value={defaultTimeoutInput}
                      onChange={(e) => {
                        setDefaultTimeoutInput(e.target.value);
                        setDefaultsSavedNotice(null);
                      }}
                      placeholder={t('settings.defaults.timeoutPlaceholder', {
                        defaultTimeoutMs: REQUEST_TIMEOUT_MS,
                      })}
                      className="w-36 rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
                    />
                    {defaultTimeoutInput.trim() !== '' && (
                      <button
                        type="button"
                        onClick={() => {
                          setDefaultTimeoutInput('');
                          setDefaultsSavedNotice(null);
                        }}
                        className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
                      >
                        {t('settings.common.reset')}
                      </button>
                    )}
                  </div>
                </div>

                <div className="border-t border-line pt-3.5 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 max-w-md">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-tx-primary">{t('settings.defaults.followRedirectsLabel')}</span>
                      {!supportsManualRedirects && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          {t('settings.common.nativeAppOnly')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-tx-muted">
                      {supportsManualRedirects
                        ? t('settings.defaults.followRedirectsHelpSupported')
                        : t('settings.defaults.followRedirectsHelpUnsupported')}
                    </p>
                  </div>
                  <label className={`inline-flex items-center gap-2 ${!supportsManualRedirects ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      disabled={!supportsManualRedirects}
                      checked={defaultFollowRedirects}
                      onChange={(e) => {
                        setDefaultFollowRedirects(e.target.checked);
                        setDefaultsSavedNotice(null);
                      }}
                      className="h-4 w-4 rounded border-line bg-card text-sky-500 accent-sky-500"
                    />
                    <span className="text-tx-secondary font-medium">
                      {defaultFollowRedirects ? t('settings.common.on') : t('settings.common.off')}
                    </span>
                  </label>
                </div>

                <div className="border-t border-line pt-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-md">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-tx-primary">{t('settings.defaults.ignoreSslLabel')}</span>
                        {!supportsIgnoreSslErrors && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            {t('settings.common.nativeAppOnly')}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-tx-muted">
                        {supportsIgnoreSslErrors
                          ? t('settings.defaults.ignoreSslHelpSupported')
                          : t('settings.defaults.ignoreSslHelpUnsupported')}
                      </p>
                    </div>
                    <label className={`inline-flex items-center gap-2 ${!supportsIgnoreSslErrors ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={!supportsIgnoreSslErrors}
                        checked={supportsIgnoreSslErrors && defaultIgnoreSsl}
                        onChange={(e) => {
                          setDefaultIgnoreSsl(e.target.checked);
                          setDefaultsSavedNotice(null);
                        }}
                        className="h-4 w-4 rounded border-line bg-card text-sky-500 accent-sky-500"
                      />
                      <span className="text-tx-secondary font-medium">
                        {supportsIgnoreSslErrors && defaultIgnoreSsl
                          ? t('settings.common.enabled')
                          : t('settings.common.disabled')}
                      </span>
                    </label>
                  </div>

                  {supportsIgnoreSslErrors && defaultIgnoreSsl && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{t('settings.defaults.ignoreSslWarning')}</span>
                    </div>
                  )}
                </div>
              </div>

              {defaultsSavedNotice && (
                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
                  <Check className="h-3.5 w-3.5" />
                  <span>{defaultsSavedNotice}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-1.5 text-xs font-medium text-white transition cursor-pointer"
                >
                  {t('settings.defaults.submit')}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'updates' && desktopUpdater && (
            <SettingsUpdatesTab
              desktopUpdater={desktopUpdater}
              appVersionBadge={appVersionBadge}
              autoUpdateEnabled={autoUpdateEnabled}
              updaterSnapshot={updaterSnapshot}
              onAutoUpdateChange={setAutoUpdateEnabled}
              onOpenExternalUrl={adapter?.openExternalUrl}
            />
          )}

          {activeTab === 'updates' && androidUpdater && (
            <SettingsAndroidUpdatesTab
              androidUpdater={androidUpdater}
              appVersionBadge={appVersionBadge}
              updaterSnapshot={androidUpdaterSnapshot}
            />
          )}
        </div>
      </div>
    </div>
  );
};
