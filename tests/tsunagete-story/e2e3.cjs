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

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
