import React, { useState, useEffect } from 'react';
import { Lock, Mail, Server, AlertCircle, Loader2, Eye, EyeOff, ArrowLeft, BookOpen } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { useHubStore } from '../store/useHubStore';
import { ALLOW_CUSTOM_API_URL, apiLogin, DEFAULT_API_URL, validateHubApiUrl } from '../lib/api';

export interface LoginViewProps {
  onBackToLanding?: () => void;
  onNavigateDocs?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onBackToLanding, onNavigateDocs } = {}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(true);

  const allowCustomApiUrl = ALLOW_CUSTOM_API_URL !== false;
  const apiUrl = useHubStore((state) => state.apiUrl);
  const setApiUrl = useHubStore((state) => state.setApiUrl);
  const setAuth = useHubStore((state) => state.setAuth);
  const authNotice = useHubStore((state) => state.authNotice);
  const setAuthNotice = useHubStore((state) => state.setAuthNotice);

  const [inputUrl, setInputUrl] = useState(allowCustomApiUrl ? apiUrl : DEFAULT_API_URL);

  useEffect(() => {
    setPassword('');
    setShowPassword(false);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);
    setAuthNotice?.(null);

    try {
      const cleanUrl = allowCustomApiUrl ? validateHubApiUrl(inputUrl) : DEFAULT_API_URL;
      setInputUrl(cleanUrl);
      setApiUrl(cleanUrl);

      const res = await apiLogin(cleanUrl, email, password);
      setPassword('');
      setShowPassword(false);
      setAuth(res.user, res.token, res.refresh_token, res.expires_at);
    } catch (err: any) {
      setErrorMsg(err.message || t('account.cloudAuth.authFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full items-center justify-center bg-zinc-950 p-4 sm:p-6">
      {/* Background Glow */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-sky-500/10 blur-3xl"></div>
        <div className="absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-indigo-500/10 blur-3xl"></div>
      </div>

      <div className="relative w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
        {/* Brand */}
        <div className="text-center mb-6">
          <img
            src={`${import.meta.env.BASE_URL || '/'}icons/logo-square.png`}
            alt={t('hub.login.logoAlt')}
            className="mx-auto mb-3 h-12 w-12 rounded-2xl object-cover shadow-lg shadow-sky-500/25"
          />
          <h1 className="text-xl font-bold tracking-tight text-zinc-100">{t('common.errorBoundary.appHub')}</h1>
          <p className="text-xs text-zinc-400 mt-1">{t('hub.login.subtitle')}</p>
        </div>

        {/* Error / Session Notice Alert */}
        {(errorMsg || authNotice) && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{errorMsg || authNotice}</span>
          </div>
        )}

        {/* Sign In Form */}
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('account.cloudAuth.emailLabel')}</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                type="email"
                required
                placeholder={t('account.cloudAuth.emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('account.cloudAuth.passwordLabel')}</label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                placeholder={t('account.cloudAuth.passwordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 pl-9 pr-10 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300 transition"
                title={showPassword ? t('account.cloudAuth.hidePassword') : t('account.cloudAuth.showPassword')}
                aria-label={showPassword ? t('account.cloudAuth.hidePassword') : t('account.cloudAuth.showPassword')}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Server Config Toggle */}
          {allowCustomApiUrl ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowServerConfig(!showServerConfig)}
                className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-sky-400 transition"
              >
                <Server className="h-3 w-3" />
                <span>
                  {showServerConfig
                    ? t('account.cloudAuth.hideServerConfig')
                    : t('hub.login.serverLabel', { url: inputUrl })}
                </span>
              </button>

              {showServerConfig && (
                <div className="mt-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                  <label className="block text-[10px] uppercase font-semibold text-zinc-400 mb-1">
                    {t('hub.login.serverEndpoint')}
                  </label>
                  <input
                    type="url"
                    value={inputUrl}
                    onChange={(e) => setInputUrl(e.target.value)}
                    placeholder={DEFAULT_API_URL}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 font-mono focus:border-sky-500 focus:outline-none"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-[11px] text-zinc-400">
              <Server className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate font-mono">{DEFAULT_API_URL}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 py-2.5 text-xs font-semibold text-white shadow-lg shadow-sky-500/25 hover:from-sky-500 hover:to-indigo-500 transition disabled:opacity-50 mt-4"
          >
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('hub.login.signInButton')}
          </button>
        </form>

        <p className="mt-5 text-center text-[11px] text-zinc-500">
          {t('hub.login.provisionedNotice')}
        </p>

        {(onBackToLanding || onNavigateDocs) && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-4 border-t border-zinc-800/80 pt-3">
            {onBackToLanding && (
              <button
                type="button"
                onClick={onBackToLanding}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-sky-400 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t('hub.navbar.backToDownloads')}</span>
              </button>
            )}
            {onNavigateDocs && (
              <button
                type="button"
                onClick={onNavigateDocs}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-sky-400 transition"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>{t('hub.docs.title')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
