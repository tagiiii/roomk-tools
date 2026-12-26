// 在室のたしかめの土台（どのルーム型でも。隔離エミュレーター）。本番の Firebase には接続しない。
// アプリごとの lib.cjs がないものに使う。画面の文字（「ルームを作る」「参加する」）を手がかりに、作成・参加する
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { clickText, joinHere, closeRoom, atTop, startButton, beforeStart, pressStart } = require('./steps.cjs');

// 検証用の写しと画面の写真は、リポジトリの外（RP_WORK）に置く
const WORK = process.env.RP_WORK;
if (!WORK) throw new Error('RP_WORK（作業フォルダ）を指定してね。README.md を参照');
const SITE = path.join(WORK, 'site');
const OUT = path.join(WORK, 'out');
const PORT = Number(process.env.E2E_PORT || 6551);
const APP = process.argv[2];
const BASE = `http://127.0.0.1:${PORT}/${APP}/`;
const DB = 'http://127.0.0.1:9552';
const NS = 'demo-roomk-rp';
// ルームの置き場所は、アプリのコードから読む
const SRC = fs.readdirSync(path.join(__dirname, '..', '..', 'apps', APP)).filter((f) => /\.(js|html)$/.test(f) && f !== 'slides.html')
  .map((f) => fs.readFileSync(path.join(__dirname, '..', '..', 'apps', APP, f), 'utf8')).join('\n');
const ROOMS = [...SRC.matchAll(/['"`\/]([a-z_]+_rooms)\b/g)].map((m) => m[1]).find((r) => r !== 'my_rooms');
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
// oekaki-dengon は、参加者・接続の印を ctl の下に持つ
const roomOf = async (code) => { const room = await rest('GET', ROOMS + '/' + code); return room?.ctl ? { ...room, ...room.ctl } : room; };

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
    if (/(^|\.)jma\.go\.jp$/.test(host)) return route.abort(); // サークルタイムの天気。外の役所のサイトに、検査のたびにたずねない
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
  const client = { label, context, page, errors: [] };
  page.on('websocket', (ws) => {
    if (new URL(ws.url()).hostname !== '127.0.0.1') T.violations.push(label + ' ws ' + ws.url());
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = (msg.location() || {}).url || '';
    if (/favicon\.ico$/.test(url)) return;
    // 通信が切れたあとのエミュレーターのロングポーリング（.lp）が出す。アプリの不具合ではない
    if (/Permissions policy violation: unload/.test(msg.text()) && /\/\.lp\?/.test(url)) return;
    client.errors.push(msg.text() + ' @ ' + url);
  });
  page.on('pageerror', (err) => client.errors.push('pageerror: ' + err.message));
  page.on('dialog', (d) => { client.askedAt = Date.now(); return d.accept(); });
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

// 開いた画面がエミュレーター向けの写しであることを、毎回確かめる
async function gate(c) {
  await c.page.waitForFunction(() => window.RoomkRTDB && window.__EMU__);
  const emu = await c.page.evaluate(() => window.__EMU__);
  if (emu.projectId !== NS || !emu.db.includes('127.0.0.1')) throw new Error('emulator gate failed: ' + JSON.stringify(emu));
}
async function open(c, query = '') {
  await c.page.goto(BASE + query);
  await gate(c);
}

const text = (c, sel) => c.page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
const waitText = (c, sel, part, timeout = 8000) => c.page.waitForFunction(([s, p]) => (document.querySelector(s)?.textContent || '').includes(p), [sel, part], { timeout });
const visible = async (c, sel) => { if (c.openAll) await c.openAll(); return c.page.evaluate((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0; }, sel); };
const waitVisible = async (c, sel, timeout = 8000) => { if (c.openAll) await c.openAll(); return c.page.waitForFunction((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0; }, sel, { timeout }); };
const waitHidden = (c, sel, timeout = 8000) => c.page.waitForFunction((s) => { const n = document.querySelector(s); return !n || !!n.closest('[hidden]') || n.getClientRects().length === 0; }, sel, { timeout });
const overflow = (c) => c.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pressed = (c, sel) => c.page.evaluate((s) => document.querySelector(s)?.getAttribute('aria-pressed') === 'true', sel);
const stats = (c, item) => c.page.evaluate((x) => (window.__STATS__ || []).filter((s) => s === x).length, item);
// 回数は書き込みが確定したあとに数えるので、画面が先に変わることがある。数が n になるまで少し待つ
async function waitStats(c, item, n, timeout = 3000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if ((await stats(c, item)) === n) return true; await sleep(50); }
  return (await stats(c, item)) === n;
}
const waitToast = (c, part, timeout = 8000) => waitText(c, '#roomk-toast', part, timeout);
async function shot(c, name, fullPage = true) {
  await sleep(300);
  await c.page.evaluate(() => getSelection().removeAllRanges());
  await c.page.screenshot({ path: path.join(OUT, name + '.png'), fullPage });
}

// ── ゲームの操作 ──
async function loadRules() {
  // firebase.json のルールは ?ns= に当たらないことがあるので、明示的に読み込ませる（tests/feedback と同じ）
  const rules = fs.readFileSync(path.join(__dirname, '..', '..', 'database.rules.json'), 'utf8');
  const res = await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: rules });
  if (!res.ok) throw new Error('rules load failed ' + res.status);
}
async function fillName(c, name) {
  const id = await c.page.waitForFunction(() => {
    const n = [...document.querySelectorAll('input')].find((x) => /nick|name/i.test(x.id) && x.getClientRects().length);
    return n && n.id;
  }, null, { timeout: 10000 });
  await c.page.fill('#' + (await id.jsonValue()), name);
}
// 画面の文字の手がかり（「ルームを作る」「参加する」と名前の欄）では入れないアプリの、作り方・入り方・出方
const SPECIAL = {
  'eigo-iro-narabe': { // 名前がなく、こどもの席は guest の1つだけ
    create: (c) => c.page.click('#btnCreateRoom'), code: '#hostCode',
    join: (c) => c.page.click('#btnJoin'), joined: (c) => c.page.waitForFunction(() => document.body.dataset.role === 'guest', null, { timeout: 15000 }),
    leave: (c) => c.page.click('#btnLeave'), close: (c) => c.page.click('#btnLeave'), top: () => document.body.dataset.role === 'solo',
  },
  'hiroba-roulette': {
    page: '?host', create: (c) => c.page.evaluate(() => document.getElementById('btnRoom').click()), code: '#roomChipCode',
    join: async (c, name) => { await c.page.fill('#guestName', name); await c.page.click('#btnJoinRoom'); },
    again: async (c, name, code) => { await c.page.fill('#joinCode', code); await c.page.fill('#guestName', name); await c.page.click('#btnJoinRoom'); },
    leave: (c) => c.page.click('#btnGuLeave'), close: (c) => c.page.evaluate(() => document.getElementById('btnCloseRoom').click()), // 画面の大きさによって、ほかの物の下にある
    top: () => ['btnRoom', 'btnJoinRoom'].some((id) => document.getElementById(id)?.getClientRects().length > 0),
  },
  'pittari-beat': {
    create: async (c) => { await c.page.click('#pb-go-create'); await c.page.click('#pb-create-go'); }, code: '#pb-host-code',
    join: async (c, name) => { await c.page.fill('#pb-join-name', name); await c.page.click('#pb-join-go'); },
    again: async (c, name, code) => { await c.page.click('#pb-go-join'); await c.page.fill('#pb-join-name', name); await c.page.fill('#pb-join-code', code); await c.page.click('#pb-join-go'); },
    leave: (c) => c.page.click('#pb-guest-leave'), close: (c) => c.page.click('#pb-host-close'), top: () => document.getElementById('pb-go-create').getClientRects().length > 0,
  },
  'circle-time': {
    create: async (c, name) => {
      await c.page.click('#go-create'); await c.page.fill('#host-name', name);
      await c.page.waitForFunction(() => document.getElementById('rd-topic').className === 'ok', null, { timeout: 15000 });
      await c.page.click('#btn-create');
    }, code: '#host-code',
    join: async (c, name) => { await c.page.fill('#join-name', name); await c.page.click('#join-form button[type=submit]'); },
    again: async (c, name, code) => { await c.page.click('#go-join'); await c.page.fill('#join-name', name); await c.page.fill('#join-code', code); await c.page.click('#join-form button[type=submit]'); },
    leave: (c) => c.page.click('#btn-leave'), close: (c) => c.page.click('#btn-finish'), top: () => document.getElementById('go-create').getClientRects().length > 0,
  },
  'sakusen-kaigi': {
    create: (c) => c.page.click('#go-create'), code: '#h-code',
    join: async (c, name) => { await c.page.fill('#join-name', name); await c.page.click('#join-form button[type=submit]'); },
    again: async (c, name, code) => { await c.page.click('#go-join'); await c.page.fill('#join-name', name); await c.page.fill('#join-code', code); await c.page.click('#join-form button[type=submit]'); },
    leave: (c) => c.page.click('#g-leave'), close: (c) => c.page.click('#h-close'), top: () => document.getElementById('go-create').getClientRects().length > 0,
  },
}[APP];
async function createRoom(c, base, { stay = false } = {}) { // stay: 読み込み直さずに、いまのトップの画面から作る
  const name = base + (PORT % 1000); // 同じアプリの検査を並べて流しても、となりの検査のルームを拾わない
  const before = new Set(Object.keys((await rest('GET', ROOMS)) || {})); // 前の検査のルームが残っている
  if (!stay) { await c.page.evaluate(() => sessionStorage.clear()).catch(() => {}); await open(c); } // 前のルームの記録が残っていると、トップではなく、そのルームへ戻る
  if (SPECIAL) {
    if (!stay && SPECIAL.page) await c.page.goto(BASE + SPECIAL.page);
    const was = await c.page.evaluate((sel) => document.querySelector(sel)?.textContent.trim(), SPECIAL.code); // 前のルームのコードが、画面のうらに残っていることがある
    await SPECIAL.create(c, name);
    const code = await c.page.waitForFunction(([sel, old]) => { const now = document.querySelector(sel)?.textContent.trim() || ''; return now !== old && /^[A-Z0-9]{6}$/.test(now) && now; }, [SPECIAL.code, was], { timeout: 15000 }).then((h) => h.jsonValue());
    const until = Date.now() + 10000;
    while (Date.now() < until && !(await roomOf(code))) await sleep(100);
    await sleep(700);
    return code;
  }
  await clickText(c, /^ルームを(つくる|作る)/);
  await fillName(c, name);
  await clickText(c, /^ルームを(つくる|作る|作成)/);
  const until = Date.now() + 10000;
  while (Date.now() < until) {
    const rooms = await rest('GET', ROOMS);
    const hit = Object.entries(rooms || {}).find(([k, r]) => r && !before.has(k) && JSON.stringify(r).includes(name));
    if (hit) { await sleep(700); return hit[0]; }
    await sleep(100);
  }
  throw new Error('ルームができない');
}
async function joinRoom(c, name, code, timeout = 10000) {
  await open(c, '?room=' + code);
  if (SPECIAL) {
    await SPECIAL.join(c, name);
    if (SPECIAL.joined) { await SPECIAL.joined(c); await sleep(700); return; }
    const until = Date.now() + timeout;
    while (Date.now() < until) { if (JSON.stringify(await roomOf(code)).includes(name)) { await sleep(700); return; } await sleep(100); }
    throw new Error('参加できない');
  }
  await fillName(c, name);
  await clickText(c, /^参加する$/);
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (await c.page.evaluate(() => !location.search.includes('room')) && JSON.stringify(await roomOf(code)).includes(name)) { await sleep(700); return; } await sleep(100); }
  throw new Error('参加できない');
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
  T, check, sleep, startServer, rest, roomOf, launch, newClient, gate, open,
  text, waitText, visible, waitVisible, waitHidden, overflow, stats, waitStats, waitToast, shot,
  loadRules, clickText, createRoom, joinRoom, joinHere, closeRoom, atTop, startButton, beforeStart, pressStart, finishAll,
  APP, BASE, OUT, NS, DB, ROOMS, clients, SPECIAL,
};
