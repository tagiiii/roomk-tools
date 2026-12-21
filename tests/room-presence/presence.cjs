// 在室のたしかめ（どのルーム型でも同じ手順）。各アプリの lib.cjs と、起動ずみのエミュレーターを使う。README.md を参照
//   node tests/room-presence/presence.cjs {アプリのフォルダ名} {late-host | late-guest | same-name}
const net = require('net');
const path = require('path');

const [app, scenario] = process.argv.slice(2);
if (!app || !['late-host', 'late-guest', 'same-name'].includes(scenario)) throw new Error('使い方は README.md を参照');
const L = require(path.join(__dirname, '..', app, 'lib.cjs'));
const { check, sleep, roomOf } = L;
const EIGO = app === 'eigo-iro-narabe'; // 名前がなく、こどもの席は guest の1つだけ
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
const guestOf = (room) => (EIGO ? room?.guest : room?.players?.[NAME]) || null;

// ブラウザーとエミュレーターの間に中継をはさむ。cut() のあとは、いまある接続の通信を捨てて、サーバー側だけ開いたまま残す
// （回線が何も言わずに切れたのと同じ。サーバーは、その接続がまだあると思っている）。drop() で、サーバー側が切断に気づく
async function relay(c) {
  const conns = [];
  await new Promise((resolve) => net.createServer((browserSide) => {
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
    drop: () => conns.filter((x) => x.dead).forEach((x) => x.serverSide.destroy()),
  };
}

const NEEDS_OPEN = app === 'noriai-road';
async function create(host) {
  if (NEEDS_OPEN) await L.open(host);
  return L.createRoom(host, 'ほすと');
}
async function join(guest, code) {
  if (EIGO) return L.joinRoom(guest, code);
  if (NEEDS_OPEN) await L.open(guest);
  return L.joinRoom(guest, NAME, code);
}

// 回線が何も言わずに切れたまま読み直して戻ったあとに、前の接続の切断がサーバーに届く
async function late(who) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const target = who === 'host' ? host : guest;
  const line = await relay(target);
  const code = await create(host);
  await join(guest, code);
  const here = (room) => (who === 'host' ? room?.hostConnected === true : !!guestOf(room));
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
  check('前の接続の切断が、あとから届いた', who === 'host' ? /"hostConnected":false/.test(seen) : /"(guest|players\/あおい)":null/.test(seen), seen.slice(0, 300));
  await sleep(5000);
  const room = await roomOf(code);
  check('自分で在室に戻る', here(room), room && { hostConnected: room.hostConnected, guest: guestOf(room) });
  if (who === 'host') {
    check('切断の時刻が消える（2分後に期限切れにならない）', room.hostDisconnectedAt == null, room.hostDisconnectedAt);
    check('参加者の画面を「待っています」でふさがない', !(await guest.page.evaluate(() => [...document.querySelectorAll('[data-roomk-blocking]')].some((n) => !n.hidden && n.getClientRects().length))));
  }
  // 予約も張り直っている: 本当に閉じたら、切断になる
  await target.context.close();
  check('本当に閉じたら、切断になる', !here(await roomWhen(code, (r) => !here(r))));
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
  await join(b, code);
  const uidB = guestOf(await roomWhen(code, guestOf))?.uid;
  check('同じ名前で別の端末が入れる', !!uidB && uidB !== uidA);
  await a.context.setOffline(false);
  const out = await a.page.waitForFunction(() => document.querySelector('.active')?.id === 'screen-top', null, { timeout: 15000 }).then(() => true, () => false);
  check('前の端末は、つながるとトップにもどる', out);
  await sleep(1500);
  await a.context.close();
  await sleep(2000);
  check('前の端末を閉じても、新しい端末の在室は残る', guestOf(await roomOf(code))?.uid === uidB, guestOf(await roomOf(code)));
}

(async () => {
  await L.startServer();
  await L.launch();
  if (scenario === 'same-name') await sameName();
  else await late(scenario.slice(5));
  check('本番あての通信なし', L.T.violations.length === 0, L.T.violations.slice(0, 3));
  console.log(`${app} ${scenario}: pass ${L.T.pass} / fail ${L.T.failures.length}`);
  process.exit(L.T.failures.length ? 1 : 0);
})().catch((e) => { console.log(`${app} ${scenario}: 例外 ${e.stack}`); process.exit(1); });
