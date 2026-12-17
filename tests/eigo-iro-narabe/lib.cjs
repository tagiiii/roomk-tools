// 英語いろならべの E2E の土台（隔離エミュレーター）。本番の Firebase には接続しない。
// tests/hitomoji-change/lib.cjs と同じ作り。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WORK = process.env.EIN_WORK;
if (!WORK) throw new Error('EIN_WORK（作業フォルダ）を指定してね。README.md を参照');
const SITE = path.join(WORK, 'site');
const OUT = path.join(WORK, 'out');
const PORT = Number(process.env.E2E_PORT || 6521);
const BASE = `http://127.0.0.1:${PORT}/eigo-iro-narabe/`;
const DB = 'http://127.0.0.1:9522';
const NS = 'demo-roomk-ein';
const ROOMS = 'eigoironarabe_rooms';
fs.mkdirSync(OUT, { recursive: true });

const T = { pass: 0, failures: [], violations: [] };
function check(label, cond, detail) {
  if (cond) { T.pass += 1; return; }
  T.failures.push(label);
  console.log('  NG ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
function startServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(SITE, p);
    if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

async function rest(method, p, body, auth = true) {
  const res = await fetch(`${DB}/${p}.json?ns=${NS}`, {
    method,
    headers: Object.assign({ 'Content-Type': 'application/json' }, auth ? { Authorization: 'Bearer owner' } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function loadRules(file) {
  const res = await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: fs.readFileSync(file, 'utf8') });
  return res.ok;
}
const roomOf = async (code) => (await rest('GET', ROOMS + '/' + code)).body;
async function roomWhen(code, fn, timeout = 8000) {
  const until = Date.now() + timeout;
  let room = null;
  while (Date.now() < until) {
    room = await roomOf(code);
    try { if (fn(room)) return room; } catch {}
    await sleep(100);
  }
  return room;
}

function isProd(hostname) {
  return /(^|\.)firebaseio\.com$/.test(hostname) || /(^|\.)firebasedatabase\.app$/.test(hostname)
    || hostname === 'identitytoolkit.googleapis.com' || hostname === 'securetoken.googleapis.com'
    || /(^|\.)firebaseapp\.com$/.test(hostname);
}

let browser;
const clients = [];
async function launch() { browser = await chromium.launch({ channel: 'chrome' }); return browser; }
async function newClient(label, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1100, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (isProd(host)) { T.violations.push(label + ' http ' + route.request().url()); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    // 音を鳴らす部品が作られた回数を数える（このアプリは音を鳴らさない）
    window.__audioMade = 0;
    ['AudioContext', 'webkitAudioContext', 'Audio'].forEach((name) => {
      const Original = window[name];
      if (!Original) return;
      window[name] = function (...args) { window.__audioMade += 1; return new Original(...args); };
    });
  });
  const client = { label, context, page, errors: [], sockets: 0 };
  page.on('websocket', (ws) => {
    client.sockets += 1;
    const host = new URL(ws.url()).hostname;
    if (host !== '127.0.0.1') T.violations.push(label + ' ws ' + ws.url());
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = (msg.location() || {}).url || '';
    if (/favicon\.ico$/.test(url)) return;
    if (client.offlineOk && /ERR_INTERNET_DISCONNECTED|WebSocket/.test(msg.text())) return;
    if (/Permissions policy violation: unload/.test(msg.text()) && /\/\.lp\?/.test(url)) return;
    client.errors.push(msg.text() + ' @ ' + url);
  });
  page.on('pageerror', (err) => client.errors.push('pageerror: ' + err.message));
  clients.push(client);
  return client;
}

async function open(c, query = '') {
  await c.page.goto(BASE + query);
  await c.page.waitForFunction(() => window.RoomkRTDB && window.__EMU__ && window.IroGame && window.IroNet);
  const emu = await c.page.evaluate(() => window.__EMU__);
  if (emu.projectId !== NS || !emu.db.includes('127.0.0.1')) throw new Error('emulator gate failed: ' + JSON.stringify(emu));
}

const text = (c, sel) => c.page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
const waitText = (c, sel, part, timeout = 8000) => c.page.waitForFunction(([s, p]) => (document.querySelector(s)?.textContent || '').includes(p), [sel, part], { timeout });
const isShown = (n) => !!n && !n.closest('[hidden]') && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none';
const visible = (c, sel) => c.page.evaluate((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none'; }, sel);
const waitVisible = (c, sel, timeout = 8000) => c.page.waitForFunction((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none'; }, sel, { timeout });
const waitHidden = (c, sel, timeout = 8000) => c.page.waitForFunction((s) => { const n = document.querySelector(s); return !n || !!n.closest('[hidden]') || n.getClientRects().length === 0 || getComputedStyle(n).display === 'none'; }, sel, { timeout });
const screen = (c) => c.page.evaluate(() => (document.querySelector('.is-screen.active') || {}).id || null);
const waitScreen = (c, id, timeout = 8000) => c.page.waitForFunction((x) => (document.querySelector('.is-screen.active') || {}).id === x, 'screen-' + id, { timeout });
const overflow = (c) => c.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const waitToast = (c, part, timeout = 8000) => c.page.waitForFunction((p) => Array.from(document.querySelectorAll('#toast, #roomk-toast')).some((n) => (n.textContent || '').includes(p)), part, { timeout });

// ── 操作 ──
async function createRoom(c) {
  await open(c);
  await c.page.click('#btnCreateRoom');
  await c.page.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.getElementById('hostCode').textContent.trim()), null, { timeout: 15000 });
  return (await text(c, '#hostCode')).trim();
}
async function joinRoom(c, code) {
  await open(c, '?room=' + code);
  await waitVisible(c, '#connectJoin');
  await c.page.click('#btnJoin');
  await c.page.waitForFunction(() => document.body.dataset.role === 'guest', null, { timeout: 15000 });
}
// ほんとうにドラッグする（マウスを押して、少しずつ動かして、離す）。
// 離す所が画面の外にあるときは、子どもと同じように画面の端で止めて、ページがスクロールするのを待つ
async function drag(c, fromSel, toSel) {
  const from = c.page.locator(fromSel).first();
  const to = c.page.locator(toSel).first();
  await from.waitFor();
  await to.waitFor();
  await from.scrollIntoViewIfNeeded();
  const vh = c.page.viewportSize().height;
  const a = await from.boundingBox();
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  await c.page.mouse.move(ax, ay);
  await c.page.mouse.down();
  await c.page.mouse.move(ax + 8, ay + 8, { steps: 3 });
  let b = await to.boundingBox();
  const inView = (r) => r && r.y + r.height / 2 > 80 && r.y + r.height / 2 < vh - 80;
  if (!inView(b)) {
    const down = b.y > ay;
    await c.page.mouse.move(ax, down ? vh - 8 : 8, { steps: 6 });
    const until = Date.now() + 15000;
    while (!inView(b) && Date.now() < until) {
      await sleep(50);
      b = await to.boundingBox();
    }
  }
  if (!b) throw new Error('drag target missing: ' + toSel);
  await c.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await c.page.mouse.up();
}
const cardSel = (scope, en) => `${scope} .is-card:has(.is-card__en:text-is("${en}"))`;
// ルームの order を読み、正しいカードを席へドラッグして解く（skip: その数だけ残す）
async function solveOrder(c, code, skip = 0) {
  const room = await roomOf(code);
  const o = room.game.order;
  const roles = Object.values(o.roles);
  const cards = Object.values(o.cards);
  for (let k = 0; k < roles.length - skip; k++) {
    const card = cards.find((x) => x.role === roles[k]);
    await drag(c, cardSel('#orderTray', card.en), `#orderSeats .is-seat[data-drop="seat:${k}"]`);
    await roomWhen(code, (r) => Number(Object.values(r.game.order.seats)[k]) >= 0);
  }
  return { roles, cards };
}

async function finishAll(server) {
  for (const c of clients) {
    check('console errors: ' + c.label, c.errors.length === 0, c.errors.slice(0, 5));
    const audio = c.page.isClosed() ? 0 : await c.page.evaluate(() => window.__audioMade || 0).catch(() => 0);
    check('no sound: ' + c.label, audio === 0, audio);
  }
  check('no production access', T.violations.length === 0, T.violations.slice(0, 5));
  console.log(`pass ${T.pass} / fail ${T.failures.length}`);
  await browser.close();
  server.close();
  process.exit(T.failures.length ? 1 : 0);
}

module.exports = {
  T, check, sleep, startServer, rest, loadRules, roomOf, roomWhen, launch, newClient, open,
  text, waitText, isShown, visible, waitVisible, waitHidden, screen, waitScreen, overflow, waitToast,
  createRoom, joinRoom, drag, cardSel, solveOrder, finishAll,
  BASE, OUT, NS, DB, ROOMS, clients, WORK,
};
