// とりせつ解除班 E2E その3（2026-12-28）: ホストの書き込みの返事が来る前に、ホストが次の操作をしたとき。
// そのあいだに入った人・抜けた人・ほかの人が自分で付けた「読むだけ」が、ホストの書き込みで元に戻らない（送るほうを止めて、決まった順で起こす）
//  A. 「読むだけ」→ むずかしさを変える（そのあいだに、人が入る・ほかの人が自分に「読むだけ」を付ける）
//  B. 「読むだけをやめる」→「はじめる」（そのあいだに、人が入る・待合室のままの画面で、もう一度「読むだけ」を押す）
//  C. 止まっていないときは、これまでどおり、押したらすぐホストの画面に出る
//  D. 「読むだけ」→ むずかしさ → ほかの人の「読むだけ」（そのあいだに、その人が退出する）
//  E. しかけの操作 →「待合室へ」→ むずかしさ（そのあいだに、人が入る）
//  F. 「待合室へ」を押した直後（返事が来る前）の「読むだけ」は受ける
// 隔離エミュレーターだけを使う（本番には接続しない）。README.md を参照
const L = require('./lib.cjs');
const { check, sleep, roomOf, roomWhen, text, waitText, waitScreen, waitFor } = L;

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
  const g1 = await L.newClient('g1'), g2 = await L.newClient('g2'), g3 = await L.newClient('g3');
  const net = await slowOut(h);
  const code = await L.createRoom(h, 'メンター');
  await L.joinRoom(g1, 'あお', code);
  await waitText(h, '#screen-waiting', 'あお');

  const roBtn = (name) => h.page.locator('.tk-person', { hasText: name }).locator('button', { hasText: '読むだけ' });
  const level = (key) => h.page.locator('#levelSeg button', { hasText: L.E.LEVELS[key].label });
  const pressed = (key) => level(key).getAttribute('aria-pressed');
  // 返事を通したあとの 1.5 秒、その人が一度も消えないかを見る（消えても、その人の端末が数秒でもどすので、おわりだけ見ても気づけない）
  const stays = async (name) => {
    const until = Date.now() + 1500;
    while (Date.now() < until) { if (!(await roomOf(code)).players?.[name]) return false; await sleep(40); }
    return true;
  };

  // ── A. 「読むだけ」→ むずかしさ ──
  net.hold = true;
  await roBtn('あお').click();
  await level('hard').click();
  await L.joinRoom(g2, 'みどり', code);
  await g2.page.check('#roSelf');
  await roomWhen(code, (r) => r.players['みどり']?.ro === true);
  let room = await roomOf(code);
  check('A1 返事を止めているあいだは、ホストの操作は届いていない', room.players['あお'].ro !== true && room.set?.level !== 'hard', room.set);
  net.release();
  check('A2 そのあいだに入った人が消えない', await stays('みどり'), Object.keys((await roomOf(code)).players));
  room = await roomWhen(code, (r) => r.set.level === 'hard' && r.players['あお'].ro === true);
  check('A3 むずかしさも「読むだけ」も届く', room.set.level === 'hard' && room.players['あお'].ro === true, { set: room.set, players: room.players });
  check('A4 ほかの人が自分で付けた「読むだけ」も残る', room.players['みどり']?.ro === true, room.players);
  check('A5 ホストの画面も、えらんだむずかしさ', await waitFor(async () => (await pressed('hard')) === 'true'), await pressed('hard'));

  // ── B. 「読むだけをやめる」→「はじめる」 ──
  await g2.page.uncheck('#roSelf');
  await roomWhen(code, (r) => r.players['みどり'].ro !== true);
  await waitFor(async () => (await roBtn('みどり').textContent()).trim() === '読むだけにする');
  net.hold = true;
  await roBtn('あお').click();
  await h.page.click('#btnStartGame');
  await sleep(100);
  // 返事が来るまで待合室の画面のまま。ここで押した「読むだけ」は、はじまる回には入らないので、受けない
  const still = await L.screen(h);
  if (still === 'waiting') await roBtn('みどり').click();
  await L.joinRoom(g3, 'きいろ', code);
  net.release();
  check('B1 そのあいだに入った人が消えない', await stays('きいろ'), Object.keys((await roomOf(code)).players));
  room = await roomWhen(code, (r) => r.status === 'play');
  check('B2 はじまる', room.status === 'play' && room.players['あお'].ro !== true, { status: room.status, players: room.players });
  check('B3 そのあいだに入った人も、この回に入る', room.game?.seats?.includes('きいろ'), room.game?.seats);
  check('B5 「はじめる」のあとに押した「読むだけ」は付かない', room.players['みどり']?.ro !== true, { still, players: room.players });
  for (const c of [h, g1, g2, g3]) check('B4 画面が進む: ' + c.label, await waitScreen(c, 'game').then(() => true, () => false), await L.screen(c));

  // ── C. 止まっていないとき ──
  await h.page.click('#btnLobby');
  for (const c of [h, g1, g2, g3]) await waitScreen(c, 'waiting');
  await sleep(500);
  await level('easy').click();
  const now = await pressed('easy');
  check('C1 押したらすぐ、ホストの画面に出る', now === 'true', now);
  check('C2 ルームにも届く', (await roomWhen(code, (r) => r.set.level === 'easy')).set.level === 'easy');
  check('C3 ホストの知らせに、失敗は出ていない', !(await text(h, '#roomk-toast') || '').includes('ませんでした'), await text(h, '#roomk-toast'));

  // 「読むだけ」も、返事が来る前にホストの画面に出る
  const roShown = async (name) => {
    const before = (await roBtn(name).textContent()).trim();
    net.hold = true;
    await roBtn(name).click();
    const changed = await waitFor(async () => (await roBtn(name).textContent()).trim() !== before, 1500).catch(() => false);
    net.release();
    return !!changed;
  };
  check('C4 「読むだけ」も、返事が来る前に、ホストの画面に出る', await roShown('きいろ'));
  await roomWhen(code, (r) => r.players['きいろ'].ro === true);
  await roBtn('きいろ').click();
  await roomWhen(code, (r) => r.players['きいろ'].ro !== true);

  // ── D. 「読むだけ」→ むずかしさ → ほかの人の「読むだけ」。その人が、そのあいだに退出する ──
  const people = async () => Object.keys((await roomOf(code)).players);
  await waitFor(async () => (await roBtn('みどり').textContent()).trim() === '読むだけにする');
  net.hold = true;
  await roBtn('あお').click();
  await level('normal').click();
  await roBtn('みどり').click();
  await sleep(100);
  await g2.page.click('#btnLeave');
  await waitScreen(g2, 'top');
  await roomWhen(code, (r) => !r.players['みどり']);
  net.release();
  room = await roomWhen(code, (r) => r.set.level === 'normal' && r.players['あお'].ro === true);
  check('D1 ホストの操作は届く', room.set.level === 'normal' && room.players['あお'].ro === true, { set: room.set, players: room.players });
  await sleep(1200);
  check('D2 退出した人は、もどってこない', !(await people()).includes('みどり'), await people());
  check('D3 ホストの画面にも、いない', !(await text(h, '#lobbyPeople')).includes('みどり'), await text(h, '#lobbyPeople'));
  check('D4 重なったあとも、「読むだけ」は、返事が来る前に、ホストの画面に出る', await roShown('きいろ'));

  // ── E. しかけの操作 →「待合室へ」→ むずかしさ。そのあいだに、人が入る ──
  await h.page.check('#hostPlays');
  await g1.page.check('#roSelf');
  await g3.page.check('#roSelf');
  await roomWhen(code, (r) => r.set.hostPlays === true && r.players['あお'].ro === true && r.players['きいろ'].ro === true);
  await h.page.click('#btnStartGame');
  for (const c of [h, g1, g3]) await waitScreen(c, 'game');
  const g = await L.gameOf(code);
  check('E1 解除する人は、ホスト', g.seats[g.def] === 'メンター', g.seats[g.def]);
  const slot = L.E.regularSlots(g.bomb)[0];
  const mod = g.bomb.slots[slot];
  await h.page.evaluate((back) => window.__tk.cube.showFace(back ? 'back' : 'front'), slot >= 3);
  await sleep(700);
  await h.page.click(`.tk-slot[data-slot="${slot}"]`);
  await h.page.waitForSelector('#zoomBody .tk-mod--big', { state: 'visible' });
  net.hold = true;
  const op = { dial: 'turn:1', glyph: 'tog:0', arrow: 'dir:' + mod.sol[0], cord: 'cut:' + mod.sol }[mod.type]; // まちがいにならない操作を1つ
  await h.page.click(`#zoomBody [data-a="${op}"]`);
  await sleep(100);
  await h.page.click('#btnLobby'); // 「この回をやめて、待合室にもどる？」は、部品が「はい」を押す
  await waitScreen(h, 'waiting');
  await level('hard').click();
  await sleep(100);
  await L.open(g2, '?room=' + code);
  await waitScreen(g2, 'join');
  await g2.page.fill('#guestName', 'そら');
  await g2.page.click('#btnJoinRoom');
  await waitFor(async () => ['waiting', 'game'].includes(await L.screen(g2)));
  check('E2 そのあいだに入った人がいる', (await people()).includes('そら'), await people());
  net.release();
  check('E3 そのあいだに入った人が消えない', await stays('そら'), await people());
  room = await roomWhen(code, (r) => r.status === 'waiting' && r.set.level === 'hard');
  check('E4 待合室にもどり、むずかしさも届く', room.status === 'waiting' && room.set.level === 'hard', { status: room.status, set: room.set });

  // ── F. 「待合室へ」を押した直後（返事が来る前）の「読むだけ」 ──
  await sleep(500);
  await h.page.click('#btnStartGame');
  for (const c of [h, g1, g2, g3]) await waitScreen(c, 'game');
  net.hold = true;
  await h.page.click('#btnLobby');
  await waitScreen(h, 'waiting');
  await roBtn('そら').click();
  await sleep(200);
  room = await roomOf(code);
  check('F1 返事を止めているあいだは、まだ届いていない', room.status === 'play' && room.players['そら'].ro !== true, { status: room.status, players: room.players });
  net.release();
  room = await roomWhen(code, (r) => r.status === 'waiting' && r.players['そら'].ro === true).catch(() => null) || await roomOf(code);
  check('F2 押した「読むだけ」が届く', room.status === 'waiting' && room.players['そら'].ro === true, { status: room.status, players: room.players });
  await L.finishAll(server);
})().catch((e) => { console.error('例外', e); process.exit(1); });
