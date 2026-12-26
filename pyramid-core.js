/*
 * Pyramid Solitaire pure deterministic rules engine (Zero DOM, Zero external deps).
 * Card ID: 0..51 where suit = Math.floor(id / 13) (0=C,1=D,2=H,3=S), face = id % 13 (0=A..12=K).
 * Pair value: rankValue(id) = (id % 13) + 1 (A=1 .. J=11, Q=12, K=13). Sum to 13 to clear; K clears solo.
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const SUIT_CODES = ['C', 'D', 'H', 'S'];
  const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];
  const FACE_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  // 7-row pyramid geometry (28 cards total: row 0 has 1 .. row 6 has 7)
  const ROW_STARTS = [0, 1, 3, 6, 10, 15, 21];
  const ROW_LENGTHS = [1, 2, 3, 4, 5, 6, 7];
  const PYR_ROW = [];
  const PYR_COL = [];
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c <= r; c++) {
      PYR_ROW.push(r);
      PYR_COL.push(c);
    }
  }

  function pyrIndex(r, c) {
    return ROW_STARTS[r] + c;
  }

  function suitOf(id) { return (id / 13) | 0; }
  function faceOf(id) { return id % 13; }
  function rankValue(id) { return (id % 13) + 1; }
  function makeCard(suit, face) { return suit * 13 + face; }

  function cardCode(id) {
    if (id < 0 || id > 51) return '??';
    return SUIT_CODES[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }

  function cardLabel(id) {
    if (id < 0 || id > 51) return '?';
    return SUIT_SYMBOLS[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }

  function parseCard(str) {
    if (typeof str !== 'string') return -1;
    const s = str.trim().toUpperCase().replace('♣', 'C').replace('♦', 'D').replace('♥', 'H').replace('♠', 'S');
    if (s.length < 2) return -1;
    const sc = SUIT_CODES.indexOf(s[0]);
    if (sc !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(1));
      if (f !== -1) return makeCard(sc, f);
    }
    const scEnd = SUIT_CODES.indexOf(s[s.length - 1]);
    if (scEnd !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(0, -1));
      if (f !== -1) return makeCard(scEnd, f);
    }
    return -1;
  }

  // Deterministic PRNG (Mulberry32)
  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function shuffledDeck(seed) {
    const deck = [];
    for (let i = 0; i < 52; i++) deck.push(i);
    const rng = mulberry32(seed);
    for (let i = 51; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  // Rules & full-chain encoding (r=p.2.w.0)
  const DEFAULT_RULES = Object.freeze({
    winMode: 'pyramid', // 'pyramid' (clear 28) | 'all52' (strict clear all 52)
    redeals: 2,         // 2 (3 passes classic) | 0 (1 pass) | -1 (unlimited)
    dealMode: 'winning',// 'winning' | 'random'
    reserve: false      // true = Relaxed / Giza 1-slot reserve cell
  });

  function normalizeRules(input) {
    const r = input || {};
    const winMode = r.winMode === 'all52' ? 'all52' : 'pyramid';
    let redeals = 2;
    if (r.redeals === 0 || r.redeals === '0') redeals = 0;
    else if (r.redeals === -1 || r.redeals === 'u' || r.redeals === '-1') redeals = -1;
    else redeals = 2;
    const dealMode = r.dealMode === 'random' ? 'random' : 'winning';
    const reserve = Boolean(r.reserve === true || r.reserve === 1 || r.reserve === '1');
    return { winMode, redeals, dealMode, reserve };
  }

  function encodeRules(rules) {
    const r = normalizeRules(rules);
    const w = r.winMode === 'all52' ? 'a' : 'p';
    const rd = r.redeals < 0 ? 'u' : String(r.redeals);
    const dm = r.dealMode === 'random' ? 'r' : 'w';
    const rs = r.reserve ? '1' : '0';
    return `${w}.${rd}.${dm}.${rs}`;
  }

  function decodeRules(str) {
    if (typeof str !== 'string') return { ...DEFAULT_RULES };
    const parts = str.trim().split('.');
    if (parts.length !== 4) return { ...DEFAULT_RULES };
    const [w, rd, dm, rs] = parts;
    if (!['p', 'a'].includes(w) || !['0', '2', 'u'].includes(rd) || !['w', 'r'].includes(dm) || !['0', '1'].includes(rs)) {
      return { ...DEFAULT_RULES };
    }
    return {
      winMode: w === 'a' ? 'all52' : 'pyramid',
      redeals: rd === 'u' ? -1 : Number(rd),
      dealMode: dm === 'r' ? 'random' : 'winning',
      reserve: rs === '1'
    };
  }

  // Verified winning deal seed pools (populated by offline exact solver from real Fisher-Yates shuffles).
  // Verified winnable with standard 2 redeals (3 passes) and reserve=false.
  let WINNING_SEEDS_PYRAMID = [1003,1004,1005,1007,1008,1010,1011,1012,1017,1018,1020,1024,1027,1030,1032,1035,1037,1039,1040,1043,1044,1045,1046,1048,1049,1052,1056,1057,1058,1066,1067,1070,1073,1075,1076,1080,1084,1085,1086,1087,1088,1089,1091,1093,1094,1095,1096,1098,1105,1106,1109,1112,1115,1116,1118,1119,1120,1127,1128,1134,1135,1136,1138,1139,1143,1145,1146,1148,1149,1153,1154,1157,1158,1160,1161,1163,1164,1166,1169,1172];
  let WINNING_SEEDS_ALL52 = [1003,1004,1005,1007,1008,1010,1011,1017,1018,1020,1024,1027,1030,1035,1039,1040,1043,1044,1048,1049,1052,1056,1057,1058,1066,1067,1070,1073,1075,1076,1080,1085,1086,1087,1088,1091,1093,1094,1096,1106];

  function resolveDealSeed(requestedSeed, rules) {
    const r = normalizeRules(rules);
    const num = typeof requestedSeed === 'boolean' ? 1001 : Number(requestedSeed);
    const raw = Number.isFinite(num)
      ? Math.max(1, Math.min(999999999, Math.floor(num || 1001)))
      : 1001;
    if (r.dealMode === 'winning') {
      const pool = r.winMode === 'all52' ? WINNING_SEEDS_ALL52 : WINNING_SEEDS_PYRAMID;
      if (pool.includes(raw)) return raw;
      return pool[(raw - 1) % pool.length];
    }
    return raw;
  }

  function dailyKeyFromDate(d) {
    const dt = d || new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  function seedFromDailyKey(dailyKey, rules) {
    const r = normalizeRules(rules);
    const h = parseInt(fnv1a('pyramid-daily-' + dailyKey + '-' + r.winMode), 16) >>> 0;
    const pool = r.winMode === 'all52' ? WINNING_SEEDS_ALL52 : WINNING_SEEDS_PYRAMID;
    if (r.dealMode === 'winning') return pool[h % pool.length];
    return (h % 900000) + 1000;
  }

  // Curated 10 classic Pyramid pairing-order puzzles.
  // Every puzzle specifies exact exposed/buried cards and stock/waste; remaining cards go to `removed`
  // so 52-card conservation is always guaranteed while duplicate cards throw immediately.
  function buildPuzzleDeck(def) {
    const used = new Set();
    const take = code => {
      if (code === null || code === undefined || code === '.') return -1;
      const id = typeof code === 'number' ? code : parseCard(code);
      if (id < 0 || id > 51) throw new Error(`Invalid card token "${code}" in puzzle ${def.id}`);
      if (used.has(id)) throw new Error(`Duplicate card "${cardCode(id)}" in puzzle ${def.id}`);
      used.add(id);
      return id;
    };
    const pyramid = new Array(28).fill(-1);
    for (const [r, c, card] of def.pyramid) {
      pyramid[pyrIndex(r, c)] = take(card);
    }
    const stock = (def.stock || []).map(take); // bottom -> top
    const waste = (def.waste || []).map(take); // bottom -> top
    const reserveCard = def.reserveCard ? take(def.reserveCard) : -1;
    const removed = [];
    for (let id = 0; id < 52; id++) {
      if (!used.has(id)) removed.push(id);
    }
    return { pyramid, stock, waste, reserveCard, removed };
  }

  // Note: Stock arrays are ordered bottom -> top (last element is the top visible/active card).
  const PUZZLES = [
    {
      id: 'pz1-double-seven-trap',
      titleKey: 'pz1Title', goalKey: 'pz1Goal', hintKey: 'pz1Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // Classic pairing trap: clearing C6(6,4)+S7 first deadlocks! Clear D6(6,2)+S7 and H8(6,3)+C5 instead.
      pyramid: [
        [4, 2, 'S6'],
        [5, 2, 'C7'], [5, 3, 'D5'],
        [6, 2, 'D6'], [6, 3, 'H8'], [6, 4, 'C6']
      ],
      waste: ['S7'],
      stock: ['H7', 'S8', 'C5']
    },
    {
      id: 'pz2-king-and-queens',
      titleKey: 'pz2Title', goalKey: 'pz2Goal', hintKey: 'pz2Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // Apex K + Q/A lock: clear row 6 K & pairs to free both Qs before matching the single waste A!
      pyramid: [
        [3, 1, 'SK'],
        [4, 1, 'HQ'], [4, 2, 'DQ'],
        [5, 1, 'CA'], [5, 2, 'H9'], [5, 3, 'S4'],
        [6, 1, 'CK'], [6, 2, 'C10'], [6, 3, 'D3'], [6, 4, 'DK']
      ],
      waste: ['HA'],
      stock: ['S9', 'C4']
    },
    {
      id: 'pz3-stock-bridge',
      titleKey: 'pz3Title', goalKey: 'pz3Goal', hintKey: 'pz3Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // Pair stock top with waste top carefully so the buried 9 & 4 unlock together.
      pyramid: [
        [4, 1, 'H9'], [4, 2, 'C4'],
        [5, 1, 'D5'], [5, 2, 'S8'], [5, 3, 'H10'],
        [6, 1, 'C8'], [6, 2, 'D3'], [6, 3, 'H3'], [6, 4, 'CK']
      ],
      waste: ['C10'],
      stock: ['S5', 'D9', 'H4']
    },
    {
      id: 'pz4-apex-cascade',
      titleKey: 'pz4Title', goalKey: 'pz4Goal', hintKey: 'pz4Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // 10-card mini pyramid culminating at the top row (0, 0).
      pyramid: [
        [0, 0, 'HK'],
        [1, 0, 'CQ'], [1, 1, 'DA'],
        [2, 0, 'HJ'], [2, 1, 'S2'], [2, 2, 'C10'],
        [3, 0, 'D3'], [3, 1, 'S8'], [3, 2, 'H5'], [3, 3, 'C6']
      ],
      waste: ['D7'],
      stock: ['S7', 'H8', 'C5', 'DK']
    },
    {
      id: 'pz5-twin-queens',
      titleKey: 'pz5Title', goalKey: 'pz5Goal', hintKey: 'pz5Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // Only one exposed A initially; match queens without drawing blindly into a trap!
      pyramid: [
        [4, 1, 'SQ'], [4, 2, 'HQ'],
        [5, 1, 'DA'], [5, 2, 'H7'], [5, 3, 'D6'],
        [6, 1, 'CQ'], [6, 2, 'C2'], [6, 3, 'HJ'], [6, 4, 'DQ']
      ],
      waste: ['CA'],
      stock: ['SK', 'SA', 'HA', 'S10', 'D10']
    },
    {
      id: 'pz6-deep-column',
      titleKey: 'pz6Title', goalKey: 'pz6Goal', hintKey: 'pz6Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // H2 sits deep under S9 & C10; unlock the right wing carefully before spending stock.
      pyramid: [
        [3, 0, 'H2'],
        [4, 0, 'S9'], [4, 1, 'C10'],
        [5, 0, 'H3'], [5, 1, 'D9'], [5, 2, 'S4'],
        [6, 0, 'H10'], [6, 1, 'C4'], [6, 2, 'H9'], [6, 3, 'D2']
      ],
      waste: ['S3'],
      stock: ['HJ', 'C3', 'H4', 'DJ']
    },
    {
      id: 'pz7-giza-reserve',
      titleKey: 'pz7Title', goalKey: 'pz7Goal', hintKey: 'pz7Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: true },
      // Reserve cell rescues a blocked 5 hiding the 8 needed for the buried 5!
      pyramid: [
        [4, 2, 'H5'],
        [5, 2, 'S8'], [5, 3, 'C9'],
        [6, 2, 'D5'], [6, 3, 'S4'], [6, 4, 'H4']
      ],
      waste: ['C8'],
      stock: ['D9', 'CK']
    },
    {
      id: 'pz8-one-pass-squeeze',
      titleKey: 'pz8Title', goalKey: 'pz8Goal', hintKey: 'pz8Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // Zero redeals allowed — draw only when needed so stock/waste pair cleanly.
      pyramid: [
        [4, 1, 'C6'], [4, 2, 'H7'],
        [5, 1, 'S3'], [5, 2, 'D10'], [5, 3, 'C3'],
        [6, 1, 'H10'], [6, 2, 'S10'], [6, 3, 'D3'], [6, 4, 'H3']
      ],
      waste: ['C10'],
      stock: ['S4', 'D9', 'C7', 'H6']
    },
    {
      id: 'pz9-all-52-sweep',
      titleKey: 'pz9Title', goalKey: 'pz9Goal', hintKey: 'pz9Hint',
      rules: { winMode: 'all52', redeals: 1, dealMode: 'random', reserve: false },
      // Strict clear-all mode: pyramid + every single stock/waste card must cancel to 0!
      pyramid: [
        [4, 2, 'C9'],
        [5, 2, 'H4'], [5, 3, 'D8'],
        [6, 2, 'S5'], [6, 3, 'C8'], [6, 4, 'H5']
      ],
      waste: ['S8'],
      stock: ['DK', 'D5', 'H9', 'C4']
    },
    {
      id: 'pz10-symmetric-crown',
      titleKey: 'pz10Title', goalKey: 'pz10Goal', hintKey: 'pz10Hint',
      rules: { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
      // Symmetric 13-card grand finale crown with crisp pairing chain.
      pyramid: [
        [0, 0, 'SK'],
        [1, 0, 'HQ'], [1, 1, 'CA'],
        [2, 0, 'SJ'], [2, 1, 'H2'], [2, 2, 'H10'],
        [3, 0, 'D3'], [3, 1, 'C9'], [3, 2, 'D4'], [3, 3, 'S9'],
        [4, 0, 'H4'], [4, 2, 'S5'], [4, 4, 'H8']
      ],
      waste: ['C10'],
      stock: ['C8', 'D9', 'C4', 'DK']
    }
  ];

  // Wait: ensure pz9 redeals value is normalized cleanly (2, 0, or -1). Use redeals: 2 for pz9 so URL/rule roundtrip is exact!
  PUZZLES[8].rules.redeals = 2;

  function getPuzzleList() {
    return PUZZLES.map(p => ({
      id: p.id,
      titleKey: p.titleKey,
      goalKey: p.goalKey,
      hintKey: p.hintKey,
      rules: { ...p.rules }
    }));
  }

  function findPuzzle(id) {
    return PUZZLES.find(p => p.id === id) || null;
  }

  function createGame(opts) {
    const o = opts || {};
    let mode = 'deal';
    let seed = 1001;
    let dailyKey = null;
    let puzzleId = null;
    let rules = normalizeRules(o.rules || DEFAULT_RULES);
    let pyramid, stock, waste, reserveCard = -1, removed = [];

    if (o.puzzleId) {
      const pz = findPuzzle(o.puzzleId);
      if (!pz) throw new Error('Unknown puzzle: ' + o.puzzleId);
      mode = 'puzzle';
      puzzleId = pz.id;
      rules = normalizeRules(pz.rules);
      const built = buildPuzzleDeck(pz);
      pyramid = built.pyramid;
      stock = built.stock;
      waste = built.waste;
      reserveCard = built.reserveCard;
      removed = built.removed;
    } else {
      if (o.dailyKey && /^\d{8}$/.test(String(o.dailyKey))) {
        mode = 'daily';
        dailyKey = String(o.dailyKey);
        seed = seedFromDailyKey(dailyKey, rules);
      } else {
        mode = 'deal';
        seed = resolveDealSeed(o.seed, rules);
      }
      const deck = shuffledDeck(seed);
      pyramid = deck.slice(0, 28);
      stock = deck.slice(28, 52);
      waste = [];
    }

    const st = {
      mode,
      seed,
      dailyKey,
      puzzleId,
      rules,
      pyramid,
      stock,
      waste,
      reserveCard,
      removed,
      // Fair memory: top stock card is visible face-up, rest unseen until cycled once.
      knownFromTop: stock.length > 0 ? 1 : 0,
      allStockKnown: stock.length === 0,
      redealsUsed: 0,
      moves: 0,
      score: 0,
      streak: 0,
      clearedRowsMask: 0,
      won: false,
      lastMove: null
    };
    st.clearedRowsMask = computeClearedRowsMask(st.pyramid);
    st.won = checkWon(st);
    return st;
  }

  function cloneState(st) {
    return {
      mode: st.mode,
      seed: st.seed,
      dailyKey: st.dailyKey,
      puzzleId: st.puzzleId,
      rules: { ...st.rules },
      pyramid: st.pyramid.slice(),
      stock: st.stock.slice(),
      waste: st.waste.slice(),
      reserveCard: st.reserveCard,
      removed: st.removed.slice(),
      knownFromTop: st.knownFromTop,
      allStockKnown: st.allStockKnown,
      redealsUsed: st.redealsUsed,
      moves: st.moves,
      score: st.score,
      streak: st.streak,
      clearedRowsMask: st.clearedRowsMask,
      won: st.won,
      lastMove: st.lastMove ? { ...st.lastMove } : null
    };
  }

  // Strictly mask unseen stock cards for fair AI & evaluation (never peeks below knownFromTop!).
  function getVisibleState(st) {
    const s = cloneState(st);
    const len = s.stock.length;
    const known = s.allStockKnown ? len : Math.min(len, Math.max(0, s.knownFromTop));
    for (let i = 0; i < len - known; i++) {
      s.stock[i] = -1;
    }
    s.seed = 0;
    return s;
  }

  function pyramidCount(st) {
    let n = 0;
    for (let i = 0; i < 28; i++) if (st.pyramid[i] >= 0) n++;
    return n;
  }

  function computeClearedRowsMask(pyramid) {
    let mask = 0;
    for (let r = 0; r < 7; r++) {
      let empty = true;
      const start = ROW_STARTS[r];
      for (let c = 0; c <= r; c++) {
        if (pyramid[start + c] >= 0) { empty = false; break; }
      }
      if (empty) mask |= (1 << r);
    }
    return mask;
  }

  function isExposedIndex(pyramid, idx) {
    if (idx < 0 || idx >= 28 || pyramid[idx] < 0) return false;
    const r = PYR_ROW[idx];
    if (r === 6) return true;
    const leftChild = idx + r + 1;
    return pyramid[leftChild] < 0 && pyramid[leftChild + 1] < 0;
  }

  function slotCard(st, slot) {
    if (typeof slot !== 'string') return -1;
    if (slot === 's') return st.stock.length > 0 ? st.stock[st.stock.length - 1] : -1;
    if (slot === 'w') return st.waste.length > 0 ? st.waste[st.waste.length - 1] : -1;
    if (slot === 'r') return st.rules.reserve ? st.reserveCard : -1;
    if (slot[0] === 'p') {
      if (!/^p(?:0|[1-9]\d?)$/.test(slot)) return -1;
      const idx = Number(slot.slice(1));
      if (Number.isInteger(idx) && idx >= 0 && idx < 28 && isExposedIndex(st.pyramid, idx)) {
        return st.pyramid[idx];
      }
    }
    return -1;
  }

  function slotOrder(slot) {
    if (slot === 'r') return 28;
    if (slot === 's') return 29;
    if (slot === 'w') return 30;
    if (typeof slot === 'string' && slot[0] === 'p') {
      if (!/^p(?:0|[1-9]\d?)$/.test(slot)) return 99;
      const n = Number(slot.slice(1));
      if (Number.isInteger(n) && n >= 0 && n < 28) return n;
    }
    return 99;
  }

  function normalizePairMove(a, b) {
    return slotOrder(a) <= slotOrder(b) ? { type: 'pair', a, b } : { type: 'pair', a: b, b: a };
  }

  function getExposedSlots(st) {
    const out = [];
    for (let i = 0; i < 28; i++) {
      if (isExposedIndex(st.pyramid, i)) {
        const card = st.pyramid[i];
        out.push({ slot: 'p' + i, card, value: rankValue(card), row: PYR_ROW[i], col: PYR_COL[i], idx: i });
      }
    }
    if (st.rules.reserve && st.reserveCard >= 0) {
      out.push({ slot: 'r', card: st.reserveCard, value: rankValue(st.reserveCard), row: -1, col: 0, idx: -1 });
    }
    if (st.stock.length > 0) {
      const card = st.stock[st.stock.length - 1];
      if (card >= 0) out.push({ slot: 's', card, value: rankValue(card), row: -1, col: 1, idx: -1 });
    }
    if (st.waste.length > 0) {
      const card = st.waste[st.waste.length - 1];
      if (card >= 0) out.push({ slot: 'w', card, value: rankValue(card), row: -1, col: 2, idx: -1 });
    }
    return out;
  }

  function canRecycle(st) {
    return st.stock.length === 0 && st.waste.length > 0 && (st.rules.redeals < 0 || st.redealsUsed < st.rules.redeals);
  }

  function checkWon(st) {
    if (pyramidCount(st) > 0) return false;
    if (st.rules.winMode === 'all52') {
      return st.stock.length === 0 && st.waste.length === 0 && (!st.rules.reserve || st.reserveCard < 0);
    }
    return true;
  }

  function getPartnerSlots(st, slot) {
    const card = slotCard(st, slot);
    if (card < 0) return [];
    const val = rankValue(card);
    if (val === 13) return [];
    const need = 13 - val;
    const exposed = getExposedSlots(st);
    const matches = [];
    for (const item of exposed) {
      if (item.slot !== slot && item.value === need) matches.push(item.slot);
    }
    return matches;
  }

  function isLegalMove(st, mv) {
    if (!mv || typeof mv !== 'object' || st.won) return false;
    if (mv.type === 'king') {
      const c = slotCard(st, mv.a);
      return c >= 0 && rankValue(c) === 13;
    }
    if (mv.type === 'pair') {
      if (!mv.a || !mv.b || mv.a === mv.b) return false;
      const ca = slotCard(st, mv.a);
      const cb = slotCard(st, mv.b);
      return ca >= 0 && cb >= 0 && rankValue(ca) + rankValue(cb) === 13;
    }
    if (mv.type === 'to_reserve') {
      if (!st.rules.reserve || st.reserveCard >= 0 || mv.a === 'r') return false;
      return slotCard(st, mv.a) >= 0;
    }
    if (mv.type === 'draw') {
      return st.stock.length > 0;
    }
    if (mv.type === 'recycle') {
      return canRecycle(st);
    }
    return false;
  }

  function getLegalMoves(st) {
    if (st.won) return [];
    const exposed = getExposedSlots(st);
    const moves = [];
    for (const item of exposed) {
      if (item.value === 13) moves.push({ type: 'king', a: item.slot });
    }
    for (let i = 0; i < exposed.length; i++) {
      for (let j = i + 1; j < exposed.length; j++) {
        if (exposed[i].value + exposed[j].value === 13) {
          moves.push(normalizePairMove(exposed[i].slot, exposed[j].slot));
        }
      }
    }
    if (st.rules.reserve && st.reserveCard < 0) {
      for (const item of exposed) {
        if (item.slot !== 'r') moves.push({ type: 'to_reserve', a: item.slot });
      }
    }
    if (st.stock.length > 0) moves.push({ type: 'draw' });
    else if (canRecycle(st)) moves.push({ type: 'recycle' });
    return moves;
  }

  function getPairingMovesCount(st) {
    const exposed = getExposedSlots(st);
    let count = 0;
    for (let i = 0; i < exposed.length; i++) {
      if (exposed[i].value === 13) count++;
      for (let j = i + 1; j < exposed.length; j++) {
        if (exposed[i].value + exposed[j].value === 13) count++;
      }
    }
    return count;
  }

  function takeSlot(st, slot) {
    let card = -1;
    if (slot === 's') {
      card = st.stock.pop();
      st.knownFromTop = Math.max(0, st.knownFromTop - 1);
      if (st.stock.length > 0 && st.knownFromTop === 0) st.knownFromTop = 1;
      if (st.stock.length === 0) st.allStockKnown = true;
    } else if (slot === 'w') {
      card = st.waste.pop();
    } else if (slot === 'r') {
      card = st.reserveCard;
      st.reserveCard = -1;
    } else if (slot[0] === 'p') {
      const idx = Number(slot.slice(1));
      card = st.pyramid[idx];
      st.pyramid[idx] = -1;
    }
    return card;
  }

  function applyMove(st, mv) {
    if (!isLegalMove(st, mv)) return null;
    const next = cloneState(st);
    let delta = 0;
    const removedCards = [];
    let moveMeta;

    if (mv.type === 'king') {
      const ca = takeSlot(next, mv.a);
      next.removed.push(ca);
      removedCards.push(ca);
      next.streak = st.streak + 1;
      delta = 50 + (mv.a[0] === 'p' ? 20 : 0);
      if (next.streak >= 2) delta += 15 * Math.min(next.streak - 1, 6);
      moveMeta = { type: 'king', a: mv.a, cardA: ca };
    } else if (mv.type === 'pair') {
      const norm = normalizePairMove(mv.a, mv.b);
      const ca = takeSlot(next, norm.a);
      const cb = takeSlot(next, norm.b);
      next.removed.push(ca, cb);
      removedCards.push(ca, cb);
      next.streak = st.streak + 1;
      const pyrCleared = (norm.a[0] === 'p' ? 1 : 0) + (norm.b[0] === 'p' ? 1 : 0);
      delta = 50 + pyrCleared * 25;
      if (next.streak >= 2) delta += 15 * Math.min(next.streak - 1, 6);
      moveMeta = { type: 'pair', a: norm.a, b: norm.b, cardA: ca, cardB: cb };
    } else if (mv.type === 'to_reserve') {
      const ca = takeSlot(next, mv.a);
      next.reserveCard = ca;
      next.streak = 0;
      moveMeta = { type: 'to_reserve', a: mv.a, cardA: ca };
    } else if (mv.type === 'draw') {
      const ca = next.stock.pop();
      next.waste.push(ca);
      next.knownFromTop = Math.max(0, next.knownFromTop - 1);
      if (next.stock.length > 0 && next.knownFromTop === 0) next.knownFromTop = 1;
      if (next.stock.length === 0) next.allStockKnown = true;
      next.streak = 0;
      moveMeta = { type: 'draw', cardA: ca };
    } else if (mv.type === 'recycle') {
      next.stock = next.waste.slice().reverse();
      next.waste = [];
      next.redealsUsed++;
      next.knownFromTop = next.stock.length;
      next.allStockKnown = true;
      next.streak = 0;
      delta = -10;
      moveMeta = { type: 'recycle' };
    }

    // Check newly cleared pyramid rows for bonus points
    const newMask = computeClearedRowsMask(next.pyramid);
    const freshlyCleared = newMask & ~st.clearedRowsMask;
    for (let r = 0; r < 7; r++) {
      if (freshlyCleared & (1 << r)) {
        delta += 100 + (6 - r) * 50;
      }
    }
    next.clearedRowsMask = newMask;
    next.moves = st.moves + 1;
    next.won = checkWon(next);
    if (next.won) {
      delta += next.rules.winMode === 'all52' ? 500 : 250;
    }
    const rawScore = st.score + delta;
    next.score = rawScore <= 0 ? 0 : rawScore; // avoid -0
    next.lastMove = moveMeta;
    return next;
  }

  function verifyConservation(st) {
    const all = [];
    for (let i = 0; i < 28; i++) if (st.pyramid[i] >= 0) all.push(st.pyramid[i]);
    for (const c of st.stock) if (c >= 0) all.push(c);
    for (const c of st.waste) if (c >= 0) all.push(c);
    if (st.reserveCard >= 0) all.push(st.reserveCard);
    for (const c of st.removed) all.push(c);
    if (all.length !== 52) return false;
    const seen = new Uint8Array(52);
    for (const c of all) {
      if (c < 0 || c > 51 || seen[c]) return false;
      seen[c] = 1;
    }
    return true;
  }

  function isDeadlock(st) {
    return !st.won && getLegalMoves(st).length === 0;
  }

  // Record token encoding & decoding
  function moveToToken(mv) {
    if (mv.type === 'king') return `k:${mv.a}`;
    if (mv.type === 'pair') {
      const n = normalizePairMove(mv.a, mv.b);
      return `p:${n.a}+${n.b}`;
    }
    if (mv.type === 'to_reserve') return `r:${mv.a}`;
    if (mv.type === 'draw') return 'd';
    if (mv.type === 'recycle') return 'rc';
    throw new Error('Unknown move type: ' + mv.type);
  }

  function tokenToMove(tok) {
    if (tok === 'd') return { type: 'draw' };
    if (tok === 'rc') return { type: 'recycle' };
    if (tok.startsWith('k:')) return { type: 'king', a: tok.slice(2) };
    if (tok.startsWith('r:')) return { type: 'to_reserve', a: tok.slice(2) };
    if (tok.startsWith('p:')) {
      const parts = tok.slice(2).split('+');
      if (parts.length !== 2) return null;
      return normalizePairMove(parts[0], parts[1]);
    }
    return null;
  }

  function buildShareHash(st) {
    const r = encodeRules(st.rules);
    if (st.mode === 'puzzle' && st.puzzleId) return `#puzzle=${encodeURIComponent(st.puzzleId)}`;
    if (st.mode === 'daily' && st.dailyKey) return `#daily=${st.dailyKey}&r=${r}`;
    return `#deal=${st.seed}&r=${r}`;
  }

  function parseShareHash(hash) {
    if (!hash || typeof hash !== 'string') return null;
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    if (!raw || raw.length > 160) return null;
    const params = new URLSearchParams(raw);
    const puzzle = params.get('puzzle');
    if (puzzle) {
      if (!findPuzzle(puzzle)) return null;
      return { mode: 'puzzle', puzzleId: puzzle };
    }
    const rules = params.get('r') ? decodeRules(params.get('r')) : { ...DEFAULT_RULES };
    const daily = params.get('daily');
    if (daily) {
      if (!/^\d{8}$/.test(daily)) return null;
      return { mode: 'daily', dailyKey: daily, rules };
    }
    const deal = params.get('deal');
    if (deal) {
      if (!/^\d{1,9}$/.test(deal)) return null;
      const num = Number(deal);
      if (!Number.isInteger(num) || num < 1) return null;
      return { mode: 'deal', seed: num, rules };
    }
    return null;
  }

  function exportRecord(initState, moveHistory, meta) {
    const m = meta || {};
    const lines = [
      'PYRAMID-RECORD v1',
      `mode=${initState.mode}`,
      `seed=${initState.seed}`
    ];
    if (initState.dailyKey) lines.push(`daily=${initState.dailyKey}`);
    if (initState.puzzleId) lines.push(`puzzle=${initState.puzzleId}`);
    lines.push(`rules=${encodeRules(initState.rules)}`);
    const safeElapsed = Number.isFinite(Number(m.elapsedSec)) ? Math.max(0, Math.floor(Number(m.elapsedSec))) : 0;
    const safeScore = Number.isFinite(Number(m.score)) ? Math.max(0, Math.floor(Number(m.score))) : 0;
    lines.push(`elapsed=${safeElapsed}`);
    lines.push(`score=${safeScore}`);
    lines.push(`moves=${(moveHistory || []).map(moveToToken).join(' ')}`);
    const body = lines.join('\n');
    return body + '\nchecksum=' + fnv1a(body);
  }

  function importRecord(text) {
    if (typeof text !== 'string') throw new Error('Empty record');
    const lines = text.trim().replaceAll('\r\n', '\n').split('\n').map(l => l.trim()).filter(Boolean);
    if (lines[0] !== 'PYRAMID-RECORD v1') throw new Error('Invalid header');
    const kv = {};
    const bodyLines = [lines[0]];
    for (let i = 1; i < lines.length; i++) {
      const eq = lines[i].indexOf('=');
      if (eq <= 0) throw new Error('Malformed line ' + (i + 1));
      const k = lines[i].slice(0, eq);
      const v = lines[i].slice(eq + 1);
      kv[k] = v;
      if (k !== 'checksum') bodyLines.push(lines[i]);
    }
    if (!kv.checksum || fnv1a(bodyLines.join('\n')) !== kv.checksum.toLowerCase()) {
      throw new Error('Checksum mismatch');
    }
    const rules = decodeRules(kv.rules || encodeRules(DEFAULT_RULES));
    let init;
    if (kv.mode === 'puzzle') {
      if (!kv.puzzle || !findPuzzle(kv.puzzle)) throw new Error('Unknown puzzle');
      init = createGame({ puzzleId: kv.puzzle });
    } else if (kv.mode === 'daily') {
      if (!kv.daily || !/^\d{8}$/.test(kv.daily)) throw new Error('Invalid daily key');
      init = createGame({ dailyKey: kv.daily, rules });
    } else if (kv.mode === 'deal') {
      const seed = Number(kv.seed);
      if (!Number.isInteger(seed) || seed < 1 || seed > 999999999) throw new Error('Invalid seed');
      init = createGame({ seed, rules: { ...rules, dealMode: 'random' } });
      init.rules = rules;
    } else {
      throw new Error('Unknown mode');
    }
    const states = [init];
    let cur = init;
    const toks = kv.moves ? kv.moves.split(/\s+/).filter(Boolean) : [];
    for (let i = 0; i < toks.length; i++) {
      const mv = tokenToMove(toks[i]);
      if (!mv) throw new Error(`Bad move token at #${i + 1}: ${toks[i]}`);
      const nxt = applyMove(cur, mv);
      if (!nxt) throw new Error(`Illegal move at #${i + 1}: ${toks[i]}`);
      if (!verifyConservation(nxt)) throw new Error('Conservation broken at #' + (i + 1));
      states.push(nxt);
      cur = nxt;
    }
    return {
      init,
      states,
      elapsedSec: Number.isFinite(Number(kv.elapsed)) ? Math.max(0, Math.floor(Number(kv.elapsed))) : 0,
      recordedScore: Number.isFinite(Number(kv.score)) ? Math.max(0, Math.floor(Number(kv.score))) : 0
    };
  }

  function formatMoveLabel(mv, stateBefore) {
    if (!mv) return '';
    if (mv.type === 'draw') {
      const c = mv.cardA != null ? mv.cardA : (stateBefore?.stock?.length ? stateBefore.stock[stateBefore.stock.length - 1] : -1);
      return c >= 0 ? `Draw ${cardLabel(c)}` : 'Draw';
    }
    if (mv.type === 'recycle') return '↻ Recycle';
    if (mv.type === 'king') {
      const c = mv.cardA != null ? mv.cardA : (stateBefore ? slotCard(stateBefore, mv.a) : -1);
      return `${cardLabel(c)} (${mv.a.toUpperCase()})`;
    }
    if (mv.type === 'to_reserve') {
      const c = mv.cardA != null ? mv.cardA : (stateBefore ? slotCard(stateBefore, mv.a) : -1);
      return `${cardLabel(c)} → Reserve`;
    }
    if (mv.type === 'pair') {
      const ca = mv.cardA != null ? mv.cardA : (stateBefore ? slotCard(stateBefore, mv.a) : -1);
      const cb = mv.cardB != null ? mv.cardB : (stateBefore ? slotCard(stateBefore, mv.b) : -1);
      return `${cardLabel(ca)} + ${cardLabel(cb)}`;
    }
    return '';
  }

  function setWinningPools(pyrSeeds, all52Seeds) {
    if (Array.isArray(pyrSeeds) && pyrSeeds.length) WINNING_SEEDS_PYRAMID = pyrSeeds.slice();
    if (Array.isArray(all52Seeds) && all52Seeds.length) WINNING_SEEDS_ALL52 = all52Seeds.slice();
  }

  const api = {
    SUIT_CODES,
    SUIT_SYMBOLS,
    FACE_LABELS,
    ROW_STARTS,
    ROW_LENGTHS,
    PYR_ROW,
    PYR_COL,
    DEFAULT_RULES,
    get WINNING_SEEDS_PYRAMID() { return WINNING_SEEDS_PYRAMID; },
    get WINNING_SEEDS_ALL52() { return WINNING_SEEDS_ALL52; },
    setWinningPools,
    pyrIndex,
    suitOf,
    faceOf,
    rankValue,
    makeCard,
    cardCode,
    cardLabel,
    parseCard,
    mulberry32,
    fnv1a,
    shuffledDeck,
    normalizeRules,
    encodeRules,
    decodeRules,
    resolveDealSeed,
    dailyKeyFromDate,
    seedFromDailyKey,
    getPuzzleList,
    findPuzzle,
    createGame,
    cloneState,
    getVisibleState,
    pyramidCount,
    isExposedIndex,
    slotCard,
    slotOrder,
    normalizePairMove,
    getExposedSlots,
    canRecycle,
    checkWon,
    getPartnerSlots,
    isLegalMove,
    getLegalMoves,
    getPairingMovesCount,
    applyMove,
    verifyConservation,
    isDeadlock,
    moveToToken,
    tokenToMove,
    buildShareHash,
    parseShareHash,
    exportRecord,
    importRecord,
    formatMoveLabel
  };

  root.PyramidCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
