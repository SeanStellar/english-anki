const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createBackupEnvelope, checksumFor, isLearningData } = require('../backup-utils');
const { normalizeConfig, createWebDavTransport, createFetchRequest, createCapacitorRequest, createSyncController, verifyEnvelope } = require('../sync-webdav');
const data = marker => ({ version: 4, settings: { marker }, cards: {}, logs: [], customWords: [] });
function fixture(options = {}) {
  let prefs = { provider: 'webdav', endpoint: 'https://dav.example/目录/', username: '用户', syncAuto: true, connectionId: 'a', lastSyncChecksum: '', ...options.prefs };
  let local = options.local === null ? null : data('local');
  let remote = options.remote === undefined ? null : createBackupEnvelope(options.remote);
  let etag = remote ? '"v1"' : '';
  let password = '应用密码';
  let backups = 0;
  const calls = [];
  const request = async req => {
    calls.push(req);
    if (options.failure) throw Error('Authorization: private');
    if (req.url.includes('english-anki-connection-test-')) {
      if (req.method === 'PUT') return { status: options.testPutStatus || 201, headers: { etag: '"probe"' }, body: '' };
      if (req.method === 'DELETE') return { status: options.testDeleteStatus || 204, headers: {}, body: '' };
    }
    if (req.method === 'GET') return { status: remote ? 200 : 404, headers: etag && !options.noEtag ? { etag } : {}, body: JSON.stringify(remote) };
    if (req.method === 'PUT') {
      if (options.race || (remote ? req.headers['If-Match'] !== etag : req.headers['If-None-Match'] !== '*')) return { status: 412, headers: {}, body: '' };
      remote = JSON.parse(req.body); etag = '"v2"'; return { status: 201, headers: { etag }, body: '' };
    }
  };
  const controller = createSyncController({
    loadPreferences: async () => prefs,
    savePreferences: async patch => { prefs = { ...prefs, ...patch }; },
    credentials: { get: async () => password, set: async value => { if (options.secretFailure) throw Error('secret failed'); password = value; } },
    readLocal: async () => local,
    backupLocal: async () => { backups++; return !options.backupFailure; },
    writeLocal: async (value, expectedChecksum) => { assert.equal(local ? checksumFor(local) : '', expectedChecksum); local = value; },
    clearSession: async () => {}, checksumFor, isLearningData, request,
    credentialStorage: 'encrypted'
  });
  return { controller, calls, prefs: () => prefs, local: () => local, remote: () => remote, backups: () => backups, setLocal: value => { local = value; }, setRemote: value => { remote = createBackupEnvelope(value); etag = '"changed"'; } };
}
test('WebDAV rejects unsafe URL and credential inputs; normalizes directory and UTF-8 Basic', async () => {
  for (const endpoint of ['http://dav.example/', 'https://u:p@dav.example/', 'https://dav.example/?x=1', 'https://dav.example/#x', 'file:///a']) assert.throws(() => normalizeConfig({ endpoint, username: 'a', password: 'p' }));
  for (const username of ['a:b', 'a\nb', '']) assert.throws(() => normalizeConfig({ endpoint: 'https://dav.example/', username, password: 'p' }));
  const f = fixture(); await f.controller.testConnection();
  assert.equal(f.calls[0].method, 'PUT'); assert.equal(f.calls[0].headers['If-None-Match'], '*');
  assert.match(f.calls[0].url, /english-anki-connection-test-[a-f0-9-]+/);
  assert.equal(f.calls[1].method, 'DELETE');
  assert.equal(Buffer.from(f.calls[0].headers.Authorization.slice(6), 'base64').toString('utf8'), '用户:应用密码');
  await f.controller.status(); assert.match(f.calls[2].url, /%E7%9B%AE%E5%BD%95\/english-anki-sync\.json$/);
});
test('connection test does not change local data/baseline; directory 404/auth errors fail', async () => {
  for (const testPutStatus of [404, 401, 403, 302, 500]) {
    const f = fixture({ testPutStatus }); const before = { ...f.prefs() };
    assert.equal((await f.controller.testConnection()).ok, false); assert.deepEqual(f.prefs(), before); assert.equal(f.backups(), 0);
  }
  const cleanupFailure = fixture({ testDeleteStatus: 403 });
  assert.equal((await cleanupFailure.controller.testConnection()).ok, false);
  assert.equal((await fixture().controller.testConnection()).ok, true);
});
test('GET 404 means remote missing, not synchronized', async () => { const f = fixture(); assert.equal((await f.controller.status()).state, 'local-only'); });
test('network failure is sanitized error, never synced, and leaves data/baseline intact', async () => {
  const f = fixture({ failure: true }); const before = f.local();
  const status = await f.controller.status(); assert.equal(status.state, 'error'); assert.doesNotMatch(status.error, /private|Authorization/);
  assert.equal((await f.controller.autoSync()).ok, false); assert.equal(f.local(), before); assert.equal(f.prefs().lastSyncChecksum, '');
});
test('bad JSON, structure, or checksum rejects remote', async () => {
  for (const body of ['{', JSON.stringify(data('raw')), JSON.stringify({ ...createBackupEnvelope(data('x')), checksum: 'bad' })]) {
    const transport = createWebDavTransport({ config: normalizeConfig({ endpoint: 'https://dav.example/', username: 'x', password: 'y' }), request: async () => ({ status: 200, headers: {}, body }), checksumFor, isLearningData });
    await assert.rejects(transport.read());
  }
});
test('first divergent pair conflicts and auto never overwrites either side', async () => {
  const f = fixture({ remote: data('remote') }); assert.equal((await f.controller.autoSync()).action, 'conflict'); assert.equal(f.calls.some(r => r.method === 'PUT'), false); assert.equal(f.local().settings.marker, 'local');
});
test('ETag observation is preserved across confirmation and 412 does not commit baseline', async () => {
  const f = fixture({ remote: data('remote') }); const status = await f.controller.status(); f.setRemote(data('raced'));
  const result = await f.controller.push({ expected: status.expected }); assert.equal(result.state, 'conflict'); assert.equal(result.ok, false);
  const put = f.calls.find(r => r.method === 'PUT'); assert.equal(put.headers['If-Match'], '"v1"'); assert.equal(f.prefs().lastSyncChecksum, ''); assert.equal(f.prefs().lastSyncedAt, undefined);
});
test('missing ETag refuses unsafe replacement, first creation uses If-None-Match', async () => {
  const f = fixture({ remote: data('remote'), noEtag: true }); const s = await f.controller.status(); assert.equal((await f.controller.push({ expected: s.expected })).error, 'etag-required'); assert.equal(f.calls.some(r => r.method === 'PUT'), false);
  const fresh = fixture(); const st = await fresh.controller.status(); assert.equal((await fresh.controller.push({ expected: st.expected })).ok, true); assert.equal(fresh.calls.find(r => r.method === 'PUT').headers['If-None-Match'], '*');
});
test('real envelope round trip preserves exact learning data and only successful sync updates time', async () => {
  const f = fixture(); const original = structuredClone(f.local()); const st = await f.controller.status(); assert.equal((await f.controller.push({ expected: st.expected })).ok, true);
  assert.deepEqual(f.remote().data, original); assert.equal(f.prefs().lastSyncChecksum, checksumFor(original)); assert.ok(f.prefs().lastSyncedAt);
  f.setLocal(data('modified')); const current = await f.controller.status(); const result = await f.controller.pull({ expected: current.expected });
  assert.equal(result.ok, true); assert.deepEqual(f.local(), original); assert.equal(f.backups(), 1); assert.deepEqual(result.data, original);
});
test('pull rechecks observation/local and refuses overwrite when backup fails', async () => {
  const f = fixture({ remote: data('remote'), backupFailure: true }); const s = await f.controller.status();
  assert.equal((await f.controller.pull({ expected: s.expected })).error, 'backup-failed'); assert.equal(f.local().settings.marker, 'local'); assert.equal(f.prefs().lastSyncChecksum, '');
  const g = fixture({ remote: data('remote') }); const old = await g.controller.status(); g.setRemote(data('new')); assert.equal((await g.controller.pull({ expected: old.expected })).state, 'conflict'); assert.equal(g.backups(), 0);
});
test('connection changes reset baseline, auto, and old observations; public prefs contain no password', async () => {
  const f = fixture({ prefs: { lastSyncChecksum: 'old', lastSyncedAt: 123 } }); const old = await f.controller.status();
  await f.controller.configure({ provider: 'webdav', endpoint: 'https://other.example/a', username: 'other', password: 'new-secret' });
  const prefs = await f.controller.preferences(); assert.equal(prefs.hasPassword, true); assert.equal(prefs.auto, false); assert.doesNotMatch(JSON.stringify(prefs), /new-secret|应用密码/);
  assert.equal(f.prefs().lastSyncChecksum, ''); assert.equal(f.prefs().lastSyncedAt, 0); assert.equal((await f.controller.push({ expected: old.expected })).ok, false);
  const broken = fixture({ secretFailure: true }); await assert.rejects(broken.controller.configure({ provider: 'webdav', endpoint: 'https://other.example/', username: 'a', password: 'p' })); assert.equal(broken.prefs().endpoint, 'https://dav.example/目录/');
});
test('fetch request disables redirects, limits size, and times out safely', async () => {
  let opts; const request = createFetchRequest(async (url, options) => { opts = options; return new Response('abc', { status: 200 }); }); await request({ url: 'https://dav.example/', method: 'GET', headers: {} }); assert.equal(opts.redirect, 'error');
  const large = createFetchRequest(async () => new Response('abcdef'), { maxBytes: 3 }); await assert.rejects(large({ url: 'https://dav.example/', method: 'GET', headers: {} }), /too-large/);
  const hanging = createFetchRequest(async (url, options) => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Error('secret')))), { timeoutMs: 5 }); await assert.rejects(hanging({ url: 'https://dav.example/', method: 'GET', headers: {} }), /timeout/);
});
test('Capacitor HTTP uses native redirect and timeout controls and bounded response', async () => {
  let opts; const request = createCapacitorRequest({ request: async options => { opts = options; return { status: 200, headers: {}, data: 'ok' }; } }); await request({ url: 'https://dav.example/', method: 'GET', headers: {} }); assert.equal(opts.disableRedirects, true); assert.ok(opts.readTimeout > 0); assert.ok(opts.connectTimeout > 0); assert.equal(opts.responseType, 'text');
});
test('mobile restore shared verifier rejects tampered envelope and unavailable digest', async () => {
  const envelope = createBackupEnvelope(data('原文')); envelope.data.settings.marker = '篡改'; await assert.rejects(verifyEnvelope(envelope, checksumFor, isLearningData));
  await assert.rejects(verifyEnvelope(createBackupEnvelope(data('x')), async () => null, isLearningData));
});
test('manual WebDAV writes require explicit click-time observation, not a mutable cached status', async () => {
  const f = fixture(); await f.controller.status();
  assert.equal((await f.controller.push()).error, 'observation-required');
  assert.equal(f.calls.some(r => r.method === 'PUT'), false);
});
test('remote changes and local saved changes both stop pull before overwrite', async () => {
  const f = fixture({ remote: data('remote') }); const s = await f.controller.status(); f.setLocal(data('new-study'));
  assert.equal((await f.controller.pull({ expected: s.expected })).state, 'conflict'); assert.equal(f.backups(), 0); assert.equal(f.local().settings.marker, 'new-study');
});
test('changing application password also resets synchronization baseline and auto flag', async () => {
  const f = fixture({ prefs: { lastSyncChecksum: 'old', lastSyncedAt: 123 } });
  await f.controller.configure({ provider: 'webdav', endpoint: 'https://dav.example/目录/', username: '用户', password: 'changed' });
  assert.equal(f.prefs().lastSyncChecksum, ''); assert.equal(f.prefs().lastSyncedAt, 0); assert.equal(f.prefs().syncAuto, false);
});
test('connection test uses only standard PUT/DELETE methods and removes its empty probe file', async () => {
  const f = fixture(); assert.equal((await f.controller.testConnection()).ok, true);
  assert.deepEqual(f.calls.slice(0, 2).map(call => call.method), ['PUT', 'DELETE']);
  assert.equal(f.calls[0].body, ''); assert.equal(f.calls[0].headers['If-None-Match'], '*');
  assert.equal(f.calls[1].url, f.calls[0].url);
  assert.equal(f.calls[1].headers['If-Match'], '"probe"');
  assert.equal(f.calls.some(call => call.method === 'PROPFIND'), false);
});

test('configuration can be saved without assuming an online connection test', async () => {
  const f = fixture({ failure: true });
  const status = await f.controller.configure({ provider: 'webdav', endpoint: 'https://dav.example/new/', username: 'user', password: 'secret' });
  assert.equal(status.state, 'not-tested');
  assert.equal(f.prefs().endpoint, 'https://dav.example/new/');
  assert.equal(f.calls.length, 0);
});
test('integration-utils compares baseline rather than timestamps and stops bilateral changes', () => {
  const { syncStateFor } = require('../integration-utils');
  const base = { configured: true, remoteExists: true, remoteValid: true, localExists: true, localChecksum: 'a', remoteChecksum: 'b', lastSyncChecksum: '' };
  assert.equal(syncStateFor(base), 'conflict');
  assert.equal(syncStateFor({ ...base, lastSyncChecksum: 'a' }), 'remote-newer');
  assert.equal(syncStateFor({ ...base, lastSyncChecksum: 'b' }), 'local-newer');
  assert.equal(syncStateFor({ ...base, remoteChecksum: 'a' }), 'synced');
  assert.equal(syncStateFor({ ...base, remoteExists: false }), 'local-only');
  assert.equal(syncStateFor({ ...base, remoteValid: false }), 'invalid');
});
