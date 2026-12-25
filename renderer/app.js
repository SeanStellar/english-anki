/* 英语 Anki - familiar-word linking + FSRS scheduling */
if (!window.englishAnki) {
  const makeSchedule = (source, days, rating) => {
    const now = new Date();
    const due = new Date(now.getTime() + days * 86_400_000);
    return { card: { ...(source || {}), due: due.toISOString(), stability: Math.max(.1, (source?.stability || .3) * (rating < 3 ? .7 : rating === 3 ? 2.5 : 4)), difficulty: source?.difficulty || 5, elapsed_days: 0, scheduled_days: days, reps: (source?.reps || 0) + 1, lapses: (source?.lapses || 0) + (rating === 1 ? 1 : 0), state: rating < 3 ? 1 : 2, last_review: now.toISOString() } };
  };
  window.englishAnki = {
    loadBuiltinWords: async () => {
      const manifest = await fetch('./data/decks.json').then(response => response.json());
      const files = [...new Set((manifest.decks || []).map(deck => deck.file).filter(Boolean))];
      const decks = await Promise.all(files.map(file => fetch(`./data/${file}`).then(response => response.json())));
      return { manifest, words: decks.flat() };
    },
    loadMemoryRelease: () => fetch('./data/memory-release.json').then(response => response.json()),
    loadMemoryStories: () => fetch('./data/memory-stories.json').then(response => response.json()),
    loadMemoryStoryOverrides: async () => {
      const [overrides, kaoyan] = await Promise.all([
        fetch('./data/memory-stories-v3-overrides.json').then(response => response.json()),
        fetch('./data/memory-stories-kaoyan.json').then(response => response.json())
      ]);
      return { ...overrides, cards: [...(overrides.cards || []), ...(kaoyan.cards || [])] };
    },
    loadData: () => Promise.resolve(JSON.parse(localStorage.getItem('english-anki-preview') || localStorage.getItem('mori-preview') || 'null')),
    saveData: data => { localStorage.setItem('english-anki-preview', JSON.stringify(data)); return Promise.resolve(true); },
    exportData: () => Promise.resolve(false),
    backupData: () => Promise.resolve(false),
    backupLocation: () => Promise.resolve({ directory: '浏览器预览模式', custom: false }),
    chooseBackupDirectory: () => Promise.resolve(null),
    resetBackupDirectory: () => Promise.resolve({ directory: '浏览器预览模式', custom: false }),
    listBackups: () => Promise.resolve([]),
    restoreBackup: () => Promise.resolve(null),
    syncStatus: () => Promise.resolve({ configured: false, state: 'disabled', auto: true }),
    chooseSyncDirectory: () => Promise.resolve(null),
    resetSyncDirectory: () => Promise.resolve({ configured: false, state: 'disabled', auto: true }),
    pushSyncData: () => Promise.resolve({ ok: false }),
    pullSyncData: () => Promise.resolve({ ok: false }),
    autoSyncData: () => Promise.resolve({ ok: true, action: 'disabled' }),
    setSyncAuto: () => Promise.resolve({ configured: false, state: 'disabled', auto: true }),
    updateStatus: () => Promise.resolve({ currentVersion: '4.3.0', source: '', auto: true }),
    setUpdatePreferences: preferences => Promise.resolve({ currentVersion: '4.3.0', source: preferences.source || '', auto: preferences.auto !== false }),
    checkForUpdates: () => Promise.resolve({ ok: true, available: false, currentVersion: '4.3.0', reason: 'no-source' }),
    openUpdateDownload: () => Promise.resolve(false),
    loadStudySession: () => Promise.resolve(null),
    saveStudySession: () => Promise.resolve(true),
    clearStudySession: () => Promise.resolve(true),
    setZoomFactor: factor => { document.documentElement.style.zoom = String(factor); },
    defaultFsrsWeights: [0.212,1.2931,2.3065,8.2956,6.4133,0.8334,3.0194,0.001,1.8722,0.1666,0.796,1.4835,0.0614,0.2629,1.6483,0.6014,1.8729,0.5425,0.0912,0.0658,0.1542],
    schedule: card => ({ again: makeSchedule(card, 1 / 1440, 1), hard: makeSchedule(card, 6 / 1440, 2), good: makeSchedule(card, 1, 3), easy: makeSchedule(card, 4, 4) }),
    window: { minimize() {}, maximize() {}, close() {} }
  };
}
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const DAY = 86_400_000;

const FALLBACK_DECK_ID = 'zhuanshengben-3000';

function fallbackDeckDefinition() {
  return { id: FALLBACK_DECK_ID, name: '专升本英语 3000 词', short: '专升本 3000', desc: '高职英语课程标准附录 3000 词（通用版）', color: '#1da779', icon: '专', tier: null };
}

let activeDefaultDeckId = FALLBACK_DECK_ID;

function defaultDeckId() {
  return activeDefaultDeckId;
}

function deckDefinitionsFromManifest(manifest) {
  const definitions = [];
  for (const deck of Array.isArray(manifest?.decks) ? manifest.decks : []) {
    if (!deck?.id) continue;
    const { tiers, file, ...primary } = deck;
    definitions.push({ ...primary, tier: primary.tier ?? null });
    for (const tier of Array.isArray(tiers) ? tiers : []) {
      if (!tier?.id || !Number.isInteger(Number(tier.tier))) continue;
      definitions.push({ ...tier, parentDeck: deck.id, tier: Number(tier.tier) });
    }
  }
  return definitions;
}

let deckDefinitions = [fallbackDeckDefinition()];

const curated = {
  abandon: { memory: 'a + band + on：乐队不再演出，所有人“离开、抛弃”舞台', example: 'He had to <strong>abandon</strong> the plan.', zh: '他不得不放弃这个计划。', icon: '🚪' },
  absorb: { memory: 'ab + sorb，像海绵把水全部“吸收”进去', example: 'Plants <strong>absorb</strong> water through their roots.', zh: '植物通过根部吸收水分。', icon: '🧽' },
  abstract: { memory: 'abs（离开）+ tract（拉）→ 从具体事物里抽离出来', example: 'Love is an <strong>abstract</strong> idea.', zh: '爱是一个抽象概念。', icon: '◈' },
  accurate: { memory: 'ac（加强）+ cur（关心）+ ate → 处处留心才会准确', example: 'The report is clear and <strong>accurate</strong>.', zh: '这份报告清晰而准确。', icon: '🎯' },
  acquire: { memory: 'ac + quire（寻求）→ 经过寻找而获得', example: 'She <strong>acquired</strong> new skills at work.', zh: '她在工作中获得了新技能。', icon: '🧩' },
  anticipate: { memory: 'anti（在前）+ cip（拿）→ 提前拿到信息，预料到', example: 'We <strong>anticipate</strong> a busy week.', zh: '我们预计这周会很忙。', icon: '🔭' },
  approach: { memory: 'ap（靠近）+ proach → 一步一步靠近目标', example: 'The train is <strong>approaching</strong> the station.', zh: '火车正在接近车站。', icon: '🚶' },
  appropriate: { memory: 'proper 藏在 appropriate 里：合适、恰当', example: 'Wear clothes that are <strong>appropriate</strong> for the weather.', zh: '穿适合天气的衣服。', icon: '✓' },
  available: { memory: 'avail（有用）+ able（能够）→ 能拿来用的', example: 'The book is <strong>available</strong> online.', zh: '这本书可以在网上找到。', icon: '🟢' },
  benefit: { memory: 'bene（好）+ fit（做）→ 做了有好处', example: 'Exercise <strong>benefits</strong> both body and mind.', zh: '运动有益身心。', icon: '🌱' },
  challenge: { memory: '把 challenge 想成一座等你翻越的高山：挑战', example: 'Learning a language is an exciting <strong>challenge</strong>.', zh: '学习语言是一项令人兴奋的挑战。', icon: '⛰️' },
  concentrate: { memory: 'con（一起）+ centr（中心）→ 注意力聚到中心', example: 'Please <strong>concentrate</strong> on the question.', zh: '请集中注意力思考这个问题。', icon: '◎' },
  consequence: { memory: 'con（一起）+ sequ（跟随）→ 随之而来的结果', example: 'Every decision has a <strong>consequence</strong>.', zh: '每个决定都有后果。', icon: '🁢' },
  contrast: { memory: 'contra（相反）+ st（站）→ 站在对面作比较', example: 'The white walls <strong>contrast</strong> with the dark floor.', zh: '白墙与深色地板形成对比。', icon: '◐' },
  crucial: { memory: '想象十字路口 cross：关键的选择就在路口', example: 'Sleep is <strong>crucial</strong> for memory.', zh: '睡眠对记忆至关重要。', icon: '✦' },
  decline: { memory: 'de（向下）+ cline（倾斜）→ 向下倾斜、下降', example: 'Sales began to <strong>decline</strong> in winter.', zh: '销售额在冬季开始下降。', icon: '📉' },
  demonstrate: { memory: 'de + monstr（展示）→ 清楚地演示给人看', example: 'The teacher <strong>demonstrated</strong> the experiment.', zh: '老师演示了这个实验。', icon: '👩‍🏫' },
  efficient: { memory: 'effect + -ive：用更少力气产生更好效果', example: 'This is a simple and <strong>efficient</strong> method.', zh: '这是一个简单高效的方法。', icon: '⚡' },
  essential: { memory: 'essence（本质）+ ial → 触及本质，所以必不可少', example: 'Water is <strong>essential</strong> for life.', zh: '水对生命必不可少。', icon: '💧' },
  maintain: { memory: 'main（手）+ tain（握住）→ 一直握住，保持下去', example: 'It is hard to <strong>maintain</strong> a healthy habit.', zh: '保持健康习惯并不容易。', icon: '🤲' },
  significant: { memory: 'sign（标志）+ fic（做）→ 做出明显标志，意义重大', example: 'This was a <strong>significant</strong> improvement.', zh: '这是一次显著的进步。', icon: '⭐' },
  withdraw: { memory: 'with（向后）+ draw（拉）→ 向后拉回、撤回、取出', example: 'She <strong>withdrew</strong> some money from the bank.', zh: '她从银行取了一些钱。', icon: '↩' }
};

const affixes = [
  ['anti', '反、在前'], ['inter', '在……之间'], ['trans', '跨越、转变'], ['under', '在下、不足'], ['over', '过度、在上'],
  ['pre', '在前、预先'], ['post', '在后'], ['sub', '在下、次级'], ['super', '在上、超过'], ['dis', '分开、否定'],
  ['un', '否定'], ['re', '再次、向后'], ['de', '向下、去除'], ['con', '共同、加强'], ['com', '共同、一起'],
  ['pro', '向前、赞成'], ['ex', '向外、以前'], ['im', '进入、否定'], ['in', '进入、否定'], ['mis', '错误'],
  ['tion', '名词后缀'], ['ment', '结果、状态'], ['ness', '性质、状态'], ['able', '能够……的'], ['less', '没有……的'],
  ['ful', '充满……的'], ['ive', '有……性质的'], ['ous', '具有……的'], ['ist', '从事……的人'], ['er', '人或器物']
];

const memoryTips = [
  '先回忆，再看答案。那几秒钟的努力，正是记忆变牢的时刻。',
  '把单词放进一个夸张画面里。画面越离谱，大脑越不愿意删掉它。',
  '评分要诚实：刚刚犹豫过，就选“模糊”，FSRS 会在恰好的时间带它回来。',
  '听到发音后再拼一次，声音和字形会形成两条独立的提取路径。',
  '短时高专注胜过长时浏览。每 20 张卡停十秒，让大脑完成编码。'
];

let words = [];
let releaseInfo = null;
let memoryStories = new Map();
let state;
let currentRoute = 'home';
let selectedDeck = defaultDeckId();
let libraryFilter = 'all';
let libraryPage = 0;
let editingDeckId = '';
let editingWordId = '';
let editingWordIsBuiltin = false;
let editingWordIsNew = false;
let currentCardActionWordId = '';
let currentIssueFilter = 'open';
let pendingUpdateResult = null;
let lastModalFocus = null;
const LIBRARY_PAGE_SIZE = 250;
let studyQueue = [];
let currentStudyIndex = 0;
let initialQueueSize = 0;
let currentStudyMode = 'normal';
let currentStudyLabel = '';
let lastRatingUndo = null;
let studyAdvanceTimer = 0;
let cardShownAt = 0;
let studySessionStartedAt = 0;
let lastRestPromptAt = 0;
let rhythmTimer = 0;
let breakTimer = 0;
let breakEndsAt = 0;
let schedules = null;
let ratingLocked = false;
let studyQueueKinds = new Map();
const revealOrder = ['scenePanel', 'keywordLinkPanel', 'keywordScenePanel'];
let revealedAnswerPanels = new Set();
let currentKeywordLink = null;
let keywordFamiliarityCache = new Map();
const relatedWordCache = new Map();
let relatedVocabularyIndex = null;
let saveTimer;
const wordTonePalette = ['#8974f6', '#3ea6ff', '#62d9bd', '#f078b2', '#ff9b69', '#b86ff3'];
let performanceProfile = {
  lite: false,
  reason: 'full',
  monitorFrame: 0,
  sampleStartedAt: 0,
  sampleFrames: 0,
  slowSamples: 0,
  toneIndex: 0,
  toneTimer: null
};

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function examStudyPlan(dateValue = state?.settings?.examDate || '') {
  if (!dateValue || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return null;
  const exam = new Date(`${dateValue}T23:59:59`);
  const days = Math.ceil((exam.getTime() - Date.now()) / DAY);
  if (!Number.isFinite(days) || days < 1) return { expired: true, days: 0, remaining: newWords(defaultDeckId()).length, recommended: 0 };
  const remaining = newWords(defaultDeckId()).length;
  const learningDays = Math.max(1, Math.floor(days * .8));
  const recommended = remaining ? Math.max(1, Math.min(1000, Math.ceil(remaining / learningDays))) : 0;
  return { expired: false, days, learningDays, remaining, recommended };
}

function updateExamPlanPreview() {
  const input = $('#examDateInput');
  const box = $('#examPlanPreview');
  if (!input || !box) return null;
  const plan = examStudyPlan(input.value);
  const button = $('#applyExamPlanBtn');
  if (!plan) {
    box.querySelector('p').textContent = '设置考试日期后生成冲刺计划。';
    button.disabled = true;
    return null;
  }
  if (plan.expired) {
    box.querySelector('p').textContent = '考试日期需要晚于今天。';
    button.disabled = true;
    return plan;
  }
  const deckLabel = deckFor(defaultDeckId()).short || deckFor(defaultDeckId()).name;
  box.querySelector('p').textContent = plan.remaining
    ? `距考试 ${plan.days} 天，「${deckLabel}」还剩 ${plan.remaining} 个新词。预留 20% 时间复习，建议每天新学 ${plan.recommended} 个。`
    : `距考试 ${plan.days} 天，「${deckLabel}」的新词已经学完，保持到期复习即可。`;
  button.disabled = !plan.recommended;
  return plan;
}

function defaultState() {
  return {
    version: 4,
    settings: {
      dailyNew: 20,
      dailyReview: -1,
      kaoyanOrder: 'alphabet',
      workloadProtection: true,
      dailyStudyMinutes: 45,
      autoSpeak: true,
      voice: 'female',
      theme: 'light',
      performanceMode: 'auto',
      zoom: 'auto',
      desiredRetention: 0.9,
      maximumInterval: 36500,
      examDate: '',
      restReminderEnabled: true,
      restReminderMinutes: 25,
      libraryOnboardingSeen: false
    },
    cards: {},
    logs: [],
    keywordStats: {},
    keywordProfile: { known: {}, rejected: {}, swaps: {} },
    wordOverrides: {},
    cardFlags: {},
    cardIssues: [],
    fsrsProfile: { weights: null, optimizedAt: '', calibrationScale: 1, sampleSize: 0, uniqueWords: 0 },
    customWords: [],
    customDecks: [],
    selectedDeck: defaultDeckId(),
    createdAt: new Date().toISOString()
  };
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function normalizeState(saved) {
  const base = defaultState();
  if (!saved || ![1, 2, 3, 4].includes(saved.version)) return base;
  const { vocabularyLevel: _legacyVocabularyLevel, uiScale: _legacyUiScale, ...savedSettings } = isPlainObject(saved.settings) ? saved.settings : {};
  if (saved.version < 3 && savedSettings.dailyReview === 200) savedSettings.dailyReview = -1;
  const savedKeywordProfile = isPlainObject(saved.keywordProfile) ? saved.keywordProfile : {};
  return {
    ...base,
    ...saved,
    version: 4,
    settings: { ...base.settings, ...savedSettings },
    cards: isPlainObject(saved.cards)
      ? Object.fromEntries(Object.entries(saved.cards).filter(([, card]) => isPlainObject(card)))
      : {},
    logs: Array.isArray(saved.logs) ? saved.logs.filter(isPlainObject) : [],
    keywordStats: isPlainObject(saved.keywordStats) ? saved.keywordStats : {},
    keywordProfile: {
      ...base.keywordProfile,
      ...savedKeywordProfile,
      known: isPlainObject(savedKeywordProfile.known) ? savedKeywordProfile.known : {},
      rejected: isPlainObject(savedKeywordProfile.rejected) ? savedKeywordProfile.rejected : {},
      swaps: isPlainObject(savedKeywordProfile.swaps) ? savedKeywordProfile.swaps : {}
    },
    customWords: Array.isArray(saved.customWords) ? saved.customWords.filter(isPlainObject) : [],
    customDecks: Array.isArray(saved.customDecks) ? saved.customDecks.filter(isPlainObject) : [],
    wordOverrides: isPlainObject(saved.wordOverrides) ? saved.wordOverrides : {},
    cardFlags: isPlainObject(saved.cardFlags) ? saved.cardFlags : {},
    cardIssues: Array.isArray(saved.cardIssues) ? saved.cardIssues.filter(isPlainObject) : [],
    fsrsProfile: { ...base.fsrsProfile, ...(isPlainObject(saved.fsrsProfile) ? saved.fsrsProfile : {}) }
  };
}

function validImportedLearningData(data) {
  if (!isPlainObject(data) || ![1, 2, 3, 4].includes(data.version)
      || !isPlainObject(data.settings) || !isPlainObject(data.cards)
      || !Array.isArray(data.logs) || !data.logs.every(isPlainObject)) return false;
  for (const card of Object.values(data.cards)) {
    if (!isPlainObject(card)) return false;
    if (card.reps !== undefined && (!Number.isFinite(Number(card.reps)) || Number(card.reps) < 0)) return false;
    if (Number(card.reps) > 0 && (card.due == null || card.due === '' || !Number.isFinite(new Date(card.due).getTime()))) return false;
  }
  for (const key of ['customWords', 'customDecks', 'cardIssues']) {
    if (data[key] !== undefined && (!Array.isArray(data[key]) || !data[key].every(isPlainObject))) return false;
  }
  for (const key of ['wordOverrides', 'cardFlags', 'keywordStats', 'keywordProfile', 'fsrsProfile']) {
    if (data[key] !== undefined && !isPlainObject(data[key])) return false;
  }
  return true;
}

function persist(touch = true) {
  if (touch) state.updatedAt = new Date().toISOString();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    window.englishAnki.saveData(state).catch(() => toast('学习数据保存失败，请检查磁盘空间或关闭占用文件的程序'));
  }, 80);
}

function advanceLiteWordTone() {
  if (!performanceProfile.lite || currentRoute !== 'study') return;
  performanceProfile.toneIndex = (performanceProfile.toneIndex + 1) % wordTonePalette.length;
  const tone = wordTonePalette[performanceProfile.toneIndex];
  $$('.word-card').forEach(card => card.style.setProperty('--word-tone', tone));
}

function setPerformanceLite(enabled, reason = 'full') {
  performanceProfile.lite = enabled;
  performanceProfile.reason = reason;
  document.body.classList.toggle('performance-lite', enabled);
  document.body.dataset.performanceProfile = enabled ? 'smooth' : 'full';

  if (enabled && !performanceProfile.toneTimer) {
    advanceLiteWordTone();
    performanceProfile.toneTimer = setInterval(advanceLiteWordTone, 2400);
  } else if (!enabled && performanceProfile.toneTimer) {
    clearInterval(performanceProfile.toneTimer);
    performanceProfile.toneTimer = null;
    $$('.word-card').forEach(card => card.style.removeProperty('--word-tone'));
  }

  if (enabled) stopPerformanceMonitor();
}

function applyPerformanceMode(notify = false) {
  const requested = ['auto', 'full', 'smooth'].includes(state.settings.performanceMode) ? state.settings.performanceMode : 'auto';
  state.settings.performanceMode = requested;
  const cores = Number(navigator.hardwareConcurrency) || 8;
  const memory = Number(navigator.deviceMemory) || 8;
  const lowHardware = cores <= 4 || memory <= 4;
  const lite = requested === 'smooth' || (requested === 'auto' && lowHardware);
  setPerformanceLite(lite, requested === 'auto' && lowHardware ? 'hardware' : requested);
  performanceProfile.slowSamples = 0;
  if (requested === 'auto' && !lite && (currentRoute === 'study')) startPerformanceMonitor();
  else stopPerformanceMonitor();
  if (notify) toast(lite ? '已启用流畅模式：保留 3D 与动态颜色，减少高开销特效' : requested === 'full' ? '已启用完整特效模式' : '已启用自动性能调节');
}

function startPerformanceMonitor() {
  if (performanceProfile.monitorFrame) return;
  performanceProfile.sampleStartedAt = 0;
  performanceProfile.sampleFrames = 0;
  performanceProfile.monitorFrame = requestAnimationFrame(monitorPerformance);
}

function stopPerformanceMonitor() {
  if (performanceProfile.monitorFrame) cancelAnimationFrame(performanceProfile.monitorFrame);
  performanceProfile.monitorFrame = 0;
}

function monitorPerformance(time = 0) {
  performanceProfile.monitorFrame = 0;
  if (document.hidden || !(currentRoute === 'study') || state.settings.performanceMode !== 'auto' || performanceProfile.lite) {
    performanceProfile.sampleStartedAt = 0;
    performanceProfile.sampleFrames = 0;
    return;
  }
  performanceProfile.monitorFrame = requestAnimationFrame(monitorPerformance);
  if (!performanceProfile.sampleStartedAt) performanceProfile.sampleStartedAt = time;
  performanceProfile.sampleFrames += 1;
  const elapsed = time - performanceProfile.sampleStartedAt;
  if (elapsed < 2200) return;
  const fps = performanceProfile.sampleFrames * 1000 / Math.max(1, elapsed);
  performanceProfile.slowSamples = fps < 47 ? performanceProfile.slowSamples + 1 : Math.max(0, performanceProfile.slowSamples - 1);
  performanceProfile.sampleStartedAt = time;
  performanceProfile.sampleFrames = 0;
  if (performanceProfile.slowSamples >= 2) setPerformanceLite(true, 'frame-rate');
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

function serializableSnapshot(value) {
  if (value === undefined || value === null) return null;
  return JSON.parse(JSON.stringify(value));
}

function allDecks() {
  return [...deckDefinitions, ...state.customDecks];
}

function allWords() {
  return [...words, ...state.customWords].map(source => {
    const override = state.wordOverrides?.[source.id];
    if (!override) return source;
    return { ...source, ...override, id: source.id, deckId: source.deckId, number: source.number, tier: source.tier, tierName: source.tierName };
  });
}

function rawWordById(wordId) {
  return state.customWords.find(word => word.id === wordId) || words.find(word => word.id === wordId) || null;
}

function wordById(wordId) {
  return allWords().find(word => word.id === wordId) || null;
}

function wordIsAvailable(word) {
  return !state.cardFlags?.[word.id]?.suspended;
}

function deckFor(id) {
  return allDecks().find(deck => deck.id === id) || deckDefinitions.find(deck => deck.id === defaultDeckId()) || deckDefinitions[0];
}

function resolvedSelectedDeckId() {
  const next = allDecks().some(deck => deck.id === selectedDeck) ? selectedDeck : defaultDeckId();
  if (selectedDeck !== next) selectedDeck = next;
  if (state && state.selectedDeck !== next) state.selectedDeck = next;
  return next;
}

function wordsForDeck(id) {
  const deck = deckFor(id);
  const source = allWords();
  if (deck.tier !== null && deck.tier !== undefined) return source.filter(word => word.deckId === deck.parentDeck && word.tier === deck.tier);
  return source.filter(word => word.deckId === id);
}

function wordStatus(word) {
  if (state.cardFlags?.[word.id]?.suspended) return 'suspended';
  const card = state.cards[word.id];
  if (!card || !card.reps) return 'new';
  if ((card.stability || 0) >= 21 && (card.lapses || 0) <= Math.max(2, card.reps * .25)) return 'mastered';
  return 'learning';
}

function dueReviewWords(deckId = defaultDeckId()) {
  const now = Date.now();
  return wordsForDeck(deckId)
    .filter(word => {
      if (!wordIsAvailable(word)) return false;
      const card = state.cards[word.id];
      return card?.reps > 0 && new Date(card.due).getTime() <= now;
    })
    .map(word => ({ word, due: new Date(state.cards[word.id].due).getTime() }))
    .sort((left, right) => left.due - right.due
      || (Number(left.word.number) || 0) - (Number(right.word.number) || 0)
      || String(left.word.id).localeCompare(String(right.word.id)))
    .map(item => item.word);
}

function newWords(deckId = defaultDeckId()) {
  return wordsForDeck(deckId).filter(word => wordIsAvailable(word) && !state.cards[word.id]?.reps);
}

function linkBaseCards(list) {
  // 考研词与专升本 3000 词重复时，词卡与记忆联想句一律沿用专升本版本；
  // 考研侧保留自己的 id、词频顺序与学习进度。
  const spellingAliases = new Map([['X-ray', 'x-ray']]);
  const base = new Map();
  for (const word of list) {
    if (word.deckId !== 'zhuanshengben-3000' || base.has(word.word)) continue;
    base.set(word.word, word);
  }
  return list.map(word => {
    if (word.deckId !== 'kaoyan-2752') return word;
    const ref = base.get(spellingAliases.get(word.word) || word.word);
    if (!ref) return word;
    return { ...word, word: ref.word, phonetic: ref.phonetic, pos: ref.pos, meaning: ref.meaning, baseWordId: ref.id };
  });
}

function kaoyanStudyOrder() {
  return state?.settings?.kaoyanOrder === 'alphabet' ? 'alphabet' : 'frequency';
}

function sortNewWordsForStudy(list, deckId) {
  if (deckId !== 'kaoyan-2752' || kaoyanStudyOrder() !== 'alphabet') return list;
  const collator = new Intl.Collator('en', { sensitivity: 'base' });
  const firstLetter = word => String(word.word || '').trim().charAt(0).toLowerCase();
  const isLetter = character => character >= 'a' && character <= 'z';
  return [...list].sort((left, right) => {
    const leftLetter = firstLetter(left);
    const rightLetter = firstLetter(right);
    if (isLetter(leftLetter) !== isLetter(rightLetter)) return isLetter(leftLetter) ? -1 : 1;
    if (leftLetter !== rightLetter) return leftLetter < rightLetter ? -1 : 1;
    return collator.compare(String(left.word || ''), String(right.word || ''))
      || (Number(left.number) || 0) - (Number(right.number) || 0);
  });
}

function todayLogs() {
  const key = todayKey();
  return state.logs.filter(log => log.date === key);
}

function trimmedAverage(values, fallback) {
  const sorted = values.filter(Number.isFinite).filter(value => value >= 1 && value <= 180).sort((a, b) => a - b);
  if (!sorted.length) return fallback;
  const trim = sorted.length >= 10 ? Math.floor(sorted.length * .1) : 0;
  const sample = sorted.slice(trim, sorted.length - trim || undefined);
  return sample.reduce((sum, value) => sum + value, 0) / Math.max(1, sample.length);
}

function personalStudyPace() {
  const recent = state.logs.slice(-500).map(log => ({ ...log, seconds: Number(log.responseTimeMs || log.elapsedMs) / 1000 }))
    .filter(log => Number.isFinite(log.seconds) && log.seconds >= 1 && log.seconds <= 180);
  const newSeconds = trimmedAverage(recent.filter(log => log.isNew).map(log => log.seconds), 28);
  const reviewSeconds = trimmedAverage(recent.filter(log => !log.isNew).map(log => log.seconds), 10);
  const againRate = recent.length ? recent.filter(log => log.rating === 'again').length / recent.length : .12;
  return {
    newSeconds: Math.max(8, Math.min(90, newSeconds)),
    reviewSeconds: Math.max(3, Math.min(45, reviewSeconds)),
    againRate,
    sampleSize: recent.length
  };
}

function planFor(deckId = defaultDeckId()) {
  const logs = todayLogs();
  const reviewedIds = new Set(logs.map(log => log.wordId));
  const newDoneIds = new Set(logs.filter(log => log.isNew).map(log => log.wordId));
  const reviewDoneIds = new Set(logs
    .filter(log => !log.isNew && !newDoneIds.has(log.wordId))
    .map(log => log.wordId));
  const reviewDone = reviewDoneIds.size;
  // Due learning/relearning steps remain eligible even after a review today.
  // They have already consumed their daily slot; only first reviews use another slot.
  const allDue = dueReviewWords(deckId);
  const repeatDue = allDue.filter(word => reviewedIds.has(word.id));
  const firstDue = allDue.filter(word => !reviewedIds.has(word.id));
  const reviewLimit = state.settings.dailyReview === -1
    ? firstDue.length
    : Math.max(0, Number(state.settings.dailyReview || 0) - reviewDone);
  const reviews = [...repeatDue, ...firstDue.slice(0, reviewLimit)];
  const allFresh = sortNewWordsForStudy(newWords(deckId), deckId).filter(word => !reviewedIds.has(word.id));
  const configuredNew = state.settings.dailyNew === -1 ? allFresh.length : Math.max(0, Number(state.settings.dailyNew || 0) - newDoneIds.size);
  const targetNew = Math.min(allFresh.length, configuredNew);
  const pace = personalStudyPace();
  const spentSeconds = logs.reduce((sum, log) => sum + Math.max(0, Number(log.responseTimeMs || log.elapsedMs) || 0) / 1000, 0);
  const budgetSeconds = Math.max(15, Math.min(240, Number(state.settings.dailyStudyMinutes) || 45)) * 60;
  const repeatFactor = 1 + pace.againRate * .45;
  const reviewSeconds = reviews.length * pace.reviewSeconds * repeatFactor;
  const availableNewSeconds = Math.max(0, budgetSeconds - spentSeconds - reviewSeconds);
  const protectedNew = state.settings.workloadProtection === false
    ? targetNew
    : Math.max(0, Math.min(targetNew, Math.floor(availableNewSeconds / Math.max(1, pace.newSeconds * repeatFactor))));
  const fresh = allFresh.slice(0, protectedNew);
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const overdue = reviews.filter(word => new Date(state.cards[word.id]?.due).getTime() < startToday.getTime()).length;
  const estimateSeconds = (reviewSeconds + fresh.length * pace.newSeconds * repeatFactor);
  const meta = {
    pace,
    targetNew,
    effectiveNew: fresh.length,
    deferredNew: Math.max(0, targetNew - fresh.length),
    freshTotal: allFresh.length,
    newQuotaDeferred: Math.max(0, allFresh.length - targetNew),
    reviewDeferred: Math.max(0, firstDue.length - reviewLimit),
    repeatDue: repeatDue.length,
    overdue,
    dueTotal: allDue.length,
    spentMinutes: Math.round(spentSeconds / 60),
    estimateMinutes: Math.max(0, Math.ceil(estimateSeconds / 60)),
    budgetMinutes: Math.round(budgetSeconds / 60),
    protectionActive: state.settings.workloadProtection !== false && fresh.length < targetNew
  };
  return { reviews, fresh, queue: [...reviews, ...fresh], meta };
}

function route(name, options = {}) {
  currentRoute = name;
  document.body.classList.toggle('study-mode', name === 'study');
  if (name === 'study') startRhythmTimer();
  else { clearInterval(rhythmTimer); rhythmTimer = 0; }
  if (name === 'study') {
    if (state.settings.performanceMode === 'auto' && !performanceProfile.lite) startPerformanceMonitor();
  } else stopPerformanceMonitor();
  $$('.view').forEach(view => view.classList.toggle('active', view.dataset.view === name));
  $$('[data-route]').forEach(button => button.classList.toggle('active', button.dataset.route === name));
  const labels = { 'study-select': '选择词单', home: '今日计划', study: '沉浸学习', library: '词库管理', stats: '学习统计' };
  $('#routeLabel').textContent = labels[name];
  if (name === 'study-select') renderStudyDeckChoices();
  if (name === 'home') renderHome();
  if (name === 'library') { libraryPage = 0; renderLibrary(); }
  if (name === 'stats') renderStats();
  if (name === 'study' && options.start !== false) maybeStartStudy(options.deckId || selectedDeck, options.wordId);
}

function refreshDataViews() {
  if (currentRoute === 'study') {
    route('home');
    return;
  }
  renderHome();
  if (currentRoute === 'library') renderLibrary();
  else if (currentRoute === 'stats') renderStats();
}

function renderHome() {
  const homeDeckId = resolvedSelectedDeckId();
  const plan = planFor(homeDeckId);
  const logs = todayLogs();
  const deckWordIds = new Set(wordsForDeck(homeDeckId).map(word => word.id));
  const deckLogs = logs.filter(log => deckWordIds.has(log.wordId));
  const doneNewIds = new Set(deckLogs.filter(log => log.isNew).map(log => log.wordId));
  const doneReviewIds = new Set(deckLogs.filter(log => !log.isNew && !doneNewIds.has(log.wordId)).map(log => log.wordId));
  const uniqueDone = new Set(deckLogs.map(log => log.wordId)).size;
  const total = uniqueDone + plan.queue.length;
  const progress = total ? Math.round(uniqueDone / total * 100) : 100;
  const due = plan.queue.length;
  const hour = new Date().getHours();
  const greeting = hour < 11 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
  $('#dateLabel').textContent = date.toUpperCase();
  $('#greeting').textContent = `${greeting}！`;
  $('#homeDeckLabel').textContent = `· ${deckFor(homeDeckId).short || deckFor(homeDeckId).name}`;
  $('#heroDue').textContent = due;
  $('#dueBadge').textContent = due > 99 ? '99+' : due;
  $('#planNew').textContent = plan.fresh.length;
  $('#planReview').textContent = plan.reviews.length;
  $('#planNewDone').textContent = doneNewIds.size;
  $('#planReviewDone').textContent = doneReviewIds.size;
  $('#planRemaining').textContent = due;
  $('#planPercent').textContent = `${progress}%`;
  $('#planRing').style.setProperty('--value', `${progress * 3.6}deg`);
  $('#estimatedMinutes').textContent = plan.meta.estimateMinutes;
  $('#estimateBreakdown').textContent = plan.meta.pace.sampleSize
    ? `按你的速度：新词约 ${Math.round(plan.meta.pace.newSeconds)} 秒，复习约 ${Math.round(plan.meta.pace.reviewSeconds)} 秒/张。`
    : '先按新词 28 秒、复习 10 秒估算，使用后会自动校准。';
  $('#workloadHint').textContent = plan.meta.protectionActive
    ? `检测到 ${plan.meta.dueTotal} 张到期卡，已把今天的新词从 ${plan.meta.targetNew} 个调为 ${plan.meta.effectiveNew} 个。`
    : plan.meta.overdue
      ? `有 ${plan.meta.overdue} 张逾期卡，今天先复习，再完成 ${plan.meta.effectiveNew} 个新词。`
      : `复习优先，今天计划 ${plan.meta.effectiveNew} 个新词，预计 ${plan.meta.estimateMinutes} 分钟完成。`;
  const streak = getStreak();
  $('#sideStreak').textContent = `${streak} 天`;
  $('#homeStreak').textContent = streak;
  $('#profileLevel').textContent = levelName();
  $('#startStudyBtn').innerHTML = due ? '开始学习 <span>→</span>' : '再学一组 <span>→</span>';
  const examPlan = examStudyPlan();
  const examHome = $('#examPlanHome');
  if (examHome) {
    const showExamPlan = examPlan && !examPlan.expired;
    examHome.hidden = !showExamPlan;
    const deckLabel = deckFor(defaultDeckId()).short || deckFor(defaultDeckId()).name;
    if (showExamPlan) examHome.textContent = examPlan.remaining ? `考试倒计时 ${examPlan.days} 天 · 「${deckLabel}」建议每日新学 ${examPlan.recommended} 个` : `考试倒计时 ${examPlan.days} 天 · 「${deckLabel}」已完成`;
  }
  renderWeek();
  renderDeckCards();
}

function renderWeek() {
  const active = new Set(state.logs.map(log => log.date));
  const labels = ['日', '一', '二', '三', '四', '五', '六'];
  $('#weekDots').innerHTML = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(); date.setDate(date.getDate() - (6 - offset));
    const done = active.has(todayKey(date));
    return `<span class="week-day ${done ? 'done' : ''}"><i>${done ? '✓' : ''}</i>${labels[date.getDay()]}</span>`;
  }).join('');
}

function renderStudyDeckChoices() {
  const container = $('#studyDeckChoices');
  const choice = (deck, kind) => {
    const list = wordsForDeck(deck.id);
    const learned = list.filter(word => state.cards[word.id]?.reps).length;
    const percent = list.length ? Math.min(100, Math.round(learned / list.length * 100)) : 0;
    const orderValue = kaoyanStudyOrder();
    const orderOption = (value, text) => `<button type="button" class="mini-select-option" role="option" data-value="${value}" aria-selected="${orderValue === value}">${text}<svg class="mini-select-check" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg></button>`;
    const orderControl = deck.id === 'kaoyan-2752'
      ? `<div class="study-order-control"><span>学习顺序</span><div class="mini-select" data-order-select><button type="button" class="mini-select-btn" id="kaoyanOrderSelect" aria-haspopup="listbox" aria-expanded="false" aria-label="考研词卡学习顺序"><span data-order-label>${orderValue === 'alphabet' ? '字母 A–Z' : '词频顺序'}</span><svg class="mini-select-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5"/></svg></button><div class="mini-select-pop" role="listbox" aria-label="学习顺序" hidden>${orderOption('frequency', '词频顺序')}${orderOption('alphabet', '字母 A–Z')}</div></div><small>仅新词</small></div>`
      : '';
    const main = kind === 'study-choice-main';
    return `<article class="study-choice ${kind}"><div class="study-choice-content"><h2>${escapeHtml(deck.name)}</h2><div class="study-choice-count"><span>已学 <strong>${learned.toLocaleString()}</strong> / ${list.length.toLocaleString()}</span><span>${percent}%</span></div><div class="study-choice-progress" role="progressbar" aria-label="${escapeHtml(deck.name)}学习进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>${orderControl}</div><button class="${main ? 'primary-button' : 'secondary-button'} study-choice-button" data-start-deck="${escapeHtml(deck.id)}" aria-label="${main ? '学习全部词汇' : '开始学习'}：${escapeHtml(deck.name)}">${main ? '学习全部词汇' : '开始学习'} <span aria-hidden="true">→</span></button></article>`;
  };
  const parents = deckDefinitions.filter(deck => !deck.parentDeck);
  container.innerHTML = parents.map(parent => {
    const children = deckDefinitions.filter(deck => deck.parentDeck === parent.id);
    return `<section class="study-book"><div class="study-book-label">完整词书</div>${choice(parent, 'study-choice-main')}${children.length ? `<div class="study-subheading"><strong>按模块学习</strong><span>以下词单包含在上方词书中，学习进度共享</span></div><div class="study-subdecks">${children.map(deck => choice(deck, 'study-choice-sub')).join('')}</div>` : ''}</section>`;
  }).join('') + (state.customDecks.length ? `<section class="study-book"><div class="study-book-label">自建词书</div><div class="study-subdecks">${state.customDecks.map(deck => choice(deck, 'study-choice-sub')).join('')}</div></section>` : '');
  container.querySelectorAll('[data-start-deck]').forEach(button => button.addEventListener('click', () => route('study', { deckId: button.dataset.startDeck })));
  const orderSelect = $('[data-order-select]');
  if (orderSelect) {
    const trigger = $('.mini-select-btn', orderSelect);
    const pop = $('.mini-select-pop', orderSelect);
    const labelEl = $('[data-order-label]', orderSelect);
    const options = $$('.mini-select-option', orderSelect);
    const closeOrderSelect = (focusTrigger = false) => {
      orderSelect.classList.remove('open');
      pop.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (focusTrigger) trigger.focus();
    };
    const openOrderSelect = () => {
      orderSelect.classList.add('open');
      pop.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      (options.find(option => option.getAttribute('aria-selected') === 'true') || options[0])?.focus();
    };
    const applyOrder = value => {
      if (value === kaoyanStudyOrder()) return;
      state.settings.kaoyanOrder = value;
      persist();
      toast(value === 'alphabet' ? '考研词卡已切换为字母 A–Z 顺序' : '考研词卡已切换为词频顺序');
      labelEl.textContent = value === 'alphabet' ? '字母 A–Z' : '词频顺序';
      options.forEach(option => option.setAttribute('aria-selected', option.dataset.value === value ? 'true' : 'false'));
    };
    trigger.addEventListener('click', event => {
      event.stopPropagation();
      pop.hidden ? openOrderSelect() : closeOrderSelect();
    });
    options.forEach(option => option.addEventListener('click', event => {
      event.stopPropagation();
      applyOrder(option.dataset.value === 'alphabet' ? 'alphabet' : 'frequency');
      closeOrderSelect(true);
    }));
    orderSelect.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.stopPropagation(); closeOrderSelect(true); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      if (pop.hidden) { openOrderSelect(); return; }
      const index = options.indexOf(document.activeElement);
      const next = event.key === 'ArrowDown' ? (index + 1) % options.length : (index - 1 + options.length) % options.length;
      options[index === -1 ? 0 : next].focus();
    });
  }
}

function homeDeckList() {
  const activeId = resolvedSelectedDeckId();
  const selected = deckFor(activeId);
  const rest = [...deckDefinitions, ...state.customDecks].filter(deck => deck.id !== activeId);
  return [selected, ...rest].slice(0, 6);
}

function renderDeckCards() {
  const activeId = resolvedSelectedDeckId();
  $('#homeDecks').innerHTML = homeDeckList().map(deck => {
    const deckWords = wordsForDeck(deck.id);
    const learned = deckWords.filter(word => state.cards[word.id]?.reps).length;
    const pct = deckWords.length ? Math.round(learned / deckWords.length * 100) : 0;
    const active = deck.id === activeId;
    return `<button class="deck-card ${active ? 'is-selected' : ''}" style="--deck:${escapeHtml(deck.color)}" data-deck="${escapeHtml(deck.id)}" aria-pressed="${active}"><span class="deck-icon">${escapeHtml(deck.icon)}</span><span class="home-deck-info"><strong class="home-deck-name">${escapeHtml(deck.name)}</strong><span class="home-deck-size">${deckWords.length.toLocaleString()} 个词条${active ? ' · 当前' : ''}</span><span class="home-deck-bottom"><span class="deck-progress"><i style="width:${pct}%"></i></span><span class="home-deck-percent">${pct}% 已学</span></span></span><span class="home-deck-chevron" aria-hidden="true">›</span></button>`;
  }).join('');
  $$('.deck-card').forEach(card => card.addEventListener('click', () => route('study-select')));
}

function startStudy(deckId = defaultDeckId(), preferredWordId = '') {
  clearTimeout(studyAdvanceTimer);
  currentStudyMode = 'normal';
  currentStudyLabel = '';
  studySessionStartedAt = Date.now();
  lastRestPromptAt = studySessionStartedAt;
  lastRatingUndo = null;
  selectedDeck = deckId;
  state.selectedDeck = deckId;
  const plan = planFor(deckId);
  studyQueue = [...plan.queue];
  if (preferredWordId) {
    const preferred = wordsForDeck(deckId).find(word => word.id === preferredWordId && wordIsAvailable(word));
    if (preferred) studyQueue = [preferred, ...studyQueue.filter(word => word.id !== preferred.id)];
  }
  const reviewIds = new Set(plan.reviews.map(word => word.id));
  studyQueueKinds = new Map(studyQueue.map(word => [word.id, reviewIds.has(word.id) || state.cards[word.id]?.reps ? 'review' : 'new']));
  initialQueueSize = studyQueue.length;
  currentStudyIndex = 0;
  $('#studyDeckLabel').textContent = deckFor(deckId).name;
  saveCurrentStudySession();
  showCurrentCard();
  persist();
}

function saveCurrentStudySession() {
  return window.englishAnki.saveStudySession({
    deckId: selectedDeck,
    mode: currentStudyMode,
    label: currentStudyLabel,
    queue: studyQueue.map(word => word.id),
    index: currentStudyIndex,
    sessionStartedAt: studySessionStartedAt,
    lastRestPromptAt,
    savedAt: new Date().toISOString()
  });
}

function resetStudySessionState() {
  clearTimeout(studyAdvanceTimer);
  studyQueue = [];
  studyQueueKinds = new Map();
  currentStudyIndex = 0;
  initialQueueSize = 0;
  currentStudyMode = 'normal';
  currentStudyLabel = '';
  lastRatingUndo = null;
  window.englishAnki.clearStudySession?.();
}

function studyRemainingEstimate() {
  const pace = personalStudyPace();
  const repeatFactor = 1 + pace.againRate * .45;
  const remaining = studyQueue.slice(currentStudyIndex);
  const seconds = remaining.reduce((sum, word) => {
    const kind = studyQueueKinds.get(word.id) || (state.cards[word.id]?.reps ? 'review' : 'new');
    return sum + (kind === 'new' ? pace.newSeconds : pace.reviewSeconds) * repeatFactor;
  }, 0);
  return { remaining: remaining.length, seconds: Math.max(0, seconds) };
}

function updateStudyRhythm() {
  const status = $('#studyRhythmStatus');
  if (!status || currentRoute !== 'study') return;
  const estimate = studyRemainingEstimate();
  const minutes = Math.max(0, Math.ceil(estimate.seconds / 60));
  const end = new Date(Date.now() + estimate.seconds * 1000);
  const endLabel = end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  status.innerHTML = `<strong>${estimate.remaining}</strong><span>张剩余</span><i></i><strong>${minutes}</strong><span>分钟</span><small>约 ${endLabel} 完成</small>`;
  const enabled = state.settings.restReminderEnabled !== false;
  const interval = Math.max(10, Math.min(90, Number(state.settings.restReminderMinutes) || 25)) * 60 * 1000;
  if (enabled && studySessionStartedAt > 0 && lastRestPromptAt > 0 && !document.hidden && !$('.modal-backdrop.open') && Date.now() - lastRestPromptAt >= interval) openRestReminder();
}

function startRhythmTimer() {
  clearInterval(rhythmTimer);
  rhythmTimer = setInterval(updateStudyRhythm, 15000);
  updateStudyRhythm();
}

function openRestReminder() {
  lastRestPromptAt = Date.now();
  saveCurrentStudySession();
  const elapsed = Math.max(1, Math.round((Date.now() - studySessionStartedAt) / 60000));
  const estimate = studyRemainingEstimate();
  $('#restReminderCopy').textContent = `你已经连续学习约 ${elapsed} 分钟，本轮还剩 ${estimate.remaining} 张。短暂离开屏幕能帮助刚才的内容完成巩固。`;
  $('#breakCountdown').hidden = true;
  $('#restPromptActions').hidden = false;
  openModal('#restReminderModal');
}

function startBreak(minutes) {
  breakEndsAt = Date.now() + minutes * 60000;
  $('#restPromptActions').hidden = true;
  $('#breakCountdown').hidden = false;
  const tick = () => {
    const remaining = Math.max(0, breakEndsAt - Date.now());
    const mm = Math.floor(remaining / 60000);
    const ss = Math.ceil((remaining % 60000) / 1000);
    $('#breakCountdownValue').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    if (!remaining) endBreak();
  };
  clearInterval(breakTimer);
  breakTimer = setInterval(tick, 1000);
  tick();
}

function endBreak() {
  clearInterval(breakTimer);
  breakTimer = 0;
  breakEndsAt = 0;
  lastRestPromptAt = Date.now();
  closeModals();
  updateStudyRhythm();
}

function updateUndoControl() {
  const button = $('#undoRatingBtn');
  if (!button) return;
  button.disabled = !lastRatingUndo;
  button.classList.toggle('available', !!lastRatingUndo);
  button.setAttribute('aria-disabled', String(!lastRatingUndo));
  button.title = lastRatingUndo ? `撤销对 ${lastRatingUndo.wordLabel || '上一张卡'} 的评分` : '完成一次评分后可撤销';
}

let resumePending = null;

function formatSessionTime(iso) {
  if (!iso) return '';
  try {
    const time = new Date(iso);
    const now = new Date();
    const sameDay = time.toDateString() === now.toDateString();
    const hh = String(time.getHours()).padStart(2, '0');
    const mm = String(time.getMinutes()).padStart(2, '0');
    return sameDay ? `今天 ${hh}:${mm}` : `${time.getMonth() + 1}月${time.getDate()}日 ${hh}:${mm}`;
  } catch {
    return '';
  }
}

async function maybeStartStudy(deckId, wordId) {
  const deck = deckId || selectedDeck;
  try {
    const session = wordId ? null : await window.englishAnki.loadStudySession(deck);
    if (session && session.deckId === deck && Array.isArray(session.queue) && session.queue.length
        && Number.isInteger(session.index) && session.index >= 0 && session.index < session.queue.length) {
      const sourceWords = wordsForDeck(deck);
      const wordsById = new Map(sourceWords.map(word => [word.id, word]));
      const queue = session.queue.map(id => wordsById.get(id)).filter(Boolean);
      if (queue.length === session.queue.length) {
        resumePending = { session, deck, wordId, queue };
        const remain = session.queue.length - session.index;
        const when = formatSessionTime(session.savedAt);
        const sessionLabel = session.label || deckFor(deck).name;
        $('#resumeInfo').textContent = `上次学习「${sessionLabel}」还剩 ${remain} 张卡片${when ? `，保存于 ${when}` : ''}。`;
        openModal('#resumeModal');
        return;
      }
    }
  } catch {
    // 会话读取失败时直接开始新的学习
  }
  startStudy(deck, wordId);
}

function describeEmptyStudy(plan, completedCount) {
  const reasons = [];
  if (plan.meta.reviewDeferred) reasons.push(`还有 ${plan.meta.reviewDeferred} 张到期卡因每日复习上限暂未安排`);
  if (plan.meta.newQuotaDeferred) reasons.push(`还有 ${plan.meta.newQuotaDeferred} 个新词受每日新词上限影响`);
  if (plan.meta.deferredNew) reasons.push(`还有 ${plan.meta.deferredNew} 个新词受时间预算或负荷保护影响`);
  if (plan.queue.length) reasons.push(`目前另有 ${plan.queue.length} 张卡可以继续学习`);
  return {
    title: completedCount ? '本轮学习完成' : '当前没有安排学习卡片',
    detail: reasons.length ? `${reasons.join('；')}。` : '当前词单暂时没有可安排的卡片，到期后会自动加入复习。'
  };
}

function showCurrentCard() {
  updateUndoControl();
  updateStudyRhythm();
  if (!studyQueue.length || currentStudyIndex >= studyQueue.length) {
    $('#wordCard').style.display = 'none';
    $('#reviewActions').style.display = 'none';
    $('#studyEmpty').classList.add('show');
    const message = describeEmptyStudy(planFor(selectedDeck), initialQueueSize);
    $('#studyEmpty h2').textContent = message.title;
    $('#studyEmpty p').textContent = message.detail;
    $('#studyProgressText').textContent = `${initialQueueSize} / ${initialQueueSize}`;
    $('#studyProgressBar').style.width = initialQueueSize ? '100%' : '0%';
    renderHome();
    return;
  }
  $('#wordCard').style.display = '';
  $('#reviewActions').style.display = '';
  $('#studyEmpty').classList.remove('show');
  const word = studyQueue[currentStudyIndex];
  const card = state.cards[word.id];
  schedules = window.englishAnki.schedule(card || null, {
    requestRetention: state.settings.desiredRetention,
    maximumInterval: state.settings.maximumInterval,
    weights: state.fsrsProfile?.weights
  });
  ratingLocked = false;
  revealedAnswerPanels = new Set();
  $('#wordCard').className = 'word-card revealed';
  $('#scenePanel').classList.remove('visual-revealed');
  ['keywordLinkPanel', 'scenePanel', 'keywordScenePanel'].forEach(id => {
    const panel = $('#' + id);
    if (!panel) return;
    panel.classList.remove('panel-revealed');
    panel.setAttribute('aria-expanded', 'false');
    const labels = {
      keywordLinkPanel: '查看释义与熟词记忆链',
      scenePanel: '查看单词场景插画',
      keywordScenePanel: '查看熟词联想句'
    };
    panel.setAttribute('aria-label', labels[id]);
    panel.querySelectorAll('.panel-body, .memory-scene').forEach(body => body.setAttribute('aria-hidden', 'true'));
  });
  const detail = wordDetail(word);
  const scenePanel = $('#scenePanel');
  const sentencePanel = $('#keywordScenePanel');
  scenePanel.hidden = detail.basic || detail.story?.textOnly || false;
  sentencePanel.hidden = detail.basic || false;
  $('#wordCard').classList.toggle('without-illustration', scenePanel.hidden);
  $('#wordCard .visual-tab').hidden = scenePanel.hidden;
  renderKeywordLink(word, detail);
  const anchorWord = String(currentKeywordLink?.word || '').trim();
  renderTargetWord(word.word, anchorWord);
  fitWordWidth();
  $('#wordDepthBack').textContent = word.word;
  $('#wordDepthMid').textContent = word.word;
  const related = detail.basic ? [] : anchorWord && anchorWord.toLowerCase() !== String(word.word).toLowerCase()
    ? [anchorWord]
    : relatedWordsFor(word).slice(0, 1);
  $('#relatedCloud').innerHTML = related.map((item, index) => renderRelatedWord(item, word, index, { alternateValue: word.word })).join('');
  $('#word3dStage').classList.toggle('has-related', related.length > 0);
  centerRelatedPill();
  $('#phonetic').textContent = word.phonetic || '/ — /';
  $('#levelTag').textContent = word.tierName || deckFor(word.deckId).short;
  $('#meaning').textContent = [word.pos, word.meaning].filter(Boolean).join(' ');
  $('#morphStrip').innerHTML = visualChunks(word.word).map((chunk, index) => `<span class="morph-letter" style="--delay:${index * .22}s">${escapeHtml(chunk)}</span>${index < visualChunks(word.word).length - 1 ? '<b>·</b>' : ''}`).join('') + '<i>∞</i>';
  $('#exampleSentence').innerHTML = detail.mnemonic?.html || detail.example || '';
  $('#cardStatus').textContent = detail.story ? 'STORY · 已审核' : (card?.reps ? `FSRS · 第 ${card.reps + 1} 次` : 'NEW · 新学');
  const completed = Math.min(currentStudyIndex, initialQueueSize);
  $('#wordIndex').textContent = `${String(completed + 1).padStart(2, '0')} / ${String(initialQueueSize).padStart(2, '0')}`;
  const kind = studyQueueKinds.get(word.id) || (card?.reps ? 'review' : 'new');
  const kindTotal = [...studyQueueKinds.values()].filter(value => value === kind).length;
  const kindSeen = new Set(studyQueue
    .slice(0, currentStudyIndex + 1)
    .filter(item => (studyQueueKinds.get(item.id) || kind) === kind)
    .map(item => item.id)).size;
  $('#cardKindLabel').textContent = `${kind === 'review' ? '复习' : '新词'} ${kindSeen}/${kindTotal}`;
  $('#studyProgressText').textContent = `${completed} / ${initialQueueSize}`;
  $('#studyProgressBar').style.width = `${initialQueueSize ? completed / initialQueueSize * 100 : 0}%`;
  $('#cardSerial').textContent = `NO. ${String(word.number || completed + 1).padStart(4, '0')}`;
  updateIntervals();
  syncReviewGate();
  cardShownAt = Date.now();
  if (state.settings.autoSpeak) setTimeout(() => speak(word.word), 250);
}

function renderKeywordLink(word, detail) {
  currentKeywordLink = detail.basic ? null : detail.keyword || keywordLinkFor(word);
  $('#memory').textContent = detail.memory;
  if ($('#scenePanel').hidden) {
    $('#memoryScene').replaceChildren();
    return;
  }
  $('#memoryScene').innerHTML = detail.story
    ? storySceneSvg(word, detail.story)
    : sceneSvg(word, detail.icon, currentKeywordLink, detail.scene, detail.mnemonic);
  if (detail.scene) {
    const script = [detail.scene.subject, detail.scene.action, detail.scene.result].filter(Boolean).join('；');
    $('#memoryScene').insertAdjacentHTML('beforeend', `<p class="scene-script">${escapeHtml(script)}</p>`);
  }
  $('#memoryScene').insertAdjacentHTML('beforeend', '<div class="scene-lock" id="sceneLock" aria-hidden="true"><span>IMAGE HINT · 点击查看 …</span></div>');
  if (detail.story) {
    bindStoryImageFallback();
    preloadUpcomingStoryImages();
  }
}

function revealStudyPanel(panel) {
  if (panel.classList.contains('panel-revealed')) return;
  const wasComplete = allAnswersRevealed();
  panel.classList.add('panel-revealed');
  panel.setAttribute('aria-expanded', 'true');
  panel.setAttribute('aria-label', `${panel.getAttribute('aria-label').replace(/^查看/, '')}，已展开`);
  panel.querySelectorAll('.panel-body, .memory-scene').forEach(body => body.setAttribute('aria-hidden', 'false'));
  if (panel.classList.contains('scene-panel')) panel.classList.add('visual-revealed');
  if (panel.id) revealedAnswerPanels.add(panel.id);
  if (!wasComplete && allAnswersRevealed()) {
    $('#wordCard').classList.add('reveal-burst');
    setTimeout(() => $('#wordCard').classList.remove('reveal-burst'), 500);
    emitSparks();
    centerRelatedPill();
  }
  syncReviewGate();
}

function allAnswersRevealed() {
  return !nextRevealPanel();
}

function nextRevealPanel() {
  return revealOrder.find(id => !$('#' + id).hidden && !revealedAnswerPanels.has(id));
}

function updateRevealHint() {
  const hint = $('#revealHint');
  if (!hint) return;
  const names = { scenePanel: '图像', keywordLinkPanel: '释义', keywordScenePanel: '联想句' };
  if (allAnswersRevealed()) {
    hint.textContent = '答案已揭晓，可以评分了';
    return;
  }
  const next = nextRevealPanel();
  hint.textContent = `按空格查看${names[next] || '答案'}`;
}

function syncReviewGate() {
  const enabled = allAnswersRevealed();
  $('#reviewActions').classList.toggle('enabled', enabled);
  $$('.rating-button').forEach(button => {
    button.disabled = !enabled;
    button.setAttribute('aria-disabled', String(!enabled));
  });
  updateRevealHint();
}

function advanceReveal() {
  if (allAnswersRevealed()) return;
  const next = nextRevealPanel();
  const panel = $('#' + next);
  if (panel) revealStudyPanel(panel);
}

// 返回重新插回本轮队列的偏移；0 表示这张卡本轮不再出现（间隔已超过当天内的学习步）。
function requeueOffsetForRating(rating, card) {
  if (rating === 'again') return 4;
  if (Number(card?.scheduled_days) !== 0) return 0;
  if (rating === 'hard') return 7;
  if (rating === 'good' && card?.state === 1) return 10;
  return 0;
}

function rateCard(rating) {
  if (ratingLocked || !studyQueue.length || !schedules?.[rating] || !allAnswersRevealed()) return;
  ratingLocked = true;
  $('#reviewActions').classList.remove('enabled');
  $$('.rating-button').forEach(button => {
    button.disabled = true;
    button.setAttribute('aria-disabled', 'true');
  });
  $('#wordCard').classList.add(`card-leave-${rating}`);
  const word = studyQueue[currentStudyIndex];
  const beforeCard = serializableSnapshot(state.cards[word.id]);
  lastRatingUndo = {
    wordId: word.id,
    wordLabel: word.word,
    cardBefore: beforeCard,
    logLengthBefore: state.logs.length,
    queueBefore: studyQueue.map(item => item.id),
    queueKindsBefore: [...studyQueueKinds.entries()],
    indexBefore: currentStudyIndex,
    initialQueueSizeBefore: initialQueueSize,
    modeBefore: currentStudyMode,
    labelBefore: currentStudyLabel,
    keywordKey: null,
    keywordStatsBefore: null
  };
  const wasNew = !beforeCard?.reps;
  const elapsedMs = Math.max(500, Date.now() - cardShownAt);
  const reviewedAt = new Date().toISOString();
  const reviewSchedules = window.englishAnki.schedule(state.cards[word.id] || null, {
    requestRetention: state.settings.desiredRetention,
    maximumInterval: state.settings.maximumInterval,
    weights: state.fsrsProfile?.weights
  }, reviewedAt);
  const afterCard = serializableSnapshot(reviewSchedules[rating].card);
  state.cards[word.id] = afterCard;
  state.logs.push({
    schemaVersion: 2,
    date: todayKey(),
    timestamp: reviewedAt,
    reviewedAt,
    wordId: word.id,
    deckId: word.deckId,
    rating,
    ratingValue: { again: 1, hard: 2, good: 3, easy: 4 }[rating],
    isNew: wasNew,
    elapsedMs,
    responseTimeMs: elapsedMs,
    beforeCard,
    afterCard,
    fsrsLog: serializableSnapshot(reviewSchedules[rating].log),
    scheduledDays: afterCard?.scheduled_days ?? null,
    nextDue: afterCard?.due || null,
    anchorWord: currentKeywordLink?.word || null
  });
  if (currentKeywordLink?.word) {
    const keywordKey = `${word.id}:${String(currentKeywordLink.word).toLowerCase()}`;
    lastRatingUndo.keywordKey = keywordKey;
    lastRatingUndo.keywordStatsBefore = serializableSnapshot(state.keywordStats[keywordKey]);
    const previous = state.keywordStats[keywordKey] || { attempts: 0, success: 0, avgElapsedMs: 0 };
    const result = { again: 0, hard: .35, good: .82, easy: 1 }[rating] ?? 0;
    state.keywordStats[keywordKey] = {
      attempts: previous.attempts + 1,
      success: previous.success + result,
      avgElapsedMs: previous.attempts ? Math.round((previous.avgElapsedMs * previous.attempts + elapsedMs) / (previous.attempts + 1)) : elapsedMs,
      lastRating: rating,
      updatedAt: new Date().toISOString()
    };
  }
  keywordFamiliarityCache.clear();
  const requeueOffset = requeueOffsetForRating(rating, afterCard);
  if (requeueOffset) {
    const insertAt = Math.min(studyQueue.length, currentStudyIndex + requeueOffset);
    studyQueue.splice(insertAt, 0, word);
  }
  initialQueueSize = Math.max(initialQueueSize, studyQueue.length);
  currentStudyIndex += 1;
  persist();
  saveCurrentStudySession();
  updateUndoControl();
  clearTimeout(studyAdvanceTimer);
  studyAdvanceTimer = setTimeout(showCurrentCard, 330);
}

function undoLastRating() {
  if (!lastRatingUndo) return;
  clearTimeout(studyAdvanceTimer);
  const snapshot = lastRatingUndo;
  const wordsById = new Map(allWords().map(word => [word.id, word]));
  const restoredQueue = snapshot.queueBefore.map(id => wordsById.get(id)).filter(Boolean);
  if (restoredQueue.length !== snapshot.queueBefore.length) {
    toast('无法撤销：原词库内容已经发生变化');
    return;
  }
  if (snapshot.cardBefore) state.cards[snapshot.wordId] = snapshot.cardBefore;
  else delete state.cards[snapshot.wordId];
  state.logs = state.logs.slice(0, snapshot.logLengthBefore);
  if (snapshot.keywordKey) {
    if (snapshot.keywordStatsBefore) state.keywordStats[snapshot.keywordKey] = snapshot.keywordStatsBefore;
    else delete state.keywordStats[snapshot.keywordKey];
  }
  studyQueue = restoredQueue;
  studyQueueKinds = new Map(snapshot.queueKindsBefore || []);
  currentStudyIndex = snapshot.indexBefore;
  initialQueueSize = snapshot.initialQueueSizeBefore ?? initialQueueSize;
  currentStudyMode = snapshot.modeBefore || 'normal';
  currentStudyLabel = snapshot.labelBefore || '';
  lastRatingUndo = null;
  keywordFamiliarityCache.clear();
  persist();
  saveCurrentStudySession();
  showCurrentCard();
  toast(`已撤销「${snapshot.wordLabel}」的上一次评分`);
}

function emitSparks() {
  const rect = $('#wordCard').getBoundingClientRect();
  const centerX = rect.left + rect.width * .55;
  const centerY = rect.top + rect.height * .48;
  Array.from({ length: 10 }, (_, index) => {
    const spark = document.createElement('i');
    spark.className = 'spark';
    const angle = Math.PI * 2 * index / 10;
    const distance = 35 + (index % 3) * 18;
    spark.style.left = `${centerX}px`; spark.style.top = `${centerY}px`;
    spark.style.setProperty('--sx', `${Math.cos(angle) * distance}px`);
    spark.style.setProperty('--sy', `${Math.sin(angle) * distance}px`);
    document.body.appendChild(spark);
    setTimeout(() => spark.remove(), 700);
  });
}

function updateIntervals() {
  const ids = { again: 'againInterval', hard: 'hardInterval', good: 'goodInterval', easy: 'easyInterval' };
  Object.entries(ids).forEach(([rating, id]) => {
    const due = schedules?.[rating]?.card?.due;
    $("#" + id).textContent = due ? formatInterval(new Date(due).getTime() - Date.now()) : '—';
  });
}

function formatInterval(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} 分钟后`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时后`;
  const days = Math.round(hours / 24);
  if (days < 31) return days === 1 ? '明天' : `${days} 天后`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} 个月后`;
  return `${(days / 365).toFixed(1)} 年后`;
}

function wordDetail(word) {
  const story = memoryStories.get(word.id);
  if (story) {
    const effectiveStory = word.example ? { ...story, sentence: word.example } : story;
    const detail = formalStoryDetail(word, effectiveStory);
    if (word.memory) detail.memory = word.memory;
    return detail;
  }
  if (word.deckId === 'kaoyan-2752') {
    return { basic: true, memory: word.memory || '朗读单词，回想释义，再给自己评分。' };
  }
  const key = word.word.toLowerCase().split(/[\/\s]/)[0].replace(/[^a-z-]/g, '');
  const keyword = keywordLinkFor(word);
  const mnemonic = keywordMnemonicFor(word, keyword);
  if (curated[key]) return { ...curated[key], keyword, mnemonic, memory: `${keyword.bridge}｜词形补强：${curated[key].memory}` };
  const lower = key.toLowerCase();
  const prefix = affixes.find(([part]) => lower.startsWith(part) && lower.length > part.length + 2);
  const suffix = [...affixes].reverse().find(([part]) => lower.endsWith(part) && lower.length > part.length + 2);
  const parts = [];
  if (prefix) parts.push(`${prefix[0]}（${prefix[1]}）`);
  if (suffix && suffix !== prefix) parts.push(`${suffix[0]}（${suffix[1]}）`);
  const chunks = visualChunks(key);
  const memory = word.memory || (parts.length
    ? `${parts.join(' + ')}；抓住词形，再把它钩到“${shortMeaning(word.meaning)}”`
    : `把拼写切成 ${chunks.join(' · ')}，边读边在脑中看到“${shortMeaning(word.meaning)}”`);
  const icon = chooseIcon(word);
  return {
    memory: `${keyword.bridge}｜词形补强：${memory}`,
    keyword,
    mnemonic,
    icon,
    example: word.example ? escapeHtml(word.example).replace(new RegExp(`\\b${key}\\b`, 'i'), match => `<strong>${match}</strong>`) : `看到“${escapeHtml(shortMeaning(word.meaning))}”，先主动说出 <strong>${escapeHtml(word.word)}</strong>。`,
    zh: word.zh || `读音 ${word.phonetic || '—'} · 拼写节奏 ${chunks.join(' · ')}`
  };
}

function storyTokenMatch(sentence, token) {
  const escaped = String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z])${escaped}(?![a-z])`, 'i').exec(sentence);
}

function glossFor(text, limit = 10) {
  const source = String(text || '').split(/[，,；;\/]/)[0].replace(/[（(][^）)]*[）)]/g, '').trim();
  return source.slice(0, limit);
}

function storySentenceHtml(story, targetMeaning) {
  const tokens = [
    ['anchor', String(story.anchor || ''), glossFor(story.anchorMeaning)],
    ['target', String(story.word || ''), glossFor(story.targetSense || targetMeaning)]
  ].filter(([, token]) => token);
  const source = String(story.sentence || '');
  const matches = tokens.map(([role, token, gloss]) => {
    const match = storyTokenMatch(source, token);
    return match ? { role, token: match[0], gloss, index: match.index } : null;
  }).filter(Boolean).sort((a, b) => a.index - b.index);
  let cursor = 0;
  let html = '';
  matches.forEach(match => {
    html += escapeHtml(source.slice(cursor, match.index));
    html += `<strong class="mnemonic-word mnemonic-${match.role}">${escapeHtml(match.token)}</strong>`;
    const before = source.slice(0, match.index);
    const after = source.slice(match.index + match.token.length);
    const alreadyGlossed = /[（(]$/.test(before) || /^\s*[（(]/.test(after);
    if (match.gloss && !alreadyGlossed) html += `<small class="scene-inline-gloss">（${escapeHtml(match.gloss)}）</small>`;
    cursor = match.index + match.token.length;
  });
  return html + escapeHtml(source.slice(cursor));
}

function formalStoryDetail(word, story) {
  const anchorMeaning = story.anchorMeaning || '熟词';
  const targetMeaning = shortMeaning(story.targetSense || word.meaning);
  const reason = String(story.review?.reason || '').trim();
  const memory = /[\u4e00-\u9fff]/.test(reason)
    ? reason
    : `熟词 ${story.anchor}（${glossFor(story.anchorMeaning) || '已认识'}）→ 生词 ${story.word}（${glossFor(story.targetSense || targetMeaning) || '要学习'}）。先把两个词放进同一幅画面，再读下面的联想句。`;
  return {
    story,
    icon: story.scene?.props?.[0]?.[1] || '◆',
    keyword: {
      word: story.anchor,
      meaning: anchorMeaning,
      icon: story.scene?.props?.[0]?.[1] || '◆',
      bridge: story.review?.reason || ''
    },
    memory,
    mnemonic: {
      plain: story.sentence,
      html: storySentenceHtml(story, targetMeaning),
      linkHtml: `<span class="mnemonic-link-label">熟词</span><strong class="mnemonic-word mnemonic-anchor">${escapeHtml(story.anchor)}</strong><small>（${escapeHtml(anchorMeaning)}）</small><i>→</i><span class="mnemonic-link-label">生词</span><strong class="mnemonic-word mnemonic-target">${escapeHtml(story.word)}</strong><small>（${escapeHtml(targetMeaning)}）</small>`
    }
  };
}

// 3.0 only loads approved WebP scenes by card ID; legacy handwritten SVG scenes were removed.

function storySceneSvg(word, story) {
  const props = Array.isArray(story.scene?.props) ? story.scene.props : [];
  const start = props[0] || ['', '', 36, 50];
  const end = props[2] || props[1] || ['', '', 64, 50];
  const hash = stableHash(`${word.id}:${story.storyKey || word.word}`);
  const fromX = Math.round((50 - Number(start[2] || 50)) * .13);
  const fromY = Math.round((50 - Number(start[3] || 50)) * .08);
  const toX = Math.round((50 - Number(end[2] || 50)) * .13);
  const toY = Math.round((50 - Number(end[3] || 50)) * .08);
  const fromScale = (1.025 + (hash % 5) * .004).toFixed(3);
  const toScale = (1.065 + (hash % 7) * .004).toFixed(3);
  const duration = (6 + (hash % 9) * .08).toFixed(2);
  const file = story.illustration?.file || `./assets/memory-scenes/${word.baseWordId || word.id}.webp`;
  const style = `--art-from-x:${fromX}px;--art-from-y:${fromY}px;--art-to-x:${toX}px;--art-to-y:${toY}px;--art-from-scale:${fromScale};--art-to-scale:${toScale};--art-duration:${duration}s`;
  return `<img class="story-illustration" src="${escapeHtml(file)}" alt="${escapeHtml(story.sentence)}" decoding="async" fetchpriority="high" style="${style}"><div class="story-image-error" hidden><span>插画资源待补齐</span><small>${escapeHtml(word.word)}</small></div>`;
}

function bindStoryImageFallback() {
  const image = $('#memoryScene .story-illustration');
  const fallback = $('#memoryScene .story-image-error');
  if (!image || !fallback) return;
  image.addEventListener('error', () => {
    image.hidden = true;
    fallback.hidden = false;
  }, { once: true });
}

function preloadUpcomingStoryImages() {
  const preloadCount = performanceProfile.lite ? 1 : 2;
  for (let offset = 1; offset <= preloadCount; offset += 1) {
    const nextWord = studyQueue[currentStudyIndex + offset];
    const nextStory = nextWord ? memoryStories.get(nextWord.id) : null;
    if (!nextWord || !nextStory || nextStory.textOnly) continue;
    const image = new Image();
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.decoding = 'async';
    image.src = nextStory.illustration?.file || `./assets/memory-scenes/${nextWord.baseWordId || nextWord.id}.webp`;
  }
}

function visualChunks(word) {
  if (!word) return ['word'];
  const clean = word.replace(/[^a-zA-Z-]/g, '');
  const pieces = clean.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?=[^aeiouy]|$))?/gi) || [clean];
  return pieces.map(piece => piece.toLowerCase()).filter(Boolean).slice(0, 5);
}

const curatedRelatedWords = {
  a: ['an'], an: ['a'], am: ['p.m.'], pm: ['a.m.'], abandon: ['abandoned'], ability: ['able'], able: ['ability'],
  discrete: ['discreet'], accept: ['except'], affect: ['effect'], adapt: ['adopt'], advice: ['advise'],
  aloud: ['allowed'], access: ['assess'], breath: ['breathe'], complement: ['compliment'], desert: ['dessert'],
  economic: ['economical'], loose: ['lose'], principal: ['principle'], quiet: ['quite'], rise: ['raise'], sensible: ['sensitive']
};

const relatedWordGlosses = {
  abandoned: { phonetic: '/əˈbændənd/', pos: 'adj.', meaning: '被遗弃的，废弃的', tierName: '词族关联' },
  ability: { phonetic: '/əˈbɪləti/', pos: 'n.', meaning: '能力，才能', tierName: '词族关联' },
  allowed: { phonetic: '/əˈlaʊd/', pos: 'adj.', meaning: '被允许的，准许的', tierName: '近音词' },
  compliment: { phonetic: '/ˈkɒmplɪmənt/', pos: 'n./v.', meaning: '赞美，称赞', tierName: '近形词' },
  discreet: { phonetic: '/dɪˈskriːt/', pos: 'adj.', meaning: '谨慎的，审慎的', tierName: '近形词' },
  economical: { phonetic: '/ˌiːkəˈnɒmɪk(ə)l/', pos: 'adj.', meaning: '经济的，节俭的', tierName: '词族关联' }
};

function wordDistance(left, right) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = row[0]; row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[right.length];
}

const keywordOverrides = {
  a: { word: 'one', phonetic: '/wʌn/', pos: 'num.', meaning: '一个', icon: '①', level: '直接概念', scene: '把字母 a 看成物品前的一枚“1”号标签：a 表示一个，放在辅音音素前。' },
  an: { word: 'one', phonetic: '/wʌn/', pos: 'num.', meaning: '一个', icon: '①', level: '直接概念', scene: '把 an 看成物品前的一枚“1”号标签：an 表示一个，放在元音音素前，n 像连接下一词的小钩子。' },
  abandon: { word: 'band', phonetic: '/bænd/', pos: 'n.', meaning: '乐队', icon: '🎸', level: '小学', scene: '一支 band 乐队被赶出舞台，所有人转身离开；把“离开舞台”锁定为 abandon＝抛弃、遗弃。' },
  abstract: { word: 'tract', phonetic: '/trækt/', pos: 'n.', meaning: '一片土地', icon: '🧩', level: '基础熟词', scene: '从一片 tract 土地上把具体物体全部抽走，只剩概念轮廓；abstract 就是“抽象的”。' },
  accurate: { word: 'rate', phonetic: '/reɪt/', pos: 'n.', meaning: '比率，速度', icon: '🎯', level: '基础熟词', scene: '把 rate 表盘的指针调到唯一正确的刻度，画面锁定 accurate＝准确的。' },
  acquire: { word: 'quire', phonetic: '/kwaɪə/', pos: 'n.', meaning: '一刀纸', icon: '📄', level: '高频熟词', scene: '主动寻找并拿到一刀 quire 纸，把“拿到手”锁定为 acquire＝获得。' },
  approach: { word: 'coach', phonetic: '/kəʊtʃ/', pos: 'n.', meaning: '教练', icon: '🚶', level: '小学', scene: 'coach 教练一步步走近你，距离不断缩短；approach 就是接近。' },
  available: { word: 'able', phonetic: '/ˈeɪbəl/', pos: 'adj.', meaning: '能够的', icon: '🟢', level: '小学', scene: '看到 able 就想到“能够拿来用”，把可用状态锁定为 available。' },
  benefit: { word: 'fit', phonetic: '/fɪt/', pos: 'adj.', meaning: '健康的，合适的', icon: '🌱', level: '小学', scene: '运动让身体 fit，立刻得到好处；benefit 就是益处、使受益。' },
  maintain: { word: 'main', phonetic: '/meɪn/', pos: 'adj.', meaning: '主要的', icon: '🤲', level: '小学', scene: '用双手一直托住 main 主体不让它掉下，锁定 maintain＝维持、保持。' },
  starve: { word: 'star', phonetic: '/stɑːr/', pos: 'n.', meaning: '星，恒星，明星，名角', icon: '⭐', level: '小学', scene: '一颗 star 饿得只剩最后一点光，画面锁定 starve＝挨饿。' },
  withdraw: { word: 'draw', phonetic: '/drɔː/', pos: 'v.', meaning: '拉，拖，画', icon: '↩', level: '小学', scene: '把 draw 出去的东西向后拉回来，锁定 withdraw＝撤回、取出。' }
};

const basicKeywordBank = [
  ['air', '/eə/', 'n.', '空气', '💨'], ['arm', '/ɑːm/', 'n.', '手臂', '💪'], ['band', '/bænd/', 'n.', '乐队', '🎸'],
  ['book', '/bʊk/', 'n.', '书', '📘'], ['car', '/kɑː/', 'n.', '汽车', '🚗'], ['cat', '/kæt/', 'n.', '猫', '🐈'],
  ['day', '/deɪ/', 'n.', '一天', '☀️'], ['dog', '/dɒɡ/', 'n.', '狗', '🐕'], ['door', '/dɔː/', 'n.', '门', '🚪'],
  ['face', '/feɪs/', 'n.', '脸', '🙂'], ['fire', '/faɪə/', 'n.', '火', '🔥'], ['fit', '/fɪt/', 'adj.', '健康的，合适的', '🏃'],
  ['food', '/fuːd/', 'n.', '食物', '🍎'], ['hand', '/hænd/', 'n.', '手', '✋'], ['head', '/hed/', 'n.', '头', '🧠'],
  ['home', '/həʊm/', 'n.', '家', '🏠'], ['house', '/haʊs/', 'n.', '房子', '🏡'], ['light', '/laɪt/', 'n.', '光', '💡'],
  ['line', '/laɪn/', 'n.', '线', '➖'], ['man', '/mæn/', 'n.', '男人', '👤'], ['map', '/mæp/', 'n.', '地图', '🗺️'],
  ['moon', '/muːn/', 'n.', '月亮', '🌙'], ['one', '/wʌn/', 'num.', '一个', '①'], ['plan', '/plæn/', 'n.', '计划', '📋'], ['play', '/pleɪ/', 'v.', '玩，演奏', '🎮'],
  ['rain', '/reɪn/', 'n.', '雨', '🌧️'], ['run', '/rʌn/', 'v.', '跑', '🏃'], ['star', '/stɑː/', 'n.', '星，明星', '⭐'],
  ['sun', '/sʌn/', 'n.', '太阳', '☀️'], ['time', '/taɪm/', 'n.', '时间', '⏰'], ['train', '/treɪn/', 'n.', '火车', '🚆'],
  ['tree', '/triː/', 'n.', '树', '🌳'], ['water', '/ˈwɔːtə/', 'n.', '水', '💧'], ['work', '/wɜːk/', 'v.', '工作', '🛠️']
].map(([word, phonetic, pos, meaning, icon]) => ({ id: `keyword-${word}`, word, phonetic, pos, meaning, icon, tier: 0, keywordBase: true }));

function soundSkeleton(value) {
  return String(value || '').toLowerCase().replace(/ph/g, 'f').replace(/gh/g, 'g').replace(/qu/g, 'kw').replace(/ck/g, 'k').replace(/c(?=[aou])/g, 'k').replace(/c/g, 's').replace(/x/g, 'ks').replace(/e$/, '').replace(/[aeiouy]+/g, 'a').replace(/(.)\1+/g, '$1').replace(/[^a-z]/g, '');
}

function commonEdgeLength(left, right, fromEnd = false) {
  const a = fromEnd ? [...left].reverse().join('') : left;
  const b = fromEnd ? [...right].reverse().join('') : right;
  let count = 0;
  while (count < Math.min(a.length, b.length) && a[count] === b[count]) count += 1;
  return count;
}

function keywordFamiliarity(candidate) {
  const key = String(candidate.word || '').toLowerCase().replace(/[^a-z]/g, '');
  const cached = keywordFamiliarityCache.get(key);
  if (cached !== undefined) return cached;
  if (state?.keywordProfile?.rejected?.[key]) return -Infinity;
  const confirmed = state?.keywordProfile?.known?.[key] ? 1.65 : 0;
  if (candidate.keywordBase) {
    const score = 1.15 + confirmed;
    keywordFamiliarityCache.set(key, score);
    return score;
  }
  const card = state?.cards?.[candidate.id];
  const recent = (state?.logs || []).filter(log => log.wordId === candidate.id).slice(-4);
  const ratingScore = recent.reduce((sum, log) => sum + ({ again: -.3, hard: .05, good: .3, easy: .45 }[log.rating] || 0), 0);
  const learned = card?.reps ? Math.min(1.35, .55 + Math.log2(card.reps + 1) * .28 + Math.min(.35, (card.stability || 0) / 30)) : 0;
  const basic = candidate.tier === 0 ? .82 : candidate.tier === 1 ? .28 : 0;
  const score = learned + basic + ratingScore + confirmed;
  keywordFamiliarityCache.set(key, score);
  return score;
}

function keywordCandidateAllowed(candidate, targetWord) {
  const key = String(candidate.word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!key || state?.keywordProfile?.rejected?.[key]) return false;
  const swapped = state?.keywordProfile?.swaps?.[targetWord.id] || [];
  if (swapped.includes(key)) return false;
  if (candidate.keywordBase || state?.keywordProfile?.known?.[key] || state?.cards?.[candidate.id]?.reps) return true;
  return candidate.tier === 0 && key.length <= 7;
}

function keywordCandidateMetrics(targetWord, candidate) {
  const target = String(targetWord?.word || targetWord || '').toLowerCase().replace(/[^a-z]/g, '');
  const anchor = String(candidate.word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!anchor || anchor === target || anchor.length < 3 || anchor.length > 10) return null;
  const familiarityRaw = keywordFamiliarity(candidate);
  if (!Number.isFinite(familiarityRaw)) return null;
  const prefix = commonEdgeLength(target, anchor);
  const suffix = commonEdgeLength(target, anchor, true);
  const targetContains = target.includes(anchor);
  const anchorContains = anchor.includes(target);
  let sliceDistance = Math.max(target.length, anchor.length);
  const width = Math.min(target.length, anchor.length);
  for (let index = 0; index <= Math.max(0, target.length - width); index += 1) {
    sliceDistance = Math.min(sliceDistance, wordDistance(target.slice(index, index + width), anchor.slice(0, width)));
  }
  const editSimilarity = Math.max(0, 1 - sliceDistance / Math.max(3, width));
  const shape = Math.min(100, Math.round(
    (targetContains ? 62 : anchorContains ? 42 : 0) +
    Math.min(18, prefix * 5) + Math.min(10, suffix * 3) + editSimilarity * 34
  ));
  const targetSound = soundSkeleton(target);
  const anchorSound = soundSkeleton(anchor);
  const soundSimilarity = Math.max(0, 1 - wordDistance(targetSound, anchorSound) / Math.max(3, targetSound.length, anchorSound.length));
  const sound = Math.min(100, Math.round(soundSimilarity * 100));
  const familiarity = Math.max(0, Math.min(100, Math.round((familiarityRaw + .2) / 3.2 * 100)));
  const statKey = `${targetWord?.id || ''}:${anchor}`;
  const stat = state?.keywordStats?.[statKey];
  const history = stat?.attempts ? Math.round(stat.success / stat.attempts * 100) : 50;
  const confusionPenalty = Math.min(35,
    (stat?.lastRating === 'again' ? 16 : stat?.lastRating === 'hard' ? 7 : 0) +
    (stat?.avgElapsedMs > 15000 ? 9 : stat?.avgElapsedMs > 9000 ? 4 : 0)
  );
  const vividness = memoryCategoryFor(candidate).id === 'abstract' ? 35 : 78;
  const curatedBonus = candidate.curatedOverride ? 9 : 0;
  const total = Math.max(0, Math.min(100, Math.round(
    shape * .35 + sound * .23 + familiarity * .26 + history * .1 + vividness * .06 + curatedBonus - confusionPenalty
  )));
  const relationHint = targetContains ? '词中藏词' : sound >= 72 ? '近音联想' : shape >= 62 ? '近形联想' : prefix >= 2 ? '共享词首' : '音形桥接';
  return { familiarity, shape, sound, history, confusionPenalty, total, relationHint };
}

function keywordSimilarity(target, candidate) {
  return keywordCandidateMetrics(target, candidate)?.total ?? -Infinity;
}

function keywordBridge(word, anchor) {
  const target = String(word.word || '').toLowerCase();
  const meaning = shortMeaning(word.meaning);
  const known = `${anchor.word}（${shortMeaning(anchor.meaning)}）`;
  const hook = target.includes(anchor.word.toLowerCase()) ? `在 ${target} 里直接看见熟词 ${known}` : `把 ${target} 的声音和字形钩到熟词 ${known}`;
  const action = {
    departure: `让${shortMeaning(anchor.meaning)}被留在门外，人物立刻转身离开`,
    classroom: `让${shortMeaning(anchor.meaning)}跳到黑板中央，所有人同时指向它`,
    motion: `让${shortMeaning(anchor.meaning)}沿着一条夸张箭头快速移动`,
    nature: `让${shortMeaning(anchor.meaning)}在巨大的太阳与树木之间发生变化`,
    work: `让人物拿着${shortMeaning(anchor.meaning)}完成一项明确任务`,
    thought: `把${shortMeaning(anchor.meaning)}放进人物头顶的巨大想法气泡`,
    contrast: `把${shortMeaning(anchor.meaning)}和“${meaning}”放在画面两侧强烈对照`
  }[sceneTypeFor(word)] || `把${shortMeaning(anchor.meaning)}和“${meaning}”放进同一幅夸张画面`;
  return `${hook}；${action}，把画面结果锁定为“${meaning}”。`;
}

function keywordCandidatesFor(word, limit = 10) {
  const target = String(word.word || '').toLowerCase().replace(/[^a-z]/g, '');
  const override = keywordOverrides[target];
  const overrideKey = String(override?.word || '').toLowerCase().replace(/[^a-z]/g, '');
  const overrideExcluded = state?.keywordProfile?.rejected?.[overrideKey] || (state?.keywordProfile?.swaps?.[word.id] || []).includes(overrideKey);
  const candidates = new Map();
  if (override && !overrideExcluded) candidates.set(overrideKey, { id: `override-${target}`, ...override, curatedOverride: true });
  basicKeywordBank.filter(item => keywordCandidateAllowed(item, word)).forEach(item => {
    if (!candidates.has(item.word)) candidates.set(item.word, item);
  });
  words.forEach(item => {
    const key = String(item.word || '').toLowerCase().replace(/[^a-z]/g, '');
    if (key.length >= 3 && key.length <= 10 && keywordCandidateAllowed(item, word) && !candidates.has(key)) candidates.set(key, item);
  });
  return [...candidates.values()].map(candidate => {
    const metrics = keywordCandidateMetrics(word, candidate);
    return metrics ? { ...candidate, metrics, score: metrics.total, relationHint: metrics.relationHint } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score || stableHash(a.word) - stableHash(b.word)).slice(0, Math.max(1, limit));
}

function keywordLinkFor(word) {
  const target = String(word.word || '').toLowerCase().replace(/[^a-z]/g, '');
  const ranked = keywordCandidatesFor(word, 1);
  const fallbackBank = basicKeywordBank.filter(item => keywordCandidateAllowed(item, word));
  const anchor = ranked[0] || fallbackBank[stableHash(target) % Math.max(1, fallbackBank.length)] || basicKeywordBank[0];
  const anchorKey = String(anchor.word || '').toLowerCase();
  const familiarity = state?.keywordProfile?.known?.[anchorKey] ? '你已确认' : state?.cards?.[anchor.id]?.reps ? '已掌握' : anchor.tier === 0 ? '小学' : '高频熟词';
  const confidence = Math.max(.55, Math.min(.98, (anchor.score || 58) / 100));
  return { ...anchor, familiarity, confidence, bridge: anchor.curatedOverride && anchor.scene ? anchor.scene : keywordBridge(word, anchor) };
}

function relatedForms(value) {
  const source = String(value || '').toLowerCase();
  const dottedAbbreviation = source.match(/(?:[a-z]\.){2,}/)?.[0];
  if (dottedAbbreviation) return [dottedAbbreviation.replace(/\./g, '')];
  const matches = source.match(/[a-z]+(?:-[a-z]+)*/g) || [];
  return [...new Set(matches.filter(form => form.length > 1 || /^[ai]$/.test(form)))];
}

function relatedStem(value) {
  let stem = String(value || '').replace(/-/g, '');
  const prefixes = ['counter', 'under', 'super', 'trans', 'inter', 'over', 'anti', 'post', 'pre', 'sub', 'dis', 'mis', 'un', 're'];
  const suffixes = ['ization', 'ational', 'fulness', 'ousness', 'iveness', 'ability', 'ibility', 'ation', 'ition', 'ment', 'ness', 'able', 'ible', 'ally', 'ically', 'ical', 'ous', 'ive', 'ful', 'less', 'ing', 'ied', 'ies', 'ed', 'er', 'est', 'ly', 's'];
  const prefix = prefixes.find(part => stem.startsWith(part) && stem.length - part.length >= 4);
  if (prefix) stem = stem.slice(prefix.length);
  const suffix = suffixes.find(part => stem.endsWith(part) && stem.length - part.length >= 3);
  if (suffix) stem = stem.slice(0, -suffix.length);
  return stem;
}

function bigramSimilarity(left, right) {
  const pairs = value => {
    const result = [];
    for (let index = 0; index < value.length - 1; index += 1) result.push(value.slice(index, index + 2));
    return result;
  };
  const a = pairs(left); const b = pairs(right);
  if (!a.length || !b.length) return left === right ? 1 : 0;
  const remaining = [...b];
  let shared = 0;
  a.forEach(pair => { const index = remaining.indexOf(pair); if (index >= 0) { shared += 1; remaining.splice(index, 1); } });
  return shared * 2 / (a.length + b.length);
}

function relatedVocabulary() {
  if (relatedVocabularyIndex) return relatedVocabularyIndex;
  const unique = new Map();
  words.forEach(item => relatedForms(item.word).forEach(form => {
    if (!unique.has(form)) unique.set(form, { form, meaning: item.meaning || '' });
  }));
  const items = [...unique.values()];
  const byPrefix = new Map(); const bySuffix = new Map(); const bySound = new Map(); const byStem = new Map(); const byFirst = new Map();
  const add = (index, key, item) => {
    if (!key) return;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(item);
  };
  items.forEach(item => {
    add(byPrefix, item.form.slice(0, 2), item);
    add(bySuffix, item.form.slice(-2), item);
    add(bySound, soundSkeleton(item.form).slice(0, 2), item);
    add(byStem, relatedStem(item.form), item);
    add(byFirst, item.form[0], item);
  });
  relatedVocabularyIndex = { items, byPrefix, bySuffix, bySound, byStem, byFirst };
  return relatedVocabularyIndex;
}

function relatedCandidates(key) {
  const vocabulary = relatedVocabulary();
  const unique = new Map();
  const include = items => (items || []).forEach(item => unique.set(item.form, item));
  include(vocabulary.byPrefix.get(key.slice(0, 2)));
  include(vocabulary.bySuffix.get(key.slice(-2)));
  include(vocabulary.bySound.get(soundSkeleton(key).slice(0, 2)));
  include(vocabulary.byStem.get(relatedStem(key)));
  if (unique.size < 20) include(vocabulary.byFirst.get(key[0]));
  if (unique.size < 2) include(vocabulary.items);
  return [...unique.values()];
}

function relatedWordsFor(word) {
  const forms = relatedForms(word.word);
  const key = forms[0];
  if (!key) return [];
  const cacheKey = String(word.word || '').toLowerCase().trim();
  if (relatedWordCache.has(cacheKey)) return relatedWordCache.get(cacheKey);

  const directPair = forms.find((form, index) => index > 0 && form !== key);
  const curated = curatedRelatedWords[key]?.[0];
  if (curated || directPair) {
    const result = [curated || directPair];
    relatedWordCache.set(cacheKey, result);
    return result;
  }

  const targetStem = relatedStem(key);
  const targetSound = soundSkeleton(key);
  const maxLengthGap = Math.max(4, Math.ceil(key.length * .55));
  const meaningChars = new Set([...String(word.meaning || '')].filter(char => /[\u4e00-\u9fff]/.test(char)));
  const ranked = relatedCandidates(key)
    .filter(item => item.form !== key && Math.abs(item.form.length - key.length) <= maxLengthGap)
    .map(item => {
      const candidate = item.form;
      const width = Math.max(key.length, candidate.length, 2);
      const edit = 1 - wordDistance(key, candidate) / width;
      const prefix = commonEdgeLength(key, candidate) / Math.min(key.length, candidate.length);
      const suffix = commonEdgeLength(key, candidate, true) / Math.min(key.length, candidate.length);
      const family = Math.min(key.length, candidate.length) >= 3 && (candidate.includes(key) || key.includes(candidate));
      const stemMatch = targetStem.length >= 3 && targetStem === relatedStem(candidate);
      const sound = Math.max(0, 1 - wordDistance(targetSound, soundSkeleton(candidate)) / Math.max(targetSound.length, soundSkeleton(candidate).length, 2));
      const semantic = [...meaningChars].filter(char => String(item.meaning).includes(char)).length;
      const score = edit * 42 + bigramSimilarity(key, candidate) * 18 + prefix * 14 + suffix * 12 + sound * 8 + Math.min(6, semantic) + (family ? 34 : 0) + (stemMatch ? 30 : 0) - Math.abs(key.length - candidate.length) * 1.4;
      return { candidate, score };
    })
    .sort((left, right) => right.score - left.score || stableHash(left.candidate) - stableHash(right.candidate));
  const result = ranked[0] ? [ranked[0].candidate] : [];
  relatedWordCache.set(cacheKey, result);
  return result;
}

function anchorLetterIndexes(targetValue, anchorValue) {
  const target = String(targetValue || '');
  const anchor = String(anchorValue || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!target || anchor.length < 2) return new Set();
  const normalized = [];
  const sourceIndexes = [];
  [...target].forEach((character, index) => {
    if (!/[a-z]/i.test(character)) return;
    normalized.push(character.toLowerCase());
    sourceIndexes.push(index);
  });
  const targetLetters = normalized.join('');
  let start = targetLetters.indexOf(anchor);
  let length = anchor.length;
  if (start < 0) {
    let bestStart = -1; let bestLength = 0;
    for (let targetIndex = 0; targetIndex < targetLetters.length; targetIndex += 1) {
      for (let anchorIndex = 0; anchorIndex < anchor.length; anchorIndex += 1) {
        let matchLength = 0;
        while (targetIndex + matchLength < targetLetters.length && anchorIndex + matchLength < anchor.length
          && targetLetters[targetIndex + matchLength] === anchor[anchorIndex + matchLength]) matchLength += 1;
        if (matchLength > bestLength) { bestStart = targetIndex; bestLength = matchLength; }
      }
    }
    start = bestStart; length = bestLength;
  }
  if (start < 0 || length < 2) return new Set();
  return new Set(sourceIndexes.slice(start, start + length));
}

function renderTargetWord(targetValue, anchorValue) {
  const target = String(targetValue || '');
  const coloredIndexes = anchorLetterIndexes(target, anchorValue);
  const element = $('#wordText');
  element.setAttribute('aria-label', target);
  element.classList.toggle('has-anchor-letters', coloredIndexes.size > 0);
  element.innerHTML = [...target].map((character, index) => `<span class="word-letter ${coloredIndexes.has(index) ? 'is-anchor-letter' : 'is-static-letter'}">${escapeHtml(character)}</span>`).join('');
}

function fitWordWidth() {
  const wordEl = $('#wordText');
  if (!wordEl) return;
  const info = wordEl.closest('.word-info');
  const scene = $('#scenePanel');
  if (!info) return;
  const prevTransition = wordEl.style.transition;
  const prevMaxWidth = wordEl.style.maxWidth;
  wordEl.style.transition = 'none';
  wordEl.style.maxWidth = 'none';
  wordEl.style.fontSize = '';
  const measureRange = document.createRange();
  measureRange.selectNodeContents(wordEl);
  const natural = measureRange.getBoundingClientRect().width;
  measureRange.detach();
  const wordLeft = wordEl.getBoundingClientRect().left;
  const available = scene
    ? scene.getBoundingClientRect().left - wordLeft - 8
    : info.clientWidth;
  if (natural > available && natural > 0) {
    const ratio = available / natural;
    const current = parseFloat(getComputedStyle(wordEl).fontSize) || 56;
    wordEl.style.fontSize = `${Math.max(22, Math.round(current * ratio * 10) / 10)}px`;
  }
  wordEl.style.maxWidth = prevMaxWidth;
  wordEl.style.transition = prevTransition;
}
function centerRelatedPill() {
  const wordEl = $('#wordText');
  const cloud = $('#relatedCloud');
  if (!wordEl || !cloud || !cloud.offsetWidth) return;
  const wordWidth = wordEl.scrollWidth || wordEl.offsetWidth;
  const cloudWidth = cloud.offsetWidth;
  const offset = Math.max(0, (wordWidth - cloudWidth) / 2);
  cloud.style.marginLeft = `${offset}px`;
}
window.addEventListener('resize', () => {
  fitWordWidth();
  centerRelatedPill();
});

function renderSharedLetterWord(value, comparisonValue) {
  const word = String(value || '');
  const sharedIndexes = anchorLetterIndexes(word, comparisonValue);
  return [...word].map((character, index) => `<i class="related-cue-letter ${sharedIndexes.has(index) ? 'is-shared-letter' : 'is-static-letter'}">${escapeHtml(character)}</i>`).join('');
}

function relatedWordInfo(value) {
  const label = String(value || '').trim();
  const normalized = label.toLowerCase();
  const forms = relatedForms(label);
  const exact = words.find(item => String(item.word || '').toLowerCase().trim() === normalized);
  const matched = exact || words.find(item => {
    const itemForms = relatedForms(item.word);
    return itemForms.some(form => forms.includes(form));
  });
  const fallback = relatedWordGlosses[normalized] || relatedWordGlosses[forms[0]] || {};
  const source = matched || fallback;
  return {
    word: label,
    phonetic: source.phonetic || '/ — /',
    pos: source.pos || 'word',
    meaning: source.meaning || '与当前词的词形或读音相近',
    tierName: source.tierName || '相似词'
  };
}

function renderRelatedWord(value, currentWord, index, options = {}) {
  const info = relatedWordInfo(value);
  const tooltipId = `related-preview-${index}`;
  const alternateValue = String(options.alternateValue || '').trim();
  const shouldCycle = alternateValue && alternateValue.toLowerCase() !== info.word.toLowerCase();
  const label = shouldCycle
    ? `<span class="related-word-label related-label-cycle" style="--related-index:${index}" aria-label="原单词 ${escapeHtml(alternateValue)}，基础词 ${escapeHtml(info.word)}"><b class="related-label-original">${renderSharedLetterWord(alternateValue, info.word)}</b><b class="related-label-anchor">${renderSharedLetterWord(info.word, alternateValue)}</b></span>`
    : `<span class="related-word-label" style="--related-index:${index}">${renderSharedLetterWord(info.word, currentWord.word)}</span>`;
  return `<div class="related-word-item" tabindex="0" aria-describedby="${tooltipId}">
    ${label}
    <div class="related-preview-card" id="${tooltipId}" role="tooltip">
      <div class="related-preview-head">
        <strong>${escapeHtml(info.word)}</strong>
        <small>${escapeHtml(info.phonetic)}</small>
        <button type="button" data-related-speak="${escapeHtml(info.word)}" aria-label="朗读 ${escapeHtml(info.word)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4ZM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></svg>
        </button>
        <em>${escapeHtml(info.tierName)}</em>
      </div>
      <div class="related-preview-meaning"><i>${escapeHtml(info.pos)}</i><b>${escapeHtml(info.meaning)}</b></div>
      <small class="related-preview-link">基础词 · ${escapeHtml(info.word)} → ${escapeHtml(currentWord.word)}</small>
    </div>
  </div>`;
}

function shortMeaning(meaning) {
  const source = String(meaning || '这个含义').trim();
  const normalized = source.replace(/^（[^）]{1,24}）\s*/, '').replace(/^\([^)]{1,24}\)\s*/, '').trim();
  return (normalized || source).split(/[，；。]/)[0].trim().slice(0, 14) || '这个含义';
}

function keywordMnemonicFor(word, keyword) {
  const target = String(word?.word || 'word').trim();
  const anchor = String(keyword?.word || 'known word').trim();
  const targetMeaning = shortMeaning(word?.meaning);
  const anchorMeaning = shortMeaning(keyword?.meaning || '熟悉事物');
  const targetToken = { role: 'target', text: target };
  const anchorToken = { role: 'anchor', text: anchor };
  const key = target.toLowerCase().replace(/[^a-z-]/g, '');
  const type = sceneTypeFor(word);
  let fragments;
  if (key === 'starve' && anchor.toLowerCase() === 'star') {
    fragments = ['那个', targetMeaning, ' ', targetToken, ' 的人饿得眼冒金星 ', anchorToken, '。'];
  } else {
    const templates = {
      departure: ['抱着“', anchorMeaning, '”', anchorToken, '的人突然转身离开，画面结果锁定“', targetMeaning, '”', targetToken, '。'],
      classroom: ['老师把“', anchorMeaning, '”', anchorToken, '写在黑板上，全班一起演出“', targetMeaning, '”', targetToken, '。'],
      motion: ['“', anchorMeaning, '”', anchorToken, '沿着巨型箭头猛冲，终点爆出“', targetMeaning, '”', targetToken, '。'],
      nature: ['一颗巨大的“', anchorMeaning, '”', anchorToken, '在风雨中突然变成“', targetMeaning, '”', targetToken, '。'],
      work: ['工人举起“', anchorMeaning, '”', anchorToken, '开始夸张操作，最终完成“', targetMeaning, '”', targetToken, '。'],
      thought: ['人物看见“', anchorMeaning, '”', anchorToken, '，头顶立刻炸出“', targetMeaning, '”', targetToken, '的巨大想法。'],
      contrast: ['左边的“', anchorMeaning, '”', anchorToken, '和右边的“', targetMeaning, '”', targetToken, '猛烈碰撞成同一个画面。']
    };
    fragments = templates[type] || templates.contrast;
  }
  const plain = fragments.map(fragment => typeof fragment === 'string' ? fragment : fragment.text).join('');
  const html = fragments.map(fragment => {
    if (typeof fragment === 'string') return escapeHtml(fragment);
    return `<strong class="mnemonic-word mnemonic-${fragment.role}">${escapeHtml(fragment.text)}</strong>`;
  }).join('');
  const linkHtml = `<span class="mnemonic-link-label">熟词</span><strong class="mnemonic-word mnemonic-anchor">${escapeHtml(anchor)}</strong><small>（${escapeHtml(anchorMeaning)}）</small><i>→</i><span class="mnemonic-link-label">生词</span><strong class="mnemonic-word mnemonic-target">${escapeHtml(target)}</strong><small>（${escapeHtml(targetMeaning)}）</small>`;
  return { plain, html, linkHtml, type, anchor, target, anchorMeaning, targetMeaning };
}

function chooseIcon(word) {
  const text = `${word.meaning} ${word.pos}`;
  const groups = [
    [/人|者|朋友|家庭|老师|学生|父|母|孩子|男人|女人/, '👤'], [/动物|鸟|鱼|狗|猫|马|昆虫/, '🐾'],
    [/植物|花|树|农业|森林|自然/, '🌿'], [/水|雨|海|河|湖|天气|风|云|雪/, '🌦'], [/食|饭|饮|水果|蔬菜|肉|甜/, '🍎'],
    [/学校|学习|教育|书|文章|语言|词/, '📚'], [/工作|职业|公司|商业|钱|银行/, '💼'], [/地点|地区|城市|房|建筑|机场|站/, '📍'],
    [/时间|年|月|日|早|晚|以前|后来/, '⏱'], [/走|跑|移动|行动|做|使用|拿|放|进入|离开/, '🏃'],
    [/想|知道|认为|感到|情绪|爱|担心|希望/, '💭'], [/技术|机器|电脑|网络|科学|工具/, '⚙'], [/声音|说|听|音乐/, '🎵']
  ];
  return groups.find(([pattern]) => pattern.test(text))?.[1] || (word.pos?.startsWith('v') ? '✦' : word.pos?.startsWith('adj') ? '◈' : '●');
}

function sceneTypeFor(word) {
  const key = String(word.word || '').toLowerCase();
  const text = `${key} ${word.meaning || ''} ${word.pos || ''}`;
  if (/abandon|抛弃|遗弃|放弃|离开|退出|撤回/.test(text)) return 'departure';
  if (/学校|学习|教育|老师|学生|书|课堂|语言|演示|考试/.test(text)) return 'classroom';
  if (/走|跑|移动|到达|接近|进入|通过|运输|旅行|上船|飞机|火车/.test(text)) return 'motion';
  if (/植物|花|树|农业|森林|自然|水|雨|海|河|天气|风|云|雪/.test(text)) return 'nature';
  if (/工作|职业|公司|商业|钱|银行|计划|报告|技术|机器|电脑|网络|科学|工具/.test(text)) return 'work';
  if (/想|知道|认为|感到|情绪|爱|担心|希望|记忆|抽象|概念/.test(text)) return 'thought';
  return 'contrast';
}

function sceneArtwork(type, icon, keywordIcon) {
  const person = `<g class="scene-person"><circle cx="168" cy="126" r="20" fill="#f4bd7f"/><path d="M151 151 Q168 136 185 151 L190 209 H145Z" fill="#f0788b"/><path d="M151 162 121 190M184 163l28 21M154 208l-15 35M181 208l20 35" fill="none" stroke="#604a55" stroke-width="11" stroke-linecap="round"/></g>`;
  const scenes = {
    departure: `<path d="M34 236 Q146 203 264 230T398 219V270H34Z" fill="#7fcf9d"/><rect x="310" y="78" width="66" height="156" rx="8" fill="#f3c56b"/><rect x="322" y="92" width="43" height="132" rx="4" fill="#fff0bc"/><circle cx="355" cy="159" r="4" fill="#8d6338"/><g transform="translate(-20 0)">${person}</g><path class="scene-action" d="M205 184c32 7 61 4 92-18" fill="none" stroke="#19bfa6" stroke-width="6" stroke-linecap="round"/><path d="m290 153 19 10-18 12" fill="none" stroke="#19bfa6" stroke-width="6" stroke-linecap="round"/><g transform="rotate(-9 105 221)"><rect x="64" y="190" width="86" height="58" rx="8" fill="#fff" stroke="#dc7d7d" stroke-width="4"/><path d="M78 207h46M78 220h34M78 233h53" stroke="#d68b8b" stroke-width="4" stroke-linecap="round"/><path d="m78 202 58 40" stroke="#dc7d7d" stroke-width="4"/></g>`,
    classroom: `<rect x="45" y="70" width="236" height="128" rx="13" fill="#fffbe7" stroke="#edb84f" stroke-width="10"/><path d="M74 106h150M74 132h104M74 158h132" stroke="#91cbb8" stroke-width="8" stroke-linecap="round"/>${person}<g class="scene-students"><circle cx="286" cy="212" r="19" fill="#e98c66"/><circle cx="336" cy="216" r="19" fill="#f1bf6d"/><path d="M263 261q22-45 46 0M312 263q24-48 49 0" fill="#67a9d9"/></g>`,
    motion: `<path d="M35 244c86-65 149-65 221-22 55 33 91 28 134-5" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round"/><path class="scene-action" d="M69 236c88-50 155-45 225-4" fill="none" stroke="#39bea2" stroke-width="7" stroke-dasharray="11 11" stroke-linecap="round"/>${person}<path d="m286 217 24 17-27 11" fill="none" stroke="#39bea2" stroke-width="7" stroke-linecap="round"/><circle cx="350" cy="92" r="34" fill="#ffe078"/>`,
    nature: `<circle cx="336" cy="83" r="40" fill="#ffe178"/><path d="M30 232Q109 150 184 225Q276 129 401 232V270H30Z" fill="#8fcf91"/><rect x="89" y="131" width="18" height="105" rx="8" fill="#8c6047"/><circle cx="98" cy="119" r="53" fill="#54b982"/><circle cx="65" cy="134" r="34" fill="#75ce8d"/><path class="scene-action" d="M239 101q25 33 4 65" fill="none" stroke="#65a9e8" stroke-width="7" stroke-linecap="round"/><path d="M232 95q12-21 24 0q-12 25-24 0" fill="#65a9e8"/>${person}`,
    work: `<rect x="48" y="206" width="328" height="28" rx="12" fill="#a87a5e"/><rect x="225" y="105" width="119" height="88" rx="10" fill="#304e68"/><rect x="237" y="117" width="95" height="63" rx="5" fill="#d9fff6"/><path d="M208 205h153" stroke="#243c52" stroke-width="12" stroke-linecap="round"/>${person}<g class="scene-gear"><circle cx="305" cy="72" r="33" fill="#53c5aa"/><text x="305" y="84" text-anchor="middle" font-size="36" fill="#fff">${escapeHtml(icon)}</text></g>`,
    thought: `${person}<path d="M218 73c0-31 26-53 63-53 40 0 70 24 70 57 0 31-29 53-67 53h-13l-33 25 8-34c-18-10-28-27-28-48Z" fill="#fff" opacity=".9"/><text class="scene-thought-icon" x="285" y="91" text-anchor="middle" font-size="45">${escapeHtml(icon)}</text><circle cx="218" cy="139" r="8" fill="#fff" opacity=".85"/><circle cx="202" cy="155" r="5" fill="#fff" opacity=".72"/><path d="M31 237Q155 197 401 232V270H31Z" fill="#a7d8c3"/>`,
    contrast: `<rect x="38" y="70" width="155" height="165" rx="24" fill="#fff" opacity=".92"/><rect x="227" y="70" width="155" height="165" rx="24" fill="#263d5f" opacity=".94"/><path class="scene-action" d="M198 151h25" stroke="#36cdb0" stroke-width="7" stroke-linecap="round"/><circle cx="116" cy="135" r="37" fill="#ffd96d"/><text x="305" y="152" text-anchor="middle" font-size="54">${escapeHtml(icon)}</text><path d="M91 201h50M280 201h50" stroke="#54c8ab" stroke-width="9" stroke-linecap="round"/>`
  };
  const anchor = escapeHtml(keywordIcon || '◆');
  const result = escapeHtml(icon || '✦');
  const logicObjects = {
    departure: `<g class="scene-anchor-object"><circle cx="105" cy="220" r="24" fill="#fff" opacity=".92"/><text x="105" y="230" text-anchor="middle" font-size="28">${anchor}</text></g><g class="scene-result-object"><text x="343" y="169" text-anchor="middle" font-size="31">${result}</text></g>`,
    classroom: `<g class="scene-anchor-object"><circle cx="117" cy="132" r="31" fill="#dff8eb"/><text x="117" y="143" text-anchor="middle" font-size="32">${anchor}</text></g><g class="scene-result-object"><circle cx="247" cy="103" r="24" fill="#ffe783"/><text x="247" y="113" text-anchor="middle" font-size="27">${result}</text></g>`,
    motion: `<g class="scene-anchor-object"><circle cx="87" cy="223" r="27" fill="#fff"/><text x="87" y="233" text-anchor="middle" font-size="29">${anchor}</text></g><g class="scene-result-object"><circle cx="324" cy="218" r="27" fill="#fff"/><text x="324" y="228" text-anchor="middle" font-size="29">${result}</text></g>`,
    nature: `<g class="scene-anchor-object"><circle cx="98" cy="118" r="30" fill="#fff4b5"/><text x="98" y="129" text-anchor="middle" font-size="31">${anchor}</text></g><g class="scene-result-object"><circle cx="249" cy="157" r="26" fill="#eaf8ff"/><text x="249" y="167" text-anchor="middle" font-size="28">${result}</text></g>`,
    work: `<g class="scene-anchor-object"><circle cx="284" cy="148" r="27" fill="#d9fff6"/><text x="284" y="159" text-anchor="middle" font-size="29">${anchor}</text></g>`,
    thought: `<g class="scene-anchor-object"><circle cx="168" cy="177" r="25" fill="#fff0c7"/><text x="168" y="187" text-anchor="middle" font-size="28">${anchor}</text></g>`,
    contrast: `<g class="scene-anchor-object"><text x="116" y="151" text-anchor="middle" font-size="39">${anchor}</text></g>`
  };
  return `${scenes[type] || scenes.contrast}${logicObjects[type] || logicObjects.contrast}`;
}

function sceneWordLabel(value, limit = 11) {
  const label = String(value || 'word').trim();
  return label.length > limit ? `${label.slice(0, limit - 1)}…` : label;
}

function sceneMnemonicChain(word, icon, keyword) {
  const anchorLabel = escapeHtml(sceneWordLabel(keyword?.word));
  const targetLabel = escapeHtml(sceneWordLabel(word?.word));
  const anchorIcon = escapeHtml(keyword?.icon || '◆');
  const targetIcon = escapeHtml(icon || '✦');
  return `<g class="mnemonic-chain-layer" aria-hidden="true">
    <path class="mnemonic-chain-track" d="M132 34 C172 8 248 8 288 34"/>
    <circle class="mnemonic-chain-spark" cx="210" cy="18" r="6"/>
    <g class="mnemonic-scene-token mnemonic-anchor-token">
      <rect x="18" y="16" width="116" height="38" rx="19"/>
      <text class="mnemonic-token-icon" x="36" y="41">${anchorIcon}</text>
      <text x="78" y="40" text-anchor="middle">${anchorLabel}</text>
    </g>
    <g class="mnemonic-scene-token mnemonic-target-token">
      <rect x="286" y="16" width="116" height="38" rx="19"/>
      <text class="mnemonic-token-icon" x="304" y="41">${targetIcon}</text>
      <text x="346" y="40" text-anchor="middle">${targetLabel}</text>
    </g>
  </g>`;
}

function sceneSvg(word, icon, keyword, plannedScene = null, mnemonic = null) {
  const palettes = [
    ['#f8d77b', '#f29c73', '#fff3cd'], ['#8ed8b4', '#4fae8a', '#e7fff3'], ['#9bb5ed', '#607bd0', '#edf2ff'],
    ['#e7a8c5', '#b86b95', '#fff0f7'], ['#d0dc84', '#8aaa50', '#f7ffd9']
  ];
  const hash = [...word.word].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const [a, b, c] = palettes[hash % palettes.length];
  const type = ['departure', 'classroom', 'motion', 'nature', 'work', 'thought', 'contrast'].includes(plannedScene?.kind) ? plannedScene.kind : sceneTypeFor(word);
  const keywordIcon = keyword?.icon || '◆';
  return `<svg class="memory-scene-svg scene-kind-${type}" viewBox="0 0 420 300" role="img" aria-label="${escapeHtml(mnemonic?.plain || `${word.word} 的关键词场景动画`)}">
    <defs><linearGradient id="sceneBg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c}"/><stop offset="1" stop-color="${a}"/></linearGradient><filter id="sceneShadow"><feDropShadow dx="0" dy="8" stdDeviation="7" flood-color="#213f48" flood-opacity=".22"/></filter></defs>
    <rect width="420" height="300" rx="30" fill="url(#sceneBg)"/>
    <circle class="scene-float-a" cx="368" cy="28" r="82" fill="${b}" opacity=".2"/><circle class="scene-float-b" cx="27" cy="282" r="94" fill="#fff" opacity=".18"/>
    <g filter="url(#sceneShadow)">${sceneArtwork(type, icon, keywordIcon)}</g>
    ${sceneMnemonicChain(word, icon, keyword)}
  </svg>`;
}

const memoryCategories = [
  { id: 'people', label: '人物关系', pattern: /人|者|朋友|家庭|父|母|孩子|男人|女人|社会|关系/ },
  { id: 'learning', label: '学习语言', pattern: /学校|学习|教育|老师|学生|书|文章|语言|词|知识|考试/ },
  { id: 'motion', label: '动作路径', pattern: /走|跑|移动|到达|接近|进入|离开|通过|运输|旅行|上升|下降|放弃|抛弃|遗弃|撤回/ },
  { id: 'nature', label: '自然环境', pattern: /植物|花|树|农业|森林|自然|水|雨|海|河|天气|风|云|雪|动物/ },
  { id: 'work', label: '工作商业', pattern: /工作|职业|公司|商业|钱|银行|计划|报告|管理|生产|市场/ },
  { id: 'emotion', label: '情绪认知', pattern: /想|知道|认为|感到|情绪|爱|担心|希望|记忆|态度|精神|心理/ },
  { id: 'technology', label: '科学技术', pattern: /技术|机器|电脑|网络|科学|工具|数据|系统|设备|实验/ },
  { id: 'time', label: '时间变化', pattern: /时间|年|月|日|早|晚|以前|后来|期间|开始|结束|继续/ },
  { id: 'food', label: '饮食生活', pattern: /食|饭|饮|水果|蔬菜|肉|甜|衣服|健康|身体|生活/ },
  { id: 'place', label: '空间地点', pattern: /地点|地区|城市|房|建筑|机场|车站|位置|方向|上面|下面/ },
  { id: 'sound', label: '声音表达', pattern: /声音|说|听|音乐|表达|讨论|回答|叫|朗读/ },
  { id: 'abstract', label: '抽象概念', pattern: /.*/ }
];

function memoryCategoryFor(word) {
  const text = `${word.meaning || ''} ${word.pos || ''}`;
  return memoryCategories.find(category => category.pattern.test(text)) || memoryCategories.at(-1);
}

function stableHash(value, salt = 0) {
  let hash = 2166136261 ^ salt;
  for (const char of String(value)) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}

let wordAudioIndex = null;
let wordAudioPlayer = null;
const WORD_AUDIO_DIR = './audio/words';

async function loadWordAudioIndex() {
  if (typeof window !== 'undefined' && window.WORD_AUDIO_INDEX?.words && typeof window.WORD_AUDIO_INDEX.words === 'object') {
    wordAudioIndex = window.WORD_AUDIO_INDEX;
    return;
  }
  try {
    const payload = await fetch(`${WORD_AUDIO_DIR}/index.json`).then(response => response.ok ? response.json() : null);
    wordAudioIndex = payload?.words && typeof payload.words === 'object' ? payload : null;
  } catch {
    wordAudioIndex = null;
  }
}

function systemSpeak(text, sentence = false) {
  if (!('speechSynthesis' in window)) return toast('当前系统没有可用的语音引擎');
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text).replace(/\//g, ' or '));
  utterance.lang = 'en-US';
  utterance.rate = sentence ? .88 : .78;
  const voices = speechSynthesis.getVoices();
  utterance.voice = voices.find(voice => /^en-US/i.test(voice.lang)) || voices.find(voice => /^en/i.test(voice.lang)) || null;
  utterance.onstart = () => $('#speakBtn')?.classList.add('speaking');
  utterance.onend = utterance.onerror = () => $('#speakBtn')?.classList.remove('speaking');
  speechSynthesis.speak(utterance);
}

function speak(text, sentence = false) {
  const key = String(text).trim().toLowerCase();
  const entry = !sentence && state.settings.voice !== 'system' ? wordAudioIndex?.words?.[key] : null;
  if (entry) {
    const preferred = state.settings.voice === 'male' ? 'male' : 'female';
    const voiceDir = entry[preferred === 'male' ? 'm' : 'f'] ? preferred : (entry.f ? 'female' : entry.m ? 'male' : null);
    const file = voiceDir && entry[voiceDir === 'male' ? 'm' : 'f'];
    if (file) {
      if (wordAudioPlayer) { wordAudioPlayer.pause(); wordAudioPlayer = null; }
      speechSynthesis.cancel?.();
      const player = new Audio(`${WORD_AUDIO_DIR}/${voiceDir}/${file}`);
      wordAudioPlayer = player;
      const button = $('#speakBtn');
      player.onplay = () => button?.classList.add('speaking');
      player.onended = () => { if (wordAudioPlayer === player) wordAudioPlayer = null; button?.classList.remove('speaking'); };
      player.onerror = () => {
        if (wordAudioPlayer === player) wordAudioPlayer = null;
        button?.classList.remove('speaking');
        systemSpeak(text, sentence);
      };
      player.play().catch(() => { if (wordAudioPlayer === player) wordAudioPlayer = null; systemSpeak(text, sentence); });
      return;
    }
  }
  systemSpeak(text, sentence);
}

function renderLibrary() {
  renderLibraryGuide();
  const decks = allDecks();
  $('#deckList').innerHTML = decks.map(deck => {
    const count = wordsForDeck(deck.id).length;
    const main = `<button class="deck-list-item ${selectedDeck === deck.id ? 'active' : ''}" style="--deck:${escapeHtml(deck.color || '#1da779')}" data-deck="${escapeHtml(deck.id)}"><i>${escapeHtml(deck.icon || '词')}</i><span><strong>${escapeHtml(deck.short || deck.name)}</strong><small>${count.toLocaleString()} 个词条</small></span><small aria-hidden="true">›</small></button>`;
    return state.customDecks.some(item => item.id === deck.id)
      ? `<div class="deck-list-row">${main}<button class="deck-manage-btn" data-manage-deck="${escapeHtml(deck.id)}" aria-label="管理词库 ${escapeHtml(deck.name)}" title="管理词库">•••</button></div>`
      : main;
  }).join('');
  $$('.deck-list-item').forEach(button => button.addEventListener('click', () => {
    selectedDeck = button.dataset.deck;
    state.selectedDeck = selectedDeck;
    libraryPage = 0;
    persist();
    renderLibrary();
  }));
  $$('.deck-manage-btn').forEach(button => button.addEventListener('click', () => openDeckManager(button.dataset.manageDeck)));
  const deck = deckFor(selectedDeck);
  const query = $('#wordSearch').value.trim().toLowerCase();
  let filtered = wordsForDeck(selectedDeck).filter(word => !query || `${word.word} ${word.meaning} ${word.phonetic}`.toLowerCase().includes(query));
  if (libraryFilter !== 'all') filtered = filtered.filter(word => wordStatus(word) === libraryFilter);
  $('#libraryTitle').textContent = deck.name;
  $('#libraryCount').textContent = `${filtered.length.toLocaleString()} 个词`;
  const isCustomDeck = state.customDecks.some(item => item.id === selectedDeck);
  $('#addWordBtn').disabled = !isCustomDeck;
  const hasWords = wordsForDeck(selectedDeck).length > 0;
  $('#exportDeckBtn').disabled = !hasWords;
  $('#exportApkgBtn').disabled = !hasWords || !window.englishAnki.exportApkg || exportingDeck;
  const openIssues = state.cardIssues.filter(issue => issue.status !== 'resolved').length;
  $('#issueCenterCount').textContent = String(openIssues);
  $('#issueCenterBtn').classList.toggle('has-issues', openIssues > 0);
  const totalPages = Math.max(1, Math.ceil(filtered.length / LIBRARY_PAGE_SIZE));
  libraryPage = Math.min(Math.max(0, libraryPage), totalPages - 1);
  const visible = filtered.slice(libraryPage * LIBRARY_PAGE_SIZE, (libraryPage + 1) * LIBRARY_PAGE_SIZE);
  $('#wordTableBody').innerHTML = visible.map(word => {
    const status = wordStatus(word);
    const labels = { new: '未学习', learning: '学习中', mastered: '已掌握', suspended: '已暂停' };
    const card = state.cards[word.id];
    const due = status === 'suspended' ? '已暂停' : !card?.reps ? '—' : formatDue(card.due);
    return `<tr><td class="table-word"><strong>${escapeHtml(word.word)}</strong><small>${escapeHtml(word.phonetic)}</small></td><td>${escapeHtml(word.pos)} ${escapeHtml(word.meaning)}</td><td><span class="status-chip ${status}">${labels[status]}</span></td><td>${due}</td><td><div class="row-actions"><button class="row-speak" data-speak="${escapeHtml(word.word)}" aria-label="朗读 ${escapeHtml(word.word)}">♪</button><button class="row-edit" data-edit-word="${escapeHtml(word.id)}" aria-label="编辑 ${escapeHtml(word.word)}">编辑</button><button class="row-edit" data-card-manage="${escapeHtml(word.id)}" aria-label="管理 ${escapeHtml(word.word)}">管理</button></div></td></tr>`;
  }).join('');
  $('#tableEmpty').classList.toggle('show', !filtered.length);
  const pager = $('#libraryPager');
  if (pager) {
    pager.innerHTML = [
      `<button class="pager-btn" id="pagerPrev" ${libraryPage === 0 ? 'disabled' : ''}>‹ 上一页</button>`,
      `<span class="pager-info">${filtered.length ? `${libraryPage + 1} / ${totalPages} 页 · ${filtered.length.toLocaleString()} 个词` : '0 个词'}</span>`,
      `<button class="pager-btn" id="pagerNext" ${libraryPage >= totalPages - 1 ? 'disabled' : ''}>下一页 ›</button>`
    ].join('');
    $('#pagerPrev')?.addEventListener('click', () => { if (libraryPage > 0) { libraryPage -= 1; renderLibrary(); } });
    $('#pagerNext')?.addEventListener('click', () => { if (libraryPage < totalPages - 1) { libraryPage += 1; renderLibrary(); } });
  }
  $$('.row-speak').forEach(button => button.addEventListener('click', () => speak(button.dataset.speak)));
  $$('.row-edit').forEach(button => button.addEventListener('click', () => openWordEditor(button.dataset.editWord)));
  $$('[data-card-manage]').forEach(button => button.addEventListener('click', () => openCardActions(button.dataset.cardManage)));
}

function renderLibraryGuide() {
  const guide = $('#libraryGuide');
  if (!guide) return;
  const shouldShow = !state.settings.libraryOnboardingSeen || !state.customDecks.length;
  guide.hidden = !shouldShow;
}

function populateWordDeckSelect(value = selectedDeck, disabled = false) {
  const select = $('#editWord_deck');
  if (!select) return;
  select.innerHTML = state.customDecks.map(deck => `<option value="${escapeHtml(deck.id)}">${escapeHtml(deck.name)}</option>`).join('');
  select.value = state.customDecks.some(deck => deck.id === value) ? value : (state.customDecks[0]?.id || '');
  select.disabled = disabled;
  select.closest('.form-field').hidden = disabled;
}

function openNewWordEditor(deckId = selectedDeck) {
  const deck = state.customDecks.find(item => item.id === deckId) || state.customDecks[0];
  if (!deck) {
    openModal('#newDeckModal');
    toast('请先新建一个自定义词库');
    return;
  }
  editingWordId = '';
  editingWordIsBuiltin = false;
  editingWordIsNew = true;
  ['word', 'phonetic', 'pos', 'meaning', 'example', 'zh', 'memory'].forEach(field => $(`#editWord_${field}`).value = '');
  $('#editWord_word').disabled = false;
  populateWordDeckSelect(deck.id, false);
  $('#wordEditorTitle').textContent = `向「${deck.name}」添加单词`;
  $('#deleteWordBtn').hidden = true;
  openModal('#wordEditorModal');
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportSelectedDeck() {
  const deck = deckFor(selectedDeck);
  const rows = wordsForDeck(deck.id).map(word => {
    const story = memoryStories.get(word.id);
    return [word.word, word.phonetic, word.pos, word.meaning, word.frequency, word.alt,
      word.example || story?.sentence, word.zh, word.memory || story?.review?.reason].map(csvCell).join(',');
  });
  const content = `\uFEFF单词,音标,词性,中文释义,词频,其他拼写,例句或联想句,例句翻译,记忆提示\n${rows.join('\n')}`;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  link.download = `${deck.name.replace(/[\\/:*?"<>|]/g, '-')}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  toast(`已导出「${deck.name}」的 ${rows.length} 个单词`);
}

let exportingDeck = false;
async function exportSelectedApkg() {
  if (exportingDeck || !window.englishAnki.exportApkg) return;
  const deck = deckFor(selectedDeck);
  const cards = wordsForDeck(deck.id).map(word => {
    const story = memoryStories.get(word.id);
    const illustration = story?.illustration?.file || (story && !story.textOnly ? word.id + '.webp' : '');
    return {
      id: word.id, word: word.word, meaning: word.meaning, phonetic: word.phonetic, pos: word.pos,
      anchor: story?.anchor, anchorMeaning: story?.anchorMeaning, story: story?.sentence,
      example: word.example, translation: word.zh, memory: word.memory || story?.review?.reason,
      imageId: /(?:^|\/)([A-Za-z0-9_-]+)\.webp$/.exec(illustration)?.[1]
    };
  });
  exportingDeck = true;
  const button = $('#exportApkgBtn');
  button.disabled = true;
  button.textContent = '正在导出…';
  try {
    const result = await window.englishAnki.exportApkg({ deckName: deck.name, cards });
    if (result?.error) toast(`导出失败：${result.error}`);
    else if (result) toast(`已导出 ${result.noteCount} 张卡和 ${result.mediaCount} 张图片${result.missingMedia ? `，缺失 ${result.missingMedia} 张图片` : ''}`);
  } catch (error) {
    toast(`导出失败：${error.message}`);
  } finally {
    exportingDeck = false;
    button.textContent = '导出 Anki';
    button.disabled = !wordsForDeck(selectedDeck).length;
  }
}

function renderImportTargets() {
  const select = $('#importTargetDeck');
  if (!select) return;
  select.innerHTML = '<option value="new">新建词库（使用文件名）</option>' + state.customDecks.map(deck => `<option value="${escapeHtml(deck.id)}">导入到：${escapeHtml(deck.name)}</option>`).join('');
  if (state.customDecks.some(deck => deck.id === selectedDeck)) select.value = selectedDeck;
  $('#importNewDeckNameRow').hidden = select.value !== 'new';
}

const issueTypeLabels = { image: '图片不匹配', sentence: '联想句不自然', meaning: '释义有误', pronunciation: '音标或发音', other: '其他问题' };

function renderIssueCenter() {
  const list = $('#issueCenterList');
  if (!list) return;
  $$('#issueFilters button').forEach(button => button.classList.toggle('active', button.dataset.issueFilter === currentIssueFilter));
  const filtered = state.cardIssues
    .filter(issue => currentIssueFilter === 'all' || (currentIssueFilter === 'open' ? issue.status !== 'resolved' : issue.status === 'resolved'))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  $('#issueCenterSummary').textContent = `${state.cardIssues.filter(issue => issue.status !== 'resolved').length} 条待处理 · ${state.cardIssues.filter(issue => issue.status === 'resolved').length} 条已完成`;
  list.innerHTML = filtered.length ? filtered.map(issue => {
    const word = wordById(issue.wordId);
    const date = new Date(issue.createdAt);
    const when = Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}月${date.getDate()}日`;
    const resolved = issue.status === 'resolved';
    return `<article class="issue-item ${resolved ? 'resolved' : ''}"><div><span>${escapeHtml(issueTypeLabels[issue.type] || issue.type)}</span><small>${escapeHtml(when)}</small></div><strong>${escapeHtml(word?.word || issue.word || '已删除单词')}</strong><p>${escapeHtml(issue.note || '未填写补充说明')}</p><div class="issue-actions"><button class="text-button" data-issue-edit="${escapeHtml(issue.id)}" ${word ? '' : 'disabled'}>编辑卡片</button><button class="text-button" data-issue-toggle="${escapeHtml(issue.id)}">${resolved ? '重新打开' : '标记已处理'}</button><button class="text-button danger-text" data-issue-delete="${escapeHtml(issue.id)}">删除</button></div></article>`;
  }).join('') : '<div class="backup-empty">当前筛选下没有内容问题。</div>';
  $$('[data-issue-edit]').forEach(button => button.addEventListener('click', () => {
    const issue = state.cardIssues.find(item => item.id === button.dataset.issueEdit);
    if (!issue) return;
    closeModals();
    setTimeout(() => openWordEditor(issue.wordId), 0);
  }));
  $$('[data-issue-toggle]').forEach(button => button.addEventListener('click', () => {
    const issue = state.cardIssues.find(item => item.id === button.dataset.issueToggle);
    if (!issue) return;
    issue.status = issue.status === 'resolved' ? 'open' : 'resolved';
    issue.resolvedAt = issue.status === 'resolved' ? new Date().toISOString() : '';
    persist(); renderIssueCenter(); renderLibrary();
  }));
  $$('[data-issue-delete]').forEach(button => button.addEventListener('click', () => {
    state.cardIssues = state.cardIssues.filter(item => item.id !== button.dataset.issueDelete);
    persist(); renderIssueCenter(); renderLibrary();
  }));
}

function openIssueCenter() {
  currentIssueFilter = 'open';
  renderIssueCenter();
  openModal('#issueCenterModal');
}

function openDeckManager(deckId) {
  const deck = state.customDecks.find(item => item.id === deckId);
  if (!deck) return;
  editingDeckId = deckId;
  $('#deckNameInput').value = deck.name;
  $('#deckManageCount').textContent = `包含 ${wordsForDeck(deckId).length} 个单词`;
  openModal('#deckManagerModal');
}

function openWordEditor(wordId) {
  const word = wordById(wordId);
  const raw = rawWordById(wordId);
  if (!word || !raw) return;
  editingWordId = wordId;
  editingWordIsBuiltin = !state.customWords.some(item => item.id === wordId);
  editingWordIsNew = false;
  const story = memoryStories.get(wordId);
  const override = state.wordOverrides[wordId] || {};
  const editable = {
    ...word,
    example: editingWordIsBuiltin ? (override.example ?? story?.sentence ?? raw.example ?? '') : (word.example || ''),
    zh: editingWordIsBuiltin ? (override.zh ?? raw.zh ?? '') : (word.zh || ''),
    memory: editingWordIsBuiltin ? (override.memory ?? story?.review?.reason ?? raw.memory ?? '') : (word.memory || '')
  };
  const fields = ['word', 'phonetic', 'pos', 'meaning', 'example', 'zh', 'memory'];
  fields.forEach(field => $(`#editWord_${field}`).value = editable[field] || '');
  $('#editWord_word').disabled = editingWordIsBuiltin;
  populateWordDeckSelect(word.deckId, editingWordIsBuiltin);
  $('#wordEditorTitle').textContent = editingWordIsBuiltin ? `编辑「${word.word}」` : '编辑自定义单词卡';
  $('#deleteWordBtn').textContent = editingWordIsBuiltin ? '恢复内置原文' : '删除这张卡';
  $('#deleteWordBtn').hidden = false;
  openModal('#wordEditorModal');
}

function cardHistoryFor(wordId) {
  return state.logs.filter(log => log.wordId === wordId).slice(-20).reverse();
}

function openCardActions(wordId = studyQueue[currentStudyIndex]?.id) {
  const word = wordById(wordId);
  if (!word) return;
  currentCardActionWordId = word.id;
  const flag = state.cardFlags[word.id] || {};
  const history = cardHistoryFor(word.id);
  const issues = state.cardIssues.filter(issue => issue.wordId === word.id && issue.status !== 'resolved');
  $('#cardActionsTitle').textContent = `管理「${word.word}」`;
  $('#cardActionsSummary').textContent = `${[word.pos, word.meaning].filter(Boolean).join(' ')}${issues.length ? ` · ${issues.length} 条待处理标记` : ''}`;
  $('#cardSuspendBtn').textContent = flag.suspended ? '恢复这张卡' : '暂停这张卡';
  const isCurrent = studyQueue[currentStudyIndex]?.id === word.id;
  $('#cardPostponeBtn').disabled = !isCurrent || studyQueue.length - currentStudyIndex <= 1;
  $('#cardHistorySummary').textContent = history.length ? `共 ${state.logs.filter(log => log.wordId === word.id).length} 次` : '暂无记录';
  const ratingLabels = { again: '重来', hard: '模糊', good: '记住了', easy: '太简单' };
  $('#cardHistoryList').innerHTML = history.length ? history.slice(0, 8).map(log => {
    const date = new Date(log.reviewedAt || log.timestamp);
    const when = Number.isNaN(date.getTime()) ? log.date : `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const seconds = Math.max(1, Math.round(Number(log.responseTimeMs || log.elapsedMs || 0) / 1000));
    return `<div><time>${when}</time><span class="history-rating ${escapeHtml(log.rating)}">${ratingLabels[log.rating] || log.rating}</span><small>${seconds} 秒 · 下次 ${escapeHtml(formatDue(log.nextDue || log.afterCard?.due))}</small></div>`;
  }).join('') : '<p class="backup-empty">这张卡还没有评分记录。</p>';
  $('#cardIssueType').value = 'image';
  $('#cardIssueNote').value = '';
  openModal('#cardActionsModal');
}

function removeLearningDataForWordIds(wordIds) {
  const ids = new Set(wordIds);
  ids.forEach(id => delete state.cards[id]);
  ids.forEach(id => delete state.wordOverrides[id]);
  ids.forEach(id => delete state.cardFlags[id]);
  state.cardIssues = state.cardIssues.filter(issue => !ids.has(issue.wordId));
  state.logs = state.logs.filter(log => !ids.has(log.wordId));
  Object.keys(state.keywordStats).forEach(key => {
    if (ids.has(key.split(':')[0])) delete state.keywordStats[key];
  });
  ['known', 'rejected', 'swaps'].forEach(group => {
    const profile = state.keywordProfile?.[group];
    if (!profile) return;
    ids.forEach(id => delete profile[id]);
  });
}

function formatDue(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '未安排';
  if (date.getTime() <= Date.now()) return '现在';
  if (todayKey(date) === todayKey()) return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  if (todayKey(date) === todayKey(tomorrow)) return '明天';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function fsrsCalibrationSamples() {
  return state.logs.map(log => {
    const before = log.beforeCard;
    const reviewedAt = new Date(log.reviewedAt || log.timestamp).getTime();
    const lastReview = new Date(before?.last_review).getTime();
    const stability = Number(before?.stability);
    const elapsedDays = (reviewedAt - lastReview) / DAY;
    if (!Number.isFinite(stability) || stability <= 0 || !Number.isFinite(elapsedDays) || elapsedDays < .5) return null;
    return { wordId: log.wordId, stability, elapsedDays, recalled: log.rating !== 'again' ? 1 : 0 };
  }).filter(Boolean).slice(-3000);
}

function fsrsRecallProbability(elapsedDays, stability, scale = 1) {
  const adjusted = Math.max(.05, stability * scale);
  return Math.max(.001, Math.min(.999, Math.pow(1 + (19 / 81) * elapsedDays / adjusted, -.5)));
}

function fsrsCalibrationLoss(samples, scale) {
  if (!samples.length) return Infinity;
  return samples.reduce((sum, sample) => {
    const probability = fsrsRecallProbability(sample.elapsedDays, sample.stability, scale);
    return sum - (sample.recalled * Math.log(probability) + (1 - sample.recalled) * Math.log(1 - probability));
  }, 0) / samples.length;
}

function fsrsWorkloadProjection(scale = 1, weights = state.fsrsProfile?.weights) {
  const now = Date.now();
  const horizon = now + 30 * DAY;
  let due = 0;
  let intervalTotal = 0;
  let intervalCount = 0;
  Object.values(state.cards).forEach(card => {
    if (!card?.reps || !card.due) return;
    let simulated = serializableSnapshot(card);
    const scheduled = Math.max(0, Number(simulated.scheduled_days) || 0);
    const lastReview = new Date(simulated.last_review).getTime();
    if (scale !== 1 && Number.isFinite(Number(simulated.stability))) simulated.stability = Math.max(.05, Number(simulated.stability) * scale);
    if (scale !== 1 && Number.isFinite(lastReview) && scheduled > 0) {
      simulated.scheduled_days = Math.max(1, Math.round(scheduled * scale));
      simulated.due = new Date(lastReview + simulated.scheduled_days * DAY).toISOString();
    }
    for (let iteration = 0; iteration < 16; iteration += 1) {
      const dueAt = new Date(simulated.due).getTime();
      if (!Number.isFinite(dueAt) || dueAt > horizon) break;
      const reviewAt = new Date(Math.max(now, dueAt)).toISOString();
      due += 1;
      const next = window.englishAnki.schedule(simulated, {
        requestRetention: state.settings.desiredRetention,
        maximumInterval: state.settings.maximumInterval,
        weights,
        enableFuzz: false
      }, reviewAt).good.card;
      if (!next) break;
      if (Number(next.scheduled_days) > 0) { intervalTotal += Number(next.scheduled_days); intervalCount += 1; }
      simulated = serializableSnapshot(next);
    }
  });
  return { due, averageInterval: intervalCount ? intervalTotal / intervalCount : 0 };
}

function personalizedFsrsAnalysis() {
  const samples = fsrsCalibrationSamples();
  const uniqueWords = new Set(samples.map(sample => sample.wordId)).size;
  const eligible = samples.length >= 80 && uniqueWords >= 30;
  if (!eligible) {
    return {
      eligible: false,
      samples: samples.length,
      uniqueWords,
      scale: 1,
      baselineLoss: null,
      optimizedLoss: null,
      proposedWeights: null,
      baseline: null,
      optimized: null,
      reviewDifference: 0,
      confidence: '—'
    };
  }
  let bestScale = 1;
  let bestLoss = fsrsCalibrationLoss(samples, 1);
  for (let value = .55; value <= 1.8; value += .025) {
    const loss = fsrsCalibrationLoss(samples, value);
    if (loss < bestLoss) { bestLoss = loss; bestScale = value; }
  }
  bestScale = Math.max(.65, Math.min(1.55, Number(bestScale.toFixed(3))));
  const currentWeights = Array.isArray(state.fsrsProfile?.weights)
    ? state.fsrsProfile.weights.slice()
    : (window.englishAnki.defaultFsrsWeights || []).slice();
  const proposedWeights = currentWeights.map((value, index) => index < 4 ? Number((value * bestScale).toFixed(6)) : value);
  const baseline = fsrsWorkloadProjection(1, currentWeights);
  const optimized = fsrsWorkloadProjection(bestScale, proposedWeights);
  return {
    eligible,
    samples: samples.length,
    uniqueWords,
    scale: bestScale,
    baselineLoss: fsrsCalibrationLoss(samples, 1),
    optimizedLoss: bestLoss,
    proposedWeights,
    baseline,
    optimized,
    reviewDifference: optimized.due - baseline.due,
    confidence: samples.length >= 500 ? '高' : samples.length >= 200 ? '中' : '初步'
  };
}

function fsrsApplicationState(analysis) {
  const appliedScale = Number(state.fsrsProfile?.calibrationScale) || 1;
  const appliedAt = Date.parse(state.fsrsProfile?.optimizedAt);
  const sampleGap = Math.max(0, analysis.samples - (Number(state.fsrsProfile?.sampleSize) || 0));
  const sameScale = Math.abs(analysis.scale - appliedScale) < .025;
  const hasApplied = Number.isFinite(appliedAt);
  return {
    appliedScale,
    sampleGap,
    sameScale,
    hasApplied,
    waitingForSamples: hasApplied && sampleGap < 80,
    waiting: hasApplied && (sampleGap < 80 || sameScale)
  };
}

function renderFsrsOptimizer() {
  const box = $('#fsrsOptimizer');
  if (!box) return;
  const analysis = personalizedFsrsAnalysis();
  box.dataset.eligible = String(analysis.eligible);
  $('#fsrsSampleCount').textContent = `${analysis.samples} 条有效记录 · ${analysis.uniqueWords} 个词`;
  const needReviews = Math.max(0, 80 - analysis.samples);
  const needWords = Math.max(0, 30 - analysis.uniqueWords);
  if (!analysis.eligible) {
    $('#fsrsOptimizerCopy').textContent = `还需${needReviews ? `约 ${needReviews} 条跨日评分` : ''}${needReviews && needWords ? '、' : ''}${needWords ? `${needWords} 个不同单词` : ''}，达到门槛后才能避免过拟合。`;
    $('#fsrsImpact').innerHTML = '<span><small>当前状态</small><strong>继续积累数据</strong></span><i>→</i><span><small>优化条件</small><strong>80 条 / 30 词</strong></span>';
    $('#applyFsrsOptimizationBtn').disabled = true;
    return analysis;
  }
  const direction = analysis.reviewDifference > 0 ? `增加 ${analysis.reviewDifference} 张` : analysis.reviewDifference < 0 ? `减少 ${Math.abs(analysis.reviewDifference)} 张` : '基本不变';
  const applied = fsrsApplicationState(analysis);
  $('#fsrsOptimizerCopy').textContent = applied.waitingForSamples
    ? `已应用稳定度修正系数 ${applied.appliedScale.toFixed(2)}；新增 ${applied.sampleGap}/80 条跨日评分后再次优化。`
    : applied.waiting
      ? '已应用稳定度修正系数；当前参数仍匹配，无需重复应用。'
      : `校准置信度${analysis.confidence}。你的稳定度修正系数为 ${analysis.scale.toFixed(2)}，预计未来 30 天复习量${direction}。`;
  $('#fsrsImpact').innerHTML = `<span><small>当前参数</small><strong>${analysis.baseline.due} 张 / 30 天</strong><em>平均间隔 ${analysis.baseline.averageInterval.toFixed(1)} 天</em></span><i>→</i><span><small>个性化参数</small><strong>${analysis.optimized.due} 张 / 30 天</strong><em>平均间隔 ${analysis.optimized.averageInterval.toFixed(1)} 天</em></span>`;
  const alreadyMatched = Math.abs(analysis.scale - 1) < .025;
  $('#applyFsrsOptimizationBtn').disabled = alreadyMatched || applied.waiting;
  $('#applyFsrsOptimizationBtn').textContent = applied.waitingForSamples
    ? '已应用，等待新数据'
    : applied.waiting ? '已应用，参数仍匹配'
      : alreadyMatched ? '当前参数已经很匹配' : '备份并应用个性化参数';
  return analysis;
}

async function applyFsrsOptimization() {
  const analysis = personalizedFsrsAnalysis();
  const applied = fsrsApplicationState(analysis);
  if (!analysis.eligible || applied.waiting || Math.abs(analysis.scale - 1) < .025) return;
  if (!confirm(`将按 ${analysis.samples} 条有效记录应用稳定度系数 ${analysis.scale.toFixed(2)}。未来 30 天预计从 ${analysis.baseline.due} 张变为 ${analysis.optimized.due} 张。\n\n应用前会自动备份，是否继续？`)) return;
  if (!await window.englishAnki.backupData()) return toast('备份失败，已取消应用个性化参数');
  Object.values(state.cards).forEach(card => {
    if (!card?.reps || !Number.isFinite(Number(card.stability))) return;
    card.stability = Math.max(.05, Number(card.stability) * analysis.scale);
    if (Number(card.scheduled_days) > 0 && card.last_review) {
      card.scheduled_days = Math.max(1, Math.min(state.settings.maximumInterval, Math.round(Number(card.scheduled_days) * analysis.scale)));
      card.due = new Date(new Date(card.last_review).getTime() + card.scheduled_days * DAY).toISOString();
    }
  });
  state.fsrsProfile = {
    weights: analysis.proposedWeights,
    optimizedAt: new Date().toISOString(),
    calibrationScale: analysis.scale,
    sampleSize: analysis.samples,
    uniqueWords: analysis.uniqueWords
  };
  persist();
  refreshDataViews();
  toast('个性化 FSRS 参数已应用，原数据已自动备份');
}

function wordPerformanceSummaries() {
  const wordsById = new Map(allWords().map(word => [word.id, word]));
  const summaries = new Map();
  state.logs.forEach(log => {
    const word = wordsById.get(log.wordId);
    if (!word) return;
    const item = summaries.get(log.wordId) || {
      word,
      attempts: 0,
      again: 0,
      hard: 0,
      good: 0,
      easy: 0,
      lastRating: '',
      lastReviewedAt: ''
    };
    item.attempts += 1;
    if (['again', 'hard', 'good', 'easy'].includes(log.rating)) item[log.rating] += 1;
    item.lastRating = log.rating || item.lastRating;
    item.lastReviewedAt = log.reviewedAt || log.timestamp || item.lastReviewedAt;
    summaries.set(log.wordId, item);
  });
  return [...summaries.values()].map(item => {
    const card = state.cards[item.word.id] || {};
    const errorRate = (item.again + item.hard * .45) / Math.max(1, item.attempts);
    const recentPenalty = item.lastRating === 'again' ? 3 : item.lastRating === 'hard' ? 1.2 : 0;
    const lowStabilityPenalty = Math.max(0, 3 - Math.min(3, Number(card.stability) || 0) / 7);
    return {
      ...item,
      card,
      errorRate,
      weaknessScore: item.again * 4 + item.hard * 1.6 + (Number(card.lapses) || 0) * 2.5 + recentPenalty + lowStabilityPenalty
    };
  });
}

function weakestWordEntries(limit = 12) {
  return wordPerformanceSummaries()
    .filter(item => wordIsAvailable(item.word) && item.attempts > 0 && (item.again > 0 || item.hard > 0 || item.errorRate >= .3))
    .sort((left, right) => right.weaknessScore - left.weaknessScore || right.errorRate - left.errorRate)
    .slice(0, limit);
}

function startWeakStudy() {
  const queue = weakestWordEntries(30).filter(item => wordIsAvailable(item.word)).map(item => item.word);
  if (!queue.length) return toast('目前还没有需要专项复习的薄弱词');
  clearTimeout(studyAdvanceTimer);
  currentStudyMode = 'weak';
  currentStudyLabel = '薄弱词专项复习';
  lastRatingUndo = null;
  studySessionStartedAt = Date.now();
  lastRestPromptAt = studySessionStartedAt;
  studyQueue = queue;
  studyQueueKinds = new Map(queue.map(word => [word.id, 'review']));
  currentStudyIndex = 0;
  initialQueueSize = queue.length;
  route('study', { start: false });
  $('#studyDeckLabel').textContent = currentStudyLabel;
  saveCurrentStudySession();
  showCurrentCard();
}

function renderActionStats() {
  const summaries = wordPerformanceSummaries();
  const weak = [...summaries]
    .filter(item => wordIsAvailable(item.word) && (item.again > 0 || item.hard > 0 || item.errorRate >= .3))
    .sort((left, right) => right.weaknessScore - left.weaknessScore);
  const weakest = weak.slice(0, 10);
  const againRank = [...summaries].filter(item => item.again > 0).sort((a, b) => b.again - a.again || b.weaknessScore - a.weaknessScore).slice(0, 10);
  const weakButtons = [$('#weakReviewBtn'), $('#weakReviewInlineBtn')].filter(Boolean);
  weakButtons.forEach(button => {
    button.disabled = !weak.length;
    button.setAttribute('aria-disabled', String(!weak.length));
  });

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const forecast = Array.from({ length: 7 }, (_, index) => ({
    date: new Date(start + index * DAY),
    confirmed: 0,
    projected: 0
  }));
  Object.entries(state.cards).forEach(([wordId, card]) => {
    if (state.cardFlags?.[wordId]?.suspended) return;
    if (!card?.reps || !card.due) return;
    const due = new Date(card.due).getTime();
    const index = due < start ? 0 : Math.floor((due - start) / DAY);
    if (index >= 0 && index < 7) forecast[index].confirmed += 1;
  });
  const pace = personalStudyPace();
  const repeatFactor = 1 + pace.againRate * .45;
  const unlimitedEstimate = Math.max(0, Math.floor(
    Math.max(15, Math.min(240, Number(state.settings.dailyStudyMinutes) || 45)) * 60
      / Math.max(1, pace.newSeconds * repeatFactor)
  ));
  const configuredNew = state.settings.dailyNew === -1
    ? Math.min(newWords(selectedDeck).length, unlimitedEstimate)
    : Math.max(0, Number(state.settings.dailyNew) || 0);
  const configuredNewLabel = state.settings.dailyNew === -1
    ? `无上限（按时间预算估算 ${configuredNew} 个）`
    : `${configuredNew} 个`;
  const projectionOffsets = [[1, 1], [3, .82], [6, .64]];
  for (let cohort = 0; cohort < 7; cohort += 1) {
    projectionOffsets.forEach(([offset, weight]) => {
      const day = cohort + offset;
      if (day < 7) forecast[day].projected += Math.round(configuredNew * weight);
    });
  }
  const forecastTotal = forecast.reduce((sum, day) => sum + day.confirmed + day.projected, 0);
  const confirmedTotal = forecast.reduce((sum, day) => sum + day.confirmed, 0);
  const projectedTotal = forecast.reduce((sum, day) => sum + day.projected, 0);
  const maxForecast = Math.max(1, ...forecast.map(day => day.confirmed + day.projected));
  const weekday = ['日', '一', '二', '三', '四', '五', '六'];
  $('#reviewForecast').innerHTML = forecast.map((day, index) => {
    const total = day.confirmed + day.projected;
    const confirmedHeight = day.confirmed / maxForecast * 100;
    const projectedHeight = day.projected / maxForecast * 100;
    return `<div class="forecast-day" title="已确定 ${day.confirmed} · 新词预计 ${day.projected}"><strong>${total}</strong><div class="forecast-stack"><i style="height:${confirmedHeight}%"></i><i style="height:${projectedHeight}%"></i></div><span>${index === 0 ? '今天' : `周${weekday[day.date.getDay()]}`}</span></div>`;
  }).join('');
  $('#forecastSummary').textContent = `已确定 ${confirmedTotal} 张＋按每日新词 ${configuredNewLabel} 预计新增 ${projectedTotal} 张。`;

  const ratingMeta = [
    ['again', '重来', 'var(--red)'],
    ['hard', '模糊', 'var(--orange)'],
    ['good', '记住了', 'var(--green)'],
    ['easy', '太简单', 'var(--blue)']
  ];
  const ratingCounts = Object.fromEntries(ratingMeta.map(([key]) => [key, state.logs.filter(log => log.rating === key).length]));
  const ratingTotal = Math.max(1, Object.values(ratingCounts).reduce((sum, value) => sum + value, 0));
  $('#ratingBreakdown').innerHTML = ratingMeta.map(([key, label, color]) => {
    const count = ratingCounts[key];
    const percent = Math.round(count / ratingTotal * 100);
    return `<div class="rating-breakdown-row" style="--rating-color:${color}"><span>${label}</span><div><i style="width:${percent}%"></i></div><strong>${count ? percent : 0}%</strong><small>${count} 次</small></div>`;
  }).join('');

  $('#weakestWords').innerHTML = weakest.length ? weakest.map((item, index) => `<div class="ranked-word"><span>${index + 1}</span><div><strong>${escapeHtml(item.word.word)}</strong><small>${escapeHtml(shortMeaning(item.word.meaning))}</small></div><em>失误 ${Math.round(item.errorRate * 100)}%</em><b>${item.again} 次重来</b></div>`).join('') : '<p class="empty-insight">还没有薄弱词。继续学习后会自动识别。</p>';
  $('#againRanking').innerHTML = againRank.length ? againRank.map((item, index) => `<div class="ranked-word"><span>${index + 1}</span><div><strong>${escapeHtml(item.word.word)}</strong><small>${escapeHtml(shortMeaning(item.word.meaning))}</small></div><em>${item.attempts} 次复习</em><b>${item.again} 次重来</b></div>`).join('') : '<p class="empty-insight">目前还没有“重来”记录。</p>';

  const decks = allDecks().filter(deck => wordsForDeck(deck.id).length);
  $('#deckStats').innerHTML = decks.map(deck => {
    const deckWords = wordsForDeck(deck.id);
    const ids = new Set(deckWords.map(word => word.id));
    const learned = deckWords.filter(word => state.cards[word.id]?.reps).length;
    const reviews = state.logs.filter(log => ids.has(log.wordId)).length;
    const pct = Math.round(learned / Math.max(1, deckWords.length) * 100);
    return `<div class="deck-stat-row"><i style="--deck:${escapeHtml(deck.color || '#1da779')}">${escapeHtml(deck.icon || '词')}</i><div><strong>${escapeHtml(deck.short || deck.name)}</strong><span><b style="width:${pct}%"></b></span></div><em>${learned}/${deckWords.length}</em><small>${reviews} 次复习</small></div>`;
  }).join('');

  const examPlan = examStudyPlan();
  const examCopy = examPlan && !examPlan.expired && examPlan.remaining ? ` 距考试 ${examPlan.days} 天，建议每日新学 ${examPlan.recommended} 个。` : '';
  const nextCopy = (weak.length
    ? `优先复习 ${weak.length} 个薄弱词，最需要关注「${weak[0].word.word}」。未来 7 天预计有 ${forecastTotal} 张卡片到期。`
    : forecastTotal
      ? `薄弱词表现稳定。未来 7 天预计有 ${forecastTotal} 张卡片到期，按计划复习即可。`
      : '当前没有积压或明显薄弱词，可以继续学习一组新词。') + examCopy;
  $('#nextActionCopy').textContent = nextCopy;
}

function renderStats() {
  const logs = state.logs;
  const activeDays = [...new Set(logs.map(log => log.date))];
  const statsWords = allWords();
  const mastered = statsWords.filter(word => wordStatus(word) === 'mastered').length;
  const learned = statsWords.filter(word => state.cards[word.id]?.reps).length;
  const totalMs = logs.reduce((sum, log) => sum + (log.elapsedMs || 0), 0);
  const avgSeconds = logs.length ? totalMs / logs.length / 1000 : 0;
  const retention = estimatedRetention();
  $('#statReviews').textContent = logs.length.toLocaleString();
  $('#statDays').innerHTML = `${activeDays.length} <i>天</i>`;
  $('#statHours').innerHTML = `${(totalMs / 3_600_000).toFixed(1)} <i>小时</i>`;
  $('#statAvgTime').textContent = `平均 ${activeDays.length ? Math.round(totalMs / 60_000 / activeDays.length) : 0} 分钟/天`;
  $('#statMastered').innerHTML = `${mastered.toLocaleString()} <i>词</i>`;
  $('#statMasterRate').textContent = `已学习 ${learned.toLocaleString()} · 掌握率 ${learned ? Math.round(mastered / learned * 100) : 0}%`;
  $('#retentionValue').textContent = `${retention}%`;
  $('#retentionRing').style.setProperty('--value', `${retention * 3.6}deg`);
  $('#retentionHint').textContent = logs.length ? `基于 ${learned} 张卡片的稳定度与距上次复习时间估算。` : '完成第一轮学习后，我们会估算你的记忆保留率。';
  const rating = !logs.length ? '蓄势待发' : avgSeconds <= 8 ? '闪电记忆' : avgSeconds <= 14 ? '高效专注' : avgSeconds <= 24 ? '稳步积累' : '深度思考';
  $('#speedRating').textContent = rating;
  $('#achievementTitle').textContent = logs.length ? `已完成 ${logs.length.toLocaleString()} 次主动回忆，平均每张 ${avgSeconds.toFixed(1)} 秒` : '开始第一组学习';
  $('#achievementCopy').textContent = logs.length ? `${learned.toLocaleString()} 个单词已进入 FSRS 复习循环，今天完成 ${todayLogs().length} 次。` : '完成一次学习后，这里会生成专属速度与记忆报告。';
  renderBarChart();
  renderHeatmap();
  renderActionStats();
  renderFsrsOptimizer();
}

function estimatedRetention() {
  const cards = Object.values(state.cards).filter(card => card.reps && card.last_review && card.stability);
  if (!cards.length) return 0;
  const now = Date.now();
  const total = cards.reduce((sum, card) => {
    const elapsed = Math.max(0, (now - new Date(card.last_review).getTime()) / DAY);
    return sum + Math.pow(1 + elapsed / (9 * Math.max(.1, card.stability)), -1);
  }, 0);
  return Math.round(total / cards.length * 100);
}

function renderBarChart() {
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return d; });
  const data = days.map(date => {
    const logs = state.logs.filter(log => log.date === todayKey(date));
    return { date, fresh: logs.filter(log => log.isNew).length, review: logs.filter(log => !log.isNew).length };
  });
  const max = Math.max(10, ...data.map(day => day.fresh + day.review));
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  $('#barChart').innerHTML = data.map(day => `<div class="bar-day" title="${day.fresh + day.review} 次"><i style="height:${day.fresh / max * 88}%"></i><i style="height:${day.review / max * 88}%"></i><span>周${weekdays[day.date.getDay()]}</span></div>`).join('');
}

function renderHeatmap() {
  const counts = {};
  state.logs.forEach(log => counts[log.date] = (counts[log.date] || 0) + 1);
  const max = Math.max(1, ...Object.values(counts));
  $('#heatmap').innerHTML = Array.from({ length: 28 }, (_, i) => {
    const date = new Date(); date.setDate(date.getDate() - (27 - i));
    const count = counts[todayKey(date)] || 0;
    const level = count ? Math.max(1, Math.ceil(count / max * 4)) : 0;
    return `<span class="heat-cell" data-level="${level}" title="${todayKey(date)} · ${count} 次"></span>`;
  }).join('');
}

function getStreak() {
  const days = new Set(state.logs.map(log => log.date));
  let count = 0;
  const cursor = new Date();
  if (!days.has(todayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(todayKey(cursor))) { count += 1; cursor.setDate(cursor.getDate() - 1); }
  return count;
}

function levelName() {
  const learned = Object.values(state.cards).filter(card => card.reps).length;
  if (learned >= 2000) return '词汇征服者';
  if (learned >= 1000) return '记忆进阶者';
  if (learned >= 300) return '稳定积累中';
  if (learned >= 50) return '节奏已建立';
  return '正在起步';
}

let settingsBaseline = null;
let settingsConnectionBaseline = '';
let settingsLoadToken = 0;
let settingsLoading = false;
let settingsOperationBusy = false;
let settingsSyncBusy = false;
let selectedB2RemoteVersionId = '';
let selectedB2RemoteVersionsSignature = '';
let oneDriveAuthPollTimer = 0;
let oneDriveAuthSession = null;

function isMobileSettings() {
  return window.englishAnki.platform === 'mobile' || document.body.classList.contains('mobile-app') || !!window.Capacitor;
}

function settingsValues() {
  return Object.fromEntries($$('#settingsModal input, #settingsModal select').filter(input => !['cloudSyncPasswordInput', 'b2ApplicationKeyInput', 'b2RemoteVersionInput'].includes(input.id)).map(input => [input.id, input.type === 'checkbox' ? input.checked : input.value]));
}

function settingsDirty() {
  return !!settingsBaseline && (JSON.stringify(settingsValues()) !== JSON.stringify(settingsBaseline) || !!$('#cloudSyncPasswordInput').value || !!$('#b2ApplicationKeyInput').value);
}

function updateSettingsDirty() {
  $('#settingsSaveStatus').textContent = settingsLoading ? '正在读取…' : settingsDirty() ? '有未保存更改' : '';
}

function rememberSettingsFields(ids) {
  if (!settingsBaseline) return;
  const values = settingsValues();
  ids.forEach(id => { settingsBaseline[id] = values[id]; });
  updateSettingsDirty();
}

function selectSettingsCategory(category, focus = true) {
  const panel = $(`[data-settings-panel="${category}"]`);
  if (!panel) return;
  $$('[data-settings-panel]').forEach(item => { item.hidden = item !== panel; });
  $$('[data-settings-category]').forEach(button => {
    if (button.dataset.settingsCategory === category) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('#settingsModal').classList.add('settings-detail');
  $('#settingsContent').scrollTop = 0;
  if (focus) panel.querySelector('h3')?.focus({ preventScroll: true });
}

function handleSettingsBack() {
  const modal = $('#settingsModal');
  if (!modal?.classList.contains('open')) return false;
  const compact = isMobileSettings() && !window.matchMedia('(min-width: 760px) and (orientation: landscape)').matches;
  if (compact && modal.classList.contains('settings-detail')) {
    modal.classList.remove('settings-detail');
    $('[data-settings-category][aria-current="page"]')?.focus();
  } else closeModals();
  return true;
}

function syncConnectionSignature() {
  const provider = $('#cloudSyncProviderInput').value;
  const fields = provider === 'b2'
    ? ['b2BucketIdInput', 'b2KeyIdInput', 'b2PrefixInput'].map(id => $(`#${id}`).value)
    : provider === 'onedrive'
      ? ['oneDriveClientIdInput', 'oneDriveTenantInput', 'oneDrivePrefixInput'].map(id => $(`#${id}`).value)
      : ['cloudSyncEndpointInput', 'cloudSyncUsernameInput'].map(id => $(`#${id}`).value);
  return JSON.stringify([provider, ...fields, !!(provider === 'b2' ? $('#b2ApplicationKeyInput').value : provider === 'onedrive' ? false : $('#cloudSyncPasswordInput').value)]);
}

function updateSyncProviderFields() {
  const mobile = isMobileSettings();
  const provider = $('#cloudSyncProviderInput');
  const folder = provider.querySelector('option[value="folder"]');
  if (folder) { folder.hidden = mobile; folder.disabled = mobile; }
  if (mobile && provider.value === 'folder') provider.value = 'webdav';
  $('#webdavConnectionFields').hidden = provider.value !== 'webdav';
  $('#b2ConnectionFields').hidden = provider.value !== 'b2';
  const oneDriveFields = $('#oneDriveConnectionFields');
  if (oneDriveFields) oneDriveFields.hidden = provider.value !== 'onedrive';
  if (provider.value !== 'onedrive' && typeof cancelOneDriveAuth === 'function') cancelOneDriveAuth();
  $('#syncFolderActions').hidden = mobile || provider.value !== 'folder';
  $('#backupDirectoryActions').hidden = mobile;
}

function readSyncConnection() {
  const provider = $('#cloudSyncProviderInput').value;
  if (isMobileSettings() && provider === 'folder') throw Error('移动端仅支持 WebDAV、Backblaze B2 或 OneDrive 同步');
  if (provider === 'b2') {
    const config = {
      provider,
      bucketId: $('#b2BucketIdInput').value.trim(),
      keyId: $('#b2KeyIdInput').value.trim(),
      prefix: $('#b2PrefixInput').value.trim()
    };
    if (!config.bucketId) throw Error('请填写 Backblaze B2 Bucket ID');
    if (!config.keyId) throw Error('请填写 Backblaze B2 Key ID');
    const applicationKey = $('#b2ApplicationKeyInput').value;
    if (applicationKey !== '') config.password = applicationKey;
    return config;
  }
  if (provider === 'onedrive') {
    const config = {
      provider,
      clientId: $('#oneDriveClientIdInput').value.trim(),
      tenant: $('#oneDriveTenantInput').value || 'consumers',
      prefix: $('#oneDrivePrefixInput').value.trim()
    };
    if (!config.clientId) throw Error('请填写 OneDrive 应用 Client ID');
    return config;
  }
  const config = { provider, endpoint: $('#cloudSyncEndpointInput').value.trim(), username: $('#cloudSyncUsernameInput').value.trim() };
  if (!['folder', 'webdav'].includes(provider)) throw Error('请选择有效的传输模式');
  if (provider === 'webdav') {
    let url;
    try { url = new URL(config.endpoint); } catch { throw Error('请填写完整的 WebDAV HTTPS 地址'); }
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('WebDAV 地址必须使用 HTTPS，且不能在地址中包含账号密码');
    if (!config.username) throw Error('请填写 WebDAV 账号');
  }
  const password = $('#cloudSyncPasswordInput').value;
  if (password !== '') config.password = password;
  return config;
}

function cancelOneDriveAuth(message = '') {
  if (oneDriveAuthPollTimer) { clearTimeout(oneDriveAuthPollTimer); oneDriveAuthPollTimer = 0; }
  oneDriveAuthSession = null;
  const panel = $('#oneDriveAuthPanel');
  const cancelBtn = $('#oneDriveAuthCancelBtn');
  const startBtn = $('#oneDriveAuthBtn');
  if (panel) panel.hidden = true;
  if (cancelBtn) cancelBtn.hidden = true;
  if (startBtn) startBtn.disabled = false;
  if (message && $('#oneDriveAuthMessage')) $('#oneDriveAuthMessage').textContent = message;
}

async function startSettingsOneDriveAuth() {
  if (settingsOperationBusy || settingsSyncBusy || settingsLoading) return;
  let config;
  try { config = readSyncConnection(); } catch (error) {
    $('#oneDriveAuthStatus').textContent = `无法发起授权：${error.message}`;
    return;
  }
  if (config.provider !== 'onedrive') return;
  if (!window.englishAnki.oneDriveStartAuth || !window.englishAnki.oneDrivePollAuth) {
    $('#oneDriveAuthStatus').textContent = '当前环境尚不支持 OneDrive 设备码登录';
    return;
  }
  cancelOneDriveAuth();
  $('#oneDriveAuthBtn').disabled = true;
  $('#oneDriveAuthStatus').textContent = '正在向 Microsoft 请求设备授权码…';
  const started = await window.englishAnki.oneDriveStartAuth({ clientId: config.clientId, tenant: config.tenant });
  if (!started?.ok) {
    $('#oneDriveAuthBtn').disabled = false;
    $('#oneDriveAuthStatus').textContent = `请求授权码失败：${started?.error || '请检查 Client ID 与网络'}`;
    return;
  }
  const session = {
    id: Date.now(),
    clientId: config.clientId,
    tenant: config.tenant,
    prefix: config.prefix,
    deviceCode: started.deviceCode,
    verificationUri: started.verificationUri,
    userCode: started.userCode,
    intervalMs: Math.max(2000, (Number(started.interval) || 5) * 1000),
    deadline: Date.now() + Math.max(60, Number(started.expiresIn) || 900) * 1000
  };
  oneDriveAuthSession = session;
  $('#oneDriveAuthUri').textContent = session.verificationUri;
  $('#oneDriveAuthCode').textContent = session.userCode;
  $('#oneDriveAuthMessage').textContent = '等待你在浏览器中完成授权…';
  $('#oneDriveAuthPanel').hidden = false;
  $('#oneDriveAuthCancelBtn').hidden = false;

  const schedulePoll = delay => {
    if (oneDriveAuthSession !== session) return;
    oneDriveAuthPollTimer = setTimeout(async () => {
      if (oneDriveAuthSession !== session) return;
      if (Date.now() > session.deadline) {
        cancelOneDriveAuth();
        $('#oneDriveAuthStatus').textContent = '设备码已过期，请重新发起登录授权。';
        return;
      }
      const polled = await window.englishAnki.oneDrivePollAuth({
        clientId: session.clientId,
        tenant: session.tenant,
        deviceCode: session.deviceCode
      });
      if (oneDriveAuthSession !== session) return;
      if (!polled?.ok) {
        cancelOneDriveAuth();
        const reason = polled?.error === 'onedrive-auth-declined' ? '你已取消授权'
          : polled?.error === 'onedrive-auth-expired' ? '设备码已过期'
            : `授权失败（${polled?.error || '网络错误'}）`;
        $('#oneDriveAuthStatus').textContent = reason;
        return;
      }
      if (polled.status === 'pending') { schedulePoll(session.intervalMs); return; }
      if (polled.status === 'slow_down') { session.intervalMs = Math.min(session.intervalMs + 5000, 30000); schedulePoll(session.intervalMs); return; }
      if (polled.status === 'authorized' && polled.refreshToken) {
        try {
          const status = await window.englishAnki.configureSync({
            provider: 'onedrive',
            clientId: session.clientId,
            tenant: session.tenant,
            prefix: session.prefix,
            password: polled.refreshToken
          });
          if (status?.ok === false) throw Error(status.error || '保存授权令牌失败');
          cancelOneDriveAuth();
          await renderSyncStatus(status);
          settingsConnectionBaseline = syncConnectionSignature();
          rememberSettingsFields(['cloudSyncProviderInput', 'oneDriveClientIdInput', 'oneDriveTenantInput', 'oneDrivePrefixInput']);
          $('#oneDriveAuthStatus').textContent = '已完成 Microsoft 账号授权（令牌已加密保存）。';
          $('#syncConnectionFeedback').textContent = 'OneDrive 连接已保存，尚不代表数据已同步。请在下方执行同步。';
        } catch (error) {
          cancelOneDriveAuth();
          $('#oneDriveAuthStatus').textContent = `授权已取得，但保存失败：${error.message}`;
        }
        return;
      }
      cancelOneDriveAuth();
      $('#oneDriveAuthStatus').textContent = '授权响应无效，请重试。';
    }, delay);
  };
  schedulePoll(session.intervalMs);
}

async function saveSyncConnection() {
  try {
    const config = readSyncConnection();
    if (!window.englishAnki.configureSync) throw Error('当前版本尚不支持配置同步连接');
    const status = await window.englishAnki.configureSync(config);
    if (status?.ok === false) throw Error(status.error || '连接配置保存失败');
    await renderSyncStatus(status);
    settingsConnectionBaseline = syncConnectionSignature();
    rememberSettingsFields(['cloudSyncProviderInput', 'cloudSyncEndpointInput', 'cloudSyncUsernameInput', 'b2BucketIdInput', 'b2KeyIdInput', 'b2PrefixInput', 'oneDriveClientIdInput', 'oneDriveTenantInput', 'oneDrivePrefixInput']);
    $('#syncConnectionFeedback').textContent = '传输连接已保存，尚不代表数据已同步。请在下方执行同步。';
    return status;
  } finally {
    $('#cloudSyncPasswordInput').value = '';
    $('#b2ApplicationKeyInput').value = '';
    updateSettingsDirty();
  }
}

async function testSettingsSyncConnection() {
  if (settingsOperationBusy || settingsSyncBusy || settingsLoading) return;
  settingsOperationBusy = true;
  $('#testSyncConnectionBtn').disabled = true;
  $('#saveSettingsBtn').disabled = true;
    $('.settings-body').inert = true;
  $('#syncConnectionFeedback').textContent = '正在测试传输连接…';
  try {
    const config = readSyncConnection();
    if (!window.englishAnki.testSyncConnection) throw Error('当前版本尚不支持连接测试');
    const result = await window.englishAnki.testSyncConnection(config);
    $('#syncConnectionFeedback').textContent = result?.ok
      ? config.provider === 'b2' ? 'B2 授权有效，已列出版本并获取上传地址；未上传学习数据。'
        : config.provider === 'onedrive' ? 'OneDrive 授权有效，已读取应用专属目录；未上传学习数据。'
          : '传输连接可用，但尚未保存或同步学习记录。若刚输入过密码，请重新填写后保存连接。'
      : `连接测试失败：${result?.error || '请检查连接信息与密钥'}`;
  } catch (error) {
    $('#syncConnectionFeedback').textContent = `连接测试失败：${error.message}`;
  } finally {
    $('#cloudSyncPasswordInput').value = '';
    $('#b2ApplicationKeyInput').value = '';
    settingsOperationBusy = false;
    $('#testSyncConnectionBtn').disabled = false;
    $('#saveSettingsBtn').disabled = false;
    $('.settings-body').inert = false;
    updateSettingsDirty();
  }
}

async function flushStateBeforeSync() {
  clearTimeout(saveTimer);
  const saved = await window.englishAnki.saveData(state);
  if (saved === false) throw Error('本机学习数据保存失败，已取消同步');
}

function b2RemoteVersionsSignature(versions) {
  return JSON.stringify((versions || []).map(version => [version.id, version.checksum]));
}

function updateB2RemoteVersionSelector(status) {
  const selector = $('#b2RemoteVersionInput');
  const isB2 = status.provider === 'b2' || Array.isArray(status.remoteVersions);
  if (!isB2) {
    selectedB2RemoteVersionId = '';
    selectedB2RemoteVersionsSignature = '';
    if (selector) { $('#b2RemoteVersionFields').hidden = true; $('#b2SyncConflictCopy').hidden = true; $('#syncConflictCopy').hidden = false; }
    return;
  }
  const versions = Array.isArray(status.remoteVersions) ? status.remoteVersions : [];
  const signature = b2RemoteVersionsSignature(versions);
  if (signature !== selectedB2RemoteVersionsSignature) selectedB2RemoteVersionId = '';
  selectedB2RemoteVersionsSignature = signature;
  if (!selector) return;
  const multiple = status.remoteConflict === true && versions.length > 1;
  $('#b2RemoteVersionFields').hidden = !multiple;
  $('#b2SyncConflictCopy').hidden = false;
  $('#syncConflictCopy').hidden = true;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '请选择一个云端版本';
  const options = versions.map((version, index) => {
    const option = document.createElement('option');
    option.value = String(version.id ?? '');
    const date = version.modifiedAt ? new Date(version.modifiedAt) : null;
    const when = date && !Number.isNaN(date.getTime()) ? date.toLocaleString('zh-CN') : `分支 ${index + 1}`;
    const summary = version.meta ? syncMetaSummary(version.meta) : '进度详情不可用';
    option.textContent = `${when} · ${summary} · ${String(version.id ?? version.checksum ?? '')}`;
    return option;
  });
  selector.replaceChildren(placeholder, ...options);
  selector.value = versions.some(version => String(version.id ?? '') === selectedB2RemoteVersionId) ? selectedB2RemoteVersionId : '';
  if (!selector.value) selectedB2RemoteVersionId = '';
}

function resolveSettingsSyncConflict() {
  $('#syncConflictPanel').hidden = false;
  $('#syncKeepLocalBtn').focus();
  toast('检测到同步冲突，请明确选择保留本机或云端，也可以暂不同步');
}

async function runSettingsSync(mode) {
  if (settingsSyncBusy || settingsOperationBusy || settingsLoading) return;
  settingsSyncBusy = true;
  $('#saveSettingsBtn').disabled = true;
    $('.settings-body').inert = true;
  try {
    // 保留 updatedAt：这里是刷盘，不是产生新的学习进度。
    await flushStateBeforeSync();
    const status = await window.englishAnki.syncStatus();
    if (mode === 'auto' && status.state === 'conflict') {
      await renderSyncStatus(status);
      resolveSettingsSyncConflict();
      return;
    }
    if (mode === 'pull' || (mode === 'auto' && status.state === 'remote-newer')) {
      if (!confirm('使用云端数据将替换本机学习记录，并先备份本机。当前尚未保存的设置输入将保留，之后仍需点击保存设置。是否继续？')) return;
      mode = 'pull';
    }
    let remoteVersion;
    if (mode === 'pull' && status.provider === 'b2' && status.remoteConflict && status.remoteVersions?.length > 1) {
      const signature = JSON.stringify(status.remoteVersions.map(version => [version.id, version.checksum]));
      const selected = selectedB2RemoteVersionId;
      if (!selected || selectedB2RemoteVersionsSignature !== signature || !status.remoteVersions.some(version => version.id === selected)) {
        await renderSyncStatus(status);
        resolveSettingsSyncConflict();
        return;
      }
      remoteVersion = selected;
    }
    if (mode === 'push' && ['conflict', 'remote-newer'].includes(status.state) && !confirm('保留本机将覆盖云端学习记录。本机会先备份，确定上传本机数据吗？')) return;
    if (mode === 'push' || mode === 'pull') {
      if (!await window.englishAnki.backupData()) throw Error('本机备份失败，已取消同步');
    }
    const observation = status.expected ? { expected: status.expected, ...(remoteVersion ? { remoteVersion } : {}) } : undefined;
    const result = await (mode === 'push' ? window.englishAnki.pushSyncData(observation) : mode === 'pull' ? window.englishAnki.pullSyncData(observation) : window.englishAnki.autoSyncData());
    if (result?.action === 'conflict' || result?.state === 'conflict') {
      await renderSyncStatus(result);
      resolveSettingsSyncConflict();
      return;
    }
    if (result?.ok === false) throw Error(result.error || '同步失败，请检查连接或云端文件');
    // 只更新学习状态，不重新回填设置表单，避免覆盖未保存输入。
    if ((mode === 'pull' && result?.ok) || result?.action === 'pulled') applyPulledSyncData(result);
    await renderSyncStatus(result);
    $('#syncConflictPanel').hidden = true;
    const messages = { pushed: '本机新进度已同步', pulled: '云端新进度已同步到本机', none: '本机与云端已经一致', disabled: '请先配置同步连接', invalid: '云端文件校验失败，未执行同步' };
    toast(mode === 'push' ? '本机学习数据已上传' : mode === 'pull' ? '已使用云端学习数据' : messages[result?.action] || '同步检查完成');
  } catch (error) {
    $('#syncStateLabel').textContent = `同步失败：${error.message}`;
    toast(`同步失败：${error.message}`);
  } finally {
    settingsSyncBusy = false;
    $('#saveSettingsBtn').disabled = false;
    $('.settings-body').inert = false;
  }
}

function setBackgroundInert(value) {
  ['.app-shell', '.titlebar', '.ambient'].forEach(selector => {
    $$(selector).forEach(element => { element.inert = value; });
  });
}

function openModal(id) {
  const modal = $(id);
  if (!modal) return;
  lastModalFocus = document.activeElement;
  setBackgroundInert(true);
  modal.classList.add('open');
  requestAnimationFrame(() => {
    if (!modal.classList.contains('open')) return;
    const target = $$('input:not([type="hidden"]), select, textarea, button:not(.modal-close):not([disabled]), [tabindex="0"]', modal)
      .find(element => element.offsetParent !== null && !element.closest('[inert]')) || modal.querySelector('.modal-close');
    target?.focus();
  });
}

function closeModals(force = false) {
  const settingsOpen = $('#settingsModal')?.classList.contains('open');
  if (settingsOpen && force !== true) {
    if (settingsOperationBusy || settingsSyncBusy) { toast('正在处理，请稍候再关闭设置'); return false; }
    if (settingsDirty() && !confirm('设置有未保存的更改，确定放弃这些更改并离开吗？')) return false;
  }
  $$('.modal-backdrop').forEach(modal => modal.classList.remove('open'));
  if (settingsOpen) {
    settingsLoadToken += 1;
    settingsBaseline = null;
    $('#cloudSyncPasswordInput').value = '';
    $('#b2ApplicationKeyInput').value = '';
    if (typeof cancelOneDriveAuth === 'function') cancelOneDriveAuth();
    document.body.classList.remove('settings-open');
  }
  setBackgroundInert(false);
  if (lastModalFocus?.isConnected) lastModalFocus.focus();
  lastModalFocus = null;
  return true;
}

function parseDelimited(text, filename) {
  const source = text.replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/)[0] || '';
  const delimiter = filename.endsWith('.tsv') ? '\t' : (firstLine.includes('\t') && !firstLine.includes(',')) ? '\t' : ',';
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { value += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"' && value === '') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(value.trim());
      value = '';
    } else if (char === '\n') {
      row.push(value.trim());
      rows.push(row);
      row = [];
      value = '';
    } else if (char !== '\r') {
      value += char;
    }
  }
  row.push(value.trim());
  rows.push(row);
  const parsed = rows.filter(fields => fields.some(field => field !== ''));
  const headerHints = /^(音标|phonetic|词性|pos|释义|meaning|例句|example|翻译|记忆|memory)/i;
  const first = parsed[0] || [];
  if (/^(单词|word)$/i.test(String(first[0] || '').trim()) && first.slice(1).some(field => headerHints.test(String(field).trim()))) parsed.shift();
  return parsed.filter(row => row[0]).map((row, index) => ({
    id: `custom-${Date.now()}-${index}`, word: row[0], phonetic: row[1] || '', pos: row[2] || '', meaning: row[3] || row[1] || '',
    example: row[4] || '', zh: row[5] || '', memory: row[6] || '', tierName: '自定义', deckId: ''
  }));
}

function decodeImportText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder('gbk').decode(buffer);
    } catch {
      return new TextDecoder().decode(buffer);
    }
  }
}

async function importFile(file) {
  const progress = $('#importProgress');
  const progressLabel = progress?.querySelector('span');
  if (progress) {
    progress.hidden = false;
    if (progressLabel) progressLabel.textContent = '正在读取文件…';
  }
  try {
    const buffer = await file.arrayBuffer();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (progressLabel) progressLabel.textContent = '正在解析并写入词库…';
    const imported = parseDelimited(decodeImportText(buffer), file.name.toLowerCase());
    if (!imported.length) return toast('没有识别到有效单词');
    const requestedDeck = $('#importTargetDeck')?.value || 'new';
    let targetDeck = state.customDecks.find(deck => deck.id === requestedDeck);
    if (!targetDeck) {
      const id = `deck-${Date.now()}`;
      const fallbackName = file.name.replace(/\.[^.]+$/, '');
      const name = $('#importNewDeckName')?.value.trim() || fallbackName;
      targetDeck = { id, name, short: name, desc: '自定义导入词库', color: '#2a9fa5', icon: '自', tier: null };
    }
    const existing = new Set(state.customWords.filter(word => word.deckId === targetDeck.id).map(word => word.word.trim().toLowerCase()));
    const seen = new Set();
    const unique = imported.filter(word => {
      const key = word.word.trim().toLowerCase();
      if (!key || existing.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const skipped = imported.length - unique.length;
    if (!unique.length) return toast('导入内容中的单词都已存在');
    unique.forEach(word => word.deckId = targetDeck.id);
    state.customWords.push(...unique);
    if (!state.customDecks.some(deck => deck.id === targetDeck.id)) state.customDecks.push(targetDeck);
    state.settings.libraryOnboardingSeen = true;
    selectedDeck = targetDeck.id;
    state.selectedDeck = selectedDeck;
    relatedVocabularyIndex = null;
    relatedWordCache.clear();
    persist(); closeModals(); route('library'); toast(`已导入 ${unique.length} 张单词卡${skipped ? `，跳过 ${skipped} 个重复词` : ''}`);
  } catch {
    toast('导入失败：无法读取文件');
  } finally {
    if (progress) progress.hidden = true;
  }
}

function downloadTemplate() {
  const content = '\uFEFF单词,音标,词性,中文释义,英文例句,例句翻译,记忆提示\nexample,/ɪɡˈzɑːmpəl/,n.,例子,This is an example.,这是一个例子。,ex + ample：拿出来的样本';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  link.download = '英语-Anki-词库导入模板.csv'; link.click(); URL.revokeObjectURL(link.href);
}

function toast(message) {
  const element = $('#toast'); element.textContent = message; element.classList.add('show');
  clearTimeout(element.timer); element.timer = setTimeout(() => element.classList.remove('show'), 2300);
}

function applyZoom() {
  if (isMobileSettings() || ['ios', 'android'].includes(window.englishAnki?.platform)) {
    document.documentElement.style.setProperty('--app-zoom-factor', '1');
    window.englishAnki.setZoomFactor(1);
    return 1;
  }
  const userZoom = Number(state.settings.zoom);
  const desired = Number.isFinite(userZoom) && userZoom > 0
    ? userZoom
    : (window.outerWidth <= 1100 || window.outerHeight <= 740 ? 1 : 1.15);
  const sizeLimit = Math.min(window.outerWidth / 980, window.outerHeight / 680);
  const factor = Math.max(1, Math.min(desired, sizeLimit));
  document.documentElement.style.setProperty('--app-zoom-factor', String(factor));
  window.englishAnki.setZoomFactor(factor);
  return factor;
}

async function renderBackupList() {
  const box = $('#backupList');
  if (!box) return;
  let list = [];
  try {
    list = await window.englishAnki.listBackups();
  } catch {
    list = [];
  }
  if (!list.length) {
    box.innerHTML = '<div class="backup-empty">暂无备份。每次学习后会自动生成，也可以点“立即备份”。</div>';
    return;
  }
  box.innerHTML = list.map(item => {
    const time = new Date(item.time);
    const size = item.size > 1024 ? `${(item.size / 1024).toFixed(0)} KB` : `${item.size} B`;
    const label = `${time.getMonth() + 1}月${time.getDate()}日 ${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
    const invalid = item.valid === false;
    const integrity = invalid ? '校验失败'
      : item.integrity === 'verified' ? '完整性已验证'
        : item.integrity === 'legacy' ? '旧版明文备份'
          : '恢复时校验';
    const meta = invalid ? '文件不可恢复'
      : item.meta ? `${item.meta.learned || 0} 词 · ${item.meta.reviews || 0} 次评分`
        : '内容恢复时校验';
    return `<div class="backup-item ${invalid ? 'invalid' : ''}"><time>${label}</time><span>${size} · ${meta}</span><small class="backup-integrity ${escapeHtml(item.integrity || 'unverified')}">${integrity}</small><button class="text-button" data-restore="${escapeHtml(item.name)}" ${invalid ? 'disabled' : ''}>恢复</button></div>`;
  }).join('');
  $$('#backupList [data-restore]').forEach(button => button.addEventListener('click', async () => {
    const item = list.find(entry => entry.name === button.dataset.restore);
    if (item?.valid === false) return toast('恢复失败：备份完整性校验未通过');
    let inspection = { valid: true, integrity: item?.integrity || 'unverified', meta: item?.meta || null };
    if (!item?.meta || item.valid !== true) {
      inspection = await window.englishAnki.inspectBackup(button.dataset.restore);
      if (!inspection?.valid) return toast('恢复失败：备份文件无效');
    }
    const meta = inspection.meta || {};
    const preview = `包含 ${meta.learned || 0} 个已学习单词、${meta.reviews || 0} 次评分和 ${meta.customWords || 0} 个自定义词。`;
    if (settingsDirty() && !confirm('恢复备份会放弃当前尚未保存的设置输入，是否继续？')) return;
    if (!confirm(`恢复前预览：${preview}\n\n完整性：${inspection.integrity === 'verified' ? 'SHA-256 已验证' : '旧版兼容备份'}。\n当前数据会先自动备份，然后再恢复。是否继续？`)) return;
    try { await flushStateBeforeSync(); } catch (error) { return toast(error.message); }
    const data = await window.englishAnki.restoreBackup(button.dataset.restore);
    if (!data) { toast('恢复失败：备份文件无效或当前数据备份失败'); return; }
    state = normalizeState(data);
    selectedDeck = state.selectedDeck || defaultDeckId();
    relatedVocabularyIndex = null;
    relatedWordCache.clear();
    keywordFamiliarityCache.clear();
    resetStudySessionState();
    persist();
    document.body.classList.toggle('dark', state.settings.theme === 'dark');
    applyPerformanceMode();
    applyZoom();
    closeModals(true);
    refreshDataViews();
    toast('已从备份恢复');
  }));
}

async function renderBackupLocation() {
  const label = $('#backupLocationLabel');
  if (!label) return;
  try {
    const location = await window.englishAnki.backupLocation();
    label.textContent = location?.directory || '默认应用数据目录';
    label.title = label.textContent;
    $('#resetBackupDirBtn').disabled = !location?.custom;
  } catch {
    label.textContent = '备份目录读取失败';
  }
}

function syncMetaSummary(meta) {
  if (!meta) return '暂无可读取进度';
  return `${Number(meta.learned || 0)} 词 · ${Number(meta.reviews || 0)} 次评分`;
}

async function renderSyncStatus(provided) {
  const status = provided || await window.englishAnki.syncStatus();
  const label = $('#syncLocationLabel');
  if (!label) return status;
  label.textContent = status.directory || '尚未配置';
  label.title = status.directory || '';
  const messages = {
    disabled: '请先配置 WebDAV 连接或桌面同步文件夹',
    'not-tested': '连接已保存，尚未检测或同步学习记录',
    empty: '传输已连接，两端暂无可同步数据',
    'local-only': '云端暂无数据，可以上传本机记录',
    'local-newer': '本机有新进度，等待上传',
    'remote-newer': '云端有新进度，等待拉取',
    synced: '本机与云端一致',
    conflict: '本机和云端都已修改，请明确选择保留哪份',
    invalid: '云端同步文件校验失败，不会覆盖本机',
    error: `连接或同步失败：${status.error || '请检查传输配置'}`
  };
  $('#syncStateLabel').textContent = messages[status.state] || status.state || '尚未同步';
  $('#syncStateLabel').className = `sync-state ${status.state || 'disabled'}`;
  // 状态刷新只更新展示，不覆盖用户尚未保存的表单。
  $('#syncLocalMeta').textContent = syncMetaSummary(status.localMeta);
  $('#syncRemoteMeta').textContent = syncMetaSummary(status.remoteMeta);
  const when = status.lastSyncedAt ? new Date(status.lastSyncedAt) : null;
  $('#syncLastSyncedAt').textContent = `最近成功同步：${when && !Number.isNaN(when.getTime()) ? when.toLocaleString('zh-CN') : '尚未同步'}`;
  $('#resetSyncDirBtn').disabled = !status.configured;
  ['syncPullBtn', 'syncPushBtn', 'syncNowBtn'].forEach(id => { $(`#${id}`).disabled = !status.configured; });
  $('#syncPullBtn').disabled = !status.configured || !status.remoteMeta || status.state === 'invalid';
  updateB2RemoteVersionSelector(status);
  return status;
}

function applyPulledSyncData(result) {
  if (!result?.data) return;
  state = normalizeState(result.data);
  selectedDeck = state.selectedDeck || defaultDeckId();
  relatedVocabularyIndex = null;
  relatedWordCache.clear();
  keywordFamiliarityCache.clear();
  resetStudySessionState();
  document.body.classList.toggle('dark', state.settings.theme === 'dark');
  applyPerformanceMode();
  applyZoom();
  refreshDataViews();
}

function registerMobileSyncLifecycle() {
  window.englishAnki.registerSyncLifecycle?.({
    flush: async () => {
      if (settingsLoading || settingsOperationBusy || settingsSyncBusy || $('#settingsModal')?.classList.contains('open')) return false;
      clearTimeout(saveTimer);
      return await window.englishAnki.saveData(state) !== false;
    },
    apply: applyPulledSyncData
  });
}

function renderUpdateStatus(status, fillPreferences = false) {
  if (!status || !$('#updateStatusCopy')) return;
  $('#currentVersionLabel').textContent = status.currentVersion || '—';
  if (fillPreferences && 'source' in status) $('#updateSourceInput').value = status.source || '';
  if (fillPreferences && 'auto' in status) $('#autoUpdateCheckInput').checked = status.auto !== false;
  const result = status.result || status;
  pendingUpdateResult = result?.available ? result : null;
  const button = $('#openUpdateBtn');
  button.hidden = !result?.available || !result.downloadUrl;
  const notice = $('#updateNotice');
  if (notice) notice.hidden = !result?.available;
  if (result?.available) {
    $('#updateStatusCopy').textContent = `发现新版本 ${result.version}（当前 ${result.currentVersion || '—'}）。`;
    $('#updateNoticeVersion').textContent = result.version || '新版本';
    $('#updateNoticeBody').textContent = result.notes || '本次发布未附带更新说明，可前往发布页查看完整内容。';
    $('#updateNoticeMeta').textContent = result.checkedAt ? `检查于 ${new Date(result.checkedAt).toLocaleString('zh-CN')}` : '';
  }
  else if (result?.ok === false) $('#updateStatusCopy').textContent = `检查失败：${result.error || '无法访问版本源'}`;
  else if (result?.reason === 'no-source') $('#updateStatusCopy').textContent = '将默认检查 GitHub 发布页。';
  else if (result?.checkedAt) $('#updateStatusCopy').textContent = `当前已是最新版本（${new Date(result.checkedAt).toLocaleString('zh-CN')} 检查）。`;
  else $('#updateStatusCopy').textContent = '尚未检查更新。';
}

async function loadIntegrationSettings(token = settingsLoadToken) {
  try {
    const [sync, update, preferences] = await Promise.all([
      window.englishAnki.syncStatus(), window.englishAnki.updateStatus(),
      window.englishAnki.syncPreferences ? window.englishAnki.syncPreferences() : Promise.resolve(null)
    ]);
    if (token !== settingsLoadToken) return false;
    await renderSyncStatus(sync);
    const connection = preferences || { provider: isMobileSettings() ? 'webdav' : 'folder', auto: sync.auto };
    $('#cloudSyncProviderInput').value = connection.provider || (isMobileSettings() ? 'webdav' : 'folder');
    $('#cloudSyncEndpointInput').value = connection.endpoint || '';
    $('#cloudSyncUsernameInput').value = connection.username || '';
    $('#cloudSyncPasswordInput').value = '';
    $('#cloudSyncPasswordInput').placeholder = connection.hasPassword && connection.provider !== 'b2' ? '已保存密码；留空不修改' : '填写服务密码 / 应用密码';
    $('#b2BucketIdInput').value = connection.bucketId || '';
    $('#b2KeyIdInput').value = connection.keyId || '';
    $('#b2PrefixInput').value = connection.prefix ?? 'english-anki/';
    $('#b2ApplicationKeyInput').value = '';
    $('#b2ApplicationKeyInput').placeholder = connection.hasPassword && connection.provider === 'b2' ? '已保存 Application Key；留空不修改' : '填写 Application Key';
    if ($('#oneDriveClientIdInput')) $('#oneDriveClientIdInput').value = connection.oneDriveClientId || '';
    if ($('#oneDriveTenantInput')) $('#oneDriveTenantInput').value = connection.oneDriveTenant || 'consumers';
    if ($('#oneDrivePrefixInput')) $('#oneDrivePrefixInput').value = connection.oneDrivePrefix ?? 'english-anki/';
    if ($('#oneDriveAuthStatus')) {
      $('#oneDriveAuthStatus').textContent = connection.provider === 'onedrive' && connection.hasPassword
        ? '已授权 OneDrive（刷新令牌已加密保存，无需重复登录）。'
        : '尚未授权 OneDrive。';
    }
    $('#syncAutoInput').checked = connection.auto !== false;
    updateSyncProviderFields();
    settingsConnectionBaseline = syncConnectionSignature();
    renderUpdateStatus(update, true);
    $('#syncConnectionFeedback').textContent = '连接可用不代表数据已同步。保存连接后，请在下方执行同步。';
    return true;
  } catch (error) {
    if (token === settingsLoadToken) $('#syncStateLabel').textContent = `设置读取失败：${error.message}。请关闭后重新打开设置。`;
    return false;
  }
}

function bindEvents() {
  const closeMiniSelects = keep => {
    $$('.mini-select.open').forEach(box => {
      if (keep && box.contains(keep)) return;
      box.classList.remove('open');
      box.querySelector('.mini-select-pop').hidden = true;
      box.querySelector('.mini-select-btn').setAttribute('aria-expanded', 'false');
    });
  };
  document.addEventListener('click', event => closeMiniSelects(event.target));
  document.addEventListener('focusin', event => {
    if (event.target?.closest?.('.mini-select-option')) return;
    closeMiniSelects(event.target);
  });
  const studyCard = $('#wordCard');
  let cardPointerFrame = 0;
  let pendingCardPointer = null;
  let cardPointerRect = null;
  const renderCardPointer = () => {
    cardPointerFrame = 0;
    const point = pendingCardPointer;
    pendingCardPointer = null;
    if (!point) return;
    const rect = cardPointerRect || studyCard.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (point.x - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (point.y - rect.top) / rect.height));
    studyCard.style.setProperty('--ry', `${(x - .5) * 12}deg`);
    studyCard.style.setProperty('--rx', `${(.5 - y) * 9}deg`);
    if (!performanceProfile.lite) {
      studyCard.style.setProperty('--mx', `${x * 100}%`);
      studyCard.style.setProperty('--my', `${y * 100}%`);
      studyCard.style.setProperty('--glare-angle', `${112 + (x - .5) * 24}deg`);
      studyCard.style.setProperty('--glare-strength', '.94');
    }
    studyCard.style.setProperty('--scene-x', `${(.5 - x) * 18}px`);
    studyCard.style.setProperty('--scene-y', `${(.5 - y) * 13}px`);
    studyCard.style.setProperty('--scene-ry', `${(.5 - x) * 4.5}deg`);
    studyCard.style.setProperty('--scene-rx', `${(y - .5) * 3.5}deg`);
    studyCard.style.setProperty('--word-x', `${(x - .5) * 28}px`);
    studyCard.style.setProperty('--word-y', `${(y - .5) * 20}px`);
    studyCard.style.setProperty('--word-rx', `${(.5 - y) * 8}deg`);
    studyCard.style.setProperty('--word-ry', `${(x - .5) * 12}deg`);
    studyCard.style.setProperty('--word-shadow-x', `${(.5 - x) * 18}px`);
    studyCard.style.setProperty('--word-shadow-y', `${(.5 - y) * 12}px`);
  };
  $$('[data-route]').forEach(button => button.addEventListener('click', () => route(button.dataset.route === 'study' ? 'study-select' : button.dataset.route)));
  $('#startStudyBtn').addEventListener('click', () => route('study-select'));
  $('#exitStudyBtn').addEventListener('click', () => route('home'));
  $('#cardToolsBtn').addEventListener('click', () => openCardActions());
  studyCard.addEventListener('pointerenter', () => {
    cardPointerRect = studyCard.getBoundingClientRect();
    studyCard.classList.add('is-pointer-tracking');
  });
  studyCard.addEventListener('pointermove', event => {
    const samples = event.getCoalescedEvents?.() || [event];
    const latest = samples[samples.length - 1] || event;
    pendingCardPointer = { x: latest.clientX, y: latest.clientY };
    if (!cardPointerFrame) cardPointerFrame = requestAnimationFrame(renderCardPointer);
  }, { passive: true });
  studyCard.addEventListener('pointerleave', () => {
    if (cardPointerFrame) cancelAnimationFrame(cardPointerFrame);
    cardPointerFrame = 0;
    pendingCardPointer = null;
    cardPointerRect = null;
    studyCard.classList.remove('is-pointer-tracking');
    studyCard.style.setProperty('--ry', '0deg');
    studyCard.style.setProperty('--rx', '0deg');
    studyCard.style.setProperty('--glare-angle', '112deg');
    studyCard.style.setProperty('--glare-strength', '.56');
    studyCard.style.setProperty('--scene-x', '0px');
    studyCard.style.setProperty('--scene-y', '0px');
    studyCard.style.setProperty('--scene-ry', '0deg');
    studyCard.style.setProperty('--scene-rx', '0deg');
    studyCard.style.setProperty('--word-x', '0px');
    studyCard.style.setProperty('--word-y', '0px');
    studyCard.style.setProperty('--word-rx', '0deg');
    studyCard.style.setProperty('--word-ry', '0deg');
    studyCard.style.setProperty('--word-shadow-x', '0px');
    studyCard.style.setProperty('--word-shadow-y', '0px');
  });
  ['keywordLinkPanel', 'scenePanel', 'keywordScenePanel'].forEach(id => {
    const panel = $('#' + id);
    if (!panel) return;
    panel.addEventListener('click', () => revealStudyPanel(panel));
    panel.addEventListener('keydown', event => {
      if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      revealStudyPanel(panel);
    });
  });
  $('#speakBtn').addEventListener('click', () => studyQueue[currentStudyIndex] && speak(studyQueue[currentStudyIndex].word));
  $('#relatedCloud').addEventListener('click', event => {
    const button = event.target.closest('[data-related-speak]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    speak(button.dataset.relatedSpeak);
  });
  $$('.rating-button').forEach(button => button.addEventListener('click', () => rateCard(button.dataset.rating)));
  $('#cardSuspendBtn').addEventListener('click', () => {
    const word = wordById(currentCardActionWordId);
    if (!word) return;
    const flag = state.cardFlags[word.id] || {};
    flag.suspended = !flag.suspended;
    flag.updatedAt = new Date().toISOString();
    state.cardFlags[word.id] = flag;
    const isCurrent = studyQueue[currentStudyIndex]?.id === word.id;
    if (flag.suspended && isCurrent) {
      const beforeLength = studyQueue.length;
      studyQueue = studyQueue.filter((item, index) => index < currentStudyIndex || item.id !== word.id);
      const removed = beforeLength - studyQueue.length;
      initialQueueSize = Math.max(currentStudyIndex, initialQueueSize - removed);
      lastRatingUndo = null;
      saveCurrentStudySession();
    }
    persist();
    closeModals();
    if (isCurrent && flag.suspended) showCurrentCard();
    if (currentRoute === 'library') renderLibrary();
    toast(flag.suspended ? `已暂停「${word.word}」，不会再进入学习队列` : `已恢复「${word.word}」的学习`);
  });
  $('#cardPostponeBtn').addEventListener('click', () => {
    const word = studyQueue[currentStudyIndex];
    if (!word || word.id !== currentCardActionWordId || studyQueue.length - currentStudyIndex <= 1) return;
    studyQueue.splice(currentStudyIndex, 1);
    studyQueue.push(word);
    lastRatingUndo = null;
    saveCurrentStudySession();
    closeModals();
    showCurrentCard();
    toast(`已把「${word.word}」移到今天稍后`);
  });
  $('#cardEditBtn').addEventListener('click', () => {
    const wordId = currentCardActionWordId;
    closeModals();
    setTimeout(() => openWordEditor(wordId), 0);
  });
  $('#cardIssueSaveBtn').addEventListener('click', () => {
    const word = wordById(currentCardActionWordId);
    if (!word) return;
    const type = $('#cardIssueType').value;
    const note = $('#cardIssueNote').value.trim();
    state.cardIssues.push({
      id: `issue-${Date.now()}`,
      wordId: word.id,
      word: word.word,
      type,
      note,
      status: 'open',
      createdAt: new Date().toISOString()
    });
    persist();
    $('#cardIssueNote').value = '';
    toast(`已记录「${word.word}」的内容问题`);
    openCardActions(word.id);
  });
  ['#weakReviewBtn', '#weakReviewInlineBtn'].forEach(id => $(id)?.addEventListener('click', startWeakStudy));
  $('#applyFsrsOptimizationBtn').addEventListener('click', applyFsrsOptimization);
  $('#themeBtn').addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    document.body.classList.toggle('dark', state.settings.theme === 'dark'); persist();
  });
  $('#nextTipBtn').addEventListener('click', () => {
    const current = memoryTips.indexOf($('#memoryTip').textContent);
    $('#memoryTip').textContent = memoryTips[(current + 1) % memoryTips.length];
  });
  $('#wordSearch').addEventListener('input', () => { libraryPage = 0; renderLibrary(); });
  $$('#libraryFilters button').forEach(button => button.addEventListener('click', () => {
    libraryFilter = button.dataset.filter;
    $$('#libraryFilters button').forEach(item => item.classList.toggle('active', item === button)); libraryPage = 0; renderLibrary();
  }));
  $('#studySelectedDeck').addEventListener('click', () => route('study', { deckId: selectedDeck }));
  ['#importBtn', '#quickImportBtn'].forEach(id => $(id).addEventListener('click', () => { renderImportTargets(); openModal('#importModal'); }));
  $('#importTargetDeck').addEventListener('change', event => { $('#importNewDeckNameRow').hidden = event.currentTarget.value !== 'new'; });
  ['#newDeckBtn', '#guideNewDeckBtn'].forEach(id => $(id).addEventListener('click', () => {
    $('#newDeckNameInput').value = '';
    $('#newDeckDescInput').value = '';
    openModal('#newDeckModal');
  }));
  $('#dismissLibraryGuideBtn').addEventListener('click', () => { state.settings.libraryOnboardingSeen = true; persist(); renderLibraryGuide(); });
  $('#addWordBtn').addEventListener('click', () => openNewWordEditor(selectedDeck));
  $('#exportDeckBtn').addEventListener('click', exportSelectedDeck);
  $('#exportApkgBtn').addEventListener('click', exportSelectedApkg);
  $('#issueCenterBtn').addEventListener('click', openIssueCenter);
  $$('#issueFilters button').forEach(button => button.addEventListener('click', () => { currentIssueFilter = button.dataset.issueFilter; renderIssueCenter(); }));
  $('#createDeckBtn').addEventListener('click', () => {
    const name = $('#newDeckNameInput').value.trim();
    if (!name) return toast('请输入词库名称');
    if (state.customDecks.some(deck => deck.name.toLowerCase() === name.toLowerCase())) return toast('已经存在同名词库');
    const id = `deck-${Date.now()}`;
    const deck = { id, name, short: name, desc: $('#newDeckDescInput').value.trim() || '自定义词库', color: '#2a9fa5', icon: '自', tier: null };
    state.customDecks.push(deck);
    state.settings.libraryOnboardingSeen = true;
    selectedDeck = id;
    state.selectedDeck = id;
    persist();
    closeModals();
    route('library');
    setTimeout(() => openNewWordEditor(id), 0);
  });
  $('#settingsBtn').addEventListener('click', async () => {
    syncLimitControl($('#dailyNewMode'), $('#dailyNewInput'), state.settings.dailyNew);
    syncLimitControl($('#dailyReviewMode'), $('#dailyReviewInput'), state.settings.dailyReview);
    $('#workloadProtectionInput').checked = state.settings.workloadProtection !== false;
    $('#dailyStudyMinutesInput').value = String(state.settings.dailyStudyMinutes || 45);
    $('#performanceModeInput').value = state.settings.performanceMode || 'auto';
    $('#autoSpeakInput').checked = state.settings.autoSpeak;
    $('#voiceInput').value = ['female', 'male', 'system'].includes(state.settings.voice) ? state.settings.voice : 'female';
    $('#restReminderEnabledInput').checked = state.settings.restReminderEnabled !== false;
    $('#restReminderMinutesInput').value = String(state.settings.restReminderMinutes || 25);
    $('#zoomInput').value = String(state.settings.zoom || 'auto');
    $('#desiredRetentionInput').value = String(state.settings.desiredRetention || .9);
    $('#maximumIntervalInput').value = String(state.settings.maximumInterval || 36500);
    $('#examDateInput').value = state.settings.examDate || '';
    $('#examDateInput').min = todayKey();
    updateExamPlanPreview();
    const token = ++settingsLoadToken;
    settingsBaseline = null;
    settingsLoading = true;
    $('#saveSettingsBtn').disabled = true;
    $('.settings-body').inert = true;
    $('.settings-body').inert = true;
    $('#syncConflictPanel').hidden = true;
    $('#settingsModal').classList.remove('settings-detail');
    document.body.classList.add('settings-open');
    document.body.classList.toggle('mobile-app', isMobileSettings());
    selectSettingsCategory('learning', false);
    $('#settingsModal').classList.remove('settings-detail');
    updateSyncProviderFields();
    updateSettingsDirty();
    renderBackupList();
    renderBackupLocation();
    openModal('#settingsModal');
    const loaded = await loadIntegrationSettings(token);
    if (token !== settingsLoadToken) return;
    settingsLoading = false;
    $('.settings-body').inert = !loaded;
    $('#saveSettingsBtn').disabled = !loaded;
    settingsBaseline = settingsValues();
    updateSettingsDirty();
    if (!loaded) $('#settingsSaveStatus').textContent = '读取失败，请重新打开';
  });
  $$('[data-settings-category]').forEach(button => button.addEventListener('click', () => selectSettingsCategory(button.dataset.settingsCategory)));
  $('#settingsBackBtn').addEventListener('click', handleSettingsBack);
  $('#settingsModal').addEventListener('input', updateSettingsDirty);
  $('#settingsModal').addEventListener('change', updateSettingsDirty);
  $('#cloudSyncProviderInput').addEventListener('change', updateSyncProviderFields);
  $('#b2RemoteVersionInput').addEventListener('change', event => {
    selectedB2RemoteVersionId = event.target.value;
  });
  $('#testSyncConnectionBtn').addEventListener('click', testSettingsSyncConnection);
  $('#oneDriveAuthBtn')?.addEventListener('click', startSettingsOneDriveAuth);
  $('#oneDriveAuthCancelBtn')?.addEventListener('click', () => {
    cancelOneDriveAuth();
    $('#oneDriveAuthStatus').textContent = '已取消 OneDrive 授权。';
  });
  $('#oneDriveCopyCodeBtn')?.addEventListener('click', async () => {
    const code = $('#oneDriveAuthCode')?.textContent || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast('授权码已复制');
      return;
    } catch {}
    // iOS WKWebView 部分上下文下 Clipboard API 受限，回退到 textarea + execCommand。
    try {
      const area = document.createElement('textarea');
      area.value = code;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      area.setSelectionRange(0, code.length);
      const ok = document.execCommand('copy');
      area.remove();
      toast(ok ? '授权码已复制' : '请长按授权码手动复制');
    } catch {
      toast('请长按授权码手动复制');
    }
  });
  $('#oneDriveOpenUriBtn')?.addEventListener('click', () => {
    if (oneDriveAuthSession?.verificationUri) window.englishAnki.openUpdateDownload(oneDriveAuthSession.verificationUri);
  });
  $('#saveSyncConnectionBtn').addEventListener('click', async () => {
    if (settingsOperationBusy || settingsSyncBusy || settingsLoading) return;
    settingsOperationBusy = true;
    $('#saveSettingsBtn').disabled = true;
    $('.settings-body').inert = true;
    $('#saveSyncConnectionBtn').disabled = true;
    try { await saveSyncConnection(); }
    catch (error) { $('#syncConnectionFeedback').textContent = `连接未保存：${error.message}`; }
    finally {
      settingsOperationBusy = false;
      $('#saveSettingsBtn').disabled = false;
    $('.settings-body').inert = false;
      $('#saveSyncConnectionBtn').disabled = false;
    }
  });
  function syncLimitControl(modeSelect, input, value) {
    const presets = new Set([...modeSelect.options].map(option => option.value).filter(v => v !== 'custom' && v !== 'unlimited'));
    if (value === -1 || value === Infinity) {
      modeSelect.value = 'unlimited';
      input.style.display = 'none';
    } else if (presets.has(String(value))) {
      modeSelect.value = String(value);
      input.style.display = 'none';
    } else {
      modeSelect.value = 'custom';
      input.value = value;
      input.style.display = '';
    }
  }
  function readLimitValue(modeSelect, input) {
    const mode = modeSelect.value;
    if (mode === 'unlimited') return -1;
    if (mode === 'custom') return Math.max(1, Math.min(1000, Math.round(Number(input.value) || 20)));
    return Number(mode);
  }
  $('#dailyNewMode').addEventListener('change', () => {
    $('#dailyNewInput').style.display = $('#dailyNewMode').value === 'custom' ? '' : 'none';
  });
  $('#dailyReviewMode').addEventListener('change', () => {
    $('#dailyReviewInput').style.display = $('#dailyReviewMode').value === 'custom' ? '' : 'none';
  });
  $('#examDateInput').addEventListener('input', updateExamPlanPreview);
  $('#applyExamPlanBtn').addEventListener('click', () => {
    const plan = updateExamPlanPreview();
    if (!plan?.recommended) return;
    syncLimitControl($('#dailyNewMode'), $('#dailyNewInput'), plan.recommended);
    toast(`已将每日新词调整为 ${plan.recommended} 个，保存设置后生效`);
  });
  $$('.modal-close').forEach(button => button.addEventListener('click', closeModals));
  $$('.modal-backdrop').forEach(modal => modal.addEventListener('mousedown', event => { if (event.target === modal) closeModals(); }));
  $('#saveDeckNameBtn').addEventListener('click', () => {
    const deck = state.customDecks.find(item => item.id === editingDeckId);
    const name = $('#deckNameInput').value.trim();
    if (!deck || !name) return toast('请输入词库名称');
    if (state.customDecks.some(item => item.id !== deck.id && item.name.toLowerCase() === name.toLowerCase())) return toast('已经存在同名词库');
    deck.name = name;
    deck.short = name;
    persist();
    closeModals();
    renderLibrary();
    toast('词库名称已更新');
  });
  $('#deleteDeckBtn').addEventListener('click', async () => {
    const deck = state.customDecks.find(item => item.id === editingDeckId);
    if (!deck || !confirm(`确定删除词库「${deck.name}」及其中所有单词吗？此操作会先自动备份。`)) return;
    if (!await window.englishAnki.backupData()) return toast('备份失败，已取消删除词库');
    const ids = state.customWords.filter(word => word.deckId === deck.id).map(word => word.id);
    state.customWords = state.customWords.filter(word => word.deckId !== deck.id);
    state.customDecks = state.customDecks.filter(item => item.id !== deck.id);
    removeLearningDataForWordIds(ids);
    selectedDeck = defaultDeckId();
    state.selectedDeck = selectedDeck;
    persist();
    closeModals();
    renderLibrary();
    renderStats();
    toast(`已删除词库「${deck.name}」`);
  });
  $('#saveWordBtn').addEventListener('click', () => {
    const customWord = state.customWords.find(item => item.id === editingWordId);
    const raw = rawWordById(editingWordId);
    const nextWord = $('#editWord_word').value.trim();
    const meaning = $('#editWord_meaning').value.trim();
    if (!nextWord || !meaning) return toast('单词和中文释义不能为空');
    const targetDeckId = $('#editWord_deck').value;
    if (editingWordIsNew) {
      const deck = state.customDecks.find(item => item.id === targetDeckId);
      if (!deck) return toast('请选择一个自定义词库');
      const duplicate = state.customWords.some(item => item.deckId === deck.id && item.word.trim().toLowerCase() === nextWord.toLowerCase());
      if (duplicate) return toast('这个词库中已经有相同单词');
      const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const created = { id, deckId: deck.id, tierName: '自定义', number: wordsForDeck(deck.id).length + 1 };
      ['word', 'phonetic', 'pos', 'meaning', 'example', 'zh', 'memory'].forEach(field => created[field] = $(`#editWord_${field}`).value.trim());
      state.customWords.push(created);
      editingWordId = id;
      selectedDeck = deck.id;
      state.selectedDeck = deck.id;
      state.settings.libraryOnboardingSeen = true;
    } else if (customWord) {
      const duplicate = state.customWords.some(item => item.id !== customWord.id && item.deckId === targetDeckId && item.word.trim().toLowerCase() === nextWord.toLowerCase());
      if (duplicate) return toast('这个词库中已经有相同单词');
      customWord.deckId = targetDeckId;
      ['word', 'phonetic', 'pos', 'meaning', 'example', 'zh', 'memory'].forEach(field => customWord[field] = $(`#editWord_${field}`).value.trim());
    } else {
      if (!raw) return;
      const story = memoryStories.get(editingWordId);
      const defaults = {
        phonetic: raw.phonetic || '',
        pos: raw.pos || '',
        meaning: raw.meaning || '',
        example: story?.sentence || raw.example || '',
        zh: raw.zh || '',
        memory: story?.review?.reason || raw.memory || ''
      };
      const override = {};
      Object.keys(defaults).forEach(field => {
        const value = $(`#editWord_${field}`).value.trim();
        if (value !== defaults[field]) override[field] = value;
      });
      if (Object.keys(override).length) state.wordOverrides[editingWordId] = override;
      else delete state.wordOverrides[editingWordId];
    }
    persist();
    relatedVocabularyIndex = null;
    relatedWordCache.clear();
    closeModals();
    if (currentRoute === 'library') renderLibrary();
    if (currentRoute === 'study' && studyQueue[currentStudyIndex]?.id === editingWordId) {
      const refreshed = wordById(editingWordId);
      if (refreshed) studyQueue[currentStudyIndex] = refreshed;
      showCurrentCard();
    }
    toast(editingWordIsNew ? '单词已添加到自定义词库' : '单词卡已更新');
    editingWordIsNew = false;
  });
  $('#deleteWordBtn').addEventListener('click', async () => {
    const word = state.customWords.find(item => item.id === editingWordId);
    if (editingWordIsBuiltin) {
      const builtin = words.find(item => item.id === editingWordId);
      if (!builtin || !confirm(`确定恢复「${builtin.word}」的内置原文吗？你的评分记录不会删除。`)) return;
      delete state.wordOverrides[editingWordId];
      persist();
      relatedVocabularyIndex = null;
      relatedWordCache.clear();
      closeModals();
      if (currentRoute === 'library') renderLibrary();
      if (currentRoute === 'study' && studyQueue[currentStudyIndex]?.id === editingWordId) {
        const refreshed = wordById(editingWordId);
        if (refreshed) studyQueue[currentStudyIndex] = refreshed;
        showCurrentCard();
      }
      toast(`已恢复「${builtin.word}」的内置原文`);
      return;
    }
    if (!word || !confirm(`确定删除单词「${word.word}」及其学习记录吗？此操作会先自动备份。`)) return;
    if (!await window.englishAnki.backupData()) return toast('备份失败，已取消删除单词');
    state.customWords = state.customWords.filter(item => item.id !== word.id);
    removeLearningDataForWordIds([word.id]);
    persist();
    relatedVocabularyIndex = null;
    relatedWordCache.clear();
    closeModals();
    renderLibrary();
    renderStats();
    toast(`已删除单词「${word.word}」`);
  });
  $('#fileInput').addEventListener('change', event => event.target.files[0] && importFile(event.target.files[0]));
  const zone = $('#dropZone');
  ['dragenter', 'dragover'].forEach(type => zone.addEventListener(type, event => { event.preventDefault(); zone.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach(type => zone.addEventListener(type, event => { event.preventDefault(); zone.classList.remove('dragover'); }));
  zone.addEventListener('drop', event => event.dataTransfer.files[0] && importFile(event.dataTransfer.files[0]));
  $('#downloadTemplate').addEventListener('click', downloadTemplate);
  $('#saveSettingsBtn').addEventListener('click', async () => {
    if (settingsLoading || settingsOperationBusy || settingsSyncBusy || !settingsBaseline) return;
    settingsOperationBusy = true;
    $('#saveSettingsBtn').disabled = true;
    $('.settings-body').inert = true;
    const previousSettings = state.settings;
    const nextSettings = { ...state.settings };
    nextSettings.dailyNew = readLimitValue($('#dailyNewMode'), $('#dailyNewInput'));
    nextSettings.dailyReview = readLimitValue($('#dailyReviewMode'), $('#dailyReviewInput'));
    nextSettings.workloadProtection = $('#workloadProtectionInput').checked;
    nextSettings.dailyStudyMinutes = Math.max(15, Math.min(240, Math.round(Number($('#dailyStudyMinutesInput').value) || 45)));
    nextSettings.performanceMode = ['auto', 'full', 'smooth'].includes($('#performanceModeInput').value) ? $('#performanceModeInput').value : 'auto';
    nextSettings.autoSpeak = $('#autoSpeakInput').checked;
    nextSettings.voice = ['female', 'male', 'system'].includes($('#voiceInput').value) ? $('#voiceInput').value : 'female';
    nextSettings.restReminderEnabled = $('#restReminderEnabledInput').checked;
    nextSettings.restReminderMinutes = Math.max(10, Math.min(90, Math.round(Number($('#restReminderMinutesInput').value) || 25)));
    nextSettings.zoom = $('#zoomInput').value;
    nextSettings.desiredRetention = Math.max(.7, Math.min(.99, Number($('#desiredRetentionInput').value) || .9));
    nextSettings.maximumInterval = Math.max(7, Math.min(36500, Math.round(Number($('#maximumIntervalInput').value) || 36500)));
    const examPlan = examStudyPlan($('#examDateInput').value);
    nextSettings.examDate = examPlan?.expired ? '' : $('#examDateInput').value;
    try {
      if (syncConnectionSignature() !== settingsConnectionBaseline || $('#cloudSyncPasswordInput').value || $('#b2ApplicationKeyInput').value) await saveSyncConnection();
      await window.englishAnki.setSyncAuto($('#syncAutoInput').checked);
      rememberSettingsFields(['syncAutoInput']);
      await window.englishAnki.setUpdatePreferences({ source: $('#updateSourceInput').value.trim(), auto: $('#autoUpdateCheckInput').checked });
      rememberSettingsFields(['updateSourceInput', 'autoUpdateCheckInput']);
      state.settings = nextSettings;
      persist();
      await flushStateBeforeSync();
      applyPerformanceMode(true);
      const appliedZoom = applyZoom();
      const requestedZoom = Number(state.settings.zoom);
      const zoomLimited = !isMobileSettings() && Number.isFinite(requestedZoom) && requestedZoom > appliedZoom + .01;
      keywordFamiliarityCache.clear();
      closeModals(true);
      renderHome();
      if (currentRoute === 'stats') renderStats();
      toast(zoomLimited ? `学习设置已保存；当前窗口下缩放限制为 ${Math.round(appliedZoom * 100)}%` : '学习设置已保存');
    } catch (error) {
      state.settings = previousSettings;
      toast(`设置未完整保存：${error.message}`);
    } finally {
      settingsOperationBusy = false;
      $('#saveSettingsBtn').disabled = false;
    $('.settings-body').inert = false;
      updateSettingsDirty();
    }
  });
  let resetArmed = false;
  let resetArmTimer = 0;
  $('#resetDataBtn').addEventListener('click', async () => {
    if (!resetArmed) {
      resetArmed = true;
      const button = $('#resetDataBtn');
      button.textContent = '再点一次确认清除（不可恢复）';
      button.classList.add('danger-armed');
      clearTimeout(resetArmTimer);
      resetArmTimer = setTimeout(() => {
        resetArmed = false;
        button.textContent = '清除学习记录并恢复示例词库';
        button.classList.remove('danger-armed');
      }, 4000);
      return;
    }
    resetArmed = false;
    clearTimeout(resetArmTimer);
    const button = $('#resetDataBtn');
    button.textContent = '清除学习记录并恢复示例词库';
    button.classList.remove('danger-armed');
    if (settingsDirty() && !confirm('清除学习记录会放弃当前未保存的设置输入，确定继续吗？')) return;
    try { await flushStateBeforeSync(); } catch (error) { return toast(error.message); }
    if (!await window.englishAnki.backupData()) return toast('备份失败，已取消清除学习记录');
    const settings = state.settings;
    state = { ...defaultState(), settings };
    selectedDeck = defaultDeckId();
    state.selectedDeck = selectedDeck;
    relatedVocabularyIndex = null;
    relatedWordCache.clear();
    keywordFamiliarityCache.clear();
    resetStudySessionState();
    persist(); closeModals(true); refreshDataViews();
    toast('学习记录已清除（已先自动备份）');
  });
  $('#exportBtn').addEventListener('click', async () => { if (await window.englishAnki.exportData(state)) toast('学习记录已导出'); });
  $('#importDataBtn').addEventListener('click', () => $('#importDataInput').click());
  $('#importDataInput').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      const data = JSON.parse(text);
      if (!validImportedLearningData(data)) {
        toast(data?.format === 'english-anki-backup-v2'
          ? '这是备份文件，请到设置中的备份列表恢复'
          : '导入失败：文件不是有效的学习记录');
        return;
      }
      if (!confirm('导入将覆盖当前学习记录，是否继续？（建议先手动备份）')) return;
      if (!await window.englishAnki.backupData()) return toast('备份失败，已取消导入');
      state = normalizeState(data);
      selectedDeck = state.selectedDeck || defaultDeckId();
      relatedVocabularyIndex = null;
      relatedWordCache.clear();
      keywordFamiliarityCache.clear();
      resetStudySessionState();
      persist();
      document.body.classList.toggle('dark', state.settings.theme === 'dark');
      applyPerformanceMode();
      applyZoom();
      closeModals();
      refreshDataViews();
      toast('学习记录已导入');
    } catch {
      toast('导入失败：无法读取该文件');
    }
  });
  $('#backupNowBtn').addEventListener('click', async () => {
    const ok = await window.englishAnki.backupData();
    toast(ok ? '已备份当前学习记录' : '备份失败');
    renderBackupList();
  });
  $('#chooseBackupDirBtn').addEventListener('click', async () => {
    const location = await window.englishAnki.chooseBackupDirectory();
    if (!location) return;
    await renderBackupLocation();
    await renderBackupList();
    toast(location.created ? '备份目录已更新，并已在新目录生成一份备份' : '备份目录已更新，但备份失败');
  });
  $('#resetBackupDirBtn').addEventListener('click', async () => {
    const location = await window.englishAnki.resetBackupDirectory();
    if (!location) return;
    await renderBackupLocation();
    await renderBackupList();
    toast(location.created ? '已恢复默认备份目录' : '已恢复默认备份目录，但备份失败');
  });
  $('#chooseSyncDirBtn').addEventListener('click', async () => {
    if (settingsOperationBusy || settingsSyncBusy || isMobileSettings()) return;
    settingsOperationBusy = true;
    try {
      const status = await window.englishAnki.chooseSyncDirectory();
      if (!status) return;
      await renderSyncStatus(status);
      $('#cloudSyncProviderInput').value = 'folder';
      settingsConnectionBaseline = syncConnectionSignature();
      rememberSettingsFields(['cloudSyncProviderInput', 'cloudSyncEndpointInput', 'cloudSyncUsernameInput']);
      toast('传输目录已配置，尚未同步数据。请选择上传本机或使用云端数据');
    } catch (error) { toast(`目录配置失败：${error.message}`); }
    finally { settingsOperationBusy = false; }
  });
  $('#resetSyncDirBtn').addEventListener('click', async () => {
    if (settingsOperationBusy || settingsSyncBusy || isMobileSettings()) return;
    if (!confirm('停用文件夹同步？云端文件不会被删除。')) return;
    settingsOperationBusy = true;
    try {
      await renderSyncStatus(await window.englishAnki.resetSyncDirectory());
      toast('已停用文件夹同步，云端文件不会被删除');
    } catch (error) { toast(`停用失败：${error.message}`); }
    finally { settingsOperationBusy = false; }
  });
  const syncFromSettings = mode => {
    if (syncConnectionSignature() !== settingsConnectionBaseline || $('#cloudSyncPasswordInput').value || $('#b2ApplicationKeyInput').value) {
      toast('连接有未保存更改，请先保存连接，再执行同步');
      return;
    }
    return runSettingsSync(mode);
  };
  $('#syncPushBtn').addEventListener('click', () => syncFromSettings('push'));
  $('#syncPullBtn').addEventListener('click', () => syncFromSettings('pull'));
  $('#syncNowBtn').addEventListener('click', () => syncFromSettings('auto'));
  $('#syncKeepLocalBtn').addEventListener('click', () => syncFromSettings('push'));
  $('#syncKeepRemoteBtn').addEventListener('click', () => syncFromSettings('pull'));
  $('#syncCancelConflictBtn').addEventListener('click', () => { $('#syncConflictPanel').hidden = true; $('#syncNowBtn').focus(); });
  $('#checkUpdateBtn').addEventListener('click', async () => {
    $('#updateStatusCopy').textContent = '正在检查更新…';
    try {
      await window.englishAnki.setUpdatePreferences({ source: $('#updateSourceInput').value.trim(), auto: $('#autoUpdateCheckInput').checked });
      const result = await window.englishAnki.checkForUpdates();
      renderUpdateStatus(result);
    } catch (error) {
      renderUpdateStatus({ ok: false, currentVersion: $('#currentVersionLabel').textContent, error: error.message });
    }
  });
  $('#openUpdateBtn').addEventListener('click', () => pendingUpdateResult?.downloadUrl && window.englishAnki.openUpdateDownload(pendingUpdateResult.downloadUrl));
  $('#continueStudyBtn').addEventListener('click', () => { lastRestPromptAt = Date.now(); closeModals(); saveCurrentStudySession(); });
  $('#breakFiveBtn').addEventListener('click', () => startBreak(5));
  $('#breakTenBtn').addEventListener('click', () => startBreak(10));
  $('#endBreakBtn').addEventListener('click', endBreak);
  $('#resumeContinueBtn').addEventListener('click', () => {
    if (!resumePending) return;
    const { session, deck, queue } = resumePending;
    resumePending = null;
    closeModals();
    selectedDeck = deck;
    state.selectedDeck = deck;
    studyQueue = queue;
    const learnedToday = new Set(todayLogs().filter(log => log.isNew).map(log => log.wordId));
    studyQueueKinds = new Map(queue.map(item => [item.id, state.cards[item.id]?.reps && !learnedToday.has(item.id) ? 'review' : 'new']));
    currentStudyIndex = session.index;
    initialQueueSize = queue.length;
    currentStudyMode = session.mode || 'normal';
    currentStudyLabel = session.label || '';
    lastRatingUndo = null;
    studySessionStartedAt = Number(session.sessionStartedAt) || Date.now();
    lastRestPromptAt = Number(session.lastRestPromptAt) || studySessionStartedAt;
    $('#studyDeckLabel').textContent = currentStudyLabel || deckFor(deck).name;
    showCurrentCard();
    persist();
  });
  $('#undoRatingBtn').addEventListener('click', undoLastRating);
  $('#resumeRestartBtn').addEventListener('click', () => {
    const { deck, wordId } = resumePending || {};
    resumePending = null;
    closeModals();
    startStudy(deck || selectedDeck, wordId);
  });
  $('#resumeCloseBtn').addEventListener('click', () => {
    const { deck, wordId } = resumePending || {};
    resumePending = null;
    startStudy(deck || selectedDeck, wordId);
  });
  $('#minimizeBtn').addEventListener('click', window.englishAnki.window.minimize);
  $('#maximizeBtn').addEventListener('click', window.englishAnki.window.maximize);
  $('#closeBtn').addEventListener('click', window.englishAnki.window.close);
  document.addEventListener('keydown', event => {
    const openDialog = $('.modal-backdrop.open');
    if (openDialog && event.key === 'Tab') {
      const focusable = $$('button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]', openDialog).filter(element => element.offsetParent !== null && !element.closest('[inert]'));
      if (focusable.length) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    if (event.key === 'Escape') { if (openDialog) { event.preventDefault(); if (openDialog.id === 'settingsModal') handleSettingsBack(); else closeModals(); return; } if (currentRoute === 'study' || currentRoute === 'memory') route('home'); }
    if (openDialog) return;
    if (currentRoute !== 'study' || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undoLastRating(); return; }
    if (event.code === 'Space') {
      const active = document.activeElement;
      const nativeSpace = !!active && (/BUTTON|A|SELECT|INPUT|TEXTAREA/.test(active.tagName) || active.getAttribute('role') === 'button');
      if (!nativeSpace || active.disabled) {
        event.preventDefault();
        advanceReveal();
      }
    }
    if (event.key.toLowerCase() === 'v') { const word = studyQueue[currentStudyIndex]; if (word) speak(word.word); }
    const ratings = { '1': 'again', '2': 'hard', '3': 'good', '4': 'easy' };
    if (ratings[event.key]) rateCard(ratings[event.key]);
  });
}

function syncProviderLabel(provider) {
  if (provider === 'b2') return 'Backblaze B2';
  if (provider === 'webdav') return 'WebDAV';
  if (provider === 'onedrive') return 'OneDrive';
  return '同步文件夹';
}

function syncErrorLabel(code) {
  const map = {
    timeout: '网络请求超时',
    'network-error': '网络连接失败',
    'b2-permission': 'B2 密钥权限不足',
    'invalid-b2-response': 'B2 服务响应异常',
    'b2-version-required': '存在多个云端版本，请在设置中选择',
    'onedrive-auth-required': 'OneDrive 授权已失效，请重新登录',
    'onedrive-permission': 'OneDrive 权限不足',
    'credential-unavailable': '无法读取系统加密凭据',
    'invalid-remote': '云端数据校验失败',
    'backup-failed': '本机备份失败',
    'local-changed': '本机数据已变化',
    busy: '正在执行其他同步任务',
    cancelled: '已跳过本次同步'
  };
  if (map[code]) return map[code];
  if (/^http-\d{3}$/.test(code || '')) return `云端返回 HTTP ${code.slice(5)}`;
  return code || '请检查网络与同步配置';
}

const syncProgressUI = {
  timer: 0,
  hideTimer: 0,
  startedAt: 0,
  lastStepAt: 0,
  lastLabel: '',
  context: '',
  percent: 0,
  active: false,
  onSkip: null,
  startupSkipped: false,
  closeInProgress: false,
  unsubscribe: null
};

function renderSyncProgressState(payload = {}) {
  const overlay = $('#syncProgressOverlay');
  if (!overlay) return;
  const phase = payload.phase || 'checking';
  const terminal = ['done', 'conflict', 'error', 'skipped'].includes(phase);
  const nextPercent = Math.max(syncProgressUI.percent, Math.max(0, Math.min(100, Math.round(Number(payload.percent) || 0))));
  syncProgressUI.percent = terminal ? 100 : nextPercent;
  const label = payload.label || '正在处理同步…';
  if (label !== syncProgressUI.lastLabel) {
    syncProgressUI.lastLabel = label;
    syncProgressUI.lastStepAt = Date.now();
    overlay.classList.remove('is-slow');
    const hint = $('#syncProgressHint');
    if (hint) hint.hidden = true;
  }
  if (payload.provider && $('#syncProgressProvider')) {
    $('#syncProgressProvider').textContent = syncProviderLabel(payload.provider);
  }
  if ($('#syncProgressLabel')) $('#syncProgressLabel').textContent = label;
  if ($('#syncProgressFill')) $('#syncProgressFill').style.width = `${syncProgressUI.percent}%`;
  if ($('#syncProgressPercent')) $('#syncProgressPercent').textContent = `${syncProgressUI.percent}%`;
  if ($('#syncProgressStep')) {
    $('#syncProgressStep').textContent = terminal
      ? (phase === 'done' ? '已完成' : phase === 'conflict' ? '检测到冲突' : phase === 'skipped' ? '已跳过' : '未完成')
      : payload.step && payload.totalSteps ? `步骤 ${payload.step} / ${payload.totalSteps}` : '同步中…';
  }
  overlay.classList.toggle('is-active', !terminal);
  overlay.classList.toggle('is-done', phase === 'done');
  overlay.classList.toggle('is-conflict', phase === 'conflict');
  overlay.classList.toggle('is-error', phase === 'error');
  if (terminal) {
    syncProgressUI.active = false;
    clearInterval(syncProgressUI.timer);
    syncProgressUI.timer = 0;
  }
}

function showSyncProgress({ context = 'startup', provider = 'folder', title = '', label = '正在准备连接…', percent = 4, skipLabel = '跳过', onSkip = null } = {}) {
  const overlay = $('#syncProgressOverlay');
  if (!overlay) return;
  clearTimeout(syncProgressUI.hideTimer);
  clearInterval(syncProgressUI.timer);
  syncProgressUI.context = context;
  syncProgressUI.startedAt = Date.now();
  syncProgressUI.lastStepAt = Date.now();
  syncProgressUI.lastLabel = '';
  syncProgressUI.percent = 0;
  syncProgressUI.active = true;
  syncProgressUI.onSkip = onSkip;
  overlay.dataset.context = context;
  overlay.classList.remove('is-slow', 'is-done', 'is-conflict', 'is-error');
  overlay.classList.add('is-active');
  if ($('#syncProgressTitle')) {
    $('#syncProgressTitle').textContent = title || (context === 'exit' ? '正在同步并准备退出' : context === 'lifecycle' ? '正在同步最新进度' : '正在同步学习进度');
  }
  if ($('#syncProgressProvider')) $('#syncProgressProvider').textContent = syncProviderLabel(provider);
  if ($('#syncProgressElapsed')) $('#syncProgressElapsed').textContent = '0.0s';
  if ($('#syncProgressHint')) $('#syncProgressHint').hidden = true;
  const skipBtn = $('#syncProgressSkipBtn');
  if (skipBtn) {
    skipBtn.hidden = typeof onSkip !== 'function';
    skipBtn.textContent = skipLabel;
    skipBtn.onclick = () => { if (typeof syncProgressUI.onSkip === 'function') syncProgressUI.onSkip(); };
  }
  renderSyncProgressState({ provider, phase: 'checking', label, percent });
  overlay.hidden = false;
  syncProgressUI.timer = setInterval(() => {
    const now = Date.now();
    const elapsed = ((now - syncProgressUI.startedAt) / 1000).toFixed(1);
    if ($('#syncProgressElapsed')) $('#syncProgressElapsed').textContent = `${elapsed}s`;
    if (syncProgressUI.active && now - syncProgressUI.lastStepAt >= 4000) {
      overlay.classList.add('is-slow');
      const hint = $('#syncProgressHint');
      if (hint) {
        hint.textContent = syncProgressUI.context === 'exit'
          ? '网络响应较慢，仍在等待云端响应；可点击下方按钮跳过并直接退出（本机进度已保存）。'
          : '网络响应较慢，仍在等待云端响应；可先进入应用，稍后再同步。';
        hint.hidden = false;
      }
    }
  }, 200);
}

function hideSyncProgress(delayMs = 0) {
  clearTimeout(syncProgressUI.hideTimer);
  const run = () => {
    clearInterval(syncProgressUI.timer);
    syncProgressUI.timer = 0;
    syncProgressUI.active = false;
    syncProgressUI.onSkip = null;
    const overlay = $('#syncProgressOverlay');
    if (overlay) {
      overlay.hidden = true;
      overlay.classList.remove('is-active', 'is-slow', 'is-done', 'is-conflict', 'is-error');
    }
  };
  if (delayMs > 0) syncProgressUI.hideTimer = setTimeout(run, delayMs);
  else run();
}

function ensureSyncProgressSubscription() {
  if (syncProgressUI.unsubscribe || !window.englishAnki.onSyncProgress) return;
  syncProgressUI.unsubscribe = window.englishAnki.onSyncProgress(payload => {
    if (!payload || payload.context === 'background') return;
    if (payload.context === 'startup' && syncProgressUI.startupSkipped) return;
    if (payload.context === 'lifecycle' && payload.active !== false && !syncProgressUI.active) {
      showSyncProgress({ context: 'lifecycle', provider: payload.provider, label: payload.label, percent: payload.percent });
    }
    if (!syncProgressUI.active && payload.active !== false) return;
    renderSyncProgressState(payload);
    if (payload.context === 'lifecycle' && payload.active === false) {
      hideSyncProgress(payload.phase === 'done' ? 600 : 1400);
    }
  });
}

async function runStartupSync() {
  let prefs = null;
  try { prefs = await window.englishAnki.syncPreferences?.(); } catch {}
  if (!prefs?.configured || !prefs?.auto) return;
  syncProgressUI.startupSkipped = false;
  showSyncProgress({
    context: 'startup',
    provider: prefs.provider,
    title: '正在同步学习进度',
    label: '正在连接同步服务…',
    percent: 6,
    skipLabel: '先用本机进入',
    onSkip: () => {
      syncProgressUI.startupSkipped = true;
      window.englishAnki.cancelSync?.();
      hideSyncProgress();
      toast('已跳过本次启动同步，可在设置中手动同步');
    }
  });
  let syncResult = null;
  try {
    syncResult = await window.englishAnki.autoSyncData({ allowPull: true, context: 'startup' });
  } catch (error) {
    syncResult = { ok: false, state: 'error', error: error?.message || 'network-error' };
  }
  if (syncProgressUI.startupSkipped || syncProgressUI.closeInProgress) return;
  if (syncResult?.ok && syncResult?.action === 'pulled' && syncResult?.data) {
    applyPulledSyncData(syncResult);
    renderSyncProgressState({ provider: prefs.provider, phase: 'done', label: '已同步云端最新进度', percent: 100 });
    hideSyncProgress(700);
    toast('已同步最新学习进度');
    return;
  }
  if (syncResult?.action === 'conflict' || syncResult?.state === 'conflict') {
    renderSyncProgressState({ provider: prefs.provider, phase: 'conflict', label: '两端进度都已变化，未覆盖数据', percent: 100 });
    hideSyncProgress(1600);
    toast('云端与本机数据都已变化，请到设置中选择保留哪一份');
    return;
  }
  if (syncResult?.ok === false || syncResult?.state === 'error') {
    renderSyncProgressState({ provider: prefs.provider, phase: 'error', label: `同步未完成：${syncErrorLabel(syncResult?.error)}`, percent: 100 });
    hideSyncProgress(1800);
    return;
  }
  if (syncResult?.action === 'disabled') {
    hideSyncProgress();
    return;
  }
  const doneLabel = syncResult?.action === 'pushed' ? '本机进度已上传' : '本机与云端已一致';
  renderSyncProgressState({ provider: prefs.provider, phase: 'done', label: doneLabel, percent: 100 });
  hideSyncProgress(500);
}

async function runCloseSyncFlow() {
  if (syncProgressUI.closeInProgress) return;
  syncProgressUI.closeInProgress = true;
  syncProgressUI.startupSkipped = true;
  let prefs = null;
  try { prefs = await window.englishAnki.syncPreferences?.(); } catch {}
  if (!prefs?.configured || !prefs?.auto || isMobileSettings()) {
    window.englishAnki.confirmClose();
    return;
  }
  window.englishAnki.confirmClose({ waitForSync: true });
  let closed = false;
  const finishClose = (skipSync = false) => {
    if (closed) return;
    closed = true;
    clearTimeout(syncProgressUI.hideTimer);
    if (skipSync) window.englishAnki.cancelSync?.();
    hideSyncProgress();
    window.englishAnki.confirmClose({ skipSync });
  };
  showSyncProgress({
    context: 'exit',
    provider: prefs.provider,
    title: '正在同步并准备退出',
    label: '本机数据已保存，正在连接同步服务…',
    percent: 6,
    skipLabel: '跳过并直接退出',
    onSkip: () => finishClose(true)
  });
  let result = null;
  try {
    result = await window.englishAnki.autoSyncData({ allowPull: false, context: 'exit' });
  } catch (error) {
    result = { ok: false, state: 'error', error: error?.message || 'network-error' };
  }
  if (closed) return;
  if (result?.action === 'conflict' || result?.state === 'conflict') {
    renderSyncProgressState({ provider: prefs.provider, phase: 'conflict', label: '两端有冲突，未覆盖数据，即将退出…', percent: 100 });
    syncProgressUI.hideTimer = setTimeout(() => finishClose(false), 1100);
    return;
  }
  if (result?.ok === false || result?.state === 'error') {
    renderSyncProgressState({ provider: prefs.provider, phase: 'error', label: `同步未完成（${syncErrorLabel(result?.error)}），本机已保存`, percent: 100 });
    syncProgressUI.hideTimer = setTimeout(() => finishClose(false), 1200);
    return;
  }
  const doneLabel = result?.action === 'pushed' ? '已上传最新进度，正在退出…'
    : result?.action === 'remote-pending' ? '云端有新进度（下次打开时拉取），正在退出…'
      : '本机与云端已一致，正在退出…';
  renderSyncProgressState({ provider: prefs.provider, phase: 'done', label: doneLabel, percent: 100 });
  syncProgressUI.hideTimer = setTimeout(() => finishClose(false), 380);
}

async function init() {
  const [builtinPayload, releasePayload, storyPayload, overridePayload] = await Promise.all([
    window.englishAnki.loadBuiltinWords(),
    window.englishAnki.loadMemoryRelease(),
    window.englishAnki.loadMemoryStories(),
    window.englishAnki.loadMemoryStoryOverrides()
  ]);
  await loadWordAudioIndex();
  const manifest = builtinPayload?.manifest || {};
  const builtinWords = Array.isArray(builtinPayload?.words)
    ? builtinPayload.words
    : (Array.isArray(builtinPayload) ? builtinPayload : []);
  const definitions = deckDefinitionsFromManifest(manifest);
  if (definitions.length) deckDefinitions = definitions;
  const mainDecks = deckDefinitions.filter(deck => deck.tier === null);
  activeDefaultDeckId = mainDecks.some(deck => deck.id === manifest.defaultDeck)
    ? manifest.defaultDeck
    : (mainDecks[0]?.id || FALLBACK_DECK_ID);
  releaseInfo = releasePayload || {};
  // 词库不再按审核数量截断：3000 词全部可查看，
  // 未配插画的卡片由 story-image-error 占位降级展示。
  words = linkBaseCards(builtinWords);
  const primaryDeck = deckDefinitions.find(deck => deck.id === defaultDeckId()) || deckDefinitions[0];
  const releaseDeck = deckDefinitions.find(deck => deck.id === (releaseInfo.deckId || primaryDeck?.id)) || primaryDeck;
  if (releaseDeck) {
    releaseDeck.name = releaseInfo.title || releaseDeck.name;
    releaseDeck.short = releaseInfo.shortTitle || releaseDeck.short;
    releaseDeck.desc = releaseInfo.description || releaseDeck.desc;
  }
  const baseStories = new Map((storyPayload?.cards || []).map(story => [story.id, story]));
  const overrides = new Map((overridePayload?.cards || []).map(story => [story.id, story]));
  memoryStories = new Map(words.map(sourceWord => {
    const storySourceId = sourceWord.baseWordId || sourceWord.id;
    const story = baseStories.get(storySourceId) || {};
    const override = overrides.get(storySourceId) || {};
    if (!story.anchor && !override.anchor) return null;
    if (!story.sentence && !override.sentence) return null;
    const merged = {
      ...sourceWord,
      ...story,
      ...override,
      scene: { ...(story.scene || {}), ...(override.scene || {}) },
      review: { ...(story.review || {}), ...(override.review || {}) }
    };
    // 内置词表是词形和顺序的权威来源。
    merged.id = sourceWord.id;
    merged.word = sourceWord.word;
    return [merged.id, merged];
  }).filter(Boolean));
  const loadedState = await window.englishAnki.loadData();
  state = normalizeState(loadedState);
  try {
    const corruptBackup = await window.englishAnki.dataCorruption?.();
    if (corruptBackup) setTimeout(() => toast(`检测到损坏的学习数据，原文件已保留为 ${corruptBackup}`), 900);
  } catch {}
  selectedDeck = state.selectedDeck || defaultDeckId();
  ensureSyncProgressSubscription();
  registerMobileSyncLifecycle();
  window.englishAnki.onBeforeClose?.(() => {
    if (!isMobileSettings() && $('#settingsModal')?.classList.contains('open')) {
      if (settingsOperationBusy || settingsSyncBusy || (settingsDirty() && !confirm('设置有未保存更改，确定放弃并退出应用吗？'))) {
        window.englishAnki.cancelClose?.();
        return;
      }
    }
    clearTimeout(saveTimer);
    Promise.resolve(window.englishAnki.saveData(state))
      .then(saved => {
        if (saved === false) throw new Error('save-failed');
        void runCloseSyncFlow();
      })
      .catch(() => {
        window.englishAnki.cancelClose?.();
        toast('学习数据保存失败，已取消关闭；请检查磁盘空间或占用数据文件的程序');
      });
  });
  applyZoom();
  let zoomResizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(zoomResizeFrame);
    zoomResizeFrame = requestAnimationFrame(applyZoom);
  });
  document.body.classList.toggle('dark', state.settings.theme === 'dark');
  applyPerformanceMode();
  bindEvents();
  renderHome();
  if (!loadedState || loadedState.version !== 4) persist(false);
  void runStartupSync();
  try {
    const update = await window.englishAnki.updateStatus();
    if (update?.result?.available) setTimeout(() => toast(`发现新版本 ${update.result.version}，可在设置中查看`), 1000);
  } catch {}
}

init().catch(error => {
  console.error(error);
  document.body.innerHTML = `<div style="padding:50px;font-family:sans-serif"><h2>应用启动失败</h2><p>${escapeHtml(error.message)}</p></div>`;
});
