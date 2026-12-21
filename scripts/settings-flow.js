const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright-core');

function serveDirectory(directory) {
  const root = path.resolve(directory);
  const mimeTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
  const server = http.createServer((request, response) => {
    const relative = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403).end();
      return;
    }
    fs.readFile(file, (error, content) => {
      if (error) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'Content-Type': mimeTypes[path.extname(file).toLowerCase()] || 'application/octet-stream' }).end(content);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

async function main() {
  const output = path.join(__dirname, '..', '.verification');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  let mobileServer;
  let desktopServer;
  page.on('pageerror', error => errors.push(error.message));
  try {
    mobileServer = await serveDirectory(path.join(__dirname, '..', 'mobile-web'));
    await page.goto(mobileServer.url, { waitUntil: 'networkidle' });
    await page.locator('#settingsBtn').click();
    await page.locator('#settingsModal.open').waitFor();
    for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 800 }, { width: 412, height: 915 }, { width: 915, height: 412 }]) {
      await page.setViewportSize(viewport);
      const bounds = await page.locator('#settingsModal > .modal').evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, vw: innerWidth, vh: innerHeight, scrollWidth: document.documentElement.scrollWidth };
      });
      assert.ok(Math.abs(bounds.x) <= 1 && Math.abs(bounds.y) <= 1 && Math.abs(bounds.width - bounds.vw) <= 1 && Math.abs(bounds.height - bounds.vh) <= 1, `设置没有铺满 ${viewport.width}×${viewport.height}: ${JSON.stringify(bounds)}`);
      assert.ok(bounds.scrollWidth <= bounds.vw + 1, `设置横向溢出: ${JSON.stringify(bounds)}`);
      await page.screenshot({ path: path.join(output, `settings-${viewport.width}x${viewport.height}.png`) });
      console.log(`PASS 整屏设置 ${viewport.width}×${viewport.height}`);
    }
    await page.setViewportSize({ width: 412, height: 915 });
    await page.locator('[data-settings-category="sync"]').click();
    await page.locator('#cloudSyncEndpointInput').fill('https://dav.example/anki/');
    await page.locator('#settingsBackBtn').click();
    await page.locator('[data-settings-category="backup"]').click();
    await page.locator('#settingsBackBtn').click();
    await page.locator('[data-settings-category="sync"]').click();
    assert.equal(await page.locator('#cloudSyncEndpointInput').inputValue(), 'https://dav.example/anki/');
    assert.equal(await page.locator('#cloudSyncProviderInput option[value="folder"]').isHidden(), true);
    console.log('PASS 安卓竖屏分类切换保留输入、文件夹模式隐藏');

    await page.locator('#cloudSyncProviderInput').selectOption('b2');
    assert.equal(await page.locator('#b2ConnectionFields').isVisible(), true);
    assert.equal(await page.locator('#webdavConnectionFields').isHidden(), true);
    await page.locator('#b2BucketIdInput').fill('mobile-bucket-id');
    await page.locator('#b2KeyIdInput').fill('mobile-key-id');
    await page.locator('#b2ApplicationKeyInput').fill('mobile-application-key');
    await page.locator('#b2PrefixInput').fill('mobile/');
    await page.locator('#settingsBackBtn').click();
    await page.locator('[data-settings-category="backup"]').click();
    await page.locator('#settingsBackBtn').click();
    await page.locator('[data-settings-category="sync"]').click();
    assert.equal(await page.locator('#b2BucketIdInput').inputValue(), 'mobile-bucket-id');
    assert.equal(await page.locator('#b2PrefixInput').inputValue(), 'mobile/');
    assert.equal(await page.locator('#b2ApplicationKeyInput').inputValue(), 'mobile-application-key');
    console.log('PASS 安卓 B2 表单切换分类保留输入与密钥草稿');

    await page.locator('#b2BucketIdInput').fill('https://other.example');
    await page.locator('#testSyncConnectionBtn').click();
    await page.waitForFunction(() => document.querySelector('#syncConnectionFeedback').textContent.includes('连接测试失败'));
    assert.equal(await page.locator('#b2ApplicationKeyInput').inputValue(), '');
    assert.equal(await page.locator('#b2BucketIdInput').inputValue(), 'https://other.example');
    console.log('PASS B2 非法配置测试失败且清空密钥、不改动字段');

    await page.locator('#b2BucketIdInput').fill('mobile-bucket-id');
    await page.locator('#b2ApplicationKeyInput').fill('mobile-application-key');
    await page.locator('#saveSyncConnectionBtn').click();
    await page.waitForFunction(() => document.querySelector('#syncConnectionFeedback').textContent.includes('传输连接已保存'));
    assert.equal(await page.locator('#b2ApplicationKeyInput').inputValue(), '');
    const mobilePrefs = await page.evaluate(() => window.englishAnki.syncPreferences());
    assert.equal(mobilePrefs.provider, 'b2');
    assert.equal(mobilePrefs.bucketId, 'mobile-bucket-id');
    assert.equal(mobilePrefs.keyId, 'mobile-key-id');
    assert.equal(mobilePrefs.prefix, 'mobile/');
    assert.equal(mobilePrefs.hasPassword, true);
    assert.doesNotMatch(JSON.stringify(mobilePrefs), /mobile-application-key/);
    const storageDump = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.doesNotMatch(storageDump, /mobile-application-key/);
    console.log('PASS B2 保存后清空 Application Key，公开偏好与会话存储无密钥');

    await page.locator('#b2PrefixInput').fill('unsaved-prefix/');
    await page.locator('#settingsBackBtn').click();
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsModal.open').waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsModal.open').waitFor({ state: 'hidden' });
    console.log('PASS 返回放弃确认仍生效');

    await page.evaluate(() => {
      window.__b2Branches = () => [
        { id: 'branch-alpha', checksum: 'alpha-sum', meta: { learned: 10, reviews: 20 }, modifiedAt: 0 },
        { id: 'branch-beta', checksum: 'beta-sum', meta: { learned: 3, reviews: 4 }, modifiedAt: 0 }
      ];
      window.englishAnki.syncStatus = async () => ({ provider: 'b2', configured: true, state: 'conflict', remoteConflict: true, remoteVersions: window.__b2Branches(), directory: 'B2 / mobile-bucket-id / mobile/', auto: true, localMeta: { learned: 1, reviews: 2 }, remoteMeta: null, lastSyncedAt: 0, localModifiedAt: 0, remoteModifiedAt: 0, remoteIntegrity: '', credentialStorage: 'session-only', expected: { connection: 'stub', remoteExists: true, etag: '["branch-alpha","branch-beta"]', checksum: '', localChecksum: '' } });
      window.englishAnki.syncPreferences = async () => ({ provider: 'b2', bucketId: 'mobile-bucket-id', keyId: 'mobile-key-id', prefix: 'mobile/', hasPassword: true, auto: true, credentialStorage: 'session-only' });
    });
    await page.locator('#settingsBtn').click();
    await page.locator('#settingsModal.open').waitFor();
    await page.locator('[data-settings-category="sync"]').click();
    await page.locator('#b2RemoteVersionFields').waitFor({ state: 'visible' });
    const optionTexts = await page.locator('#b2RemoteVersionInput option').allTextContents();
    assert.equal(optionTexts.length, 3);
    assert.ok(optionTexts[1].includes('branch-alpha'));
    assert.ok(optionTexts[2].includes('branch-beta'));
    await page.locator('#b2RemoteVersionInput').selectOption('branch-beta');
    assert.equal(await page.locator('#b2RemoteVersionInput').inputValue(), 'branch-beta');
    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsModal.open').waitFor({ state: 'hidden' });
    await page.evaluate(() => {
      window.__b2Branches = () => [
        { id: 'branch-gamma', checksum: 'gamma-sum' },
        { id: 'branch-beta', checksum: 'beta-sum' }
      ];
    });
    await page.locator('#settingsBtn').click();
    await page.locator('#settingsModal.open').waitFor();
    await page.locator('[data-settings-category="sync"]').click();
    await page.locator('#b2RemoteVersionFields').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#b2RemoteVersionInput').inputValue(), '');
    console.log('PASS B2 多分支以文本列出，刷新分支变化后需重新选择');

    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsBackBtn').click();
    await page.locator('#settingsModal.open').waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.nav-item[data-route="library"]').click();
    await page.locator('.nav-item[data-route="stats"]').click();
    assert.deepEqual(errors, [], `页面运行异常: ${errors.join(' | ')}`);
    console.log('PASS 关闭设置、词库与统计导航无异常');

    desktopServer = await serveDirectory(path.join(__dirname, '..', 'renderer'));
    const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktopContext.newPage();
    const desktopErrors = [];
    desktopPage.on('pageerror', error => desktopErrors.push(error.message));
    await desktopPage.goto(desktopServer.url, { waitUntil: 'networkidle' });
    await desktopPage.locator('#settingsBtn').click();
    const desktopBounds = await desktopPage.evaluate(() => {
      const titlebar = document.querySelector('.titlebar').getBoundingClientRect();
      const modal = document.querySelector('#settingsModal').getBoundingClientRect();
      const shell = document.querySelector('#settingsModal .settings-shell').getBoundingClientRect();
      return { titlebarBottom: titlebar.bottom, modalTop: modal.top, shellBottom: shell.bottom, viewportHeight: innerHeight, scrollWidth: document.documentElement.scrollWidth };
    });
    assert.ok(Math.abs(desktopBounds.modalTop - desktopBounds.titlebarBottom) <= 1, `桌面设置未紧贴标题栏: ${JSON.stringify(desktopBounds)}`);
    assert.ok(Math.abs(desktopBounds.shellBottom - desktopBounds.viewportHeight) <= 1, `桌面设置底部未贴合窗口: ${JSON.stringify(desktopBounds)}`);
    assert.ok(desktopBounds.scrollWidth <= 1441, `桌面设置横向溢出: ${JSON.stringify(desktopBounds)}`);
    await desktopPage.locator('[data-settings-category="sync"]').click();
    const folderOption = () => desktopPage.locator('#cloudSyncProviderInput option[value="folder"]').evaluate(option => !option.hidden && !option.disabled);
    assert.equal(await folderOption(), true);
    await desktopPage.locator('#cloudSyncProviderInput').selectOption('b2');
    assert.equal(await desktopPage.locator('#b2ConnectionFields').isVisible(), true);
    assert.equal(await desktopPage.locator('#webdavConnectionFields').isHidden(), true);
    assert.equal(await desktopPage.locator('#oneDriveConnectionFields').isHidden(), true);
    await desktopPage.locator('#cloudSyncProviderInput').selectOption('onedrive');
    assert.equal(await desktopPage.locator('#oneDriveConnectionFields').isVisible(), true);
    assert.equal(await desktopPage.locator('#b2ConnectionFields').isHidden(), true);
    await desktopPage.locator('#oneDriveClientIdInput').fill('11111111-2222-3333-4444-555555555555');
    await desktopPage.evaluate(() => {
      window.englishAnki.oneDriveStartAuth = async () => ({ ok: true, deviceCode: 'mock-dev', userCode: 'TEST-CODE', verificationUri: 'https://microsoft.com/devicelogin', expiresIn: 900, interval: 2 });
      window.englishAnki.oneDrivePollAuth = async () => ({ ok: true, status: 'pending' });
    });
    await desktopPage.locator('#oneDriveAuthBtn').click();
    await desktopPage.locator('#oneDriveAuthPanel').waitFor({ state: 'visible' });
    assert.equal(await desktopPage.locator('#oneDriveAuthCode').textContent(), 'TEST-CODE');
    await desktopPage.screenshot({ path: path.join(output, 'settings-onedrive-desktop.png') });
    await desktopPage.locator('#oneDriveAuthCancelBtn').click();
    await desktopPage.locator('#oneDriveAuthPanel').waitFor({ state: 'hidden' });
    await desktopPage.locator('#cloudSyncProviderInput').selectOption('b2');
    assert.equal(await folderOption(), true);
    await desktopPage.screenshot({ path: path.join(output, 'settings-b2-desktop.png') });
    desktopPage.once('dialog', dialog => dialog.accept());
    await desktopPage.locator('#settingsBackBtn').click();
    await desktopPage.locator('#settingsModal.open').waitFor({ state: 'hidden' });
    await desktopPage.evaluate(() => {
      showSyncProgress({
        context: 'startup',
        provider: 'b2',
        title: '正在同步学习进度',
        label: '正在读取云端版本列表…',
        percent: 38,
        skipLabel: '先用本机进入',
        onSkip: () => hideSyncProgress()
      });
      renderSyncProgressState({ provider: 'b2', phase: 'listing', label: '正在读取云端版本列表…', percent: 38, step: 2, totalSteps: 5 });
    });
    await desktopPage.locator('#syncProgressOverlay').waitFor({ state: 'visible' });
    assert.equal(await desktopPage.locator('#syncProgressPercent').textContent(), '38%');
    await desktopPage.screenshot({ path: path.join(output, 'sync-progress-startup-desktop.png') });
    await desktopPage.locator('#syncProgressSkipBtn').click();
    await desktopPage.locator('#syncProgressOverlay').waitFor({ state: 'hidden' });

    await desktopPage.evaluate(() => {
      showSyncProgress({
        context: 'exit',
        provider: 'b2',
        title: '正在同步并准备退出',
        label: '正在上传本机学习进度…',
        percent: 84,
        skipLabel: '跳过并直接退出',
        onSkip: () => hideSyncProgress()
      });
      renderSyncProgressState({ provider: 'b2', phase: 'uploading', label: '正在上传本机学习进度…', percent: 84, step: 4, totalSteps: 5 });
    });
    await desktopPage.locator('#syncProgressOverlay').waitFor({ state: 'visible' });
    assert.equal(await desktopPage.locator('#syncProgressPercent').textContent(), '84%');
    await desktopPage.screenshot({ path: path.join(output, 'sync-progress-exit-desktop.png') });
    await desktopPage.locator('#syncProgressSkipBtn').click();
    await desktopPage.locator('#syncProgressOverlay').waitFor({ state: 'hidden' });
    assert.deepEqual(desktopErrors, [], `桌面 renderer 运行异常: ${desktopErrors.join(' | ')}`);
    console.log(`PASS 桌面 renderer 标题栏与 B2 字段及同步进度条 ${JSON.stringify(desktopBounds)}`);
    await desktopContext.close();
  } finally {
    await browser.close();
    if (mobileServer) await new Promise(resolve => mobileServer.server.close(resolve));
    if (desktopServer) await new Promise(resolve => desktopServer.server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
