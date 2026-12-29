import { invoke as tauriInvoke } from '@tauri-apps/api/core';

export interface IosAuthSessionRequest {
  flowId?: string;
  url: string;
  callbackScheme: string;
  prefersEphemeral?: boolean;
  timeoutMs?: number;
}

export interface IosAuthSessionResult {
  status: 'captured' | 'cancelled';
  callbackUrl?: string;
  error?: string;
}

/**
 * Generic contract for starting and cancelling an interactive iOS web
 * authentication session. Tests and downstream extensions can supply a custom
 * implementation without coupling callers to Tauri IPC internals.
 */
export interface IosAuthSessionClient {
  authenticate(request: IosAuthSessionRequest): Promise<IosAuthSessionResult>;
  cancel(flowId?: string): Promise<void>;
}

export type TauriInvokeFn = <T = unknown>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

const RESERVED_CALLBACK_SCHEMES = new Set([
  'http',
  'https',
  'javascript',
  'data',
  'file',
  'about',
]);

/**
 * Extracts a normalized custom URL scheme suitable for ASWebAuthenticationSession
 * `callbackURLScheme`, returning null for reserved web/non-custom schemes.
 */
export function extractCustomCallbackScheme(callbackUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return null;
  }
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if (!scheme || RESERVED_CALLBACK_SCHEMES.has(scheme)) {
    return null;
  }
  if (!/^[a-z][a-z0-9+.-]*$/.test(scheme)) {
    return null;
  }
  return scheme;
}

/**
 * Default iOS auth session client backed by the inlined `ios-auth` Tauri plugin.
 */
export function createTauriIosAuthSessionClient(
  invokeFn: TauriInvokeFn = tauriInvoke,
): IosAuthSessionClient {
  return {
    authenticate: async (request) => {
      return invokeFn<IosAuthSessionResult>('plugin:ios-auth|authenticate', {
        payload: {
          ...(request.flowId ? { flowId: request.flowId } : {}),
          url: request.url,
          callbackScheme: request.callbackScheme,
          prefersEphemeral: Boolean(request.prefersEphemeral),
          ...(typeof request.timeoutMs === 'number' ? { timeoutMs: request.timeoutMs } : {}),
        },
      });
    },
    cancel: async (flowId) => {
      await invokeFn('plugin:ios-auth|cancel', {
        payload: flowId ? { flowId } : null,
      });
    },
  };
}
