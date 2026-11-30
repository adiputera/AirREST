/**
 * Zero-dependency, XSS-safe Markdown AST parser, URL allowlist sanitizer, and description validator.
 *
 * Security invariants:
 * - Never parses or emits raw HTML nodes; raw HTML tags remain plain text and are escaped by React.
 * - Strict URL protocol allowlist: only `http:`, `https:`, and `mailto:` are allowed after stripping
 *   ASCII control characters and validating via the standard URL constructor.
 * - Markdown image syntax `![alt](url)` never produces an `<img>` tag (prevents tracking pixels & SVG/data payloads).
 * - Linear-time parsing with explicit nesting depth and block count bounds to prevent ReDoS / UI freezes.
 */

export const MAX_DESCRIPTION_BYTES = 64 * 1024;
export const MAX_MARKDOWN_NESTING_DEPTH = 6;
export const MAX_MARKDOWN_BLOCKS = 1000;

export type MarkdownInlineNode =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: MarkdownInlineNode[] }
  | { type: 'emphasis'; children: MarkdownInlineNode[] }
  | { type: 'strike'; children: MarkdownInlineNode[] }
  | { type: 'link'; href: string; children: MarkdownInlineNode[] };

export interface MarkdownListItem {
  checked?: boolean;
  children: MarkdownInlineNode[];
  subBlocks?: MarkdownBlockNode[];
}

export type MarkdownTableAlignment = 'left' | 'center' | 'right' | null;

export type MarkdownBlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInlineNode[] }
  | { type: 'paragraph'; children: MarkdownInlineNode[] }
  | { type: 'code'; language: string; value: string }
  | { type: 'blockquote'; children: MarkdownBlockNode[] }
  | { type: 'list'; ordered: boolean; start: number; items: MarkdownListItem[] }
  | { type: 'table'; headers: MarkdownInlineNode[][]; alignments: MarkdownTableAlignment[]; rows: MarkdownInlineNode[][][] }
  | { type: 'hr' };

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

const DANGEROUS_HTML_TAG_RE =
  /<\s*\/?\s*(?:script|iframe|object|embed|applet|svg|math|style|link|meta|base|form|input|button|textarea|select|img|audio|video|source|frameset|frame|portal|template|noscript|body|head|html)(?:[\s/>]|$)/i;
const DANGEROUS_EVENT_ATTR_RE = /<[a-z][a-z0-9:-]*[^>]*[\s/](?:on[a-z]{2,}|srcdoc)\s*=/i;
const DANGEROUS_URI_SCHEME_RE = /(?:^|[\s("'<[=])(?:java|vb)script\s*:/i;
const DANGEROUS_DATA_URI_RE =
  /(?:^|[\s("'<[=])data\s*:\s*(?:text\/html|image\/svg\+xml|application\/xhtml\+xml|text\/javascript|application\/javascript)/i;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
};

function stripAsciiControlChars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) continue;
    out += value[i];
  }
  return out;
}

function decodeBasicHtmlEntities(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));?/gi, (match, hex, dec, named) => {
    if (hex) {
      const cp = Number.parseInt(hex, 16);
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        try {
          return String.fromCodePoint(cp);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (dec) {
      const cp = Number.parseInt(dec, 10);
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        try {
          return String.fromCodePoint(cp);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (named) {
      const lower = String(named).toLowerCase();
      if (lower in NAMED_HTML_ENTITIES) {
        return NAMED_HTML_ENTITIES[lower];
      }
    }
    return match;
  });
}

function checkDangerousPayload(candidate: string): string | null {
  if (DANGEROUS_HTML_TAG_RE.test(candidate)) {
    return 'Description must not contain dangerous HTML or script tags.';
  }
  if (DANGEROUS_EVENT_ATTR_RE.test(candidate)) {
    return 'Description must not contain inline HTML event handlers.';
  }
  const stripped = stripAsciiControlChars(candidate);
  if (DANGEROUS_URI_SCHEME_RE.test(candidate) || DANGEROUS_URI_SCHEME_RE.test(stripped)) {
    return 'Description must not contain javascript: or vbscript: URIs.';
  }
  if (DANGEROUS_DATA_URI_RE.test(candidate) || DANGEROUS_DATA_URI_RE.test(stripped)) {
    return 'Description must not contain executable data: URIs.';
  }
  return null;
}

export interface DescriptionValidationResult {
  valid: boolean;
  error?: string;
  normalized: string;
}

/**
 * Mirrors the backend strict description validation so unsafe HTML/XSS payloads
 * are rejected immediately on the client (both Offline and Cloud modes) as well as on the server.
 */
export function validateDescriptionSafety(rawInput: string | undefined | null): DescriptionValidationResult {
  const raw = typeof rawInput === 'string' ? rawInput : '';
  if (raw.includes('\u0000')) {
    return { valid: false, error: 'Description must not contain NUL bytes.', normalized: raw };
  }
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const byteLength = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(normalized).length
    : normalized.length;
  if (byteLength > MAX_DESCRIPTION_BYTES) {
    return {
      valid: false,
      error: `Description exceeds maximum size of ${MAX_DESCRIPTION_BYTES} bytes.`,
      normalized,
    };
  }
  const directErr = checkDangerousPayload(normalized);
  if (directErr) {
    return { valid: false, error: directErr, normalized };
  }
  const decoded = decodeBasicHtmlEntities(normalized);
  if (decoded !== normalized) {
    const decodedErr = checkDangerousPayload(decoded);
    if (decodedErr) {
      return { valid: false, error: decodedErr, normalized };
    }
  }
  return { valid: true, normalized };
}

/**
 * Strictly validates a URL for Markdown links. Returns the normalized safe href or null if disallowed.
 */
export function sanitizeMarkdownUrl(rawUrl: string | undefined | null): string | null {
  if (typeof rawUrl !== 'string') return null;
  // Reject any control characters or whitespace obfuscation inside scheme
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Decode entity-obfuscated attempts before rejecting
  const decoded = decodeBasicHtmlEntities(trimmed);
  const cleaned = stripAsciiControlChars(decoded).trim();
  if (!cleaned) return null;

  // Disallow protocol-relative URLs (e.g. //evil.example) and relative paths without explicit safe protocol
  if (cleaned.startsWith('//')) return null;

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (!ALLOWED_PROTOCOLS.has(protocol)) {
    return null;
  }

  // Ensure http/https URLs have a non-empty host
  if ((protocol === 'http:' || protocol === 'https:') && !parsed.hostname) {
    return null;
  }

  return parsed.toString();
}

function findUnescapedChar(text: string, start: number, target: string): number {
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === target) return i;
  }
  return -1;
}

function findClosingDelimiter(text: string, start: number, delimiter: string): number {
  const len = delimiter.length;
  for (let i = start; i <= text.length - len; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text.slice(i, i + len) === delimiter) {
      // Avoid matching an empty span or matching `*` inside `**`
      if (len === 1 && delimiter === '*' && text[i + 1] === '*') {
        i += 1;
        continue;
      }
      if (len === 1 && delimiter === '_' && text[i + 1] === '_') {
        i += 1;
        continue;
      }
      return i;
    }
  }
  return -1;
}

/**
 * Parses inline Markdown into a safe AST without HTML evaluation or ReDoS-prone regexes.
 */
export function parseInlineMarkdown(input: string, depth = 0): MarkdownInlineNode[] {
  if (!input) return [];
  if (depth > MAX_MARKDOWN_NESTING_DEPTH) {
    return [{ type: 'text', value: input }];
  }

  const nodes: MarkdownInlineNode[] = [];
  let textBuffer = '';

  const flushText = () => {
    if (textBuffer) {
      nodes.push({ type: 'text', value: textBuffer });
      textBuffer = '';
    }
  };

  let i = 0;
  while (i < input.length) {
    const ch = input[i];

    // Escaped Markdown punctuation
    if (ch === '\\' && i + 1 < input.length) {
      const next = input[i + 1];
      if ('\\`*_{}[]()#+-.!|~<>'.includes(next)) {
        textBuffer += next;
        i += 2;
        continue;
      }
    }

    // Inline code `...`
    if (ch === '`') {
      let tickCount = 1;
      while (i + tickCount < input.length && input[i + tickCount] === '`') {
        tickCount += 1;
      }
      const fence = '`'.repeat(tickCount);
      const closeIdx = input.indexOf(fence, i + tickCount);
      if (closeIdx !== -1) {
        flushText();
        const codeText = input.slice(i + tickCount, closeIdx).trim();
        nodes.push({ type: 'code', value: codeText });
        i = closeIdx + tickCount;
        continue;
      }
    }

    // Image syntax ![alt](url) -> never render <img>, render safe link or plain label
    if (ch === '!' && input[i + 1] === '[') {
      const closeBracket = findUnescapedChar(input, i + 2, ']');
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const closeParen = findUnescapedChar(input, closeBracket + 2, ')');
        if (closeParen !== -1) {
          const alt = input.slice(i + 2, closeBracket).trim();
          const rawTarget = input.slice(closeBracket + 2, closeParen).trim().split(/\s+/)[0] || '';
          const safeHref = sanitizeMarkdownUrl(rawTarget);
          flushText();
          if (safeHref) {
            nodes.push({
              type: 'link',
              href: safeHref,
              children: [{ type: 'text', value: alt || safeHref }],
            });
          } else {
            nodes.push({ type: 'text', value: alt ? `[Image: ${alt}]` : '[Image]' });
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Link syntax [label](url)
    if (ch === '[') {
      const closeBracket = findUnescapedChar(input, i + 1, ']');
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const closeParen = findUnescapedChar(input, closeBracket + 2, ')');
        if (closeParen !== -1) {
          const label = input.slice(i + 1, closeBracket);
          const rawTargetPart = input.slice(closeBracket + 2, closeParen).trim();
          // Strip optional title after whitespace (e.g. `https://example.com "Title"`)
          const firstSpace = rawTargetPart.search(/\s/);
          let urlCandidate = firstSpace === -1 ? rawTargetPart : rawTargetPart.slice(0, firstSpace);
          if (urlCandidate.startsWith('<') && urlCandidate.endsWith('>')) {
            urlCandidate = urlCandidate.slice(1, -1);
          }
          const safeHref = sanitizeMarkdownUrl(urlCandidate);
          flushText();
          if (safeHref) {
            nodes.push({
              type: 'link',
              href: safeHref,
              children: parseInlineMarkdown(label || safeHref, depth + 1),
            });
          } else {
            // Disallowed URL scheme -> render strictly as plain text with no <a> tag
            nodes.push({ type: 'text', value: label || input.slice(i, closeParen + 1) });
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold **...** or __...__
    if ((ch === '*' && input[i + 1] === '*') || (ch === '_' && input[i + 1] === '_')) {
      const delim = input.slice(i, i + 2);
      const closeIdx = findClosingDelimiter(input, i + 2, delim);
      if (closeIdx > i + 2) {
        flushText();
        nodes.push({
          type: 'strong',
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (ch === '~' && input[i + 1] === '~') {
      const closeIdx = findClosingDelimiter(input, i + 2, '~~');
      if (closeIdx > i + 2) {
        flushText();
        nodes.push({
          type: 'strike',
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic *...* or _..._ (avoid splitting snake_case words for `_`)
    if (
      (ch === '*' && input[i + 1] !== '*' && input[i + 1] !== ' ') ||
      (ch === '_' &&
        input[i + 1] !== '_' &&
        input[i + 1] !== ' ' &&
        (i === 0 || !/[A-Za-z0-9]/.test(input[i - 1])))
    ) {
      const closeIdx = findClosingDelimiter(input, i + 1, ch);
      if (
        closeIdx > i + 1 &&
        input[closeIdx - 1] !== ' ' &&
        (ch !== '_' || closeIdx + 1 >= input.length || !/[A-Za-z0-9]/.test(input[closeIdx + 1]))
      ) {
        flushText();
        nodes.push({
          type: 'emphasis',
          children: parseInlineMarkdown(input.slice(i + 1, closeIdx), depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    // Bare HTTP(S) autolink
    if (
      (input.startsWith('https://', i) || input.startsWith('http://', i)) &&
      (i === 0 || /[\s([{-]/.test(input[i - 1]))
    ) {
      let end = i;
      while (end < input.length && !/[\s<>()[\]"']/.test(input[end])) {
        end += 1;
      }
      let candidate = input.slice(i, end);
      // Trim trailing punctuation like `.`, `,`, `;`, `:`, `!`, `?`
      while (candidate.length > 0 && /[.,;:!?]$/.test(candidate)) {
        candidate = candidate.slice(0, -1);
        end -= 1;
      }
      const safeHref = sanitizeMarkdownUrl(candidate);
      if (safeHref) {
        flushText();
        nodes.push({
          type: 'link',
          href: safeHref,
          children: [{ type: 'text', value: candidate }],
        });
        i = end;
        continue;
      }
    }

    textBuffer += ch;
    i += 1;
  }

  flushText();
  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += trimmed[i];
  }
  cells.push(current.trim());
  return cells;
}

function parseTableDelimiterRow(line: string): MarkdownTableAlignment[] | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;

  const alignments: MarkdownTableAlignment[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) {
      return null;
    }
    const startsColon = cell.startsWith(':');
    const endsColon = cell.endsWith(':');
    if (startsColon && endsColon) alignments.push('center');
    else if (endsColon) alignments.push('right');
    else if (startsColon) alignments.push('left');
    else alignments.push(null);
  }
  return alignments;
}

function isHorizontalRule(line: string): boolean {
  return /^\s{0,3}(?:-\s*){3,}$|^\s{0,3}(?:\*\s*){3,}$|^\s{0,3}(?:_\s*){3,}$/.test(line);
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const m = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/.exec(line);
  if (!m) return null;
  const level = m[1].length as 1 | 2 | 3 | 4 | 5 | 6;
  return { level, text: (m[2] || '').trim() };
}

function matchListLine(
  line: string,
): { indent: number; ordered: boolean; start: number; checked?: boolean; content: string } | null {
  const ul = /^( *)([-*+])\s+(.*)$/.exec(line);
  if (ul) {
    const indent = ul[1].length;
    const rawContent = ul[3];
    const task = /^\[([ xX])\]\s+(.*)$/.exec(rawContent);
    if (task) {
      return {
        indent,
        ordered: false,
        start: 1,
        checked: task[1].toLowerCase() === 'x',
        content: task[2],
      };
    }
    return { indent, ordered: false, start: 1, content: rawContent };
  }

  const ol = /^( *)(\d{1,9})[.)]\s+(.*)$/.exec(line);
  if (ol) {
    return {
      indent: ol[1].length,
      ordered: true,
      start: Number.parseInt(ol[2], 10) || 1,
      content: ol[3],
    };
  }

  return null;
}

function isBlockStart(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line || !line.trim()) return true;
  if (/^ {0,3}(`{3,}|~{3,})/.test(line)) return true;
  if (matchHeading(line)) return true;
  if (isHorizontalRule(line)) return true;
  if (/^ {0,3}>\s?/.test(line)) return true;
  if (matchListLine(line)) return true;
  if (line.includes('|') && idx + 1 < lines.length && parseTableDelimiterRow(lines[idx + 1])) return true;
  return false;
}

/**
 * Parses GFM-style Markdown text into a safe block AST.
 */
export function parseMarkdown(input: string | undefined | null, depth = 0): MarkdownBlockNode[] {
  if (!input || typeof input !== 'string') return [];
  const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) return [];
  if (depth > MAX_MARKDOWN_NESTING_DEPTH) {
    return [{ type: 'paragraph', children: [{ type: 'text', value: normalized }] }];
  }

  const lines = normalized.split('\n');
  const blocks: MarkdownBlockNode[] = [];
  let i = 0;

  while (i < lines.length && blocks.length < MAX_MARKDOWN_BLOCKS) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block ``` or ~~~
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const language = fenceMatch[2].trim().split(/\s+/)[0] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const closeLine = lines[i];
        const closeMatch = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`).exec(closeLine);
        if (closeMatch) {
          i += 1;
          break;
        }
        codeLines.push(closeLine);
        i += 1;
      }
      blocks.push({ type: 'code', language, value: codeLines.join('\n') });
      continue;
    }

    // Heading
    const heading = matchHeading(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        children: parseInlineMarkdown(heading.text),
      });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Blockquote
    if (/^ {0,3}>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^ {0,3}>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^ {0,3}>\s?/, ''));
        i += 1;
      }
      blocks.push({
        type: 'blockquote',
        children: parseMarkdown(quoteLines.join('\n'), depth + 1),
      });
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length) {
      const alignments = parseTableDelimiterRow(lines[i + 1]);
      if (alignments) {
        const headerCells = splitTableRow(line);
        const colCount = Math.max(headerCells.length, alignments.length);
        const normalizedAlignments: MarkdownTableAlignment[] = Array.from(
          { length: colCount },
          (_, colIdx) => alignments[colIdx] ?? null,
        );
        const headers = Array.from({ length: colCount }, (_, colIdx) =>
          parseInlineMarkdown(headerCells[colIdx] || ''),
        );
        i += 2;
        const rows: MarkdownInlineNode[][][] = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          const rowCells = splitTableRow(lines[i]);
          rows.push(
            Array.from({ length: colCount }, (_, colIdx) =>
              parseInlineMarkdown(rowCells[colIdx] || ''),
            ),
          );
          i += 1;
        }
        blocks.push({
          type: 'table',
          headers,
          alignments: normalizedAlignments,
          rows,
        });
        continue;
      }
    }

    // List (unordered, ordered, task)
    const firstList = matchListLine(line);
    if (firstList) {
      const baseIndent = firstList.indent;
      const ordered = firstList.ordered;
      const start = firstList.start;
      const items: MarkdownListItem[] = [];

      while (i < lines.length) {
        const currentMatch = matchListLine(lines[i]);
        if (!currentMatch || currentMatch.indent !== baseIndent || currentMatch.ordered !== ordered) {
          break;
        }
        const itemLines: string[] = [currentMatch.content];
        const nestedLines: string[] = [];
        i += 1;

        while (i < lines.length) {
          const nextLine = lines[i];
          if (!nextLine.trim()) {
            // Stop list on blank line unless followed by more indented continuation
            if (i + 1 < lines.length && lines[i + 1].startsWith(' '.repeat(baseIndent + 2))) {
              nestedLines.push('');
              i += 1;
              continue;
            }
            break;
          }
          const nextList = matchListLine(nextLine);
          if (nextList && nextList.indent === baseIndent && nextList.ordered === ordered) {
            break;
          }
          if (nextLine.startsWith(' '.repeat(baseIndent + 2))) {
            nestedLines.push(nextLine.slice(baseIndent + 2));
            i += 1;
            continue;
          }
          if (nextList && nextList.indent > baseIndent) {
            nestedLines.push(nextLine.slice(baseIndent + 1));
            i += 1;
            continue;
          }
          if (!isBlockStart(lines, i)) {
            itemLines.push(nextLine.trim());
            i += 1;
            continue;
          }
          break;
        }

        const listItem: MarkdownListItem = {
          ...(currentMatch.checked !== undefined ? { checked: currentMatch.checked } : {}),
          children: parseInlineMarkdown(itemLines.join(' ')),
        };
        if (nestedLines.length > 0 && nestedLines.some((l) => l.trim())) {
          listItem.subBlocks = parseMarkdown(nestedLines.join('\n'), depth + 1);
        }
        items.push(listItem);
      }

      blocks.push({ type: 'list', ordered, start, items });
      continue;
    }

    // Paragraph (join consecutive non-block-start lines)
    const paraLines: string[] = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      children: parseInlineMarkdown(paraLines.join(' ')),
    });
  }

  return blocks;
}

/**
 * Extracts a clean plain-text one-line snippet from a Markdown description for compact previews.
 */
export function extractDescriptionSnippet(markdown: string | undefined | null, maxLength = 120): string {
  if (!markdown || typeof markdown !== 'string') return '';
  const blocks = parseMarkdown(markdown);
  if (blocks.length === 0) return '';

  const flattenInlines = (inlines: MarkdownInlineNode[]): string =>
    inlines
      .map((node) => {
        if (node.type === 'text' || node.type === 'code') return node.value;
        return flattenInlines(node.children);
      })
      .join('');

  const flattenBlock = (block: MarkdownBlockNode): string => {
    switch (block.type) {
      case 'heading':
      case 'paragraph':
        return flattenInlines(block.children);
      case 'code':
        return block.value.split('\n')[0] || '';
      case 'blockquote':
        return block.children.map(flattenBlock).join(' ');
      case 'list':
        return block.items.map((item) => flattenInlines(item.children)).join(' · ');
      case 'table':
        return block.headers.map(flattenInlines).join(' | ');
      case 'hr':
        return '';
    }
  };

  for (const block of blocks) {
    const text = flattenBlock(block).replace(/\s+/g, ' ').trim();
    if (text) {
      return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
    }
  }
  return '';
}
