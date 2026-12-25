// Gate 1: Independent Reference Model Differential Verification
// Re-implements Pyramid Solitaire rules from scratch without sharing production helpers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../pyramid-core.js');

const refRowStarts = [0, 1, 3, 6, 10, 15, 21];
const refRowOf = idx => {
  for (let r = 6; r >= 0; r--) if (idx >= refRowStarts[r]) return r;
  return 0;
};
const refVal = id => (id % 13) + 1;

function refExposed(pyr, idx) {
  if (idx < 0 || idx >= 28 || pyr[idx] < 0) return false;
  const r = refRowOf(idx);
  if (r === 6) return true;
  return pyr[idx + r + 1] < 0 && pyr[idx + r + 2] < 0;
}

function refSlotCard(st, slot) {
  if (slot === 's') return st.stock.length ? st.stock[st.stock.length - 1] : -1;
  if (slot === 'w') return st.waste.length ? st.waste[st.waste.length - 1] : -1;
  if (slot === 'r') return st.rules.reserve ? st.reserveCard : -1;
  if (slot && slot[0] === 'p') {
    const idx = Number(slot.slice(1));
    if (Number.isInteger(idx) && refExposed(st.pyramid, idx)) return st.pyramid[idx];
  }
  return -1;
}

function refIsLegal(st, mv) {
  if (st.won) return false;
  if (mv.type === 'king') {
    const c = refSlotCard(st, mv.a);
    return c >= 0 && refVal(c) === 13;
  }
  if (mv.type === 'pair') {
    if (!mv.a || !mv.b || mv.a === mv.b) return false;
    const ca = refSlotCard(st, mv.a);
    const cb = refSlotCard(st, mv.b);
    return ca >= 0 && cb >= 0 && refVal(ca) + refVal(cb) === 13;
  }
  if (mv.type === 'to_reserve') {
    return st.rules.reserve && st.reserveCard < 0 && mv.a !== 'r' && refSlotCard(st, mv.a) >= 0;
  }
  if (mv.type === 'draw') return st.stock.length > 0;
  if (mv.type === 'recycle') {
    return st.stock.length === 0 && st.waste.length > 0 && (st.rules.redeals < 0 || st.redealsUsed < st.rules.redeals);
  }
  return false;
}

function refApply(st, mv) {
  const n = {
    pyramid: st.pyramid.slice(),
    stock: st.stock.slice(),
    waste: st.waste.slice(),
    reserveCard: st.reserveCard,
    removed: st.removed.slice(),
    rules: { ...st.rules },
    redealsUsed: st.redealsUsed,
    moves: st.moves,
    streak: st.streak,
    score: st.score,
    clearedRowsMask: st.clearedRowsMask,
    won: st.won
  };
  const popSlot = slot => {
    if (slot === 's') return n.stock.pop();
    if (slot === 'w') return n.waste.pop();
    if (slot === 'r') { const c = n.reserveCard; n.reserveCard = -1; return c; }
    const idx = Number(slot.slice(1));
    const c = n.pyramid[idx]; n.pyramid[idx] = -1; return c;
  };
  let delta = 0;
  if (mv.type === 'king') {
    n.removed.push(popSlot(mv.a));
    n.streak++;
    delta = 50 + (mv.a[0] === 'p' ? 20 : 0) + (n.streak >= 2 ? 15 * Math.min(n.streak - 1, 6) : 0);
  } else if (mv.type === 'pair') {
    const ca = popSlot(mv.a), cb = popSlot(mv.b);
    n.removed.push(ca, cb);
    n.streak++;
    const pCnt = (mv.a[0] === 'p' ? 1 : 0) + (mv.b[0] === 'p' ? 1 : 0);
    delta = 50 + pCnt * 25 + (n.streak >= 2 ? 15 * Math.min(n.streak - 1, 6) : 0);
  } else if (mv.type === 'to_reserve') {
    n.reserveCard = popSlot(mv.a);
    n.streak = 0;
  } else if (mv.type === 'draw') {
    n.waste.push(n.stock.pop());
    n.streak = 0;
  } else if (mv.type === 'recycle') {
    n.stock = n.waste.slice().reverse();
    n.waste = [];
    n.redealsUsed++;
    n.streak = 0;
    delta = -10;
  }
  let newMask = 0;
  for (let r = 0; r < 7; r++) {
    let empty = true;
    for (let c = 0; c <= r; c++) if (n.pyramid[refRowStarts[r] + c] >= 0) empty = false;
    if (empty) newMask |= (1 << r);
  }
  const fresh = newMask & ~n.clearedRowsMask;
  for (let r = 0; r < 7; r++) if (fresh & (1 << r)) delta += 100 + (6 - r) * 50;
  n.clearedRowsMask = newMask;
  n.moves++;
  const pyrEmpty = n.pyramid.every(c => c < 0);
  n.won = n.rules.winMode === 'all52'
    ? (pyrEmpty && n.stock.length === 0 && n.waste.length === 0 && (!n.rules.reserve || n.reserveCard < 0))
    : pyrEmpty;
  if (n.won) delta += n.rules.winMode === 'all52' ? 500 : 250;
  n.score = n.score + delta <= 0 ? 0 : n.score + delta;
  return n;
}

const RULE_SETS = [
  { winMode: 'pyramid', redeals: 2, dealMode: 'random', reserve: false },
  { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
  { winMode: 'pyramid', redeals: -1, dealMode: 'random', reserve: true },
  { winMode: 'all52', redeals: 2, dealMode: 'random', reserve: true }
];

let checks = 0;
const rng = Core.mulberry32(20261225);

for (let i = 0; i < 200; i++) {
  const rules = RULE_SETS[i % RULE_SETS.length];
  let prod = Core.createGame({ seed: 3001 + i * 13, rules });
  let ref = JSON.parse(JSON.stringify(prod));

  for (let step = 0; step < 90; step++) {
    const all = [
      ...prod.pyramid.filter(c => c >= 0),
      ...prod.stock, ...prod.waste,
      ...(prod.reserveCard >= 0 ? [prod.reserveCard] : []),
      ...prod.removed
    ];
    assert.equal(all.length, 52);
    assert.equal(new Set(all).size, 52);

    const legal = Core.getLegalMoves(prod);
    for (const mv of legal) {
      assert.equal(refIsLegal(ref, mv), true, `legal mismatch ${JSON.stringify(mv)}`);
      checks++;
    }

    // Random invalid/valid probes
    const slots = ['p0', 'p12', 'p21', 'p25', 's', 'w', 'r'];
    for (let k = 0; k < 4; k++) {
      const a = slots[Math.floor(rng() * slots.length)];
      const b = slots[Math.floor(rng() * slots.length)];
      const probe = k === 0 ? { type: 'pair', a, b } : k === 1 ? { type: 'king', a } : k === 2 ? { type: 'to_reserve', a } : { type: 'recycle' };
      assert.equal(Core.isLegalMove(prod, probe), refIsLegal(ref, probe), `probe mismatch ${JSON.stringify(probe)}`);
      checks++;
    }

    if (!legal.length || prod.won) break;
    const mv = legal[Math.floor(rng() * legal.length)];
    prod = Core.applyMove(prod, mv);
    ref = refApply(ref, mv);
    assert.deepEqual(prod.pyramid, ref.pyramid);
    assert.deepEqual(prod.stock, ref.stock);
    assert.deepEqual(prod.waste, ref.waste);
    assert.equal(prod.reserveCard, ref.reserveCard);
    assert.equal(prod.redealsUsed, ref.redealsUsed);
    assert.equal(prod.score, ref.score);
    assert.equal(Object.is(prod.score, -0), false);
    assert.equal(prod.moves, ref.moves);
    assert.equal(prod.won, ref.won);
    checks++;
  }
}

console.log(`PASS differential: 200 deals × 4 rule sets, ${checks} checks, 0 mismatches`);
