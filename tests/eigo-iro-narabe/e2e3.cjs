// 英語いろならべ E2E その3: 選ぶ一覧と相手の操作・切断、作っている途中の操作、ルームが消えたときの知らせ、読み直し、キーボードの選択
const L = require('./lib.cjs');
const path = require('path');
const { check, sleep } = L;

(async () => {
  const server = await L.startServer();
  check('rules loaded', await L.loadRules(path.join(__dirname, '../../database.rules.json')));
  await L.launch();

  const host = await L.newClient('host');
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(host);
  await L.joinRoom(guest, code);

  // ── へんてこ文: 一覧を開いたまま相手が次の回にしたら、一覧を閉じる ──
  await host.page.click('[data-go="henteko"]');
  await L.waitScreen(guest, 'henteko');
  const openPicker = () => guest.page.click('#hkSeats .is-c-who button:text-is("選ぶ")');
  await openPicker();
  await host.page.click('#hkSeats .is-c-do button:text-is("おまかせ")');
  await L.roomWhen(code, (r) => r.game.hk.picks.do >= 0);
  await sleep(300);
  check('picker: stays open while the same round goes on', await L.visible(guest, '#hkPicker'));
  await host.page.evaluate(() => document.getElementById('btnHkAgain').click());
  await L.waitHidden(guest, '#hkPicker');
  check('picker: closed on the next round', true);

  // ── 一覧を開いたままメンターが切れたら、一覧を閉じてお知らせを見せる ──
  await openPicker();
  await host.page.goto('about:blank');
  await L.waitVisible(guest, '#hostGone', 15000);
  check('picker: closed when the host is gone', !(await L.visible(guest, '#hkPicker')));
  await L.open(host);
  await host.page.waitForFunction(() => document.body.dataset.role === 'host', null, { timeout: 15000 });
  await L.waitHidden(guest, '#hostGone');

  // ── つながるまでのあいだに選んだ段階・遊び方のままルームができる ──
  const slow = await L.newClient('slow');
  await slow.context.route(/accounts:/, async (route) => { await sleep(1500); await route.continue(); });
  await L.open(slow);
  await slow.page.click('#btnCreateRoom');
  await slow.page.click('[data-stage="4"]');
  await slow.page.click('[data-go="order"]');
  check('create: still connecting', (await slow.page.evaluate(() => document.body.dataset.role)) === 'solo');
  const ja = await L.text(slow, '#orderJa');
  await slow.page.waitForFunction(() => document.body.dataset.role === 'host', null, { timeout: 15000 });
  const slowCode = (await L.text(slow, '#hostCode')).trim();
  const made = await L.roomWhen(slowCode, (r) => r.game.screen === 'order');
  await sleep(300);
  check('create: keeps the chosen stage and game', made.game.screen === 'order' && made.game.stage === 4 && (await L.screen(slow)) === 'screen-order' && (await L.text(slow, '#orderJa')) === ja, made.game.screen);

  // ── ルームが消えたら、メンターの画面にも知らせる（自分でやめたときは出さない）──
  await slow.page.click('#btnLeave');
  await sleep(300);
  check('leave: no notice for the host', !(await L.visible(slow, '#toast')));
  await L.rest('DELETE', `${L.ROOMS}/${code}`);
  await L.waitToast(host, 'ルームが終わった');
  await L.waitToast(guest, 'つながりが終わった');
  check('room gone: the host keeps the game', (await L.screen(host)) === 'screen-henteko');

  // ── 参加用リンクで開いた画面でルームを作っても、読み直したら自分のルームに戻る ──
  await L.open(slow, '?room=ABCDEF');
  await slow.page.click('#btnJoinCancel');
  await slow.page.click('#btnCreateRoom');
  await slow.page.waitForFunction(() => document.body.dataset.role === 'host', null, { timeout: 15000 });
  const own = await L.text(slow, '#hostCode');
  await slow.page.reload();
  await slow.page.waitForFunction(() => document.body.dataset.role === 'host', null, { timeout: 15000 });
  check('reload: back to the own room', (await L.text(slow, '#hostCode')) === own);

  // ── キーボードで選んだ印は、次の文に持ちこさない ──
  const solo = await L.newClient('solo');
  await L.open(solo);
  await solo.page.click('[data-go="order"]');
  await solo.page.focus('#orderTray .is-card');
  await solo.page.keyboard.press('Enter');
  check('keyboard: a card is selected', await L.visible(solo, '#orderTray .is-selected'));
  await solo.page.focus('#btnOrderNext');
  await solo.page.keyboard.press('Enter');
  check('keyboard: nothing selected in the next sentence', !(await L.visible(solo, '#screen-order .is-selected')));

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
