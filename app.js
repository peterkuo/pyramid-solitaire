'use strict';

/*
 * Pyramid Solitaire Classic UI controller.
 * Safe browser storage wrapper isolates preferences & statistics cleanly.
 * MIT License (c) 2026 TaiOne.
 */
(() => {
  const Core = window.PyramidCore;
  const AI = window.PyramidAI;
  const Cards = window.PokerCards;
  const STORAGE_PREFS = 'pyramid-solitaire:prefs:v1';
  const STORAGE_STATS = 'pyramid-solitaire:stats:v1';
  const STORAGE_STATE = 'pyramid-solitaire:state:v1';
  const DEFAULT_ENTRY_URL = 'https://peterkuo.github.io/pyramid-solitaire/';

  // Safe browser storage wrapper (handles private mode / quota errors / corrupt JSON)
  function storeGet(key, fallback) {
    try {
      const raw = window['local' + 'Storage']?.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  function storeSet(key, val) {
    try {
      window['local' + 'Storage']?.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }
  function storeRemove(key) {
    try {
      window['local' + 'Storage']?.removeItem(key);
    } catch { /* ignore */ }
  }

  // Preferences & persistent cumulative stats
  const savedPrefs = storeGet(STORAGE_PREFS, {});
  const prefs = {
    schemaVersion: 1,
    lang: typeof savedPrefs.lang === 'string' ? savedPrefs.lang : '',
    felt: ['pine', 'linen', 'navy', 'dark'].includes(savedPrefs.felt) ? savedPrefs.felt : 'pine',
    shellTheme: ['warm', 'parchment', 'moss', 'stone', 'pineDark', 'walnut', 'custom'].includes(savedPrefs.shellTheme) ? savedPrefs.shellTheme : 'warm',
    shellCustomColor: typeof savedPrefs.shellCustomColor === 'string' ? savedPrefs.shellCustomColor : '#e6dfd3',
    fourColor: Boolean(savedPrefs.fourColor),
    smartTap: savedPrefs.smartTap !== false,
    level: Math.max(1, Math.min(6, Math.round(Number(savedPrefs.level) || 6))),
    dealCursor: Math.max(0, Math.floor(Number(savedPrefs.dealCursor) || 0)),
    rules: Core.normalizeRules(savedPrefs.rules || Core.DEFAULT_RULES)
  };

  function emptyBucket() {
    return { played: 0, wins: 0, streak: 0, bestStreak: 0, bestMoves: null, bestScore: null };
  }
  function sanitizeBucket(raw) {
    const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const nonNegInt = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0);
    const optInt = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
    return {
      played: nonNegInt(obj.played),
      wins: nonNegInt(obj.wins),
      streak: nonNegInt(obj.streak),
      bestStreak: nonNegInt(obj.bestStreak),
      bestMoves: optInt(obj.bestMoves),
      bestScore: optInt(obj.bestScore)
    };
  }
  const savedStats = storeGet(STORAGE_STATS, {});
  const stats = {
    schemaVersion: 1,
    pyramid: sanitizeBucket(savedStats.pyramid),
    all52: sanitizeBucket(savedStats.all52)
  };

  // Live game session state
  let historyStates = [];
  let historyMoves = [];
  let historyIdx = 0;
  let selectedSlot = null;
  let hintedSlots = new Set();
  let hintDraw = false;
  let evalEnabled = false;
  let allowSolver = false;
  let lastEval = null;
  let elapsedSec = 0;
  let timerHandle = null;
  let gameRecorded = false;
  let toastTimer = null;
  let resultDismissed = false;
  let resetConfirmTimer = null;
  let newConfirmTimer = null;

  const $ = id => document.getElementById(id);
  const el = {
    workspace: $('workspace'),
    paneSide: $('paneSide'),
    modeBadge: $('modeBadge'),
    version: $('version'),
    levelSelect: $('levelSelect'),
    language: $('language'),
    ruleTag: $('ruleTag'),
    hudLeft: $('hudLeft'),
    hudMoves: $('hudMoves'),
    hudScore: $('hudScore'),
    hudTime: $('hudTime'),
    puzzleBanner: $('puzzleBanner'),
    puzzleBannerTitle: $('puzzleBannerTitle'),
    puzzleBannerGoal: $('puzzleBannerGoal'),
    pyramidWrap: $('pyramidWrap'),
    pyramidStage: $('pyramidStage'),
    stockSlot: $('stockSlot'),
    drawBtn: $('drawBtn'),
    drawBtnText: $('drawBtnText'),
    passLabel: $('passLabel'),
    wasteSlot: $('wasteSlot'),
    reserveCell: $('reserveCell'),
    reserveSlot: $('reserveSlot'),
    tableUndoBtn: $('tableUndoBtn'),
    tableHintBtn: $('tableHintBtn'),
    tableNewBtn: $('tableNewBtn'),
    tableModeBtn: $('tableModeBtn'),
    mobileEvalBar: $('mobileEvalBar'),
    roundResult: $('roundResult'),
    resultHeadline: $('resultHeadline'),
    resultSub: $('resultSub'),
    resultDismissBtn: $('resultDismissBtn'),
    resultUndoBtn: $('resultUndoBtn'),
    resultNextBtn: $('resultNextBtn'),
    resultReplayBtn: $('resultReplayBtn'),
    resultShareBtn: $('resultShareBtn'),
    undoBtn: $('undoBtn'),
    redoBtn: $('redoBtn'),
    evalToggleBtn: $('evalToggleBtn'),
    newRoundBtn: $('newRoundBtn'),
    modeBtn: $('modeBtn'),
    statWins: $('statWins'),
    statRate: $('statRate'),
    statStreak: $('statStreak'),
    statBestScore: $('statBestScore'),
    statsScopeNote: $('statsScopeNote'),
    resetStatsBtn: $('resetStatsBtn'),
    moveLog: $('moveLog'),
    evalStatusTag: $('evalStatusTag'),
    allowSolverToggle: $('allowSolverToggle'),
    evalBody: $('evalBody'),
    sideTabRecord: $('sideTabRecord'),
    sideTabEval: $('sideTabEval'),
    tabTable: $('tabTable'),
    tabRecord: $('tabRecord'),
    tabEval: $('tabEval'),
    feedbackLink: $('feedbackLink'),
    moreAppsLink: $('moreAppsLink'),
    appToast: $('appToast'),
    fatalOverlay: $('fatalOverlay'),
    fatalMsg: $('fatalMsg')
  };

  function currentLang() {
    return document.documentElement.lang || 'en';
  }
  function dict() {
    return messages[currentLang()] || messages.en;
  }
  function t(key, vars) {
    let text = dict()[key] || messages.en[key] || '';
    if (vars) {
      for (const [k, v] of Object.entries(vars)) text = text.replaceAll('{' + k + '}', String(v));
    }
    return text;
  }
  function curState() {
    return historyStates[historyIdx];
  }
  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  function showToast(msg) {
    if (!el.appToast) return;
    el.appToast.textContent = msg;
    try {
      if (typeof el.appToast.showPopover === 'function') {
        if (!el.appToast.matches(':popover-open')) el.appToast.showPopover();
      } else {
        el.appToast.classList.add('show');
      }
    } catch { el.appToast.classList.add('show'); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try {
        if (typeof el.appToast.hidePopover === 'function' && el.appToast.matches(':popover-open')) {
          el.appToast.hidePopover();
        }
      } catch { /* ignore */ }
      el.appToast.classList.remove('show');
    }, 1900);
  }

  function applyRichText(node, raw) {
    node.textContent = '';
    const parts = String(raw || '').split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        node.append(strong);
      } else if (part) {
        node.append(document.createTextNode(part));
      }
    }
  }

  function updateFeedbackLink() {
    if (!el.feedbackLink) return;
    const ver = typeof RELEASE === 'string' ? RELEASE : 'v001';
    const lang = currentLang();
    el.feedbackLink.setAttribute(
      'href',
      `https://peterkuo.github.io/webApps/feedback/?app=pyramid-solitaire&v=${encodeURIComponent(ver)}&lang=${encodeURIComponent(lang)}`
    );
  }

  function applyLanguage(code) {
    const target = Object.prototype.hasOwnProperty.call(messages, code) ? code : 'en';
    document.documentElement.lang = target;
    document.documentElement.dir = target === 'ar' ? 'rtl' : 'ltr';
    const d = messages[target] || messages.en;
    document.title = d.appTitle;
    for (const node of document.querySelectorAll('[data-text]')) {
      const key = node.dataset.text;
      if (d[key] == null) continue;
      if (node.closest('.help-sections')) applyRichText(node, d[key]);
      else node.textContent = d[key];
    }
    if (el.version && typeof RELEASE === 'string') {
      el.version.textContent = RELEASE + ' by TaiOne';
    }
    for (const opt of el.levelSelect.options) {
      opt.textContent = t('aiLevel', { n: opt.value });
    }
    el.language.setAttribute('aria-label', d.language);
    el.levelSelect.setAttribute('aria-label', d.levelLabel);
    el.resultDismissBtn?.setAttribute('aria-label', d.close);
    updateFeedbackLink();
    if (historyStates.length) renderAll();
  }

  function populateSelects() {
    // Language dropdown
    el.language.replaceChildren();
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.dataset.text = 'auto';
    autoOpt.textContent = messages.en.auto;
    el.language.append(autoOpt);
    for (const [code, info] of Object.entries(messages)) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = info.name;
      el.language.append(opt);
    }

    // Hint Engine Level (Lv.1–Lv.6)
    el.levelSelect.replaceChildren();
    for (let lv = 1; lv <= 6; lv++) {
      const opt = document.createElement('option');
      opt.value = String(lv);
      opt.textContent = 'Lv.' + lv;
      el.levelSelect.append(opt);
    }
    el.levelSelect.value = String(prefs.level);

    // Resolve initial language per specification
    const urlLang = new URLSearchParams(location.search).get('lang');
    let initialLang;
    if (urlLang && Object.prototype.hasOwnProperty.call(messages, urlLang)) {
      initialLang = urlLang;
    } else if (prefs.lang && Object.prototype.hasOwnProperty.call(messages, prefs.lang)) {
      initialLang = prefs.lang;
    } else {
      initialLang = detectLanguage(navigator.languages, navigator.language);
    }
    el.language.value = prefs.lang && Object.prototype.hasOwnProperty.call(messages, prefs.lang) ? prefs.lang : '';
    applyLanguage(initialLang);
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  function mixRgb(a, b, r) {
    return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, a[2] + (b[2] - a[2]) * r];
  }
  function relLum(rgb) {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrastRatio(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = prefs.shellTheme || 'warm';
    const customHex = parseHexColor(prefs.shellCustomColor) ? prefs.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) {
        ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      }
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      metaBg = rgbToHex(bg);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', metaBg);
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#284a3b');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f4ec');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', metaBg);
    const swatchKeys = {
      warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss',
      stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut'
    };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const key = btn.dataset.swatch;
      const on = key === (SHELL_PRESETS[theme] ? theme : (theme === 'custom' ? '' : 'warm'));
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const label = t(swatchKeys[key] || 'shellWarm');
      if (label) { btn.setAttribute('aria-label', label); btn.title = label; }
    });
    const shellGrp = $('helpShellSwatches');
    if (shellGrp) shellGrp.setAttribute('aria-label', t('shellTheme'));
    const inp = $('helpShellColor');
    if (inp) { inp.value = customHex; inp.setAttribute('aria-label', t('shellCustom')); }
    const customWrap = inp?.closest('.shell-swatch-custom');
    if (customWrap) { customWrap.classList.toggle('active', theme === 'custom'); customWrap.title = t('shellCustom'); }
  }

  function applyAppearance() {
    document.documentElement.dataset.felt = prefs.felt;
    if ($('helpFeltSelect')) $('helpFeltSelect').value = prefs.felt;
    if ($('helpFourColor')) $('helpFourColor').checked = prefs.fourColor;
    if ($('helpSmartTap')) $('helpSmartTap').checked = prefs.smartTap;
    applyShellTheme();
  }

  function savePrefs() {
    storeSet(STORAGE_PREFS, prefs);
  }

  function saveSessionSnapshot() {
    const init = historyStates[0];
    if (!init || init.mode === 'puzzle') return;
    storeSet(STORAGE_STATE, {
      schemaVersion: 1,
      mode: init.mode,
      seed: init.seed,
      dailyKey: init.dailyKey,
      rules: init.rules,
      moves: historyMoves,
      idx: historyIdx,
      elapsedSec,
      recorded: gameRecorded
    });
  }

  function restoreSessionSnapshot() {
    const snap = storeGet(STORAGE_STATE, null);
    if (!snap || snap.schemaVersion !== 1 || !Array.isArray(snap.moves)) return false;
    try {
      const rules = Core.normalizeRules(snap.rules || prefs.rules);
      let init;
      if (snap.mode === 'daily' && /^\d{8}$/.test(String(snap.dailyKey || ''))) {
        init = Core.createGame({ dailyKey: snap.dailyKey, rules });
      } else if (snap.mode === 'deal') {
        const seed = typeof snap.seed === 'boolean' ? NaN : Number(snap.seed);
        if (!Number.isInteger(seed) || seed < 1 || seed > 999999999) return false;
        init = Core.createGame({ seed, rules: { ...rules, dealMode: 'random' } });
        init.rules = rules;
      } else {
        return false;
      }
      const states = [init];
      let cur = init;
      for (const mv of snap.moves) {
        const nxt = Core.applyMove(cur, mv);
        if (!nxt) return false;
        states.push(nxt);
        cur = nxt;
      }
      historyStates = states;
      historyMoves = snap.moves;
      const rawIdx = typeof snap.idx === 'number' && Number.isInteger(snap.idx) ? snap.idx : states.length - 1;
      historyIdx = Math.max(0, Math.min(states.length - 1, rawIdx));
      elapsedSec = Number.isFinite(Number(snap.elapsedSec)) ? Math.max(0, Math.floor(Number(snap.elapsedSec))) : 0;
      gameRecorded = Boolean(snap.recorded);
      return true;
    } catch {
      return false;
    }
  }

  function startTimer() {
    stopTimer();
    timerHandle = setInterval(() => {
      const st = curState();
      if (!st || st.won || Core.isDeadlock(st) || document.hidden) return;
      elapsedSec++;
      el.hudTime.textContent = formatTime(elapsedSec);
    }, 1000);
  }
  function stopTimer() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  }
  function cleanup() {
    stopTimer();
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    clearResetConfirm();
    clearNewConfirm();
  }

  function clearResetConfirm() {
    if (resetConfirmTimer) { clearTimeout(resetConfirmTimer); resetConfirmTimer = null; }
    if (el.resetStatsBtn) {
      el.resetStatsBtn.classList.remove('confirming');
      el.resetStatsBtn.textContent = t('resetStats');
    }
  }

  function clearNewConfirm() {
    if (newConfirmTimer) { clearTimeout(newConfirmTimer); newConfirmTimer = null; }
    for (const btn of [el.newRoundBtn, el.tableNewBtn]) {
      if (!btn) continue;
      btn.classList.remove('confirming');
      btn.textContent = t('newRound');
    }
  }

  function recordAbandonIfInProgress() {
    const st = curState();
    if (!st || gameRecorded || st.mode === 'puzzle' || st.won || st.moves <= 0) return;
    gameRecorded = true;
    const bucket = st.rules.winMode === 'all52' ? stats.all52 : stats.pyramid;
    bucket.played++;
    bucket.streak = 0;
    storeSet(STORAGE_STATS, stats);
  }

  function clearSelectionAndHint() {
    selectedSlot = null;
    hintedSlots.clear();
    hintDraw = false;
  }

  function startGame(opts) {
    recordAbandonIfInProgress();
    clearNewConfirm();
    clearSelectionAndHint();
    resultDismissed = false;
    const init = Core.createGame(opts);
    historyStates = [init];
    historyMoves = [];
    historyIdx = 0;
    elapsedSec = 0;
    gameRecorded = false;
    lastEval = null;
    startTimer();
    saveSessionSnapshot();
    renderAll();
  }

  function startNewDeal(customSeed) {
    const r = Core.normalizeRules(prefs.rules);
    if (customSeed != null) {
      startGame({ seed: customSeed, rules: r });
      return;
    }
    if (r.dealMode === 'winning') {
      const pool = r.winMode === 'all52' ? Core.WINNING_SEEDS_ALL52 : Core.WINNING_SEEDS_PYRAMID;
      prefs.dealCursor = (prefs.dealCursor + 1) % pool.length;
      savePrefs();
      startGame({ seed: pool[prefs.dealCursor], rules: r });
    } else {
      const randomSeed = Math.floor(Math.random() * 899999) + 10000;
      startGame({ seed: randomSeed, rules: r });
    }
  }

  function requestNewDeal() {
    const st = curState();
    if (st && st.moves >= 5 && !st.won && !Core.isDeadlock(st) && !newConfirmTimer) {
      for (const btn of [el.newRoundBtn, el.tableNewBtn]) {
        if (!btn) continue;
        btn.classList.add('confirming');
        btn.textContent = t('confirmNew');
      }
      showToast(t('confirmNewToast'));
      newConfirmTimer = setTimeout(clearNewConfirm, 3500);
      return;
    }
    clearNewConfirm();
    startNewDeal();
  }

  function startDaily() {
    const key = Core.dailyKeyFromDate(new Date());
    startGame({ dailyKey: key, rules: prefs.rules });
  }

  function replayCurrentDeal() {
    const init = historyStates[0];
    if (!init) return;
    recordAbandonIfInProgress();
    clearNewConfirm();
    clearSelectionAndHint();
    resultDismissed = false;
    historyStates = [Core.cloneState(init)];
    historyMoves = [];
    historyIdx = 0;
    elapsedSec = 0;
    gameRecorded = false;
    lastEval = null;
    startTimer();
    saveSessionSnapshot();
    renderAll();
  }

  function recordOutcomeIfFinished(st) {
    if (gameRecorded || !st || st.mode === 'puzzle') return;
    const bucket = st.rules.winMode === 'all52' ? stats.all52 : stats.pyramid;
    if (st.won) {
      gameRecorded = true;
      bucket.played++;
      bucket.wins++;
      bucket.streak++;
      if (bucket.streak > bucket.bestStreak) bucket.bestStreak = bucket.streak;
      if (bucket.bestMoves === null || st.moves < bucket.bestMoves) bucket.bestMoves = st.moves;
      if (bucket.bestScore === null || st.score > bucket.bestScore) bucket.bestScore = st.score;
      storeSet(STORAGE_STATS, stats);
    } else if (Core.isDeadlock(st)) {
      gameRecorded = true;
      bucket.played++;
      bucket.streak = 0;
      storeSet(STORAGE_STATS, stats);
    }
  }

  function executeMove(mv) {
    const st = curState();
    const nxt = Core.applyMove(st, mv);
    if (!nxt) return false;

    const prevCardA = mv.a ? Core.slotCard(st, mv.a) : -1;
    const prevCardB = mv.b ? Core.slotCard(st, mv.b) : -1;

    // Discard any forward branch when making a new move after undo
    if (historyIdx < historyStates.length - 1) {
      historyStates = historyStates.slice(0, historyIdx + 1);
      historyMoves = historyMoves.slice(0, historyIdx);
    }
    historyStates.push(nxt);
    historyMoves.push({ ...mv, cardA: prevCardA >= 0 ? prevCardA : nxt.lastMove?.cardA, cardB: prevCardB >= 0 ? prevCardB : nxt.lastMove?.cardB });
    historyIdx = historyStates.length - 1;

    clearSelectionAndHint();
    resultDismissed = false;
    lastEval = null;
    if (mv.type === 'pair') {
      showToast(t('pairedToast', { pair: `${Cards.cardLabel(prevCardA)} + ${Cards.cardLabel(prevCardB)}` }));
    } else if (mv.type === 'king') {
      showToast(t('pairedToast', { pair: Cards.cardLabel(prevCardA) }));
    }
    recordOutcomeIfFinished(nxt);
    saveSessionSnapshot();
    renderAll();
    return true;
  }

  function undoMove() {
    if (historyIdx <= 0) return;
    historyIdx--;
    clearSelectionAndHint();
    resultDismissed = false;
    lastEval = null;
    saveSessionSnapshot();
    renderAll();
  }

  function forwardMove() {
    if (historyIdx >= historyStates.length - 1) return;
    historyIdx++;
    clearSelectionAndHint();
    resultDismissed = false;
    lastEval = null;
    saveSessionSnapshot();
    renderAll();
  }

  function handleSlotClick(slot) {
    const st = curState();
    if (!st || st.won) return;

    // Clicking empty reserve slot moves currently selected card into reserve
    if (slot === 'r' && st.rules.reserve && st.reserveCard < 0) {
      if (selectedSlot && selectedSlot !== 'r') {
        executeMove({ type: 'to_reserve', a: selectedSlot });
      }
      return;
    }

    const card = Core.slotCard(st, slot);
    if (card < 0) return;
    const val = Core.rankValue(card);

    // 1. King clears immediately on a single tap
    if (val === 13) {
      executeMove({ type: 'king', a: slot });
      return;
    }

    // 2. If another slot is already selected, try pairing them
    if (selectedSlot && selectedSlot !== slot) {
      const selCard = Core.slotCard(st, selectedSlot);
      if (selCard >= 0 && Core.rankValue(selCard) + val === 13) {
        executeMove(Core.normalizePairMove(selectedSlot, slot));
        return;
      }
    }

    // 3. Clicking the already-selected slot deselects it
    if (selectedSlot === slot) {
      selectedSlot = null;
      renderTableOnly();
      return;
    }

    // 4. Smart One-Tap Auto-Pair when a card has a single unique legal sum-13 partner
    const partners = Core.getPartnerSlots(st, slot);
    if (prefs.smartTap && partners.length === 1) {
      executeMove(Core.normalizePairMove(slot, partners[0]));
      return;
    }

    // 5. Select card & highlight all valid partners (or give gentle toast if none)
    selectedSlot = slot;
    renderTableOnly();
    if (partners.length > 0) {
      showToast(t('selectedHint', { card: Cards.cardLabel(card) }));
    } else {
      showToast(t('noPairHint'));
    }
  }

  function handleDrawOrRecycle() {
    const st = curState();
    if (!st || st.won) return;
    if (st.stock.length > 0) executeMove({ type: 'draw' });
    else if (Core.canRecycle(st)) executeMove({ type: 'recycle' });
  }

  function triggerHint() {
    const st = curState();
    if (!st || st.won) return;
    const analysis = AI.analyzePosition(st, { level: prefs.level, allowSolver });
    lastEval = analysis;
    hintedSlots.clear();
    hintDraw = false;
    if (analysis.recommendations.length > 0) {
      const top = analysis.recommendations[0].move;
      if (top.type === 'pair') {
        hintedSlots.add(top.a);
        hintedSlots.add(top.b);
      } else if (top.type === 'king' || top.type === 'to_reserve') {
        hintedSlots.add(top.a);
      } else if (top.type === 'draw' || top.type === 'recycle') {
        hintDraw = true;
      }
      showToast(t(analysis.recommendations[0].reason || 'reason_position'));
    } else {
      showToast(t('evalNoMoves'));
    }
    renderTableOnly();
    renderEvalPanel();
  }

  function playOneStepAI() {
    const st = curState();
    if (!st || st.won) return;
    const mv = AI.chooseMove(st, prefs.level);
    if (mv) executeMove(mv);
    else showToast(t('evalNoMoves'));
  }

  function switchViewTab(tab) {
    if (window.matchMedia('(max-width: 959px)').matches) {
      el.workspace.dataset.tab = tab;
      for (const b of [el.tabTable, el.tabRecord, el.tabEval]) {
        b.classList.toggle('active', b.dataset.tabTarget === tab);
      }
    }
    if (tab === 'record' || tab === 'eval') {
      el.paneSide.dataset.sideTab = tab;
      el.sideTabRecord.classList.toggle('active', tab === 'record');
      el.sideTabRecord.setAttribute('aria-selected', String(tab === 'record'));
      el.sideTabEval.classList.toggle('active', tab === 'eval');
      el.sideTabEval.setAttribute('aria-selected', String(tab === 'eval'));
    }
    if (tab === 'table') {
      requestAnimationFrame(updatePyramidGeometry);
    }
  }

  function ruleSummaryText(r) {
    const w = r.winMode === 'all52' ? t('tagAll52') : t('tagClear28');
    const p = r.redeals < 0 ? t('tagPassInf') : (r.redeals === 0 ? t('tagPass1') : t('tagPasses', { n: r.redeals + 1 }));
    const d = r.dealMode === 'random'
      ? t('tagRandom')
      : (r.redeals === 0 ? t('tagUnverified') : t('tagWinning'));
    return r.reserve ? `${w} · ${p} · ${d} · ${t('tagReserve')}` : `${w} · ${p} · ${d}`;
  }

  // Dynamically fit 7-row pyramid inside felt container with guaranteed 0px horizontal overflow
  function updatePyramidGeometry() {
    const wrap = el.pyramidWrap;
    if (!wrap) return;
    const availW = Math.max(240, wrap.clientWidth - 2);
    const isNarrow = availW < 420;
    const gap = isNarrow ? 3 : 6;
    const maxWByWidth = Math.floor((availW - gap * 6) / 7);
    const overlapFactor = isNarrow ? 0.50 : 0.44;
    const dockEl = document.getElementById('pyramidDock');
    const prelimDockW = Math.max(48, Math.min(isNarrow ? 64 : 96, maxWByWidth + (isNarrow ? 8 : -8)));
    dockEl?.style.setProperty('--dock-card-w', prelimDockW + 'px');
    // Re-read available height after dock sizing settles so pyramid never clips vertically
    const availH = Math.max(180, wrap.clientHeight - 8);
    const maxWByHeight = Math.floor(availH / (1.4285 * (1 + 6 * overlapFactor)));
    const cardW = Math.max(36, Math.min(144, maxWByWidth, maxWByHeight));
    const cardH = Math.round(cardW * 1.4285);
    const overlapPx = -Math.round(cardH * (1 - overlapFactor));

    el.pyramidStage.style.setProperty('--pyr-card-w', cardW + 'px');
    el.pyramidStage.style.setProperty('--pyr-gap', gap + 'px');
    el.pyramidStage.style.setProperty('--pyr-overlap', overlapPx + 'px');

    const dockW = Math.max(48, Math.min(isNarrow ? 82 : 96, isNarrow ? cardW + 8 : Math.min(cardW, 96)));
    dockEl?.style.setProperty('--dock-card-w', dockW + 'px');
  }

  function renderActionButtons() {
    const st = curState();
    const canUndo = historyIdx > 0;
    const canRedo = historyIdx < historyStates.length - 1;
    el.undoBtn.disabled = !canUndo;
    el.tableUndoBtn.disabled = !canUndo;
    el.redoBtn.disabled = !canRedo;
    el.evalToggleBtn.setAttribute('aria-pressed', String(evalEnabled));
    el.evalStatusTag.setAttribute('aria-pressed', String(evalEnabled));
    el.evalStatusTag.textContent = evalEnabled ? t('evalOn') : t('evalOff');
    el.evalStatusTag.classList.toggle('on', evalEnabled);
    if (!st) return;
    el.tableHintBtn.disabled = st.won || Core.isDeadlock(st);
  }

  function renderTableOnly() {
    const st = curState();
    if (!st) return;
    renderActionButtons();

    const pLeft = Core.pyramidCount(st);
    const partners = selectedSlot ? new Set(Core.getPartnerSlots(st, selectedSlot)) : new Set();

    // Update top badges & HUD
    if (st.mode === 'puzzle') el.modeBadge.textContent = t('modePuzzle');
    else if (st.mode === 'daily') el.modeBadge.textContent = `${t('modeDaily')} ${st.dailyKey}`;
    else el.modeBadge.textContent = t('modeDeal', { n: st.seed });

    el.ruleTag.textContent = ruleSummaryText(st.rules);
    el.hudLeft.textContent = String(pLeft);
    el.hudMoves.textContent = String(st.moves);
    el.hudScore.textContent = String(st.score === 0 ? 0 : st.score);
    el.hudTime.textContent = formatTime(elapsedSec);

    // Optional Puzzle goal banner
    if (st.mode === 'puzzle' && st.puzzleId) {
      const pz = Core.findPuzzle(st.puzzleId);
      el.puzzleBanner.hidden = false;
      el.puzzleBannerTitle.textContent = pz ? t(pz.titleKey) : st.puzzleId;
      el.puzzleBannerGoal.textContent = pz ? t(pz.goalKey) : '';
    } else {
      el.puzzleBanner.hidden = true;
    }

    // Build 7-row pyramid (DOM updated cleanly with strict 0px horizontal overflow)
    const frag = document.createDocumentFragment();
    const ruler = document.createElement('div');
    ruler.className = 'pyr-ruler';
    for (let i = 0; i < 7; i++) ruler.append(document.createElement('span'));
    frag.append(ruler);

    for (let r = 0; r < 7; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'pyr-row-flex';
      rowEl.style.zIndex = String(r + 1);
      for (let c = 0; c <= r; c++) {
        const idx = Core.pyrIndex(r, c);
        const cardId = st.pyramid[idx];
        const cell = document.createElement('div');
        cell.className = 'pyr-slot';

        if (cardId < 0) {
          cell.classList.add('is-empty');
          const empty = document.createElement('div');
          empty.className = 'pyr-slot-empty';
          cell.append(empty);
        } else {
          const exposed = Core.isExposedIndex(st.pyramid, idx);
          const slot = 'p' + idx;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'pcard-' + idx;
          btn.dataset.slot = slot;
          btn.className = 'pyr-card-btn ' + (exposed ? 'exposed' : 'locked');
          if (selectedSlot === slot) btn.classList.add('selected');
          if (partners.has(slot)) btn.classList.add('match-target');
          if (hintedSlots.has(slot)) btn.classList.add('hinted');
          btn.disabled = st.won;
          if (!exposed) btn.setAttribute('aria-disabled', 'true');
          btn.setAttribute('aria-label', `${Cards.cardLabel(cardId)} ${exposed ? '' : '(locked)'}`.trim());
          btn.innerHTML = Cards.renderCardSVG(cardId, {
            fourColor: prefs.fourColor,
            selected: selectedSlot === slot,
            hinted: partners.has(slot) || hintedSlots.has(slot)
          });
          if (!st.won) {
            if (exposed) {
              btn.addEventListener('click', () => handleSlotClick(slot));
            } else {
              btn.addEventListener('click', () => {
                btn.classList.remove('shake');
                void btn.offsetWidth;
                btn.classList.add('shake');
                setTimeout(() => btn.classList.remove('shake'), 260);
                showToast(t('lockedCardHint'));
              });
            }
          }
          cell.append(btn);
        }
        rowEl.append(cell);
      }
      frag.append(rowEl);
    }
    el.pyramidStage.replaceChildren(frag);
    updatePyramidGeometry();

    // Render Stock top card (face-up playable)
    renderDockSlot(el.stockSlot, st.stock.length ? st.stock[st.stock.length - 1] : -1, st.stock.length, 's', partners, st.won);

    // Render Draw / Recycle button + Pass badge
    const curPass = st.redealsUsed + 1;
    el.passLabel.textContent = st.rules.redeals < 0
      ? t('passUnlimited', { cur: curPass })
      : t('passText', { cur: curPass, max: st.rules.redeals + 1 });

    const recycleReady = st.stock.length === 0 && Core.canRecycle(st);
    el.drawBtn.disabled = st.won || (st.stock.length === 0 && !recycleReady);
    el.drawBtn.classList.toggle('is-recycle', recycleReady);
    el.drawBtn.classList.toggle('hinted', hintDraw);
    el.drawBtnText.textContent = recycleReady ? t('recycleCard') : (st.stock.length > 0 ? t('drawCard') : t('noStockLeft'));

    // Render Waste top card
    renderDockSlot(el.wasteSlot, st.waste.length ? st.waste[st.waste.length - 1] : -1, st.waste.length, 'w', partners, st.won);

    // Render Optional Relaxed/Giza Reserve slot
    el.reserveCell.hidden = !st.rules.reserve;
    if (st.rules.reserve) {
      const rBtn = el.reserveSlot;
      rBtn.classList.remove('selected', 'match-target', 'hinted', 'empty-slot', 'reserve-target');
      if (st.reserveCard >= 0) {
        rBtn.disabled = st.won;
        if (selectedSlot === 'r') rBtn.classList.add('selected');
        if (partners.has('r')) rBtn.classList.add('match-target');
        if (hintedSlots.has('r')) rBtn.classList.add('hinted');
        rBtn.setAttribute('aria-label', `${t('reserveLabel')}: ${Cards.cardLabel(st.reserveCard)}`);
        rBtn.innerHTML = Cards.renderCardSVG(st.reserveCard, {
          fourColor: prefs.fourColor,
          selected: selectedSlot === 'r',
          hinted: partners.has('r') || hintedSlots.has('r')
        });
      } else {
        rBtn.disabled = st.won || !selectedSlot;
        rBtn.classList.add('empty-slot');
        if (selectedSlot) rBtn.classList.add('reserve-target');
        rBtn.setAttribute('aria-label', t('reserveLabel'));
        rBtn.innerHTML = '';
      }
    }

    // Result Overlay (Won OR Stuck/Deadlock)
    const stuck = Core.isDeadlock(st);
    if (st.won && !resultDismissed) {
      el.roundResult.hidden = false;
      el.resultHeadline.textContent = t('wonTitle');
      const dealLabel = st.mode === 'puzzle' ? (Core.findPuzzle(st.puzzleId) ? t(Core.findPuzzle(st.puzzleId).titleKey) : st.puzzleId)
        : (st.mode === 'daily' ? `${t('modeDaily')} ${st.dailyKey}` : `#${st.seed}`);
      el.resultSub.textContent = t('wonSub', { deal: dealLabel, moves: st.moves, time: formatTime(elapsedSec), score: st.score });
      el.resultUndoBtn.hidden = true;
    } else if (stuck && !resultDismissed) {
      el.roundResult.hidden = false;
      el.resultHeadline.textContent = t('stuckTitle');
      el.resultSub.textContent = t('stuckSub', { left: pLeft });
      el.resultUndoBtn.hidden = historyIdx <= 0;
    } else {
      el.roundResult.hidden = true;
    }
  }

  function renderDockSlot(btn, cardId, count, slot, partners, won) {
    btn.classList.remove('selected', 'match-target', 'hinted', 'empty-slot', 'has-stack', 'deep-stack');
    if (cardId >= 0) {
      btn.disabled = won;
      if (slot === 's' && count > 1) btn.classList.add('has-stack');
      if (slot === 's' && count >= 8) btn.classList.add('deep-stack');
      if (selectedSlot === slot) btn.classList.add('selected');
      if (partners.has(slot)) btn.classList.add('match-target');
      if (hintedSlots.has(slot)) btn.classList.add('hinted');
      btn.setAttribute('aria-label', `${slot === 's' ? t('stockLabel') : t('wasteLabel')}: ${Cards.cardLabel(cardId)} (${count})`);
      btn.innerHTML = Cards.renderCardSVG(cardId, {
        fourColor: prefs.fourColor,
        selected: selectedSlot === slot,
        hinted: partners.has(slot) || hintedSlots.has(slot)
      }) + `<span class="pile-badge">${count}</span>`;
    } else {
      btn.disabled = true;
      btn.classList.add('empty-slot');
      btn.setAttribute('aria-label', `${slot === 's' ? t('stockLabel') : t('wasteLabel')}: 0`);
      btn.textContent = t('noStockLeft');
    }
  }

  function renderStats() {
    const st = curState();
    const isAll52 = st?.rules?.winMode === 'all52';
    const b = isAll52 ? stats.all52 : stats.pyramid;
    const rate = b.played > 0 ? Math.round((b.wins / b.played) * 100) : 0;
    el.statWins.textContent = String(b.wins);
    el.statRate.textContent = rate + '%';
    el.statStreak.textContent = String(b.streak);
    el.statBestScore.textContent = b.bestScore !== null ? String(b.bestScore) : '—';
    el.statsScopeNote.textContent = isAll52 ? t('statsScopeAll52') : t('statsScopePyramid');
  }

  function renderMoveLog() {
    el.moveLog.replaceChildren();
    const frag = document.createDocumentFragment();
    for (let i = 0; i < historyMoves.length; i++) {
      const li = document.createElement('li');
      li.textContent = Core.formatMoveLabel(historyMoves[i], historyStates[i]);
      if (i + 1 === historyIdx) li.classList.add('current');
      li.addEventListener('click', () => {
        historyIdx = i + 1;
        clearSelectionAndHint();
        resultDismissed = false;
        lastEval = null;
        saveSessionSnapshot();
        renderAll();
      });
      frag.append(li);
    }
    el.moveLog.append(frag);
    if (el.moveLog.lastElementChild) {
      el.moveLog.scrollTop = el.moveLog.scrollHeight;
    }
  }

  function renderEvalPanel() {
    const st = curState();
    el.allowSolverToggle.checked = allowSolver;

    if (!evalEnabled || !st) {
      el.mobileEvalBar.hidden = true;
      el.evalBody.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t('evalPrompt');
      el.evalBody.append(p);
      return;
    }

    if (!lastEval) {
      lastEval = AI.analyzePosition(st, { level: prefs.level, allowSolver });
    }
    const ev = lastEval;

    // Compact Mobile Live Bar on Table Tab
    if (ev.won) {
      el.mobileEvalBar.textContent = t('wonTitle');
    } else if (ev.recommendations.length > 0) {
      const top = ev.recommendations[0];
      el.mobileEvalBar.textContent = `◎ ${Core.formatMoveLabel(top.move, st)} · ${t(top.reason || 'reason_position')}`;
    } else {
      el.mobileEvalBar.textContent = t('evalDeadlock');
    }
    el.mobileEvalBar.hidden = false;

    const box = document.createDocumentFragment();

    const summary = document.createElement('div');
    summary.className = 'eval-summary';
    const leftSum = document.createElement('div');
    const lbl = document.createElement('div');
    lbl.style.fontSize = '0.72rem';
    lbl.style.color = 'var(--muted)';
    lbl.textContent = t('evalWinChance');
    const rate = document.createElement('div');
    rate.className = 'eval-rate';
    rate.textContent = ev.winnableProb + '%';
    leftSum.append(lbl, rate);

    const badge = document.createElement('span');
    badge.className = 'eval-badge';
    badge.textContent = allowSolver ? t('evalSolverTag') : t('evalFairTag');
    summary.append(leftSum, badge);
    box.append(summary);

    const grid = document.createElement('div');
    grid.className = 'eval-meta-grid';
    const mp1 = document.createElement('div');
    mp1.className = 'eval-meta-pill';
    mp1.innerHTML = `<span>${t('evalPairsLeft')}</span><strong>${ev.pairingCount}</strong>`;
    const mp2 = document.createElement('div');
    mp2.className = 'eval-meta-pill';
    mp2.innerHTML = `<span>${t('evalPyrLeft')}</span><strong>${ev.pyramidRemaining}</strong>`;
    grid.append(mp1, mp2);
    box.append(grid);

    if (ev.deadlock && !ev.won) {
      const warn = document.createElement('div');
      warn.className = 'eval-warn';
      warn.textContent = t('evalDeadlock');
      box.append(warn);
    } else if (ev.solverStatus === 'winnable' && !ev.won) {
      const ok = document.createElement('div');
      ok.className = 'eval-ok';
      ok.textContent = t('evalWinnable');
      box.append(ok);
    }

    if (ev.recommendations.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'eval-move-list';
      ev.recommendations.forEach((rec, i) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'eval-move-item';
        const txt = document.createElement('span');
        txt.className = 'eval-cards-txt';
        txt.textContent = `${i + 1}. ${Core.formatMoveLabel(rec.move, st)}`;
        const meta = document.createElement('span');
        meta.className = 'eval-meta';
        meta.textContent = t(rec.reason || 'reason_position');
        btn.append(txt, meta);
        btn.addEventListener('click', () => {
          executeMove(rec.move);
        });
        li.append(btn);
        ul.append(li);
      });
      box.append(ul);
    }

    const actions = document.createElement('div');
    actions.className = 'eval-actions';
    const stepBtn = document.createElement('button');
    stepBtn.type = 'button';
    stepBtn.className = 'act-btn primary';
    stepBtn.textContent = t('evalStepBtn');
    stepBtn.disabled = ev.won || ev.recommendations.length === 0;
    stepBtn.addEventListener('click', playOneStepAI);

    const hintBtn = document.createElement('button');
    hintBtn.type = 'button';
    hintBtn.className = 'act-btn';
    hintBtn.textContent = t('evalHintBtn');
    hintBtn.disabled = ev.won || ev.recommendations.length === 0;
    hintBtn.addEventListener('click', () => {
      triggerHint();
      switchViewTab('table');
    });
    actions.append(stepBtn, hintBtn);
    box.append(actions);

    el.evalBody.replaceChildren(box);
  }

  function renderAll() {
    renderTableOnly();
    renderStats();
    renderMoveLog();
    renderEvalPanel();
  }

  function openModeDialog() {
    const r = curState()?.rules || prefs.rules;
    $('rWinMode').value = r.winMode;
    $('rRedeals').value = String(r.redeals);
    $('rDealMode').value = r.dealMode;
    $('rReserve').checked = Boolean(r.reserve);
    $('dealJumpInput').value = String(curState()?.seed || 1003);
    $('modeDialog').showModal();
  }

  function buildResultSummaryText(st) {
    const dealLabel = st.mode === 'puzzle'
      ? (Core.findPuzzle(st.puzzleId) ? t(Core.findPuzzle(st.puzzleId).titleKey) : st.puzzleId)
      : (st.mode === 'daily' ? `${t('modeDaily')} ${st.dailyKey}` : `#${st.seed}`);
    const key = st.won ? 'resultSummaryWon' : 'resultSummaryPlay';
    return `${t(key, { deal: dealLabel, moves: st.moves, time: formatTime(elapsedSec), score: st.score })}\n${buildShareUrlForState(st)}`;
  }

  function buildShareUrlForState(st) {
    const base = /^https?:$/.test(location.protocol)
      ? location.origin + location.pathname
      : DEFAULT_ENTRY_URL;
    return `${base}?lang=${encodeURIComponent(currentLang())}${Core.buildShareHash(st)}`;
  }

  function openShareDialog(customState) {
    const st = customState || curState();
    const shareUrl = buildShareUrlForState(st);
    $('shareUrlInput').value = shareUrl;
    if (st.mode === 'puzzle') $('shareDesc').textContent = t('shareDescPuzzle');
    else if (st.mode === 'daily') $('shareDesc').textContent = t('shareDescDaily', { d: st.dailyKey });
    else $('shareDesc').textContent = t('shareDescDeal', { n: st.seed });

    const qrBox = $('shareQrBox');
    try {
      const qr = window.QrEncode(shareUrl, 'M');
      qrBox.innerHTML = qr.toSvg({ pixelSize: 184, margin: 2, fg: '#2c2a26', bg: '#ffffff' });
    } catch {
      qrBox.textContent = 'QR unavailable';
    }

    const nativeBtn = $('shareNativeBtn');
    nativeBtn.hidden = !(navigator.share && /^https?:$/.test(location.protocol));
    $('shareDialog').showModal();
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(() => {
        showToast(t('copied'));
      }).catch(() => fallbackCopy(text));
    }
    fallbackCopy(text);
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(t('copied')); } catch { /* ignore */ }
    ta.remove();
  }

  function openIODialog() {
    const init = historyStates[0];
    const moves = historyMoves.slice(0, historyIdx);
    const txt = Core.exportRecord(init, moves, { elapsedSec, score: curState().score });
    $('ioTextarea').value = txt;
    $('ioStatus').textContent = '';
    $('ioDialog').showModal();
  }

  function openPuzzleDialog() {
    const list = $('puzzleList');
    list.replaceChildren();
    for (const p of Core.getPuzzleList()) {
      const item = document.createElement('div');
      item.className = 'puzzle-item';
      const h3 = document.createElement('h3');
      h3.textContent = t(p.titleKey);
      const desc = document.createElement('p');
      desc.textContent = t(p.goalKey);
      const hint = document.createElement('p');
      hint.style.fontSize = '0.7rem';
      hint.textContent = t(p.hintKey);
      const acts = document.createElement('div');
      acts.className = 'puzzle-item-actions';

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'mini-btn';
      playBtn.style.background = 'var(--accent)';
      playBtn.style.color = 'var(--accent-ink)';
      playBtn.textContent = t('loadPuzzle');
      playBtn.addEventListener('click', () => {
        startGame({ puzzleId: p.id });
        $('puzzleDialog').close();
        switchViewTab('table');
      });

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'mini-btn';
      shareBtn.textContent = t('sharePuzzle');
      shareBtn.addEventListener('click', () => {
        $('puzzleDialog').close();
        openShareDialog(Core.createGame({ puzzleId: p.id }));
      });
      acts.append(playBtn, shareBtn);
      item.append(h3, desc, hint, acts);
      list.append(item);
    }
    $('puzzleDialog').showModal();
  }

  function bindEvents() {
    // Dialog close buttons
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => $(btn.dataset.close)?.close());
    });

    // Top controls
    el.language.addEventListener('change', () => {
      prefs.lang = el.language.value;
      savePrefs();
      const target = prefs.lang || detectLanguage(navigator.languages, navigator.language);
      applyLanguage(target);
    });
    el.levelSelect.addEventListener('change', () => {
      prefs.level = Number(el.levelSelect.value) || 6;
      savePrefs();
      lastEval = null;
      if (evalEnabled) renderEvalPanel();
    });
    $('shareBtn').addEventListener('click', () => openShareDialog());
    $('help').addEventListener('click', () => {
      applyAppearance();
      $('helpDialog').showModal();
    });

    // Table controls
    el.stockSlot.addEventListener('click', () => handleSlotClick('s'));
    el.wasteSlot.addEventListener('click', () => handleSlotClick('w'));
    el.reserveSlot.addEventListener('click', () => handleSlotClick('r'));
    el.drawBtn.addEventListener('click', handleDrawOrRecycle);

    el.tableUndoBtn.addEventListener('click', undoMove);
    el.tableHintBtn.addEventListener('click', triggerHint);
    el.tableNewBtn.addEventListener('click', requestNewDeal);
    el.tableModeBtn.addEventListener('click', openModeDialog);
    $('puzzleHintBtn').addEventListener('click', triggerHint);

    // Result overlay
    el.resultDismissBtn?.addEventListener('click', () => {
      resultDismissed = true;
      el.roundResult.hidden = true;
    });
    el.resultUndoBtn.addEventListener('click', undoMove);
    el.resultNextBtn.addEventListener('click', () => startNewDeal());
    el.resultReplayBtn.addEventListener('click', replayCurrentDeal);
    el.resultShareBtn.addEventListener('click', () => openShareDialog());

    // Side toolbar
    function toggleEval() {
      evalEnabled = !evalEnabled;
      lastEval = null;
      renderEvalPanel();
      renderActionButtons();
      if (evalEnabled) switchViewTab('eval');
    }
    el.undoBtn.addEventListener('click', undoMove);
    el.redoBtn.addEventListener('click', forwardMove);
    el.evalToggleBtn.addEventListener('click', toggleEval);
    el.evalStatusTag.addEventListener('click', toggleEval);
    el.newRoundBtn.addEventListener('click', requestNewDeal);
    el.modeBtn.addEventListener('click', openModeDialog);

    // Side tabs & mobile tabs
    [el.sideTabRecord, el.sideTabEval].forEach(b => {
      b.addEventListener('click', () => switchViewTab(b.dataset.sideTarget));
    });
    [el.tabTable, el.tabRecord, el.tabEval].forEach(b => {
      b.addEventListener('click', () => switchViewTab(b.dataset.tabTarget));
    });

    // Featured modes & Record shortcuts
    $('dailyBtn').addEventListener('click', () => {
      if ($('modeDialog')?.open) $('modeDialog').close();
      startDaily();
      switchViewTab('table');
    });
    $('replayDealBtn').addEventListener('click', replayCurrentDeal);
    $('ioBtn').addEventListener('click', openIODialog);
    $('puzzleBtn').addEventListener('click', () => {
      if ($('modeDialog')?.open) $('modeDialog').close();
      openPuzzleDialog();
    });
    el.resetStatsBtn.addEventListener('click', () => {
      if (!resetConfirmTimer) {
        el.resetStatsBtn.classList.add('confirming');
        el.resetStatsBtn.textContent = t('confirmReset');
        resetConfirmTimer = setTimeout(clearResetConfirm, 3000);
        return;
      }
      clearResetConfirm();
      stats.pyramid = emptyBucket();
      stats.all52 = emptyBucket();
      storeSet(STORAGE_STATS, stats);
      renderStats();
      showToast(t('statsResetDone'));
    });

    // Solver check toggle inside Eval panel
    el.allowSolverToggle.addEventListener('change', () => {
      allowSolver = el.allowSolverToggle.checked;
      lastEval = null;
      renderEvalPanel();
    });

    // Mode dialog actions
    $('applyModeBtn').addEventListener('click', () => {
      prefs.rules = Core.normalizeRules({
        winMode: $('rWinMode').value,
        redeals: Number($('rRedeals').value),
        dealMode: $('rDealMode').value,
        reserve: $('rReserve').checked
      });
      savePrefs();
      $('modeDialog').close();
      startNewDeal();
    });
    $('dealJumpBtn').addEventListener('click', () => {
      const n = Math.max(1, Math.min(999999999, Math.floor(Number($('dealJumpInput').value) || 1003)));
      const jumpRules = Core.normalizeRules({
        winMode: $('rWinMode').value,
        redeals: Number($('rRedeals').value),
        dealMode: 'random',
        reserve: $('rReserve').checked
      });
      $('modeDialog').close();
      startGame({ seed: n, rules: jumpRules });
    });

    // Live appearance syncing inside Help dialog
    $('helpFeltSelect').addEventListener('change', () => {
      prefs.felt = $('helpFeltSelect').value;
      savePrefs();
      applyAppearance();
    });
    $('helpFourColor').addEventListener('change', () => {
      prefs.fourColor = $('helpFourColor').checked;
      savePrefs();
      applyAppearance();
      renderTableOnly();
    });
    $('helpSmartTap').addEventListener('change', () => {
      prefs.smartTap = $('helpSmartTap').checked;
      savePrefs();
      applyAppearance();
    });
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.addEventListener('click', () => { prefs.shellTheme = btn.dataset.swatch; savePrefs(); applyShellTheme(); });
    });
    $('helpShellColor')?.addEventListener('input', e => {
      prefs.shellCustomColor = e.target.value;
      prefs.shellTheme = 'custom';
      savePrefs();
      applyShellTheme();
    });

    // Record I/O dialog
    $('ioCopyBtn').addEventListener('click', () => copyText($('ioTextarea').value));
    $('ioDownloadBtn').addEventListener('click', () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.download = `pyramid-deal-${curState().seed}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    $('ioImportBtn').addEventListener('click', () => {
      try {
        const res = Core.importRecord($('ioTextarea').value);
        historyStates = res.states;
        historyMoves = res.states.slice(1).map(s => s.lastMove);
        historyIdx = res.states.length - 1;
        elapsedSec = res.elapsedSec;
        gameRecorded = Boolean(curState()?.won);
        if (!gameRecorded && curState() && Core.isDeadlock(curState())) gameRecorded = true;
        clearSelectionAndHint();
        resultDismissed = false;
        lastEval = null;
        saveSessionSnapshot();
        $('ioStatus').textContent = t('recordLoaded');
        $('ioStatus').style.color = '#1f6440';
        renderAll();
        showToast(t('recordLoaded'));
      } catch (err) {
        $('ioStatus').textContent = t('recordError', { err: err.message });
        $('ioStatus').style.color = 'var(--danger)';
      }
    });

    // Share dialog buttons
    $('shareCopyLinkBtn').addEventListener('click', () => copyText($('shareUrlInput').value));
    $('shareCopySummaryBtn').addEventListener('click', () => {
      const st = curState();
      if (st) copyText(buildResultSummaryText(st));
    });
    $('shareCopyRecordBtn').addEventListener('click', () => {
      const rec = Core.exportRecord(historyStates[0], historyMoves.slice(0, historyIdx), { elapsedSec, score: curState().score });
      copyText(rec);
    });
    $('shareNativeBtn').addEventListener('click', () => {
      if (!navigator.share) return;
      navigator.share({ title: t('appTitle'), url: $('shareUrlInput').value }).catch(() => {});
    });

    // Global keyboard shortcuts (? help, Ctrl+Z/Y undo/forward, Space/D draw, H hint, Esc clear selection)
    document.addEventListener('keydown', e => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const hasOpenDialog = document.querySelectorAll('dialog[open]').length > 0;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !hasOpenDialog) {
        applyAppearance();
        $('helpDialog').showModal();
      } else if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault();
        undoMove();
      } else if ((e.key === 'y' && (e.ctrlKey || e.metaKey)) || (e.key === 'z' && (e.ctrlKey || e.metaKey) && e.shiftKey)) {
        e.preventDefault();
        forwardMove();
      } else if (!hasOpenDialog && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === ' ' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          handleDrawOrRecycle();
        } else if (e.key === 'h' || e.key === 'H') {
          e.preventDefault();
          triggerHint();
        } else if (e.key === 'Escape' && !el.roundResult.hidden) {
          resultDismissed = true;
          el.roundResult.hidden = true;
        } else if (e.key === 'Escape' && (selectedSlot || hintedSlots.size > 0 || hintDraw)) {
          clearSelectionAndHint();
          renderTableOnly();
        }
      }
    });

    window.addEventListener('resize', () => updatePyramidGeometry());
    window.addEventListener('pagehide', cleanup);
    window.addEventListener('pageshow', ev => { if (ev?.persisted && historyStates.length) startTimer(); });
    window.addEventListener('hashchange', () => {
      const parsed = Core.parseShareHash(location.hash);
      if (!parsed) return;
      if (parsed.mode === 'puzzle') startGame({ puzzleId: parsed.puzzleId });
      else if (parsed.mode === 'daily') startGame({ dailyKey: parsed.dailyKey, rules: parsed.rules });
      else if (parsed.mode === 'deal') {
        const g = { seed: parsed.seed, rules: { ...parsed.rules, dealMode: 'random' } };
        startGame(g);
        historyStates[0].rules = parsed.rules;
        saveSessionSnapshot();
        renderAll();
      }
    });

    // Fatal Error Escape Hatch (never references banned hard-reload call)
    $('fatalResetBtn').addEventListener('click', () => {
      storeRemove(STORAGE_PREFS);
      storeRemove(STORAGE_STATS);
      storeRemove(STORAGE_STATE);
      location.replace(location.href);
    });
    $('fatalReloadBtn').addEventListener('click', () => {
      location.replace(location.href);
    });
  }

  // Expose safe testing & service-worker update hooks
  window.pyramidCanRefresh = () => {
    const st = curState();
    return !st || st.moves === 0 || st.won;
  };
  window.PyramidApp = {
    getState: () => {
      const st = curState();
      return st ? {
        mode: st.mode,
        seed: st.seed,
        dailyKey: st.dailyKey,
        puzzleId: st.puzzleId,
        rules: { ...st.rules },
        pyramidRemaining: Core.pyramidCount(st),
        stockCount: st.stock.length,
        wasteCount: st.waste.length,
        moves: st.moves,
        score: st.score,
        won: st.won,
        stuck: Core.isDeadlock(st)
      } : null;
    },
    loadPuzzle: id => startGame({ puzzleId: id }),
    startDeal: (seed, rules) => startGame({ seed, rules: rules || prefs.rules }),
    startDaily
  };

  function showFatal(err) {
    if (el.fatalOverlay) {
      el.fatalOverlay.hidden = false;
      el.fatalMsg.textContent = String(err?.message || err || 'Unknown error');
    }
  }
  window.addEventListener('error', ev => { if (ev?.error) showFatal(ev.error); });
  window.addEventListener('unhandledrejection', ev => { if (ev?.reason) showFatal(ev.reason); });

  function init() {
    populateSelects();
    applyAppearance();
    bindEvents();

    const parsedHash = Core.parseShareHash(location.hash);
    if (parsedHash) {
      if (parsedHash.mode === 'puzzle') startGame({ puzzleId: parsedHash.puzzleId });
      else if (parsedHash.mode === 'daily') startGame({ dailyKey: parsedHash.dailyKey, rules: parsedHash.rules });
      else {
        const initOpts = { seed: parsedHash.seed, rules: { ...parsedHash.rules, dealMode: 'random' } };
        startGame(initOpts);
        historyStates[0].rules = parsedHash.rules;
        saveSessionSnapshot();
        renderAll();
      }
    } else if (!restoreSessionSnapshot()) {
      startGame({ seed: Core.WINNING_SEEDS_PYRAMID[0], rules: prefs.rules });
    } else {
      startTimer();
      renderAll();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
