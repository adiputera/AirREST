export const importExportEnMessages = {
  // ImportModal
  'import.errors.workspaceChanged':
    'Workspace or session changed. Remaining import items were stopped.',
  'import.errors.openFilesDialog': 'Failed to open files via system dialog.',
  'import.errors.openFileDialog': 'Failed to open file via system dialog.',
  'import.errors.noEnvWritePerm':
    'Insufficient permission to import environments into this scope (requires env:write).',
  'import.errors.envImportFailed': 'Failed to import environment.',
  'import.errors.noColWritePerm':
    'Insufficient permission to import collections into this scope (requires collection:write).',
  'import.errors.colImportFailed': 'Failed to import collection.',
  'import.errors.reportImportFailed': 'Failed to import report.',
  'import.errors.selectAtLeastOneFile': 'Please select at least one valid file to import.',
  'import.errors.pasteOrSelectFirst': 'Please paste JSON content or select a file first.',
  'import.errors.maxSizeExceeded': 'Pasted content exceeds maximum allowed limit of 16 MB.',
  'import.errors.reportJsonFailed': 'Failed to import AirREST report JSON.',
  'import.success.reportImported': 'AirREST report imported!',
  'import.success.httpEnvImported': 'HTTP Client Environment "{name}" imported and activated!',
  'import.errors.noHttpRequestsFound': 'No valid HTTP requests found in pasted .http content.',
  'import.success.httpCollectionImported':
    'HTTP Collection "{name}" imported ({count} requests)!{warnNote}',
  'import.errors.unrecognizedFormat':
    'Unrecognized format. Expected a Postman Collection, Environment, Swagger/OpenAPI (JSON/YAML), AirREST Report JSON, or .http/.rest content.',
  'import.success.postmanEnvImported': 'Postman Environment "{name}" imported and activated!',
  'import.notes.skippedExamples': '{count} invalid/unsupported response {noun} skipped{reason}',
  'import.notes.unsupportedAuth':
    '{count} {noun} used unsupported Postman auth ({types}) and defaulted to No Auth',
  'import.notes.exampleSingular': 'example',
  'import.notes.examplePlural': 'examples',
  'import.notes.itemSingular': 'item',
  'import.notes.itemPlural': 'items',
  'import.success.postmanCollectionImported':
    'Postman Collection "{name}" imported and synced!{notes}',
  'import.success.openApiCollectionImported':
    'OpenAPI Collection "{name}" imported and synced!{notes}',
  'import.errors.postmanParseFailed': 'Failed to parse Postman file.',
  'import.errors.noCopyColPerm':
    'Insufficient permission to create collection copies in this scope (requires collection:write).',
  'import.success.colImportedAsCopy': 'Postman Collection "{name}" imported as copy!',
  'import.errors.noCopyEnvPerm':
    'Insufficient permission to create environment copies in this scope (requires env:write).',
  'import.success.envImportedAsCopy': 'Postman Environment "{name}" imported as copy!',
  'import.errors.copyFailed': 'Failed to import {type} as copy.',
  'import.errors.replaceColReadOnly':
    'Cannot replace collection: read-only for your role or lacking write permissions.',
  'import.success.colReplaced': 'Collection "{name}" replaced successfully!',
  'import.errors.replaceEnvReadOnly':
    'Cannot replace environment: read-only for your role or lacking write permissions.',
  'import.success.envReplaced': 'Environment "{name}" replaced successfully!',
  'import.errors.replaceFailed': 'Failed to replace {type}.',
  'import.errors.pasteCurlFirst': 'Please paste a cURL command first.',
  'import.errors.curlInvalidUrl': 'Could not detect a valid URL in the cURL command.',
  'import.success.curlImported': 'cURL request imported into a new tab!',
  'import.errors.curlParseFailed': 'Failed to parse cURL command.',

  // ImportModal - Conflicts & Batch & Main UI
  'import.conflict.batchRemaining': 'Batch Import • {count} remaining',
  'import.conflict.colTitle': 'Collection Already Exists',
  'import.conflict.colSubtitle':
    'A collection named <strong>"{name}"</strong> already exists in your workspace.',
  'import.conflict.requestDifferences': 'Request Differences',
  'import.conflict.colVariableDifferences': 'Collection Variable Differences',
  'import.conflict.allColsIdentical':
    'All {count} requests are identical between existing and incoming collection.',
  'import.conflict.importCopyColDesc':
    'Imports as a new collection named <strong>"{name}"</strong>. Existing collection is kept intact.',
  'import.conflict.replaceColTitle': 'Replace Collection',
  'import.conflict.replaceColDesc':
    'Replaces <strong>"{name}"</strong> in-place. IDs will be aligned and synced.',
  'import.conflict.backButton': 'Back',
  'import.conflict.skipButton': 'Skip',

  'import.batch.title': 'Review Files to Import',
  'import.batch.subtitle':
    'Choose which Collections, Environments, and AirREST Reports to import',
  'import.batch.selectAll': 'Select All',
  'import.batch.selectedOfTotal': '{selected} of {total} selected',
  'import.batch.addFilesButton': 'Add Files',
  'import.batch.typeCollectionHttp': 'Collection (.http)',
  'import.batch.typeCollectionOpenApi': 'Collection (OpenAPI)',
  'import.batch.typeCollection': 'Collection',
  'import.batch.typeHttpEnv': 'HTTP Env',
  'import.batch.typeOpenApiEnv': 'OpenAPI Env',
  'import.batch.typeEnvironment': 'Environment',
  'import.batch.typePerfReport': 'Perf Report',
  'import.batch.typeFuncReport': 'Func Report',
  'import.batch.typeChainReport': 'Chain Report',
  'import.batch.typeInvalid': 'Invalid',
  'import.batch.statusImported': 'Imported',
  'import.batch.statusSkipped': 'Skipped',
  'import.batch.statusAlreadyExists': 'Already exists',
  'import.batch.skippedExampleSingle': '{count} invalid example skipped',
  'import.batch.skippedExamplePlural': '{count} invalid examples skipped',
  'import.batch.warningSingle': '{count} warning',
  'import.batch.warningPlural': '{count} warnings',
  'import.batch.conflictsHint':
    'Items marked "Already exists" will prompt you to Skip, Import as Copy, or Replace during import.',
  'import.batch.importingAndSyncing': 'Importing & Syncing...',
  'import.batch.importSelectedCount': 'Import Selected ({count})',

  'import.main.title': 'Import Files, Reports & Requests',
  'import.main.subtitle':
    'Import Postman, Swagger/OpenAPI, HTTP files, Environments, Reports, or cURL',
  'import.main.tabFiles': 'Collection, OpenAPI, HTTP, Env, or Report',
  'import.main.tabCurl': 'cURL Command',
  'import.main.dropzoneTitle': 'Choose or drag .json, .yaml, .yml, .http, or .rest files',
  'import.main.dropzoneSubtitle':
    'Supports Postman JSON, Swagger 2.0 / OpenAPI 3.x (JSON/YAML), .http / .rest, http-client.env.json, and reports',
  'import.main.pasteJsonLabel':
    'Or paste JSON, YAML (Swagger/OpenAPI), or .http / .rest content directly:',
  'import.main.pasteJsonPlaceholder':
    'Paste Postman JSON, Swagger/OpenAPI (JSON or YAML), http-client.env.json, report JSON, or .http/.rest requests.',
  'import.main.pasteCurlLabel':
    'Paste raw cURL command from terminal, DevTools, or documentation:',
  'import.main.importJsonButton': 'Import JSON File',
  'import.main.importToTabButton': 'Import to Tab',

  // ExportModal
  'export.previewTruncated':
    '... (preview truncated; Save File & Copy use the full output)',
  'export.errors.previewFailed': 'Failed to generate export preview.',
  'export.errors.clipboardFailed': 'Clipboard copy failed.',
  'export.errors.saveFailed': 'Failed to save export file.',
  'export.titles.collection': 'Export Collection: {name}',
  'export.titles.folder': 'Export Folder: {name}',
  'export.titles.request': 'Export Request: {name}',
  'export.titles.environment': 'Export Environment: {name}',
  'export.closeAriaLabel': 'Close export modal',
  'export.formatLabel': 'Format:',
  'export.formatPostmanCollection': 'Postman v2.1 (.json)',
  'export.formatHttpFile': 'HTTP File (.http / .rest)',
  'export.formatPostmanEnv': 'Postman Environment (.json)',
  'export.formatHttpEnv': 'HTTP Client Env (http-client.env.json)',
  'export.extensionLabel': 'Extension:',
  'export.includeVariables': 'Include @var variables',
  'export.folderHeaders': 'Folder headers',
  'export.includeDescriptions': 'Include descriptions',
  'export.includeAllEnvs':
    'Include all {count} workspace environments in <code>http-client.env.json</code>',
  'export.redactSecrets': 'Redact secrets (<code>&lt;REDACTED&gt;</code>)',
  'export.securitySafeguard':
    'Security safeguard: only <strong>initial values</strong> are exported. Local <code>current</code> secret values are never written to exported files.',
  'export.previewHeading': 'Preview',
  'export.previewStats': '{lines} lines · {kb} KB',
  'export.emptyPreview': '// Empty output',
  'export.saving': 'Saving...',
  'export.saveFile': 'Save File',
} as const;
