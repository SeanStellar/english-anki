const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createBackupEnvelope, checksumFor, isLearningData } = require('../backup-utils');
const { createSyncController } = require('../sync-webdav');
const {
  normalizeOneDriveConfig,
  startOneDriveDeviceAuth,
  pollOneDriveDeviceAuth,
  createOneDriveTransport
} = require('../sync-onedrive');

const data = marker => ({ version: 4, settings: { marker }, cards: {}, logs: [], customWords: [] });
const CLIENT_ID = '11111111-2222-3333-4444-555555555555';
const config = {
  provider: 'onedrive',
  clientId: CLIENT_ID,
  tenant: 'consumers',
  prefix: 'english-anki/',
  password: 'initial-refresh-token'
};

function cloud(options = {}) {
  let remote = options.remote === undefined ? null : createBackupEnvelope(options.remote);
  let etag = remote ? (options.etag ?? '"{abc-1}"') : '';
  let tokenVersion = 1;
  const calls = [];
  const json = (value, status = 200, headers = {}) => ({ status, headers, body: JSON.stringify(value) });
  async function request(req) {
    calls.push(req);
    const url = new URL(req.url);
    if (url.origin === 'https://login.microsoftonline.com' && url.pathname.endsWith('/oauth2/v2.0/devicecode')) {
      return json({
        device_code: 'dev-code-secret',
        user_code: 'ABCD-EFGH',
        verification_uri: options.verificationUri || 'https://microsoft.com/devicelogin',
        expires_in: 900,
        interval: 5
      });
    }
    if (url.origin === 'https://login.microsoftonline.com' && url.pathname.endsWith('/oauth2/v2.0/token')) {
      const form = new URLSearchParams(req.body);
      if (form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:device_code') {
        if (options.pollError) return json({ error: options.pollError }, 400);
        return json({ access_token: 'access-tok', refresh_token: 'refresh-tok-from-auth', expires_in: 3600, scope: 'Files.ReadWrite.AppFolder offline_access' });
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (options.refreshStatus) return json({ error: 'invalid_grant' }, options.refreshStatus);
        const nextRefresh = options.rotateToken ? `rotated-refresh-${++tokenVersion}` : form.get('refresh_token');
        return json({ access_token: `access-${tokenVersion}`, refresh_token: nextRefresh, expires_in: 3600 });
      }
    }
    if (url.origin === 'https://graph.microsoft.com' && url.pathname === '/v1.0/me/drive/special/approot') {
      if (options.appRootStatus) return json({}, options.appRootStatus);
      return json({ id: 'approot-id', name: 'Apps' });
    }
    if (url.origin === 'https://graph.microsoft.com' && url.pathname.includes('/approot:/')) {
      if (req.method === 'GET') {
        if (!remote) return json({ error: { code: 'itemNotFound' } }, 404);
        return json({
          id: 'item-1',
          eTag: options.noEtag ? '' : etag,
          size: Buffer.byteLength(JSON.stringify(remote)),
          '@microsoft.graph.downloadUrl': options.downloadUrl || 'https://my.microsoftpersonalcontent.com/dl/1'
        });
      }
      if (req.method === 'PUT') {
        if (options.putStatus) return json({}, options.putStatus);
        if (options.race) return json({}, 412);
        if (remote) {
          if (req.headers['If-Match'] !== etag) return json({}, 412);
        } else {
          if (req.headers['If-None-Match'] !== '*') return json({}, 409);
        }
        remote = JSON.parse(req.body);
        etag = `"{abc-${calls.length}}"`;
        return json({ id: 'item-1', eTag: etag }, remote ? 200 : 201, { etag });
      }
    }
    if (url.hostname.endsWith('.microsoftpersonalcontent.com') || url.hostname.endsWith('.sharepoint.com') || url.hostname.endsWith('.1drv.com')) {
      assert.equal(req.headers.Authorization, undefined, 'pre-authenticated downloadUrl must not receive bearer token');
      return { status: 200, headers: {}, body: options.downloadBody ?? JSON.stringify(remote) };
    }
    throw new Error(`Unexpected request: ${req.method} ${req.url}`);
  }
  return {
    calls,
    remote: () => remote,
    setRemote(value) { remote = createBackupEnvelope(value); etag = '"{changed}"'; },
    request,
    transport(overrides = {}) {
      return createOneDriveTransport({ config: { ...config, ...overrides }, request, checksumFor, isLearningData, onTokenRotated: overrides.onTokenRotated });
    }
  };
}

function device(server, options = {}) {
  let prefs = { provider: 'onedrive', oneDriveClientId: CLIENT_ID, oneDriveTenant: 'consumers', oneDrivePrefix: 'english-anki/', syncAuto: true, connectionId: 'od-1', lastSyncChecksum: '', ...options.prefs };
  let local = options.local === null ? null : (options.local || data('local'));
  let secret = options.secret === undefined ? config.password : options.secret;
  let backups = 0;
  const controller = createSyncController({
    loadPreferences: async () => prefs,
    savePreferences: async patch => { prefs = { ...prefs, ...patch }; },
    credentials: {
      get: async () => secret,
      set: async value => { if (options.secretFailure) throw new Error('secret-failed'); secret = value; }
    },
    readLocal: async () => local,
    backupLocal: async () => { backups++; return !options.backupFailure; },
    writeLocal: async (value, expected) => { assert.equal(local ? checksumFor(local) : '', expected); local = value; },
    clearSession: async () => {},
    checksumFor,
    isLearningData,
    request: server.request,
    credentialStorage: 'encrypted'
  });
  return {
    controller,
    prefs: () => prefs,
    secret: () => secret,
    local: () => local,
    backups: () => backups,
    setLocal: value => { local = value; }
  };
}

test('OneDrive 配置校验 UUID、租户与前缀安全边界', () => {
  assert.equal(normalizeOneDriveConfig({ ...config, prefix: '我的进度' }).prefix, '我的进度/');
  assert.equal(normalizeOneDriveConfig({ ...config, tenant: '' }).tenant, 'consumers');
  assert.equal(normalizeOneDriveConfig({ ...config, tenant: CLIENT_ID }).tenant, CLIENT_ID);
  for (const patch of [
    { clientId: '' },
    { clientId: 'not-a-uuid' },
    { tenant: 'evil.example' },
    { prefix: '../escape' },
    { prefix: '/root' },
    { prefix: 'a//b' },
    { prefix: 'a\\b' },
    { prefix: 'a:b' },
    { password: '' }
  ]) {
    assert.throws(() => normalizeOneDriveConfig({ ...config, ...patch }), /invalid-config/);
  }
});

test('OneDrive 设备码流程校验官方地址并正确映射状态', async () => {
  const server = cloud();
  const started = await startOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', request: server.request });
  assert.equal(started.userCode, 'ABCD-EFGH');
  assert.equal(started.verificationUri, 'https://microsoft.com/devicelogin');
  const form = new URLSearchParams(server.calls[0].body);
  assert.equal(form.get('scope'), 'Files.ReadWrite.AppFolder offline_access');

  const bad = cloud({ verificationUri: 'https://evil.example/phish' });
  await assert.rejects(() => startOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', request: bad.request }), /onedrive-invalid-response/);

  assert.equal((await pollOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', deviceCode: 'dev-code', request: cloud({ pollError: 'authorization_pending' }).request })).status, 'pending');
  assert.equal((await pollOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', deviceCode: 'dev-code', request: cloud({ pollError: 'slow_down' }).request })).status, 'slow_down');
  await assert.rejects(() => pollOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', deviceCode: 'dev-code', request: cloud({ pollError: 'authorization_declined' }).request }), /onedrive-auth-declined/);
  await assert.rejects(() => pollOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', deviceCode: 'dev-code', request: cloud({ pollError: 'expired_token' }).request }), /onedrive-auth-expired/);
  const ok = await pollOneDriveDeviceAuth({ clientId: CLIENT_ID, tenant: 'consumers', deviceCode: 'dev-code', request: server.request });
  assert.equal(ok.status, 'authorized');
  assert.equal(ok.refreshToken, 'refresh-tok-from-auth');
});

test('OneDrive 只读连接测试不写入学习数据，拒绝 401/403', async () => {
  const server = cloud();
  assert.equal((await server.transport().test()).ok, true);
  assert.equal(server.calls.some(call => call.method === 'PUT'), false);
  await assert.rejects(() => cloud({ appRootStatus: 401 }).transport().test(), /onedrive-auth-required/);
  await assert.rejects(() => cloud({ appRootStatus: 403 }).transport().test(), /onedrive-permission/);
  await assert.rejects(() => cloud({ refreshStatus: 400 }).transport().test(), /onedrive-auth-required/);
});

test('OneDrive 拒绝非官方 downloadUrl，且下载不附带 Bearer Token', async () => {
  const bad = cloud({ remote: data('x'), downloadUrl: 'https://evil.example/file.json' });
  await assert.rejects(() => bad.transport().read(), /onedrive-invalid-response/);
  assert.equal(bad.calls.some(call => call.url.includes('evil.example')), false);

  const ok = cloud({ remote: data('中文数据'), downloadUrl: 'https://contoso.sharepoint.com/dl/file.json' });
  const item = await ok.transport().read();
  assert.equal(item.data.settings.marker, '中文数据');
  const dlCall = ok.calls.find(call => call.url.includes('sharepoint.com'));
  assert.equal(dlCall.headers.Authorization, undefined);
});

test('OneDrive 首次上传用 If-None-Match 与 conflictBehavior=fail，替换用强 ETag If-Match', async () => {
  const server = cloud();
  const d = device(server, { local: data('中文 原始进度') });
  const s1 = await d.controller.status();
  assert.equal(s1.state, 'local-only');
  const pushed = await d.controller.push({ expected: s1.expected });
  assert.equal(pushed.ok, true);
  const put1 = server.calls.find(call => call.method === 'PUT');
  assert.equal(put1.headers['If-None-Match'], '*');
  assert.match(put1.url, /conflictBehavior=fail/);
  assert.equal(d.prefs().lastSyncChecksum, checksumFor(d.local()));

  d.setLocal(data('更新后'));
  const s2 = await d.controller.status();
  assert.equal(s2.state, 'local-newer');
  assert.equal((await d.controller.push({ expected: s2.expected })).ok, true);
  const put2 = server.calls.filter(call => call.method === 'PUT')[1];
  assert.ok(put2.headers['If-Match']);
});

test('OneDrive 缺失 ETag 拒绝覆盖，412/409 报冲突不更新基准', async () => {
  const noEtag = cloud({ remote: data('remote'), noEtag: true });
  const d1 = device(noEtag);
  const s1 = await d1.controller.status();
  assert.equal((await d1.controller.push({ expected: s1.expected })).error, 'etag-required');

  const raced = cloud({ remote: data('remote'), race: true });
  const d2 = device(raced);
  const s2 = await d2.controller.status();
  const result = await d2.controller.push({ expected: s2.expected });
  assert.equal(result.ok, false);
  assert.equal(result.state, 'conflict');
  assert.equal(d2.prefs().lastSyncChecksum, '');
  assert.equal(d2.prefs().lastSyncedAt, undefined);
});

test('OneDrive 拉取先备份本机，校验篡改或备份失败时保留本机', async () => {
  const bad = cloud({ remote: data('remote'), downloadBody: JSON.stringify({ ...createBackupEnvelope(data('remote')), checksum: '0'.repeat(64) }) });
  const dBad = device(bad);
  assert.equal((await dBad.controller.status()).state, 'error');
  assert.equal(dBad.local().settings.marker, 'local');

  const server = cloud({ remote: data('remote') });
  const dFail = device(server, { backupFailure: true });
  const sf = await dFail.controller.status();
  assert.equal((await dFail.controller.pull({ expected: sf.expected })).error, 'backup-failed');
  assert.equal(dFail.local().settings.marker, 'local');

  const dOk = device(server);
  const so = await dOk.controller.status();
  const pulled = await dOk.controller.pull({ expected: so.expected });
  assert.equal(pulled.ok, true);
  assert.equal(dOk.local().settings.marker, 'remote');
  assert.equal(dOk.backups(), 1);
});

test('OneDrive 刷新令牌轮换时自动写回加密凭据存储，公开偏好不包含令牌', async () => {
  const server = cloud({ rotateToken: true });
  const d = device(server);
  const status = await d.controller.status();
  assert.equal(status.state, 'local-only');
  assert.equal(d.secret(), 'rotated-refresh-2');
  const prefs = await d.controller.preferences();
  assert.equal(prefs.provider, 'onedrive');
  assert.equal(prefs.oneDriveClientId, CLIENT_ID);
  assert.equal(prefs.hasPassword, true);
  assert.doesNotMatch(JSON.stringify(prefs), /rotated-refresh|initial-refresh-token/);
});

test('OneDrive 双端各自修改时停止自动覆盖，保存连接不联网', async () => {
  const server = cloud({ remote: data('remote') });
  const d = device(server);
  const auto = await d.controller.autoSync();
  assert.equal(auto.action, 'conflict');
  assert.equal(server.calls.some(call => call.method === 'PUT'), false);

  const count = server.calls.length;
  const saved = await d.controller.configure({ provider: 'onedrive', clientId: CLIENT_ID, tenant: 'common', prefix: 'sync/', password: 'new-refresh-token' });
  assert.equal(saved.state, 'not-tested');
  assert.equal(server.calls.length, count);
  assert.equal(d.prefs().syncAuto, false);
  assert.equal(d.prefs().oneDriveTenant, 'common');
  assert.equal(d.secret(), 'new-refresh-token');
});
