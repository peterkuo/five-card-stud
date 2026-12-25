// Gate 5: Mental Poker 257-bit SRA (deckSize: 28 & 52) + P2P Adversarial Security Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MP = require('../mental-poker.js');
const P2P = require('../p2p-net.js');
const Core = require('../stud-core.js');

// 1. Test BOTH deckSize=28 (HK/TW Stud) and deckSize=52 (Classic Stud)
for (const deckSize of [28, 52]) {
  const playerIds = deckSize === 28 ? ['seat0', 'seat1', 'seat2', 'seat3', 'seat4'] : ['seat0', 'seat1', 'seat2', 'seat3'];
  const proto = MP.runFullProtocol(playerIds, { deckSize, handSize: 1 });
  const hands = proto.dealHands();
  const seen = new Set();

  // Mode A: 1 private hole card per seat
  for (const pid of playerIds) {
    assert.equal(hands[pid].length, 1);
    const id = hands[pid][0];
    assert.ok(id >= 0 && id < deckSize);
    assert.ok(!seen.has(id));
    seen.add(id);
  }

  // Mode B: progressive public upcard flips (remaining deckSize - playerIds.length cards)
  let flips = 0;
  while (true) {
    const next = proto.flipNextPublicCard();
    if (!next) break;
    flips++;
    assert.ok(!seen.has(next.card), 'Duplicate flipped card');
    seen.add(next.card);
    if (deckSize === 28) {
      const mapped = Core.mapProtocolCard(next.card, Core.RULE_PRESETS.hk28);
      assert.ok(Core.isCardInDeck(mapped, Core.RULE_PRESETS.hk28));
    }
  }
  assert.equal(flips, deckSize - playerIds.length);
  assert.equal(seen.size, deckSize);

  const proof = proto.buildProofBundle();
  const ver = MP.verifyProofBundle(proof);
  assert.equal(ver.ok, true, `Valid proof must verify for deckSize=${deckSize}`);
  assert.equal(ver.deckOrder.length, deckSize);

  // Adversarial Attack 1: Wrong prime modulus
  const badPrime = Object.assign({}, proof, { primeHex: 'deadbeef' });
  assert.equal(MP.verifyProofBundle(badPrime).ok, false);

  // Adversarial Attack 2: Shuffle swap/tamper (duplicate card in shuffleTranscript)
  const badShuffle = JSON.parse(JSON.stringify(proof));
  badShuffle.shuffleTranscript[1][0] = badShuffle.shuffleTranscript[1][1];
  assert.equal(MP.verifyProofBundle(badShuffle).ok, false);

  // Adversarial Attack 3: Forged per-card decryption key
  const badKey = JSON.parse(JSON.stringify(proof));
  badKey.participants[0].cardKeys[0].d = '12345';
  assert.equal(MP.verifyProofBundle(badKey).ok, false);

  // Adversarial Attack 4: Tampered relock transcript
  const badRelock = JSON.parse(JSON.stringify(proof));
  const tmp = badRelock.relockTranscript[1][0];
  badRelock.relockTranscript[1][0] = badRelock.relockTranscript[1][1];
  badRelock.relockTranscript[1][1] = tmp;
  assert.equal(MP.verifyProofBundle(badRelock).ok, false);

  // Key handover when voluntarily leaving to AI
  const unrev = [proto.plan.publicStock[0], proto.plan.publicStock[1]];
  const bundle = MP.exportRemainingKeys(proto.participants[1], unrev);
  assert.equal(Object.keys(bundle.keys).length, 2);
}

// 2. Spectator redaction & Array.isArray safety checks
assert.equal(MP.sanitizeForSpectator({ type: 'mp_card_key', scope: 'private', d: 'abc' }), null);
assert.ok(MP.sanitizeForSpectator({ type: 'mp_card_key', scope: 'public', d: 'abc' }));
assert.equal(P2P.filterSpectatorMessage({ type: 'fcs_private_hole', hole: [51] }), null);
assert.equal(P2P.filterSpectatorMessage({ type: 'mp_key_handover', keys: {} }), null);

const leakedState = {
  type: 'state_sync',
  state: {
    deck: [1, 2, 3],
    undealt: [4, 5],
    revealedSeats: [1],
    deadCards: [10],
    players: [
      { seat: 0, hole: [51], up: [39], revealed: false },
      { seat: 1, hole: [25], up: [20], revealed: true }
    ]
  }
};
const clean = P2P.filterSpectatorMessage(leakedState);
assert.equal(clean.state.deck, undefined);
assert.equal(clean.state.undealt, undefined);
assert.deepEqual(clean.state.players[0].hole, [], 'Hidden hole MUST be redacted for spectator');
assert.equal(clean.state.players[0].holeCount, 1);
assert.deepEqual(clean.state.players[0].up, [39], 'Upcards remain visible to spectator');
assert.deepEqual(clean.state.players[1].hole, [25], 'Showdown revealed seat remains visible');

// Malformed non-array resilience
const malformed = P2P.filterSpectatorMessage({
  type: 'fcs_state',
  state: {
    revealedSeats: null,
    deadCards: 'bad',
    players: [{ seat: 0, hole: null, up: 'bad', revealed: false }]
  }
});
assert.deepEqual(malformed.state.deadCards, []);
assert.deepEqual(malformed.state.players[0].hole, []);
assert.deepEqual(malformed.state.players[0].up, []);

// Channel prefix check
assert.equal(P2P.PEER_PREFIX, 'taione-fcs-');
assert.equal(P2P.MAX_SPECTATORS, 8);
assert.equal(P2P.RECONNECT_WINDOW_MS, 90000);

console.log('PASS test-crypto-p2p: SRA 28/52 Mode A+B, 4 adversarial attacks rejected, key handover, spectator redaction & Array.isArray guards OK');
