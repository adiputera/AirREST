/**
 * Combined AirREST application documentation catalog implementing DocsContentProvider.
 */

import type { DocSection, DocsContentProvider } from '../types/docs';
import { APP_DOCS_CORE_SECTIONS } from './appDocsCore';
import { APP_DOCS_ORGANIZING_SECTIONS } from './appDocsOrganizing';
import { APP_DOCS_AUTOMATION_SECTIONS } from './appDocsAutomation';
import { APP_DOCS_HUB_SECTIONS } from './appDocsHub';

export const AIRREST_DOCS_SECTIONS: readonly DocSection[] = [
  ...APP_DOCS_CORE_SECTIONS,
  ...APP_DOCS_ORGANIZING_SECTIONS,
  ...APP_DOCS_AUTOMATION_SECTIONS,
  ...APP_DOCS_HUB_SECTIONS,
];

export const defaultAirrestDocsProvider: DocsContentProvider = {
  getSections: () => AIRREST_DOCS_SECTIONS,
};
