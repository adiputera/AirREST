import type { ApiResponse } from '../../types/api';

export function resolveSafeImagePreviewSrc(response: ApiResponse | null | undefined): string | null {
  if (!response?.isImage) return null;
  if (response.blobUrl) return response.blobUrl;
  const mime = (response.contentType || '').split(';')[0].trim().toLowerCase();
  if (mime === 'image/svg+xml' && typeof response.data === 'string' && response.data.length > 0) {
    try {
      const bytes = new TextEncoder().encode(response.data);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return `data:image/svg+xml;base64,${btoa(binary)}`;
    } catch {
      return null;
    }
  }
  return null;
}

const EXACT_MIME_EXTENSIONS: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.ms-excel.sheet.macroenabled.12': '.xlsm',
  'application/vnd.ms-excel.sheet.binary.macroenabled.12': '.xlsb',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/vnd.oasis.opendocument.spreadsheet': '.ods',
  'application/vnd.oasis.opendocument.presentation': '.odp',
  'application/pdf': '.pdf',
  'text/csv': '.csv',
  'application/csv': '.csv',
  'text/tab-separated-values': '.tsv',
  'application/json': '.json',
  'text/json': '.json',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'text/html': '.html',
  'application/xhtml+xml': '.html',
  'text/css': '.css',
  'application/javascript': '.js',
  'text/javascript': '.js',
  'application/ecmascript': '.js',
  'text/ecmascript': '.js',
  'text/markdown': '.md',
  'text/plain': '.txt',
  'application/yaml': '.yaml',
  'text/yaml': '.yaml',
  'application/x-yaml': '.yaml',
  'image/svg+xml': '.svg',
  'image/webp': '.webp',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'image/x-ms-bmp': '.bmp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/tiff': '.tiff',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/gzip': '.gz',
  'application/x-gzip': '.gz',
  'application/x-tar': '.tar',
  'application/tar': '.tar',
  'application/x-gtar': '.tar.gz',
  'application/x-7z-compressed': '.7z',
  'application/vnd.rar': '.rar',
  'application/x-rar-compressed': '.rar',
  'application/wasm': '.wasm',
  'application/octet-stream': '.bin',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

export function getExtensionFromMime(mime: string): string {
  const m = (mime || '').split(';')[0].trim().toLowerCase();
  if (!m) return '.bin';
  if (EXACT_MIME_EXTENSIONS[m]) return EXACT_MIME_EXTENSIONS[m];
  if (m.endsWith('+json')) return '.json';
  if (m.endsWith('+xml')) return '.xml';
  if (m.endsWith('+zip')) return '.zip';
  if (m.startsWith('text/')) return '.txt';
  return '.bin';
}

export function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function decodeRfc5987Value(charset: string, encoded: string): string {
  const normalized = charset.trim().toLowerCase();
  if (normalized === 'iso-8859-1' || normalized === 'latin1') {
    const bytes: number[] = [];
    for (let i = 0; i < encoded.length; i++) {
      if (encoded[i] === '%' && i + 2 < encoded.length && /^[0-9a-fA-F]{2}$/.test(encoded.slice(i + 1, i + 3))) {
        bytes.push(Number.parseInt(encoded.slice(i + 1, i + 3), 16));
        i += 2;
      } else {
        bytes.push(encoded.charCodeAt(i) & 0xff);
      }
    }
    return new TextDecoder('latin1').decode(new Uint8Array(bytes));
  }
  return safeDecodeURIComponent(encoded);
}

function splitHeaderParams(headerValue: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < headerValue.length; i++) {
    const ch = headerValue[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inQuotes) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (ch === ';' && !inQuotes) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current) parts.push(current);
  return parts;
}

function unquoteHeaderParam(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"')) {
    let result = '';
    for (let i = 1; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (ch === '\\' && i + 1 < trimmed.length && (trimmed[i + 1] === '"' || trimmed[i + 1] === '\\')) {
        result += trimmed[i + 1];
        i++;
        continue;
      }
      if (ch === '"') break;
      result += ch;
    }
    return result;
  }
  return trimmed;
}

export function sanitizeDownloadFilename(rawName: string): string {
  // eslint-disable-next-line no-control-regex -- Download filenames must have ASCII control characters removed.
  const withoutControl = rawName.replace(/[\x00-\x1f\x7f]/g, '');
  const segments = withoutControl.split(/[/\\]+/).filter(Boolean);
  let base = segments.length > 0 ? segments[segments.length - 1] : '';
  if (!base || base === '.' || base === '..') return '';

  base = base.replace(/[<>:"/\\|?*]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!base || base === '.' || base === '..') return '';

  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(base)) {
    base = `_${base}`;
  }

  if (base.length > 200) {
    const extMatch = /(\.[a-z0-9]{1,16})$/i.exec(base);
    if (extMatch) {
      const ext = extMatch[1];
      base = base.slice(0, 200 - ext.length) + ext;
    } else {
      base = base.slice(0, 200);
    }
  }

  return base;
}

export function getFileNameFromHeaders(headers: Record<string, string> = {}, defaultExt: string): string {
  const entry = Object.entries(headers || {}).find(
    ([key]) => key.trim().toLowerCase() === 'content-disposition'
  );
  const disposition = entry?.[1];
  if (disposition) {
    let extFilename: string | null = null;
    let plainFilename: string | null = null;

    const params = splitHeaderParams(disposition).slice(1);
    for (const part of params) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      const paramName = part.slice(0, eqIdx).trim().toLowerCase();
      const rawVal = part.slice(eqIdx + 1).trim();

      if (paramName === 'filename*' && extFilename === null) {
        const unwrapped = rawVal.startsWith('"') ? unquoteHeaderParam(rawVal) : rawVal;
        const rfc5987 = /^([^']*)'([^']*)'(.*)$/.exec(unwrapped);
        const decoded = rfc5987
          ? decodeRfc5987Value(rfc5987[1], rfc5987[3])
          : safeDecodeURIComponent(unwrapped);
        const sanitized = sanitizeDownloadFilename(decoded);
        if (sanitized) extFilename = sanitized;
      } else if (paramName === 'filename' && plainFilename === null) {
        const unquoted = unquoteHeaderParam(rawVal);
        const decoded = safeDecodeURIComponent(unquoted);
        const sanitized = sanitizeDownloadFilename(decoded);
        if (sanitized) plainFilename = sanitized;
      }
    }

    if (extFilename) return extFilename;
    if (plainFilename) return plainFilename;
  }
  return `response-${Date.now()}${defaultExt}`;
}

export function parseUrlDetails(urlStr: string): { host: string; port: string; protocol: string } {
  try {
    const u = new URL(urlStr);
    return {
      host: u.hostname,
      port: u.port || (u.protocol === 'https:' ? '443' : '80'),
      protocol: u.protocol.replace(':', ''),
    };
  } catch {
    return { host: urlStr, port: '', protocol: '' };
  }
}
