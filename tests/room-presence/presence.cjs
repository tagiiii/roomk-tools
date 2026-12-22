// 在室のたしかめ（どのルーム型でも同じ手順）。各アプリの lib.cjs と、起動ずみのエミュレーターを使う。README.md を参照
//   node tests/room-presence/presence.cjs {アプリのフォルダ名} {drop-host | drop-guest | late-host | late-guest | same-name | expire-host | close-host | gone-host | play-host}
const fs = require('fs');
const net = require('net');
const path = require('path');

const [app, scenario] = process.argv.slice(2);
if (!app || !['drop-host', 'drop-guest', 'late-host', 'late-guest', 'same-name', 'expire-host', 'close-host', 'gone-host', 'play-host'].includes(scenario)) throw new Error('使い方は README.md を参照');
// アプリごとの lib.cjs がないもの（と、RP_WORK を指定したとき）は、共通の土台を使う
const OWN = path.join(__dirname, '..', app, 'lib.cjs');
const ANY = !!process.env.RP_WORK || !fs.existsSync(OWN);
const L = require(ANY ? './lib.cjs' : OWN);
const { check, sleep, roomOf } = L;
const EIGO = !ANY && app === 'eigo-iro-narabe'; // 名前がなく、こどもの席は guest の1つだけ
const DB_PORT = Number(L.DB ? new URL(L.DB).port : require(path.join(__dirname, '..', app, 'firebase.json')).emulators.database.port);
const PROXY_PORT = Number(process.env.PROXY_PORT || DB_PORT + 5000);
const NAME = 'あおい';

async function roomWhen(code, fn, timeout = 8000) {
  const until = Date.now() + timeout;
  let room = null;
  while (Date.now() < until) {
    room = await roomOf(code);
    try { if (fn(room)) return room; } catch { /* まだない */ }
    await sleep(100);
  }
  return room;
}
// 在室の持ち方はアプリごとにちがう: 名前があれば在室／connected の印／connections（つないでいる画面の一覧）が空でなければ在室
function guestOf(room) {
  if (EIGO) return room?.guest || null;
  if (room?.meta) return Object.keys(room.presence || {}).length > 1 ? {} : null; // career-sugoroku は端末ごとの印
  const p = room?.players?.[NAME];
  if (!p || p.connected === false || (p.presenceVersion && !p.connections)) return null;
  return p;
}
const hostOn = (room) => (room?.meta || room)?.hostConnected === true;

// ブラウザーとエミュレーターの間に中継をはさむ。cut() のあとは、いまある接続の通信を捨てて、サーバー側だけ開いたまま残す
// （回線が何も言わずに切れたのと同じ。サーバーは、その接続がまだあると思っている）。drop() で、サーバー側が切断に気づく
async function relay(c) {
  const conns = [];
  let closed = false;
  await new Promise((resolve) => net.createServer((browserSide) => {
    if (closed) { browserSide.on('error', () => {}); browserSide.destroy(); return; }
    const conn = { serverSide: net.connect(DB_PORT, '127.0.0.1'), dead: false };
    conns.push(conn);
    browserSide.on('data', (d) => { if (!conn.dead) conn.serverSide.write(d); });
    conn.serverSide.on('data', (d) => { if (!conn.dead) browserSide.write(d); });
    browserSide.on('close', () => { if (!conn.dead) conn.serverSide.destroy(); });
    conn.serverSide.on('close', () => browserSide.destroy());
    browserSide.on('error', () => {});
    conn.serverSide.on('error', () => {});
  }).listen(PROXY_PORT, '127.0.0.1', resolve));
  await c.context.route('**/rtdb-utils.js*', async (route) => {
    const res = await route.fetch();
    const src = await res.text();
    const from = `useEmulator('127.0.0.1', ${DB_PORT})`;
    if (!src.includes(from)) throw new Error('エミュレーターの設定が見つからない');
    await route.fulfill({ response: res, body: src.replace(from, `useEmulator('127.0.0.1', ${PROXY_PORT})`) });
  });
  return {
    cut: () => conns.forEach((x) => { x.dead = true; }),
    hold: (on) => { closed = on; }, // つなぎ直しを受けつけない
    drop: (all = false) => conns.filter((x) => all || x.dead).forEach((x) => x.serverSide.destroy()),
  };
}

const NEEDS_OPEN = !ANY && app === 'noriai-road';
async function create(host) {
  if (NEEDS_OPEN) await L.open(host);
  return L.createRoom(host, 'ほすと');
}
async function join(guest, code) {
  if (EIGO) return L.joinRoom(guest, code);
  if (NEEDS_OPEN) await L.open(guest);
  return L.joinRoom(guest, NAME, code);
}

const blocked = (c) => c.page.evaluate(() => [...document.querySelectorAll('[data-roomk-blocking]')].some((n) => !n.hidden && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden'));
// トップの画面にいるか（アプリごとに画面の名前がちがうので、共通の土台では「ルームを作る」のボタンで見る）
const atTop = () => (document.querySelector('.active')?.id === 'screen-top')
  || [...document.querySelectorAll('button')].some((b) => /ルームを(つくる|作る)/.test(b.textContent) && b.getClientRects().length > 0);
// 回線が何も言わずに切れたまま読み直して戻ったあとに、前の接続の切断がサーバーに届く
async function late(who) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const target = who === 'host' ? host : guest;
  const line = await relay(target);
  const code = await create(host);
  await join(guest, code);
  await sleep(1000);
  const here = (room) => (who === 'host' ? hostOn(room) : !!guestOf(room));
  check('はじめは在室', here(await roomWhen(code, here)));
  // 切断の書き込みが本当に起きたかは、ルームの変化を見つづけて確かめる
  line.cut();
  await target.page.reload();
  await sleep(4000);
  check('読み直して戻った', here(await roomOf(code)));
  const res = await fetch(`http://127.0.0.1:${DB_PORT}/${L.ROOMS}/${code}.json?ns=${L.NS || NS_OF[app]}`, { headers: { Authorization: 'Bearer owner', Accept: 'text/event-stream' } });
  let seen = '';
  (async () => { for await (const part of res.body) seen += Buffer.from(part).toString(); })().catch(() => {});
  await sleep(300);
  seen = '';
  line.drop();
  await sleep(1000);
  // 在室を消す形のほか、connected を false にする形・connections から1つ消す形もある
  check('前の接続の切断が、あとから届いた', who === 'host' ? /hostConnected":false/.test(seen) : /(guest|players\/あおい|presence\/[^"]+|connections\/[^"]+)":null|connected":false/.test(seen), seen.slice(0, 300));
  await sleep(5000);
  const room = await roomOf(code);
  check('自分で在室に戻る', here(room), room && { hostConnected: room.hostConnected, guest: room.players?.[NAME] || guestOf(room) });
  if (who === 'host') {
    check('切断の時刻が消える（2分後に期限切れにならない）', room.hostDisconnectedAt == null, room.hostDisconnectedAt);
    check('参加者の画面を「待っています」でふさがない', !(await blocked(guest)));
  }
  // 予約も張り直っている: 本当に閉じたら、切断になる
  await target.context.close();
  check('本当に閉じたら、切断になる', !here(await roomWhen(code, (r) => !here(r))));
}

// 通信が一度切れて、画面を開いたまま自動でつながり直す（スマホの画面が消えた・Wi-Fi が切りかわった）
// ホストの接続の印をのぞいたルームの中身（参加者の在室の番号は、参加者の側で変わりうる）
const bodyOf = (room) => JSON.stringify(room, (k, v) => (['hostConnected', 'hostDisconnectedAt', 'connections'].includes(k) ? undefined : v));
async function dropped(who, expire = false, end = null) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const target = who === 'host' ? host : guest;
  const line = await relay(target);
  const code = await create(host);
  await join(guest, code);
  await sleep(1000);
  const here = (room) => (who === 'host' ? hostOn(room) : !!guestOf(room));
  check('はじめは在室', here(await roomWhen(code, here)));
  const before = bodyOf(await roomOf(code));
  line.hold(true);
  line.drop(true);
  check('切れると、切断・不在になる', !here(await roomWhen(code, (r) => !here(r))));
  await sleep(1500);
  line.hold(false);
  await roomWhen(code, here, 40000); // つなぎ直すまでの間は、SDK が決める
  await sleep(2000);
  if (end) { // 戻ったあとにルームがなくなったら、ホストの画面を閉じても、中身のないルームができない
    if (end === 'close') await L.clickText(host, /(ルームを閉じる|ルームをとじる|退出する|トップ(へ|に)(戻る|もどる)|やめる)$/);
    else await L.rest('DELETE', L.ROOMS + '/' + code);
    check('ルームがなくなる', !(await roomWhen(code, (r) => !r)));
    await sleep(1500);
    line.drop(true);
    await host.context.close();
    await sleep(2500);
    check('閉じたルームが、中身のないまま作られない', !(await roomOf(code)), await roomOf(code));
    return;
  }
  if (expire) { // 期限（2分）をすぎても、ホストが画面を開いているルームは残る
    await sleep(130000);
    check('2分すぎてもルームが残る', !!(await roomOf(code)));
    return;
  }
  const room = await roomOf(code);
  check('つながると、自分で在室に戻る', here(room), room && { hostConnected: room.hostConnected, guest: room.players?.[NAME] });
  if (who === 'host') {
    if (ANY) check('ルームの中身は変わらない', bodyOf(room) === before);
    check('切断の時刻が消える（2分後に期限切れにならない）', (room?.meta || room)?.hostDisconnectedAt == null);
    check('参加者の画面を「待っています」でふさがない', !(await blocked(guest)));
  }
  await target.context.close();
  check('そのあと本当に閉じたら、切断になる', !here(await roomWhen(code, (r) => !here(r))));
}

// ゲームの途中でホストの通信が一度切れて戻る。お題・役・得点などのルームの中身が変わらないこと
async function playing() {
  const host = await L.newClient('host');
  const line = await relay(host);
  const code = await create(host);
  // 人狼は、はじめの役の数（4人分）に人数を合わせる
  for (const name of [NAME, 'みどり', 'きいろ', 'しろう', 'ももこ'].slice(0, app === 'jinro' ? 3 : 5)) {
    const c = await L.newClient(name);
    await L.joinRoom(c, name, code);
  }
  if (app === 'ikutsu-ieru') await host.page.fill('#w-theme-input', '丸いもの');
  await L.clickText(host, /(はじめる|始める|スタート|開始)(する)?(（.*）)?$/);
  const started = await roomWhen(code, (r) => r.status !== 'waiting');
  check('ゲームがはじまった', !!started && started.status !== 'waiting', started?.status);
  await sleep(1500);
  const before = await roomOf(code);
  line.hold(true);
  line.drop(true);
  check('切れると、切断になる', !hostOn(await roomWhen(code, (r) => !hostOn(r))));
  await sleep(1500);
  line.hold(false);
  await roomWhen(code, hostOn, 40000);
  await sleep(2000);
  const room = await roomOf(code);
  check('つながると、自分で在室に戻る', hostOn(room) && room.hostDisconnectedAt == null);
  check('ゲームの中身は変わらない', bodyOf(room) === bodyOf(before), { before: bodyOf(before).slice(0, 600), after: bodyOf(room).slice(0, 600) });
  check('画面にエラーが出ない', host.errors.filter((e) => /pageerror/.test(e)).length === 0, host.errors.slice(0, 3));
}
const NS_OF = { 'noriai-road': 'demo-roomk-nr' };

// 通信が切れているあいだに、同じ名前で別の端末が入る
async function sameName() {
  const host = await L.newClient('host');
  const a = await L.newClient('前の端末');
  a.offlineOk = true;
  const code = await create(host);
  await join(a, code);
  const uidA = guestOf(await roomWhen(code, guestOf)).uid;
  await a.context.setOffline(true);
  check('切れると在室が消える', !guestOf(await roomWhen(code, (r) => !guestOf(r), 60000)));
  const b = await L.newClient('新しい端末');
  // 名前を残して、つないでいる画面だけを数える作りでは、同じ名前は断られる（入れかわりは起きない）
  const now = await roomOf(code);
  if (ANY && !guestOf(now) && (now.players?.[NAME] || Object.values(now.seats || {}).some((s) => s.name === NAME))) {
    await L.joinRoom(b, NAME, code, 6000).catch(() => {});
    check('同じ名前では入れない', !guestOf(await roomOf(code)));
    return;
  }
  await join(b, code);
  const uidB = guestOf(await roomWhen(code, guestOf))?.uid;
  check('同じ名前で別の端末が入れる', !!guestOf(await roomOf(code)) && (!uidA || uidB !== uidA));
  await a.context.setOffline(false);
  const out = await a.page.waitForFunction(atTop, null, { timeout: 15000 }).then(() => true, () => false);
  check('前の端末は、つながるとトップにもどる', out);
  await sleep(1500);
  await a.context.close();
  await sleep(2000);
  const last = guestOf(await roomOf(code));
  check('前の端末を閉じても、新しい端末の在室は残る', !!last && last.uid === uidB, last);
}

(async () => {
  await L.startServer();
  await L.launch();
  if (ANY) await L.loadRules();
  if (scenario === 'same-name') await sameName();
  else if (scenario === 'play-host') await playing();
  else if (scenario === 'expire-host') await dropped('host', true);
  else if (scenario === 'close-host' || scenario === 'gone-host') await dropped('host', false, scenario.slice(0, -5));
  else if (scenario.startsWith('drop-')) await dropped(scenario.slice(5));
  else await late(scenario.slice(5));
  check('本番あての通信なし', L.T.violations.length === 0, L.T.violations.slice(0, 3));
  console.log(`${app} ${scenario}: pass ${L.T.pass} / fail ${L.T.failures.length}`);
  process.exit(L.T.failures.length ? 1 : 0);
})().catch((e) => { console.log(`${app} ${scenario}: 例外 ${e.stack}`); process.exit(1); });
