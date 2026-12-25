// 在室のたしかめ（どのルーム型でも同じ手順）。各アプリの lib.cjs と、起動ずみのエミュレーターを使う。README.md を参照
//   node tests/room-presence/presence.cjs {アプリのフォルダ名} {drop-host | drop-guest | twice-host | twice-guest | late-host | late-guest | enter-host | enter-guest | back-host | back-guest | reload-host | reload-guest | same-name | expire-host | stale-guest | stale-watch | close-host | gone-host | play-host | play-guest | send-guest | leave-guest | leave-lost | leave-again | close-lost | kick-guest}
const fs = require('fs');
const net = require('net');
const path = require('path');

const [app, scenario] = process.argv.slice(2);
if (!app || !['drop-host', 'drop-guest', 'twice-host', 'twice-guest', 'late-host', 'late-guest', 'enter-host', 'enter-guest', 'back-host', 'back-guest', 'reload-host', 'reload-guest', 'same-name', 'expire-host', 'stale-guest', 'stale-watch', 'close-host', 'gone-host', 'play-host', 'play-guest', 'send-guest', 'leave-guest', 'leave-lost', 'leave-again', 'close-lost', 'kick-guest'].includes(scenario)) throw new Error('使い方は README.md を参照');
// アプリごとの lib.cjs がないもの（と、RP_WORK を指定したとき）は、共通の土台を使う
const OWN = path.join(__dirname, '..', app, 'lib.cjs');
const ANY = !!process.env.RP_WORK || !fs.existsSync(OWN);
const L = require(ANY ? './lib.cjs' : OWN);
const { check, sleep, roomOf } = L;
const { atTop, closeRoom, joinHere } = require('./steps.cjs');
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
  if (room?.meta) { // career-sugoroku は端末ごとの印
    const dev = Object.values(room.seats || {}).find((s) => s.name === NAME)?.dev;
    return dev && room.presence?.[dev] ? {} : null;
  }
  const p = room?.players?.[NAME]
    || Object.values(room?.players || {}).find((x) => x?.name === NAME && x.connections); // kotoba-meter は番号ごとの席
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
    made: () => conns.length,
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

// arm() のあと、切断の予約（oc は取り消し）がサーバーに届いたら、その返事を返さずに1回だけ切る。cut() は、いまの接続をすぐ切る
const RESERVE = /"a":"om?"/;
async function loseReply(c, pattern = RESERVE) {
  const line = { armed: false, lost: 0, cut: () => {}, arm: () => { line.armed = true; } };
  await c.page.routeWebSocket(new RegExp(`:${DB_PORT}/`), (ws) => {
    const server = ws.connectToServer();
    let dead = false;
    const cut = line.cut = () => { dead = true; server.close(); ws.close(); };
    let mute = false; // 切るまでの間は、返事だけを届けない（同じ操作で続けて出したものは、サーバーに届いている）
    ws.onMessage((m) => {
      if (dead) return;
      server.send(m);
      if (line.armed && pattern.test(String(m))) { line.armed = false; line.lost += 1; mute = true; setTimeout(cut, 30); }
    });
    server.onMessage((m) => { if (!dead && !mute) ws.send(m); });
  });
  return line;
}

// つながり直した直後、切断の予約の返事が届く前に、もう一度切れる（電波の弱い場所）。前の接続で頼んだ予約の返事はもう来ないので、
// それを待ちつづける作りだと、画面を開いていても「切断」のまま戻らず、ホストなら2分後にルームが消える
async function twice(who) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const target = who === 'host' ? host : guest;
  const line = await loseReply(target);
  const code = await create(host);
  await join(guest, code);
  await sleep(1500);
  const here = (room) => (who === 'host' ? hostOn(room) : !!guestOf(room));
  check('はじめは在室', here(await roomWhen(code, here)));
  line.arm();
  line.cut();
  const until = Date.now() + 40000;
  while (!line.lost && Date.now() < until) await sleep(100);
  check('予約の返事が来る前に、もう一度切れた', line.lost === 1);
  await sleep(1500);
  await roomWhen(code, here, 30000);
  await sleep(2000);
  const room = await roomOf(code);
  check('つながると、自分で在室に戻る', here(room), room && { hostConnected: room.hostConnected, at: room.hostDisconnectedAt, guest: room.players?.[NAME] });
  if (who === 'host') check('切断の時刻が消える（2分後に期限切れにならない）', (room?.meta || room)?.hostDisconnectedAt == null);
  await target.context.close();
  check('そのあと本当に閉じたら、切断になる', !here(await roomWhen(code, (r) => !here(r))));
}

// ホストのほかに入る人数。人狼は、はじめの役の数（4人分）に合わせる。moji-soroe は5人まで
const PLAYERS = { jinro: 3, 'moji-soroe': 4 };
// ゲームの途中でホストの通信が一度切れて戻る。お題・役・得点などのルームの中身が変わらないこと
async function playing() {
  const host = await L.newClient('host');
  const line = await relay(host);
  const code = await create(host);
  for (const name of [NAME, 'みどり', 'きいろ', 'しろう', 'ももこ'].slice(0, PLAYERS[app] || 5)) {
    const c = await L.newClient(name);
    await L.joinRoom(c, name, code);
  }
  await L.pressStart(host, app);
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
// ゲームを始めるところまで。参加者 NAME の通信だけ、中継を通す
async function startGame() {
  const host = await L.newClient('host');
  const code = await create(host);
  let guest, line;
  for (const name of [NAME, 'みどり', 'きいろ', 'しろう', 'ももこ'].slice(0, PLAYERS[app] || 5)) {
    const c = await L.newClient(name);
    if (name === NAME) { guest = c; line = await relay(c); }
    await L.joinRoom(c, name, code);
  }
  await L.pressStart(host, app);
  const started = await roomWhen(code, (r) => r.status !== 'waiting');
  check('ゲームがはじまった', !!started && started.status !== 'waiting', started?.status);
  await sleep(1500);
  return { host, guest, line, code };
}
const room$ = (code) => `${L.ROOMS}/${code}`;
const seatOf = (room) => room?.players?.[NAME];
async function offline(code, line, during) {
  line.hold(true);
  line.drop(true);
  check('切れると、不在になる', !guestOf(await roomWhen(code, (r) => !guestOf(r))));
  await sleep(1000);
  await during?.();
  line.hold(false);
}
// ゲームの途中で参加者の通信が一度切れて戻る。得点・役・手札・順番などが変わらないこと
async function playingGuest() {
  const { guest, line, code } = await startGame();
  if (typeof seatOf(await roomOf(code))?.score === 'number') { await L.rest('PUT', `${room$(code)}/players/${NAME}/score`, 3); await sleep(800); }
  const before = await roomOf(code);
  await offline(code, line);
  await roomWhen(code, guestOf, 40000);
  await sleep(2000);
  const room = await roomOf(code);
  const shape = (x) => {
    const y = JSON.parse(JSON.stringify(x));
    delete y.hostDisconnectedAt;
    Object.values(y.players || {}).forEach((p) => { delete p.disconnectedAt; delete p.connections; }); // 接続の番号はつなぐたびに変わる
    // 名前の並びは、足し直すと変わりうる
    const sort = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
    return JSON.stringify(sort(y));
  };
  check('つながると、自分で在室に戻る', !!guestOf(room));
  check('ルームの中身は変わらない', shape(room) === shape(before), { before: shape(before).slice(0, 900), after: shape(room).slice(0, 900) });
  check('画面にエラーが出ない', guest.errors.filter((e) => /pageerror/.test(e)).length === 0, guest.errors.slice(0, 3));
  check('参加者の画面はトップに戻っていない', !(await guest.page.evaluate(atTop)));
}
// 切れているあいだに答え・票を送る。同じ回なら届き、次の回がはじまっていたら捨てる
const OTHER = 'みどり';
const press = (label) => (page) => page.evaluate((src) => { const b = [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length && !x.disabled && new RegExp(src).test(x.textContent.trim())); if (!b[0]) throw new Error('ボタンがない: ' + [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()).join('／').slice(0, 300) + ' ｜ ' + document.body.innerText.slice(0, 200)); b[0].click(); }, label);
const SEND = {
  'do-mannaka': [{ at: `players/${NAME}/answer`, set: { status: 'answering', currentQuestion: 'すきな数は？', round: 1 }, next: (r) => ({ round: r.round + 1 }), go: async (p) => { await p.fill('#answer-input', '7'); await p.evaluate('submitAnswer()'); } }],
  'koedake-theater': [{ at: `players/${NAME}/vote`, set: { status: 'voting', 'round/actor': OTHER, 'round/answerIndex': 0 }, next: (r) => ({ 'round/number': r.round.number + 1 }), go: async (p) => { await p.evaluate('selectVote(2)'); await p.evaluate('submitVote()'); } }],
  'uso-jisho': [{ at: `votes/${NAME}`, set: { status: 'voting', choices: [{ text: 'あああ', author: OTHER }, { text: 'いいい', author: null }] }, next: (r) => ({ round: (r.round || 1) + 1 }), go: press('^投票する$'), later: true }],
  toomawashi: [{ at: `round/answers/${NAME}`, set: { 'round/explainer': OTHER }, next: (r) => ({ 'round/number': (r.round.number || 1) + 1 }), go: (p) => p.evaluate("chooseAnswer(encodeURIComponent('りんご'))") }],
  'kakure-number': [{ at: `round/guesses/${NAME}`, set: {}, next: (r) => ({ 'round/number': (r.round.number || 1) + 1 }), go: (p) => p.evaluate('submitGuess()') }],
  'tatoe-gp': [
    { at: `players/${NAME}/answer`, set: { status: 'answering', round: 1 }, next: (r) => ({ round: r.round + 1 }), go: async (p) => { await p.fill('#answer-input', 'くも'); await p.evaluate('submitAnswer()'); } },
    { at: `players/${NAME}/vote`, set: { status: 'voting', round: 1, answerOrder: [OTHER, 'きいろ'], [`players/${OTHER}/answer`]: 'ほし', 'players/きいろ/answer': 'つき' }, next: (r) => ({ round: r.round + 1 }), go: press('^この回答に投票$') },
  ],
  'pittari-meter': [{ at: `players/${NAME}/decided`, set: { status: 'guessing', 'round/speaker': OTHER, 'round/hint': 'ねこ' }, next: (r) => ({ 'round/number': (r.round.number || 1) + 1 }), go: (p) => p.evaluate('guestDecide()') }],
};
// later: 切れているあいだは席がないので、投票のボタンが出ない。戻ったあとに投票できることを見る
const pick = (room, at) => at.split('/').reduce((v, k) => v?.[k], room);
async function sending() {
  if (!SEND[app]) throw new Error('このアプリの送り方が SEND にない');
  const { guest, line, code } = await startGame();
  const errorsFrom = guest.errors.length;
  for (const [i, t] of SEND[app].entries()) {
    for (const next of (t.later ? [false] : [false, true])) {
      const label = `${i + 1}つ目・${next ? '次の回がはじまっていたら捨てる' : '同じ回なら届く'}`;
      await L.rest('PATCH', room$(code), { ...t.set, [t.at]: null });
      await sleep(1500);
      await offline(code, line, async () => {
        if (t.later) { check(label + ': 切れているあいだは投票のボタンが出ない', await t.go(guest.page).then(() => false, () => true)); return; }
        // 押したあと、つながるまで終わらない書き込みがある
        const sent = await Promise.race([t.go(guest.page).then(() => 'ok', (e) => String(e)), sleep(2500).then(() => 'ok')]);
        check(label + ': 送る操作ができた', sent === 'ok', sent);
        if (next) await L.rest('PATCH', room$(code), t.next(await roomOf(code)));
        await sleep(500);
      });
      await roomWhen(code, guestOf, 40000);
      if (t.later) { await sleep(1500); await t.go(guest.page); }
      await sleep(4500);
      const got = pick(await roomOf(code), t.at);
      check(label, next ? !got : got !== undefined && got !== false && got !== null, got);
      check(label + ': 在室に戻る', !!guestOf(await roomOf(code)), seatOf(await roomOf(code)));
    }
  }
  check('画面にエラーが出ない', guest.errors.slice(errorsFrom).filter((e) => /pageerror/.test(e)).length === 0, guest.errors.slice(0, 3));
}
// 一度切れて戻ったあと、自分で退出する。そのあと切れても・つながっても、席は戻らない
async function leaving() {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const line = await relay(guest);
  const code = await create(host);
  await join(guest, code);
  await sleep(1000);
  await offline(code, line);
  check('つながると、自分で在室に戻る', !!guestOf(await roomWhen(code, guestOf, 40000)));
  await sleep(1500);
  const called = await guest.page.evaluate(() => { const f = ['guestLeave', 'guestLeaveRoom', 'guestGoToTop', 'leaveGame'].find((n) => typeof window[n] === 'function'); if (f) window[f](); return f; });
  if (!called) await L.clickText(guest, /(退出する|退出|やめる|トップ(へ|に)(戻る|もどる))$/);
  await guest.page.waitForFunction(atTop, null, { timeout: 10000 });
  check('退出すると、席がなくなる', !guestOf(await roomWhen(code, (r) => !guestOf(r))));
  await sleep(4500);
  check('そのまま待っても戻らない', !guestOf(await roomOf(code)));
  line.hold(true); line.drop(true); await sleep(1500); line.hold(false);
  await sleep(9000);
  check('切れてつながっても戻らない', !guestOf(await roomOf(code)));
  await guest.context.close();
  await sleep(1500);
  check('ルームとホストはそのまま', hostOn(await roomOf(code)));
}
// 切れているあいだにホストが「退出」にした人は、つながっても戻らない（jinro だけ）
async function kicked() {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const line = await relay(guest);
  const code = await create(host);
  await join(guest, code);
  await sleep(1000);
  await offline(code, line, async () => {
    await L.clickText(host, /^退出$/);
    check('ホストが退出にした', !seatOf(await roomWhen(code, (r) => !r.players?.[NAME])));
  });
  check('つながると、トップに戻る', await guest.page.waitForFunction(atTop, null, { timeout: 40000 }).then(() => true, () => false));
  await sleep(4500);
  check('席は戻らない', !seatOf(await roomOf(code)), seatOf(await roomOf(code)));
}
// 参加者の通信が切れているあいだに期限が来ても、そのあいだにホストが戻って続けているルームは消さない。
// 切れた時刻だけが新しくなったら古い時刻では消さない・本当に期限が来たら消す、も見る（時刻は REST で動かすので、2分は待たない）
const TTL = 120000;
async function stale() {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const line = await relay(guest);
  const code = await create(host);
  await join(guest, code);
  await sleep(1000);
  await host.context.close();
  check('ホストが閉じると、切断になる', !hostOn(await roomWhen(code, (r) => !hostOn(r))));
  const raw = await L.rest('GET', room$(code));
  const at = room$(code) + (raw?.meta ? '/meta' : raw?.ctl ? '/ctl' : '');
  const goneWithLeft = (ms) => L.rest('PATCH', at, { hostConnected: false, hostDisconnectedAt: Date.now() - TTL + ms }); // あと ms で期限
  // 1) 切れているあいだに期限が来て、そのあいだにホストが戻っている（読み込み直して、はじめから新しい時刻で待たせる）
  await goneWithLeft(11000);
  await guest.page.reload();
  await sleep(4000);
  check('ホストを待つ画面になる', await blocked(guest));
  line.hold(true);
  line.drop(true);
  await sleep(9000);
  await L.rest('PATCH', at, { hostConnected: true, hostDisconnectedAt: null });
  const made = line.made();
  line.hold(false);
  for (let i = 0; i < 400 && line.made() === made; i += 1) await sleep(100); // つなぎ直すまでの間は、SDK が決める
  await sleep(6000);
  const room = await roomOf(code);
  check('つながった参加者の端末が、続いているルームを消さない', !!room && hostOn(room), room && { status: room.status, hostConnected: room.hostConnected });
  if (!room) return;
  // 2) 切れたまま、切れた時刻だけが新しくなる
  if (await guest.page.evaluate(atTop)) await join(guest, code);
  await goneWithLeft(8000);
  await sleep(2000);
  await goneWithLeft(18000);
  await sleep(8500);
  check('切れた時刻が新しくなったら、古い時刻の期限では消えない', !!(await roomOf(code)));
  check('期限が来たら、ルームを消す', !(await roomWhen(code, (r) => !r, 15000)));
  check('画面にエラーが出ない', guest.errors.filter((e) => /pageerror/.test(e)).length === 0, guest.errors.slice(0, 3));
}
// みんなにみせる画面（?watch=）も、切れた時刻が新しくなったら古い時刻で「終了しました」にしない（共通の土台だけ。RP_WORK を付けて動かす）
async function staleWatch() {
  const host = await L.newClient('host');
  const watch = await L.newClient('watch');
  const code = await create(host);
  const show = async () => { await L.open(watch, '?watch=' + code); await sleep(2500); };
  const ended = () => watch.page.evaluate(() => [...document.querySelectorAll('body *')].some((n) => /終了しました/.test(n.textContent)
    && !n.children.length && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden'));
  await show();
  check('はじめは、終わりの表示がない', !(await ended()));
  await host.context.close();
  await roomWhen(code, (r) => !hostOn(r));
  const raw = await L.rest('GET', room$(code));
  const at = room$(code) + (raw?.meta ? '/meta' : raw?.ctl ? '/ctl' : '');
  const goneWithLeft = (ms) => L.rest('PATCH', at, { hostConnected: false, hostDisconnectedAt: Date.now() - TTL + ms }); // あと ms で期限
  await goneWithLeft(10000);
  await show(); // 開きなおして、はじめから新しい時刻で待たせる
  check('期限の前は、終わりの表示がない', !(await ended()));
  await goneWithLeft(20000);
  await sleep(10500);
  check('切れた時刻が新しくなったら、古い時刻では終わりにしない', !!(await roomOf(code)) && !(await ended()));
  let done = false;
  for (let i = 0; i < 150 && !done; i += 1) { await sleep(100); done = await ended(); }
  check('期限が来たら、終わりの表示になる', done);
  check('画面にエラーが出ない', watch.errors.filter((e) => /pageerror/.test(e)).length === 0, watch.errors.slice(0, 3));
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

// 「ルームを作る」「参加する」の途中で、切断の予約の返事が届く前に切れる。返事を待ちつづける作りだと、席だけできて入口の画面で止まり、
// 押し直しても「その名前は使われている」になる
async function entering(who) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const target = who === 'host' ? host : guest;
  const line = await loseReply(target);
  let code;
  const t0 = Date.now();
  if (who === 'host') { line.arm(); code = await create(host); } else {
    code = await create(host);
    await sleep(1000);
    line.arm();
    await join(guest, code).catch(() => {}); // 入れたかは、このあとの画面で見る
  }
  check('予約の返事が失われた', line.lost === 1, line.lost);
  // ホストはルームコードが、参加者は自分の名前が、待合室に出る
  const shown = await target.page.waitForFunction((s) => document.body.innerText.includes(s), who === 'host' ? code : NAME, { timeout: 10000 }).then(() => true, () => false);
  check('そのまま待合室に入れる', shown && !(await target.page.evaluate(atTop)), Date.now() - t0);
  const here = (room) => (who === 'host' ? hostOn(room) : !!guestOf(room));
  check('ルームにいる', here(await roomWhen(code, here, 15000)));
  await sleep(5000);
  check('そのままいつづける', here(await roomOf(code)));
  if (who === 'host') {
    await join(guest, code);
    check('参加者が入れる', !!guestOf(await roomWhen(code, guestOf)));
  }
  await target.context.close();
  check('本当に閉じたら、切断になる', !here(await roomWhen(code, (r) => !here(r))));
}

// 読み込み直した直後、切断の予約の返事が届く前に切れる。返事を待ちつづける作りだと、「再接続しています」のまま進めない
async function reloaded(who) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const target = who === 'host' ? host : guest;
  const line = await loseReply(target);
  const code = await create(host);
  await join(guest, code);
  await sleep(1500);
  const here = (room) => (who === 'host' ? hostOn(room) : !!guestOf(room));
  check('はじめは在室', here(await roomWhen(code, here)));
  line.arm();
  await target.page.reload();
  const until = Date.now() + 10000;
  while (!line.lost && Date.now() < until) await sleep(50);
  check('予約の返事が失われた', line.lost === 1, line.lost);
  await sleep(1500);
  await roomWhen(code, here, 20000);
  await sleep(4000);
  check('つながると、自分で在室に戻る', here(await roomOf(code)));
  const shown = await target.page.evaluate(() => document.body.innerText);
  check('画面は、ルームの中', !(await target.page.evaluate(atTop)) && shown.includes('ほすと') && !(await blocked(target)), shown.slice(0, 200));
}

// 入る途中で（切断の予約の返事が届く前に）切れて、入口の画面のまま。「戻る」を押して、別のルームに参加しなおす。
// 前のルームを見る処理や席が残っていると、つながったあとで前のルームの画面に変わったり、前のルームが閉じたときにトップへ出されたりする
async function wentBack(who) {
  const host = await L.newClient('host');
  const other = await L.newClient('other');
  const me = await L.newClient('guest');
  const line = await loseReply(me);
  let wrong = who === 'guest' ? await create(other) : null;
  const code = await create(host);
  const offline = (async () => { while (!line.lost) await sleep(5); await sleep(40); await me.context.setOffline(true); })();
  line.arm();
  if (who === 'guest') await join(me, wrong).catch(() => {});
  else wrong = await create(me);
  await offline;
  await me.page.evaluate(() => firebase.database().goOffline()); // つなぎ直しの待ち時間（SDK が決める）を、検査に持ちこまない
  check('予約の返事が失われた', line.lost === 1, line.lost);
  await sleep(3500); // 返事を待つのをやめる時間
  if (await blocked(me)) { console.log('  「接続を待っています」の画面でふさがる（出るのは、その中の「退出する」）。ここでは見ない'); return; }
  check('切れているあいだは、入口の画面のまま', await me.page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.getClientRects().length && /(戻る|もどる)$/.test(b.textContent.trim()))));
  await L.clickText(me, /(戻る|もどる)$/);
  check('「戻る」でトップにもどる', await me.page.evaluate(atTop));
  await joinHere(me, NAME, code);
  await me.context.setOffline(false);
  await me.page.evaluate(() => firebase.database().goOnline());
  check('つながると、選び直したルームに入れる', !!guestOf(await roomWhen(code, guestOf, 20000)));
  await sleep(4000);
  const before = await roomOf(wrong);
  check(who === 'guest' ? '前のルームに席が残らない' : '作りかけのルームが残らない', who === 'guest' ? !!before && !JSON.stringify(before.players || {}).includes(NAME) : !before, before);
  if (who === 'guest') { await closeRoom(other); check('前のルームが閉じた', !(await roomWhen(wrong, (r) => !r))); }
  await sleep(3000);
  check('前のルームの中身が、あとから作られない', !(await roomOf(wrong)), await roomOf(wrong));
  check('選び直したルームにいつづける', !!guestOf(await roomOf(code)) && !(await me.page.evaluate(atTop)));
  const shown = await me.page.evaluate(() => document.body.innerText);
  check('画面は、選び直したルームのもの', shown.includes('ほすと') && !/閉じられた|終わりました|終わったよ/.test(shown), shown.slice(0, 200));
}

// 退出を押し、切断の予約の取り消しがサーバーに届いて、その返事が来る前に切れる（取り消しを待ちつづけると、退出できず「いる」のまま残る）
// again: ルームの予約の取り消しの返事が失われたあと、もう一度押してトップへもどり、すぐ入り直す（1回目の残りが、あとから新しい席を消さないか）
async function leaveLost(role, again = false) {
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const who = role === 'host' ? host : guest;
  const line = await loseReply(who, again ? /"a":"oc","b":\{"p":"\/[^"/]+\/[^"/]+"/ : /"a":"oc"/);
  const code = await create(host);
  await join(guest, code);
  await sleep(2500);
  check('はじめは在室', !!guestOf(await roomOf(code)));
  line.arm();
  const press = async () => {
    if (role === 'host') { await closeRoom(host); return; }
    // 見えているボタンを押す。待合室に退出のボタンが見えていないアプリだけ、ボタンに付いている関数を呼ぶ
    const LEAVE = /(退出する|退出|やめる|トップ(へ|に)(戻る|もどる))$/;
    const label = await guest.page.evaluate((src) => [...document.querySelectorAll('button')].some((b) => !b.disabled && b.getClientRects().length && new RegExp(src).test(b.textContent.replace(/\s+/g, ''))), LEAVE.source);
    if (label) { await L.clickText(guest, LEAVE); return; }
    await guest.page.evaluate(() => { const f = ['guestLeave', 'guestLeaveRoom', 'guestGoToTop', 'leaveGame', 'goToTop'].find((n) => typeof window[n] === 'function'); window[f](); });
  };
  await press();
  const t0 = Date.now();
  const top = (ms) => who.page.waitForFunction(atTop, null, { timeout: ms }).then(() => true, () => false);
  if (again) {
    await sleep(700);
    if (!(await guest.page.evaluate(atTop))) await press().catch(() => {});
    check('トップにもどる（9秒以内）', await top(9000), Date.now() - t0);
    check('取り消しの返事が失われた', line.lost === 1, line.lost);
    await joinHere(guest, NAME, code);
    check('同じ名前で入り直せる', !!(await roomWhen(code, (r) => guestOf(r))), Date.now() - t0);
    await sleep(Math.max(0, 7000 - (Date.now() - t0)));
    check('入り直した席は、あとから消えない', !!guestOf(await roomOf(code)));
    check('入り直した人の画面は、ルームの中のまま', !(await guest.page.evaluate(atTop)));
    return;
  }
  let left = await top(9000);
  check('取り消しの返事が失われた', line.lost === 1, line.lost);
  check('退出するとトップにもどる（9秒以内）', left, Date.now() - t0);
  if (!left) { await press(); left = await top(6000); check('もう一度押すとトップにもどる（6秒以内）', left); }
  if (role === 'host') {
    check('ホストが閉じたルームは消える', !(await roomWhen(code, (r) => !r)));
    await sleep(3000);
    check('中身のないルームができない', !(await roomOf(code)));
    return;
  }
  const room = await roomWhen(code, (r) => r && !guestOf(r));
  check('退出した人が「いる」のまま残らない', !!room && !guestOf(room), room?.players?.[NAME]);
}

(async () => {
  await L.startServer();
  await L.launch();
  if (ANY) await L.loadRules();
  if (scenario === 'same-name') await sameName();
  else if (scenario === 'play-host') await playing();
  else if (scenario === 'play-guest') await playingGuest();
  else if (scenario === 'send-guest') await sending();
  else if (scenario === 'leave-guest') await leaving();
  else if (scenario === 'enter-host' || scenario === 'enter-guest') await entering(scenario.slice(6));
  else if (scenario === 'reload-guest' || scenario === 'reload-host') await reloaded(scenario.slice(7));
  else if (scenario === 'back-guest' || scenario === 'back-host') await wentBack(scenario.slice(5));
  else if (scenario === 'leave-lost') await leaveLost('guest');
  else if (scenario === 'close-lost') await leaveLost('host');
  else if (scenario === 'leave-again') await leaveLost('guest', true);
  else if (scenario === 'kick-guest') await kicked();
  else if (scenario === 'expire-host') await dropped('host', true);
  else if (scenario === 'stale-guest') await stale();
  else if (scenario === 'stale-watch') await staleWatch();
  else if (scenario === 'close-host' || scenario === 'gone-host') await dropped('host', false, scenario.slice(0, -5));
  else if (scenario.startsWith('drop-')) await dropped(scenario.slice(5));
  else if (scenario.startsWith('twice-')) await twice(scenario.slice(6));
  else await late(scenario.slice(5));
  check('本番あての通信なし', L.T.violations.length === 0, L.T.violations.slice(0, 3));
  console.log(`${app} ${scenario}: pass ${L.T.pass} / fail ${L.T.failures.length}`);
  process.exit(L.T.failures.length ? 1 : 0);
})().catch((e) => { console.log(`${app} ${scenario}: 例外 ${e.stack}`); process.exit(1); });
