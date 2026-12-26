// 1,000-game headless state-machine stress test & regression assertions
// Uses webapp-kit shared invariants template + real PyramidCore / PyramidAI.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const Core = require('../pyramid-core.js');
const AI = require('../pyramid-ai.js');

const RULE_MATRIX = [
  { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false },
  { winMode: 'pyramid', redeals: 2, dealMode: 'random', reserve: false },
  { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: false },
  { winMode: 'pyramid', redeals: 2, dealMode: 'random', reserve: true },
  { winMode: 'all52', redeals: 2, dealMode: 'winning', reserve: false },
  { winMode: 'all52', redeals: 2, dealMode: 'random', reserve: true },
  { winMode: 'all52', redeals: 0, dealMode: 'random', reserve: false },
  { winMode: 'pyramid', redeals: 0, dealMode: 'random', reserve: true },
];

const PUZZLE_IDS = Core.getPuzzleList().map((p) => p.id);

function derivePhase(st) {
  if (st.won) return 'won';
  if (Core.isDeadlock(st)) return 'deadlock';
  return 'playing';
}

function wrapState(coreState, seq = 1, controllerEpoch = 1, seenReqIds = []) {
  const phase = derivePhase(coreState);
  return {
    ...coreState,
    phase,
    isRoundActive: phase === 'playing',
    seq,
    controllerEpoch,
    seenReqIds,
  };
}

function countAllCards(st) {
  let total = 0;
  for (let i = 0; i < 28; i++) if (st.pyramid[i] >= 0) total++;
  for (const c of st.stock) if (c >= 0) total++;
  for (const c of st.waste) if (c >= 0) total++;
  if (st.reserveCard >= 0) total++;
  for (const c of st.removed) if (c >= 0) total++;
  return total;
}

const adapter = {
  createGame(seed) {
    // Mix curated puzzles (10%), daily deals (10%), and full rule matrix (80%)
    if (seed % 10 === 0) {
      return wrapState(Core.createGame({ puzzleId: PUZZLE_IDS[seed % PUZZLE_IDS.length] }));
    }
    if (seed % 10 === 5) {
      const rules = RULE_MATRIX[seed % RULE_MATRIX.length];
      const day = String(1 + (seed % 28)).padStart(2, '0');
      return wrapState(Core.createGame({ dailyKey: `202612${day}`, rules }));
    }
    const rules = RULE_MATRIX[seed % RULE_MATRIX.length];
    return wrapState(Core.createGame({ seed: 1000 + seed, rules }));
  },

  getTotalResources(state) {
    return countAllCards(state);
  },

  isGameOver(state) {
    return state.won || Core.isDeadlock(state);
  },

  getCurrentActor() {
    return 0;
  },

  generateRandomAction(state, _actorId, stepSeed) {
    const legal = Core.getLegalMoves(state);
    if (!legal.length) return { type: 'draw' };
    const rng = Core.mulberry32(stepSeed + state.moves * 17);
    // Mix smart AI picks (~35%) and uniform random legal picks (~65%) to exercise both wins and deadlocks
    if (rng() < 0.35) {
      const lv = 1 + (stepSeed % 6);
      const aiMove = AI.chooseMove(state, lv, { seed: stepSeed });
      if (aiMove) return aiMove;
    }
    return legal[Math.floor(rng() * legal.length)];
  },

  applyAction(state, action) {
    // Guard order matches KNOWN_BUGS #15: idempotency -> seq -> controllerEpoch -> terminal check
    if (action.reqId && state.seenReqIds.includes(action.reqId)) return state;
    if (typeof action.seq === 'number' && action.seq < state.seq) return state;
    if (typeof action.controllerEpoch === 'number' && action.controllerEpoch < state.controllerEpoch) return state;
    if (state.won || Core.isDeadlock(state)) return state;

    const mv = { type: action.type };
    if (action.a !== undefined) mv.a = action.a;
    if (action.b !== undefined) mv.b = action.b;

    const nextCore = Core.applyMove(state, mv);
    if (!nextCore) return state;

    const seenReqIds = action.reqId
      ? [...state.seenReqIds.slice(-15), action.reqId]
      : state.seenReqIds.slice();
    return wrapState(nextCore, state.seq + 1, state.controllerEpoch, seenReqIds);
  },

  simulateReconnectTakeover(state) {
    const nextEpoch = state.controllerEpoch + 1;
    const bumped = wrapState(state, state.seq + 1, nextEpoch, state.seenReqIds.slice());
    // Stale action from previous controllerEpoch must be silently ignored
    const legal = Core.getLegalMoves(bumped);
    if (legal.length > 0) {
      const stale = this.applyAction(bumped, { ...legal[0], controllerEpoch: nextEpoch - 1 });
      assert.equal(this.serialize(stale), this.serialize(bumped), 'Stale controllerEpoch action was not ignored');
    }
    return bumped;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state) {
    const vis = Core.getVisibleState(state);
    return {
      ...vis,
      phase: state.phase,
      isRoundActive: state.isRoundActive,
      seq: state.seq,
      controllerEpoch: state.controllerEpoch,
    };
  },

  deriveUIState(state) {
    return {
      phase: state.phase,
      pyramidRemaining: Core.pyramidCount(state),
      stockCount: state.stock.length,
      wasteCount: state.waste.length,
      moves: state.moves,
      score: state.score,
      canRecycle: Core.canRecycle(state),
      isDeadlock: Core.isDeadlock(state),
      won: state.won,
      isRoundActive: state.isRoundActive,
      exposedCount: Core.getExposedSlots(state).length,
    };
  },

  checkCustomInvariants(state, expectedTotal) {
    assert.equal(expectedTotal, 52, 'Every Pyramid game must conserve exactly 52 cards');
    assert.equal(Core.verifyConservation(state), true, 'Duplicate or out-of-range card ID detected');
    assert.equal(Number.isInteger(state.score) && state.score >= 0 && !Object.is(state.score, -0), true, `Invalid score: ${state.score}`);
    assert.equal(Number.isInteger(state.moves) && state.moves >= 0, true, `Invalid moves: ${state.moves}`);
    assert.equal(state.phase, derivePhase(state), 'Phase drifted from core state');
    assert.equal(state.isRoundActive, state.phase === 'playing', 'isRoundActive drifted from phase');

    // Verify visibility filtering hides root seed and every unseen stock card
    if (state.moves % 5 === 0) {
      const vis = Core.getVisibleState(state);
      assert.equal(vis.seed, 0, 'getVisibleState leaked root seed');
      const len = vis.stock.length;
      const known = vis.allStockKnown ? len : Math.min(len, Math.max(0, vis.knownFromTop));
      for (let i = 0; i < len - known; i++) {
        assert.equal(vis.stock[i], -1, `getVisibleState leaked unseen stock[${i}]`);
      }
      // Verify permuting unseen stock cards does not change visible projection
      if (len - known >= 2) {
        const perm = Core.cloneState(state);
        const hidden = perm.stock.slice(0, len - known).reverse();
        for (let i = 0; i < hidden.length; i++) perm.stock[i] = hidden[i];
        assert.deepEqual(Core.getVisibleState(perm), vis, 'Unseen stock permutation leaked into getVisibleState');
      }
    }
  },

  cleanup() {
    global.gc?.();
  },
};

// Direct regression tests for defects found in 7-point static QA audit
{
  // R1: Non-canonical pyramid slot strings ('p', 'p00', 'p 0', 'p+0', 'p-0', 'p1.0') must be rejected
  const st = Core.createGame({ seed: 1003 });
  st.pyramid[0] = Core.makeCard(3, 12); // force K at apex
  for (let i = 1; i < 28; i++) st.pyramid[i] = -1;
  for (const bad of ['p', 'p00', 'p 0', 'p+0', 'p-0', 'p1.0', 'p-1', 'p28']) {
    assert.equal(Core.slotCard(st, bad), -1, `slotCard accepted malformed slot "${bad}"`);
    assert.equal(Core.slotOrder(bad), 99, `slotOrder accepted malformed slot "${bad}"`);
    assert.equal(Core.isLegalMove(st, { type: 'king', a: bad }), false, `isLegalMove accepted malformed king slot "${bad}"`);
    assert.equal(Core.applyMove(st, { type: 'king', a: bad }), null, `applyMove accepted malformed king slot "${bad}"`);
  }
  assert.equal(Core.isLegalMove(st, { type: 'pair', a: 'p', b: 'p0' }), false, 'malformed pair alias must be rejected');

  // R2: getVisibleState must zero out seed while keeping visible top card & masking unseen stock
  const vis = Core.getVisibleState(Core.createGame({ seed: 1003 }));
  assert.equal(vis.seed, 0);
  Invariants.checkInfoIsolation(vis, 0, ['holeCards', 'hand', 'seed', 'deck', 'wall', 'uraInd', 'rinshan', 'swapSelected']);
  assert.equal(vis.stock[0], -1);
  assert.ok(vis.stock[vis.stock.length - 1] >= 0);

  // R3: exportRecord / importRecord reject Infinity elapsed/score
  const init = Core.createGame({ seed: 1003 });
  const rec = Core.exportRecord(init, [{ type: 'draw' }], { elapsedSec: Infinity, score: Infinity });
  assert.match(rec, /\nelapsed=0\nscore=0\n/);
  const bodyInf = rec.split('\n').slice(0, -1).join('\n').replace('elapsed=0', 'elapsed=Infinity').replace('score=0', 'score=Infinity');
  const impInf = Core.importRecord(bodyInf + '\nchecksum=' + Core.fnv1a(bodyInf));
  assert.equal(impInf.elapsedSec, 0);
  assert.equal(impInf.recordedScore, 0);

  // R4: resolveDealSeed ignores boolean / Infinity
  assert.equal(Core.resolveDealSeed(true, { dealMode: 'random' }), 1001);
  assert.equal(Core.resolveDealSeed(Infinity, { dealMode: 'random' }), 1001);

  // R5: Unlimited redeals (redeals: -1) solver terminates safely without loop explosion
  for (let i = 0; i < 10; i++) {
    let g = Core.createGame({ seed: 8000 + i, rules: { winMode: 'pyramid', redeals: -1, dealMode: 'random', reserve: i % 2 === 1 } });
    for (let step = 0; step < 60 && !g.won && !Core.isDeadlock(g); step++) {
      const mv = AI.chooseMove(g, 4, { seed: 900 + step });
      if (!mv) break;
      g = Core.applyMove(g, mv);
      assert.ok(g && Core.verifyConservation(g));
    }
    const sol = AI.solveExact(g, { maxNodes: 800, maxDepth: 40, maxMs: 120 });
    assert.ok(['winnable', 'unwinnable', 'unknown'].includes(sol.status));
  }

  // R6: app.js static regression guards for idx=0 restore, ioImport gameRecorded sync & saveSessionSnapshot
  const appSrc = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(appSrc, /Number\(snap\.idx\)\s*\|\|/, 'restoreSessionSnapshot must not treat idx=0 as falsy');
  assert.match(appSrc, /gameRecorded = Boolean\(curState\(\)\?\.won\);/, 'ioImportBtn must sync gameRecorded');
  assert.match(appSrc, /URL\.revokeObjectURL\(url\)/, 'ioDownloadBtn must revoke object URL');
  assert.match(appSrc, /window\.addEventListener\('pagehide',\s*cleanup\)/, 'app.js must bind cleanup on pagehide');
}

// Run 1,000-game stress test (strictly exclude 'stock' from global secretKeys because top stock card is legally face-up;
// unseen stock card masking and permutation invariance are enforced in checkCustomInvariants above).
runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 320,
  baseSeed: 42,
  allowedStates: ['playing', 'won', 'deadlock'],
  maxHeapGrowthMB: 50,
  secretKeys: ['holeCards', 'hand', 'seed', 'deck', 'wall', 'uraInd', 'rinshan', 'swapSelected'],
  label: 'pyramid-solitaire',
});
