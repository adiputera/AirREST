import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  Bold,
  Check,
  Code,
  Edit3,
  Eye,
  FileCode2,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  RotateCcw,
  Save,
  Strikethrough,
  Table2,
  X,
} from 'lucide-react';
import { SafeMarkdown } from './SafeMarkdown';
import { validateDescriptionSafety } from '../lib/markdownRenderer';
import {
  applyMarkdownToolbarAction,
  applySafeMarkdownLink,
  type MarkdownToolbarAction,
} from '../lib/markdownToolbar';
import { t } from '../i18n';

export interface MarkdownDescriptionPanelProps {
  /** Current description value (either saved value in live mode, or active draft in explicit-save mode). */
  value: string;
  /** Whether the current user has permission to edit this description. */
  canEdit: boolean;
  /** 'explicit' shows Save/Cancel buttons (Collection & Folder); 'live' binds directly to parent state (Request). */
  saveMode: 'explicit' | 'live';
  /** Called whenever the user edits the Markdown text. */
  onChange: (nextValue: string) => void;
  /** Required in 'explicit' saveMode: persists the draft and returns true if saved. */
  onSave?: () => boolean | void;
  /** Required in 'explicit' saveMode: discards unsaved draft changes. */
  onCancel?: () => void;
  /** True when there are unsaved changes (for 'explicit' mode). */
  isDirty?: boolean;
  /** Placeholder copy when the description is empty. */
  emptyPlaceholder?: string;
  /** Optional read-only notice text when canEdit is false. */
  readOnlyLabel?: string;
  /** Unique scope key (e.g., collection/folder/request ID) so view/edit mode resets cleanly on tab switch. */
  scopeKey: string;
  /** Optional compact styling for Request Editor pane. */
  compact?: boolean;
}

export const MarkdownDescriptionPanel: React.FC<MarkdownDescriptionPanelProps> = ({
  value,
  canEdit,
  saveMode,
  onChange,
  onSave,
  onCancel,
  isDirty = false,
  emptyPlaceholder = t('collections.markdown.defaultEmptyPlaceholder'),
  readOnlyLabel = t('collections.markdown.defaultReadOnlyLabel'),
  scopeKey,
  compact = false,
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(() => Boolean(isDirty && canEdit));
  const [editorTab, setEditorTab] = useState<'write' | 'preview'>('write');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('https://');
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const linkSelectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const prevScopeKeyRef = useRef(scopeKey);

  // Reset editor mode when switching to a different entity
  useEffect(() => {
    if (prevScopeKeyRef.current !== scopeKey) {
      prevScopeKeyRef.current = scopeKey;
      setIsEditing(Boolean(isDirty && canEdit));
      setEditorTab('write');
      setValidationError(null);
      setLinkPopoverOpen(false);
      setLinkError(null);
    }
  }, [scopeKey, isDirty, canEdit]);

  // Exit edit mode if permissions become read-only
  useEffect(() => {
    if (!canEdit && isEditing) {
      setIsEditing(false);
      setLinkPopoverOpen(false);
    }
  }, [canEdit, isEditing]);

  // Clear stale error once value becomes safe
  useEffect(() => {
    if (!validationError) return;
    const check = validateDescriptionSafety(value);
    if (check.valid) {
      setValidationError(null);
    }
  }, [value, validationError]);

  const restoreTextareaFocus = useCallback((start: number, end: number) => {
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  }, []);

  const handleToolbarAction = useCallback(
    (action: MarkdownToolbarAction) => {
      if (!canEdit) return;
      setEditorTab('write');
      const el = textareaRef.current;
      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;
      const result = applyMarkdownToolbarAction(value, start, end, action);
      onChange(result.nextValue);
      restoreTextareaFocus(result.selectionStart, result.selectionEnd);
    },
    [canEdit, onChange, restoreTextareaFocus, value],
  );

  const handleOpenLinkPopover = useCallback(() => {
    if (!canEdit) return;
    setEditorTab('write');
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    linkSelectionRef.current = { start, end };
    const selectedText = value.slice(start, end).trim();
    setLinkLabelInput(selectedText);
    setLinkUrlInput('https://');
    setLinkError(null);
    setLinkPopoverOpen((open) => !open);
  }, [canEdit, value]);

  const handleConfirmInsertLink = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const { start, end } = linkSelectionRef.current;
      const res = applySafeMarkdownLink(value, start, end, linkUrlInput, linkLabelInput);
      if (!res.ok || !res.result) {
        setLinkError(res.error || t('collections.markdown.invalidUrlError'));
        return;
      }
      onChange(res.result.nextValue);
      setLinkPopoverOpen(false);
      setLinkError(null);
      restoreTextareaFocus(res.result.selectionStart, res.result.selectionEnd);
    },
    [linkLabelInput, linkUrlInput, onChange, restoreTextareaFocus, value],
  );

  const handleExplicitSave = useCallback(() => {
    const check = validateDescriptionSafety(value);
    if (!check.valid) {
      setValidationError(check.error || t('collections.markdown.unsafeContentError'));
      return;
    }
    setValidationError(null);
    const saved = onSave?.();
    if (saved !== false) {
      setIsEditing(false);
      setEditorTab('write');
      setLinkPopoverOpen(false);
    }
  }, [onSave, value]);

  const handleExplicitCancel = useCallback(() => {
    setValidationError(null);
    setLinkPopoverOpen(false);
    setIsEditing(false);
    setEditorTab('write');
    onCancel?.();
  }, [onCancel]);

  const handleDoneLiveEdit = useCallback(() => {
    const check = validateDescriptionSafety(value);
    if (!check.valid) {
      setValidationError(check.error || t('collections.markdown.unsafeContentError'));
      return;
    }
    setValidationError(null);
    setLinkPopoverOpen(false);
    setIsEditing(false);
    setEditorTab('write');
  }, [value]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const isMod = e.ctrlKey || e.metaKey;
    if (!isMod) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      handleToolbarAction('bold');
    } else if (key === 'i') {
      e.preventDefault();
      handleToolbarAction('italic');
    } else if (key === 'k') {
      e.preventDefault();
      handleOpenLinkPopover();
    } else if (key === 's' && saveMode === 'explicit') {
      e.preventDefault();
      e.stopPropagation();
      handleExplicitSave();
    }
  };

  const trimmedValue = (value || '').trim();
  const safetyStatus = trimmedValue ? validateDescriptionSafety(value) : { valid: true, normalized: '' };

  if (!isEditing) {
    return (
      <div className={`flex flex-col ${compact ? 'gap-2' : 'gap-3'}`}>
        {trimmedValue ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-tx-muted">
                <FileText className="h-3.5 w-3.5 text-sky-500/80" />
                <span>{t('collections.markdown.heading')}</span>
                {!canEdit && (
                  <span className="rounded-full border border-line bg-element px-2 py-0.5 text-[10px] text-tx-muted">
                    {readOnlyLabel}
                  </span>
                )}
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(true);
                    setEditorTab('write');
                    window.requestAnimationFrame(() => textareaRef.current?.focus());
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:border-sky-500/40 hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>{t('collections.markdown.editButton')}</span>
                </button>
              )}
            </div>

            {!safetyStatus.valid && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {t('collections.markdown.unsafeSaveWarning', { error: safetyStatus.error || '' })}
                </span>
              </div>
            )}

            <div className={`rounded-xl border border-line bg-card/40 ${compact ? 'p-3' : 'p-4'}`}>
              <SafeMarkdown content={value} />
            </div>
          </>
        ) : (
          <div
            onClick={() => {
              if (!canEdit) return;
              setIsEditing(true);
              setEditorTab('write');
              window.requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            role={canEdit ? 'button' : undefined}
            tabIndex={canEdit ? 0 : undefined}
            onKeyDown={(e) => {
              if (!canEdit) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsEditing(true);
                setEditorTab('write');
                window.requestAnimationFrame(() => textareaRef.current?.focus());
              }
            }}
            className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card/30 text-center transition ${
              compact ? 'px-4 py-6' : 'px-6 py-10'
            } ${
              canEdit
                ? 'cursor-pointer hover:border-sky-500/50 hover:bg-sky-500/5'
                : 'opacity-80'
            }`}
          >
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-tx-muted">
              <FileText className="h-4 w-4" />
            </div>
            <p className="text-xs font-medium text-tx-primary">
              {canEdit ? t('collections.markdown.noDescriptionYet') : t('collections.markdown.noDescriptionProvided')}
            </p>
            <p className="mt-1 max-w-md text-[11.5px] leading-relaxed text-tx-muted">
              {canEdit ? emptyPlaceholder : t('collections.markdown.readOnlyAccessHint')}
            </p>
            {canEdit && (
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-600 dark:text-sky-400">
                <Edit3 className="h-3.5 w-3.5" />
                <span>{t('collections.markdown.addDescriptionButton')}</span>
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {/* Top Bar: Write / Preview Tabs + Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-lg border border-line bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setEditorTab('write')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
              editorTab === 'write'
                ? 'bg-card text-tx-primary shadow-xs'
                : 'text-tx-muted hover:text-tx-primary'
            }`}
          >
            <Edit3 className="h-3 w-3" />
            <span>{t('collections.markdown.tabWrite')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditorTab('preview');
              setLinkPopoverOpen(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
              editorTab === 'preview'
                ? 'bg-card text-tx-primary shadow-xs'
                : 'text-tx-muted hover:text-tx-primary'
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>{t('collections.markdown.tabPreview')}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {saveMode === 'explicit' ? (
            <>
              <button
                type="button"
                onClick={handleExplicitCancel}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t('common.actions.cancel')}</span>
              </button>
              <button
                type="button"
                onClick={handleExplicitSave}
                disabled={!isDirty && Boolean(safetyStatus.valid)}
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1 text-xs font-semibold text-white shadow-xs hover:bg-sky-400 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                title={t('collections.markdown.saveDescriptionButton')}
              >
                <Save className="h-3 w-3" />
                <span>{t('collections.markdown.saveButton')}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleDoneLiveEdit}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
            >
              <Check className="h-3.5 w-3.5 text-emerald-500" />
              <span>{t('collections.markdown.doneButton')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Validation Error Banner */}
      {(validationError || !safetyStatus.valid) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{validationError || safetyStatus.error}</span>
        </div>
      )}

      {/* Editor Surface */}
      <div className="relative overflow-hidden rounded-xl border border-line bg-surface">
        {editorTab === 'write' && (
          <div
            role="toolbar"
            aria-label={t('collections.markdown.toolbarAria')}
            className="flex flex-wrap items-center gap-0.5 border-b border-line bg-card/70 px-2 py-1.5"
          >
            <ToolbarButton icon={<Heading1 className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarHeading1')} onClick={() => handleToolbarAction('h1')} />
            <ToolbarButton icon={<Heading2 className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarHeading2')} onClick={() => handleToolbarAction('h2')} />
            <ToolbarButton icon={<Heading3 className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarHeading3')} onClick={() => handleToolbarAction('h3')} />
            <ToolbarDivider />
            <ToolbarButton icon={<Bold className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarBold')} onClick={() => handleToolbarAction('bold')} />
            <ToolbarButton icon={<Italic className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarItalic')} onClick={() => handleToolbarAction('italic')} />
            <ToolbarButton icon={<Strikethrough className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarStrikethrough')} onClick={() => handleToolbarAction('strike')} />
            <ToolbarDivider />
            <ToolbarButton icon={<Code className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarInlineCode')} onClick={() => handleToolbarAction('inlineCode')} />
            <ToolbarButton icon={<FileCode2 className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarCodeBlock')} onClick={() => handleToolbarAction('codeBlock')} />
            <ToolbarButton
              icon={<Link2 className="h-3.5 w-3.5" />}
              label={t('collections.markdown.toolbarInsertLink')}
              active={linkPopoverOpen}
              onClick={handleOpenLinkPopover}
            />
            <ToolbarDivider />
            <ToolbarButton icon={<List className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarBulletList')} onClick={() => handleToolbarAction('ul')} />
            <ToolbarButton icon={<ListOrdered className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarNumberedList')} onClick={() => handleToolbarAction('ol')} />
            <ToolbarButton icon={<ListChecks className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarTaskList')} onClick={() => handleToolbarAction('task')} />
            <ToolbarDivider />
            <ToolbarButton icon={<Quote className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarBlockquote')} onClick={() => handleToolbarAction('quote')} />
            <ToolbarButton icon={<Table2 className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarInsertTable')} onClick={() => handleToolbarAction('table')} />
            <ToolbarButton icon={<Minus className="h-3.5 w-3.5" />} label={t('collections.markdown.toolbarHorizontalRule')} onClick={() => handleToolbarAction('hr')} />
          </div>
        )}

        {/* Inline Safe Link Insert Popover */}
        {editorTab === 'write' && linkPopoverOpen && (
          <form
            onSubmit={handleConfirmInsertLink}
            className="flex flex-wrap items-end gap-2 border-b border-line bg-card px-3 py-2 text-xs"
          >
            <div className="min-w-[140px] flex-1">
              <label className="mb-0.5 block text-[10.5px] font-medium text-tx-muted">{t('collections.markdown.linkTextLabel')}</label>
              <input
                type="text"
                value={linkLabelInput}
                onChange={(e) => setLinkLabelInput(e.target.value)}
                placeholder={t('collections.markdown.linkTextPlaceholder')}
                className="w-full rounded-md border border-line bg-surface px-2 py-1 text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="min-w-[200px] flex-[2]">
              <label className="mb-0.5 block text-[10.5px] font-medium text-tx-muted">
                {t('collections.markdown.linkUrlLabel')}
              </label>
              <input
                type="text"
                value={linkUrlInput}
                onChange={(e) => {
                  setLinkUrlInput(e.target.value);
                  if (linkError) setLinkError(null);
                }}
                placeholder={t('collections.markdown.linkUrlPlaceholder')}
                autoFocus
                className="w-full rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs text-tx-primary focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1">
              <button
                type="submit"
                className="rounded-md bg-sky-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-400 transition cursor-pointer"
              >
                {t('collections.markdown.insertLinkButton')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkPopoverOpen(false);
                  setLinkError(null);
                }}
                className="rounded-md p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                aria-label={t('collections.markdown.closeLinkFormAria')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {linkError && (
              <p className="w-full text-[11px] text-rose-500 dark:text-rose-400">{linkError}</p>
            )}
          </form>
        )}

        {editorTab === 'write' ? (
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            placeholder={emptyPlaceholder}
            rows={compact ? 6 : 12}
            spellCheck
            className={`w-full resize-y bg-transparent p-3 font-mono text-xs leading-relaxed text-tx-primary placeholder:text-tx-faint focus:outline-none select-text ${
              compact ? 'min-h-[140px]' : 'min-h-[240px]'
            }`}
          />
        ) : (
          <div className={`p-4 ${compact ? 'min-h-[140px]' : 'min-h-[240px]'}`}>
            {trimmedValue ? (
              <SafeMarkdown content={value} />
            ) : (
              <p className="text-xs italic text-tx-muted">{t('collections.markdown.previewEmpty')}</p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[10.5px] text-tx-faint">
        <span>{t('collections.markdown.footerGfmHint')}</span>
        {saveMode === 'live' && (
          <span>{t('collections.markdown.footerAutoDraftHint')}</span>
        )}
      </div>
    </div>
  );
};

const ToolbarButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}> = ({ icon, label, active = false, onClick }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={active || undefined}
    onClick={onClick}
    className={`rounded-md p-1.5 transition cursor-pointer ${
      active
        ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
        : 'text-tx-muted hover:bg-hover hover:text-tx-primary'
    }`}
  >
    {icon}
  </button>
);

const ToolbarDivider: React.FC = () => (
  <span aria-hidden="true" className="mx-1 h-4 w-px bg-line" />
);
