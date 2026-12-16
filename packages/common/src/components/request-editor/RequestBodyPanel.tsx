import React from 'react';
import {
  Code2,
  FileUp,
  Paperclip,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { ApiRequest, BinaryFileData, BodyType, KeyValuePair, RawType } from '../../types/api';
import { handleCodeEditorKeyDown } from '../../lib/editorHelper';
import { PayloadBuilder } from '../payload';
import { KeyValueEditor } from '../KeyValueEditor';
import { VariableInput } from '../VariableInput';
import { VariableTextarea } from '../VariableTextarea';
import { formatFileSize } from './bulkEditUtils';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';

export interface RequestBodyPanelProps {
  currentTab: ApiRequest;
  isUrlEncodedBulkEdit: boolean;
  urlEncodedBulkText: string;
  setUrlEncodedBulkText: (value: string) => void;
  jsonFormatError: string | null;
  setJsonFormatError: (err: string | null) => void;
  xmlFormatError: string | null;
  setXmlFormatError: (err: string | null) => void;
  graphqlQueryError: string | null;
  setGraphqlQueryError: (err: string | null) => void;
  graphqlVariablesError: string | null;
  setGraphqlVariablesError: (err: string | null) => void;
  setBodyType: (type: BodyType) => void;
  setRawType: (rawType: RawType) => void;
  setBodyContent: (content: string) => void;
  setGraphqlQuery: (query: string) => void;
  setGraphqlVariables: (vars: string) => void;
  setBodyBinaryFile: (file: BinaryFileData | undefined) => void;
  updateFormDataItem: (id: string, updates: Record<string, any>) => void;
  addFormDataItem: () => void;
  removeFormDataItem: (id: string) => void;
  updateUrlEncodedItem: (id: string, updates: Partial<KeyValuePair>) => void;
  addUrlEncodedItem: () => void;
  removeUrlEncodedItem: (id: string) => void;
  onToggleBulkEdit: () => void;
  onBeautifyJson: () => void;
  onBeautifyXml: () => void;
  onBeautifyGraphQLQuery: () => void;
  onBeautifyGraphQLVariables: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const RequestBodyPanel: React.FC<RequestBodyPanelProps> = ({
  currentTab,
  isUrlEncodedBulkEdit,
  urlEncodedBulkText,
  setUrlEncodedBulkText,
  jsonFormatError,
  setJsonFormatError,
  xmlFormatError,
  setXmlFormatError,
  graphqlQueryError,
  setGraphqlQueryError,
  graphqlVariablesError,
  setGraphqlVariablesError,
  setBodyType,
  setRawType,
  setBodyContent,
  setGraphqlQuery,
  setGraphqlVariables,
  setBodyBinaryFile,
  updateFormDataItem,
  addFormDataItem,
  removeFormDataItem,
  updateUrlEncodedItem,
  addUrlEncodedItem,
  removeUrlEncodedItem,
  onToggleBulkEdit,
  onBeautifyJson,
  onBeautifyXml,
  onBeautifyGraphQLQuery,
  onBeautifyGraphQLVariables,
  onUndo,
  onRedo,
}) => (
              <div className="flex-1 min-h-0 flex flex-col space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                  {/* Body Type Selectors & Raw Type Subselector */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(['none', 'json', 'xml', 'graphql', 'form-data', 'x-www-form-urlencoded', 'raw', 'binary'] as BodyType[]).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => {
                            setBodyType(type);
                            setJsonFormatError(null);
                            setXmlFormatError(null);
                            setGraphqlQueryError(null);
                            setGraphqlVariablesError(null);
                          }}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${currentTab.bodyType === type
                              ? 'bg-element text-sky-600 dark:text-sky-400 border border-line font-medium'
                              : 'text-tx-muted hover:text-tx-primary hover:bg-hover'
                            }`}
                        >
                          {type}
                        </button>
                      ))}
                    </div>

                    {currentTab.bodyType === 'raw' && (
                      <div className="flex items-center gap-1.5 pl-2 border-l border-line">
                        <span className="text-[11px] text-tx-muted font-medium">{t('request.body.rawTypeLabel')}</span>
                        <div className="flex rounded-lg border border-line bg-element p-0.5">
                          {(['text', 'json', 'xml', 'html'] as RawType[]).map((rType) => (
                            <button
                              key={rType}
                              type="button"
                              onClick={() => {
                                setRawType(rType);
                                setJsonFormatError(null);
                                setXmlFormatError(null);
                              }}
                              className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${(currentTab.rawType || 'text') === rType
                                  ? 'bg-card text-sky-600 dark:text-sky-400 font-semibold shadow-sm'
                                  : 'text-tx-muted hover:text-tx-primary'
                                }`}
                            >
                              {rType}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {(currentTab.bodyType === 'json' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'json')) && (
                      <button
                        type="button"
                        onClick={onBeautifyJson}
                        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        title={t('request.body.beautifyJsonTitle')}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                        <span>{t('request.body.beautifyJson')}</span>
                      </button>
                    )}

                    {(currentTab.bodyType === 'xml' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'xml')) && (
                      <button
                        type="button"
                        onClick={onBeautifyXml}
                        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        title={t('request.body.beautifyXmlTitle')}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                        <span>{t('request.body.beautifyXml')}</span>
                      </button>
                    )}

                    {currentTab.bodyType === 'x-www-form-urlencoded' && (
                      <button
                        type="button"
                        onClick={onToggleBulkEdit}
                        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        title={t('request.body.toggleBulkTitle')}
                      >
                        <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                        <span>{isUrlEncodedBulkEdit ? t('request.params.keyValueMode') : t('request.params.bulkEditMode')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {currentTab.bodyType === 'form-data' ? (
                  /* Multipart Form-Data with File Attachment Table */
                  <div className="space-y-2">
                    <datalist id="airrest-formdata-content-types">
                      <option value="application/json" />
                      <option value="text/plain" />
                      <option value="application/xml" />
                      <option value="text/html" />
                      <option value="application/octet-stream" />
                      <option value="application/pdf" />
                    </datalist>
                    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                      <table className="w-full min-w-[600px] text-left text-xs">
                        <thead className="border-b border-line bg-element text-tx-muted">
                          <tr>
                            <th className="w-10 px-3 py-2 text-center">{t('request.kv.colUse')}</th>
                            <th className="w-1/4 px-3 py-2 font-medium">{t('request.body.colFieldKey')}</th>
                            <th className="w-24 px-3 py-2 font-medium">{t('request.body.colType')}</th>
                            <th className="px-3 py-2 font-medium">{t('request.body.colValueAttachment')}</th>
                            <th className="w-40 px-3 py-2 font-medium">{t('request.body.colContentType')}</th>
                            <th className="w-10 px-3 py-2 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {(currentTab.bodyFormData || []).map((item) => (
                            <tr key={item.id} className="group hover:bg-hover transition">
                              <td className="px-3 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={item.enabled}
                                  onChange={(e) => updateFormDataItem(item.id, { enabled: e.target.checked })}
                                  className="h-3.5 w-3.5 rounded border-line bg-card text-sky-500 accent-sky-500 cursor-pointer"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <VariableInput
                                  value={item.key}
                                  onChange={(key) => updateFormDataItem(item.id, { key })}
                                  placeholder={t('request.kv.defaultKeyPlaceholder')}
                                  size="sm"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <select
                                  value={item.type}
                                  onChange={(e) =>
                                    updateFormDataItem(item.id, {
                                      type: e.target.value as 'text' | 'file',
                                      file: undefined,
                                      value: '',
                                    })
                                  }
                                  className="rounded border border-line bg-card px-2 py-1 font-mono text-xs text-tx-secondary focus:outline-none cursor-pointer"
                                >
                                  <option value="text">{t('request.body.optionText')}</option>
                                  <option value="file">{t('request.body.optionFile')}</option>
                                </select>
                              </td>
                              <td className="px-2 py-1.5">
                                {item.type === 'file' ? (
                                  <div className="flex items-center gap-2">
                                    <label className="flex items-center gap-1.5 rounded-lg border border-dashed border-line bg-card px-2.5 py-1 text-xs text-tx-secondary hover:border-sky-500 hover:text-tx-primary cursor-pointer transition">
                                      <Paperclip className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                      <span>{item.file ? item.file.name : item.fileName || t('request.body.selectFile')}</span>
                                      <input
                                        type="file"
                                        className="hidden"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          if (file) {
                                            updateFormDataItem(item.id, { file, value: file.name });
                                          }
                                        }}
                                      />
                                    </label>
                                    {(item.file || item.needsReselection) && (
                                      <span className="text-[10px] text-tx-muted font-mono">
                                        {item.file
                                          ? t('request.body.fileSizeKb', { sizeKb: Math.round(item.file.size / 1024) })
                                          : t('request.body.selectAgainHint')}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <VariableInput
                                    value={item.value}
                                    onChange={(value) => updateFormDataItem(item.id, { value })}
                                    placeholder={t('request.body.textValuePlaceholder')}
                                    size="sm"
                                  />
                                )}
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  list="airrest-formdata-content-types"
                                  value={item.contentType || ''}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    updateFormDataItem(item.id, {
                                      contentType: raw.trim() === '' ? undefined : raw,
                                    });
                                  }}
                                  placeholder={t('request.body.contentTypePlaceholder')}
                                  title={t('request.body.contentTypeTitle')}
                                  className="w-full rounded-lg border border-line bg-card px-2 py-1 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-center">
                                <button
                                  onClick={() => removeFormDataItem(item.id)}
                                  className="rounded p-1 text-tx-muted opacity-60 hover:bg-hover hover:text-rose-500 group-hover:opacity-100 transition"
                                  title={t('request.kv.deleteRowTitle')}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <button
                      type="button"
                      onClick={addFormDataItem}
                      className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
                    >
                      <Plus className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                      <span>{t('request.body.addFormField')}</span>
                    </button>
                  </div>
                ) : currentTab.bodyType === 'x-www-form-urlencoded' ? (
                  /* URL-Encoded Key-Value Form Table */
                  <div className={isUrlEncodedBulkEdit ? "flex-1 min-h-0 flex flex-col space-y-2" : "space-y-2"}>
                    {isUrlEncodedBulkEdit ? (
                      <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-tx-muted shrink-0">
                          <span>
                            {tRich('request.body.urlEncodedBulkHelp', undefined, {
                              k1: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
                              k2: (chunks) => <code className="text-sky-600 dark:text-sky-300">{chunks}</code>,
                            })}
                          </span>
                        </div>
                        <VariableTextarea
                          value={urlEncodedBulkText}
                          onValueChange={setUrlEncodedBulkText}
                          onKeyDown={(e) =>
                            handleCodeEditorKeyDown(e, {
                              onChange: (val) => setUrlEncodedBulkText(val),
                            })
                          }
                          placeholder="username: user123&#10;password: secret&#10;grant_type: password"
                          rows={6}
                          className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                        />
                      </div>
                    ) : (
                      <KeyValueEditor
                        items={
                          currentTab.bodyUrlEncoded && currentTab.bodyUrlEncoded.length > 0
                            ? currentTab.bodyUrlEncoded
                            : [{ id: 'u1', key: '', value: '', enabled: true }]
                        }
                        onUpdate={updateUrlEncodedItem}
                        onAdd={addUrlEncodedItem}
                        onRemove={removeUrlEncodedItem}
                        keyPlaceholder={t('request.body.urlEncodedKeyPlaceholder')}
                        valuePlaceholder={t('request.body.urlEncodedValuePlaceholder')}
                      />
                    )}
                  </div>
                ) : currentTab.bodyType === 'binary' ? (
                  /* Direct Raw Binary File Upload */
                  <div
                    className="space-y-3"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const file = e.dataTransfer.files?.[0];
                      if (file) {
                        setBodyBinaryFile({
                          name: file.name,
                          size: file.size,
                          type: file.type || 'application/octet-stream',
                          file,
                        });
                      }
                    }}
                  >
                    {currentTab.bodyBinaryFile?.file || currentTab.bodyBinaryFile?.name ? (
                      <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 dark:bg-sky-950/20 p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400">
                              <FileUp className="h-6 w-6" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-tx-primary">
                                  {currentTab.bodyBinaryFile.name}
                                </span>
                                {currentTab.bodyBinaryFile.size > 0 && (
                                  <span className="rounded bg-element px-1.5 py-0.5 text-[10px] font-mono text-tx-muted">
                                    {formatFileSize(currentTab.bodyBinaryFile.size)}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-tx-muted">
                                <span>{t('request.body.mimeTypeLabel')}</span>
                                <code className="rounded bg-card border border-line px-1.5 py-0.5 font-mono text-sky-600 dark:text-sky-300">
                                  {currentTab.bodyBinaryFile.type || 'application/octet-stream'}
                                </code>
                                {currentTab.bodyBinaryFile.needsReselection && (
                                  <span className="text-amber-500 dark:text-amber-300">
                                    {t('request.body.selectFileBeforeSending')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary cursor-pointer transition">
                              <RefreshCw className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                              <span>{t('request.body.replaceFile')}</span>
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    setBodyBinaryFile({
                                      name: file.name,
                                      size: file.size,
                                      type: file.type || 'application/octet-stream',
                                      file,
                                    });
                                  }
                                }}
                              />
                            </label>

                            <button
                              type="button"
                              onClick={() => setBodyBinaryFile(undefined)}
                              className="flex items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition"
                              title={t('request.body.removeFileTitle')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>{t('request.body.removeFile')}</span>
                            </button>
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-center gap-2 rounded-lg bg-element border border-line px-3 py-2 text-[11px] text-tx-muted">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                          <span>
                            {tRich(
                              'request.body.binaryHint',
                              { mimeType: currentTab.bodyBinaryFile.type || 'application/octet-stream' },
                              { ct: (chunks) => <code className="text-tx-secondary">{chunks}</code> },
                            )}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <label
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const file = e.dataTransfer.files?.[0];
                          if (file) {
                            setBodyBinaryFile({
                              name: file.name,
                              size: file.size,
                              type: file.type || 'application/octet-stream',
                              file,
                            });
                          }
                        }}
                        className="group flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-line bg-card/40 hover:border-sky-500/60 hover:bg-hover p-8 text-center cursor-pointer transition"
                      >
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setBodyBinaryFile({
                                name: file.name,
                                size: file.size,
                                type: file.type || 'application/octet-stream',
                                file,
                              });
                            }
                          }}
                        />
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-card border border-line text-tx-muted group-hover:scale-110 group-hover:text-sky-500 group-hover:border-sky-500/40 transition">
                          <UploadCloud className="h-6 w-6" />
                        </div>
                        <div className="mt-3 text-xs font-semibold text-tx-secondary group-hover:text-tx-primary transition">
                          {t('request.body.binaryDropTitle')}
                        </div>
                        <div className="mt-1 text-[11px] text-tx-muted max-w-sm">
                          {t('request.body.binaryDropSubtitle')}
                        </div>
                      </label>
                    )}
                  </div>
                ) : currentTab.bodyType === 'graphql' ? (
                  /* GraphQL Query & Variables Dual Editor */
                  <div className="flex-1 min-h-0 flex flex-col space-y-4">
                    {/* Query Editor */}
                    <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
                      <div className="flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-tx-secondary">
                          <Code2 className="h-3.5 w-3.5 text-pink-500 dark:text-pink-400" />
                          <span>{t('request.body.graphqlQueryTitle')}</span>
                        </div>
                        <button
                          type="button"
                          onClick={onBeautifyGraphQLQuery}
                          className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition shrink-0"
                          title={t('request.body.prettifyQueryTitle')}
                        >
                          <Sparkles className="h-3.5 w-3.5 text-pink-500 dark:text-pink-400" />
                          <span>{t('request.body.prettifyQuery')}</span>
                        </button>
                      </div>
                      <VariableTextarea
                        value={currentTab.graphqlQuery ?? currentTab.bodyContent}
                        onValueChange={(val) => {
                          setGraphqlQuery(val);
                          setBodyContent(val);
                          if (graphqlQueryError) setGraphqlQueryError(null);
                        }}
                        onKeyDown={(e) =>
                          handleCodeEditorKeyDown(e, {
                            onChange: (val) => {
                              setGraphqlQuery(val);
                              setBodyContent(val);
                              if (graphqlQueryError) setGraphqlQueryError(null);
                            },
                          })
                        }
                        placeholder={`query GetUsers($limit: Int) {\n  users(limit: $limit) {\n    id\n    name\n    email\n  }\n}`}
                        rows={8}
                        className="w-full flex-1 min-h-[100px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-pink-500 focus:outline-none focus:ring-1 focus:ring-pink-500 transition resize-y"
                      />
                      {graphqlQueryError && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{graphqlQueryError}</p>
                      )}
                    </div>

                    {/* Variables Editor */}
                    <div className="h-32 shrink-0 flex flex-col space-y-1.5">
                      <div className="flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-tx-secondary">
                          <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                          <span>{t('request.body.graphqlVarsTitle')}</span>
                        </div>
                        <button
                          type="button"
                          onClick={onBeautifyGraphQLVariables}
                          className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition shrink-0"
                          title={t('request.body.beautifyVarsTitle')}
                        >
                          <Sparkles className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                          <span>{t('request.body.beautifyVars')}</span>
                        </button>
                      </div>
                      <VariableTextarea
                        value={currentTab.graphqlVariables || ''}
                        onValueChange={(val) => {
                          setGraphqlVariables(val);
                          if (graphqlVariablesError) setGraphqlVariablesError(null);
                        }}
                        onKeyDown={(e) =>
                          handleCodeEditorKeyDown(e, {
                            onChange: (val) => {
                              setGraphqlVariables(val);
                              if (graphqlVariablesError) setGraphqlVariablesError(null);
                            },
                          })
                        }
                        placeholder={`{\n  "limit": 10\n}`}
                        rows={4}
                        className="w-full flex-1 min-h-[60px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                      />
                      {graphqlVariablesError && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{graphqlVariablesError}</p>
                      )}
                    </div>
                  </div>
                ) : currentTab.bodyType === 'json' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'json') ? (
                  <PayloadBuilder
                    key={`${currentTab.id}_json`}
                    format="json"
                    bodyContent={currentTab.bodyContent}
                    onBodyContentChange={setBodyContent}
                    onUndo={onUndo}
                    onRedo={onRedo}
                  />
                ) : currentTab.bodyType === 'xml' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'xml') ? (
                  <PayloadBuilder
                    key={`${currentTab.id}_xml`}
                    format="xml"
                    bodyContent={currentTab.bodyContent}
                    onBodyContentChange={setBodyContent}
                    onUndo={onUndo}
                    onRedo={onRedo}
                  />
                ) : currentTab.bodyType !== 'none' ? (
                  <div className="flex-1 min-h-0 flex flex-col space-y-1">
                    <VariableTextarea
                      value={currentTab.bodyContent}
                      onValueChange={(val) => {
                        setBodyContent(val);
                        if (jsonFormatError) setJsonFormatError(null);
                        if (xmlFormatError) setXmlFormatError(null);
                      }}
                      onKeyDown={(e) =>
                        handleCodeEditorKeyDown(e, {
                          onChange: (val) => {
                            setBodyContent(val);
                            if (jsonFormatError) setJsonFormatError(null);
                            if (xmlFormatError) setXmlFormatError(null);
                          },
                        })
                      }
                      placeholder={
                        currentTab.bodyType === 'raw' && currentTab.rawType === 'html'
                          ? '<!DOCTYPE html>\n<html>\n  <body>\n    <h1>Hello</h1>\n  </body>\n</html>'
                          : t('request.body.rawPlaceholder')
                      }
                      rows={6}
                      className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                    />
                    {jsonFormatError && (
                      <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{jsonFormatError}</p>
                    )}
                    {xmlFormatError && (
                      <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{xmlFormatError}</p>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-center rounded-xl border border-dashed border-line p-8 text-center text-xs text-tx-muted">
                    {t('request.body.emptyState')}
                  </div>
                )}
              </div>
);
