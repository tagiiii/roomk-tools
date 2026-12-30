// なにするルーレットのルーム（進行役＋参加する人2人）の E2E。隔離エミュレーターだけを使い、本番の Firebase には接続しない。
// 使い方は README.md。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const WORK = process.env.HR_WORK;
if (!WORK) throw new Error('HR_WORK（作業フォルダ）を指定してね');
const SITE = path.join(WORK, 'site');
const OUT = path.join(WORK, 'out');
const PORT = Number(process.env.E2E_PORT || 6651);
const BASE = `http://127.0.0.1:${PORT}/hiroba-roulette/`;
const HOST_URL = BASE + '?date=2026-11-16&t=13:05';
const DB = 'http://127.0.0.1:9652';
const NS = 'demo-roomk-hr';
const ROOMS = 'hirobaroulette_rooms';
fs.mkdirSync(OUT, { recursive: true });

const T = { pass: 0, failures: [], violations: [], errors: [] };
function check(label, cond, detail) {
  if (cond) { T.pass += 1; console.log('  ok ' + label); return; }
  T.failures.push(label);
  console.log('  NG ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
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
  const res = await fetch(`${DB}/${p}.json?ns=${NS}`, { method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return res.json();
}
const roomOf = (code) => rest('GET', ROOMS + '/' + code);
async function until(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  let v;
  while (Date.now() < end) { try { v = await fn(); if (v) return v; } catch {} await sleep(100); }
  return v;
}
function isProd(host) {
  return /(^|\.)firebaseio\.com$/.test(host) || /(^|\.)firebasedatabase\.app$/.test(host) || host === 'identitytoolkit.googleapis.com' || host === 'securetoken.googleapis.com' || /(^|\.)firebaseapp\.com$/.test(host) || /katariba\.notion\.site$/.test(host);
}

let browser;
async function client(label, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1600, height: 900 }, ...(opts.mobile ? { isMobile: true, hasTouch: true } : {}) });
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (isProd(host)) { if (!/notion/.test(host)) T.violations.push(label + ' ' + route.request().url()); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => T.errors.push(label + ' pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|status of 404|ERR_BLOCKED|unload is not allowed/.test(m.text())) T.errors.push(label + ' console ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  return { context, page };
}

async function main() {
  // ルールを明示的に読み込ませる（hirobaroulette_rooms がルールにあるかも確かめる）
  const rules = fs.readFileSync(path.join(WORK, 'database.rules.json'), 'utf8');
  await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: rules });
  const server = await startServer();
  browser = await chromium.launch({ channel: 'chrome' });
  try {
    const H = await client('host');
    const host = H.page;
    await host.goto(HOST_URL);
    await host.waitForTimeout(1500);
    check('ルームを作る前は通信していない（Firebase を初期化していない）', await host.evaluate(() => firebase.apps.length === 0));
    await host.click('#btnRoom');
    const code = await until(() => host.$eval('#roomChipCode', (e) => e.textContent.trim()).then((t) => /^[A-Z2-9]{6}$/.test(t) && t));
    check('ルームのコードが共有画面に出る', !!code, code);
    const room0 = await roomOf(code);
    check('ルームに段・お題・候補8つが入る', room0 && room0.view === 'intro' && room0.topic && Array.isArray(room0.cands) && room0.cands.length === 8, room0 && { view: room0.view, n: room0.cands && room0.cands.length });

    const A = await client('sora', { viewport: { width: 390, height: 844 }, mobile: true });
    const B = await client('midori', { viewport: { width: 390, height: 844 }, mobile: true });
    for (const [c, name] of [[A, 'そら'], [B, 'みどり']]) {
      await c.page.goto(BASE + '?room=' + code);
      await c.page.waitForSelector('#guestName');
      check(name + ': リンクからひらくとコードが入っている', (await c.page.inputValue('#joinCode')) === code);
      await c.page.fill('#guestName', name);
      await c.page.click('#btnJoinRoom');
    }
    await until(async () => Object.keys((await roomOf(code)).players || {}).length === 2);
    check('2人が参加した', Object.keys((await roomOf(code)).players || {}).length === 2);
    check('参加した人には「プログラムを見ている」が出る', await until(() => A.page.textContent('#guRoom').then((t) => t.includes('プログラムを見ている'))));
    check('人数の表示が2人', await until(() => host.textContent('#roomChipCount').then((t) => t.includes('2人'))));

    // QRコードを出しているあいだは、うしろの画面のキー操作は効かない
    await host.mouse.move(800, 450);
    await host.click('#btnShowQr');
    await until(() => host.isVisible('.roomk-qr.show'));
    await host.keyboard.press('Enter');
    check('QRコードは Enter で閉じて、段は進まない', await until(async () => !(await host.$('.roomk-qr.show'))) && (await host.evaluate(() => document.body.dataset.view)) === 'intro');

    // 2段目: 過ごし方
    await host.keyboard.press('Enter');
    await until(() => A.page.textContent('#guRoom').then((t) => t.includes('どう過ごしたい')));
    await A.page.click('#guRoom .gu-opt:has-text("みんなと遊ぶ")');
    await B.page.click('#guRoom .gu-opt:has-text("おまかせ")');
    const sgCount = (label) => host.$eval(`#sgGrid .sg[aria-label*="${label}"] .tokens`, (e) => e.children.length);
    check('端末で選んだ過ごし方が共有画面の丸に入る', await until(async () => (await sgCount('みんなと遊ぶ')) === 1 && (await sgCount('おまかせ')) === 1));
    await host.keyboard.press('2');
    check('進行役が押した分も足される', await until(async () => (await sgCount('みんなと遊ぶ')) === 2));
    const mem = await host.textContent('#members');
    check('参加者の一覧に名前が出る', mem.includes('そら') && mem.includes('みどり'), mem);
    const sgText = await host.textContent('#sgGrid');
    check('過ごし方の札にだれの分かは出ない', !sgText.includes('そら') && !sgText.includes('みどり'));
    check('選んだ人に印が付く', await until(() => host.$$eval('#members .mb.done', (a) => a.length).then((n) => n === 2)));
    await A.page.click('#guRoom .gu-opt:has-text("みんなと遊ぶ")');
    check('もう一度押すと取り消せる', await until(async () => (await sgCount('みんなと遊ぶ')) === 1));
    await A.page.click('#guRoom .gu-opt:has-text("みんなと遊ぶ")');
    await until(async () => (await sgCount('みんなと遊ぶ')) === 2);

    // 切れているあいだに選ぶ・切れて戻る・読み直す
    const net = (on) => A.page.evaluate((x) => { const d = firebase.database(); if (x) d.goOnline(); else d.goOffline(); }, on);
    await net(false);
    await until(async () => (await sgCount('みんなと遊ぶ')) === 1);
    await A.page.click('#guRoom .gu-opt:has-text("ラジオ参加")');
    await net(true);
    check('切れているあいだに選んだものが、つながったあとに入る', await until(async () => (await sgCount('ラジオ参加')) === 1, 10000));
    check('ルームから外されない', !(await A.page.isVisible('#guJoin')) && !!(await roomOf(code)).players['そら'].uid);
    await A.page.click('#guRoom .gu-opt:has-text("みんなと遊ぶ")');
    await until(async () => (await sgCount('みんなと遊ぶ')) === 2);
    await A.page.reload();
    await until(async () => (await sgCount('みんなと遊ぶ')) === 1, 3000);
    check('参加する人が読み直しても、選んだものがもどる', await until(async () => (await sgCount('みんなと遊ぶ')) === 2, 10000));

    // 3段目: ゲーム
    await host.keyboard.press('Enter');
    check('参加する人に候補が8つ出る', await until(() => A.page.$$eval('#guRoom .gu-opts .gu-opt', (a) => a.length).then((n) => n === 8)));
    check('3段目の人数は「みんなと遊ぶ」「おまかせ」＋進行役', (await host.textContent('#pplText')).trim() === '4人', await host.textContent('#pplText'));
    const firstName = await A.page.$eval('#guRoom .gu-opts .gu-opt span:last-child', (e) => e.textContent);
    await A.page.click('#guRoom .gu-opts .gu-opt >> nth=0');
    const tok = (id) => host.$eval(`#grid .gm[data-id="${id}"] .tokens`, (e) => e.children.length).catch(() => -1);
    const room1 = await roomOf(code);
    const firstId = room1.cands[0].id;
    check('端末で選んだゲームが共有画面の丸に入る', await until(async () => (await tok(firstId)) === 1), firstName);
    // みどりは候補にないゲームをさがして選ぶ
    const candIds = room1.cands.map((c) => c.id);
    const target = ['shogi', 'mahjong', 'reversi', 'mancala', 'daifugo', 'blackjack'].find((id) => !candIds.includes(id));
    const words = { shogi: 'しょうぎ', mahjong: 'まーじゃん', reversi: 'リバーシ', mancala: 'マンカラ', daifugo: 'だいふごう', blackjack: 'ブラック' };
    await B.page.fill('#guFind', words[target]);
    await B.page.click('#guRoom .gu-hits .gu-opt >> nth=0');
    check('候補にないゲームを選ぶと、共有画面の候補に入って丸が付く', await until(async () => (await tok(target)) === 1), target);
    check('参加する人の候補にも入る', await until(async () => (await roomOf(code)).cands.some((c) => c.id === target)));
    // 端末で選ばれているあいだは × を出さない。選ばれていないもの・進行役が押しただけのものは、これまでどおり外せる
    const rm = (id) => host.$eval(`#grid .gm[data-id="${id}"] .rm`, (e) => e.getClientRects().length > 0).catch(() => null);
    const order = () => host.$$eval('#grid .gm', (a) => a.map((e) => e.dataset.id));
    const before = await order(), mine = before.find((id) => id !== firstId && id !== target), other = before.find((id) => ![firstId, target, mine].includes(id));
    check('端末で選ばれたゲームに × は出ない', (await rm(firstId)) === false && (await rm(target)) === false, [await rm(firstId), await rm(target)]);
    await host.click(`#grid .gm[data-id="${mine}"]`);
    check('進行役が押しただけのゲームには × が出る', (await tok(mine)) === 1 && (await rm(mine)) === true && (await rm(other)) === true);
    const spot = await host.$eval(`#grid .gm[data-id="${mine}"] .rm`, (e) => ({ dx: e.offsetLeft + 17, dy: e.offsetTop + 17 }));
    await host.click(`#grid .gm[data-id="${firstId}"]`, { position: { x: spot.dx, y: spot.dy } });
    check('端末で選ばれたゲームは、× があった所を押しても外れず、番号も変わらない', JSON.stringify(await order()) === JSON.stringify(before), { before, after: await order() });
    await host.click(`#grid .gm[data-id="${firstId}"]`, { button: 'right' });
    await host.click(`#grid .gm[data-id="${mine}"] .rm`);
    check('進行役が押しただけのゲームは × で外れる', !(await order()).includes(mine), await order());
    await A.page.click('#guRoom .gu-opts .gu-opt >> nth=0');
    check('端末で取り消すと、× がもどる', await until(async () => (await tok(firstId)) === 0 && (await rm(firstId)) === true));
    // × を押そうとした瞬間に、参加する人が選ぶ（× が消えて、うしろの札を押した形になる）
    const box = await (await host.$(`#grid .gm[data-id="${firstId}"] .rm`)).boundingBox();
    await host.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await A.page.click('#guRoom .gu-opts .gu-opt >> nth=0');
    await host.waitForFunction((id) => document.querySelector(`#grid .gm[data-id="${id}"] .rm`).hidden, firstId, { polling: 'raf' });
    await host.mouse.down(); await host.mouse.up();
    check('もう一度選ぶと、また × が消える。その瞬間に × を押しても、丸はよけいに増えない', await until(async () => (await tok(firstId)) === 1 && (await rm(firstId)) === false) && (await tok(firstId)) === 1, await tok(firstId));
    await new Promise((r) => setTimeout(r, 700));
    await host.mouse.down(); await host.mouse.up();
    check('少したってから同じ所を押すと、札を押したことになる', (await tok(firstId)) === 2, await tok(firstId));
    await host.click(`#grid .gm[data-id="${firstId}"]`, { button: 'right' });
    const grid = await host.textContent('#grid') + await host.textContent('#pickedList');
    check('ゲームの札・えらばれたゲームにだれの分かは出ない', !grid.includes('そら') && !grid.includes('みどり'));
    await host.screenshot({ path: path.join(OUT, 'host-ask.png') });
    await B.page.screenshot({ path: path.join(OUT, 'guest-ask.png') });

    // 進行役の読み込み直し → 同じルームに戻り、数ももどる
    await host.reload();
    check('進行役が読み込み直しても同じルームに戻る', await until(() => host.$eval('#roomChipCode', (e) => e.textContent.trim()).then((t) => t === code), 10000));
    check('読み込み直したあとも3段目・数がもどる', await until(async () => (await host.evaluate(() => document.body.dataset.view)) === 'ask' && (await tok(firstId)) === 1 && (await tok(target)) === 1, 10000));
    check('読み込み直したあとも人数がもどる', (await host.textContent('#pplText')).trim() === '4人', await host.textContent('#pplText'));

    // ルーレット
    await host.mouse.move(800, 450);
    await host.keyboard.press('Enter');
    await until(() => A.page.textContent('#guRoom').then((t) => t.includes('ルーレット')));
    await host.keyboard.press(' ');
    const won = await until(() => host.$eval('#result.show #resultName', (e) => e.textContent).catch(() => ''), 8000);
    check('ルーレットで決まる', !!won, won);
    check('参加する人の画面にも決まったものが出る', await until(() => A.page.textContent('#guRoom').then((t) => t.includes('決まり') && t.includes(won))), won);
    await A.page.screenshot({ path: path.join(OUT, 'guest-result.png') });

    // 参加する人の退出
    await B.page.click('#btnGuLeave');
    check('退出すると在室が消える', await until(async () => !(await roomOf(code)).players?.['みどり']));
    check('退出した人は参加の画面にもどる', await until(() => B.page.isVisible('#guJoin')));
    await B.page.fill('#joinCode', code);
    await B.page.fill('#guestName', 'みどり');
    await B.page.click('#btnJoinRoom');
    check('同じ段のまま入りなおしても、いまの段の中身が出る', await until(() => B.page.textContent('#guRoom').then((t) => t.includes(won))), won);
    await B.page.click('#btnGuLeave');
    await until(() => B.page.isVisible('#guJoin'));
    await B.page.reload();
    check('退出したあとに読み直しても、進行役の画面にならない', await until(() => B.page.isVisible('#guJoin')) && !(await B.page.isVisible('#stage')));

    // 進行役の切断 → 参加する人に待つお知らせ
    await H.context.setOffline(true);
    check('進行役が切れると、待つお知らせが出る', await until(() => A.page.isVisible('#hostOffOverlay'), 90000));
    await H.context.setOffline(false);
    check('進行役がもどると、お知らせが消える', await until(async () => !(await A.page.isVisible('#hostOffOverlay')), 30000));

    // ルームを閉じる
    await host.mouse.move(800, 450);
    await host.click('#btnCloseRoom');
    check('ルームを閉じると、ルームが消える', await until(async () => (await roomOf(code)) === null));
    check('参加する人は参加の画面にもどる', await until(() => A.page.isVisible('#guJoin')));
    check('閉じたあと、ルームのボタンが「ルームを作る」にもどる', await until(() => host.isVisible('#btnRoom')));

    // 端末なし（ルームを作らない）でも、これまでどおり押して決められる
    const N = await client('noroom');
    await N.page.goto(HOST_URL);
    await N.page.waitForTimeout(1500);
    await N.page.keyboard.press('Enter'); await N.page.keyboard.press('Enter');
    await N.page.waitForTimeout(300);
    await N.page.keyboard.press('Enter');   // だれも選ばずにルーレットへ（おまかせ）
    await N.page.waitForTimeout(300);
    const segs = await N.page.$$eval('#wheelG path', (a) => a.length);
    check('だれも選ばないときは候補を同じ大きさで入れる', segs >= 2, segs);
    await N.page.keyboard.press(' ');
    await N.page.waitForTimeout(800);
    await N.page.mouse.move(800, 450);
    await N.page.click('#btnBack');
    await N.page.waitForTimeout(4200);
    check('回っている途中でもどると、結果は出ない', !(await N.page.$('#result.show')) && (await N.page.$$eval('#flowList li', (a) => a.length)) === 0);
    await N.page.mouse.move(700, 400);
    await N.page.click('#btnToWheel');
    await N.page.waitForTimeout(300);
    await N.page.keyboard.press(' ');
    check('ルームなしでもルーレットで決まる', !!(await until(() => N.page.$eval('#result.show #resultName', (e) => e.textContent).catch(() => ''), 8000)));
    check('ルームなしの画面は通信していない', await N.page.evaluate(() => firebase.apps.length === 0));

    // 候補が1つのときは、回さずにすぐ決まる。続けて2回押しても・スペースキーを押しっぱなしにしても、決まるのは1つ
    const toWheelWithOne = async () => {
      for (const id of ['btnReset', 'toSugoshi', 'toAsk']) { await N.page.evaluate((x) => document.getElementById(x).click(), id); await N.page.waitForTimeout(200); }
      await N.page.keyboard.press('1');
      await N.page.waitForTimeout(150);
      await N.page.evaluate(() => { document.getElementById('btnToWheel').click(); document.activeElement?.blur(); });
      await N.page.waitForTimeout(700);
    };
    const decided = async () => [!!(await N.page.$('#result.show')), await N.page.$$eval('#flowList li', (a) => a.length)].join();
    await toWheelWithOne();
    const spin = await N.page.locator('#btnSpin').boundingBox();
    for (let i = 0; i < 2; i++) { await N.page.mouse.click(spin.x + spin.width / 2, spin.y + spin.height / 2); await N.page.waitForTimeout(150); }
    check('候補が1つのとき、「まわす」を続けて2回押しても、決まるのは1つ', await decided() === 'true,1', await decided());
    await toWheelWithOne();
    for (let i = 0; i < 40; i++) { await N.page.keyboard.down(' '); await N.page.waitForTimeout(33); }
    await N.page.keyboard.up(' ');
    check('候補が1つのとき、スペースキーを押しっぱなしにしても、決まるのは1つ', await decided() === 'true,1', await decided());
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\npass ${T.pass} / fail ${T.failures.length}`);
  if (T.violations.length) console.log('PROD ACCESS', T.violations);
  if (T.errors.length) console.log('ERRORS', T.errors);
  process.exit(T.failures.length || T.violations.length || T.errors.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
