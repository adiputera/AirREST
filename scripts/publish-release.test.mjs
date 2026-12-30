import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildReleasePayload,
  createReleaseTokenProvider,
  publishReleasePayload,
  signReleasePublisherJWT,
} from './publish-release.mjs';

const VALID_SIG = Buffer.from(
  'untrusted comment: minisign signature\nRWQ123456\ntrusted comment: timestamp:1700000000\nsigdata==',
  'utf8',
).toString('base64');

test('buildReleasePayload classifies multi-OS installers, macOS dmg/app split, and Android APKs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airrest-release-'));
  try {
    const files = {
      'win/AirREST_1.25.1_x64-setup.exe': 'exe-bytes',
      'win/AirREST_1.25.1_x64-setup.exe.sig': VALID_SIG,
      'mac/AirREST_1.25.1_aarch64.dmg': 'dmg-arm-bytes',
      'mac/AirREST_aarch64.app.tar.gz': 'tar-arm-bytes',
      'mac/AirREST_aarch64.app.tar.gz.sig': VALID_SIG,
      'linux/AirREST_1.25.1_amd64.AppImage': 'appimage-bytes',
      'linux/AirREST_1.25.1_amd64.AppImage.sig': VALID_SIG,
      'linux/AirREST_1.25.1_amd64.deb': 'deb-bytes',
      'linux/AirREST_1.25.1_amd64.deb.sig': VALID_SIG,
      'android/airrest-1.25.1-android-arm64.apk': 'apk-arm64-bytes',
      'android/custom-client-1.25.1-X86_64.APK': 'apk-x86_64-bytes',
      'android/my-app_armeabi-v7a.apk': 'apk-armv7-bytes',
      'android/unclassified.apk': 'apk-no-arch-bytes',
    };
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }

    const payload = buildReleasePayload({ dir, version: 'v1.25.1', notes: 'Release notes' });
    assert.equal(payload.version, '1.25.1');
    assert.equal(payload.published_by, 'ci');
    assert.equal(payload.activate, true);
    assert.equal(payload.mode, 'upsert');
    assert.equal(payload.assets.length, 8);

    const replacePayload = buildReleasePayload({ dir, version: 'v1.25.1', notes: 'Release notes', mode: 'REPLACE' });
    assert.equal(replacePayload.mode, 'replace');
    assert.throws(() => buildReleasePayload({ dir, version: 'v1.25.1', notes: 'Release notes', mode: 'append' }), /expected upsert or replace/);

    const byType = Object.fromEntries(payload.assets.map((a) => [`${a.platform}:${a.installer_type}`, a]));
    assert.equal(byType['windows-x86_64:nsis'].storage_path, 'releases/v1.25.1/AirREST_1.25.1_x64-setup.exe');
    assert.equal(byType['windows-x86_64:nsis'].is_updater_artifact, true);
    assert.equal(byType['darwin-aarch64:app'].is_updater_artifact, true);
    assert.equal(byType['darwin-aarch64:app'].is_download_visible, true);
    assert.equal(byType['darwin-aarch64:dmg'].is_updater_artifact, false);
    assert.equal(byType['darwin-aarch64:dmg'].is_download_visible, true);
    assert.equal(byType['linux-x86_64:deb'].is_updater_artifact, true);
    assert.equal(byType['android-arm64:apk'].is_updater_artifact, false);
    assert.equal(byType['android-arm64:apk'].file_name, 'airrest-1.25.1-android-arm64.apk');
    assert.equal(byType['android-x86_64:apk'].file_name, 'custom-client-1.25.1-X86_64.APK');
    assert.equal(byType['android-armeabi-v7a:apk'].file_name, 'my-app_armeabi-v7a.apk');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('publishReleasePayload retries transient 5xx and sends X-Release-Token', async () => {
  let attempts = 0;
  let capturedHeaders = null;
  const result = await publishReleasePayload({
    apiBaseUrl: 'https://hub.example.com/',
    releaseToken: 'secret-token',
    payload: { version: '1.25.1', notes: '', activate: true, assets: [] },
    fetchImpl: async (url, init) => {
      attempts++;
      capturedHeaders = init.headers;
      assert.equal(url, 'https://hub.example.com/api/v1/internal/releases');
      if (attempts === 1) {
        return new Response('temporary error', { status: 503 });
      }
      return new Response(JSON.stringify({ success: true, data: { id: 'rel-123' } }), { status: 201 });
    },
  });
  assert.equal(attempts, 2);
  assert.equal(capturedHeaders['X-Release-Token'], 'secret-token');
  assert.equal(result.data.id, 'rel-123');
});

test('signReleasePublisherJWT signs verifiable HS256 and EdDSA short-lived tokens', () => {
  const secret = 'release-hs256-secret-0123456789abcdef';
  const now = 1_700_000_000;
  const hsToken = signReleasePublisherJWT({
    alg: 'hs256',
    secret,
    subject: 'ci-runner',
    ttlSeconds: 300,
    nowSeconds: now,
  });
  const [hsHeaderB64, hsPayloadB64, hsSigB64] = hsToken.split('.');
  const hsHeader = JSON.parse(Buffer.from(hsHeaderB64, 'base64url').toString('utf8'));
  const hsPayload = JSON.parse(Buffer.from(hsPayloadB64, 'base64url').toString('utf8'));
  assert.equal(hsHeader.alg, 'HS256');
  assert.equal(hsPayload.iss, 'airrest-release-ci');
  assert.equal(hsPayload.aud, 'airrest-release-publisher');
  assert.equal(hsPayload.sub, 'ci-runner');
  assert.equal(hsPayload.iat, now);
  assert.equal(hsPayload.exp, now + 300);
  const expectedSig = crypto.createHmac('sha256', secret).update(`${hsHeaderB64}.${hsPayloadB64}`).digest('base64url');
  assert.equal(hsSigB64, expectedSig);

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const escapedPrivPem = privPem.replace(/\n/g, '\\n');
  const edToken = signReleasePublisherJWT({
    alg: 'EdDSA',
    privateKey: escapedPrivPem,
    subject: 'github-actions',
    ttlSeconds: 240,
    nowSeconds: now,
  });
  const [edHeaderB64, edPayloadB64, edSigB64] = edToken.split('.');
  const edHeader = JSON.parse(Buffer.from(edHeaderB64, 'base64url').toString('utf8'));
  const edPayload = JSON.parse(Buffer.from(edPayloadB64, 'base64url').toString('utf8'));
  assert.equal(edHeader.alg, 'EdDSA');
  assert.equal(edPayload.sub, 'github-actions');
  assert.equal(edPayload.exp - edPayload.iat, 240);
  const verified = crypto.verify(
    null,
    Buffer.from(`${edHeaderB64}.${edPayloadB64}`),
    publicKey,
    Buffer.from(edSigB64, 'base64url'),
  );
  assert.equal(verified, true);

  assert.throws(() => signReleasePublisherJWT({ alg: 'HS256', secret, ttlSeconds: 901 }), /between 60 and 900/);
  assert.throws(() => signReleasePublisherJWT({ alg: 'RS256', secret }), /Unsupported/);
});

test('publishReleasePayload mints a fresh JWT on retry and auto mode prioritizes JWT over static', async () => {
  let clock = 1_700_000_000;
  const provider = createReleaseTokenProvider({
    mode: 'auto',
    staticToken: 'legacy-static-token',
    jwtAlg: 'HS256',
    jwtSecret: 'release-hs256-secret-0123456789abcdef',
    nowFn: () => clock++,
  });

  const seenTokens = [];
  await publishReleasePayload({
    apiBaseUrl: 'https://hub.example.com',
    getReleaseToken: provider,
    payload: { version: '1.25.1', notes: '', activate: true, assets: [] },
    fetchImpl: async (_url, init) => {
      seenTokens.push(init.headers['X-Release-Token']);
      if (seenTokens.length === 1) {
        return new Response('retry', { status: 502 });
      }
      return new Response(JSON.stringify({ success: true, data: { id: 'ok' } }), { status: 201 });
    },
  });
  assert.equal(seenTokens.length, 2);
  assert.notEqual(seenTokens[0], 'legacy-static-token');
  assert.notEqual(seenTokens[0], seenTokens[1]);
});
