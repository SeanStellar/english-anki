(function () {
  var platform = window.Capacitor && typeof window.Capacitor.getPlatform === 'function'
    ? window.Capacitor.getPlatform()
    : 'web';
  var isIos = platform === 'ios';
  document.body.classList.add('mobile-app');
  document.body.classList.toggle('ios-app', isIos);
  document.body.dataset.platform = platform;

  var native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  var plugins = (window.Capacitor && window.Capacitor.Plugins) || {};

  // 双重锁定 viewport，防止系统/第三方环境覆盖或丢失禁止缩放属性。
  function enforceViewportMeta() {
    try {
      var meta = document.querySelector('meta[name="viewport"]');
      var content = 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';
      if (meta) {
        if (meta.getAttribute('content') !== content) meta.setAttribute('content', content);
      } else if (document.head) {
        meta = document.createElement('meta');
        meta.name = 'viewport';
        meta.content = content;
        document.head.appendChild(meta);
      }
    } catch (e) {}
  }
  enforceViewportMeta();

  // 彻底阻止 Safari / WKWebView 双指捏合缩放手势。
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (name) {
    document.addEventListener(name, function (event) {
      if (event.cancelable) event.preventDefault();
    }, { passive: false });
  });
  document.addEventListener('touchstart', function (event) {
    if (event.touches && event.touches.length > 1 && event.cancelable) {
      event.preventDefault();
    }
  }, { passive: false });
  document.addEventListener('dblclick', function (event) {
    var target = event.target;
    if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
    if (event.cancelable) event.preventDefault();
  }, { passive: false });

  // 同步 visualViewport 高度，解决 iOS 软键盘弹出遮挡底部表单及收起后页面停在半空的问题。
  var baseViewportHeight = window.innerHeight || 0;
  function syncVisualViewport() {
    var vv = window.visualViewport;
    if (!vv) return;
    var height = Math.round(vv.height);
    if (height > 0) {
      document.documentElement.style.setProperty('--vvh', height + 'px');
    }
    var active = document.activeElement;
    var inputFocused = !!(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.type !== 'checkbox' && active.type !== 'hidden');
    var kbOpen = inputFocused && (window.innerHeight - vv.height > 120 || (baseViewportHeight > 0 && baseViewportHeight - vv.height > 150));
    if (!inputFocused && vv.height > baseViewportHeight) baseViewportHeight = vv.height;
    document.body.classList.toggle('keyboard-open', kbOpen);
    if (!inputFocused && (vv.offsetTop > 0 || window.scrollY > 0 || window.scrollX > 0)) {
      window.scrollTo(0, 0);
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncVisualViewport);
    window.visualViewport.addEventListener('scroll', syncVisualViewport);
    syncVisualViewport();
  }
  window.addEventListener('resize', syncVisualViewport);
  window.addEventListener('orientationchange', function () {
    setTimeout(function () {
      baseViewportHeight = window.innerHeight || baseViewportHeight;
      enforceViewportMeta();
      window.scrollTo(0, 0);
      syncVisualViewport();
    }, 180);
  });

  // 同步深色/浅色主题到 <meta name="theme-color"> 与 iOS/Android 原生状态栏文字颜色。
  function syncThemeChrome() {
    var dark = document.body.classList.contains('dark');
    var color = dark ? '#07110e' : '#f4f4ee';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta && document.head) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    if (meta) meta.setAttribute('content', color);
    if (native && plugins.SystemBars && typeof plugins.SystemBars.setStyle === 'function') {
      // Capacitor 8：DARK = 浅色文字配深色背景，LIGHT = 深色文字配浅色背景。
      Promise.resolve(plugins.SystemBars.setStyle({ style: dark ? 'DARK' : 'LIGHT' })).catch(function () {});
    }
  }
  new MutationObserver(syncThemeChrome).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  syncThemeChrome();

  // iOS 软键盘弹起时确保聚焦输入框滚入可视区域；失焦后将视口复位防止漂移。
  document.addEventListener('focusin', function (event) {
    var el = event.target;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.type === 'checkbox' || el.type === 'hidden') return;
    setTimeout(function () {
      syncVisualViewport();
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { el.scrollIntoView(); } catch (_) {} }
    }, 260);
  });
  document.addEventListener('focusout', function () {
    setTimeout(function () {
      var active = document.activeElement;
      if (!active || !/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
        document.body.classList.remove('keyboard-open');
        window.scrollTo(0, 0);
        syncVisualViewport();
      }
    }, 120);
  });

  if (isIos) {
    // iOS 没有系统返回键：支持屏幕左边缘右滑手势返回（设置详情 -> 分类 -> 关闭，或关闭弹窗/退出学习）。
    var edgeStart = null;
    document.addEventListener('touchstart', function (event) {
      if (!event.touches || event.touches.length !== 1) { edgeStart = null; return; }
      var touch = event.touches[0];
      var width = window.innerWidth || 0;
      // iPhone 横屏刘海/灵动岛区域留出更宽的手势起始带，避免被安全区吃掉。
      var landscapeLeftGuard = window.innerHeight < 540 && width > window.innerHeight ? 48 : 28;
      var fromEdge = touch.clientX <= landscapeLeftGuard;
      edgeStart = fromEdge ? { x: touch.clientX, y: touch.clientY, time: Date.now() } : null;
    }, { passive: true });
    document.addEventListener('touchend', function (event) {
      if (!edgeStart || !event.changedTouches || !event.changedTouches.length) return;
      var touch = event.changedTouches[0];
      var dx = touch.clientX - edgeStart.x;
      var dy = Math.abs(touch.clientY - edgeStart.y);
      var elapsed = Date.now() - edgeStart.time;
      edgeStart = null;
      if (dx < 64 || dy > 48 || elapsed > 900) return;
      if (typeof window.handleSettingsBack === 'function' && window.handleSettingsBack()) return;
      var openModal = document.querySelector('.modal-backdrop.open');
      if (openModal) {
        var close = openModal.querySelector('.modal-close') || openModal.querySelector('.back-button');
        if (close) close.click();
        return;
      }
      if (document.body.classList.contains('study-mode')) {
        var exit = document.querySelector('#exitStudyBtn') || document.querySelector('.study-header .back-button');
        if (exit) exit.click();
      }
    }, { passive: true });

    // iOS 切后台时兜底刷盘并触发安全推送（entry.js 同时监听 App pause/appStateChange）。
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && window.englishAnki && typeof window.englishAnki.flushBeforeBackground === 'function') {
        window.englishAnki.flushBeforeBackground();
      }
    });
  }

  if (!native) return;

  var screenOrientation = plugins.ScreenOrientation;
  var appPlugin = plugins.App;

  if (screenOrientation) {
    var locked = null;
    var pending = false;

    var syncOrientation = function () {
      var study = document.body.classList.contains('study-mode');
      var settings = document.body.classList.contains('settings-open');
      // 使用标准 W3C 方向字符串，Android 与 iOS 的 ScreenOrientation 插件均原生支持。
      var target = settings ? 'unlocked' : study ? 'landscape-primary' : 'portrait-primary';
      if (target === locked || pending) return;
      pending = true;
      var operation = settings ? screenOrientation.unlock() : screenOrientation.lock({ orientation: target });
      operation.then(function () {
        locked = target;
        pending = false;
        syncOrientation();
      }).catch(function () {
        pending = false;
      });
    };

    new MutationObserver(syncOrientation).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    syncOrientation();
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    var button = target && target.closest ? target.closest('#speakBtn') : null;
    if (!button) return;
    event.stopPropagation();
    var wordEl = document.querySelector('#wordText');
    var word = wordEl && wordEl.textContent ? wordEl.textContent.trim() : '';
    if (word && typeof window.speak === 'function') window.speak(word);
  }, true);

  if (!('SpeechSynthesisUtterance' in window)) {
    window.SpeechSynthesisUtterance = function (text) {
      this.text = text || '';
      this.lang = 'en-US';
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
  }

  if (!('speechSynthesis' in window)) {
    var ttsPlugin = plugins.TextToSpeech;
    window.speechSynthesis = {
      getVoices: function () { return []; },
      cancel: function () {},
      speak: function (utterance) {
        var text = String((utterance && utterance.text) || '');
        var done = function () { try { utterance.onend && utterance.onend(); } catch (error) {} };
        if (!text) return done();
        try { utterance.onstart && utterance.onstart(); } catch (error) {}
        if (!ttsPlugin) return done();
        ttsPlugin.speak({
          text: text,
          lang: 'en-US',
          rate: Math.min(1.5, Math.max(0.4, Number(utterance && utterance.rate) || 0.85)),
          pitch: 1,
          volume: 1,
          category: 'playback'
        }).then(done).catch(function () {
          try { utterance.onerror && utterance.onerror({ error: 'tts-failed' }); } catch (error) {}
        });
      }
    };
  }

  if (appPlugin) {
    appPlugin.addListener('backButton', function () {
      if (typeof window.handleSettingsBack === 'function' && window.handleSettingsBack()) return;
      var openModal = document.querySelector('.modal-backdrop.open');
      if (openModal) {
        var close = openModal.querySelector('.modal-close');
        if (close) close.click();
        return;
      }
      if (document.body.classList.contains('study-mode')) {
        var exit = document.querySelector('#exitStudyBtn');
        if (exit) {
          exit.click();
          return;
        }
      }
      appPlugin.exitApp();
    });
  }
})();
