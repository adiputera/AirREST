import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Send,
  Lock,
  AlertCircle,
  Code2,
  Sliders,
  AlignLeft,
  Plus,
  PlayCircle,
  FlaskConical,
  Bookmark,
  Copy,
  Check,
  FileText,
  Layers,
  XCircle,
  Folder,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Undo2,
  Redo2,
  Flame,
  Cookie,
  Shield,
  MoreHorizontal,
  Settings,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { usePlatformAdapter } from '../context';
import { buildSingleRequestPerformanceLaunchConfig } from '../lib/perfLaunch';
import { HttpMethod } from '../types/api';
import { ReadonlyKeyValueRow } from './KeyValueEditor';
import { METHOD_COLORS } from './MethodBadge';
import { SaveToCollectionModal } from './SaveToCollectionModal';
import { CookieManagerModal } from './CookieManagerModal';
import { useBackHandler } from '../lib/backNavigation';
import { generateCurlCommandAsync, tryParseCurlCommand } from '../lib/curl';
import { exportRequestAsHttp } from '../lib/httpFile';
import { VariableInput } from './VariableInput';
import { interpolateVariables } from '../lib/fetcher';
import { getLocalIgnoreSslErrors } from '../store/storeHelpers';
import {
  analyzeHeadersForEditor,
  analyzeQueryParamsForEditor,
  interpolateStaticVariables,
  resolveEffectiveRequestAuth,
  withEffectiveAuth,
} from '../lib/authHeaders';
import { AuthConfigFields } from './AuthConfigFields';
import { evaluateAuthHealth } from '../lib/authHealth';
import { scanKeyValueForSecretLeak } from '../lib/secretRedaction';
import { buildVariableMap, findCollectionContainingItem, resolveEffectiveVariables } from '../lib/variables';
import { beautifyXml, beautifyGraphQL, beautifyJson } from '../lib/formatters';
import {
  isRequestModified,
  findItemBreadcrumbPath,
  findSavedRequestInCollections,
  flattenCollectionRequests,
} from '../lib/requestDiff';
import { MarkdownDescriptionPanel } from './MarkdownDescriptionPanel';
import { OverviewMetadataCard } from './OverviewMetadataCard';
import { canModifyCollection, hasScopePermission } from '../lib/jwt';
import {
  getRequestEditorSection,
  migrateRequestEditorSection,
  pruneRequestEditorSections,
  queueInitialRequestEditorSection,
  resolveInitialCurlSection,
  setRequestEditorSection,
  type RequestEditorSection,
} from './requestEditorSectionState';
import { getRequestShortcutLabels, isApplePlatform } from './tabBarShortcuts';

import {
  parseKeyValueBulkLines,
  serializeKeyValueBulkLines,
} from './request-editor/bulkEditUtils';
import { RequestBodyPanel } from './request-editor/RequestBodyPanel';
import { RequestHeadersPanel, RequestParamsPanel } from './request-editor/RequestParamsHeadersPanels';
import {
  RequestPreRequestPanel,
  RequestSettingsPanel,
  RequestTestsPanel,
} from './request-editor/RequestScriptsSettingsPanels';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';
export interface RequestEditorProps {
  onCollapseChange?: (collapsed: boolean) => void;
  mobileScrollContent?: React.ReactNode;
}

export const RequestEditor: React.FC<RequestEditorProps> = ({ onCollapseChange, mobileScrollContent }) => {
  const activeStore = useStoreContext() || useApiStore;
  const tabs = useApiStore((state) => state.tabs);
  const activeTabId = useApiStore((state) => state.activeTabId);
  const createTab = useApiStore((state) => state.createTab);
  const updateActiveRequest = useApiStore((state) => state.updateActiveRequest);
  const updateParam = useApiStore((state) => state.updateParam);
  const addParam = useApiStore((state) => state.addParam);
  const removeParam = useApiStore((state) => state.removeParam);
  const setParams = useApiStore((state) => state.setParams);
  const updatePathVariable = useApiStore((state) => state.updatePathVariable);
  const updateHeader = useApiStore((state) => state.updateHeader);
  const addHeader = useApiStore((state) => state.addHeader);
  const removeHeader = useApiStore((state) => state.removeHeader);
  const setHeaders = useApiStore((state) => state.setHeaders);
  const updateAuth = useApiStore((state) => state.updateAuth);
  const setBodyType = useApiStore((state) => state.setBodyType);
  const setRawType = useApiStore((state) => state.setRawType);
  const setBodyContent = useApiStore((state) => state.setBodyContent);
  const setGraphqlQuery = useApiStore((state) => state.setGraphqlQuery);
  const setGraphqlVariables = useApiStore((state) => state.setGraphqlVariables);
  const setPreRequestScript = useApiStore((state) => state.setPreRequestScript);
  const setPostResponseScript = useApiStore((state) => state.setPostResponseScript);
  const setRequestDescription = useApiStore((state) => state.setRequestDescription);
  const updateRequestSettings = useApiStore((state) => state.updateRequestSettings);
  const openCollectionTab = useApiStore((state) => state.openCollectionTab);
  const openFolderTab = useApiStore((state) => state.openFolderTab);
  const updateFormDataItem = useApiStore((state) => state.updateFormDataItem);
  const addFormDataItem = useApiStore((state) => state.addFormDataItem);
  const removeFormDataItem = useApiStore((state) => state.removeFormDataItem);
  const setBodyBinaryFile = useApiStore((state) => state.setBodyBinaryFile);
  const updateUrlEncodedItem = useApiStore((state) => state.updateUrlEncodedItem);
  const addUrlEncodedItem = useApiStore((state) => state.addUrlEncodedItem);
  const removeUrlEncodedItem = useApiStore((state) => state.removeUrlEncodedItem);
  const setUrlEncodedItems = useApiStore((state) => state.setUrlEncodedItems);
  const sendRequest = useApiStore((state) => state.sendRequest);
  const cancelActiveRequest = useApiStore((state) => state.cancelActiveRequest);
  const isLoading = useApiStore((state) => state.isLoading);
  const environments = useApiStore((state) => state.environments);
  const activeEnvironmentId = useApiStore((state) => state.activeEnvironmentId);
  const collections = useApiStore((state) => state.collections);
  const saveActiveRequest = useApiStore((state) => state.saveActiveRequest);
  const undoActiveRequest = useApiStore((state) => state.undoActiveRequest);
  const redoActiveRequest = useApiStore((state) => state.redoActiveRequest);
  const canUndoActiveRequest = useApiStore((state) => state.canUndoActiveRequest);
  const canRedoActiveRequest = useApiStore((state) => state.canRedoActiveRequest);
  const openPerformanceTestTab = useApiStore((state) => state.openPerformanceTestTab);
  const localCookies = activeStore((state) => state.localCookies);
  const requestDefaults = activeStore((state) => state.requestDefaults);
  const [isCookieModalOpen, setIsCookieModalOpen] = useState(false);
  const oauth2Tokens = useApiStore((state) => state.oauth2Tokens);
  const runtimeAdapter = usePlatformAdapter();
  const supportsManualRedirects = Boolean(runtimeAdapter?.capabilities?.supportsManualRedirectResponse);
  const supportsIgnoreSslErrors = Boolean(runtimeAdapter?.capabilities?.supportsIgnoreSslErrors);

  const [sectionsByRequestId, setSectionsByRequestId] = useState<Record<string, RequestEditorSection>>({});
  const activeTab = getRequestEditorSection(sectionsByRequestId, activeTabId);
  const [localIgnoreSsl, setLocalIgnoreSsl] = useState<boolean>(() => getLocalIgnoreSslErrors(activeTabId));
  useEffect(() => {
    setLocalIgnoreSsl(getLocalIgnoreSslErrors(activeTabId));
  }, [activeTabId]);
  const [isConfigCollapsed, setIsConfigCollapsed] = useState(() => {
    try {
      return localStorage.getItem('airrest:request_config_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    onCollapseChange?.(isConfigCollapsed);
  }, [isConfigCollapsed, onCollapseChange]);

  const toggleCollapse = useCallback(() => {
    setIsConfigCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('airrest:request_config_collapsed', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleTabClick = useCallback(
    (tab: RequestEditorSection) => {
      if (activeTab === tab && !isConfigCollapsed) {
        setIsConfigCollapsed(true);
        try {
          localStorage.setItem('airrest:request_config_collapsed', 'true');
        } catch {
          // ignore
        }
      } else {
        setSectionsByRequestId((sections) => setRequestEditorSection(sections, activeTabId, tab));
        setIsConfigCollapsed(false);
        try {
          localStorage.setItem('airrest:request_config_collapsed', 'false');
        } catch {
          // ignore
        }
      }
    },
    [activeTab, activeTabId, isConfigCollapsed]
  );
  const [jsonFormatError, setJsonFormatError] = useState<string | null>(null);
  const [xmlFormatError, setXmlFormatError] = useState<string | null>(null);
  const [graphqlQueryError, setGraphqlQueryError] = useState<string | null>(null);
  const [graphqlVariablesError, setGraphqlVariablesError] = useState<string | null>(null);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isSaveAsMode, setIsSaveAsMode] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copyCurlError, setCopyCurlError] = useState<string | null>(null);
  const copiedCurlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copiedHttp, setCopiedHttp] = useState(false);
  const [copyHttpError, setCopyHttpError] = useState<string | null>(null);
  const copiedHttpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [redactCopySecrets, setRedactCopySecrets] = useState(false);
  const [isUrlEncodedBulkEdit, setIsUrlEncodedBulkEdit] = useState(false);
  const [urlEncodedBulkText, setUrlEncodedBulkText] = useState('');
  const [isParamsBulkEdit, setIsParamsBulkEdit] = useState(false);
  const [paramsBulkText, setParamsBulkText] = useState('');
  const [isHeadersBulkEdit, setIsHeadersBulkEdit] = useState(false);
  const [headersBulkText, setHeadersBulkText] = useState('');
  useEffect(() => {
    setIsUrlEncodedBulkEdit(false);
    setIsParamsBulkEdit(false);
    setIsHeadersBulkEdit(false);
  }, [activeTabId]);
  const [justSaved, setJustSaved] = useState(false);
  const [isNarrowScreen, setIsNarrowScreen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 450 : false
  );
  const [isEditingNameOnMobile, setIsEditingNameOnMobile] = useState(false);
  const [isSaveMenuOpen, setIsSaveMenuOpen] = useState(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [isMethodMenuOpen, setIsMethodMenuOpen] = useState(false);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const methodMenuRef = useRef<HTMLDivElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  useBackHandler(isMethodMenuOpen, () => setIsMethodMenuOpen(false), 20);
  useBackHandler(isActionsMenuOpen, () => setIsActionsMenuOpen(false), 20);

  const currentTab = tabs.find((tab) => tab.id === activeTabId) || tabs[0];
  const isDirty = currentTab ? isRequestModified(currentTab, collections) : false;
  const shortcutLabels = getRequestShortcutLabels();

  useEffect(() => {
    setSectionsByRequestId((sections) => pruneRequestEditorSections(sections, tabs.map((tab) => tab.id)));
  }, [tabs]);

  useEffect(() => {
    const handleCurlPasted = (event: Event) => {
      const detail = (event as CustomEvent<{ tabId?: string; section?: RequestEditorSection }>).detail;
      if (!detail?.tabId || !detail?.section) return;
      const targetTabId = detail.tabId;
      const targetSection = detail.section;
      setSectionsByRequestId((sections) => setRequestEditorSection(sections, targetTabId, targetSection));
      setIsConfigCollapsed(false);
      try {
        localStorage.setItem('airrest:request_config_collapsed', 'false');
      } catch {
        // ignore
      }
    };
    window.addEventListener('airrest:curl-pasted', handleCurlPasted);
    const handleApplyAuthChallenge = (event: Event) => {
      const detail = (event as CustomEvent<{ tabId?: string }>).detail;
      if (!detail?.tabId) return;
      setSectionsByRequestId((sections) => setRequestEditorSection(sections, detail.tabId!, 'auth'));
      setIsConfigCollapsed(false);
      try {
        localStorage.setItem('airrest:request_config_collapsed', 'false');
      } catch {
        // ignore
      }
    };
    window.addEventListener('airrest:apply-auth-challenge', handleApplyAuthChallenge);
    return () => {
      window.removeEventListener('airrest:curl-pasted', handleCurlPasted);
      window.removeEventListener('airrest:apply-auth-challenge', handleApplyAuthChallenge);
    };
  }, []);

  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const savedRequestInfo = currentTab ? findSavedRequestInCollections(collections, currentTab.id) : null;
  const canWriteScope = hasScopePermission(cloudConfig.activeScope, 'collection:write', workspaceMode, cloudConfig.user?.role);
  const isScopeReadOnly = !canWriteScope;
  const isCollectionReadOnly = savedRequestInfo ? !canModifyCollection(savedRequestInfo.collection.minRole, cloudConfig.activeScope, workspaceMode, cloudConfig.user?.role) : false;
  const isReadOnly = isScopeReadOnly || isCollectionReadOnly;

  const handleSave = useCallback(() => {
    if (!canWriteScope) {
      return;
    }
    if (isReadOnly) {
      setIsSaveAsMode(true);
      setIsSaveModalOpen(true);
      return;
    }
    if (savedRequestInfo && currentTab) {
      const currentMethod = (currentTab.method || 'GET').toUpperCase();
      const currentName = (currentTab.name || 'Untitled Request').trim().toLowerCase();
      const existingReqs = flattenCollectionRequests(savedRequestInfo.collection.items || []);
      const hasCollisionWithAnother = existingReqs.some(
        (r) =>
          r.id !== currentTab.id &&
          r.request?.id !== currentTab.id &&
          (r.method || 'GET').toUpperCase() === currentMethod &&
          r.name.trim().toLowerCase() === currentName
      );
      if (hasCollisionWithAnother) {
        setIsSaveAsMode(false);
        setIsSaveModalOpen(true);
        return;
      }
    }
    const res = saveActiveRequest();
    if (res.isDirectSaved) {
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1200);
    } else {
      setIsSaveAsMode(false);
      setIsSaveModalOpen(true);
    }
  }, [canWriteScope, isReadOnly, savedRequestInfo, currentTab, saveActiveRequest]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSave]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      const isMac = isApplePlatform();
      const modifier = isMac ? e.metaKey : e.ctrlKey;
      if (!modifier) return;

      const key = e.key.toLowerCase();
      const isUndo = key === 'z' && !e.shiftKey;
      const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);

      if (!isUndo && !isRedo) return;

      // Do not intercept if user is typing in another modal (e.g. Save, Environment, Import) or sidebar
      const target = e.target as HTMLElement | null;
      if (target) {
        const modal = target.closest('[role="dialog"], [data-modal="true"]');
        if (modal && !modal.closest('[data-payload-modal="true"]')) {
          return;
        }
        if (target.closest('[data-sidebar="true"]')) {
          return;
        }
      }

      if (isUndo) {
        e.preventDefault();
        undoActiveRequest();
      } else if (isRedo) {
        e.preventDefault();
        redoActiveRequest();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoActiveRequest, redoActiveRequest]);

  useEffect(() => {
    setIsUrlEncodedBulkEdit(false);
  }, [activeTabId, currentTab?.bodyType]);

  useEffect(() => {
    const handleResize = () => {
      const narrow = window.innerWidth < 450;
      setIsNarrowScreen(narrow);
      if (!narrow) {
        setIsEditingNameOnMobile(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setIsEditingNameOnMobile(false);
    setIsSaveMenuOpen(false);
    setIsActionsMenuOpen(false);
    setIsMethodMenuOpen(false);
  }, [activeTabId]);

  useEffect(() => {
    if (!isMethodMenuOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (methodMenuRef.current && !methodMenuRef.current.contains(e.target as Node)) {
        setIsMethodMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMethodMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMethodMenuOpen]);

  useEffect(() => {
    if (!isActionsMenuOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsActionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isActionsMenuOpen]);

  useEffect(() => {
    if (!isSaveMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (saveMenuRef.current && !saveMenuRef.current.contains(e.target as Node)) {
        setIsSaveMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSaveMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSaveMenuOpen]);

  useEffect(() => {
    if (isEditingNameOnMobile && mobileInputRef.current) {
      mobileInputRef.current.focus();
      mobileInputRef.current.select();
    }
  }, [isEditingNameOnMobile]);

  const handleToggleBulkEdit = () => {
    if (!isUrlEncodedBulkEdit) {
      setUrlEncodedBulkText(serializeKeyValueBulkLines(currentTab?.bodyUrlEncoded || []));
      setIsUrlEncodedBulkEdit(true);
    } else {
      setUrlEncodedItems(
        parseKeyValueBulkLines(urlEncodedBulkText, { allowEquals: true, idPrefix: 'u', ensureOneRow: true })
      );
      setIsUrlEncodedBulkEdit(false);
    }
  };

  const handleToggleParamsBulkEdit = () => {
    if (!isParamsBulkEdit) {
      setParamsBulkText(serializeKeyValueBulkLines(currentTab?.params || []));
      setIsParamsBulkEdit(true);
    } else {
      setParams(parseKeyValueBulkLines(paramsBulkText, { allowEquals: true, idPrefix: 'p' }));
      setIsParamsBulkEdit(false);
    }
  };

  const handleToggleHeadersBulkEdit = () => {
    if (!isHeadersBulkEdit) {
      setHeadersBulkText(serializeKeyValueBulkLines(currentTab?.headers || []));
      setIsHeadersBulkEdit(true);
    } else {
      setHeaders(parseKeyValueBulkLines(headersBulkText, { allowEquals: false, idPrefix: 'h' }));
      setIsHeadersBulkEdit(false);
    }
  };

  // Keyboard shortcut: Ctrl+Enter or Cmd+Enter to send request
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        sendRequest();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sendRequest]);

  if (!currentTab) return null;

  // Effective variable map (Collection < Environment) for header previews & cURL generation
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);
  const owningCollection = findCollectionContainingItem(collections, currentTab.id);
  const envVarsMap = resolveEffectiveVariables({
    collectionVariables: buildVariableMap(owningCollection?.variables),
    environmentVariables: buildVariableMap(activeEnv?.variables),
  });

  const staticVarResolver = (input: string) => interpolateStaticVariables(input, envVarsMap);
  const resolvedRequestAuth = resolveEffectiveRequestAuth(currentTab, collections, owningCollection?.id);
  const effectiveRequestAuth = resolvedRequestAuth.effectiveAuth;
  const isTeamScope = workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project';

  const authHealthReport = evaluateAuthHealth({
    effectiveAuth: effectiveRequestAuth,
    effectiveVariables: envVarsMap,
    requestHeaders: Array.isArray(currentTab?.headers) ? currentTab.headers : [],
    requestParams: Array.isArray(currentTab?.params) ? currentTab.params : [],
    oauth2Tokens,
  });

  const headersAnalysis = analyzeHeadersForEditor(
    Array.isArray(currentTab?.headers) ? currentTab.headers : [],
    effectiveRequestAuth,
    staticVarResolver,
    {
      method: currentTab?.method,
      bodyType: currentTab?.bodyType,
      rawType: currentTab?.rawType,
      bodyBinaryFile: currentTab?.bodyBinaryFile,
    },
    oauth2Tokens
  );

  const openAuthOrParentSource = () => {
    if (resolvedRequestAuth.isInherited) {
      if (
        resolvedRequestAuth.source.kind === 'folder' &&
        resolvedRequestAuth.source.collectionId &&
        resolvedRequestAuth.source.folderId
      ) {
        openFolderTab(resolvedRequestAuth.source.collectionId, resolvedRequestAuth.source.folderId, 'auth');
        return;
      }
      if (resolvedRequestAuth.source.kind === 'collection' && resolvedRequestAuth.source.collectionId) {
        openCollectionTab(resolvedRequestAuth.source.collectionId, 'auth');
        return;
      }
    }
    handleTabClick('auth');
  };

  const derivedReadonlyRows: ReadonlyKeyValueRow[] = [];
  for (const authPrev of headersAnalysis.authPreviews) {
    derivedReadonlyRows.push({
      id: `${authPrev.id}:${currentTab?.id || 'no-tab'}:${authPrev.authType}`,
      key: authPrev.key,
      value: authPrev.value,
      valueType: authPrev.valueType,
      badgeText: resolvedRequestAuth.isInherited
        ? t('request.editor.authInheritedBadge')
        : t('request.editor.fromAuthBadge'),
      actionLabel: resolvedRequestAuth.isInherited
        ? t('request.editor.openParentAuth', {
            parent: resolvedRequestAuth.source.kind === 'folder'
              ? t('request.editor.parentFolder')
              : t('request.editor.parentCollection'),
          })
        : t('request.editor.editInAuth'),
      actionTitle: resolvedRequestAuth.isInherited
        ? t('request.editor.openParentAuthHeaderTitle')
        : t('request.editor.openAuthHeaderTitle'),
      onActionClick: openAuthOrParentSource,
    });
  }

  const headerRowWarnings: Record<string, string> = { ...headersAnalysis.warningsById };
  for (const h of Array.isArray(currentTab?.headers) ? currentTab.headers : []) {
    if (!h || h.enabled === false || headerRowWarnings[h.id]) continue;
    const leakMsg = scanKeyValueForSecretLeak(h.key, h.value);
    if (leakMsg) headerRowWarnings[h.id] = leakMsg;
  }

  const queryParamsAnalysis = analyzeQueryParamsForEditor(
    Array.isArray(currentTab?.params) ? currentTab.params : [],
    effectiveRequestAuth,
    staticVarResolver,
    oauth2Tokens
  );
  const queryRowWarnings: Record<string, string> = { ...queryParamsAnalysis.warningsById };
  for (const p of Array.isArray(currentTab?.params) ? currentTab.params : []) {
    if (!p || p.enabled === false || queryRowWarnings[p.id]) continue;
    const leakMsg = scanKeyValueForSecretLeak(p.key, p.value);
    if (leakMsg) queryRowWarnings[p.id] = leakMsg;
  }
  const derivedQueryReadonlyRows: ReadonlyKeyValueRow[] = [];
  for (const queryPrev of queryParamsAnalysis.authPreviews) {
    derivedQueryReadonlyRows.push({
      id: `${queryPrev.id}:${currentTab?.id || 'no-tab'}:${queryPrev.key}`,
      key: queryPrev.key,
      value: queryPrev.value,
      valueType: queryPrev.valueType,
      badgeText: resolvedRequestAuth.isInherited
        ? t('request.editor.authInheritedBadge')
        : t('request.editor.fromAuthBadge'),
      actionLabel: resolvedRequestAuth.isInherited
        ? t('request.editor.openParentAuth', {
            parent: resolvedRequestAuth.source.kind === 'folder'
              ? t('request.editor.parentFolder')
              : t('request.editor.parentCollection'),
          })
        : t('request.editor.editInAuth'),
      actionTitle: resolvedRequestAuth.isInherited
        ? t('request.editor.openParentAuthQueryTitle')
        : t('request.editor.openAuthQueryTitle'),
      onActionClick: openAuthOrParentSource,
    });
  }
  if (headersAnalysis.bodyContentTypePreview) {
    const bodyPreview = headersAnalysis.bodyContentTypePreview;
    const overriddenByLabel =
      bodyPreview.overriddenBy === 'auth'
        ? t('request.editor.overriddenByAuthHeader')
        : t('request.editor.overriddenByManualContentType');
    derivedReadonlyRows.push({
      id: `${bodyPreview.id}:${currentTab?.id || 'no-tab'}:${currentTab?.bodyType || 'none'}:${bodyPreview.value}`,
      key: bodyPreview.key,
      value: bodyPreview.value,
      valueType: 'text',
      badgeText: bodyPreview.isOverridden
        ? t('request.editor.fromBodyOverriddenBadge')
        : t('request.editor.fromBodyBadge'),
      actionLabel: t('request.editor.editInBody'),
      actionTitle: t('request.editor.openBodyTitle'),
      onActionClick: () => handleTabClick('body'),
      isOverridden: bodyPreview.isOverridden,
      overriddenTitle: bodyPreview.isOverridden
        ? t('request.editor.overriddenByTitle', { source: overriddenByLabel })
        : undefined,
    });
  }

  const copyTextWithFallback = async (text: string): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // fallback below
      }
    }
    if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try {
        return document.execCommand('copy');
      } catch {
        return false;
      } finally {
        document.body.removeChild(ta);
      }
    }
    return false;
  };

  const handleCopyCurl = async () => {
    if (copiedCurlTimerRef.current) {
      clearTimeout(copiedCurlTimerRef.current);
      copiedCurlTimerRef.current = null;
    }
    setCopyCurlError(null);
    setCopiedCurl(false);
    try {
      const curlCmd = await generateCurlCommandAsync(currentTab, envVarsMap, effectiveRequestAuth, oauth2Tokens, {
        redactSecrets: redactCopySecrets,
      });
      const copied = await copyTextWithFallback(curlCmd);

      if (copied) {
        setCopiedCurl(true);
        copiedCurlTimerRef.current = setTimeout(() => {
          setCopiedCurl(false);
          copiedCurlTimerRef.current = null;
        }, 2000);
      } else {
        setCopyCurlError(t('request.editor.clipboardUnavailable'));
        copiedCurlTimerRef.current = setTimeout(() => {
          setCopyCurlError(null);
          copiedCurlTimerRef.current = null;
        }, 2400);
      }
    } catch (e) {
      console.error('Failed to generate cURL command', e);
      setCopyCurlError(t('request.editor.copyCurlFailed'));
      copiedCurlTimerRef.current = setTimeout(() => {
        setCopyCurlError(null);
        copiedCurlTimerRef.current = null;
      }, 2400);
    }
  };

  const handleCopyHttp = async () => {
    if (copiedHttpTimerRef.current) {
      clearTimeout(copiedHttpTimerRef.current);
      copiedHttpTimerRef.current = null;
    }
    setCopyHttpError(null);
    setCopiedHttp(false);
    try {
      const httpSnippet = exportRequestAsHttp(currentTab, {
        includeSeparator: false,
        inheritedAuth: effectiveRequestAuth,
        redactSecrets: redactCopySecrets,
      });
      const copied = await copyTextWithFallback(httpSnippet);

      if (copied) {
        setCopiedHttp(true);
        copiedHttpTimerRef.current = setTimeout(() => {
          setCopiedHttp(false);
          copiedHttpTimerRef.current = null;
        }, 2000);
      } else {
        setCopyHttpError(t('request.editor.clipboardUnavailable'));
        copiedHttpTimerRef.current = setTimeout(() => {
          setCopyHttpError(null);
          copiedHttpTimerRef.current = null;
        }, 2400);
      }
    } catch (e) {
      console.error('Failed to generate .http snippet', e);
      setCopyHttpError(t('request.editor.copyHttpFailed'));
      copiedHttpTimerRef.current = setTimeout(() => {
        setCopyHttpError(null);
        copiedHttpTimerRef.current = null;
      }, 2400);
    }
  };

  const handleOpenRunnerTab = useCallback(
    (mode: 'functional' | 'performance') => {
      if (!currentTab) return;
      const config = buildSingleRequestPerformanceLaunchConfig(
        withEffectiveAuth(currentTab, effectiveRequestAuth),
        savedRequestInfo?.collection.id,
        runtimeAdapter?.platformId,
        mode
      );
      openPerformanceTestTab(config);
    },
    [currentTab, effectiveRequestAuth, savedRequestInfo, runtimeAdapter?.platformId, openPerformanceTestTab]
  );

  const handleBeautifyJson = () => {
    if (!currentTab?.bodyContent?.trim()) return;
    const res = beautifyJson(currentTab.bodyContent);
    if (res.error) {
      setJsonFormatError(res.error);
    } else {
      setBodyContent(res.formatted, true);
      setJsonFormatError(null);
    }
  };

  const handleBeautifyXml = () => {
    if (!currentTab?.bodyContent?.trim()) return;
    const res = beautifyXml(currentTab.bodyContent);
    if (res.error) {
      setXmlFormatError(res.error);
    } else {
      setBodyContent(res.formatted, true);
      setXmlFormatError(null);
    }
  };

  const handleBeautifyGraphQLQuery = () => {
    const query = currentTab.graphqlQuery ?? currentTab.bodyContent ?? '';
    if (!query.trim()) return;
    const res = beautifyGraphQL(query);
    if (res.error) {
      setGraphqlQueryError(res.error);
    } else {
      setGraphqlQuery(res.formatted, true);
      setBodyContent(res.formatted, true);
      setGraphqlQueryError(null);
    }
  };

  const handleBeautifyGraphQLVariables = () => {
    const vars = currentTab.graphqlVariables || '';
    if (!vars.trim()) return;
    const res = beautifyJson(vars);
    if (res.error) {
      setGraphqlVariablesError(res.error);
    } else {
      setGraphqlVariables(res.formatted, true);
      setGraphqlVariablesError(null);
    }
  };

  const handleInsertPreScriptSnippet = (snippet: string) => {
    const currentScript = currentTab.preRequestScript || '';
    const updated = currentScript ? `${currentScript.trimEnd()}\n\n${snippet}` : snippet;
    setPreRequestScript(updated);
  };

  const handleInsertPostScriptSnippet = (snippet: string) => {
    const currentScript = currentTab.postResponseScript || '';
    const updated = currentScript ? `${currentScript.trimEnd()}\n\n${snippet}` : snippet;
    setPostResponseScript(updated);
  };

  if (!currentTab) {
    return null;
  }

  const methods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
  const activeMethodColor = METHOD_COLORS[currentTab.method]?.text || 'text-zinc-200';

  return (
    <>
      <div className={`flex flex-col flex-1 min-h-full border-b border-line bg-surface max-md:h-full max-md:min-h-0 max-md:border-b-0 md:px-3.5 md:pt-2 ${isConfigCollapsed ? 'md:pb-0' : 'md:pb-1.5'}`}>
        {/* Pinned Request Top Bar (fixed above mobile scroll container so scroll starts strictly below URL + Resolved bar) */}
        <div className="min-w-0 shrink-0 max-md:border-b max-md:border-line max-md:bg-surface max-md:px-3.5 max-md:pt-2 max-md:pb-1.5">
          {/* Request Name and Actions Bar */}
        {currentTab.deletedFromCollection && !savedRequestInfo && (
          <div role="status" className="mb-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            {t('request.editor.deletedSyncNotice')}
          </div>
        )}
        <div className="mb-1.5 flex items-center justify-between gap-2 min-h-[28px] shrink-0">
          {isNarrowScreen && isEditingNameOnMobile ? (
            /* Mobile Full-Width Request Name Edit Mode */
            <div className="flex items-center gap-1.5 flex-1 w-full animate-in fade-in duration-100">
              <button
                type="button"
                onClick={() => setIsEditingNameOnMobile(false)}
                className="flex items-center justify-center h-7 w-7 rounded-md border border-line bg-card text-tx-muted hover:text-tx-primary hover:bg-hover transition shrink-0"
                title={t('request.editor.backToActionsTitle')}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="relative flex items-center flex-1 min-w-0">
                <input
                  ref={mobileInputRef}
                  type="text"
                  value={currentTab.name}
                  onChange={(e) => updateActiveRequest({ name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setIsEditingNameOnMobile(false);
                    }
                  }}
                  placeholder={t('request.editor.namePlaceholder')}
                  className="bg-card border border-line rounded px-2.5 py-1 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none transition w-full pr-6"
                />
                {isDirty && (
                  <span
                    className="absolute right-2 h-2 w-2 rounded-full bg-amber-400 shrink-0 shadow-sm shadow-amber-400/50"
                    title={t('request.editor.unsavedChangesTitle')}
                  />
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsEditingNameOnMobile(false)}
                className="flex items-center justify-center h-7 w-7 rounded-md bg-sky-600 hover:bg-sky-500 text-white transition shrink-0 shadow-sm"
                title={t('request.editor.doneTitle')}
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-1.5 flex-1">
                {/* Mobile Toggle Button (screen < 450px) */}
                {isNarrowScreen ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      setIsEditingNameOnMobile(true);
                    }}
                    className="flex items-center justify-center h-6 w-6 rounded-md border border-line bg-card text-tx-muted hover:text-sky-500 hover:border-line-strong transition shrink-0"
                    title={t('request.editor.editNameTitle')}
                  >
                    <ChevronRight className="h-3.5 w-3.5 text-sky-500" />
                  </button>
                ) : (
                  /* Desktop Request Name Input (screen >= 450px) */
                  <div className="relative flex items-center flex-1 max-w-sm">
                    <input
                      type="text"
                      value={currentTab.name}
                      onChange={(e) => updateActiveRequest({ name: e.target.value })}
                      placeholder={t('request.editor.namePlaceholder')}
                      className="bg-transparent font-medium text-xs text-tx-secondary hover:text-tx-primary focus:text-tx-primary focus:outline-none focus:border-b focus:border-sky-500 transition px-1 py-0.5 rounded w-full pr-5"
                    />
                    {isDirty && (
                      <span
                        className="absolute right-1 h-2 w-2 rounded-full bg-amber-400 shrink-0 shadow-sm shadow-amber-400/50"
                        title={t('request.editor.unsavedChangesTitle')}
                      />
                    )}
                  </div>
                )}

                {/* Collection Folder Badge */}
                {savedRequestInfo && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-card border border-line text-tx-muted min-w-0 shrink truncate ${
                      isNarrowScreen ? 'max-w-[90px]' : 'max-w-[160px]'
                    }`}
                    title={t('request.editor.savedInCollectionTitle', { name: savedRequestInfo.collection.name })}
                  >
                    <Folder className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />
                    <span className="truncate">{savedRequestInfo.collection.name}</span>
                  </span>
                )}

                {/* Save & Save As Split Dropdown */}
                <div ref={saveMenuRef} className="relative flex items-center rounded-md border border-line bg-card shadow-sm shrink-0">
                  {isReadOnly ? (
                    <div
                      className="flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium text-tx-muted bg-element cursor-not-allowed select-none"
                      title={
                        isScopeReadOnly
                          ? t('request.editor.readOnlyProjectTitle')
                          : t('request.editor.readOnlyCollectionTitle')
                      }
                    >
                      <Lock className="h-3 w-3 text-tx-muted" />
                      <span>{t('request.editor.readOnlyBadge')}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSave}
                      className={`flex items-center gap-1 px-2 py-0.5 text-xs font-medium transition ${
                        isDirty
                          ? 'text-amber-600 dark:text-amber-300 hover:bg-amber-500/10'
                          : 'text-tx-secondary hover:bg-hover hover:text-tx-primary'
                      }`}
                      title={t('request.editor.saveTitle', { shortcut: shortcutLabels.save })}
                    >
                      {justSaved ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{t('request.editor.savedBadge')}</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className={`h-3 w-3 ${isDirty ? 'text-amber-600 dark:text-amber-400' : 'text-tx-muted'}`} />
                          <span>{t('request.editor.saveButton')}</span>
                          {isDirty && (
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400 animate-pulse" />
                          )}
                        </>
                      )}
                    </button>
                  )}

                  {canWriteScope && (
                    <button
                      type="button"
                      onClick={() => setIsSaveMenuOpen((prev) => !prev)}
                      className="border-l border-line px-1 py-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition flex items-center justify-center"
                      title={t('request.editor.saveOptionsTitle')}
                    >
                      <ChevronDown className={`h-3 w-3 transition-transform ${isSaveMenuOpen ? 'rotate-180' : ''}`} />
                    </button>
                  )}

                  {/* Save As Dropdown Menu */}
                  {isSaveMenuOpen && canWriteScope && (
                    <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1 z-30 min-w-[130px] rounded-lg border border-line bg-surface/95 py-1 text-xs shadow-xl backdrop-blur-md animate-in fade-in duration-100">
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsSaveMenuOpen(false);
                            handleSave();
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        >
                          <Bookmark className="h-3.5 w-3.5 text-tx-muted" />
                          <span>{t('request.editor.saveButton')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setIsSaveMenuOpen(false);
                          setIsSaveAsMode(true);
                          setIsSaveModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                      >
                        <Plus className="h-3.5 w-3.5 text-tx-muted" />
                        <span>{t('request.editor.saveAsButton')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Undo / Redo, cURL and Keyboard Shortcut */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Compact Undo Button */}
                <button
                  type="button"
                  onClick={undoActiveRequest}
                  disabled={!canUndoActiveRequest}
                  className="flex items-center gap-1 rounded-md border border-line bg-card px-1.5 sm:px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-30 disabled:cursor-not-allowed transition"
                  title={t('request.editor.undoTitle', { shortcut: shortcutLabels.undo })}
                >
                  <Undo2 className="h-3 w-3 text-tx-muted" />
                  <span className="hidden sm:inline">{t('request.editor.undoButton')}</span>
                </button>

                {canRedoActiveRequest && (
                  <button
                    type="button"
                    onClick={redoActiveRequest}
                    className="flex items-center gap-1 rounded-md border border-line bg-card px-1.5 sm:px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition animate-in fade-in duration-100"
                    title={t('request.editor.redoTitle', { shortcut: shortcutLabels.redo })}
                  >
                    <Redo2 className="h-3 w-3 text-tx-muted" />
                    <span className="hidden sm:inline">{t('request.editor.redoButton')}</span>
                  </button>
                )}

                <div className="hidden sm:flex sm:items-center sm:gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenRunnerTab('functional')}
                    disabled={!currentTab?.url?.trim()}
                    className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                    title={t('request.editor.runTitle')}
                  >
                    <PlayCircle className="h-3 w-3 text-emerald-500" />
                    <span>{t('request.editor.runButton')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenRunnerTab('performance')}
                    disabled={!currentTab?.url?.trim()}
                    className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-amber-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                    title={t('request.editor.loadTestTitle')}
                  >
                    <Flame className="h-3 w-3 text-amber-500" />
                    <span>{t('request.editor.loadTestButton')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyCurl();
                    }}
                    className="flex items-center gap-1.5 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                    title={copyCurlError || t('request.editor.copyCurlTitle')}
                  >
                    {copiedCurl ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                        <span className="text-emerald-600 dark:text-emerald-400">{t('request.editor.copiedBadge')}</span>
                      </>
                    ) : copyCurlError ? (
                      <>
                        <AlertCircle className="h-3 w-3 text-rose-500 dark:text-rose-400" />
                        <span className="text-rose-600 dark:text-rose-400">{copyCurlError}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                        <span>{t('request.editor.curlLabel')}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyHttp();
                    }}
                    className="flex items-center gap-1.5 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                    title={copyHttpError || t('request.editor.copyHttpTitle')}
                  >
                    {copiedHttp ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                        <span className="text-emerald-600 dark:text-emerald-400">{t('request.editor.copiedBadge')}</span>
                      </>
                    ) : copyHttpError ? (
                      <>
                        <AlertCircle className="h-3 w-3 text-rose-500 dark:text-rose-400" />
                        <span className="text-rose-600 dark:text-rose-400">{copyHttpError}</span>
                      </>
                    ) : (
                      <>
                        <Code2 className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                        <span>{t('request.editor.httpLabel')}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setRedactCopySecrets((v) => !v)}
                    aria-pressed={redactCopySecrets}
                    className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition ${
                      redactCopySecrets
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : 'border-line bg-card text-tx-muted hover:bg-hover hover:text-tx-primary'
                    }`}
                    title={
                      redactCopySecrets
                        ? t('request.editor.redactOnTitle')
                        : t('request.editor.redactOffTitle')
                    }
                  >
                    <Shield className="h-3 w-3" />
                    <span>{t('request.editor.redactButton')}</span>
                  </button>
                </div>

                {/* Mobile Actions Overflow Menu (< sm) */}
                <div ref={actionsMenuRef} className="relative sm:hidden">
                  <button
                    type="button"
                    onClick={() => setIsActionsMenuOpen((prev) => !prev)}
                    aria-expanded={isActionsMenuOpen}
                    aria-haspopup="menu"
                    aria-label={t('request.editor.moreActionsAria')}
                    className={`relative flex items-center justify-center h-6 w-7 rounded-md border transition ${
                      isActionsMenuOpen
                        ? 'border-sky-500/50 bg-hover text-tx-primary'
                        : redactCopySecrets
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                          : 'border-line bg-card text-tx-secondary hover:bg-hover hover:text-tx-primary'
                    }`}
                    title={t('request.editor.moreActionsTitle')}
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                    {redactCopySecrets && (
                      <span
                        className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  {isActionsMenuOpen && (
                    <div
                      role="menu"
                      aria-label={t('request.editor.actionsMenuAria')}
                      className="absolute right-0 top-full mt-1 z-30 min-w-[190px] rounded-lg border border-line bg-surface/95 py-1 text-xs shadow-xl backdrop-blur-md animate-in fade-in duration-100"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          handleOpenRunnerTab('functional');
                        }}
                        disabled={!currentTab?.url?.trim()}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      >
                        <PlayCircle className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span>{t('request.editor.runButton')}</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          handleOpenRunnerTab('performance');
                        }}
                        disabled={!currentTab?.url?.trim()}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-amber-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                      >
                        <Flame className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span>{t('request.editor.loadTestButton')}</span>
                      </button>

                      <div className="my-1 border-t border-line" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          void handleCopyCurl();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                      >
                        {copiedCurl ? (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">{t('request.editor.copiedCurlMobile')}</span>
                          </>
                        ) : copyCurlError ? (
                          <>
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                            <span className="text-rose-600 dark:text-rose-400">{copyCurlError}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                            <span>{t('request.editor.copyCurlMobile')}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          void handleCopyHttp();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                      >
                        {copiedHttp ? (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">{t('request.editor.copiedHttpMobile')}</span>
                          </>
                        ) : copyHttpError ? (
                          <>
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                            <span className="text-rose-600 dark:text-rose-400">{copyHttpError}</span>
                          </>
                        ) : (
                          <>
                            <Code2 className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                            <span>{t('request.editor.copyHttpMobile')}</span>
                          </>
                        )}
                      </button>

                      <div className="my-1 border-t border-line" />

                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={redactCopySecrets}
                        onClick={() => setRedactCopySecrets((v) => !v)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                      >
                        <span className="flex items-center gap-2">
                          <Shield
                            className={`h-3.5 w-3.5 shrink-0 ${
                              redactCopySecrets ? 'text-amber-500 dark:text-amber-400' : 'text-tx-muted'
                            }`}
                          />
                          <span>{t('request.editor.redactSecretsLabel')}</span>
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            redactCopySecrets
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'bg-element text-tx-muted'
                          }`}
                        >
                          {redactCopySecrets ? t('request.editor.toggleOn') : t('request.editor.toggleOff')}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-tx-muted font-mono hidden lg:block">
                  {tRich(
                    'request.editor.sendShortcutHint',
                    { shortcut: shortcutLabels.send },
                    {
                      kbd: (chunks) => (
                        <kbd className="rounded border border-line bg-card px-1 py-0.5 text-tx-secondary">
                          {chunks}
                        </kbd>
                      ),
                    }
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Method Selector */}
          <div className="relative shrink-0" ref={methodMenuRef}>
            <button
              type="button"
              onClick={() => setIsMethodMenuOpen((prev) => !prev)}
              className={`flex h-8 items-center gap-1.5 rounded-md border border-line bg-card px-2.5 font-mono text-xs font-bold ${activeMethodColor} hover:border-line-strong hover:bg-hover focus:outline-none focus:ring-1 focus:ring-sky-500 transition cursor-pointer select-none`}
              aria-expanded={isMethodMenuOpen}
              aria-haspopup="listbox"
              aria-label={t('request.editor.selectMethodAria')}
            >
              <span>{currentTab.method}</span>
              <ChevronDown
                className={`h-3 w-3 opacity-60 transition-transform duration-150 ${
                  isMethodMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isMethodMenuOpen && (
              <div
                role="listbox"
                aria-label={t('request.editor.httpMethodsAria')}
                className="absolute left-0 top-full mt-1.5 w-32 rounded-xl border border-line bg-card/95 backdrop-blur-md p-1 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-100"
              >
                {methods.map((m) => {
                  const isSelected = m === currentTab.method;
                  const color = METHOD_COLORS[m]?.text || 'text-tx-primary';
                  return (
                    <button
                      key={m}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        updateActiveRequest({ method: m });
                        setIsMethodMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-xs font-bold transition text-left cursor-pointer ${color} ${
                        isSelected ? 'bg-element shadow-xs' : 'hover:bg-hover'
                      }`}
                    >
                      <span>{m}</span>
                      {isSelected && <Check className="h-3 w-3 text-tx-secondary shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* URL Input */}
          <div className="relative min-w-0 flex-1">
            <VariableInput
              value={currentTab.url}
              onChange={(url) => updateActiveRequest({ url })}
              onPaste={(e) => {
                if (e.defaultPrevented) return;
                const pastedText = e.clipboardData?.getData('text/plain') || '';
                const parsedCurl = tryParseCurlCommand(pastedText);
                if (!parsedCurl) return;

                e.preventDefault();
                e.stopPropagation();
                const targetSection = resolveInitialCurlSection(parsedCurl);
                createTab(parsedCurl);
                const newTabId = activeStore.getState().activeTabId;
                if (newTabId) {
                  queueInitialRequestEditorSection(newTabId, targetSection);
                  setSectionsByRequestId((sections) =>
                    setRequestEditorSection(sections, newTabId, targetSection)
                  );
                }
                setIsConfigCollapsed(false);
                try {
                  localStorage.setItem('airrest:request_config_collapsed', 'false');
                } catch {
                  // ignore
                }
                window.dispatchEvent(
                  new CustomEvent('airrest:curl-pasted', {
                    detail: {
                      tabId: newTabId,
                      section: targetSection,
                      method: parsedCurl.method || 'GET',
                      url: parsedCurl.url || '',
                    },
                  })
                );
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendRequest();
                }
              }}
              placeholder={t('request.editor.urlPlaceholder')}
              size="lg"
            />
          </div>

          {/* Send Button */}
          <button
            onClick={() => isLoading ? cancelActiveRequest() : sendRequest()}
            disabled={!isLoading && !currentTab.url.trim()}
            className="flex h-8 items-center gap-1.5 rounded-md bg-gradient-to-r from-sky-500 to-blue-600 px-4 font-semibold text-xs text-white shadow-lg shadow-sky-500/20 hover:from-sky-400 hover:to-blue-500 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition shrink-0"
          >
            {isLoading ? (
              <>
                <XCircle className="h-3.5 w-3.5" />
                <span>{t('common.actions.cancel')}</span>
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                <span>{t('request.editor.sendButton')}</span>
              </>
            )}
          </button>
        </div>

        {/* Resolved URL Preview Banner */}
        {currentTab.url.includes('{{') && (
          <div className="mt-1 flex items-center gap-1.5 rounded-md bg-card/60 border border-line px-2 py-0.5 text-[10.5px] font-mono text-tx-muted leading-tight shrink-0">
            <span className="text-tx-faint font-semibold shrink-0 text-[9px] uppercase tracking-wider">{t('request.editor.resolvedLabel')}</span>
            <span className="text-tx-muted shrink-0 text-[10px]">→</span>
            <span className="text-amber-700 dark:text-amber-400 font-medium truncate select-all">
              {interpolateVariables(currentTab.url, envVarsMap)}
            </span>
          </div>
        )}
        </div>

        {/* Scrollable Region Below URL Bar on Mobile (Request Config + Mobile Response) */}
        <div className="flex min-w-0 flex-1 flex-col min-h-0 max-md:overflow-y-auto">
        {/* Scrollable Request Configuration (Subtabs & Panels) */}
        <div className={`flex min-w-0 flex-col max-md:shrink-0 max-md:border-b max-md:border-line max-md:bg-surface max-md:px-3.5 md:flex-1 md:min-h-0 ${isConfigCollapsed ? 'max-md:pb-0' : 'max-md:pb-1.5'}`}>
        {/* Configuration Subtabs */}
        <div className={`mt-1.5 flex items-center justify-between ${isConfigCollapsed ? '' : 'border-b'} border-line gap-2 text-xs font-medium text-tx-muted shrink-0`}>
          <div className="flex items-center gap-4 overflow-x-auto min-w-0">
            <button
              type="button"
              onClick={() => handleTabClick('description')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'description' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{t('request.editor.tabs.overview')}</span>
              {currentTab?.description && currentTab.description.trim() && (
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400"></span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('params')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'params' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>{t('request.editor.tabs.params')}</span>
              {(queryParamsAnalysis.effectiveCount +
                (Array.isArray(currentTab?.pathVariables) ? currentTab.pathVariables : []).filter((p) => p && p.enabled && p.key?.trim()).length) > 0 && (
                  <span className="rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 px-1.5 text-[10px]">
                    {queryParamsAnalysis.effectiveCount +
                      (Array.isArray(currentTab?.pathVariables) ? currentTab.pathVariables : []).filter((p) => p && p.enabled && p.key?.trim()).length}
                  </span>
                )}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('headers')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'headers' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{t('request.editor.tabs.headers')}</span>
              {headersAnalysis.effectiveCount > 0 && (
                <span className="rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 px-1.5 text-[10px]">
                  {headersAnalysis.effectiveCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('auth')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'auth' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{t('request.editor.tabs.auth')}</span>
              {authHealthReport.hasAttention && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0"
                  title={authHealthReport.issues.map((i) => i.title).join('; ')}
                />
              )}
              {(currentTab?.auth?.type || 'none') === 'inherit' ? (
                <span className={`rounded-full px-1.5 text-[10px] border ${
                  effectiveRequestAuth.type !== 'none'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                    : 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20'
                }`}>
                  {effectiveRequestAuth.type !== 'none'
                    ? t('request.editor.tabs.authInheritWithType', { authType: effectiveRequestAuth.type })
                    : t('request.editor.tabs.authInherit')}
                </span>
              ) : (currentTab?.auth?.type || 'none') !== 'none' ? (
                <span className="rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-1.5 text-[10px]">
                  {currentTab?.auth?.type}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('body')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'body' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <AlignLeft className="h-3.5 w-3.5" />
              <span>{t('request.editor.tabs.body')}</span>
              {currentTab.bodyType !== 'none' && (
                <span className="rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-1.5 text-[10px]">
                  {currentTab.bodyType === 'raw' && currentTab.rawType
                    ? t('request.editor.tabs.bodyRawWithType', { rawType: currentTab.rawType })
                    : currentTab.bodyType}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('prerequest')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'prerequest' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <PlayCircle className="h-3.5 w-3.5 text-violet-500 dark:text-violet-400" />
              <span>{t('request.editor.tabs.preRequest')}</span>
              {currentTab.preRequestScript && currentTab.preRequestScript.trim() && (
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400"></span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('tests')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'tests' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <FlaskConical className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
              <span>{t('request.editor.tabs.tests')}</span>
              {currentTab.postResponseScript && currentTab.postResponseScript.trim() && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabClick('settings')}
              className={`flex items-center gap-1.5 pb-1.5 transition border-b-2 shrink-0 ${activeTab === 'settings' && !isConfigCollapsed
                  ? 'border-sky-500 text-tx-primary font-semibold'
                  : 'border-transparent hover:text-tx-secondary'
                }`}
            >
              <Settings className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
              <span>{t('request.editor.tabs.settings')}</span>
              {(typeof currentTab.settings?.followRedirects === 'boolean' ||
                currentTab.settings?.timeoutMs !== undefined ||
                (supportsIgnoreSslErrors && localIgnoreSsl)) && (
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400"></span>
              )}
            </button>
          </div>

          {/* Right controls: Cookies + Collapse / Expand */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsCookieModalOpen(true)}
              className="flex items-center gap-1 pb-1.5 px-2 text-xs text-tx-muted hover:text-tx-primary transition shrink-0 select-none cursor-pointer"
              title={t('request.editor.cookiesTitle')}
            >
              <Cookie className="h-3.5 w-3.5 text-amber-500" />
              <span className="text-[11px] font-medium">{t('request.editor.cookiesButton')}</span>
              {(localCookies?.length || 0) > 0 && (
                <span className="rounded-full bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  {localCookies.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleCollapse}
              className="flex items-center gap-1.5 pb-1.5 px-2 text-xs text-tx-muted hover:text-tx-primary transition shrink-0 select-none group focus:outline-none"
              title={isConfigCollapsed ? t('request.editor.expandConfigTitle') : t('request.editor.collapseConfigTitle')}
            >
              <span className="text-[11px] font-medium text-tx-muted group-hover:text-tx-primary">
                {isConfigCollapsed ? t('request.editor.expandLabel') : t('request.editor.collapseLabel')}
              </span>
              {isConfigCollapsed ? (
                <ChevronDown className="h-3.5 w-3.5 text-tx-muted group-hover:text-tx-primary" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-tx-muted group-hover:text-tx-primary" />
              )}
            </button>
          </div>
        </div>

        {/* Subtab Panels */}
        {!isConfigCollapsed && (
          <div className="mt-2.5 flex-1 min-h-0 flex flex-col">
            {activeTab === 'description' && (() => {
              const savedInfo = findSavedRequestInCollections(collections, currentTab.id);
              const liveState = activeStore.getState();
              const isOffline = liveState.workspaceMode !== 'cloud';
              const scopeType = isOffline ? 'offline' : (liveState.cloudConfig.activeScope?.type || 'workspace');
              const breadcrumbs = savedInfo
                ? findItemBreadcrumbPath(collections, currentTab.id, { collectionId: savedInfo.collection.id })
                : [];
              const canEditDescription = savedInfo
                ? canModifyCollection(
                    savedInfo.collection.minRole,
                    liveState.cloudConfig.activeScope,
                    liveState.workspaceMode,
                    liveState.cloudConfig.user?.role,
                  )
                : true;

              return (
                <div className="space-y-3 pb-2">
                  {breadcrumbs.length > 0 ? (
                    <nav aria-label={t('request.editor.breadcrumbAria')} className="flex flex-wrap items-center gap-1 text-[11px] text-tx-muted">
                      {breadcrumbs.map((seg, idx) => (
                        <React.Fragment key={`${seg.kind}-${seg.id}`}>
                          {idx > 0 && <ChevronRight className="h-3 w-3 text-tx-faint" />}
                          <button
                            type="button"
                            onClick={() => {
                              if (seg.kind === 'collection') openCollectionTab(seg.collectionId);
                              else openFolderTab(seg.collectionId, seg.id);
                            }}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                          >
                            {seg.kind === 'collection' ? (
                              <Layers className="h-3 w-3 text-amber-500/80" />
                            ) : (
                              <Folder className="h-3 w-3 text-sky-500/80" />
                            )}
                            <span className="max-w-[180px] truncate">{seg.name}</span>
                          </button>
                        </React.Fragment>
                      ))}
                      <ChevronRight className="h-3 w-3 text-tx-faint" />
                      <span className="font-medium text-tx-secondary truncate max-w-[200px]">
                        {currentTab.name || t('sidebar.defaults.untitledRequest')}
                      </span>
                    </nav>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-tx-muted">
                      <span className="rounded-full border border-line bg-element px-2 py-0.5 text-[10px]">
                        {t('request.editor.unsavedRequestBadge')}
                      </span>
                      <span>{t('request.editor.unsavedOverviewHint')}</span>
                    </div>
                  )}

                  <OverviewMetadataCard
                    compact
                    entityType="request"
                    isOffline={isOffline}
                    scopeType={scopeType}
                    isUnsaved={!savedInfo}
                    createdAt={savedInfo?.savedItem.createdAt ?? savedInfo?.savedRequest.createdAt}
                    updatedAt={savedInfo?.savedItem.updatedAt ?? savedInfo?.savedRequest.updatedAt}
                    version={savedInfo?.savedItem.version}
                    minRole={savedInfo?.collection.minRole}
                    actorMeta={savedInfo?.savedItem ?? savedInfo?.savedRequest}
                  />

                  <MarkdownDescriptionPanel
                    scopeKey={`request:${currentTab.id}`}
                    value={currentTab.description || ''}
                    canEdit={canEditDescription}
                    saveMode="live"
                    compact
                    onChange={(nextValue) => setRequestDescription(nextValue)}
                    emptyPlaceholder={t('request.editor.descriptionPlaceholder')}
                  />
                </div>
              );
            })()}

            {activeTab === 'params' && (
              <RequestParamsPanel
                currentTab={currentTab}
                isParamsBulkEdit={isParamsBulkEdit}
                paramsBulkText={paramsBulkText}
                setParamsBulkText={setParamsBulkText}
                onToggleParamsBulkEdit={handleToggleParamsBulkEdit}
                updateParam={updateParam}
                addParam={addParam}
                removeParam={removeParam}
                updatePathVariable={updatePathVariable}
                derivedQueryReadonlyRows={derivedQueryReadonlyRows}
                queryRowWarnings={queryRowWarnings}
              />
            )}

            {activeTab === 'headers' && (
              <RequestHeadersPanel
                currentTab={currentTab}
                isHeadersBulkEdit={isHeadersBulkEdit}
                headersBulkText={headersBulkText}
                setHeadersBulkText={setHeadersBulkText}
                onToggleHeadersBulkEdit={handleToggleHeadersBulkEdit}
                updateHeader={updateHeader}
                addHeader={addHeader}
                removeHeader={removeHeader}
                derivedReadonlyRows={derivedReadonlyRows}
                headerRowWarnings={headerRowWarnings}
              />
            )}

            {activeTab === 'auth' && (
              <AuthConfigFields
                auth={currentTab?.auth || { type: 'none' }}
                allowedTypes={[
                  'inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1',
                  'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm',
                ]}
                disabledTypes={!savedRequestInfo ? ['inherit'] : []}
                disabledTypeReason={t('request.editor.inheritDisabledReason')}
                onChange={(updates) => updateAuth(updates)}
                maskResetKey={currentTab?.id || 'no-tab'}
                entityKind="request"
                resolvedInherit={resolvedRequestAuth}
                effectiveVariables={envVarsMap}
                requestHeaders={Array.isArray(currentTab?.headers) ? currentTab.headers : []}
                requestParams={Array.isArray(currentTab?.params) ? currentTab.params : []}
                oauth2Tokens={oauth2Tokens}
                isTeamScope={isTeamScope}
                detachedNotice={
                  !savedRequestInfo && currentTab?.auth?.type === 'inherit'
                    ? t('request.editor.inheritDetachedNotice')
                    : undefined
                }
                onOpenInheritSource={
                  resolvedRequestAuth.source.kind === 'folder' &&
                  resolvedRequestAuth.source.collectionId &&
                  resolvedRequestAuth.source.folderId
                    ? () =>
                        openFolderTab(
                          resolvedRequestAuth.source.collectionId!,
                          resolvedRequestAuth.source.folderId!,
                          'auth'
                        )
                    : resolvedRequestAuth.source.kind === 'collection' &&
                        resolvedRequestAuth.source.collectionId
                      ? () => openCollectionTab(resolvedRequestAuth.source.collectionId!, 'auth')
                      : undefined
                }
              />
            )}

            {activeTab === 'body' && (
              <RequestBodyPanel
                currentTab={currentTab}
                isUrlEncodedBulkEdit={isUrlEncodedBulkEdit}
                urlEncodedBulkText={urlEncodedBulkText}
                setUrlEncodedBulkText={setUrlEncodedBulkText}
                jsonFormatError={jsonFormatError}
                setJsonFormatError={setJsonFormatError}
                xmlFormatError={xmlFormatError}
                setXmlFormatError={setXmlFormatError}
                graphqlQueryError={graphqlQueryError}
                setGraphqlQueryError={setGraphqlQueryError}
                graphqlVariablesError={graphqlVariablesError}
                setGraphqlVariablesError={setGraphqlVariablesError}
                setBodyType={setBodyType}
                setRawType={setRawType}
                setBodyContent={setBodyContent}
                setGraphqlQuery={setGraphqlQuery}
                setGraphqlVariables={setGraphqlVariables}
                setBodyBinaryFile={setBodyBinaryFile}
                updateFormDataItem={updateFormDataItem}
                addFormDataItem={addFormDataItem}
                removeFormDataItem={removeFormDataItem}
                updateUrlEncodedItem={updateUrlEncodedItem}
                addUrlEncodedItem={addUrlEncodedItem}
                removeUrlEncodedItem={removeUrlEncodedItem}
                onToggleBulkEdit={handleToggleBulkEdit}
                onBeautifyJson={handleBeautifyJson}
                onBeautifyXml={handleBeautifyXml}
                onBeautifyGraphQLQuery={handleBeautifyGraphQLQuery}
                onBeautifyGraphQLVariables={handleBeautifyGraphQLVariables}
                onUndo={undoActiveRequest}
                onRedo={redoActiveRequest}
              />
            )}

            {activeTab === 'prerequest' && (
              <RequestPreRequestPanel
                preRequestScript={currentTab.preRequestScript || ''}
                setPreRequestScript={setPreRequestScript}
                onInsertSnippet={handleInsertPreScriptSnippet}
              />
            )}

            {activeTab === 'tests' && (
              <RequestTestsPanel
                postResponseScript={currentTab.postResponseScript || ''}
                setPostResponseScript={setPostResponseScript}
                onInsertSnippet={handleInsertPostScriptSnippet}
              />
            )}

            {activeTab === 'settings' && (
              <RequestSettingsPanel
                currentTab={currentTab}
                isReadOnly={isReadOnly}
                requestDefaults={requestDefaults}
                supportsManualRedirects={supportsManualRedirects}
                supportsIgnoreSslErrors={supportsIgnoreSslErrors}
                localIgnoreSsl={localIgnoreSsl}
                setLocalIgnoreSsl={setLocalIgnoreSsl}
                updateRequestSettings={updateRequestSettings}
              />
            )}
          </div>
        )}
        </div>
        {mobileScrollContent}
        </div>
      </div>

      <SaveToCollectionModal
        isOpen={isSaveModalOpen}
        onClose={() => {
          setIsSaveModalOpen(false);
          setIsSaveAsMode(false);
        }}
        request={currentTab}
        isSaveAs={isSaveAsMode}
        onSaveCommitted={(result) => {
          const sourceRequestId = result.sourceTabId;
          const savedRequestId = result.savedRequestId;
          if (!sourceRequestId || !savedRequestId) return;
          setSectionsByRequestId((sections) => (
            migrateRequestEditorSection(sections, sourceRequestId, savedRequestId)
          ));
        }}
      />
      <CookieManagerModal
        isOpen={isCookieModalOpen}
        initialUrl={staticVarResolver(currentTab.url || '')}
        onClose={() => setIsCookieModalOpen(false)}
      />
    </>
  );
};
