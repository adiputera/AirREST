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
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { usePlatformAdapter } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import type { ProxyProtocol } from '../types/platform';

export interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: 'certificates' | 'proxy';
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
  const updateProxySettings = activeStore((s) => s.updateProxySettings);
  const addClientCertificate = activeStore((s) => s.addClientCertificate);
  const updateClientCertificate = activeStore((s) => s.updateClientCertificate);
  const removeClientCertificate = activeStore((s) => s.removeClientCertificate);

  const [activeTab, setActiveTab] = useState<'certificates' | 'proxy'>(initialTab);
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

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setCertError(null);
    setCertSuccess(null);
    setProxyError(null);
    setProxySavedNotice(null);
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
  }, [isOpen, initialTab, proxySettings]);

  if (!isOpen) return null;

  const isDesktopNative = adapter?.platformId === 'desktop';
  const supportsCerts = Boolean(adapter?.capabilities?.supportsClientCertificates);
  const supportsProxy = Boolean(adapter?.capabilities?.supportsCustomProxy);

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
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-element/40">
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-sky-500" />
            <div>
              <h2 className="text-sm font-semibold text-tx-primary">Settings</h2>
              <p className="text-[11px] text-tx-muted">
                Local device network, TLS certificates, and proxy settings (never synced to Cloud)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenCookies && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCookies();
                }}
                className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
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
        <div className="flex items-center gap-1 px-5 pt-2.5 border-b border-line bg-element/20">
          <button
            type="button"
            onClick={() => setActiveTab('certificates')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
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
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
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
        </div>
      </div>
    </div>
  );
};
