import type { StoreSliceContext } from '../sliceContext';
import {
  createCollectionMetadataVariablesSlice,
  type CollectionMetadataVariablesSlice,
} from './collection/collectionMetadataVariablesSlice';
import {
  createCollectionItemCrudSlice,
  type CollectionItemCrudSlice,
} from './collection/collectionItemCrudSlice';
import {
  createCollectionLifecycleSlice,
  type CollectionLifecycleSlice,
} from './collection/collectionLifecycleSlice';
import {
  createCollectionMoveReorderSlice,
  type CollectionMoveReorderSlice,
} from './collection/collectionMoveReorderSlice';

export type CollectionCrudMoveSlice =
  CollectionMetadataVariablesSlice &
  CollectionItemCrudSlice &
  CollectionLifecycleSlice &
  CollectionMoveReorderSlice;

export function createCollectionCrudMoveSlice(ctx: StoreSliceContext): CollectionCrudMoveSlice {
  return {
    ...createCollectionMetadataVariablesSlice(ctx),
    ...createCollectionItemCrudSlice(ctx),
    ...createCollectionLifecycleSlice(ctx),
    ...createCollectionMoveReorderSlice(ctx),
  };
}
