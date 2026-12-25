(function () {
  var platform = window.Capacitor && typeof window.Capacitor.getPlatform === 'function'
    ? window.Capacitor.getPlatform()
    : 'web';
  var isIosDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent || '')
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var previewIos = /[?&]ios=1\b/.test(window.location.search || '');
  // 原生 iOS、iPhone/iPad Safari 局域网预览，或电脑浏览器带 ?ios=1 预览参数时启用 iOS 交互层；Android 不受影响。
  var isIos = platform === 'ios' || (platform === 'web' && (isIosDevice || previewIos));
  document.body.classList.add('mobile-app');
  document.body.classList.toggle('ios-app', isIos);
  document.body.dataset.platform = isIos ? 'ios' : platform;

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

    // ===== P0-P2 iOS 原生触觉反馈 + 液态玻璃底栏滑动 + 卡片滑评 + Bottom Sheet 下拉 + 分段控件 =====
    var hapticsPlugin = plugins.AnkiHaptics || null;
    if (!hapticsPlugin && native && window.Capacitor && typeof window.Capacitor.registerPlugin === 'function') {
      try { hapticsPlugin = window.Capacitor.registerPlugin('AnkiHaptics'); } catch (e) {}
    }
    var haptic = {
      selection: function () {
        if (hapticsPlugin && typeof hapticsPlugin.selection === 'function') {
          Promise.resolve(hapticsPlugin.selection()).catch(function () {});
        }
      },
      impact: function (style) {
        if (hapticsPlugin && typeof hapticsPlugin.impact === 'function') {
          Promise.resolve(hapticsPlugin.impact({ style: style || 'light' })).catch(function () {});
        }
      },
      notification: function (type) {
        if (hapticsPlugin && typeof hapticsPlugin.notification === 'function') {
          Promise.resolve(hapticsPlugin.notification({ type: type || 'success' })).catch(function () {});
        }
      }
    };

    // P0.1 & P0.2 · 悬浮液态玻璃底栏滑动水滴胶囊 + 按住滑过切页（Scrubbing）
    function initLiquidTabBar() {
      var sidebar = document.querySelector('.sidebar');
      if (!sidebar || sidebar.dataset.iosLiquidBound === '1') return;
      sidebar.dataset.iosLiquidBound = '1';
      var pill = document.createElement('span');
      pill.className = 'ios-tab-pill';
      pill.setAttribute('aria-hidden', 'true');
      sidebar.insertBefore(pill, sidebar.firstChild);

      function tabItems() {
        return Array.prototype.slice.call(sidebar.querySelectorAll('.nav-item'));
      }
      function activeItem() {
        if (document.body.classList.contains('settings-open')) {
          return document.querySelector('#settingsBtn') || sidebar.querySelector('.nav-item.active');
        }
        return sidebar.querySelector('.nav-item.active') || tabItems()[0];
      }
      function positionPillTo(item) {
        if (!item) return;
        var baseRect = sidebar.getBoundingClientRect();
        var itemRect = item.getBoundingClientRect();
        if (!baseRect.width || !itemRect.width) return;
        var x = itemRect.left - baseRect.left;
        var y = itemRect.top - baseRect.top;
        pill.style.width = itemRect.width + 'px';
        pill.style.height = itemRect.height + 'px';
        pill.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        pill.style.opacity = '1';
        sidebar.style.setProperty('--tab-gx', (x + itemRect.width / 2) + 'px');
      }
      function updatePill() {
        requestAnimationFrame(function () {
          if (!sidebar.classList.contains('is-scrubbing')) positionPillTo(activeItem());
        });
      }
      function itemAtPoint(clientX) {
        var items = tabItems();
        var best = null;
        var bestDist = Infinity;
        for (var i = 0; i < items.length; i += 1) {
          var rect = items[i].getBoundingClientRect();
          if (clientX >= rect.left && clientX <= rect.right) return items[i];
          var center = rect.left + rect.width / 2;
          var dist = Math.abs(clientX - center);
          if (dist < bestDist) { bestDist = dist; best = items[i]; }
        }
        return best;
      }

      var scrubState = null;
      var suppressNextClickUntil = 0;
      var allowProgrammaticClick = false;

      sidebar.addEventListener('touchstart', function (event) {
        if (getComputedStyle(sidebar).flexDirection !== 'row') return;
        if (!event.touches || event.touches.length !== 1) return;
        var t = event.touches[0];
        var startItem = itemAtPoint(t.clientX);
        scrubState = {
          startX: t.clientX,
          startY: t.clientY,
          scrubbing: false,
          current: startItem,
          holdTimer: setTimeout(function () {
            if (!scrubState) return;
            scrubState.scrubbing = true;
            sidebar.classList.add('is-scrubbing');
            if (scrubState.current) {
              scrubState.current.classList.add('is-scrub-target');
              positionPillTo(scrubState.current);
              haptic.impact('light');
            }
          }, 190)
        };
      }, { passive: true });

      sidebar.addEventListener('touchmove', function (event) {
        if (!scrubState || !event.touches || event.touches.length !== 1) return;
        var t = event.touches[0];
        var dx = t.clientX - scrubState.startX;
        var dy = t.clientY - scrubState.startY;
        if (!scrubState.scrubbing) {
          if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
            clearTimeout(scrubState.holdTimer);
            scrubState = null;
            return;
          }
          if (Math.abs(dx) < 8) return;
          clearTimeout(scrubState.holdTimer);
          scrubState.scrubbing = true;
          sidebar.classList.add('is-scrubbing');
          haptic.selection();
        }
        if (event.cancelable) event.preventDefault();
        var baseRect = sidebar.getBoundingClientRect();
        var localX = Math.max(5, Math.min(baseRect.width - 5, t.clientX - baseRect.left));
        sidebar.style.setProperty('--tab-gx', localX + 'px');
        var hovered = itemAtPoint(t.clientX);
        if (hovered && hovered !== scrubState.current) {
          if (scrubState.current) scrubState.current.classList.remove('is-scrub-target');
          scrubState.current = hovered;
          hovered.classList.add('is-scrub-target');
          positionPillTo(hovered);
          haptic.selection();
        }
      }, { passive: false });

      function endScrub(commit) {
        if (!scrubState) return;
        clearTimeout(scrubState.holdTimer);
        var state = scrubState;
        scrubState = null;
        tabItems().forEach(function (el) { el.classList.remove('is-scrub-target'); });
        if (!state.scrubbing) return;
        sidebar.classList.remove('is-scrubbing');
        if (commit && state.current) {
          allowProgrammaticClick = true;
          try { state.current.click(); } finally { allowProgrammaticClick = false; }
          haptic.impact('light');
        }
        suppressNextClickUntil = Date.now() + 360;
        updatePill();
      }
      sidebar.addEventListener('touchend', function () { endScrub(true); }, { passive: true });
      sidebar.addEventListener('touchcancel', function () { endScrub(false); }, { passive: true });
      sidebar.addEventListener('click', function (event) {
        if (!allowProgrammaticClick && Date.now() < suppressNextClickUntil) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        var target = event.target && event.target.closest ? event.target.closest('.nav-item') : null;
        if (target) {
          haptic.selection();
          updatePill();
        }
      }, true);

      var navList = sidebar.querySelector('.nav-list');
      if (navList) {
        new MutationObserver(updatePill).observe(navList, { attributes: true, subtree: true, attributeFilter: ['class'] });
      }
      new MutationObserver(updatePill).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('resize', updatePill);
      window.addEventListener('orientationchange', function () { setTimeout(updatePill, 220); });
      setTimeout(updatePill, 80);
    }

    // P1.1 · 学习卡片跟手滑动评分（左滑=重来，右滑=记住了；未揭晓防误触）+ 评分/揭晓触觉反馈
    function initStudyCardSwipe() {
      var card = document.querySelector('#wordCard');
      if (!card || card.dataset.iosSwipeBound === '1') return;
      card.dataset.iosSwipeBound = '1';

      var hintLeft = document.createElement('span');
      hintLeft.className = 'ios-swipe-hint left';
      hintLeft.setAttribute('aria-hidden', 'true');
      hintLeft.textContent = '重来';
      var hintRight = document.createElement('span');
      hintRight.className = 'ios-swipe-hint right';
      hintRight.setAttribute('aria-hidden', 'true');
      hintRight.textContent = '记住了';
      card.appendChild(hintLeft);
      card.appendChild(hintRight);

      var swipe = null;
      var THRESHOLD = 88;
      function resetCard(animated) {
        card.classList.toggle('ios-swipe-returning', !!animated);
        card.style.transform = '';
        card.style.setProperty('--swipe-progress-left', '0');
        card.style.setProperty('--swipe-progress-right', '0');
        hintLeft.style.opacity = '0';
        hintLeft.style.transform = 'translateY(-50%) scale(0.88)';
        hintRight.style.opacity = '0';
        hintRight.style.transform = 'translateY(-50%) scale(0.88)';
        if (animated) setTimeout(function () { card.classList.remove('ios-swipe-returning'); }, 380);
      }
      function answersReady() {
        var actions = document.querySelector('#reviewActions');
        return !!(actions && actions.classList.contains('enabled'));
      }

      card.addEventListener('touchstart', function (event) {
        if (!document.body.classList.contains('study-mode')) return;
        if (!event.touches || event.touches.length !== 1) { swipe = null; return; }
        var target = event.target;
        if (target && target.closest && target.closest('button, input, textarea, select, [data-related-speak]')) return;
        var t = event.touches[0];
        // 避让屏幕左边缘右滑返回手势
        if (t.clientX <= 36) return;
        swipe = {
          startX: t.clientX,
          startY: t.clientY,
          dx: 0,
          dy: 0,
          locked: false,
          ready: answersReady(),
          passed: false
        };
        card.classList.remove('ios-swipe-returning');
      }, { passive: true });

      card.addEventListener('touchmove', function (event) {
        if (!swipe || !event.touches || event.touches.length !== 1) return;
        var t = event.touches[0];
        var dx = t.clientX - swipe.startX;
        var dy = t.clientY - swipe.startY;
        if (!swipe.locked) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
          if (Math.abs(dx) < 12) return;
          swipe.locked = true;
        }
        if (event.cancelable) event.preventDefault();
        swipe.dx = dx;
        swipe.dy = dy;
        if (!swipe.ready) {
          var damped = Math.max(-24, Math.min(24, dx * 0.14));
          card.style.transform = 'translate3d(' + damped + 'px,0,0) rotate(' + (damped * 0.04) + 'deg)';
          return;
        }
        var clampedX = Math.max(-180, Math.min(180, dx));
        var progress = Math.min(1, Math.abs(dx) / THRESHOLD);
        card.style.transform = 'translate3d(' + clampedX + 'px,' + (dy * 0.12) + 'px,0) rotate(' + (clampedX * 0.045) + 'deg)';
        card.style.setProperty('--swipe-progress-left', dx < 0 ? String(progress) : '0');
        card.style.setProperty('--swipe-progress-right', dx > 0 ? String(progress) : '0');
        var activeHint = dx < 0 ? hintLeft : hintRight;
        var otherHint = dx < 0 ? hintRight : hintLeft;
        activeHint.style.opacity = String(Math.min(1, progress * 1.15));
        activeHint.style.transform = 'translateY(-50%) scale(' + (0.88 + progress * 0.16) + ')';
        otherHint.style.opacity = '0';
        if (Math.abs(dx) >= THRESHOLD && !swipe.passed) {
          swipe.passed = true;
          haptic.impact('medium');
        } else if (Math.abs(dx) < THRESHOLD && swipe.passed) {
          swipe.passed = false;
        }
      }, { passive: false });

      function endCardSwipe() {
        if (!swipe) return;
        var state = swipe;
        swipe = null;
        if (!state.locked) return;
        if (!state.ready) {
          resetCard(true);
          card.classList.remove('ios-swipe-nudge');
          void card.offsetWidth;
          card.classList.add('ios-swipe-nudge');
          haptic.notification('warning');
          return;
        }
        if (Math.abs(state.dx) >= THRESHOLD) {
          var rating = state.dx < 0 ? 'again' : 'good';
          var btn = document.querySelector('.rating-button[data-rating="' + rating + '"]');
          resetCard(false);
          if (btn && !btn.disabled) btn.click();
          return;
        }
        resetCard(true);
      }
      card.addEventListener('touchend', endCardSwipe, { passive: true });
      card.addEventListener('touchcancel', function () { swipe = null; resetCard(true); }, { passive: true });

      // 评分与揭晓触觉反馈
      document.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var rateBtn = target.closest('.rating-button[data-rating]');
        if (rateBtn && !rateBtn.disabled) {
          var rating = rateBtn.getAttribute('data-rating');
          if (rating === 'again') haptic.notification('warning');
          else if (rating === 'hard') haptic.impact('medium');
          else if (rating === 'easy') haptic.notification('success');
          else haptic.impact('light');
          return;
        }
        var revealPanel = target.closest('#keywordLinkPanel, #scenePanel, #keywordScenePanel');
        if (revealPanel && !revealPanel.classList.contains('panel-revealed')) {
          haptic.impact('light');
        }
      }, true);

      // 同步冲突 / 错误触觉警示
      window.addEventListener('english-anki:sync-progress', function (event) {
        var phase = event && event.detail && event.detail.phase;
        if (phase === 'conflict') haptic.notification('warning');
        else if (phase === 'error') haptic.notification('error');
      });
    }

    // P1.2 · 普通弹窗改造为 Bottom Sheet，支持顶部小横条/标题区下拉关闭
    function initBottomSheets() {
      var backdrops = document.querySelectorAll('.modal-backdrop:not(.settings-screen)');
      Array.prototype.forEach.call(backdrops, function (backdrop) {
        var modal = backdrop.querySelector('.modal');
        if (!modal || modal.dataset.iosSheetBound === '1') return;
        modal.dataset.iosSheetBound = '1';
        var grabber = document.createElement('div');
        grabber.className = 'ios-sheet-grabber';
        grabber.setAttribute('aria-hidden', 'true');
        grabber.innerHTML = '<i></i>';
        modal.insertBefore(grabber, modal.firstChild);

        var drag = null;
        var CLOSE_THRESHOLD = 80;
        function startDrag(event) {
          if (!event.touches || event.touches.length !== 1) return;
          if (event.target && event.target.closest && event.target.closest('button, input, textarea, select')) return;
          var t = event.touches[0];
          drag = { startY: t.clientY, dy: 0, passed: false };
          modal.classList.remove('ios-sheet-returning');
          modal.classList.add('ios-sheet-dragging');
        }
        function moveDrag(event) {
          if (!drag || !event.touches || event.touches.length !== 1) return;
          var dy = event.touches[0].clientY - drag.startY;
          if (dy <= 0) { drag.dy = 0; modal.style.transform = ''; return; }
          if (event.cancelable) event.preventDefault();
          drag.dy = dy;
          modal.style.transform = 'translate3d(0,' + dy + 'px,0)';
          backdrop.style.setProperty('--sheet-dim', String(Math.max(0.18, 1 - dy / 360)));
          if (dy >= CLOSE_THRESHOLD && !drag.passed) { drag.passed = true; haptic.impact('light'); }
        }
        function endDrag() {
          if (!drag) return;
          var d = drag;
          drag = null;
          modal.classList.remove('ios-sheet-dragging');
          if (d.dy >= CLOSE_THRESHOLD) {
            modal.style.transform = '';
            backdrop.style.removeProperty('--sheet-dim');
            var close = modal.querySelector('.modal-close');
            if (close) close.click();
            else backdrop.classList.remove('open');
            return;
          }
          modal.classList.add('ios-sheet-returning');
          modal.style.transform = '';
          backdrop.style.removeProperty('--sheet-dim');
          setTimeout(function () { modal.classList.remove('ios-sheet-returning'); }, 320);
        }
        grabber.addEventListener('touchstart', startDrag, { passive: true });
        grabber.addEventListener('touchmove', moveDrag, { passive: false });
        grabber.addEventListener('touchend', endDrag, { passive: true });
        grabber.addEventListener('touchcancel', endDrag, { passive: true });
        var head = modal.querySelector('.modal-head');
        if (head) {
          head.addEventListener('touchstart', startDrag, { passive: true });
          head.addEventListener('touchmove', moveDrag, { passive: false });
          head.addEventListener('touchend', endDrag, { passive: true });
          head.addEventListener('touchcancel', endDrag, { passive: true });
        }
      });
    }

    // P1.2 · 词库与纠错筛选条 Segmented Control 滑动胶囊
    function initSegmentedControls() {
      var groups = document.querySelectorAll('#libraryFilters, #issueFilters');
      Array.prototype.forEach.call(groups, function (group) {
        if (group.dataset.iosSegBound === '1') return;
        group.dataset.iosSegBound = '1';
        var pill = document.createElement('span');
        pill.className = 'ios-seg-pill';
        pill.setAttribute('aria-hidden', 'true');
        group.insertBefore(pill, group.firstChild);

        function sync() {
          requestAnimationFrame(function () {
            var active = group.querySelector('button.active') || group.querySelector('button');
            if (!active) return;
            var gr = group.getBoundingClientRect();
            var ar = active.getBoundingClientRect();
            if (!gr.width || !ar.width) return;
            pill.style.width = ar.width + 'px';
            pill.style.height = ar.height + 'px';
            pill.style.transform = 'translate3d(' + (ar.left - gr.left) + 'px,' + (ar.top - gr.top) + 'px,0)';
          });
        }
        new MutationObserver(sync).observe(group, { attributes: true, subtree: true, attributeFilter: ['class'] });
        var container = group.closest('.view, .modal-backdrop');
        if (container) {
          new MutationObserver(function () {
            sync();
            setTimeout(sync, 60);
          }).observe(container, { attributes: true, attributeFilter: ['class'] });
        }
        group.addEventListener('click', function () { haptic.selection(); sync(); });
        window.addEventListener('resize', sync);
        setTimeout(sync, 120);
      });
    }

    function bootIosPolish() {
      initLiquidTabBar();
      initStudyCardSwipe();
      initBottomSheets();
      initSegmentedControls();
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootIosPolish);
    } else {
      bootIosPolish();
    }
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
