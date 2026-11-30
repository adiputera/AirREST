import { sanitizeMarkdownUrl } from './markdownRenderer';

export interface MarkdownSelectionResult {
  nextValue: string;
  selectionStart: number;
  selectionEnd: number;
}

export type MarkdownToolbarAction =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'inlineCode'
  | 'codeBlock'
  | 'ul'
  | 'ol'
  | 'task'
  | 'quote'
  | 'table'
  | 'hr';

function clampSelection(value: string, start: number, end: number): [number, number] {
  const s = Math.max(0, Math.min(value.length, Math.min(start, end)));
  const e = Math.max(0, Math.min(value.length, Math.max(start, end)));
  return [s, e];
}

function wrapInline(
  value: string,
  rawStart: number,
  rawEnd: number,
  prefix: string,
  suffix: string,
  placeholder: string,
): MarkdownSelectionResult {
  const [start, end] = clampSelection(value, rawStart, rawEnd);
  const selected = value.slice(start, end);

  // Toggle off if already wrapped immediately outside selection
  if (
    start >= prefix.length &&
    value.slice(start - prefix.length, start) === prefix &&
    value.slice(end, end + suffix.length) === suffix
  ) {
    const nextValue =
      value.slice(0, start - prefix.length) +
      selected +
      value.slice(end + suffix.length);
    return {
      nextValue,
      selectionStart: start - prefix.length,
      selectionEnd: end - prefix.length,
    };
  }

  const inner = selected || placeholder;
  const nextValue = value.slice(0, start) + prefix + inner + suffix + value.slice(end);
  return {
    nextValue,
    selectionStart: start + prefix.length,
    selectionEnd: start + prefix.length + inner.length,
  };
}

function getSelectedLineRange(value: string, start: number, end: number): [number, number] {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  let lineEnd = value.indexOf('\n', end);
  if (lineEnd === -1) lineEnd = value.length;
  return [lineStart, lineEnd];
}

function applyHeadingPrefix(
  value: string,
  rawStart: number,
  rawEnd: number,
  level: 1 | 2 | 3,
): MarkdownSelectionResult {
  const [start, end] = clampSelection(value, rawStart, rawEnd);
  const [lineStart, lineEnd] = getSelectedLineRange(value, start, end);
  const block = value.slice(lineStart, lineEnd);
  const prefix = `${'#'.repeat(level)} `;
  const lines = block.split('\n');
  const allHaveSameHeading = lines.every((l) => l.startsWith(prefix));

  const nextLines = lines.map((line) => {
    if (allHaveSameHeading) {
      return line.slice(prefix.length);
    }
    const stripped = line.replace(/^#{1,6}\s+/, '');
    return `${prefix}${stripped || 'Heading'}`;
  });
  const replacement = nextLines.join('\n');
  const nextValue = value.slice(0, lineStart) + replacement + value.slice(lineEnd);
  return {
    nextValue,
    selectionStart: lineStart,
    selectionEnd: lineStart + replacement.length,
  };
}

function applyLinePrefix(
  value: string,
  rawStart: number,
  rawEnd: number,
  kind: 'ul' | 'ol' | 'task' | 'quote',
): MarkdownSelectionResult {
  const [start, end] = clampSelection(value, rawStart, rawEnd);
  const [lineStart, lineEnd] = getSelectedLineRange(value, start, end);
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');

  let nextLines: string[];
  if (kind === 'ul') {
    const allPrefixed = lines.every((l) => /^[-*+]\s+/.test(l));
    nextLines = lines.map((l) =>
      allPrefixed ? l.replace(/^[-*+]\s+/, '') : `- ${l || 'List item'}`,
    );
  } else if (kind === 'ol') {
    const allPrefixed = lines.every((l) => /^\d+\.\s+/.test(l));
    nextLines = lines.map((l, idx) =>
      allPrefixed ? l.replace(/^\d+\.\s+/, '') : `${idx + 1}. ${l || 'List item'}`,
    );
  } else if (kind === 'task') {
    const allPrefixed = lines.every((l) => /^-\s+\[[ xX]\]\s+/.test(l));
    nextLines = lines.map((l) =>
      allPrefixed ? l.replace(/^-\s+\[[ xX]\]\s+/, '') : `- [ ] ${l || 'Task item'}`,
    );
  } else {
    const allPrefixed = lines.every((l) => /^>\s?/.test(l));
    nextLines = lines.map((l) =>
      allPrefixed ? l.replace(/^>\s?/, '') : `> ${l || 'Note'}`,
    );
  }

  const replacement = nextLines.join('\n');
  const nextValue = value.slice(0, lineStart) + replacement + value.slice(lineEnd);
  return {
    nextValue,
    selectionStart: lineStart,
    selectionEnd: lineStart + replacement.length,
  };
}

function insertBlockSnippet(
  value: string,
  rawStart: number,
  rawEnd: number,
  snippet: string,
  selectOffsetStart: number,
  selectOffsetEnd: number,
): MarkdownSelectionResult {
  const [start, end] = clampSelection(value, rawStart, rawEnd);
  const before = value.slice(0, start);
  const after = value.slice(end);
  const leadingNewline = before.length > 0 && !before.endsWith('\n') ? '\n\n' : before.length > 0 && !before.endsWith('\n\n') ? '\n' : '';
  const trailingNewline = after.length > 0 && !after.startsWith('\n') ? '\n\n' : '';
  const nextValue = before + leadingNewline + snippet + trailingNewline + after;
  const baseOffset = before.length + leadingNewline.length;
  return {
    nextValue,
    selectionStart: baseOffset + selectOffsetStart,
    selectionEnd: baseOffset + selectOffsetEnd,
  };
}

/**
 * Applies a Markdown toolbar formatting command to a textarea value and selection range.
 */
export function applyMarkdownToolbarAction(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  action: MarkdownToolbarAction,
): MarkdownSelectionResult {
  switch (action) {
    case 'h1':
      return applyHeadingPrefix(value, selectionStart, selectionEnd, 1);
    case 'h2':
      return applyHeadingPrefix(value, selectionStart, selectionEnd, 2);
    case 'h3':
      return applyHeadingPrefix(value, selectionStart, selectionEnd, 3);
    case 'bold':
      return wrapInline(value, selectionStart, selectionEnd, '**', '**', 'bold text');
    case 'italic':
      return wrapInline(value, selectionStart, selectionEnd, '*', '*', 'italic text');
    case 'strike':
      return wrapInline(value, selectionStart, selectionEnd, '~~', '~~', 'strikethrough');
    case 'inlineCode':
      return wrapInline(value, selectionStart, selectionEnd, '`', '`', 'code');
    case 'codeBlock': {
      const [start, end] = clampSelection(value, selectionStart, selectionEnd);
      const selected = value.slice(start, end) || '{\n  "key": "value"\n}';
      const header = '```json\n';
      const footer = '\n```';
      return insertBlockSnippet(
        value,
        start,
        end,
        `${header}${selected}${footer}`,
        header.length,
        header.length + selected.length,
      );
    }
    case 'ul':
    case 'ol':
    case 'task':
    case 'quote':
      return applyLinePrefix(value, selectionStart, selectionEnd, action);
    case 'table': {
      const template =
        '| Field | Type | Description |\n| --- | --- | --- |\n| id | string | Resource identifier |';
      return insertBlockSnippet(value, selectionStart, selectionEnd, template, 2, 7);
    }
    case 'hr': {
      const snippet = '---';
      return insertBlockSnippet(value, selectionStart, selectionEnd, snippet, snippet.length, snippet.length);
    }
  }
}

export interface SafeLinkInsertResult {
  ok: boolean;
  error?: string;
  result?: MarkdownSelectionResult;
}

/**
 * Inserts a Markdown link only when the URL passes the strict safe protocol allowlist.
 */
export function applySafeMarkdownLink(
  value: string,
  rawStart: number,
  rawEnd: number,
  rawUrl: string,
  customLabel?: string,
): SafeLinkInsertResult {
  const safeUrl = sanitizeMarkdownUrl(rawUrl);
  if (!safeUrl) {
    return {
      ok: false,
      error: 'Only valid http://, https://, or mailto: links are allowed.',
    };
  }
  const [start, end] = clampSelection(value, rawStart, rawEnd);
  const selected = value.slice(start, end);
  const label = (customLabel ?? selected).trim() || safeUrl;
  const markdown = `[${label}](${safeUrl})`;
  const nextValue = value.slice(0, start) + markdown + value.slice(end);
  return {
    ok: true,
    result: {
      nextValue,
      selectionStart: start + 1,
      selectionEnd: start + 1 + label.length,
    },
  };
}
