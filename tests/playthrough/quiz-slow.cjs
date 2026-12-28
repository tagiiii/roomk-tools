// クイズパック: 自分の答えの返事を待っているあいだに届いた、ほかの人の答え・参加が消えないか（ルーム・ホストも答える・参加者3人）
// 通信がおくれているところは、画面とエミュレーターのあいだで止めて作る（どの順で届いたかを、毎回同じにする）。
//  A. 時間切れ／B. ホストの締め切り／C. 全員の回答／D・E. 切れて戻った直後（参加者・ホスト）／F. 退出
// 2026-12-28。SDK の性質は docs/development/rtdb.md「Realtime Database 実装ルール」
const L = require('./lib.cjs')('quiz');
const { check, sees, press, room, sleep, rest } = L;

// 通信を止められるようにする。up（正規表現）に合うものから後ろの送信と、down が真のあいだの受信を止めておく
async function gate(c) {
  const net = { up: null, down: false, ups: [], downs: [], links: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    net.links.push(ws, server);
    ws.onMessage((m) => send(server, m));
    server.onMessage((m) => { if (net.down) net.downs.push([ws, m]); else ws.send(m); });
  });
  const send = (server, m) => { if (net.up && (net.ups.length || net.up.test(m))) net.ups.push([server, m]); else server.send(m); };
  net.hear = () => { net.down = false; for (const [ws, m] of net.downs.splice(0)) ws.send(m); };
  // 止めていたものを送る。until を渡すと、それに合うものから後ろは、止めたままにする
  net.pass = (until = null) => { net.up = until; for (const [server, m] of net.ups.splice(0)) send(server, m); };
  net.cut = async () => { for (const s of net.links.splice(0)) await s.close().catch(() => {}); };
  return net;
}
const ANSWER = /"p":"[^"]*\/answers\//; // 自分の答え
const LEAVE_SET = /"a":"om?"/; // 切断の予約
const LEAVE_CANCEL = /"a":"oc"/; // 切断の予約の取り消し

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 375, height: 667 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 667 } });
  const netH = await gate(H);
  const netA = await gate(A);
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await press(H, /連続2択クイズ/, { sel: '#screen-lobby .qz-pack-card' });
  await press(H, /^10問$/);
  await press(H, /^なし$/);
  await H.page.check('#set-host-plays');
  await sees([H, A, B], 'ホストも答える', '3人');
  await press(H, /^スタート$/, { sel: '#btnRoomStart' });

  const at = `${L.ROOMS}/${code}`;
  const pick = (c, i = 0) => press(c, i ? /^②/ : /^①/, { sel: '#playChoices button' });
  // 問題が出るのを待って、答えの置き場所を返す
  const begin = async (i, clients) => {
    const r = await room(code, `Q${i + 1}: 問題が出る`, (x) => x.status === 'question' && x.game.index === i);
    await sees(clients, `Q${i + 1}: 画面に出る`, `Q${i + 1}/10`);
    await Promise.all(clients.map((c) => c.page.waitForSelector('#playChoices button:enabled', { state: 'visible' })));
    return `g${r.game.id}q${i}`;
  };
  const got = (key, ...names) => (r) => names.every((n) => r.answers[key][n]?.choice != null);
  const revealed = (r) => r.status === 'reveal';
  const next = async () => { await press(H, /^次の問題へ$/); };

  // ── A. 時間切れ: ホストの答えの返事が来ないうちに締め切りの時刻が過ぎる。みみの答えは、間に合っている（ホストに届くのがおそい）──
  let key = await begin(0, [H, A, B]);
  const now = await H.page.evaluate(() => RoomkRTDB.now());
  await rest('PATCH', at + '/game', { limitSec: 20, startedAt: now - 17000 });
  await sees(H, 'A 残り時間が出る', /のこり\d秒/);
  netH.up = ANSWER; netH.down = true;
  await pick(H);
  await pick(B);
  await room(code, 'A みみの答えが、時間内に届いている', got(key, 'みみ'));
  await sleep(Math.max(0, now + 3000 + 1000 + 500 - await H.page.evaluate(() => RoomkRTDB.now()))); // ホストの端末が締め切りを始めるまで
  netH.hear();
  await sleep(300);
  netH.pass();
  let r = await room(code, 'A 時間切れで正解発表になる', revealed);
  check('A 間に合ったみみの答えが、消えずに数えられている', r.answers[key]['みみ']?.choice === 0 && r.results[key].picks['みみ'] === 0, r.results?.[key]);
  check('A ホストの答えも数えられている', r.results?.[key]?.picks?.[host] === 0, r.results?.[key]);
  await sees([H, A, B], 'A 全員の画面が正解発表になる', '正解:');
  await next();

  // ── B. ホストが答えてすぐ締め切る。返事が来る前に、みみが答える ──
  await rest('PATCH', at + '/game', { limitSec: 0 });
  key = await begin(1, [H, A, B]);
  netH.up = ANSWER;
  await pick(H);
  await press(H, /^締め切って正解を見る$/);
  await sleep(1500); // 1秒後に、ホストの端末が締め切りを始める
  await pick(B);
  await room(code, 'B みみの答えが届いている', got(key, 'みみ'));
  await sleep(300);
  netH.pass();
  r = await room(code, 'B 正解発表になる', revealed);
  check('B みみの答えが、消えずに数えられている', r.answers[key]['みみ']?.choice === 0 && r.results[key].picks['みみ'] === 0, r.results?.[key]);
  await sees([H, A, B], 'B 全員の画面が正解発表になる', '正解:');
  await next();

  // ── C. ホストが最後に答えて全員そろう。返事が来る前に、そらが入る ──
  key = await begin(2, [H, A, B]);
  await pick(A);
  await pick(B);
  await sees(H, 'C ホストのほかは答えた', '回答2/3人');
  netH.up = ANSWER;
  await pick(H);
  await sleep(1300); // 0.8秒後に、ホストの端末が締め切りを始める
  await L.joinRoom(C, 'そら', code);
  netH.pass();
  let gone = 0; // 入ったばかりのそらが、いちどでも消えたか
  for (const until = Date.now() + 1500; Date.now() < until; await sleep(20)) if (!(await L.roomOf(code)).players['そら']) gone += 1;
  check('C 入ったそらは、消えない', gone === 0, gone);
  r = await L.roomOf(code);
  check('C そらが答えるまで待つ', r.status === 'question' && r.scores['そら']?.fromIndex === 2, { status: r.status, そら: r.scores['そら'] });
  if (r.status === 'question') await pick(C);
  r = await room(code, 'C そらも答えると、正解発表になる', revealed);
  check('C 4人の答えが数えられている', r.results?.[key]?.answered === 4, r.results?.[key]);
  await next();

  // ── D・E. 通信が切れて戻った直後に答える。在室に戻す書きこみが、そのあいだに届いた答えを消さない ──
  const comeBack = async (tag, i, c, net, name) => {
    key = await begin(i, [H, A, B, C]);
    net.up = LEAVE_SET;
    await net.cut();
    const off = (x) => (c === H ? x.hostConnected === false : !x.players[name]);
    await room(code, `${tag} 通信が切れた`, off);
    for (const until = Date.now() + 15000; Date.now() < until && !net.ups.length;) await sleep(50);
    await pick(c);
    net.pass(ANSWER); // 切断の予約だけが届き、在室に戻す書きこみが始まる
    await sleep(500);
    await pick(B);
    await room(code, `${tag} みみの答えが届いている`, got(key, 'みみ'));
    await sleep(300);
    net.pass();
    await room(code, `${tag} 在室に戻り、答えも届く`, (x) => !off(x) && got(key, name)(x));
    r = await L.roomOf(code);
    check(`${tag} みみの答えは、消えていない`, r.answers[key]['みみ']?.choice === 0, r.answers[key]);
    await press(H, /^締め切って正解を見る$/);
    r = await room(code, `${tag} 正解発表になる`, revealed);
    check(`${tag} 2人の答えが数えられている`, r.results?.[key]?.answered === 2, r.results?.[key]);
    await next();
  };
  await comeBack('D 参加者', 3, A, netA, 'あお');
  await comeBack('E ホスト', 4, H, netH, host);

  // ── F. 退出を押した直後に、答えも押していた。退出の書きこみが、そのあいだに届いた答えを消さない ──
  key = await begin(5, [H, A, B, C]);
  netA.up = LEAVE_CANCEL;
  await press(A, /^退出する$/);
  await pick(A);
  netA.pass(ANSWER);
  await sleep(500);
  await pick(B);
  await room(code, 'F みみの答えが届いている', got(key, 'みみ'));
  await sleep(300);
  netA.pass();
  r = await room(code, 'F あおが抜ける', (x) => !x.players['あお'] && !x.scores['あお']);
  check('F みみの答えは、消えていない', r.answers[key]['みみ']?.choice === 0, r.answers[key]);
  await sees(A, 'F あおはトップへ戻る', 'ルームに参加する');
  await pick(C);
  await pick(H);
  r = await room(code, 'F 残りの3人が答えると、正解発表になる', revealed);
  check('F 3人の答えが数えられている', r.results?.[key]?.answered === 3, r.results?.[key]);
  await press(H, /^ルームを閉じる$/);
  await room(code, 'ホストが閉じると、ルームは消える', (x) => x === null);
});
