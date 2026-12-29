import type { ApplicationDistributionConfig } from '@airrest/common/configuration';
import type { PlatformAdapter } from '@airrest/common/platform';
import type { AuthProvider } from '@airrest/common/runtime';

export interface NativeExtensions {
  /** Optional auth provider ID wired into distributionConfig.auth.providerId (defaults to 'password'). */
  authProviderId?: string;
  /** Optional custom AuthProvider factory (e.g. Entra SSO) passed to createAirrestRuntime. */
  createAuthProvider?: (context: {
    adapter: PlatformAdapter;
    distributionConfig: ApplicationDistributionConfig;
    isAndroid: boolean;
    isIos?: boolean;
  }) => AuthProvider | undefined;
}

export const nativeExtensions: NativeExtensions = {};
