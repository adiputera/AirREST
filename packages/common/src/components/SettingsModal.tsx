'use client';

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
import type { DesktopUpdaterStatusSnapshot, ProxyProtocol } from '../types/platform';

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
  const desktopUpdater = isDesktopNative && adapter?.capabilities?.supportsAutoUpdate
    ? adapter.desktopUpdater
    : undefined;
  const supportsAutoUpdate = Boolean(desktopUpdater);
  const appVersionBadge = formatAppVersionBadge(getAppVersion());
  const resolveAllowedInitialTab = (): 'certificates' | 'proxy' | 'defaults' | 'updates' => {
    if (isAndroidNative && (initialTab === 'certificates' || initialTab === 'proxy')) {
      return 'defaults';
    }
    if (initialTab === 'updates' && !supportsAutoUpdate) {
      return isAndroidNative ? 'defaults' : 'certificates';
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
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [manualCheckFeedback, setManualCheckFeedback] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(
      isAndroidNative && (initialTab === 'certificates' || initialTab === 'proxy')
        ? 'defaults'
        : initialTab === 'updates' && !supportsAutoUpdate
          ? (isAndroidNative ? 'defaults' : 'certificates')
          : initialTab
    );
    setCertError(null);
    setCertSuccess(null);
    setProxyError(null);
    setProxySavedNotice(null);
    setDefaultsSavedNotice(null);
    setManualCheckFeedback(null);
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
  }, [isOpen, initialTab, proxySettings, requestDefaults, supportsAutoUpdate, desktopUpdater, isAndroidNative]);

  useEffect(() => {
    if (!isOpen || !desktopUpdater) return;
    setUpdaterSnapshot(desktopUpdater.getStatusSnapshot());
    return desktopUpdater.subscribeStatus((snapshot) => {
      setUpdaterSnapshot(snapshot);
    });
  }, [isOpen, desktopUpdater]);

  if (!isOpen) return null;

  const supportsCerts = Boolean(adapter?.capabilities?.supportsClientCertificates);
  const supportsProxy = Boolean(adapter?.capabilities?.supportsCustomProxy);
  const supportsManualRedirects = Boolean(adapter?.capabilities?.supportsManualRedirectResponse);
  const supportsIgnoreSslErrors = Boolean(adapter?.capabilities?.supportsIgnoreSslErrors);

  const handleToggleAutoUpdate = (nextEnabled: boolean) => {
    if (!desktopUpdater) return;
    desktopUpdater.setAutoUpdateEnabled(nextEnabled);
    setAutoUpdateEnabled(nextEnabled);
    setManualCheckFeedback(null);
  };

  const handleCheckForUpdates = async () => {
    if (!desktopUpdater || isCheckingUpdates) return;
    setIsCheckingUpdates(true);
    setManualCheckFeedback(null);
    try {
      const result = await desktopUpdater.checkForUpdates();
      if (result.status === 'up_to_date') {
        setManualCheckFeedback({
          kind: 'success',
          text: `You are running the latest version${appVersionBadge ? ` (${appVersionBadge})` : ''}.`,
        });
      } else if (result.status === 'available') {
        setManualCheckFeedback({
          kind: 'info',
          text: `Update ${result.version ? `v${result.version} ` : ''}is available. Use the update banner to download, defer, or skip it.`,
        });
      } else if (result.status === 'downloading') {
        setManualCheckFeedback({
          kind: 'info',
          text: `Downloading update${result.version ? ` v${result.version}` : ''} in the background...`,
        });
      } else if (result.status === 'ready') {
        setManualCheckFeedback({
          kind: 'success',
          text: `Update${result.version ? ` v${result.version}` : ''} is downloaded and ready to install.`,
        });
      } else {
        setManualCheckFeedback({
          kind: 'error',
          text: result.message || 'Could not check for updates.',
        });
      }
    } catch (err) {
      setManualCheckFeedback({
        kind: 'error',
        text: err instanceof Error && err.message ? err.message : 'Could not check for updates.',
      });
    } finally {
      setIsCheckingUpdates(false);
    }
  };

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
    setDefaultsSavedNotice('Global request defaults saved locally.');
  };

  const pickPemFile = async (setter: (path: string) => void) => {
    if (!adapter?.pickFilePath) {
      setCertError('Native file picker is available only in AirREST Desktop.');
      return;
    }
    const picked = await adapter.pickFilePath({
      filters: [{ name: 'PEM Certificates & Keys', extensions: ['pem', 'crt', 'cer', 'key'] }],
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
      setCertError('Port must be a valid integer between 1 and 65535.');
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
      setCertError(res.error || 'Could not add client certificate.');
      return;
    }

    setCertHost('');
    setCertPort('');
    setCertPath('');
    setKeyPath('');
    setCaCertPath('');
    setCertLabel('');
    setCertSuccess('Client certificate rule added locally.');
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
      setProxyError(res.error || 'Invalid proxy settings.');
      return;
    }

    setProxyPasswordInput('');
    setClearSavedPassword(false);
    setProxySavedNotice('Proxy settings saved locally.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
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
              <h2 className="text-sm font-semibold text-tx-primary">Settings</h2>
              <p className="text-[11px] text-tx-muted truncate sm:whitespace-normal">
                {isAndroidNative
                  ? 'Local device request defaults and cookie settings (never synced to Cloud)'
                  : 'Local device network, TLS certificates, and proxy settings (never synced to Cloud)'}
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
                Manage Cookies
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
              aria-label="Close Settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-4 sm:px-5 pt-2.5 border-b border-line bg-element/20 overflow-x-auto whitespace-nowrap">
          {!isAndroidNative && (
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
                <span>Certificates (mTLS)</span>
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
                <span>Proxy</span>
                {proxySettings?.enabled && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Custom proxy active" />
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
            <span>Request Defaults</span>
            {(requestDefaults?.timeoutMs !== undefined ||
              requestDefaults?.followRedirects === false ||
              (supportsIgnoreSslErrors && requestDefaults?.ignoreSslErrors)) && (
              <span className="h-1.5 w-1.5 rounded-full bg-sky-500" title="Custom request defaults active" />
            )}
          </button>
          {supportsAutoUpdate && (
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
              <span>Updates</span>
              {(updaterSnapshot.phase === 'available' ||
                updaterSnapshot.phase === 'downloading' ||
                updaterSnapshot.phase === 'ready') && (
                <span className="h-1.5 w-1.5 rounded-full bg-sky-500" title="Desktop update status" />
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
                    Local PEM Client Certificates & Custom CA
                  </div>
                  <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                    Certificate paths stay local on your device and are never uploaded or synced to Cloud. Desktop supports unencrypted PKCS#8, PKCS#1 RSA, or SEC1 PEM keys and CA PEM chains under <code>rustls-tls</code>. (.pfx/.p12 files must be converted to PEM.)
                  </p>
                </div>
              </div>

              {(!isDesktopNative || !supportsCerts) && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Browser and Extension runtimes manage client TLS certificates through the OS or Browser certificate store and cannot attach programmatic client certificates. Switch to <strong>AirREST Desktop</strong> for domain-scoped mTLS.
                  </span>
                </div>
              )}

              {/* Existing Rules */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-tx-secondary">Configured Domain Rules</h3>
                {(clientCertificates || []).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-tx-muted">
                    No client certificates configured yet.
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
                            title="Enable or disable rule"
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
                          title="Remove certificate rule"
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
                <h3 className="text-xs font-semibold text-tx-primary">Add Client Certificate</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Host Pattern</label>
                    <input
                      type="text"
                      value={certHost}
                      onChange={(e) => setCertHost(e.target.value)}
                      placeholder="api.internal.example or *.mtls.local"
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Port (optional)</label>
                    <input
                      type="text"
                      value={certPort}
                      onChange={(e) => setCertPort(e.target.value)}
                      placeholder="443 or 8443"
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">CRT / PEM Certificate File</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={certPath}
                        onChange={(e) => setCertPath(e.target.value)}
                        placeholder="/path/to/client.crt"
                        className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void pickPemFile(setCertPath)}
                        className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer shrink-0"
                        title="Choose Certificate PEM file"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Unencrypted PEM Private Key</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={keyPath}
                        onChange={(e) => setKeyPath(e.target.value)}
                        placeholder="/path/to/client.key"
                        className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void pickPemFile(setKeyPath)}
                        className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer shrink-0"
                        title="Choose Private Key PEM file"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Custom CA PEM (optional)</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={caCertPath}
                        onChange={(e) => setCaCertPath(e.target.value)}
                        placeholder="/path/to/ca-bundle.pem"
                        className="flex-1 min-w-0 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void pickPemFile(setCaCertPath)}
                        className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover transition cursor-pointer shrink-0"
                        title="Choose CA PEM file"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Label (optional)</label>
                    <input
                      type="text"
                      value={certLabel}
                      onChange={(e) => setCertLabel(e.target.value)}
                      placeholder="Staging mTLS"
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
                    <span>{isValidatingCert ? 'Validating PEM...' : 'Add Certificate'}</span>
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
                  <div className="font-medium text-tx-primary">HTTP / HTTPS Proxy Configuration</div>
                  <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                    Applies to Single Send, Functional, Chained, and Performance Runner requests on Desktop (Cloud Sync traffic remains isolated). Proxy passwords are stored securely in your OS Keyring.
                  </p>
                </div>
              </div>

              {(!isDesktopNative || !supportsProxy) && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Browser and Extension runtimes follow the operating system / browser proxy configuration automatically. Custom per-app proxy configuration requires <strong>AirREST Desktop</strong>.
                  </span>
                </div>
              )}

              <label className="flex items-center justify-between rounded-xl border border-line bg-element/30 px-3.5 py-2.5 text-xs cursor-pointer">
                <div>
                  <div className="font-medium text-tx-primary">Enable custom HTTP/HTTPS proxy</div>
                  <div className="text-[11px] text-tx-muted">Route non-bypassed API requests through your proxy server</div>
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
                    <label className="text-[11px] font-medium text-tx-secondary">Protocol</label>
                    <select
                      value={proxyProtocol}
                      onChange={(e) => setProxyProtocol(e.target.value as ProxyProtocol)}
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                    >
                      <option value="http">HTTP</option>
                      <option value="https">HTTPS</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Proxy Host</label>
                    <input
                      type="text"
                      value={proxyHost}
                      onChange={(e) => setProxyHost(e.target.value)}
                      placeholder="127.0.0.1 or proxy.local"
                      className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary font-mono focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-tx-secondary">Port</label>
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
                  <span>Proxy server requires Basic Authentication</span>
                </label>

                {proxyAuthEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-line bg-element/20 p-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-tx-secondary">Username</label>
                      <input
                        type="text"
                        value={proxyUsername}
                        onChange={(e) => setProxyUsername(e.target.value)}
                        placeholder="proxy-user"
                        className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-tx-secondary">Password</label>
                        {hasProxyPassword && !clearSavedPassword && (
                          <button
                            type="button"
                            onClick={() => {
                              setClearSavedPassword(true);
                              setProxyPasswordInput('');
                            }}
                            className="text-[10px] text-rose-500 hover:underline cursor-pointer"
                          >
                            Clear saved password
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
                              ? 'Will be cleared on save'
                              : hasProxyPassword
                                ? '•••••••• (saved in OS keyring)'
                                : 'Enter proxy password'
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
                  <label className="text-[11px] font-medium text-tx-secondary">Bypass List (NO_PROXY)</label>
                  <textarea
                    rows={2}
                    value={proxyBypassText}
                    onChange={(e) => setProxyBypassText(e.target.value)}
                    placeholder="localhost, 127.0.0.1, *.internal"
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
                  Save Proxy Settings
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
                    Global Single-Request Defaults (Local Only)
                  </div>
                  <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                    Applied to Single Request runs when not overridden in a request&apos;s Settings tab (Per-Request &gt; Global Default &gt; Built-in Default). Functional, Chained, and Performance Runners still use their own Network Settings.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-3.5 space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 max-w-md">
                    <label htmlFor="global-default-timeout" className="font-semibold text-tx-primary block">
                      Default Request Timeout (ms)
                    </label>
                    <p className="text-[11px] text-tx-muted">
                      Leave blank for built-in default ({REQUEST_TIMEOUT_MS.toLocaleString()} ms). Set <code className="font-mono">0</code> for no timeout (infinite), up to <code className="font-mono">{MAX_REQUEST_TIMEOUT_MS.toLocaleString()}</code> ms.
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
                      placeholder={`Default (${REQUEST_TIMEOUT_MS})`}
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
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                <div className="border-t border-line pt-3.5 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 max-w-md">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-tx-primary">Follow Redirects by Default</span>
                      {!supportsManualRedirects && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          Desktop only
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-tx-muted">
                      {supportsManualRedirects
                        ? 'Default HTTP 3xx redirect behavior when a request does not specify an override.'
                        : 'Desktop only: Browser Extension fetch() cannot expose raw 3xx redirect responses.'}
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
                      {defaultFollowRedirects ? 'On' : 'Off'}
                    </span>
                  </label>
                </div>

                <div className="border-t border-line pt-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-md">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-tx-primary">Ignore SSL Certificate Errors Globally</span>
                        {!supportsIgnoreSslErrors && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            Desktop only
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-tx-muted">
                        {supportsIgnoreSslErrors
                          ? 'Bypass TLS certificate verification for all Single Requests on this machine (local only, never synced).'
                          : 'Desktop only: Chrome Extension enforces browser TLS verification.'}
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
                        {supportsIgnoreSslErrors && defaultIgnoreSsl ? 'Enabled' : 'Disabled'}
                      </span>
                    </label>
                  </div>

                  {supportsIgnoreSslErrors && defaultIgnoreSsl && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>
                        Security Warning: TLS certificate verification is disabled globally for all Single Requests on this device. Cloud Sync remains strictly verified.
                      </span>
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
                  Save Request Defaults
                </button>
              </div>
            </form>
          )}

          {activeTab === 'updates' && supportsAutoUpdate && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-element/40 p-3 text-xs text-tx-secondary">
                <div className="flex items-start gap-2">
                  <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium text-tx-primary">
                      Desktop Application Updates (Local Only)
                    </div>
                    <p className="text-[11px] text-tx-muted mt-0.5 leading-relaxed">
                      Control how AirREST Desktop checks for, downloads, and applies updates on this device. Saved locally and never synced to Cloud.
                    </p>
                  </div>
                </div>
                {appVersionBadge && (
                  <span className="shrink-0 rounded-full border border-line bg-card px-2 py-0.5 font-mono text-[10px] font-semibold text-tx-secondary">
                    {appVersionBadge}
                  </span>
                )}
              </div>

              <div className="rounded-xl border border-line bg-surface p-3.5 space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 max-w-md">
                    <span id="auto-update-toggle-label" className="font-semibold text-tx-primary block">
                      Automatic Updates
                    </span>
                    <p className="text-[11px] text-tx-muted leading-relaxed">
                      {autoUpdateEnabled
                        ? 'Enabled: AirREST automatically downloads updates in the background and installs them on restart or window close.'
                        : 'Disabled: AirREST still checks for new versions at startup and asks before downloading (Download, Later, or Skip this version).'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoUpdateEnabled}
                      aria-labelledby="auto-update-toggle-label"
                      onClick={() => handleToggleAutoUpdate(!autoUpdateEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                        autoUpdateEnabled
                          ? 'border-sky-500 bg-sky-600'
                          : 'border-line-strong bg-element'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                          autoUpdateEnabled ? 'translate-x-4' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                    <span className="text-tx-secondary font-medium w-7">
                      {autoUpdateEnabled ? 'On' : 'Off'}
                    </span>
                  </div>
                </div>

                <div className="border-t border-line pt-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 max-w-md">
                    <span className="font-semibold text-tx-primary block">
                      Manual Update Check
                    </span>
                    <p className="text-[11px] text-tx-muted">
                      Check immediately for the latest Desktop release (includes any previously skipped version).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      isCheckingUpdates ||
                      updaterSnapshot.phase === 'checking' ||
                      updaterSnapshot.phase === 'downloading' ||
                      updaterSnapshot.phase === 'installing'
                    }
                    onClick={() => void handleCheckForUpdates()}
                    className="inline-flex min-w-[148px] items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-primary hover:bg-hover disabled:bg-element disabled:text-tx-muted disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-sky-500 ${
                        isCheckingUpdates || updaterSnapshot.phase === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>
                      {isCheckingUpdates || updaterSnapshot.phase === 'checking'
                        ? 'Checking...'
                        : 'Check for Updates'}
                    </span>
                  </button>
                </div>

                {(updaterSnapshot.phase === 'downloading' ||
                  updaterSnapshot.phase === 'ready' ||
                  updaterSnapshot.phase === 'available' ||
                  updaterSnapshot.phase === 'installing' ||
                  updaterSnapshot.phase === 'download_error' ||
                  updaterSnapshot.phase === 'error' ||
                  manualCheckFeedback) && (
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                      updaterSnapshot.phase === 'download_error' ||
                      updaterSnapshot.phase === 'error' ||
                      manualCheckFeedback?.kind === 'error'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : updaterSnapshot.phase === 'ready' || manualCheckFeedback?.kind === 'success'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    }`}
                  >
                    {updaterSnapshot.phase === 'download_error' ||
                    updaterSnapshot.phase === 'error' ||
                    manualCheckFeedback?.kind === 'error' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    ) : updaterSnapshot.phase === 'ready' || manualCheckFeedback?.kind === 'success' ? (
                      <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    )}
                    <span>
                      {updaterSnapshot.phase === 'downloading'
                        ? `Downloading update${updaterSnapshot.version ? ` v${updaterSnapshot.version}` : ''}...${
                            typeof updaterSnapshot.progress === 'number' && updaterSnapshot.progress > 0
                              ? ` (${updaterSnapshot.progress}%)`
                              : ''
                          }`
                        : updaterSnapshot.phase === 'ready'
                          ? `Update${updaterSnapshot.version ? ` v${updaterSnapshot.version}` : ''} is downloaded and ready to install.`
                          : updaterSnapshot.phase === 'installing'
                            ? 'Installing update and restarting application...'
                            : updaterSnapshot.phase === 'available'
                              ? `Update${updaterSnapshot.version ? ` v${updaterSnapshot.version}` : ''} is available. Use the update prompt to download, defer, or skip it.`
                              : updaterSnapshot.phase === 'download_error'
                                ? 'Could not download or verify the update. You can retry from the update banner.'
                                : updaterSnapshot.phase === 'error'
                                  ? 'Could not apply the update. You can retry from the update banner.'
                                  : manualCheckFeedback?.text}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
