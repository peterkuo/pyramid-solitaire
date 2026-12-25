// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 mutants, must achieve 100% KILLED)
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const coreOrig = readFileSync('pyramid-core.js', 'utf8');
const aiOrig = readFileSync('pyramid-ai.js', 'utf8');

const MUTANTS = [
  { name: 'M01: allow sum-12 pair', file: 'core', find: 'return ca >= 0 && cb >= 0 && rankValue(ca) + rankValue(cb) === 13;', rep: 'return ca >= 0 && cb >= 0 && rankValue(ca) + rankValue(cb) === 12;' },
  { name: 'M02: allow non-King solo clear', file: 'core', find: 'return c >= 0 && rankValue(c) === 13;', rep: 'return c >= 0 && rankValue(c) >= 12;' },
  { name: 'M03: allow pairing locked (buried) pyramid card', file: 'core', find: 'if (Number.isInteger(idx) && idx >= 0 && idx < 28 && isExposedIndex(st.pyramid, idx)) {', rep: 'if (Number.isInteger(idx) && idx >= 0 && idx < 28) {' },
  { name: 'M04: expose card with only ONE child cleared', file: 'core', find: 'return pyramid[leftChild] < 0 && pyramid[leftChild + 1] < 0;', rep: 'return pyramid[leftChild] < 0 || pyramid[leftChild + 1] < 0;' },
  { name: 'M05: break recycle reversal order', file: 'core', find: 'next.stock = next.waste.slice().reverse();', rep: 'next.stock = next.waste.slice();' },
  { name: 'M06: bypass redeal pass limit', file: 'core', find: 'return st.stock.length === 0 && st.waste.length > 0 && (st.rules.redeals < 0 || st.redealsUsed < st.rules.redeals);', rep: 'return st.stock.length === 0 && st.waste.length > 0;' },
  { name: 'M07: ignore reserve disabled flag', file: 'core', find: 'if (!st.rules.reserve || st.reserveCard >= 0 || mv.a === \'r\') return false;', rep: 'if (st.reserveCard >= 0 || mv.a === \'r\') return false;' },
  { name: 'M08: break strict all52 win detection', file: 'core', find: 'if (st.rules.winMode === \'all52\') {\n      return st.stock.length === 0 && st.waste.length === 0 && (!st.rules.reserve || st.reserveCard < 0);\n    }', rep: 'if (false) { return false; }' },
  { name: 'M09: corrupt score floor (allow negative)', file: 'core', find: 'next.score = rawScore <= 0 ? 0 : rawScore; // avoid -0', rep: 'next.score = rawScore;' },
  { name: 'M10: skip record checksum validation', file: 'core', find: "if (!kv.checksum || fnv1a(bodyLines.join('\\n')) !== kv.checksum.toLowerCase()) {", rep: 'if (false) {' },
  { name: 'M11: leak unseen stock in fair getVisibleState', file: 'core', find: 'for (let i = 0; i < len - known; i++) {\n      s.stock[i] = -1;\n    }', rep: 'for (let i = 0; i < 0; i++) { s.stock[i] = -1; }' },
  { name: 'M12: break quickImpossible rank complement check', file: 'ai', find: 'if (counts[need] === 0) return true;', rep: 'if (false) return true;' }
];

const work = mkdtempSync(join(tmpdir(), 'pyramid-mut-'));
let killed = 0;

try {
  const harness = `
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    const Core = createRequire(import.meta.url)('./pyramid-core.js');
    const AI = createRequire(import.meta.url)('./pyramid-ai.js');

    // M01/M02/M03: pairing and king rules
    const st = Core.createGame({ puzzleId: 'pz1-double-seven-trap' });
    assert.equal(Core.isLegalMove(st, { type: 'pair', a: 'p23', b: 'p24' }), false); // 6+8=14
    const fake12 = Core.cloneState(st);
    fake12.pyramid[23] = Core.makeCard(1, 5); // 6
    fake12.pyramid[24] = Core.makeCard(2, 5); // 6
    assert.equal(Core.isLegalMove(fake12, { type: 'pair', a: 'p23', b: 'p24' }), false); // 6+6=12
    // M03: buried (locked) card summing to 13 with waste must be rejected!
    const lockedPair = Core.cloneState(st);
    lockedPair.pyramid[17] = Core.makeCard(0, 5); // 6, buried under p23 & p24; waste is S7
    assert.equal(Core.isLegalMove(lockedPair, { type: 'pair', a: 'p17', b: 'w' }), false);
    fake12.pyramid[23] = Core.makeCard(1, 11); // Q = 12
    assert.equal(Core.isLegalMove(fake12, { type: 'king', a: 'p23' }), false);

    // M04: card needs BOTH children cleared
    const oneCleared = Core.cloneState(st);
    oneCleared.pyramid[23] = -1; // only left child of p17 (5,2) cleared
    assert.equal(Core.isExposedIndex(oneCleared.pyramid, 17), false);

    // M05 & M09: recycle order reversal & score floor >= 0
    let g = Core.createGame({ seed: 1003, rules: { winMode: 'pyramid', redeals: 2, dealMode: 'winning', reserve: false } });
    const bottom = g.stock[0];
    for (let i = 0; i < 24; i++) g = Core.applyMove(g, { type: 'draw' });
    g = Core.applyMove(g, { type: 'recycle' });
    assert.equal(g.stock[0], bottom);
    assert.equal(g.score, 0);

    // M06: pass limit 0 prevents recycle
    let g0 = Core.createGame({ seed: 1003, rules: { winMode: 'pyramid', redeals: 0, dealMode: 'winning', reserve: false } });
    for (let i = 0; i < 24; i++) g0 = Core.applyMove(g0, { type: 'draw' });
    assert.equal(Core.isLegalMove(g0, { type: 'recycle' }), false);

    // M07: reserve disabled rejects to_reserve
    assert.equal(Core.isLegalMove(st, { type: 'to_reserve', a: 'p23' }), false);

    // M08: all52 not won when pyramid empty but stock/waste remain
    const a52 = Core.createGame({ seed: 1003, rules: { winMode: 'all52', redeals: 2, dealMode: 'winning', reserve: false } });
    a52.pyramid.fill(-1);
    assert.equal(Core.checkWon(a52), false);

    // M10: record checksum rejects tamper
    const rec = Core.exportRecord(st, [{ type: 'draw' }], { elapsedSec: 2, score: 0 });
    assert.throws(() => Core.importRecord(rec.replace('elapsed=2', 'elapsed=9')));

    // M11: visible state masks unseen stock
    const vis = Core.getVisibleState(Core.createGame({ seed: 1003 }));
    assert.equal(vis.stock[0], -1);
    assert.ok(vis.stock[vis.stock.length - 1] >= 0);

    // M12: impossible board (stock has 2 unrelated cards, so not instant deadlock) caught in 1 node by quickImpossible
    const imp = Core.cloneState(st);
    imp.pyramid.fill(-1);
    imp.stock = [Core.makeCard(0, 1), Core.makeCard(1, 2)]; // 2 & 3, still no Q anywhere!
    imp.waste = [];
    imp.pyramid[21] = Core.makeCard(0, 0); // lonely A with no Q anywhere!
    const solImp = AI.solveExact(imp, { maxNodes: 50, maxDepth: 10 });
    assert.equal(solImp.nodes, 1);
    assert.equal(solImp.status, 'unwinnable');
  `;
  writeFileSync(join(work, 'kill.mjs'), harness);

  // Sanity baseline
  writeFileSync(join(work, 'pyramid-core.js'), coreOrig);
  writeFileSync(join(work, 'pyramid-ai.js'), aiOrig);
  execFileSync(process.execPath, [join(work, 'kill.mjs')], { stdio: 'pipe' });

  for (const m of MUTANTS) {
    const src = (m.file === 'core' ? coreOrig : aiOrig).replaceAll('\r\n', '\n');
    assert.ok(src.includes(m.find), `Snippet missing for ${m.name}`);
    const mutated = src.replace(m.find, m.rep);
    writeFileSync(join(work, 'pyramid-core.js'), m.file === 'core' ? mutated : coreOrig);
    writeFileSync(join(work, 'pyramid-ai.js'), m.file === 'ai' ? mutated : aiOrig);
    let died = false;
    try {
      execFileSync(process.execPath, [join(work, 'kill.mjs')], { stdio: 'pipe' });
    } catch {
      died = true;
    }
    assert.equal(died, true, `SURVIVOR: ${m.name}`);
    killed++;
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`PASS mutation: ${killed}/${MUTANTS.length} KILLED (100%)`);
