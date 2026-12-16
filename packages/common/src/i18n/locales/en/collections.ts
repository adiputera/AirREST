export const collectionsEnMessages = {
  // CollectionPermissionModal
  'collections.permission.title': 'Collection Permission',
  'collections.permission.description':
    'Configure the minimum project role required to view and sync <strong>"{name}"</strong>.',
  'collections.permission.updateFailed': 'Failed to update collection permission.',
  'collections.permission.unexpectedError': 'An unexpected error occurred.',
  'collections.permission.saveButton': 'Save Permission',

  // Shared Duplicate Chrome, Lifecycle, Scopes & Recovery
  'collections.duplicate.closeAriaLabel': 'Close modal',
  'collections.duplicate.duplicating': 'Duplicating...',
  'collections.duplicate.retryDuplicate': 'Retry Duplicate',
  'collections.duplicate.uncertainNetworkError':
    'Duplicate status uncertain after network error. Click Retry to safely reconcile.',
  'collections.duplicate.uncertainStatus':
    'Duplicate status still uncertain. Resume again safely using the original operation ID.',
  'collections.duplicate.rejectedOnServer': 'Pending duplicate was rejected by the server.',
  'collections.duplicate.deletedOnServer':
    '{prefix} {entityLabel} was already deleted or expired on the server. No new copy was created.',
  'collections.duplicate.prefixPendingDuplicate': 'Pending duplicate',
  'collections.duplicate.prefixDuplicate': 'Duplicate',
  'collections.duplicate.committedPartial':
    'Duplicate committed on server ({name}), but {targetWord} are unavailable ({detail}).',
  'collections.duplicate.detailsWordDefault': 'details',
  'collections.duplicate.targetDetailsWord': 'target details',
  'collections.duplicate.refreshSyncLater': 'refresh sync later',
  'collections.duplicate.recoveryUnavailable': 'Recovery action unavailable.',
  'collections.duplicate.partialDestinationsWarning':
    'Some cloud destinations failed to load. You can retry or pick from the loaded targets.',
  'collections.duplicate.loadDestinationsFailed': 'Failed to load destination workspaces',
  'collections.duplicate.roleClampNotice':
    'Your role in "{name}" is {targetRole}. The copy\'s minimum role will be lowered from {sourceRole} to {targetRole} so you can access it.',
  'collections.duplicate.currentOfflineWorkspace': 'Current Offline Workspace',
  'collections.duplicate.offlineWorkspaceLocalStorage': 'Offline Workspace (Local Storage)',
  'collections.duplicate.currentPersonalCloudWorkspace': 'Current Personal Cloud Workspace',
  'collections.duplicate.personalCloudWorkspace': 'Personal Cloud Workspace',
  'collections.duplicate.currentProjectTeam': 'Current Project · Team: {team}',
  'collections.duplicate.teamSubLabel': 'Team: {team}',
  'collections.duplicate.localRoleBadge': 'Local',
  'collections.duplicate.ownerRoleBadge': 'Owner',
  'collections.duplicate.pendingSectionTitle': 'Pending Duplicate Needs Recovery',
  'collections.duplicate.uncertainBadge': 'Uncertain',
  'collections.duplicate.targetPrefix': 'Target: {target}',
  'collections.duplicate.lostResponseHint':
    'Previous attempt lost response; resume safely with original ID.',
  'collections.duplicate.resuming': 'Resuming...',
  'collections.duplicate.resumePendingButton': 'Resume Pending Duplicate',
  'collections.duplicate.resumeHint':
    'Use Resume above to reconcile the unfinished duplicate, or select a destination below to create a separate new copy.',
  'collections.duplicate.selectDestination': 'Select Destination Workspace',
  'collections.duplicate.retryButton': 'Retry',
  'collections.duplicate.loadingDestinations': 'Loading available destinations...',
  'collections.duplicate.loadDestinationsFailedTitle': 'Failed to Load Destinations',
  'collections.duplicate.noEligibleDestinationsTitle': 'No Eligible Destinations Available',
  'collections.duplicate.resultNamePreview': 'Result Name Preview',
  'collections.duplicate.destinationLabel': 'Destination:',
  'collections.duplicate.cloudWorkspaceFallback': 'Cloud workspace',

  // DuplicateCollectionModal
  'collections.duplicateCol.title': 'Duplicate Collection',
  'collections.duplicateCol.subtitle':
    'Copy <strong>"{name}"</strong> to a workspace or project.',
  'collections.duplicateCol.nameSubject': 'Collection name',
  'collections.duplicateCol.invalidName': 'Invalid collection name.',
  'collections.duplicateCol.formDataAttachmentWarning':
    '{count} form-data file attachment(s) will keep metadata only and require file reselection in cloud.',
  'collections.duplicateCol.binaryAttachmentWarning':
    '{count} local binary file attachment(s) are local-only and will not be stored in cloud.',
  'collections.duplicateCol.noWritePermSubmit':
    'You do not have write permission to duplicate this collection.',
  'collections.duplicateCol.noWriteAccessBanner':
    'Write access to this collection is required to duplicate it.',
  'collections.duplicateCol.failed': 'Failed to duplicate collection',
  'collections.duplicateCol.emptyTargetsDesc':
    'You need write access on a destination workspace or project to duplicate this collection.',
  'collections.duplicateCol.deletedLabel': 'copy',

  // DuplicateEnvironmentModal
  'collections.duplicateEnv.title': 'Duplicate Environment',
  'collections.duplicateEnv.subtitle':
    'Copy <strong>"{name}"</strong> ({count} {noun}) to a workspace or project.',
  'collections.duplicateEnv.variableSingular': 'variable',
  'collections.duplicateEnv.variablePlural': 'variables',
  'collections.duplicateEnv.invalidName': 'Invalid environment name.',
  'collections.duplicateEnv.noWritePermSubmit':
    'You do not have write permission to duplicate this environment.',
  'collections.duplicateEnv.noWriteAccessBanner':
    'Write access to this environment is required to duplicate it.',
  'collections.duplicateEnv.failed': 'Failed to duplicate environment',
  'collections.duplicateEnv.deletedLabel': 'environment',
  'collections.duplicateEnv.resetCurrentHint':
    'Current values will be reset to Initial values on the duplicated copy.',
  'collections.duplicateEnv.emptyTargetsDesc':
    'You need write access on a destination workspace or project to duplicate this environment.',

  // DuplicateItemModal
  'collections.duplicateItem.titleFolder': 'Duplicate Folder',
  'collections.duplicateItem.titleRequest': 'Duplicate Request',
  'collections.duplicateItem.subtitleFolder':
    'Copy folder and its contents to a collection or folder',
  'collections.duplicateItem.subtitleRequest': 'Copy saved request to a collection or folder',
  'collections.duplicateItem.folderNameSubject': 'Folder name',
  'collections.duplicateItem.requestNameSubject': 'Request name',
  'collections.duplicateItem.invalidName': 'Invalid name.',
  'collections.duplicateItem.colNameRequired': 'Collection name is required.',
  'collections.duplicateItem.invalidConfig': 'Invalid new collection or item configuration.',
  'collections.duplicateItem.targetFolderMissing': 'Selected target folder no longer exists.',
  'collections.duplicateItem.cannotDuplicateHere': 'Cannot duplicate item to this destination.',
  'collections.duplicateItem.loadDetailsFailed': 'Failed to load collection details.',
  'collections.duplicateItem.syncMoveFirst':
    'Sync the workspace to confirm the previous move before duplicating.',
  'collections.duplicateItem.syncPendingFirst':
    'Sync pending changes in both collections before duplicating.',
  'collections.duplicateItem.sourceReadOnly':
    'Cannot duplicate: source collection is read-only for your role.',
  'collections.duplicateItem.targetReadOnly':
    'Cannot duplicate: target collection is read-only for your role.',
  'collections.duplicateItem.loadBeforeDup': 'Load collection details before duplicating.',
  'collections.duplicateItem.createColUnavailable': 'Creating collections is unavailable.',
  'collections.duplicateItem.createColFailed': 'Failed to create new collection.',
  'collections.duplicateItem.failed': 'Failed to duplicate item.',
  'collections.duplicateItem.itemSingle': 'item',
  'collections.duplicateItem.itemPlural': 'items',
  'collections.duplicateItem.resultNameLabel': 'Result Name:',
  'collections.duplicateItem.targetCollectionLabel': 'Target Collection',
  'collections.duplicateItem.selectExisting': 'Select Existing',
  'collections.duplicateItem.newCollection': 'New Collection',
  'collections.duplicateItem.newCollectionPlaceholder': 'Enter new collection name...',
  'collections.duplicateItem.currentCollectionTag': '(Current Collection)',
  'collections.duplicateItem.readOnlyTag': '(Read-only)',
  'collections.duplicateItem.targetFolderLabel': 'Target Folder',
  'collections.duplicateItem.rootOfNewCollection': '(Root of New Collection)',
  'collections.duplicateItem.loadingFolders': 'Loading folders...',
  'collections.duplicateItem.rootOfCollectionOption': '(Root of Collection / No Folder)',
  'collections.duplicateItem.currentParentTag': '(Current Parent)',
  'collections.duplicateItem.writePermBoth':
    'Write permission on both source and target collections is required.',
  'collections.duplicateItem.collectionFallback': 'Collection',

  // PendingDuplicateRecovery
  'collections.recovery.regionAriaLabel': 'Pending duplicate recovery',
  'collections.recovery.savedItemFallback': 'Saved item',
  'collections.recovery.deletedDetail':
    'Deleted or expired on server; no extra copy created.',
  'collections.recovery.syncToLoad': 'sync to load',
  'collections.recovery.committedPartialDetail':
    'Committed on server, but details are unavailable ({reason}).',
  'collections.recovery.committedDetail': 'Committed and synced.',
  'collections.recovery.uncertainDetail': 'Status still uncertain; resume again safely.',
  'collections.recovery.rejectedDetail': 'Rejected or expired by server.',
  'collections.recovery.targetCollectionFallback': 'Target collection',
  'collections.recovery.headingCount': 'Pending Duplicates ({count})',
  'collections.recovery.inProgress': 'In Progress',
  'collections.recovery.needsRecovery': 'Needs Recovery',
  'collections.recovery.kindFolder': 'Folder',
  'collections.recovery.kindRequest': 'Request',
  'collections.recovery.kindUpload': 'Upload',
  'collections.recovery.kindEnvUpload': 'Env Upload',
  'collections.recovery.statusPending': 'Pending',
  'collections.recovery.resumeButton': 'Resume',
  'collections.recovery.outcomeCommitted': 'Committed: {label}',
  'collections.recovery.outcomeCommittedPartial': 'Committed (Details Unavailable): {label}',
  'collections.recovery.outcomeDeleted': 'Deleted / Expired: {label}',
  'collections.recovery.outcomeUncertain': 'Uncertain: {label}',
  'collections.recovery.outcomeRejected': 'Rejected: {label}',
  'collections.recovery.dismissAriaLabel': 'Dismiss recovery status',

  // MoveCollectionModal
  'collections.moveCol.noPermission':
    'You do not have permission to move this collection (insufficient role in current scope).',
  'collections.moveCol.failed': 'Failed to move collection',
  'collections.moveCol.storedLocallySubLabel': 'Stored locally on this device',
  'collections.moveCol.privateCloudSubLabel': 'Private Cloud Workspace',
  'collections.moveCol.cloudPrivateSubLabel': 'Cloud Private Workspace',
  'collections.moveCol.projectBadgeFallback': 'Project',
  'collections.moveCol.title': 'Move Collection',
  'collections.moveCol.subtitle': 'Relocate <strong>"{name}"</strong> to another workspace.',
  'collections.moveCol.currentLocation': 'Current Location',
  'collections.moveCol.loadingWorkspaces': 'Loading available workspaces...',
  'collections.moveCol.loadFailedTitle': 'Failed to Load Destination Workspaces',
  'collections.moveCol.noWorkspacesTitle': 'No Other Workspaces Available',
  'collections.moveCol.noWorkspacesDesc':
    'Create another offline workspace or connect to a cloud account to move this collection.',
  'collections.moveCol.partialFailureWarning':
    'Some destination workspaces failed to load: {error}',
  'collections.moveCol.readOnlyBanner':
    'You have read-only access to this collection and cannot move it to another workspace.',
  'collections.moveCol.moving': 'Moving...',
  'collections.moveCol.moveButton': 'Move Collection',

  // MoveFolderModal & MoveRequestModal
  'collections.moveItem.rootOfCollection': 'Root of Collection',
  'collections.moveItem.folderFallback': 'Folder',
  'collections.moveItem.loadDetailsFailed': 'Failed to load full collection details.',
  'collections.moveItem.partialFolderMoveError':
    'Cannot move folder while source or target collection is only partially loaded.',
  'collections.moveItem.partialRequestMoveError':
    'Cannot move request while source or target collection is only partially loaded.',
  'collections.moveItem.sourceFolderReadOnlyError':
    'Cannot move folder: source collection is read-only for your role.',
  'collections.moveItem.targetFolderReadOnlyError':
    'Cannot move folder: target collection is read-only for your role.',
  'collections.moveItem.sourceRequestReadOnlyError':
    'Cannot move request: source collection is read-only for your role.',
  'collections.moveItem.targetRequestReadOnlyError':
    'Cannot move request: target collection is read-only for your role.',
  'collections.moveItem.moveFolderFailed': 'Failed to move folder',
  'collections.moveItem.moveRequestFailed': 'Failed to move request',
  'collections.moveItem.moveFolderTitle': 'Move Folder',
  'collections.moveItem.moveFolderSubtitle': 'Move folder to another folder or collection',
  'collections.moveItem.moveRequestTitle': 'Move Request',
  'collections.moveItem.moveRequestSubtitle': 'Move request to another folder or collection',
  'collections.moveItem.currentLabel': 'Current:',
  'collections.moveItem.partiallyLoadedTag': '(Partially loaded)',
  'collections.moveItem.currentLocationTag': '(Current Location)',
  'collections.moveItem.currentFolderTag': '(Current Folder)',
  'collections.moveItem.rootCollectionNoFolder': '(Root Collection / No Folder)',
  'collections.moveItem.loadingFoldersBeforeMove': 'Loading full collection folders before moving...',
  'collections.moveItem.partiallyLoadedBanner':
    'Source or target collection is only partially loaded. Sync before moving.',
  'collections.moveItem.readOnlyFolderNotice':
    'Source collection is read-only for your role. Folders cannot be moved out of it.',
  'collections.moveItem.readOnlyRequestNotice':
    'Source collection is read-only for your role. Requests cannot be moved out of it.',
  'collections.moveItem.alreadyInLocation': 'Already in this location',
  'collections.moveItem.moveFolderButton': 'Move Folder',
  'collections.moveItem.moveRequestButton': 'Move Request',

  // SaveToCollectionModal
  'collections.save.untitledRequest': 'Untitled Request',
  'collections.save.noScopePermSave':
    'Insufficient permission to save or create collections in this scope (requires collection:write).',
  'collections.save.noScopePermCreate':
    'Insufficient permission to create collection in this scope (requires collection:write).',
  'collections.save.newCollectionDefault': 'New Collection',
  'collections.save.readOnlyColError':
    'Cannot save request: collection "{name}" is read-only for your role.',
  'collections.save.noValidTargetCol': 'Failed to select or create a valid target collection.',
  'collections.save.saveFailed': 'Failed to save the request.',
  'collections.save.saveCopyFailed': 'Failed to save the request copy.',
  'collections.save.replaceFailed': 'Failed to replace the request.',
  'collections.save.conflictTitle': 'Request Conflict',
  'collections.save.saveAsTitle': 'Save Request As',
  'collections.save.saveTitle': 'Save Request',
  'collections.save.conflictSubtitle': 'A duplicate request was detected in this collection',
  'collections.save.saveAsSubtitle': 'Save a copy of this request to a collection',
  'collections.save.saveSubtitle': 'Save to a collection for organized testing',
  'collections.save.alreadyExistsHeading': 'Request already exists',
  'collections.save.alreadyExistsDescription':
    'A request with the same HTTP method and name already exists in this collection. Do you want to replace it or save it as a copy?',
  'collections.save.existingRequestHeading': 'Existing Request',
  'collections.save.locationPrefix': 'Location: {path}',
  'collections.save.saveCopyTitle': 'Save Copy',
  'collections.save.saveCopyDesc': 'Save as a new request named <strong>"{name}"</strong>.',
  'collections.save.replaceTitle': 'Replace',
  'collections.save.replaceDesc': 'Overwrite the existing request in-place with current settings.',
  'collections.save.savedBadge': 'Saved!',
  'collections.save.replacedBadge': 'Replaced!',
  'collections.save.readOnlyScopeBanner':
    'Project scope is read-only for your role (reader). Saving is disabled.',
  'collections.save.requestNameLabel': 'Request Name',
  'collections.save.requestNamePlaceholder': 'e.g. Authenticate User, Get Todo List',
  'collections.save.collectionLabel': 'Collection',
  'collections.save.newCollectionToggle': '+ New Collection',
  'collections.save.colItemsCount': '({count} items)',
  'collections.save.targetFolderOptional': 'Target Folder (Optional)',
  'collections.save.rootNoFolderOption': 'Root (No folder)',
  'collections.save.saveToCollectionButton': 'Save to Collection',

  // OverviewMetadataCard
  'collections.metadata.byActor': 'by {name}',
  'collections.metadata.byPrefix': 'by',
  'collections.metadata.inactiveSuffix': '(inactive)',
  'collections.metadata.overviewDetailsAria': 'Overview details',
  'collections.metadata.lastModified': 'Last modified',
  'collections.metadata.notSavedYet': 'Not saved yet',
  'collections.metadata.hide': 'Hide',
  'collections.metadata.details': 'Details',
  'collections.metadata.created': 'Created',
  'collections.metadata.scope': 'Scope',
  'collections.metadata.minRole': 'Min role: {role}',
  'collections.metadata.version': 'Version',
  'collections.metadata.cloudRevision': 'Cloud revision',
  'collections.metadata.storage': 'Storage',
  'collections.metadata.inMemoryTab': 'In-memory tab',
  'collections.metadata.localStorage': 'Local storage',
  'collections.metadata.saveToTrackHistory': 'Save to track history',
  'collections.metadata.syncedLocally': 'Synced locally',

  // MarkdownDescriptionPanel
  'collections.markdown.defaultEmptyPlaceholder':
    'Add Markdown documentation for this item — endpoints, auth requirements, payload notes, or usage examples.',
  'collections.markdown.defaultReadOnlyLabel': 'Read-only',
  'collections.markdown.invalidUrlError': 'Invalid URL.',
  'collections.markdown.unsafeContentError': 'Description contains unsafe HTML or script content.',
  'collections.markdown.unsafeSaveWarning':
    '{error} Edit and remove unsafe tags/URIs before saving.',
  'collections.markdown.heading': 'Markdown Documentation',
  'collections.markdown.editButton': 'Edit',
  'collections.markdown.noDescriptionYet': 'No description yet',
  'collections.markdown.noDescriptionProvided': 'No description provided',
  'collections.markdown.readOnlyAccessHint': 'You have read-only access to this item.',
  'collections.markdown.addDescriptionButton': 'Add Description',
  'collections.markdown.tabWrite': 'Write',
  'collections.markdown.tabPreview': 'Preview',
  'collections.markdown.saveDescriptionButton': 'Save description (Ctrl+S)',
  'collections.markdown.saveButton': 'Save',
  'collections.markdown.doneButton': 'Done',
  'collections.markdown.toolbarAria': 'Markdown formatting toolbar',
  'collections.markdown.toolbarHeading1': 'Heading 1',
  'collections.markdown.toolbarHeading2': 'Heading 2',
  'collections.markdown.toolbarHeading3': 'Heading 3',
  'collections.markdown.toolbarBold': 'Bold (Ctrl+B)',
  'collections.markdown.toolbarItalic': 'Italic (Ctrl+I)',
  'collections.markdown.toolbarStrikethrough': 'Strikethrough',
  'collections.markdown.toolbarInlineCode': 'Inline Code',
  'collections.markdown.toolbarCodeBlock': 'Code Block',
  'collections.markdown.toolbarInsertLink': 'Insert Safe Link (Ctrl+K)',
  'collections.markdown.toolbarBulletList': 'Bullet List',
  'collections.markdown.toolbarNumberedList': 'Numbered List',
  'collections.markdown.toolbarTaskList': 'Task List',
  'collections.markdown.toolbarBlockquote': 'Blockquote',
  'collections.markdown.toolbarInsertTable': 'Insert Table',
  'collections.markdown.toolbarHorizontalRule': 'Horizontal Rule',
  'collections.markdown.linkTextLabel': 'Link Text',
  'collections.markdown.linkTextPlaceholder': 'API Docs',
  'collections.markdown.linkUrlLabel': 'URL (https://, http://, or mailto:)',
  'collections.markdown.linkUrlPlaceholder': 'https://example.com/docs',
  'collections.markdown.insertLinkButton': 'Insert',
  'collections.markdown.closeLinkFormAria': 'Close link form',
  'collections.markdown.previewEmpty': 'Nothing to preview yet.',
  'collections.markdown.footerGfmHint':
    'Supports GitHub-Flavored Markdown (headings, tables, task lists, code blocks, safe links). Raw HTML tags are disallowed.',
  'collections.markdown.footerAutoDraftHint': 'Saved together with request (Ctrl+S)',

  // ContainerTabView
  'collections.container.fallbackFolder': 'Folder',
  'collections.container.fallbackCollection': 'Collection',
  'collections.container.folderMissingTitle': 'Folder no longer exists',
  'collections.container.collectionMissingTitle': 'Collection no longer exists',
  'collections.container.missingSubtitle':
    'This item may have been deleted or moved in another session.',
  'collections.container.closeTab': 'Close Tab',
  'collections.container.saveDescriptionFailed': 'Failed to save description.',
  'collections.container.saveAuthFailed': 'Failed to save authorization.',
  'collections.container.authSavedNotice': 'Authorization saved.',
  'collections.container.subCountsFolder': '{requests} req · {folders} dir',
  'collections.container.subCountsReqOnly': '{requests} req',
  'collections.container.hasDescriptionAria': 'Has description',
  'collections.container.noUrl': '(No URL)',
  'collections.container.breadcrumbAria': 'Container breadcrumb',
  'collections.container.cancelRenameAria': 'Cancel rename',
  'collections.container.renameFolderTitle': 'Rename folder',
  'collections.container.renameCollectionTitle': 'Rename collection',
  'collections.container.unsavedDraftBadge': 'Unsaved draft',
  'collections.container.readOnlyBadge': 'Read-only',
  'collections.container.countsBadge': '{requests} {requestNoun}',
  'collections.container.countsBadgeWithFolders': '{requests} {requestNoun} · {folders} {folderNoun}',
  'collections.container.requestSingular': 'request',
  'collections.container.requestPlural': 'requests',
  'collections.container.folderSingular': 'folder',
  'collections.container.folderPlural': 'folders',
  'collections.container.tabOverview': 'Overview',
  'collections.container.tabRequests': 'Requests',
  'collections.container.tabAuthorization': 'Authorization',
  'collections.container.inheritAuthBadge': 'inherit · {authType}',
  'collections.container.unsavedAuthTitle': 'Unsaved authorization changes',
  'collections.container.tabVariables': 'Variables',
  'collections.container.folderAuthHint':
    'Requests and subfolders inside this folder with "Inherit from parent" will automatically use this authorization.',
  'collections.container.collectionAuthHint':
    'Folders and requests inside this collection with "Inherit from parent" will automatically use this authorization.',
  'collections.container.discardButton': 'Discard',
  'collections.container.saveAuthButton': 'Save Authorization',
  'collections.container.varsLegend':
    '<initial>Initial Value</initial> syncs to cloud & exports. <current>Current Value</current> stays local (used in requests & scripts; overridden by Active Environment).',
  'collections.container.resetAllVarsNotice': 'Reset all current values to initial values',
  'collections.container.resetAllVarsTitle':
    'Reset all current values in this collection to their initial values',
  'collections.container.resetAllButton': 'Reset All',
  'collections.container.persistAllVarsNotice': 'Persisted all current values to initial values',
  'collections.container.persistAllVarsTitle':
    'Copy all current values to initial values and sync to cloud',
  'collections.container.readOnlyCloudTitle': 'Read-only in cloud scope',
  'collections.container.persistAllButton': 'Persist All',
  'collections.container.addVariableButton': 'Add Variable',
  'collections.container.noVarsTitle': 'No collection variables yet',
  'collections.container.noVarsSubtitle':
    'Store collection-scoped base URLs, default headers, or tokens shared across requests in "{name}".',
  'collections.container.colUse': 'Use',
  'collections.container.colVariableName': 'Variable Name',
  'collections.container.colInitialValue': 'Initial Value',
  'collections.container.syncedToCloudBadge': 'Synced to Cloud',
  'collections.container.colCurrentValue': 'Current Value',
  'collections.container.localSessionBadge': 'Local Session',
  'collections.container.colActions': 'Actions',
  'collections.container.varKeyPlaceholder': 'variableKey',
  'collections.container.varInitialPlaceholder': 'Shared initial value...',
  'collections.container.varLocalPlaceholder': 'Local value...',
  'collections.container.saveVarTitle': 'Save variable (syncs to cloud) [Enter]',
  'collections.container.saveVarAria': 'Save variable',
  'collections.container.cancelChangesTitle': 'Cancel changes [Esc]',
  'collections.container.cancelChangesAria': 'Cancel changes',
  'collections.container.noUnsavedChangesTitle': 'No unsaved changes',
  'collections.container.resetCurrentTitle': 'Reset Current Value to Initial Value',
  'collections.container.persistCurrentTitle':
    'Persist Current Value to Initial Value (syncs to cloud)',
  'collections.container.deleteVarTitle': 'Delete variable',
  'collections.container.folderEmptyPlaceholder':
    'Document this folder in Markdown — group purpose, shared headers/auth notes, or workflow steps.',
  'collections.container.collectionEmptyPlaceholder':
    'Document this collection in Markdown — overview, base URLs, authentication flow, or environment setup.',
  'collections.container.filterPlaceholder':
    'Filter folders and requests by name, method, URL, or description...',
  'collections.container.clearFilterAria': 'Clear filter',
  'collections.container.addFolderButton': 'Add Folder',
  'collections.container.addRequestButton': 'Add Request',
  'collections.container.newFolderPlaceholder': 'New folder name...',
  'collections.container.createButton': 'Create',
  'collections.container.cancelCreateFolderAria': 'Cancel create folder',
  'collections.container.noMatchingItemsTitle': 'No matching folders or requests',
  'collections.container.noItemsInFolderTitle': 'No items inside this folder yet',
  'collections.container.noItemsInCollectionTitle': 'No items inside this collection yet',
  'collections.container.noMatchingItemsHint': 'Try a different search keyword.',
  'collections.container.emptyCreateHint':
    'Create a request or folder to start organizing your APIs.',
  'collections.container.emptyContainerReadOnlyHint': 'This container is currently empty.',
} as const;
