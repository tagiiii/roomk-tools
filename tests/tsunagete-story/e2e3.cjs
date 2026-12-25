// つなげてストーリー E2E その3: 点検で見つかった不具合の回帰テスト（2026-12-25）
// ホスト・参加者1人（375px）。どちらも通信に片道50ミリ秒の遅れを入れて、実際の二度押しに近づける
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const slow = (c, ms = 50) => c.context.routeWebSocket(/:9772\//, (ws) => {
  const s = ws.connectToServer();
  ws.onMessage((m) => setTimeout(() => s.send(m), ms));
  s.onMessage((m) => setTimeout(() => ws.send(m), ms));
});

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const yu = await L.newClient('yu', { viewport: { width: 375, height: 812 } });
  await slow(host);
  await slow(yu);
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(yu, 'ゆう', code);
  await L.waitText(host, '#lobbyPlayers', 'ゆう');
  let room;

  // ── 文の項目は、ぜんぶ外せる（空の配列は RTDB に残らないので、はじめの値で補わない）──
  const extra = (label) => host.page.locator('#extraOpts .ts-toggle', { hasText: label }).click();
  const FOUR = '文の項目: いつ・どこで・だれが・何をした／';
  await extra('どのように');
  await sleep(500);
  check('X1 「どのように」を外すと、文の項目が4つになる', (await L.text(yu, '#lobbyRule')).startsWith(FOUR)
    && await host.page.evaluate(() => document.querySelectorAll('#extraOpts [aria-pressed=true]').length === 0), await L.text(yu, '#lobbyRule'));
  await extra('だれと');
  await sleep(400);
  await extra('だれと');
  await sleep(500);
  check('X2 足した項目を外しても、「どのように」はもどらない', (await L.text(yu, '#lobbyRule')).startsWith(FOUR), await L.text(yu, '#lobbyRule'));
  await L.seg(host, 'themeOpts', 'みんなで投票');
  await sleep(500);
  check('X3 ほかの設定をかえても4つのまま', (await L.text(yu, '#lobbyRule')).startsWith(FOUR + 'お題: みんなで投票'), await L.text(yu, '#lobbyRule'));
  await L.shot(host, 'x1-lobby');

  // ── 投票のカードを押しているあいだに、ほかの人の票が届いても、自分の票が入る ──
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#screen-theme');
  await sleep(300);
  const box = await host.page.locator('#tChoices .ts-choice').first().boundingBox();
  await host.page.mouse.move(box.x + 30, box.y + 30);
  await host.page.mouse.down();
  await yu.page.locator('#tChoices .ts-choice').nth(1).click();
  await L.waitText(host, '#tVotes', '1 / 2');
  await host.page.mouse.up();
  await sleep(500);
  room = await roomOf(code);
  check('X4 押しているあいだに票が届いても、押したカードに投票される', room.votes?.['ホスト']?.t === arr(room.themeChoices)[0] && !!room.votes['ゆう'], room.votes);

  // ── 「そのあと…」で Enter を続けて2回押しても、足すのは1回 ──
  await host.page.click('#btnBegin');
  await L.waitVisible(yu, '#screen-write');
  room = await roomOf(code);
  check('X5 項目を外したまま始めると、4つの項目で書く', arr(room.slots).join() === 'when,where,who,what', room.slots);
  await host.page.click('#btnReadNow');
  await L.waitVisible(yu, '#rNextBox', 15000);
  await yu.page.fill('#rFreeInput', 'そらまでとんでいった');
  await yu.page.focus('#rFreeInput');
  await yu.page.keyboard.press('Enter');
  await sleep(60);
  await yu.page.keyboard.press('Enter');
  await sleep(700);
  check('X6 Enter を続けて2回押しても、1つだけ足される', arr((await roomOf(code)).sents[0].lines).length === 1, (await roomOf(code)).sents[0].lines);
  await yu.page.fill('#rFreeInput', 'ほしをひろった');
  await yu.page.keyboard.press('Enter');
  await sleep(500);
  check('X7 つぎの文は、いままでどおり足せる', arr((await roomOf(code)).sents[0].lines).includes('ほしをひろった'), (await roomOf(code)).sents[0].lines);

  // ── 「つぎの文へ」を二重に押しても、最後の文を読まずに次の回へ進まない ──
  await host.page.click('#btnRound');
  await L.waitVisible(yu, '#screen-theme');
  const add = {};
  for (let i = 0; i < 4; i += 1) add['players/p' + i] = { isHost: false, uid: 'fake' + i, joinedAt: Date.now() + i };
  await L.rest('PATCH', L.ROOMS + '/' + code, add);
  await L.waitText(host, '#tVotes', '/ 6人');
  await host.page.locator('#tChoices .ts-choice').first().click();
  await L.waitText(host, '#tVotes', '1 / 6');
  await host.page.click('#btnBegin');
  await L.waitVisible(host, '#btnReadNow');
  await sleep(600);
  await host.page.click('#btnReadNow');
  await L.waitVisible(host, '#btnNext');
  await sleep(1500);
  const before = (await roomOf(code)).round;
  await host.page.dblclick('#btnNext', { delay: 40 });
  await sleep(600);
  room = await roomOf(code);
  check('X8 「つぎの文へ」を二重に押しても、つぎの文に進むだけ', room.status === 'read' && room.round === before && room.read.idx === 1, [room.status, room.round, room.read]);
  if (room.status === 'read') await host.page.click('#btnRound');
  await L.waitVisible(yu, '#screen-theme');
  check('X9 間をあけて押せば「もう1回書く」で次の回へ進む', (await roomOf(code)).round === before + 1);

  // ── 進行役のホストだけになったら、お題の画面に書く人がいないことを出す ──
  await L.rest('PATCH', L.ROOMS + '/' + code, { 'players/p0': null, 'players/p1': null, 'players/p2': null, 'players/p3': null, 'settings/hostPlays': false, 'settings/themeMode': 'on' });
  await L.waitText(host, '#btnBegin', 'このお題で');
  await host.page.locator('#tChoices .ts-choice').first().click();
  await host.page.waitForFunction(() => !document.querySelector('#btnBegin').disabled);
  await yu.page.evaluate(() => { window.confirm = () => true; });
  await yu.page.click('#btnLeave');
  await L.waitVisible(yu, '#screen-top');
  await sleep(500);
  check('X10 書く人がいないときは、書きはじめるボタンを押せず、そのことを出す',
    await host.page.evaluate(() => document.querySelector('#btnBegin').disabled) && (await L.text(host, '#tLead')).includes('書く人がいないよ'), await L.text(host, '#tLead'));
  await L.shot(host, 'x2-nobody');
  await host.page.setViewportSize({ width: 375, height: 812 });
  await sleep(200);
  await L.shot(host, 'x2-nobody-375');
  check('X11 375px ではみ出さない', (await L.overflow(host)) <= 0);
  await L.joinRoom(yu, 'ゆう', code);
  await sleep(600);
  check('X12 だれかが入ると、書きはじめられる', await host.page.evaluate(() => !document.querySelector('#btnBegin').disabled) && !(await L.text(host, '#tLead')).includes('いないよ'));

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
