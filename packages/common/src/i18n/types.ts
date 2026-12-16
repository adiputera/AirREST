import type { enMessages } from './locales/en';

export type LocaleCode = 'en';

export type MessageCatalog = typeof enMessages;
export type MessageKey = keyof MessageCatalog;

type ExtractPlaceholders<S extends string> =
  S extends `${string}{${infer Inner}}${infer Rest}`
    ? Inner extends `{${string}`
      ? ExtractPlaceholders<Rest>
      : Inner | ExtractPlaceholders<Rest>
    : never;

export type MessageParams<K extends MessageKey> =
  [ExtractPlaceholders<MessageCatalog[K]>] extends [never]
    ? undefined
    : Record<ExtractPlaceholders<MessageCatalog[K]>, string | number>;
