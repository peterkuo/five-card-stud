/*
 * Five-Card Stud Poker Core Engine — pure deterministic JS, zero external dependencies.
 * Card IDs strictly match poker-cards.js: suit = (id / 13) | 0 (0=C,1=D,2=H,3=S), face = id % 13 (0=A..12=K).
 *
 * Supports TWO classic Five-Card Stud rulesets (1-click toggle):
 *   1. Hong Kong / Taiwan 28-Card Stud (hk28, default):
 *      - Ranks 8, 9, 10, J, Q, K, A x 4 suits = 28 cards (2..5 seats, default 4)
 *      - Configurable suit order (S>H>C>D or S>H>D>C) & suit tiebreak for showdown + action order
 *      - Optional A-8-9-10-J smallest straight (ranks below 8-9-10-J-Q)
 *      - Optional Flush > Full House (short-deck style)
 *   2. Classic 52-Card Five-Card Stud (classic52):
 *      - Full 52 cards 2..A (2..5 seats)
 *      - A-2-3-4-5 wheel straight, split pots on exact rank ties (suitTiebreak off by default)
 *      - Optional forced Bring-in by lowest upcard on 2nd street with Complete/Raise option
 *
 * Full WSOP-faithful mechanics:
 *   - 4 betting streets: 2nd / 3rd / 4th / 5th -> Showdown
 *   - Pot-Limit (exact maxRaiseTo = currentBet + pot + callAmt), No-Limit, Fixed-Limit
 *   - WSOP incomplete all-in raise (raiseId), multi-layer Side Pots, Uncalled Bet refund
 *   - Strict dead-card tracking (folded players' exposed upcards remain visible & recorded)
 *   - Strict visibleState zero-peek isolation, STUD5-RECORD v1 export/paste-import, 10 puzzles
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const SUIT_CODES = ['C', 'D', 'H', 'S'];
  const SUIT_SYMS = ['♣', '♦', '♥', '♠'];
  const FACE_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const STREETS = ['2nd', '3rd', '4th', '5th', 'showdown'];

  // 28-card HK/TW Stud ranks: 8, 9, 10, J, Q, K, A (faces 7..12, 0) across 4 suits
  const HK28_FACES = [7, 8, 9, 10, 11, 12, 0];
  const HK28_DECK = [];
  for (let s = 0; s < 4; s++) {
    for (let i = 0; i < HK28_FACES.length; i++) {
      HK28_DECK.push(s * 13 + HK28_FACES[i]);
    }
  }
  const HK28_SET = new Set(HK28_DECK);

  const FULL52_DECK = new Array(52);
  for (let i = 0; i < 52; i++) FULL52_DECK[i] = i;

  const HAND_CAT_KEYS = [
    'handHighCard', 'handPair', 'handTwoPair', 'handTrips', 'handStraight',
    'handFlush', 'handFullHouse', 'handQuads', 'handStraightFlush', 'handRoyalFlush'
  ];

  const cleanZero = n => (n === 0 ? 0 : n);
  const suitOf = id => (id / 13) | 0;
  const faceOf = id => id % 13;
  const rankOf = id => {
    const f = id % 13;
    return f === 0 ? 14 : f + 1;
  };
  const rankLabel = r => (r === 14 ? 'A' : r === 13 ? 'K' : r === 12 ? 'Q' : r === 11 ? 'J' : String(r));
  const cardCode = id => (id >= 0 && id < 52 ? SUIT_CODES[(id / 13) | 0] + FACE_LABELS[id % 13] : '??');
  const cardLabel = id => (id >= 0 && id < 52 ? SUIT_SYMS[(id / 13) | 0] + FACE_LABELS[id % 13] : '??');

  function suitOrderValue(suit, suitOrder) {
    // Higher number = stronger suit (3 = strongest, 0 = weakest)
    if (suitOrder === 'shdc') {
      // S(3)=3, H(2)=2, D(1)=1, C(0)=0
      return suit;
    }
    // Default 'shcd': S(3)=3, H(2)=2, C(0)=1, D(1)=0
    if (suit === 3) return 3;
    if (suit === 2) return 2;
    if (suit === 0) return 1;
    return 0;
  }

  function parseCard(str) {
    if (typeof str !== 'string') return -1;
    let s = str.trim().toUpperCase().replace('♣', 'C').replace('♦', 'D').replace('♥', 'H').replace('♠', 'S');
    if (s.length < 2) return -1;
    if (s.length === 2) {
      if (s[1] === 'T' && SUIT_CODES.indexOf(s[0]) !== -1) s = s[0] + '10';
      else if (s[0] === 'T' && SUIT_CODES.indexOf(s[1]) !== -1) s = '10' + s[1];
    }
    let sc = SUIT_CODES.indexOf(s[0]);
    if (sc !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(1));
      if (f !== -1) return sc * 13 + f;
    }
    sc = SUIT_CODES.indexOf(s[s.length - 1]);
    if (sc !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(0, -1));
      if (f !== -1) return sc * 13 + f;
    }
    return -1;
  }

  function deckForRules(rules) {
    const r = rules && rules.deckMode === 'classic52';
    return r ? FULL52_DECK.slice() : HK28_DECK.slice();
  }

  function isCardInDeck(id, rules) {
    if (!Number.isInteger(id) || id < 0 || id > 51) return false;
    return rules && rules.deckMode === 'classic52' ? true : HK28_SET.has(id);
  }

  function mapProtocolCard(idx, rules) {
    if (rules && rules.deckMode === 'classic52') return idx;
    return HK28_DECK[idx];
  }

  const RULE_PRESETS = {
    hk28: {
      preset: 'hk28',
      deckMode: 'hk28', // hk28 | classic52
      limitType: 'pot', // pot | no | fixed
      playerCount: 4,   // 2..5
      anteAmt: 10,
      buyInAntes: 100,  // 50 | 100 | 200
      suitOrder: 'shcd', // shcd (S>H>C>D) | shdc (S>H>D>C)
      suitTiebreak: true,
      a8910jStraight: true,
      flushBeatsFullHouse: false,
      bringInEnabled: false,
      limitCap: 4
    },
    hk28nl: {
      preset: 'hk28nl',
      deckMode: 'hk28',
      limitType: 'no',
      playerCount: 4,
      anteAmt: 10,
      buyInAntes: 100,
      suitOrder: 'shcd',
      suitTiebreak: true,
      a8910jStraight: true,
      flushBeatsFullHouse: false,
      bringInEnabled: false,
      limitCap: 4
    },
    hk28short: {
      preset: 'hk28short',
      deckMode: 'hk28',
      limitType: 'pot',
      playerCount: 4,
      anteAmt: 10,
      buyInAntes: 100,
      suitOrder: 'shcd',
      suitTiebreak: true,
      a8910jStraight: true,
      flushBeatsFullHouse: true,
      bringInEnabled: false,
      limitCap: 4
    },
    classic52: {
      preset: 'classic52',
      deckMode: 'classic52',
      limitType: 'fixed',
      playerCount: 4,
      anteAmt: 10,
      buyInAntes: 100,
      suitOrder: 'shdc',
      suitTiebreak: false,
      a8910jStraight: false,
      flushBeatsFullHouse: false,
      bringInEnabled: true,
      limitCap: 4
    }
  };

  function normalizeRules(input) {
    const base = input && RULE_PRESETS[input.preset] ? RULE_PRESETS[input.preset] : RULE_PRESETS.hk28;
    const r = Object.assign({}, base, input || {});
    r.deckMode = r.deckMode === 'classic52' ? 'classic52' : 'hk28';
    if (!['pot', 'no', 'fixed'].includes(r.limitType)) r.limitType = 'pot';
    r.playerCount = Math.max(2, Math.min(5, Math.round(Number(r.playerCount) || 4)));
    r.anteAmt = Math.max(1, Math.round(Number(r.anteAmt) || 10));
    r.buyInAntes = [50, 100, 200].includes(Number(r.buyInAntes)) ? Number(r.buyInAntes) : 100;
    r.suitOrder = r.suitOrder === 'shdc' ? 'shdc' : 'shcd';
    r.suitTiebreak = Boolean(r.suitTiebreak);
    r.a8910jStraight = r.deckMode === 'hk28' ? Boolean(r.a8910jStraight) : false;
    r.flushBeatsFullHouse = Boolean(r.flushBeatsFullHouse);
    r.bringInEnabled = Boolean(r.bringInEnabled);
    r.limitCap = Math.max(2, Math.min(6, Math.round(Number(r.limitCap) || 4)));
    if (!RULE_PRESETS[r.preset]) {
      r.preset = r.deckMode === 'classic52' ? 'classic52'
        : r.flushBeatsFullHouse ? 'hk28short'
        : r.limitType === 'no' ? 'hk28nl' : 'hk28';
    }
    return r;
  }

  function ruleShortTag(rules) {
    const r = normalizeRules(rules);
    const dk = r.deckMode === 'classic52' ? '52' : '28';
    const lim = r.limitType === 'pot' ? 'PL' : r.limitType === 'no' ? 'NL' : 'FL';
    const extra = (r.deckMode === 'hk28' && r.flushBeatsFullHouse) ? '·F>FH' : '';
    return lim + ' Stud' + dk + extra;
  }

  function encodeRulesParam(rules) {
    const r = normalizeRules(rules);
    return [
      r.deckMode, r.limitType, r.playerCount, r.anteAmt, r.buyInAntes,
      r.suitOrder, r.suitTiebreak ? 1 : 0, r.a8910jStraight ? 1 : 0,
      r.flushBeatsFullHouse ? 1 : 0, r.bringInEnabled ? 1 : 0
    ].join('.');
  }

  function decodeRulesParam(str) {
    if (!str || typeof str !== 'string') return normalizeRules();
    const parts = str.split('.');
    if (parts.length < 7) return normalizeRules();
    const deckMode = parts[0] === 'classic52' ? 'classic52' : 'hk28';
    const limitType = ['pot', 'no', 'fixed'].includes(parts[1]) ? parts[1] : 'pot';
    return normalizeRules({
      deckMode,
      limitType,
      playerCount: Number(parts[2]) || 4,
      anteAmt: Number(parts[3]) || 10,
      buyInAntes: Number(parts[4]) || 100,
      suitOrder: parts[5] === 'shdc' ? 'shdc' : 'shcd',
      suitTiebreak: parts[6] === '1',
      a8910jStraight: parts[7] === '1',
      flushBeatsFullHouse: parts[8] === '1',
      bringInEnabled: parts[9] === '1'
    });
  }

  function smallBetOf(rules) { return rules.anteAmt * 2; }
  function bigBetOf(rules) { return rules.anteAmt * 4; }
  function bringInAmtOf(rules) { return Math.max(1, rules.anteAmt); }
  function streetUnitBet(rules, street) {
    return (street === '4th' || street === '5th') ? bigBetOf(rules) : smallBetOf(rules);
  }

  // ---- Deterministic PRNG (Mulberry32) ----
  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleDeck(deck, rngFn) {
    const out = deck.slice();
    const r = rngFn || (() => {
      if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
        const b = new Uint32Array(1);
        globalThis.crypto.getRandomValues(b);
        return b[0] / 4294967296;
      }
      return Math.random();
    });
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  // ---- Fast Zero-Allocation 5-Card Evaluator (supports hk28 A-8-9-10-J + flush>boat + suit tiebreak) ----
  // Bit flags in optsFlag:
  //   bit 0 (1): allowA8910J (hk28 smallest straight)
  //   bit 1 (2): isClassic52 (allows A-2-3-4-5 wheel straight)
  //   bit 2 (4): flushBeatsFullHouse
  //   bit 3 (8): suitOrder === 'shdc' (else 'shcd')
  function rulesFlags(rules) {
    let f = 0;
    if (rules) {
      if (rules.deckMode === 'classic52') f |= 2;
      else if (rules.a8910jStraight) f |= 1;
      if (rules.flushBeatsFullHouse) f |= 4;
      if (rules.suitOrder === 'shdc') f |= 8;
    } else {
      f |= 1; // default hk28 a8910j on
    }
    return f;
  }

  function findStraightHighMask(mask, allowA8910J, isClassic52) {
    for (let h = 14; h >= 6; h--) {
      const need = 0x1f << (h - 4);
      if ((mask & need) === need) return h;
    }
    // Classic 52-card A-2-3-4-5 wheel (bits 14,5,4,3,2 = 0x403c)
    if (isClassic52 && (mask & 0x403c) === 0x403c) return 5;
    // HK/TW 28-card A-8-9-10-J lowest straight (bits 14,11,10,9,8 = 0x4f00)
    if (allowA8910J && (mask & 0x4f00) === 0x4f00) return 11;
    return 0;
  }

  function suitValFromFlags(suit, flags) {
    if (flags & 8) return suit; // shdc: S=3,H=2,D=1,C=0
    return suit === 3 ? 3 : suit === 2 ? 2 : suit === 0 ? 1 : 0; // shcd: S=3,H=2,C=1,D=0
  }

  function maxSuitOfRank(r0, s0, r1, s1, r2, s2, r3, s3, r4, s4, targetRank, flags) {
    let best = -1;
    if (r0 === targetRank) { const v = suitValFromFlags(s0, flags); if (v > best) best = v; }
    if (r1 === targetRank) { const v = suitValFromFlags(s1, flags); if (v > best) best = v; }
    if (r2 === targetRank) { const v = suitValFromFlags(s2, flags); if (v > best) best = v; }
    if (r3 === targetRank) { const v = suitValFromFlags(s3, flags); if (v > best) best = v; }
    if (r4 === targetRank) { const v = suitValFromFlags(s4, flags); if (v > best) best = v; }
    return best;
  }

  // Returns exact comparable integer rankScore (0..8<<20|...) — zero heap allocation!
  function eval5RankScore(c0, c1, c2, c3, c4, flags) {
    const s0 = (c0 / 13) | 0, s1 = (c1 / 13) | 0, s2 = (c2 / 13) | 0, s3 = (c3 / 13) | 0, s4 = (c4 / 13) | 0;
    const isFlush = s0 === s1 && s1 === s2 && s2 === s3 && s3 === s4;

    const f0 = c0 % 13, f1 = c1 % 13, f2 = c2 % 13, f3 = c3 % 13, f4 = c4 % 13;
    const r0 = f0 === 0 ? 14 : f0 + 1;
    const r1 = f1 === 0 ? 14 : f1 + 1;
    const r2 = f2 === 0 ? 14 : f2 + 1;
    const r3 = f3 === 0 ? 14 : f3 + 1;
    const r4 = f4 === 0 ? 14 : f4 + 1;

    const mask = (1 << r0) | (1 << r1) | (1 << r2) | (1 << r3) | (1 << r4);
    const strHigh = findStraightHighMask(mask, (flags & 1) !== 0, (flags & 2) !== 0);
    if (isFlush && strHigh) return (8 << 20) | (strHigh << 16);

    // Sort 5 ranks descending in place
    let a = r0, b = r1, c = r2, d = r3, e = r4, t;
    if (a < b) { t = a; a = b; b = t; }
    if (c < d) { t = c; c = d; d = t; }
    if (a < c) { t = a; a = c; c = t; }
    if (b < d) { t = b; b = d; d = t; }
    if (b < c) { t = b; b = c; c = t; }
    if (d < e) { t = d; d = e; e = t; }
    if (c < d) { t = c; c = d; d = t; }
    if (b < c) { t = b; b = c; c = t; }
    if (a < b) { t = a; a = b; b = t; }

    const flushCat = (flags & 4) ? 6 : 5;
    const boatCat = (flags & 4) ? 5 : 6;

    if (isFlush) return (flushCat << 20) | (a << 16) | (b << 12) | (c << 8) | (d << 4) | e;
    if (strHigh) return (4 << 20) | (strHigh << 16);
    if (a === d) return (7 << 20) | (a << 16) | (e << 12);
    if (b === e) return (7 << 20) | (b << 16) | (a << 12);
    if (a === c && d === e) return (boatCat << 20) | (a << 16) | (d << 12);
    if (a === b && c === e) return (boatCat << 20) | (c << 16) | (a << 12);
    if (a === c) return (3 << 20) | (a << 16) | (d << 12) | (e << 8);
    if (b === d) return (3 << 20) | (b << 16) | (a << 12) | (e << 8);
    if (c === e) return (3 << 20) | (c << 16) | (a << 12) | (b << 8);
    if (a === b && c === d) return (2 << 20) | (a << 16) | (c << 12) | (e << 8);
    if (a === b && d === e) return (2 << 20) | (a << 16) | (d << 12) | (c << 8);
    if (b === c && d === e) return (2 << 20) | (b << 16) | (d << 12) | (a << 8);
    if (a === b) return (1 << 20) | (a << 16) | (c << 12) | (d << 8) | (e << 4);
    if (b === c) return (1 << 20) | (b << 16) | (a << 12) | (d << 8) | (e << 4);
    if (c === d) return (1 << 20) | (c << 16) | (a << 12) | (b << 8) | (e << 4);
    if (d === e) return (1 << 20) | (d << 16) | (a << 12) | (b << 8) | (c << 4);
    return (a << 16) | (b << 12) | (c << 8) | (d << 4) | e;
  }

  function eval5SuitKey(c0, c1, c2, c3, c4, rankScore, flags) {
    const s0 = (c0 / 13) | 0, s1 = (c1 / 13) | 0, s2 = (c2 / 13) | 0, s3 = (c3 / 13) | 0, s4 = (c4 / 13) | 0;
    const f0 = c0 % 13, f1 = c1 % 13, f2 = c2 % 13, f3 = c3 % 13, f4 = c4 % 13;
    const r0 = f0 === 0 ? 14 : f0 + 1;
    const r1 = f1 === 0 ? 14 : f1 + 1;
    const r2 = f2 === 0 ? 14 : f2 + 1;
    const r3 = f3 === 0 ? 14 : f3 + 1;
    const r4 = f4 === 0 ? 14 : f4 + 1;

    const rawCat = rankScore >>> 20;
    const primaryRank = (rankScore >>> 16) & 0xf;
    const isFlush = (s0 === s1 && s1 === s2 && s2 === s3 && s3 === s4);
    if (rawCat === 8) return suitValFromFlags(s0, flags); // straight flush
    if (isFlush && (rawCat === 5 || rawCat === 6)) return suitValFromFlags(s0, flags);
    // High card, Pair, Two Pair, Trips, Straight, Full House, Quads: primaryRank is the deciding rank
    return maxSuitOfRank(r0, s0, r1, s1, r2, s2, r3, s3, r4, s4, primaryRank, flags);
  }

  // Exact partial/full evaluator (works for 1..5 cards!)
  function evaluateCards(cards, rules) {
    if (!Array.isArray(cards) || cards.length === 0) return null;
    const flags = rulesFlags(rules);
    if (cards.length === 5) {
      const c0 = cards[0], c1 = cards[1], c2 = cards[2], c3 = cards[3], c4 = cards[4];
      const rankScore = eval5RankScore(c0, c1, c2, c3, c4, flags);
      const suitKey = eval5SuitKey(c0, c1, c2, c3, c4, rankScore, flags);
      const rawCat = rankScore >>> 20;
      const r0 = (rankScore >>> 16) & 0xf;
      const r1 = (rankScore >>> 12) & 0xf;
      const r2 = (rankScore >>> 8) & 0xf;
      const r3 = (rankScore >>> 4) & 0xf;
      const r4 = rankScore & 0xf;
      // Map rawCat back to logical display category when flushBeatsFullHouse swaps 5 & 6
      let displayCat = rawCat;
      if (flags & 4) {
        if (rawCat === 5) displayCat = 6; // Full House
        else if (rawCat === 6) displayCat = 5; // Flush
      }
      const isRoyal = rawCat === 8 && r0 === 14;
      const cat = isRoyal ? 9 : displayCat;
      return {
        rankScore,
        suitKey,
        rawCat,
        cat,
        catKey: HAND_CAT_KEYS[cat],
        isRoyal,
        isLowStraight: (rawCat === 4 || rawCat === 8) && (r0 === 5 || (r0 === 11 && (flags & 1) !== 0)),
        ranks: [r0, r1, r2, r3, r4],
        cards: cards.slice()
      };
    }

    // 1..4 cards (upcards or early streets: impossible to have 5-card straight/flush/full house)
    const groups = new Map(); // rank -> { count, maxSuitVal }
    for (let i = 0; i < cards.length; i++) {
      const r = rankOf(cards[i]);
      const sv = suitValFromFlags(suitOf(cards[i]), flags);
      const g = groups.get(r);
      if (g) { g.count++; if (sv > g.maxSuitVal) g.maxSuitVal = sv; }
      else groups.set(r, { rank: r, count: 1, maxSuitVal: sv });
    }
    const sorted = [...groups.values()].sort((a, b) => (b.count - a.count) || (b.rank - a.rank));
    const c0 = sorted[0], c1 = sorted[1], c2 = sorted[2], c3 = sorted[3];
    let rankScore = 0;
    let cat = 0;
    if (c0.count === 4) {
      cat = 7;
      rankScore = (7 << 20) | (c0.rank << 16);
    } else if (c0.count === 3) {
      cat = 3;
      rankScore = (3 << 20) | (c0.rank << 16) | ((c1 ? c1.rank : 0) << 12);
    } else if (c0.count === 2 && c1 && c1.count === 2) {
      cat = 2;
      rankScore = (2 << 20) | (c0.rank << 16) | (c1.rank << 12) | ((c2 ? c2.rank : 0) << 8);
    } else if (c0.count === 2) {
      cat = 1;
      rankScore = (1 << 20) | (c0.rank << 16) | ((c1 ? c1.rank : 0) << 12) | ((c2 ? c2.rank : 0) << 8) | ((c3 ? c3.rank : 0) << 4);
    } else {
      cat = 0;
      rankScore = ((c0 ? c0.rank : 0) << 16) | ((c1 ? c1.rank : 0) << 12) | ((c2 ? c2.rank : 0) << 8) | ((c3 ? c3.rank : 0) << 4);
    }
    return {
      rankScore,
      suitKey: c0.maxSuitVal,
      rawCat: cat,
      cat,
      catKey: HAND_CAT_KEYS[cat],
      isRoyal: false,
      isLowStraight: false,
      ranks: sorted.map(g => g.rank),
      cards: cards.slice()
    };
  }

  function compareEval(evA, evB, useSuitTiebreak) {
    if (!evA && !evB) return 0;
    if (!evA) return -1;
    if (!evB) return 1;
    if (evA.rankScore !== evB.rankScore) return evA.rankScore > evB.rankScore ? 1 : -1;
    if (useSuitTiebreak && evA.suitKey !== evB.suitKey) return evA.suitKey > evB.suitKey ? 1 : -1;
    return 0;
  }

  function compareHands(cardsA, cardsB, rules, useSuitTiebreak) {
    return compareEval(evaluateCards(cardsA, rules), evaluateCards(cardsB, rules), useSuitTiebreak);
  }

  // Always uses suit tiebreak so the acting order / crown leader is strictly unique
  function getUpcardLeader(players, rules) {
    let bestSeat = -1;
    let bestEval = null;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || p.folded || !Array.isArray(p.up) || p.up.length === 0) continue;
      const ev = evaluateCards(p.up, rules);
      if (bestSeat === -1 || compareEval(ev, bestEval, true) > 0) {
        bestSeat = i;
        bestEval = ev;
      }
    }
    return bestSeat;
  }

  // First-to-act for non-bring-in streets (highest upcard among active players who can still act)
  function firstToActHighest(players, rules) {
    let bestSeat = -1;
    let bestEval = null;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || p.folded || p.allIn || p.stack <= 0 || !Array.isArray(p.up) || p.up.length === 0) continue;
      const ev = evaluateCards(p.up, rules);
      if (bestSeat === -1 || compareEval(ev, bestEval, true) > 0) {
        bestSeat = i;
        bestEval = ev;
      }
    }
    return bestSeat;
  }

  // Lowest single upcard for Classic 52 Bring-In
  function lowestUpcardSeat(players, rules) {
    let lowSeat = -1;
    let lowEval = null;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || p.folded || p.allIn || p.stack <= 0 || !Array.isArray(p.up) || p.up.length === 0) continue;
      const ev = evaluateCards([p.up[0]], rules);
      if (lowSeat === -1 || compareEval(ev, lowEval, true) < 0) {
        lowSeat = i;
        lowEval = ev;
      }
    }
    return lowSeat;
  }

  function buildPots(players) {
    const levels = [...new Set(players.filter(p => p.totalContrib > 0).map(p => p.totalContrib))].sort((a, b) => a - b);
    const rawPots = [];
    let prev = 0;
    for (const lvl of levels) {
      const delta = lvl - prev;
      let contributors = 0;
      const eligible = [];
      for (let i = 0; i < players.length; i++) {
        if (players[i].totalContrib >= lvl) {
          contributors++;
          if (!players[i].folded) eligible.push(i);
        }
      }
      const amount = delta * contributors;
      if (amount > 0) rawPots.push({ amount, eligible, cap: lvl });
      prev = lvl;
    }
    const pots = [];
    for (const rp of rawPots) {
      const key = rp.eligible.join(',');
      const last = pots[pots.length - 1];
      if (last && last.eligibleKey === key) {
        last.amount += rp.amount;
        last.cap = rp.cap;
      } else {
        pots.push({ amount: rp.amount, eligible: rp.eligible.slice(), eligibleKey: key, cap: rp.cap });
      }
    }
    return pots.map((p, i) => ({
      name: i === 0 ? 'main' : 'side' + i,
      amount: p.amount,
      eligible: p.eligible
    }));
  }

  function refundUncalledBet(players) {
    const alive = players.map((p, i) => ({ i, p })).filter(x => !x.p.folded && x.p.totalContrib > 0);
    if (!alive.length) return null;
    alive.sort((a, b) => b.p.totalContrib - a.p.totalContrib);
    const top = alive[0];
    let secondContrib = 0;
    for (let i = 0; i < players.length; i++) {
      if (i === top.i) continue;
      if (players[i].totalContrib > secondContrib) secondContrib = players[i].totalContrib;
    }
    if (top.p.totalContrib > secondContrib) {
      const refund = top.p.totalContrib - secondContrib;
      top.p.stack += refund;
      top.p.totalContrib -= refund;
      top.p.streetBet = Math.max(0, top.p.streetBet - refund);
      return { seat: top.i, amount: refund };
    }
    return null;
  }

  function totalPotAmount(players) {
    let sum = 0;
    for (let i = 0; i < players.length; i++) sum += players[i].totalContrib;
    return sum;
  }

  function collectDeadCards(players) {
    const out = [];
    for (let i = 0; i < players.length; i++) {
      if (players[i].folded && Array.isArray(players[i].up)) {
        for (let k = 0; k < players[i].up.length; k++) out.push(players[i].up[k]);
      }
    }
    return out;
  }

  // Hand-written deep clone (avoids JSON.parse/stringify overhead & lint warnings)
  function cloneState(s) {
    return {
      rules: Object.assign({}, s.rules),
      handNumber: s.handNumber,
      anteAmt: s.anteAmt,
      smallBet: s.smallBet,
      bigBet: s.bigBet,
      bringInAmt: s.bringInAmt,
      bringInSeat: s.bringInSeat,
      completed: Boolean(s.completed),
      street: s.street,
      turn: s.turn,
      currentBet: s.currentBet,
      lastFullRaiseSize: s.lastFullRaiseSize,
      raiseId: s.raiseId,
      raisesThisStreet: s.raisesThisStreet,
      lastAggressor: s.lastAggressor,
      deck: Array.isArray(s.deck) ? s.deck.slice() : [],
      players: s.players.map(p => ({
        seat: p.seat,
        name: p.name,
        isAI: Boolean(p.isAI),
        aiLevel: p.aiLevel,
        stack: p.stack,
        buyIn: p.buyIn,
        startStack: p.startStack,
        hole: Array.isArray(p.hole) ? p.hole.slice() : [],
        up: Array.isArray(p.up) ? p.up.slice() : [],
        folded: Boolean(p.folded),
        allIn: Boolean(p.allIn),
        streetBet: p.streetBet,
        totalContrib: p.totalContrib,
        actedRaiseId: p.actedRaiseId,
        lastAction: p.lastAction,
        lastActionAmt: p.lastActionAmt,
        revealed: Boolean(p.revealed),
        handsWon: p.handsWon,
        handsPlayed: p.handsPlayed,
        vpipCount: p.vpipCount,
        pfrCount: p.pfrCount,
        vpipThisHand: Boolean(p.vpipThisHand),
        pfrThisHand: Boolean(p.pfrThisHand),
        rebuys: p.rebuys
      })),
      history: s.history.map(h => Object.assign({}, h)),
      pots: s.pots.map(p => ({ name: p.name, amount: p.amount, eligible: p.eligible.slice() })),
      deadCards: Array.isArray(s.deadCards) ? s.deadCards.slice() : [],
      winners: s.winners ? s.winners.map(w => Object.assign({}, w, {
        pots: Array.isArray(w.pots) ? w.pots.slice() : [],
        cards: Array.isArray(w.cards) ? w.cards.slice() : []
      })) : null,
      revealedSeats: Array.isArray(s.revealedSeats) ? s.revealedSeats.slice() : [],
      ended: Boolean(s.ended),
      uncalledRefund: s.uncalledRefund ? Object.assign({}, s.uncalledRefund) : null,
      puzzleId: s.puzzleId || null,
      cryptoProofOk: s.cryptoProofOk,
      seq: Number.isInteger(s.seq) ? s.seq : 0,
      controllerEpoch: Number.isInteger(s.controllerEpoch) ? s.controllerEpoch : 0,
      seenReqIds: Array.isArray(s.seenReqIds) ? s.seenReqIds.slice() : []
    };
  }

  function nextActiveSeat(players, fromSeat) {
    const n = players.length;
    for (let step = 1; step <= n; step++) {
      const idx = (fromSeat + step) % n;
      if (!players[idx].folded && !players[idx].allIn && players[idx].stack > 0) return idx;
    }
    return -1;
  }

  function createSessionSeats(rules, prevPlayers) {
    const r = normalizeRules(rules);
    const startChips = r.buyInAntes * r.anteAmt;
    const seats = [];
    for (let i = 0; i < r.playerCount; i++) {
      const prev = prevPlayers && prevPlayers[i];
      seats.push({
        seat: i,
        name: prev ? prev.name : (i === 0 ? 'You' : 'AI ' + i),
        isAI: prev ? Boolean(prev.isAI) : i !== 0,
        aiLevel: prev ? (prev.aiLevel || 4) : [4, 2, 3, 4, 5][i] || 4,
        stack: prev ? prev.stack : startChips,
        buyIn: prev ? prev.buyIn : startChips,
        handsWon: prev ? (prev.handsWon || 0) : 0,
        handsPlayed: prev ? (prev.handsPlayed || 0) : 0,
        vpipCount: prev ? (prev.vpipCount || 0) : 0,
        pfrCount: prev ? (prev.pfrCount || 0) : 0,
        rebuys: prev ? (prev.rebuys || 0) : 0
      });
    }
    return seats;
  }

  function settleShowdown(state) {
    const players = state.players;
    const alive = players.filter(p => !p.folded).map(p => p.seat);
    state.ended = true;
    state.street = 'showdown';
    state.turn = -1;

    const refund = refundUncalledBet(players);
    state.uncalledRefund = refund || null;
    if (refund) {
      state.history.push({ street: state.street, seat: refund.seat, action: 'refund', amount: refund.amount });
    }

    const pots = buildPots(players);
    state.pots = pots;

    if (alive.length === 1) {
      const winSeat = alive[0];
      const total = pots.reduce((a, b) => a + b.amount, 0);
      players[winSeat].stack += total;
      players[winSeat].handsWon += 1;
      state.winners = [{
        seat: winSeat,
        amount: total,
        pots: pots.map(p => p.name),
        catKey: null,
        isRoyal: false,
        isLowStraight: false,
        cards: [],
        byFold: true
      }];
      state.revealedSeats = [];
      state.deadCards = collectDeadCards(players);
      return state;
    }

    // Showdown: reveal every non-folded player's hole card
    state.revealedSeats = alive.slice();
    for (const s of alive) players[s].revealed = true;

    const evals = new Map();
    for (const s of alive) {
      const cards = players[s].hole.concat(players[s].up);
      evals.set(s, evaluateCards(cards, state.rules));
    }

    const winMap = new Map();
    const rawOddAnchor = getUpcardLeader(players, state.rules);
    const oddAnchor = rawOddAnchor >= 0 ? rawOddAnchor : 0;
    const n = players.length;

    for (const pot of pots) {
      const elig = pot.eligible.filter(s => !players[s].folded);
      if (!elig.length) continue;
      let bestList = [elig[0]];
      let bestEv = evals.get(elig[0]);
      for (let i = 1; i < elig.length; i++) {
        const s = elig[i];
        const ev = evals.get(s);
        const cmp = compareEval(ev, bestEv, state.rules.suitTiebreak);
        if (cmp > 0) { bestEv = ev; bestList = [s]; }
        else if (cmp === 0) bestList.push(s);
      }
      const share = Math.floor(pot.amount / bestList.length);
      let rem = pot.amount - share * bestList.length;
      // Odd chip clockwise from oddAnchor (highest upcard leader)
      const ordered = bestList.slice().sort((a, b) => ((a - oddAnchor + n) % n) - ((b - oddAnchor + n) % n));
      for (const s of ordered) {
        const add = share + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
        players[s].stack += add;
        const cur = winMap.get(s) || {
          seat: s, amount: 0, pots: [], catKey: bestEv.catKey,
          isRoyal: bestEv.isRoyal, isLowStraight: bestEv.isLowStraight,
          cards: bestEv.cards.slice(), byFold: false
        };
        cur.amount += add;
        cur.pots.push(pot.name);
        winMap.set(s, cur);
      }
    }

    const winners = [...winMap.values()].sort((a, b) => b.amount - a.amount);
    for (const w of winners) players[w.seat].handsWon += 1;
    state.winners = winners;
    state.deadCards = collectDeadCards(players);
    return state;
  }

  function dealNextStreet(state) {
    const idx = STREETS.indexOf(state.street);
    const nextStreet = STREETS[idx + 1];
    if (!nextStreet || nextStreet === 'showdown') {
      return settleShowdown(state);
    }

    state.street = nextStreet;
    state.currentBet = 0;
    state.raisesThisStreet = 0;
    state.raiseId = 0;
    state.lastFullRaiseSize = streetUnitBet(state.rules, nextStreet);
    state.lastAggressor = -1;
    state.completed = false;

    for (const p of state.players) {
      p.streetBet = 0;
      p.actedRaiseId = -1;
      if (!p.folded && !p.allIn) {
        p.lastAction = '';
        p.lastActionAmt = 0;
      }
    }

    // Deal 1 face-up card to each non-folded player clockwise from seat 0
    const dealt = [];
    for (const p of state.players) {
      if (!p.folded && p.up.length < 4 && state.deck.length > 0) {
        const c = state.deck.shift();
        p.up.push(c);
        dealt.push({ seat: p.seat, card: c });
      }
    }
    state.history.push({ street: nextStreet, seat: -1, action: 'deal', dealt });
    state.pots = buildPots(state.players);
    state.deadCards = collectDeadCards(state.players);

    const canAct = state.players.filter(p => !p.folded && !p.allIn && p.stack > 0);
    if (canAct.length <= 1) {
      // All-in runout: automatically deal remaining upcards straight to 5th -> showdown
      return dealNextStreet(state);
    }
    state.turn = firstToActHighest(state.players, state.rules);
    return state;
  }

  function startHand(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules);
    const handNumber = Math.max(1, Number(o.handNumber) || 1);
    const n = rules.playerCount;
    const anteAmt = rules.anteAmt;
    const smallBet = smallBetOf(rules);
    const bigBet = bigBetOf(rules);
    const bringInAmt = rules.bringInEnabled ? bringInAmtOf(rules) : 0;
    const startChips = rules.buyInAntes * anteAmt;

    const baseSeats = createSessionSeats(rules, o.seats);
    const players = baseSeats.map((bs, i) => {
      let stack = bs.stack;
      let buyIn = bs.buyIn;
      let rebuys = bs.rebuys;
      const autoRebuy = stack <= 0 && (!o.skipAutoRebuySeat0 || i !== 0 || bs.isAI);
      if (autoRebuy) {
        stack = startChips;
        buyIn += startChips;
        rebuys += 1;
      }
      return {
        seat: i,
        name: bs.name,
        isAI: bs.isAI,
        aiLevel: bs.aiLevel,
        stack,
        buyIn,
        startStack: stack,
        hole: [],
        up: [],
        folded: stack <= 0,
        allIn: false,
        streetBet: 0,
        totalContrib: 0,
        actedRaiseId: -1,
        lastAction: stack <= 0 ? 'out' : '',
        lastActionAmt: 0,
        revealed: false,
        handsWon: bs.handsWon,
        handsPlayed: bs.handsPlayed + (stack > 0 ? 1 : 0),
        vpipCount: bs.vpipCount,
        pfrCount: bs.pfrCount,
        vpipThisHand: false,
        pfrThisHand: false,
        rebuys
      };
    });

    let deck = o.deck ? o.deck.slice() : shuffleDeck(deckForRules(rules), o.rng);
    const used = new Set();

    if (o.presetHole && Array.isArray(o.presetHole)) {
      for (let i = 0; i < n; i++) {
        if (Array.isArray(o.presetHole[i]) && o.presetHole[i].length > 0) {
          players[i].hole = [o.presetHole[i][0]];
          used.add(o.presetHole[i][0]);
        }
      }
      if (o.presetUp && Array.isArray(o.presetUp)) {
        for (let i = 0; i < n; i++) {
          if (Array.isArray(o.presetUp[i])) {
            players[i].up = o.presetUp[i].slice(0, 4);
            for (const c of players[i].up) used.add(c);
          }
        }
      }
      deck = deck.filter(c => !used.has(c));
      for (let i = 0; i < n; i++) {
        if (!players[i].folded) {
          if (players[i].hole.length === 0 && deck.length > 0) players[i].hole.push(deck.shift());
          if (players[i].up.length === 0 && deck.length > 0) players[i].up.push(deck.shift());
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        if (!players[i].folded && deck.length > 0) players[i].hole.push(deck.shift());
      }
      for (let i = 0; i < n; i++) {
        if (!players[i].folded && deck.length > 0) players[i].up.push(deck.shift());
      }
    }

    const history = [];
    for (let i = 0; i < n; i++) {
      const p = players[i];
      if (p.folded) continue;
      const pay = Math.min(p.stack, anteAmt);
      p.stack -= pay;
      p.totalContrib += pay;
      if (p.stack === 0) p.allIn = true;
      history.push({ street: '2nd', seat: i, action: 'ante', amount: pay });
    }

    let bringInSeat = -1;
    let currentBet = 0;
    let lastFullRaiseSize = smallBet;
    let turn = -1;

    const canActPlayers = players.filter(p => !p.folded && !p.allIn && p.stack > 0);
    if (rules.bringInEnabled && canActPlayers.length >= 2) {
      bringInSeat = lowestUpcardSeat(players, rules);
      const bip = players[bringInSeat];
      const pay = Math.min(bip.stack, bringInAmt);
      bip.stack -= pay;
      bip.streetBet += pay;
      bip.totalContrib += pay;
      if (bip.stack === 0) bip.allIn = true;
      bip.lastAction = 'bringin';
      bip.lastActionAmt = pay;
      currentBet = pay;
      lastFullRaiseSize = smallBet;
      history.push({ street: '2nd', seat: bringInSeat, action: 'bringin', amount: pay });
      turn = nextActiveSeat(players, bringInSeat);
    } else {
      turn = firstToActHighest(players, rules);
    }

    const state = {
      rules,
      handNumber,
      anteAmt,
      smallBet,
      bigBet,
      bringInAmt,
      bringInSeat,
      completed: false,
      street: '2nd',
      turn,
      currentBet,
      lastFullRaiseSize,
      raiseId: 0,
      raisesThisStreet: 0,
      lastAggressor: -1,
      deck,
      players,
      history,
      pots: buildPots(players),
      deadCards: collectDeadCards(players),
      winners: null,
      revealedSeats: [],
      ended: false,
      uncalledRefund: null,
      puzzleId: o.puzzleId || null,
      cryptoProofOk: o.cryptoProofOk == null ? null : Boolean(o.cryptoProofOk),
      seq: Number.isInteger(o.seq) ? o.seq : 0,
      controllerEpoch: Number.isInteger(o.controllerEpoch) ? o.controllerEpoch : 0,
      seenReqIds: []
    };

    if (canActPlayers.length <= 1) {
      const alive = players.filter(p => !p.folded);
      if (alive.length <= 1) return settleShowdown(state);
      return dealNextStreet(state);
    }
    return state;
  }

  function legalActions(state, seat) {
    const empty = {
      canFold: false, canCheck: false, canCall: false, canBet: false, canRaise: false, canAllIn: false,
      callAmt: 0, minTo: 0, maxTo: 0, allInTo: 0, halfPotTo: 0, potRaiseTo: 0, thirdPotTo: 0,
      isPotLimit: false, isFixedLimit: false, isComplete: false
    };
    if (!state || state.ended || state.turn !== seat) return empty;
    const p = state.players[seat];
    if (!p || p.folded || p.allIn || p.stack <= 0) return empty;

    const rules = state.rules;
    const unit = streetUnitBet(rules, state.street);
    const pot = totalPotAmount(state.players);
    const callAmt = Math.max(0, Math.min(p.stack, state.currentBet - p.streetBet));
    const allInTo = p.streetBet + p.stack;
    const canCheck = callAmt === 0;
    const canFold = callAmt > 0;
    const canCall = callAmt > 0;
    const isBringInUncompleted = state.street === '2nd' && rules.bringInEnabled && state.bringInSeat >= 0 && !state.completed && state.currentBet <= state.bringInAmt;
    const isPotLimit = rules.limitType === 'pot';
    const isFixedLimit = rules.limitType === 'fixed';

    // WSOP incomplete-raise rule: players who already acted on this exact raiseId cannot re-raise
    const alreadyActedOnRaise = p.actedRaiseId === state.raiseId;
    const maxCapHit = isFixedLimit && state.raisesThisStreet >= rules.limitCap;

    let minTo = 0;
    let maxTo = 0;
    let canBet = false;
    let canRaise = false;
    let canAllIn = false;

    if (!alreadyActedOnRaise && !maxCapHit && allInTo > state.currentBet) {
      if (state.currentBet === 0) {
        canBet = true;
        minTo = Math.min(allInTo, unit);
      } else if (isBringInUncompleted) {
        canRaise = true;
        minTo = Math.min(allInTo, unit); // Complete to smallBet
      } else {
        canRaise = true;
        minTo = Math.min(allInTo, state.currentBet + Math.max(unit, state.lastFullRaiseSize));
      }

      if (isFixedLimit) {
        maxTo = minTo;
      } else if (isPotLimit) {
        // Exact WSOP Pot-Limit maxRaiseTo = currentBet + (pot + callAmt)
        const potLimitMax = state.currentBet + (pot + callAmt);
        maxTo = Math.min(allInTo, Math.max(minTo, potLimitMax));
      } else {
        maxTo = allInTo;
      }
      canAllIn = allInTo <= maxTo;
    }

    const potAfterCall = pot + callAmt;
    const clampPreset = target => {
      if (!canBet && !canRaise) return 0;
      const v = Math.round(target);
      return Math.max(minTo, Math.min(maxTo, v));
    };

    return {
      canFold,
      canCheck,
      canCall,
      canBet,
      canRaise,
      canAllIn: canAllIn || (callAmt > 0 && p.stack <= state.currentBet - p.streetBet),
      callAmt,
      minTo,
      maxTo,
      allInTo,
      thirdPotTo: clampPreset(state.currentBet + potAfterCall * 0.33),
      halfPotTo: clampPreset(state.currentBet + potAfterCall * 0.5),
      potRaiseTo: clampPreset(state.currentBet + potAfterCall),
      isPotLimit,
      isFixedLimit,
      isComplete: isBringInUncompleted
    };
  }

  function applyAction(state, seat, action, rawAmount, meta) {
    if (!state) throw new Error('Missing state');
    if (meta && typeof meta === 'object') {
      if (meta.reqId != null && Array.isArray(state.seenReqIds) && state.seenReqIds.includes(meta.reqId)) {
        return state;
      }
      if (Number.isInteger(meta.seq) && Number.isInteger(state.seq) && meta.seq < state.seq) {
        return state;
      }
      if (Number.isInteger(meta.controllerEpoch) && Number.isInteger(state.controllerEpoch) && meta.controllerEpoch < state.controllerEpoch) {
        return state;
      }
    }
    if (state.ended) throw new Error('Hand already ended');
    if (state.turn !== seat) throw new Error('Not seat ' + seat + ' turn');
    const next = cloneState(state);
    next.seq = (Number.isInteger(state.seq) ? state.seq : 0) + 1;
    if (meta && typeof meta === 'object' && meta.reqId != null) {
      next.seenReqIds.push(meta.reqId);
      if (next.seenReqIds.length > 64) next.seenReqIds.splice(0, next.seenReqIds.length - 64);
    }
    const p = next.players[seat];
    const leg = legalActions(next, seat);
    const act = String(action || '').toLowerCase();

    if (act === 'fold') {
      if (!leg.canFold) throw new Error('Cannot fold when checking is free');
      p.folded = true;
      p.lastAction = 'fold';
      p.lastActionAmt = 0;
      p.actedRaiseId = next.raiseId;
      next.history.push({ street: next.street, seat, action: 'fold', amount: 0 });
    } else if (act === 'check') {
      if (!leg.canCheck) throw new Error('Cannot check facing a bet');
      p.lastAction = 'check';
      p.lastActionAmt = 0;
      p.actedRaiseId = next.raiseId;
      next.history.push({ street: next.street, seat, action: 'check', amount: 0 });
    } else if (act === 'call') {
      if (!leg.canCall) throw new Error('Nothing to call');
      const pay = leg.callAmt;
      p.stack -= pay;
      p.streetBet += pay;
      p.totalContrib += pay;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = p.allIn ? 'allin' : 'call';
      p.lastActionAmt = pay;
      p.actedRaiseId = next.raiseId;
      if (next.street === '2nd' && !p.vpipThisHand) { p.vpipThisHand = true; p.vpipCount++; }
      next.history.push({ street: next.street, seat, action: p.allIn ? 'allin' : 'call', amount: pay });
    } else if (act === 'bet' || act === 'raise' || act === 'allin') {
      const isAllInCall = act === 'allin' && !leg.canBet && !leg.canRaise && leg.canCall;
      if (isAllInCall) {
        const pay = leg.callAmt;
        p.stack -= pay;
        p.streetBet += pay;
        p.totalContrib += pay;
        p.allIn = true;
        p.lastAction = 'allin';
        p.lastActionAmt = pay;
        p.actedRaiseId = next.raiseId;
        if (next.street === '2nd' && !p.vpipThisHand) { p.vpipThisHand = true; p.vpipCount++; }
        next.history.push({ street: next.street, seat, action: 'allin', amount: pay });
      } else {
        if (!leg.canBet && !leg.canRaise) throw new Error('Raising is closed or capped');
        const badRaw = act !== 'allin' && (typeof rawAmount === 'boolean' || rawAmount === null || rawAmount === '');
        let targetTo = act === 'allin' ? Math.min(leg.allInTo, leg.maxTo) : (badRaw ? NaN : Math.round(Number(rawAmount)));
        if (!Number.isFinite(targetTo) || targetTo < leg.minTo || targetTo > leg.maxTo) {
          if (act === 'bet' || act === 'raise') throw new Error('Invalid bet/raise amount: ' + targetTo + ' (range ' + leg.minTo + '..' + leg.maxTo + ')');
          targetTo = leg.maxTo;
        }
        const pay = targetTo - p.streetBet;
        if (pay <= 0 || pay > p.stack) throw new Error('Insufficient chips for target ' + targetTo);

        const prevBet = next.currentBet;
        const unit = streetUnitBet(next.rules, next.street);
        const raiseInc = targetTo - prevBet;
        const wasComplete = leg.isComplete && targetTo >= unit;
        const isFullRaise = prevBet === 0 ? (targetTo >= unit) : (wasComplete || raiseInc >= Math.max(unit, next.lastFullRaiseSize));

        p.stack -= pay;
        p.streetBet = targetTo;
        p.totalContrib += pay;
        if (p.stack === 0) p.allIn = true;

        next.currentBet = targetTo;
        if (wasComplete) next.completed = true;
        if (isFullRaise) {
          next.lastFullRaiseSize = wasComplete ? unit : raiseInc;
          next.raiseId += 1;
          next.raisesThisStreet += 1;
          next.lastAggressor = seat;
        }
        p.actedRaiseId = next.raiseId;
        const label = p.allIn ? 'allin' : (prevBet === 0 ? 'bet' : (leg.isComplete ? 'complete' : 'raise'));
        p.lastAction = label;
        p.lastActionAmt = targetTo;
        if (next.street === '2nd') {
          if (!p.vpipThisHand) { p.vpipThisHand = true; p.vpipCount++; }
          if (!p.pfrThisHand) { p.pfrThisHand = true; p.pfrCount++; }
        }
        next.history.push({ street: next.street, seat, action: label, amount: targetTo, added: pay, fullRaise: isFullRaise });
      }
    } else {
      throw new Error('Unknown action: ' + action);
    }

    next.pots = buildPots(next.players);
    next.deadCards = collectDeadCards(next.players);

    const alive = next.players.filter(pl => !pl.folded);
    if (alive.length <= 1) {
      return settleShowdown(next);
    }

    const canAct = next.players.filter(pl => !pl.folded && !pl.allIn && pl.stack > 0);
    const allMatched = canAct.every(pl => pl.actedRaiseId === next.raiseId && pl.streetBet === next.currentBet);
    if (allMatched) {
      return dealNextStreet(next);
    }
    // Note: if 1 player can act and hasn't matched currentBet (facing an all-in), they STILL must act!
    if (canAct.length === 0) {
      return dealNextStreet(next);
    }

    let nxt = nextActiveSeat(next.players, seat);
    // Safety guard if nextActiveSeat returned someone who already matched (should not happen when !allMatched)
    for (let guard = 0; guard < next.players.length; guard++) {
      if (nxt < 0) return dealNextStreet(next);
      const cand = next.players[nxt];
      if (!cand.folded && !cand.allIn && cand.stack > 0 && (cand.actedRaiseId !== next.raiseId || cand.streetBet !== next.currentBet)) break;
      nxt = nextActiveSeat(next.players, nxt);
    }
    if (nxt < 0) return dealNextStreet(next);
    next.turn = nxt;
    return next;
  }

  // Strict zero-peek visibleState (NEVER leaks hidden opponent hole cards or undealt deck!)
  function visibleState(state, viewerSeat) {
    const revealAll = state.ended && Array.isArray(state.revealedSeats) && state.revealedSeats.length > 0;
    const revSet = new Set(revealAll ? state.revealedSeats : []);
    const players = state.players.map((p, idx) => {
      const showHole = idx === viewerSeat || revSet.has(idx) || p.revealed;
      return {
        seat: p.seat,
        name: p.name,
        isAI: Boolean(p.isAI),
        aiLevel: p.aiLevel,
        stack: p.stack,
        buyIn: p.buyIn,
        startStack: p.startStack,
        hole: showHole && Array.isArray(p.hole) ? p.hole.slice() : [],
        holeCount: Array.isArray(p.hole) ? p.hole.length : 0,
        up: Array.isArray(p.up) ? p.up.slice() : [],
        folded: Boolean(p.folded),
        allIn: Boolean(p.allIn),
        streetBet: p.streetBet,
        totalContrib: p.totalContrib,
        actedRaiseId: p.actedRaiseId,
        lastAction: p.lastAction,
        lastActionAmt: p.lastActionAmt,
        revealed: showHole,
        handsWon: p.handsWon,
        handsPlayed: p.handsPlayed,
        vpipCount: p.vpipCount,
        pfrCount: p.pfrCount
      };
    });

    const pot = totalPotAmount(state.players);
    return {
      rules: Object.assign({}, state.rules),
      handNumber: state.handNumber,
      anteAmt: state.anteAmt,
      smallBet: state.smallBet,
      bigBet: state.bigBet,
      bringInAmt: state.bringInAmt,
      bringInSeat: state.bringInSeat,
      completed: Boolean(state.completed),
      street: state.street,
      turn: state.turn,
      currentBet: state.currentBet,
      lastFullRaiseSize: state.lastFullRaiseSize,
      raiseId: state.raiseId,
      raisesThisStreet: state.raisesThisStreet,
      lastAggressor: state.lastAggressor,
      pot,
      pots: state.pots.map(pt => ({ name: pt.name, amount: pt.amount, eligible: pt.eligible.slice() })),
      deadCards: collectDeadCards(players),
      upcardLeader: getUpcardLeader(players, state.rules),
      deck: [], // Strictly hidden!
      deckCount: Array.isArray(state.deck) ? state.deck.length : 0,
      viewerSeat,
      players,
      history: state.history.map(h => Object.assign({}, h)),
      winners: state.winners ? state.winners.map(w => Object.assign({}, w)) : null,
      revealedSeats: Array.isArray(state.revealedSeats) ? state.revealedSeats.slice() : [],
      ended: Boolean(state.ended),
      uncalledRefund: state.uncalledRefund ? Object.assign({}, state.uncalledRefund) : null,
      puzzleId: state.puzzleId || null,
      legal: viewerSeat === state.turn && !state.ended ? legalActions(state, viewerSeat) : null,
      cryptoProofOk: state.cryptoProofOk,
      seq: Number.isInteger(state.seq) ? state.seq : 0,
      controllerEpoch: Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0
    };
  }

  // ---- STUD5-RECORD v1 Export & Paste-Restore ----
  function exportRecord(state) {
    const lines = [
      'STUD5-RECORD v1',
      'RULES: ' + encodeRulesParam(state.rules),
      'HAND: ' + state.handNumber,
      'NAMES: ' + JSON.stringify(state.players.map(p => p.name)),
      'STACKS: ' + state.players.map(p => p.startStack).join(','),
      'HOLE: ' + state.players.map(p => (p.hole || []).map(cardCode).join(',')).join('|'),
      'UP: ' + state.players.map(p => (p.up || []).map(cardCode).join(',')).join('|'),
      'DECK: ' + (state.deck || []).map(cardCode).join(',')
    ];
    const acts = [];
    for (const h of state.history) {
      if (h.action === 'ante' || h.action === 'bringin' || h.action === 'refund' || h.action === 'deal') continue;
      const amtPart = (h.action === 'bet' || h.action === 'raise' || h.action === 'complete' || h.action === 'allin') ? (':' + h.amount) : '';
      acts.push(h.street + ':S' + h.seat + ':' + h.action + amtPart);
    }
    lines.push('ACTIONS: ' + acts.join(' '));
    return lines.join('\n');
  }

  function importRecord(text) {
    if (typeof text !== 'string') throw new Error('Empty record');
    const lines = text.replaceAll('\r\n', '\n').split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length || !lines[0].startsWith('STUD5-RECORD v1')) {
      throw new Error('Header must be STUD5-RECORD v1');
    }
    const kv = {};
    for (let i = 1; i < lines.length; i++) {
      const colon = lines[i].indexOf(':');
      if (colon === -1) continue;
      kv[lines[i].slice(0, colon).trim().toUpperCase()] = lines[i].slice(colon + 1).trim();
    }
    const rules = decodeRulesParam(kv.RULES || '');
    const handNumber = Math.max(1, Number(kv.HAND) || 1);
    let names = [];
    if (kv.NAMES) {
      try { names = JSON.parse(kv.NAMES); } catch { names = []; }
    }
    const stacks = (kv.STACKS || '').split(',').map(x => Number(x)).filter(x => Number.isFinite(x) && x > 0);
    const holeParts = (kv.HOLE || '').split('|');
    const upParts = (kv.UP || '').split('|');
    const deckCards = (kv.DECK || '').split(',').map(parseCard).filter(c => c >= 0);

    // Reconstruct initial deal (1 hole + 1st upcard) and feed subsequent street upcards onto front of deck
    const presetHole = [];
    const presetUp = [];
    const extraUp = [];
    const used = new Set();
    for (let s = 0; s < rules.playerCount; s++) {
      const hList = (holeParts[s] || '').split(',').map(parseCard).filter(c => c >= 0);
      const uList = (upParts[s] || '').split(',').map(parseCard).filter(c => c >= 0);
      if (hList.length) { presetHole[s] = [hList[0]]; used.add(hList[0]); }
      if (uList.length) { presetUp[s] = [uList[0]]; used.add(uList[0]); }
      extraUp[s] = uList.slice(1);
    }

    // Re-order deck cleanly so dealNextStreet deals the exact historical upcards in seat order!
    const streetDealtSeq = [];
    for (let uIdx = 0; uIdx < 3; uIdx++) {
      for (let s = 0; s < rules.playerCount; s++) {
        if (extraUp[s] && extraUp[s][uIdx] !== undefined) {
          streetDealtSeq.push(extraUp[s][uIdx]);
          used.add(extraUp[s][uIdx]);
        }
      }
    }
    const tail = deckCards.filter(c => !used.has(c));
    const fullDeck = streetDealtSeq.concat(tail);

    const seats = [];
    for (let i = 0; i < rules.playerCount; i++) {
      const st = stacks[i] || (rules.buyInAntes * rules.anteAmt);
      seats.push({
        seat: i,
        name: (Array.isArray(names) && names[i]) ? String(names[i]).slice(0, 18) : (i === 0 ? 'You' : 'AI ' + i),
        isAI: i !== 0,
        aiLevel: [4, 2, 3, 4, 5][i] || 4,
        stack: st,
        buyIn: st
      });
    }

    let state = startHand({
      rules,
      handNumber,
      seats,
      presetHole,
      presetUp,
      deck: fullDeck
    });

    const actTokens = (kv.ACTIONS || '').split(/\s+/).filter(Boolean);
    for (const tok of actTokens) {
      if (state.ended) break;
      const parts = tok.split(':');
      if (parts.length < 3) continue;
      const sIdx = Number(parts[1].replace(/^S/i, ''));
      const act = parts[2].toLowerCase() === 'complete' ? 'raise' : parts[2].toLowerCase();
      const amt = parts[3] != null ? Number(parts[3]) : undefined;
      if (Number.isInteger(sIdx) && sIdx === state.turn) {
        state = applyAction(state, sIdx, act, amt);
      }
    }
    return state;
  }

  // ---- 10 Classic Five-Card Stud Puzzles (All unique cards verified in Gate 2!) ----
  const PUZZLES = [
    {
      id: 'p1-hk28-suit-tie',
      titleKey: 'pz1Title',
      descKey: 'pz1Desc',
      hintKey: 'pz1Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 2, limitType: 'no', anteAmt: 10, buyInAntes: 100 }),
      // Hero holds S-A + H-K,D-K,C-9,D-Q (hidden A♠ pairs? No! Pair of Kings vs Pair of Kings; Hero SA beats HA kicker suit!)
      hole: ['SA', 'HA'],
      up: [['HK', 'CQ', 'S9', 'S10'], ['SK', 'HQ', 'D9', 'C10']],
      potBet: [{ seat: 1, streetBet: 200, stack: 600, totalContrib: 300, lastAction: 'bet', lastActionAmt: 200 }, { seat: 0, streetBet: 0, stack: 800, totalContrib: 100 }],
      street: '5th', turn: 0, currentBet: 200, lastFullRaiseSize: 200
    },
    {
      id: 'p2-hk28-dead-flush',
      titleKey: 'pz2Title',
      descKey: 'pz2Desc',
      hintKey: 'pz2Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 4, limitType: 'pot', anteAmt: 10, buyInAntes: 100 }),
      // Hero has 4 Spades (SA,SK,S10,S8), needs a Spade! Wait: 3 remaining Spades (SQ,SJ,S9) ALL DEAD on opponents' boards!
      hole: ['SA', 'CA', 'DA', 'H8'],
      up: [['SK', 'S10', 'S8'], ['SQ', 'HA', 'D9'], ['SJ', 'HK', 'D10'], ['S9', 'CQ', 'D8']],
      folded: [false, false, true, true],
      potBet: [{ seat: 0, streetBet: 0, stack: 800, totalContrib: 100 }, { seat: 1, streetBet: 160, stack: 640, totalContrib: 260, lastAction: 'bet', lastActionAmt: 160 }, { seat: 2, streetBet: 0, stack: 900, totalContrib: 40 }, { seat: 3, streetBet: 0, stack: 900, totalContrib: 40 }],
      street: '4th', turn: 0, currentBet: 160, lastFullRaiseSize: 160
    },
    {
      id: 'p3-hk28-live-outs',
      titleKey: 'pz3Title',
      descKey: 'pz3Desc',
      hintKey: 'pz3Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 3, limitType: 'pot', anteAmt: 10, buyInAntes: 100 }),
      // Hero has 4 Hearts (HA,HQ,H10,H9) and zero Hearts dead anywhere else! 3 live flush outs + full straight draws!
      hole: ['HA', 'DA', 'C8'],
      up: [['HQ', 'H10', 'H9'], ['SA', 'SK', 'CQ'], ['CA', 'DK', 'SJ']],
      potBet: [{ seat: 0, streetBet: 0, stack: 750, totalContrib: 150 }, { seat: 1, streetBet: 120, stack: 630, totalContrib: 270, lastAction: 'bet', lastActionAmt: 120 }, { seat: 2, streetBet: 0, stack: 750, totalContrib: 150 }],
      street: '4th', turn: 0, currentBet: 120, lastFullRaiseSize: 120
    },
    {
      id: 'p4-hk28-wheel-straight',
      titleKey: 'pz4Title',
      descKey: 'pz4Desc',
      hintKey: 'pz4Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 2, limitType: 'no', a8910jStraight: true, anteAmt: 10, buyInAntes: 100 }),
      // Hero holds A-8-9-10-J smallest straight vs Opponent's Trip Aces or 8-9-10-J-Q? Opponent shows 8-9-10-Q!
      hole: ['HA', 'CJ'],
      up: [['S8', 'D9', 'C10', 'HJ'], ['D8', 'H9', 'S10', 'SQ']],
      potBet: [{ seat: 0, streetBet: 0, stack: 600, totalContrib: 250 }, { seat: 1, streetBet: 250, stack: 350, totalContrib: 500, lastAction: 'bet', lastActionAmt: 250 }],
      street: '5th', turn: 0, currentBet: 250, lastFullRaiseSize: 250
    },
    {
      id: 'p5-hk28-flush-vs-boat',
      titleKey: 'pz5Title',
      descKey: 'pz5Desc',
      hintKey: 'pz5Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28short, { playerCount: 2, limitType: 'pot', anteAmt: 10, buyInAntes: 100 }),
      // Short-deck mode: Flush BEATS Full House! Hero holds Heart Flush (HA,HK,HQ,H10,H8) vs Opponent open Trips/Boat threat!
      hole: ['HA', 'DA'],
      up: [['HK', 'HQ', 'H10', 'H8'], ['SA', 'CA', 'SK', 'CK']],
      potBet: [{ seat: 0, streetBet: 0, stack: 550, totalContrib: 300 }, { seat: 1, streetBet: 280, stack: 270, totalContrib: 580, lastAction: 'bet', lastActionAmt: 280 }],
      street: '5th', turn: 0, currentBet: 280, lastFullRaiseSize: 280
    },
    {
      id: 'p6-hk28-open-pair-pressure',
      titleKey: 'pz6Title',
      descKey: 'pz6Desc',
      hintKey: 'pz6Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 3, limitType: 'pot', anteAmt: 10, buyInAntes: 100 }),
      // Hero holds concealed Trips Queens (Q down + QQ up)! Opponent shows open Pair of Aces!
      hole: ['HQ', 'DK', 'C8'],
      up: [['SQ', 'DQ', 'C9'], ['SA', 'CA', 'HK'], ['SJ', 'H10', 'D8']],
      potBet: [{ seat: 0, streetBet: 0, stack: 760, totalContrib: 140 }, { seat: 1, streetBet: 180, stack: 580, totalContrib: 320, lastAction: 'bet', lastActionAmt: 180 }, { seat: 2, streetBet: 0, stack: 760, totalContrib: 140 }],
      street: '4th', turn: 0, currentBet: 180, lastFullRaiseSize: 180
    },
    {
      id: 'p7-hk28-bluff-scare',
      titleKey: 'pz7Title',
      descKey: 'pz7Desc',
      hintKey: 'pz7Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 2, limitType: 'no', anteAmt: 10, buyInAntes: 100 }),
      // 5th street scare Ace hits hero's board while 2 other Aces are dead? Hero shows SA,DK,SQ,H9 vs opponent showing CK,CJ,D10,H8
      hole: ['D8', 'HJ'],
      up: [['SA', 'DK', 'SQ', 'H9'], ['CK', 'CJ', 'D10', 'H8']],
      potBet: [{ seat: 0, streetBet: 0, stack: 700, totalContrib: 200 }, { seat: 1, streetBet: 0, stack: 700, totalContrib: 200 }],
      street: '5th', turn: 0, currentBet: 0, lastFullRaiseSize: 40
    },
    {
      id: 'p8-hk28-side-pot',
      titleKey: 'pz8Title',
      descKey: 'pz8Desc',
      hintKey: 'pz8Hint',
      rules: Object.assign({}, RULE_PRESETS.hk28, { playerCount: 3, limitType: 'no', anteAmt: 10, buyInAntes: 100 }),
      // Short-stack seat 2 all-in for 150! Seat 1 bets 350 into side pot! Hero holds Two Pair A-K.
      hole: ['SA', 'CQ', 'S8'],
      up: [['HA', 'SK', 'CK', 'C9'], ['DA', 'DQ', 'HK', 'D9'], ['HJ', 'SJ', 'CJ', 'H8']],
      allIn: [false, false, true],
      potBet: [
        { seat: 0, streetBet: 0, stack: 700, totalContrib: 150 },
        { seat: 1, streetBet: 350, stack: 350, totalContrib: 500, lastAction: 'bet', lastActionAmt: 350 },
        { seat: 2, streetBet: 0, stack: 0, totalContrib: 150, lastAction: 'allin', lastActionAmt: 150 }
      ],
      street: '5th', turn: 0, currentBet: 350, lastFullRaiseSize: 350
    },
    {
      id: 'p9-classic52-bringin',
      titleKey: 'pz9Title',
      descKey: 'pz9Desc',
      hintKey: 'pz9Hint',
      rules: Object.assign({}, RULE_PRESETS.classic52, { playerCount: 4, limitType: 'fixed', anteAmt: 10, buyInAntes: 100 }),
      // Classic 52-card Bring-In: Seat 1 has C2 (lowest upcard, forced bring-in 10). Hero holds buried Aces (SA,HA)!
      hole: ['SA', 'D7', 'C9', 'HJ'],
      up: [['HA'], ['C2'], ['D10'], ['SQ']],
      potBet: [
        { seat: 0, streetBet: 0, stack: 990, totalContrib: 10 },
        { seat: 1, streetBet: 10, stack: 980, totalContrib: 20, lastAction: 'bringin', lastActionAmt: 10 },
        { seat: 2, streetBet: 0, stack: 990, totalContrib: 10 },
        { seat: 3, streetBet: 0, stack: 990, totalContrib: 10 }
      ],
      bringInSeat: 1, street: '2nd', turn: 0, currentBet: 10, lastFullRaiseSize: 20
    },
    {
      id: 'p10-classic52-split-pot',
      titleKey: 'pz10Title',
      descKey: 'pz10Desc',
      hintKey: 'pz10Hint',
      rules: Object.assign({}, RULE_PRESETS.classic52, { playerCount: 2, limitType: 'fixed', suitTiebreak: false, anteAmt: 10, buyInAntes: 100 }),
      // Classic 52-card Split Pot: exact rank tie (Pair of Aces, K-Q-J kickers), no suit tiebreak!
      hole: ['SA', 'HA'],
      up: [['DA', 'SK', 'HQ', 'CJ'], ['CA', 'HK', 'DQ', 'SJ']],
      potBet: [{ seat: 0, streetBet: 0, stack: 760, totalContrib: 200 }, { seat: 1, streetBet: 40, stack: 720, totalContrib: 240, lastAction: 'bet', lastActionAmt: 40 }],
      street: '5th', turn: 0, currentBet: 40, lastFullRaiseSize: 40
    }
  ];

  function loadPuzzleState(puzzleId) {
    const pz = PUZZLES.find(p => p.id === puzzleId);
    if (!pz) throw new Error('Unknown puzzle: ' + puzzleId);
    const rules = normalizeRules(pz.rules);
    const used = new Set();
    const presetHole = pz.hole.map(c => { const id = parseCard(c); used.add(id); return [id]; });
    const presetUp = pz.up.map(arr => arr.map(c => { const id = parseCard(c); used.add(id); return id; }));
    const deck = deckForRules(rules).filter(c => !used.has(c));

    const players = [];
    for (let i = 0; i < rules.playerCount; i++) {
      const pb = pz.potBet.find(x => x && x.seat === i) || pz.potBet[i] || { stack: 800, streetBet: 0, totalContrib: 100 };
      const isFolded = Array.isArray(pz.folded) ? Boolean(pz.folded[i]) : false;
      const isAllIn = Array.isArray(pz.allIn) ? Boolean(pz.allIn[i]) : false;
      players.push({
        seat: i,
        name: i === 0 ? 'You' : 'AI ' + i,
        isAI: i !== 0,
        aiLevel: [6, 4, 4, 5, 5][i] || 4,
        stack: pb.stack,
        buyIn: rules.buyInAntes * rules.anteAmt,
        startStack: pb.stack + pb.totalContrib,
        hole: presetHole[i].slice(),
        up: presetUp[i].slice(),
        folded: isFolded,
        allIn: isAllIn,
        streetBet: pb.streetBet,
        totalContrib: pb.totalContrib,
        actedRaiseId: -1,
        lastAction: pb.lastAction || (isFolded ? 'fold' : ''),
        lastActionAmt: pb.lastActionAmt || 0,
        revealed: false,
        handsWon: 0,
        handsPlayed: 1,
        vpipCount: 0,
        pfrCount: 0,
        vpipThisHand: false,
        pfrThisHand: false,
        rebuys: 0
      });
    }

    const st = {
      rules,
      handNumber: 1,
      anteAmt: rules.anteAmt,
      smallBet: smallBetOf(rules),
      bigBet: bigBetOf(rules),
      bringInAmt: rules.bringInEnabled ? bringInAmtOf(rules) : 0,
      bringInSeat: pz.bringInSeat != null ? pz.bringInSeat : -1,
      completed: false,
      street: pz.street,
      turn: pz.turn,
      currentBet: pz.currentBet,
      lastFullRaiseSize: pz.lastFullRaiseSize,
      raiseId: 0,
      raisesThisStreet: pz.currentBet > 0 ? 1 : 0,
      lastAggressor: pz.currentBet > 0 ? 1 : -1,
      deck,
      players,
      history: [{ street: pz.street, seat: -1, action: 'deal', dealt: [] }],
      pots: buildPots(players),
      deadCards: collectDeadCards(players),
      winners: null,
      revealedSeats: [],
      ended: false,
      uncalledRefund: null,
      puzzleId: pz.id,
      cryptoProofOk: null,
      seq: 0,
      controllerEpoch: 0,
      seenReqIds: []
    };
    if (pz.currentBet > 0) {
      const agg = players.find(pl => pl.streetBet === pz.currentBet);
      if (agg) {
        agg.actedRaiseId = 0;
        st.lastAggressor = agg.seat;
        st.history.push({ street: pz.street, seat: agg.seat, action: agg.lastAction === 'bringin' ? 'bringin' : 'bet', amount: pz.currentBet });
      }
    }
    return st;
  }

  const api = {
    SUIT_CODES,
    SUIT_SYMS,
    FACE_LABELS,
    STREETS,
    HK28_DECK,
    FULL52_DECK,
    HAND_CAT_KEYS,
    RULE_PRESETS,
    PUZZLES,
    cleanZero,
    suitOf,
    faceOf,
    rankOf,
    suitOrderValue,
    rankLabel,
    cardCode,
    cardLabel,
    parseCard,
    deckForRules,
    isCardInDeck,
    mapProtocolCard,
    normalizeRules,
    ruleShortTag,
    encodeRulesParam,
    decodeRulesParam,
    smallBetOf,
    bigBetOf,
    bringInAmtOf,
    streetUnitBet,
    makeRng,
    shuffleDeck,
    rulesFlags,
    eval5RankScore,
    eval5SuitKey,
    evaluateCards,
    compareEval,
    compareHands,
    getUpcardLeader,
    firstToActHighest,
    lowestUpcardSeat,
    buildPots,
    refundUncalledBet,
    totalPotAmount,
    collectDeadCards,
    cloneState,
    createSessionSeats,
    startHand,
    legalActions,
    applyAction,
    visibleState,
    exportRecord,
    importRecord,
    loadPuzzleState
  };

  root.StudCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
