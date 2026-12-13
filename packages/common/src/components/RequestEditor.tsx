import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Send,
  Lock,
  AlertCircle,
  Code2,
  Sliders,
  AlignLeft,
  Sparkles,
  Plus,
  Trash2,
  Paperclip,
  PlayCircle,
  FlaskConical,
  Bookmark,
  Copy,
  Check,
  UploadCloud,
  FileText,
  FileUp,
  Layers,
  RefreshCw,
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
import { HttpMethod, BodyType, RawType, KeyValuePair } from '../types/api';
import { KeyValueEditor, ReadonlyKeyValueRow } from './KeyValueEditor';
import { METHOD_COLORS } from './MethodBadge';
import { SaveToCollectionModal } from './SaveToCollectionModal';
import { CookieManagerModal } from './CookieManagerModal';
import { useBackHandler } from '../lib/backNavigation';
import { generateCurlCommandAsync, tryParseCurlCommand } from '../lib/curl';
import { exportRequestAsHttp } from '../lib/httpFile';
import { VariableInput } from './VariableInput';
import { VariableTextarea } from './VariableTextarea';
import { interpolateVariables, MAX_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '../lib/fetcher';
import { getLocalIgnoreSslErrors, setLocalIgnoreSslErrors } from '../store/storeHelpers';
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
import { handleCodeEditorKeyDown } from '../lib/editorHelper';
import { canModifyCollection, hasScopePermission } from '../lib/jwt';
import { PayloadBuilder } from './payload';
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

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function serializeKeyValueBulkLines(items: KeyValuePair[]): string {
  return (items || [])
    .filter((item) => item.key || item.value)
    .map((item) => `${item.enabled === false ? '// ' : ''}${item.key}: ${item.value}`)
    .join('\n');
}

function parseKeyValueBulkLines(
  text: string,
  options: { allowEquals?: boolean; idPrefix: string; ensureOneRow?: boolean }
): KeyValuePair[] {
  const lines = text.split('\n');
  const items: KeyValuePair[] = [];
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    let enabled = true;
    if (line.startsWith('//')) {
      enabled = false;
      line = line.slice(2).trim();
      if (!line) continue;
    }
    let key = '';
    let value = '';
    const colonIdx = line.indexOf(':');
    const eqIdx = options.allowEquals ? line.indexOf('=') : -1;
    if (colonIdx >= 0 && (!options.allowEquals || eqIdx < 0 || colonIdx < eqIdx)) {
      key = line.substring(0, colonIdx).trim();
      value = line.substring(colonIdx + 1).trim();
    } else if (options.allowEquals && eqIdx >= 0) {
      key = line.substring(0, eqIdx).trim();
      value = line.substring(eqIdx + 1).trim();
    } else {
      key = line;
    }
    items.push({
      id: `${options.idPrefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      key,
      value,
      enabled,
    });
  }
  if (items.length === 0 && options.ensureOneRow) {
    items.push({ id: `${options.idPrefix}_${Date.now()}`, key: '', value: '', enabled: true });
  }
  return items;
}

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

  const currentTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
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
      badgeText: resolvedRequestAuth.isInherited ? 'Auth · Inherited' : 'From Auth',
      actionLabel: resolvedRequestAuth.isInherited
        ? `Open ${resolvedRequestAuth.source.kind === 'folder' ? 'Folder' : 'Collection'} Auth`
        : 'Edit in Auth',
      actionTitle: resolvedRequestAuth.isInherited
        ? 'Open parent Authorization tab to modify this inherited header'
        : 'Open Auth tab to modify this header',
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
      badgeText: resolvedRequestAuth.isInherited ? 'Auth · Inherited' : 'From Auth',
      actionLabel: resolvedRequestAuth.isInherited
        ? `Open ${resolvedRequestAuth.source.kind === 'folder' ? 'Folder' : 'Collection'} Auth`
        : 'Edit in Auth',
      actionTitle: resolvedRequestAuth.isInherited
        ? 'Open parent Authorization tab to modify this inherited Auth query parameter'
        : 'Open Auth tab to modify this Auth query parameter',
      onActionClick: openAuthOrParentSource,
    });
  }
  if (headersAnalysis.bodyContentTypePreview) {
    const bodyPreview = headersAnalysis.bodyContentTypePreview;
    const overriddenByLabel =
      bodyPreview.overriddenBy === 'auth' ? 'Auth header' : 'manual Content-Type header';
    derivedReadonlyRows.push({
      id: `${bodyPreview.id}:${currentTab?.id || 'no-tab'}:${currentTab?.bodyType || 'none'}:${bodyPreview.value}`,
      key: bodyPreview.key,
      value: bodyPreview.value,
      valueType: 'text',
      badgeText: bodyPreview.isOverridden ? 'From Body (Overridden)' : 'From Body',
      actionLabel: 'Edit in Body',
      actionTitle: 'Open Body tab to modify this Content-Type',
      onActionClick: () => handleTabClick('body'),
      isOverridden: bodyPreview.isOverridden,
      overriddenTitle: bodyPreview.isOverridden
        ? `Overridden by your active ${overriddenByLabel}`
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
        setCopyCurlError('Clipboard unavailable');
        copiedCurlTimerRef.current = setTimeout(() => {
          setCopyCurlError(null);
          copiedCurlTimerRef.current = null;
        }, 2400);
      }
    } catch (e) {
      console.error('Failed to generate cURL command', e);
      setCopyCurlError('Failed to copy cURL');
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
        setCopyHttpError('Clipboard unavailable');
        copiedHttpTimerRef.current = setTimeout(() => {
          setCopyHttpError(null);
          copiedHttpTimerRef.current = null;
        }, 2400);
      }
    } catch (e) {
      console.error('Failed to generate .http snippet', e);
      setCopyHttpError('Failed to copy .http');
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
            This request or its collection was deleted during sync. Your open copy is still here. Use Save to choose a collection and save it as a new request.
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
                title="Back to action buttons"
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
                  placeholder="Untitled Request Name"
                  className="bg-card border border-line rounded px-2.5 py-1 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none transition w-full pr-6"
                />
                {isDirty && (
                  <span
                    className="absolute right-2 h-2 w-2 rounded-full bg-amber-400 shrink-0 shadow-sm shadow-amber-400/50"
                    title="Unsaved changes"
                  />
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsEditingNameOnMobile(false)}
                className="flex items-center justify-center h-7 w-7 rounded-md bg-sky-600 hover:bg-sky-500 text-white transition shrink-0 shadow-sm"
                title="Done"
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
                    title="Edit request name"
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
                      placeholder="Untitled Request Name"
                      className="bg-transparent font-medium text-xs text-tx-secondary hover:text-tx-primary focus:text-tx-primary focus:outline-none focus:border-b focus:border-sky-500 transition px-1 py-0.5 rounded w-full pr-5"
                    />
                    {isDirty && (
                      <span
                        className="absolute right-1 h-2 w-2 rounded-full bg-amber-400 shrink-0 shadow-sm shadow-amber-400/50"
                        title="Unsaved changes"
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
                    title={`Saved in collection: ${savedRequestInfo.collection.name}`}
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
                          ? "This project is read-only for your role (reader). Modifications cannot be saved."
                          : "This request belongs to a read-only collection. Use 'Save As' to save a copy."
                      }
                    >
                      <Lock className="h-3 w-3 text-tx-muted" />
                      <span>Read-only</span>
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
                      title={`Save request (${shortcutLabels.save})`}
                    >
                      {justSaved ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Saved!</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className={`h-3 w-3 ${isDirty ? 'text-amber-600 dark:text-amber-400' : 'text-tx-muted'}`} />
                          <span>Save</span>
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
                      title="Save options"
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
                          <span>Save</span>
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
                        <span>Save As...</span>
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
                  title={`Undo request changes (${shortcutLabels.undo})`}
                >
                  <Undo2 className="h-3 w-3 text-tx-muted" />
                  <span className="hidden sm:inline">Undo</span>
                </button>

                {canRedoActiveRequest && (
                  <button
                    type="button"
                    onClick={redoActiveRequest}
                    className="flex items-center gap-1 rounded-md border border-line bg-card px-1.5 sm:px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition animate-in fade-in duration-100"
                    title={`Redo request changes (${shortcutLabels.redo})`}
                  >
                    <Redo2 className="h-3 w-3 text-tx-muted" />
                    <span className="hidden sm:inline">Redo</span>
                  </button>
                )}

                <div className="hidden sm:flex sm:items-center sm:gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenRunnerTab('functional')}
                    disabled={!currentTab?.url?.trim()}
                    className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                    title="Open Functional Runner for this request"
                  >
                    <PlayCircle className="h-3 w-3 text-emerald-500" />
                    <span>Run</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenRunnerTab('performance')}
                    disabled={!currentTab?.url?.trim()}
                    className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-amber-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                    title="Open Performance / Load Test for this request"
                  >
                    <Flame className="h-3 w-3 text-amber-500" />
                    <span>Load Test</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyCurl();
                    }}
                    className="flex items-center gap-1.5 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                    title={copyCurlError || 'Copy active request as cURL command'}
                  >
                    {copiedCurl ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                        <span className="text-emerald-600 dark:text-emerald-400">Copied!</span>
                      </>
                    ) : copyCurlError ? (
                      <>
                        <AlertCircle className="h-3 w-3 text-rose-500 dark:text-rose-400" />
                        <span className="text-rose-600 dark:text-rose-400">{copyCurlError}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                        <span>cURL</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyHttp();
                    }}
                    className="flex items-center gap-1.5 rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                    title={copyHttpError || 'Copy active request as .http snippet'}
                  >
                    {copiedHttp ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                        <span className="text-emerald-600 dark:text-emerald-400">Copied!</span>
                      </>
                    ) : copyHttpError ? (
                      <>
                        <AlertCircle className="h-3 w-3 text-rose-500 dark:text-rose-400" />
                        <span className="text-rose-600 dark:text-rose-400">{copyHttpError}</span>
                      </>
                    ) : (
                      <>
                        <Code2 className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                        <span>.http</span>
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
                        ? 'Redact mode ON: cURL and .http copies replace secrets with <REDACTED>'
                        : 'Redact mode OFF: click to replace secrets with <REDACTED> when copying cURL or .http'
                    }
                  >
                    <Shield className="h-3 w-3" />
                    <span>Redact</span>
                  </button>
                </div>

                {/* Mobile Actions Overflow Menu (< sm) */}
                <div ref={actionsMenuRef} className="relative sm:hidden">
                  <button
                    type="button"
                    onClick={() => setIsActionsMenuOpen((prev) => !prev)}
                    aria-expanded={isActionsMenuOpen}
                    aria-haspopup="menu"
                    aria-label="More request actions"
                    className={`relative flex items-center justify-center h-6 w-7 rounded-md border transition ${
                      isActionsMenuOpen
                        ? 'border-sky-500/50 bg-hover text-tx-primary'
                        : redactCopySecrets
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                          : 'border-line bg-card text-tx-secondary hover:bg-hover hover:text-tx-primary'
                    }`}
                    title="More actions (Run, Load Test, cURL, .http, Redact)"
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
                      aria-label="Request actions"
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
                        <span>Run</span>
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
                        <span>Load Test</span>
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
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">Copied cURL!</span>
                          </>
                        ) : copyCurlError ? (
                          <>
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                            <span className="text-rose-600 dark:text-rose-400">{copyCurlError}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                            <span>Copy as cURL</span>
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
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">Copied .http!</span>
                          </>
                        ) : copyHttpError ? (
                          <>
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                            <span className="text-rose-600 dark:text-rose-400">{copyHttpError}</span>
                          </>
                        ) : (
                          <>
                            <Code2 className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                            <span>Copy as .http</span>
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
                          <span>Redact secrets</span>
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            redactCopySecrets
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'bg-element text-tx-muted'
                          }`}
                        >
                          {redactCopySecrets ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-tx-muted font-mono hidden lg:block">
                  Press <kbd className="rounded border border-line bg-card px-1 py-0.5 text-tx-secondary">{shortcutLabels.send}</kbd> to send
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
              aria-label="Select HTTP Method"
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
                aria-label="HTTP Methods"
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
              placeholder="Enter URL or paste cURL command (e.g. {{baseUrl}}/api/v1/resource or curl -X POST ...)"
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
                <span>Cancel</span>
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </>
            )}
          </button>
        </div>

        {/* Resolved URL Preview Banner */}
        {currentTab.url.includes('{{') && (
          <div className="mt-1 flex items-center gap-1.5 rounded-md bg-card/60 border border-line px-2 py-0.5 text-[10.5px] font-mono text-tx-muted leading-tight shrink-0">
            <span className="text-tx-faint font-semibold shrink-0 text-[9px] uppercase tracking-wider">Resolved</span>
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
              <span>Overview</span>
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
              <span>Params</span>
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
              <span>Headers</span>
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
              <span>Auth</span>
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
                    ? `inherit · ${effectiveRequestAuth.type}`
                    : 'inherit'}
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
              <span>Body</span>
              {currentTab.bodyType !== 'none' && (
                <span className="rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-1.5 text-[10px]">
                  {currentTab.bodyType === 'raw' && currentTab.rawType
                    ? `raw (${currentTab.rawType})`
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
              <span>Pre-request</span>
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
              <span>Tests / Post-response</span>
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
              <span>Settings</span>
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
              title="Manage cookies for this domain"
            >
              <Cookie className="h-3.5 w-3.5 text-amber-500" />
              <span className="text-[11px] font-medium">Cookies</span>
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
              title={isConfigCollapsed ? "Expand request configuration (Params, Body, Headers...)" : "Collapse request configuration"}
            >
              <span className="text-[11px] font-medium text-tx-muted group-hover:text-tx-primary">
                {isConfigCollapsed ? 'Expand' : 'Collapse'}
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
                    <nav aria-label="Request location breadcrumb" className="flex flex-wrap items-center gap-1 text-[11px] text-tx-muted">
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
                        {currentTab.name || 'Untitled Request'}
                      </span>
                    </nav>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-tx-muted">
                      <span className="rounded-full border border-line bg-element px-2 py-0.5 text-[10px]">
                        Unsaved Request
                      </span>
                      <span>Save to a collection to persist this overview &amp; history.</span>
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
                    emptyPlaceholder="Document this request in Markdown — purpose, expected headers/body, response codes, or examples."
                  />
                </div>
              );
            })()}

            {activeTab === 'params' && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-tx-secondary">
                    <span>Query Params</span>
                    <button
                      type="button"
                      onClick={handleToggleParamsBulkEdit}
                      className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                    >
                      <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                      <span>{isParamsBulkEdit ? 'Key-Value Edit' : 'Bulk Edit'}</span>
                    </button>
                  </div>
                  {isParamsBulkEdit ? (
                    <div className="flex flex-col space-y-1.5">
                      <div className="text-[11px] text-tx-muted">
                        Enter query params as <code className="text-sky-600 dark:text-sky-300">key: value</code> or <code className="text-sky-600 dark:text-sky-300">key=value</code> (prefix with <code className="text-sky-600 dark:text-sky-300">{'//'}</code> to disable):
                      </div>
                      <VariableTextarea
                        value={paramsBulkText}
                        onValueChange={setParamsBulkText}
                        onKeyDown={(e) =>
                          handleCodeEditorKeyDown(e, {
                            onChange: (val) => setParamsBulkText(val),
                          })
                        }
                        placeholder={'page: 1\nlimit=20\n// debug: true'}
                        rows={6}
                        className="w-full min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                      />
                    </div>
                  ) : (
                    <KeyValueEditor
                      items={Array.isArray(currentTab?.params) ? currentTab.params : []}
                      onUpdate={updateParam}
                      onAdd={addParam}
                      onRemove={removeParam}
                      keyPlaceholder="Parameter name"
                      valuePlaceholder="Value or {{variable}}"
                      readonlyRows={derivedQueryReadonlyRows}
                      rowWarnings={queryRowWarnings}
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-tx-secondary">
                    <div className="flex items-center gap-2">
                      <span>Path Variables</span>
                      {(currentTab?.pathVariables?.length || 0) > 0 && (
                        <span className="rounded-full bg-element text-tx-muted px-1.5 py-0.2 text-[10px] font-mono">
                          {currentTab?.pathVariables?.length}
                        </span>
                      )}
                    </div>
                    {(currentTab?.pathVariables?.length || 0) === 0 && (
                      <span className="text-[11px] font-normal text-tx-muted">
                        Use <code className="text-sky-500 dark:text-sky-400 font-mono">:variable</code> in the URL path to define path variables.
                      </span>
                    )}
                  </div>
                  {currentTab?.pathVariables && currentTab.pathVariables.length > 0 ? (
                    <div className="overflow-hidden rounded-xl border border-line bg-surface">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-line bg-element text-tx-muted font-medium">
                          <tr>
                            <th className="w-1/4 px-3 py-2 font-mono">Key</th>
                            <th className="w-1/2 px-3 py-2">Value</th>
                            <th className="px-3 py-2">Description</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {currentTab.pathVariables.map((pv) => (
                            <tr key={pv.id} className="group hover:bg-hover transition">
                              <td className="px-3 py-1.5 font-mono text-xs text-sky-500 dark:text-sky-400 font-semibold select-none">
                                {pv.key}
                              </td>
                              <td className="px-2 py-1.5">
                                <VariableInput
                                  value={pv.value}
                                  onChange={(value) => updatePathVariable(pv.id, { value })}
                                  placeholder="Value or {{variable}}"
                                  size="sm"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={pv.description || ''}
                                  onChange={(e) => updatePathVariable(pv.id, { description: e.target.value })}
                                  placeholder="Description"
                                  className="w-full rounded bg-transparent px-2 py-1 text-xs text-tx-primary placeholder-tx-faint focus:bg-card focus:outline-none"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-line bg-element/50 p-4 text-center text-xs text-tx-muted">
                      This request does not have any path variables. Define them by adding <code className="text-sky-500 dark:text-sky-400 font-mono">:variable</code> in the URL path.
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'headers' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-tx-secondary">
                  <span>Headers</span>
                  <button
                    type="button"
                    onClick={handleToggleHeadersBulkEdit}
                    className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                  >
                    <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                    <span>{isHeadersBulkEdit ? 'Key-Value Edit' : 'Bulk Edit'}</span>
                  </button>
                </div>
                {isHeadersBulkEdit ? (
                  <div className="flex flex-col space-y-1.5">
                    <div className="text-[11px] text-tx-muted">
                      Enter headers as <code className="text-sky-600 dark:text-sky-300">Header: Value</code> (prefix with <code className="text-sky-600 dark:text-sky-300">{'//'}</code> to disable):
                    </div>
                    <VariableTextarea
                      value={headersBulkText}
                      onValueChange={setHeadersBulkText}
                      onKeyDown={(e) =>
                        handleCodeEditorKeyDown(e, {
                          onChange: (val) => setHeadersBulkText(val),
                        })
                      }
                      placeholder={'Content-Type: application/json\nAuthorization: Bearer {{token}}\n// X-Debug: 1'}
                      rows={6}
                      className="w-full min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                    />
                  </div>
                ) : (
                  <KeyValueEditor
                    items={Array.isArray(currentTab?.headers) ? currentTab.headers : []}
                    onUpdate={updateHeader}
                    onAdd={addHeader}
                    onRemove={removeHeader}
                    keyPlaceholder="Header name (e.g. Authorization)"
                    valuePlaceholder="Header value or {{token}}"
                    keyAutocompleteMode="header-name"
                    readonlyRows={derivedReadonlyRows}
                    rowWarnings={headerRowWarnings}
                  />
                )}
              </div>
            )}

            {activeTab === 'auth' && (
              <AuthConfigFields
                auth={currentTab?.auth || { type: 'none' }}
                allowedTypes={[
                  'inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'oauth1',
                  'awsv4', 'jwt', 'digest', 'hawk', 'edgegrid', 'asap', 'ntlm',
                ]}
                disabledTypes={!savedRequestInfo ? ['inherit'] : []}
                disabledTypeReason="Save this request to a collection first to inherit authorization from its parent folder or collection."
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
                    ? 'This request is not saved in a collection. Save it to a collection to inherit parent authorization, or choose Bearer, Basic, API Key, OAuth 2.0, AWS Signature, JWT Bearer, Digest Auth, or No Auth above.'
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
              <div className="flex-1 min-h-0 flex flex-col space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                  {/* Body Type Selectors & Raw Type Subselector */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(['none', 'json', 'xml', 'graphql', 'form-data', 'x-www-form-urlencoded', 'raw', 'binary'] as BodyType[]).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => {
                            setBodyType(type);
                            setJsonFormatError(null);
                            setXmlFormatError(null);
                            setGraphqlQueryError(null);
                            setGraphqlVariablesError(null);
                          }}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${currentTab.bodyType === type
                              ? 'bg-element text-sky-600 dark:text-sky-400 border border-line font-medium'
                              : 'text-tx-muted hover:text-tx-primary hover:bg-hover'
                            }`}
                        >
                          {type}
                        </button>
                      ))}
                    </div>

                    {currentTab.bodyType === 'raw' && (
                      <div className="flex items-center gap-1.5 pl-2 border-l border-line">
                        <span className="text-[11px] text-tx-muted font-medium">Type:</span>
                        <div className="flex rounded-lg border border-line bg-element p-0.5">
                          {(['text', 'json', 'xml', 'html'] as RawType[]).map((rType) => (
                            <button
                              key={rType}
                              type="button"
                              onClick={() => {
                                setRawType(rType);
                                setJsonFormatError(null);
                                setXmlFormatError(null);
                              }}
                              className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${(currentTab.rawType || 'text') === rType
                                  ? 'bg-card text-sky-600 dark:text-sky-400 font-semibold shadow-sm'
                                  : 'text-tx-muted hover:text-tx-primary'
                                }`}
                            >
                              {rType}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {(currentTab.bodyType === 'json' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'json')) && (
                      <button
                        type="button"
                        onClick={handleBeautifyJson}
                        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        title="Format JSON payload"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                        <span>Beautify JSON</span>
                      </button>
                    )}

                    {(currentTab.bodyType === 'xml' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'xml')) && (
                      <button
                        type="button"
                        onClick={handleBeautifyXml}
                        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        title="Format and validate XML payload"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                        <span>Beautify XML</span>
                      </button>
                    )}

                    {currentTab.bodyType === 'x-www-form-urlencoded' && (
                      <button
                        type="button"
                        onClick={handleToggleBulkEdit}
                        className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                        title="Toggle between Key-Value rows and Bulk Edit text"
                      >
                        <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                        <span>{isUrlEncodedBulkEdit ? 'Key-Value Edit' : 'Bulk Edit'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {currentTab.bodyType === 'form-data' ? (
                  /* Multipart Form-Data with File Attachment Table */
                  <div className="space-y-2">
                    <datalist id="airrest-formdata-content-types">
                      <option value="application/json" />
                      <option value="text/plain" />
                      <option value="application/xml" />
                      <option value="text/html" />
                      <option value="application/octet-stream" />
                      <option value="application/pdf" />
                    </datalist>
                    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                      <table className="w-full min-w-[600px] text-left text-xs">
                        <thead className="border-b border-line bg-element text-tx-muted">
                          <tr>
                            <th className="w-10 px-3 py-2 text-center">Use</th>
                            <th className="w-1/4 px-3 py-2 font-medium">Field Key</th>
                            <th className="w-24 px-3 py-2 font-medium">Type</th>
                            <th className="px-3 py-2 font-medium">Value / Attachment</th>
                            <th className="w-40 px-3 py-2 font-medium">Content-Type</th>
                            <th className="w-10 px-3 py-2 text-center"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {(currentTab.bodyFormData || []).map((item) => (
                            <tr key={item.id} className="group hover:bg-hover transition">
                              <td className="px-3 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={item.enabled}
                                  onChange={(e) => updateFormDataItem(item.id, { enabled: e.target.checked })}
                                  className="h-3.5 w-3.5 rounded border-line bg-card text-sky-500 accent-sky-500 cursor-pointer"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <VariableInput
                                  value={item.key}
                                  onChange={(key) => updateFormDataItem(item.id, { key })}
                                  placeholder="Key"
                                  size="sm"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <select
                                  value={item.type}
                                  onChange={(e) =>
                                    updateFormDataItem(item.id, {
                                      type: e.target.value as 'text' | 'file',
                                      file: undefined,
                                      value: '',
                                    })
                                  }
                                  className="rounded border border-line bg-card px-2 py-1 font-mono text-xs text-tx-secondary focus:outline-none cursor-pointer"
                                >
                                  <option value="text">Text</option>
                                  <option value="file">File</option>
                                </select>
                              </td>
                              <td className="px-2 py-1.5">
                                {item.type === 'file' ? (
                                  <div className="flex items-center gap-2">
                                    <label className="flex items-center gap-1.5 rounded-lg border border-dashed border-line bg-card px-2.5 py-1 text-xs text-tx-secondary hover:border-sky-500 hover:text-tx-primary cursor-pointer transition">
                                      <Paperclip className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                      <span>{item.file ? item.file.name : item.fileName || 'Select File...'}</span>
                                      <input
                                        type="file"
                                        className="hidden"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          if (file) {
                                            updateFormDataItem(item.id, { file, value: file.name });
                                          }
                                        }}
                                      />
                                    </label>
                                    {(item.file || item.needsReselection) && (
                                      <span className="text-[10px] text-tx-muted font-mono">
                                        {item.file ? `(${Math.round(item.file.size / 1024)} KB)` : '(select again before sending)'}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <VariableInput
                                    value={item.value}
                                    onChange={(value) => updateFormDataItem(item.id, { value })}
                                    placeholder="Text value or {{variable}}"
                                    size="sm"
                                  />
                                )}
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  list="airrest-formdata-content-types"
                                  value={item.contentType || ''}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    updateFormDataItem(item.id, {
                                      contentType: raw.trim() === '' ? undefined : raw,
                                    });
                                  }}
                                  placeholder="Auto"
                                  title="Optional per-part MIME Content-Type (blank = Auto)"
                                  className="w-full rounded-lg border border-line bg-card px-2 py-1 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-center">
                                <button
                                  onClick={() => removeFormDataItem(item.id)}
                                  className="rounded p-1 text-tx-muted opacity-60 hover:bg-hover hover:text-rose-500 group-hover:opacity-100 transition"
                                  title="Delete row"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <button
                      type="button"
                      onClick={addFormDataItem}
                      className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
                    >
                      <Plus className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                      <span>Add Form Field</span>
                    </button>
                  </div>
                ) : currentTab.bodyType === 'x-www-form-urlencoded' ? (
                  /* URL-Encoded Key-Value Form Table */
                  <div className={isUrlEncodedBulkEdit ? "flex-1 min-h-0 flex flex-col space-y-2" : "space-y-2"}>
                    {isUrlEncodedBulkEdit ? (
                      <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-tx-muted shrink-0">
                          <span>Enter fields as <code className="text-sky-600 dark:text-sky-300">key: value</code> or <code className="text-sky-600 dark:text-sky-300">key=value</code> (one per line):</span>
                        </div>
                        <VariableTextarea
                          value={urlEncodedBulkText}
                          onValueChange={setUrlEncodedBulkText}
                          onKeyDown={(e) =>
                            handleCodeEditorKeyDown(e, {
                              onChange: (val) => setUrlEncodedBulkText(val),
                            })
                          }
                          placeholder="username: user123&#10;password: secret&#10;grant_type: password"
                          rows={6}
                          className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                        />
                      </div>
                    ) : (
                      <KeyValueEditor
                        items={
                          currentTab.bodyUrlEncoded && currentTab.bodyUrlEncoded.length > 0
                            ? currentTab.bodyUrlEncoded
                            : [{ id: 'u1', key: '', value: '', enabled: true }]
                        }
                        onUpdate={updateUrlEncodedItem}
                        onAdd={addUrlEncodedItem}
                        onRemove={removeUrlEncodedItem}
                        keyPlaceholder="Field Key"
                        valuePlaceholder="Field Value or {{variable}}"
                      />
                    )}
                  </div>
                ) : currentTab.bodyType === 'binary' ? (
                  /* Direct Raw Binary File Upload */
                  <div
                    className="space-y-3"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const file = e.dataTransfer.files?.[0];
                      if (file) {
                        setBodyBinaryFile({
                          name: file.name,
                          size: file.size,
                          type: file.type || 'application/octet-stream',
                          file,
                        });
                      }
                    }}
                  >
                    {currentTab.bodyBinaryFile?.file || currentTab.bodyBinaryFile?.name ? (
                      <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 dark:bg-sky-950/20 p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400">
                              <FileUp className="h-6 w-6" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-tx-primary">
                                  {currentTab.bodyBinaryFile.name}
                                </span>
                                {currentTab.bodyBinaryFile.size > 0 && (
                                  <span className="rounded bg-element px-1.5 py-0.5 text-[10px] font-mono text-tx-muted">
                                    {formatFileSize(currentTab.bodyBinaryFile.size)}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-tx-muted">
                                <span>MIME Type:</span>
                                <code className="rounded bg-card border border-line px-1.5 py-0.5 font-mono text-sky-600 dark:text-sky-300">
                                  {currentTab.bodyBinaryFile.type || 'application/octet-stream'}
                                </code>
                                {currentTab.bodyBinaryFile.needsReselection && (
                                  <span className="text-amber-500 dark:text-amber-300">Select the file again before sending.</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary cursor-pointer transition">
                              <RefreshCw className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                              <span>Replace</span>
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    setBodyBinaryFile({
                                      name: file.name,
                                      size: file.size,
                                      type: file.type || 'application/octet-stream',
                                      file,
                                    });
                                  }
                                }}
                              />
                            </label>

                            <button
                              type="button"
                              onClick={() => setBodyBinaryFile(undefined)}
                              className="flex items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition"
                              title="Remove attached file"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Remove</span>
                            </button>
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-center gap-2 rounded-lg bg-element border border-line px-3 py-2 text-[11px] text-tx-muted">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                          <span>
                            Direct binary payload: file will be streamed directly in the request body with{' '}
                            <code className="text-tx-secondary">Content-Type: {currentTab.bodyBinaryFile.type || 'application/octet-stream'}</code>{' '}
                            (override anytime in the Headers tab).
                          </span>
                        </div>
                      </div>
                    ) : (
                      <label
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const file = e.dataTransfer.files?.[0];
                          if (file) {
                            setBodyBinaryFile({
                              name: file.name,
                              size: file.size,
                              type: file.type || 'application/octet-stream',
                              file,
                            });
                          }
                        }}
                        className="group flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-line bg-card/40 hover:border-sky-500/60 hover:bg-hover p-8 text-center cursor-pointer transition"
                      >
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setBodyBinaryFile({
                                name: file.name,
                                size: file.size,
                                type: file.type || 'application/octet-stream',
                                file,
                              });
                            }
                          }}
                        />
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-card border border-line text-tx-muted group-hover:scale-110 group-hover:text-sky-500 group-hover:border-sky-500/40 transition">
                          <UploadCloud className="h-6 w-6" />
                        </div>
                        <div className="mt-3 text-xs font-semibold text-tx-secondary group-hover:text-tx-primary transition">
                          Drop binary file here or click to browse
                        </div>
                        <div className="mt-1 text-[11px] text-tx-muted max-w-sm">
                          Raw binary stream (images, PDFs, documents, audio, zip). Sent directly in the HTTP request body without multipart boundaries.
                        </div>
                      </label>
                    )}
                  </div>
                ) : currentTab.bodyType === 'graphql' ? (
                  /* GraphQL Query & Variables Dual Editor */
                  <div className="flex-1 min-h-0 flex flex-col space-y-4">
                    {/* Query Editor */}
                    <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
                      <div className="flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-tx-secondary">
                          <Code2 className="h-3.5 w-3.5 text-pink-500 dark:text-pink-400" />
                          <span>Query / Mutation</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleBeautifyGraphQLQuery}
                          className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition shrink-0"
                          title="Prettify GraphQL Query"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-pink-500 dark:text-pink-400" />
                          <span>Prettify Query</span>
                        </button>
                      </div>
                      <VariableTextarea
                        value={currentTab.graphqlQuery ?? currentTab.bodyContent}
                        onValueChange={(val) => {
                          setGraphqlQuery(val);
                          setBodyContent(val);
                          if (graphqlQueryError) setGraphqlQueryError(null);
                        }}
                        onKeyDown={(e) =>
                          handleCodeEditorKeyDown(e, {
                            onChange: (val) => {
                              setGraphqlQuery(val);
                              setBodyContent(val);
                              if (graphqlQueryError) setGraphqlQueryError(null);
                            },
                          })
                        }
                        placeholder={`query GetUsers($limit: Int) {\n  users(limit: $limit) {\n    id\n    name\n    email\n  }\n}`}
                        rows={8}
                        className="w-full flex-1 min-h-[100px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-pink-500 focus:outline-none focus:ring-1 focus:ring-pink-500 transition resize-y"
                      />
                      {graphqlQueryError && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{graphqlQueryError}</p>
                      )}
                    </div>

                    {/* Variables Editor */}
                    <div className="h-32 shrink-0 flex flex-col space-y-1.5">
                      <div className="flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-tx-secondary">
                          <Sliders className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                          <span>GraphQL Variables (JSON)</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleBeautifyGraphQLVariables}
                          className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition shrink-0"
                          title="Beautify Variables JSON"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                          <span>Beautify Variables</span>
                        </button>
                      </div>
                      <VariableTextarea
                        value={currentTab.graphqlVariables || ''}
                        onValueChange={(val) => {
                          setGraphqlVariables(val);
                          if (graphqlVariablesError) setGraphqlVariablesError(null);
                        }}
                        onKeyDown={(e) =>
                          handleCodeEditorKeyDown(e, {
                            onChange: (val) => {
                              setGraphqlVariables(val);
                              if (graphqlVariablesError) setGraphqlVariablesError(null);
                            },
                          })
                        }
                        placeholder={`{\n  "limit": 10\n}`}
                        rows={4}
                        className="w-full flex-1 min-h-[60px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                      />
                      {graphqlVariablesError && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{graphqlVariablesError}</p>
                      )}
                    </div>
                  </div>
                ) : currentTab.bodyType === 'json' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'json') ? (
                  <PayloadBuilder
                    key={`${currentTab.id}_json`}
                    format="json"
                    bodyContent={currentTab.bodyContent}
                    onBodyContentChange={setBodyContent}
                    onUndo={undoActiveRequest}
                    onRedo={redoActiveRequest}
                  />
                ) : currentTab.bodyType === 'xml' || (currentTab.bodyType === 'raw' && currentTab.rawType === 'xml') ? (
                  <PayloadBuilder
                    key={`${currentTab.id}_xml`}
                    format="xml"
                    bodyContent={currentTab.bodyContent}
                    onBodyContentChange={setBodyContent}
                    onUndo={undoActiveRequest}
                    onRedo={redoActiveRequest}
                  />
                ) : currentTab.bodyType !== 'none' ? (
                  <div className="flex-1 min-h-0 flex flex-col space-y-1">
                    <VariableTextarea
                      value={currentTab.bodyContent}
                      onValueChange={(val) => {
                        setBodyContent(val);
                        if (jsonFormatError) setJsonFormatError(null);
                        if (xmlFormatError) setXmlFormatError(null);
                      }}
                      onKeyDown={(e) =>
                        handleCodeEditorKeyDown(e, {
                          onChange: (val) => {
                            setBodyContent(val);
                            if (jsonFormatError) setJsonFormatError(null);
                            if (xmlFormatError) setXmlFormatError(null);
                          },
                        })
                      }
                      placeholder={
                        currentTab.bodyType === 'raw' && currentTab.rawType === 'html'
                          ? '<!DOCTYPE html>\n<html>\n  <body>\n    <h1>Hello</h1>\n  </body>\n</html>'
                          : 'Raw body payload with {{variable}}...'
                      }
                      rows={6}
                      className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-y"
                    />
                    {jsonFormatError && (
                      <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{jsonFormatError}</p>
                    )}
                    {xmlFormatError && (
                      <p className="text-[11px] text-rose-500 dark:text-rose-400 font-mono shrink-0">{xmlFormatError}</p>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-center rounded-xl border border-dashed border-line p-8 text-center text-xs text-tx-muted">
                    This request does not have a body. Select JSON, XML, GraphQL, form-data, Raw, or Binary to attach payload.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'prerequest' && (
              /* Pre-request Script Tab */
              <div className="flex-1 min-h-0 flex flex-col space-y-3">
                <div className="flex items-center justify-between shrink-0">
                  <span className="text-xs font-semibold text-tx-secondary">
                    Pre-request Script (Runs before request is sent)
                  </span>

                  {/* Code Snippet Helpers */}
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPreScriptSnippet('pm.environment.set("timestamp", Date.now());')
                      }
                      className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                    >
                      + Set Timestamp
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPreScriptSnippet('pm.environment.set("token", "your_token_value");')
                      }
                      className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                    >
                      + Set Env Var
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPreScriptSnippet('const token = pm.environment.get("token");\nconsole.log("Current token:", token);')
                      }
                      className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                    >
                      + Get Env Var
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPreScriptSnippet('pm.collectionVariables.set("key", "value");')
                      }
                      className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 transition"
                    >
                      + Set Col Var
                    </button>
                  </div>
                </div>

                <textarea
                  value={currentTab.preRequestScript || ''}
                  onChange={(e) => setPreRequestScript(e.target.value)}
                  onKeyDown={(e) =>
                    handleCodeEditorKeyDown(e, {
                      onChange: (val) => setPreRequestScript(val),
                    })
                  }
                  placeholder="// JavaScript code executed before sending request:\n// pm.environment.set('token', 'sample_bearer_token');\n// pm.collectionVariables.set('baseUrl', 'https://example.com');\n// pm.variables.set('reqId', 'req_' + Date.now());"
                  rows={8}
                  className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 transition resize-y"
                />

                <p className="text-[11px] text-tx-muted leading-relaxed shrink-0">
                  Use <code className="text-violet-500 dark:text-violet-400">pm.environment.set(key, value)</code> or <code className="text-indigo-500 dark:text-indigo-400">pm.collectionVariables.set(key, value)</code> to dynamically update variables before sending. Code runs in an isolated sandbox.
                </p>
              </div>
            )}

            {activeTab === 'tests' && (
              /* Tests / Post-response Script Tab */
              <div className="flex-1 min-h-0 flex flex-col space-y-3">
                <div className="flex items-center justify-between shrink-0">
                  <span className="text-xs font-semibold text-tx-secondary">
                    Tests & Post-response Script (Runs after response is received)
                  </span>

                  {/* Code Snippet Helpers */}
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPostScriptSnippet(
                          `// Extract auth token from response and save to active environment\nconst res = pm.response.json();\nconst token = res.token || res.access_token || res.data?.token || res.id_token;\nif (token) {\n  pm.environment.set("token", token);\n  console.log("Token saved as {{token}}");\n}`
                        )
                      }
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20 transition font-medium"
                    >
                      + Save Auth Token to Env
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPostScriptSnippet(
                          `const res = pm.response.json();\nif (res.id) {\n  pm.environment.set("savedId", res.id);\n}`
                        )
                      }
                      className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                    >
                      + Set Env from JSON
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPostScriptSnippet(
                          `const res = pm.response.json();\nconst token = res.token || res.access_token || res.data?.token;\nif (token) {\n  pm.collectionVariables.set("token", token);\n}`
                        )
                      }
                      className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 transition font-medium"
                    >
                      + Save to Col Var
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleInsertPostScriptSnippet(
                          `if (pm.response.code !== 200) {\n  throw new Error("Expected status 200, got " + pm.response.code);\n}`
                        )
                      }
                      className="rounded-lg border border-line bg-card px-2.5 py-1 text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                    >
                      + Status 200 Check
                    </button>
                  </div>
                </div>

                <textarea
                  value={currentTab.postResponseScript || ''}
                  onChange={(e) => setPostResponseScript(e.target.value)}
                  onKeyDown={(e) =>
                    handleCodeEditorKeyDown(e, {
                      onChange: (val) => setPostResponseScript(val),
                    })
                  }
                  placeholder="// JavaScript executed after response is received:\n// const data = pm.response.json();\n// pm.environment.set('token', data.token);\n// pm.collectionVariables.set('itemId', data.id);\n// if (pm.response.code !== 200) throw new Error('Status failed');"
                  rows={8}
                  className="w-full flex-1 min-h-[140px] rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition resize-y"
                />

                <p className="text-[11px] text-tx-muted leading-relaxed shrink-0">
                  Use <code className="text-emerald-500 dark:text-emerald-400">pm.response.json()</code> to inspect payload and <code className="text-emerald-500 dark:text-emerald-400">pm.environment.set(&apos;token&apos;, token)</code> or <code className="text-indigo-500 dark:text-indigo-400">pm.collectionVariables.set(&apos;token&apos;, token)</code> to automatically persist tokens or IDs. Subsequent requests will immediately use <code className="text-sky-500 dark:text-sky-400">&#123;&#123;token&#125;&#125;</code> in Headers or Auth!
                </p>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-line bg-surface p-3 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-xl">
                      <label htmlFor="req-settings-timeout" className="font-semibold text-tx-primary block">
                        Request Timeout (ms)
                      </label>
                      <p className="text-[11px] text-tx-muted">
                        Leave blank to inherit{' '}
                        {typeof requestDefaults?.timeoutMs === 'number'
                          ? `Global Default (${requestDefaults.timeoutMs.toLocaleString()} ms)`
                          : `built-in default (${REQUEST_TIMEOUT_MS.toLocaleString()} ms)`}
                        . Set <code className="font-mono">0</code> for no timeout (infinite), up to <code className="font-mono">{MAX_REQUEST_TIMEOUT_MS.toLocaleString()}</code> ms (10 min).
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id="req-settings-timeout"
                        type="number"
                        min={0}
                        max={MAX_REQUEST_TIMEOUT_MS}
                        step={500}
                        disabled={isReadOnly}
                        value={currentTab.settings?.timeoutMs ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          if (raw === '') {
                            updateRequestSettings({ timeoutMs: undefined });
                            return;
                          }
                          const parsed = Number(raw);
                          if (!Number.isFinite(parsed)) return;
                          const clamped = Math.trunc(parsed) <= 0 ? 0 : Math.min(MAX_REQUEST_TIMEOUT_MS, Math.trunc(parsed));
                          updateRequestSettings({ timeoutMs: clamped });
                        }}
                        placeholder={
                          typeof requestDefaults?.timeoutMs === 'number'
                            ? `Global (${requestDefaults.timeoutMs})`
                            : `Default (${REQUEST_TIMEOUT_MS})`
                        }
                        className="w-36 rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none disabled:opacity-60"
                      />
                      {currentTab.settings?.timeoutMs !== undefined && !isReadOnly && (
                        <button
                          type="button"
                          onClick={() => updateRequestSettings({ timeoutMs: undefined })}
                          className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-tx-muted hover:text-tx-primary hover:bg-hover transition"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-line pt-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-xl">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-tx-primary">Follow Redirects</span>
                        {!supportsManualRedirects && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            Desktop only
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-tx-muted">
                        {supportsManualRedirects
                          ? 'Automatically follow HTTP 3xx Location redirects. Turn off to inspect raw 301/302/307 responses.'
                          : 'Desktop only: Browser Extension fetch() masks raw 3xx redirects as opaque responses, so redirects always follow here (synced value preserved).'}
                      </p>
                    </div>
                    <select
                      aria-label="Follow Redirects"
                      disabled={isReadOnly || !supportsManualRedirects}
                      value={
                        currentTab.settings?.followRedirects === true
                          ? 'on'
                          : currentTab.settings?.followRedirects === false
                            ? 'off'
                            : 'inherit'
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        updateRequestSettings({
                          followRedirects: val === 'on' ? true : val === 'off' ? false : undefined,
                        });
                      }}
                      className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-primary focus:border-sky-500 focus:outline-none disabled:opacity-60 cursor-pointer"
                    >
                      <option value="inherit">
                        Inherit (Global: {requestDefaults?.followRedirects === false ? 'Off' : 'On'})
                      </option>
                      <option value="on">On (Follow)</option>
                      <option value="off">Off (Disable)</option>
                    </select>
                  </div>

                  <div className="border-t border-line pt-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-xl">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-tx-primary">Ignore SSL Certificate Errors</span>
                        <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-[10px] font-semibold text-tx-secondary">
                          Local to this device (not synced)
                        </span>
                        {supportsIgnoreSslErrors && requestDefaults?.ignoreSslErrors && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            Global bypass active
                          </span>
                        )}
                        {!supportsIgnoreSslErrors && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            Desktop only
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-tx-muted">
                        {supportsIgnoreSslErrors
                          ? 'Bypass TLS certificate verification for self-signed staging hosts on this machine only. Never uploaded to Cloud Sync or exported.'
                          : 'Desktop only: Chrome Extension enforces browser TLS verification and cannot bypass invalid certificates.'}
                      </p>
                    </div>
                    <label className={`inline-flex items-center gap-2 ${!supportsIgnoreSslErrors ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={!supportsIgnoreSslErrors}
                        checked={supportsIgnoreSslErrors && localIgnoreSsl}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setLocalIgnoreSslErrors(currentTab.id, next);
                          setLocalIgnoreSsl(next);
                        }}
                        className="h-4 w-4 rounded border-line bg-card text-sky-500 accent-sky-500"
                      />
                      <span className="text-tx-secondary font-medium">
                        {supportsIgnoreSslErrors && localIgnoreSsl ? 'Enabled' : 'Disabled'}
                      </span>
                    </label>
                  </div>
                </div>

                <p className="text-[11px] text-tx-muted leading-relaxed">
                  Applies to Single Request runs only. Functional, Chained, and Performance Runners use their own Network Settings.
                </p>
              </div>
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
