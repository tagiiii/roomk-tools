// 興味スゴロク E2E その4: 直した不具合が、もう起きないこと（道中すごろくのルーム）
const L = require('./lib.cjs');
const { check, sleep } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('ao', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('midori');
  let code = '';
  const set = (body) => L.rest('PATCH', `${L.ROOMS}/${code}/game`, body);
  const soon = (wait) => wait.then(() => true, () => false);
  const shows = (c, sel, part) => soon(L.waitText(c, sel, part, 2500));
  const shot = (c, name) => c.page.screenshot({ path: `${L.OUT}/${name}.png` });
  // 道中すごろくのルームをはじめる（順番は ほすと・あお・みどり）
  const start = async (...guests) => {
    code = await L.createRoom(H, 'ほすと');
    for (const [c, name] of guests) await L.joinRoom(c, name, code);
    await H.page.click('#roomMode [data-value="life"]');
    await L.roomWhen(code, (r) => r.mode === 'life');
    await H.page.click('#roomRank [data-value="true"]').catch(() => {});
    await L.roomWhen(code, (r) => r.rank === true, 2000);
    await H.page.click('#btnStartGame');
    for (const [c] of guests) await L.waitScreen(c, 'game');
    return L.roomOf(code);
  };
  const close = async (...others) => {
    await H.page.click('#btnLeave');
    for (const c of [H, ...others]) await L.waitScreen(c, 'top');
  };
  // トップから、1台の画面（テーマで話す）をはじめる
  const startLocal = async (c) => {
    await c.page.click('#btnGoLocal');
    await c.page.click('#btn-start');
    await L.waitScreen(c, 'game');
  };
  let room;

  // ── A. ルームを出たあとの1台の画面に、前のルームの欄が残らない ──
  await start([A, 'あお']);
  await set({ step: 'life5-pick', turn: 1, rollNo: 5, dice: [2, 5], q: null });
  await L.waitVisible(A, '#dicePick');
  await close(A);
  await startLocal(A);
  check('A1 「どっちの目で進む？」が残らない', !(await L.visible(A, '#dicePick')));
  await shot(A, 'e4-a1');

  await start([A, 'あお']);
  await set({ step: 'life5-roll', turn: 1, rollNo: 5, dice: null, q: null, cards: { 1: 2 } });
  await L.waitVisible(A, '#btnHelp');
  await A.page.click('#btnHelp');
  await L.waitText(A, '#modal-question', 'だれを2マス進める？');
  await close(A);
  await startLocal(A);
  check('A2 「おたすけカードを使う」が残らない', !(await L.visible(A, '#btnHelp')));
  await A.page.click('#btn-roll');
  await L.waitVisible(A, '#modal #questionCard');
  const before = await L.text(A, '#modal-question');
  await A.page.click('#btn-skip');
  check('A3 「別の質問」が1回目から効く', (await L.text(A, '#modal-question')) !== before, before);

  await start([A, 'あお']);
  await set({ step: 'life5-talk', turn: 1, rollNo: 5, q: { kind: 'erabu', scene: 'chiisai', idx: 0, n: 1 } });
  await L.waitVisible(A, '.ks-choice--free');
  await A.page.click('.ks-choice--free');
  await A.page.fill('#writeText', 'まえのへやの文');
  await close(A);
  await startLocal(A);
  await A.page.click('#btn-roll');
  await L.waitVisible(A, '#modal #questionCard');
  check('A4 書きかけの欄が残らない', !(await L.visible(A, '#modal-write')) && await L.visible(A, '#btn-skip'));
  await shot(A, 'e4-a4');

  // ── B. 次がゴールずみの人の番（おうえん）でも、ゴールの知らせが出る ──
  room = await start([A, 'あお'], [B, 'みどり']);
  const last = room.game.squares - 1;
  await set({ step: 'life5-pick', turn: 2, rollNo: 20, dice: [4, 5], q: null, arrived: null, pos: [last, 3, last - 2], done: [true, false, false], places: [1, 0, 0] });
  await L.waitVisible(B, '#dicePick');
  await B.page.click('#dicePickRow button');
  await L.waitText(A, '#turnNote', 'おうえんの番だよ');
  check('B1 「2位でゴール！」のあとに、おうえんの案内', (await L.text(A, '#turnNote')) === 'みどりさんが2位でゴール！ ほすとさんのおうえんの番だよ', await L.text(A, '#turnNote'));
  await shot(A, 'e4-b1');
  await shot(H, 'e4-b1h');

  // ── C. 「きく」で相手を2度続けて押しても、質問カードまで選ばない ──
  const kiku = (n, q) => set({ step: 'life5-talk', turn: 1, rollNo: 30 + n, arrived: null, done: [false, false, false], places: [0, 0, 0], pos: [3, 3, 3], q: { kind: 'kiku', scene: 'chiisai', n: 1, ...q } });
  for (const [i, gap] of [0, 120, 300].entries()) {
    await kiku(i);
    await L.waitText(A, '#modal-question', 'だれに聞く？');
    await sleep(700);
    const choice = A.page.locator('#modal-choices .ks-choice').nth(1);
    await choice.scrollIntoViewIfNeeded();
    const r = await choice.boundingBox();
    await A.page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await sleep(gap);
    await A.page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await sleep(700);
    room = await L.roomOf(code);
    check(`C1 ${gap}ミリ秒あけた2度押しでは、質問を選ぶところで止まる`, room.game.q.target === 2 && room.game.q.idx == null, room.game.q);
  }
  await A.page.locator('#modal-choices .ks-choice').nth(1).click({ timeout: 3000 }).catch(() => {});
  room = await L.roomWhen(code, (x) => x.game.q.phase === 'answer', 3000);
  check('C2 そのあと、質問を選べる', room.game.q.phase === 'answer', room.game.q);

  // ── D. 代わりに書いている間に、聞かれた人がいなくなったら、書く欄を閉じる ──
  await kiku(5, { n: 3, phase: 'answer', target: 2, opts: [0, 1, 2], idx: 0 });
  await set({ turn: 0 });
  await L.waitText(H, '#turnNote', 'みどりさんが答える番だよ');
  await L.waitVisible(H, '#questionCard .ks-choice--free');
  await sleep(600);
  // みどりの端末が切れるまでは本人が押すので、切れたあとにホストが代わりに書く場面を、番の人（ほすと）の画面で作る
  await H.page.click('.ks-choice--free');
  await L.waitVisible(H, '#modal-write');
  await B.page.evaluate(() => firebase.database().goOffline());
  await L.waitText(H, '#modal-question', 'だれに聞く？');
  await sleep(300);
  check('D1 相手を選びなおすカードで、書く欄は閉じている', !(await L.visible(H, '#modal-write')) && await L.visible(H, '#modal-choices .ks-choice'));
  await shot(H, 'e4-d1');
  await B.page.evaluate(() => firebase.database().goOnline());
  await L.roomWhen(code, (x) => !!x.players['みどり']);

  // 聞かれた人が自分で書いている間に、その人の通信がとぎれても、書きかけの文は消えない
  await kiku(6, { n: 3, phase: 'answer', target: 2, opts: [0, 1, 2], idx: 0 });
  await L.waitText(B, '#turnNote', 'あなたが答える番だよ');
  await L.waitVisible(B, '#questionCard .ks-choice--free');
  await sleep(600);
  await B.page.click('.ks-choice--free');
  await B.page.fill('#writeText', 'かきかけの文');
  await B.page.evaluate(() => firebase.database().goOffline());
  await L.roomWhen(code, (x) => !x.players['みどり']);
  await sleep(800);
  const draft = async () => (await L.visible(B, '#modal-write')) && B.page.inputValue('#writeText');
  check('D2 とぎれている間も、書きかけの文が残る', (await draft()) === 'かきかけの文', await draft());
  await B.page.evaluate(() => firebase.database().goOnline());
  await L.roomWhen(code, (x) => !!x.players['みどり']);
  await sleep(800);
  check('D3 もどったあとも、書きかけの文が残る', (await draft()) === 'かきかけの文', await draft());
  await shot(B, 'e4-d3');
  if (await draft()) await B.page.click('#btnWriteSend');
  await L.waitVisible(H, '#pickA', 3000).catch(() => {});
  check('D4 そのまま送れる', ((await L.text(H, '#pickA')) || '').includes('かきかけの文'), await L.text(H, '#pickA'));

  // ── E. 切れ目のない長い文が、せまい画面からはみ出さない ──
  await set({ step: 'life5-talk', turn: 1, rollNo: 50, q: { kind: 'erabu', scene: 'chiisai', idx: 0, n: 1 } });
  await L.waitVisible(A, '.ks-choice--free');
  await sleep(600);
  await A.page.click('.ks-choice--free');
  await A.page.fill('#writeText', 'W'.repeat(30));
  await A.page.click('#btnWriteSend');
  await L.waitVisible(A, '#pickA');
  check('E1 横にはみ出さない', (await L.overflow(A)) === 0 && (await L.text(A, '#pickA')).includes('W'.repeat(30)), await L.overflow(A));
  await A.page.locator('#pickA').scrollIntoViewIfNeeded();
  await shot(A, 'e4-e1');
  await shot(H, 'e4-e1h');
  await close(A, B);

  // ── F. 切れている間に、同じ名前の「端末のない人」が足されたら、もどったときに知らせて外れる ──
  code = await L.createRoom(H, 'ほすと');
  await L.joinRoom(A, 'あお', code);
  await A.page.evaluate(() => firebase.database().goOffline());
  await L.roomWhen(code, (r) => !r.players['あお']);
  await H.page.fill('#proxyName', 'あお');
  await H.page.click('#btnAddProxy');
  await L.roomWhen(code, (r) => !!r.proxies?.['あお']);
  await A.page.evaluate(() => firebase.database().goOnline());
  check('F1 知らせが出る', await shows(A, '#roomk-toast', '「端末のない人」'), await L.text(A, '#roomk-toast'));
  check('F2 トップにもどる', (await L.screen(A)) === 'top', await L.screen(A));
  await shot(A, 'e4-f1');
  room = await L.roomOf(code);
  check('F3 端末のない人は残る', !!room.proxies?.['あお'] && !room.players['あお'], room);
  await H.page.click('#btnLeave');

  await L.finishAll(server);
})().catch((error) => {
  console.error('例外', error.stack);
  process.exit(1);
});
