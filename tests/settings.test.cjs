const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'renderer/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
function functions(names, globals = {}) {
  const code = names.map(name => {
    const match = new RegExp(`(?:async )?function ${name}\\(`).exec(source);
    assert.ok(match, `缺少设置函数 ${name}`);
    const rest = source.slice(match.index);
    const end = rest.slice(1).search(/\n(?:async )?function /);
    return end < 0 ? rest : rest.slice(0, end + 1);
  }).join('\n');
  const context = vm.createContext({ console, Date, URL, setTimeout, clearTimeout, settingsOperationBusy: false, settingsLoading: false, settingsSyncBusy: false, ...globals });
  vm.runInContext(code, context);
  return context;
}
function controls() {
  const elements = new Map();
  const $ = selector => {
    if (!elements.has(selector)) elements.set(selector, { id: selector.startsWith('#') ? selector.slice(1) : undefined, value: '', checked: false, hidden: false, disabled: false, dataset: {}, classList: { toggle() {}, contains: () => true }, setAttribute() {}, focus() {} });
    return elements.get(selector);
  };
  return { $, elements };
}
test('设置整屏有五个独立分类，保留全部原控件 ID 且没有重复', () => {
  const settings = html.slice(html.indexOf('id="settingsModal"'), html.indexOf('id="newDeckModal"'));
  assert.equal((settings.match(/data-settings-panel=/g) || []).length, 5);
  for (const id of ['dailyNewMode','dailyReviewInput','restReminderMinutesInput','performanceModeInput','desiredRetentionInput','backupList','resetDataBtn','syncPullBtn','updateSourceInput','saveSettingsBtn','cloudSyncProviderInput','cloudSyncEndpointInput','cloudSyncUsernameInput','cloudSyncPasswordInput','saveSyncConnectionBtn','testSyncConnectionBtn','settingsBackBtn']) assert.ok(settings.includes(`id="${id}"`), id);
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  assert.match(settings, /type="password"/);
  assert.match(settings, /<option[^>]*value="b2"/);
  assert.match(settings, /<option[^>]*value="onedrive"/);
  for (const id of ['oneDriveConnectionFields','oneDriveClientIdInput','oneDriveTenantInput','oneDrivePrefixInput','oneDriveAuthBtn','oneDriveAuthCancelBtn','oneDriveAuthPanel','oneDriveAuthCode']) assert.ok(settings.includes(`id="${id}"`), id);
  assert.match(settings, /Files\.ReadWrite\.AppFolder/);
  for (const id of ['b2ConnectionFields','b2BucketIdInput','b2KeyIdInput','b2ApplicationKeyInput','b2PrefixInput','b2RemoteVersionInput']) assert.ok(settings.includes(`id="${id}"`), id);
  assert.match(settings, /listFiles.*readFiles.*writeFiles/s);
  assert.match(settings, /不自动清理/);
});
test('移动端允许 B2，Application Key 独立提交且不泄漏隐藏 WebDAV 密码', () => {
  const x = controls();
  x.$('#cloudSyncProviderInput').value = 'b2';
  x.$('#cloudSyncEndpointInput').value = 'https://dav.example/';
  x.$('#cloudSyncUsernameInput').value = 'webdav-user';
  x.$('#cloudSyncPasswordInput').value = 'hidden-webdav-secret';
  x.$('#b2BucketIdInput').value = ' bucket-id ';
  x.$('#b2KeyIdInput').value = ' key-id ';
  x.$('#b2ApplicationKeyInput').value = ' b2-secret ';
  x.$('#b2PrefixInput').value = ' english-anki/ ';
  const api = functions(['readSyncConnection'], { ...x, isMobileSettings: () => true });
  assert.deepEqual(JSON.parse(JSON.stringify(api.readSyncConnection())), {
    provider: 'b2', bucketId: 'bucket-id', keyId: 'key-id', prefix: 'english-anki/', password: ' b2-secret '
  });
  x.$('#b2ApplicationKeyInput').value = '';
  x.$('#b2PrefixInput').value = '';
  assert.deepEqual(JSON.parse(JSON.stringify(api.readSyncConnection())), { provider: 'b2', bucketId: 'bucket-id', keyId: 'key-id', prefix: '' });
});

test('移动端允许 OneDrive，不从表单读取或泄漏密码与令牌', () => {
  const x = controls();
  x.$('#cloudSyncProviderInput').value = 'onedrive';
  x.$('#cloudSyncPasswordInput').value = 'hidden-webdav-secret';
  x.$('#b2ApplicationKeyInput').value = 'hidden-b2-secret';
  x.$('#oneDriveClientIdInput').value = ' 11111111-2222-3333-4444-555555555555 ';
  x.$('#oneDriveTenantInput').value = 'consumers';
  x.$('#oneDrivePrefixInput').value = ' anki/ ';
  const api = functions(['readSyncConnection'], { ...x, isMobileSettings: () => true });
  assert.deepEqual(JSON.parse(JSON.stringify(api.readSyncConnection())), {
    provider: 'onedrive', clientId: '11111111-2222-3333-4444-555555555555', tenant: 'consumers', prefix: 'anki/'
  });
  x.$('#oneDriveClientIdInput').value = '';
  assert.throws(() => api.readSyncConnection(), /Client ID/);
});

test('连接签名和未保存检测覆盖 B2 非密钥字段及密钥输入状态', () => {
  const x = controls();
  const api = functions(['settingsValues','settingsDirty','syncConnectionSignature'], {
    ...x, $$: () => [x.$('#b2BucketIdInput'), x.$('#b2KeyIdInput'), x.$('#b2ApplicationKeyInput')],
    settingsBaseline: { b2BucketIdInput: 'bucket', b2KeyIdInput: 'key' }
  });
  x.$('#b2BucketIdInput').value = 'bucket';
  x.$('#b2KeyIdInput').value = 'key';
  x.$('#cloudSyncProviderInput').value = 'b2';
  assert.equal(api.settingsDirty(), false);
  const signature = api.syncConnectionSignature();
  x.$('#b2PrefixInput').value = 'prefix/';
  assert.notEqual(api.syncConnectionSignature(), signature);
  x.$('#b2ApplicationKeyInput').value = 'secret';
  assert.equal(api.settingsDirty(), true);
  assert.equal('b2ApplicationKeyInput' in api.settingsValues(), false);
  assert.equal('cloudSyncPasswordInput' in api.settingsValues(), false);
});

test('B2 多分支拉取显式传递所选版本与原 expected', async () => {
  const x = controls();
  const expected = { connection: 'b2|bucket-id', checksum: 'local-checksum' };
  const branches = [{ id: 'branch-a', checksum: 'a' }, { id: 'branch-b', checksum: 'b' }];
  let pullArgs;
  const api = functions(['runSettingsSync'], {
    ...x, settingsSyncBusy: false, settingsOperationBusy: false, settingsLoading: false,
    selectedB2RemoteVersionId: 'branch-b', selectedB2RemoteVersionsSignature: JSON.stringify(branches.map(item => [item.id, item.checksum])),
    flushStateBeforeSync: async () => {}, renderSyncStatus: async () => {}, resolveSettingsSyncConflict: () => {},
    window: { englishAnki: {
      syncStatus: async () => ({ provider: 'b2', configured: true, state: 'conflict', remoteConflict: true, remoteVersions: branches, expected }),
      backupData: async () => true,
      pullSyncData: async options => { pullArgs = options; return { ok: true, action: 'pulled', data: {} }; }
    } }, confirm: () => true, applyPulledSyncData() {}, toast() {}
  });
  await api.runSettingsSync('pull');
  assert.deepEqual(JSON.parse(JSON.stringify(pullArgs)), { expected, remoteVersion: 'branch-b' });
});

test('B2 多分支未选择或分支已变化时不备份也不拉取', async () => {
  const x = controls();
  const branches = [{ id: 'branch-a', checksum: 'a' }, { id: 'branch-b', checksum: 'b' }];
  let backups = 0, pulls = 0, conflicts = 0;
  const api = functions(['runSettingsSync'], {
    ...x, settingsSyncBusy: false, settingsOperationBusy: false, settingsLoading: false,
    selectedB2RemoteVersionId: '', selectedB2RemoteVersionsSignature: '',
    flushStateBeforeSync: async () => {}, renderSyncStatus: async status => { api.selectedB2RemoteVersionId = ''; api.selectedB2RemoteVersionsSignature = JSON.stringify(status.remoteVersions.map(item => [item.id, item.checksum])); },
    resolveSettingsSyncConflict: () => { conflicts++; },
    window: { englishAnki: {
      syncStatus: async () => ({ provider: 'b2', configured: true, state: 'conflict', remoteConflict: true, remoteVersions: branches, expected: {} }),
      backupData: async () => { backups++; return true; }, pullSyncData: async () => { pulls++; }
    } }, confirm: () => true, toast() {}
  });
  await api.runSettingsSync('pull');
  assert.equal(backups, 0); assert.equal(pulls, 0); assert.equal(conflicts, 1);
});

test('B2 版本选项以文本渲染，刷新后分支变化会清除选择', async () => {
  const x = controls();
  x.$('#b2RemoteVersionInput').replaceChildren = function (...options) { this.children = options; };
  const api = functions(['renderSyncStatus','syncMetaSummary','b2RemoteVersionsSignature','updateB2RemoteVersionSelector'], {
    ...x, selectedB2RemoteVersionId: '', selectedB2RemoteVersionsSignature: '',
    document: { createElement: () => ({ value: '', textContent: '' }) },
    window: { englishAnki: { platform: 'desktop' } }, isMobileSettings: () => false
  });
  const first = { provider: 'b2', configured: true, state: 'conflict', remoteConflict: true,
    remoteVersions: [{ id: '<img onerror=alert(1)>', checksum: 'sum-a', meta: { learned: 1, reviews: 2 } }, { id: 'branch-b', checksum: 'sum-b' }] };
  await api.renderSyncStatus(first);
  assert.equal(x.$('#b2RemoteVersionInput').children[0].textContent, '请选择一个云端版本');
  assert.equal(x.$('#b2RemoteVersionInput').children[1].textContent.includes('<img'), true);
  api.selectedB2RemoteVersionId = '<img onerror=alert(1)>';
  api.selectedB2RemoteVersionsSignature = JSON.stringify(first.remoteVersions.map(item => [item.id, item.checksum]));
  await api.renderSyncStatus({ ...first, remoteVersions: [{ id: 'branch-c', checksum: 'sum-c' }, first.remoteVersions[1]] });
  assert.equal(api.selectedB2RemoteVersionId, '');
  assert.equal(x.$('#b2RemoteVersionInput').value, '');
});

test('空密码不提交，非空密码保持原样，移动端不允许 folder', () => {
  const x = controls();
  x.$('#cloudSyncProviderInput').value = 'webdav';
  x.$('#cloudSyncEndpointInput').value = ' https://dav.example/anki/ ';
  x.$('#cloudSyncUsernameInput').value = ' user ';
  const api = functions(['isMobileSettings','readSyncConnection'], { ...x, window: { englishAnki: { platform: 'mobile' } }, document: { body: { classList: { contains: () => false } } } });
  assert.deepEqual(JSON.parse(JSON.stringify(api.readSyncConnection())), { provider: 'webdav', endpoint: 'https://dav.example/anki/', username: 'user' });
  x.$('#cloudSyncPasswordInput').value = ' secret ';
  assert.equal(api.readSyncConnection().password, ' secret ');
  x.$('#cloudSyncProviderInput').value = 'folder';
  assert.throws(() => api.readSyncConnection(), /移动端/);
});
test('同步前先持久化最新 state，不修改 updatedAt；失败时不调用同步', async () => {
  const calls = [];
  const state = { updatedAt: '2026-01-01', settings: {} };
  const x = controls();
  const expected = { connection: 'webdav|https://dav.example/|user', remoteExists: false, etag: '', checksum: '', localChecksum: 'abc' };
  const api = functions(['flushStateBeforeSync','runSettingsSync'], {
    ...x, state, saveTimer: 123, settingsSyncBusy: false,
    clearTimeout: timer => calls.push(['clear', timer]),
    window: { englishAnki: {
      saveData: async data => { calls.push(['save', data.updatedAt]); return true; },
      syncStatus: async () => ({ configured: true, state: 'local-newer', expected }),
      backupData: async () => true,
      pushSyncData: async options => { calls.push(['push', options]); return { ok: true }; },
      pullSyncData: async options => { calls.push(['pull', options]); return { ok: true, action: 'pulled', data: {} }; }
    } },
    renderSyncStatus: async () => {}, toast: () => {}, confirm: () => true,
    resolveSettingsSyncConflict: async () => {}, applyPulledSyncData: () => {}, expected
  });
  await api.runSettingsSync('push');
  assert.deepEqual(calls.slice(0, 2), [['clear',123],['save','2026-01-01']]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['push', { expected }]);
  calls.length = 0;
  await api.runSettingsSync('pull');
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['pull', { expected }]);
  assert.equal(state.updatedAt, '2026-01-01');
  calls.length = 0;
  api.window.englishAnki.saveData = async () => { throw Error('disk'); };
  await api.runSettingsSync('push');
  assert.equal(calls.some(c => c[0] === 'push'), false);
});
test('取消拉取不会替换数据；冲突只交给显式选择，不调用自动覆盖', async () => {
  const x = controls();
  let pulled = 0, resolved = 0, auto = 0;
  const api = functions(['runSettingsSync'], {
    ...x, settingsSyncBusy: false, flushStateBeforeSync: async () => {},
    window: { englishAnki: { syncStatus: async () => ({ state: 'conflict', configured: true }), pullSyncData: async () => { pulled++; }, autoSyncData: async () => { auto++; } } },
    confirm: () => false, toast: () => {}, renderSyncStatus: async () => {},
    resolveSettingsSyncConflict: async () => { resolved++; }, applyPulledSyncData: () => {}
  });
  await api.runSettingsSync('pull');
  assert.equal(pulled, 0);
  await api.runSettingsSync('auto');
  assert.equal(resolved, 1); assert.equal(auto, 0);
});
test('状态刷新不覆盖未保存的自动同步选项，并展示双端统计与最后同步时间', async () => {
  const x = controls();
  x.$('#syncAutoInput').checked = false;
  const api = functions(['renderSyncStatus','syncMetaSummary','isMobileSettings','b2RemoteVersionsSignature','updateB2RemoteVersionSelector'], { ...x, window: { englishAnki: { platform: 'desktop' } }, document: { body: { classList: { contains: () => false } } } });
  await api.renderSyncStatus({ provider: 'webdav', directory: 'https://dav.example', configured: true, state: 'error', error: '连接失败', auto: true, localMeta: { learned: 8, reviews: 12 }, remoteMeta: { learned: 3, reviews: 5 }, lastSyncedAt: '2026-01-01T12:00:00Z' });
  assert.equal(x.$('#syncAutoInput').checked, false);
  assert.match(x.$('#syncLocalMeta').textContent, /8.*12/);
  assert.match(x.$('#syncRemoteMeta').textContent, /3.*5/);
  assert.doesNotMatch(x.$('#syncLastSyncedAt').textContent, /尚未/);
  assert.match(x.$('#syncStateLabel').textContent, /连接失败/);
});
test('备份列表单层滚动、手机返回经过设置导航而不是绕过未保存检查', () => {
  const css = fs.readFileSync(path.join(root, 'renderer/settings.css'), 'utf8');
  assert.match(css, /#settingsModal \.backup-list\s*\{[^}]*max-height:\s*none[^}]*overflow:\s*visible/s);
  const mobile = fs.readFileSync(path.join(root, 'mobile/mobile-enhance.js'), 'utf8');
  assert.match(mobile, /handleSettingsBack/);
});

test('关闭设置前可取消放弃；放弃后清密码并恢复焦点', () => {
  const x = controls();
  const classes = new Set(['open']);
  x.$('#settingsModal').classList = { contains: value => classes.has(value), remove: value => classes.delete(value) };
  x.$('#cloudSyncPasswordInput').value = 'secret';
  let confirmations = 0, focus = 0;
  const api = functions(['closeModals'], {
    ...x, $$: () => [x.$('#settingsModal')], settingsBaseline: {}, settingsLoadToken: 1,
    settingsDirty: () => true, confirm: () => { confirmations++; return false; },
    lastModalFocus: { isConnected: true, focus: () => focus++ },
    document: { body: { classList: { remove() {} } } }, setBackgroundInert: () => {}, toast: () => {}
  });
  assert.equal(api.closeModals(), false);
  assert.equal(classes.has('open'), true);
  assert.equal(x.$('#cloudSyncPasswordInput').value, 'secret');
  api.confirm = () => { confirmations++; return true; };
  assert.equal(api.closeModals(), true);
  assert.equal(classes.has('open'), false);
  assert.equal(x.$('#cloudSyncPasswordInput').value, '');
  assert.equal(focus, 1); assert.equal(confirmations, 2);
});

test('手机返回先回分类，再进入统一的未保存检查；宽横屏直接请求关闭', () => {
  const x = controls();
  const classes = new Set(['open', 'settings-detail']);
  x.$('#settingsModal').classList = { contains: value => classes.has(value), remove: value => classes.delete(value) };
  let closed = 0;
  const api = functions(['handleSettingsBack'], { ...x, isMobileSettings: () => true, window: { matchMedia: () => ({ matches: false }) }, closeModals: () => closed++ });
  assert.equal(api.handleSettingsBack(), true); assert.equal(closed, 0);
  assert.equal(classes.has('settings-detail'), false);
  api.handleSettingsBack(); assert.equal(closed, 1);
  classes.add('settings-detail');
  api.window.matchMedia = () => ({ matches: true });
  api.handleSettingsBack(); assert.equal(closed, 2);
});

test('保存连接调用新 API，密码不回填，提交成功或失败均清空', async () => {
  const x = controls();
  x.$('#cloudSyncPasswordInput').value = 'secret';
  let config;
  const api = functions(['saveSyncConnection'], {
    ...x, readSyncConnection: () => ({ provider: 'webdav', password: x.$('#cloudSyncPasswordInput').value }),
    window: { englishAnki: { configureSync: async value => { config = value; return { configured: true }; } } },
    renderSyncStatus: async () => {}, syncConnectionSignature: () => 'saved', settingsConnectionBaseline: '', rememberSettingsFields: () => {}, updateSettingsDirty: () => {}
  });
  await api.saveSyncConnection();
  assert.equal(config.password, 'secret'); assert.equal(x.$('#cloudSyncPasswordInput').value, '');
  assert.match(x.$('#syncConnectionFeedback').textContent, /不代表数据已同步/);
  x.$('#cloudSyncPasswordInput').value = 'retry-secret';
  api.window.englishAnki.configureSync = async () => { throw Error('offline'); };
  await assert.rejects(api.saveSyncConnection(), /offline/);
  assert.equal(x.$('#cloudSyncPasswordInput').value, '');
});

test('连接回填仅使用 hasPassword，旧请求不会覆盖已重新打开的设置', async () => {
  const x = controls();
  const prefs = { provider: 'webdav', endpoint: 'https://dav.example', username: 'name', password: 'never-display', hasPassword: true, auto: false };
  const api = functions(['loadIntegrationSettings'], {
    ...x, settingsLoadToken: 2, settingsConnectionBaseline: '', isMobileSettings: () => true,
    window: { englishAnki: { syncStatus: async () => ({}), updateStatus: async () => ({}), syncPreferences: async () => prefs } },
    renderSyncStatus: async () => {}, renderUpdateStatus: () => {}, updateSyncProviderFields: () => {}, syncConnectionSignature: () => 'sig'
  });
  assert.equal(await api.loadIntegrationSettings(2), true);
  assert.equal(x.$('#cloudSyncProviderInput').value, 'webdav');
  assert.equal(x.$('#syncAutoInput').checked, false);
  assert.equal(x.$('#cloudSyncPasswordInput').value, '');
  assert.match(x.$('#cloudSyncPasswordInput').placeholder, /已保存/);
  x.$('#cloudSyncEndpointInput').value = 'unsaved';
  api.settingsLoadToken = 3;
  assert.equal(await api.loadIntegrationSettings(2), false);
  assert.equal(x.$('#cloudSyncEndpointInput').value, 'unsaved');
});

test('移动自动同步先刷盘并注册应用状态回调，设置有未保存输入时跳过覆盖', async () => {
  const calls = [];
  let lifecycle;
  const x = controls();
  let modalOpen = false;
  x.$('#settingsModal').classList = { contains: () => modalOpen };
  const api = functions(['registerMobileSyncLifecycle'], {
    ...x, state: {}, saveTimer: 7, settingsLoading: false, settingsOperationBusy: false, settingsSyncBusy: false,
    settingsDirty: () => false, clearTimeout: timer => calls.push(['clear', timer]),
    window: { englishAnki: {
      registerSyncLifecycle: value => { lifecycle = value; },
      saveData: async () => { calls.push(['save']); return true; }
    } }, applyPulledSyncData() {}
  });
  api.registerMobileSyncLifecycle();
  assert.equal(typeof lifecycle.flush, 'function');
  assert.equal(typeof lifecycle.apply, 'function');
  assert.equal(await lifecycle.flush(), true);
  assert.deepEqual(calls, [['clear', 7], ['save']]);
  modalOpen = true;
  api.settingsDirty = () => true;
  assert.equal(await lifecycle.flush(), false);
  assert.equal(calls.length, 2);
});

test('拉取数据只应用学习状态，不回填任何未保存设置', () => {
  const x = controls();
  x.$('#dailyNewInput').value = '88';
  x.$('#cloudSyncUsernameInput').value = 'unsaved-user';
  const api = functions(['applyPulledSyncData'], {
    ...x, state: {}, selectedDeck: '', relatedVocabularyIndex: null,
    normalizeState: data => data, defaultDeckId: () => 'main', relatedWordCache: new Map(), keywordFamiliarityCache: new Map(),
    resetStudySessionState() {}, document: { body: { classList: { toggle() {} } } }, applyPerformanceMode() {}, applyZoom() {}, refreshDataViews() {}
  });
  api.applyPulledSyncData({ data: { settings: { dailyNew: 20 }, selectedDeck: 'remote' } });
  assert.equal(api.state.selectedDeck, 'remote');
  assert.equal(x.$('#dailyNewInput').value, '88');
  assert.equal(x.$('#cloudSyncUsernameInput').value, 'unsaved-user');
});

test('未保存检测支持复原输入，且不在快照中保存密码', () => {
  const x = controls();
  const input = { id: 'dailyNewInput', type: 'number', value: '20' };
  const password = { id: 'cloudSyncPasswordInput', type: 'password', value: '' };
  const remoteSelect = { id: 'b2RemoteVersionInput', value: '' };
  const api = functions(['settingsValues','settingsDirty'], { ...x, $$: () => [input,password,remoteSelect], settingsBaseline: { dailyNewInput: '20' } });
  assert.equal(api.settingsDirty(), false);
  input.value = '30'; assert.equal(api.settingsDirty(), true);
  input.value = '20'; assert.equal(api.settingsDirty(), false);
  remoteSelect.value = 'branch-a'; assert.equal(api.settingsDirty(), false);
  x.$('#cloudSyncPasswordInput').value = 'secret'; assert.equal(api.settingsDirty(), true);
  assert.equal('cloudSyncPasswordInput' in api.settingsValues(), false);
});

test('同步进度条存在且独立于弹窗，未启用自动同步时不阻塞启动与退出', async () => {
  assert.ok(html.includes('id="syncProgressOverlay"'));
  assert.ok(html.includes('id="syncProgressFill"'));
  assert.ok(html.includes('id="syncProgressSkipBtn"'));
  const overlayTag = html.match(/<div[^>]*id="syncProgressOverlay"[^>]*>/)[0];
  assert.doesNotMatch(overlayTag, /modal-backdrop/);
  assert.match(overlayTag, /\bhidden\b/);

  const x = controls();
  x.$('#syncProgressOverlay').hidden = true;
  let calledAuto = 0;
  let confirmCalls = 0;
  const api = functions(['runStartupSync', 'runCloseSyncFlow'], {
    ...x,
    syncProgressUI: { startupSkipped: false, closeInProgress: false, hideTimer: 0 },
    isMobileSettings: () => false,
    window: {
      englishAnki: {
        syncPreferences: async () => ({ configured: false, auto: false, provider: 'b2' }),
        autoSyncData: async () => { calledAuto++; return { ok: true }; },
        confirmClose: () => { confirmCalls++; }
      }
    }
  });
  await api.runStartupSync();
  assert.equal(calledAuto, 0);
  assert.equal(x.$('#syncProgressOverlay').hidden, true);
  await api.runCloseSyncFlow();
  assert.equal(calledAuto, 0);
  assert.equal(confirmCalls, 1);
});

test('HTTP 和带内嵌凭据的 WebDAV URL 被拒绝，不把密码误放进地址', () => {
  const x = controls();
  x.$('#cloudSyncProviderInput').value = 'webdav'; x.$('#cloudSyncUsernameInput').value = 'user';
  const api = functions(['readSyncConnection'], { ...x, isMobileSettings: () => false });
  for (const url of ['http://dav.example/', 'https://user:password@dav.example/']) {
    x.$('#cloudSyncEndpointInput').value = url;
    assert.throws(() => api.readSyncConnection(), /HTTPS/);
  }
});
