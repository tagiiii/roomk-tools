// 大富豪の E2E の土台（隔離エミュレーター）。本番の Firebase には接続しない。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadRules } = require('../load-rules.cjs');

// 検証用の写しと画面の写真は、リポジトリの外（DF_WORK）に置く
const WORK = process.env.DF_WORK;
if (!WORK) throw new Error('DF_WORK（作業フォルダ）を指定してね。README.md を参照');
const SITE = path.join(WORK, 'site');
const OUT = path.join(WORK, 'out');
const PORT = Number(process.env.E2E_PORT || 6681);
const BASE = `http://127.0.0.1:${PORT}/daifugo/`;
const DB = 'http://127.0.0.1:9682';
const NS = 'demo-roomk-df';
const ROOMS = 'daifugo_rooms';
fs.mkdirSync(OUT, { recursive: true });

const T = { pass: 0, failures: [], violations: [] };
function check(label, cond, detail) {
  if (cond) { T.pass += 1; return; }
  T.failures.push(label);
  console.log('  NG ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png' };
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

async function rest(method, p, body) {
  const res = await fetch(`${DB}/${p}.json?ns=${NS}`, {
    method,
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json();
}
const roomOf = (code) => rest('GET', ROOMS + '/' + code);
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
async function launch() { await loadRules(DB, NS); browser = await chromium.launch({ channel: 'chrome' }); return browser; }
async function newContext(label, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1100, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (isProd(host)) { T.violations.push(label + ' http ' + route.request().url()); return route.abort(); }
    return route.continue();
  });
  return context;
}
async function newPage(context, label) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    // 音を鳴らす部品が作られた回数を数える（効果音ははじめは切。入にしない限り作られない。2026-11-13）
    window.__audioMade = 0;
    ['AudioContext', 'webkitAudioContext', 'Audio'].forEach((name) => {
      const Original = window[name];
      if (!Original) return;
      window[name] = function (...args) { window.__audioMade += 1; return new Original(...args); };
    });
  });
  const client = { label, context, page, errors: [] };
  page.on('websocket', (ws) => {
    const host = new URL(ws.url()).hostname;
    if (host !== '127.0.0.1') T.violations.push(label + ' ws ' + ws.url());
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = (msg.location() || {}).url || '';
    if (/favicon\.ico$/.test(url)) return;
    // 通信を切る検証の間は、Chrome が接続の失敗を出す（想定どおり）
    if (client.offlineOk && /ERR_INTERNET_DISCONNECTED|WebSocket/.test(msg.text())) return;
    // 通信が切れたあとのエミュレーターのロングポーリング（.lp）が出す。アプリの不具合ではない
    if (/Permissions policy violation: unload/.test(msg.text()) && /\/\.lp\?/.test(url)) return;
    client.errors.push(msg.text() + ' @ ' + url);
  });
  page.on('pageerror', (err) => client.errors.push('pageerror: ' + err.message));
  page.on('dialog', (d) => d.accept());
  // ホストのたまに使う操作（「そのほかの操作」）と待合室の「くわしい設定」は <details> にたたんである（2026-11-06）。
  // このテストの手順はたたむ前に書いたものなので、操作や表示の確かめの前に、たたんだ欄を開いておく
  const openAll = () => page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; })).catch(() => {});
  for (const m of ['click', 'fill', 'check', 'uncheck', 'selectOption', 'press']) {
    const orig = page[m].bind(page);
    page[m] = async (...args) => { await openAll(); return orig(...args); };
  }
  client.openAll = openAll;
  clients.push(client);
  return client;
}
async function newClient(label, opts = {}) {
  return newPage(await newContext(label, opts), label);
}

async function open(c, query = '') {
  await c.page.goto(BASE + query);
  await c.page.waitForFunction(() => window.RoomkRTDB && window.__EMU__ && document.querySelector('.df-screen.active'));
  const emu = await c.page.evaluate(() => window.__EMU__);
  if (emu.projectId !== NS || !emu.db.includes('127.0.0.1')) throw new Error('emulator gate failed: ' + JSON.stringify(emu));
}

const text = (c, sel) => c.page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
const waitText = (c, sel, part, timeout = 8000) => c.page.waitForFunction(([s, p]) => (document.querySelector(s)?.textContent || '').includes(p), [sel, part], { timeout });
const visible = async (c, sel) => { if (c.openAll) await c.openAll(); return c.page.evaluate((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0; }, sel); };
const waitVisible = async (c, sel, timeout = 8000) => { if (c.openAll) await c.openAll(); return c.page.waitForFunction((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0; }, sel, { timeout }); };
const screen = (c) => c.page.evaluate(() => document.querySelector('.df-screen.active')?.id.replace('screen-', '') ?? null);
const waitScreen = (c, id, timeout = 8000) => c.page.waitForFunction((x) => document.querySelector('.df-screen.active')?.id === 'screen-' + x, id, { timeout });
const overflow = (c) => c.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const stats = (c, item) => c.page.evaluate((x) => (window.__STATS__ || []).filter((s) => s === x).length, item);
// 回数は書き込みが確定したあとに数えるので、画面が先に変わることがある。数が n になるまで少し待つ
async function waitStats(c, item, n, timeout = 3000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if ((await stats(c, item)) === n) return true; await sleep(50); }
  return (await stats(c, item)) === n;
}
const waitToast = (c, part, timeout = 8000) => waitText(c, '#roomk-toast', part, timeout);
const bodyText = (c) => c.page.evaluate(() => document.body.innerText);

// ── ゲームの操作 ──
async function createRoom(c, name) {
  await open(c);
  await c.page.click('#btnGoCreate');
  await c.page.fill('#hostName', name);
  await c.page.click('#btnCreateRoom');
  await waitScreen(c, 'lobby');
  return (await text(c, '#roomCodeLabel')).trim();
}
async function joinRoom(c, name, code, where = 'lobby') {
  await open(c, '?room=' + code);
  await waitScreen(c, 'join');
  await c.page.fill('#guestName', name);
  await c.page.click('#btnJoinRoom');
  await waitScreen(c, where);
}
// あそぶ人の札
const table = (c) => c.page.$$eval('#players .df-player', (xs) => xs.map((x) => ({
  name: x.querySelector('.df-player__name').textContent.replace('（あなた）', ''),
  count: x.querySelector('.df-player__count strong') ? Number(x.querySelector('.df-player__count strong').textContent) : 0,
  turn: x.classList.contains('is-turn'),
  tags: Array.from(x.querySelectorAll('.df-tag')).map((t) => t.textContent),
})));
const handOf = (c) => c.page.$$eval('#hand .df-card', (xs) => xs.map((x) => x.dataset.card));
const logText = (c) => c.page.$$eval('#log li', (xs) => xs.map((x) => x.textContent).join('\n'));
const isOver = (c) => visible(c, '#result');

// カード交換で返すカードを選ぶ
async function giveOn(c) {
  if (!(await visible(c, '#actGive'))) return false;
  if (await visible(c, '#btnClearGive')) await c.page.click('#btnClearGive');
  for (const card of await handOf(c)) {
    await c.page.click('#hand .df-card[data-card="' + card + '"]');
    if (await c.page.isEnabled('#btnGive')) { await c.page.click('#btnGive'); return true; }
  }
  return false;
}
// 人の番を1手すすめる（出せるカードを選んで出す。出せなければパス）
async function humanMove(c) {
  if (await giveOn(c)) return 'give';
  if (await visible(c, '#actDiscard')) { await c.page.click('#btnNoDiscard'); return 'discard'; }
  if (!(await visible(c, '#actPlay'))) return null;
  if (await visible(c, '#btnClear')) await c.page.click('#btnClear');
  const n = await c.page.$$eval('#field .df-card', (xs) => xs.length);
  const cards = await c.page.$$eval('#hand .df-card:not(.is-dim)', (xs) => xs.map((x) => x.dataset.card));
  const byRank = {};
  cards.forEach((card) => { const r = card[0] === 'X' ? 'X' : card.slice(1); (byRank[r] = byRank[r] || []).push(card); });
  const tries = n <= 1 ? cards.map((card) => [card]) : Object.values(byRank).filter((g) => g.length >= n).map((g) => g.slice(0, n));
  for (const set of tries) {
    for (const card of set) await c.page.click('#hand .df-card[data-card="' + card + '"]');
    // ジョーカーだけを選ぶと「出す」のかわりに「何として出すか」の選択肢が出る。そのときは「そのまま」で出す
    if (await visible(c, '#actAs') && !(await visible(c, '#btnPlay'))) { await c.page.click('#actAs button >> nth=0'); return 'play'; }
    if (await c.page.isEnabled('#btnPlay')) { await c.page.click('#btnPlay'); return 'play'; }
    await c.page.click('#btnClear');
  }
  if (await c.page.isEnabled('#btnPass')) { await c.page.click('#btnPass'); return 'pass'; }
  return null;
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
  T, check, sleep, startServer, rest, roomOf, roomWhen, launch, newContext, newPage, newClient, open,
  text, waitText, visible, waitVisible, screen, waitScreen, overflow, stats, waitStats, waitToast, bodyText,
  createRoom, joinRoom, table, handOf, logText, isOver, giveOn, humanMove, finishAll,
  BASE, OUT, NS, DB, ROOMS, clients,
};
