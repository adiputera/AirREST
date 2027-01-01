/**
 * Domain-agnostic documentation contracts for sidebar-based documentation pages.
 * Concrete product content lives outside this module so callers and tests can
 * supply or override documentation entries without modifying layout components.
 */

export interface DocCodeExample {
  readonly label?: string;
  readonly code: string;
}

export interface DocDetailRow {
  readonly label: string;
  readonly detail: string;
}

export interface DocDetailGroup {
  readonly title: string;
  readonly items: readonly DocDetailRow[];
}

export interface DocItem {
  readonly id: string;
  readonly title: string;
  readonly platformNote?: string;
  readonly summary: string;
  readonly description: readonly string[];
  readonly details?: readonly DocDetailGroup[];
  readonly howToUse: readonly string[];
  readonly tips?: readonly string[];
  readonly example?: DocCodeExample;
}

export interface DocSection {
  readonly id: string;
  readonly title: string;
  readonly items: readonly DocItem[];
}

export interface DocsContentProvider {
  getSections(): readonly DocSection[];
}

export interface DocsSelection {
  readonly activeItem: DocItem;
  readonly previousItem: DocItem | null;
  readonly nextItem: DocItem | null;
}

export function flattenDocItems(sections: readonly DocSection[]): readonly DocItem[] {
  const items: DocItem[] = [];
  for (const section of sections) {
    for (const item of section.items) {
      items.push(item);
    }
  }
  return items;
}

export function resolveDocSelection(
  sections: readonly DocSection[],
  requestedId?: string | null,
): DocsSelection | null {
  const flat = flattenDocItems(sections);
  if (flat.length === 0) return null;

  const normalized = requestedId ? requestedId.replace(/^#/, '').trim() : '';
  const foundIndex = normalized ? flat.findIndex((item) => item.id === normalized) : 0;
  const activeIndex = foundIndex >= 0 ? foundIndex : 0;

  return {
    activeItem: flat[activeIndex],
    previousItem: activeIndex > 0 ? flat[activeIndex - 1] : null,
    nextItem: activeIndex < flat.length - 1 ? flat[activeIndex + 1] : null,
  };
}
