// Gate 5: Seed Deal, Daily Challenge, URL Hash Rule Sync & Tamper-Proof Record Replay
// (Single-player substitute for multiplayer P2P/Mental Poker gate per approved solitaire exception.)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../pyramid-core.js');
const AI = require('../pyramid-ai.js');

// 1. Seed deal reproducibility
for (const rules of [
  { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false },
  { winMode: 'all52', redeals: 0, dealMode: 'random', reserve: true }
]) {
  const a = Core.createGame({ seed: 1003, rules });
  const b = Core.createGame({ seed: 1003, rules });
  assert.deepEqual(a.pyramid, b.pyramid);
  assert.deepEqual(a.stock, b.stock);
  assert.equal(Core.verifyConservation(a), true);
}

// 2. Daily challenge determinism
const dA = Core.createGame({ dailyKey: '20261225', rules: Core.DEFAULT_RULES });
const dB = Core.createGame({ dailyKey: '20261225', rules: Core.DEFAULT_RULES });
const dC = Core.createGame({ dailyKey: '20261226', rules: Core.DEFAULT_RULES });
assert.equal(dA.seed, dB.seed);
assert.deepEqual(dA.pyramid, dB.pyramid);
assert.notEqual(dA.dailyKey, dC.dailyKey);

// 3. Share hash encoding/decoding full-chain rule sync & malformed safety
for (const rules of [
  { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false },
  { winMode: 'all52', redeals: 0, dealMode: 'random', reserve: true },
  { winMode: 'pyramid', redeals: -1, dealMode: 'random', reserve: true }
]) {
  const g = Core.createGame({ seed: 2468, rules });
  const parsed = Core.parseShareHash(Core.buildShareHash(g));
  assert.ok(parsed);
  assert.equal(parsed.seed, g.seed);
  if (rules.dealMode === 'random') assert.equal(g.seed, 2468);
  assert.deepEqual(parsed.rules, rules);
}
assert.equal(Core.parseShareHash(Core.buildShareHash(dA)).dailyKey, '20261225');
assert.equal(Core.parseShareHash(Core.buildShareHash(Core.createGame({ puzzleId: 'pz7-giza-reserve' }))).puzzleId, 'pz7-giza-reserve');

// Malicious / invalid inputs
assert.equal(Core.parseShareHash('#deal=<script>alert(1)</script>'), null);
assert.equal(Core.parseShareHash('#puzzle=bad-id'), null);
assert.equal(Core.parseShareHash('#daily=202613'), null);
assert.deepEqual(Core.decodeRules('x.9.z.2'), Core.DEFAULT_RULES);

// 4. Record export/import full replay roundtrip + tamper detection
{
  let st = Core.createGame({ seed: 1003, rules: Core.DEFAULT_RULES });
  const init = Core.cloneState(st);
  const moves = [];
  for (let i = 0; i < 20; i++) {
    const mv = AI.chooseMove(st, 5);
    if (!mv) break;
    moves.push(mv);
    st = Core.applyMove(st, mv);
  }
  const exported = Core.exportRecord(init, moves, { elapsedSec: 39, score: st.score });
  assert.match(exported, /^PYRAMID-RECORD v1\n/);
  const imported = Core.importRecord(exported);
  const last = imported.states[imported.states.length - 1];
  assert.deepEqual(last.pyramid, st.pyramid);
  assert.deepEqual(last.stock, st.stock);
  assert.deepEqual(last.waste, st.waste);
  assert.equal(last.moves, st.moves);
  assert.equal(last.score, st.score);
  assert.equal(imported.elapsedSec, 39);

  // Tamper tests
  assert.throws(() => Core.importRecord(exported.replace('elapsed=39', 'elapsed=1')));
  assert.throws(() => Core.importRecord(exported.replace(/checksum=[0-9a-f]+/, 'checksum=deadbeef')));
  assert.throws(() => Core.importRecord(exported.replace('PYRAMID-RECORD v1', 'FAKE v1')));

  // Valid checksum but illegal move token
  const body = exported.split('\n').slice(0, -1).join('\n').replace(/moves=.*/, 'moves=k:p0 p:p21+p22');
  assert.throws(() => Core.importRecord(body + '\nchecksum=' + Core.fnv1a(body)));
}

console.log('PASS record-share: seed reproducibility, daily challenge, hash rule sync, export/import & tamper detection OK');
