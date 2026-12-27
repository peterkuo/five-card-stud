// Gate 6b: Real Headless Edge CDP Dual-Viewport, Button Liveness & Dual-Tab P2P E2E (Five-Card Stud)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'fcs-edge-'));
const debugPort = 9450 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

const openClients = [];

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  openClients.push(c);
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];
  const watchErrors = (client, label) => {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
    });
  };

  // ---- 1. Desktop 1280x800 dual-pane (HK28 4-player default) ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);

  const dInfo = await desk.client.eval(`(() => {
    const tbl = document.querySelector('.pane-table').getBoundingClientRect();
    const top = document.querySelector('.topbar').getBoundingClientRect();
    const side = document.querySelector('.pane-side').getBoundingClientRect();
    const heroCard = document.querySelector('#heroCards svg.pcard-svg')?.getBoundingClientRect();
    const oppCard = document.querySelector('#seatsLayer .seat-stud-cards svg.pcard-svg')?.getBoundingClientRect();
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      overflowY: document.documentElement.scrollHeight > window.innerHeight + 1,
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      tableTop: Math.round(tbl.top),
      topbarTop: Math.round(top.top),
      tableHeight: Math.round(tbl.height),
      tableRight: Math.round(tbl.right),
      topbarLeft: Math.round(top.left),
      sideWidth: Math.round(side.width),
      heroW: Math.round(heroCard?.width || 0),
      oppW: Math.round(oppCard?.width || 0),
      opponents: document.querySelectorAll('#seatsLayer .seat-node').length,
      heroSvg: document.querySelectorAll('#heroCards svg.pcard-svg').length,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      moreAppsHref: document.getElementById('moreAppsLink')?.href,
      fbHref: document.getElementById('feedbackLink')?.href,
      deckMode: window.StudApp.getState().deckMode
    };
  })()`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.overflowY, false, 'Desktop vertical overflow!');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.ok(Math.abs(dInfo.tableTop - dInfo.topbarTop) <= 2, `Desktop left table top (${dInfo.tableTop}) must align with topbar top (${dInfo.topbarTop})`);
  assert.ok(dInfo.tableRight <= dInfo.topbarLeft + 1, `Desktop table (${dInfo.tableRight}) must sit left of topbar (${dInfo.topbarLeft})`);
  assert.ok(dInfo.tableHeight >= 760, `Desktop left table must fill full height, got ${dInfo.tableHeight}px`);
  assert.ok(dInfo.sideWidth >= 306 && dInfo.sideWidth <= 346, `Desktop sidebar width expected 308-344px, got ${dInfo.sideWidth}px`);
  assert.ok(dInfo.heroW >= 64 && dInfo.oppW >= 36, `Desktop cards should scale up nicely (hero=${dInfo.heroW}, opp=${dInfo.oppW})`);
  assert.equal(dInfo.opponents, 3, 'Default 4-player table shows 3 opponents');
  assert.equal(dInfo.heroSvg, 2, 'Initial 2nd street deals 1 hole + 1 upcard');
  assert.equal(dInfo.deckMode, 'hk28');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.fbHref, /^https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=five-card-stud/);
  const r163AndResizer = await desk.client.eval(`(() => {
    const langInHeader = !!document.querySelector('header #language');
    const langInHelp = !!document.querySelector('#helpDialog #language');
    const firstDlgId = document.querySelector('dialog')?.id;
    const resizer = document.getElementById('paneResizer');
    document.querySelector('#helpShellSwatches .shell-swatch[data-swatch="pineDark"]').click();
    const darkTone = document.documentElement.dataset.themeTone;
    const darkCellBg = getComputedStyle(document.querySelector('#trackerMatrix .tm-cell')).backgroundColor;
    document.querySelector('#helpShellSwatches .shell-swatch[data-swatch="warm"]').click();
    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    const widenedVal = Number(resizer.getAttribute('aria-valuenow'));
    resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const resetVal = Number(resizer.getAttribute('aria-valuenow'));
    return { langInHeader, langInHelp, firstDlgId, darkTone, darkCellBg, widenedVal, resetVal, containerType: getComputedStyle(document.getElementById('paneSide')).containerType };
  })()`);
  assert.equal(r163AndResizer.langInHeader, false);
  assert.equal(r163AndResizer.langInHelp, true);
  assert.equal(r163AndResizer.firstDlgId, 'helpDialog');
  assert.equal(r163AndResizer.darkTone, 'dark');
  assert.notEqual(r163AndResizer.darkCellBg, 'rgb(244, 241, 232)');
  assert.ok(r163AndResizer.widenedVal >= 400);
  assert.equal(r163AndResizer.resetVal, 344);
  assert.equal(r163AndResizer.containerType, 'inline-size');

  // Load puzzle p2-hk28-dead-flush -> verify Dead-Card 4x7 matrix marks 28 cells & dead cards!
  await desk.client.eval(`window.StudApp.loadPuzzle('p2-hk28-dead-flush')`);
  await wait(200);
  await desk.client.eval(`document.getElementById('sideTabTracker').click()`);
  await wait(150);
  const tm28 = await desk.client.eval(`({
    totalCells: document.querySelectorAll('#trackerMatrix .tm-cell').length,
    heroSeen: document.querySelectorAll('#trackerMatrix .tm-cell.seen-hero').length,
    deadSeen: document.querySelectorAll('#trackerMatrix .tm-cell.seen-dead').length,
    upSeen: document.querySelectorAll('#trackerMatrix .tm-cell.seen-up').length
  })`);
  assert.equal(tm28.totalCells, 28, 'HK28 Dead-Card Matrix must be 4x7 = 28 cells');
  assert.equal(tm28.heroSeen, 1);
  assert.equal(tm28.deadSeen, 6, 'Two folded players with 3 upcards each = 6 dead cards');
  assert.equal(tm28.upSeen, 6, 'Two active players with 3 upcards each = 6 active upcards');

  // Toggle ◎ Eval -> verify AUTO-SWITCH to eval side tab + localized zh-TW labels & zero raw camelCase!
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(250);
  const evalCheck = await desk.client.eval(`(() => {
    const pill = document.getElementById('evalStatusTag');
    const r = pill.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      sideTab: document.getElementById('paneSide').dataset.sideTab,
      text: document.getElementById('evalBody').textContent,
      pillTag: pill.tagName,
      pillPressed: pill.getAttribute('aria-pressed'),
      pillText: pill.textContent,
      pillHitOk: hit === pill || pill.contains(hit)
    };
  })()`);
  assert.equal(evalCheck.sideTab, 'eval', '◎ Eval must auto-switch to Eval tab');
  assert.equal(evalCheck.pillTag, 'BUTTON', 'evalStatusTag must be a real <button>');
  assert.equal(evalCheck.pillPressed, 'true', 'evalStatusTag must reflect active state');
  assert.equal(evalCheck.pillHitOk, true, 'evalStatusTag must not be obscured');
  assert.match(evalCheck.text, /%/);
  assert.match(evalCheck.text, /活張／死張/);
  assert.doesNotMatch(evalCheck.text, /openTrips|openTwoPair|openPair|flushThreat|aceHigh|highCard|Live \/ Dead Outs/);

  // Click #evalStatusTag directly to toggle OFF and back ON
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'false', 'Clicking #evalStatusTag must turn Eval OFF');
  assert.notEqual(await desk.client.eval(`document.getElementById('evalStatusTag').textContent`), evalCheck.pillText, 'Clicking #evalStatusTag must update its label');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true', 'Clicking #evalStatusTag again must turn Eval back ON');

  // Load puzzle p9-classic52-bringin -> verify 4x13 = 52 cells!
  await desk.client.eval(`window.StudApp.loadPuzzle('p9-classic52-bringin')`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#trackerMatrix .tm-cell').length`), 52, 'Classic 52 matrix must be 4x13 = 52 cells');

  // Share dialog QR <svg> visible check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(200);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Action (Fold p1-hk28-suit-tie) -> × Close button & Summary button after Review -> Reopen -> Undo -> Forward
  await desk.client.eval(`window.StudApp.loadPuzzle('p1-hk28-suit-tie')`);
  await wait(150);
  await desk.client.eval(`document.getElementById('foldBtn').click()`);
  await wait(250);
  assert.equal(await desk.client.eval(`!document.getElementById('handResult').hidden`), true);
  const closeHit = await desk.client.eval(`(() => {
    const b = document.getElementById('resultCloseBtn');
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { tag: b.tagName, ok: hit === b || b.contains(hit) };
  })()`);
  assert.equal(closeHit.tag, 'BUTTON');
  assert.equal(closeHit.ok, true, '#resultCloseBtn must be unobstructed');
  await desk.client.eval(`document.getElementById('resultCloseBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('handResult').hidden`), true, '#resultCloseBtn must dismiss result overlay');
  assert.equal(await desk.client.eval(`!document.getElementById('showResultBtn').hidden`), true);
  await desk.client.eval(`document.getElementById('showResultBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`!document.getElementById('handResult').hidden`), true);
  await desk.client.eval(`document.getElementById('resultReplayBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`!document.getElementById('showResultBtn').hidden`), true);
  await desk.client.eval(`document.getElementById('showResultBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`!document.getElementById('handResult').hidden`), true);
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(150);
  assert.ok((await desk.client.eval(`window.StudApp.getState().redoCount`)) >= 1);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(150);

  // STUD5-RECORD v1 export & paste-import round-trip
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^STUD5-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`document.getElementById('ioDialog').open`), false);

  // Mode dialog empty room code toast & Solo->Pass&Play auto-fills human seats!
  await desk.client.eval(`document.getElementById('modeBtn').click()`);
  await wait(120);
  await desk.client.eval(`document.querySelector('#modeSegRow .seg-btn[data-mode="local"]').click()`);
  await wait(100);
  const humanOpts = await desk.client.eval(`[...document.querySelectorAll('#seatConfigBox select')].filter(s => s.value === 'human').length`);
  assert.ok(humanOpts >= 2, 'Switching Solo -> Pass & Play must auto-populate >= 2 human seats');
  await desk.client.eval(`document.querySelector('#modeSegRow .seg-btn[data-mode="p2p"]').click();`);
  await wait(80);
  assert.match(await desk.client.eval(`document.querySelector('#p2pLobbyBox .p2p-lobby-title')?.textContent || ''`), /連線大廳/);
  await desk.client.eval(`document.getElementById('joinRoomInput').value = ''; document.getElementById('joinRoomBtn').click()`);
  await wait(150);
  assert.ok((await desk.client.eval(`document.getElementById('appToast').textContent`)).length > 0);
  await desk.client.eval(`document.getElementById('modeDialog').close()`);

  // Pass & Play anti-peek curtain hides cards AND tracker hero marks
  await desk.client.eval(`window.StudApp.startPassPlay(3)`);
  await wait(200);
  assert.equal(await desk.client.eval(`!document.getElementById('passCurtain').hidden`), true);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#trackerMatrix .tm-cell.seen-hero').length`), 0, 'Tracker must hide hero card under curtain');
  await desk.client.eval(`document.getElementById('curtainRevealBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('passCurtain').hidden`), true);

  // ---- 2. Mobile 390x844 full-viewport (5-player max 28-card, 0px horizontal overflow across all 4 tabs!) ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(600);
  await mob.client.eval(`window.StudApp.loadPuzzle('p2-hk28-dead-flush')`);
  await wait(200);
  const mTopInfo = await mob.client.eval(`(() => {
    const top = document.querySelector('.topbar').getBoundingClientRect();
    const tbl = document.querySelector('.pane-table').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, topBottom: top.bottom, tblTop: tbl.top };
  })()`);
  const mOv0 = mTopInfo.overflow;
  assert.ok(mOv0 <= 0, `Mobile table overflow: ${mOv0}px`);
  assert.ok(mTopInfo.topBottom <= mTopInfo.tblTop + 1, 'Mobile topbar must stay above table');
  await mob.client.eval(`document.getElementById('betPotBtn').click()`);
  await wait(100);
  const betBefore = await mob.client.eval(`window.StudApp.getState().draftBet`);
  for (const tabId of ['tabTracker', 'tabRecord', 'tabEval', 'tabTable']) {
    await mob.client.eval(`document.getElementById('${tabId}').click()`);
    await wait(120);
    const ov = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${tabId} overflow: ${ov}px`);
  }
  assert.equal(await mob.client.eval(`window.StudApp.getState().draftBet`), betBefore, 'Switching 4 tabs must preserve draftBet');

  // Extreme RTL (ar) and longest word (de) mobile check
  for (const extLang of ['de', 'ar']) {
    const tTab = await openTab(url + '?lang=' + extLang);
    watchErrors(tTab.client, extLang);
    await tTab.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await wait(450);
    const ov = await tTab.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Extreme locale ${extLang} overflow: ${ov}px`);
  }

  // ---- 3. Dual-window same-browser P2P (Host + Guest Mental Poker SRA 28!) ----
  const host = await openTab(url + '?lang=en');
  const guest = await openTab(url + '?lang=en');
  watchErrors(host.client, 'p2p-host');
  watchErrors(guest.client, 'p2p-guest');
  await wait(400);
  await host.client.eval(`window.StudApp.startLocalP2P({ isHost: true, roomCode: 'ST99', role: 'player' })`);
  await wait(500);
  await guest.client.eval(`window.StudApp.startLocalP2P({ isHost: false, roomCode: 'ST99', role: 'player' })`);
  await wait(600);
  const p2pH = await host.client.eval(`window.StudApp.getState()`);
  const p2pG = await guest.client.eval(`window.StudApp.getState()`);
  assert.equal(p2pH.room, 'ST99');
  assert.equal(p2pG.room, 'ST99');
  assert.equal(p2pG.deckMode, 'hk28');
  assert.equal(p2pG.playerCount, 4);

  // ---- 4. Standalone offline.html (file://) smoke ----
  const offlineUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offlineUrl);
  watchErrors(off.client, 'offline');
  await wait(450);
  assert.equal(await off.client.eval(`document.querySelectorAll('#heroCards svg.pcard-svg').length`), 2);

  assert.equal(errors.length, 0, 'Browser errors:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px tableTop=${dInfo.tableTop}/${dInfo.topbarTop} tableH=${dInfo.tableHeight} sideW=${dInfo.sideWidth} cards=${dInfo.heroW}/${dInfo.oppW}, mobile(390x844)=${mOv0}px, de/ar=0px, eval-toggle-btn=OK, result-close-x=OK, 4x7+4x13-matrix=OK, curtain-hides-tracker=OK, qr-svg=${qrCheck.w}x${qrCheck.h}, undo/fwd/io/summary=OK, p2p-dual-tab=OK, offline-file=OK, errors=0`);
} catch (err) {
  console.error('FAIL e2e-edge:', err);
  process.exitCode = 1;
} finally {
  for (const c of openClients) c.close();
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.closeAllConnections?.();
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
}
