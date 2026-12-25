// Gate 2: Property-Based Invariants, Strict Zero-Peek Isolation & Puzzle Integrity (Five-Card Stud)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../stud-core.js');
const AI = createRequire(import.meta.url)('../stud-ai.js');

const rng = Core.makeRng(54321);

// 1. Validate all 10 classic puzzles: ZERO duplicate cards & exact deck membership!
assert.equal(Core.PUZZLES.length, 10, 'Must have exactly 10 classic puzzles');
for (const pz of Core.PUZZLES) {
  const st = Core.loadPuzzleState(pz.id);
  const seen = new Set();
  for (const pl of st.players) {
    for (const c of pl.hole.concat(pl.up)) {
      assert.ok(Core.isCardInDeck(c, st.rules), `Puzzle ${pz.id} card ${Core.cardCode(c)} invalid for ${st.rules.deckMode}`);
      assert.ok(!seen.has(c), `Puzzle ${pz.id} has DUPLICATE card ${Core.cardCode(c)}!`);
      seen.add(c);
    }
  }
  assert.ok(!st.ended && st.turn >= 0, `Puzzle ${pz.id} must start active`);
}

// 2. Card conservation, chip sum conservation, zero-peek visibleState & terminal lock across 120 games
for (let g = 0; g < 120; g++) {
  const is52 = g % 3 === 0;
  const n = 2 + (g % 4); // 2..5 seats (max 5 for 28-card!)
  const limitType = ['pot', 'no', 'fixed'][g % 3];
  const rules = Core.normalizeRules(Object.assign(
    {},
    is52 ? Core.RULE_PRESETS.classic52 : Core.RULE_PRESETS.hk28,
    { playerCount: n, limitType, flushBeatsFullHouse: g % 5 === 0 }
  ));
  let st = Core.startHand({ rules, deck: Core.shuffleDeck(Core.deckForRules(rules), rng) });
  const initialChips = st.players.reduce((a, p) => a + p.startStack, 0);
  const deckSize = is52 ? 52 : 28;
  const undoSnapshots = [];

  let guard = 0;
  while (!st.ended && guard++ < 100) {
    // Deck + dealt cards conservation
    const allCards = [];
    for (const p of st.players) {
      allCards.push(...p.hole, ...p.up);
      assert.ok(p.hole.length === 1, 'Each seat has 1 hole card');
      assert.ok(p.up.length >= 1 && p.up.length <= 4, 'Each seat has 1..4 upcards');
    }
    allCards.push(...st.deck);
    assert.equal(allCards.length, deckSize, 'Total card count conserved');
    assert.equal(new Set(allCards).size, deckSize, 'No duplicate cards anywhere');

    // Chip conservation: stacks + totalContrib == initialChips
    const curChips = st.players.reduce((a, p) => a + p.stack + p.totalContrib, 0);
    assert.equal(curChips, initialChips, 'Total chips conserved mid-hand');

    // Strict zero-peek visibleState check
    const viewer = st.turn;
    const vs = Core.visibleState(st, viewer);
    assert.equal(vs.deck.length, 0, 'Deck MUST be stripped from visibleState');
    for (let s = 0; s < n; s++) {
      if (s !== viewer) {
        assert.equal(vs.players[s].hole.length, 0, 'Opponent hole card MUST be stripped in visibleState');
        assert.equal(vs.players[s].holeCount, 1);
      } else {
        assert.equal(vs.players[s].hole.length, 1);
      }
      // Folded players' exposed upcards must appear in deadCards
      if (vs.players[s].folded) {
        for (const uc of vs.players[s].up) {
          assert.ok(vs.deadCards.includes(uc), 'Folded upcard must be listed in deadCards');
        }
      }
    }

    // Verify AI operates cleanly on visibleState ONLY (no peeking!)
    const snap = Core.cloneState(st);
    undoSnapshots.push(snap);
    const move = AI.chooseAction(vs, viewer, 1 + (g % 6), { seed: g * 97 + guard });
    st = Core.applyAction(st, viewer, move.action, move.amount);
  }

  assert.equal(st.ended, true, 'Game must terminate');
  const endChips = st.players.reduce((a, p) => a + p.stack, 0);
  assert.equal(endChips, initialChips, 'Total chips EXACTLY conserved at showdown');
  assert.ok(!st.players.some(p => p.stack < 0), 'No negative stacks allowed');
  assert.ok(!st.players.some(p => Object.is(p.stack, -0)), 'No -0 stacks');

  // Terminal lock check
  assert.throws(() => Core.applyAction(st, 0, 'fold'), /already ended/);

  // Undo/clone symmetry check
  if (undoSnapshots.length > 0) {
    const firstSnap = undoSnapshots[0];
    assert.equal(firstSnap.players.reduce((a, p) => a + p.stack + p.totalContrib, 0), initialChips);
  }
}

console.log('PASS test-properties: 10 puzzles unique/valid, 120 games card/chip conservation, zero-peek isolation & terminal lock OK');
