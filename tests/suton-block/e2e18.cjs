// すとんブロック E2E その18: 「ホストの通信が切れています」の出し分け（2026-12-25）
// ホストが切れたら、あそんでいる人・観戦している人・みんなにみせる画面のどれにも出る。
// ルームを抜けたら消えて、ひとりであそぶ・同じタブで作った別のルームに残らない
const L = require('./lib.cjs');
const { check, sleep, roomOf, roomWhen, visible, waitText, waitFor, waitScreen, key, shot, overflow } = L;

const waitFalling = (c, timeout = 9000) => c.page.waitForFunction(() => document.querySelector('#screen-play.active') && document.querySelector('#countdown').hidden, null, { timeout });
const hiddenAttr = (c, sel) => c.page.$eval(sel, (el) => el.hidden);

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('aoi');
  const B = await L.newClient('haru', { viewport: { width: 1280, height: 720 } });
  const D = await L.newClient('sora');
  const W = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あおい', code);
  await L.joinRoom(B, 'はる', code);
  await waitText(H, '#lobbyPeople', 'はる');
  await H.page.click('label:has(input[name="roomMode"][value="battle"])');
  await H.page.click('label:has(input[name="roomTime"][value="0"])');
  await roomWhen(code, (r) => r.settings.mode === 'battle' && r.settings.time === 0 && r.settings.full !== 'clear');
  await L.open(W, '?watch=' + code);
  await H.page.click('#btnStartGame');
  await Promise.all([H, A, B].map((c) => waitFalling(c)));
  await waitScreen(W, 'watch');

  // はるが「ここまで」になって、みんなの盤を見る
  for (let i = 0; i < 80 && !(await roomOf(code)).boards?.['はる']?.out; i++) { await key(B, 'Space'); await sleep(40); }
  await roomWhen(code, (r) => r.boards?.['はる']?.out === true);
  await waitFor(() => visible(B, '#btnSpectate'));
  await B.page.click('#btnSpectate');
  await waitScreen(B, 'watch');
  check('O1 ホストがつながっている間は、どこにも出さない', !(await visible(A, '#playHostOff')) && !(await visible(B, '#watchHostOff')) && !(await visible(W, '#watchHostOff')));

  await H.page.close();
  await roomWhen(code, (r) => r.hostConnected === false);
  check('O2 あそんでいる人に出る', await waitFor(() => visible(A, '#playHostOff')));
  check('O3 みんなにみせる画面に出る', await waitFor(() => visible(W, '#watchHostOff')));
  check('O4 みんなの盤を見ている人にも出る', await waitFor(() => visible(B, '#watchHostOff'), 3000));
  await shot(B, 'e2e18-spectate');
  await B.page.setViewportSize({ width: 375, height: 812 });
  await sleep(300);
  check('O5 375px でも横にはみ出さず、知らせは1行', (await overflow(B)) <= 0 && (await B.page.$eval('#watchHostOff', (el) => el.offsetHeight)) < 40);
  await shot(B, 'e2e18-spectate-375');
  await B.page.click('#btnWatchMine');
  await waitScreen(B, 'play');
  check('O6 自分の盤にもどっても出ている', await visible(B, '#playHostOff'));
  await shot(B, 'e2e18-mine-375');

  // みんなにみせる画面を抜けて、同じタブで別のルームを作る（ホストはあそばない）
  await W.page.click('#btnWatchLeave');
  await waitScreen(W, 'top');
  check('O7 みんなにみせる画面を抜けたら消える', await hiddenAttr(W, '#watchHostOff'));
  const code2 = await L.createRoom(W, 'メンター2');
  await W.page.uncheck('#hostPlays');
  await L.joinRoom(D, 'そら', code2);
  await waitText(W, '#lobbyPeople', 'そら');
  await roomWhen(code2, (r) => r.hostPlays === false);
  await W.page.click('#btnStartGame');
  await waitFalling(D);
  await waitScreen(W, 'watch');
  check('O8 新しいルームの、みんなの盤を見る画面に残らない', (await roomOf(code2)).hostConnected === true && !(await visible(W, '#watchHostOff')));
  await shot(W, 'e2e18-newroom');

  // 退出して、ひとりであそぶ
  await A.page.click('#btnPlayEnd');
  await waitScreen(A, 'top');
  await A.page.click('#btnGoSolo');
  await waitScreen(A, 'solo');
  await A.page.click('#btnSoloStart');
  await waitScreen(A, 'play');
  await sleep(300);
  check('O9 退出したあとの、ひとりであそぶに残らない', !(await visible(A, '#playHostOff')));
  await shot(A, 'e2e18-solo');

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
