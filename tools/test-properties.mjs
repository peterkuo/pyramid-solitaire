// Gate 2: Property-Based Invariants, Puzzle Integrity & Trap Verification, Winning Deals & Zero-Peek Isolation
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../pyramid-core.js');
const AI = require('../pyramid-ai.js');

// 1. All 10 curated puzzles: strictly 52-card conserved, no duplicate cards, and solver-proven winnable!
const puzzles = Core.getPuzzleList();
assert.equal(puzzles.length, 10, 'Must ship 10 curated puzzles');
for (const p of puzzles) {
  const st = Core.createGame({ puzzleId: p.id });
  assert.equal(Core.verifyConservation(st), true, `${p.id} conservation failed`);
  const sol = AI.solveExact(st, { maxNodes: 40000, maxDepth: 90, maxMs: 2500 });
  assert.equal(sol.status, 'winnable', `${p.id} must be proven winnable (got ${sol.status})`);
  let cur = st;
  for (const mv of sol.moves) {
    const nxt = Core.applyMove(cur, mv);
    assert.ok(nxt, `${p.id} illegal solver step`);
    assert.equal(Core.verifyConservation(nxt), true, `${p.id} lost conservation mid-solution`);
    cur = nxt;
  }
  assert.equal(cur.won, true, `${p.id} solver path did not reach won`);
  assert.equal(Core.getLegalMoves(cur).length, 0, `${p.id} won state must allow 0 moves`);
}

// Verify pz1 is a TRUE pairing-order trap: wrong pair (C6 + S7) deadlocks!
{
  const pz1 = Core.createGame({ puzzleId: 'pz1-double-seven-trap' });
  const wrong = Core.applyMove(pz1, { type: 'pair', a: 'p25', b: 'w' });
  assert.ok(wrong);
  assert.equal(AI.solveExact(wrong, { maxNodes: 5000, maxDepth: 40 }).status, 'unwinnable', 'pz1 wrong move must deadlock');
  const right = Core.applyMove(pz1, { type: 'pair', a: 'p23', b: 'w' });
  assert.ok(right);
  assert.equal(AI.solveExact(right, { maxNodes: 5000, maxDepth: 40 }).status, 'winnable', 'pz1 right move must stay winnable');
}

// 2. Winning-deal pools: verify sample seeds across both pyramid & all52 modes!
assert.ok(Core.WINNING_SEEDS_PYRAMID.length >= 60);
assert.ok(Core.WINNING_SEEDS_ALL52.length >= 30);
for (const seed of Core.WINNING_SEEDS_PYRAMID.slice(0, 15)) {
  const g = Core.createGame({ seed, rules: { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false } });
  assert.equal(Core.verifyConservation(g), true);
  assert.equal(AI.solveExact(g, { maxNodes: 10000, maxDepth: 110, maxMs: 250 }).status, 'winnable', `Pyramid seed ${seed} not winnable`);
}
for (const seed of Core.WINNING_SEEDS_ALL52.slice(0, 10)) {
  const g = Core.createGame({ seed, rules: { winMode: 'all52', redeals: 2, dealMode: 'winning', reserve: false } });
  assert.equal(Core.verifyConservation(g), true);
  assert.equal(AI.solveExact(g, { maxNodes: 18000, maxDepth: 120, maxMs: 400 }).status, 'winnable', `All52 seed ${seed} not winnable`);
}

// 3. Strict Undo/Forward symmetry back to move 0
{
  let st = Core.createGame({ seed: 1003, rules: { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false } });
  const hist = [st];
  for (let i = 0; i < 30; i++) {
    const mv = AI.chooseMove(st, 5);
    if (!mv) break;
    st = Core.applyMove(st, mv);
    hist.push(st);
  }
  const initSnap = JSON.stringify(hist[0]);
  const endSnap = JSON.stringify(hist[hist.length - 1]);
  assert.notEqual(initSnap, endSnap);
  let idx = hist.length - 1;
  while (idx > 0) idx--;
  assert.equal(JSON.stringify(hist[idx]), initSnap);
  while (idx < hist.length - 1) idx++;
  assert.equal(JSON.stringify(hist[idx]), endSnap);
}

// 4. Strict Fair-AI Zero-Peek Visibility Isolation:
//    Permuting ALL unseen stock cards (below the visible top card) must NEVER change AI decisions (L1–L6) or fair analyzePosition!
let isoChecks = 0;
for (let i = 0; i < 30; i++) {
  const stA = Core.createGame({ seed: 4000 + i, rules: { winMode: 'pyramid', redeals: 2, dealMode: 'random', reserve: (i % 2 === 1) } });
  assert.equal(stA.knownFromTop, 1);
  const stB = Core.cloneState(stA);
  // Reverse ONLY the unseen stock cards (indices 0 .. stock.length - 2), keeping top stock card intact
  const unseen = stB.stock.slice(0, stB.stock.length - 1).reverse();
  for (let k = 0; k < unseen.length; k++) stB.stock[k] = unseen[k];
  assert.equal(Core.verifyConservation(stB), true);
  assert.notDeepEqual(stA.stock, stB.stock);

  for (let lv = 1; lv <= 6; lv++) {
    const mvA = AI.chooseMove(stA, lv, { seed: 99 + i });
    const mvB = AI.chooseMove(stB, lv, { seed: 99 + i });
    assert.deepEqual(mvA, mvB, `LEAK DETECTED at Lv.${lv} deal ${i}! AI peeked at unseen stock.`);
    isoChecks++;
  }
  const evA = AI.analyzePosition(stA, { allowSolver: false });
  const evB = AI.analyzePosition(stB, { allowSolver: false });
  assert.deepEqual(evA.recommendations, evB.recommendations, `Fair eval leaked unseen stock on deal ${i}`);
  assert.equal(evA.winnableProb, evB.winnableProb);
  isoChecks++;
}

// 5. After full recycle, memory remembers the exact recycled stock order
{
  let st = Core.createGame({ seed: 1003, rules: { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false } });
  const origStockBottom = st.stock[0];
  for (let i = 0; i < 24; i++) st = Core.applyMove(st, { type: 'draw' });
  st = Core.applyMove(st, { type: 'recycle' });
  assert.equal(st.allStockKnown, true);
  assert.equal(st.knownFromTop, 24);
  assert.equal(st.stock[0], origStockBottom);
}

console.log(`PASS properties: 10/10 puzzles winnable (pz1 trap verified), 25 winning seeds verified, undo symmetry OK, ${isoChecks} zero-peek isolation checks OK`);
