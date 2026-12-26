// あれください商店 E2E その5: 通信が切れている間に送った分が、つながったあとに次の番に入らない
// 隔離エミュレーターだけを使う（本番には接続しない）。README.md を参照
const net = require('net');
const L = require('./lib.cjs');
const { check, sleep, roomWhen, gameOf, waitScreen, waitText, text, rest, shot } = L;

// SDK の接続を止める・もどす（止めている間に書いた分は、もどしたときにまとめて届く）
const offline = (c) => c.page.evaluate(() => window.firebase.database().goOffline());
const online = (c) => c.page.evaluate(() => window.firebase.database().goOnline());

// 中継をはさんで、通信をだまって止める（端末は切れたことに気づかないまま押せる）
async function relay(c) {
  const db = new URL(L.DB);
  const pairs = [];
  let mute = false;
  const proxy = net.createServer((b) => {
    const s = net.connect(Number(db.port), db.hostname);
    pairs.push([b, s]);
    b.on('data', (d) => { if (!mute) s.write(d); });
    s.on('data', (d) => { if (!mute) b.write(d); });
    b.on('close', () => s.destroy());
    s.on('close', () => { if (!mute) b.destroy(); });
    b.on('error', () => {});
    s.on('error', () => {});
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const from = `useEmulator('${db.hostname}', ${db.port})`;
  await c.page.route('**/rtdb-utils.js*', async (route) => {
    const res = await route.fetch();
    const src = await res.text();
    if (!src.includes(from)) throw new Error('relay: エミュレーターの設定が見つからない');
    await route.fulfill({ response: res, body: src.replace(from, `useEmulator('${db.hostname}', ${proxy.address().port})`) });
  });
  return {
    quiet() { mute = true; },
    serverNotices() { pairs.forEach(([, s]) => s.destroy()); },   // サーバーの側だけが、切れたことに気づく
    back() { mute = false; pairs.forEach(([b]) => b.destroy()); },
  };
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host'); host.name = 'ホスト';
  const a = await L.newClient('a'); a.name = 'あおい';
  const b = await L.newClient('b'); b.name = 'みどり';
  const players = [host, a, b];
  const line = await relay(b);
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(a, 'あおい', code);
  await L.joinRoom(b, 'みどり', code);
  await waitText(host, '#peopleCount', '3人');
  await host.page.click('#offerSeg .ak-seg__btn:has-text("なし")');
  await roomWhen(code, (r) => r.set && r.set.offer === 0);
  await host.page.click('#btnStartGame');
  for (const c of players) await waitScreen(c, 'game');

  let g = await gameOf(code);
  const seat = (c) => g.seats.indexOf(c.name);
  const setTurn = async (c) => {
    await rest('PUT', `${L.ROOMS}/${code}/play/${g.id}/turn`, seat(c));
    await waitText(c, '#stage', 'あなたのほしい物');
  };
  const sendHint = async (c) => {
    await waitText(c, '#stage', 'あなたのほしい物');
    await c.page.click('#stage .ak-chip-btn');
    await c.page.click('#stage button:has-text("これください！")');
  };
  const give = async (c) => {
    await waitText(c, '#stage', 'どうする？');
    await c.page.click('#shelf button.ak-card');
    await c.page.click('#stage button:has-text("この品物を出す")');
    await waitText(c, '#stage', '箱に入れて出したよ');
  };
  const decline = async (c) => {
    await waitText(c, '#stage', 'どうする？');
    await c.page.click('#stage .ak-choice:has-text("出さない")');
  };
  // みどりの通信がだまって止まる → もどる
  const cut = async () => { line.quiet(); await sleep(300); };
  const gone = async () => { line.serverNotices(); await roomWhen(code, (r) => !r.players[b.name]); };
  const joined = async (c) => { await roomWhen(code, (r) => !!r.players[c.name], 20000); await sleep(1500); };

  // ── 1番目: 切れている間のヒントは、飛ばしたあとの次のお客さんの番に入らない ──
  await setTurn(a);
  await offline(a);
  await waitText(host, '#stage', '通信が切れているよ');
  await sendHint(a);
  await host.page.click('#stage button:has-text("この番を飛ばす")');
  await roomWhen(code, (r) => L.turnOf(r).n === 2);
  await online(a);
  await joined(a);
  await L.closeCards(players);
  g = await gameOf(code);
  check('late hint not in next turn', g.r.n === 2 && !g.r.h, g.r);
  const next = players.find((c) => c.name === g.seats[g.S.turn]);
  check('next customer', next !== a);
  await waitText(next, '#stage', 'あなたのほしい物');
  check('next customer can choose hints', (await next.page.$$('#stage .ak-chip-btn')).length > 0);
  await shot(next, '51-late-hint');

  // ── 2番目: 切れている間の「この品物を出す」は、次の番で出したことにならない ──
  await setTurn(host);
  await sendHint(host);
  await waitText(b, '#stage', 'どうする？');
  await cut();
  await give(b);
  await gone();
  await decline(a);
  await host.page.click('#stage button:has-text("べつの物にする")');
  await roomWhen(code, (r) => L.turnOf(r).n === 3);
  line.back();
  await joined(b);
  await L.closeCards(players);
  g = await gameOf(code);
  check('late item not in next turn', g.r.n === 3 && !g.r.d, g.r);
  await setTurn(a);
  await sendHint(a);
  await waitText(b, '#stage', 'どうする？');
  check('shop can decide again', !(await text(b, '#stage')).includes('箱に入れて出したよ'));
  await shot(b, '52-late-item');

  // ── 3番目: 切れている間の「おすすめ」は、次の番の箱に付かない ──
  await give(host);
  await decline(b);
  await waitText(b, '#stage', 'おすすめしよう');
  await cut();
  await b.page.click('#stage button.ak-offer--vote');
  await waitText(b, '#stage', 'あなたのおすすめ');
  await gone();
  await a.page.click('#stage button.ak-offer');
  await roomWhen(code, (r) => L.turnOf(r).n === 4);
  line.back();
  await joined(b);
  await L.closeCards(players);
  await setTurn(a);
  await sendHint(a);
  await give(host);
  await decline(b);
  await waitText(b, '#stage', 'おすすめしよう');
  await waitText(a, '#stage', 'どの箱を受け取る？');
  g = await gameOf(code);
  check('late vote not in next turn', g.r.n === 4 && !g.r.v, g.r);
  check('no vote mark', !(await text(b, '#stage')).includes('あなたのおすすめ') && !(await text(a, '#stage')).includes('おすすめ 1'));

  await L.finishAll(server);
})().catch(async (e) => { console.error(e); process.exit(1); });
