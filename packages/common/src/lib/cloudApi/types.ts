/**
 * Shared DTOs, callback contracts, and internal client state types for the
 * AirREST cloud API client modules.
 *
 * @author Yusuf F. Adiputera
 */

import { CloudTransport } from '../../types/platform';
import {
  ActiveScope,
  AuthConfig,
  BodyType,
  CloudReportKind,
  DuplicateCollectionWireItem,
  EnvironmentVariable,
  FormDataItem,
  HttpMethod,
  KeyValuePair,
  ProjectRole,
  RawType,
  SavedExample,
  SavedExampleSummary,
} from '../../types/api';

/**
 * Pair of replacement tokens recorded after a silent token rotation.
 */
export interface TokenSupersedeTarget {
  token: string;
  refreshToken: string;
}

/**
 * Result of an internal silent refresh attempt.
 */
export interface SilentRefreshResult {
  token: string | null;
  evicted: boolean;
  networkError?: unknown;
}

/**
 * Result of calling the password-refresh wire endpoint.
 */
export interface PasswordRefreshResult {
  token: string | null;
  refreshToken: string | null;
  expiresAt?: string;
  evicted: boolean;
}

/**
 * Callback invoked when a token pair is silently refreshed.
 */
export interface TokenRefreshCallback {
  (tokens: { token: string; refreshToken: string; expiresAt?: string; previousRefreshToken?: string }): void;
}

/**
 * Callback invoked when the active session is evicted or expired.
 */
export interface AuthEvictedCallback {
  (reason: string, failedToken?: string, failedRefreshToken?: string): void;
}

/**
 * Callback providing live session tokens for a given cloud base URL.
 */
export interface CloudTokenProvider {
  (baseApiUrl: string): { apiUrl?: string | null; token?: string | null; refreshToken?: string | null } | null;
}

/**
 * Callback invoked when a cloud request verifies online connectivity.
 */
export interface OnlineVerifiedCallback {
  (verifiedAtMs: number): void;
}

/**
 * Callback invoked when a network or transport error occurs during a cloud call.
 */
export interface NetworkErrorCallback {
  (error: unknown): void;
}

/**
 * Provider-controlled authorization; send retains the runtime transport and redirect policy.
 */
export type CloudRequestAuthorizer = (
  request: { endpoint: string; apiUrl: string; token?: string; refreshToken?: string; init: RequestInit },
  send: (init: RequestInit) => Promise<Response>,
) => Promise<Response>;

/**
 * Mutable per-client state container isolating transport, refresh, and listeners.
 */
export interface CloudClientState {
  enabled: boolean;
  transport: CloudTransport | null;
  useDefaultTransport: boolean;
  tokenRefreshListeners: Set<TokenRefreshCallback>;
  authEvictedListeners: Set<AuthEvictedCallback>;
  onlineVerifiedListeners: Set<OnlineVerifiedCallback>;
  networkErrorListeners: Set<NetworkErrorCallback>;
  refreshRequests: Map<string, Promise<SilentRefreshResult>>;
  supersededTokens: Map<string, TokenSupersedeTarget>;
  authorizeRequest?: CloudRequestAuthorizer;
  tokenProvider?: CloudTokenProvider;
  disableGzip: boolean;
  passwordRefresh: boolean;
  providerSessionActive: boolean;
  sessionGeneration: number;
}

/**
 * Request options accepted by authenticated cloud fetch calls.
 */
export interface ApiFetchOptions extends RequestInit {
  apiUrl: string;
  token?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: string;
}

/**
 * Configuration options for constructing an isolated cloud client instance.
 */
export interface CloudClientConfig {
  enabled?: boolean;
  transport?: CloudTransport | null;
  /** Compatibility bridge for hosts that have not yet supplied a platform transport. */
  useDefaultTransport?: boolean;
  authorizeRequest?: CloudRequestAuthorizer;
  tokenProvider?: CloudTokenProvider;
  disableGzip?: boolean;
  passwordRefresh?: boolean;
}

/**
 * Result payload returned by the batch import endpoint.
 */
export interface CloudBatchImportResult {
  imported_examples?: number;
  [key: string]: unknown;
}

/**
 * Wire representation of a collection item returned by the cloud API.
 */
export interface CloudCollectionItemDto {
  id?: string;
  parent_id?: string | null;
  type?: string;
  name?: string;
  description?: string | null;
  method?: string;
  url?: string;
  params?: unknown;
  path_variables?: unknown;
  headers?: unknown;
  auth?: unknown;
  body_type?: BodyType;
  raw_type?: RawType;
  body_content?: string;
  graphql_query?: string;
  graphql_variables?: string;
  body_form_data?: unknown;
  pre_request_script?: string;
  post_response_script?: string;
  settings?: unknown;
  sort_order?: number;
  version?: number;
  deleted_at?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
  examples?: SavedExample[] | string;
  example_summaries?: SavedExampleSummary[];
  example_count?: number;
  examples_loaded?: boolean;
  example_summaries_truncated?: boolean;
  [key: string]: unknown;
}

/**
 * Wire representation of a collection summary or full detail returned by the cloud API.
 */
export interface CloudCollectionSummaryDto {
  id: string;
  name: string;
  description?: string;
  variables?: EnvironmentVariable[];
  auth?: AuthConfig;
  version?: number;
  min_role?: ProjectRole;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  items?: CloudCollectionItemDto[];
  [key: string]: unknown;
}

/**
 * Wire representation of an environment returned by the cloud API.
 */
export interface CloudEnvironmentDto {
  id: string;
  name: string;
  variables?: EnvironmentVariable[];
  min_role?: ProjectRole;
  version?: number;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

/**
 * Internal wire payload shape for recursive batch-import items.
 */
export interface CloudBatchImportItemPayload {
  id: string;
  type: 'folder' | 'request';
  name: string;
  description: string;
  method: HttpMethod;
  url: string;
  params: KeyValuePair[];
  path_variables: KeyValuePair[];
  headers: KeyValuePair[];
  auth: AuthConfig | undefined;
  body_type: BodyType;
  raw_type: RawType;
  body_content: string;
  graphql_query: string;
  graphql_variables: string;
  body_form_data: FormDataItem[] | KeyValuePair[];
  pre_request_script: string;
  post_response_script: string;
  settings?: Record<string, unknown>;
  items: CloudBatchImportItemPayload[];
  examples?: SavedExample[];
}

/**
 * Item ordering entry submitted to the collection reorder endpoint.
 */
export interface ReorderItemPayload {
  id: string;
  parent_id: string | null;
  sort_order: number;
}

/**
 * Receipt returned when duplicating or uploading a duplicated collection.
 */
export interface DuplicateCollectionReceipt {
  operation_id: string;
  status: 'committed' | 'committed_deleted' | 'expired_committed';
  collection_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  min_role: ProjectRole;
  version: number;
  updated_at: string;
  item_count: number;
}

/**
 * Receipt returned when duplicating a folder or request item.
 */
export interface DuplicateItemReceipt {
  operation_id: string;
  status: 'committed' | 'committed_deleted' | 'expired_committed';
  root_item_id: string;
  target_collection_id: string;
  target_parent_id?: string | null;
  target_collection_version: number;
  name: string;
  item_count: number;
}

/**
 * Body payload for uploading a duplicated collection.
 */
export interface ImportDuplicateCollectionBody {
  name: string;
  description?: string;
  variables?: EnvironmentVariable[];
  auth?: AuthConfig;
  items: DuplicateCollectionWireItem[];
}

/**
 * Receipt returned when duplicating or uploading a duplicated environment.
 */
export interface DuplicateEnvironmentReceipt {
  operation_id: string;
  status: 'committed' | 'committed_deleted' | 'expired_committed';
  environment_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  min_role: ProjectRole;
  version: number;
  updated_at: string;
  variable_count: number;
}

/**
 * Body payload for uploading a duplicated environment.
 */
export interface ImportDuplicateEnvironmentBody {
  name: string;
  variables: EnvironmentVariable[];
}

/**
 * Payload describing a patch mutation to a request item's saved examples.
 */
export interface PatchItemExamplesPayload {
  operation_id: string;
  op: 'add' | 'rename' | 'delete';
  base_version: number;
  example?: SavedExample;
  example_id?: string;
  base_example_revision?: number;
  name?: string;
}

/**
 * Single item entry returned in a paginated collection examples response.
 */
export interface CollectionExamplesPageItem {
  item_id: string;
  item_version: number;
  example_count: number;
  examples_loaded: boolean;
  example_summaries?: SavedExampleSummary[];
  examples?: SavedExample[];
}

/**
 * Paginated response returned by the collection examples endpoint.
 */
export interface CollectionExamplesPageResponse {
  collection_id: string;
  collection_version: number;
  items: CollectionExamplesPageItem[];
  next_cursor?: string;
  has_more: boolean;
}

/**
 * Receipt returned when replacing an entire collection.
 */
export interface ReplaceCollectionReceipt {
  operation_id: string;
  status: 'committed';
  collection_id: string;
  version: number;
  item_count: number;
}

/**
 * Filter options accepted when listing cloud performance or runner reports.
 */
export interface ListCloudReportsOptions {
  scope: ActiveScope;
  kind: CloudReportKind;
  sourceId?: string;
  chainId?: string;
  includeAll?: boolean;
}
