#!/usr/bin/env node
/**
 * Zero-dependency in-memory OAuth 2.0 + AWS Signature v4 mock verification server
 * for manually testing AirREST flows (Header, Query Presign, PKCE, Implicit, Refresh, 401 Retry).
 *
 * Usage:
 *   npm run mock:auth
 *   PORT=8787 node scripts/mock/mock-auth-server.mjs
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';

// Default test credentials (also editable via env vars)
const OAUTH_CLIENT_ID = process.env.OAUTH_CLIENT_ID || 'airrest-client';
const OAUTH_CLIENT_SECRET = process.env.OAUTH_CLIENT_SECRET || 'airrest-secret';

const AWS_ACCOUNTS = new Map([
  [
    process.env.AWS_ACCESS_KEY || 'AKIDEXAMPLE',
    {
      secretKey: process.env.AWS_SECRET_KEY || 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      // Optional: if request includes X-Amz-Security-Token, matching value is accepted
      expectedSessionToken: process.env.AWS_SESSION_TOKEN || 'SESSION_TOKEN_EXAMPLE',
    },
  ],
]);

// In-memory state (resets on restart)
const authCodes = new Map();
const issuedTokens = new Map(); // accessToken -> tokenRecord
const refreshTokens = new Map(); // refreshToken -> tokenRecord
const recentLogs = [];

function addLog(entry) {
  recentLogs.unshift({ at: new Date().toISOString(), ...entry });
  if (recentLogs.length > 25) recentLogs.length = 25;
}

function randomHex(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function makeJwtIdToken(sub, scope, audience = OAUTH_CLIENT_ID) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: `http://${HOST}:${PORT}`,
      sub,
      aud: audience,
      scope,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const sig = crypto.createHmac('sha256', 'mock-oidc-signing-key').update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function issueTokenSet({ sub, scope, grantType, ttlSeconds = 3600, includeRefresh = true }) {
  const accessToken = `at_${grantType}_${randomHex(12)}`;
  const refreshToken = includeRefresh ? `rt_${randomHex(14)}` : undefined;
  const idToken = makeJwtIdToken(sub, scope);
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const record = {
    accessToken,
    refreshToken,
    idToken,
    tokenType: 'Bearer',
    scope,
    sub,
    grantType,
    expiresIn: ttlSeconds,
    expiresAt,
  };
  issuedTokens.set(accessToken, record);
  if (refreshToken) {
    refreshTokens.set(refreshToken, record);
  }
  return record;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function renderCallbackReceiptHtml({ title, subtitle, explicitUrl = '' }) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#1e293b;border:1px solid #334155;border-radius:14px;padding:24px;max-width:640px;width:92%}
h1{font-size:18px;margin:0 0 8px;color:#34d399}p{font-size:13px;color:#cbd5e1;margin:0 0 14px;line-height:1.5}
pre{background:#0f172a;border:1px solid #334155;border-radius:8px;padding:12px;font-size:12px;color:#38bdf8;white-space:pre-wrap;word-break:break-all;margin:0 0 12px}
button{background:#10b981;color:#022c22;border:none;border-radius:8px;padding:10px 14px;font-weight:600;font-size:13px;cursor:pointer}
.meta{margin-top:12px;font-size:12px;color:#94a3b8}</style></head><body>
<div class="card">
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(subtitle)}</p>
  <pre id="cbUrl"></pre>
  <button id="copyBtn" type="button">Copy Full Callback URL</button>
  <div id="parsedBox" class="meta"></div>
</div>
<script>
(function(){
  var url = ${JSON.stringify(explicitUrl)} || window.location.href;
  document.getElementById('cbUrl').textContent = url;
  var parsed = new URL(url);
  var out = [];
  parsed.searchParams.forEach(function(v, k){ out.push(k + ' = ' + v); });
  if (parsed.hash && parsed.hash.length > 1) {
    new URLSearchParams(parsed.hash.slice(1)).forEach(function(v, k){ out.push('#' + k + ' = ' + v); });
  }
  document.getElementById('parsedBox').textContent = out.length ? out.join(' | ') : 'No query or fragment parameters found.';
  document.getElementById('copyBtn').addEventListener('click', function(){
    navigator.clipboard && navigator.clipboard.writeText(url).then(function(){
      document.getElementById('copyBtn').textContent = 'Copied!';
      setTimeout(function(){ document.getElementById('copyBtn').textContent = 'Copy Full Callback URL'; }, 1500);
    });
  });
})();
</script>
</body></html>`;
}

// ---------- AWS SigV4 Verification Helpers ----------
function encodeSigV4Component(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function safeDecode(seg) {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function buildCanonicalUri(rawPathname, service) {
  const clean = rawPathname.startsWith('/') ? rawPathname : `/${rawPathname}`;
  if (clean === '/') return '/';
  const isS3 = service.toLowerCase() === 's3';
  const trailing = clean.endsWith('/');
  const segs = clean.slice(1).split('/');
  if (trailing && segs[segs.length - 1] === '') segs.pop();

  if (isS3) {
    return `/${segs.map((s) => encodeSigV4Component(safeDecode(s))).join('/')}${trailing ? '/' : ''}`;
  }

  const stack = [];
  let endsDot = false;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s === '' || s === '.') {
      if (i === segs.length - 1 && s === '.') endsDot = true;
      continue;
    }
    if (s === '..') {
      stack.pop();
      if (i === segs.length - 1) endsDot = true;
      continue;
    }
    endsDot = false;
    stack.push(encodeSigV4Component(encodeSigV4Component(safeDecode(s))));
  }
  if (stack.length === 0) return '/';
  return `/${stack.join('/')}${trailing || endsDot ? '/' : ''}`;
}

function buildCanonicalQueryString(entries) {
  if (entries.length === 0) return '';
  const enc = entries.map(([k, v]) => [encodeSigV4Component(k), encodeSigV4Component(v)]);
  enc.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return enc.map(([k, v]) => `${k}=${v}`).join('&');
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function hmacSha256(key, msg) {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

function verifyAwsSigV4(req, urlObj, bodyBuf) {
  const rawAuth = req.headers.authorization ? String(req.headers.authorization) : '';
  const isQueryMode = urlObj.searchParams.has('X-Amz-Algorithm');

  if (!rawAuth && !isQueryMode) {
    return { ok: false, status: 401, code: 'MissingAuthenticationToken', message: 'Missing Authorization header or X-Amz-Algorithm query parameter.' };
  }

  let accessKey = '';
  let dateStamp = '';
  let region = '';
  let service = '';
  let signedHeadersList = [];
  let receivedSig = '';
  let amzDate = '';
  let expiresSec = null;
  let securityToken = null;

  if (isQueryMode) {
    const alg = urlObj.searchParams.get('X-Amz-Algorithm');
    if (alg !== 'AWS4-HMAC-SHA256') {
      return { ok: false, status: 403, code: 'InvalidRequest', message: `Unsupported X-Amz-Algorithm: ${alg}` };
    }
    const cred = urlObj.searchParams.get('X-Amz-Credential') || '';
    const credParts = cred.split('/');
    if (credParts.length !== 5 || credParts[4] !== 'aws4_request') {
      return { ok: false, status: 403, code: 'InvalidCredential', message: `Malformed X-Amz-Credential: ${cred}` };
    }
    [accessKey, dateStamp, region, service] = credParts;
    amzDate = urlObj.searchParams.get('X-Amz-Date') || '';
    expiresSec = urlObj.searchParams.get('X-Amz-Expires') || '';
    signedHeadersList = (urlObj.searchParams.get('X-Amz-SignedHeaders') || '').split(';').filter(Boolean);
    receivedSig = urlObj.searchParams.get('X-Amz-Signature') || '';
    securityToken = urlObj.searchParams.get('X-Amz-Security-Token');
  } else {
    const match = /^AWS4-HMAC-SHA256\s+Credential=([^,\s]+),\s*SignedHeaders=([^,\s]+),\s*Signature=([a-f0-9]+)$/i.exec(rawAuth.trim());
    if (!match) {
      return { ok: false, status: 403, code: 'IncompleteSignature', message: 'Authorization header does not match AWS4-HMAC-SHA256 format.' };
    }
    const credParts = match[1].split('/');
    if (credParts.length !== 5 || credParts[4] !== 'aws4_request') {
      return { ok: false, status: 403, code: 'InvalidCredential', message: `Malformed Credential scope: ${match[1]}` };
    }
    [accessKey, dateStamp, region, service] = credParts;
    signedHeadersList = match[2].split(';').filter(Boolean);
    receivedSig = match[3].toLowerCase();
    amzDate = String(req.headers['x-amz-date'] || '');
    securityToken = req.headers['x-amz-security-token'] ? String(req.headers['x-amz-security-token']) : null;
  }

  const acct = AWS_ACCOUNTS.get(accessKey);
  if (!acct) {
    return {
      ok: false,
      status: 403,
      code: 'InvalidClientTokenId',
      message: `Unknown AccessKey "${accessKey}". Use "${Array.from(AWS_ACCOUNTS.keys())[0]}" or set AWS_ACCESS_KEY env.`,
    };
  }

  if (securityToken !== null && acct.expectedSessionToken && securityToken !== acct.expectedSessionToken) {
    return {
      ok: false,
      status: 403,
      code: 'ExpiredToken',
      message: `Unexpected Session Token. Expected "${acct.expectedSessionToken}" (or leave Session Token empty).`,
    };
  }

  if (!/^\d{8}T\d{6}Z$/.test(amzDate)) {
    return { ok: false, status: 403, code: 'InvalidRequest', message: `Invalid or missing X-Amz-Date: "${amzDate}"` };
  }

  const canonicalHeaderLines = [];
  for (const hName of [...signedHeadersList].sort()) {
    const lower = hName.toLowerCase();
    const rawVal = req.headers[lower];
    if (rawVal === undefined) {
      return { ok: false, status: 403, code: 'SignedHeaderMissing', message: `SignedHeaders includes "${lower}" which was not sent on the HTTP request.` };
    }
    const normalized = (Array.isArray(rawVal) ? rawVal.join(',') : String(rawVal)).trim().replace(/\s+/g, ' ');
    canonicalHeaderLines.push(`${lower}:${normalized}\n`);
  }

  const queryEntries = [];
  urlObj.searchParams.forEach((v, k) => {
    if (isQueryMode && k.toLowerCase() === 'x-amz-signature') return;
    queryEntries.push([k, v]);
  });

  const computedBodyHash = sha256Hex(bodyBuf);
  let payloadHash;
  if (isQueryMode) {
    const explicitSha = req.headers['x-amz-content-sha256'] ? String(req.headers['x-amz-content-sha256']).trim() : null;
    payloadHash = service.toLowerCase() === 's3' ? explicitSha || 'UNSIGNED-PAYLOAD' : computedBodyHash;
  } else {
    const hdrSha = req.headers['x-amz-content-sha256'] ? String(req.headers['x-amz-content-sha256']).trim() : null;
    if (hdrSha && hdrSha !== 'UNSIGNED-PAYLOAD' && hdrSha !== computedBodyHash) {
      return {
        ok: false,
        status: 403,
        code: 'XAmzContentSHA256Mismatch',
        message: 'X-Amz-Content-Sha256 header does not match SHA-256 of request body bytes.',
        expectedBodySha256: computedBodyHash,
        receivedHeaderSha256: hdrSha,
      };
    }
    payloadHash = hdrSha || computedBodyHash;
  }

  const canonicalRequest = [
    req.method.toUpperCase(),
    buildCanonicalUri(urlObj.pathname, service),
    buildCanonicalQueryString(queryEntries),
    canonicalHeaderLines.join(''),
    [...signedHeadersList].sort().join(';'),
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(Buffer.from(canonicalRequest, 'utf8'))].join('\n');

  const kDate = hmacSha256(Buffer.from(`AWS4${acct.secretKey}`, 'utf8'), dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const expectedSig = hmacSha256(kSigning, stringToSign).toString('hex');

  if (expectedSig !== receivedSig) {
    return {
      ok: false,
      status: 403,
      code: 'SignatureDoesNotMatch',
      message: 'The request signature we calculated does not match the signature you provided.',
      expectedSignature: expectedSig,
      receivedSignature: receivedSig,
      canonicalRequest,
      stringToSign,
    };
  }

  return {
    ok: true,
    mode: isQueryMode ? 'query' : 'header',
    accessKey,
    region,
    service,
    credentialScope,
    amzDate,
    expires: expiresSec,
    signedHeaders: signedHeadersList,
    payloadSha256: payloadHash,
    bodyBytesLength: bodyBuf.length,
    signatureVerified: true,
  };
}

// ---------- Request Router ----------
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const pathname = urlObj.pathname;

  // 1. Landing Page & Live Verification Log
  if (req.method === 'GET' && pathname === '/') {
    const base = `http://${HOST}:${PORT}`;
    const logRows = recentLogs
      .map(
        (l) =>
          `<tr><td><code>${escapeHtml(l.at)}</code></td><td><b>${escapeHtml(l.kind)}</b></td><td>${escapeHtml(l.detail)}</td><td><code>${escapeHtml(String(l.status))}</code></td></tr>`,
      )
      .join('');
    sendHtml(
      res,
      200,
      `<!doctype html><html><head><meta charset="utf-8"><title>AirREST OAuth2 + AWS SigV4 Mock Server</title>
<style>body{font-family:system-ui,sans-serif;max-width:920px;margin:28px auto;padding:0 16px;background:#0f172a;color:#e2e8f0}
code,pre{background:#1e293b;padding:2px 6px;border-radius:6px;color:#38bdf8}pre{padding:12px;overflow:auto}
table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}td,th{border:1px solid #334155;padding:8px;text-align:left}
h2{margin-top:28px;color:#f8fafc;font-size:17px}h1{color:#34d399;font-size:22px}li{margin:6px 0;line-height:1.5}</style></head><body>
<h1>AirREST Mock Auth Test Server</h1>
<p>Base URL: <code>${base}</code> — Zero DB, in-memory verifier for all OAuth 2.0 grants &amp; AWS SigV4.</p>
<h2>1. OAuth 2.0 Endpoints &amp; Test Credentials</h2>
<ul>
  <li><b>Auth URL</b>: <code>${base}/oauth/authorize</code></li>
  <li><b>Access Token URL</b>: <code>${base}/oauth/token</code></li>
  <li><b>Manual Browser Callback URL</b> (for <code>npm run dev</code> / Web / Manual Callback mode): <code>${base}/oauth/callback</code></li>
  <li><b>Client ID</b>: <code>${escapeHtml(OAUTH_CLIENT_ID)}</code> &nbsp;|&nbsp; <b>Client Secret</b>: <code>${escapeHtml(OAUTH_CLIENT_SECRET)}</code></li>
  <li><b>Password Grant User</b>: any non-empty username/password (e.g. <code>tester</code> / <code>secret</code>)</li>
  <li><b>Protected Test Resource</b>: <code>GET/POST ${base}/api/oauth/protected</code> (supports <code>Authorization: Bearer ...</code>, custom prefix via <code>?expected_prefix=Token</code>, query token via <code>?access_token=...</code>, and 1x auto-401 test via <code>?force_401_if_initial=1</code>)</li>
  <li><i>Tip</i>: append extra auth/token param <code>ttl=5</code> (5 seconds expiry) to trigger pre-flight / 401 auto-refresh in AirREST.</li>
</ul>
<h2>2. AWS Signature v4 Endpoints &amp; Test Credentials</h2>
<ul>
  <li><b>AccessKey</b>: <code>${escapeHtml(Array.from(AWS_ACCOUNTS.keys())[0])}</code></li>
  <li><b>SecretKey</b>: <code>${escapeHtml(AWS_ACCOUNTS.get(Array.from(AWS_ACCOUNTS.keys())[0]).secretKey)}</code></li>
  <li><b>Optional Session Token</b>: <code>${escapeHtml(AWS_ACCOUNTS.get(Array.from(AWS_ACCOUNTS.keys())[0]).expectedSessionToken)}</code></li>
  <li><b>Generic AWS API Endpoint</b> (Region <code>us-east-1</code>, Service <code>execute-api</code>): <code>ALL ${base}/aws/api/orders</code></li>
  <li><b>S3-style Endpoint</b> (Region <code>us-east-1</code>, Service <code>s3</code>): <code>ALL ${base}/aws/s3/my-bucket/hello%20world.txt</code></li>
</ul>
<h2>Live Request Log (${recentLogs.length})</h2>
<table><thead><tr><th>Time</th><th>Flow</th><th>Detail</th><th>Status</th></tr></thead><tbody>${logRows || '<tr><td colspan="4">No requests yet — send one from AirREST and refresh this page.</td></tr>'}</tbody></table>
</body></html>`,
    );
    return;
  }

  // 1b. Built-in OAuth2 Manual Callback Receipt Page (useful in browser dev / manual fallback)
  if (req.method === 'GET' && (pathname === '/oauth/callback' || pathname === '/callback')) {
    sendHtml(
      res,
      200,
      renderCallbackReceiptHtml({
        title: 'OAuth 2.0 Callback Received',
        subtitle: 'Copy this full callback URL and paste it back into AirREST (Complete OAuth 2.0 Callback modal).',
      }),
    );
    return;
  }

  // 2. OAuth 2.0 Authorization Endpoint (Code, PKCE, Implicit)
  if (req.method === 'GET' && pathname === '/oauth/authorize') {
    const sp = urlObj.searchParams;
    const responseType = sp.get('response_type') || 'code';
    const clientId = sp.get('client_id') || '';
    const redirectUri = sp.get('redirect_uri') || '';
    const scope = sp.get('scope') || 'read';
    const state = sp.get('state') || '';
    const codeChallenge = sp.get('code_challenge') || '';
    const codeChallengeMethod = sp.get('code_challenge_method') || '';
    const ttl = sp.get('ttl') || '3600';

    if (!redirectUri) {
      sendJson(res, 400, { error: 'invalid_request', error_description: 'Missing redirect_uri parameter.' });
      return;
    }

    let parsedRedirect = null;
    try {
      parsedRedirect = new URL(redirectUri);
    } catch {
      sendJson(res, 400, { error: 'invalid_request', error_description: `Invalid redirect_uri: ${redirectUri}` });
      return;
    }

    addLog({ kind: 'OAuth2 Authorize Page', detail: `redirect_uri=${redirectUri}`, status: 200 });

    const approveParams = new URLSearchParams({
      response_type: responseType,
      client_id: clientId,
      redirect_uri: redirectUri,
      scope,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
      ttl,
    });

    const isPortlessLocalhost =
      (parsedRedirect.hostname === 'localhost' || parsedRedirect.hostname === '127.0.0.1') && !parsedRedirect.port;

    const extraEntries = [];
    sp.forEach((v, k) => {
      if (!['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'ttl'].includes(k)) {
        extraEntries.push(`${k}=${v}`);
      }
    });

    const portlessWarning = isPortlessLocalhost
      ? `<div class="warn"><strong>Portless Callback Notice:</strong> AirREST sent <code>${escapeHtml(redirectUri)}</code> (no port). Built Chrome Extension &amp; Desktop intercept this automatically, whereas in browser dev mode (<code>npm run dev</code>) redirecting there hits an unreachable portless address. Use <b>Approve &amp; Show URL</b> below or set AirREST Callback URL to <code>http://${escapeHtml(HOST)}:${PORT}/oauth/callback</code>.</div>`
      : '';

    sendHtml(
      res,
      200,
      `<!doctype html><html><head><meta charset="utf-8"><title>Mock IdP Login</title>
<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#1e293b;border:1px solid #334155;border-radius:14px;padding:24px;max-width:540px;width:92%}
h1{font-size:18px;margin:0 0 12px;color:#38bdf8}li{font-size:13px;margin:4px 0;color:#cbd5e1;word-break:break-all}
code{color:#a5f3fc}.warn{margin-top:12px;padding:10px 12px;border-radius:8px;background:#451a03;border:1px solid #b45309;color:#fde68a;font-size:12px;line-height:1.5}
.btns{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
a.btn{flex:1 1 150px;text-align:center;padding:10px 14px;border-radius:8px;text-decoration:none;font-weight:600;font-size:13px}
.ok{background:#10b981;color:#022c22}.alt{background:#0284c7;color:#f0f9ff}.no{background:#f43f5e;color:#fff}</style></head><body>
<div class="card">
  <h1>AirREST Mock OAuth 2.0 Consent</h1>
  <ul>
    <li><b>response_type</b>: <code>${escapeHtml(responseType)}</code></li>
    <li><b>client_id</b>: <code>${escapeHtml(clientId)}</code></li>
    <li><b>redirect_uri</b>: <code>${escapeHtml(redirectUri)}</code></li>
    <li><b>scope</b>: <code>${escapeHtml(scope)}</code></li>
    <li><b>PKCE</b>: <code>${escapeHtml(codeChallenge ? `${codeChallengeMethod || 'S256'} (${codeChallenge.slice(0, 12)}...)` : 'none')}</code></li>
    <li><b>extraParams</b>: <code>${escapeHtml(extraEntries.join(', ') || 'none')}</code></li>
  </ul>
  ${portlessWarning}
  <div class="btns">
    <a class="btn ok" href="/oauth/decision?action=approve&amp;${escapeHtml(approveParams.toString())}">Approve &amp; Redirect</a>
    <a class="btn alt" href="/oauth/decision?action=approve&amp;display=1&amp;${escapeHtml(approveParams.toString())}">Approve &amp; Show URL</a>
    <a class="btn no" href="/oauth/decision?action=deny&amp;${escapeHtml(approveParams.toString())}">Deny</a>
  </div>
</div></body></html>`,
    );
    return;
  }

  if (req.method === 'GET' && pathname === '/oauth/decision') {
    const sp = urlObj.searchParams;
    const action = sp.get('action') || 'approve';
    const displayOnly = sp.get('display') === '1';
    const responseType = sp.get('response_type') || 'code';
    const clientId = sp.get('client_id') || '';
    const redirectUri = sp.get('redirect_uri') || '';
    const scope = sp.get('scope') || 'read';
    const state = sp.get('state') || '';
    const codeChallenge = sp.get('code_challenge') || '';
    const codeChallengeMethod = sp.get('code_challenge_method') || '';
    const ttl = Math.max(1, Number(sp.get('ttl') || '3600') || 3600);

    let target;
    try {
      target = new URL(redirectUri);
    } catch {
      sendJson(res, 400, { error: 'invalid_request', error_description: `Invalid redirect_uri: ${redirectUri}` });
      return;
    }

    const usesFragment = responseType.split(/\s+/).some((t) => t === 'token' || t === 'id_token');

    if (action !== 'approve') {
      if (usesFragment) {
        const frag = new URLSearchParams({ error: 'access_denied', error_description: 'User denied consent' });
        if (state) frag.set('state', state);
        target.hash = frag.toString();
      } else {
        target.searchParams.set('error', 'access_denied');
        target.searchParams.set('error_description', 'User denied consent');
        if (state) target.searchParams.set('state', state);
      }
      addLog({ kind: 'OAuth2 Authorize', detail: `Denied (${responseType}) -> ${target.origin}`, status: 302 });
      res.writeHead(302, { Location: target.toString() });
      res.end();
      return;
    }

    if (usesFragment) {
      const tok = issueTokenSet({ sub: 'mock-browser-user', scope, grantType: 'implicit', ttlSeconds: ttl, includeRefresh: false });
      const frag = new URLSearchParams();
      if (responseType.includes('token')) {
        frag.set('access_token', tok.accessToken);
        frag.set('token_type', 'Bearer');
        frag.set('expires_in', String(ttl));
      }
      if (responseType.includes('id_token')) {
        frag.set('id_token', tok.idToken);
      }
      if (scope) frag.set('scope', scope);
      if (state) frag.set('state', state);
      target.hash = frag.toString();
      addLog({ kind: 'OAuth2 Implicit', detail: `${displayOnly ? 'Displayed' : 'Redirected'} #access_token -> ${target.origin}`, status: displayOnly ? 200 : 302 });
      if (displayOnly) {
        sendHtml(
          res,
          200,
          renderCallbackReceiptHtml({
            title: 'OAuth 2.0 Implicit Approved',
            subtitle: 'Copy this generated callback URL (including #access_token) and paste it into AirREST.',
            explicitUrl: target.toString(),
          }),
        );
        return;
      }
      res.writeHead(302, { Location: target.toString() });
      res.end();
      return;
    }

    const code = `code_${randomHex(10)}`;
    authCodes.set(code, {
      clientId,
      redirectUri,
      scope,
      codeChallenge,
      codeChallengeMethod: (codeChallengeMethod || 'S256').toUpperCase(),
      ttlSeconds: ttl,
    });
    target.searchParams.set('code', code);
    if (state) target.searchParams.set('state', state);
    addLog({ kind: 'OAuth2 Authorize', detail: `${displayOnly ? 'Displayed' : 'Issued'} code -> ${target.toString()}`, status: displayOnly ? 200 : 302 });
    if (displayOnly) {
      sendHtml(
        res,
        200,
        renderCallbackReceiptHtml({
          title: 'OAuth 2.0 Code Approved',
          subtitle: 'Copy this generated callback URL (or the code parameter) and paste it into AirREST.',
          explicitUrl: target.toString(),
        }),
      );
      return;
    }
    res.writeHead(302, { Location: target.toString() });
    res.end();
    return;
  }

  // 3. OAuth 2.0 Token Endpoint
  if (req.method === 'POST' && pathname === '/oauth/token') {
    const rawBuf = await readRawBody(req);
    const params = new URLSearchParams(rawBuf.toString('utf8'));
    const grantType = params.get('grant_type') || '';

    // Support Basic Auth header OR body client_id / client_secret
    let clientId = params.get('client_id') || '';
    let clientSecret = params.get('client_secret') || '';
    let clientAuthMode = 'body';
    const rawAuth = req.headers.authorization || '';
    if (/^Basic\s+/i.test(rawAuth)) {
      clientAuthMode = 'header';
      const decoded = Buffer.from(rawAuth.replace(/^Basic\s+/i, '').trim(), 'base64').toString('utf8');
      const idx = decoded.indexOf(':');
      if (idx >= 0) {
        clientId = decoded.slice(0, idx);
        clientSecret = decoded.slice(idx + 1);
      }
    }

    const ttlSeconds = Math.max(1, Number(params.get('ttl') || '3600') || 3600);

    if (grantType === 'authorization_code') {
      const code = params.get('code') || '';
      const entry = authCodes.get(code);
      if (!entry) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'Authorization code is missing, invalid, or already consumed.' });
        return;
      }
      authCodes.delete(code);
      if (entry.redirectUri && params.get('redirect_uri') && params.get('redirect_uri') !== entry.redirectUri) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch.' });
        return;
      }
      if (entry.codeChallenge) {
        const verifier = params.get('code_verifier') || '';
        if (!verifier) {
          sendJson(res, 400, { error: 'invalid_grant', error_description: 'Missing PKCE code_verifier.' });
          return;
        }
        const computed =
          entry.codeChallengeMethod === 'PLAIN'
            ? verifier
            : crypto.createHash('sha256').update(verifier, 'utf8').digest('base64url');
        if (computed !== entry.codeChallenge) {
          sendJson(res, 400, { error: 'invalid_grant', error_description: 'PKCE code_verifier check failed.' });
          return;
        }
      }
      const tok = issueTokenSet({
        sub: `user(${clientId || entry.clientId})`,
        scope: entry.scope,
        grantType: entry.codeChallenge ? 'authorization_code_with_pkce' : 'authorization_code',
        ttlSeconds: entry.ttlSeconds || ttlSeconds,
      });
      addLog({ kind: 'OAuth2 Token', detail: `grant=authorization_code auth=${clientAuthMode}`, status: 200 });
      sendJson(res, 200, {
        access_token: tok.accessToken,
        token_type: 'Bearer',
        expires_in: tok.expiresIn,
        refresh_token: tok.refreshToken,
        id_token: tok.idToken,
        scope: tok.scope,
      });
      return;
    }

    if (grantType === 'client_credentials') {
      if (!clientId || !clientSecret) {
        sendJson(res, 401, { error: 'invalid_client', error_description: 'Client Credentials requires client_id and client_secret (via body or Basic header).' });
        return;
      }
      if (clientId !== OAUTH_CLIENT_ID || clientSecret !== OAUTH_CLIENT_SECRET) {
        sendJson(res, 401, { error: 'invalid_client', error_description: `Invalid credentials. Use ${OAUTH_CLIENT_ID} / ${OAUTH_CLIENT_SECRET}.` });
        return;
      }
      const scope = params.get('scope') || 'api:read api:write';
      const tok = issueTokenSet({ sub: `service:${clientId}`, scope, grantType: 'client_credentials', ttlSeconds, includeRefresh: false });
      addLog({ kind: 'OAuth2 Token', detail: `grant=client_credentials auth=${clientAuthMode}`, status: 200 });
      sendJson(res, 200, {
        access_token: tok.accessToken,
        token_type: 'Bearer',
        expires_in: tok.expiresIn,
        id_token: tok.idToken,
        scope: tok.scope,
      });
      return;
    }

    if (grantType === 'password') {
      const username = params.get('username') || '';
      const password = params.get('password') || '';
      if (!username || !password) {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'Username and password are required.' });
        return;
      }
      const scope = params.get('scope') || 'openid profile';
      const tok = issueTokenSet({ sub: username, scope, grantType: 'password_credentials', ttlSeconds });
      addLog({ kind: 'OAuth2 Token', detail: `grant=password user=${username}`, status: 200 });
      sendJson(res, 200, {
        access_token: tok.accessToken,
        token_type: 'Bearer',
        expires_in: tok.expiresIn,
        refresh_token: tok.refreshToken,
        id_token: tok.idToken,
        scope: tok.scope,
      });
      return;
    }

    if (grantType === 'refresh_token') {
      const rt = params.get('refresh_token') || '';
      const prev = refreshTokens.get(rt);
      if (!rt) {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'refresh_token is required.' });
        return;
      }
      const tok = issueTokenSet({
        sub: prev?.sub || 'refreshed-user',
        scope: params.get('scope') || prev?.scope || 'read write',
        grantType: 'refresh_token',
        ttlSeconds,
      });
      addLog({ kind: 'OAuth2 Token', detail: `grant=refresh_token auth=${clientAuthMode}`, status: 200 });
      sendJson(res, 200, {
        access_token: tok.accessToken,
        token_type: 'Bearer',
        expires_in: tok.expiresIn,
        refresh_token: tok.refreshToken,
        id_token: tok.idToken,
        scope: tok.scope,
      });
      return;
    }

    sendJson(res, 400, { error: 'unsupported_grant_type', error_description: `Unsupported grant_type: ${grantType}` });
    return;
  }

  // 4. Protected OAuth 2.0 Test Resource
  if (pathname.startsWith('/api/oauth/')) {
    const bodyBuf = await readRawBody(req);
    const queryKey = urlObj.searchParams.get('token_query_key') || 'access_token';
    const expectedPrefix = urlObj.searchParams.get('expected_prefix') ?? 'Bearer';
    const rawAuthHdr = req.headers.authorization ? String(req.headers.authorization) : '';
    let tokenValue = '';
    let transportLocation = 'none';

    if (urlObj.searchParams.has(queryKey)) {
      tokenValue = urlObj.searchParams.get(queryKey) || '';
      transportLocation = `query:${queryKey}`;
    } else if (rawAuthHdr) {
      transportLocation = `header:${rawAuthHdr.split(/\s+/)[0] || 'raw'}`;
      if (expectedPrefix === '') {
        tokenValue = rawAuthHdr.trim();
      } else if (rawAuthHdr.startsWith(`${expectedPrefix} `)) {
        tokenValue = rawAuthHdr.slice(expectedPrefix.length + 1).trim();
      } else {
        addLog({ kind: 'OAuth2 Resource', detail: `Wrong prefix: expected "${expectedPrefix}"`, status: 401 });
        sendJson(res, 401, { error: 'invalid_token', message: `Expected prefix "${expectedPrefix}" on Authorization header.` });
        return;
      }
    }

    if (!tokenValue) {
      addLog({ kind: 'OAuth2 Resource', detail: 'Missing access token', status: 401 });
      sendJson(res, 401, { error: 'unauthorized', message: 'No OAuth 2.0 token supplied.' });
      return;
    }

    const record = issuedTokens.get(tokenValue);
    if (urlObj.searchParams.get('force_401_if_initial') === '1' && record && record.grantType !== 'refresh_token') {
      addLog({ kind: 'OAuth2 Resource', detail: 'Simulated 401 for retry test', status: 401 });
      sendJson(res, 401, { error: 'token_expired_simulated', message: 'Simulated HTTP 401 to trigger auto-refresh + retry.' });
      return;
    }

    if (record && Date.now() > record.expiresAt) {
      addLog({ kind: 'OAuth2 Resource', detail: 'Expired token rejected', status: 401 });
      sendJson(res, 401, { error: 'token_expired', message: 'Token has expired.' });
      return;
    }

    addLog({ kind: 'OAuth2 Resource', detail: `Accepted via ${transportLocation}`, status: 200 });
    sendJson(res, 200, {
      ok: true,
      transportLocation,
      tokenRecognizedByMockIdp: Boolean(record),
      sub: record?.sub || 'external-or-id-token',
      grantType: record?.grantType || 'unknown',
      scope: record?.scope || null,
      method: req.method,
      headers: req.headers,
      query: Object.fromEntries(urlObj.searchParams.entries()),
      bodyPreview: bodyBuf.toString('utf8').slice(0, 1024),
    });
    return;
  }

  // 5. AWS Signature v4 Verifier Endpoint
  if (pathname.startsWith('/aws/')) {
    const bodyBuf = await readRawBody(req);
    const result = verifyAwsSigV4(req, urlObj, bodyBuf);
    if (!result.ok) {
      addLog({ kind: 'AWS SigV4', detail: `${result.code}: ${pathname}`, status: result.status });
      sendJson(res, result.status, result);
      return;
    }
    addLog({ kind: 'AWS SigV4', detail: `OK (${result.mode}) ${result.service}/${result.region}`, status: 200 });
    sendJson(res, 200, {
      ...result,
      method: req.method,
      path: pathname,
      headers: req.headers,
      query: Object.fromEntries(urlObj.searchParams.entries()),
      bodyPreview: bodyBuf.toString('utf8').slice(0, 1024),
    });
    return;
  }

  sendJson(res, 404, { error: 'not_found', message: `Unknown route ${pathname}. Open http://${HOST}:${PORT}/ for available endpoints.` });
});

server.listen(PORT, HOST, () => {
  console.log(`AirREST Mock OAuth2 + AWS SigV4 Server listening on http://${HOST}:${PORT}`);
  console.log(`OAuth2 Auth URL : http://${HOST}:${PORT}/oauth/authorize`);
  console.log(`OAuth2 Token URL: http://${HOST}:${PORT}/oauth/token (client: ${OAUTH_CLIENT_ID} / ${OAUTH_CLIENT_SECRET})`);
  console.log(`OAuth2 Callback : http://${HOST}:${PORT}/oauth/callback (for manual / browser dev fallback)`);
  console.log(`AWS SigV4 Test  : http://${HOST}:${PORT}/aws/api/orders  or  http://${HOST}:${PORT}/aws/s3/my-bucket/hello%20world.txt`);
});
