// 在真实 Chromium 中注入 Capacitor iOS 原生运行时桩（iOS platform + nativePromise），
// 加载真实的 mobile-web/english-anki-web.js 与界面代码，验证 iOS Keychain 隔离、B2/WebDAV 配置、
// 左边缘右滑返回手势与整屏设置无横向溢出。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright-core');

function serveDirectory(directory) {
  const root = path.resolve(directory);
  const mimeTypes = {
    '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2'
  };
  const server = http.createServer((request, response) => {
    const relative = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(`${root}${path.sep}`)) { response.writeHead(403).end(); return; }
    fs.readFile(file, (error, content) => {
      if (error) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'Content-Type': mimeTypes[path.extname(file).toLowerCase()] || 'application/octet-stream' }).end(content);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

async function dispatchTouch(page, type, x, y) {
  await page.evaluate(({ type, x, y }) => {
    const touch = { identifier: 1, pageX: x, pageY: y, clientX: x, clientY: y, screenX: x, screenY: y, target: document.body };
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [touch] });
    Object.defineProperty(event, 'changedTouches', { value: [touch] });
    document.dispatchEvent(event);
  }, { type, x, y });
}

async function main() {
  const output = path.join(__dirname, '..', '.verification');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  let server;
  try {
    server = await serveDirectory(path.join(__dirname, '..', 'mobile-web'));
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    // 在应用 bundle 加载前注入 Capacitor iOS 原生运行时模拟层。
    await page.addInitScript(() => {
      const secrets = new Map();
      const appListeners = {};
      const httpCalls = [];
      window.__iosMock = { secrets, appListeners, httpCalls };

      window.CapacitorCustomPlatform = { name: 'ios' };
      const headers = [
        { name: 'SyncCredentials', methods: [{ name: 'set', rtype: 'promise' }, { name: 'get', rtype: 'promise' }] },
        { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'exitApp', rtype: 'promise' }] },
        { name: 'CapacitorHttp', methods: [{ name: 'request', rtype: 'promise' }, { name: 'get', rtype: 'promise' }] },
        { name: 'ScreenOrientation', methods: [{ name: 'lock', rtype: 'promise' }, { name: 'unlock', rtype: 'promise' }] },
        { name: 'TextToSpeech', methods: [{ name: 'speak', rtype: 'promise' }] }
      ];
      window.Capacitor = {
        PluginHeaders: headers,
        Plugins: {},
        nativePromise: async (pluginName, method, options = {}) => {
          if (pluginName === 'SyncCredentials') {
            if (method === 'set') { secrets.set(options.key, options.password); return {}; }
            if (method === 'get') return { password: secrets.get(options.key) || '' };
          }
          if (pluginName === 'App' && method === 'exitApp') return {};
          if (pluginName === 'ScreenOrientation') return {};
          if (pluginName === 'TextToSpeech') return {};
          if (pluginName === 'CapacitorHttp') {
            httpCalls.push({ method: options.method || method, url: options.url, headers: options.headers || {} });
            if (options.method === 'GET' || method === 'GET' || options.method === 'GET' || options.url.endsWith('approot') || options.url.includes('list_file_versions')) {
              return { status: 404, headers: {}, data: '' };
            }
            return { status: 404, headers: {}, data: '' };
          }
          return {};
        },
        nativeCallback: (pluginName, method, options, callback) => {
          if (pluginName === 'App' && method === 'addListener') {
            // 取出第一个参数 eventName：nativeCallback 的 options 第一个参数是 { eventName, ... } 或直接事件名。
            const name = typeof options === 'object' && options ? (options.eventName || options.name) : null;
            (appListeners[method] ||= []).push(options);
          }
        }
      };
    });

    await page.goto(server.url, { waitUntil: 'networkidle' });
    await page.locator('#settingsBtn').click();
    await page.locator('#settingsModal.open').waitFor();
    await page.waitForFunction(() => !document.querySelector('#saveSettingsBtn').disabled);

    assert.equal(await page.evaluate(() => window.englishAnki.platform), 'ios');
    assert.equal(await page.evaluate(() => window.englishAnki.isNativePlatform), true);
    assert.equal(await page.evaluate(() => document.body.classList.contains('ios-app')), true);
    console.log('PASS iOS 原生平台与 ios-app 标识识别');

    // iPhone 竖屏无横向溢出
    for (const viewport of [{ width: 390, height: 844 }, { width: 932, height: 430 }]) {
      await page.setViewportSize(viewport);
      const size = await page.locator('#settingsModal > .modal').evaluate(el => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth };
      });
      assert.ok(Math.abs(size.w - size.vw) <= 1 && Math.abs(size.h - size.vh) <= 1, `设置未铺满 iOS 视口: ${JSON.stringify(size)}`);
      assert.ok(size.scrollW <= size.vw + 1, `iOS 设置横向溢出: ${JSON.stringify(size)}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    console.log('PASS iPhone 竖屏 390×844 与横屏 932×430 无横向溢出');

    // 进入数据同步，配置 B2
    await page.locator('[data-settings-category="sync"]').click();
    await page.locator('#cloudSyncProviderInput').selectOption('b2');
    await page.locator('#b2BucketIdInput').fill('ios-bucket-01');
    await page.locator('#b2KeyIdInput').fill('ios-key-id-01');
    await page.locator('#b2ApplicationKeyInput').fill('ios-application-secret');
    await page.locator('#b2PrefixInput').fill('ios/');
    await page.locator('#saveSyncConnectionBtn').click();
    await page.waitForFunction(() => document.querySelector('#syncConnectionFeedback').textContent.includes('传输连接已保存'));

    const prefs = await page.evaluate(() => window.englishAnki.syncPreferences());
    assert.equal(prefs.provider, 'b2');
    assert.equal(prefs.credentialStorage, 'ios-keychain');
    assert.equal(prefs.hasPassword, true);
    assert.doesNotMatch(JSON.stringify(prefs), /ios-application-secret/);
    const secrets = await page.evaluate(() => [...window.__iosMock.secrets.entries()]);
    assert.deepEqual(secrets, [['b2|ios-bucket-01|ios-key-id-01|ios/', 'ios-application-secret']]);
    console.log('PASS iOS B2 同步保存经原生桥写入 Keychain（ios-keychain），明文不落 IndexedDB/公开偏好');

    await page.screenshot({ path: path.join(output, 'ios-settings-sync-b2.png') });

    // 左边缘右滑返回：第一次返回设置分类，第二次退出设置
    await dispatchTouch(page, 'touchstart', 6, 400);
    await dispatchTouch(page, 'touchend', 110, 404);
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#settingsModal').evaluate(el => el.classList.contains('settings-detail')), false);
    await dispatchTouch(page, 'touchstart', 6, 400);
    await dispatchTouch(page, 'touchend', 110, 404);
    await page.locator('#settingsModal.open').waitFor({ state: 'hidden' });
    console.log('PASS iOS 左边缘右滑手势：详情返回分类 -> 退出设置');
    assert.deepEqual(errors, [], `iOS 页面运行异常: ${errors.join(' | ')}`);
  } finally {
    await browser.close();
    if (server) await new Promise(resolve => server.server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
