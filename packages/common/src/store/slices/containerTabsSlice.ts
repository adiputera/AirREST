import type { OpenContainerTab } from '../../types/api';
import {
  buildOrderedVisualTabs,
  makeCollectionTabId,
  makeFolderTabId,
  syncVisualTabOrder,
} from '../../lib/examples';
import type { ApiStoreState } from '../storeTypes';
import type { StoreSliceContext } from '../sliceContext';

export type ContainerTabsSlice = Pick<
  ApiStoreState,
  | 'openCollectionTab'
  | 'openFolderTab'
  | 'selectContainerTab'
  | 'closeContainerTab'
  | 'setContainerDescriptionDraft'
  | 'setContainerAuthDraft'
  | 'setContainerActiveSection'
>;

export function createContainerTabsSlice(ctx: StoreSliceContext): ContainerTabsSlice {
  const { set, collections } = ctx;
  const { tabUndoHistory } = collections;

  const openOrFocusContainerTab = (
    tab: OpenContainerTab,
    initialSection?: 'description' | 'requests' | 'variables' | 'auth',
  ) => {
    set((state) => {
      const exists = (state.openContainerTabs || []).some((c) => c.id === tab.id);
      const nextContainerTabs = exists
        ? state.openContainerTabs
        : [...(state.openContainerTabs || []), tab];
      const currentOrder = syncVisualTabOrder(
        state.tabs,
        state.openExampleTabs,
        state.tabOrder,
        state.openPerformanceTabs,
        state.openContainerTabs,
      );
      const nextTabOrder = exists ? currentOrder : [...currentOrder, tab.id];
      const nextSections = initialSection
        ? { ...(state.containerActiveSectionById || {}), [tab.id]: initialSection }
        : state.containerActiveSectionById;
      return {
        openContainerTabs: nextContainerTabs,
        containerActiveSectionById: nextSections,
        tabOrder: nextTabOrder,
        selectedContainerTabId: tab.id,
        selectedExample: null,
        selectedPerformanceTabId: null,
        tabRevealRevision: state.tabRevealRevision + 1,
      };
    });
  };


  return {
    openCollectionTab: (collectionId, initialSection) => {
      if (!collectionId) return;
      const tabId = makeCollectionTabId(collectionId);
      openOrFocusContainerTab(
        {
          id: tabId,
          kind: 'collection',
          collectionId,
        },
        initialSection,
      );
    },

    openFolderTab: (collectionId, folderId, initialSection) => {
      if (!collectionId || !folderId) return;
      const tabId = makeFolderTabId(collectionId, folderId);
      openOrFocusContainerTab(
        {
          id: tabId,
          kind: 'folder',
          collectionId,
          folderId,
        },
        initialSection,
      );
    },

    selectContainerTab: (tabId) => {
      if (!tabId) {
        set({ selectedContainerTabId: null });
        return;
      }
      set((state) => ({
        selectedContainerTabId: tabId,
        selectedExample: null,
        selectedPerformanceTabId: null,
        tabRevealRevision: state.tabRevealRevision + 1,
      }));
    },

    closeContainerTab: (tabId) => {
      set((state) => {
        const exists = (state.openContainerTabs || []).some((c) => c.id === tabId);
        if (!exists) return state;

        const ordered = buildOrderedVisualTabs(
          state.tabs,
          state.openExampleTabs,
          state.tabOrder,
          state.openPerformanceTabs,
          state.openContainerTabs,
        );
        const closingIndex = ordered.findIndex((entry) => entry.kind === 'container' && entry.id === tabId);
        const nextContainerTabs = (state.openContainerTabs || []).filter((c) => c.id !== tabId);
        const remainingOrdered = ordered.filter((entry) => entry.id !== tabId);
        const nextTabOrder = remainingOrdered.map((entry) => entry.id);

        const nextDrafts = { ...(state.containerDescriptionDrafts || {}) };
        delete nextDrafts[tabId];
        const nextAuthDrafts = { ...(state.containerAuthDrafts || {}) };
        delete nextAuthDrafts[tabId];
        const nextSections = { ...(state.containerActiveSectionById || {}) };
        delete nextSections[tabId];

        const wasActive = state.selectedContainerTabId === tabId;
        if (!wasActive) {
          return {
            openContainerTabs: nextContainerTabs,
            containerDescriptionDrafts: nextDrafts,
            containerAuthDrafts: nextAuthDrafts,
            containerActiveSectionById: nextSections,
            tabOrder: nextTabOrder,
          };
        }

        const adj =
          remainingOrdered[closingIndex] ||
          remainingOrdered[closingIndex - 1] ||
          remainingOrdered[0];

        if (!adj) {
          return {
            openContainerTabs: nextContainerTabs,
            containerDescriptionDrafts: nextDrafts,
            containerAuthDrafts: nextAuthDrafts,
            containerActiveSectionById: nextSections,
            tabOrder: nextTabOrder,
            selectedExample: null,
            selectedPerformanceTabId: null,
            selectedContainerTabId: null,
            activeTabId: '',
            activeResponse: null,
            canUndoActiveRequest: false,
            canRedoActiveRequest: false,
          };
        }

        if (adj.kind === 'container') {
          return {
            openContainerTabs: nextContainerTabs,
            containerDescriptionDrafts: nextDrafts,
            containerAuthDrafts: nextAuthDrafts,
            containerActiveSectionById: nextSections,
            tabOrder: nextTabOrder,
            selectedContainerTabId: adj.id,
            selectedExample: null,
            selectedPerformanceTabId: null,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }

        if (adj.kind === 'example') {
          return {
            openContainerTabs: nextContainerTabs,
            containerDescriptionDrafts: nextDrafts,
            containerAuthDrafts: nextAuthDrafts,
            containerActiveSectionById: nextSections,
            tabOrder: nextTabOrder,
            selectedContainerTabId: null,
            selectedExample: {
              collectionId: adj.exampleTab.collectionId,
              itemId: adj.exampleTab.itemId,
              exampleId: adj.exampleTab.exampleId,
            },
            selectedPerformanceTabId: null,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }

        if (adj.kind === 'performance') {
          return {
            openContainerTabs: nextContainerTabs,
            containerDescriptionDrafts: nextDrafts,
            containerAuthDrafts: nextAuthDrafts,
            containerActiveSectionById: nextSections,
            tabOrder: nextTabOrder,
            selectedContainerTabId: null,
            selectedExample: null,
            selectedPerformanceTabId: adj.id,
            tabRevealRevision: state.tabRevealRevision + 1,
          };
        }

        return {
          openContainerTabs: nextContainerTabs,
          containerDescriptionDrafts: nextDrafts,
          containerAuthDrafts: nextAuthDrafts,
          containerActiveSectionById: nextSections,
          tabOrder: nextTabOrder,
          selectedContainerTabId: null,
          selectedExample: null,
          selectedPerformanceTabId: null,
          activeTabId: adj.id,
          activeResponse: state.tabResponses?.[adj.id] || null,
          tabRevealRevision: state.tabRevealRevision + 1,
          canUndoActiveRequest: (tabUndoHistory[adj.id]?.past?.length ?? 0) > 0,
          canRedoActiveRequest: (tabUndoHistory[adj.id]?.future?.length ?? 0) > 0,
        };
      });
    },

    setContainerDescriptionDraft: (tabId, draft) => {
      set((state) => {
        const nextDrafts = { ...(state.containerDescriptionDrafts || {}) };
        if (draft === undefined) {
          delete nextDrafts[tabId];
        } else {
          nextDrafts[tabId] = draft;
        }
        return { containerDescriptionDrafts: nextDrafts };
      });
    },

    setContainerAuthDraft: (tabId, draft) => {
      set((state) => {
        const nextDrafts = { ...(state.containerAuthDrafts || {}) };
        if (draft === undefined) {
          delete nextDrafts[tabId];
        } else {
          nextDrafts[tabId] = draft;
        }
        return { containerAuthDrafts: nextDrafts };
      });
    },

    setContainerActiveSection: (tabId, section) => {
      set((state) => {
        if ((state.containerActiveSectionById || {})[tabId] === section) return state;
        return {
          containerActiveSectionById: {
            ...(state.containerActiveSectionById || {}),
            [tabId]: section,
          },
        };
      });
    },
  };
}
