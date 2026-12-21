import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Code2,
  Eye,
  Sliders,
  Plus,
  Copy,
  Check,
  Sparkles,
  AlertCircle,
  RotateCcw,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { PayloadBuilderConfig, PayloadNode } from '../../types/payloadBuilder';
import {
  treeToJson,
  treeToXml,
  createDefaultPayloadNode,
  createInitialPayloadConfig,
  sanitizeXmlTagName,
} from '../../lib/payloadCompiler';
import { jsonToTree, xmlToTree } from '../../lib/payloadReverseParser';
import { PayloadNodeRow } from './PayloadNodeRow';
import { beautifyJson, beautifyXml, compileEffectiveJsonPayload, sanitizeRelaxedJson } from '../../lib/formatters';
import { useBackHandler } from '../../lib/backNavigation';
import { CodeEditor, CodeEditorHandle } from '../editor/CodeEditor';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';

interface PayloadBuilderProps {
  format: 'json' | 'xml';
  bodyContent: string;
  onBodyContentChange: (newContent: string, isDiscrete?: boolean) => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

type ViewMode = 'builder' | 'preview' | 'raw';

export const PayloadBuilder: React.FC<PayloadBuilderProps> = ({
  format,
  bodyContent,
  onBodyContentChange,
  onUndo,
  onRedo,
}) => {
  const initialParse = useMemo(() => {
    if (bodyContent && bodyContent.trim()) {
      return format === 'json' ? jsonToTree(bodyContent) : xmlToTree(bodyContent);
    }
    return { config: createInitialPayloadConfig('object') };
  }, [bodyContent, format]);

  // Default to 'raw' view mode as requested, preserving comments, whitespace, and user formatting
  const [viewMode, setViewMode] = useState<ViewMode>('raw');

  const [copied, setCopied] = useState(false);
  const [parseError, setParseError] = useState<string | null>(initialParse.error || null);
  const [rawText, setRawText] = useState(bodyContent || '');
  const [isExpandedModalOpen, setIsExpandedModalOpen] = useState(false);

  // Initialize builder tree configuration
  const [builderConfig, setBuilderConfig] = useState<PayloadBuilderConfig>(() => {
    return initialParse.config || createInitialPayloadConfig('object');
  });

  const isInternalUpdateRef = useRef(false);
  const validateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeEditorRef = useRef<CodeEditorHandle>(null);
  const modalCodeEditorRef = useRef<CodeEditorHandle>(null);

  // Lightweight debounced real-time syntax validation for raw editor (500ms idle delay)
  // Validates syntax directly without generating heavy AST trees or triggering re-renders during typing
  const triggerValidation = useCallback(
    (text: string, delay = 500) => {
      if (validateTimerRef.current) {
        clearTimeout(validateTimerRef.current);
      }
      validateTimerRef.current = setTimeout(() => {
        const trimmed = text.trim();
        if (!trimmed) {
          setParseError(null);
          return;
        }

        if (format === 'json') {
          try {
            JSON.parse(trimmed);
            setParseError(null);
          } catch {
            try {
              const clean = sanitizeRelaxedJson(trimmed);
              JSON.parse(clean);
              setParseError(null);
            } catch (cleanErr: unknown) {
              setParseError(
                cleanErr instanceof Error
                  ? cleanErr.message
                  : t('request.payload.builder.invalidJson')
              );
            }
          }
        } else {
          // Fast XML validation via DOMParser without building full AST
          if (typeof DOMParser !== 'undefined') {
            const parser = new DOMParser();
            const doc = parser.parseFromString(trimmed, 'application/xml');
            const pErr = doc.querySelector('parsererror');
            if (pErr) {
              setParseError(
                pErr.textContent?.split('\n')[0] || t('request.payload.builder.invalidXml')
              );
            } else {
              setParseError(null);
            }
          } else {
            const res = xmlToTree(trimmed);
            setParseError(res.error || null);
          }
        }
      }, delay);
    },
    [format]
  );

  useEffect(() => {
    return () => {
      if (validateTimerRef.current) {
        clearTimeout(validateTimerRef.current);
      }
    };
  }, []);

  // Register back navigation handler for expanded modal
  useBackHandler(isExpandedModalOpen, () => setIsExpandedModalOpen(false), 25);

  // Close modal on Escape
  useEffect(() => {
    if (!isExpandedModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsExpandedModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExpandedModalOpen]);

  // Serializer function
  const compileTree = useCallback(
    (config: PayloadBuilderConfig, includeCommented = true): string => {
      return format === 'json' ? treeToJson(config, { includeCommented }) : treeToXml(config);
    },
    [format]
  );

  // Synchronize builder changes to bodyContent
  const updateBuilderConfig = useCallback(
    (updater: (prev: PayloadBuilderConfig) => PayloadBuilderConfig) => {
      setBuilderConfig((prev) => {
        const next = updater(prev);
        const compiled = compileTree(next, true);
        isInternalUpdateRef.current = true;
        onBodyContentChange(compiled);
        setRawText(compiled);
        setParseError(null);
        return next;
      });
    },
    [compileTree, onBodyContentChange]
  );

  // Keep builderConfig and rawText synced when bodyContent changes externally (e.g. storage hydration, tab switch)
  useEffect(() => {
    if (isInternalUpdateRef.current) {
      isInternalUpdateRef.current = false;
      return;
    }

    const text = bodyContent || '';
    setRawText(text);

    if (text.trim()) {
      const parsed = format === 'json' ? jsonToTree(text) : xmlToTree(text);
      if (parsed.config) {
        setBuilderConfig(parsed.config);
        setParseError(null);
      } else if (parsed.error) {
        setParseError(parsed.error);
        setViewMode('raw');
      }
    } else {
      setBuilderConfig(createInitialPayloadConfig('object'));
      setParseError(null);
    }
  }, [bodyContent, format]);

  // Switch between view modes with automatic two-way sync
  const handleSelectViewMode = (mode: ViewMode) => {
    if ((mode === 'builder' || mode === 'preview') && viewMode === 'raw') {
      // User switched from Raw to Builder/Preview: attempt reverse parse
      const res = format === 'json' ? jsonToTree(rawText) : xmlToTree(rawText);
      if (res.error) {
        if (mode === 'builder') {
          setParseError(t('request.payload.builder.reverseParseFailed', { error: res.error }));
        } else {
          setParseError(null);
        }
      } else if (res.config) {
        setBuilderConfig(res.config);
        setParseError(null);
      }
    } else {
      setParseError(null);
    }
    setViewMode(mode);
  };

  // Manual "Sync from Raw" action
  const handleSyncFromRaw = () => {
    const res = format === 'json' ? jsonToTree(rawText) : xmlToTree(rawText);
    if (res.error) {
      setParseError(res.error);
    } else if (res.config) {
      setBuilderConfig(res.config);
      onBodyContentChange(rawText);
      setParseError(null);
      setViewMode('builder');
    }
  };

  // Format / Beautify action
  const handleBeautify = () => {
    if (format === 'json') {
      const res = beautifyJson(rawText);
      if (res.error) {
        setParseError(t('request.payload.builder.beautifyJsonError', { error: res.error }));
      } else {
        setRawText(res.formatted);
        onBodyContentChange(res.formatted, true);
        setParseError(null);
      }
    } else {
      const res = beautifyXml(rawText);
      if (res.error) {
        setParseError(t('request.payload.builder.beautifyXmlError', { error: res.error }));
      } else {
        setRawText(res.formatted);
        onBodyContentChange(res.formatted, true);
        setParseError(null);
      }
    }
  };

  // Compiled text for builder sync and effective outbound preview
  const compiledText = useMemo(() => {
    return compileTree(builderConfig, true);
  }, [compileTree, builderConfig]);

  const previewText = useMemo(() => {
    if (format === 'json') {
      if (!rawText.trim()) {
        return compileTree(builderConfig, false);
      }
      const effective = compileEffectiveJsonPayload(rawText);
      if (!effective.trim()) {
        return builderConfig.rootType === 'list' ? '[]' : '{}';
      }
      return effective;
    }
    return compileTree(builderConfig, false);
  }, [format, rawText, compileTree, builderConfig]);

  // Copy compiled output to clipboard
  const handleCopy = () => {
    const textToCopy =
      viewMode === 'raw'
        ? rawText
        : viewMode === 'preview'
          ? previewText
          : compiledText;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };





  // Add Root Field / Item
  const handleAddRootNode = () => {
    updateBuilderConfig((prev) => {
      const isList = prev.rootType === 'list';
      const newNode = createDefaultPayloadNode({
        key: isList ? '' : `field_${prev.nodes.length + 1}`,
        type: 'string',
        value: '',
      });
      return {
        ...prev,
        nodes: [...prev.nodes, newNode],
      };
    });
  };

  // Switch Root Type (Object <-> List)
  const handleToggleRootType = (rootType: 'object' | 'list') => {
    updateBuilderConfig((prev) => {
      if (prev.rootType === rootType) return prev;
      return {
        ...prev,
        rootType,
      };
    });
  };

  // Expand / Collapse All
  const handleToggleAllCollapse = (collapse: boolean) => {
    const applyCollapse = (nodes: PayloadNode[]): PayloadNode[] => {
      return nodes.map((n) => ({
        ...n,
        isCollapsed: collapse,
        children: n.children ? applyCollapse(n.children) : undefined,
      }));
    };

    updateBuilderConfig((prev) => ({
      ...prev,
      nodes: applyCollapse(prev.nodes),
    }));
  };

  // Node CRUD handlers
  const handleUpdateNode = (nodeId: string, updatedNode: PayloadNode) => {
    updateBuilderConfig((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? updatedNode : n)),
    }));
  };

  const handleDeleteNode = (nodeId: string) => {
    updateBuilderConfig((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
    }));
  };

  const byteSize = useMemo(() => {
    const text = viewMode === 'raw' ? rawText : viewMode === 'preview' ? previewText : compiledText;
    return new TextEncoder().encode(text).length;
  }, [viewMode, rawText, previewText, compiledText]);

  // Shared Sub-Views
  const renderBuilderView = (_isModal: boolean) => (
    <div className="flex-1 min-h-0 flex flex-col space-y-3">
      {/* Builder Sub-Header: Root Type Switcher & XML Tags */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-element/50 p-2 text-xs shrink-0">
        {/* Root Type Buttons */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-tx-muted font-medium">{t('request.payload.builder.rootLabel')}</span>
          <div className="flex rounded-lg border border-line bg-card p-0.5">
            <button
              type="button"
              onClick={() => handleToggleRootType('object')}
              className={`rounded px-2.5 py-0.5 font-mono text-xs font-medium transition ${
                builderConfig.rootType === 'object'
                  ? 'bg-sky-500/20 text-sky-600 dark:text-sky-400 font-bold shadow-xs'
                  : 'text-tx-muted hover:text-tx-primary'
              }`}
            >
              {`{ } ${t('request.payload.builder.rootObject')}`}
            </button>
            <button
              type="button"
              onClick={() => handleToggleRootType('list')}
              className={`rounded px-2.5 py-0.5 font-mono text-xs font-medium transition ${
                builderConfig.rootType === 'list'
                  ? 'bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs'
                  : 'text-tx-muted hover:text-tx-primary'
              }`}
            >
              {`[ ] ${t('request.payload.builder.rootList')}`}
            </button>
          </div>

          {/* XML Root / Container Tag Inputs */}
          {format === 'xml' && (
            <div className="flex items-center gap-2 pl-2 border-l border-line">
              {builderConfig.rootType === 'object' ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-tx-muted">{t('request.payload.builder.rootTagLabel')}</span>
                  <input
                    type="text"
                    value={builderConfig.rootKey || 'request'}
                    onChange={(e) =>
                      updateBuilderConfig((prev) => ({
                        ...prev,
                        rootKey: sanitizeXmlTagName(e.target.value, 'request'),
                      }))
                    }
                    placeholder="request"
                    className="w-24 rounded border border-line bg-card px-2 py-0.5 font-mono text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-tx-muted">{t('request.payload.builder.containerTagLabel')}</span>
                    <input
                      type="text"
                      value={builderConfig.xmlContainerTag || 'items'}
                      onChange={(e) =>
                        updateBuilderConfig((prev) => ({
                          ...prev,
                          xmlContainerTag: sanitizeXmlTagName(e.target.value, 'items'),
                        }))
                      }
                      placeholder="items"
                      className="w-20 rounded border border-line bg-card px-2 py-0.5 font-mono text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-tx-muted">{t('request.payload.builder.itemTagLabel')}</span>
                    <input
                      type="text"
                      value={builderConfig.xmlItemTag || 'item'}
                      onChange={(e) =>
                        updateBuilderConfig((prev) => ({
                          ...prev,
                          xmlItemTag: sanitizeXmlTagName(e.target.value, 'item'),
                        }))
                      }
                      placeholder="item"
                      className="w-16 rounded border border-line bg-card px-2 py-0.5 font-mono text-xs text-tx-primary focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tree Utilities */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleToggleAllCollapse(false)}
            className="text-[11px] text-tx-muted hover:text-tx-primary px-1.5 py-0.5 rounded transition"
            title={t('request.payload.builder.expandAllTreeTitle')}
          >
            {t('request.payload.builder.expandAll')}
          </button>
          <button
            type="button"
            onClick={() => handleToggleAllCollapse(true)}
            className="text-[11px] text-tx-muted hover:text-tx-primary px-1.5 py-0.5 rounded transition"
            title={t('request.payload.builder.collapseAllTreeTitle')}
          >
            {t('request.payload.builder.collapseAll')}
          </button>
        </div>
      </div>

      {/* Tree Node List Container */}
      <div
        className="flex-1 min-h-[140px] rounded-xl border border-line bg-surface p-2 space-y-1 overflow-y-auto"
      >
        {builderConfig.nodes.map((node, idx) => (
          <PayloadNodeRow
            key={node.id || `root_${idx}`}
            node={node}
            parentType={builderConfig.rootType}
            index={idx}
            level={0}
            isXmlMode={format === 'xml'}
            onUpdate={(updated) => handleUpdateNode(node.id, updated)}
            onDelete={() => handleDeleteNode(node.id)}
          />
        ))}

        {builderConfig.nodes.length === 0 && (
          <div className="py-6 text-center text-xs text-tx-muted">
            {t('request.payload.builder.emptyNodes')}
          </div>
        )}
      </div>

      {/* Add Root Field Button */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleAddRootNode}
          className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 text-sky-500" />
          <span>
            {builderConfig.rootType === 'list'
              ? t('request.payload.builder.addItem')
              : t('request.payload.builder.addField')}
          </span>
        </button>
      </div>
    </div>
  );

  const renderPreviewView = (_isModal: boolean) => (
    <div className="flex-1 min-h-0 flex flex-col space-y-2">
      <div className="flex items-center justify-between text-[11px] text-tx-muted shrink-0">
        <span>
          {t('request.payload.builder.previewSubtitle', { format: format.toUpperCase() })}
        </span>
      </div>

      <pre
        className="w-full flex-1 min-h-[140px] overflow-auto rounded-xl border border-line bg-element p-3.5 font-mono text-xs text-tx-primary select-text leading-relaxed"
      >
        <code>{previewText || (format === 'json' ? '{}' : '<request />')}</code>
      </pre>
    </div>
  );

  const renderRawView = (isModal: boolean) => (
    <div className="flex-1 min-h-0 flex flex-col space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-tx-muted shrink-0">
        <span>{t('request.payload.builder.rawSubtitle', { format: format.toUpperCase() })}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => (isModal ? modalCodeEditorRef.current?.foldAll() : codeEditorRef.current?.foldAll())}
            className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-xs text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
            title={t('request.payload.builder.collapseAllCodeTitle')}
          >
            <Minimize2 className="h-3 w-3" />
            <span>{t('request.payload.builder.collapseAll')}</span>
          </button>
          <button
            type="button"
            onClick={() => (isModal ? modalCodeEditorRef.current?.unfoldAll() : codeEditorRef.current?.unfoldAll())}
            className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-xs text-tx-muted hover:text-tx-primary hover:bg-hover transition cursor-pointer"
            title={t('request.payload.builder.expandAllCodeTitle')}
          >
            <Maximize2 className="h-3 w-3" />
            <span>{t('request.payload.builder.expandAll')}</span>
          </button>
          <button
            type="button"
            onClick={handleSyncFromRaw}
            className="flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline font-semibold ml-1 pl-2 border-l border-line"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t('request.payload.builder.syncToBuilder')}</span>
          </button>
        </div>
      </div>

      <CodeEditor
        ref={isModal ? modalCodeEditorRef : codeEditorRef}
        value={rawText}
        onChange={(val, isDiscrete) => {
          isInternalUpdateRef.current = true;
          setRawText(val);
          onBodyContentChange(val, isDiscrete);
          triggerValidation(val, 500);
        }}
        language={format}
        historyMode="external"
        onUndo={onUndo}
        onRedo={onRedo}
        height="100%"
        minHeight={140}
        placeholder={
          format === 'json'
            ? '{\n  "title": "foo",\n  "count": 1\n}'
            : '<request>\n  <title>foo</title>\n</request>'
        }
        className="flex-1 min-h-0"
      />
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3">
      {/* Top Segmented Navigation & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5 shrink-0">
        {/* Segmented Mode Control */}
        <div className="flex items-center rounded-xl border border-line bg-element p-0.5">
          <button
            type="button"
            onClick={() => handleSelectViewMode('raw')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              viewMode === 'raw'
                ? 'bg-card text-amber-600 dark:text-amber-400 font-semibold shadow-sm'
                : 'text-tx-muted hover:text-tx-primary'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{t('request.payload.builder.tabRaw')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectViewMode('builder')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              viewMode === 'builder'
                ? 'bg-card text-sky-600 dark:text-sky-400 font-semibold shadow-sm'
                : 'text-tx-muted hover:text-tx-primary'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>{t('request.payload.builder.tabBuilder')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectViewMode('preview')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              viewMode === 'preview'
                ? 'bg-card text-emerald-600 dark:text-emerald-400 font-semibold shadow-sm'
                : 'text-tx-muted hover:text-tx-primary'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{t('request.payload.builder.tabPreview')}</span>
          </button>
        </div>

        {/* Right Action Utilities */}
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-tx-muted">
            {t('request.payload.builder.byteSize', { bytes: byteSize })}
          </span>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            title={t('request.payload.builder.copyTitle')}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-500 font-semibold">{t('request.payload.builder.copied')}</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-sky-500" />
                <span>{t('request.payload.builder.copy')}</span>
              </>
            )}
          </button>

          {/* 4-Arrow Expand Button for Fullscreen/Modal View */}
          <button
            type="button"
            onClick={() => setIsExpandedModalOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            title={t('request.payload.builder.expandTitle')}
          >
            <Maximize2 className="h-3.5 w-3.5 text-tx-muted hover:text-sky-500" />
            <span>{t('request.payload.builder.expand')}</span>
          </button>
        </div>
      </div>

      {/* Parse Error Alert Banner (if any) */}
      {parseError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400 shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1 font-mono text-[11px]">{parseError}</span>
          <button
            type="button"
            onClick={() => setParseError(null)}
            className="text-rose-500 hover:text-rose-700 font-bold px-1"
          >
            ×
          </button>
        </div>
      )}

      {/* ACTIVE INLINE VIEW */}
      {viewMode === 'builder' && renderBuilderView(false)}
      {viewMode === 'preview' && renderPreviewView(false)}
      {viewMode === 'raw' && renderRawView(false)}

      {/* EXPANDED FULL-SCREEN / LARGE MODAL POP-UP */}
      {isExpandedModalOpen && (
        <div data-payload-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 md:p-6 animate-in fade-in duration-150">
          <div className="flex flex-col w-full max-w-6xl h-[92vh] max-h-[960px] rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden">
            {/* Modal Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 bg-element/40 shrink-0">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-500">
                    <Code2 className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-tx-primary">{t('request.payload.builder.modalTitle')}</span>
                      <span className="rounded bg-sky-500/10 border border-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400">
                        {format.toUpperCase()}
                      </span>
                    </div>
                    <span className="text-[11px] text-tx-muted hidden sm:inline">
                      {t('request.payload.builder.modalSubtitle')}
                    </span>
                  </div>
                </div>

                {/* Segmented Mode Control in Modal Header */}
                <div className="flex items-center rounded-xl border border-line bg-element p-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => handleSelectViewMode('raw')}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                      viewMode === 'raw'
                        ? 'bg-card text-amber-600 dark:text-amber-400 font-semibold shadow-sm'
                        : 'text-tx-muted hover:text-tx-primary'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{t('request.payload.builder.tabRaw')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectViewMode('builder')}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                      viewMode === 'builder'
                        ? 'bg-card text-sky-600 dark:text-sky-400 font-semibold shadow-sm'
                        : 'text-tx-muted hover:text-tx-primary'
                    }`}
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    <span>{t('request.payload.builder.tabBuilder')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectViewMode('preview')}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                      viewMode === 'preview'
                        ? 'bg-card text-emerald-600 dark:text-emerald-400 font-semibold shadow-sm'
                        : 'text-tx-muted hover:text-tx-primary'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{t('request.payload.builder.tabPreview')}</span>
                  </button>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="flex items-center gap-2">
                {/* Beautify Button inside modal */}
                <button
                  type="button"
                  onClick={handleBeautify}
                  className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  title={t('request.payload.builder.beautifyFormatTitle', { format: format.toUpperCase() })}
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                  <span>{t('request.payload.builder.beautifyFormat', { format: format.toUpperCase() })}</span>
                </button>

                <span className="font-mono text-xs text-tx-muted px-1">
                  {t('request.payload.builder.byteSize', { bytes: byteSize })}
                </span>

                {/* Copy Button */}
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                  title={t('request.payload.builder.copyTitle')}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span className="text-emerald-500 font-semibold">{t('request.payload.builder.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-sky-500" />
                      <span>{t('request.payload.builder.copy')}</span>
                    </>
                  )}
                </button>

                {/* Collapse Button with 4-Arrow Minimize Icon */}
                <button
                  type="button"
                  onClick={() => setIsExpandedModalOpen(false)}
                  className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-tx-primary hover:bg-hover transition cursor-pointer ml-1"
                  title={t('request.payload.builder.collapseModalTitle')}
                >
                  <Minimize2 className="h-3.5 w-3.5 text-tx-muted" />
                  <span>{t('request.payload.builder.collapse')}</span>
                </button>
              </div>
            </div>

            {/* Parse Error Alert in Modal */}
            {parseError && (
              <div className="mx-5 mt-3 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400 shrink-0">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="flex-1 font-mono text-[11px]">{parseError}</span>
                <button
                  type="button"
                  onClick={() => setParseError(null)}
                  className="text-rose-500 hover:text-rose-700 font-bold px-1"
                >
                  ×
                </button>
              </div>
            )}

            {/* Modal Main Content Area */}
            <div className="flex-1 min-h-0 p-5 overflow-hidden flex flex-col bg-app">
              {viewMode === 'builder' && renderBuilderView(true)}
              {viewMode === 'preview' && renderPreviewView(true)}
              {viewMode === 'raw' && renderRawView(true)}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-line px-5 py-2.5 bg-element/30 text-xs text-tx-muted shrink-0">
              <div className="flex items-center gap-2 text-[11px]">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>
                  {tRich('request.payload.builder.modalFooterHint', undefined, {
                    kbd: (chunks) => (
                      <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] text-tx-primary">
                        {chunks}
                      </kbd>
                    ),
                    b: (chunks) => <b>{chunks}</b>,
                  })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsExpandedModalOpen(false)}
                className="rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-medium px-4 py-1 text-xs transition shadow-sm cursor-pointer"
              >
                {t('request.payload.builder.collapse')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
