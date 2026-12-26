// Five-Card Stud Headless 1,000-Game State Machine & Invariant Stress Test
// Uses shared webapp-kit/tools/shared-invariants.mjs (zero external deps).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const Core = require('../stud-core.js');
const AI = require('../stud-ai.js');
const P2P = require('../p2p-net.js');

const SECRET_KEYS = [
  'hole',
  'holeCards',
  'hand',
  'seed',
  'deck',
  'undealt',
  'futureUp',
  'proof',
  'initialDeal',
  'undoStack',
  'redoStack',
  'seenReqIds',
];

// ---------------------------------------------------------------------------
// Pre-flight targeted regression assertions for KNOWN_BUGS.md fixes
// ---------------------------------------------------------------------------
{
  // 1. #17 NaN / Infinity / boolean / null / '' bet amounts must be rejected
  const r = Core.normalizeRules(Core.RULE_PRESETS.hk28nl);
  const st = Core.startHand({
    rules: Object.assign({}, r, { playerCount: 2, anteAmt: 1 }),
    deck: Core.shuffleDeck(Core.deckForRules(r), Core.makeRng(101)),
  });
  for (const badAmt of [NaN, Infinity, -Infinity, null, '', true, false]) {
    assert.throws(
      () => Core.applyAction(st, st.turn, 'bet', badAmt),
      `Expected bad amount ${String(badAmt)} to be rejected`
    );
  }

  // 2. #15 Idempotency after terminal state (must return unchanged state when reqId already seen)
  let endSt = Core.startHand({
    rules: Object.assign({}, Core.RULE_PRESETS.hk28, { playerCount: 2 }),
    deck: Core.shuffleDeck(Core.deckForRules(Core.RULE_PRESETS.hk28), Core.makeRng(202)),
  });
  endSt = Core.applyAction(endSt, endSt.turn, 'bet', 20, { reqId: 'r_open' });
  endSt = Core.applyAction(endSt, endSt.turn, 'fold', 0, { reqId: 'r_end' });
  assert.equal(endSt.ended, true);
  const dupEnd = Core.applyAction(endSt, 0, 'fold', 0, { reqId: 'r_end' });
  assert.equal(JSON.stringify(dupEnd), JSON.stringify(endSt));
  assert.throws(() => Core.applyAction(endSt, 0, 'fold'), /already ended/);

  // 3. #3 / #9 Stale controllerEpoch and seq rejected cleanly
  const s0 = Core.startHand({
    rules: Object.assign({}, Core.RULE_PRESETS.hk28, { playerCount: 2 }),
    deck: Core.shuffleDeck(Core.deckForRules(Core.RULE_PRESETS.hk28), Core.makeRng(303)),
    seq: 5,
    controllerEpoch: 3,
  });
  assert.equal(
    JSON.stringify(Core.applyAction(s0, s0.turn, 'check', 0, { seq: 4 })),
    JSON.stringify(s0)
  );
  assert.equal(
    JSON.stringify(Core.applyAction(s0, s0.turn, 'check', 0, { controllerEpoch: 2 })),
    JSON.stringify(s0)
  );

  // 4. #13 / #14 / #19 / #30 Side-channel stripping in visibleState & filterSpectatorMessage
  const vs = Core.visibleState(s0, 0);
  assert.equal(vs.deckCount, s0.deck.length);
  assert.equal(vs.deck.length, 0);
  assert.equal('seenReqIds' in vs, false);
  // Even if a player-scoped visibleState (where players[0].revealed === true) is passed to filterSpectatorMessage, hole MUST be redacted!
  const polluted = {
    type: 'fcs_state',
    state: Object.assign({}, vs, {
      deck: [1, 2, 3],
      seed: 99999,
      proof: { secret: true },
      initialDeal: { s0: [1] },
      undoStack: [{ x: 1 }],
      redoStack: [{ y: 2 }],
      seenReqIds: ['r1'],
      lastAction: { action: 'draw', card: 51 },
      winners: [{ seat: 1, byFold: false, cards: [51, 50, 49, 48, 47] }],
    }),
  };
  const filtered = P2P.filterSpectatorMessage(polluted);
  for (const k of ['deck', 'seed', 'proof', 'initialDeal', 'undoStack', 'redoStack', 'seenReqIds']) {
    assert.equal(k in filtered.state, false, `filterSpectatorMessage leaked ${k}`);
  }
  assert.equal('card' in filtered.state.lastAction, false);
  assert.deepEqual(filtered.state.winners[0].cards, []);
  Invariants.checkInfoIsolation(filtered, -1, SECRET_KEYS);

  // 5. #5 All 10 puzzles stay consistent and terminate cleanly
  for (const pz of Core.PUZZLES) {
    let pst = Core.loadPuzzleState(pz.id);
    const total = pst.players.reduce((a, p) => a + p.stack + p.totalContrib, 0);
    let guard = 0;
    while (!pst.ended && guard++ < 80) {
      const actor = pst.turn;
      const leg = Core.legalActions(pst, actor);
      pst = Core.applyAction(pst, actor, leg.canCheck ? 'check' : 'call', leg.callAmt);
    }
    assert.equal(pst.ended, true, `Puzzle ${pz.id} did not terminate`);
    const endTotal = pst.players.reduce((a, p) => a + p.stack, 0);
    assert.equal(endTotal, total, `Puzzle ${pz.id} chip conservation failed`);
  }
}

// ---------------------------------------------------------------------------
// 1,000-Game Stress Adapter
// ---------------------------------------------------------------------------
const adapter = {
  createGame(seed) {
    const rng = Core.makeRng(seed);
    const modeIdx = seed % 4;
    const basePreset = modeIdx === 0
      ? Core.RULE_PRESETS.hk28
      : modeIdx === 1
        ? Core.RULE_PRESETS.hk28nl
        : modeIdx === 2
          ? Core.RULE_PRESETS.hk28short
          : Core.RULE_PRESETS.classic52;
    const playerCount = 2 + (seed % 4); // 2..5 seats
    const limitType = ['pot', 'no', 'fixed'][(seed >>> 2) % 3];
    const suitOrder = (seed % 2 === 0) ? 'shcd' : 'shdc';
    const rules = Core.normalizeRules(Object.assign({}, basePreset, {
      playerCount,
      limitType,
      suitOrder,
      suitTiebreak: basePreset.deckMode === 'classic52' ? (seed % 3 === 0) : true,
      a8910jStraight: basePreset.deckMode === 'hk28' ? (seed % 5 !== 0) : false,
      flushBeatsFullHouse: basePreset.deckMode === 'hk28' && (seed % 4 === 2),
      bringInEnabled: basePreset.deckMode === 'classic52' ? (seed % 2 === 0) : false,
      anteAmt: 10,
      buyInAntes: 50,
    }));

    // Mix asymmetric short stacks every 5th game to stress side pots, incomplete raises & uncalled bet refunds
    let seats = null;
    if (seed % 5 === 0) {
      seats = [];
      for (let i = 0; i < playerCount; i++) {
        const stack = i === 0 ? 120 : (i === 1 ? 35 : 260 + i * 70);
        seats.push({ seat: i, name: 'S' + i, isAI: true, aiLevel: 1 + ((seed + i) % 6), stack, buyIn: stack });
      }
    }

    return Core.startHand({
      rules,
      handNumber: seed,
      seats,
      deck: Core.shuffleDeck(Core.deckForRules(rules), rng),
      seq: 0,
      controllerEpoch: 0,
    });
  },

  isGameOver(state) {
    return Boolean(state.ended);
  },

  getCurrentActor(state) {
    return state.turn;
  },

  getTotalResources(state) {
    if (state.ended) {
      return state.players.reduce((sum, p) => sum + p.stack, 0);
    }
    return state.players.reduce((sum, p) => sum + p.stack + p.totalContrib, 0);
  },

  generateRandomAction(state, actorId, seed) {
    const leg = Core.legalActions(state, actorId);
    const rng = Core.makeRng(seed * 2654435761);
    const roll = rng();

    // Mix AI-guided choices (30%) and random legal stress actions (70%)
    if (roll < 0.30) {
      const vs = Core.visibleState(state, actorId);
      const move = AI.chooseAction(vs, actorId, 1 + (seed % 6), { seed });
      return { type: move.action, amount: move.amount };
    }

    const opts = [];
    if (leg.canFold) opts.push({ type: 'fold', amount: 0 });
    if (leg.canCheck) opts.push({ type: 'check', amount: 0 });
    if (leg.canCall) opts.push({ type: 'call', amount: leg.callAmt });
    if (leg.canBet) {
      opts.push({ type: 'bet', amount: leg.minTo });
      if (leg.maxTo > leg.minTo) {
        const span = leg.maxTo - leg.minTo;
        opts.push({ type: 'bet', amount: leg.minTo + Math.floor(rng() * (span + 1)) });
      }
    }
    if (leg.canRaise) {
      opts.push({ type: 'raise', amount: leg.minTo });
      if (leg.maxTo > leg.minTo) {
        opts.push({ type: 'raise', amount: leg.potRaiseTo || leg.maxTo });
      }
    }
    if (leg.canAllIn) {
      opts.push({ type: 'allin', amount: Math.min(leg.allInTo, leg.maxTo || leg.allInTo) });
    }
    assert.ok(opts.length > 0, `No legal actions available at street=${state.street} turn=${actorId}`);
    return opts[Math.floor(rng() * opts.length)];
  },

  applyAction(state, action) {
    const meta = {
      reqId: action.reqId,
      seq: action.seq,
      controllerEpoch: action.controllerEpoch,
    };
    return Core.applyAction(state, state.turn, action.type, action.amount, meta);
  },

  simulateReconnectTakeover(state, actorId) {
    const next = Core.cloneState(state);
    next.controllerEpoch = (Number.isInteger(next.controllerEpoch) ? next.controllerEpoch : 0) + 1;
    // Verify stale epoch action is strictly dropped after handover
    const stale = Core.applyAction(next, actorId, 'fold', 0, {
      controllerEpoch: next.controllerEpoch - 1,
    });
    assert.equal(JSON.stringify(stale), JSON.stringify(next), '[#3] Stale controllerEpoch was not dropped');
    return next;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state, actorId) {
    const vs = Core.visibleState(state, actorId);
    assert.equal(vs.deckCount, state.deck.length, '[#14] deckCount mismatch');
    assert.equal('seenReqIds' in vs, false, '[#13] seenReqIds leaked');
    // Verify spectator sanitization on every sampled step
    const specVs = Core.visibleState(state, -1);
    const specMsg = P2P.filterSpectatorMessage({ type: 'fcs_state', state: specVs });
    if (!state.ended) {
      Invariants.checkInfoIsolation(specMsg, -1, SECRET_KEYS);
      return vs;
    }
    // At showdown, legally revealed seats expose hole cards; strictly verify non-revealed/folded seats & global secrets remain hidden.
    const revSet = new Set(state.revealedSeats || []);
    const maskedSpec = Object.assign({}, specMsg, {
      state: Object.assign({}, specMsg.state, {
        players: specMsg.state.players.map(p => {
          if (revSet.has(p.seat)) return Object.assign({}, p, { hole: [] });
          assert.deepEqual(p.hole, [], `[#8] Unrevealed/folded seat ${p.seat} hole leaked at showdown`);
          return p;
        }),
      }),
    });
    Invariants.checkInfoIsolation(maskedSpec, -1, SECRET_KEYS);
    return Object.assign({}, vs, {
      players: vs.players.map(p => {
        if (revSet.has(p.seat)) return Object.assign({}, p, { hole: [] });
        if (p.seat !== actorId) {
          assert.deepEqual(p.hole, [], `[#8] Unrevealed/folded seat ${p.seat} hole leaked to ${actorId} at showdown`);
        }
        return p;
      }),
    });
  },

  deriveUIState(state, actorId) {
    const vs = Core.visibleState(state, actorId);
    const outs = actorId >= 0 ? AI.analyzeLiveOuts(vs, actorId) : null;
    return {
      street: vs.street,
      pot: vs.pot,
      deadCount: vs.deadCards.length,
      leader: vs.upcardLeader,
      liveOuts: outs ? outs.liveOuts : 0,
    };
  },

  checkCustomInvariants(state) {
    assert.ok(Core.STREETS.includes(state.street), `Invalid street: ${state.street}`);
    assert.ok(Array.isArray(state.seenReqIds) && state.seenReqIds.length <= 64, 'seenReqIds unbounded');

    // Card conservation & uniqueness
    const expectedDeckSize = state.rules.deckMode === 'classic52' ? 52 : 28;
    const allCards = [];
    for (const p of state.players) {
      assert.ok(Number.isInteger(p.stack) && p.stack >= 0 && !Object.is(p.stack, -0), `Invalid stack: ${p.stack}`);
      assert.ok(Number.isInteger(p.totalContrib) && p.totalContrib >= 0, `Invalid totalContrib: ${p.totalContrib}`);
      allCards.push(...p.hole, ...p.up);
    }
    allCards.push(...state.deck);
    assert.equal(allCards.length, expectedDeckSize, 'Total cards not conserved');
    assert.equal(new Set(allCards).size, expectedDeckSize, 'Duplicate card detected');

    // Showdown consistency
    if (state.ended) {
      assert.ok(Array.isArray(state.winners) && state.winners.length >= 1, 'Missing winners at end');
      assert.equal(state.turn, -1, 'Turn must be -1 after end');
      if (!state.winners[0].byFold) {
        const alive = state.players.filter(p => !p.folded).map(p => p.seat);
        for (const s of alive) {
          assert.ok(state.revealedSeats.includes(s), `Alive seat ${s} not revealed at showdown`);
        }
      }
    }
  },

  cleanup() {
    // Stateless core engine — no timers/listeners retained.
  },
};

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 150,
  baseSeed: 42,
  allowNegativeChips: false,
  maxHeapGrowthMB: 50,
  secretKeys: SECRET_KEYS,
  label: 'five-card-stud',
});
