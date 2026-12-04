/// <reference lib="webworker" />
import { runQuickJsGuest } from './quickjsRunner';
import type {
  ScriptSendRequestPayload,
  ScriptSendRequestResponse,
  ScriptWorkerRequest,
  ScriptWorkerResponse,
} from '@airrest/common/protocol';

const pendingHostResponses = new Map<
  string,
  {
    resolve: (res: ScriptSendRequestResponse) => void;
    reject: (err: Error) => void;
  }
>();

self.onmessage = async (e: MessageEvent<ScriptWorkerRequest>) => {
  const req = e.data;
  if (!req) return;

  if (req.type === 'SEND_REQUEST_RESPONSE') {
    const key = `${req.id}:${req.callId}`;
    const entry = pendingHostResponses.get(key);
    if (!entry) return;
    pendingHostResponses.delete(key);
    if (req.error) {
      entry.reject(new Error(req.error));
    } else if (req.response) {
      entry.resolve(req.response);
    } else {
      entry.reject(new Error('Empty pm.sendRequest response from host.'));
    }
    return;
  }

  if (req.type !== 'EXECUTE') return;

  let callSeq = 0;
  const sendRequestBridge = req.hasSendRequest
    ? (payload: ScriptSendRequestPayload) =>
        new Promise<ScriptSendRequestResponse>((resolve, reject) => {
          const callId = `w_${++callSeq}`;
          const key = `${req.id}:${callId}`;
          pendingHostResponses.set(key, { resolve, reject });
          self.postMessage({
            id: req.id,
            type: 'SEND_REQUEST',
            callId,
            request: payload,
          } satisfies ScriptWorkerResponse);
        })
    : undefined;

  try {
    const result = await runQuickJsGuest(req.input, {
      timeoutMs: req.timeoutMs,
      asyncTimeoutMs: req.asyncTimeoutMs,
      sendRequest: sendRequestBridge,
      onEvalStart: () => {
        self.postMessage({ id: req.id, type: 'EVAL_START' } satisfies ScriptWorkerResponse);
      },
    });
    const resp: ScriptWorkerResponse = {
      id: req.id,
      type: 'RESULT',
      result,
    };
    self.postMessage(resp);
  } catch (err: unknown) {
    const resp: ScriptWorkerResponse = {
      id: req.id,
      type: 'RESULT',
      result: {
        success: false,
        error: err instanceof Error ? err.message : String(err),
        environment: { ...(req.input.environment || {}) },
        collectionVariables: { ...(req.input.collectionVariables || {}) },
        variables: { ...(req.input.variables || {}) },
      },
    };
    self.postMessage(resp);
  } finally {
    for (const [key, entry] of Array.from(pendingHostResponses.entries())) {
      if (key.startsWith(`${req.id}:`)) {
        pendingHostResponses.delete(key);
        entry.reject(new Error('Script execution ended before sub-request completed.'));
      }
    }
  }
};
