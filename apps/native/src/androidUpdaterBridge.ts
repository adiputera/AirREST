import type {
  AndroidManualUpdateCheckResult,
  AndroidUpdateActionResult,
  AndroidUpdaterAdapter,
  AndroidUpdaterStatusSnapshot,
} from '@airrest/common/platform';
import { t } from '@airrest/common/i18n';

export interface AndroidUpdaterActionHandlers {
  checkForUpdates: () => Promise<AndroidManualUpdateCheckResult>;
  downloadUpdate: () => Promise<AndroidUpdateActionResult>;
  openReleasePage: () => Promise<AndroidUpdateActionResult>;
}

const ANDROID_UPDATER_UNAVAILABLE_MESSAGE = t('updates.android.initializing');

let statusSnapshot: AndroidUpdaterStatusSnapshot = { phase: 'idle' };
let activeActionHandlers: AndroidUpdaterActionHandlers | null = null;

const statusListeners = new Set<(snapshot: AndroidUpdaterStatusSnapshot) => void>();

/**
 * Publishes the latest Android updater status to Settings UI subscribers.
 */
export function publishAndroidUpdaterStatus(snapshot: AndroidUpdaterStatusSnapshot): void {
  statusSnapshot = { ...snapshot };
  for (const listener of statusListeners) {
    listener({ ...statusSnapshot });
  }
}

/**
 * Registers the active AndroidUpdateBanner handlers for manual checks and actions.
 */
export function registerAndroidUpdateActionHandlers(
  handlers: AndroidUpdaterActionHandlers,
): () => void {
  activeActionHandlers = handlers;
  return () => {
    if (activeActionHandlers === handlers) {
      activeActionHandlers = null;
    }
  };
}

export const androidUpdaterAdapter: AndroidUpdaterAdapter = {
  getStatusSnapshot(): AndroidUpdaterStatusSnapshot {
    return { ...statusSnapshot };
  },

  subscribeStatus(listener: (snapshot: AndroidUpdaterStatusSnapshot) => void): () => void {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  },

  async checkForUpdates(): Promise<AndroidManualUpdateCheckResult> {
    if (!activeActionHandlers) {
      return {
        status: 'error',
        message: ANDROID_UPDATER_UNAVAILABLE_MESSAGE,
      };
    }
    return activeActionHandlers.checkForUpdates();
  },

  async downloadUpdate(): Promise<AndroidUpdateActionResult> {
    if (!activeActionHandlers) {
      throw new Error(ANDROID_UPDATER_UNAVAILABLE_MESSAGE);
    }
    return activeActionHandlers.downloadUpdate();
  },

  async openReleasePage(): Promise<AndroidUpdateActionResult> {
    if (!activeActionHandlers) {
      throw new Error(ANDROID_UPDATER_UNAVAILABLE_MESSAGE);
    }
    return activeActionHandlers.openReleasePage();
  },
};
