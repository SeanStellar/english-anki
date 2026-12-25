(function () {
  var platform = window.Capacitor && typeof window.Capacitor.getPlatform === 'function'
    ? window.Capacitor.getPlatform()
    : 'web';
  var isIos = platform === 'ios';
  document.body.classList.add('mobile-app');
  document.body.classList.toggle('ios-app', isIos);
  document.body.dataset.platform = platform;

  var native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

  // iOS 软键盘弹起时确保聚焦输入框滚入可视区域，避免设置页底部表单被遮挡。
  document.addEventListener('focusin', function (event) {
    var el = event.target;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.type === 'checkbox' || el.type === 'hidden') return;
    setTimeout(function () {
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { el.scrollIntoView(); } catch (_) {} }
    }, 260);
  });

  if (isIos) {
    // iOS 没有系统返回键：支持屏幕左边缘右滑手势返回（设置详情 -> 分类 -> 关闭，或关闭弹窗/退出学习）。
    var edgeStart = null;
    document.addEventListener('touchstart', function (event) {
      if (!event.touches || event.touches.length !== 1) { edgeStart = null; return; }
      var touch = event.touches[0];
      var width = window.innerWidth || 0;
      var fromEdge = touch.clientX <= 28;
      // iPhone 横屏刘海区域留出 34pt，手势从安全区以内开始判定。
      var landscapeLeftGuard = window.innerHeight < 520 && width > window.innerHeight ? 36 : 28;
      fromEdge = touch.clientX <= landscapeLeftGuard;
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

  var plugins = window.Capacitor.Plugins || {};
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
