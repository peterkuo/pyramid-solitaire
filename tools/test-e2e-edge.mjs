// Gate 6: Real Headless Microsoft Edge CDP Dual-Viewport E2E & Button Liveness Audit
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
const userData = mkdtempSync(join(tmpdir(), 'pyramid-edge-'));
const debugPort = 9422 + Math.floor(Math.random() * 350);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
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
  openClients.push(c);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Network.enable');
  try { await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }); } catch { /* ignore */ }
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];

  function watchErrors(client, label) {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') {
        errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
        errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
      }
    });
  }

  // ---- 1. Desktop 1280x800 dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(800);

  const dInfo = await desk.client.eval(`(() => {
    const pane = document.querySelector('.pane-table').getBoundingClientRect();
    const topbar = document.querySelector('.topbar').getBoundingClientRect();
    const side = document.querySelector('.pane-side').getBoundingClientRect();
    const cardBtn = document.querySelector('#pyramidStage .pyr-card-btn');
    const cardW = cardBtn ? Math.round(cardBtn.getBoundingClientRect().width) : 0;
    const tag = document.getElementById('evalStatusTag');
    const dismiss = document.getElementById('resultDismissBtn');
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      cardSvgs: document.querySelectorAll('#pyramidStage svg.pcard-svg').length,
      cardW,
      paneTop: Math.round(pane.top),
      paneHeight: Math.round(pane.height),
      paneWidth: Math.round(pane.width),
      paneRight: Math.round(pane.right),
      topbarTop: Math.round(topbar.top),
      topbarLeft: Math.round(topbar.left),
      sideLeft: Math.round(side.left),
      evalTagName: tag?.tagName,
      dismissTagName: dismiss?.tagName,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      moreAppsHref: document.getElementById('moreAppsLink')?.getAttribute('href'),
      feedbackHref: document.getElementById('feedbackLink')?.getAttribute('href'),
      langInHeader: Boolean(document.querySelector('header #language')),
      langInHelp: Boolean(document.querySelector('#helpDialog #language')),
      helpFirstDialog: document.querySelector('dialog')?.id === 'helpDialog',
      swatchesCount: document.querySelectorAll('#helpShellSwatches .shell-swatch').length
    };
  })()`);
  assert.equal(dInfo.langInHeader, false, 'R100: #language must not stay in header!');
  assert.equal(dInfo.langInHelp, true, 'R100: #language must live inside #helpDialog!');
  assert.equal(dInfo.helpFirstDialog, true, 'R168: #helpDialog must be first <dialog>!');
  assert.equal(dInfo.swatchesCount, 6, 'R163: 6 eye-care swatches required!');
  const darkTone = await desk.client.eval(`(() => {
    document.getElementById('helpDialog').showModal();
    document.querySelector('#helpShellSwatches [data-swatch="pineDark"]').click();
    const tone = document.documentElement.dataset.themeTone;
    document.querySelector('#helpShellSwatches [data-swatch="warm"]').click();
    document.getElementById('helpDialog').close();
    return tone;
  })()`);
  assert.equal(darkTone, 'dark', 'R163: pineDark must set data-theme-tone=dark!');
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, `Desktop horizontal overflow: ${dInfo.overflowPx}px`);
  assert.ok(dInfo.overflowPx <= 0, `Desktop horizontal overflow: ${dInfo.overflowPx}px`);
  assert.equal(dInfo.hasSide, true, 'Desktop dual-pane missing!');
  assert.equal(dInfo.mobileTabsHidden, true, 'Mobile tabs must be hidden on desktop!');
  assert.equal(dInfo.cardSvgs, 28, 'Initial pyramid must render 28 cards');
  assert.ok(Math.abs(dInfo.paneTop - dInfo.topbarTop) <= 2, `Left table must align top with right topbar (pane=${dInfo.paneTop}, topbar=${dInfo.topbarTop})`);
  assert.ok(dInfo.topbarLeft >= dInfo.paneRight - 2, `Topbar must sit inside right sidebar (topbarLeft=${dInfo.topbarLeft}, paneRight=${dInfo.paneRight})`);
  assert.ok(dInfo.paneHeight >= 760, `Left table should span full desktop height (got ${dInfo.paneHeight})`);
  assert.ok(dInfo.paneWidth >= 820, `Left table should take ~65-75% desktop width (got ${dInfo.paneWidth})`);
  assert.ok(dInfo.cardW >= 92, `Desktop pyramid cards should scale up beyond legacy cap (got ${dInfo.cardW}px)`);
  assert.equal(dInfo.evalTagName, 'BUTTON', 'evalStatusTag must be a clickable <button>, not a fake <span> pill');
  assert.equal(dInfo.dismissTagName, 'BUTTON', 'resultDismissBtn must exist as a <button>');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.feedbackHref, /^https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=pyramid-solitaire/);

  // Draw stock card, undo -> forward symmetry
  await desk.client.eval(`document.getElementById('drawBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.PyramidApp.getState().moves`), 1);
  assert.equal(await desk.client.eval(`window.PyramidApp.getState().wasteCount`), 1);
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`window.PyramidApp.getState().moves`), 0);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`window.PyramidApp.getState().moves`), 1);

  // Enable Eval ("◎ 評估") -> recommendations & clickable #evalStatusTag toggle
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(250);
  const recCnt = await desk.client.eval(`document.querySelectorAll('#evalBody .eval-move-item').length`);
  assert.ok(recCnt >= 1, 'Eval must populate recommendations');
  const evalOnCheck = await desk.client.eval(`({
    pressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'),
    hasOn: document.getElementById('evalStatusTag').classList.contains('on'),
    togglePressed: document.getElementById('evalToggleBtn').getAttribute('aria-pressed'),
    text: document.getElementById('evalStatusTag').textContent
  })`);
  assert.equal(evalOnCheck.pressed, 'true');
  assert.equal(evalOnCheck.hasOn, true);
  assert.equal(evalOnCheck.togglePressed, 'true');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(120);
  const evalOffCheck = await desk.client.eval(`({
    pressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'),
    hasOn: document.getElementById('evalStatusTag').classList.contains('on'),
    togglePressed: document.getElementById('evalToggleBtn').getAttribute('aria-pressed'),
    hasEmpty: Boolean(document.querySelector('#evalBody .eval-empty')),
    text: document.getElementById('evalStatusTag').textContent
  })`);
  assert.equal(evalOffCheck.pressed, 'false', 'Clicking evalStatusTag must turn Eval off');
  assert.equal(evalOffCheck.hasOn, false);
  assert.equal(evalOffCheck.togglePressed, 'false');
  assert.equal(evalOffCheck.hasEmpty, true);
  assert.notEqual(evalOffCheck.text, evalOnCheck.text);
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');

  // Share Dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(220);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Mode dialog toggle Reserve & verify reserve slot appears
  await desk.client.eval(`document.getElementById('modeBtn').click()`);
  await wait(120);
  await desk.client.eval(`document.getElementById('rReserve').checked = true; document.getElementById('applyModeBtn').click();`);
  await wait(200);
  assert.equal(await desk.client.eval(`!document.getElementById('reserveCell').hidden`), true, 'Reserve slot must appear when Giza variant enabled');

  // Load pz10-symmetric-crown: verify pointer-events hit-testing on lower half of unlocked upper cards above empty slots
  await desk.client.eval(`window.PyramidApp.loadPuzzle('pz10-symmetric-crown')`);
  await wait(180);
  await desk.client.eval(`document.getElementById('allowSolverToggle').checked = true; document.getElementById('allowSolverToggle').dispatchEvent(new Event('change'));`);
  await wait(200);
  let hitTestDone = null;
  for (let i = 0; i < 16; i++) {
    const won = await desk.client.eval(`window.PyramidApp.getState().won`);
    if (won) break;
    if (!hitTestDone) {
      const ht = await desk.client.eval(`(() => {
        const emptySlots = [...document.querySelectorAll('#pyramidStage .pyr-slot.is-empty')];
        const emptyIsolationOk = emptySlots.every(s => {
          const cs = getComputedStyle(s);
          return cs.pointerEvents === 'none' && cs.zIndex === '0';
        });
        const exposedUpper = [...document.querySelectorAll('#pyramidStage .pyr-card-btn.exposed')].filter(b => {
          const idx = Number(b.dataset.slot.slice(1));
          return idx < 21;
        });
        if (!exposedUpper.length) return null;
        const btn = exposedUpper[exposedUpper.length - 1];
        const rect = btn.getBoundingClientRect();
        const x = rect.left + rect.width * 0.5;
        const y = rect.bottom - rect.height * 0.14;
        const topEl = document.elementFromPoint(x, y);
        return {
          slot: btn.dataset.slot,
          emptyCount: emptySlots.length,
          emptyIsolationOk,
          rowPe: getComputedStyle(btn.closest('.pyr-row-flex')).pointerEvents,
          slotPe: getComputedStyle(btn.closest('.pyr-slot')).pointerEvents,
          hitOk: topEl === btn || btn.contains(topEl),
          hitDesc: topEl ? (topEl.tagName + '#' + topEl.id + '.' + [...topEl.classList].join('.')) : 'null'
        };
      })()`);
      if (ht) {
        assert.equal(ht.emptyIsolationOk, true, 'Empty pyramid slots must have pointer-events:none and z-index:0');
        assert.equal(ht.rowPe, 'none', 'pyr-row-flex must have pointer-events:none');
        assert.equal(ht.slotPe, 'none', 'pyr-slot must have pointer-events:none');
        assert.equal(ht.hitOk, true, `Lower half of unlocked ${ht.slot} blocked by ${ht.hitDesc}`);
        hitTestDone = ht;
      }
    }
    await desk.client.eval(`document.querySelector('#evalBody .eval-move-item')?.click()`);
    await wait(100);
  }
  assert.ok(hitTestDone, 'Must verify hit-testing on at least one unlocked upper pyramid card');
  assert.equal(await desk.client.eval(`window.PyramidApp.getState().won`), true, 'Must win pz10-symmetric-crown via eval moves');
  assert.equal(await desk.client.eval(`!document.getElementById('roundResult').hidden`), true);

  // Dismiss victory overlay via × close button and verify it stays hidden after re-render
  await desk.client.eval(`document.getElementById('resultDismissBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, '× button must close result overlay');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, 'Result overlay must stay dismissed after UI toggle');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(100);

  // Record Export -> Paste Import roundtrip via #ioDialog
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^PYRAMID-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`window.PyramidApp.getState().won`), true);
  await desk.client.eval(`document.getElementById('ioDialog').close()`);

  // Puzzle dialog check (10 items)
  await desk.client.eval(`document.getElementById('puzzleBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#puzzleList .puzzle-item').length`), 10);
  await desk.client.eval(`document.getElementById('puzzleDialog').close()`);

  // Deep link #daily=20261225&r=a.0.r.1
  const dl = await openTab(url + '?lang=zh-TW#daily=20261225&r=a.0.r.1');
  watchErrors(dl.client, 'deeplink');
  await wait(450);
  const dlState = await dl.client.eval(`window.PyramidApp.getState()`);
  assert.equal(dlState.dailyKey, '20261225');
  assert.equal(dlState.rules.winMode, 'all52');
  assert.equal(dlState.rules.redeals, 0);
  assert.equal(dlState.rules.reserve, true);

  // ---- 2. Mobile 390x844 full-viewport 7-row pyramid + 3 tabs + 0px horizontal overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(700);

  const mInfo = await mob.client.eval(`(() => {
    const row6 = [...document.querySelectorAll('#pyramidStage .pyr-row-flex')][6];
    const widths = row6 ? [...row6.querySelectorAll('.pyr-slot')].map(el => Math.round(el.getBoundingClientRect().width)) : [];
    return {
      overflowTable: document.documentElement.scrollWidth - window.innerWidth,
      row6Count: widths.length,
      row6MinW: widths.length ? Math.min(...widths) : 0,
      tabCount: document.querySelectorAll('.mobile-tabs .tab-btn').length
    };
  })()`);
  assert.equal(mInfo.row6Count, 7, 'Row 6 must have 7 cards');
  assert.equal(mInfo.tabCount, 3, 'Mobile must have 3 lightweight tabs');
  assert.ok(mInfo.overflowTable <= 0, `Mobile table overflow: ${mInfo.overflowTable}px`);
  assert.ok(mInfo.row6MinW >= 42, `Mobile row 6 cards too narrow: ${mInfo.row6MinW}px`);

  // Tab switch preserves game state
  await mob.client.eval(`document.getElementById('drawBtn').click()`);
  await wait(120);
  await mob.client.eval(`document.getElementById('tabRecord').click()`);
  await wait(150);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile record tab overflow');
  await mob.client.eval(`document.getElementById('tabEval').click()`);
  await wait(150);
  assert.ok((await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0, 'Mobile eval tab overflow');
  await mob.client.eval(`document.getElementById('tabTable').click()`);
  await wait(150);
  assert.equal(await mob.client.eval(`window.PyramidApp.getState().moves`), 1, 'Tab switch must preserve moves');

  // Extreme RTL (ar) & German (de) zero overflow check on mobile
  for (const lang of ['de', 'ar']) {
    const lt = await openTab(url + '?lang=' + lang);
    watchErrors(lt.client, lang);
    await lt.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await wait(450);
    const ov = await lt.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${lang} overflow: ${ov}px`);
    if (lang === 'ar') assert.equal(await lt.client.eval(`document.documentElement.dir`), 'rtl');
  }

  // Verify standalone offline.html via file://
  const offUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offUrl);
  watchErrors(off.client, 'offline');
  await wait(500);
  assert.equal(await off.client.eval(`document.querySelectorAll('#pyramidStage svg.pcard-svg').length`), 28);
  assert.equal(await off.client.eval(`document.getElementById('moreAppsLink')?.getAttribute('href')`), 'https://peterkuo.github.io/webApps/');
  assert.match(await off.client.eval(`document.getElementById('feedbackLink')?.getAttribute('href')`), /^https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=pyramid-solitaire/);

  assert.equal(errors.length, 0, 'Browser errors:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px (pane=${dInfo.paneWidth}x${dInfo.paneHeight}, cardW=${dInfo.cardW}px, topAligned), hitTest(${hitTestDone.slot})=OK, evalPillToggle=OK, resultDismiss=OK, mobile(390x844)=${mInfo.overflowTable}px (7cols=${mInfo.row6MinW}px, 3tabs), pz10-win=OK, qr-svg=${qrCheck.w}x${qrCheck.h}, reserve/undo/fwd/io/deeplink/de/ar/offline=OK, errors=0`);
} catch (err) {
  console.error('FAIL e2e-edge:', err?.stack || err);
  process.exitCode = 1;
} finally {
  for (const c of openClients) c.close();
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  try { server.closeAllConnections?.(); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
}
