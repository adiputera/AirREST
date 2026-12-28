import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function loadJwtModule() {
  const source = fs.readFileSync(new URL('../packages/common/src/lib/jwt.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(
    compiled,
    { exports, atob, btoa, console, JSON },
    { filename: 'packages/common/src/lib/jwt.ts' }
  );
  return exports;
}

test('Collection Permission: Modal exists and renders expected role options', () => {
  for (const filePath of [
    'packages/common/src/components/CollectionPermissionModal.tsx',
  ]) {
    const content = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');

    // Verify modal component exists
    assert.match(content, /export const CollectionPermissionModal/, `${filePath} must export CollectionPermissionModal`);

    // Verify 4 roles are defined
    assert.match(content, /role:\s*'reader'/);
    assert.match(content, /role:\s*'contributor'/);
    assert.match(content, /role:\s*'maintainer'/);
    assert.match(content, /role:\s*'admin'/);

    // Verify clean titles via catalog without production or restricted descriptions
    assert.match(content, /titleKey:\s*'environment\.permission\.roleMaintainerTitle'/);
    assert.match(content, /titleKey:\s*'environment\.permission\.roleAdminTitle'/);
    const envLocaleSrc = fs.readFileSync(
      new URL('../packages/common/src/i18n/locales/en/environment.ts', import.meta.url),
      'utf8'
    );
    assert.match(envLocaleSrc, /🔵 Maintainer\+/);
    assert.match(envLocaleSrc, /🔴 Admin Only/);
    assert.doesNotMatch(envLocaleSrc, /Production \/ Release/);
    assert.doesNotMatch(envLocaleSrc, /Admin Only \(Restricted\)/);

    // Verify updateCollectionPermission is invoked
    assert.match(content, /updateCollectionPermission\(collection\.id,\s*selectedRole\)/);
  }
});

test('Collection Permission: Sidebar integrates Permission option in 3-dots menu', () => {
  for (const filePath of [
    'packages/common/src/components/Sidebar.tsx',
  ]) {
    const content = [
      fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8'),
      fs.readFileSync(new URL('../packages/common/src/components/sidebar/CollectionTreeCard.tsx', import.meta.url), 'utf8'),
      fs.readFileSync(new URL('../packages/common/src/components/sidebar/SidebarModals.tsx', import.meta.url), 'utf8'),
    ].join('\n');

    // Verify canManageCollectionPermission calculation
    assert.match(content, /canManageCollectionPermission\s*=\s*isProjectScope\s*&&\s*\(isProjectAdmin\s*\|\|\s*isProjectMaintainer\)/);

    // Verify 3-dots menu has Permission option
    const workspaceLocale = fs.readFileSync(
      new URL('../packages/common/src/i18n/locales/en/workspace.ts', import.meta.url),
      'utf8',
    );
    assert.match(content, /canManageCollectionPermission\s*&&/);
    assert.match(content, /setCollectionForPermission\(col\)/);
    assert.match(content, /<span>\{t\('sidebar\.menu\.permission'\)\}<\/span>/);
    assert.match(workspaceLocale, /'sidebar\.menu\.permission':\s*'Permission'/);

    // Verify CollectionPermissionModal is rendered
    assert.match(content, /<CollectionPermissionModal[\s\S]*?collection=\{collectionForPermission\}/);
  }
});

test('Collection Permission: store and cloudApi support updating min_role', () => {
  for (const filePath of [
    'packages/common/src/store/slices/collection/collectionLifecycleSlice.ts',
  ]) {
    const content = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');
    assert.match(content, /updateCollectionPermission:\s*async\s*\(collectionId,\s*minRole\)/);
    assert.match(content, /updateScopeCollectionPermission/);
  }

  for (const filePath of [
    'packages/common/src/lib/cloudApi/collections.ts',
  ]) {
    const content = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');
    assert.match(content, /export async function updateScopeCollectionPermission/);
    assert.match(content, /fetchWithAuth\(`\/api\/v1\/collections\/\$\{collectionId\}`/);
    assert.match(content, /method:\s*'PUT'/);
    assert.match(content, /min_role:\s*minRole/);
  }
});

test('Environment Permission: Modal exists and replaces plain dropdown in EnvironmentModal', () => {
  for (const filePath of [
    'packages/common/src/components/EnvironmentPermissionModal.tsx',
  ]) {
    const content = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');

    // Verify modal component exists
    assert.match(content, /export const EnvironmentPermissionModal/, `${filePath} must export EnvironmentPermissionModal`);

    // Verify 4 roles are defined
    assert.match(content, /role:\s*'reader'/);
    assert.match(content, /role:\s*'contributor'/);
    assert.match(content, /role:\s*'maintainer'/);
    assert.match(content, /role:\s*'admin'/);

    // Verify clean titles via catalog without production or restricted descriptions
    assert.match(content, /titleKey:\s*'environment\.permission\.roleMaintainerTitle'/);
    assert.match(content, /titleKey:\s*'environment\.permission\.roleAdminTitle'/);
    const envLocaleSrc = fs.readFileSync(
      new URL('../packages/common/src/i18n/locales/en/environment.ts', import.meta.url),
      'utf8'
    );
    assert.match(envLocaleSrc, /🔵 Maintainer\+/);
    assert.match(envLocaleSrc, /🔴 Admin Only/);
    assert.doesNotMatch(envLocaleSrc, /Production \/ Release/);
    assert.doesNotMatch(envLocaleSrc, /Admin Only \(Restricted\)/);
  }

  for (const filePath of [
    'packages/common/src/components/EnvironmentModal.tsx',
  ]) {
    const content = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');

    // Verify EnvironmentPermissionModal is imported and mounted
    assert.match(content, /import\s*\{\s*EnvironmentPermissionModal\s*\}\s*from\s*'\.\/EnvironmentPermissionModal'/);
    assert.match(content, /<EnvironmentPermissionModal/);

    // Verify button opens permission modal instead of native select dropdown
    assert.match(content, /onClick=\{\(\)\s*=>\s*setIsPermModalOpen\(true\)\}/);
    assert.doesNotMatch(content, /<select[^>]*value=\{currentEnv\.minRole/);

    // Verify Environment min_role gate matches backend CanModifyMinRole (maintainer/admin only)
    assert.match(content, /canManageEnvPermission\s*=\s*isProjectScope\s*&&\s*canModifyMinRole\(/);
    assert.match(content, /disabled=\{isEnvReadOnly\s*\|\|\s*!canManageEnvPermission\}/);
    assert.match(content, /\{canManageEnvPermission\s*&&\s*\(/);
  }
});

test('Environment Permission: store slice and jwt helper enforce maintainer+ for min_role changes', () => {
  const jwt = loadJwtModule();
  assert.equal(typeof jwt.canModifyMinRole, 'function');

  const contributorScope = { type: 'project', role: 'contributor', permissions: ['env:read', 'env:write', 'collection:read', 'collection:write'] };
  const maintainerScope = { type: 'project', role: 'maintainer', permissions: ['env:read', 'env:write', 'env:delete', 'collection:read', 'collection:write', 'collection:delete', 'collection:move'] };
  const adminScope = { type: 'project', role: 'admin', permissions: ['*'] };
  const readerScope = { type: 'project', role: 'reader', permissions: ['env:read', 'collection:read'] };

  assert.equal(jwt.canModifyMinRole(readerScope, 'cloud', 'user'), false);
  assert.equal(jwt.canModifyMinRole(contributorScope, 'cloud', 'user'), false);
  assert.equal(jwt.canModifyMinRole(maintainerScope, 'cloud', 'user'), true);
  assert.equal(jwt.canModifyMinRole(adminScope, 'cloud', 'user'), true);
  // Superadmin always bypasses project restrictions
  assert.equal(jwt.canModifyMinRole(contributorScope, 'cloud', 'superadmin'), true);
  // Non-project scopes are unrestricted
  assert.equal(jwt.canModifyMinRole({ type: 'workspace' }, 'cloud', 'user'), true);
  assert.equal(jwt.canModifyMinRole(contributorScope, 'offline', 'user'), true);

  const sliceContent = fs.readFileSync(
    new URL('../packages/common/src/store/slices/environmentSlice.ts', import.meta.url),
    'utf8'
  );
  assert.match(sliceContent, /canModifyMinRole\(cloudConfig\.activeScope,\s*workspaceMode,\s*cloudConfig\.user\?\.role\)/);
  assert.match(sliceContent, /updates\.minRole\s*!==\s*\(env\.minRole\s*\|\|\s*'reader'\)/);
});
