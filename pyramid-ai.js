/*
 * Pyramid Solitaire fair Lv.1–Lv.6 hint engine & memoized DFS / Best-First exact solver.
 * Strictly obeys fair visibility: never peeks at unseen stock cards (only knownFromTop / recycled order).
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const Core = typeof module !== 'undefined' && module.exports
    ? require('./pyramid-core.js')
    : root.PyramidCore;

  function stateKey(st) {
    let pBits = 0;
    for (let i = 0; i < 28; i++) {
      if (st.pyramid[i] >= 0) pBits |= (1 << i);
    }
    const stockKey = st.stock.join(',');
    const wasteKey = st.waste.join(',');
    const redealKey = st.rules && st.rules.redeals < 0 ? 'inf' : st.redealsUsed;
    return `${pBits}|${st.reserveCard}|${redealKey}|${stockKey}|${wasteKey}`;
  }

  // Exact solver for a full or known state (used for puzzle verification, Winning Deals mining, and optional full-deck analysis).
  function solveExact(startState, opts) {
    const o = opts || {};
    const maxNodes = o.maxNodes || 25000;
    const maxDepth = o.maxDepth || 110;
    const startMs = Date.now();
    const maxMs = o.maxMs || 1200;

    if (startState.won) return { status: 'winnable', moves: [], nodes: 0 };
    if (Core.isDeadlock(startState)) return { status: 'unwinnable', moves: [], nodes: 1 };

    const visited = new Set();
    let nodes = 0;
    let aborted = false;

    function movePriority(st, mv) {
      if (mv.type === 'king') {
        if (mv.a[0] === 'p') return 120 + (6 - Core.PYR_ROW[Number(mv.a.slice(1))]) * 6;
        return 95;
      }
      if (mv.type === 'pair') {
        const pa = mv.a[0] === 'p';
        const pb = mv.b[0] === 'p';
        let sc = (pa ? 40 : 0) + (pb ? 40 : 0);
        if (pa) sc += (6 - Core.PYR_ROW[Number(mv.a.slice(1))]) * 5;
        if (pb) sc += (6 - Core.PYR_ROW[Number(mv.b.slice(1))]) * 5;
        if (pa && pb) sc += 15;
        if (mv.a === 's' || mv.b === 's') sc += 8;
        if (mv.a === 'r' || mv.b === 'r') sc += 6;
        return sc;
      }
      if (mv.type === 'draw') return 20;
      if (mv.type === 'to_reserve') return mv.a[0] === 'p' ? 14 : 10;
      if (mv.type === 'recycle') return 5;
      return 0;
    }

    // Quick feasibility lower bound: if a pyramid card's complement isn't anywhere left (pyramid, stock, waste, reserve), impossible!
    function quickImpossible(st) {
      const counts = new Uint8Array(14);
      for (let i = 0; i < 28; i++) if (st.pyramid[i] >= 0) counts[Core.rankValue(st.pyramid[i])]++;
      for (const c of st.stock) if (c >= 0) counts[Core.rankValue(c)]++;
      for (const c of st.waste) if (c >= 0) counts[Core.rankValue(c)]++;
      if (st.reserveCard >= 0) counts[Core.rankValue(st.reserveCard)]++;

      for (let i = 0; i < 28; i++) {
        const c = st.pyramid[i];
        if (c < 0) continue;
        const v = Core.rankValue(c);
        if (v === 13) continue;
        const need = 13 - v;
        if (counts[need] === 0) return true;
      }
      if (st.rules.winMode === 'all52') {
        for (let v = 1; v <= 6; v++) {
          if (counts[v] !== counts[13 - v]) return true;
        }
      }
      // Also check self-blocking: if card (r,c) is buried beneath an ancestor whose complement is only inside its own subtree and unreachable
      return false;
    }

    if (quickImpossible(startState)) return { status: 'unwinnable', moves: [], nodes: 1 };

    // Order moves and run memoized DFS with king-dominance shortcut for pyramid kings
    function dfs(st, depth) {
      if (st.won) return [];
      if (depth >= maxDepth) return null;
      nodes++;
      if (nodes > maxNodes || (nodes % 256 === 0 && Date.now() - startMs > maxMs)) {
        aborted = true;
        return null;
      }
      const key = stateKey(st);
      if (visited.has(key)) return null;
      visited.add(key);

      if (quickImpossible(st)) return null;

      let moves = Core.getLegalMoves(st);
      if (!moves.length) return null;

      // Exact dominance: a pyramid King (or reserve King) never pairs with anything else,
      // clearing it immediately strictly unlocks parents / reserve cell with zero downside.
      const domKing = moves.find(m => m.type === 'king' && (m.a[0] === 'p' || m.a === 'r'));
      if (domKing) {
        const nxt = Core.applyMove(st, domKing);
        const sub = dfs(nxt, depth + 1);
        return sub !== null ? [domKing, ...sub] : null;
      }

      // On pyramid mode, avoid wasting reserve move on a card that already has zero pyramid gain when stock can draw,
      // still keep it explored after pairs and draws.
      moves.sort((a, b) => movePriority(st, b) - movePriority(st, a));

      for (const mv of moves) {
        const nxt = Core.applyMove(st, mv);
        if (!nxt) continue;
        const sub = dfs(nxt, depth + 1);
        if (sub !== null) return [mv, ...sub];
        if (aborted) return null;
      }
      return null;
    }

    const sol = dfs(startState, 0);
    if (sol !== null) return { status: 'winnable', moves: sol, nodes };
    if (aborted) return { status: 'unknown', moves: [], nodes };
    return { status: 'unwinnable', moves: [], nodes };
  }

  // Count how many new pyramid cards become exposed after removing slot indices
  function newlyExposedIndices(st, removedSlots) {
    const tmp = st.pyramid.slice();
    for (const s of removedSlots) {
      if (s && s[0] === 'p') tmp[Number(s.slice(1))] = -1;
    }
    const unlocked = [];
    for (let i = 0; i < 28; i++) {
      if (tmp[i] >= 0 && !Core.isExposedIndex(st.pyramid, i) && Core.isExposedIndex(tmp, i)) {
        unlocked.push(i);
      }
    }
    return unlocked;
  }

  // Count visible cards by rank value (1..13) on the board (pyramid + visible waste/stock/reserve)
  function visibleRankCounts(vis) {
    const counts = new Uint8Array(14);
    for (let i = 0; i < 28; i++) if (vis.pyramid[i] >= 0) counts[Core.rankValue(vis.pyramid[i])]++;
    for (const c of vis.stock) if (c >= 0) counts[Core.rankValue(c)]++;
    for (const c of vis.waste) if (c >= 0) counts[Core.rankValue(c)]++;
    if (vis.reserveCard >= 0) counts[Core.rankValue(vis.reserveCard)]++;
    return counts;
  }

  // Estimate unseen remaining copies of each rank value (fair bayesian counting!)
  function unseenRankCounts(vis) {
    const rem = new Uint8Array(14);
    for (let v = 1; v <= 13; v++) rem[v] = 4;
    for (let i = 0; i < 28; i++) if (vis.pyramid[i] >= 0) rem[Core.rankValue(vis.pyramid[i])]--;
    for (const c of vis.removed) if (c >= 0) rem[Core.rankValue(c)]--;
    for (const c of vis.waste) if (c >= 0) rem[Core.rankValue(c)]--;
    for (const c of vis.stock) if (c >= 0) rem[Core.rankValue(c)]--;
    if (vis.reserveCard >= 0) rem[Core.rankValue(vis.reserveCard)]--;
    for (let v = 1; v <= 13; v++) if (rem[v] < 0) rem[v] = 0;
    return rem;
  }

  // Evaluate how scarce a rank value is for pyramid completion
  function scarcityPenalty(vis, clearedSlot, vCounts, uCounts) {
    const c = Core.slotCard(vis, clearedSlot);
    if (c < 0) return 0;
    const v = Core.rankValue(c);
    if (v === 13) return 0;
    const need = 13 - v;
    // If clearing a stock/waste card whose complement is still buried inside the pyramid, check remaining copies
    let pyramidNeeds = 0;
    for (let i = 0; i < 28; i++) {
      if (vis.pyramid[i] >= 0 && Core.rankValue(vis.pyramid[i]) === need) pyramidNeeds++;
    }
    const availableOthers = vCounts[v] + uCounts[v] - 1;
    if (availableOthers < pyramidNeeds) return 45;
    if (clearedSlot === 'w' || clearedSlot === 's') {
      // Keeping stock/waste card if pyramid still has an exposed or buried mate is better unless pairing pyramid
      return pyramidNeeds > 0 ? 12 : 0;
    }
    return 0;
  }

  // Static heuristic value of a visible state after a move (higher = better)
  function evalPositionValue(vis, depthLevel) {
    if (vis.won) return 100000;
    const pRem = Core.pyramidCount(vis);
    let score = (28 - pRem) * 140;

    // Reward higher row clears exponentially because apex cards unlock slower
    for (let i = 0; i < 28; i++) {
      if (vis.pyramid[i] < 0) {
        const r = Core.PYR_ROW[i];
        score += (7 - r) * 28;
      } else if (Core.isExposedIndex(vis.pyramid, i)) {
        score += 18 + (6 - Core.PYR_ROW[i]) * 5;
      }
    }

    // Immediate pairing mobility
    const pairCnt = Core.getPairingMovesCount(vis);
    score += pairCnt * 32;

    // Exposed Kings are free clears
    const exp = Core.getExposedSlots(vis);
    for (const item of exp) {
      if (item.value === 13) score += 26;
    }

    // Stock / redeal runway
    const redealsLeft = vis.rules.redeals < 0 ? 3 : Math.max(0, vis.rules.redeals - vis.redealsUsed);
    score += vis.stock.length * 4 + redealsLeft * 36;

    // Reserve flexibility (if enabled)
    if (vis.rules.reserve && vis.reserveCard < 0) score += 28;

    // Penalize stranded pyramid ranks that have zero remaining complement in visible + unseen
    const vCounts = visibleRankCounts(vis);
    const uCounts = unseenRankCounts(vis);
    if (depthLevel >= 4) {
      for (let i = 0; i < 28; i++) {
        const c = vis.pyramid[i];
        if (c < 0) continue;
        const v = Core.rankValue(c);
        if (v === 13) continue;
        const need = 13 - v;
        const totalAvail = vCounts[need] + uCounts[need];
        if (totalAvail === 0) return -50000; // guaranteed dead
        if (totalAvail === 1) score -= 18;
      }
      // Bonus if an exposed pyramid card matches another card visible in stock/waste/pyramid
      for (let i = 0; i < exp.length; i++) {
        if (exp[i].slot[0] !== 'p') continue;
        const need = 13 - exp[i].value;
        if (need === 0) continue;
        for (let j = 0; j < exp.length; j++) {
          if (i !== j && exp[j].value === need) { score += 12; break; }
        }
        // Check if visible stock/waste contains complement (accessible on future pass!)
        const inStock = vis.stock.some(c => c >= 0 && Core.rankValue(c) === need);
        const inWaste = vis.waste.some(c => c >= 0 && Core.rankValue(c) === need);
        if (inStock || inWaste) score += 8;
      }
      // Penalize pyramid cards strictly blocking their own complement beneath them if no spare exists
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c <= r; c++) {
          const pIdx = Core.pyrIndex(r, c);
          const pc = vis.pyramid[pIdx];
          if (pc < 0) continue;
          const pv = Core.rankValue(pc);
          if (pv === 13) continue;
          const need = 13 - pv;
          if (vCounts[need] + uCounts[need] === 1) {
            // Check descendants
            for (let dr = 1; r + dr < 7; dr++) {
              for (let dc = 0; dc <= dr; dc++) {
                const sub = vis.pyramid[Core.pyrIndex(r + dr, c + dc)];
                if (sub >= 0 && Core.rankValue(sub) === need) return -45000;
              }
            }
          }
        }
      }
    }

    // Small bonus for fewer waste cards blocking recycle in all52 mode
    if (vis.rules.winMode === 'all52') {
      score += (52 - vis.removed.length) * -35;
    }

    return score;
  }

  function scoreMoveForLevel(vis, mv, level) {
    const vCounts = visibleRankCounts(vis);
    const uCounts = unseenRankCounts(vis);

    if (mv.type === 'king') {
      const isPyr = mv.a[0] === 'p';
      const row = isPyr ? Core.PYR_ROW[Number(mv.a.slice(1))] : 6;
      const unlocked = isPyr ? newlyExposedIndices(vis, [mv.a]).length : 0;
      return {
        score: (isPyr ? 150 + (6 - row) * 20 + unlocked * 55 : mv.a === 'r' ? 115 : 85),
        reason: 'reason_king'
      };
    }

    if (mv.type === 'pair') {
      const pa = mv.a[0] === 'p';
      const pb = mv.b[0] === 'p';
      const pyrCount = (pa ? 1 : 0) + (pb ? 1 : 0);
      const unlockedList = newlyExposedIndices(vis, [mv.a, mv.b]);
      const unlocked = unlockedList.length;

      let base = 40 + pyrCount * 58 + unlocked * 44;
      if (pa) base += (6 - Core.PYR_ROW[Number(mv.a.slice(1))]) * 16;
      if (pb) base += (6 - Core.PYR_ROW[Number(mv.b.slice(1))]) * 16;
      if (pa && pb) base += 28; // clearing 2 pyramid cards at once beats spending waste/stock
      if (mv.a === 's' || mv.b === 's') base += 8;
      if (mv.a === 'r' || mv.b === 'r') base += 12;

      let reason = pyrCount === 2 ? 'reason_pyr_pair' : (pyrCount === 1 ? 'reason_pyr_stock' : 'reason_stock_pair');
      if (unlocked >= 1 && level >= 3) reason = 'reason_unlock';

      if (level >= 3) {
        // Penalize burning scarce waste/stock card that doesn't clear pyramid
        if (pyrCount === 0) {
          base -= scarcityPenalty(vis, mv.a, vCounts, uCounts) + scarcityPenalty(vis, mv.b, vCounts, uCounts);
        }
        // Check if clearing this pyramid card helps unlock a card that pairs right now!
        for (const ui of unlockedList) {
          const uc = vis.pyramid[ui];
          if (uc >= 0 && Core.rankValue(uc) === 13) base += 32;
        }
      }

      if (level >= 4) {
        const nxt = Core.applyMove(vis, mv);
        if (nxt) {
          if (nxt.won) return { score: 999999, reason: 'reason_win' };
          const evalAfter = evalPositionValue(nxt, level);
          base += (evalAfter - evalPositionValue(vis, level)) * 0.45;
          // Immediate 1-step bonus if unlocked card immediately matches another exposed card
          const nextPairs = Core.getPairingMovesCount(nxt);
          if (nextPairs > Core.getPairingMovesCount(vis) - 1) base += 25;
        }
      }

      return { score: base, reason };
    }

    if (mv.type === 'to_reserve') {
      const isPyr = mv.a[0] === 'p';
      const unlocked = isPyr ? newlyExposedIndices(vis, [mv.a]).length : 0;
      return {
        score: (isPyr ? 28 + unlocked * 40 : 12),
        reason: 'reason_reserve'
      };
    }

    if (mv.type === 'draw') {
      return { score: 15, reason: 'reason_draw' };
    }

    if (mv.type === 'recycle') {
      return { score: 6, reason: 'reason_recycle' };
    }

    return { score: 0, reason: 'reason_position' };
  }

  // Fair lookahead over strictly visible state (unknown stock card is never peeked — branches stop at unknown draw!)
  function fairBeamScore(vis, mv, level) {
    const nxt = Core.applyMove(vis, mv);
    if (!nxt) return -99999;
    if (nxt.won) return 999999;

    const maxDepth = level >= 6 ? 7 : (level === 5 ? 5 : 2);
    const maxNodes = level >= 6 ? 1200 : (level === 5 ? 360 : 40);
    let nodes = 0;
    const seen = new Set();

    function search(st, depth) {
      if (st.won) return 100000 - depth * 10;
      if (depth >= maxDepth || nodes >= maxNodes) return evalPositionValue(st, level);
      nodes++;

      const k = stateKey(st);
      if (seen.has(k)) return evalPositionValue(st, level) - 200;
      seen.add(k);

      // Cannot look past an unknown card sitting at the top of stock!
      const stockTopUnknown = st.stock.length > 0 && st.stock[st.stock.length - 1] < 0;
      let moves = Core.getLegalMoves(st);
      if (!moves.length) return -60000;

      // Exact dominance: clearing pyramid King immediately
      const domK = moves.find(m => m.type === 'king' && m.a[0] === 'p');
      if (domK) {
        const kNxt = Core.applyMove(st, domK);
        if (kNxt) return search(kNxt, depth + 1);
      }

      if (stockTopUnknown) {
        moves = moves.filter(m => m.type !== 'draw');
        if (!moves.length) return evalPositionValue(st, level);
      }

      // Limit branching to top-ranked candidates
      const ranked = moves.map(m => ({ m, s: scoreMoveForLevel(st, m, 3).score }));
      ranked.sort((a, b) => b.s - a.s);
      const beam = ranked.slice(0, level >= 6 ? 5 : 3);

      let best = evalPositionValue(st, level) - 10;
      for (const item of beam) {
        // Don't draw when the revealed stock top is unknown
        if (item.m.type === 'draw' && st.stock.length >= 2 && st.stock[st.stock.length - 2] < 0) {
          const drawScore = evalPositionValue(st, level) + 12;
          if (drawScore > best) best = drawScore;
          continue;
        }
        const child = Core.applyMove(st, item.m);
        if (!child) continue;
        const val = search(child, depth + 1);
        if (val > best) best = val;
        if (best >= 90000) return best;
      }
      return best;
    }

    return search(nxt, 1);
  }

  function rankMovesFair(state, level, opts) {
    const lv = Math.max(1, Math.min(6, Math.round(Number(level) || 6)));
    const vis = Core.getVisibleState(state);
    const moves = Core.getLegalMoves(vis);
    if (!moves.length) return { ranked: [], solverStatus: null, vis };

    // At Lv.6 (and Lv.5 when known stock is compact), if ALL stock cards are genuinely known (after recycling or empty),
    // run exact fair solver to guarantee the optimal winning line!
    let solverStatus = null;
    if (lv >= 6 && vis.allStockKnown && !vis.stock.some(c => c < 0)) {
      const sol = solveExact(vis, { maxNodes: opts?.solverNodes || 16000, maxDepth: 95, maxMs: 380 });
      solverStatus = sol.status;
      if (sol.status === 'winnable' && sol.moves.length > 0) {
        const bestTok = Core.moveToToken(sol.moves[0]);
        const scored = moves.map(mv => {
          const h = scoreMoveForLevel(vis, mv, lv);
          const isSol = Core.moveToToken(mv) === bestTok;
          return { move: mv, score: isSol ? 1000000 : h.score, reason: isSol ? 'reason_solver_win' : h.reason };
        });
        scored.sort((a, b) => b.score - a.score);
        return { ranked: scored, solverStatus, vis };
      }
    }

    const scored = moves.map(mv => {
      const h = scoreMoveForLevel(vis, mv, lv);
      let finalScore = h.score;
      let reason = h.reason;

      if (lv === 1) {
        // Beginner: spots some obvious plays, ignores unlock depth, sometimes draws too early
        finalScore = mv.type === 'king' ? 68 : (mv.type === 'pair' ? 56 : (mv.type === 'draw' ? 46 : 12));
      } else if (lv === 2) {
        // Novice: grabs K and pyramid pairs first, no row/unlock lookahead
        const pyrC = mv.type === 'pair' ? ((mv.a[0] === 'p' ? 1 : 0) + (mv.b[0] === 'p' ? 1 : 0)) : 0;
        finalScore = mv.type === 'king' ? 120 : (mv.type === 'pair' ? 50 + pyrC * 25 : (mv.type === 'draw' ? 20 : 10));
      } else if (lv === 3) {
        // Intermediate: row depth & newly exposed count + scarcity awareness
        finalScore = h.score;
      } else if (lv >= 4) {
        // Lv.4–Lv.6: strict fair beam lookahead (never peeks unseen stock!)
        const bs = fairBeamScore(vis, mv, lv);
        finalScore = bs + h.score * 0.05;
        if (bs >= 90000) reason = 'reason_win';
        else if (bs <= -40000) reason = 'reason_avoid_trap';
      }

      return { move: mv, score: finalScore, reason };
    });

    // Deterministic tie-breaking via optional seed for L1/L2 calibration stability
    const seed = opts?.seed != null ? Number(opts.seed) : (state.moves * 31 + state.seed);
    const rng = Core.mulberry32(seed + lv * 101);

    if (lv === 1) {
      // L1 adds noticeable beginner noise (picks suboptimal pair / draws too early)
      for (const item of scored) {
        item.score += (rng() - 0.5) * 65;
      }
    } else if (lv === 2) {
      for (const item of scored) {
        item.score += (rng() - 0.5) * 28;
      }
    } else if (lv === 3) {
      for (const item of scored) {
        item.score += (rng() - 0.5) * 8;
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return { ranked: scored, solverStatus, vis };
  }

  function chooseMove(state, level, opts) {
    const { ranked } = rankMovesFair(state, level, opts);
    return ranked.length ? ranked[0].move : null;
  }

  function analyzePosition(state, opts) {
    const o = opts || {};
    const lv = Math.max(1, Math.min(6, Math.round(Number(o.level) || 6)));
    const allowSolver = Boolean(o.allowSolver);
    const pairs = Core.getPairingMovesCount(state);
    const pRem = Core.pyramidCount(state);

    if (state.won) {
      return {
        won: true, deadlock: false, winnableProb: 100, pyramidRemaining: 0,
        pairingCount: 0, recommendations: [], solverStatus: 'winnable', fair: !allowSolver
      };
    }

    const vis = Core.getVisibleState(state);
    let solverStatus = null;
    let solverMoves = null;
    if (allowSolver) {
      const sol = solveExact(state, { maxNodes: o.maxNodes || 12000, maxDepth: 95, maxMs: 550 });
      solverStatus = sol.status;
      if (sol.status === 'winnable' && sol.moves.length) solverMoves = sol.moves;
    }

    const { ranked, solverStatus: fairSol } = rankMovesFair(state, lv, { solverNodes: 6000 });
    if (!solverStatus && fairSol) solverStatus = fairSol;

    let recommendations;
    if (solverMoves && solverMoves.length) {
      const bestTok = Core.moveToToken(solverMoves[0]);
      recommendations = [
        { move: solverMoves[0], reason: 'reason_solver_win', score: 1000000 },
        ...ranked.filter(r => Core.moveToToken(r.move) !== bestTok).slice(0, 2)
      ];
    } else {
      recommendations = ranked.slice(0, 3);
    }

    // Calibrated win probability estimate (0..100%)
    let winnableProb;
    if (solverStatus === 'winnable') winnableProb = 100;
    else if (solverStatus === 'unwinnable') winnableProb = 0;
    else if (Core.isDeadlock(state)) winnableProb = 0;
    else {
      const progress = (28 - pRem) / 28;
      const redealsLeft = vis.rules.redeals < 0 ? 2 : Math.max(0, vis.rules.redeals - vis.redealsUsed);
      const raw = 22 + progress * 48 + Math.min(pairs, 4) * 5 + redealsLeft * 9 + (vis.rules.reserve ? 10 : 0);
      winnableProb = Math.max(5, Math.min(96, Math.round(raw)));
    }

    return {
      won: false,
      deadlock: Core.isDeadlock(state) || solverStatus === 'unwinnable',
      winnableProb,
      pyramidRemaining: pRem,
      pairingCount: pairs,
      recommendations,
      solverStatus,
      allStockKnown: vis.allStockKnown,
      fair: !allowSolver
    };
  }

  function playAutoGame(startState, level, opts) {
    const o = opts || {};
    const maxSteps = o.maxSteps || 180;
    let st = Core.cloneState(startState);
    let illegal = 0;
    const times = [];

    for (let step = 0; step < maxSteps; step++) {
      if (st.won) break;
      const t0 = performance.now();
      const mv = chooseMove(st, level, { seed: (o.seed || 7) + step * 13 });
      times.push(performance.now() - t0);
      if (!mv) break;
      const nxt = Core.applyMove(st, mv);
      if (!nxt) { illegal++; break; }
      st = nxt;
    }

    return {
      won: st.won,
      cleared: 28 - Core.pyramidCount(st),
      pyramidRemaining: Core.pyramidCount(st),
      moves: st.moves,
      score: st.score,
      illegal,
      times
    };
  }

  const api = {
    solveExact,
    evalPositionValue,
    rankMovesFair,
    chooseMove,
    analyzePosition,
    playAutoGame
  };

  root.PyramidAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
