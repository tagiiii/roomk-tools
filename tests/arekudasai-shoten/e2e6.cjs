// あれください商店 E2E その6（2026-12-28）: 番を決めた書き込みの返事が来る前に、ホストが待合室へもどって設定を変えたとき。
// そのあいだに入った人が、ホストの書き込みで消えない（送るほうを止めて、決まった順で起こす）
//  A. 「この番を飛ばす」→「待合室へ」→ 時間（そのあいだに、人が入る）
//  B. 止まっていないときは、これまでどおり、押したらすぐホストの画面に出る
// 隔離エミュレーターだけを使う（本番には接続しない）。README.md を参照
const L = require('./lib.cjs');
const { check, sleep, rest, roomWhen, waitScreen, waitText, waitFor, text } = L;

// 送るほうだけを止められるようにする（通信がおそくて、返事を待っているあいだを作る）
async function slowOut(c) {
  const net = { hold: false, queue: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (net.hold) net.queue.push([server, m]); else server.send(m); });
    server.onMessage((m) => ws.send(m));
  });
  net.release = () => { net.hold = false; for (const [to, m] of net.queue.splice(0)) to.send(m); };
  return net;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const h = await L.newClient('host');
  const a = await L.newClient('a'), b = await L.newClient('b'), c = await L.newClient('c');
  const net = await slowOut(h);
  const code = await L.createRoom(h, 'ホスト');
  await L.joinRoom(a, 'あおい', code);
  await L.joinRoom(b, 'みどり', code);
  await waitText(h, '#peopleCount', '3人');

  const roomOf = () => rest('GET', L.ROOMS + '/' + code);
  const people = async () => Object.keys((await roomOf()).players);
  const time = (n) => h.page.locator('#timeSeg .ak-seg__btn').nth(n);
  // 返事を通したあとの 1.5 秒、その人が一度も消えないかを見る（消えても、その人の端末が数秒でもどすので、おわりだけ見ても気づけない）
  const stays = async (name) => {
    const until = Date.now() + 1500;
    while (Date.now() < until) { if (!(await people()).includes(name)) return false; await sleep(40); }
    return true;
  };

  // ── A. 「この番を飛ばす」→「待合室へ」→ 時間 ──
  await time(1).click();
  const before = (await roomWhen(code, (r) => r.set && r.set.time != null)).set.time;
  await h.page.click('#btnStartGame');
  for (const x of [h, a, b]) await waitScreen(x, 'game');
  await sleep(300);
  net.hold = true;
  await h.page.click('#btnSkip');  // どちらの確かめも、部品が「はい」を押す
  await sleep(100);
  await h.page.click('#btnLobby');
  await waitScreen(h, 'waiting');
  await sleep(600); // 待合室が出てから0.5秒は、「ホストも遊ぶ」の切りかえを受けない
  await time(0).click();
  await sleep(100);
  await L.open(c, '?room=' + code);
  await waitScreen(c, 'join');
  await c.page.fill('#guestName', 'きいろ');
  await c.page.click('#btnJoinRoom');
  await waitFor(async () => ['waiting', 'game'].includes(await L.screen(c)));
  let room = await roomOf();
  check('A1 返事を止めているあいだは、ホストの操作は届いていない', room.status === 'play' && room.set.time === before, { status: room.status, set: room.set });
  check('A2 そのあいだに入った人がいる', (await people()).includes('きいろ'), await people());
  net.release();
  check('A3 そのあいだに入った人が消えない', await stays('きいろ'), await people());
  room = await roomWhen(code, (r) => r.status === 'waiting' && r.set.time !== before);
  check('A4 待合室にもどり、時間も届く', room.status === 'waiting' && room.set.time !== before, { status: room.status, set: room.set });
  for (const x of [h, a, b, c]) check('A5 待合室の画面: ' + x.label, await waitScreen(x, 'waiting').then(() => true, () => false), await L.screen(x));
  check('A6 ホストの画面に、入った人がいる', await waitText(h, '#peopleCount', '4人').then(() => true, () => false), await text(h, '#peopleCount'));

  // ── B. 止まっていないとき ──
  const now = (n) => time(n).getAttribute('aria-pressed');
  await time(1).click();
  const shown = await now(1);
  check('B1 押したらすぐ、ホストの画面に出る', shown === 'true', shown);
  check('B2 ルームにも届く', (await roomWhen(code, (r) => r.set.time === before)).set.time === before);
  check('B3 ホストの知らせに、失敗は出ていない', !(await text(h, '#roomk-toast') || '').includes('ませんでした'), await text(h, '#roomk-toast'));
  await L.finishAll(server);
})().catch((e) => { console.error('例外', e); process.exit(1); });
