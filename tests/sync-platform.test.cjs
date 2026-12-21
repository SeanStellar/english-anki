const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { webcrypto } = require('node:crypto');
const sync = require('../sync-webdav');
const backup = require('../backup-utils');
const ROOT = path.resolve(__dirname, '..');
const data = marker => ({ version: 4, settings: { marker }, cards: {}, logs: [], customWords: [] });
function recordingController(calls) {
  let preferences = {};
  return options => ({
    async configure(config) {
      calls.push(['configure', config]);
      const patch = { provider: config.provider, endpoint: config.endpoint || '', username: config.username || '', bucketId: config.bucketId || '', keyId: config.keyId || '', prefix: config.prefix || '', syncAuto: false, connectionId: 'spy-connection' };
      preferences = { ...preferences, ...patch }; await options.savePreferences(patch);
      return { ok: true, provider: config.provider, state: 'not-tested' };
    },
    async preferences() { return { provider: preferences.provider || 'folder', endpoint: preferences.endpoint || '', username: preferences.username || '', bucketId: preferences.bucketId || '', keyId: preferences.keyId || '', prefix: preferences.prefix || '', hasPassword: false }; },
    async testConnection(config) { calls.push(['testConnection', config]); return { ok: true }; },
    async startOneDriveAuth(config) { calls.push(['startOneDriveAuth', config]); return { ok: true, deviceCode: 'dev', userCode: 'CODE', verificationUri: 'https://microsoft.com/devicelogin', expiresIn: 900, interval: 5 }; },
    async pollOneDriveAuth(config) { calls.push(['pollOneDriveAuth', config]); return { ok: true, status: 'pending' }; },
    async status() { calls.push(['status']); return { provider: preferences.provider || 'folder', state: 'not-tested' }; },
    async push(optionsValue) { calls.push(['push', optionsValue]); return { ok: true, options: optionsValue }; },
    async pull(optionsValue) { calls.push(['pull', optionsValue]); return { ok: true, options: optionsValue }; },
    async autoSync(allowPull) { calls.push(['autoSync', allowPull]); return { ok: true, allowPull }; },
    async setAuto(enabled) { calls.push(['setAuto', enabled]); return { ok: true, enabled }; }
  });
}
function mobile({ native = false, failSecret = false, secrets = new Map(), storage, controller = sync.createSyncController } = {}) {
  const kv = storage || new Map([['learning-data', data('local')]]); const backups = new Map(); let backupWrites = 0; let adapter;
  const plugins = { SyncCredentials: { get: async ({ key }) => ({ password: secrets.get(key) || '' }), set: async ({ key, password }) => { if (failSecret) throw Error('sensitive'); secrets.set(key, password); } }, App: { addListener: async () => {} } };
  const context = vm.createContext({
    __APP_VERSION__: 'test', createFsrsApi: () => ({}),
    getKv: async key => structuredClone(kv.get(key)), setKv: async (key, value) => { kv.set(key, structuredClone(value)); }, deleteKv: async key => { kv.delete(key); },
    putBackup: async record => { backupWrites++; backups.set(record.name, structuredClone(record)); }, getBackup: async name => structuredClone(backups.get(name)), listBackupRecords: async () => [...backups.values()], deleteBackup: async name => backups.delete(name),
    compareAndSetKv: async (key, expected, value) => { if (JSON.stringify(kv.get(key) ?? null) !== JSON.stringify(expected ?? null)) return false; kv.set(key, structuredClone(value)); return true; },
    registerPlugin: name => plugins[name], Capacitor: { isNativePlatform: () => native, getPlatform: () => native ? 'android' : 'web' },
    CapacitorHttp: { request: async () => ({ status: 404, headers: {}, data: '' }) }, ...sync,
    createSyncController: options => { adapter = options; return controller(options); },
    createFetchRequest: () => async () => ({ status: 404, headers: {}, body: '' }),
    window: { addEventListener() {}, dispatchEvent() {} }, document: { addEventListener() {}, visibilityState: 'visible' },
    crypto: webcrypto, TextEncoder, TextDecoder, URL, Response, AbortController, btoa, fetch: async () => new Response('', { status: 404 }),
    setInterval: () => 0, setTimeout, clearTimeout, console, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } }
  });
  const source = fs.readFileSync(path.join(ROOT, 'mobile/bridge/entry.js'), 'utf8').replace(/^import[\s\S]*?;\r?\n/gm, '');
  vm.runInContext(source, context, { filename: 'mobile-entry.js' });
  return { api: context.window.englishAnki, kv, backups, adapter, writes: () => backupWrites, checksum: value => context.checksumFor(value) };
}
test('actual mobile restore rejects tampering and unverified backups without prior inspection', async () => {
  const f = mobile(); const envelope = backup.createBackupEnvelope(data('backup')); envelope.data.settings.marker = 'tampered';
  f.backups.set('bad', { payload: envelope }); assert.equal(await f.api.restoreBackup('bad'), null); assert.equal(f.writes(), 0); assert.equal(f.kv.get('learning-data').settings.marker, 'local');
  f.backups.set('unverified', { payload: { format: 'english-anki-backup-v2-web', checksum: null, data: data('unverified') } });
  assert.equal(await f.api.restoreBackup('unverified'), null); assert.equal((await f.api.inspectBackup('unverified')).valid, false);
  assert.equal(f.writes(), 0); assert.equal(f.kv.get('learning-data').settings.marker, 'local');
  f.backups.set('good', { payload: backup.createBackupEnvelope(data('good')) });
  assert.equal((await f.api.restoreBackup('good')).settings.marker, 'good'); assert.equal(f.writes(), 1);
});
test('mobile SHA-256 matches desktop byte-for-byte for Unicode and field order', async () => {
  const f = mobile(); for (const value of [data('汉字🙂'), { ...data('x'), updatedAt: 'unchanged', settings: { b: 1, a: 2 } }]) assert.equal(await f.checksum(value), backup.checksumFor(value));
});
test('preview passwords are session-only and never enter public preferences or learning/backup payload', async () => {
  const f = mobile(); const before = JSON.stringify(f.kv.get('learning-data'));
  await f.api.configureSync({ provider: 'webdav', endpoint: 'https://dav.example/', username: 'user', password: 'private-preview-password' });
  const prefs = await f.api.syncPreferences(); assert.equal(prefs.hasPassword, true); assert.equal(prefs.credentialStorage, 'session-only');
  assert.doesNotMatch(JSON.stringify(prefs), /private-preview-password/); assert.doesNotMatch(JSON.stringify([...f.kv]), /private-preview-password/);
  await f.api.backupData(); assert.doesNotMatch(JSON.stringify([...f.backups]), /private-preview-password/); assert.equal(JSON.stringify(f.kv.get('learning-data')), before);
  assert.equal(f.api.platform, 'web'); assert.equal(f.api.isNativePlatform, false);
});
test('native credential failure is explicit and never persists configuration as success', async () => {
  const f = mobile({ native: true, failSecret: true });
  await assert.rejects(f.api.configureSync({ provider: 'webdav', endpoint: 'https://dav.example/', username: 'user', password: 'private' }), /credential-unavailable/);
  assert.equal(f.kv.has('sync-preferences'), false); assert.equal(f.api.platform, 'android');
});
function desktop(t, encryption = true, controller = sync.createSyncController) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anki-webdav-main-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let userData = root; const handlers = new Map(); let adapter;
  const electron = { app: { getPath: name => name === 'userData' ? userData : root, setPath: (name, value) => { userData = value; }, requestSingleInstanceLock: () => false, quit() {}, on() {}, isPackaged: false }, ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} }, safeStorage: { isEncryptionAvailable: () => encryption, encryptString: text => Buffer.from(text).map(byte => byte ^ 42), decryptString: bytes => Buffer.from(bytes).map(byte => byte ^ 42).toString() } };
  const localRequire = createRequire(path.join(ROOT, 'main.js'));
  const context = vm.createContext({ require: name => name === 'electron' ? electron : name === './sync-webdav' ? { ...sync, createSyncController: options => { adapter = options; return controller(options); }, createFetchRequest: () => async () => ({ status: 404, headers: {}, body: '' }) } : localRequire(name), __dirname: ROOT, process: { env: {}, argv: [], platform: 'win32' }, Buffer, setTimeout, clearTimeout, setInterval, clearInterval, console });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), context, { filename: 'main.js' });
  return { invoke: (name, ...args) => handlers.get(name)({}, ...args), directory: () => userData, adapter: () => adapter };
}
test('Electron refuses password persistence without safeStorage encryption', async t => {
  const f = desktop(t, false); await assert.rejects(f.invoke('sync:configure', { provider: 'webdav', endpoint: 'https://dav.example/', username: 'a', password: 'sensitive' }), /credential-unavailable/);
  assert.equal(fs.existsSync(path.join(f.directory(), 'integration-preferences.json')), false);
});
test('Electron secret is encrypted only in integration config and excluded from public preferences/data', async t => {
  const f = desktop(t); const initial = data('local'); await f.invoke('data:save', initial);
  await f.invoke('sync:configure', { provider: 'webdav', endpoint: 'https://dav.example/', username: 'a', password: 'sensitive-password' });
  const prefs = await f.invoke('sync:preferences'); assert.equal(prefs.hasPassword, true); assert.doesNotMatch(JSON.stringify(prefs), /sensitive-password|webdavSecret/);
  const config = fs.readFileSync(path.join(f.directory(), 'integration-preferences.json'), 'utf8'); assert.doesNotMatch(config, /sensitive-password/);
  assert.equal(JSON.stringify(await f.invoke('data:load')), JSON.stringify(initial));
  assert.equal((await f.invoke('sync:status')).provider, 'webdav');
});

test('B2 desktop configuration uses encrypted keyed credentials and public bucket preferences', async t => {
  const f = desktop(t); const initial = data('local'); await f.invoke('data:save', initial);
  await f.invoke('sync:configure', { provider: 'b2', bucketId: 'bucket-1', keyId: 'key-1', prefix: 'anki/cards/', password: 'b2-application-secret' });
  const prefs = await f.invoke('sync:preferences');
  assert.deepEqual({ provider: prefs.provider, bucketId: prefs.bucketId, keyId: prefs.keyId, prefix: prefs.prefix, hasPassword: prefs.hasPassword }, { provider: 'b2', bucketId: 'bucket-1', keyId: 'key-1', prefix: 'anki/cards/', hasPassword: true });
  assert.doesNotMatch(JSON.stringify(prefs), /b2-application-secret|webdavSecret/);
  const saved = JSON.parse(fs.readFileSync(path.join(f.directory(), 'integration-preferences.json'), 'utf8'));
  assert.equal(typeof saved.webdavSecret, 'string'); assert.doesNotMatch(JSON.stringify(saved), /b2-application-secret/);
  const encryptedRecord = Buffer.from(saved.webdavSecret, 'base64').map(byte => byte ^ 42).toString();
  assert.deepEqual(JSON.parse(encryptedRecord), { key: 'b2|bucket-1|key-1|anki/cards/', password: 'b2-application-secret' });
  assert.equal(JSON.stringify(await f.invoke('data:load')), JSON.stringify(initial));
  assert.equal((await f.invoke('sync:status')).provider, 'b2');
});

test('B2 desktop configuration and observations route through the shared controller unchanged', async t => {
  const calls = []; const f = desktop(t, true, recordingController(calls));
  const config = { provider: 'b2', bucketId: 'bucket-2', keyId: 'key-2', prefix: 'english-anki', password: 'preview-only' };
  await f.invoke('sync:configure', config);
  assert.equal((await f.invoke('sync:status')).provider, 'b2');
  await f.invoke('sync:test-connection', config);
  const pushOptions = { expected: { connection: 'b2|bucket-2|key-2|english-anki', remoteExists: false }, marker: 'push-observation' };
  const pullOptions = { expected: { connection: 'b2|bucket-2|key-2|english-anki', remoteExists: true }, remoteVersion: 'remote-v2', marker: 'pull-observation' };
  await f.invoke('sync:push', pushOptions); await f.invoke('sync:pull', pullOptions);
  await f.invoke('sync:auto'); await f.invoke('sync:set-auto', true);
  assert.deepEqual(calls.map(([name]) => name), ['configure', 'status', 'testConnection', 'push', 'pull', 'autoSync', 'setAuto']);
  assert.equal(calls[3][1], pushOptions); assert.equal(calls[4][1], pullOptions);
  assert.equal(calls[5][1], true); assert.equal(calls[6][1], true);
});

test('B2 Android credentials stay in Keystore and bucket fields remain public', async () => {
  const secrets = new Map(); const f = mobile({ native: true, secrets });
  await f.api.configureSync({ provider: 'b2', bucketId: 'mobile-bucket', keyId: 'mobile-key-id', prefix: 'mobile/prefix', password: 'android-application-secret' });
  const prefs = await f.api.syncPreferences();
  assert.deepEqual({ provider: prefs.provider, bucketId: prefs.bucketId, keyId: prefs.keyId, prefix: prefs.prefix, hasPassword: prefs.hasPassword, credentialStorage: prefs.credentialStorage }, { provider: 'b2', bucketId: 'mobile-bucket', keyId: 'mobile-key-id', prefix: 'mobile/prefix/', hasPassword: true, credentialStorage: 'android-keystore' });
  assert.equal(secrets.get('b2|mobile-bucket|mobile-key-id|mobile/prefix/'), 'android-application-secret');
  assert.doesNotMatch(JSON.stringify([...f.kv]), /android-application-secret/);
  assert.doesNotMatch(JSON.stringify(prefs), /android-application-secret/);
});

test('B2 mobile configuration and observations route through the shared controller unchanged', async () => {
  const calls = []; const f = mobile({ controller: recordingController(calls) });
  const config = { provider: 'b2', bucketId: 'web-bucket', keyId: 'web-key-id', prefix: 'web/prefix' };
  await f.api.configureSync(config); await f.api.syncStatus(); await f.api.testSyncConnection(config);
  const pushOptions = { expected: { remoteExists: false }, marker: 'push-observation' };
  const pullOptions = { expected: { remoteExists: true }, remoteVersion: 'remote-v3', marker: 'pull-observation' };
  await f.api.pushSyncData(pushOptions); await f.api.pullSyncData(pullOptions);
  await f.api.autoSyncData(); await f.api.setSyncAuto(true);
  assert.deepEqual(calls.map(([name]) => name), ['configure', 'status', 'testConnection', 'push', 'pull', 'autoSync', 'setAuto']);
  assert.equal(calls[3][1], pushOptions); assert.equal(calls[4][1], pullOptions);
  assert.equal(calls[5][1], true); assert.equal(calls[6][1], true);
});

test('OneDrive desktop configuration encrypts refresh token in safeStorage and keeps public fields separate', async t => {
  const f = desktop(t); const initial = data('local'); await f.invoke('data:save', initial);
  const clientId = '11111111-2222-3333-4444-555555555555';
  await f.invoke('sync:configure', { provider: 'onedrive', clientId, tenant: 'consumers', prefix: 'anki/', password: 'od-refresh-secret' });
  const prefs = await f.invoke('sync:preferences');
  assert.deepEqual({ provider: prefs.provider, oneDriveClientId: prefs.oneDriveClientId, oneDriveTenant: prefs.oneDriveTenant, oneDrivePrefix: prefs.oneDrivePrefix, hasPassword: prefs.hasPassword }, { provider: 'onedrive', oneDriveClientId: clientId, oneDriveTenant: 'consumers', oneDrivePrefix: 'anki/', hasPassword: true });
  assert.doesNotMatch(JSON.stringify(prefs), /od-refresh-secret|webdavSecret/);
  const saved = JSON.parse(fs.readFileSync(path.join(f.directory(), 'integration-preferences.json'), 'utf8'));
  assert.doesNotMatch(JSON.stringify(saved), /od-refresh-secret/);
  const encryptedRecord = Buffer.from(saved.webdavSecret, 'base64').map(byte => byte ^ 42).toString();
  assert.deepEqual(JSON.parse(encryptedRecord), { key: `onedrive|consumers|${clientId}|anki/`, password: 'od-refresh-secret' });
  assert.equal((await f.invoke('sync:status')).provider, 'onedrive');
});

test('OneDrive Android credentials stay in Keystore and desktop/mobile route auth calls', async t => {
  const secrets = new Map(); const m = mobile({ native: true, secrets });
  const clientId = '11111111-2222-3333-4444-555555555555';
  await m.api.configureSync({ provider: 'onedrive', clientId, tenant: 'common', prefix: 'mobile', password: 'android-od-refresh' });
  const prefs = await m.api.syncPreferences();
  assert.equal(prefs.provider, 'onedrive'); assert.equal(prefs.hasPassword, true); assert.equal(prefs.credentialStorage, 'android-keystore');
  assert.equal(secrets.get(`onedrive|common|${clientId}|mobile/`), 'android-od-refresh');
  assert.doesNotMatch(JSON.stringify([...m.kv]), /android-od-refresh/);
  assert.doesNotMatch(JSON.stringify(prefs), /android-od-refresh/);

  const dCalls = []; const d = desktop(t, true, recordingController(dCalls));
  await d.invoke('sync:onedrive-start-auth', { clientId, tenant: 'consumers' });
  await d.invoke('sync:onedrive-poll-auth', { clientId, tenant: 'consumers', deviceCode: 'dev' });
  assert.deepEqual(dCalls.map(([name]) => name), ['startOneDriveAuth', 'pollOneDriveAuth']);

  const mCalls = []; const m2 = mobile({ controller: recordingController(mCalls) });
  await m2.api.oneDriveStartAuth({ clientId, tenant: 'consumers' });
  await m2.api.oneDrivePollAuth({ clientId, tenant: 'consumers', deviceCode: 'dev' });
  assert.deepEqual(mCalls.map(([name]) => name), ['startOneDriveAuth', 'pollOneDriveAuth']);
});

test('desktop sync preferences expose configured flag for folder mode and support cancel', async t => {
  const f = desktop(t);
  const initialPrefs = await f.invoke('sync:preferences');
  assert.equal(initialPrefs.provider, 'folder');
  assert.equal(initialPrefs.configured, false);
  assert.equal(await f.invoke('sync:cancel'), true);
  await f.invoke('sync:configure', { provider: 'webdav', endpoint: 'https://dav.example/', username: 'u', password: 'p' });
  const cloudPrefs = await f.invoke('sync:preferences');
  assert.equal(cloudPrefs.provider, 'webdav');
  assert.equal(cloudPrefs.configured, true);
});

test('Electron build explicitly packages the B2 and OneDrive transports after the shared controller', () => {
  const files = require('../package.json').build.files;
  assert.equal(files[files.indexOf('sync-webdav.js') + 1], 'sync-b2.js');
  assert.equal(files[files.indexOf('sync-b2.js') + 1], 'sync-onedrive.js');
});
