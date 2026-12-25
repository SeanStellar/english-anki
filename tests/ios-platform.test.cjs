const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const sync = require('../sync-webdav');
const backup = require('../backup-utils');

const ROOT = path.resolve(__dirname, '..');
const data = marker => ({ version: 4, settings: { marker }, cards: {}, logs: [], customWords: [] });

function mobileFixture({ platform = 'ios', failSecret = false, missingPlugin = false, secrets = new Map(), controller = sync.createSyncController } = {}) {
  const kv = new Map([['learning-data', data('ios-local')]]);
  const backups = new Map();
  const appListeners = {};
  const progressEvents = [];
  let syncAdapter = null;
  const plugins = {
    SyncCredentials: {
      get: async ({ key }) => ({ password: secrets.get(key) || '' }),
      set: async ({ key, password }) => {
        if (failSecret) throw Error('keychain-unavailable');
        secrets.set(key, password);
      }
    },
    App: {
      addListener: async (event, cb) => { (appListeners[event] ||= []).push(cb); return { remove() {} }; }
    }
  };
  const context = vm.createContext({
    __APP_VERSION__: '4.5.1',
    createFsrsApi: () => ({}),
    getKv: async key => structuredClone(kv.get(key)),
    setKv: async (key, value) => { kv.set(key, structuredClone(value)); },
    deleteKv: async key => { kv.delete(key); },
    putBackup: async record => { backups.set(record.name, structuredClone(record)); },
    getBackup: async name => structuredClone(backups.get(name)),
    listBackupRecords: async () => [...backups.values()],
    deleteBackup: async name => backups.delete(name),
    compareAndSetKv: async (key, expected, value) => {
      if (JSON.stringify(kv.get(key) ?? null) !== JSON.stringify(expected ?? null)) return false;
      kv.set(key, structuredClone(value));
      return true;
    },
    registerPlugin: name => {
      if (name === 'SyncCredentials' && missingPlugin) {
        return { get: async () => { throw new Error('UNIMPLEMENTED'); }, set: async () => { throw new Error('UNIMPLEMENTED'); } };
      }
      return plugins[name];
    },
    Capacitor: { isNativePlatform: () => true, getPlatform: () => platform },
    CapacitorHttp: { request: async () => ({ status: 404, headers: {}, data: '' }) },
    ...sync,
    createSyncController: options => { syncAdapter = options; return controller(options); },
    createFetchRequest: () => async () => ({ status: 404, headers: {}, body: '' }),
    window: { addEventListener() {}, dispatchEvent() {} },
    document: { addEventListener() {}, visibilityState: 'visible', body: { classList: { contains: () => false } }, querySelector: () => null },
    crypto: webcrypto, TextEncoder, TextDecoder, URL, Response, AbortController, btoa, fetch: async () => new Response('', { status: 404 }),
    setInterval: () => 0, setTimeout, clearTimeout, console,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } }
  });
  context.window.addEventListener = () => {};
  context.window.dispatchEvent = event => {
    if (event.type === 'english-anki:sync-progress') progressEvents.push(event.detail);
  };
  const source = fs.readFileSync(path.join(ROOT, 'mobile/bridge/entry.js'), 'utf8').replace(/^import[\s\S]*?;\r?\n/gm, '');
  vm.runInContext(source, context, { filename: 'mobile-entry.js' });
  return {
    api: context.window.englishAnki,
    kv,
    secrets,
    progressEvents,
    adapter: () => syncAdapter,
    emitApp: (event, payload) => (appListeners[event] || []).forEach(cb => cb(payload)),
    flush: () => new Promise(resolve => setTimeout(resolve, 10))
  };
}

test('iOS 原生同步凭据通过 SyncCredentials 桥接，标记为 ios-keychain 且不写入 IndexedDB', async () => {
  const secrets = new Map();
  const f = mobileFixture({ platform: 'ios', secrets });
  assert.equal(f.api.platform, 'ios');
  assert.equal(f.api.isNativePlatform, true);
  await f.api.configureSync({ provider: 'b2', bucketId: 'bucket-ios', keyId: 'key-ios', prefix: 'ios-sync', password: 'ios-secret-key' });
  const prefs = await f.api.syncPreferences();
  assert.equal(prefs.provider, 'b2');
  assert.equal(prefs.hasPassword, true);
  assert.equal(prefs.credentialStorage, 'ios-keychain');
  assert.equal(secrets.get('b2|bucket-ios|key-ios|ios-sync/'), 'ios-secret-key');
  assert.doesNotMatch(JSON.stringify([...f.kv]), /ios-secret-key/);
  assert.doesNotMatch(JSON.stringify(prefs), /ios-secret-key/);

  const clientId = '11111111-2222-3333-4444-555555555555';
  await f.api.configureSync({ provider: 'onedrive', clientId, tenant: 'consumers', prefix: 'od/', password: 'ios-od-refresh' });
  assert.equal(secrets.get(`onedrive|consumers|${clientId}|od/`), 'ios-od-refresh');
});

test('iOS Keychain 写入失败时显式报错且不保存同步配置', async () => {
  const f = mobileFixture({ platform: 'ios', failSecret: true });
  await assert.rejects(
    f.api.configureSync({ provider: 'webdav', endpoint: 'https://dav.example/', username: 'ios', password: 'secret' }),
    /credential-unavailable/
  );
  assert.equal(f.kv.has('sync-preferences'), false);
});

test('iOS 原生模式若 Keychain 插件不可用则拒绝降级保存密钥', async () => {
  const f = mobileFixture({ platform: 'ios', missingPlugin: true });
  await assert.rejects(
    f.api.configureSync({ provider: 'b2', bucketId: 'bucket-1', keyId: 'key-1', password: 'secret' }),
    /credential-unavailable/
  );
  assert.equal(f.kv.has('sync-preferences'), false);
});

test('iOS 切后台 pause 与 appStateChange(false) 会先刷盘并触发仅推送安全同步', async () => {
  const calls = [];
  const controllerSpy = options => {
    const inner = sync.createSyncController(options);
    return {
      ...inner,
      async autoSync(allowPull, opts) {
        calls.push(['autoSync', allowPull, opts?.context]);
        return { ok: true, action: 'pushed' };
      }
    };
  };
  const f = mobileFixture({ platform: 'ios', controller: controllerSpy });
  const flushed = [];
  f.api.registerSyncLifecycle({
    flush: async () => { flushed.push(Date.now()); return true; },
    apply: () => {}
  });
  f.emitApp('pause');
  await f.api.flushBeforeBackground();
  await f.flush();
  assert.ok(flushed.length >= 1, '切后台应先调用生命周期 flush 保存内存学习记录');
  assert.ok(calls.some(([name, allowPull, ctx]) => name === 'autoSync' && allowPull === false && ctx === 'background'));

  f.emitApp('appStateChange', { isActive: true });
  await f.flush();
  assert.ok(calls.some(([name, allowPull, ctx]) => name === 'autoSync' && allowPull === true && ctx === 'lifecycle'), '回到前台应触发拉取检查');
});

test('iOS 文件位置说明、Xcode 工程配置与插件注册完整一致', () => {
  const pbx = fs.readFileSync(path.join(ROOT, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
  const storyboard = fs.readFileSync(path.join(ROOT, 'ios/App/App/Base.lproj/Main.storyboard'), 'utf8');
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const plist = fs.readFileSync(path.join(ROOT, 'ios/App/App/Info.plist'), 'utf8');

  assert.match(pbx, new RegExp(`MARKETING_VERSION = ${pkgVersion};`));
  assert.equal(pbx.includes('MARKETING_VERSION = 4.4.0;'), false);
  for (const file of ['MainViewController.swift', 'SyncCredentialsPlugin.swift', 'HapticsPlugin.swift']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'ios/App/App', file)), `${file} 必须存在`);
    assert.ok(pbx.includes(`${file} in Sources`), `${file} 必须加入 Xcode Sources 构建阶段`);
  }
  assert.match(storyboard, /customClass="MainViewController" customModule="App"/);
  assert.match(plist, /<key>UIFileSharingEnabled<\/key>\s*<true\/>/);

  const vc = fs.readFileSync(path.join(ROOT, 'ios/App/App/MainViewController.swift'), 'utf8');
  assert.match(vc, /bridge\?\.registerPluginInstance\(SyncCredentialsPlugin\(\)\)/);
  assert.match(vc, /bridge\?\.registerPluginInstance\(HapticsPlugin\(\)\)/);
  const hapticsPlugin = fs.readFileSync(path.join(ROOT, 'ios/App/App/HapticsPlugin.swift'), 'utf8');
  assert.match(hapticsPlugin, /UISelectionFeedbackGenerator/);
  assert.match(hapticsPlugin, /UIImpactFeedbackGenerator/);
  assert.match(hapticsPlugin, /UINotificationFeedbackGenerator/);
  const sceneDelegate = fs.readFileSync(path.join(ROOT, 'ios/App/App/SceneDelegate.swift'), 'utf8');
  assert.match(sceneDelegate, /rootViewController = MainViewController\(\)/);
  assert.doesNotMatch(sceneDelegate, /rootViewController = CAPBridgeViewController\(\)/);
  const swiftPlugin = fs.readFileSync(path.join(ROOT, 'ios/App/App/SyncCredentialsPlugin.swift'), 'utf8');
  assert.match(swiftPlugin, /kSecClassGenericPassword/);
  assert.match(swiftPlugin, /kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
  assert.doesNotMatch(swiftPlugin, /kSecAttrSynchronizable\s*as String:\s*true/);

  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/ios.yml'), 'utf8');
  assert.match(workflow, /cap sync ios/);

  const mobileEnhance = fs.readFileSync(path.join(ROOT, 'mobile/mobile-enhance.js'), 'utf8');
  assert.match(mobileEnhance, /'landscape-primary'/);
  assert.match(mobileEnhance, /'portrait-primary'/);
  assert.match(mobileEnhance, /gesturestart/);
  assert.match(mobileEnhance, /visualViewport/);
  assert.match(mobileEnhance, /SystemBars\.setStyle/);
  assert.match(mobileEnhance, /addEventListener\('dblclick'/);

  const capConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'capacitor.config.json'), 'utf8'));
  assert.equal(capConfig.ios.zoomEnabled, false);
  assert.equal(capConfig.ios.scrollEnabled, false);
  assert.equal(capConfig.ios.allowsLinkPreview, false);
  assert.equal(capConfig.ios.preferredContentMode, 'mobile');

  const buildMobile = fs.readFileSync(path.join(ROOT, 'scripts/build-mobile.js'), 'utf8');
  assert.match(buildMobile, /minimum-scale=1\.0,\s*maximum-scale=1\.0,\s*user-scalable=no,\s*viewport-fit=cover/);

  assert.match(vc, /LockedZoomScrollViewDelegate/);
  assert.match(vc, /func viewForZooming\(in scrollView: UIScrollView\) -> UIView\?/);
  assert.match(vc, /sv\.bouncesZoom = false/);
  assert.match(vc, /sv\.maximumZoomScale = 1\.0/);
  assert.match(vc, /numberOfTapsRequired == 2/);
  assert.match(vc, /allowsBackForwardNavigationGestures = false/);

  const appDelegate = fs.readFileSync(path.join(ROOT, 'ios/App/App/AppDelegate.swift'), 'utf8');
  assert.match(appDelegate, /AVAudioSession\.sharedInstance\(\)\.setCategory\(\.playback/);
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.match(plist, /<key>UIStatusBarStyle<\/key>\s*<string>UIStatusBarStyleDarkContent<\/string>/);

  const mobileCss = fs.readFileSync(path.join(ROOT, 'mobile/mobile.css'), 'utf8');
  assert.match(mobileCss, /html,\s*body,\s*body\.mobile-app\s*\{[^}]*min-width:\s*0\s*!important/s);
  assert.match(mobileCss, /touch-action:\s*manipulation/);
  assert.match(mobileCss, /--vvh/);
  assert.match(mobileCss, /body\.mobile-app\.keyboard-open/);
  assert.match(mobileCss, /\.ios-tab-pill/);
  assert.match(mobileCss, /backdrop-filter:\s*blur\(24px\)\s*saturate\(180%\)/);
  assert.match(mobileCss, /\.ios-swipe-hint/);
  assert.match(mobileCss, /\.ios-sheet-grabber/);
  assert.match(mobileCss, /\.ios-seg-pill/);
  assert.match(mobileCss, /prefers-reduced-transparency:\s*reduce/);
  assert.match(mobileCss, /data-performance-profile="smooth"/);
  assert.match(mobileEnhance, /AnkiHaptics/);
  assert.match(mobileEnhance, /initLiquidTabBar/);
  assert.match(mobileEnhance, /initStudyCardSwipe/);
  assert.match(mobileEnhance, /initBottomSheets/);
  assert.match(mobileEnhance, /initSegmentedControls/);

  const indexHtml = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  for (const id of ['cloudSyncEndpointInput', 'cloudSyncUsernameInput', 'b2BucketIdInput', 'b2KeyIdInput', 'b2PrefixInput', 'oneDriveClientIdInput', 'oneDrivePrefixInput']) {
    const tag = indexHtml.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] || '';
    assert.match(tag, /autocapitalize="none"/, `${id} 应禁用自动大写`);
    assert.match(tag, /autocorrect="off"/, `${id} 应禁用自动纠错`);
  }
});
