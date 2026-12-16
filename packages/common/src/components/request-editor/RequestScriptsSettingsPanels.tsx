import React from 'react';
import type { ApiRequest, RequestSettings } from '../../types/api';
import { handleCodeEditorKeyDown } from '../../lib/editorHelper';
import { MAX_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '../../lib/fetcher';
import { setLocalIgnoreSslErrors } from '../../store/storeHelpers';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';

interface RequestPreRequestPanelProps {
  preRequestScript: string;
  setPreRequestScript: (val: string) => void;
  onInsertSnippet: (snippet: string) => void;
}

export const RequestPreRequestPanel: React.FC<RequestPreRequestPanelProps> = ({
  preRequestScript,
  setPreRequestScript,
  onInsertSnippet,
}) => (
  /* Pre-request Script Tab */
  <div className="flex-1 min-h-0 flex flex-col space-y-3">
    <div className="flex items-center justify-between shrink-0">
      <span className="text-xs font-semibold text-tx-secondary">
        {t('request.preScript.title')}
      </span>

      {/* Code Snippet Helpers */}
      <div className="flex flex-wrap gap-2 text-[11px]">
        <button
          type="button"
          onClick={() => onInsertSnippet('pm.environment.set("timestamp", Date.now());')}
          className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
        >
          {t('request.preScript.snippetTimestamp')}
        </button>
        <button
          type="button"
          onClick={() => onInsertSnippet('pm.environment.set("token", "your_token_value");')}
          className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
        >
          {t('request.preScript.snippetSetEnv')}
        </button>
        <button
          type="button"
          onClick={() =>
            onInsertSnippet('const token = pm.environment.get("token");\nconsole.log("Current token:", token);')
          }
          className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
        >
          {t('request.preScript.snippetGetEnv')}
        </button>
        <button
          type="button"
          onClick={() => onInsertSnippet('pm.collectionVariables.set("key", "value");')}
          className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 transition"
        >
          {t('request.preScript.snippetSetCol')}
        </button>
      </div>
    </div>

    <textarea
      value={preRequestScript}
      onChange={(e) => setPreRequestScript(e.target.value)}
      onKeyDown={(e) =>
        handleCodeEditorKeyDown(e, {
          onChange: (val) => setPreRequestScript(val),
        })
      }
      placeholder={t('request.preScript.placeholder')}
      rows={8}
      className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 transition resize-y"
    />

    <p className="text-[11px] text-tx-muted leading-relaxed shrink-0">
      {tRich('request.preScript.help', undefined, {
        envCode: (content) => <code className="text-violet-500 dark:text-violet-400">{content}</code>,
        colCode: (content) => <code className="text-indigo-500 dark:text-indigo-400">{content}</code>,
      })}
    </p>
  </div>
);

interface RequestTestsPanelProps {
  postResponseScript: string;
  setPostResponseScript: (val: string) => void;
  onInsertSnippet: (snippet: string) => void;
}

export const RequestTestsPanel: React.FC<RequestTestsPanelProps> = ({
  postResponseScript,
  setPostResponseScript,
  onInsertSnippet,
}) => (
  /* Tests / Post-response Script Tab */
  <div className="flex-1 min-h-0 flex flex-col space-y-3">
    <div className="flex items-center justify-between shrink-0">
      <span className="text-xs font-semibold text-tx-secondary">
        {t('request.tests.title')}
      </span>

      {/* Code Snippet Helpers */}
      <div className="flex flex-wrap gap-2 text-[11px]">
        <button
          type="button"
          onClick={() =>
            onInsertSnippet(
              `// Extract auth token from response and save to active environment\nconst res = pm.response.json();\nconst token = res.token || res.access_token || res.data?.token || res.id_token;\nif (token) {\n  pm.environment.set("token", token);\n  console.log("Token saved as {{token}}");\n}`
            )
          }
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20 transition font-medium"
        >
          {t('request.tests.snippetSaveAuthToken')}
        </button>
        <button
          type="button"
          onClick={() =>
            onInsertSnippet(
              `const res = pm.response.json();\nif (res.id) {\n  pm.environment.set("savedId", res.id);\n}`
            )
          }
          className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
        >
          {t('request.tests.snippetSetEnvJson')}
        </button>
        <button
          type="button"
          onClick={() =>
            onInsertSnippet(
              `const res = pm.response.json();\nconst token = res.token || res.access_token || res.data?.token;\nif (token) {\n  pm.collectionVariables.set("token", token);\n}`
            )
          }
          className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 transition font-medium"
        >
          {t('request.tests.snippetSaveColToken')}
        </button>
        <button
          type="button"
          onClick={() =>
            onInsertSnippet(
              `if (pm.response.code !== 200) {\n  throw new Error("Expected status 200, got " + pm.response.code);\n}`
            )
          }
          className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
        >
          {t('request.tests.snippetStatus200')}
        </button>
      </div>
    </div>

    <textarea
      value={postResponseScript}
      onChange={(e) => setPostResponseScript(e.target.value)}
      onKeyDown={(e) =>
        handleCodeEditorKeyDown(e, {
          onChange: (val) => setPostResponseScript(val),
        })
      }
      placeholder={t('request.tests.placeholder')}
      rows={8}
      className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition resize-y"
    />

    <p className="text-[11px] text-tx-muted leading-relaxed shrink-0">
      {tRich('request.tests.help', undefined, {
        respCode: (content) => <code className="text-emerald-500 dark:text-emerald-400">{content}</code>,
        colCode: (content) => <code className="text-indigo-500 dark:text-indigo-400">{content}</code>,
        tokenCode: (content) => <code className="text-sky-500 dark:text-sky-400">{content}</code>,
      })}
    </p>
  </div>
);

interface RequestSettingsPanelProps {
  currentTab: ApiRequest;
  isReadOnly: boolean;
  requestDefaults?: { timeoutMs?: number; followRedirects?: boolean; ignoreSslErrors?: boolean };
  supportsManualRedirects: boolean;
  supportsIgnoreSslErrors: boolean;
  localIgnoreSsl: boolean;
  setLocalIgnoreSsl: (next: boolean) => void;
  updateRequestSettings: (updates: Partial<RequestSettings>) => void;
}

export const RequestSettingsPanel: React.FC<RequestSettingsPanelProps> = ({
  currentTab,
  isReadOnly,
  requestDefaults,
  supportsManualRedirects,
  supportsIgnoreSslErrors,
  localIgnoreSsl,
  setLocalIgnoreSsl,
  updateRequestSettings,
}) => (
  <div className="space-y-3 text-xs">
    <div className="rounded-xl border border-line bg-surface p-3 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 max-w-xl">
          <label htmlFor="req-settings-timeout" className="font-semibold text-tx-primary block">
            {t('request.settings.timeoutLabel')}
          </label>
          <p className="text-[11px] text-tx-muted">
            {tRich(
              'request.settings.timeoutHelp',
              {
                inheritedLabel:
                  typeof requestDefaults?.timeoutMs === 'number'
                    ? t('request.settings.timeoutInheritedGlobal', {
                        timeoutMs: requestDefaults.timeoutMs.toLocaleString(),
                      })
                    : t('request.settings.timeoutInheritedBuiltIn', {
                        timeoutMs: REQUEST_TIMEOUT_MS.toLocaleString(),
                      }),
                maxTimeoutMs: MAX_REQUEST_TIMEOUT_MS.toLocaleString(),
              },
              {
                code: (content) => <code className="font-mono">{content}</code>,
              },
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            id="req-settings-timeout"
            type="number"
            min={0}
            max={MAX_REQUEST_TIMEOUT_MS}
            step={500}
            disabled={isReadOnly}
            value={currentTab.settings?.timeoutMs ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (raw === '') {
                updateRequestSettings({ timeoutMs: undefined });
                return;
              }
              const parsed = Number(raw);
              if (!Number.isFinite(parsed)) return;
              const clamped = Math.trunc(parsed) <= 0 ? 0 : Math.min(MAX_REQUEST_TIMEOUT_MS, Math.trunc(parsed));
              updateRequestSettings({ timeoutMs: clamped });
            }}
            placeholder={
              typeof requestDefaults?.timeoutMs === 'number'
                ? t('request.settings.timeoutPlaceholderGlobal', {
                    timeoutMs: requestDefaults.timeoutMs,
                  })
                : t('request.settings.timeoutPlaceholderDefault', {
                    timeoutMs: REQUEST_TIMEOUT_MS,
                  })
            }
            className="w-36 rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none disabled:opacity-60"
          />
          {currentTab.settings?.timeoutMs !== undefined && !isReadOnly && (
            <button
              type="button"
              onClick={() => updateRequestSettings({ timeoutMs: undefined })}
              className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-tx-muted hover:text-tx-primary hover:bg-hover transition"
            >
              {t('common.actions.reset')}
            </button>
          )}
        </div>
      </div>

      <div className="border-t border-line pt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 max-w-xl">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-tx-primary">{t('request.settings.followRedirectsLabel')}</span>
            {!supportsManualRedirects && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                {t('common.badges.nativeAppOnly')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-tx-muted">
            {supportsManualRedirects
              ? t('request.settings.followRedirectsHelpSupported')
              : t('request.settings.followRedirectsHelpUnsupported')}
          </p>
        </div>
        <select
          aria-label={t('request.settings.followRedirectsAria')}
          disabled={isReadOnly || !supportsManualRedirects}
          value={
            currentTab.settings?.followRedirects === true
              ? 'on'
              : currentTab.settings?.followRedirects === false
                ? 'off'
                : 'inherit'
          }
          onChange={(e) => {
            const val = e.target.value;
            updateRequestSettings({
              followRedirects: val === 'on' ? true : val === 'off' ? false : undefined,
            });
          }}
          className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none disabled:opacity-60 cursor-pointer"
        >
          <option value="inherit">
            {t('request.settings.followRedirectsInherit', {
              globalState:
                requestDefaults?.followRedirects === false
                  ? t('common.states.off')
                  : t('common.states.on'),
            })}
          </option>
          <option value="on">{t('request.settings.followRedirectsOn')}</option>
          <option value="off">{t('request.settings.followRedirectsOff')}</option>
        </select>
      </div>

      <div className="border-t border-line pt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 max-w-xl">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-tx-primary">{t('request.settings.ignoreSslLabel')}</span>
            <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-[10px] font-semibold text-tx-secondary">
              {t('request.settings.ignoreSslLocalBadge')}
            </span>
            {supportsIgnoreSslErrors && requestDefaults?.ignoreSslErrors && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                {t('request.settings.ignoreSslGlobalBadge')}
              </span>
            )}
            {!supportsIgnoreSslErrors && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                {t('common.badges.nativeAppOnly')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-tx-muted">
            {supportsIgnoreSslErrors
              ? t('request.settings.ignoreSslHelpSupported')
              : t('request.settings.ignoreSslHelpUnsupported')}
          </p>
        </div>
        <label className={`inline-flex items-center gap-2 ${!supportsIgnoreSslErrors ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            disabled={!supportsIgnoreSslErrors}
            checked={supportsIgnoreSslErrors && localIgnoreSsl}
            onChange={(e) => {
              const next = e.target.checked;
              setLocalIgnoreSslErrors(currentTab.id, next);
              setLocalIgnoreSsl(next);
            }}
            className="h-4 w-4 rounded border-line bg-card text-sky-500 accent-sky-500"
          />
          <span className="text-tx-secondary font-medium">
            {supportsIgnoreSslErrors && localIgnoreSsl
              ? t('common.states.enabled')
              : t('common.states.disabled')}
          </span>
        </label>
      </div>
    </div>

    <p className="text-[11px] text-tx-muted leading-relaxed">
      {t('request.settings.runnerScopeNote')}
    </p>
  </div>
);
