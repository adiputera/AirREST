import type { KeyValuePair } from '../../types/api';

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function serializeKeyValueBulkLines(items: KeyValuePair[]): string {
  return (items || [])
    .filter((item) => item.key || item.value)
    .map((item) => `${item.enabled === false ? '// ' : ''}${item.key}: ${item.value}`)
    .join('\n');
}

export function parseKeyValueBulkLines(
  text: string,
  options: { allowEquals?: boolean; idPrefix: string; ensureOneRow?: boolean }
): KeyValuePair[] {
  const lines = text.split('\n');
  const items: KeyValuePair[] = [];
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    let enabled = true;
    if (line.startsWith('//')) {
      enabled = false;
      line = line.slice(2).trim();
      if (!line) continue;
    }
    let key: string;
    let value = '';
    const colonIdx = line.indexOf(':');
    const eqIdx = options.allowEquals ? line.indexOf('=') : -1;
    if (colonIdx >= 0 && (!options.allowEquals || eqIdx < 0 || colonIdx < eqIdx)) {
      key = line.substring(0, colonIdx).trim();
      value = line.substring(colonIdx + 1).trim();
    } else if (options.allowEquals && eqIdx >= 0) {
      key = line.substring(0, eqIdx).trim();
      value = line.substring(eqIdx + 1).trim();
    } else {
      key = line;
    }
    items.push({
      id: `${options.idPrefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      key,
      value,
      enabled,
    });
  }
  if (items.length === 0 && options.ensureOneRow) {
    items.push({ id: `${options.idPrefix}_${Date.now()}`, key: '', value: '', enabled: true });
  }
  return items;
}
