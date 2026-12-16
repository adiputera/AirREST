import { accountEnMessages } from './account';
import { authEnMessages } from './auth';
import { collectionsEnMessages } from './collections';
import { commonEnMessages } from './common';
import { environmentEnMessages } from './environment';
import { hubEnMessages } from './hub';
import { importExportEnMessages } from './importExport';
import { requestEnMessages } from './request';
import { responseEnMessages } from './response';
import { runnerEnMessages } from './runner';
import { runnerReportsEnMessages } from './runnerReports';
import { settingsEnMessages } from './settings';
import { updatesEnMessages } from './updates';
import { workspaceEnMessages } from './workspace';

export const enMessages = {
  ...commonEnMessages,
  ...workspaceEnMessages,
  ...requestEnMessages,
  ...runnerEnMessages,
  ...runnerReportsEnMessages,
  ...settingsEnMessages,
  ...updatesEnMessages,
  ...responseEnMessages,
  ...accountEnMessages,
  ...authEnMessages,
  ...environmentEnMessages,
  ...importExportEnMessages,
  ...collectionsEnMessages,
  ...hubEnMessages,
} as const;
