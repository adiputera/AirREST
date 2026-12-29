import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { findIosInfoPlistPaths, updateVersionTargets } from './bump-desktop-version.mjs';

function buildProjectYml(version) {
  return [
    'targets:',
    '  sample-app_iOS:',
    '    info:',
    '      path: sample-app_iOS/Info.plist',
    '      properties:',
    `        CFBundleShortVersionString: ${version}`,
    `        CFBundleVersion: "${version}"`,
    '',
  ].join('\n');
}

function buildInfoPlist(version) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0">',
    '<dict>',
    '\t<key>CFBundleShortVersionString</key>',
    `\t<string>${version}</string>`,
    '\t<key>CFBundleVersion</key>',
    `\t<string>${version}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

function writeFixture(rootDir, version, extraFiles = {}) {
  const files = {
    'package.json': JSON.stringify({ name: 'airrest', version }),
    'apps/extension/package.json': JSON.stringify({ name: 'airrest-extension', version }),
    'apps/extension/public/manifest.json': JSON.stringify({ manifest_version: 3, version }),
    'apps/hub/package.json': JSON.stringify({ name: 'airrest-hub', version }),
    'apps/native/package.json': JSON.stringify({ name: 'airrest-desktop', version }),
    'apps/native/src-tauri/tauri.conf.json': JSON.stringify({ version }),
    'packages/common/package.json': JSON.stringify({ name: '@airrest/common', version }),
    'apps/native/src-tauri/Cargo.toml': `[package]\nversion = "${version}"\n`,
    'README.md': `[![Version](https://img.shields.io/badge/Version-${version}-blue.svg)](CHANGELOG.md)\n`,
    'packages/common/src/lib/postman.ts': `export const metadata = { _postman_exported_using: 'AirREST/${version}' };\n`,
    ...extraFiles,
  };

  for (const [relativePath, content] of Object.entries(files)) {
    const filePath = path.join(rootDir, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
}

test('version bumper updates prerelease badge and all release metadata in an isolated fixture', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airrest-version-bumper-'));
  try {
    writeFixture(rootDir, '1.3.5-beta.1');

    updateVersionTargets('1.3.5-beta.2', rootDir);

    const rootPackage = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const hubPackage = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps/hub/package.json'), 'utf8'));
    assert.equal(rootPackage.version, '1.3.5-beta.2');
    assert.equal(hubPackage.version, '1.3.5-beta.2');
    assert.match(fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8'), /Version-1\.3\.5-beta\.2-blue\.svg/);
    assert.match(fs.readFileSync(path.join(rootDir, 'packages/common/src/lib/postman.ts'), 'utf8'), /AirREST\/1\.3\.5-beta\.2/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('version bumper updates iOS project.yml and generically discovered *_iOS/Info.plist files', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airrest-version-bumper-ios-'));
  try {
    writeFixture(rootDir, '1.29.0', {
      'apps/native/src-tauri/gen/apple/project.yml': buildProjectYml('1.29.0'),
      'apps/native/src-tauri/gen/apple/custom-app_iOS/Info.plist': buildInfoPlist('1.29.0'),
      'apps/native/src-tauri/gen/apple/other-dir/Info.plist': buildInfoPlist('1.29.0'),
    });

    const appleDir = path.join(rootDir, 'apps/native/src-tauri/gen/apple');
    assert.deepEqual(findIosInfoPlistPaths(appleDir), [
      path.join(appleDir, 'custom-app_iOS/Info.plist'),
    ]);

    updateVersionTargets('1.30.0-beta.1', rootDir);

    const projectYml = fs.readFileSync(path.join(appleDir, 'project.yml'), 'utf8');
    assert.match(projectYml, /CFBundleShortVersionString: 1\.30\.0-beta\.1/);
    assert.match(projectYml, /CFBundleVersion: "1\.30\.0-beta\.1"/);

    const customInfoPlist = fs.readFileSync(path.join(appleDir, 'custom-app_iOS/Info.plist'), 'utf8');
    assert.match(customInfoPlist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.30\.0-beta\.1<\/string>/);
    assert.match(customInfoPlist, /<key>CFBundleVersion<\/key>\s*<string>1\.30\.0-beta\.1<\/string>/);

    const ignoredInfoPlist = fs.readFileSync(path.join(appleDir, 'other-dir/Info.plist'), 'utf8');
    assert.match(ignoredInfoPlist, /<string>1\.29\.0<\/string>/);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('version bumper preserves quoting styles and skips missing iOS directory cleanly', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airrest-version-bumper-ios-quotes-'));
  try {
    writeFixture(rootDir, '1.29.0');
    assert.doesNotThrow(() => updateVersionTargets('1.29.1', rootDir));

    const projectYmlPath = path.join(rootDir, 'apps/native/src-tauri/gen/apple/project.yml');
    fs.mkdirSync(path.dirname(projectYmlPath), { recursive: true });
    fs.writeFileSync(
      projectYmlPath,
      "        CFBundleShortVersionString: '1.29.1'\n        CFBundleVersion: \"1.29.1\"\n"
    );

    updateVersionTargets('2.0.0', rootDir);

    const updated = fs.readFileSync(projectYmlPath, 'utf8');
    assert.equal(updated, "        CFBundleShortVersionString: '2.0.0'\n        CFBundleVersion: \"2.0.0\"\n");
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});
