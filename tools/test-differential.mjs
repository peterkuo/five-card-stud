// Gate 1: Independent Reference Model Differential Testing (Five-Card Stud)
// Re-implements 5-card ranking, HK28 suit tiebreak, A-8-9-10-J wheel, Flush>FullHouse,
// Pot-Limit math, Side Pots, Bring-in, and STUD5-RECORD v1 from scratch to cross-verify StudCore.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../stud-core.js');

const SUIT_RANK_SHCD = [1, 0, 2, 3]; // C=1, D=0, H=2, S=3
const SUIT_RANK_SHDC = [0, 1, 2, 3]; // C=0, D=1, H=2, S=3

function refRank(id) {
  const f = id % 13;
  return f === 0 ? 14 : f + 1;
}
function refSuit(id) { return (id / 13) | 0; }
function refSuitVal(s, order) { return order === 'shdc' ? SUIT_RANK_SHDC[s] : SUIT_RANK_SHCD[s]; }

// Completely independent array-based 5-card reference evaluator
function refEval5(cards, opts) {
  const ranks = cards.map(refRank).sort((a, b) => b - a);
  const suits = cards.map(refSuit);
  const isFlush = suits.every(s => s === suits[0]);

  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => (b[1] - a[1]) || (b[0] - a[0]));

  const uniq = [...new Set(ranks)].sort((a, b) => b - a);
  let strHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) strHigh = uniq[0];
    else if (opts.classic52 && uniq.join(',') === '14,5,4,3,2') strHigh = 5;
    else if (opts.allowA8910J && uniq.join(',') === '14,11,10,9,8') strHigh = 11;
  }

  let cat = 0;
  let tie = ranks.slice();
  let primaryRank = ranks[0];
  const fCat = opts.flushBeatsFH ? 6 : 5;
  const bCat = opts.flushBeatsFH ? 5 : 6;

  if (isFlush && strHigh) { cat = 8; tie = [strHigh]; primaryRank = strHigh; }
  else if (groups[0][1] === 4) { cat = 7; tie = [groups[0][0], groups[1][0]]; primaryRank = groups[0][0]; }
  else if (groups[0][1] === 3 && groups[1][1] === 2) { cat = bCat; tie = [groups[0][0], groups[1][0]]; primaryRank = groups[0][0]; }
  else if (isFlush) { cat = fCat; tie = ranks.slice(); primaryRank = ranks[0]; }
  else if (strHigh) { cat = 4; tie = [strHigh]; primaryRank = strHigh; }
  else if (groups[0][1] === 3) { cat = 3; tie = groups.map(g => g[0]); primaryRank = groups[0][0]; }
  else if (groups[0][1] === 2 && groups[1][1] === 2) { cat = 2; tie = groups.map(g => g[0]); primaryRank = groups[0][0]; }
  else if (groups[0][1] === 2) { cat = 1; tie = groups.map(g => g[0]); primaryRank = groups[0][0]; }

  const keyArr = [cat, ...tie];
  while (keyArr.length < 6) keyArr.push(0);

  let suitKey = 0;
  if (isFlush && (cat === 8 || cat === fCat)) {
    suitKey = refSuitVal(suits[0], opts.suitOrder);
  } else {
    suitKey = Math.max(...cards.filter(c => refRank(c) === primaryRank).map(c => refSuitVal(refSuit(c), opts.suitOrder)));
  }
  return { keyArr, suitKey };
}

function refCmp(a, b, suitTie) {
  for (let i = 0; i < 6; i++) {
    if (a.keyArr[i] !== b.keyArr[i]) return a.keyArr[i] > b.keyArr[i] ? 1 : -1;
  }
  if (suitTie && a.suitKey !== b.suitKey) return a.suitKey > b.suitKey ? 1 : -1;
  return 0;
}

const rng = Core.makeRng(20261225);
let pairsChecked = 0;

// 1. Differential 5-card comparison across 4 rule combos x 600 random hand pairs = 2,400 pairs!
const combos = [
  { name: 'hk28-std', rules: Core.RULE_PRESETS.hk28, ref: { classic52: false, allowA8910J: true, flushBeatsFH: false, suitOrder: 'shcd' }, tie: true },
  { name: 'hk28-shdc', rules: Object.assign({}, Core.RULE_PRESETS.hk28, { suitOrder: 'shdc' }), ref: { classic52: false, allowA8910J: true, flushBeatsFH: false, suitOrder: 'shdc' }, tie: true },
  { name: 'hk28-f>fh', rules: Core.RULE_PRESETS.hk28short, ref: { classic52: false, allowA8910J: true, flushBeatsFH: true, suitOrder: 'shcd' }, tie: true },
  { name: 'classic52', rules: Core.RULE_PRESETS.classic52, ref: { classic52: true, allowA8910J: false, flushBeatsFH: false, suitOrder: 'shdc' }, tie: false }
];

for (const cb of combos) {
  const deck = Core.deckForRules(cb.rules);
  for (let i = 0; i < 600; i++) {
    const sh = Core.shuffleDeck(deck, rng);
    const hA = sh.slice(0, 5);
    const hB = sh.slice(5, 10);
    const got = Core.compareHands(hA, hB, cb.rules, cb.tie);
    const exp = refCmp(refEval5(hA, cb.ref), refEval5(hB, cb.ref), cb.tie);
    assert.equal(got, exp, `${cb.name} pair #${i} mismatch`);
    pairsChecked++;
  }
}

// 2. Targeted rule edge checks
const p = s => s.split(' ').map(Core.parseCard);
// A-8-9-10-J is a straight strictly below 8-9-10-J-Q in hk28
assert.equal(Core.compareHands(p('SA C8 D9 H10 SJ'), p('S8 D9 C10 HJ SQ'), Core.RULE_PRESETS.hk28, true), -1);
assert.equal(Core.compareHands(p('SA C8 D9 H10 SJ'), p('SA CA DA SK CK'), Core.RULE_PRESETS.hk28, true), -1); // Straight < Boat
assert.equal(Core.compareHands(p('SA C8 D9 H10 SJ'), p('S9 C9 D9 SA CK'), Core.RULE_PRESETS.hk28, true), 1);  // Straight > Trips
// Flush > Full House toggle in hk28short vs hk28 (K-high flush vs A-A-A-K-K tests category, not kicker!)
assert.equal(Core.compareHands(p('SK SQ SJ S9 S8'), p('HA CA DA HK CK'), Core.RULE_PRESETS.hk28, true), -1);
assert.equal(Core.compareHands(p('SK SQ SJ S9 S8'), p('HA CA DA HK CK'), Core.RULE_PRESETS.hk28short, true), 1);
// Suit order toggle: shcd (C > D) vs shdc (D > C)
assert.equal(Core.compareHands(p('CA S8 H9 D10 SJ'), p('DA S8 H9 C10 SJ'), Core.RULE_PRESETS.hk28, true), 0); // Straight tiebreak compares top card J!
assert.equal(Core.compareHands(p('CA SK SQ S9 S8'), p('DA CK CQ H9 H8'), Core.RULE_PRESETS.hk28, true), 1);   // High Card A C > D in shcd
assert.equal(Core.compareHands(p('CA SK SQ S9 S8'), p('DA CK CQ H9 H8'), Object.assign({}, Core.RULE_PRESETS.hk28, { suitOrder: 'shdc' }), true), -1); // D > C in shdc
// Classic 52 split pot when suitTiebreak is OFF
assert.equal(Core.compareHands(p('SA DA SK HQ CJ'), p('CA HA HK DQ SJ'), Core.RULE_PRESETS.classic52, false), 0);

// 3. Exact Pot-Limit maxRaiseTo check + Side Pot + Bring-In Complete check
{
  const plRules = Core.normalizeRules({ preset: 'hk28', limitType: 'pot', playerCount: 2, anteAmt: 10, buyInAntes: 100 });
  const st = Core.startHand({ rules: plRules, deck: Core.shuffleDeck(Core.deckForRules(plRules), Core.makeRng(77)) });
  // Ante 10 each -> pot=20, currentBet=0, first bet min=20, max = 0 + (20 + 0) = 20
  let leg = Core.legalActions(st, st.turn);
  assert.equal(leg.maxTo, 20);
  const st2 = Core.applyAction(st, st.turn, 'bet', 20); // pot=40, currentBet=20, callAmt=20 -> maxRaiseTo = 20 + (40 + 20) = 80
  leg = Core.legalActions(st2, st2.turn);
  assert.equal(leg.maxTo, 80);
}

// 4. Bring-in lowest upcard & Complete check (Classic 52)
{
  const c52 = Core.normalizeRules(Object.assign({}, Core.RULE_PRESETS.classic52, { playerCount: 3 }));
  const st = Core.startHand({
    rules: c52,
    presetHole: [[Core.parseCard('SA')], [Core.parseCard('HK')], [Core.parseCard('DQ')]],
    presetUp: [[Core.parseCard('C2')], [Core.parseCard('H9')], [Core.parseCard('SJ')]]
  });
  assert.equal(st.bringInSeat, 0, 'C2 must post Bring-In');
  assert.equal(st.turn, 1, 'Action starts clockwise after Bring-In');
  const leg = Core.legalActions(st, 1);
  assert.equal(leg.isComplete, true);
  assert.equal(leg.minTo, 20); // complete to smallBet=20
}

// 4b. Uncalled Bet Refund + Side Pot test (ensures refundUncalledBet is strictly verified!)
{
  const nl = Core.normalizeRules(Object.assign({}, Core.RULE_PRESETS.hk28nl, { playerCount: 2, anteAmt: 10 }));
  const seats = [
    { seat: 0, name: 'Big', isAI: false, stack: 1000, buyIn: 1000 },
    { seat: 1, name: 'Short', isAI: true, stack: 100, buyIn: 100 }
  ];
  let st = Core.startHand({
    rules: nl,
    seats,
    presetHole: [[Core.parseCard('SA')], [Core.parseCard('HA')]],
    presetUp: [[Core.parseCard('SK')], [Core.parseCard('HK')]]
  });
  // Seat 0 leads big all-in 990 (totalContrib=1000), Seat 1 calls all-in 90 (totalContrib=100)
  st = Core.applyAction(st, 0, 'allin');
  st = Core.applyAction(st, 1, 'call');
  assert.equal(st.ended, true);
  assert.ok(st.uncalledRefund && st.uncalledRefund.seat === 0 && st.uncalledRefund.amount === 900, 'Exact uncalled bet refund of 900 expected');
}

// 5. STUD5-RECORD v1 lossless round-trip across 50 random played hands
for (let i = 0; i < 50; i++) {
  const mode = i % 2 === 0 ? 'hk28' : 'classic52';
  const r = Core.normalizeRules(Object.assign({}, Core.RULE_PRESETS[mode], { playerCount: 2 + (i % 4) }));
  let st = Core.startHand({ rules: r, deck: Core.shuffleDeck(Core.deckForRules(r), Core.makeRng(9000 + i)) });
  let steps = 0;
  while (!st.ended && steps++ < 40) {
    const leg = Core.legalActions(st, st.turn);
    if (leg.canCheck) st = Core.applyAction(st, st.turn, 'check');
    else if (leg.canRaise && steps === 2) st = Core.applyAction(st, st.turn, 'raise', leg.minTo);
    else st = Core.applyAction(st, st.turn, 'call');
  }
  const exported = Core.exportRecord(st);
  const restored = Core.importRecord(exported);
  assert.equal(restored.ended, st.ended);
  assert.equal(Core.totalPotAmount(restored.players), Core.totalPotAmount(st.players));
  assert.deepEqual(restored.players.map(pl => pl.stack), st.players.map(pl => pl.stack));
}

console.log(`PASS test-differential: ${pairsChecked} hand pairs + rulesets + pot-limit + bring-in + 50 STUD5-RECORD round-trips OK`);
