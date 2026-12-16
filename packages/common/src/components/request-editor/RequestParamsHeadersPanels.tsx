import React from 'react';
import { Sliders } from 'lucide-react';
import type { ApiRequest, KeyValuePair } from '../../types/api';
import { handleCodeEditorKeyDown } from '../../lib/editorHelper';
import { KeyValueEditor, ReadonlyKeyValueRow } from '../KeyValueEditor';
import { VariableInput } from '../VariableInput';
import { VariableTextarea } from '../VariableTextarea';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';

interface RequestParamsPanelProps {
  currentTab: ApiRequest;
  isParamsBulkEdit: boolean;
  paramsBulkText: string;
  setParamsBulkText: (value: string) => void;
  onToggleParamsBulkEdit: () => void;
  updateParam: (id: string, updates: Partial<KeyValuePair>) => void;
  addParam: () => void;
  removeParam: (id: string) => void;
  updatePathVariable: (id: string, updates: Partial<{ value: string; description: string }>) => void;
  derivedQueryReadonlyRows: ReadonlyKeyValueRow[];
  queryRowWarnings: Record<string, string>;
}

export const RequestParamsPanel: React.FC<RequestParamsPanelProps> = ({
  currentTab,
  isParamsBulkEdit,
  paramsBulkText,
  setParamsBulkText,
  onToggleParamsBulkEdit,
  updateParam,
  addParam,
  removeParam,
  updatePathVariable,
  derivedQueryReadonlyRows,
  queryRowWarnings,
}) => (
  <div className="space-y-6">
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold text-tx-secondary">
        <span>{t('request.params.title')}</span>
        <button
          type="button"
          onClick={onToggleParamsBulkEdit}
          className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
        >
          <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
          <span>{isParamsBulkEdit ? t('request.params.keyValueMode') : t('request.params.bulkEditMode')}</span>
        </button>
      </div>
      {isParamsBulkEdit ? (
        <div className="flex flex-col space-y-1.5">
          <div className="text-[11px] text-tx-muted">
            {tRich('request.params.bulkHelp', undefined, {
              k1: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
              k2: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
              comment: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
            })}
          </div>
          <VariableTextarea
            value={paramsBulkText}
            onValueChange={setParamsBulkText}
            onKeyDown={(e) =>
              handleCodeEditorKeyDown(e, {
                onChange: (val) => setParamsBulkText(val),
              })
            }
            placeholder={'page: 1\nlimit=20\n// debug: true'}
            rows={6}
            className="w-full min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
          />
        </div>
      ) : (
        <KeyValueEditor
          items={Array.isArray(currentTab?.params) ? currentTab.params : []}
          onUpdate={updateParam}
          onAdd={addParam}
          onRemove={removeParam}
          keyPlaceholder={t('request.params.keyPlaceholder')}
          valuePlaceholder={t('request.params.valuePlaceholder')}
          readonlyRows={derivedQueryReadonlyRows}
          rowWarnings={queryRowWarnings}
        />
      )}
    </div>

    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold text-tx-secondary">
        <div className="flex items-center gap-2">
          <span>{t('request.pathVars.title')}</span>
          {(currentTab?.pathVariables?.length || 0) > 0 && (
            <span className="rounded-full bg-element text-tx-muted px-1.5 py-0.2 text-[10px] font-mono">
              {currentTab?.pathVariables?.length}
            </span>
          )}
        </div>
        {(currentTab?.pathVariables?.length || 0) === 0 && (
          <span className="text-[11px] font-normal text-tx-muted">
            {tRich('request.pathVars.inlineHelp', undefined, {
              var: (chunks) => <code className="text-sky-500 dark:text-sky-400 font-mono">{chunks}</code>,
            })}
          </span>
        )}
      </div>
      {currentTab?.pathVariables && currentTab.pathVariables.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-element text-tx-muted font-medium">
              <tr>
                <th className="w-1/4 px-3 py-2 font-mono">{t('request.pathVars.colKey')}</th>
                <th className="w-1/2 px-3 py-2">{t('request.pathVars.colValue')}</th>
                <th className="px-3 py-2">{t('request.pathVars.colDescription')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {currentTab.pathVariables.map((pv) => (
                <tr key={pv.id} className="group hover:bg-hover transition">
                  <td className="px-3 py-1.5 font-mono text-xs text-sky-500 dark:text-sky-400 font-semibold select-none">
                    {pv.key}
                  </td>
                  <td className="px-2 py-1.5">
                    <VariableInput
                      value={pv.value}
                      onChange={(value) => updatePathVariable(pv.id, { value })}
                      placeholder={t('request.params.valuePlaceholder')}
                      size="sm"
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="text"
                      value={pv.description || ''}
                      onChange={(e) => updatePathVariable(pv.id, { description: e.target.value })}
                      placeholder={t('request.pathVars.descriptionPlaceholder')}
                      className="w-full rounded bg-transparent px-2 py-1 text-xs text-tx-primary placeholder-tx-faint focus:bg-card focus:outline-none"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line bg-element/50 p-4 text-center text-xs text-tx-muted">
          {tRich('request.pathVars.emptyState', undefined, {
            var: (chunks) => <code className="text-sky-500 dark:text-sky-400 font-mono">{chunks}</code>,
          })}
        </div>
      )}
    </div>
  </div>
);

interface RequestHeadersPanelProps {
  currentTab: ApiRequest;
  isHeadersBulkEdit: boolean;
  headersBulkText: string;
  setHeadersBulkText: (value: string) => void;
  onToggleHeadersBulkEdit: () => void;
  updateHeader: (id: string, updates: Partial<KeyValuePair>) => void;
  addHeader: () => void;
  removeHeader: (id: string) => void;
  derivedReadonlyRows: ReadonlyKeyValueRow[];
  headerRowWarnings: Record<string, string>;
}

export const RequestHeadersPanel: React.FC<RequestHeadersPanelProps> = ({
  currentTab,
  isHeadersBulkEdit,
  headersBulkText,
  setHeadersBulkText,
  onToggleHeadersBulkEdit,
  updateHeader,
  addHeader,
  removeHeader,
  derivedReadonlyRows,
  headerRowWarnings,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between text-xs font-semibold text-tx-secondary">
      <span>{t('request.headers.title')}</span>
      <button
        type="button"
        onClick={onToggleHeadersBulkEdit}
        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
      >
        <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
        <span>{isHeadersBulkEdit ? t('request.params.keyValueMode') : t('request.params.bulkEditMode')}</span>
      </button>
    </div>
    {isHeadersBulkEdit ? (
      <div className="flex flex-col space-y-1.5">
        <div className="text-[11px] text-tx-muted">
          {tRich('request.headers.bulkHelp', undefined, {
            k1: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
            comment: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
          })}
        </div>
        <VariableTextarea
          value={headersBulkText}
          onValueChange={setHeadersBulkText}
          onKeyDown={(e) =>
            handleCodeEditorKeyDown(e, {
              onChange: (val) => setHeadersBulkText(val),
            })
          }
          placeholder={'Content-Type: application/json\nAuthorization: Bearer {{token}}\n// X-Debug: 1'}
          rows={6}
          className="w-full min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
        />
      </div>
    ) : (
      <KeyValueEditor
        items={Array.isArray(currentTab?.headers) ? currentTab.headers : []}
        onUpdate={updateHeader}
        onAdd={addHeader}
        onRemove={removeHeader}
        keyPlaceholder={t('request.headers.keyPlaceholder')}
        valuePlaceholder={t('request.headers.valuePlaceholder')}
        keyAutocompleteMode="header-name"
        readonlyRows={derivedReadonlyRows}
        rowWarnings={headerRowWarnings}
      />
    )}
  </div>
);
