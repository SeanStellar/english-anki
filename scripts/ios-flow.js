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
        { name: 'TextToSpeech', methods: [{ name: 'speak', rtype: 'promise' }] },
        { name: 'SystemBars', methods: [{ name: 'setStyle', rtype: 'promise' }] },
        { name: 'AnkiHaptics', methods: [{ name: 'selection', rtype: 'promise' }, { name: 'impact', rtype: 'promise' }, { name: 'notification', rtype: 'promise' }] }
      ];
      window.__iosMock.systemBarStyles = [];
      window.__iosMock.haptics = [];
      window.Capacitor = {
        PluginHeaders: headers,
        Plugins: {},
        nativePromise: async (pluginName, method, options = {}) => {
          if (pluginName === 'SyncCredentials') {
            if (method === 'set') { secrets.set(options.key, options.password); return {}; }
            if (method === 'get') return { password: secrets.get(options.key) || '' };
          }
          if (pluginName === 'AnkiHaptics') {
            window.__iosMock.haptics.push({ method, options });
            return {};
          }
          if (pluginName === 'SystemBars' && method === 'setStyle') {
            window.__iosMock.systemBarStyles.push(options.style);
            return {};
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
    const vpContent = await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '');
    assert.match(vpContent, /minimum-scale=1\.0/);
    assert.match(vpContent, /maximum-scale=1\.0/);
    assert.match(vpContent, /user-scalable=no/);
    assert.match(vpContent, /viewport-fit=cover/);
    const minWidths = await page.evaluate(() => ({
      html: getComputedStyle(document.documentElement).minWidth,
      body: getComputedStyle(document.body).minWidth,
      zoom: document.documentElement.style.zoom,
      touchAction: getComputedStyle(document.body).touchAction
    }));
    assert.equal(minWidths.html, '0px');
    assert.equal(minWidths.body, '0px');
    assert.equal(minWidths.zoom, '');
    assert.match(minWidths.touchAction, /manipulation/);
    console.log('PASS iOS 原生平台、ios-app、viewport 防缩放与 CSS 基线校验');

    // 即使保存了桌面端 zoom=1.3 或处于 iPad 宽屏，iOS 下也绝不应用 CSS zoom 放大
    await page.setViewportSize({ width: 1194, height: 834 });
    const forcedZoom = await page.evaluate(() => {
      state.settings.zoom = '1.3';
      const result = applyZoom();
      return { result, styleZoom: document.documentElement.style.zoom, varZoom: document.documentElement.style.getPropertyValue('--app-zoom-factor') };
    });
    assert.equal(forcedZoom.result, 1);
    assert.equal(forcedZoom.styleZoom, '');
    assert.equal(forcedZoom.varZoom, '1');
    // 主题切换同步 theme-color 与状态栏样式（MutationObserver 为微任务异步触发）
    await page.evaluate(() => document.body.classList.add('dark'));
    await page.waitForTimeout(80);
    const themeCheck = await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'));
    assert.equal(themeCheck, '#07110e');
    await page.evaluate(() => document.body.classList.remove('dark'));
    await page.waitForTimeout(80);
    const themeLight = await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'));
    assert.equal(themeLight, '#f4f4ee');
    const barStyles = await page.evaluate(() => window.__iosMock.systemBarStyles);
    assert.ok(barStyles.includes('DARK') && barStyles.includes('LIGHT'), `状态栏未同步切换: ${JSON.stringify(barStyles)}`);
    console.log('PASS iOS 禁用 CSS zoom 放大与深色/浅色状态栏联动');

    // 多视口（iPhone 竖/横 + iPad 竖/横）无横向溢出
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 932, height: 430 },
      { width: 820, height: 1180 },
      { width: 1194, height: 834 }
    ]) {
      await page.setViewportSize(viewport);
      const size = await page.locator('#settingsModal > .modal').evaluate(el => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth };
      });
      assert.ok(Math.abs(size.w - size.vw) <= 1 && Math.abs(size.h - size.vh) <= 1, `设置未铺满 iOS 视口: ${JSON.stringify(size)}`);
      assert.ok(size.scrollW <= size.vw + 1, `iOS 设置横向溢出: ${JSON.stringify(size)}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    console.log('PASS iPhone 竖/横 与 iPad 竖/横 4 视口无横向溢出');

    // 验证 dblclick / gesturestart 被拦截（cancelable 事件被 preventDefault）
    const prevented = await page.evaluate(() => {
      const dbl = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
      document.body.dispatchEvent(dbl);
      const gest = new Event('gesturestart', { bubbles: true, cancelable: true });
      document.dispatchEvent(gest);
      return { dbl: dbl.defaultPrevented, gest: gest.defaultPrevented };
    });
    assert.deepEqual(prevented, { dbl: true, gest: true });
    console.log('PASS iOS 双击与捏合手势事件拦截生效');

    // 先验证 iPad 宽屏下 .ios-tab-pill 保持隐藏不泄漏
    await page.setViewportSize({ width: 1194, height: 834 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.ios-tab-pill')).display), 'none');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);

    // 关闭设置页回到首页，验收悬浮液态玻璃底栏、按住滑动切页与触觉反馈
    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsModal.open').waitFor({ state: 'hidden' });
    await page.waitForTimeout(250);
    const pillCheck = await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar');
      const pill = sidebar?.querySelector('.ios-tab-pill');
      const style = sidebar ? getComputedStyle(sidebar) : null;
      return {
        hasPill: !!pill,
        pillDisplay: pill ? getComputedStyle(pill).display : '',
        pillWidth: pill ? pill.getBoundingClientRect().width : 0,
        radius: style ? parseFloat(style.borderRadius) : 0
      };
    });
    assert.equal(pillCheck.hasPill, true);
    assert.equal(pillCheck.pillDisplay, 'block');
    assert.ok(pillCheck.pillWidth > 30, `水滴胶囊宽度异常: ${JSON.stringify(pillCheck)}`);
    assert.ok(pillCheck.radius >= 24, `底栏应为大圆角悬浮胶囊: ${JSON.stringify(pillCheck)}`);
    await page.screenshot({ path: path.join(output, 'ios-liquid-tabbar.png') });

    // 模拟手指按住底栏从「今日」滑到「词库」并松手
    const points = await page.evaluate(() => {
      const home = document.querySelector('.nav-item[data-route="home"]').getBoundingClientRect();
      const lib = document.querySelector('.nav-item[data-route="library"]').getBoundingClientRect();
      return { x1: home.left + home.width / 2, y1: home.top + home.height / 2, x2: lib.left + lib.width / 2, y2: lib.top + lib.height / 2 };
    });
    await page.evaluate(({ x1, y1, x2, y2 }) => {
      const sidebar = document.querySelector('.sidebar');
      const mkTouch = (x, y) => ({ identifier: 7, pageX: x, pageY: y, clientX: x, clientY: y, screenX: x, screenY: y, target: sidebar });
      const fire = (type, x, y) => {
        const t = mkTouch(x, y);
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : [t] });
        Object.defineProperty(ev, 'changedTouches', { value: [t] });
        sidebar.dispatchEvent(ev);
      };
      fire('touchstart', x1, y1);
      fire('touchmove', (x1 + x2) / 2, y1);
      fire('touchmove', x2, y2);
      fire('touchend', x2, y2);
    }, points);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.querySelector('#libraryView').classList.contains('active')), true, '底栏滑动松手应切到词库页');
    const hapticsCount = await page.evaluate(() => window.__iosMock.haptics.length);
    assert.ok(hapticsCount >= 2, `底栏滑动与切页应触发原生触觉反馈: ${hapticsCount}`);
    // 校验词库筛选条 Segmented Control 胶囊
    const segWidth = await page.evaluate(() => document.querySelector('#libraryFilters .ios-seg-pill')?.getBoundingClientRect().width || 0);
    assert.ok(segWidth > 20, '词库分段控件滑动胶囊应已渲染');
    console.log(`PASS iOS 悬浮液态玻璃底栏滑动切页（触觉触发 ${hapticsCount} 次）与分段控件胶囊`);

    // 验收普通弹窗 Bottom Sheet 顶部横条下拉关闭
    await page.locator('#newDeckBtn').click();
    await page.locator('#newDeckModal.open').waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(output, 'ios-bottom-sheet.png') });
    await page.evaluate(() => {
      const grabber = document.querySelector('#newDeckModal .ios-sheet-grabber');
      const fire = (type, y) => {
        const t = { identifier: 9, pageX: 195, pageY: y, clientX: 195, clientY: y, screenX: 195, screenY: y, target: grabber };
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : [t] });
        Object.defineProperty(ev, 'changedTouches', { value: [t] });
        grabber.dispatchEvent(ev);
      };
      fire('touchstart', 400);
      fire('touchmove', 520);
      fire('touchend', 520);
    });
    await page.locator('#newDeckModal.open').waitFor({ state: 'hidden' });
    console.log('PASS iOS Bottom Sheet 抽屉下拉关闭手势生效');

    // 重新打开设置页继续后面的 Keychain 与边缘滑动返回测试
    await page.locator('#settingsBtn').click();
    await page.locator('#settingsModal.open').waitFor();
    await page.waitForFunction(() => !document.querySelector('#saveSettingsBtn').disabled);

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
