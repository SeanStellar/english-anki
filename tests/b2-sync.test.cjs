const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createBackupEnvelope, checksumFor, isLearningData } = require('../backup-utils');
const { createSyncController } = require('../sync-webdav');
const { normalizeB2Config, createB2Transport } = require('../sync-b2');

const data = marker => ({ version: 4, settings: { marker }, cards: {}, logs: [], customWords: [] });
const config = { provider: 'b2', bucketId: 'a123456789abcdef01234567', keyId: '001keyid', prefix: 'english-anki/', password: 'test-application-key' };
function cloud(options = {}) {
  const files = []; const calls = []; let serial = 0;
  const filename = `${config.prefix}english-anki-sync.json`;
  function add(value, parents = [], overrides = {}) {
    const payload = createBackupEnvelope(value);
    const body = JSON.stringify(payload);
    const record = { fileId: `4_version_${++serial}`, fileName: filename, action: 'upload', bucketId: config.bucketId, uploadTimestamp: Date.now(), contentLength: Buffer.byteLength(body), contentSha1: createHash('sha1').update(body).digest('hex'), fileInfo: { anki_parents: JSON.stringify(parents), anki_checksum: payload.checksum }, body, ...overrides };
    files.unshift(record); return record;
  }
  const response = value => ({ status: 200, headers: {}, body: JSON.stringify(value) });
  async function request(req) {
    calls.push(req);
    const url = new URL(req.url);
    if (url.pathname.endsWith('b2_authorize_account')) {
      if (options.authStatus) return { status: options.authStatus, headers: {}, body: 'sensitive message' };
      return response({ authorizationToken: 'account-token', apiInfo: { storageApi: { apiUrl: options.apiUrl || 'https://api001.backblazeb2.com', downloadUrl: 'https://f001.backblazeb2.com', allowed: { buckets: [{ id: options.bucketId || config.bucketId, name: 'test-bucket' }], capabilities: options.capabilities || ['listFiles', 'readFiles', 'writeFiles'], namePrefix: options.namePrefix || '' } } } });
    }
    if (url.pathname.endsWith('b2_list_file_versions')) {
      const params = JSON.parse(req.body);
      assert.equal(params.bucketId, config.bucketId); assert.equal(params.prefix, filename);
      const start = params.startFileId ? files.findIndex(file => file.fileId === params.startFileId) : 0;
      const size = options.pageSize || 1000;
      const page = files.slice(start, start + size).map(({ body, ...file }) => file);
      const next = files[start + size];
      return response({ files: page, nextFileName: next?.fileName || null, nextFileId: next?.fileId || null });
    }
    if (url.pathname.endsWith('b2_get_upload_url')) return response({ bucketId: config.bucketId, uploadUrl: options.uploadUrl || 'https://pod-001.backblaze.com/b2api/v4/b2_upload_file', authorizationToken: 'upload-token' });
    if (url.pathname.endsWith('b2_upload_file')) {
      assert.equal(req.method, 'POST'); assert.equal(req.headers.Authorization, 'upload-token');
      assert.equal(req.headers['X-Bz-Content-Sha1'], createHash('sha1').update(req.body).digest('hex'));
      assert.equal(Number(req.headers['Content-Length']), Buffer.byteLength(req.body));
      assert.equal(req.headers['Content-Type'], 'application/octet-stream');
      assert.equal(decodeURIComponent(req.headers['X-Bz-File-Name']), filename);
      const payload = JSON.parse(req.body);
      const uploaded = add(payload.data, JSON.parse(decodeURIComponent(req.headers['X-Bz-Info-anki_parents'])));
      uploaded.body = req.body;
      uploaded.contentLength = Buffer.byteLength(req.body);
      uploaded.contentSha1 = createHash('sha1').update(req.body).digest('hex');
      if (options.afterUpload) options.afterUpload({ files, add, uploaded });
      const { body, ...file } = uploaded; return response(file);
    }
    if (url.pathname.endsWith('b2_download_file_by_id')) {
      assert.equal(url.host, 'f001.backblazeb2.com'); assert.equal(req.headers.Authorization, 'account-token');
      const file = files.find(item => item.fileId === url.searchParams.get('fileId'));
      return file ? { status: 200, headers: { 'x-bz-file-id': file.fileId, 'x-bz-content-sha1': file.contentSha1 }, body: file.body } : { status: 404, headers: {}, body: '' };
    }
    throw Error(`Unexpected request ${url.pathname}`);
  }
  return { files, calls, add, request, transport: () => createB2Transport({ config, request, checksumFor, isLearningData }) };
}
function device(server, options = {}) {
  let prefs = { ...config, password: undefined, syncAuto: true, connectionId: 'b2-device', lastSyncChecksum: '', ...options.prefs };
  let local = options.local || data('local'); let backups = 0; let secret = config.password;
  const controller = createSyncController({
    loadPreferences: async () => prefs, savePreferences: async patch => { prefs = { ...prefs, ...patch }; },
    credentials: { get: async () => secret, set: async value => { secret = value; } },
    readLocal: async () => local, backupLocal: async () => { backups++; return !options.backupFailure; },
    writeLocal: async (value, expected) => { assert.equal(checksumFor(local), expected); local = value; },
    clearSession: async () => {}, checksumFor, isLearningData, request: server.request
  });
  return { controller, prefs: () => prefs, local: () => local, backups: () => backups, setLocal: value => { local = value; } };
}

test('B2 配置限定桶、应用密钥与目录，不接受 URL 或路径穿越', () => {
  assert.equal(normalizeB2Config({ ...config, prefix: '我的进度' }).prefix, '我的进度/');
  for (const patch of [{ bucketId: '' }, { bucketId: 'https://other.example' }, { keyId: 'a:b' }, { prefix: '../data' }, { prefix: '/root' }, { prefix: 'a\\b' }, { prefix: 'a//b' }, { password: '' }]) assert.throws(() => normalizeB2Config({ ...config, ...patch }), /invalid-config/);
});
test('B2 v4 授权和连接测试不上传数据，核对桶、前缀、读写能力', async () => {
  const server = cloud(); const transport = server.transport(); assert.equal((await transport.test()).ok, true);
  assert.match(server.calls[0].url, /\/b2api\/v4\/b2_authorize_account$/);
  assert.equal(Buffer.from(server.calls[0].headers.Authorization.slice(6), 'base64').toString(), `${config.keyId}:${config.password}`);
  assert.equal(server.files.length, 0); assert.equal(server.calls.some(call => call.url.endsWith('b2_upload_file')), false);
  for (const options of [{ capabilities: ['listFiles', 'readFiles'] }, { bucketId: 'another' }, { namePrefix: 'other/' }]) await assert.rejects(cloud(options).transport().test(), /b2-permission/);
  await assert.rejects(cloud({ authStatus: 401 }).transport().test(), /http-401/);
});
test('B2 拒绝向非官方域名或 HTTP 地址发送令牌', async () => {
  for (const apiUrl of ['https://backblazeb2.com.evil.example', 'http://api001.backblazeb2.com', 'https://u:p@api001.backblazeb2.com', 'https://api001.backblazeb2.com:444']) {
    const server = cloud({ apiUrl }); await assert.rejects(server.transport().test(), /invalid-b2-response/); assert.equal(server.calls.length, 1);
  }
  await assert.rejects(cloud({ uploadUrl: 'https://evil.example/upload' }).transport().test(), /invalid-b2-response/);
});
test('B2 首次上传和精确版本下载往返保持中文原始数据，成功后才更新基准', async () => {
  const server = cloud(); const d = device(server, { local: data('中文 原始数据') });
  const status = await d.controller.status(); assert.equal(status.state, 'local-only');
  const result = await d.controller.push({ expected: status.expected }); assert.equal(result.ok, true);
  assert.equal(server.files.length, 1); assert.equal(d.prefs().lastSyncChecksum, checksumFor(d.local())); assert.ok(d.prefs().lastSyncedAt);
  d.setLocal(data('changed')); const current = await d.controller.status();
  const pulled = await d.controller.pull({ expected: current.expected }); assert.equal(pulled.ok, true); assert.equal(d.local().settings.marker, '中文 原始数据'); assert.equal(d.backups(), 1);
});
test('B2 完整分页保留版本血缘，不按时间戳盲选最后上传', async () => {
  const server = cloud({ pageSize: 1 }); const root = server.add(data('root'));
  const next = server.add(data('next'), [root.fileId], { uploadTimestamp: 1 });
  const remote = await server.transport().read(); assert.equal(remote.data.settings.marker, 'next'); assert.equal(remote.versions[0].id, next.fileId);
  assert.ok(server.calls.filter(call => call.url.endsWith('b2_list_file_versions')).length >= 2);
});
test('B2 并发分支停止自动同步；选择指定云端版本后备份并统一分支', async () => {
  const server = cloud(); const root = server.add(data('root'));
  const first = server.add(data('first'), [root.fileId]); server.add(data('second'), [root.fileId]);
  const d = device(server, { prefs: { lastSyncChecksum: checksumFor(data('root')) } });
  const status = await d.controller.status(); assert.equal(status.state, 'conflict'); assert.equal(status.remoteVersions.length, 2);
  assert.equal((await d.controller.autoSync()).action, 'conflict'); assert.equal(server.files.length, 3);
  assert.equal((await d.controller.pull({ expected: status.expected })).error, 'b2-version-required');
  const result = await d.controller.pull({ expected: status.expected, remoteVersion: first.fileId });
  assert.equal(result.ok, true); assert.equal(d.local().settings.marker, 'first'); assert.equal(d.backups(), 1);
  assert.equal(server.files.length, 4); assert.equal((await server.transport().read()).conflict, false);
  assert.equal(JSON.parse(server.files[0].fileInfo.anki_parents).length, 2);
});
test('B2 上传前远端变化拒绝写入，本机变化与备份失败不替换数据', async () => {
  const server = cloud(); const d = device(server); const old = await d.controller.status(); server.add(data('other'));
  assert.equal((await d.controller.push({ expected: old.expected })).state, 'conflict'); assert.equal(server.files.length, 1); assert.equal(d.prefs().lastSyncedAt, undefined);
  const current = await d.controller.status(); d.setLocal(data('new-local'));
  assert.equal((await d.controller.pull({ expected: current.expected })).state, 'conflict'); assert.equal(d.backups(), 0);
  const failed = device(server, { backupFailure: true }); const status = await failed.controller.status();
  assert.equal((await failed.controller.pull({ expected: status.expected })).error, 'backup-failed'); assert.equal(failed.local().settings.marker, 'local');
});
test('B2 在上传窗口内发生并发时保留两份版本，不提交成功时间', async () => {
  let root;
  const server = cloud({ afterUpload: ({ add }) => add(data('raced'), [root.fileId]) }); root = server.add(data('root'));
  const d = device(server); const status = await d.controller.status();
  const result = await d.controller.push({ expected: status.expected }); assert.equal(result.state, 'conflict'); assert.equal(result.ok, false);
  assert.equal(server.files.length, 3); assert.equal(d.prefs().lastSyncChecksum, ''); assert.equal(d.prefs().lastSyncedAt, undefined);
});
test('B2 拒绝损坏备份、元数据与隐藏标记，不将异常视为空云端', async () => {
  for (const overrides of [{ fileInfo: {} }, { action: 'hide' }, { body: '{' }, { contentSha1: '0'.repeat(40) }]) {
    const server = cloud(); server.add(data('remote'), [], overrides);
    const d = device(server); const result = await d.controller.status(); assert.equal(result.state, 'error'); assert.equal(server.files.length, 1);
    assert.equal((await d.controller.autoSync()).ok, false); assert.equal(d.local().settings.marker, 'local');
  }
});
test('B2 自动同步复用授权并单调上报步骤进度，且取消后不写入', async () => {
  const server = cloud();
  const events = [];
  const d = device(server, { local: data('进度测试') });
  const result = await d.controller.autoSync(true, {
    context: 'exit',
    onProgress: payload => events.push(payload)
  });
  assert.equal(result.ok, true);
  assert.equal(result.action, 'pushed');
  const authCalls = server.calls.filter(call => call.url.includes('b2_authorize_account')).length;
  assert.equal(authCalls, 1, '同一次 autoSync 应只授权一次 B2');
  assert.ok(events.length >= 4, `进度事件过少: ${events.length}`);
  assert.equal(events[0].context, 'exit');
  assert.equal(events.at(-1).active, false);
  assert.equal(events.at(-1).percent, 100);
  for (let i = 1; i < events.length; i += 1) {
    assert.ok(events[i].percent >= events[i - 1].percent, `进度不应倒退: ${events[i - 1].percent} -> ${events[i].percent}`);
  }

  const cancelServer = cloud();
  const dc = device(cancelServer, { local: data('取消测试') });
  const pending = dc.controller.autoSync(true, {
    context: 'startup',
    onProgress: payload => { if (payload.phase === 'authorizing') dc.controller.cancelActive(); }
  });
  const cancelled = await pending;
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error, 'cancelled');
  assert.equal(cancelServer.files.length, 0);
});

test('B2 保存离线配置不联网，修改桶或密钥使旧观察失效，公开配置没有密钥', async () => {
  const server = cloud(); const d = device(server); const old = await d.controller.status(); const count = server.calls.length;
  const saved = await d.controller.configure({ ...config, prefix: 'new/', password: 'new-secret' }); assert.equal(saved.state, 'not-tested');
  assert.equal(server.calls.length, count); assert.equal(d.prefs().syncAuto, false);
  const prefs = await d.controller.preferences(); assert.equal(prefs.provider, 'b2'); assert.equal(prefs.bucketId, config.bucketId); assert.equal(prefs.hasPassword, true); assert.doesNotMatch(JSON.stringify(prefs), /new-secret|test-application-key/);
  assert.equal((await d.controller.push({ expected: old.expected })).error, 'observation-required');
});
