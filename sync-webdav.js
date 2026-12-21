const { syncStateFor, verifyEnvelope, summarize } = require('./integration-utils');
const { normalizeB2Config, createB2Transport } = require('./sync-b2');
const { normalizeOneDriveConfig, startOneDriveDeviceAuth, pollOneDriveDeviceAuth, createOneDriveTransport } = require('./sync-onedrive');
const FORMAT = 'english-anki-backup-v2';
const MAX_BYTES = 32 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const SAFE_ERRORS = new Set(['invalid-config', 'password-required', 'network-error', 'timeout', 'too-large', 'invalid-remote', 'etag-required', 'conflict', 'observation-required', 'backup-failed', 'local-changed', 'not-configured', 'invalid-local', 'busy', 'cancelled', 'credential-unavailable', 'probe-cleanup-failed', 'b2-permission', 'invalid-b2-response', 'b2-version-required', 'onedrive-auth-required', 'onedrive-auth-declined', 'onedrive-auth-expired', 'onedrive-invalid-response', 'onedrive-permission']);
function fail(code) { throw new Error(code); }
function safeError(error) { return SAFE_ERRORS.has(error?.message) || /^http-\d{3}$/.test(error?.message || '') ? error.message : 'network-error'; }
function normalizeConfig(value = {}) {
  try {
    const url = new URL(value.endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) fail('invalid-config');
    const username = value.username;
    if (typeof username !== 'string' || !username.trim() || /[:\x00-\x1f\x7f]/.test(username) || username.length > 1024) fail('invalid-config');
    if (value.password !== undefined && (typeof value.password !== 'string' || !value.password || /[\x00-\x1f\x7f]/.test(value.password) || value.password.length > 4096)) fail('invalid-config');
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return { provider: 'webdav', endpoint: url.href, username, ...(value.password !== undefined ? { password: value.password } : {}) };
  } catch { fail('invalid-config'); }
}
function header(headers, name) {
  return String(Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] || '');
}
function byteLength(text) { return new TextEncoder().encode(text).length; }
function basicAuth(username, password) {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}
function createFetchRequest(fetchImpl = globalThis.fetch, { maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS } = {}) {
  return async ({ url, method, headers, body }) => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
      if (body && byteLength(body) > maxBytes) fail('too-large');
      const response = await fetchImpl(url, { method, headers, body, redirect: 'error', signal: controller.signal, cache: 'no-store' });
      const resultHeaders = Object.fromEntries(response.headers.entries());
      if (Number(header(resultHeaders, 'content-length')) > maxBytes) { controller.abort(); fail('too-large'); }
      let size = 0; const chunks = [];
      if (response.body) {
        const reader = response.body.getReader();
        try {
          while (true) {
            const part = await reader.read(); if (part.done) break;
            size += part.value.byteLength; if (size > maxBytes) { controller.abort(); fail('too-large'); }
            chunks.push(part.value);
          }
        } finally { await reader.cancel().catch(() => {}); }
      }
      const joined = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
      return { status: response.status, headers: resultHeaders, body: new TextDecoder().decode(joined) };
    } catch (error) { fail(timedOut ? 'timeout' : safeError(error)); }
    finally { clearTimeout(timer); }
  };
}
function createCapacitorRequest(http, { maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS } = {}) {
  return async ({ url, method, headers, body }) => {
    let timer;
    try {
      if (body && byteLength(body) > maxBytes) fail('too-large');
      const result = await Promise.race([
        http.request({ url, method, headers, ...(body !== undefined ? { data: body } : {}), responseType: 'text', disableRedirects: true, connectTimeout: timeoutMs, readTimeout: timeoutMs }),
        new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); })
      ]);
      const text = typeof result.data === 'string' ? result.data : JSON.stringify(result.data ?? '');
      if (Number(header(result.headers, 'content-length')) > maxBytes || byteLength(text) > maxBytes) fail('too-large');
      return { status: result.status, headers: result.headers || {}, body: text };
    } catch (error) { fail(safeError(error)); }
    finally { clearTimeout(timer); }
  };
}
function createWebDavTransport({ config, request, checksumFor, isLearningData, onProgress }) {
  const emit = payload => {
    if (typeof onProgress !== 'function') return;
    try { onProgress(payload); } catch {}
  };
  const normalized = normalizeConfig(config);
  if (!normalized.password) fail('password-required');
  const headers = { Authorization: basicAuth(normalized.username, normalized.password) };
  const fileUrl = new URL('english-anki-sync.json', normalized.endpoint).href;
  async function send(url, method, extra = {}, body) {
    const result = await request({ url, method, headers: { ...headers, ...extra }, body });
    if (result.status >= 300 && result.status < 400) fail(`http-${result.status}`);
    return result;
  }
  return {
    async test() {
      const probeUrl = new URL(`english-anki-connection-test-${globalThis.crypto.randomUUID()}.tmp`, normalized.endpoint).href;
      const created = await send(probeUrl, 'PUT', { 'If-None-Match': '*', 'Content-Type': 'application/octet-stream' }, '');
      if (![200, 201, 204].includes(created.status)) fail(`http-${created.status}`);
      const etag = header(created.headers, 'etag');
      const removed = await send(probeUrl, 'DELETE', etag && !/^W\//i.test(etag) ? { 'If-Match': etag } : {});
      if (![200, 204, 404].includes(removed.status)) fail('probe-cleanup-failed');
      return { ok: true };
    },
    async read() {
      emit({ phase: 'downloading', label: '正在读取云端学习进度…', percent: 36, step: 2, totalSteps: 4 });
      const response = await send(fileUrl, 'GET');
      if (response.status === 404) return null;
      if (response.status !== 200) fail(`http-${response.status}`);
      emit({ phase: 'verifying', label: '正在校验云端数据完整性…', percent: 56, step: 2, totalSteps: 4 });
      let payload; try { payload = JSON.parse(response.body); } catch { fail('invalid-remote'); }
      return { ...await verifyEnvelope(payload, checksumFor, isLearningData), etag: header(response.headers, 'etag') };
    },
    async write(envelope, expected) {
      if (expected.remoteExists && (!expected.etag || /^W\//i.test(expected.etag))) fail('etag-required');
      emit({ phase: 'uploading', label: '正在上传本机学习进度…', percent: 80, step: 4, totalSteps: 4 });
      const conditions = expected.remoteExists ? { 'If-Match': expected.etag } : { 'If-None-Match': '*' };
      const response = await send(fileUrl, 'PUT', { ...conditions, 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(envelope));
      if (response.status === 412) fail('conflict');
      if (![200, 201, 204].includes(response.status)) fail(`http-${response.status}`);
      return { etag: header(response.headers, 'etag') };
    }
  };
}
function createSyncController(options) {
  const { loadPreferences, savePreferences, credentials, readLocal, backupLocal, writeLocal, clearSession, checksumFor, isLearningData, request } = options;
  let busy = false;
  let activeGeneration = 0;
  function cancelActive() { activeGeneration += 1; }
  function assertActive(generation) { if (generation !== activeGeneration) fail('cancelled'); }
  function makeProgress(context, provider, custom) {
    const handler = typeof custom === 'function' ? custom : options.onProgress;
    return payload => {
      if (typeof handler !== 'function') return;
      try {
        handler({
          active: payload.active !== false,
          context: context || 'manual',
          provider: payload.provider || provider || 'folder',
          phase: payload.phase || 'checking',
          label: String(payload.label || ''),
          percent: Math.max(0, Math.min(100, Number(payload.percent) || 0)),
          ...(payload.step ? { step: payload.step, totalSteps: payload.totalSteps } : {}),
          ...(payload.error ? { error: safeError({ message: payload.error }) } : {})
        });
      } catch {}
    };
  }
  async function exclusive(work) {
    if (busy) return { ok: false, state: 'error', error: 'busy' };
    busy = true; try { return await work(); } finally { busy = false; }
  }
  function isCloud(p) { return ['webdav', 'b2', 'onedrive'].includes(p.provider); }
  function savedConfig(p) {
    if (p.provider === 'onedrive') {
      return { provider: 'onedrive', clientId: p.oneDriveClientId || '', tenant: p.oneDriveTenant || 'consumers', prefix: p.oneDrivePrefix ?? 'english-anki/' };
    }
    return p;
  }
  function credentialKey(p) {
    if (p.provider === 'b2') return `b2|${p.bucketId || ''}|${p.keyId || ''}|${p.prefix || ''}`;
    if (p.provider === 'onedrive') {
      const tenant = p.oneDriveTenant ?? p.tenant ?? 'consumers';
      const clientId = p.oneDriveClientId ?? p.clientId ?? '';
      const prefix = p.oneDrivePrefix ?? p.prefix ?? '';
      return `onedrive|${tenant}|${clientId}|${prefix}`;
    }
    return `${p.endpoint || ''}|${p.username || ''}`;
  }
  function identity(p) {
    if (p.provider === 'b2') return `${p.connectionId || ''}|b2|${p.bucketId || ''}|${p.keyId || ''}|${p.prefix || ''}`;
    if (p.provider === 'onedrive') return `${p.connectionId || ''}|onedrive|${p.oneDriveTenant || 'consumers'}|${p.oneDriveClientId || ''}|${p.oneDrivePrefix ?? ''}`;
    return `${p.connectionId || ''}|${p.provider}|${p.endpoint}|${p.username}`;
  }
  function normalizeConnection(config) {
    if (config.provider === 'b2') return normalizeB2Config(config);
    if (config.provider === 'onedrive') return normalizeOneDriveConfig(config);
    return normalizeConfig(config);
  }
  function base(p) {
    const configured = p.provider === 'b2'
      ? !!(p.bucketId && p.keyId)
      : p.provider === 'onedrive'
        ? !!p.oneDriveClientId
        : p.provider === 'webdav' && !!p.endpoint;
    const directory = p.provider === 'b2'
      ? (configured ? `B2 / ${p.bucketId} / ${p.prefix || ''}` : '')
      : p.provider === 'onedrive'
        ? (configured ? `OneDrive AppFolder / ${p.oneDrivePrefix || ''}` : '')
        : p.endpoint || '';
    return { provider: p.provider || 'folder', configured, directory, auto: p.syncAuto !== false, localModifiedAt: 0, remoteModifiedAt: 0, remoteIntegrity: '', localMeta: null, remoteMeta: null, lastSyncedAt: p.lastSyncedAt || 0, credentialStorage: options.credentialStorage || 'encrypted' };
  }
  function versionViews(remote) { return (remote?.versions || []).map(({ id, checksum, meta, modifiedAt }) => ({ id, checksum, meta, modifiedAt })); }
  async function transport(p, config, onProgress) {
    const normalized = normalizeConnection(config || savedConfig(p));
    const savedKey = credentialKey(p);
    const same = normalized.provider === p.provider && (() => {
      try { return credentialKey(normalized) === credentialKey(normalizeConnection(savedConfig(p))); }
      catch { return false; }
    })();
    const secret = normalized.password === undefined ? (same ? await credentials.get(savedKey) : '') : normalized.password;
    if (normalized.provider === 'onedrive') {
      return createOneDriveTransport({
        config: { ...normalized, password: secret },
        request,
        checksumFor,
        isLearningData,
        onProgress,
        onTokenRotated: same ? async nextToken => { await credentials.set(nextToken, savedKey); } : undefined
      });
    }
    const createTransport = normalized.provider === 'b2' ? createB2Transport : createWebDavTransport;
    return createTransport({ config: { ...normalized, password: secret }, request, checksumFor, isLearningData, onProgress });
  }
  async function snapshot(runOptions = {}) {
    const p = await loadPreferences();
    if (!isCloud(p) || !base(p).configured) return { ...base(p), state: 'disabled' };
    const local = await readLocal();
    if (local && !isLearningData(local)) fail('invalid-local');
    const localChecksum = local ? await checksumFor(local) : '';
    if (local && !localChecksum) fail('invalid-local');
    const connection = runOptions.connection || await transport(p, undefined, runOptions.progress);
    const remote = await connection.read();
    const expected = { connection: identity(p), remoteExists: !!remote, etag: remote?.etag || '', checksum: remote?.checksum || '', localChecksum };
    const state = remote?.conflict ? 'conflict' : syncStateFor({ configured: true, remoteExists: !!remote, remoteValid: true, localExists: !!local, localChecksum, remoteChecksum: remote?.checksum || '', lastSyncChecksum: p.lastSyncChecksum });
    return { ...base(p), state, localMeta: summarize(local), remoteMeta: remote?.meta || null, remoteModifiedAt: remote?.modifiedAt || 0, remoteIntegrity: remote?.integrity || '', remoteConflict: !!remote?.conflict, remoteVersions: versionViews(remote), expected };
  }
  async function errorResult(error) {
    const code = safeError(error);
    const conflict = ['conflict', 'local-changed', 'b2-version-required'].includes(code);
    let current = base(await loadPreferences());
    if (conflict) { try { current = await snapshot(); } catch {} }
    return { ...current, ok: false, state: conflict ? 'conflict' : 'error', error: code, action: conflict ? 'conflict' : 'error' };
  }
  async function status() { try { return await snapshot(); } catch (error) { return errorResult(error); } }
  async function preferences() {
    const p = await loadPreferences();
    return { configured: base(p).configured, provider: p.provider || 'folder', endpoint: p.endpoint || '', username: p.username || '', bucketId: p.bucketId || '', keyId: p.keyId || '', prefix: p.prefix ?? 'english-anki/', oneDriveClientId: p.oneDriveClientId || '', oneDriveTenant: p.oneDriveTenant || 'consumers', oneDrivePrefix: p.oneDrivePrefix ?? 'english-anki/', hasPassword: isCloud(p) && !!(await credentials.get(credentialKey(p))), auto: p.syncAuto !== false, credentialStorage: options.credentialStorage || 'encrypted' };
  }
  async function configure(config = {}) {
    return exclusive(async () => {
      const p = await loadPreferences();
      if (!['folder', 'webdav', 'b2', 'onedrive'].includes(config.provider)) fail('invalid-config');
      if (config.provider === 'folder') {
        await savePreferences({ provider: 'folder', syncAuto: false, lastSyncChecksum: '', lastSyncedAt: 0, connectionId: `${Date.now()}-${Math.random()}` });
        return { ...base({ ...p, provider: 'folder', syncAuto: false, lastSyncedAt: 0 }), state: 'disabled' };
      }
      const next = normalizeConnection(config);
      const changed = p.provider !== next.provider || credentialKey(p) !== credentialKey(next);
      if (changed && next.password === undefined) fail(next.provider === 'onedrive' ? 'onedrive-auth-required' : 'password-required');
      if (next.password !== undefined) await credentials.set(next.password, credentialKey(next));
      else if (!await credentials.get(credentialKey(p))) fail(next.provider === 'onedrive' ? 'onedrive-auth-required' : 'password-required');
      const patch = next.provider === 'b2'
        ? { provider: 'b2', bucketId: next.bucketId, keyId: next.keyId, prefix: next.prefix }
        : next.provider === 'onedrive'
          ? { provider: 'onedrive', oneDriveClientId: next.clientId, oneDriveTenant: next.tenant, oneDrivePrefix: next.prefix }
          : { provider: 'webdav', endpoint: next.endpoint, username: next.username };
      if (changed || next.password !== undefined) Object.assign(patch, { syncAuto: false, lastSyncChecksum: '', lastSyncedAt: 0, connectionId: `${Date.now()}-${Math.random()}` });
      await savePreferences(patch);
      return { ...base(await loadPreferences()), state: 'not-tested' };
    });
  }
  async function startOneDriveAuth(config = {}) {
    try { return { ok: true, ...(await startOneDriveDeviceAuth({ clientId: config.clientId, tenant: config.tenant, request })) }; }
    catch (error) { return { ok: false, error: safeError(error) }; }
  }
  async function pollOneDriveAuth(config = {}) {
    try { return { ok: true, ...(await pollOneDriveDeviceAuth({ clientId: config.clientId, tenant: config.tenant, deviceCode: config.deviceCode, request })) }; }
    catch (error) { return { ok: false, error: safeError(error) }; }
  }
  async function testConnection(config) {
    try { const p = await loadPreferences(); return await (await transport(p, config)).test(); }
    catch (error) { return { ok: false, error: safeError(error) }; }
  }
  function expectedFor(value, p) {
    const expected = value?.expected || value;
    if (!expected || expected.connection !== identity(p) || typeof expected.remoteExists !== 'boolean') fail('observation-required');
    return expected;
  }
  async function pushInternal(value, runOptions = {}) {
    const generation = runOptions.generation ?? activeGeneration;
    try {
      const p = await loadPreferences(); if (!isCloud(p)) fail('not-configured');
      const progress = runOptions.progress || makeProgress(runOptions.context, p.provider);
      assertActive(generation);
      const expected = expectedFor(value, p); const data = await readLocal();
      if (!isLearningData(data)) fail('invalid-local');
      const checksum = await checksumFor(data); if (!checksum) fail('invalid-local');
      if (checksum !== expected.localChecksum) fail('local-changed');
      const createdAt = new Date().toISOString();
      const connection = runOptions.connection || await transport(p, undefined, progress);
      assertActive(generation);
      const result = await connection.write({ format: FORMAT, createdAt, checksum, data }, expected);
      assertActive(generation);
      const latest = await readLocal();
      const latestChecksum = latest ? await checksumFor(latest) : '';
      await savePreferences({ lastSyncChecksum: checksum, lastSyncedAt: Date.now() });
      return { ...base(await loadPreferences()), ok: true, action: 'pushed', state: latestChecksum === checksum ? 'synced' : 'local-newer', localMeta: summarize(latest), remoteMeta: summarize(data, createdAt), remoteIntegrity: 'verified', remoteConflict: false, remoteVersions: versionViews(result), expected: { ...expected, remoteExists: true, etag: result.etag, checksum, localChecksum: latestChecksum } };
    } catch (error) { return errorResult(error); }
  }
  async function pullInternal(value, runOptions = {}) {
    const generation = runOptions.generation ?? activeGeneration;
    try {
      const p = await loadPreferences(); if (!isCloud(p)) fail('not-configured');
      const progress = runOptions.progress || makeProgress(runOptions.context, p.provider);
      assertActive(generation);
      const expected = expectedFor(value, p);
      const connection = runOptions.connection || await transport(p, undefined, progress);
      const remote = await connection.read();
      assertActive(generation);
      if (!remote) fail('invalid-remote');
      if (!expected.remoteExists || remote.checksum !== expected.checksum || remote.etag !== expected.etag) fail('conflict');
      let chosen = remote;
      if (p.provider === 'b2') {
        if (remote.conflict && !value?.remoteVersion) fail('b2-version-required');
        if (value?.remoteVersion) {
          chosen = remote.versions.find(version => version.id === value.remoteVersion);
          if (!chosen) fail('conflict');
        }
      }
      const current = await readLocal();
      if (current && !isLearningData(current)) fail('invalid-local');
      const currentChecksum = current ? await checksumFor(current) : '';
      if (currentChecksum !== expected.localChecksum) fail('local-changed');
      progress({ phase: 'backing-up', label: '正在备份本机学习数据…', percent: 72 });
      if (current && !await backupLocal(current)) fail('backup-failed');
      assertActive(generation);
      let resolved = remote;
      if (remote.conflict) {
        const latest = await readLocal();
        if ((latest ? await checksumFor(latest) : '') !== currentChecksum) fail('local-changed');
        resolved = await connection.write({ format: FORMAT, createdAt: new Date().toISOString(), checksum: chosen.checksum, data: chosen.data }, expected);
      }
      assertActive(generation);
      progress({ phase: 'verifying', label: '正在应用云端学习进度…', percent: 90 });
      // 写入适配器在同一存储操作内复验摘要，防止备份或网络请求期间的新保存被覆盖。
      await writeLocal(chosen.data, currentChecksum);
      await clearSession();
      await savePreferences({ lastSyncChecksum: chosen.checksum, lastSyncedAt: Date.now() });
      return { ...base(await loadPreferences()), ok: true, action: 'pulled', state: 'synced', data: chosen.data, localMeta: summarize(chosen.data), remoteMeta: chosen.meta, remoteIntegrity: 'verified', remoteConflict: false, remoteVersions: versionViews(resolved) };
    } catch (error) { return errorResult(error); }
  }
  async function autoSync(allowPull = true, runOptions = {}) {
    return exclusive(async () => {
      const p = await loadPreferences();
      if (!isCloud(p) || !base(p).configured || p.syncAuto === false) return { ...base(p), ok: true, action: 'disabled', state: 'disabled' };
      const context = runOptions?.context || 'manual';
      const generation = activeGeneration;
      const progress = makeProgress(context, p.provider, runOptions?.onProgress);
      progress({ phase: 'checking', label: '正在检查云端学习进度…', percent: 8 });
      let connection;
      try { connection = await transport(p, undefined, progress); }
      catch (error) {
        const res = await errorResult(error);
        progress({ active: false, phase: 'error', label: '同步失败', percent: 100, error: res.error });
        return res;
      }
      let s;
      try { s = await snapshot({ connection, progress }); }
      catch (error) {
        const res = await errorResult(error);
        progress({ active: false, phase: 'error', label: '同步失败', percent: 100, error: res.error });
        return res;
      }
      let result;
      if (['local-only', 'local-newer'].includes(s.state)) {
        result = await pushInternal({ expected: s.expected }, { connection, progress, generation, context });
      } else if (s.state === 'remote-newer') {
        result = allowPull
          ? await pullInternal({ expected: s.expected }, { connection, progress, generation, context })
          : { ...s, ok: true, action: 'remote-pending' };
      } else if (['synced', 'empty'].includes(s.state)) {
        result = { ...s, ok: true, action: 'none' };
      } else {
        result = { ...s, ok: false, action: s.state };
      }
      const phase = result.error === 'cancelled' ? 'skipped'
        : result.action === 'conflict' || result.state === 'conflict' ? 'conflict'
          : result.ok === false || result.state === 'error' ? 'error'
            : 'done';
      const label = phase === 'skipped' ? '已跳过同步'
        : phase === 'conflict' ? '检测到同步冲突，未覆盖数据'
          : phase === 'error' ? '同步未完成'
            : result.action === 'pushed' ? '本机进度已上传'
              : result.action === 'pulled' ? '已同步云端最新进度'
                : result.action === 'remote-pending' ? '云端有新进度，将在下次打开时拉取'
                  : '本机与云端已一致';
      progress({ active: false, phase, label, percent: 100, ...(result.error ? { error: result.error } : {}) });
      return result;
    });
  }
  return { preferences, configure, testConnection, startOneDriveAuth, pollOneDriveAuth, status, push: value => exclusive(() => pushInternal(value)), pull: value => exclusive(() => pullInternal(value)), autoSync, cancelActive,
    setAuto: enabled => exclusive(async () => { await savePreferences({ syncAuto: !!enabled }); return status(); }) };
}
module.exports = { normalizeConfig, createFetchRequest, createCapacitorRequest, createWebDavTransport, createSyncController, verifyEnvelope, summarize, startOneDriveDeviceAuth, pollOneDriveDeviceAuth };
