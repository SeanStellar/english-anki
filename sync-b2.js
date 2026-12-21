const { verifyEnvelope, summarize } = require('./integration-utils');

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_VERSIONS = 10000;
const PAGE_SIZE = 1000;
const MAX_METADATA_BYTES = 10 * 1024;
const FILENAME = 'english-anki-sync.json';
const REQUIRED_CAPABILITIES = ['listFiles', 'readFiles', 'writeFiles'];
const FILE_INFO_KEYS = ['anki_parents', 'anki_checksum'];

function fail(code) { throw new Error(code); }
function byteLength(value) { return new TextEncoder().encode(value).length; }
function safeToken(value, maxLength = 4096) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength && !/[\x00-\x1f\x7f]/.test(value);
}

function normalizeB2Config(value = {}) {
  try {
    if (!value || typeof value !== 'object' || value.provider !== 'b2') fail('invalid-config');
    const { bucketId, keyId } = value;
    if (typeof bucketId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(bucketId)
        || typeof keyId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(keyId)) fail('invalid-config');
    if (value.password !== undefined && (typeof value.password !== 'string' || !value.password
        || /[\x00-\x1f\x7f-\x9f]/.test(value.password) || byteLength(value.password) > 4096)) fail('invalid-config');
    let prefix = value.prefix === undefined ? 'english-anki/' : value.prefix;
    if (typeof prefix !== 'string' || /[\x00-\x1f\x7f-\x9f\\]/.test(prefix) || prefix.startsWith('/') || prefix.includes('//')) fail('invalid-config');
    if (prefix && !prefix.endsWith('/')) prefix += '/';
    const segments = prefix ? prefix.slice(0, -1).split('/') : [];
    if (segments.some(segment => segment === '.' || segment === '..')) fail('invalid-config');
    if (byteLength(`${prefix}${FILENAME}`) > 1024) fail('invalid-config');
    return { provider: 'b2', bucketId, keyId, prefix, ...(value.password !== undefined ? { password: value.password } : {}) };
  } catch { fail('invalid-config'); }
}

function header(headers, name) {
  const entry = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry ? String(entry[1] ?? '') : '';
}

function parseJson(body, errorCode = 'invalid-b2-response') {
  try {
    if (typeof body === 'string') return JSON.parse(body);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* sanitize malformed service responses */ }
  fail(errorCode);
}

function isOfficialHttpsUrl(value, { root = false, upload = false, download = false } = {}) {
  if (typeof value !== 'string' || !value || value !== value.trim() || /[\x00-\x20\x7f]/.test(value)) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const officialHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:backblazeb2\.com|backblaze\.com)$/.test(hostname);
    if (!officialHost || url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || (!download && url.search)) return false;
    if (root && url.pathname !== '/') return false;
    if (upload && !/^\/b2api\/v4\/b2_upload_file(?:\/|$)/.test(url.pathname)) return false;
    if (download && (url.pathname !== '/b2api/v4/b2_download_file_by_id' || [...url.searchParams.keys()].join(',') !== 'fileId' || !/^[A-Za-z0-9_-]{1,256}$/.test(url.searchParams.get('fileId') || ''))) return false;
    return true;
  } catch { return false; }
}

function basicAuth(keyId, password) {
  const bytes = new TextEncoder().encode(`${keyId}:${password}`);
  let binary = '';
  for (const value of bytes) binary += String.fromCharCode(value);
  return `Basic ${btoa(binary)}`;
}

function sameArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function createB2Transport({ config, request, checksumFor, isLearningData, onProgress }) {
  const emit = payload => {
    if (typeof onProgress !== 'function') return;
    try { onProgress(payload); } catch {}
  };
  const normalized = normalizeB2Config(config);
  if (!normalized.password) fail('password-required');
  if (typeof request !== 'function' || typeof checksumFor !== 'function' || typeof isLearningData !== 'function') fail('invalid-config');
  const filename = `${normalized.prefix}${FILENAME}`;
  const basicHeader = basicAuth(normalized.keyId, normalized.password);
  let authorization = null;

  async function send(url, method, headers = {}, body) {
    let parsed;
    try { parsed = new URL(url); } catch { fail('invalid-b2-response'); }
    if (!isOfficialHttpsUrl(url, {
      upload: parsed.pathname === '/b2api/v4/b2_upload_file',
      download: parsed.pathname === '/b2api/v4/b2_download_file_by_id'
    })) fail('invalid-b2-response');
    let response;
    try {
      response = await request({ url, method, headers, ...(body !== undefined ? { body } : {}), redirect: 'error' });
    } catch (error) {
      const message = error?.message || '';
      if (message === 'too-large' || /^http-\d{3}$/.test(message)) fail(message);
      fail('invalid-b2-response');
    }
    if (!response || !Number.isInteger(response.status) || response.status < 100 || response.status > 599) fail('invalid-b2-response');
    if (response.status >= 300 && response.status < 400) fail('invalid-b2-response');
    if (response.status !== 200) fail(`http-${response.status}`);
    if (response.url && response.url !== url) fail('invalid-b2-response');
    return response;
  }

  async function authorize(force = false) {
    if (authorization && !force) return authorization;
    emit({ phase: 'authorizing', label: '正在授权 Backblaze B2…', percent: 15, step: 1, totalSteps: 5 });
    const response = await send('https://api.backblazeb2.com/b2api/v4/b2_authorize_account', 'GET', { Authorization: basicHeader });
    const result = parseJson(response.body);
    const storage = result?.apiInfo?.storageApi;
    const allowed = storage?.allowed;
    if (!safeToken(result?.authorizationToken) || !storage || !allowed
        || !Array.isArray(allowed.capabilities) || (allowed.buckets !== null && !Array.isArray(allowed.buckets))
        || (allowed.namePrefix !== null && typeof allowed.namePrefix !== 'string')
        || !isOfficialHttpsUrl(storage.apiUrl, { root: true })
        || !isOfficialHttpsUrl(storage.downloadUrl, { root: true })) fail('invalid-b2-response');
    if (allowed.buckets !== null && !allowed.buckets.some(bucket => bucket && bucket.id === normalized.bucketId)) fail('b2-permission');
    if (!REQUIRED_CAPABILITIES.every(capability => allowed.capabilities.includes(capability))) fail('b2-permission');
    const allowedPrefix = allowed.namePrefix || '';
    if (filename.startsWith(allowedPrefix) !== true || (allowedPrefix && !filename.startsWith(allowedPrefix))) fail('b2-permission');
    authorization = { token: result.authorizationToken, apiUrl: `${storage.apiUrl.replace(/\/$/, '')}/`, downloadUrl: `${storage.downloadUrl.replace(/\/$/, '')}/` };
    return authorization;
  }

  function apiUrl(path) { return `${authorization.apiUrl}b2api/v4/${path}`; }

  async function apiJson(path, body) {
    const response = await send(apiUrl(path), 'POST', {
      Authorization: authorization.token,
      'Content-Type': 'application/json'
    }, JSON.stringify(body));
    return parseJson(response.body);
  }

  function readFileInfo(file) {
    if (!file.fileInfo || typeof file.fileInfo !== 'object' || Array.isArray(file.fileInfo)) fail('invalid-remote');
    const keys = Object.keys(file.fileInfo).sort();
    if (!sameArray(keys, FILE_INFO_KEYS.slice().sort())) fail('invalid-remote');
    const rawParents = file.fileInfo.anki_parents;
    const checksum = file.fileInfo.anki_checksum;
    if (typeof rawParents !== 'string' || !/^[a-f0-9]{64}$/.test(checksum || '')) fail('invalid-remote');
    let parents;
    try { parents = JSON.parse(rawParents); } catch { fail('invalid-remote'); }
    if (!Array.isArray(parents) || parents.length > MAX_VERSIONS
        || !parents.every(parent => typeof parent === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(parent))
        || new Set(parents).size !== parents.length) fail('invalid-remote');
    return { parents, checksum };
  }

  async function listVersions(progress = {}) {
    const versions = [];
    const seenIds = new Set();
    const seenCursors = new Set();
    let cursor = null;
    let pageCount = 0;
    while (true) {
      pageCount += 1;
      if (pageCount > MAX_VERSIONS) fail('too-large');
      emit({
        phase: progress.phase || 'listing',
        label: pageCount > 1
          ? `${progress.label || '正在读取云端版本列表'}（第 ${pageCount} 页）…`
          : `${progress.label || '正在读取云端版本列表'}…`,
        percent: progress.percent ?? 28,
        ...(progress.step ? { step: progress.step, totalSteps: progress.totalSteps } : {})
      });
      const body = { bucketId: normalized.bucketId, prefix: filename, maxFileCount: PAGE_SIZE };
      if (cursor) {
        body.startFileName = cursor.name;
        body.startFileId = cursor.id;
      }
      const result = await apiJson('b2_list_file_versions', body);
      if (!Array.isArray(result.files)) fail('invalid-b2-response');
      for (const file of result.files) {
        if (!file || typeof file !== 'object' || typeof file.fileName !== 'string'
            || typeof file.fileId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(file.fileId)) fail('invalid-b2-response');
        if (seenIds.has(file.fileId)) fail('invalid-b2-response');
        seenIds.add(file.fileId);
        if (file.fileName !== filename) continue;
        if (file.action === 'hide') fail('invalid-remote');
        if (file.action !== 'upload' || file.bucketId !== normalized.bucketId) fail('invalid-remote');
        if (!Number.isSafeInteger(file.contentLength) || file.contentLength < 0) fail('invalid-remote');
        if (file.contentLength > MAX_BYTES) fail('too-large');
        if (typeof file.contentSha1 !== 'string' || !/^[a-f0-9]{40}$/.test(file.contentSha1)) fail('invalid-remote');
        const { parents, checksum } = readFileInfo(file);
        if (byteLength(JSON.stringify(file.fileInfo)) > MAX_METADATA_BYTES) fail('too-large');
        versions.push({ id: file.fileId, parents, checksum, contentLength: file.contentLength, contentSha1: file.contentSha1, modifiedAt: Number(file.uploadTimestamp) || 0 });
        if (versions.length > MAX_VERSIONS) fail('too-large');
      }
      const nextName = result.nextFileName;
      const nextId = result.nextFileId;
      if ((nextName == null) !== (nextId == null)) fail('invalid-b2-response');
      if (nextName == null) break;
      if (typeof nextName !== 'string' || typeof nextId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(nextId)) fail('invalid-b2-response');
      if (!result.files.length) fail('invalid-b2-response');
      const next = { name: nextName, id: nextId };
      const cursorKey = JSON.stringify(next);
      if (seenCursors.has(cursorKey) || (cursor && cursor.id === next.id && cursor.name === next.name)) fail('invalid-b2-response');
      seenCursors.add(cursorKey);
      cursor = next;
    }

    const byId = new Map(versions.map(version => [version.id, version]));
    const parentsOf = new Set();
    for (const version of versions) {
      for (const parent of version.parents) {
        if (parent === version.id || !byId.has(parent)) fail('invalid-remote');
        parentsOf.add(parent);
      }
    }
    const marks = new Map();
    for (const version of versions) {
      if (marks.get(version.id) === 2) continue;
      const stack = [{ id: version.id, index: 0 }];
      while (stack.length) {
        const frame = stack[stack.length - 1];
        const mark = marks.get(frame.id) || 0;
        if (mark === 0) marks.set(frame.id, 1);
        const parents = byId.get(frame.id).parents;
        if (frame.index < parents.length) {
          const parent = parents[frame.index++];
          if (marks.get(parent) === 1) fail('invalid-remote');
          if (marks.get(parent) !== 2) stack.push({ id: parent, index: 0 });
        } else {
          marks.set(frame.id, 2);
          stack.pop();
        }
      }
    }
    return { versions, heads: versions.filter(version => !parentsOf.has(version.id)).map(version => version.id).sort() };
  }

  async function readVersion(version, progress = {}) {
    const url = `${authorization.downloadUrl}b2api/v4/b2_download_file_by_id?fileId=${encodeURIComponent(version.id)}`;
    emit({
      phase: progress.phase || 'downloading',
      label: progress.label || '正在下载云端学习进度…',
      percent: progress.percent ?? 45,
      ...(progress.step ? { step: progress.step, totalSteps: progress.totalSteps } : {})
    });
    let response;
    try {
      response = await send(url, 'GET', { Authorization: authorization.token });
    } catch (error) {
      if (error?.message === 'http-404') fail('invalid-remote');
      throw error;
    }
    emit({
      phase: progress.verifyPhase || 'verifying',
      label: progress.verifyLabel || '正在校验云端数据完整性…',
      percent: progress.verifyPercent ?? 55,
      ...(progress.step ? { step: progress.step, totalSteps: progress.totalSteps } : {})
    });
    const responseId = header(response.headers, 'x-bz-file-id');
    const responseSha1 = header(response.headers, 'x-bz-content-sha1').toLowerCase();
    if (responseId !== version.id || !/^[a-f0-9]{40}$/.test(responseSha1)) fail('invalid-remote');
    if (typeof response.body !== 'string') fail('invalid-remote');
    const content = response.body;
    const bytes = new TextEncoder().encode(content);
    if (bytes.byteLength > MAX_BYTES) fail('too-large');
    if (bytes.byteLength !== version.contentLength || responseSha1 !== version.contentSha1) fail('invalid-remote');
    const subtle = globalThis.crypto?.subtle;
    if (!subtle?.digest) fail('invalid-b2-response');
    const digest = await subtle.digest('SHA-1', bytes);
    const actualSha1 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    if (actualSha1 !== version.contentSha1) fail('invalid-remote');
    let payload;
    try { payload = JSON.parse(content); } catch { fail('invalid-remote'); }
    let verified;
    try { verified = await verifyEnvelope(payload, checksumFor, isLearningData); } catch { fail('invalid-remote'); }
    if (verified.checksum !== version.checksum) fail('invalid-remote');
    return { id: version.id, data: verified.data, checksum: verified.checksum, meta: verified.meta, modifiedAt: verified.modifiedAt, integrity: 'verified' };
  }

  async function readWithSession(progress = {}) {
    const listed = await listVersions(progress.list || {});
    if (!listed.heads.length) return null;
    const versions = await Promise.all(listed.heads.map(id => readVersion(listed.versions.find(version => version.id === id), progress.download || {})));
    const etag = JSON.stringify(listed.heads);
    if (versions.length === 1) return { ...versions[0], conflict: false, etag, heads: listed.heads, versions };
    return { conflict: true, checksum: '', meta: null, modifiedAt: 0, integrity: 'verified', etag, heads: listed.heads, versions };
  }

  async function read() {
    await authorize();
    return readWithSession({
      list: { phase: 'listing', label: '正在读取云端版本列表', percent: 28, step: 2, totalSteps: 5 },
      download: { phase: 'downloading', label: '正在下载云端学习进度…', percent: 45, verifyPhase: 'verifying', verifyLabel: '正在校验云端数据完整性…', verifyPercent: 55, step: 3, totalSteps: 5 }
    });
  }

  async function getUploadUrl() {
    const result = await apiJson('b2_get_upload_url', { bucketId: normalized.bucketId });
    if (result.bucketId !== normalized.bucketId) fail('invalid-b2-response');
    if (!safeToken(result.authorizationToken) || !isOfficialHttpsUrl(result.uploadUrl, { upload: true })) fail('invalid-b2-response');
    return { url: result.uploadUrl, token: result.authorizationToken };
  }

  async function test() {
    await authorize();
    await listVersions();
    await getUploadUrl();
    return { ok: true };
  }

  async function write(envelope, expected = {}) {
    await authorize();
    const current = await readWithSession({
      list: { phase: 'listing', label: '正在上传前核对云端版本', percent: 62, step: 3, totalSteps: 5 },
      download: { phase: 'listing', label: '正在上传前校验云端版本…', percent: 68, verifyPhase: 'verifying', verifyLabel: '正在校验云端版本摘要…', verifyPercent: 72, step: 3, totalSteps: 5 }
    });
    const currentExists = !!current;
    const currentEtag = current?.etag || '';
    if (expected.remoteExists !== currentExists || (expected.etag || '') !== currentEtag) fail('conflict');
    if (!envelope || typeof envelope !== 'object') fail('invalid-remote');
    try { await verifyEnvelope(envelope, checksumFor, isLearningData); } catch { fail('invalid-remote'); }
    const raw = JSON.stringify(envelope);
    const bytes = new TextEncoder().encode(raw);
    if (bytes.byteLength > MAX_BYTES) fail('too-large');
    const parents = current?.heads || [];
    const parentValue = JSON.stringify(parents);
    const encodedName = filename.split('/').map(encodeURIComponent).join('/');
    const encodedParents = encodeURIComponent(parentValue);
    const metadataLength = byteLength(`anki_parents${encodedParents}anki_checksum${envelope.checksum}`);
    if (metadataLength > MAX_METADATA_BYTES) fail('too-large');
    const digest = await globalThis.crypto.subtle.digest('SHA-1', bytes);
    const sha1 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    emit({ phase: 'uploading', label: '正在获取上传地址…', percent: 76, step: 4, totalSteps: 5 });
    const upload = await getUploadUrl();
    emit({ phase: 'uploading', label: '正在上传本机学习进度…', percent: 84, step: 4, totalSteps: 5 });
    let response;
    try {
      response = await send(upload.url, 'POST', {
        Authorization: upload.token,
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(bytes.byteLength),
        'X-Bz-Content-Sha1': sha1,
        'X-Bz-File-Name': encodedName,
        'X-Bz-Info-anki_parents': encodedParents,
        'X-Bz-Info-anki_checksum': envelope.checksum
      }, raw);
    } catch (error) {
      if (/^http-\d{3}$/.test(error?.message || '') && !/^http-(408|429|5\d\d)$/.test(error.message)) throw error;
      fail('conflict');
    }
    const uploaded = parseJson(response.body);
    const uploadedInfo = uploaded?.fileInfo;
    if (!uploaded || typeof uploaded.fileId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(uploaded.fileId)
        || uploaded.fileName !== filename || uploaded.bucketId !== normalized.bucketId
        || uploaded.contentLength !== bytes.byteLength || uploaded.contentSha1 !== sha1
        || !uploadedInfo || typeof uploadedInfo !== 'object' || Array.isArray(uploadedInfo)
        || !sameArray(Object.keys(uploadedInfo).sort(), FILE_INFO_KEYS.slice().sort())
        || uploadedInfo.anki_checksum !== envelope.checksum || typeof uploadedInfo.anki_parents !== 'string') fail('invalid-b2-response');
    let responseParents;
    try { responseParents = JSON.parse(uploadedInfo.anki_parents); } catch { fail('invalid-b2-response'); }
    if (!Array.isArray(responseParents) || !sameArray(responseParents, parents)) fail('invalid-b2-response');
    let after;
    try {
      after = await readWithSession({
        list: { phase: 'confirming', label: '正在复核云端版本一致性', percent: 91, step: 5, totalSteps: 5 },
        download: { phase: 'confirming', label: '正在确认上传结果…', percent: 95, verifyPhase: 'confirming', verifyLabel: '正在完成一致性校验…', verifyPercent: 98, step: 5, totalSteps: 5 }
      });
    } catch { fail('conflict'); }
    if (!after || after.conflict || after.heads.length !== 1 || after.heads[0] !== uploaded.fileId || after.checksum !== envelope.checksum) fail('conflict');
    return { etag: after.etag, heads: after.heads, versions: after.versions };
  }

  return { test, read, write };
}

module.exports = { normalizeB2Config, createB2Transport };
