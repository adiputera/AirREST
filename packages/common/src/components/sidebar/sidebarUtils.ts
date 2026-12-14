import { Collection, CollectionItem } from '../../types/api';
import { getDisplayExampleSummaries } from '../../lib/examples';

export function filterCollectionItems(items: CollectionItem[], query: string): CollectionItem[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return items || [];

  return (items || [])
    .map((item) => {
      if (!item) return null;
      const itemName = String(item.name || '').toLowerCase();
      if (item.type === 'folder') {
        const matchingChildren = item.items ? filterCollectionItems(item.items, query) : [];
        const folderMatches = tokens.every((token) => itemName.includes(token));
        if (matchingChildren.length > 0 || folderMatches) {
          return {
            ...item,
            items: matchingChildren.length > 0 ? matchingChildren : item.items,
          };
        }
        return null;
      }
      if (item.type === 'request') {
        const exampleNames = getDisplayExampleSummaries(item).map((ex) => ex.name || '').join(' ');
        const fullText = `${item.name || ''} ${item.request?.method || ''} ${item.request?.url || ''} ${exampleNames}`.toLowerCase();
        const matches = tokens.every((token) => fullText.includes(token));
        return matches ? item : null;
      }
      return null;
    })
    .filter((item): item is CollectionItem => item !== null);
}

export interface DraggedItemState {
  id: string;
  type: 'folder' | 'request';
  collectionId: string;
  name: string;
}

export function getAllFolderIds(item: CollectionItem): string[] {
  const ids: string[] = [];
  if (item.type === 'folder') {
    ids.push(item.id);
    if (item.items) {
      for (const child of item.items) {
        ids.push(...getAllFolderIds(child));
      }
    }
  }
  return ids;
}

export function getAllFolderIdsInCollection(collection: Collection): string[] {
  const ids: string[] = [];
  for (const item of (collection.items || [])) {
    ids.push(...getAllFolderIds(item));
  }
  return ids;
}

export function calculateOpenUpward(element: HTMLElement | null, menuHeight = 150): boolean {
  if (!element || typeof window === 'undefined' || !element.getBoundingClientRect) return false;
  const rect = element.getBoundingClientRect();

  let containerBottom = window.innerHeight || 800;
  let containerTop = 0;

  let parent = element.parentElement;
  while (parent) {
    if (typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(parent);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        if (parent.getBoundingClientRect) {
          const parentRect = parent.getBoundingClientRect();
          containerBottom = Math.min(containerBottom, parentRect.bottom);
          containerTop = Math.max(containerTop, parentRect.top);
        }
        break;
      }
    }
    parent = parent.parentElement;
  }

  const marginBuffer = 8;
  const spaceBelow = containerBottom - rect.bottom - marginBuffer;
  const spaceAbove = rect.top - containerTop - marginBuffer;

  return spaceBelow < menuHeight && spaceAbove > spaceBelow;
}
