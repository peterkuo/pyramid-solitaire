// Gate 3: L1–L6 Fair Hint Engine Monotonic Calibration Gate
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../pyramid-core.js');
const AI = require('../pyramid-ai.js');

const argDeals = process.argv.indexOf('--deals');
const count = argDeals !== -1 && process.argv[argDeals + 1]
  ? Math.min(Core.WINNING_SEEDS_PYRAMID.length, Number(process.argv[argDeals + 1]))
  : Core.WINNING_SEEDS_PYRAMID.length;

const winSeeds = Core.WINNING_SEEDS_PYRAMID.slice(0, count);
const randSeeds = Array.from({ length: count }, (_, i) => 5001 + i * 7);

function bench(seeds, dealMode) {
  const rows = [];
  for (let lv = 1; lv <= 6; lv++) {
    let wins = 0, totalCleared = 0, illegal = 0;
    const times = [];
    for (const seed of seeds) {
      const st = Core.createGame({ seed, rules: { winMode: 'pyramid', redeals: 2, dealMode, reserve: false } });
      const res = AI.playAutoGame(st, lv, { maxSteps: 160, seed: seed + 19 });
      if (res.won) wins++;
      totalCleared += res.cleared;
      illegal += res.illegal;
      for (const t of res.times) times.push(t);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)] || 0;
    rows.push({
      lv, wins, total: seeds.length,
      winRate: wins / seeds.length,
      avgCleared: totalCleared / seeds.length,
      illegal, p95
    });
    const limitMs = lv <= 5 ? 400 : 1000;
    assert.equal(illegal, 0, `${dealMode} L${lv} had ${illegal} illegal moves`);
    assert.ok(p95 <= limitMs, `${dealMode} L${lv} P95=${p95.toFixed(2)}ms exceeded ${limitMs}ms`);
  }
  return rows;
}

const wRows = bench(winSeeds, 'winning');
const rRows = bench(randSeeds, 'random');

console.log(`=== Pyramid Winning Deals (n=${winSeeds.length}, 3 passes) ===`);
for (const r of wRows) {
  console.log(`  L${r.lv}: wins=${r.wins}/${r.total} (${(r.winRate * 100).toFixed(1)}%) avgCleared=${r.avgCleared.toFixed(2)}/28 illegal=${r.illegal} p95=${r.p95.toFixed(2)}ms`);
}
console.log(`=== Pyramid Random Deals (n=${randSeeds.length}, 3 passes) ===`);
for (const r of rRows) {
  console.log(`  L${r.lv}: wins=${r.wins}/${r.total} (${(r.winRate * 100).toFixed(1)}%) avgCleared=${r.avgCleared.toFixed(2)}/28 illegal=${r.illegal} p95=${r.p95.toFixed(2)}ms`);
}

// Strict monotonic non-decreasing wins & avgCleared across L1 -> L6 on winning deals
for (let i = 1; i < wRows.length; i++) {
  assert.ok(wRows[i].wins >= wRows[i - 1].wins, `Winning non-monotonic wins: L${i + 1}(${wRows[i].wins}) < L${i}(${wRows[i - 1].wins})`);
  assert.ok(wRows[i].avgCleared >= wRows[i - 1].avgCleared - 0.15, `Winning non-monotonic avgCleared: L${i + 1}(${wRows[i].avgCleared.toFixed(2)}) < L${i}(${wRows[i - 1].avgCleared.toFixed(2)})`);
}
assert.ok(wRows[5].winRate - wRows[0].winRate >= 0.25, `L6 must beat L1 by >=25pp (got ${((wRows[5].winRate - wRows[0].winRate) * 100).toFixed(1)}pp)`);
assert.ok(wRows[5].avgCleared > wRows[0].avgCleared + 3, 'L6 avgCleared must clearly exceed L1');
assert.ok(rRows[5].avgCleared >= rRows[0].avgCleared + 2, 'Random deals L6 avgCleared must clearly exceed L1');

console.log('PASS calibrate-levels: monotonic L1–L6 curve, zero illegal moves, all P95 within budget');
