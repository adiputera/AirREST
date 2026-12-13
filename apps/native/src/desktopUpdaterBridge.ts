import type {
  DesktopManualUpdateCheckResult,
  DesktopUpdaterAdapter,
  DesktopUpdaterStatusSnapshot,
} from '@airrest/common/platform';
import {
  readAutoUpdateEnabled,
  writeAutoUpdateEnabled,
  type UpdateStorage,
} from './desktopUpdateState';

function browserUpdateStorage(): UpdateStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

let statusSnapshot: DesktopUpdaterStatusSnapshot = { phase: 'idle' };
let activeCheckHandler: (() => Promise<DesktopManualUpdateCheckResult>) | null = null;

const statusListeners = new Set<(snapshot: DesktopUpdaterStatusSnapshot) => void>();
const autoUpdateListeners = new Set<(enabled: boolean) => void>();

/**
 * Publishes the latest desktop updater status to Settings UI subscribers.
 */
export function publishDesktopUpdaterStatus(snapshot: DesktopUpdaterStatusSnapshot): void {
  statusSnapshot = { ...snapshot };
  for (const listener of statusListeners) {
    listener({ ...statusSnapshot });
  }
}

/**
 * Subscribes to live changes of the desktop Auto Update toggle.
 */
export function subscribeDesktopAutoUpdateChange(listener: (enabled: boolean) => void): () => void {
  autoUpdateListeners.add(listener);
  return () => {
    autoUpdateListeners.delete(listener);
  };
}

/**
 * Registers the active DesktopUpdateBanner handler for manual update checks.
 */
export function registerDesktopUpdateCheckHandler(
  handler: () => Promise<DesktopManualUpdateCheckResult>,
): () => void {
  activeCheckHandler = handler;
  return () => {
    if (activeCheckHandler === handler) {
      activeCheckHandler = null;
    }
  };
}

export const desktopUpdaterAdapter: DesktopUpdaterAdapter = {
  getAutoUpdateEnabled(): boolean {
    return readAutoUpdateEnabled(browserUpdateStorage());
  },

  setAutoUpdateEnabled(enabled: boolean): void {
    const normalized = Boolean(enabled);
    writeAutoUpdateEnabled(normalized, browserUpdateStorage());
    for (const listener of autoUpdateListeners) {
      listener(normalized);
    }
  },

  getStatusSnapshot(): DesktopUpdaterStatusSnapshot {
    return { ...statusSnapshot };
  },

  subscribeStatus(listener: (snapshot: DesktopUpdaterStatusSnapshot) => void): () => void {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  },

  async checkForUpdates(): Promise<DesktopManualUpdateCheckResult> {
    if (!activeCheckHandler) {
      return {
        status: 'error',
        message: 'Desktop updater is still initializing. Please try again in a moment.',
      };
    }
    return activeCheckHandler();
  },
};
