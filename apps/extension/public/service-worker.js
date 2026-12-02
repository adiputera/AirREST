/* global URL, setTimeout, clearTimeout */
// Cache recent network error codes from Chrome network stack
const recentNetworkErrors = new Map();

if (typeof chrome !== 'undefined' && chrome.webRequest?.onErrorOccurred) {
  chrome.webRequest.onErrorOccurred.addListener(
    (details) => {
      // Keep last 100 failed requests with timestamp (delete existing to maintain LRU order)
      recentNetworkErrors.delete(details.url);
      recentNetworkErrors.set(details.url, {
        error: details.error,
        timestamp: Date.now(),
      });

      // Purge entries older than 30s
      const cutoff = Date.now() - 30000;
      for (const [url, entry] of recentNetworkErrors.entries()) {
        if (entry.timestamp < cutoff) {
          recentNetworkErrors.delete(url);
        }
      }

      // Enforce max capacity of 100 entries (evict oldest)
      while (recentNetworkErrors.size > 100) {
        const oldestKey = recentNetworkErrors.keys().next().value;
        if (oldestKey !== undefined) {
          recentNetworkErrors.delete(oldestKey);
        } else {
          break;
        }
      }
    },
    { urls: ['<all_urls>'] }
  );

  chrome.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'GET_RECENT_NETWORK_ERROR') {
      const entry = recentNetworkErrors.get(message.url);
      const isFresh = Boolean(entry && Date.now() - entry.timestamp <= 30000);
      sendResponse({ error: isFresh ? entry.error : null });
      return false;
    }

    if (message?.type === 'AIRREST_CANCEL_OAUTH_FLOW') {
      const flowId = typeof message.flowId === 'string' ? message.flowId : '';
      const active = flowId ? activeOAuthFlows.get(flowId) : undefined;
      if (active) {
        active.finish({ status: 'cancelled', error: 'Authorization flow cancelled.' });
      }
      sendResponse({ ok: true });
      return false;
    }

    if (message?.type === 'AIRREST_START_OAUTH_FLOW') {
      startOAuthFlow(message).then(sendResponse).catch((err) => {
        sendResponse({
          status: 'cancelled',
          error: err instanceof Error ? err.message : 'Failed to start OAuth authorization flow.',
        });
      });
      return true;
    }

    return false;
  });
}

const activeOAuthFlows = new Map();

function matchesOAuthCallbackUrl(candidateUrl, expectedCallbackUrl) {
  try {
    const candidate = new URL(candidateUrl);
    const expected = new URL(expectedCallbackUrl);
    if (candidate.origin !== expected.origin) return false;
    if (expected.pathname === '/' || expected.pathname === '') {
      return true;
    }
    const cleanExpectedPath = expected.pathname.replace(/\/+$/, '');
    const cleanCandidatePath = candidate.pathname.replace(/\/+$/, '');
    return (
      cleanCandidatePath === cleanExpectedPath ||
      cleanCandidatePath.startsWith(`${cleanExpectedPath}/`)
    );
  } catch {
    return false;
  }
}

async function startOAuthFlow(message) {
  const flowId = typeof message?.flowId === 'string' ? message.flowId.trim() : '';
  const authorizationUrl = typeof message?.authorizationUrl === 'string' ? message.authorizationUrl.trim() : '';
  const callbackUrl = typeof message?.callbackUrl === 'string' ? message.callbackUrl.trim() : '';
  const responseType = message?.responseType === 'token' ? 'token' : 'code';
  const rawTimeout = Number(message?.timeoutMs);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(10000, Math.min(600000, rawTimeout))
    : 300000;

  if (!flowId || !authorizationUrl || !callbackUrl) {
    return { status: 'cancelled', error: 'Invalid OAuth browser flow parameters.' };
  }

  let parsedAuth;
  try {
    parsedAuth = new URL(authorizationUrl);
  } catch {
    return { status: 'cancelled', error: 'Invalid Authorization URL.' };
  }
  if (parsedAuth.protocol !== 'http:' && parsedAuth.protocol !== 'https:') {
    return { status: 'cancelled', error: 'Authorization URL must use http:// or https://.' };
  }

  try {
    const parsedCb = new URL(callbackUrl);
    if (parsedCb.protocol !== 'http:' && parsedCb.protocol !== 'https:') {
      return { status: 'manual_required' };
    }
  } catch {
    return { status: 'manual_required' };
  }

  // Cancel any stale session using the same flowId
  const prev = activeOAuthFlows.get(flowId);
  if (prev) {
    prev.finish({ status: 'cancelled', error: 'Superseded by a new OAuth flow.' });
  }

  let openedTabId = null;
  let openedWindowId = null;
  try {
    if (chrome.windows?.create) {
      const win = await chrome.windows.create({
        url: authorizationUrl,
        type: 'popup',
        width: 540,
        height: 700,
        focused: true,
      });
      openedWindowId = win?.id ?? null;
      openedTabId = win?.tabs?.[0]?.id ?? null;
    }
    if (openedTabId == null && chrome.tabs?.create) {
      const tab = await chrome.tabs.create({ url: authorizationUrl, active: true });
      openedTabId = tab?.id ?? null;
      openedWindowId = tab?.windowId ?? null;
    }
  } catch {
    return { status: 'manual_required' };
  }

  if (openedTabId == null) {
    return { status: 'manual_required' };
  }

  return await new Promise((resolve) => {
    let settled = false;
    let timeoutHandle = null;

    const cleanup = () => {
      activeOAuthFlows.delete(flowId);
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (chrome.webRequest?.onBeforeRequest?.hasListener?.(onBeforeRequest)) {
        chrome.webRequest.onBeforeRequest.removeListener(onBeforeRequest);
      }
      if (chrome.webRequest?.onBeforeRedirect?.hasListener?.(onBeforeRedirect)) {
        chrome.webRequest.onBeforeRedirect.removeListener(onBeforeRedirect);
      }
      if (chrome.tabs?.onUpdated?.hasListener?.(onTabUpdated)) {
        chrome.tabs.onUpdated.removeListener(onTabUpdated);
      }
      if (chrome.tabs?.onRemoved?.hasListener?.(onTabRemoved)) {
        chrome.tabs.onRemoved.removeListener(onTabRemoved);
      }
      if (openedWindowId != null && chrome.windows?.remove) {
        chrome.windows.remove(openedWindowId).catch(() => {});
      } else if (openedTabId != null && chrome.tabs?.remove) {
        chrome.tabs.remove(openedTabId).catch(() => {});
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const hasImplicitFragmentOrError = (rawUrl) => {
      try {
        const u = new URL(rawUrl);
        return Boolean(
          (u.hash && u.hash.length > 1) ||
          u.searchParams.has('error') ||
          u.searchParams.has('access_token') ||
          u.searchParams.has('id_token') ||
          u.searchParams.has('code')
        );
      } catch {
        return false;
      }
    };

    const onBeforeRequest = (details) => {
      if (details.tabId !== openedTabId) return;
      if (!matchesOAuthCallbackUrl(details.url, callbackUrl)) return;
      if (responseType === 'token' && !hasImplicitFragmentOrError(details.url)) {
        // Wait for onBeforeRedirect or tabs.onUpdated so #access_token=... URL fragments aren't dropped
        return;
      }
      finish({ status: 'captured', callbackUrl: details.url });
    };

    const onBeforeRedirect = (details) => {
      if (details.tabId !== openedTabId || !details.redirectUrl) return;
      if (!matchesOAuthCallbackUrl(details.redirectUrl, callbackUrl)) return;
      if (responseType === 'token' && !hasImplicitFragmentOrError(details.redirectUrl)) return;
      finish({ status: 'captured', callbackUrl: details.redirectUrl });
    };

    const onTabUpdated = (tabId, changeInfo, tab) => {
      if (tabId !== openedTabId) return;
      const nextUrl = changeInfo?.url || tab?.url || '';
      if (!nextUrl || !matchesOAuthCallbackUrl(nextUrl, callbackUrl)) return;
      if (responseType === 'token' && !hasImplicitFragmentOrError(nextUrl)) return;
      finish({ status: 'captured', callbackUrl: nextUrl });
    };

    const onTabRemoved = (tabId) => {
      if (tabId !== openedTabId) return;
      finish({ status: 'cancelled', error: 'Authorization window was closed before completion.' });
    };

    activeOAuthFlows.set(flowId, { finish });

    if (chrome.webRequest?.onBeforeRequest) {
      chrome.webRequest.onBeforeRequest.addListener(onBeforeRequest, {
        urls: ['<all_urls>'],
        tabId: openedTabId,
        types: ['main_frame'],
      });
      if (chrome.webRequest?.onBeforeRedirect) {
        chrome.webRequest.onBeforeRedirect.addListener(onBeforeRedirect, {
          urls: ['<all_urls>'],
          tabId: openedTabId,
          types: ['main_frame'],
        });
      }
      if (chrome.tabs?.onUpdated) {
        chrome.tabs.onUpdated.addListener(onTabUpdated);
      }
    } else {
      finish({ status: 'manual_required' });
      return;
    }

    if (chrome.tabs?.onRemoved) {
      chrome.tabs.onRemoved.addListener(onTabRemoved);
    }

    timeoutHandle = setTimeout(() => {
      finish({ status: 'cancelled', error: 'OAuth 2.0 browser authorization timed out.' });
    }, timeoutMs);
  });
}

chrome.action.onClicked.addListener(async () => {
  try {
    const extensionUrl = chrome.runtime.getURL('index.html');
    const tabs = await chrome.tabs.query({ url: extensionUrl });

    if (tabs.length > 0 && tabs[0]?.id) {
      // Focus existing tab
      await chrome.tabs.update(tabs[0].id, { active: true });
      if (tabs[0].windowId) {
        await chrome.windows.update(tabs[0].windowId, { focused: true });
      }
    } else {
      // Open new tab
      await chrome.tabs.create({ url: extensionUrl });
    }
  } catch (err) {
    console.error('Failed to open or focus extension tab:', err);
  }
});
