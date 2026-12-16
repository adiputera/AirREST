import { enMessages } from './locales/en';
import type { MessageKey, MessageParams } from './types';

export type { LocaleCode, MessageCatalog, MessageKey, MessageParams } from './types';
export { enMessages } from './locales/en';

const PLACEHOLDER_RE = /\{\{[^}]*\}\}|\{([a-zA-Z0-9_]+)\}/g;

/**
 * Replaces `{placeholder}` tokens inside a template string using `params`
 * while preserving literal double-brace `{{variable}}` syntax.
 */
export function formatMessage(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER_RE, (match, key: string | undefined) =>
    key && Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

/**
 * Resolves a plain-text message from the centralized English catalog with compile-time
 * key and placeholder parameter checking.
 */
export function t<K extends MessageKey>(
  key: K,
  ...args: MessageParams<K> extends undefined ? [] : [params: MessageParams<K>]
): string {
  const template = enMessages[key];
  const params = args[0] as Record<string, string | number> | undefined;
  return formatMessage(template, params);
}
