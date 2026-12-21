const { verifyEnvelope } = require('./integration-utils');

const MAX_BYTES = 32 * 1024 * 1024;
const FILENAME = 'english-anki-sync.json';
const SCOPE = 'Files.ReadWrite.AppFolder offline_access';
const DEFAULT_TENANT = 'consumers';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAMED_TENANTS = new Set(['consumers', 'common', 'organizations']);
const GRAPH_ORIGIN = 'https://graph.microsoft.com';
const LOGIN_ORIGIN = 'https://login.microsoftonline.com';

function fail(code) { throw new Error(code); }
function byteLength(value) { return new TextEncoder().encode(value).length; }
function safeToken(value, maxLength = 16384) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength && !/[\x00-\x1f\x7f]/.test(value);
}

function header(headers, name) {
  const entry = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry ? String(entry[1] ?? '') : '';
}

function parseJson(body, errorCode = 'onedrive-invalid-response') {
  try {
    if (typeof body === 'string') return JSON.parse(body);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* sanitize malformed service responses */ }
  fail(errorCode);
}

function normalizeOneDriveConfig(value = {}) {
  try {
    if (!value || typeof value !== 'object' || value.provider !== 'onedrive') fail('invalid-config');
    const clientId = String(value.clientId ?? '').trim();
    if (!UUID_PATTERN.test(clientId)) fail('invalid-config');
    const rawTenant = String(value.tenant === undefined || value.tenant === '' ? DEFAULT_TENANT : value.tenant).trim().toLowerCase();
    if (!NAMED_TENANTS.has(rawTenant) && !UUID_PATTERN.test(rawTenant)) fail('invalid-config');
    let prefix = value.prefix === undefined ? 'english-anki/' : value.prefix;
    if (typeof prefix !== 'string' || /[\x00-\x1f\x7f-\x9f\\:#?]/.test(prefix) || prefix.startsWith('/') || prefix.includes('//')) fail('invalid-config');
    if (prefix && !prefix.endsWith('/')) prefix += '/';
    const segments = prefix ? prefix.slice(0, -1).split('/') : [];
    if (segments.some(segment => segment === '.' || segment === '..')) fail('invalid-config');
    if (byteLength(`${prefix}${FILENAME}`) > 1024) fail('invalid-config');
    if (value.password !== undefined && (typeof value.password !== 'string' || !safeToken(value.password))) fail('invalid-config');
    return {
      provider: 'onedrive',
      clientId,
      tenant: rawTenant,
      prefix,
      ...(value.password !== undefined ? { password: value.password } : {})
    };
  } catch { fail('invalid-config'); }
}

function isAllowedHost(hostname, suffixes) {
  const lower = hostname.toLowerCase();
  return suffixes.some(suffix => lower === suffix || lower.endsWith(`.${suffix}`));
}

function isOfficialUrl(value, kind) {
  if (typeof value !== 'string' || !value || value !== value.trim() || /[\x00-\x20\x7f]/.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return false;
    if (kind === 'login') return url.origin === LOGIN_ORIGIN;
    if (kind === 'graph') return url.origin === GRAPH_ORIGIN;
    if (kind === 'verification') return isAllowedHost(url.hostname, ['microsoft.com', 'microsoftonline.com']);
    if (kind === 'download') {
      return isAllowedHost(url.hostname, [
        'sharepoint.com',
        '1drv.com',
        'livefilestore.com',
        'onedrive.com',
        'graph.microsoft.com',
        'microsoft.com',
        'microsoftpersonalcontent.com',
        'storage.msn.com'
      ]);
    }
    return false;
  } catch { return false; }
}

function itemPathSegments(prefix) {
  const parts = prefix ? prefix.slice(0, -1).split('/') : [];
  parts.push(FILENAME);
  return parts.map(part => encodeURIComponent(part)).join('/');
}

function formBody(params) {
  return new URLSearchParams(params).toString();
}

async function sendChecked(request, url, kind, method, headers = {}, body) {
  if (!isOfficialUrl(url, kind)) fail('onedrive-invalid-response');
  let response;
  try {
    response = await request({ url, method, headers, ...(body !== undefined ? { body } : {}) });
  } catch (error) {
    const message = error?.message || '';
    if (['timeout', 'too-large', 'network-error'].includes(message) || /^http-\d{3}$/.test(message)) fail(message);
    fail('network-error');
  }
  if (!response || !Number.isInteger(response.status) || response.status < 100 || response.status > 599) fail('onedrive-invalid-response');
  if (response.status >= 300 && response.status < 400) fail(`http-${response.status}`);
  return response;
}

async function startOneDriveDeviceAuth({ clientId, tenant = DEFAULT_TENANT, request }) {
  const normalized = normalizeOneDriveConfig({ provider: 'onedrive', clientId, tenant, prefix: '' });
  if (typeof request !== 'function') fail('invalid-config');
  const url = `${LOGIN_ORIGIN}/${encodeURIComponent(normalized.tenant)}/oauth2/v2.0/devicecode`;
  const response = await sendChecked(request, url, 'login', 'POST', {
    'Content-Type': 'application/x-www-form-urlencoded'
  }, formBody({
    client_id: normalized.clientId,
    scope: SCOPE
  }));
  if (response.status !== 200) fail(`http-${response.status}`);
  const payload = parseJson(response.body);
  if (!safeToken(payload.device_code) || !safeToken(payload.user_code, 128) || !isOfficialUrl(payload.verification_uri, 'verification')) {
    fail('onedrive-invalid-response');
  }
  const expiresIn = Number(payload.expires_in);
  const interval = Number(payload.interval);
  return {
    deviceCode: payload.device_code,
    userCode: payload.user_code,
    verificationUri: payload.verification_uri,
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? Math.min(Math.round(expiresIn), 3600) : 900,
    interval: Number.isFinite(interval) && interval > 0 ? Math.min(Math.round(interval), 60) : 5
  };
}

async function pollOneDriveDeviceAuth({ clientId, tenant = DEFAULT_TENANT, deviceCode, request }) {
  const normalized = normalizeOneDriveConfig({ provider: 'onedrive', clientId, tenant, prefix: '' });
  if (!safeToken(deviceCode) || typeof request !== 'function') fail('invalid-config');
  const url = `${LOGIN_ORIGIN}/${encodeURIComponent(normalized.tenant)}/oauth2/v2.0/token`;
  const response = await sendChecked(request, url, 'login', 'POST', {
    'Content-Type': 'application/x-www-form-urlencoded'
  }, formBody({
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    client_id: normalized.clientId,
    device_code: deviceCode
  }));
  const payload = parseJson(response.body);
  if (response.status === 400 || response.status === 401) {
    if (payload.error === 'authorization_pending') return { status: 'pending' };
    if (payload.error === 'slow_down') return { status: 'slow_down' };
    if (payload.error === 'authorization_declined') fail('onedrive-auth-declined');
    if (payload.error === 'expired_token') fail('onedrive-auth-expired');
    fail('onedrive-auth-required');
  }
  if (response.status !== 200) fail(`http-${response.status}`);
  if (!safeToken(payload.access_token) || !safeToken(payload.refresh_token)) fail('onedrive-invalid-response');
  return {
    status: 'authorized',
    refreshToken: payload.refresh_token,
    expiresIn: Number(payload.expires_in) || 3600,
    scope: typeof payload.scope === 'string' ? payload.scope : ''
  };
}

function createOneDriveTransport({ config, request, checksumFor, isLearningData, onTokenRotated, onProgress }) {
  const emit = payload => {
    if (typeof onProgress !== 'function') return;
    try { onProgress(payload); } catch {}
  };
  const normalized = normalizeOneDriveConfig(config);
  if (!normalized.password) fail('onedrive-auth-required');
  if (typeof request !== 'function' || typeof checksumFor !== 'function' || typeof isLearningData !== 'function') fail('invalid-config');

  const itemUrl = `${GRAPH_ORIGIN}/v1.0/me/drive/special/approot:/${itemPathSegments(normalized.prefix)}`;
  const appRootUrl = `${GRAPH_ORIGIN}/v1.0/me/drive/special/approot`;
  let refreshToken = normalized.password;
  let accessToken = '';
  let expiresAt = 0;

  async function ensureAccessToken() {
    if (accessToken && Date.now() < expiresAt - 60_000) return accessToken;
    emit({ phase: 'authorizing', label: '正在刷新 OneDrive 授权令牌…', percent: 18, step: 1, totalSteps: 4 });
    const url = `${LOGIN_ORIGIN}/${encodeURIComponent(normalized.tenant)}/oauth2/v2.0/token`;
    const response = await sendChecked(request, url, 'login', 'POST', {
      'Content-Type': 'application/x-www-form-urlencoded'
    }, formBody({
      grant_type: 'refresh_token',
      client_id: normalized.clientId,
      refresh_token: refreshToken,
      scope: SCOPE
    }));
    if (response.status === 400 || response.status === 401) fail('onedrive-auth-required');
    if (response.status !== 200) fail(`http-${response.status}`);
    const payload = parseJson(response.body);
    if (!safeToken(payload.access_token)) fail('onedrive-invalid-response');
    accessToken = payload.access_token;
    const expiresIn = Number(payload.expires_in);
    expiresAt = Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000;
    if (safeToken(payload.refresh_token) && payload.refresh_token !== refreshToken) {
      refreshToken = payload.refresh_token;
      if (typeof onTokenRotated === 'function') await onTokenRotated(refreshToken);
    }
    return accessToken;
  }

  async function graphRequest(url, method, extra = {}, body) {
    const token = await ensureAccessToken();
    const response = await sendChecked(request, url, 'graph', method, {
      Authorization: `Bearer ${token}`,
      ...extra
    }, body);
    if (response.status === 401) {
      accessToken = '';
      expiresAt = 0;
      fail('onedrive-auth-required');
    }
    if (response.status === 403) fail('onedrive-permission');
    return response;
  }

  return {
    async test() {
      const response = await graphRequest(appRootUrl, 'GET');
      if (response.status !== 200) fail(`http-${response.status}`);
      const item = parseJson(response.body);
      if (!item || typeof item.id !== 'string' || !item.id) fail('onedrive-invalid-response');
      return { ok: true };
    },
    async read() {
      emit({ phase: 'checking', label: '正在检查 OneDrive 同步文件…', percent: 34, step: 2, totalSteps: 4 });
      const metaResponse = await graphRequest(itemUrl, 'GET');
      if (metaResponse.status === 404) return null;
      if (metaResponse.status !== 200) fail(`http-${metaResponse.status}`);
      const item = parseJson(metaResponse.body);
      if (!item || typeof item !== 'object') fail('onedrive-invalid-response');
      const etag = typeof item.eTag === 'string' ? item.eTag : header(metaResponse.headers, 'etag');
      if (Number(item.size) > MAX_BYTES) fail('too-large');
      const downloadUrl = item['@microsoft.graph.downloadUrl'];
      if (!isOfficialUrl(downloadUrl, 'download')) fail('onedrive-invalid-response');
      emit({ phase: 'downloading', label: '正在下载云端学习进度…', percent: 55, step: 3, totalSteps: 4 });
      // 预认证下载地址绝不携带 Graph Bearer Token。
      const contentResponse = await sendChecked(request, downloadUrl, 'download', 'GET', {});
      if (contentResponse.status !== 200) fail(`http-${contentResponse.status}`);
      if (typeof contentResponse.body !== 'string') fail('invalid-remote');
      if (byteLength(contentResponse.body) > MAX_BYTES) fail('too-large');
      emit({ phase: 'verifying', label: '正在校验云端数据完整性…', percent: 68, step: 3, totalSteps: 4 });
      let payload;
      try { payload = JSON.parse(contentResponse.body); } catch { fail('invalid-remote'); }
      return { ...await verifyEnvelope(payload, checksumFor, isLearningData), etag };
    },
    async write(envelope, expected = {}) {
      if (expected.remoteExists && (!expected.etag || /^W\//i.test(expected.etag))) fail('etag-required');
      const raw = JSON.stringify(envelope);
      if (byteLength(raw) > MAX_BYTES) fail('too-large');
      const uploadUrl = expected.remoteExists
        ? `${itemUrl}:/content`
        : `${itemUrl}:/content?@microsoft.graph.conflictBehavior=fail`;
      const conditions = expected.remoteExists ? { 'If-Match': expected.etag } : { 'If-None-Match': '*' };
      emit({ phase: 'uploading', label: '正在上传本机学习进度…', percent: 82, step: 4, totalSteps: 4 });
      const response = await graphRequest(uploadUrl, 'PUT', {
        ...conditions,
        'Content-Type': 'application/json; charset=utf-8'
      }, raw);
      if (response.status === 409 || response.status === 412) fail('conflict');
      if (![200, 201].includes(response.status)) fail(`http-${response.status}`);
      let etag = header(response.headers, 'etag');
      if (response.body) {
        try {
          const item = JSON.parse(response.body);
          if (typeof item?.eTag === 'string' && item.eTag) etag = item.eTag;
        } catch { /* fallback to HTTP header */ }
      }
      return { etag };
    }
  };
}

module.exports = {
  SCOPE,
  DEFAULT_TENANT,
  normalizeOneDriveConfig,
  startOneDriveDeviceAuth,
  pollOneDriveDeviceAuth,
  createOneDriveTransport
};
