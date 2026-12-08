import { createApplicationDistributionConfig } from '@airrest/common/configuration';
import { nativeExtensions } from './extensions/nativeExtensions';

const apiUrl = typeof __AIRREST_API_URL__ === 'string' ? __AIRREST_API_URL__.trim() : '';
const allowCustomUrl = typeof __AIRREST_ALLOW_CUSTOM_URL__ === 'boolean' ? __AIRREST_ALLOW_CUSTOM_URL__ : true;
const androidReleaseRepository = typeof __AIRREST_ANDROID_RELEASE_REPOSITORY__ === 'string'
  ? __AIRREST_ANDROID_RELEASE_REPOSITORY__.trim()
  : '';
const androidUpdateEndpoint = typeof __AIRREST_ANDROID_UPDATE_ENDPOINT__ === 'string'
  ? __AIRREST_ANDROID_UPDATE_ENDPOINT__.trim()
  : '';
const releasePageUrl = typeof __AIRREST_RELEASE_PAGE_URL__ === 'string'
  ? __AIRREST_RELEASE_PAGE_URL__.trim()
  : '';

/** Build-time values for the native product variant; signing material stays in CI/native tooling. */
export const nativeDistributionConfig = createApplicationDistributionConfig({
  backend: {
    ...(apiUrl ? { apiUrl } : {}),
    allowCustomUrl,
  },
  auth: { providerId: nativeExtensions.authProviderId ?? 'password' },
  workspace: { edition: 'full' },
  updates: {
    ...(androidReleaseRepository ? { androidReleaseRepository } : {}),
    ...(androidUpdateEndpoint ? { androidUpdateEndpoint } : {}),
    ...(releasePageUrl ? { releasePageUrl } : {}),
  },
});
