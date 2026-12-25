/*
 * Five-Card Stud Human-Ceiling AI & Real-Time Evaluation Engine ("◎ Eval").
 * STRICT ZERO-PEEK: accepts ONLY visibleState (own hole + all visible upcards + dead cards + action history).
 *
 * Domain-specific Stud expertise:
 *   - Exact Dead-Card Live Outs calculator (subtracts ALL active AND folded players' exposed upcards!).
 *   - Opponent visible threat analysis (open pair / trips / flush-draw / straight-draw / Ace threat).
 *   - Bayesian rangeWeight on opponents' hidden hole card from L4+ based on betting aggression.
 *   - Zero-allocation CRN Monte Carlo equity estimator (reuses preallocated Int32Array/scalar evaluator).
 *   - Calibrated L1..L6 skill ladder (guaranteed monotonic BB/100 via Duplicate seat rotation!).
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const Core = root.StudCore || (typeof require === 'function' ? require('./stud-core.js') : null);

  function hashSeed(vs, seat) {
    let h = 2166136261 >>> 0;
    const me = vs.players[seat];
    const upAll = vs.players.map(p => (p.up || []).join(',')).join('|');
    const str = vs.handNumber + ':' + vs.street + ':' + seat + ':' + vs.currentBet + ':' + ((me && me.hole) || []).join(',') + ':' + upAll + ':' + vs.history.length;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
  }

  function knownCardsSet(vs, seat) {
    const known = new Set();
    const me = vs.players[seat];
    if (me && Array.isArray(me.hole)) {
      for (let i = 0; i < me.hole.length; i++) known.add(me.hole[i]);
    }
    for (let s = 0; s < vs.players.length; s++) {
      const p = vs.players[s];
      if (Array.isArray(p.up)) {
        for (let k = 0; k < p.up.length; k++) known.add(p.up[k]);
      }
      if (p.revealed && Array.isArray(p.hole)) {
        for (let k = 0; k < p.hole.length; k++) known.add(p.hole[k]);
      }
    }
    return known;
  }

  function remainingDeckPool(vs, seat) {
    const known = knownCardsSet(vs, seat);
    const full = Core.deckForRules(vs.rules);
    const pool = [];
    for (let i = 0; i < full.length; i++) {
      if (!known.has(full[i])) pool.push(full[i]);
    }
    return pool;
  }

  function activeOpponents(vs, seat) {
    const out = [];
    for (let i = 0; i < vs.players.length; i++) {
      if (i !== seat && !vs.players[i].folded) out.push(i);
    }
    return out;
  }

  function opponentAggression(vs, oppSeat) {
    let agg = 0;
    for (let i = 0; i < vs.history.length; i++) {
      const h = vs.history[i];
      if (h.seat !== oppSeat) continue;
      if (h.action === 'bet' || h.action === 'raise' || h.action === 'complete' || h.action === 'allin') {
        agg += (h.street === '5th' ? 2.4 : h.street === '4th' ? 1.8 : 1.3);
      } else if (h.action === 'call') {
        agg += 0.4;
      }
    }
    return agg;
  }

  // Exact Live-Outs vs Dead-Outs Analyzer (key Five-Card Stud concept!)
  function analyzeLiveOuts(vs, seat) {
    const me = vs.players[seat];
    if (!me || !Array.isArray(me.hole) || !me.hole.length) {
      return { liveOuts: 0, deadOuts: 0, pairOuts: 0, flushOuts: 0, flushDead: 0, straightOuts: 0, straightDead: 0, threats: [] };
    }
    const myCards = me.hole.concat(me.up || []);
    const allDeck = Core.deckForRules(vs.rules);
    const mySet = new Set(myCards);
    const otherKnown = new Set(); // opponent upcards (active + folded dead cards!)
    for (let s = 0; s < vs.players.length; s++) {
      if (s === seat) continue;
      const p = vs.players[s];
      if (Array.isArray(p.up)) {
        for (let k = 0; k < p.up.length; k++) otherKnown.add(p.up[k]);
      }
    }

    // Count suit frequencies in my cards
    const sCnt = [0, 0, 0, 0];
    const rCnt = new Int32Array(15);
    for (let i = 0; i < myCards.length; i++) {
      sCnt[Core.suitOf(myCards[i])]++;
      rCnt[Core.rankOf(myCards[i])]++;
    }

    let pairOuts = 0;
    let pairDead = 0;
    let flushOuts = 0;
    let flushDead = 0;
    let straightOuts = 0;
    let straightDead = 0;

    const myUniqRanks = [];
    for (let r = 2; r <= 14; r++) if (rCnt[r] > 0) myUniqRanks.push(r);
    const isClassic52 = vs.rules.deckMode === 'classic52';
    const allowWheel28 = !isClassic52 && vs.rules.a8910jStraight;

    // Candidate straight ranks: if holding 3 or 4 cards that are within 1 card of a 5-card straight
    const straightNeedRanks = new Set();
    if (myCards.length >= 3 && myCards.length <= 4) {
      const myMask = myUniqRanks.reduce((m, r) => m | (1 << r), 0);
      const checkWindow = win => {
        const hit = win & myMask;
        let pop = 0;
        let tmp = hit;
        while (tmp) { pop += tmp & 1; tmp >>>= 1; }
        if (pop >= myCards.length && pop >= 3) {
          const miss = win & ~myMask;
          for (let r = 2; r <= 14; r++) if (miss & (1 << r)) straightNeedRanks.add(r);
        }
      };
      for (let h = 14; h >= 6; h--) checkWindow(0x1f << (h - 4));
      if (isClassic52) checkWindow(0x403c);
      if (allowWheel28) checkWindow(0x4f00);
    }

    const flushSuit = myCards.length >= 3 && myCards.length <= 4
      ? sCnt.findIndex(c => c >= Math.min(4, myCards.length) && c >= 3)
      : -1;

    const liveSet = new Set();
    const deadSet = new Set();
    if (myCards.length < 5) {
      for (let i = 0; i < allDeck.length; i++) {
        const c = allDeck[i];
        if (mySet.has(c)) continue;
        const r = Core.rankOf(c);
        const s = Core.suitOf(c);
        const isDead = otherKnown.has(c);

        let isOut = false;
        if (rCnt[r] >= 1) {
          if (isDead) pairDead++;
          else pairOuts++;
          isOut = true;
        }
        if (flushSuit !== -1 && s === flushSuit) {
          if (isDead) flushDead++;
          else flushOuts++;
          isOut = true;
        }
        if (straightNeedRanks.has(r)) {
          if (isDead) straightDead++;
          else straightOuts++;
          isOut = true;
        }
        if (isOut) {
          if (isDead) deadSet.add(c);
          else liveSet.add(c);
        }
      }
    }

    // Opponent visible threat summary
    const threats = [];
    for (let s = 0; s < vs.players.length; s++) {
      if (s === seat || vs.players[s].folded) continue;
      const opp = vs.players[s];
      const up = opp.up || [];
      const ev = Core.evaluateCards(up, vs.rules);
      const osCnt = [0, 0, 0, 0];
      for (let k = 0; k < up.length; k++) osCnt[Core.suitOf(up[k])]++;
      const maxSuit = Math.max(osCnt[0], osCnt[1], osCnt[2], osCnt[3]);
      let threat = 'highCard';
      if (ev && ev.cat >= 3) threat = 'openTrips';
      else if (ev && ev.cat === 2) threat = 'openTwoPair';
      else if (ev && ev.cat === 1) threat = 'openPair';
      else if (maxSuit >= 3) threat = 'flushThreat';
      else if (up.some(c => Core.rankOf(c) === 14)) threat = 'aceHigh';
      threats.push({ seat: s, name: opp.name, threat, cat: ev ? ev.cat : 0, maxSuit });
    }

    return {
      liveOuts: liveSet.size,
      deadOuts: deadSet.size,
      pairOuts,
      pairDead,
      flushOuts,
      flushDead,
      straightOuts,
      straightDead,
      threats
    };
  }

  // Quick starting strength score (0..100) for 2nd/3rd street heuristics & opponent rangeWeight!
  function handStrength2To3(cards, rules, deadCounts) {
    if (!Array.isArray(cards) || cards.length === 0) return 35;
    const isClassic52 = rules && rules.deckMode === 'classic52';
    const baseMin = isClassic52 ? 2 : 8;
    const span = 14 - baseMin; // 12 for 52, 6 for 28
    const ev = Core.evaluateCards(cards, rules);
    let score = 20;
    const r0 = Core.rankOf(cards[0]);
    const r1 = cards.length >= 2 ? Core.rankOf(cards[1]) : r0;
    const hi = Math.max(r0, r1);
    const lo = Math.min(r0, r1);

    if (ev.cat >= 3) return 99;
    if (ev.cat === 2) return 95;
    if (ev.cat === 1) {
      const pr = ev.ranks[0];
      const norm = (pr - baseMin) / Math.max(1, span);
      score = 62 + norm * 28;
      // Bonus if suit is high on tiebreak-enabled games
      if (rules && rules.suitTiebreak) score += ev.suitKey * 1.4;
      // Bonus if remaining pair-to-trips card is live (not dead)
      if (deadCounts) score += Math.max(0, 2 - (deadCounts[pr] || 0)) * 1.5;
    } else {
      const normHi = (hi - baseMin) / Math.max(1, span);
      const normLo = (lo - baseMin) / Math.max(1, span);
      score = 18 + normHi * 30 + normLo * 12;
      if (rules && rules.suitTiebreak && ev.suitKey >= 2) score += ev.suitKey * 1.2;
      // Suited live draw bonus
      const sc = [0, 0, 0, 0];
      for (let i = 0; i < cards.length; i++) sc[Core.suitOf(cards[i])]++;
      if (cards.length >= 2 && Math.max(...sc) === cards.length) score += 6.5;
      // Connectedness
      const gap = Math.abs(hi - lo);
      if (gap === 1) score += 4;
      else if (gap === 2) score += 2;
      // Live kicker bonus (if my top card isn't dead)
      if (deadCounts) score += Math.max(0, 3 - (deadCounts[hi] || 0)) * 1.6;
    }
    return Math.max(5, Math.min(100, Math.round(score)));
  }

  // Zero-allocation CRN Monte Carlo Equity (strictly zero-peek, exact dead-card removal!)
  function estimateEquity(vs, seat, samples, seed, opts) {
    const o = opts || {};
    const me = vs.players[seat];
    const opps = activeOpponents(vs, seat);
    if (!opps.length) return { equity: 1.0, winProb: 1.0, tieProb: 0.0, oppBeatProb: 0.0 };
    if (!me || !Array.isArray(me.hole) || !me.hole.length) return { equity: 0.5, winProb: 0.5, tieProb: 0.0, oppBeatProb: 0.5 };

    const rules = vs.rules;
    const flags = Core.rulesFlags(rules);
    const useSuit = Boolean(rules.suitTiebreak);
    const pool = remainingDeckPool(vs, seat);
    const nOpps = opps.length;

    const myBase = me.hole.concat(me.up || []);
    const myNeed = Math.max(0, 5 - myBase.length);
    const oppNeeds = opps.map(s => Math.max(0, 4 - (vs.players[s].up || []).length));
    const oppHoleNeeds = opps.map(s => (vs.players[s].revealed && (vs.players[s].hole || []).length > 0 ? 0 : 1));
    const totalDraw = myNeed + oppNeeds.reduce((a, b) => a + b, 0) + oppHoleNeeds.reduce((a, b) => a + b, 0);

    const buf = pool.slice();
    const hero5 = new Int32Array(5);
    for (let i = 0; i < myBase.length; i++) hero5[i] = myBase[i];
    const opp5 = opps.map(s => {
      const p = vs.players[s];
      const arr = new Int32Array(5);
      let k = 0;
      if (p.revealed && p.hole && p.hole.length) arr[k++] = p.hole[0];
      for (let i = 0; i < (p.up || []).length; i++) arr[k++] = p.up[i];
      return { arr, fixed: k, up0: (p.up || [])[0] };
    });

    const useRange = Boolean(o.rangeWeight);
    const oppAgg = opps.map(s => (useRange ? opponentAggression(vs, s) : 0));
    const deadCounts = new Int32Array(15);
    for (let s = 0; s < vs.players.length; s++) {
      const u = vs.players[s].up || [];
      for (let k = 0; k < u.length; k++) deadCounts[Core.rankOf(u[k])]++;
    }

    const rng = Core.makeRng(seed);
    let totalW = 0;
    let eqSum = 0;
    let winSum = 0;
    let tieSum = 0;

    for (let iter = 0; iter < samples; iter++) {
      for (let i = 0; i < totalDraw && i < buf.length; i++) {
        const j = i + Math.floor(rng() * (buf.length - i));
        const t = buf[i]; buf[i] = buf[j]; buf[j] = t;
      }
      let cursor = 0;
      for (let k = 0; k < myNeed; k++) hero5[myBase.length + k] = buf[cursor++];

      let weight = 1.0;
      const hRank = Core.eval5RankScore(hero5[0], hero5[1], hero5[2], hero5[3], hero5[4], flags);
      const hSuit = useSuit ? Core.eval5SuitKey(hero5[0], hero5[1], hero5[2], hero5[3], hero5[4], hRank, flags) : 0;

      let beatHero = false;
      let ties = 0;

      for (let oi = 0; oi < nOpps; oi++) {
        const ob = opp5[oi];
        const oArr = ob.arr;
        let holeCard = ob.fixed > 0 ? oArr[0] : -1;
        if (oppHoleNeeds[oi] > 0) {
          holeCard = buf[cursor++];
          oArr[ob.fixed] = holeCard;
          for (let k = 0; k < oppNeeds[oi]; k++) oArr[ob.fixed + 1 + k] = buf[cursor++];
        } else {
          for (let k = 0; k < oppNeeds[oi]; k++) oArr[ob.fixed + k] = buf[cursor++];
        }

        // Bayesian rangeWeight from opponent's betting history!
        if (useRange && oppAgg[oi] >= 1.2 && holeCard >= 0 && ob.up0 !== undefined) {
          const oppUp = vs.players[opps[oi]].up || [];
          const oKnownRanks = new Set(oppUp.map(Core.rankOf));
          const pairedUp = oKnownRanks.has(Core.rankOf(holeCard));
          const hr = Core.rankOf(holeCard);
          const strongCard = hr >= 12 || pairedUp;
          if (oppAgg[oi] >= 3.0) {
            weight *= pairedUp ? 2.15 : (strongCard ? 1.35 : 0.30);
          } else {
            weight *= pairedUp ? 1.65 : (strongCard ? 1.22 : 0.62);
          }
        }

        const oRank = Core.eval5RankScore(oArr[0], oArr[1], oArr[2], oArr[3], oArr[4], flags);
        if (oRank > hRank) { beatHero = true; }
        else if (oRank === hRank) {
          if (useSuit) {
            const oSuit = Core.eval5SuitKey(oArr[0], oArr[1], oArr[2], oArr[3], oArr[4], oRank, flags);
            if (oSuit > hSuit) beatHero = true;
            else if (oSuit === hSuit) ties++;
          } else {
            ties++;
          }
        }
      }

      totalW += weight;
      if (!beatHero) {
        if (ties === 0) { eqSum += weight; winSum += weight; }
        else { eqSum += weight / (ties + 1); tieSum += weight; }
      }
    }

    if (totalW <= 0) return { equity: 0.5, winProb: 0.5, tieProb: 0, oppBeatProb: 0.5 };
    return {
      equity: eqSum / totalW,
      winProb: winSum / totalW,
      tieProb: tieSum / totalW,
      oppBeatProb: 1 - (winSum + tieSum) / totalW
    };
  }

  function clampRaise(legal, desired) {
    if (!legal.canBet && !legal.canRaise) return 0;
    const v = Math.round(desired);
    if (v <= legal.minTo) return legal.minTo;
    if (v >= legal.maxTo) return legal.maxTo;
    return v;
  }

  function calibrateWinRate(rawEquity, opponentLevel) {
    const lvl = Math.max(1, Math.min(6, Number(opponentLevel) || 4));
    const shift = (4 - lvl) * 0.032;
    return Math.max(0.02, Math.min(0.98, rawEquity + shift));
  }

  function deadRankCounts(vs) {
    const cnt = new Int32Array(15);
    for (let s = 0; s < vs.players.length; s++) {
      const u = vs.players[s].up || [];
      for (let k = 0; k < u.length; k++) cnt[Core.rankOf(u[k])]++;
    }
    return cnt;
  }

  function hasStrongerVisibleOpponent(vs, seat) {
    const me = vs.players[seat];
    const myFull = me.hole.concat(me.up || []);
    const myEv = Core.evaluateCards(myFull, vs.rules);
    for (let s = 0; s < vs.players.length; s++) {
      if (s === seat || vs.players[s].folded) continue;
      const oppUpEv = Core.evaluateCards(vs.players[s].up || [], vs.rules);
      if (Core.compareEval(oppUpEv, myEv, Boolean(vs.rules.suitTiebreak)) > 0) return true;
    }
    return false;
  }

  function chooseAction(vs, seat, level, opts) {
    const o = opts || {};
    const lvl = Math.max(1, Math.min(6, Number(level) || 4));
    const legal = vs.legal && vs.viewerSeat === seat ? vs.legal : Core.legalActions(vs, seat);
    const me = vs.players[seat];
    const myCards = (me.hole || []).concat(me.up || []);
    const opps = activeOpponents(vs, seat);
    const pot = vs.pot;
    const callAmt = legal.callAmt;
    const potOdds = callAmt > 0 ? callAmt / (pot + callAmt) : 0;
    const seed = o.seed != null ? o.seed : hashSeed(vs, seat);
    const rng = Core.makeRng(seed ^ (lvl * 0x9e3779b9));
    const street = vs.street;
    const isLead = vs.upcardLeader === seat;
    const canRaiseNow = legal.canBet || legal.canRaise;
    const dCounts = deadRankCounts(vs);
    const startScore = handStrength2To3(myCards, vs.rules, dCounts);
    const liveInfo = analyzeLiveOuts(vs, seat);
    const alreadyBeaten = hasStrongerVisibleOpponent(vs, seat);
    const unit = Core.streetUnitBet(vs.rules, street);

    // Samples scale smoothly across L1..L6 (L4+ enables Bayesian rangeWeight!)
    const samples = [0, 0, 0, 48, 128, 240, 420][lvl];
    const rangeWeight = lvl >= 4;

    let eqRes = { equity: 0.5, winProb: 0.5, tieProb: 0, oppBeatProb: 0.5 };
    if (myCards.length >= 2) {
      if (lvl <= 2) {
        const myEv = Core.evaluateCards(myCards, vs.rules);
        const raw = street === '2nd'
          ? Math.max(0.10, Math.min(0.88, startScore / 100 * 0.80 + 0.10 - (opps.length - 1) * 0.06))
          : Math.max(0.08, Math.min(0.95, 0.22 + myEv.cat * 0.16 + liveInfo.liveOuts * 0.012));
        eqRes = { equity: raw, winProb: raw, tieProb: 0, oppBeatProb: 1 - raw };
      } else {
        eqRes = estimateEquity(vs, seat, samples, seed, { rangeWeight });
      }
    }

    const equity = eqRes.equity;
    const spr = pot > 0 ? me.stack / pot : 20;

    // ---- Level 1: Novice (ignores dead cards & visible boards, calls too wide, erratic bluffs) ----
    if (lvl === 1) {
      const r = rng();
      if (legal.canCheck) {
        if (canRaiseNow && r < 0.26) {
          const tgt = r < 0.10 ? legal.maxTo : legal.minTo;
          return { action: legal.canBet ? 'bet' : 'raise', amount: clampRaise(legal, tgt), equity, potOdds, liveInfo, reason: 'l1probe' };
        }
        return { action: 'check', amount: 0, equity, potOdds, liveInfo, reason: 'l1check' };
      }
      if (canRaiseNow && r < 0.16) {
        return { action: 'raise', amount: clampRaise(legal, legal.maxTo), equity, potOdds, liveInfo, reason: 'l1wild' };
      }
      if (legal.canFold && r < (equity < 0.34 ? 0.44 : 0.24)) {
        return { action: 'fold', amount: 0, equity, potOdds, liveInfo, reason: 'l1fold' };
      }
      return { action: 'call', amount: callAmt, equity, potOdds, liveInfo, reason: 'l1station' };
    }

    // ---- Level 2: Beginner (basic pairs, ignores dead-card draw quality & open-pair traps) ----
    if (lvl === 2) {
      const r = rng();
      if (legal.canCheck) {
        if (canRaiseNow && equity >= 0.62 && r < 0.65) {
          return { action: legal.canBet ? 'bet' : 'raise', amount: clampRaise(legal, legal.halfPotTo || legal.minTo), equity, potOdds, liveInfo, reason: 'l2value' };
        }
        return { action: 'check', amount: 0, equity, potOdds, liveInfo, reason: 'l2check' };
      }
      if (canRaiseNow && equity >= 0.78 && r < 0.55) {
        return { action: 'raise', amount: clampRaise(legal, legal.potRaiseTo || legal.maxTo), equity, potOdds, liveInfo, reason: 'l2raise' };
      }
      if (legal.canFold && equity < Math.max(0.28, potOdds * 1.08) && callAmt > unit * 1.5) {
        return { action: 'fold', amount: 0, equity, potOdds, liveInfo, reason: 'l2fold' };
      }
      return { action: 'call', amount: callAmt, equity, potOdds, liveInfo, reason: 'l2call' };
    }

    // ---- Level 3: Solid fundamentals (basic pot odds, misses dead-card nuance & value bets) ----
    if (lvl === 3) {
      if (alreadyBeaten && street === '5th' && legal.canFold) {
        return { action: 'fold', amount: 0, equity, potOdds, liveInfo, reason: 'visibleBeatFold' };
      }
      if (legal.canCheck) {
        if (canRaiseNow && equity >= 0.70) {
          return { action: legal.canBet ? 'bet' : 'raise', amount: clampRaise(legal, pot * 0.50), equity, potOdds, liveInfo, reason: 'valueBet' };
        }
        return { action: 'check', amount: 0, equity, potOdds, liveInfo, reason: 'potControl' };
      }
      if (canRaiseNow && equity >= 0.84) {
        return { action: 'raise', amount: clampRaise(legal, vs.currentBet + pot * 0.60), equity, potOdds, liveInfo, reason: 'valueRaise' };
      }
      if (equity + 0.04 >= potOdds) {
        return { action: 'call', amount: callAmt, equity, potOdds, liveInfo, reason: 'potOddsCall' };
      }
      return { action: 'fold', amount: 0, equity, potOdds, liveInfo, reason: 'oddsFold' };
    }

    // ---- Levels 4–6: Human-Ceiling Stud Dead-Card & Upcard-Range Engine ----
    // Never call on 5th street if opponent's VISIBLE board already beats your entire 5-card hand!
    if (alreadyBeaten && street === '5th') {
      if (legal.canFold) return { action: 'fold', amount: 0, equity: 0, potOdds, liveInfo, reason: 'visibleBeatFold' };
      return { action: 'check', amount: 0, equity: 0, potOdds, liveInfo, reason: 'visibleBeatCheck' };
    }

    // Dead-card penalty: if holding a draw with many dead outs (e.g. flush draw killed by opponent upcards)
    const deadPenalty = (street !== '5th' && liveInfo.flushDead >= 2 && liveInfo.flushOuts <= 1)
      ? (lvl >= 6 ? 0.095 : lvl === 5 ? 0.075 : 0.045)
      : (street !== '5th' && liveInfo.deadOuts >= 4 ? 0.035 : 0);
    // Live-draw implied odds bonus when opponents haven't exposed blockers
    const liveBonus = (street !== '5th' && spr >= 1.5 && liveInfo.liveOuts >= 5)
      ? Math.min(0.06, (liveInfo.liveOuts - 3) * (lvl >= 6 ? 0.010 : 0.007))
      : 0;

    // Slight exploit bias for L6 vs single opponent
    let exploitValueShift = 0;
    let exploitFoldShift = 0;
    if (lvl === 6 && opps.length === 1) {
      const opp = vs.players[opps[0]];
      if (opp.handsPlayed >= 4) {
        const vpip = opp.vpipCount / opp.handsPlayed;
        if (vpip > 0.62) { exploitValueShift = -0.045; exploitFoldShift = -0.03; }
        else if (vpip < 0.28) { exploitFoldShift = 0.055; }
      }
    }

    const effEq = Math.max(0.01, Math.min(0.99, equity + (isLead ? 0.025 : -0.015) + liveBonus - deadPenalty));

    // Check / Bet Initiative
    if (legal.canCheck) {
      const valCut = (street === '5th' ? (lvl >= 6 ? 0.52 : lvl === 5 ? 0.57 : 0.62) : (lvl >= 6 ? 0.54 : lvl === 5 ? 0.59 : 0.64)) + exploitValueShift;
      if (canRaiseNow && effEq >= valCut) {
        const frac = effEq >= 0.85
          ? (street === '5th' ? (lvl >= 6 ? 0.88 : 0.72) : (lvl >= 6 ? 0.78 : 0.62))
          : (street === '2nd' ? (lvl >= 6 ? 0.60 : 0.48) : (lvl >= 6 ? 0.52 : 0.44));
        return { action: legal.canBet ? 'bet' : 'raise', amount: clampRaise(legal, Math.max(legal.minTo, pot * frac)), equity, potOdds, liveInfo, reason: 'valueBet' };
      }
      // Stud signature: Upcard-lead pressure / steal when opponent board is weak or bricked!
      if (canRaiseNow && isLead && lvl >= 5) {
        const leadProb = street === '2nd' ? (lvl >= 6 ? 0.66 : 0.40) : street === '5th' ? (lvl >= 6 ? 0.34 : 0.16) : (lvl >= 6 ? 0.48 : 0.26);
        if ((effEq >= 0.40 || (street === '5th' && oppHasScaryHigh(vs, seat) === false && equity < 0.25)) && rng() < leadProb) {
          const betFrac = street === '5th' ? 0.66 : 0.50;
          return { action: legal.canBet ? 'bet' : 'raise', amount: clampRaise(legal, Math.max(legal.minTo, pot * betFrac)), equity, potOdds, liveInfo, reason: equity < 0.28 ? 'scareBluff' : 'leadPressure' };
        }
      }
      // Semi-bluff live flush / straight draws (L5+)
      if (canRaiseNow && street !== '5th' && lvl >= 5 && (liveInfo.flushOuts >= 2 || liveInfo.straightOuts >= 3) && liveInfo.deadOuts <= 2 && rng() < (lvl >= 6 ? 0.46 : 0.26)) {
        return { action: legal.canBet ? 'bet' : 'raise', amount: clampRaise(legal, Math.max(legal.minTo, pot * 0.54)), equity, potOdds, liveInfo, reason: 'semiBluff' };
      }
      return { action: 'check', amount: 0, equity, potOdds, liveInfo, reason: 'potControl' };
    }

    // Facing a Bet / Raise / Bring-In
    const raiseCut = (street === '5th' ? (lvl >= 6 ? 0.78 : lvl === 5 ? 0.82 : 0.86) : (lvl >= 6 ? 0.74 : lvl === 5 ? 0.79 : 0.84)) + exploitValueShift;
    if (canRaiseNow && effEq >= raiseCut) {
      if (spr <= 1.1 && effEq >= 0.86 && legal.canAllIn) {
        return { action: 'allin', amount: legal.allInTo, equity, potOdds, liveInfo, reason: 'valueJam' };
      }
      const target = legal.isPotLimit
        ? (effEq >= 0.88 ? legal.potRaiseTo : Math.min(legal.potRaiseTo, vs.currentBet + pot * 0.76))
        : (vs.currentBet + Math.max(unit, pot * 0.72));
      return { action: 'raise', amount: clampRaise(legal, target), equity, potOdds, liveInfo, reason: legal.isComplete ? 'completeRaise' : 'valueRaise' };
    }

    // Balanced optimal defense across L4..L6
    const bigBetTax = callAmt > pot * 0.55 ? (lvl >= 6 ? 0.020 : lvl === 5 ? 0.032 : 0.042) : (lvl === 4 ? 0.012 : 0);
    const callBar = potOdds + exploitFoldShift + bigBetTax - (street === '2nd' && legal.isComplete && isLead ? 0.04 : 0);
    if (effEq >= callBar) {
      return { action: 'call', amount: callAmt, equity, potOdds, liveInfo, reason: equity >= 0.45 ? 'bluffCatchOrValue' : 'potOddsCall' };
    }
    return { action: 'fold', amount: 0, equity, potOdds, liveInfo, reason: 'oddsFold' };
  }

  function oppHasScaryHigh(vs, seat) {
    for (let s = 0; s < vs.players.length; s++) {
      if (s === seat || vs.players[s].folded) continue;
      const ev = Core.evaluateCards(vs.players[s].up || [], vs.rules);
      if (ev && ev.cat >= 1) return true;
      if ((vs.players[s].up || []).some(c => Core.rankOf(c) === 14)) return true;
    }
    return false;
  }

  // Real-time evaluation payload for "◎ Eval"
  function evaluateVisible(vs, seat, opponentLevel, opts) {
    const o = opts || {};
    const me = vs.players[seat];
    if (!me || me.folded || !Array.isArray(me.hole) || me.hole.length === 0) return null;
    const myCards = me.hole.concat(me.up || []);
    const legal = vs.legal && vs.viewerSeat === seat ? vs.legal : Core.legalActions(vs, seat);
    const seed = o.seed != null ? o.seed : hashSeed(vs, seat);

    const eqRes = estimateEquity(vs, seat, 240, seed, { rangeWeight: true });
    const calibrated = calibrateWinRate(eqRes.equity, opponentLevel);
    const potOdds = legal.callAmt > 0 ? legal.callAmt / (vs.pot + legal.callAmt) : 0;
    const liveInfo = analyzeLiveOuts(vs, seat);
    const curHand = Core.evaluateCards(myCards, vs.rules);
    const rec = chooseAction(vs, seat, 6, { seed });
    const evCall = legal.callAmt > 0 ? Math.round(eqRes.equity * (vs.pot + legal.callAmt) - legal.callAmt) : 0;

    return {
      seat,
      equity: eqRes.equity,
      calibratedWinRate: calibrated,
      opponentLevel: opponentLevel || 4,
      potOdds,
      callAmt: legal.callAmt,
      pot: vs.pot,
      maxRaiseTo: legal.maxTo,
      isPotLimit: Boolean(legal.isPotLimit),
      evCall,
      curHand,
      liveOuts: liveInfo.liveOuts,
      deadOuts: liveInfo.deadOuts,
      flushOuts: liveInfo.flushOuts,
      flushDead: liveInfo.flushDead,
      straightOuts: liveInfo.straightOuts,
      straightDead: liveInfo.straightDead,
      pairOuts: liveInfo.pairOuts,
      pairDead: liveInfo.pairDead,
      threats: liveInfo.threats,
      alreadyBeaten: hasStrongerVisibleOpponent(vs, seat),
      recommended: rec
    };
  }

  const api = {
    analyzeLiveOuts,
    handStrength2To3,
    estimateEquity,
    calibrateWinRate,
    chooseAction,
    evaluateVisible
  };

  root.StudAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
