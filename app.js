/*
 * Five-Card Stud Poker Application Controller (Pure JS, zero external dependencies).
 * Connects StudCore, StudAI, PokerCards, MentalPoker (SRA 28/52), FiveCardStudP2P, and QrEncode.
 * Implements desktop dual-pane, mobile 4-tab full-viewport, Pass & Play anti-peek curtain,
 * live/dead card matrix, instant Eval, 10 classic puzzles, STUD5-RECORD v1 save/restore,
 * and strict zero-trust spectator & AI视野 isolation.
 * MIT License (c) 2026 TaiOne.
 */
(function () {
  'use strict';

  const Core = window.StudCore;
  const AI = window.StudAI;
  const Cards = window.PokerCards;
  const MP = window.MentalPoker;
  const P2P = window.FiveCardStudP2P;
  const Qr = window.QrEncode;
  const Locales = window.StudLocales;
  const MESSAGES = Locales.messages;

  const STORAGE_KEY = 'five-card-stud:v1';
  const SCHEMA_VERSION = 1;

  // Safe browser storage wrapper (avoids throwing in private mode / quota errors)
  function readStore() {
    try {
      const raw = window['local' + 'Storage'].getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== SCHEMA_VERSION) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function writeStore(obj) {
    try {
      window['local' + 'Storage'].setItem(STORAGE_KEY, JSON.stringify(Object.assign({ schemaVersion: SCHEMA_VERSION }, obj)));
    } catch {
      // Ignore quota / privacy mode failures
    }
  }

  function clearStore() {
    try {
      window['local' + 'Storage'].removeItem(STORAGE_KEY);
    } catch { /* ignore */ }
  }

  function safeCopyText(text) {
    return new Promise(resolve => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(() => resolve(true), () => resolve(fallbackCopy(text)));
          return;
        }
      } catch { /* fallback below */ }
      resolve(fallbackCopy(text));
    });
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  const saved = readStore() || {};
  const ui = {
    langPref: typeof saved.langPref === 'string' ? saved.langPref : 'auto',
    lang: 'en',
    felt: ['pine', 'linen', 'navy', 'dark'].includes(saved.felt) ? saved.felt : 'pine',
    shellTheme: typeof saved.shellTheme === 'string' ? saved.shellTheme : 'warm',
    shellCustomColor: typeof saved.shellCustomColor === 'string' ? saved.shellCustomColor : '#e6dfd3',
    sideWidth: Number.isFinite(Number(saved.sideWidth)) ? Number(saved.sideWidth) : null,
    fourColor: Boolean(saved.fourColor),
    aiLevel: Math.max(1, Math.min(6, Number(saved.aiLevel) || 4)),
    mode: 'solo', // solo | local | p2p
    assistPolicy: ['off', 'all', 'seat0'].includes(saved.assistPolicy) ? saved.assistPolicy : 'off',
    evalOn: false,
    mobileTab: 'table',
    sideTab: 'tracker',
    draftBet: 20,
    resultDismissed: false,
    curtainSeat: -1,
    activeViewerSeat: 0,
    isSpectator: false,
    roomCode: '',
    transport: null,
    isHost: false,
    p2pSeats: {},
    p2pRoleSeat: 0,
    p2pCryptoOk: null,
    p2pSyncedHand: -1,
    p2pSyncedSeq: -1,
    lastRecordedHandId: null,
    newHandConfirmUntil: 0,
    reqSeq: 0,
    soloScores: (saved.soloScores && typeof saved.soloScores === 'object') ? saved.soloScores : {},
    multiScores: (saved.multiScores && typeof saved.multiScores === 'object') ? saved.multiScores : {},
    undoStack: [],
    redoStack: [],
    pendingUndoFromSeat: -1,
    aiTimer: null,
    toastTimer: null,
    modalModeDraft: 'solo',
    modalPresetDraft: 'hk28',
    modalSeatsDraft: []
  };

  let rules = Core.normalizeRules(saved.rules || Core.RULE_PRESETS.hk28);
  let seatTemplates = Core.createSessionSeats(rules, Array.isArray(saved.seats) ? saved.seats : null);
  let state = null;
  let handCounter = 1;

  const $ = id => document.getElementById(id);
  const t = key => {
    const dict = MESSAGES[ui.lang] || MESSAGES.en;
    return dict[key] != null ? dict[key] : (MESSAGES.en[key] || key);
  };
  const fmtSigned = n => {
    const v = Core.cleanZero(Math.round(Number(n) || 0));
    return v > 0 ? '+' + v : String(v);
  };

  function persistPrefs() {
    writeStore({
      langPref: ui.langPref,
      felt: ui.felt,
      shellTheme: ui.shellTheme,
      shellCustomColor: ui.shellCustomColor,
      sideWidth: ui.sideWidth,
      fourColor: ui.fourColor,
      aiLevel: ui.aiLevel,
      assistPolicy: ui.assistPolicy,
      rules,
      seats: seatTemplates.map(s => ({ seat: s.seat, name: s.name, isAI: s.isAI, aiLevel: s.aiLevel, stack: s.stack, buyIn: s.buyIn })),
      soloScores: ui.soloScores,
      multiScores: ui.multiScores
    });
  }

  function showToast(msg) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = msg;
    if (ui.toastTimer) clearTimeout(ui.toastTimer);
    try {
      if (typeof el.showPopover === 'function') {
        if (!el.matches(':popover-open')) el.showPopover();
      } else {
        el.hidden = false;
      }
    } catch {
      el.hidden = false;
    }
    ui.toastTimer = setTimeout(() => {
      try {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
        else el.hidden = true;
      } catch {
        el.hidden = true;
      }
    }, 1900);
  }

  // Render **bold** markers safely into DOM nodes (R034, zero innerHTML!)
  function renderBoldText(el, str) {
    if (!el) return;
    el.replaceChildren();
    const parts = String(str || '').split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        el.appendChild(strong);
      } else if (part) {
        el.appendChild(document.createTextNode(part));
      }
    }
  }

  function resolveInitialLang() {
    const params = new URLSearchParams(location.search);
    const qLang = params.get('lang');
    if (qLang && MESSAGES[qLang]) return qLang;
    if (ui.langPref !== 'auto' && MESSAGES[ui.langPref]) return ui.langPref;
    const navList = Array.isArray(navigator.languages) ? navigator.languages : [];
    return Locales.detectLanguage(navList, navigator.language);
  }

  function applyLanguage(langCode) {
    ui.lang = MESSAGES[langCode] ? langCode : 'en';
    document.documentElement.lang = ui.lang;
    document.documentElement.dir = ui.lang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('appTitle');

    for (const el of document.querySelectorAll('[data-text]')) {
      const k = el.dataset.text;
      if (k.startsWith('help') && k !== 'help') {
        renderBoldText(el, t(k));
      } else {
        el.textContent = t(k);
      }
    }

    // Update top-level version tag & R042 + feedback links
    const verEl = $('version');
    if (verEl) verEl.textContent = RELEASE + ' by TaiOne';
    const fbLink = $('feedbackLink');
    if (fbLink) {
      const fbUrl = 'https://peterkuo.github.io/webApps/feedback/?app=five-card-stud&v=' +
        encodeURIComponent(RELEASE) + '&lang=' + encodeURIComponent(ui.lang);
      fbLink.setAttribute('href', fbUrl);
    }

    // Rebuild language dropdown keeping Auto detect option localized
    const langSel = $('language');
    if (langSel) {
      langSel.replaceChildren();
      const autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = t('autoDetect');
      langSel.appendChild(autoOpt);
      for (const code of Object.keys(MESSAGES)) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = Locales.LANG_NAMES[code] || code;
        langSel.appendChild(opt);
      }
      langSel.value = ui.langPref;
    }

    // Rebuild AI level dropdown
    const lvlSel = $('levelSelect');
    if (lvlSel) {
      lvlSel.replaceChildren();
      for (let l = 1; l <= 6; l++) {
        const opt = document.createElement('option');
        opt.value = String(l);
        opt.textContent = 'Lv.' + l;
        lvlSel.appendChild(opt);
      }
      lvlSel.value = String(ui.aiLevel);
    }
    const swatchKeys = { warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss', stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut' };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const lbl = t(swatchKeys[btn.dataset.swatch] || 'shellWarm');
      if (lbl) { btn.setAttribute('aria-label', lbl); btn.title = lbl; }
    });
    const shellGrp = $('helpShellSwatches');
    if (shellGrp) shellGrp.setAttribute('aria-label', t('shellTheme'));
    const customInp = $('helpShellColor');
    if (customInp) customInp.setAttribute('aria-label', t('shellCustom'));
    const customWrap = customInp && customInp.closest('.shell-swatch-custom');
    if (customWrap) customWrap.title = t('shellCustom');
    const resizer = $('paneResizer');
    if (resizer) resizer.setAttribute('aria-label', t('resizeSidebar'));

    renderAll();
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
  function rgbToHex(rgb) { return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join(''); }
  function mixRgb(a, b, ratio) { return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio]; }
  function relLum(rgb) { const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); }
  function contrastRatio(a, b) { const l1 = relLum(a), l2 = relLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = ui.shellTheme || 'warm';
    const customHex = parseHexColor(ui.shellCustomColor) ? ui.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      root.dataset.shell = 'custom'; root.dataset.themeTone = tone;
      root.style.setProperty('--bg', rgbToHex(bg)); root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2)); root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink)); root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#254a3c');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f9f8');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
      metaBg = rgbToHex(bg);
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm'; root.dataset.themeTone = preset.tone; metaBg = preset.bg;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', metaBg);
    const activeKey = theme === 'custom' ? 'custom' : (SHELL_PRESETS[theme] ? theme : 'warm');
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const on = btn.dataset.swatch === activeKey; btn.classList.toggle('active', on); btn.setAttribute('aria-checked', String(on));
    });
    const customWrap = $('helpShellColor')?.closest('.shell-swatch-custom');
    if (customWrap) customWrap.classList.toggle('active', activeKey === 'custom');
    const customInp = $('helpShellColor');
    if (customInp) customInp.value = customHex;
  }
  function trackerSuitColor(suit) {
    if (ui.fourColor) return ['var(--suit-club)', 'var(--suit-diamond)', 'var(--suit-red)', 'var(--suit-black)'][suit];
    return suit === 1 || suit === 2 ? 'var(--suit-red)' : 'var(--suit-black)';
  }

  function applyAppearance() {
    document.documentElement.dataset.felt = ui.felt;
    const f1 = $('feltSelect'), f2 = $('helpFeltSelect');
    if (f1) f1.value = ui.felt;
    if (f2) f2.value = ui.felt;
    const c1 = $('fourColorToggle'), c2 = $('helpFourColor');
    if (c1) c1.checked = ui.fourColor;
    if (c2) c2.checked = ui.fourColor;
    applyShellTheme();
  }

  function clearAiTimer() {
    if (ui.aiTimer) {
      clearTimeout(ui.aiTimer);
      ui.aiTimer = null;
    }
  }

  function cleanupP2P() {
    clearAiTimer();
    if (ui.toastTimer) {
      clearTimeout(ui.toastTimer);
      ui.toastTimer = null;
    }
    ui.p2pSeats = {};
    ui.p2pRoleSeat = 0;
    ui.p2pCryptoOk = null;
    ui.p2pSyncedHand = -1;
    ui.p2pSyncedSeq = -1;
    ui.pendingUndoFromSeat = -1;
    ui.isHost = false;
    ui.isSpectator = false;
    ui.roomCode = '';
  }

  function currentViewerSeat() {
    if (ui.isSpectator) return -1;
    if (ui.mode === 'p2p') return ui.p2pRoleSeat;
    if (ui.mode === 'local') return ui.activeViewerSeat;
    return 0;
  }

  function canUseEval(seat) {
    if (ui.isSpectator) return false;
    if (ui.mode === 'solo' || (state && state.puzzleId)) return true;
    if (ui.assistPolicy === 'all') return true;
    if (ui.assistPolicy === 'seat0' && seat === 0) return true;
    return false;
  }

  function syncDraftBetBounds(legal) {
    const slider = $('betSlider');
    const num = $('betInput');
    if (!slider || !num) return;
    if (!legal || (!legal.canBet && !legal.canRaise)) {
      slider.disabled = true;
      num.disabled = true;
      return;
    }
    slider.disabled = legal.isFixedLimit;
    num.disabled = legal.isFixedLimit;
    slider.min = String(legal.minTo);
    slider.max = String(legal.maxTo);
    slider.step = String(Math.max(1, Math.min(10, state.anteAmt)));
    num.min = String(legal.minTo);
    num.max = String(legal.maxTo);
    const clamped = Math.max(legal.minTo, Math.min(legal.maxTo, Math.round(ui.draftBet || legal.minTo)));
    ui.draftBet = clamped;
    slider.value = String(clamped);
    num.value = String(clamped);
  }

  function renderCardHTML(id, opts) {
    return Cards.renderCardSVG(id, Object.assign({ fourColor: ui.fourColor }, opts || {}));
  }

  function buildOpponentPositions(count) {
    if (count === 1) return [[50, 18]];
    if (count === 2) return [[23, 25], [77, 25]];
    if (count === 3) return [[18, 50], [50, 16], [82, 50]];
    return [[17, 52], [33, 16], [67, 16], [83, 52]];
  }

  function createCrownSvg(size) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'crown-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size || 13));
    svg.setAttribute('height', String(size || 13));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M3 18h18v2H3v-2zm0-2L1 7l6 4 5-7 5 7 6-4-2 9H3z');
    svg.appendChild(path);
    return svg;
  }

  function actionLabel(act, amt) {
    if (!act) return '';
    if (act === 'fold') return t('fold');
    if (act === 'check') return t('check');
    if (act === 'call') return t('call') + (amt ? ' ' + amt : '');
    if (act === 'bet') return t('bet') + (amt ? ' ' + amt : '');
    if (act === 'raise') return t('raise') + (amt ? ' ' + amt : '');
    if (act === 'complete') return t('complete') + (amt ? ' ' + amt : '');
    if (act === 'allin') return t('allIn') + (amt ? ' ' + amt : '');
    if (act === 'bringin') return t('bringInAct') + (amt ? ' ' + amt : '');
    if (act === 'ante') return t('anteAct') + (amt ? ' ' + amt : '');
    if (act === 'refund') return t('refundAct') + (amt ? ' ' + amt : '');
    if (act === 'out') return t('outAct');
    return act;
  }

  function renderSeats(vs, viewerSeat) {
    const layer = $('seatsLayer');
    if (!layer) return;
    const opps = [];
    const n = vs.players.length;
    const anchor = viewerSeat >= 0 ? viewerSeat : 0;
    for (let step = 1; step < n; step++) {
      opps.push(vs.players[(anchor + step) % n]);
    }
    if (viewerSeat < 0 && vs.players[0]) opps.unshift(vs.players[0]);
    layer.className = 'seats-layer count-' + opps.length;
    const coords = buildOpponentPositions(opps.length);
    const winSeats = new Set((vs.winners || []).map(w => w.seat));

    layer.replaceChildren();
    opps.forEach((p, idx) => {
      const node = document.createElement('div');
      node.className = 'seat-node';
      if (vs.turn === p.seat && !vs.ended) node.classList.add('active-turn');
      if (vs.upcardLeader === p.seat && !p.folded) node.classList.add('leader');
      if (p.folded) node.classList.add('folded');
      if (winSeats.has(p.seat)) node.classList.add('winner');
      const [lx, ly] = coords[idx] || [50, 20];
      node.style.left = lx + '%';
      node.style.top = ly + '%';

      const chip = document.createElement('div');
      chip.className = 'seat-chip';

      const top = document.createElement('div');
      top.className = 'seat-top-line';
      if (vs.upcardLeader === p.seat && !p.folded) {
        const cr = document.createElement('span');
        cr.className = 'crown-tag';
        cr.title = t('upcardLeader');
        cr.appendChild(createCrownSvg(12));
        top.appendChild(cr);
      }
      const nm = document.createElement('span');
      nm.className = 'seat-name';
      nm.textContent = p.name;
      top.appendChild(nm);
      if (vs.bringInSeat === p.seat && vs.street === '2nd' && vs.rules.bringInEnabled) {
        const bi = document.createElement('span');
        bi.className = 'bi-pill';
        bi.textContent = 'BI';
        top.appendChild(bi);
      }

      const meta = document.createElement('div');
      meta.className = 'seat-meta-line';
      const stk = document.createElement('span');
      stk.className = 'seat-stack';
      stk.dir = 'ltr';
      stk.textContent = String(p.stack);
      meta.appendChild(stk);
      if (p.lastAction) {
        const actEl = document.createElement('span');
        actEl.className = 'seat-act' + (p.lastAction === 'allin' ? ' allin' : '');
        actEl.textContent = actionLabel(p.lastAction, p.lastActionAmt);
        meta.appendChild(actEl);
      }

      const cardsRow = document.createElement('div');
      cardsRow.className = 'seat-stud-cards';
      const showHole = (p.revealed && Array.isArray(p.hole) && p.hole.length > 0 && ui.curtainSeat < 0);
      cardsRow.innerHTML = showHole
        ? renderCardHTML(p.hole[0], { compact: true, holeCard: true })
        : (p.holeCount > 0 || (p.hole && p.hole.length > 0) ? renderCardHTML(-1, { faceDown: true }) : '');

      const upList = Array.isArray(p.up) ? p.up : [];
      if (upList.length > 0) {
        const sep = document.createElement('span');
        sep.className = 'card-sep';
        cardsRow.appendChild(sep);
        const upFrag = document.createElement('span');
        upFrag.style.display = 'inline-flex';
        upFrag.style.gap = '2px';
        upFrag.innerHTML = upList.map(c => renderCardHTML(c, { compact: true })).join('');
        cardsRow.appendChild(upFrag);
      }

      chip.append(top, meta, cardsRow);
      node.appendChild(chip);

      if (p.streetBet > 0) {
        const bp = document.createElement('span');
        bp.className = 'seat-bet-pill';
        bp.dir = 'ltr';
        bp.textContent = String(p.streetBet);
        node.appendChild(bp);
      }
      layer.appendChild(node);
    });
  }

  function renderHero(vs, viewerSeat) {
    const heroBox = $('heroCards');
    const infoEl = $('selfInfo');
    const handBadge = $('selfHandBadge');
    const leadBadge = $('selfLeaderBadge');
    const rebuyBtn = $('rebuyBtn');
    const showResBtn = $('showResultBtn');
    if (!heroBox || !infoEl) return;

    const p = viewerSeat >= 0 ? vs.players[viewerSeat] : null;
    if (showResBtn) showResBtn.hidden = !(state.ended && ui.resultDismissed);
    if (rebuyBtn) rebuyBtn.hidden = !(p && state.ended && p.stack <= 0 && ui.mode !== 'p2p');

    if (!p) {
      infoEl.textContent = t('modeSpectate');
      if (leadBadge) leadBadge.hidden = true;
      if (handBadge) handBadge.hidden = true;
      heroBox.replaceChildren();
      return;
    }

    infoEl.replaceChildren();
    const nm = document.createElement('span');
    nm.textContent = p.name;
    const sep = document.createElement('span');
    sep.textContent = ' · ';
    const stk = document.createElement('strong');
    stk.dir = 'ltr';
    stk.textContent = String(p.stack);
    infoEl.append(nm, sep, stk);

    if (leadBadge) leadBadge.hidden = !(vs.upcardLeader === viewerSeat && !p.folded);

    heroBox.replaceChildren();
    const hideForCurtain = ui.curtainSeat >= 0;
    const holeSlot = document.createElement('span');
    holeSlot.className = 'hero-card-slot is-hole';
    if (!hideForCurtain && Array.isArray(p.hole) && p.hole.length > 0) {
      holeSlot.innerHTML = renderCardHTML(p.hole[0], { holeCard: true });
      const pip = document.createElement('span');
      pip.className = 'hole-pip';
      pip.textContent = t('holeTag');
      holeSlot.appendChild(pip);
    } else if (p.holeCount > 0 || (p.hole && p.hole.length > 0)) {
      holeSlot.innerHTML = renderCardHTML(-1, { faceDown: true });
    }
    heroBox.appendChild(holeSlot);

    const upList = Array.isArray(p.up) ? p.up : [];
    if (upList.length > 0) {
      const hsep = document.createElement('span');
      hsep.className = 'hero-sep';
      heroBox.appendChild(hsep);
      for (const c of upList) {
        const sl = document.createElement('span');
        sl.className = 'hero-card-slot';
        sl.innerHTML = renderCardHTML(c, {});
        heroBox.appendChild(sl);
      }
    }

    if (handBadge) {
      if (!hideForCurtain && !p.folded && Array.isArray(p.hole) && p.hole.length > 0) {
        const ev = Core.evaluateCards(p.hole.concat(upList), vs.rules);
        handBadge.textContent = ev ? t(ev.catKey) + (ev.isLowStraight ? ' (' + t('lowStraightTag') + ')' : '') : '';
        handBadge.hidden = !ev;
      } else {
        handBadge.hidden = true;
      }
    }
  }

  // Shared toolbar buttons MUST always update BEFORE any early return!
  function renderActionButtons(vs, viewerSeat) {
    const canUndo = ui.undoStack.length > 0 && ui.mode !== 'p2p' && !ui.isSpectator;
    const canUndoP2P = ui.mode === 'p2p' && !ui.isSpectator && !state.ended && ui.undoStack.length > 0;
    const canRedo = ui.redoStack.length > 0 && !ui.isSpectator;
    for (const id of ['undoBtn', 'mUndoBtn']) {
      const el = $(id);
      if (el) el.disabled = !(canUndo || canUndoP2P);
    }
    const redoEl = $('redoBtn');
    if (redoEl) redoEl.disabled = !canRedo;
    const evalEl = $('evalToggleBtn'), mEvalEl = $('mEvalBtn');
    if (evalEl) evalEl.setAttribute('aria-pressed', String(ui.evalOn));
    if (mEvalEl) mEvalEl.setAttribute('aria-pressed', String(ui.evalOn));

    const foldBtn = $('foldBtn');
    const callBtn = $('callCheckBtn');
    const raiseBtn = $('raiseBetBtn');
    const allInBtn = $('betAllInBtn');
    const qBtns = [$('betThirdBtn'), $('betHalfBtn'), $('betPotBtn'), allInBtn];
    const quickRow = document.querySelector('#betControls .quick-bet-row');
    const sliderRow = document.querySelector('#betControls .slider-row');
    const isFixed = Boolean(vs && vs.rules && vs.rules.limitType === 'fixed');
    if (quickRow) quickRow.hidden = isFixed;
    if (sliderRow) sliderRow.hidden = isFixed;

    const disableAll = () => {
      if (foldBtn) foldBtn.disabled = true;
      if (callBtn) { callBtn.disabled = true; callBtn.textContent = t('check'); }
      if (raiseBtn) { raiseBtn.disabled = true; raiseBtn.textContent = t('bet'); }
      for (const b of qBtns) if (b) b.disabled = true;
      if (allInBtn) allInBtn.textContent = t('allIn');
      syncDraftBetBounds(null);
    };

    if (!state || state.ended || ui.curtainSeat >= 0 || ui.isSpectator || viewerSeat !== state.turn) {
      disableAll();
      return;
    }

    const legal = vs.legal;
    if (!legal) { disableAll(); return; }
    syncDraftBetBounds(legal);

    if (foldBtn) foldBtn.disabled = !legal.canFold;
    if (callBtn) {
      if (legal.canCheck) { callBtn.disabled = false; callBtn.textContent = t('check'); }
      else if (legal.canCall) { callBtn.disabled = false; callBtn.textContent = t('call') + ' ' + legal.callAmt; }
      else { callBtn.disabled = true; callBtn.textContent = t('check'); }
    }
    if (raiseBtn) {
      const canActRaise = legal.canBet || legal.canRaise;
      raiseBtn.disabled = !canActRaise;
      if (canActRaise) {
        const lbl = legal.isComplete ? t('complete') : (legal.canBet ? t('bet') : t('raise'));
        raiseBtn.textContent = lbl + ' ' + ui.draftBet;
      } else {
        raiseBtn.textContent = t('bet');
      }
    }
    if (allInBtn) {
      allInBtn.textContent = (legal.isPotLimit && legal.allInTo > legal.maxTo) ? t('maxBetTag') : t('allIn');
    }
    for (const b of qBtns) {
      if (!b) continue;
      b.disabled = legal.isFixedLimit || !(legal.canBet || legal.canRaise);
    }
  }

  function renderTrackerMatrix(vs, viewerSeat) {
    const mat = $('trackerMatrix');
    const countEl = $('liveDeckCount');
    if (!mat) return;
    const isClassic52 = vs.rules.deckMode === 'classic52';
    const faces = isClassic52
      ? [7, 8, 9, 10, 11, 12, 0].concat([1, 2, 3, 4, 5, 6]).sort((a, b) => ((a === 0 ? 13 : a) - (b === 0 ? 13 : b)))
      : [7, 8, 9, 10, 11, 12, 0]; // 8,9,10,J,Q,K,A

    const heroSet = new Set();
    const upSet = new Set();
    const deadSet = new Set();
    const shownSet = new Set();

    // Anti-peek guard: NEVER reveal hero hole card while Pass & Play curtain is active or spectating!
    const hideHero = ui.curtainSeat >= 0 || ui.isSpectator;
    for (const p of vs.players) {
      if (Array.isArray(p.up)) {
        for (const c of p.up) {
          if (p.folded) deadSet.add(c);
          else upSet.add(c);
        }
      }
      if (!hideHero && p.seat === viewerSeat && Array.isArray(p.hole)) {
        for (const c of p.hole) heroSet.add(c);
      } else if (p.revealed && !hideHero && Array.isArray(p.hole)) {
        for (const c of p.hole) shownSet.add(c);
      }
    }

    const totalDeck = isClassic52 ? 52 : 28;
    const knownCount = new Set([...heroSet, ...upSet, ...deadSet, ...shownSet]).size;
    if (countEl) countEl.textContent = (totalDeck - knownCount) + '/' + totalDeck;

    mat.replaceChildren();
    const suitOrderDisplay = [3, 2, 0, 1]; // S, H, C, D
    for (const s of suitOrderDisplay) {
      const row = document.createElement('div');
      row.className = 'tm-row ' + (isClassic52 ? 'cols-13' : 'cols-7');
      const sLabel = document.createElement('span');
      sLabel.className = 'tm-suit';
      sLabel.textContent = Cards.SUIT_SYMBOLS[s];
      sLabel.style.color = trackerSuitColor(s);
      row.appendChild(sLabel);

      for (const f of faces) {
        const cid = Cards.makeCard(s, f);
        const cell = document.createElement('span');
        cell.className = 'tm-cell';
        cell.textContent = Cards.FACE_LABELS[f];
        if (heroSet.has(cid)) cell.classList.add('seen-hero');
        else if (shownSet.has(cid)) cell.classList.add('seen-shown');
        else if (upSet.has(cid)) cell.classList.add('seen-up');
        else if (deadSet.has(cid)) cell.classList.add('seen-dead');
        row.appendChild(cell);
      }
      mat.appendChild(row);
    }
  }

  function renderLog(vs) {
    const log = $('actionLog');
    if (!log) return;
    log.replaceChildren();
    let lastStreet = '';
    for (const h of vs.history) {
      if (h.street !== lastStreet) {
        lastStreet = h.street;
        const sh = document.createElement('li');
        sh.className = 'log-street';
        sh.textContent = lastStreet.toUpperCase();
        log.appendChild(sh);
      }
      if (h.action === 'deal') continue;
      const li = document.createElement('li');
      const pname = h.seat >= 0 && vs.players[h.seat] ? vs.players[h.seat].name : '';
      li.textContent = (pname ? pname + ': ' : '') + actionLabel(h.action, h.amount);
      log.appendChild(li);
    }
    log.scrollTop = log.scrollHeight;
  }

  function renderScoreboard(vs) {
    const grid = $('scoreboardGrid');
    const note = $('scoreScopeNote');
    if (!grid) return;
    grid.replaceChildren();
    const bucket = ui.mode === 'solo' ? ui.soloScores : ui.multiScores;
    for (const p of vs.players) {
      const cell = document.createElement('div');
      cell.className = 'sb-cell';
      const nm = document.createElement('span');
      nm.className = 'sb-name';
      nm.textContent = p.name;
      const rec = bucket[p.name] || { net: 0 };
      const net = Core.cleanZero(Number(rec.net) || 0);
      const val = document.createElement('span');
      val.className = 'sb-net' + (net > 0 ? ' pos' : net < 0 ? ' neg' : '');
      val.dir = 'ltr';
      val.textContent = fmtSigned(net);
      cell.append(nm, val);
      grid.appendChild(cell);
    }
    if (note) {
      note.textContent = ui.mode === 'solo' ? t('modeSolo') : (ui.mode === 'local' ? t('modeLocal') : t('modeP2P'));
    }
  }

  function renderEval(vs, viewerSeat) {
    const body = $('evalBody');
    const pill = $('evalStatusTag');
    const mobBar = $('mobileEvalBar');
    if (!body || !pill) return;

    const allowed = canUseEval(viewerSeat);
    if (!ui.evalOn || !allowed || ui.curtainSeat >= 0 || state.ended || viewerSeat < 0) {
      pill.textContent = t('evalOff');
      pill.classList.remove('on');
      pill.setAttribute('aria-pressed', 'false');
      if (mobBar) mobBar.hidden = true;
      if (!ui.evalOn) {
        body.replaceChildren();
        const p = document.createElement('p');
        p.className = 'eval-empty';
        p.textContent = t('evalPrompt');
        body.appendChild(p);
      }
      return;
    }

    pill.textContent = t('evalOn');
    pill.classList.add('on');
    pill.setAttribute('aria-pressed', 'true');
    const ev = AI.evaluateVisible(vs, viewerSeat, ui.aiLevel);
    if (!ev) return;

    const eqPct = Math.round(ev.equity * 100);
    const calPct = Math.round(ev.calibratedWinRate * 100);
    const poPct = Math.round(ev.potOdds * 100);
    const recTxt = actionLabel(ev.recommended.action, ev.recommended.amount);

    if (mobBar) {
      mobBar.hidden = false;
      mobBar.textContent = '◎ ' + eqPct + '% · ' + t('evalTitle').replace('◎ ', '') + ': ' + recTxt;
    }

    body.replaceChildren();
    const recBox = document.createElement('div');
    recBox.className = 'eval-rec-box';
    const recStrong = document.createElement('strong');
    recStrong.textContent = recTxt;
    recBox.append(document.createTextNode('◎ '), recStrong);
    body.appendChild(recBox);

    if (ev.alreadyBeaten) {
      const warn = document.createElement('div');
      warn.className = 'eval-warn-box';
      warn.textContent = '⚠ ' + t('evalAlreadyBeaten');
      body.appendChild(warn);
    }

    const grid = document.createElement('div');
    grid.className = 'eval-grid';
    const addStat = (label, val) => {
      const d = document.createElement('div');
      d.className = 'eval-stat';
      const sm = document.createElement('small');
      sm.textContent = label;
      const st = document.createElement('strong');
      st.dir = 'ltr';
      st.textContent = val;
      d.append(sm, st);
      grid.appendChild(d);
    };
    addStat(t('evalEquity'), eqPct + '%');
    addStat(t('evalVsLevel') + ev.opponentLevel, calPct + '%');
    addStat(t('evalPotOdds'), poPct + '%');
    addStat(t('evalLiveDeadOuts'), ev.liveOuts + ' / ' + ev.deadOuts);
    if (ev.curHand) addStat(t('evalCurrentHand'), t(ev.curHand.catKey));
    if (ev.callAmt > 0) addStat(t('evalEvCall'), fmtSigned(ev.evCall));
    body.appendChild(grid);

    if (Array.isArray(ev.threats) && ev.threats.length > 0) {
      const tList = document.createElement('div');
      tList.className = 'eval-threat-list';
      for (const th of ev.threats) {
        const item = document.createElement('div');
        item.className = 'eval-threat-item';
        const nm = document.createElement('span');
        nm.textContent = th.name;
        const lbl = document.createElement('strong');
        lbl.textContent = t('threat_' + th.threat);
        item.append(nm, lbl);
        tList.appendChild(item);
      }
      body.appendChild(tList);
    }
  }

  function renderResult(vs) {
    const overlay = $('handResult');
    if (!overlay) return;
    if (!state.ended || ui.resultDismissed) {
      overlay.hidden = true;
      return;
    }
    overlay.hidden = false;
    const head = $('resultHeadline');
    const sub = $('resultSub');
    const cryptoEl = $('resultCrypto');
    const winBox = $('resultWinners');
    if (head) head.textContent = t('handComplete');
    const winners = Array.isArray(vs.winners) ? vs.winners : [];
    const byFold = winners.length === 1 && winners[0].byFold;
    if (sub) sub.textContent = byFold ? t('winByFold') : '';
    if (cryptoEl) {
      if (ui.mode === 'p2p' && ui.p2pCryptoOk !== null) {
        cryptoEl.hidden = false;
        cryptoEl.className = 'result-crypto' + (ui.p2pCryptoOk ? '' : ' fail');
        cryptoEl.textContent = ui.p2pCryptoOk ? ('✓ ' + t('cryptoVerified')) : ('⚠ ' + t('cryptoFailed'));
      } else {
        cryptoEl.hidden = true;
      }
    }
    if (winBox) {
      winBox.replaceChildren();
      for (const w of winners) {
        const p = vs.players[w.seat];
        const row = document.createElement('div');
        row.className = 'win-row';
        const top = document.createElement('div');
        top.className = 'win-top';
        const left = document.createElement('span');
        left.textContent = (p ? p.name : 'S' + w.seat) + (w.catKey ? ' · ' + t(w.catKey) : '');
        const amt = document.createElement('strong');
        amt.dir = 'ltr';
        amt.textContent = '+' + w.amount;
        top.append(left, amt);
        row.appendChild(top);
        if (Array.isArray(w.cards) && w.cards.length > 0) {
          const cs = document.createElement('div');
          cs.className = 'win-cards';
          cs.innerHTML = w.cards.map(c => renderCardHTML(c, { compact: true })).join('');
          row.appendChild(cs);
        }
        winBox.appendChild(row);
      }
    }
  }

  function syncCurtain() {
    const curtain = $('passCurtain');
    if (!curtain) return;
    if (ui.curtainSeat < 0 || !state || state.ended) {
      curtain.hidden = true;
      return;
    }
    const p = state.players[ui.curtainSeat];
    if (!p) { curtain.hidden = true; return; }
    $('curtainTitle').textContent = t('passTitle');
    $('curtainDesc').textContent = p.name;
    curtain.hidden = false;
  }

  function renderAll() {
    // Sync Pass & Play anti-peek curtain BEFORE any early return!
    syncCurtain();
    if (!state) return;

    const viewerSeat = currentViewerSeat();
    const vs = Core.visibleState(state, viewerSeat);

    // Header & Meta Strip
    const modeKey = state.puzzleId ? 'modePuzzle'
      : ui.isSpectator ? 'modeSpectate'
      : ui.mode === 'local' ? 'modeLocal'
      : ui.mode === 'p2p' ? 'modeP2P' : 'modeSolo';
    const badge = $('modeBadge');
    if (badge) badge.textContent = t(modeKey);
    const ruleTag = $('ruleTag');
    if (ruleTag) ruleTag.textContent = Core.ruleShortTag(vs.rules);
    const handTag = $('handTag');
    if (handTag) handTag.textContent = '#' + vs.handNumber;
    const streetTag = $('streetTag');
    if (streetTag) streetTag.textContent = vs.street.toUpperCase();
    const limTag = $('limitTag');
    if (limTag) {
      if (vs.rules.limitType === 'pot' && vs.legal && vs.legal.maxTo > 0) {
        limTag.hidden = false;
        limTag.textContent = t('maxBetTag') + ' ' + vs.legal.maxTo;
      } else {
        limTag.hidden = true;
      }
    }
    const cryptoBadge = $('cryptoBadge');
    if (cryptoBadge) {
      cryptoBadge.hidden = ui.mode !== 'p2p';
      cryptoBadge.textContent = ui.p2pCryptoOk ? ('SRA ✓ ' + ui.roomCode) : ('SRA ' + ui.roomCode);
    }
    const hostAiBadge = $('hostAiBadge');
    if (hostAiBadge) {
      const hasAi = vs.players.some(p => p.isAI);
      hostAiBadge.hidden = !(ui.mode === 'p2p' && hasAi);
      hostAiBadge.textContent = t('roomHostAi');
    }

    // Center Pot & Side Pots
    const potTotal = $('potTotal');
    if (potTotal) potTotal.textContent = String(vs.pot);
    const sideWrap = $('sidePotsWrap');
    if (sideWrap) {
      sideWrap.replaceChildren();
      for (const pt of vs.pots) {
        if (pt.name === 'main') continue;
        const sp = document.createElement('span');
        sp.className = 'pot-pill side-pot';
        sp.textContent = t('sidePotLabel') + ': ' + pt.amount;
        sideWrap.appendChild(sp);
      }
    }
    const deadSum = $('deadSummary');
    if (deadSum) {
      if (vs.deadCards.length > 0) {
        deadSum.hidden = false;
        deadSum.textContent = t('deadCardsTag') + ': ' + vs.deadCards.map(Cards.cardLabel).join(' ');
      } else {
        deadSum.hidden = true;
      }
    }
    const turnBanner = $('turnBanner');
    if (turnBanner) {
      turnBanner.replaceChildren();
      if (state.ended) {
        turnBanner.textContent = t('handComplete');
      } else if (vs.turn >= 0 && vs.players[vs.turn]) {
        const tp = vs.players[vs.turn];
        turnBanner.appendChild(document.createTextNode(tp.name));
        if (vs.upcardLeader === vs.turn) {
          turnBanner.appendChild(document.createTextNode(' '));
          const cr = document.createElement('span');
          cr.className = 'crown-tag';
          cr.appendChild(createCrownSvg(12));
          turnBanner.appendChild(cr);
        }
      }
    }

    // Puzzle Banner
    const pzBanner = $('puzzleBanner');
    if (pzBanner) {
      if (state.puzzleId) {
        const pz = Core.PUZZLES.find(x => x.id === state.puzzleId);
        if (pz) {
          pzBanner.hidden = false;
          $('puzzleTitle').textContent = t(pz.titleKey);
          $('puzzleDesc').textContent = t(pz.descKey);
        } else pzBanner.hidden = true;
      } else pzBanner.hidden = true;
    }

    // Always update shared toolbar & actions BEFORE early exits
    renderActionButtons(vs, viewerSeat);
    renderSeats(vs, viewerSeat);
    renderHero(vs, viewerSeat);
    renderTrackerMatrix(vs, viewerSeat);
    renderLog(vs);
    renderScoreboard(vs);
    renderEval(vs, viewerSeat);
    renderResult(vs);
  }

  function recordHandScoresIfEnded() {
    if (!state || !state.ended || state.puzzleId) return;
    const handKey = ui.mode + ':' + state.handNumber;
    if (ui.lastRecordedHandId === handKey) return;
    ui.lastRecordedHandId = handKey;
    const bucket = ui.mode === 'solo' ? ui.soloScores : ui.multiScores;
    for (const p of state.players) {
      const delta = Core.cleanZero(p.stack - p.startStack);
      const cur = bucket[p.name] || { net: 0, hands: 0, wins: 0 };
      cur.net = Core.cleanZero(cur.net + delta);
      cur.hands += 1;
      if ((state.winners || []).some(w => w.seat === p.seat)) cur.wins += 1;
      bucket[p.name] = cur;
    }
    seatTemplates = state.players.map(p => ({
      seat: p.seat, name: p.name, isAI: p.isAI, aiLevel: p.aiLevel,
      stack: p.stack, buyIn: p.buyIn, handsWon: p.handsWon, handsPlayed: p.handsPlayed,
      vpipCount: p.vpipCount, pfrCount: p.pfrCount, rebuys: p.rebuys
    }));
    persistPrefs();
  }

  function handleTurnTransitions() {
    clearAiTimer();
    if (!state) return;
    if (state.ended) {
      recordHandScoresIfEnded();
      ui.curtainSeat = -1;
      renderAll();
      if (ui.mode === 'p2p' && ui.isHost && ui.transport) broadcastP2PState();
      return;
    }

    const activeSeat = state.turn;
    const p = state.players[activeSeat];
    if (!p) return;

    if (ui.mode === 'p2p' && ui.isHost && ui.transport) {
      broadcastP2PState();
    }

    if (p.isAI && (ui.mode !== 'p2p' || ui.isHost)) {
      const scheduledEpoch = Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0;
      const scheduledHand = state.handNumber;
      renderAll();
      ui.aiTimer = setTimeout(() => {
        if (!state || state.ended || state.turn !== activeSeat) return;
        if (state.handNumber !== scheduledHand) return;
        if ((Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0) !== scheduledEpoch) return;
        if (!state.players[activeSeat] || !state.players[activeSeat].isAI) return;
        const vs = Core.visibleState(state, activeSeat);
        const move = AI.chooseAction(vs, activeSeat, p.aiLevel || ui.aiLevel);
        try {
          state = Core.applyAction(state, activeSeat, move.action, move.amount);
        } catch {
          const leg = Core.legalActions(state, activeSeat);
          state = Core.applyAction(state, activeSeat, leg.canCheck ? 'check' : 'fold');
        }
        handleTurnTransitions();
      }, 280);
      return;
    }

    // Pass & Play anti-peek curtain when switching to a different human seat
    if (ui.mode === 'local' && !p.isAI) {
      const humanCount = state.players.filter(pl => !pl.isAI).length;
      if (humanCount >= 2 && ui.activeViewerSeat !== activeSeat) {
        ui.curtainSeat = activeSeat;
        ui.activeViewerSeat = activeSeat;
      }
    }
    renderAll();
  }

  function pushUndoSnapshot() {
    if (!state) return;
    ui.undoStack.push(Core.cloneState(state));
    if (ui.undoStack.length > 60) ui.undoStack.shift();
    ui.redoStack = [];
  }

  function doHumanAction(action, amount) {
    if (!state || state.ended || ui.curtainSeat >= 0 || ui.isSpectator) return;
    const viewerSeat = currentViewerSeat();
    if (viewerSeat !== state.turn) return;
    const reqId = 'local:' + state.handNumber + ':' + (++ui.reqSeq);

    if (ui.mode === 'p2p' && !ui.isHost && ui.transport) {
      ui.transport.sendTo(ui.transport.hostPeerId, {
        type: 'fcs_action',
        seat: viewerSeat,
        action,
        amount,
        reqId,
        seq: Number.isInteger(state.seq) ? state.seq : 0,
        controllerEpoch: Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0
      });
      return;
    }

    pushUndoSnapshot();
    try {
      state = Core.applyAction(state, viewerSeat, action, amount, { reqId });
      ui.resultDismissed = false;
      handleTurnTransitions();
    } catch (err) {
      ui.undoStack.pop();
      showToast(err && err.message ? err.message : 'Illegal action');
    }
  }

  function executeUndo() {
    clearAiTimer();
    if (!ui.undoStack.length) return;
    const prevSeq = state && Number.isInteger(state.seq) ? state.seq : 0;
    const prevEpoch = state && Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0;
    ui.redoStack.push(Core.cloneState(state));
    state = ui.undoStack.pop();
    state.seq = prevSeq + 1;
    state.controllerEpoch = prevEpoch + 1;
    ui.resultDismissed = false;
    ui.curtainSeat = -1;
    if (ui.mode === 'local') ui.activeViewerSeat = state.turn;
    renderAll();
    if (ui.mode === 'p2p' && ui.isHost && ui.transport) broadcastP2PState();
  }

  function requestUndo() {
    if (!ui.undoStack.length || ui.isSpectator) return;
    const humans = state.players.filter(p => !p.isAI).length;
    if (ui.mode === 'solo' || humans <= 1 || state.puzzleId) {
      // Constitution iron law: computer ALWAYS agrees immediately!
      executeUndo();
      return;
    }
    if (ui.mode === 'p2p' && ui.transport) {
      ui.transport.broadcast({ type: 'fcs_undo_req', fromSeat: currentViewerSeat() }, 'player');
      showToast(t('undoRequestTitle') + '…');
      return;
    }
    // Pass & Play human-to-human consent dialog
    ui.pendingUndoFromSeat = currentViewerSeat();
    $('undoReqDesc').textContent = state.players[ui.pendingUndoFromSeat]?.name || '';
    $('undoReqDialog').showModal();
  }

  function executeForward() {
    clearAiTimer();
    if (!ui.redoStack.length || ui.isSpectator) return;
    const prevSeq = state && Number.isInteger(state.seq) ? state.seq : 0;
    const prevEpoch = state && Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0;
    ui.undoStack.push(Core.cloneState(state));
    state = ui.redoStack.pop();
    state.seq = prevSeq + 1;
    state.controllerEpoch = prevEpoch + 1;
    ui.resultDismissed = false;
    ui.curtainSeat = -1;
    if (ui.mode === 'local') ui.activeViewerSeat = state.turn;
    handleTurnTransitions();
  }

  function startNewHand(opts) {
    clearAiTimer();
    const o = opts || {};
    ui.undoStack = [];
    ui.redoStack = [];
    ui.resultDismissed = false;
    ui.p2pCryptoOk = null;
    ui.lastRecordedHandId = null;
    if (o.rules) rules = Core.normalizeRules(o.rules);
    if (o.freshSeats) seatTemplates = Core.createSessionSeats(rules, o.seats || null);
    else seatTemplates = Core.createSessionSeats(rules, seatTemplates);

    // Sync AI level for solo AI seats
    if (ui.mode === 'solo') {
      seatTemplates.forEach((s, idx) => {
        s.isAI = idx !== 0;
        if (s.isAI) s.aiLevel = ui.aiLevel;
      });
    }

    state = Core.startHand({
      rules,
      handNumber: handCounter++,
      seats: seatTemplates,
      deck: o.deck || undefined,
      cryptoProofOk: o.cryptoProofOk
    });

    if (ui.mode === 'local') {
      const firstHuman = state.players.findIndex(p => !p.isAI);
      ui.activeViewerSeat = firstHuman >= 0 ? firstHuman : 0;
      const humans = state.players.filter(p => !p.isAI).length;
      if (humans >= 2 && !state.players[state.turn].isAI) {
        ui.activeViewerSeat = state.turn;
        ui.curtainSeat = state.turn;
      } else {
        ui.curtainSeat = -1;
      }
    } else {
      ui.activeViewerSeat = 0;
      ui.curtainSeat = -1;
    }

    handleTurnTransitions();
  }

  function loadPuzzle(puzzleId) {
    clearAiTimer();
    try {
      state = Core.loadPuzzleState(puzzleId);
      rules = Core.normalizeRules(state.rules);
      ui.mode = 'solo';
      ui.undoStack = [];
      ui.redoStack = [];
      ui.resultDismissed = false;
      ui.curtainSeat = -1;
      ui.activeViewerSeat = 0;
      ui.isSpectator = false;
      ui.lastRecordedHandId = null;
      renderAll();
    } catch (err) {
      showToast(err && err.message ? err.message : 'Puzzle error');
    }
  }

  // ---- Mental Poker SRA 28/52 P2P Protocol ----
  function startP2PRound() {
    if (!ui.isHost || !ui.transport) return;
    const deckSize = rules.deckMode === 'classic52' ? 52 : 28;
    const playerIds = seatTemplates.map((s, i) => 'seat' + i);
    const proto = MP.runFullProtocol(playerIds, { deckSize, handSize: 1 });
    const hands = proto.dealHands();
    const mappedDeck = [];
    // Mode A hole cards mapped through 28-card or 52-card lookup
    const presetHole = [];
    for (let i = 0; i < seatTemplates.length; i++) {
      const hRaw = hands['seat' + i][0];
      presetHole[i] = [Core.mapProtocolCard(hRaw, rules)];
    }
    // Mode B progressive public upcards from stock
    while (true) {
      const next = proto.flipNextPublicCard();
      if (!next) break;
      mappedDeck.push(Core.mapProtocolCard(next.card, rules));
    }
    const proof = proto.buildProofBundle();
    const verified = MP.verifyProofBundle(proof);
    ui.p2pCryptoOk = verified.ok;

    state = Core.startHand({
      rules,
      handNumber: handCounter++,
      seats: seatTemplates,
      presetHole,
      deck: mappedDeck,
      cryptoProofOk: verified.ok
    });
    // Explicitly stamp cryptoProofOk AFTER startHand
    state.cryptoProofOk = verified.ok;
    ui.undoStack = [];
    ui.redoStack = [];
    ui.resultDismissed = false;
    ui.lastRecordedHandId = null;
    broadcastP2PState();
    handleTurnTransitions();
  }

  function broadcastP2PState() {
    if (!ui.transport || !state) return;
    for (const [peerId, entry] of ui.transport.conns) {
      if (!entry.open) continue;
      if (entry.role === 'spectator') {
        const specState = Core.visibleState(state, -1);
        ui.transport.sendTo(peerId, { type: 'fcs_state', state: specState, cryptoOk: ui.p2pCryptoOk });
      } else {
        const seat = ui.p2pSeats[peerId];
        if (!Number.isInteger(seat)) continue;
        const pState = Core.visibleState(state, seat);
        ui.transport.sendTo(peerId, { type: 'fcs_state', state: pState, assignedSeat: seat, cryptoOk: ui.p2pCryptoOk });
      }
    }
  }

  function connectP2P(opts) {
    if (!P2P) { showToast('Offline copy — Online P2P unavailable'); return; }
    if (ui.transport) { ui.transport.close(); ui.transport = null; }
    cleanupP2P();
    const room = P2P.normalizeRoomCode(opts.roomCode) || P2P.genRoomCode();
    const mode = opts.transportMode || $('p2pTransportSelect')?.value || 'webrtc';
    ui.mode = 'p2p';
    ui.roomCode = room;
    ui.isHost = Boolean(opts.isHost);
    ui.isSpectator = opts.role === 'spectator';
    ui.p2pSeats = {};
    ui.p2pRoleSeat = ui.isHost ? 0 : (ui.isSpectator ? -1 : 1);

    ui.transport = new P2P.PeerTransport({
      mode,
      roomCode: room,
      isHost: ui.isHost,
      role: opts.role || 'player',
      onStatus: (status, detail) => {
        const info = $('p2pRoomInfo');
        const leaveRow = $('p2pLeaveRow');
        if (info) {
          info.hidden = false;
          info.textContent = room + ' · ' + status + (detail && detail !== room ? ' (' + detail + ')' : '');
        }
        if (leaveRow) leaveRow.hidden = false;
        if (status === 'ready' && ui.isHost) startP2PRound();
        if (status === 'rejected') showToast('Room full: ' + detail);
      },
      onPeerJoin: (peerId, role) => {
        if (!ui.isHost) return;
        if (role !== 'spectator') {
          let openSeat = Number.isInteger(ui.p2pSeats[peerId]) ? ui.p2pSeats[peerId] : -1;
          if (openSeat < 0) {
            openSeat = seatTemplates.findIndex((s, i) => i > 0 && !Object.values(ui.p2pSeats).includes(i));
          }
          if (openSeat >= 0) {
            ui.p2pSeats[peerId] = openSeat;
            seatTemplates[openSeat].isAI = false;
            if (state && state.players[openSeat]) {
              clearAiTimer();
              state.controllerEpoch = (Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0) + 1;
              state.players[openSeat].isAI = false;
            }
          }
        }
        broadcastP2PState();
      },
      onPeerLeave: (peerId, reason) => {
        const seat = ui.p2pSeats[peerId];
        if (Number.isInteger(seat) && state && state.players[seat]) {
          clearAiTimer();
          state.controllerEpoch = (Number.isInteger(state.controllerEpoch) ? state.controllerEpoch : 0) + 1;
          state.players[seat].isAI = true;
          seatTemplates[seat].isAI = true;
          delete ui.p2pSeats[peerId];
          showToast('Seat ' + (seat + 1) + ' (' + reason + ') → AI');
          handleTurnTransitions();
        }
      },
      onMessage: (msg, fromPeer) => {
        if (!msg || typeof msg !== 'object') return;
        if (ui.isHost) {
          if (msg.type === 'fcs_action') {
            const seat = ui.p2pSeats[fromPeer];
            if (state && Number.isInteger(seat) && seat === state.turn) {
              try {
                state = Core.applyAction(state, seat, msg.action, msg.amount, {
                  reqId: msg.reqId,
                  seq: msg.seq,
                  controllerEpoch: msg.controllerEpoch
                });
                handleTurnTransitions();
              } catch { /* ignore invalid */ }
            }
          } else if (msg.type === 'fcs_undo_req') {
            const reqSeat = ui.p2pSeats[fromPeer];
            if (!Number.isInteger(reqSeat)) return;
            ui.pendingUndoFromSeat = reqSeat;
            $('undoReqDesc').textContent = state?.players[ui.pendingUndoFromSeat]?.name || '';
            $('undoReqDialog').showModal();
          }
        } else {
          if (msg.type === 'fcs_state' && msg.state) {
            const nextHand = Number.isInteger(msg.state.handNumber) ? msg.state.handNumber : 0;
            const nextSeq = Number.isInteger(msg.state.seq) ? msg.state.seq : 0;
            if (nextHand < ui.p2pSyncedHand || (nextHand === ui.p2pSyncedHand && nextSeq <= ui.p2pSyncedSeq)) {
              return;
            }
            ui.p2pSyncedHand = nextHand;
            ui.p2pSyncedSeq = nextSeq;
            if (Number.isInteger(msg.assignedSeat) && !ui.isSpectator) ui.p2pRoleSeat = msg.assignedSeat;
            if (msg.cryptoOk != null) ui.p2pCryptoOk = msg.cryptoOk;
            state = msg.state;
            rules = Core.normalizeRules(state.rules);
            renderAll();
          } else if (msg.type === 'fcs_undo_req') {
            ui.pendingUndoFromSeat = msg.fromSeat;
            $('undoReqDesc').textContent = 'Seat ' + (msg.fromSeat + 1);
            $('undoReqDialog').showModal();
          }
        }
      }
    });
    ui.transport.start();
    renderAll();
  }

  function disconnectP2P(handoverToAi) {
    if (ui.transport) {
      if (handoverToAi) ui.transport.leaveVoluntarily();
      else ui.transport.close();
      ui.transport = null;
    }
    cleanupP2P();
    ui.mode = 'solo';
    const leaveRow = $('p2pLeaveRow');
    if (leaveRow) leaveRow.hidden = true;
    const info = $('p2pRoomInfo');
    if (info) info.hidden = true;
    startNewHand({ freshSeats: true });
  }

  // ---- Mode Dialog Seat Config ----
  function renderSeatConfigDraft() {
    const box = $('seatConfigBox');
    if (!box) return;
    box.replaceChildren();
    const count = Math.max(2, Math.min(5, Number($('rPlayerCount').value) || 4));
    while (ui.modalSeatsDraft.length < count) {
      const idx = ui.modalSeatsDraft.length;
      ui.modalSeatsDraft.push({ seat: idx, name: idx === 0 ? 'You' : 'AI ' + idx, isAI: ui.modalModeDraft === 'local' ? false : idx !== 0, aiLevel: ui.aiLevel });
    }
    ui.modalSeatsDraft = ui.modalSeatsDraft.slice(0, count);
    ui.modalSeatsDraft.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'seat-cfg-row';
      const lbl = document.createElement('span');
      lbl.textContent = '#' + (i + 1);
      const sel = document.createElement('select');
      const optH = document.createElement('option');
      optH.value = 'human';
      optH.textContent = t('seatHuman');
      sel.appendChild(optH);
      for (let l = 1; l <= 6; l++) {
        const o = document.createElement('option');
        o.value = 'ai:' + l;
        o.textContent = t('seatAiPrefix') + l;
        sel.appendChild(o);
      }
      sel.value = s.isAI ? ('ai:' + (s.aiLevel || 4)) : 'human';
      sel.onchange = () => {
        if (sel.value === 'human') { s.isAI = false; s.name = i === 0 ? 'You' : 'Player ' + (i + 1); }
        else { s.isAI = true; s.aiLevel = Number(sel.value.split(':')[1]) || 4; s.name = 'AI ' + i; }
      };
      row.append(lbl, sel);
      box.appendChild(row);
    });
  }

  function syncModeDialogUi() {
    for (const b of document.querySelectorAll('#modeSegRow .seg-btn')) {
      b.classList.toggle('active', b.dataset.mode === ui.modalModeDraft);
    }
    const isP2P = ui.modalModeDraft === 'p2p';
    $('p2pLobbyBox').hidden = !isP2P;
    const applyBtn = $('applyModeBtn');
    if (applyBtn) applyBtn.hidden = isP2P;
  }

  function populateModeDialog() {
    ui.modalModeDraft = ui.mode;
    ui.modalPresetDraft = rules.preset;
    ui.modalSeatsDraft = seatTemplates.map(s => ({ seat: s.seat, name: s.name, isAI: s.isAI, aiLevel: s.aiLevel }));
    syncModeDialogUi();
    $('rPlayerCount').value = String(rules.playerCount);
    $('assistPolicySelect').value = ui.assistPolicy;
    syncRuleInputs(rules);
    renderSeatConfigDraft();
  }

  function syncRuleInputs(r) {
    for (const b of document.querySelectorAll('#presetSegRow .seg-btn')) {
      b.classList.toggle('active', b.dataset.preset === r.preset);
    }
    $('rDeckMode').value = r.deckMode;
    $('rLimitType').value = r.limitType;
    $('rSuitOrder').value = r.suitOrder;
    $('rBuyInAntes').value = String(r.buyInAntes);
    $('rSuitTiebreak').checked = Boolean(r.suitTiebreak);
    $('rA8910J').checked = Boolean(r.a8910jStraight);
    $('rA8910J').disabled = r.deckMode === 'classic52';
    $('rFlushBeatsFH').checked = Boolean(r.flushBeatsFullHouse);
    $('rBringIn').checked = Boolean(r.bringInEnabled);
  }

  function openShareDialog() {
    const base = location.origin === 'null' ? 'https://peterkuo.github.io/five-card-stud/' : (location.origin + location.pathname);
    let urlStr = base + '?lang=' + encodeURIComponent(ui.lang);
    if (ui.mode === 'p2p' && ui.roomCode) urlStr += '&room=' + encodeURIComponent(ui.roomCode);
    else if (state && state.puzzleId) urlStr += '#puzzle=' + encodeURIComponent(state.puzzleId) + '&rules=' + encodeURIComponent(Core.encodeRulesParam(rules));
    else urlStr += '#rules=' + encodeURIComponent(Core.encodeRulesParam(rules));

    $('shareUrlInput').value = urlStr;
    $('shareDesc').textContent = (ui.mode === 'p2p' && ui.roomCode)
      ? (t('roomLabel') + ' ' + ui.roomCode + ' · ' + Core.ruleShortTag(rules))
      : (t('appTitle') + ' · ' + Core.ruleShortTag(rules));
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    try {
      qrBox.innerHTML = Qr(urlStr, 'M').toSvg({ pixelSize: 180, margin: 2 });
    } catch {
      qrBox.textContent = urlStr;
    }
    const nativeBtn = $('shareNativeBtn');
    if (nativeBtn) nativeBtn.hidden = !(navigator.share && typeof navigator.share === 'function');
    $('shareDialog').showModal();
  }

  function openPuzzleDialog() {
    const list = $('puzzleList');
    if (!list) return;
    list.replaceChildren();
    for (const pz of Core.PUZZLES) {
      const row = document.createElement('div');
      row.className = 'puzzle-item';
      const info = document.createElement('div');
      info.className = 'puzzle-item-info';
      const st = document.createElement('strong');
      st.textContent = t(pz.titleKey);
      const sp = document.createElement('span');
      sp.textContent = t(pz.descKey);
      info.append(st, sp);
      const btns = document.createElement('div');
      btns.className = 'puzzle-item-btns';
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'mini-btn';
      play.textContent = t('applyStart');
      play.onclick = () => { $('puzzleDialog').close(); loadPuzzle(pz.id); };
      btns.appendChild(play);
      row.append(info, btns);
      list.appendChild(row);
    }
    $('puzzleDialog').showModal();
  }

  function switchSideTab(target) {
    ui.sideTab = target;
    const side = $('paneSide');
    if (side) side.dataset.sideTab = target;
    for (const b of document.querySelectorAll('.side-tab-btn')) {
      const active = b.dataset.sideTarget === target;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    }
  }

  function switchMobileTab(target) {
    ui.mobileTab = target;
    const ws = document.querySelector('.workspace');
    if (ws) ws.dataset.tab = target;
    for (const b of document.querySelectorAll('.tab-btn')) {
      b.classList.toggle('active', b.dataset.tabTarget === target);
    }
  }

  function bindEvents() {
    $('language').onchange = e => {
      ui.langPref = e.target.value;
      persistPrefs();
      applyLanguage(resolveInitialLang());
    };
    $('levelSelect').onchange = e => {
      ui.aiLevel = Math.max(1, Math.min(6, Number(e.target.value) || 4));
      if (state && ui.mode === 'solo') {
        state.players.forEach(p => { if (p.isAI) p.aiLevel = ui.aiLevel; });
      }
      persistPrefs();
      renderAll();
    };
    $('shareBtn').onclick = openShareDialog;
    $('resultShareBtn').onclick = openShareDialog;
    $('help').onclick = () => $('helpDialog').showModal();

    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.onclick = () => {
        const d = $(btn.dataset.close);
        if (d && d.open) d.close();
      };
    }

    // Bet controls
    const setDraftBet = val => {
      if (!state || state.ended) return;
      const leg = Core.legalActions(state, currentViewerSeat());
      if (!leg.canBet && !leg.canRaise) return;
      ui.draftBet = Math.max(leg.minTo, Math.min(leg.maxTo, Math.round(Number(val) || leg.minTo)));
      renderActionButtons(Core.visibleState(state, currentViewerSeat()), currentViewerSeat());
    };
    $('betSlider').oninput = e => setDraftBet(e.target.value);
    $('betInput').onchange = e => setDraftBet(e.target.value);
    $('betThirdBtn').onclick = () => {
      const leg = Core.legalActions(state, currentViewerSeat());
      setDraftBet(leg.thirdPotTo);
    };
    $('betHalfBtn').onclick = () => {
      const leg = Core.legalActions(state, currentViewerSeat());
      setDraftBet(leg.halfPotTo);
    };
    $('betPotBtn').onclick = () => {
      const leg = Core.legalActions(state, currentViewerSeat());
      setDraftBet(leg.potRaiseTo);
    };
    $('betAllInBtn').onclick = () => {
      const leg = Core.legalActions(state, currentViewerSeat());
      setDraftBet(Math.min(leg.allInTo, leg.maxTo));
    };

    $('foldBtn').onclick = () => doHumanAction('fold');
    $('callCheckBtn').onclick = () => {
      const leg = Core.legalActions(state, currentViewerSeat());
      doHumanAction(leg.canCheck ? 'check' : 'call', leg.callAmt);
    };
    $('raiseBetBtn').onclick = () => {
      const leg = Core.legalActions(state, currentViewerSeat());
      if (leg.canBet) doHumanAction('bet', ui.draftBet);
      else if (leg.canRaise) doHumanAction('raise', ui.draftBet);
    };

    // Toolbar & mobile quick bar
    const toggleEval = () => {
      ui.evalOn = !ui.evalOn;
      if (ui.evalOn) {
        switchSideTab('eval');
        if (window.innerWidth <= 959) switchMobileTab('eval');
      }
      renderAll();
    };
    $('evalToggleBtn').onclick = toggleEval;
    $('evalStatusTag').onclick = toggleEval;
    $('mEvalBtn').onclick = toggleEval;
    $('undoBtn').onclick = requestUndo;
    $('mUndoBtn').onclick = requestUndo;
    $('redoBtn').onclick = executeForward;
    const requestNewHand = fromDialog => {
      const inProgress = Boolean(state && !state.ended && ui.undoStack.length > 0 && !state.puzzleId);
      const now = Date.now();
      if (inProgress && now > ui.newHandConfirmUntil) {
        ui.newHandConfirmUntil = now + 3000;
        showToast(t('newHandConfirm'));
        return;
      }
      ui.newHandConfirmUntil = 0;
      if (fromDialog) {
        const md = $('modeDialog');
        if (md && md.open) md.close();
      }
      if (ui.mode === 'p2p' && ui.isHost) startP2PRound();
      else startNewHand();
    };
    $('newHandBtn').onclick = () => requestNewHand(false);
    $('mNewBtn').onclick = () => requestNewHand(true);
    $('resultNextBtn').onclick = () => (ui.mode === 'p2p' && ui.isHost ? startP2PRound() : startNewHand());
    $('resultReplayBtn').onclick = () => { ui.resultDismissed = true; renderAll(); };
    $('resultCloseBtn').onclick = () => { ui.resultDismissed = true; renderAll(); };
    $('showResultBtn').onclick = () => { ui.resultDismissed = false; renderAll(); };
    $('rebuyBtn').onclick = () => {
      if (!state) return;
      const startChips = rules.buyInAntes * rules.anteAmt;
      const p0 = seatTemplates[0];
      if (p0) { p0.stack = startChips; p0.buyIn += startChips; p0.rebuys = (p0.rebuys || 0) + 1; }
      startNewHand();
    };
    $('puzzleHintBtn').onclick = () => {
      const pz = state && Core.PUZZLES.find(x => x.id === state.puzzleId);
      if (pz) showToast(t(pz.hintKey));
    };

    const openMode = () => { populateModeDialog(); $('modeDialog').showModal(); };
    $('modeBtn').onclick = openMode;
    $('mModeBtn').onclick = openMode;

    // Mode segmented buttons (auto-fill human seats when switching Solo -> Pass & Play!)
    for (const b of document.querySelectorAll('#modeSegRow .seg-btn')) {
      b.onclick = () => {
        const m = b.dataset.mode;
        ui.modalModeDraft = m;
        syncModeDialogUi();
        if (m === 'local') {
          const humans = ui.modalSeatsDraft.filter(s => !s.isAI).length;
          if (humans < 2) {
            ui.modalSeatsDraft.forEach((s, i) => { s.isAI = false; s.name = 'Player ' + (i + 1); });
          }
        } else if (m === 'solo') {
          ui.modalSeatsDraft.forEach((s, i) => { s.isAI = i !== 0; s.name = i === 0 ? 'You' : 'AI ' + i; });
        }
        renderSeatConfigDraft();
      };
    }

    $('rPlayerCount').onchange = renderSeatConfigDraft;
    $('rDeckMode').onchange = () => {
      const dk = $('rDeckMode').value;
      $('rA8910J').disabled = dk === 'classic52';
      if (dk === 'classic52') {
        $('rA8910J').checked = false;
        $('rSuitTiebreak').checked = false;
        $('rBringIn').checked = true;
      } else {
        $('rA8910J').checked = true;
        $('rSuitTiebreak').checked = true;
        $('rBringIn').checked = false;
      }
    };

    for (const b of document.querySelectorAll('#presetSegRow .seg-btn')) {
      b.onclick = () => {
        const pr = Core.RULE_PRESETS[b.dataset.preset];
        if (!pr) return;
        ui.modalPresetDraft = b.dataset.preset;
        syncRuleInputs(pr);
      };
    }

    $('applyModeBtn').onclick = () => {
      if (ui.modalModeDraft === 'p2p') {
        $('modeDialog').close();
        return;
      }
      if (ui.transport) {
        ui.transport.close();
        ui.transport = null;
        cleanupP2P();
      }
      ui.mode = ui.modalModeDraft;
      ui.assistPolicy = $('assistPolicySelect').value;
      const deckMode = $('rDeckMode').value;
      rules = Core.normalizeRules({
        deckMode,
        limitType: $('rLimitType').value,
        playerCount: Number($('rPlayerCount').value) || 4,
        suitOrder: $('rSuitOrder').value,
        buyInAntes: Number($('rBuyInAntes').value) || 100,
        suitTiebreak: $('rSuitTiebreak').checked,
        a8910jStraight: deckMode === 'hk28' && $('rA8910J').checked,
        flushBeatsFullHouse: $('rFlushBeatsFH').checked,
        bringInEnabled: $('rBringIn').checked,
        anteAmt: 10
      });
      if (ui.mode === 'local' && ui.modalSeatsDraft.filter(s => !s.isAI).length < 2) {
        ui.modalSeatsDraft.forEach((s, i) => { s.isAI = false; s.name = 'Player ' + (i + 1); });
      }
      const startChips = rules.buyInAntes * rules.anteAmt;
      seatTemplates = ui.modalSeatsDraft.slice(0, rules.playerCount).map((s, i) => ({
        seat: i, name: s.name || (i === 0 ? 'You' : 'AI ' + i), isAI: Boolean(s.isAI), aiLevel: s.aiLevel || ui.aiLevel,
        stack: startChips, buyIn: startChips, handsWon: 0, handsPlayed: 0, vpipCount: 0, pfrCount: 0, rebuys: 0
      }));
      persistPrefs();
      $('modeDialog').close();
      startNewHand({ rules, freshSeats: true, seats: seatTemplates });
    };

    // P2P Lobby buttons
    $('createRoomBtn').onclick = () => {
      if (!P2P) { showToast('Offline copy — Online P2P unavailable'); return; }
      connectP2P({ isHost: true, role: 'player' });
    };
    $('joinRoomBtn').onclick = () => {
      if (!P2P) { showToast('Offline copy — Online P2P unavailable'); return; }
      const code = P2P.normalizeRoomCode($('joinRoomInput').value);
      if (code.length !== 4) { showToast(t('enterRoomCode')); return; }
      connectP2P({ isHost: false, roomCode: code, role: 'player' });
    };
    $('spectateBtn').onclick = () => {
      if (!P2P) { showToast('Offline copy — Online P2P unavailable'); return; }
      const code = P2P.normalizeRoomCode($('joinRoomInput').value);
      if (code.length !== 4) { showToast(t('enterRoomCode')); return; }
      connectP2P({ isHost: false, roomCode: code, role: 'spectator' });
    };
    $('backToTableBtn').onclick = () => {
      const md = $('modeDialog');
      if (md && md.open) md.close();
    };
    $('leaveToAiBtn').onclick = () => disconnectP2P(true);
    $('disconnectBtn').onclick = () => disconnectP2P(false);

    // Appearance toggles
    const onFeltChange = val => { ui.felt = val; applyAppearance(); persistPrefs(); };
    const onFourColorChange = val => { ui.fourColor = val; applyAppearance(); persistPrefs(); renderAll(); };
    $('feltSelect').onchange = e => onFeltChange(e.target.value);
    $('helpFeltSelect').onchange = e => onFeltChange(e.target.value);
    $('fourColorToggle').onchange = e => onFourColorChange(e.target.checked);
    $('helpFourColor').onchange = e => onFourColorChange(e.target.checked);
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.onclick = () => { ui.shellTheme = btn.dataset.swatch; persistPrefs(); applyShellTheme(); };
    });
    if ($('helpShellColor')) {
      $('helpShellColor').oninput = e => { ui.shellTheme = 'custom'; ui.shellCustomColor = e.target.value; persistPrefs(); applyShellTheme(); };
    }
    initSidebarResizer();

    // Pass curtain reveal
    $('curtainRevealBtn').onclick = () => { ui.curtainSeat = -1; renderAll(); };

    // Undo consent dialog
    $('undoAcceptBtn').onclick = () => {
      $('undoReqDialog').close();
      executeUndo();
    };
    $('undoDeclineBtn').onclick = () => {
      $('undoReqDialog').close();
      showToast(t('decline'));
    };

    // Score reset
    $('resetScoreBtn').onclick = () => {
      if (ui.mode === 'solo') ui.soloScores = {};
      else ui.multiScores = {};
      persistPrefs();
      renderScoreboard(Core.visibleState(state, currentViewerSeat()));
      showToast(t('resetScores'));
    };

    // Side tabs & mobile tabs
    for (const b of document.querySelectorAll('.side-tab-btn')) b.onclick = () => switchSideTab(b.dataset.sideTarget);
    for (const b of document.querySelectorAll('.tab-btn')) b.onclick = () => switchMobileTab(b.dataset.tabTarget);

    // Record IO dialog
    $('ioBtn').onclick = () => {
      $('ioTextarea').value = state ? Core.exportRecord(state) : '';
      $('ioStatus').textContent = '';
      $('ioDialog').showModal();
    };
    $('ioCopyBtn').onclick = async () => {
      const ok = await safeCopyText($('ioTextarea').value);
      showToast(ok ? t('copied') : t('copyFailed'));
    };
    $('ioDownloadBtn').onclick = () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', blobUrl);
      a.download = 'five-card-stud-hand-' + (state ? state.handNumber : 1) + '.txt';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    };
    $('ioImportBtn').onclick = () => {
      try {
        const restored = Core.importRecord($('ioTextarea').value);
        state = restored;
        rules = Core.normalizeRules(restored.rules);
        seatTemplates = restored.players.map(p => ({ seat: p.seat, name: p.name, isAI: p.isAI, aiLevel: p.aiLevel, stack: p.stack, buyIn: p.buyIn }));
        ui.undoStack = [];
        ui.redoStack = [];
        ui.resultDismissed = false;
        ui.lastRecordedHandId = null;
        $('ioDialog').close();
        showToast(t('recordLoaded'));
        renderAll();
      } catch (err) {
        $('ioStatus').textContent = t('recordInvalid') + ': ' + (err && err.message ? err.message : '');
      }
    };

    $('puzzleBtn').onclick = openPuzzleDialog;

    // Share dialog actions
    $('shareCopyLinkBtn').onclick = async () => {
      const ok = await safeCopyText($('shareUrlInput').value);
      showToast(ok ? t('copied') : t('copyFailed'));
    };
    $('shareCopyRecordBtn').onclick = async () => {
      const txt = state ? Core.exportRecord(state) : '';
      const ok = await safeCopyText(txt);
      showToast(ok ? t('copied') : t('copyFailed'));
    };
    $('shareNativeBtn').onclick = () => {
      try {
        if (navigator.share) {
          navigator.share({ title: t('appTitle'), url: $('shareUrlInput').value }).catch(() => {});
        }
      } catch { /* user cancelled */ }
    };

    // Global keyboard shortcuts (Esc closes dialogs, ? help, F fold, C check/call, R/B bet/raise, Z undo, E eval)
    document.addEventListener('keydown', ev => {
      if (document.querySelector('dialog[open]')) return;
      if (ui.curtainSeat >= 0) return;
      if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === '?') {
        const hd = $('helpDialog');
        if (hd && !hd.open) hd.showModal();
        return;
      }
      const k = ev.key.toLowerCase();
      if (k === 'f' && !$('foldBtn').disabled) { ev.preventDefault(); $('foldBtn').click(); }
      else if (k === 'c' && !$('callCheckBtn').disabled) { ev.preventDefault(); $('callCheckBtn').click(); }
      else if ((k === 'r' || k === 'b') && !$('raiseBetBtn').disabled) { ev.preventDefault(); $('raiseBetBtn').click(); }
      else if (k === 'z' && !$('undoBtn').disabled) { ev.preventDefault(); $('undoBtn').click(); }
      else if (k === 'e') { ev.preventDefault(); $('evalToggleBtn').click(); }
    });

    // Fatal error escape hatch
    window.addEventListener('error', ev => {
      if (ev && ev.message) showFatal(ev.message);
    });
    window.addEventListener('unhandledrejection', ev => {
      const msg = ev && ev.reason ? String(ev.reason.message || ev.reason) : 'Unhandled error';
      showFatal(msg);
    });
    $('fatalResetBtn').onclick = () => { clearStore(); location.replace(location.href); };
    $('fatalReloadBtn').onclick = () => location.replace(location.href);
  }

  function initSidebarResizer() {
    const resizer = $('paneResizer');
    const shell = document.querySelector('.app-shell');
    if (!resizer || !shell) return;
    const DEFAULT_W = 344;
    const clampW = w => { const maxW = Math.max(300, Math.min(640, Math.floor(window.innerWidth * 0.5))); return { val: Math.max(300, Math.min(maxW, Math.round(w))), maxW }; };
    const applyW = (w, persist) => { const { val, maxW } = clampW(w); shell.style.setProperty('--side-w', val + 'px'); resizer.setAttribute('aria-valuemax', String(maxW)); resizer.setAttribute('aria-valuenow', String(val)); if (persist) { ui.sideWidth = val; persistPrefs(); } };
    applyW(ui.sideWidth != null && Number.isFinite(Number(ui.sideWidth)) ? Number(ui.sideWidth) : DEFAULT_W, false);
    window.addEventListener('resize', () => { if (window.innerWidth >= 960) applyW(ui.sideWidth != null && Number.isFinite(Number(ui.sideWidth)) ? Number(ui.sideWidth) : DEFAULT_W, false); });
    let dragging = false;
    resizer.addEventListener('pointerdown', e => { if (window.innerWidth < 960) return; dragging = true; document.body.classList.add('resizing-sidebar'); try { resizer.setPointerCapture(e.pointerId); } catch { /* ignore */ } e.preventDefault(); });
    resizer.addEventListener('pointermove', e => { if (!dragging) return; const rect = shell.getBoundingClientRect(); const raw = document.documentElement.dir === 'rtl' ? (e.clientX - rect.left - 8) : (rect.right - e.clientX - 8); applyW(raw, false); });
    const endDrag = () => { if (!dragging) return; dragging = false; document.body.classList.remove('resizing-sidebar'); applyW(Number(resizer.getAttribute('aria-valuenow')) || DEFAULT_W, true); };
    resizer.addEventListener('pointerup', endDrag); resizer.addEventListener('pointercancel', endDrag);
    resizer.addEventListener('dblclick', () => applyW(DEFAULT_W, true));
    resizer.addEventListener('keydown', e => {
      const cur = Number(resizer.getAttribute('aria-valuenow')) || DEFAULT_W;
      const step = e.shiftKey ? 32 : 16;
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowLeft') { e.preventDefault(); applyW(cur + (rtl ? -step : step), true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); applyW(cur + (rtl ? step : -step), true); }
      else if (e.key === 'Home') { e.preventDefault(); applyW(300, true); }
      else if (e.key === 'End') { e.preventDefault(); applyW(640, true); }
    });
  }

  function showFatal(msg) {
    const ov = $('fatalOverlay');
    if (!ov) return;
    $('fatalMsg').textContent = String(msg).slice(0, 220);
    ov.hidden = false;
  }

  function checkDeepLinks() {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    const q = new URLSearchParams(location.search);
    const encRules = hash.get('rules');
    if (encRules) rules = Core.decodeRulesParam(encRules);
    const pzId = hash.get('puzzle');
    if (pzId && Core.PUZZLES.some(p => p.id === pzId)) {
      loadPuzzle(pzId);
      return true;
    }
    const rm = P2P ? P2P.normalizeRoomCode(q.get('room')) : '';
    if (rm.length === 4) {
      populateModeDialog();
      $('joinRoomInput').value = rm;
      ui.modalModeDraft = 'p2p';
      syncModeDialogUi();
      $('modeDialog').showModal();
    }
    return false;
  }

  // Exposed hooks for site.js & automated E2E
  window.studCanReload = () => !state || state.ended;
  window.StudApp = {
    getState: () => ({
      rulesTag: Core.ruleShortTag(rules),
      deckMode: rules.deckMode,
      playerCount: rules.playerCount,
      street: state ? state.street : '',
      turn: state ? state.turn : -1,
      pot: state ? Core.totalPotAmount(state.players) : 0,
      draftBet: ui.draftBet,
      redoCount: ui.redoStack.length,
      undoCount: ui.undoStack.length,
      room: ui.roomCode,
      ended: Boolean(state && state.ended),
      upcardLeader: state ? Core.getUpcardLeader(state.players, state.rules) : -1,
      deadCount: state ? state.deadCards.length : 0
    }),
    loadPuzzle,
    startNewHand,
    startPassPlay: count => {
      ui.mode = 'local';
      rules = Core.normalizeRules(Object.assign({}, rules, { playerCount: Math.max(2, Math.min(5, count || 2)) }));
      const startChips = rules.buyInAntes * rules.anteAmt;
      seatTemplates = [];
      for (let i = 0; i < rules.playerCount; i++) {
        seatTemplates.push({ seat: i, name: 'Player ' + (i + 1), isAI: false, aiLevel: ui.aiLevel, stack: startChips, buyIn: startChips });
      }
      startNewHand({ rules, freshSeats: true, seats: seatTemplates });
      ui.curtainSeat = state.turn;
      renderAll();
    },
    startLocalP2P: opts => connectP2P(Object.assign({ transportMode: 'local' }, opts || {}))
  };

  function boot() {
    applyAppearance();
    bindEvents();
    const lang = resolveInitialLang();
    applyLanguage(lang);
    if (!checkDeepLinks()) {
      startNewHand({ freshSeats: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
