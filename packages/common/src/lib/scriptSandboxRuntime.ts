export const INTERNAL_SANDBOX_PARAMETERS = [
  'pm',
  'postman',
  'response',
  'responseBody',
  'responseCode',
  'responseTime',
  'responseHeaders',
  'tests',
] as const;

export function describeInternalParameterRedefinition(errorMessage: string, script: string): string {
  if (!/(?:invalid redefinition of parameter name|(?:identifier|parameter).*?(?:already been declared|redeclared)|redeclaration)/i.test(errorMessage)) {
    return errorMessage;
  }

  for (const parameter of INTERNAL_SANDBOX_PARAMETERS) {
    const declarationPattern = new RegExp(`\\b(?:const|let|class|function)\\s+${parameter}\\b`);
    if (declarationPattern.test(script)) {
      return `${errorMessage}\n\nParameter '${parameter}' is already used by the internal sandbox. Rename your local variable; for example, use 'responseJson' instead of 'response'.`;
    }
  }

  return errorMessage;
}

export const UTF8_HELPERS_SOURCE = String.raw`
        function _getUtf8ByteLength(str) {
          if (!str) return 0;
          let bytes = 0;
          const len = str.length;
          for (let i = 0; i < len; i++) {
            const code = _Reflect_apply(_String_prototype_charCodeAt, str, [i]);
            if (code <= 0x7f) {
              bytes += 1;
            } else if (code <= 0x7ff) {
              bytes += 2;
            } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
              const next = _Reflect_apply(_String_prototype_charCodeAt, str, [i + 1]);
              if (next >= 0xdc00 && next <= 0xdfff) {
                bytes += 4;
                i++;
              } else {
                bytes += 3;
              }
            } else {
              bytes += 3;
            }
          }
          return bytes;
        }

        function _truncateUtf8(str, maxBytes) {
          if (_getUtf8ByteLength(str) <= maxBytes) return str;
          const suffix = '... (truncated)';
          const suffixBytes = _getUtf8ByteLength(suffix);
          const targetBytes = _Math_max(0, maxBytes - suffixBytes);
          let currentBytes = 0;
          let cutIndex = 0;
          const len = str.length;
          for (let i = 0; i < len; i++) {
            const code = _Reflect_apply(_String_prototype_charCodeAt, str, [i]);
            let charBytes = 1;
            let isSurrogatePair = false;
            if (code > 0x7f) {
              if (code <= 0x7ff) {
                charBytes = 2;
              } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
                const next = _Reflect_apply(_String_prototype_charCodeAt, str, [i + 1]);
                if (next >= 0xdc00 && next <= 0xdfff) {
                  charBytes = 4;
                  isSurrogatePair = true;
                } else {
                  charBytes = 3;
                }
              } else {
                charBytes = 3;
              }
            }
            if (currentBytes + charBytes > targetBytes) break;
            currentBytes += charBytes;
            cutIndex = isSurrogatePair ? i + 2 : i + 1;
            if (isSurrogatePair) i++;
          }
          return _Reflect_apply(_String_prototype_slice, str, [0, cutIndex]) + suffix;
        }
`;

export const SANDBOX_INTRINSICS_SOURCE = String.raw`
        const _Reflect_apply = Reflect.apply;
        const _JSON_stringify = JSON.stringify;
        const _JSON_parse = JSON.parse;
        const _Object_assign = Object.assign;
        const _Object_keys = Object.keys;
        const _Object_create = Object.create;
        const _Object_freeze = Object.freeze;
        const _Object_defineProperty = Object.defineProperty;
        const _Object_prototype_hasOwnProperty = Object.prototype.hasOwnProperty;
        const _Object_getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
        const _Array_isArray = Array.isArray;
        const _Promise = Promise;
        const _AsyncFunction = Object.getPrototypeOf(async function() {}).constructor;
        const _Function = Function;
        const _RegExp = RegExp;
        const _Date = Date;
        const _String = String;
        const _Error = Error;
        const _Object = Object;
        const _Number_isNaN = Number.isNaN;
        const _Number_isFinite = Number.isFinite;
        const _encodeURIComponent = encodeURIComponent;
        const _String_prototype_charCodeAt = String.prototype.charCodeAt;
        const _String_prototype_slice = String.prototype.slice;
        const _String_prototype_toLowerCase = String.prototype.toLowerCase;
        const _String_prototype_toUpperCase = String.prototype.toUpperCase;
        const _String_prototype_trim = String.prototype.trim;
        const _Math_max = Math.max;
        const _Math_floor = Math.floor;
        const _Math_random = Math.random;

        function isForbiddenKey(k) {
          const key = _String(k);
          return key === '__proto__' || key === 'constructor' || key === 'prototype';
        }

        function createNullPrototypeMap(source) {
          const map = _Object_create(null);
          if (!source || typeof source !== 'object' || _Array_isArray(source)) return map;
          const keys = _Object_keys(source);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (!isForbiddenKey(k)) {
              map[k] = source[k];
            }
          }
          return map;
        }

        function toSafePlainObject(source) {
          const out = {};
          if (!source || typeof source !== 'object') return out;
          const keys = _Object_keys(source);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (!isForbiddenKey(k)) {
              _Object_defineProperty(out, k, {
                value: source[k],
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
          }
          return out;
        }
` + UTF8_HELPERS_SOURCE;

export const SANDBOX_RUNTIME_CORE_SOURCE = SANDBOX_INTRINSICS_SOURCE + String.raw`
        const internalSandboxParameters = __INTERNAL_SANDBOX_PARAMS__;

        function describeInternalParameterRedefinition(errorMessage, script) {
          if (!/(?:invalid redefinition of parameter name|(?:identifier|parameter).*?(?:already been declared|redeclared)|redeclaration)/i.test(errorMessage)) {
            return errorMessage;
          }
          for (let i = 0; i < internalSandboxParameters.length; i++) {
            const parameter = internalSandboxParameters[i];
            const declarationPattern = new _RegExp('\\b(?:const|let|class|function)\\s+' + parameter + '\\b');
            if (declarationPattern.test(script)) {
              return errorMessage + "\n\nParameter '" + parameter + "' is already used by the internal sandbox. Rename your local variable; for example, use 'responseJson' instead of 'response'.";
            }
          }
          return errorMessage;
        }

        function createConsoleCapture() {
          const MAX_CONSOLE_LOGS = 100;
          const MAX_CONSOLE_LOG_BYTES = 64 * 1024;
          const capturedLogs = [];
          let capturedLogBytes = 0;

          function formatConsoleArg(val) {
            if (val === null) return 'null';
            if (val === undefined) return 'undefined';
            const t = typeof val;
            if (t === 'string') return val;
            if (t === 'number' || t === 'boolean' || t === 'bigint' || t === 'symbol') return _String(val);
            if (t === 'function') return '[Function' + (val.name ? ': ' + val.name : '') + ']';
            if (val instanceof _Error) {
              return val.stack ? _String(val.stack) : (val.name + ': ' + val.message);
            }
            try {
              const seen = [];
              return _JSON_stringify(val, function(_key, value) {
                if (value && typeof value === 'object') {
                  if (seen.indexOf(value) !== -1) return '[Circular]';
                  seen.push(value);
                }
                return value;
              }, 2);
            } catch {
              try {
                return _String(val);
              } catch {
                return '[Unserializable]';
              }
            }
          }

          function captureConsole(level, argList) {
            if (capturedLogs.length >= MAX_CONSOLE_LOGS || capturedLogBytes >= MAX_CONSOLE_LOG_BYTES) return;
            const parts = [];
            for (let i = 0; i < argList.length; i++) {
              parts.push(formatConsoleArg(argList[i]));
            }
            let msg = parts.join(' ');
            const remaining = MAX_CONSOLE_LOG_BYTES - capturedLogBytes;
            if (remaining <= 0) return;
            const maxMsgBytes = _Math_max(0, remaining < 16384 ? remaining : 16384);
            if (_getUtf8ByteLength(msg) > maxMsgBytes) {
              msg = _truncateUtf8(msg, maxMsgBytes);
            }
            const entryBytes = _Math_max(1, _getUtf8ByteLength(msg));
            capturedLogBytes += entryBytes;
            capturedLogs.push({
              level: level,
              message: msg,
              timestamp: _Date.now()
            });
          }

          const sandboxConsole = {
            log: function() { captureConsole('log', arguments); },
            info: function() { captureConsole('info', arguments); },
            warn: function() { captureConsole('warn', arguments); },
            error: function() { captureConsole('error', arguments); },
            debug: function() { captureConsole('debug', arguments); }
          };

          return {
            capturedLogs: capturedLogs,
            sandboxConsole: sandboxConsole
          };
        }

        function genUuidV4() {
          if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
          }
          return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
            const r = _Math_floor(_Math_random() * 16);
            const v = c === 'x' ? r : ((r & 0x3) | 0x8);
            return v.toString(16);
          });
        }

        function pickRandom(arr) {
          return arr[_Math_floor(_Math_random() * arr.length)];
        }

        function resolveDynamicVariable(token) {
          switch (token) {
            case '$guid':
            case '$randomUUID':
              return genUuidV4();
            case '$timestamp':
              return _String(_Math_floor(_Date.now() / 1000));
            case '$isoTimestamp':
              return new _Date().toISOString();
            case '$randomInt':
              return _String(_Math_floor(_Math_random() * 1000) + 1);
            case '$randomBoolean':
              return _Math_random() < 0.5 ? 'true' : 'false';
            case '$randomAlphaNumeric': {
              const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
              let out = '';
              for (let i = 0; i < 16; i++) out += chars.charAt(_Math_floor(_Math_random() * chars.length));
              return out;
            }
            case '$randomHexColor': {
              const hex = _Math_floor(_Math_random() * 0xffffff).toString(16);
              return '#' + '000000'.slice(hex.length) + hex;
            }
            case '$randomIP':
              return [
                _Math_floor(_Math_random() * 223) + 1,
                _Math_floor(_Math_random() * 256),
                _Math_floor(_Math_random() * 256),
                _Math_floor(_Math_random() * 254) + 1
              ].join('.');
            case '$randomFirstName':
              return pickRandom(['Alex', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Quinn', 'Avery', 'Sam', 'Jamie', 'Drew', 'Parker']);
            case '$randomLastName':
              return pickRandom(['Smith', 'Johnson', 'Brown', 'Lee', 'Garcia', 'Miller', 'Davis', 'Wilson', 'Martinez', 'Anderson', 'Thomas', 'Moore']);
            case '$randomFullName':
              return resolveDynamicVariable('$randomFirstName') + ' ' + resolveDynamicVariable('$randomLastName');
            case '$randomUserName':
              return (
                _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomFirstName'), []) +
                '_' +
                _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomLastName'), []) +
                _String(_Math_floor(_Math_random() * 90) + 10)
              );
            case '$randomEmail':
              return (
                _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomFirstName'), []) +
                '.' +
                _Reflect_apply(_String_prototype_toLowerCase, resolveDynamicVariable('$randomLastName'), []) +
                _String(_Math_floor(_Math_random() * 900) + 100) +
                '@example.com'
              );
            case '$randomPhoneNumber': {
              const a = _String(_Math_floor(_Math_random() * 800) + 200);
              const b = _String(_Math_floor(_Math_random() * 900) + 100);
              const c = _String(_Math_floor(_Math_random() * 9000) + 1000);
              return '+1-' + a + '-' + b + '-' + c;
            }
            case '$randomWord':
              return pickRandom(['alpha', 'beacon', 'cobalt', 'delta', 'ember', 'falcon', 'glacier', 'horizon', 'nimbus', 'orbit', 'prism', 'quartz']);
            case '$randomCity':
              return pickRandom(['Austin', 'Seattle', 'Denver', 'Toronto', 'London', 'Berlin', 'Tokyo', 'Sydney', 'Dublin', 'Singapore']);
            case '$randomCountry':
              return pickRandom(['United States', 'Canada', 'United Kingdom', 'Germany', 'Japan', 'Australia', 'Singapore', 'Netherlands']);
            case '$randomUrl':
              return 'https://example.com/' + resolveDynamicVariable('$randomWord') + '/' + _String(_Math_floor(_Math_random() * 9000) + 1000);
            case '$randomDatePast': {
              const offsetMs = (_Math_floor(_Math_random() * 365) + 1) * 86400000;
              return new _Date(_Date.now() - offsetMs).toISOString();
            }
            case '$randomDateFuture': {
              const offsetMs = (_Math_floor(_Math_random() * 365) + 1) * 86400000;
              return new _Date(_Date.now() + offsetMs).toISOString();
            }
            case '$randomPrice':
              return (_Math_random() * 998.99 + 1).toFixed(2);
            default:
              return undefined;
          }
        }

        function createPmRequest(rawReq) {
          if (!rawReq || typeof rawReq !== 'object') return undefined;

          const rawUrl = typeof rawReq.url === 'string' ? rawReq.url : '';
          const hashIdx = rawUrl.indexOf('#');
          const urlWithoutHash = hashIdx >= 0 ? rawUrl.substring(0, hashIdx) : rawUrl;
          const qIdx = urlWithoutHash.indexOf('?');
          const baseUrl = qIdx >= 0 ? urlWithoutHash.substring(0, qIdx) : urlWithoutHash;

          const queryList = [];

          if (qIdx >= 0) {
            const qStr = urlWithoutHash.substring(qIdx + 1);
            if (_Reflect_apply(_String_prototype_trim, qStr, [])) {
              const pairs = qStr.split('&');
              for (let i = 0; i < pairs.length; i++) {
                const pair = pairs[i];
                if (!pair) continue;
                const eq = pair.indexOf('=');
                const k = eq >= 0 ? pair.substring(0, eq) : pair;
                const v = eq >= 0 ? pair.substring(eq + 1) : '';
                if (k || v) {
                  queryList.push({ key: k, value: v });
                }
              }
            }
          }

          if (_Array_isArray(rawReq.params)) {
            for (let i = 0; i < rawReq.params.length; i++) {
              const p = rawReq.params[i];
              if (p && p.enabled !== false && typeof p.key === 'string') {
                const k = _Reflect_apply(_String_prototype_trim, p.key, []);
                const v = p.value !== undefined && p.value !== null ? _String(p.value) : '';
                if (k !== '' || _Reflect_apply(_String_prototype_trim, v, []) !== '') {
                  let exists = false;
                  for (let j = 0; j < queryList.length; j++) {
                    if (queryList[j].key === k) {
                      exists = true;
                      break;
                    }
                  }
                  if (!exists) {
                    queryList.push({ key: k, value: v });
                  }
                }
              }
            }
          }

          const headerList = [];
          if (_Array_isArray(rawReq.headers)) {
            for (let i = 0; i < rawReq.headers.length; i++) {
              const h = rawReq.headers[i];
              if (h && h.enabled !== false && typeof h.key === 'string') {
                const trimmedKey = _Reflect_apply(_String_prototype_trim, h.key, []);
                if (trimmedKey !== '') {
                  headerList.push({ key: trimmedKey, value: h.value !== undefined && h.value !== null ? _String(h.value) : '' });
                }
              }
            }
          } else if (rawReq.headers && typeof rawReq.headers === 'object') {
            const keys = _Object_keys(rawReq.headers);
            for (let i = 0; i < keys.length; i++) {
              const k = keys[i];
              const trimmedKey = _Reflect_apply(_String_prototype_trim, k, []);
              if (trimmedKey !== '') {
                const rawVal = rawReq.headers[k];
                headerList.push({ key: trimmedKey, value: rawVal !== undefined && rawVal !== null ? _String(rawVal) : '' });
              }
            }
          }

          const VALID_METHODS = { GET: 1, POST: 1, PUT: 1, PATCH: 1, DELETE: 1, HEAD: 1, OPTIONS: 1 };
          let requestMethod = typeof rawReq.method === 'string' && rawReq.method
            ? _Reflect_apply(_String_prototype_toUpperCase, _Reflect_apply(_String_prototype_trim, rawReq.method, []), [])
            : 'GET';
          let methodMutated = false;

          const rawBodyObj = rawReq.body || {};
          let bodyModeState = _String(rawBodyObj.mode || 'none');
          let rawBodyState = _String(rawBodyObj.raw || '');
          let bodyMutated = false;
          let urlencodedMutated = false;

          const urlencodedList = [];
          if (_Array_isArray(rawBodyObj.urlencoded)) {
            for (let i = 0; i < rawBodyObj.urlencoded.length; i++) {
              const u = rawBodyObj.urlencoded[i];
              if (u && u.enabled !== false && typeof u.key === 'string' && !isForbiddenKey(u.key)) {
                urlencodedList.push({ key: u.key, value: _String(u.value ?? '') });
              }
            }
          }

          const query = {
            get: function(k) {
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) return queryList[i].value;
              }
              return undefined;
            },
            set: function(k, v) {
              if (isForbiddenKey(k)) return;
              const kStr = _String(k);
              const vStr = v !== undefined && v !== null ? _String(v) : '';
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === kStr) {
                  queryList[i].value = vStr;
                  return;
                }
              }
              queryList.push({ key: kStr, value: vStr });
            },
            upsert: function(param) {
              if (!param || typeof param !== 'object') return;
              const k = _String(param.key || '');
              if (!k || isForbiddenKey(k)) return;
              const v = param.value !== undefined && param.value !== null ? _String(param.value) : '';
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) {
                  queryList[i].value = v;
                  return;
                }
              }
              queryList.push({ key: k, value: v });
            },
            add: function(param) {
              if (!param) return;
              if (typeof param === 'string') {
                const eq = param.indexOf('=');
                const k = eq >= 0 ? param.substring(0, eq) : param;
                const v = eq >= 0 ? param.substring(eq + 1) : '';
                if (k && !isForbiddenKey(k)) {
                  queryList.push({ key: k, value: v });
                }
              } else if (typeof param === 'object') {
                const k = _String(param.key || '');
                if (k && !isForbiddenKey(k)) {
                  const v = param.value !== undefined && param.value !== null ? _String(param.value) : '';
                  queryList.push({ key: k, value: v });
                }
              }
            },
            remove: function(k) {
              for (let i = queryList.length - 1; i >= 0; i--) {
                if (queryList[i].key === k) {
                  queryList.splice(i, 1);
                }
              }
            },
            has: function(k) {
              for (let i = 0; i < queryList.length; i++) {
                if (queryList[i].key === k) return true;
              }
              return false;
            },
            all: function() {
              const copy = [];
              for (let i = 0; i < queryList.length; i++) {
                copy.push({ key: queryList[i].key, value: queryList[i].value });
              }
              return copy;
            },
            count: function() {
              return queryList.length;
            },
            clear: function() {
              queryList.length = 0;
            },
            toString: function() {
              const parts = [];
              for (let i = 0; i < queryList.length; i++) {
                const item = queryList[i];
                parts.push(item.value !== '' ? item.key + '=' + item.value : item.key);
              }
              return parts.join('&');
            },
            getQueryString: function() {
              return this.toString();
            }
          };

          const headers = {
            get: function(k) {
              if (!k) return undefined;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  return headerList[i].value;
                }
              }
              return undefined;
            },
            set: function(k, v) {
              if (!k || isForbiddenKey(k)) return;
              const kStr = _String(k);
              const vStr = v !== undefined && v !== null ? _String(v) : '';
              const target = _Reflect_apply(_String_prototype_toLowerCase, kStr, []);
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  headerList[i].value = vStr;
                  return;
                }
              }
              headerList.push({ key: kStr, value: vStr });
            },
            upsert: function(header) {
              if (!header || typeof header !== 'object') return;
              const k = _String(header.key || '');
              if (!k || isForbiddenKey(k)) return;
              const target = _Reflect_apply(_String_prototype_toLowerCase, k, []);
              const v = header.value !== undefined && header.value !== null ? _String(header.value) : '';
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  headerList[i].key = k;
                  headerList[i].value = v;
                  return;
                }
              }
              headerList.push({ key: k, value: v });
            },
            add: function(header) {
              if (!header || typeof header !== 'object') return;
              const k = _String(header.key || '');
              if (!k || isForbiddenKey(k)) return;
              const v = header.value !== undefined && header.value !== null ? _String(header.value) : '';
              headerList.push({ key: k, value: v });
            },
            remove: function(k) {
              if (!k) return;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = headerList.length - 1; i >= 0; i--) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  headerList.splice(i, 1);
                }
              }
            },
            has: function(k) {
              if (!k) return false;
              const target = _Reflect_apply(_String_prototype_toLowerCase, _String(k), []);
              for (let i = 0; i < headerList.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, headerList[i].key, []) === target) {
                  return true;
                }
              }
              return false;
            },
            all: function() {
              const copy = [];
              for (let i = 0; i < headerList.length; i++) {
                copy.push({ key: headerList[i].key, value: headerList[i].value });
              }
              return copy;
            },
            count: function() {
              return headerList.length;
            },
            clear: function() {
              headerList.length = 0;
            },
            toObject: function() {
              const obj = _Object_create(null);
              for (let i = 0; i < headerList.length; i++) {
                const k = headerList[i].key;
                if (!isForbiddenKey(k)) {
                  obj[k] = headerList[i].value;
                }
              }
              return toSafePlainObject(obj);
            }
          };

          let protocol = '';
          let host = [];
          let path = [];
          const protoIdx = baseUrl.indexOf('://');
          let afterProto = baseUrl;
          if (protoIdx > 0) {
            protocol = _Reflect_apply(_String_prototype_toLowerCase, baseUrl.substring(0, protoIdx), []);
            afterProto = baseUrl.substring(protoIdx + 3);
          }
          const firstSlash = afterProto.indexOf('/');
          let hostPart = '';
          let pathPart = '';
          if (firstSlash >= 0) {
            hostPart = afterProto.substring(0, firstSlash);
            pathPart = afterProto.substring(firstSlash + 1);
          } else {
            hostPart = afterProto;
          }
          if (hostPart) {
            const rawHost = hostPart.split('.');
            for (let i = 0; i < rawHost.length; i++) {
              if (rawHost[i]) host.push(rawHost[i]);
            }
          }
          if (pathPart) {
            const rawPath = pathPart.split('/');
            for (let i = 0; i < rawPath.length; i++) {
              if (rawPath[i]) path.push(rawPath[i]);
            }
          }

          const url = {
            protocol: protocol,
            host: host,
            path: path,
            query: query,
            toString: function() {
              const qs = query.toString();
              return qs ? baseUrl + '?' + qs : baseUrl;
            },
            getQueryString: function() {
              return query.toString();
            },
            addQueryParams: function(params) {
              if (_Array_isArray(params)) {
                for (let i = 0; i < params.length; i++) {
                  query.add(params[i]);
                }
              } else if (typeof params === 'string') {
                query.add(params);
              }
            },
            removeQueryParams: function(params) {
              if (_Array_isArray(params)) {
                for (let i = 0; i < params.length; i++) {
                  query.remove(params[i]);
                }
              } else if (typeof params === 'string') {
                query.remove(params);
              }
            }
          };

          const urlencodedApi = {
            all: function() {
              const res = [];
              for (let i = 0; i < urlencodedList.length; i++) {
                res.push({ key: urlencodedList[i].key, value: urlencodedList[i].value });
              }
              return res;
            },
            get: function(k) {
              for (let i = 0; i < urlencodedList.length; i++) {
                if (urlencodedList[i].key === k) return urlencodedList[i].value;
              }
              return undefined;
            },
            has: function(k) {
              for (let i = 0; i < urlencodedList.length; i++) {
                if (urlencodedList[i].key === k) return true;
              }
              return false;
            },
            set: function(k, v) {
              if (!k || isForbiddenKey(k)) return;
              const keyStr = _String(k);
              const valStr = _String(v ?? '');
              bodyMutated = true;
              urlencodedMutated = true;
              for (let i = 0; i < urlencodedList.length; i++) {
                if (urlencodedList[i].key === keyStr) {
                  urlencodedList[i].value = valStr;
                  return;
                }
              }
              urlencodedList.push({ key: keyStr, value: valStr });
            },
            upsert: function(item) {
              if (!item || typeof item !== 'object') return;
              urlencodedApi.set(item.key, item.value);
            },
            add: function(item) {
              if (!item) return;
              bodyMutated = true;
              urlencodedMutated = true;
              if (typeof item === 'string') {
                const eq = item.indexOf('=');
                const k = eq >= 0 ? item.substring(0, eq) : item;
                const v = eq >= 0 ? item.substring(eq + 1) : '';
                if (k && !isForbiddenKey(k)) urlencodedList.push({ key: k, value: v });
              } else if (typeof item === 'object') {
                const k = _String(item.key || '');
                if (k && !isForbiddenKey(k)) urlencodedList.push({ key: k, value: _String(item.value ?? '') });
              }
            },
            remove: function(k) {
              bodyMutated = true;
              urlencodedMutated = true;
              for (let i = urlencodedList.length - 1; i >= 0; i--) {
                if (urlencodedList[i].key === k) urlencodedList.splice(i, 1);
              }
            },
            clear: function() {
              urlencodedList.length = 0;
              bodyMutated = true;
              urlencodedMutated = true;
            },
            toString: function() {
              const parts = [];
              for (let i = 0; i < urlencodedList.length; i++) {
                parts.push(_encodeURIComponent(urlencodedList[i].key) + '=' + _encodeURIComponent(urlencodedList[i].value));
              }
              return parts.join('&');
            }
          };

          const body = {
            urlencoded: urlencodedApi,
            formdata: {
              all: function() { return _Array_isArray(rawBodyObj.formdata) ? rawBodyObj.formdata : []; }
            },
            update: function(val) {
              bodyMutated = true;
              if (typeof val === 'string') {
                rawBodyState = val;
                if (bodyModeState === 'none' || bodyModeState === 'urlencoded' || bodyModeState === 'x-www-form-urlencoded') {
                  bodyModeState = 'raw';
                }
                return body;
              }
              if (val && typeof val === 'object') {
                if (typeof val.mode === 'string' && _Reflect_apply(_String_prototype_trim, val.mode, [])) {
                  bodyModeState = _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, val.mode, []), []);
                }
                if (val.raw !== undefined) {
                  rawBodyState = typeof val.raw === 'string' ? val.raw : _JSON_stringify(val.raw);
                }
                if (_Array_isArray(val.urlencoded)) {
                  urlencodedList.length = 0;
                  for (let i = 0; i < val.urlencoded.length; i++) {
                    const u = val.urlencoded[i];
                    if (u && typeof u.key === 'string' && !isForbiddenKey(u.key)) {
                      urlencodedList.push({ key: u.key, value: _String(u.value ?? '') });
                    }
                  }
                  urlencodedMutated = true;
                  if (typeof val.mode !== 'string') {
                    bodyModeState = 'urlencoded';
                  }
                }
              }
              return body;
            },
            toString: function() {
              if (bodyModeState === 'urlencoded' || bodyModeState === 'x-www-form-urlencoded') {
                return urlencodedApi.toString();
              }
              return rawBodyState;
            }
          };
          _Object_defineProperty(body, 'mode', {
            enumerable: true,
            configurable: true,
            get: function() { return bodyModeState; },
            set: function(v) {
              if (typeof v === 'string' && _Reflect_apply(_String_prototype_trim, v, [])) {
                bodyModeState = _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, v, []), []);
                bodyMutated = true;
              }
            }
          });
          _Object_defineProperty(body, 'raw', {
            enumerable: true,
            configurable: true,
            get: function() { return rawBodyState; },
            set: function(v) {
              rawBodyState = typeof v === 'string' ? v : _String(v ?? '');
              if (bodyModeState === 'none') {
                bodyModeState = 'raw';
              }
              bodyMutated = true;
            }
          });

          const VALID_AUTH_TYPES = {
            none: true,
            noauth: true,
            bearer: true,
            basic: true,
            apikey: true,
            oauth2: true,
            oauth1: true,
            awsv4: true,
            jwt: true,
            digest: true,
            hawk: true,
            edgegrid: true,
            asap: true,
            ntlm: true
          };

          function normalizeAuthType(t) {
            const s = typeof t === 'string'
              ? _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, t, []), [])
              : '';
            if (!VALID_AUTH_TYPES[s]) return 'none';
            return s === 'noauth' ? 'none' : s;
          }

          function normalizeAuthParamsInput(input) {
            const out = _Object_create(null);
            if (!input) return out;
            if (_Array_isArray(input)) {
              for (let i = 0; i < input.length; i++) {
                const entry = input[i];
                if (entry && typeof entry === 'object' && typeof entry.key === 'string' && !isForbiddenKey(entry.key)) {
                  if (entry.value !== undefined && entry.value !== null) {
                    out[entry.key] = _String(entry.value);
                  }
                }
              }
            } else if (typeof input === 'object') {
              const keys = _Object_keys(input);
              for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (!isForbiddenKey(k) && input[k] !== undefined && input[k] !== null) {
                  out[k] = _String(input[k]);
                }
              }
            }
            return out;
          }

          const authState = {
            type: rawReq.auth && typeof rawReq.auth === 'object' ? normalizeAuthType(rawReq.auth.type) : 'none',
            params: rawReq.auth && typeof rawReq.auth === 'object' ? normalizeAuthParamsInput(rawReq.auth.params) : _Object_create(null),
            mutated: false
          };

          const authParamsApi = {
            get: function(k) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, authState.params, [k]) ? authState.params[k] : undefined;
            },
            has: function(k) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, authState.params, [k]);
            },
            toObject: function() {
              return toSafePlainObject(authState.params);
            },
            all: function() {
              const keys = _Object_keys(authState.params);
              const list = [];
              for (let i = 0; i < keys.length; i++) {
                list.push({ key: keys[i], value: authState.params[keys[i]] });
              }
              return list;
            },
            each: function(cb) {
              if (typeof cb !== 'function') return;
              const keys = _Object_keys(authState.params);
              for (let i = 0; i < keys.length; i++) {
                cb({ key: keys[i], value: authState.params[keys[i]] });
              }
            },
            upsert: function(item) {
              if (!item || typeof item !== 'object') return;
              const k = _String(item.key || '');
              if (!k || isForbiddenKey(k)) return;
              authState.params[k] = _String(item.value ?? '');
              authState.mutated = true;
            },
            remove: function(k) {
              if (isForbiddenKey(k)) return;
              if (_Reflect_apply(_Object_prototype_hasOwnProperty, authState.params, [k])) {
                delete authState.params[k];
                authState.mutated = true;
              }
            },
            clear: function() {
              authState.params = _Object_create(null);
              authState.mutated = true;
            }
          };

          const auth = {
            parameters: function() {
              return authParamsApi;
            },
            toObject: function() {
              const out = toSafePlainObject(authState.params);
              out.type = authState.type;
              return out;
            },
            use: function(type, params) {
              authState.type = normalizeAuthType(type);
              authState.params = normalizeAuthParamsInput(params);
              authState.mutated = true;
              return auth;
            },
            update: function(params) {
              const incoming = normalizeAuthParamsInput(params);
              const keys = _Object_keys(incoming);
              for (let i = 0; i < keys.length; i++) {
                authState.params[keys[i]] = incoming[keys[i]];
              }
              authState.mutated = true;
              return auth;
            },
            clear: function() {
              authState.type = 'none';
              authState.params = _Object_create(null);
              authState.mutated = true;
              return auth;
            }
          };

          _Object_defineProperty(auth, 'type', {
            enumerable: true,
            configurable: true,
            get: function() { return authState.type; },
            set: function(v) {
              authState.type = normalizeAuthType(v);
              authState.mutated = true;
            }
          });

          const authSchemeNames = [
            'bearer', 'basic', 'apikey', 'oauth2', 'oauth1', 'awsv4', 'jwt', 'digest',
            'hawk', 'edgegrid', 'asap', 'ntlm'
          ];
          for (let i = 0; i < authSchemeNames.length; i++) {
            const schemeName = authSchemeNames[i];
            _Object_defineProperty(auth, schemeName, {
              enumerable: true,
              configurable: true,
              get: function() {
                return authState.type === schemeName ? authParamsApi : undefined;
              }
            });
          }

          const reqApi = {
            url: url,
            headers: headers,
            body: body,
            auth: auth,
            __getMutatedMethod: function() {
              return methodMutated ? requestMethod : undefined;
            },
            __getMutatedBody: function() {
              if (!bodyMutated) return undefined;
              const out = { mode: bodyModeState, raw: rawBodyState };
              if (urlencodedMutated || bodyModeState === 'urlencoded' || bodyModeState === 'x-www-form-urlencoded') {
                out.urlencoded = urlencodedApi.all();
              }
              return out;
            },
            __getMutatedAuth: function() {
              if (!authState.mutated) return undefined;
              const p = toSafePlainObject(authState.params);
              return _Object_keys(p).length > 0 ? { type: authState.type, params: p } : { type: authState.type };
            }
          };
          _Object_defineProperty(reqApi, 'method', {
            enumerable: true,
            configurable: true,
            get: function() { return requestMethod; },
            set: function(v) {
              const next = typeof v === 'string'
                ? _Reflect_apply(_String_prototype_toUpperCase, _Reflect_apply(_String_prototype_trim, v, []), [])
                : '';
              if (VALID_METHODS[next]) {
                requestMethod = next;
                methodMutated = true;
              }
            }
          });
          return reqApi;
        }

        function deepEqualValues(a, b, seen) {
          if (a === b) return true;
          if (_Number_isNaN(a) && _Number_isNaN(b)) return true;
          if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
          if (a instanceof _Date && b instanceof _Date) return a.getTime() === b.getTime();
          if (a instanceof _RegExp && b instanceof _RegExp) return _String(a) === _String(b);
          const aArr = _Array_isArray(a);
          const bArr = _Array_isArray(b);
          if (aArr !== bArr) return false;
          const pairs = seen || [];
          for (let i = 0; i < pairs.length; i++) {
            if (pairs[i][0] === a && pairs[i][1] === b) return true;
          }
          pairs.push([a, b]);
          if (aArr) {
            if (a.length !== b.length) return false;
            for (let i = 0; i < a.length; i++) {
              if (!deepEqualValues(a[i], b[i], pairs)) return false;
            }
            return true;
          }
          const aKeys = _Object_keys(a);
          const bKeys = _Object_keys(b);
          if (aKeys.length !== bKeys.length) return false;
          for (let i = 0; i < aKeys.length; i++) {
            const k = aKeys[i];
            if (!_Reflect_apply(_Object_prototype_hasOwnProperty, b, [k])) return false;
            if (!deepEqualValues(a[k], b[k], pairs)) return false;
          }
          return true;
        }

        function formatExpectVal(v, depth) {
          const d = depth || 0;
          if (v === null) return 'null';
          if (v === undefined) return 'undefined';
          if (typeof v === 'string') return _JSON_stringify(v);
          if (typeof v !== 'object') return _String(v);
          if (d >= 2) return _Array_isArray(v) ? '[Array]' : '[Object]';
          try {
            return _JSON_stringify(v);
          } catch {
            return _String(v);
          }
        }

        function resolveTypeName(v) {
          if (v === null) return 'null';
          if (v === undefined) return 'undefined';
          if (_Array_isArray(v)) return 'array';
          return typeof v;
        }

        function buildPmExpect(actual) {
          const state = { inverted: false, deep: false };

          function check(cond, posMsg, negMsg) {
            const passed = state.inverted ? !cond : Boolean(cond);
            if (!passed) {
              throw new _Error(state.inverted ? negMsg : posMsg);
            }
          }

          function beAssertion(expected) {
            const pass = state.deep ? deepEqualValues(actual, expected) : actual === expected;
            check(
              pass,
              'Expected ' + formatExpectVal(actual) + ' to be ' + formatExpectVal(expected),
              'Expected ' + formatExpectVal(actual) + ' not to be ' + formatExpectVal(expected)
            );
            return chain;
          }

          const chain = {};
          const passThroughProps = ['to', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same'];
          for (let i = 0; i < passThroughProps.length; i++) {
            const prop = passThroughProps[i];
            _Object_defineProperty(chain, prop, {
              enumerable: true,
              configurable: true,
              get: function() { return chain; }
            });
          }

          _Object_defineProperty(chain, 'not', {
            enumerable: true,
            configurable: true,
            get: function() { state.inverted = !state.inverted; return chain; }
          });
          _Object_defineProperty(chain, 'deep', {
            enumerable: true,
            configurable: true,
            get: function() { state.deep = true; return chain; }
          });

          const methods = {
            a: function(expectedType) {
              const t = _Reflect_apply(_String_prototype_toLowerCase, _String(expectedType || ''), []);
              const actualType = resolveTypeName(actual);
              check(
                actualType === t,
                'Expected ' + formatExpectVal(actual) + ' to be a ' + t + ' (got ' + actualType + ')',
                'Expected ' + formatExpectVal(actual) + ' not to be a ' + t
              );
              return chain;
            },
            an: function(expectedType) { return methods.a(expectedType); },
            equal: function(expected) {
              const pass = state.deep ? deepEqualValues(actual, expected) : actual == expected;
              check(
                pass,
                'Expected ' + formatExpectVal(actual) + ' to equal ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to equal ' + formatExpectVal(expected)
              );
              return chain;
            },
            equals: function(expected) { return methods.equal(expected); },
            eq: function(expected) {
              const pass = state.deep ? deepEqualValues(actual, expected) : actual === expected;
              check(
                pass,
                'Expected ' + formatExpectVal(actual) + ' to strictly equal ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to strictly equal ' + formatExpectVal(expected)
              );
              return chain;
            },
            eql: function(expected) {
              check(
                deepEqualValues(actual, expected),
                'Expected ' + formatExpectVal(actual) + ' to deeply equal ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to deeply equal ' + formatExpectVal(expected)
              );
              return chain;
            },
            include: function(expected) {
              let found = false;
              if (typeof actual === 'string') {
                found = actual.indexOf(_String(expected)) >= 0;
              } else if (_Array_isArray(actual)) {
                for (let i = 0; i < actual.length; i++) {
                  if (state.deep ? deepEqualValues(actual[i], expected) : actual[i] === expected) {
                    found = true;
                    break;
                  }
                }
              } else if (actual && typeof actual === 'object' && expected && typeof expected === 'object') {
                found = true;
                const keys = _Object_keys(expected);
                for (let i = 0; i < keys.length; i++) {
                  const k = keys[i];
                  if (!_Reflect_apply(_Object_prototype_hasOwnProperty, actual, [k]) || !deepEqualValues(actual[k], expected[k])) {
                    found = false;
                    break;
                  }
                }
              }
              check(
                found,
                'Expected ' + formatExpectVal(actual) + ' to include ' + formatExpectVal(expected),
                'Expected ' + formatExpectVal(actual) + ' not to include ' + formatExpectVal(expected)
              );
              return chain;
            },
            includes: function(expected) { return methods.include(expected); },
            contain: function(expected) { return methods.include(expected); },
            contains: function(expected) { return methods.include(expected); },
            property: function(propName, expectedVal) {
              const key = _String(propName);
              const hasProp = actual !== null && actual !== undefined && _Reflect_apply(_Object_prototype_hasOwnProperty, _Object(actual), [key]);
              if (arguments.length >= 2 && hasProp) {
                const valMatch = state.deep ? deepEqualValues(actual[key], expectedVal) : actual[key] === expectedVal;
                check(
                  hasProp && valMatch,
                  'Expected property ' + key + ' to equal ' + formatExpectVal(expectedVal) + ' (got ' + formatExpectVal(actual[key]) + ')',
                  'Expected property ' + key + ' not to equal ' + formatExpectVal(expectedVal)
                );
              } else {
                check(
                  hasProp,
                  'Expected ' + formatExpectVal(actual) + ' to have property ' + key,
                  'Expected ' + formatExpectVal(actual) + ' not to have property ' + key
                );
              }
              return chain;
            },
            lengthOf: function(expectedLen) {
              const actualLen = actual !== null && actual !== undefined && typeof actual.length === 'number'
                ? actual.length
                : (actual && typeof actual === 'object' ? _Object_keys(actual).length : undefined);
              check(
                actualLen === expectedLen,
                'Expected length ' + expectedLen + ' but got ' + actualLen,
                'Expected length not to be ' + expectedLen
              );
              return chain;
            },
            above: function(n) {
              check(typeof actual === 'number' && actual > n, 'Expected ' + actual + ' to be above ' + n, 'Expected ' + actual + ' not to be above ' + n);
              return chain;
            },
            gt: function(n) { return methods.above(n); },
            below: function(n) {
              check(typeof actual === 'number' && actual < n, 'Expected ' + actual + ' to be below ' + n, 'Expected ' + actual + ' not to be below ' + n);
              return chain;
            },
            lt: function(n) { return methods.below(n); },
            least: function(n) {
              check(typeof actual === 'number' && actual >= n, 'Expected ' + actual + ' to be at least ' + n, 'Expected ' + actual + ' not to be at least ' + n);
              return chain;
            },
            gte: function(n) { return methods.least(n); },
            most: function(n) {
              check(typeof actual === 'number' && actual <= n, 'Expected ' + actual + ' to be at most ' + n, 'Expected ' + actual + ' not to be at most ' + n);
              return chain;
            },
            lte: function(n) { return methods.most(n); },
            match: function(regex) {
              const re = regex instanceof _RegExp ? regex : new _RegExp(_String(regex));
              check(typeof actual === 'string' && re.test(actual), 'Expected ' + formatExpectVal(actual) + ' to match ' + _String(re), 'Expected ' + formatExpectVal(actual) + ' not to match ' + _String(re));
              return chain;
            },
            oneOf: function(list) {
              const arr = _Array_isArray(list) ? list : [];
              let found = false;
              for (let i = 0; i < arr.length; i++) {
                if (arr[i] === actual) { found = true; break; }
              }
              check(found, 'Expected ' + formatExpectVal(actual) + ' to be one of ' + formatExpectVal(arr), 'Expected ' + formatExpectVal(actual) + ' not to be one of ' + formatExpectVal(arr));
              return chain;
            }
          };

          const getterChecks = {
            ok: function() { check(Boolean(actual), 'Expected ' + formatExpectVal(actual) + ' to be truthy', 'Expected ' + formatExpectVal(actual) + ' to be falsy'); return chain; },
            true: function() { check(actual === true, 'Expected ' + formatExpectVal(actual) + ' to be true', 'Expected ' + formatExpectVal(actual) + ' not to be true'); return chain; },
            false: function() { check(actual === false, 'Expected ' + formatExpectVal(actual) + ' to be false', 'Expected ' + formatExpectVal(actual) + ' not to be false'); return chain; },
            null: function() { check(actual === null, 'Expected ' + formatExpectVal(actual) + ' to be null', 'Expected ' + formatExpectVal(actual) + ' not to be null'); return chain; },
            undefined: function() { check(actual === undefined, 'Expected ' + formatExpectVal(actual) + ' to be undefined', 'Expected ' + formatExpectVal(actual) + ' not to be undefined'); return chain; },
            exist: function() { check(actual !== null && actual !== undefined, 'Expected value to exist', 'Expected value not to exist'); return chain; },
            empty: function() {
              let isEmpty = false;
              if (typeof actual === 'string' || _Array_isArray(actual)) isEmpty = actual.length === 0;
              else if (actual && typeof actual === 'object') isEmpty = _Object_keys(actual).length === 0;
              check(isEmpty, 'Expected ' + formatExpectVal(actual) + ' to be empty', 'Expected ' + formatExpectVal(actual) + ' not to be empty');
              return chain;
            }
          };

          const mKeys = _Object_keys(methods);
          for (let i = 0; i < mKeys.length; i++) {
            const k = mKeys[i];
            chain[k] = methods[k];
            beAssertion[k] = methods[k];
          }
          const gKeys = _Object_keys(getterChecks);
          for (let i = 0; i < gKeys.length; i++) {
            const gk = gKeys[i];
            _Object_defineProperty(chain, gk, { enumerable: true, configurable: true, get: getterChecks[gk] });
            _Object_defineProperty(beAssertion, gk, { enumerable: true, configurable: true, get: getterChecks[gk] });
          }
          for (let i = 0; i < passThroughProps.length; i++) {
            const p = passThroughProps[i];
            _Object_defineProperty(beAssertion, p, { enumerable: true, configurable: true, get: function() { return chain; } });
          }
          _Object_defineProperty(beAssertion, 'not', {
            enumerable: true,
            configurable: true,
            get: function() { state.inverted = !state.inverted; return chain; }
          });
          _Object_defineProperty(beAssertion, 'deep', {
            enumerable: true,
            configurable: true,
            get: function() { state.deep = true; return chain; }
          });
          _Object_defineProperty(chain, 'be', {
            enumerable: true,
            configurable: true,
            get: function() { return beAssertion; }
          });
          _Object_defineProperty(beAssertion, 'be', {
            enumerable: true,
            configurable: true,
            get: function() { return beAssertion; }
          });
          chain.length = methods.lengthOf;
          return chain;
        }

        function parseCookiesReadOnly(reqObj, respObj, initialJarCookies) {
          const cookieList = [];
          const cookieMap = _Object_create(null);
          const recordedMutations = [];

          function extractHostFromUrl(u) {
            try {
              const str = _Reflect_apply(_String_prototype_trim, _String(u || ''), []);
              if (!str) return '';
              const afterScheme = str.replace(/^https?:\/\//i, '');
              const slashIdx = afterScheme.indexOf('/');
              const authority = slashIdx >= 0 ? afterScheme.slice(0, slashIdx) : afterScheme;
              const qIdx = authority.indexOf('?');
              const cleanAuth = qIdx >= 0 ? authority.slice(0, qIdx) : authority;
              return _Reflect_apply(_String_prototype_toLowerCase, cleanAuth.split(':')[0], []);
            } catch {
              return '';
            }
          }

          function addCookie(name, value, attrs) {
            const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
            if (!cleanName || isForbiddenKey(cleanName)) return;
            const entry = {
              name: cleanName,
              value: _String(value ?? ''),
              domain: attrs && attrs.domain ? _Reflect_apply(_String_prototype_toLowerCase, _String(attrs.domain), []) : '',
              path: attrs && attrs.path ? _String(attrs.path) : '/',
              expires: attrs && typeof attrs.expires === 'number' ? attrs.expires : null,
              httpOnly: Boolean(attrs && attrs.httpOnly),
              secure: Boolean(attrs && attrs.secure),
              sameSite: attrs && attrs.sameSite ? _String(attrs.sameSite) : ''
            };
            let existingIdx = -1;
            for (let i = 0; i < cookieList.length; i++) {
              const c = cookieList[i];
              if (c.name === cleanName && (!entry.domain || !c.domain || c.domain === entry.domain)) {
                existingIdx = i;
                break;
              }
            }
            if (existingIdx >= 0) {
              cookieList[existingIdx] = entry;
            } else {
              cookieList.push(entry);
            }
            cookieMap[cleanName] = entry.value;
          }

          if (_Array_isArray(initialJarCookies)) {
            for (let i = 0; i < initialJarCookies.length; i++) {
              const c = initialJarCookies[i];
              if (c && typeof c.name === 'string') {
                addCookie(c.name, c.value, c);
              }
            }
          }

          function removeWorkingCookie(name, domain) {
            const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
            const cleanDom = domain ? extractHostFromUrl(domain) : '';
            for (let i = cookieList.length - 1; i >= 0; i--) {
              const curDom = cookieList[i].domain;
              if (cookieList[i].name === cleanName && (!cleanDom || !curDom || curDom === cleanDom || cleanDom.endsWith('.' + curDom))) {
                cookieList.splice(i, 1);
              }
            }
            let stillHas = false;
            for (let i = 0; i < cookieList.length; i++) {
              if (cookieList[i].name === cleanName) {
                cookieMap[cleanName] = cookieList[i].value;
                stillHas = true;
                break;
              }
            }
            if (!stillHas) {
              delete cookieMap[cleanName];
            }
          }

          function clearWorkingCookies(domain) {
            const cleanDom = domain ? extractHostFromUrl(domain) : '';
            if (!cleanDom) {
              cookieList.length = 0;
              const mapKeys = _Object_keys(cookieMap);
              for (let i = 0; i < mapKeys.length; i++) {
                delete cookieMap[mapKeys[i]];
              }
              return;
            }
            for (let i = cookieList.length - 1; i >= 0; i--) {
              const curDom = cookieList[i].domain;
              if (!curDom || curDom === cleanDom || cleanDom.endsWith('.' + curDom)) {
                const rmName = cookieList[i].name;
                cookieList.splice(i, 1);
                let anyLeft = false;
                for (let j = 0; j < cookieList.length; j++) {
                  if (cookieList[j].name === rmName) { anyLeft = true; break; }
                }
                if (!anyLeft) {
                  delete cookieMap[rmName];
                }
              }
            }
          }

          function parseSetCookieHeader(raw) {
            if (!raw || typeof raw !== 'string') return;
            const parts = raw.split(/,(?=\s*[^;=,\s]+=)/);
            for (let i = 0; i < parts.length; i++) {
              const segs = parts[i].split(';');
              if (!segs.length) continue;
              const first = _Reflect_apply(_String_prototype_trim, segs[0], []);
              const eq = first.indexOf('=');
              if (eq <= 0) continue;
              const name = _Reflect_apply(_String_prototype_trim, first.substring(0, eq), []);
              const value = _Reflect_apply(_String_prototype_trim, first.substring(eq + 1), []);
              const attrs = {};
              for (let j = 1; j < segs.length; j++) {
                const attr = _Reflect_apply(_String_prototype_trim, segs[j], []);
                const aeq = attr.indexOf('=');
                const ak = _Reflect_apply(_String_prototype_toLowerCase, _Reflect_apply(_String_prototype_trim, aeq >= 0 ? attr.substring(0, aeq) : attr, []), []);
                const av = aeq >= 0 ? _Reflect_apply(_String_prototype_trim, attr.substring(aeq + 1), []) : '';
                if (ak === 'domain') attrs.domain = av;
                else if (ak === 'path') attrs.path = av;
                else if (ak === 'httponly') attrs.httpOnly = true;
                else if (ak === 'secure') attrs.secure = true;
                else if (ak === 'samesite') attrs.sameSite = av;
              }
              addCookie(name, value, attrs);
            }
          }

          function parseRequestCookieHeader(raw) {
            if (!raw || typeof raw !== 'string') return;
            const pairs = raw.split(';');
            for (let i = 0; i < pairs.length; i++) {
              const pair = _Reflect_apply(_String_prototype_trim, pairs[i], []);
              if (!pair) continue;
              const eq = pair.indexOf('=');
              if (eq <= 0) continue;
              addCookie(
                _Reflect_apply(_String_prototype_trim, pair.substring(0, eq), []),
                _Reflect_apply(_String_prototype_trim, pair.substring(eq + 1), []),
                null
              );
            }
          }

          if (reqObj && reqObj.headers) {
            if (_Array_isArray(reqObj.headers)) {
              for (let i = 0; i < reqObj.headers.length; i++) {
                const h = reqObj.headers[i];
                if (h && h.enabled !== false && typeof h.key === 'string' && _Reflect_apply(_String_prototype_toLowerCase, h.key, []) === 'cookie') {
                  parseRequestCookieHeader(_String(h.value || ''));
                }
              }
            } else if (typeof reqObj.headers === 'object') {
              const hKeys = _Object_keys(reqObj.headers);
              for (let i = 0; i < hKeys.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, hKeys[i], []) === 'cookie') {
                  parseRequestCookieHeader(_String(reqObj.headers[hKeys[i]] || ''));
                }
              }
            }
          }

          if (respObj && respObj.headers && typeof respObj.headers === 'object') {
            const rKeys = _Object_keys(respObj.headers);
            for (let i = 0; i < rKeys.length; i++) {
              if (_Reflect_apply(_String_prototype_toLowerCase, rKeys[i], []) === 'set-cookie') {
                parseSetCookieHeader(_String(respObj.headers[rKeys[i]] || ''));
              }
            }
          }

          const currentReqUrl = reqObj && typeof reqObj.url === 'string' ? reqObj.url : '';
          const invokeCb = function(cb, err, res) {
            if (typeof cb === 'function') {
              cb(err, res);
            }
            return res;
          };

          const setInJar = function(targetUrl, nameOrObj, valOrCb, maybeCb) {
            const resolvedUrl = _String(targetUrl || currentReqUrl || '');
            const targetHost = extractHostFromUrl(resolvedUrl);
            const cb = typeof valOrCb === 'function' ? valOrCb : maybeCb;
            let cookieInput;
            if (nameOrObj && typeof nameOrObj === 'object') {
              cookieInput = {
                name: _Reflect_apply(_String_prototype_trim, _String(nameOrObj.name || ''), []),
                value: _String(nameOrObj.value ?? ''),
                domain: nameOrObj.domain ? _String(nameOrObj.domain) : targetHost,
                path: nameOrObj.path ? _String(nameOrObj.path) : '/',
                ...(typeof nameOrObj.expires === 'number' ? { expires: nameOrObj.expires } : {}),
                ...(typeof nameOrObj.httpOnly === 'boolean' ? { httpOnly: nameOrObj.httpOnly } : {}),
                ...(typeof nameOrObj.secure === 'boolean' ? { secure: nameOrObj.secure } : {}),
                ...(typeof nameOrObj.sameSite === 'string' ? { sameSite: nameOrObj.sameSite } : {})
              };
            } else {
              cookieInput = {
                name: _Reflect_apply(_String_prototype_trim, _String(nameOrObj || ''), []),
                value: typeof valOrCb === 'function' ? '' : _String(valOrCb ?? ''),
                domain: targetHost,
                path: '/'
              };
            }
            if (!cookieInput.name || isForbiddenKey(cookieInput.name)) {
              return invokeCb(cb, null, undefined);
            }
            addCookie(cookieInput.name, cookieInput.value, cookieInput);
            if (recordedMutations.length < 200) {
              recordedMutations.push({
                op: 'set',
                ...(resolvedUrl ? { url: resolvedUrl } : {}),
                ...(cookieInput.domain ? { domain: cookieInput.domain } : {}),
                name: cookieInput.name,
                cookie: cookieInput
              });
            }
            return invokeCb(cb, null, _Object_assign({}, cookieInput));
          };

          const filterByUrlDomain = function(targetUrl) {
            const host = extractHostFromUrl(targetUrl);
            const out = [];
            for (let i = 0; i < cookieList.length; i++) {
              const c = cookieList[i];
              if (!host || !c.domain || c.domain === host || host.endsWith('.' + c.domain)) {
                out.push(_Object_assign({}, c));
              }
            }
            return out;
          };

          return {
            has: function(name) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, cookieMap, [_String(name || '')]);
            },
            get: function(name) {
              const k = _String(name || '');
              return _Reflect_apply(_Object_prototype_hasOwnProperty, cookieMap, [k]) ? cookieMap[k] : undefined;
            },
            one: function(name) {
              const k = _String(name || '');
              for (let i = 0; i < cookieList.length; i++) {
                if (cookieList[i].name === k) return _Object_assign({}, cookieList[i]);
              }
              return undefined;
            },
            all: function() {
              const out = [];
              for (let i = 0; i < cookieList.length; i++) {
                out.push(_Object_assign({}, cookieList[i]));
              }
              return out;
            },
            toObject: function() {
              return toSafePlainObject(cookieMap);
            },
            each: function(cb) {
              if (typeof cb !== 'function') return;
              for (let i = 0; i < cookieList.length; i++) {
                cb(_Object_assign({}, cookieList[i]));
              }
            },
            set: function(nameOrObj, value) {
              return setInJar(currentReqUrl, nameOrObj, value);
            },
            unset: function(name) {
              const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
              if (!cleanName || isForbiddenKey(cleanName)) return;
              removeWorkingCookie(cleanName, currentReqUrl);
              if (recordedMutations.length < 200) {
                recordedMutations.push({
                  op: 'unset',
                  ...(currentReqUrl ? { url: currentReqUrl } : {}),
                  name: cleanName
                });
              }
            },
            clear: function() {
              clearWorkingCookies(currentReqUrl);
              if (recordedMutations.length < 200) {
                recordedMutations.push({
                  op: 'clear',
                  ...(currentReqUrl ? { url: currentReqUrl } : {})
                });
              }
            },
            jar: function() {
              return {
                get: function(url, name, cb) {
                  const targetName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
                  const matched = filterByUrlDomain(url);
                  let found = null;
                  for (let i = 0; i < matched.length; i++) {
                    if (matched[i].name === targetName) { found = matched[i].value; break; }
                  }
                  return invokeCb(cb, null, found);
                },
                getAll: function(url, cb) {
                  return invokeCb(cb, null, filterByUrlDomain(url));
                },
                set: function(url, nameOrObj, valueOrCb, cb) {
                  return setInJar(url, nameOrObj, valueOrCb, cb);
                },
                unset: function(url, name, cb) {
                  const cleanName = _Reflect_apply(_String_prototype_trim, _String(name || ''), []);
                  if (cleanName && !isForbiddenKey(cleanName)) {
                    removeWorkingCookie(cleanName, url);
                    if (recordedMutations.length < 200) {
                      recordedMutations.push({
                        op: 'unset',
                        url: _String(url || ''),
                        name: cleanName
                      });
                    }
                  }
                  return invokeCb(cb, null, undefined);
                },
                clear: function(url, cb) {
                  clearWorkingCookies(url);
                  if (recordedMutations.length < 200) {
                    recordedMutations.push({
                      op: 'clear',
                      url: _String(url || '')
                    });
                  }
                  return invokeCb(cb, null, undefined);
                }
              };
            },
            __getMutations: function() {
              return recordedMutations.slice();
            }
          };
        }

        function normalizeSendRequestArg(reqArg) {
          if (typeof reqArg === 'string') {
            return { url: reqArg, method: 'GET', headers: {} };
          }
          if (!reqArg || typeof reqArg !== 'object') {
            throw new _Error('pm.sendRequest expects a URL string or request object.');
          }
          const url = typeof reqArg.url === 'string'
            ? reqArg.url
            : (reqArg.url && typeof reqArg.url.toString === 'function' ? _String(reqArg.url.toString()) : '');
          const trimmedMethod = typeof reqArg.method === 'string' ? _Reflect_apply(_String_prototype_trim, reqArg.method, []) : '';
          const method = trimmedMethod
            ? _Reflect_apply(_String_prototype_toUpperCase, trimmedMethod, [])
            : 'GET';
          const headers = {};
          const rawHeaders = reqArg.header !== undefined ? reqArg.header : reqArg.headers;
          if (_Array_isArray(rawHeaders)) {
            for (let i = 0; i < rawHeaders.length; i++) {
              const h = rawHeaders[i];
              if (h && h.disabled !== true && h.enabled !== false && typeof h.key === 'string') {
                const hk = _Reflect_apply(_String_prototype_trim, h.key, []);
                if (hk && !isForbiddenKey(hk)) {
                  headers[hk] = _String(h.value ?? '');
                }
              }
            }
          } else if (rawHeaders && typeof rawHeaders === 'object') {
            const hKeys = _Object_keys(rawHeaders);
            for (let i = 0; i < hKeys.length; i++) {
              const hk = _Reflect_apply(_String_prototype_trim, _String(hKeys[i]), []);
              if (hk && !isForbiddenKey(hk)) {
                headers[hk] = _String(rawHeaders[hKeys[i]] ?? '');
              }
            }
          } else if (typeof rawHeaders === 'string') {
            const lines = rawHeaders.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
              const idx = lines[i].indexOf(':');
              if (idx > 0) {
                const k = _Reflect_apply(_String_prototype_trim, lines[i].substring(0, idx), []);
                const v = _Reflect_apply(_String_prototype_trim, lines[i].substring(idx + 1), []);
                if (k && !isForbiddenKey(k)) headers[k] = v;
              }
            }
          }

          let body;
          if (typeof reqArg.body === 'string') {
            body = reqArg.body;
          } else if (reqArg.body && typeof reqArg.body === 'object') {
            const mode = _Reflect_apply(_String_prototype_toLowerCase, _String(reqArg.body.mode || 'raw'), []);
            if (mode === 'raw') {
              body = typeof reqArg.body.raw === 'string' ? reqArg.body.raw : _JSON_stringify(reqArg.body.raw ?? '');
            } else if (mode === 'urlencoded' && _Array_isArray(reqArg.body.urlencoded)) {
              const pairs = [];
              for (let i = 0; i < reqArg.body.urlencoded.length; i++) {
                const p = reqArg.body.urlencoded[i];
                if (p && p.disabled !== true && p.enabled !== false && typeof p.key === 'string') {
                  pairs.push(_encodeURIComponent(p.key) + '=' + _encodeURIComponent(_String(p.value ?? '')));
                }
              }
              body = pairs.join('&');
              const hKeys = _Object_keys(headers);
              let hasCt = false;
              for (let i = 0; i < hKeys.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, hKeys[i], []) === 'content-type') { hasCt = true; break; }
              }
              if (!hasCt) headers['Content-Type'] = 'application/x-www-form-urlencoded';
            } else if (mode === 'graphql' && reqArg.body.graphql && typeof reqArg.body.graphql === 'object') {
              body = _JSON_stringify({
                query: reqArg.body.graphql.query || '',
                variables: reqArg.body.graphql.variables || undefined
              });
              const hKeys = _Object_keys(headers);
              let hasCt = false;
              for (let i = 0; i < hKeys.length; i++) {
                if (_Reflect_apply(_String_prototype_toLowerCase, hKeys[i], []) === 'content-type') { hasCt = true; break; }
              }
              if (!hasCt) headers['Content-Type'] = 'application/json';
            } else if (reqArg.body.raw !== undefined) {
              body = _String(reqArg.body.raw);
            }
          }

          return {
            url: url,
            method: method,
            headers: headers,
            ...(body !== undefined ? { body: body } : {})
          };
        }

        function buildSendRequestPmResponse(res) {
          const respHeaders = (res && res.headers && typeof res.headers === 'object') ? res.headers : {};
          const bodyStr = typeof res.body === 'string' ? res.body : '';
          return {
            code: res.status,
            status: res.statusText || '',
            responseTime: res.timeMs || 0,
            responseSize: res.sizeBytes || 0,
            headers: {
              get: function(name) {
                const lower = _Reflect_apply(_String_prototype_toLowerCase, _String(name || ''), []);
                const keys = _Object_keys(respHeaders);
                for (let i = 0; i < keys.length; i++) {
                  if (_Reflect_apply(_String_prototype_toLowerCase, keys[i], []) === lower) return respHeaders[keys[i]];
                }
                return undefined;
              },
              has: function(name) {
                const lower = _Reflect_apply(_String_prototype_toLowerCase, _String(name || ''), []);
                const keys = _Object_keys(respHeaders);
                for (let i = 0; i < keys.length; i++) {
                  if (_Reflect_apply(_String_prototype_toLowerCase, keys[i], []) === lower) return true;
                }
                return false;
              },
              all: function() {
                const keys = _Object_keys(respHeaders);
                const out = [];
                for (let i = 0; i < keys.length; i++) {
                  out.push({ key: keys[i], value: respHeaders[keys[i]] });
                }
                return out;
              },
              toObject: function() {
                return toSafePlainObject(respHeaders);
              }
            },
            text: function() { return bodyStr; },
            json: function() { return _JSON_parse(bodyStr); }
          };
        }

        function buildScriptSandboxContext(opts) {
          const currentEnv = opts.currentEnv;
          const currentCollectionVars = opts.currentCollectionVars;
          const currentVars = opts.currentVars;
          const currentIterationData = opts.currentIterationData;
          const request = opts.request;
          const response = opts.response;
          const rawInfo = opts.info && typeof opts.info === 'object' ? opts.info : {};
          const collectedTestResults = [];
          let skipRequestFlag = false;
          let nextRequestSet = false;
          let nextRequestTarget = null;
          let sendRequestSeq = 0;
          const pendingSendRequests = _Object_create(null);
          let pendingSendRequestCount = 0;
          let asyncErrorCaught = null;

          const cookiesApi = parseCookiesReadOnly(request, response, opts.jarCookies);

          function pmSendRequest(reqArg, callback) {
            if (!opts.canSendRequest()) {
              const err = new _Error('pm.sendRequest is not available in this execution context.');
              if (typeof callback === 'function') {
                callback(err, undefined);
                return _Promise.resolve(undefined);
              }
              return _Promise.reject(err);
            }
            let normalized;
            try {
              normalized = normalizeSendRequestArg(reqArg);
            } catch (err) {
              if (typeof callback === 'function') {
                callback(err, undefined);
                return _Promise.resolve(undefined);
              }
              return _Promise.reject(err);
            }
            const callId = 'sr_' + (++sendRequestSeq);
            return new _Promise(function(resolve, reject) {
              pendingSendRequests[callId] = {
                callback: typeof callback === 'function' ? callback : null,
                resolve: resolve,
                reject: reject
              };
              pendingSendRequestCount++;
              opts.dispatchSendRequest(callId, normalized);
            });
          }

          function deliverSendRequestResponse(callId, errMsg, resObj) {
            const entry = pendingSendRequests[callId];
            if (!entry) return false;
            delete pendingSendRequests[callId];
            pendingSendRequestCount = _Math_max(0, pendingSendRequestCount - 1);

            if (errMsg) {
              const errObj = new _Error(_String(errMsg));
              if (entry.callback) {
                try {
                  entry.callback(errObj, undefined);
                } catch (cbErr) {
                  if (!asyncErrorCaught) asyncErrorCaught = cbErr;
                }
                entry.resolve(undefined);
              } else {
                entry.reject(errObj);
              }
            } else {
              const pmRes = buildSendRequestPmResponse(resObj || {});
              if (entry.callback) {
                try {
                  entry.callback(null, pmRes);
                } catch (cbErr) {
                  if (!asyncErrorCaught) asyncErrorCaught = cbErr;
                }
                entry.resolve(pmRes);
              } else {
                entry.resolve(pmRes);
              }
            }
            return true;
          }

          function resolveVariableValue(k) {
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentVars, [k])) return currentVars[k];
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k]) && !isForbiddenKey(k)) {
              return currentIterationData[k];
            }
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k])) return currentEnv[k];
            if (_Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k])) return currentCollectionVars[k];
            return undefined;
          }

          const pm = {
            request: createPmRequest(request),
            cookies: cookiesApi,
            sendRequest: pmSendRequest,
            environment: {
              get: function(k) {
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k]) ? currentEnv[k] : undefined;
              },
              set: function(k, v) {
                if (isForbiddenKey(k)) return;
                currentEnv[k] = _String(v);
              },
              unset: function(k) { delete currentEnv[k]; },
              has: function(k) { return _Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k]); },
              toObject: function() { return toSafePlainObject(currentEnv); }
            },
            collectionVariables: {
              get: function(k) {
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k])
                  ? currentCollectionVars[k]
                  : undefined;
              },
              set: function(k, v) {
                if (isForbiddenKey(k)) return;
                currentCollectionVars[k] = _String(v);
              },
              unset: function(k) { delete currentCollectionVars[k]; },
              has: function(k) { return _Reflect_apply(_Object_prototype_hasOwnProperty, currentCollectionVars, [k]); },
              clear: function() {
                const keys = _Object_keys(currentCollectionVars);
                for (let i = 0; i < keys.length; i++) {
                  delete currentCollectionVars[keys[i]];
                }
              },
              toObject: function() { return toSafePlainObject(currentCollectionVars); }
            },
            variables: {
              get: resolveVariableValue,
              set: function(k, v) {
                if (isForbiddenKey(k)) return;
                currentVars[k] = _String(v);
              },
              has: function(k) {
                return resolveVariableValue(k) !== undefined;
              },
              replaceIn: function(template) {
                return _String(template ?? '').replace(/\{\{\s*([^}\s]+)\s*\}\}/g, function(match, varName) {
                  const val = resolveVariableValue(varName);
                  if (val !== undefined) return _String(val);
                  if (varName.charAt(0) === '$') {
                    const dyn = resolveDynamicVariable(varName);
                    if (dyn !== undefined) return dyn;
                  }
                  return match;
                });
              },
              toObject: function() { return toSafePlainObject(currentVars); }
            },
            iterationData: {
              get: function(k) {
                if (!k || isForbiddenKey(k)) return undefined;
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k])
                  ? currentIterationData[k]
                  : undefined;
              },
              has: function(k) {
                if (!k || isForbiddenKey(k)) return false;
                return _Reflect_apply(_Object_prototype_hasOwnProperty, currentIterationData, [k]);
              },
              toObject: function() { return toSafePlainObject(currentIterationData); }
            },
            info: _Object_freeze({
              eventName: rawInfo.eventName === 'test' ? 'test' : 'prerequest',
              requestName: typeof rawInfo.requestName === 'string' ? rawInfo.requestName : '',
              requestId: typeof rawInfo.requestId === 'string' ? rawInfo.requestId : '',
              iteration: typeof rawInfo.iteration === 'number' && _Number_isFinite(rawInfo.iteration) ? rawInfo.iteration : 0,
              iterationCount: typeof rawInfo.iterationCount === 'number' && _Number_isFinite(rawInfo.iterationCount) ? rawInfo.iterationCount : 1
            }),
            execution: {
              setNextRequest: function(target) {
                nextRequestSet = true;
                nextRequestTarget = target === null ? null : _String(target);
              },
              skipRequest: function() {
                skipRequestFlag = true;
              }
            },
            response: response ? {
              code: response.status,
              status: response.statusText,
              responseTime: response.timeMs || 0,
              headers: response.headers || {},
              json: function() {
                return typeof response.data === 'object' && response.data !== null
                  ? response.data
                  : _JSON_parse(response.data || '{}');
              },
              text: function() {
                return typeof response.data === 'string' ? response.data : _JSON_stringify(response.data || '');
              },
              cookies: cookiesApi,
              to: {
                have: {
                  status: function(code) {
                    if (typeof code === 'string') {
                      const actualText = _Reflect_apply(_String_prototype_toLowerCase, _String(response.statusText || ''), []);
                      const expectedText = _Reflect_apply(_String_prototype_toLowerCase, code, []);
                      if (actualText !== expectedText) {
                        throw new _Error('Expected status "' + code + '" but got "' + response.statusText + '"');
                      }
                      return;
                    }
                    if (response.status !== code) {
                      throw new _Error('Expected status code ' + code + ' but got ' + response.status);
                    }
                  },
                  header: function(key, expectedValue) {
                    const targetKey = _Reflect_apply(_String_prototype_toLowerCase, _String(key || ''), []);
                    const hdrs = response.headers || {};
                    const hKeys = _Object_keys(hdrs);
                    let found = false;
                    let matchedValue;
                    for (let i = 0; i < hKeys.length; i++) {
                      const hk = hKeys[i];
                      if (_Reflect_apply(_String_prototype_toLowerCase, _String(hk), []) === targetKey) {
                        found = true;
                        matchedValue = hdrs[hk];
                        break;
                      }
                    }
                    if (!found) {
                      throw new _Error('Expected response header "' + key + '" to exist');
                    }
                    if (arguments.length >= 2 && _String(matchedValue) !== _String(expectedValue)) {
                      throw new _Error('Expected header "' + key + '" to equal "' + expectedValue + '" but got "' + matchedValue + '"');
                    }
                  },
                  jsonBody: function(pathOrObj, expectedVal) {
                    let parsed;
                    try {
                      parsed = typeof response.data === 'object' && response.data !== null
                        ? response.data
                        : _JSON_parse(response.data || '');
                    } catch {
                      throw new _Error('Expected response body to be valid JSON');
                    }
                    if (arguments.length === 0) return;
                    if (typeof pathOrObj === 'string') {
                      const rawSegs = pathOrObj.split('.');
                      const segments = [];
                      for (let i = 0; i < rawSegs.length; i++) {
                        if (rawSegs[i]) segments.push(rawSegs[i]);
                      }
                      let cursor = parsed;
                      for (let i = 0; i < segments.length; i++) {
                        if (cursor === null || cursor === undefined || !_Reflect_apply(_Object_prototype_hasOwnProperty, _Object(cursor), [segments[i]])) {
                          throw new _Error('Expected JSON body to have path "' + pathOrObj + '"');
                        }
                        cursor = cursor[segments[i]];
                      }
                      if (arguments.length >= 2 && !deepEqualValues(cursor, expectedVal)) {
                        throw new _Error('Expected JSON body path "' + pathOrObj + '" to equal ' + formatExpectVal(expectedVal) + ' but got ' + formatExpectVal(cursor));
                      }
                    } else if (pathOrObj && typeof pathOrObj === 'object') {
                      if (!deepEqualValues(parsed, pathOrObj)) {
                        throw new _Error('Expected JSON body to equal ' + formatExpectVal(pathOrObj));
                      }
                    }
                  },
                  body: function(expected) {
                    const text = typeof response.data === 'string' ? response.data : _JSON_stringify(response.data || '');
                    if (arguments.length === 0) {
                      if (!text) throw new _Error('Expected response body not to be empty');
                      return;
                    }
                    if (expected instanceof _RegExp) {
                      if (!expected.test(text)) throw new _Error('Expected response body to match ' + _String(expected));
                      return;
                    }
                    if (text !== _String(expected)) {
                      throw new _Error('Expected response body to equal ' + formatExpectVal(expected));
                    }
                  }
                }
              }
            } : undefined,
            test: function(name, fn) {
              const testName = _String(name || 'Unnamed Test');
              const startedAt = _Date.now();
              try {
                if (typeof fn === 'function') fn();
                if (collectedTestResults.length < 250) {
                  collectedTestResults.push({
                    name: testName,
                    passed: true,
                    durationMs: _Math_max(0, _Date.now() - startedAt)
                  });
                }
              } catch (err) {
                const testErr = opts.normalizeTestError(err);
                if (collectedTestResults.length < 250) {
                  collectedTestResults.push({
                    name: testName,
                    passed: false,
                    error: testErr,
                    durationMs: _Math_max(0, _Date.now() - startedAt)
                  });
                }
              }
            },
            expect: function(actual) {
              return buildPmExpect(actual);
            }
          };

          const postman = {
            setEnvironmentVariable: function(k, v) {
              if (isForbiddenKey(k)) return;
              currentEnv[k] = _String(v);
            },
            getEnvironmentVariable: function(k) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, currentEnv, [k]) ? currentEnv[k] : undefined;
            },
            clearEnvironmentVariable: function(k) { delete currentEnv[k]; },
            setGlobalVariable: function(k, v) {
              if (isForbiddenKey(k)) return;
              currentVars[k] = _String(v);
            },
            getGlobalVariable: function(k) {
              return _Reflect_apply(_Object_prototype_hasOwnProperty, currentVars, [k]) ? currentVars[k] : undefined;
            },
            clearGlobalVariable: function(k) { delete currentVars[k]; },
            setNextRequest: function(target) {
              nextRequestSet = true;
              nextRequestTarget = target === null ? null : _String(target);
            }
          };

          const rawBody = response
            ? (typeof response.data === 'string' ? response.data : _JSON_stringify(response.data || ''))
            : '';
          const responseCode = response ? { code: response.status, name: response.statusText } : { code: 0, name: '' };
          const responseTime = response ? (response.timeMs || 0) : 0;
          const responseHeaders = response ? (response.headers || {}) : {};
          const tests = _Object_create(null);

          function appendLegacyTests() {
            const legacyKeys = _Object_keys(tests);
            for (let i = 0; i < legacyKeys.length; i++) {
              const k = legacyKeys[i];
              if (isForbiddenKey(k)) continue;
              if (collectedTestResults.length >= 250) break;
              const passed = Boolean(tests[k]);
              collectedTestResults.push({
                name: _String(k),
                passed: passed,
                ...(passed ? {} : { error: 'Legacy assertion "' + _String(k) + '" evaluated to false' })
              });
            }
          }

          function collectMutatedRequest() {
            if (!pm.request) return undefined;
            const mutatedMethod = typeof pm.request.__getMutatedMethod === 'function'
              ? pm.request.__getMutatedMethod()
              : undefined;
            const mutatedBody = typeof pm.request.__getMutatedBody === 'function'
              ? pm.request.__getMutatedBody()
              : undefined;
            const mutatedAuth = typeof pm.request.__getMutatedAuth === 'function'
              ? pm.request.__getMutatedAuth()
              : undefined;
            return {
              ...(mutatedMethod ? { method: mutatedMethod } : {}),
              url: pm.request.url.toString(),
              queryParams: pm.request.url.query.all(),
              headers: pm.request.headers.all(),
              ...(mutatedBody ? { body: mutatedBody } : {}),
              ...(mutatedAuth ? { auth: mutatedAuth } : {})
            };
          }

          function runUserScript(script, onAsyncResolve, onAsyncReject) {
            const usesTopLevelAwait = /\bawait\b/.test(script);
            if (usesTopLevelAwait) {
              const asyncFn = new _AsyncFunction(
                'pm', 'postman', 'response', 'responseBody', 'responseCode', 'responseTime', 'responseHeaders', 'tests',
                script
              );
              _Promise.resolve(asyncFn(pm, postman, rawBody, rawBody, responseCode, responseTime, responseHeaders, tests))
                .then(onAsyncResolve)
                .catch(onAsyncReject);
              return true;
            }
            const syncFn = new _Function(
              'pm', 'postman', 'response', 'responseBody', 'responseCode', 'responseTime', 'responseHeaders', 'tests',
              script
            );
            syncFn(pm, postman, rawBody, rawBody, responseCode, responseTime, responseHeaders, tests);
            return false;
          }

          return {
            pm: pm,
            postman: postman,
            rawBody: rawBody,
            responseCode: responseCode,
            responseTime: responseTime,
            responseHeaders: responseHeaders,
            tests: tests,
            cookiesApi: cookiesApi,
            collectedTestResults: collectedTestResults,
            deliverSendRequestResponse: deliverSendRequestResponse,
            getPendingSendRequestCount: function() { return pendingSendRequestCount; },
            getAsyncErrorCaught: function() { return asyncErrorCaught; },
            getSkipRequestFlag: function() { return skipRequestFlag; },
            getNextRequestState: function() { return { set: nextRequestSet, target: nextRequestTarget }; },
            appendLegacyTests: appendLegacyTests,
            collectMutatedRequest: collectMutatedRequest,
            runUserScript: runUserScript
          };
        }
`.replace('__INTERNAL_SANDBOX_PARAMS__', JSON.stringify(INTERNAL_SANDBOX_PARAMETERS));
