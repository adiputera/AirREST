export const environmentEnMessages = {
  // EnvironmentPermissionModal & shared role labels
  'environment.permission.roleReaderTitle': '🟢 All Members (Reader+)',
  'environment.permission.roleReaderDesc': 'Accessible to all members assigned to this project.',
  'environment.permission.roleContributorTitle': '🟡 Contributor+',
  'environment.permission.roleContributorDesc':
    'Restricted to Contributors, Maintainers, and Admins.',
  'environment.permission.roleMaintainerTitle': '🔵 Maintainer+',
  'environment.permission.roleMaintainerDesc': 'Restricted to Maintainers and Admins.',
  'environment.permission.roleAdminTitle': '🔴 Admin Only',
  'environment.permission.roleAdminDesc':
    'Restricted strictly to Project Admins and Superadmins.',
  'environment.permission.title': 'Environment Permission',
  'environment.permission.description':
    'Configure the minimum project role required to view and sync <strong>"{name}"</strong>.',
  'environment.permission.higherRoleTooltip': 'Higher role required to assign {role}',
  'environment.permission.saveButton': 'Save Permission',

  // EnvironmentOccModal
  'environment.occ.title': 'Environment changed on the server',
  'environment.occ.description':
    'Review both versions before choosing which one to keep. A newer server edit can still reject an overwrite.',
  'environment.occ.serverVersion': 'Server version',
  'environment.occ.localDraft': 'Local draft',
  'environment.occ.discardAndPull': 'Discard Local Changes & Pull Server',
  'environment.occ.overwriteWithDraft': 'Overwrite Server with Local Draft',

  // EnvironmentConflictModal
  'environment.conflict.defaultName': 'Environment',
  'environment.conflict.title': 'Environment Already Exists',
  'environment.conflict.subtitle':
    'An environment named <strong>"{name}"</strong> already exists in your workspace.',
  'environment.conflict.variableDifferences': 'Variable Differences',
  'environment.conflict.changesDetectedSingle': '({count} change detected)',
  'environment.conflict.changesDetectedPlural': '({count} changes detected)',
  'environment.conflict.addedBadgeCount': '+{count} Added',
  'environment.conflict.modifiedBadgeCount': '~{count} Modified',
  'environment.conflict.removedBadgeCount': '-{count} Removed',
  'environment.conflict.sameBadgeCount': '{count} Same',
  'environment.conflict.allIdentical':
    'All {count} variables are identical between existing and incoming environment.',
  'environment.conflict.addedTag': '+ Added',
  'environment.conflict.modifiedTag': '~ Modified',
  'environment.conflict.removedTag': '- Removed',
  'environment.conflict.emptyValue': 'empty',
  'environment.conflict.disabledTag': '(disabled)',
  'environment.conflict.stateEnabled': 'enabled',
  'environment.conflict.stateDisabled': 'disabled',
  'environment.conflict.importAsCopyTitle': 'Import as Copy',
  'environment.conflict.importAsCopyDescription':
    'Imports as a new environment named <strong>"{name}"</strong>. Existing environment is kept intact.',
  'environment.conflict.replaceTitle': 'Replace Environment',
  'environment.conflict.replaceDescription':
    'Replaces <strong>"{name}"</strong> in-place. Variable values will be updated and synced.',
  'environment.conflict.replaceButton': 'Replace',

  // EnvironmentModal
  'environment.modal.importedSingle': 'Environment "{name}" imported!',
  'environment.modal.importedMulti': 'Imported {count} environments!',
  'environment.modal.importFailed': 'Failed to import environment file.',
  'environment.modal.pastePromptError':
    'Please paste Postman environment JSON or http-client.env.json first.',
  'environment.modal.invalidFormatError':
    'Invalid Postman environment or http-client.env.json format.',
  'environment.modal.importedAsCopy': 'Environment "{name}" imported as copy!',
  'environment.modal.copyFailed': 'Failed to import environment as copy.',
  'environment.modal.replacedSuccess': 'Environment "{name}" replaced successfully!',
  'environment.modal.replaceFailed': 'Failed to replace environment.',
  'environment.modal.title': 'Environments',
  'environment.modal.activeBadge': 'Active',
  'environment.modal.importTitle': 'Import Postman Environment (.json)',
  'environment.modal.createTitle': 'Create Environment',
  'environment.modal.namePlaceholder': 'Environment name...',
  'environment.modal.accessPrefix': 'Access:',
  'environment.modal.changeButton': 'Change',
  'environment.modal.createButton': 'Create',
  'environment.modal.adminTitle': 'Admin only access',
  'environment.modal.adminShort': 'Admin',
  'environment.modal.maintainerTitle': 'Maintainer and Admin access',
  'environment.modal.maintainerShort': 'Maintainer',
  'environment.modal.contributorTitle': 'Contributor, Maintainer, and Admin access',
  'environment.modal.contributorShort': 'Contrib+',
  'environment.modal.duplicateAriaLabel': 'Duplicate {name}',
  'environment.modal.duplicateTitle': 'Duplicate Environment',
  'environment.modal.importFileButton': 'Import File',
  'environment.modal.pasteJsonButton': 'Paste JSON',
  'environment.modal.activeEnvironmentButton': 'Active Environment',
  'environment.modal.setAsActiveButton': 'Set as Active',
  'environment.modal.accessNoPermTitle':
    'Maintainer or Admin access required to change access restrictions',
  'environment.modal.accessReadOnlyTitle':
    'Higher permission required to edit this restricted environment',
  'environment.modal.accessChangeTitle': 'Change minimum required role',
  'environment.modal.readOnlyBadge': 'Read Only',
  'environment.modal.selectEnvironment': 'Select an environment',
  'environment.modal.duplicateNoPermTitle':
    'Higher permission required to duplicate this restricted environment',
  'environment.modal.duplicateButton': 'Duplicate',
  'environment.modal.exportTitle':
    'Export Environment (Postman JSON or http-client.env.json)',
  'environment.modal.exportButton': 'Export',
  'environment.modal.deleteNoPermTitle': 'Insufficient permission to delete environment',
  'environment.modal.deleteReadOnlyTitle':
    'Higher permission required to delete this restricted environment',
  'environment.modal.deleteTitle': 'Delete Environment',
  'environment.modal.pasteModalPrompt':
    'Paste Postman Environment or http-client.env.json:',
  'environment.modal.importEnvironmentButton': 'Import Environment',
  'environment.modal.valuesLegend':
    '<initial>Initial Value</initial> syncs to cloud. <current>Current Value</current> is local to this session (used in requests & scripts, never pushed upstream).',
  'environment.modal.resetAllSuccess': 'Reset all current values to initial values',
  'environment.modal.resetAllTitle':
    'Reset all current values in this environment to their initial values',
  'environment.modal.resetAllButton': 'Reset All',
  'environment.modal.persistAllSuccess':
    'Persisted all current values to initial values and synced to cloud',
  'environment.modal.readOnlyCloudTitle': 'Read only in cloud scope',
  'environment.modal.persistAllTitle':
    'Copy all current values to initial values and sync to cloud',
  'environment.modal.persistAllButton': 'Persist All',
  'environment.modal.readOnlyShort': 'Read only',
  'environment.modal.addVariableButton': 'Add Variable',
  'environment.modal.tableUse': 'Use',
  'environment.modal.tableVariableName': 'Variable Name',
  'environment.modal.tableInitialValue': 'Initial Value',
  'environment.modal.syncedToCloudBadge': 'Synced to Cloud',
  'environment.modal.tableCurrentValue': 'Current Value',
  'environment.modal.localSessionBadge': 'Local Session',
  'environment.modal.tableActions': 'Actions',
  'environment.modal.keyPlaceholder': 'e.g. baseUrl',
  'environment.modal.initialPlaceholder': 'e.g. https://api.example.com',
  'environment.modal.saveVarTitle': 'Save variable (syncs to cloud) [Enter]',
  'environment.modal.noUnsavedChangesTitle': 'No unsaved changes',
  'environment.modal.saveVarAriaLabel': 'Save variable',
  'environment.modal.cancelChangesTitle': 'Cancel changes [Esc]',
  'environment.modal.cancelChangesAriaLabel': 'Cancel changes',
  'environment.modal.hardcodedLeakWarning':
    'Hardcoded {label} in Initial Value may sync/export — keep secrets in Current Value.',
  'environment.modal.sensitiveTeamWarning':
    'Sensitive key in Team Initial Value syncs with collaborators — keep personal secrets in Current Value.',
  'environment.modal.currentPlaceholder': 'Local value...',
  'environment.modal.resetRowTitle': 'Reset Current Value to Initial Value',
  'environment.modal.persistRowTitle':
    'Persist Current Value to Initial Value (syncs to cloud)',
  'environment.modal.deleteVarTitle': 'Delete variable',
  'environment.modal.variableCountSingle': '{count} variable',
  'environment.modal.variableCountPlural': '{count} variables',
  'environment.modal.doneButton': 'Done',
  'environment.modal.emptyTitle': 'No environments in this workspace',
  'environment.modal.emptyReadOnlyHint':
    'Ask a contributor, maintainer, or admin to add an environment to this project.',
  'environment.modal.emptyHint':
    'Create a new environment or import a Postman / http-client.env.json file to get started.',
  'environment.modal.newEnvironmentButton': 'New Environment',
  'environment.modal.unsavedTitle': 'Unsaved Variable Changes',
  'environment.modal.unsavedActionClosing': 'closing',
  'environment.modal.unsavedActionSwitching': 'switching environments',
  'environment.modal.unsavedPrompt':
    'You have unsaved changes to environment variables in <strong>"{name}"</strong>. Do you want to save or discard these changes before {action}?',
  'environment.modal.untitledVar': 'Untitled',
  'environment.modal.discardButton': 'Discard',
  'environment.modal.saveChangesButton': 'Save Changes',
  'environment.modal.deleteConfirmTitle': 'Delete Environment',
  'environment.modal.deleteConfirmMessage':
    'Are you sure you want to delete environment <strong>"{name}"</strong>? All variables defined in this environment will be permanently removed.',
  'environment.modal.deleteConfirmAction': 'Delete Environment',
  'environment.modal.newEnvironmentDefaultName': 'New Environment',
  'environment.modal.copyDefaultName': 'Copy',
  'environment.modal.targetWorkspaceFallback': 'target workspace',
  'environment.modal.duplicatedSameScope': 'Environment "{name}" duplicated!',
  'environment.modal.duplicatedCrossScope': 'Environment "{name}" duplicated to {target}!',
} as const;
