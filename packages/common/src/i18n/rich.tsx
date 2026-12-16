import React from 'react';
import { enMessages, formatMessage, type MessageKey, type MessageParams } from './index';

export type RichSlotRenderer = (content: React.ReactNode) => React.ReactNode;

const BASE_SAFE_TAGS = ['strong', 'code', 'em'] as const;
const VALID_SLOT_NAME_RE = /^[a-zA-Z][a-zA-Z0-9-]*$/;

/**
 * Parses allowlisted inline tags (`<strong>`, `<code>`, `<em>`, plus caller-supplied slot names)
 * into React elements without `dangerouslySetInnerHTML`. Placeholder substitution happens inside
 * text leaves after tag tokenization so dynamic values can never inject HTML tags.
 */
export function renderRichTemplate(
  template: string,
  params?: Record<string, string | number>,
  slots?: Record<string, RichSlotRenderer>,
): React.ReactNode[] {
  const allowedTags = new Set<string>(BASE_SAFE_TAGS);
  if (slots) {
    for (const slotName of Object.keys(slots)) {
      if (VALID_SLOT_NAME_RE.test(slotName)) {
        allowedTags.add(slotName);
      }
    }
  }

  const tagAlternation = Array.from(allowedTags).join('|');
  const tagRe = new RegExp(`<(${tagAlternation})>([\\s\\S]*?)<\\/\\1>`, 'g');
  const nodes: React.ReactNode[] = [];

  let cursor = 0;
  let keyIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(template)) !== null) {
    if (match.index > cursor) {
      nodes.push(formatMessage(template.slice(cursor, match.index), params));
    }

    const tagName = match[1];
    const innerText = formatMessage(match[2], params);
    const customRenderer = slots?.[tagName];
    if (customRenderer) {
      nodes.push(
        React.createElement(React.Fragment, { key: `rich-${keyIndex++}` }, customRenderer(innerText)),
      );
    } else {
      nodes.push(React.createElement(tagName, { key: `rich-${keyIndex++}` }, innerText));
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < template.length) {
    nodes.push(formatMessage(template.slice(cursor), params));
  }

  return nodes.length > 0 ? nodes : [formatMessage(template, params)];
}

/**
 * Resolves a message with allowlisted inline formatting tags or custom React slots safely.
 */
export function tRich<K extends MessageKey>(
  key: K,
  ...args: MessageParams<K> extends undefined
    ? [params?: undefined, slots?: Record<string, RichSlotRenderer>]
    : [params: MessageParams<K>, slots?: Record<string, RichSlotRenderer>]
): React.ReactNode[] {
  const template = enMessages[key];
  const params = args[0] as Record<string, string | number> | undefined;
  const slots = args[1] as Record<string, RichSlotRenderer> | undefined;
  return renderRichTemplate(template, params, slots);
}
