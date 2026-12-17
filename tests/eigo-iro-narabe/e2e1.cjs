// 英語いろならべ E2E その1: 1台・ルームを作る・参加・2台で同じ盤面・出題交代・時間切れ・3台め・再読み込み・やめる
const L = require('./lib.cjs');
const path = require('path');
const { check, sleep } = L;

(async () => {
  const server = await L.startServer();
  check('rules loaded', await L.loadRules(path.join(__dirname, '../../database.rules.json')));
  await L.launch();

  // ── 1台（画面共有）: Firebase につながない ──
  const solo = await L.newClient('solo');
  await L.open(solo);
  await solo.page.click('[data-go="order"]');
  await L.waitScreen(solo, 'order');
  const soloRoles = await solo.page.$$eval('#orderSeats .is-seat', (els) => els.length);
  check('solo: order has seats', soloRoles >= 3, soloRoles);
  await sleep(800);
  check('solo: no websocket (does not connect to Firebase)', solo.sockets === 0, solo.sockets);
  check('solo: title', (await solo.page.title()) === '英語いろならべ | あそびのたな');

  // ── 作る・参加する ──
  const host = await L.newClient('host');
  const code = await L.createRoom(host);
  check('host: room code shown', /^[A-Z0-9]{6}$/.test(code), code);
  let room = await L.roomOf(code);
  check('room created with game', room && room.status === 'playing' && room.hostConnected === true && !!room.game && !!room.hostUid, room && Object.keys(room));
  check('host: waiting text', (await L.text(host, '#hostWait')).includes('待っている'));

  // ひらがなのコード・ないコード
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 812 } });
  await L.open(guest);
  await guest.page.click('#btnOpenJoin');
  await guest.page.fill('#joinCode', 'あいう');
  await guest.page.click('#btnJoin');
  await L.waitText(guest, '#joinError', 'ひらがな');
  check('join: hiragana message', true);
  await guest.page.fill('#joinCode', 'ZZZZ22');
  await guest.page.click('#btnJoin');
  await L.waitText(guest, '#joinError', '見つからない', 15000);
  check('join: missing room message', true);

  // リンクから入る
  await L.joinRoom(guest, code);
  check('guest: ?room= removed from address', !(await guest.page.evaluate(() => location.search)).includes('room='));
  room = await L.roomWhen(code, (r) => r.guest && r.guest.uid);
  check('room has guest', !!(room.guest && room.guest.uid));
  await L.waitText(host, '#hostWait', 'つながっている');
  await L.waitText(guest, '#roomBarText', 'つながっている');
  check('guest: host-only controls hidden', !(await L.visible(guest, '#stageSeg')) && !(await L.visible(guest, '[data-go="order"]')));
  check('guest: waiting note shown', await L.visible(guest, '[data-guest-only]'));

  // 再読み込みなしで切断・復帰を繰り返し、切断予約が2度目も働くことを確認。
  const guestUid = room.guest.uid;
  for (let i = 1; i <= 2; i++) {
    await host.page.evaluate(() => firebase.database().goOffline());
    await L.waitVisible(guest, '#hostGone');
    await host.page.evaluate(() => firebase.database().goOnline());
    await L.waitHidden(guest, '#hostGone');
    room = await L.roomOf(code);
    check('host reconnect ' + i, room.hostConnected && !room.hostDisconnectedAt);
    await guest.page.evaluate(() => firebase.database().goOffline());
    await L.waitText(host, '#hostWait', '待っている');
    await guest.page.evaluate(() => firebase.database().goOnline());
    await L.waitText(host, '#hostWait', 'つながっている');
    check('guest reconnect ' + i, (await L.roomOf(code)).guest?.uid === guestUid);
  }

  // ── 2台で同じ盤面: メンターが段階4・ならべる、こどもがドラッグで解く ──
  await host.page.click('[data-stage="4"]');
  await host.page.click('[data-go="order"]');
  await L.waitScreen(host, 'order');
  await L.waitScreen(guest, 'order');
  check('guest follows host to order', true);
  room = await L.roomOf(code);
  check('game stage 4 in room', room.game.stage === 4, room.game.stage);
  // こどもが2枚、メンターが残りを置く
  const o = room.game.order;
  const roles = Object.values(o.roles);
  const cards = Object.values(o.cards);
  // 運んでいる途中で捕捉を失っても、複製が残らず、同じカードをすぐ置き直せる。
  for (const client of [host, guest]) {
    const p = client.page;
    const first = p.locator(L.cardSel('#orderTray', cards.find(c => c.role === roles[0]).en)).first();
    await first.scrollIntoViewIfNeeded();
    const box = await first.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await first.evaluate(n => n.addEventListener('pointerdown', e => n.dataset.pid = e.pointerId, { once: true }));
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x, y - 25);
    await L.waitVisible(client, '.is-ghost');
    await first.evaluate(n => n.releasePointerCapture(Number(n.dataset.pid)));
    await p.mouse.move(x, y - 30);
    await L.waitHidden(client, '.is-ghost');
    await p.mouse.up();
    check(client.label + ': interrupted drag cleared', await p.locator('.is-dragging, .is-target, #orderSeats .is-card').count() === 0);
  }
  for (let k = 0; k < roles.length; k++) {
    const who = k < 2 ? guest : host;
    const card = cards.find((x) => x.role === roles[k]);
    await L.drag(who, L.cardSel('#orderTray', card.en), `#orderSeats .is-seat[data-drop="seat:${k}"]`);
    await L.roomWhen(code, (r) => Number(Object.values(r.game.order.seats)[k]) >= 0);
    if (k === 0) {
      await host.page.waitForFunction(() => document.querySelectorAll('#orderSeats .is-seat .is-card').length === 1);
      check('host sees the card the guest placed', true);
    }
  }
  await host.page.waitForFunction(() => document.getElementById('screen-order').classList.contains('is-done'));
  await guest.page.waitForFunction(() => document.getElementById('screen-order').classList.contains('is-done'));
  check('both: done', true);
  const hs = (await L.text(host, '#orderSentence')).trim();
  const gs = (await L.text(guest, '#orderSentence')).trim();
  check('both: same sentence', hs === gs && hs.length > 3, [hs, gs]);
  check('both: stars', (await host.page.$$eval('#orderBurst > *', (e) => e.length)) > 0 && (await guest.page.$$eval('#orderBurst > *', (e) => e.length)) > 0);
  check('guest 375: no overflow', (await L.overflow(guest)) <= 0, await L.overflow(guest));
  await guest.page.screenshot({ path: path.join(L.OUT, 'guest-order-done.png') });

  // ── 出題交代: こどもが出す人になり、メンターがならべる ──
  await host.page.click('[data-back]:visible');
  await L.waitScreen(host, 'top');
  await host.page.click('[data-go="quiz"]');
  await L.waitScreen(host, 'quiz');
  await L.waitScreen(guest, 'quiz');
  await L.waitVisible(guest, '#btnQuizMe');
  check('quiz: who-sets shown on both', await L.visible(host, '#btnQuizMe'));
  await guest.page.click('#btnQuizMe');
  await L.waitVisible(host, '#quizWait');
  check('quiz: host waits', (await L.text(host, '#quizWaitText')).includes('こども'));
  check('quiz: host does not see candidates', (await host.page.$$eval('#quizCands .is-cand', (e) => e.length)) === 0);
  await guest.page.waitForFunction(() => document.querySelectorAll('#quizCands .is-cand').length === 4);
  const pickText = (await guest.page.$$eval('#quizCands .is-cand__en', (e) => e.map((x) => x.textContent)))[2];
  await guest.page.click('#quizCands .is-cand >> nth=2');
  await guest.page.click('#btnQuizGo');
  await L.waitScreen(host, 'order');
  await L.waitScreen(guest, 'order');
  const hostBar = await L.text(host, '#orderQuizText');
  const guestBar = await L.text(guest, '#orderQuizText');
  check('quiz: host bar has no answer', hostBar.includes('こどもが出した') && !hostBar.includes(pickText), hostBar);
  check('quiz: guest sees the answer', guestBar.includes(pickText), [guestBar, pickText]);
  await host.page.click('#levelSeg [data-level="hard"]');
  await L.waitVisible(guest, '#orderTimer');
  const hard = (await L.roomOf(code)).game.order;
  await host.page.click('#levelSeg [data-level="hard"]');
  check('quiz: same level keeps timer', (await L.roomOf(code)).game.order.deadline === hard.deadline);
  check('quiz: hard keeps exact answer and author', hard.quizBy === 'guest' && (await L.text(guest, '#orderQuizText')).endsWith(pickText));
  await host.page.click('#levelSeg [data-level="easy"]');
  await L.waitHidden(guest, '#orderTimer');
  await L.solveOrder(host, code);
  await host.page.waitForFunction(() => document.getElementById('screen-order').classList.contains('is-done'));
  check('quiz: solved sentence is the picked one', (await L.text(host, '#orderSentence')).trim() === pickText);
  check('quiz: next button says もう一回出す', (await L.text(host, '#btnOrderNext')).trim() === 'もう一回出す');
  await guest.page.click('#btnOrderNext');
  await L.waitScreen(host, 'quiz');
  check('quiz: back to quiz, same questioner', (await L.roomWhen(code, (r) => r.game.screen === 'quiz')).game.quiz.by === 'guest');
  await guest.page.waitForFunction(() => document.querySelectorAll('#quizCands .is-cand').length === 4);
  // 出す人を交代する → どちらが出すかを決めなおす。こんどはメンターが出す
  await host.page.click('#btnQuizSwap');
  await L.waitVisible(guest, '#btnQuizMe');
  check('quiz swap: who-sets asked again', (await L.roomOf(code)).game.quiz.by === '');
  await host.page.click('#btnQuizMe');
  await host.page.waitForFunction(() => document.querySelectorAll('#quizCands .is-cand').length === 4);
  await L.waitVisible(guest, '#quizWait');
  check('quiz swap: guest waits for host', (await L.text(guest, '#quizWaitText')).includes('メンター'));

  // ── 時間切れ（むずかしい・60秒）: 締め切りを過去にずらして早送り ──
  await host.page.click('[data-back]:visible');
  await host.page.click('[data-stage="1"]');
  await host.page.click('[data-go="order"]');
  await L.waitScreen(guest, 'order');
  await host.page.click('#levelSeg [data-level="hard"]');
  room = await L.roomWhen(code, (r) => r.game.level === 'hard' && r.game.order.deadline > 0);
  check('hard: deadline set', room.game.order.deadline > 0);
  const left = room.game.order.deadline - Date.now();
  check('hard: deadline about 60s (server time)', left > 50000 && left <= 61000, left);
  await L.waitVisible(guest, '#orderTimer');
  await L.rest('PATCH', `${L.ROOMS}/${code}/game/order`, { deadline: Date.now() - 1000 });
  await host.page.waitForFunction(() => document.getElementById('screen-order').classList.contains('is-timeup'), null, { timeout: 8000 });
  await guest.page.waitForFunction(() => document.getElementById('screen-order').classList.contains('is-timeup'), null, { timeout: 8000 });
  room = await L.roomOf(code);
  check('timeup: cards put back in order', room.game.order.timedOut === true && room.game.order.done === true);
  check('timeup: both show text', (await L.text(guest, '#orderClearTitle')).includes('時間になった'));
  await host.page.click('#levelSeg [data-level="easy"]');

  // ── 3台めは入れない ──
  const third = await L.newClient('third');
  await L.open(third, '?room=' + code);
  await L.waitVisible(third, '#connectJoin');
  await third.page.click('#btnJoin');
  await L.waitText(third, '#joinError', 'ほかの人', 15000);
  check('third device refused', (await third.page.evaluate(() => document.body.dataset.role)) === 'solo');
  room = await L.roomOf(code);
  check('guest slot unchanged', room.guest && room.guest.uid && Object.keys(room.guest).length === 1);

  // ── こどもの再読み込み: 同じルームに戻る ──
  const before = (await L.roomOf(code)).game.order.key;
  await guest.page.reload();
  await guest.page.waitForFunction(() => document.body.dataset.role === 'guest', null, { timeout: 15000 });
  await L.waitScreen(guest, 'order');
  check('guest reload: back in same room', (await L.text(guest, '#roomBarText')).includes(code));
  check('guest reload: same puzzle', (await L.roomOf(code)).game.order.key === before);

  // ── メンターの再読み込み: 同じルーム・続きから ──
  await host.page.reload();
  await host.page.waitForFunction(() => document.body.dataset.role === 'host', null, { timeout: 15000 });
  await L.waitScreen(host, 'order');
  room = await L.roomWhen(code, (r) => r.hostConnected === true);
  check('host reload: same code', (await L.text(host, '#roomBarText')).includes(code));
  check('host reload: same puzzle', room.game.order.key === before);
  await L.waitHidden(guest, '#hostGone', 15000);
  check('guest: host-gone notice hidden after host is back', true);
  await L.waitText(guest, '#roomBarText', 'つながっている', 15000);

  // ── こどもがやめる → メンターは待つ表示、こどもは1台の画面に ──
  await guest.page.click('#btnLeave');
  await guest.page.waitForFunction(() => document.body.dataset.role === 'solo');
  room = await L.roomWhen(code, (r) => !r.guest);
  check('guest leave: slot freed', room && !room.guest);
  await L.waitText(host, '#roomBarText', 'つながっていない');
  // もう一度入れる
  await L.joinRoom(guest, code);
  check('guest rejoin after leave', (await L.roomWhen(code, (r) => r.guest && r.guest.uid)) !== null);
  await L.waitScreen(guest, 'order');

  // ── メンターがやめる → ルームを消す、こどもは1台の画面に ──
  await host.page.click('#btnLeave');
  room = await L.roomWhen(code, (r) => r === null);
  check('host leave: room removed', room === null, room);
  await guest.page.waitForFunction(() => document.body.dataset.role === 'solo', null, { timeout: 8000 });
  await L.waitToast(guest, 'この画面だけで遊べる');
  check('guest: back to solo with message', (await L.screen(guest)) === 'screen-top');
  await sleep(1500);
  check('room not re-created by onDisconnect', (await L.roomOf(code)) === null);

  // ── ルール: ログインしていない書き込みは断る ──
  const anon = await L.rest('PUT', `${L.ROOMS}/ANON22`, { status: 'playing' }, false);
  check('rules: unauthenticated write denied', anon.status === 401 || anon.status === 403, anon.status);

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
