/** Formats raw JSON payloads with 2-space indentation when valid, falling back to raw text. */
export function tryPrettyBody(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

/** Formats byte lengths into human-readable B / KB / MB labels. */
export function formatReportBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
