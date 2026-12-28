// 通信が切れて戻った直後に曲が終わっても、そのあいだに入った人・変えたコースが消えない（2026-12-28）。
// 戻ると、参加者の端末は「切断の予約 → 返事 → つながっている印を直す（ルーム全体の書き込み）」の順に進む。予約の返事を待つあいだに
// 曲が終わると、点を送る書き込み（自分の分だけ）と重なる。その端末の送るほうの通信を止めて、決まった順で起こす
const L = require('./lib.cjs');
const { check, sleep } = L;

// c の送るほうの通信を、holdFrom を含むものから先だけ止める（ページを開く前に呼ぶ。届くほうは止めない）
async function slowOut(c) {
  const net = { holdFrom: null, hold: false, queue: [], links: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    net.links = [ws, server];
    ws.onMessage((m) => {
      if (net.holdFrom && String(m).includes(net.holdFrom)) { net.hold = true; net.holdFrom = null; }
      if (net.hold) net.queue.push([server, m]); else server.send(m);
    });
    server.onMessage((m) => ws.send(m));
  });
  const pass = (list) => { for (const [to, m] of list) to.send(m); };
  net.has = (word) => net.queue.some(([, m]) => String(m).includes(word));
  net.passUntil = (word) => pass(net.queue.splice(0, net.queue.findIndex(([, m]) => String(m).includes(word)))); // word を含むものの手前まで通す
  net.release = () => { net.hold = false; pass(net.queue.splice(0)); };
  net.cut = async () => { for (const s of net.links.splice(0)) await s.close(); }; // 1回切る（端末は、すぐにつなぎ直す）
  return net;
}
async function until(cond, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) if (await cond()) return true;
  return false;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const g1 = await L.newClient('g1');
  const g2 = await L.newClient('g2');
  const net = await slowOut(g1);
  g1.offlineOk = true; // わざと切る

  const code = await L.createRoom(host, 'やさしい', 'はやい');
  await L.joinRoom(g1, 'あおい', code);
  await L.open(g2, '?room=' + code); // みどりは、まだ入らない
  await L.waitScreen(g2, 'pb-join');
  await g2.page.fill('#pb-join-name', 'みどり');
  await g1.page.click('#pb-guest-start');
  await L.waitPlaying(g1, 20000);
  let room = await L.roomWhen(code, (r) => r.online?.['あおい']?.playing === true);
  check('用意: あおいが遊んでいる', room.online?.['あおい']?.playing === true, room.online);

  // 切れて、すぐ戻る。切断の予約（"a":"o"）から先を止める
  net.holdFrom = '"a":"o"';
  await net.cut();
  room = await L.roomWhen(code, (r) => !r.online?.['あおい']);
  check('用意: 切れると、つながっている印が消える', !room.online?.['あおい'], room.online);
  check('用意: 戻って、切断の予約を送るところで止まった', await until(() => net.hold));
  // 曲を最後まで進める（画面の時計を先へ飛ばす）→ 点を送る
  await g1.page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 600000; });
  await L.waitResult(g1);
  check('用意: 点を送った（まだ届いていない）', await until(() => net.has('/players/')) && !Number.isFinite((await L.roomOf(code)).players['あおい'].best));
  // 予約だけを通す → 返事が来て、つながっている印を直す書き込みが始まる
  net.passUntil('/players/');
  await sleep(500);
  // そのあいだに、みどりが入り、進行役がコースを変える
  await g2.page.click('#pb-join-go');
  room = await L.roomWhen(code, (r) => !!r.players?.['みどり']);
  check('用意: みどりが入った', !!room.players?.['みどり'], room.players);
  await host.page.click('#pb-host-change-open');
  await L.pick(host, '#pb-change-courses', 'ふつう');
  await host.page.click('#pb-change-ok');
  room = await L.roomWhen(code, (r) => r.version === 2);
  check('用意: コースが変わった・点はまだ届いていない', room.course === 'normal' && !Number.isFinite(room.players['あおい'].best), room);
  await sleep(400);
  net.release();

  room = await L.roomWhen(code, (r) => Number.isFinite(r.players?.['あおい']?.best) && !!r.online?.['あおい']);
  await sleep(800);
  room = await L.roomOf(code);
  check('あとから入ったみどりが残る', !!room.players?.['みどり'] && !!room.online?.['みどり'], { players: room.players, online: room.online });
  check('進行役が変えたコースのまま', room.version === 2 && room.course === 'normal', { version: room.version, course: room.course });
  check('あおいの点は、遊んだときのコースの分として届く', room.players['あおい'].best === 0 && room.players['あおい'].v === 1, room.players['あおい']);
  check('あおいの、つながっている印が戻る（遊んでいない）', room.online?.['あおい']?.playing === false, room.online);
  await sleep(4500); // 自分がルームにいないと、3秒ほどで「ルームから出たよ」と出て、はじめの画面にもどる
  check('みどりは、ルームから出されない', (await L.screen(g2)) === 'pb-guest', await L.screen(g2));
  const rows = await L.rankingRows(host, '#pb-host-ranking');
  check('進行役の画面にも、2人ともいる', rows.length === 2 && rows.every((r) => !r.away), rows);
  // そのあとも、ふつうに退出できる
  await g1.page.click('#pb-back');
  await g1.page.click('#pb-guest-leave');
  await L.waitScreen(g1, 'pb-top');
  room = await L.roomWhen(code, (r) => !r.players?.['あおい']);
  check('あおいが退出しても、みどりは残る', !room.players?.['あおい'] && !!room.players?.['みどり'], room.players);

  await L.finishAll(server);
})().catch((e) => { console.log(e); process.exit(2); });
