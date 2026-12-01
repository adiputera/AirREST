const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const pad2 = (value: number): string => String(value).padStart(2, '0');

/**
 * Formats a Date, epoch millisecond timestamp, or ISO date string into
 * local `D MMM YYYY HH:mm:ss` format using English short months (e.g. `12 Dec 2026 14:00:21`).
 */
export function formatDateTimeDisplay(input: Date | number | string | null | undefined): string | null {
  if (input === null || input === undefined || input === '') return null;
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.getDate();
  const month = SHORT_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/** Formats a timestamp as `12 Dec 2026 14:00:21` or returns a fallback when invalid/empty. */
export function formatDateTimeOrFallback(
  input: Date | number | string | null | undefined,
  fallback = '—',
): string {
  return formatDateTimeDisplay(input) ?? fallback;
}
