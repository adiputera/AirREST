import type { StoreSliceContext } from '../sliceContext';
import type { NativeCredentialOperationState } from './workspace/workspaceSliceShared';
import {
  createNativeCredentialSlice,
  type NativeCredentialSlice,
} from './workspace/nativeCredentialSlice';
import {
  createCloudPolicyLockSlice,
  type CloudPolicyLockSlice,
} from './workspace/cloudPolicyLockSlice';
import {
  createCloudSyncScopesSlice,
  type CloudSyncScopesSlice,
} from './workspace/cloudSyncScopesSlice';
import {
  createOfflineWorkspaceSlice,
  type OfflineWorkspaceSlice,
} from './workspace/offlineWorkspaceSlice';

export type CloudAuthWorkspaceSlice =
  NativeCredentialSlice &
  CloudPolicyLockSlice &
  CloudSyncScopesSlice &
  OfflineWorkspaceSlice;

export function createCloudAuthWorkspaceSlice(ctx: StoreSliceContext): CloudAuthWorkspaceSlice {
  const credState: NativeCredentialOperationState = { operation: 0 };
  return {
    ...createNativeCredentialSlice(ctx, credState),
    ...createCloudPolicyLockSlice(ctx),
    ...createCloudSyncScopesSlice(ctx, credState),
    ...createOfflineWorkspaceSlice(ctx),
  };
}
