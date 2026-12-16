import type {
  DesktopManualUpdateCheckResult,
  DesktopUpdaterAdapter,
  DesktopUpdaterStatusSnapshot,
} from '@airrest/common/platform';
import { t } from '@airrest/common/i18n';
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

export interface DesktopUpdaterActionHandlers {
  checkForUpdates: () => Promise<DesktopManualUpdateCheckResult>;
  downloadUpdate: () => Promise<void>;
  retryDownload: () => Promise<void>;
  restartToUpdate: () => Promise<void>;
  dismissUpdate: () => Promise<void>;
  skipVersion: () => Promise<void>;
}

const UPDATER_UNAVAILABLE_MESSAGE = t('updates.desktop.initializing');

let statusSnapshot: DesktopUpdaterStatusSnapshot = { phase: 'idle' };
let activeActionHandlers: DesktopUpdaterActionHandlers | null = null;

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
 * Registers the active DesktopUpdateBanner handlers for manual checks and inline actions.
 */
export function registerDesktopUpdateActionHandlers(
  handlers: DesktopUpdaterActionHandlers,
): () => void {
  activeActionHandlers = handlers;
  return () => {
    if (activeActionHandlers === handlers) {
      activeActionHandlers = null;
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
    if (!activeActionHandlers) {
      return {
        status: 'error',
        message: UPDATER_UNAVAILABLE_MESSAGE,
      };
    }
    return activeActionHandlers.checkForUpdates();
  },

  async downloadUpdate(): Promise<void> {
    if (!activeActionHandlers) {
      throw new Error(UPDATER_UNAVAILABLE_MESSAGE);
    }
    await activeActionHandlers.downloadUpdate();
  },

  async retryDownload(): Promise<void> {
    if (!activeActionHandlers) {
      throw new Error(UPDATER_UNAVAILABLE_MESSAGE);
    }
    await activeActionHandlers.retryDownload();
  },

  async restartToUpdate(): Promise<void> {
    if (!activeActionHandlers) {
      throw new Error(UPDATER_UNAVAILABLE_MESSAGE);
    }
    await activeActionHandlers.restartToUpdate();
  },

  async dismissUpdate(): Promise<void> {
    if (!activeActionHandlers) return;
    await activeActionHandlers.dismissUpdate();
  },

  async skipVersion(): Promise<void> {
    if (!activeActionHandlers) {
      throw new Error(UPDATER_UNAVAILABLE_MESSAGE);
    }
    await activeActionHandlers.skipVersion();
  },
};
