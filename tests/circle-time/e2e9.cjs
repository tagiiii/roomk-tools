// サークルタイム E2E その9: 準備の「はじめる」で、みんなにみせる画面が別のタブで自動で開く（2026-11-30）。
// 開いたタブは作ったルームのコードの ?watch= で、進行役が進めると変わる。ポップアップが止められたときは案内を出す
const L = require('./lib.cjs');
const { check } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const code = await L.createRoom(H, 'みほ', { kind: 'am' });
  await L.sleep(500);
  const W = H.popups.find((p) => p.url().includes('?watch='));
  check('A1 「はじめる」で別のタブが1つ開く', H.popups.length === 1, H.popups.map((p) => p.url()));
  check('A2 開いたタブは、作ったルームのみんなにみせる画面', !!W && W.url().endsWith('/apps/circle-time/?watch=' + code), W?.url());
  await W.waitForSelector('#screen-watch.active', { state: 'attached', timeout: 10000 });
  check('A3 みんなにみせる画面が出ている', await W.evaluate(() => document.getElementById('screen-watch').classList.contains('active')));
  check('A4 進行役のタブは進行役の画面のまま', (await L.screenActive(H)) === 'screen-host');
  check('A5 「はじめに」の「みんなにみせる画面を開く」に済みの印', await H.page.evaluate(() => document.querySelector('#host-guide .g-step[data-g="watch"]').classList.contains('done')));
  check('A6 開いたタブから進行役のタブを操作できない（opener なし）', await W.evaluate(() => window.opener === null));
  const steps = (await L.roomOf(code)).steps;
  await L.goMain(H, code, steps.find((s) => s.type === 'weather').id);
  await W.waitForFunction(() => document.querySelector('#watch-stage')?.textContent.includes('出典'), null, { timeout: 8000 });
  check('A7 進行役が進めると、開いたタブの画面も変わる', true);
  await W.screenshot({ path: L.OUT + '/91-auto-watch.png' });
  // 2回目に作るときは、同じ名前のタブを使い回す（タブが増えない）
  await H.page.click('#btn-finish');
  await L.sleep(2500);
  // ポップアップが止められたとき
  const B = await L.newClient('host-blocked', { noPopup: true });
  const code2 = await L.createRoom(B, 'たろ', { kind: 'am' });
  await L.waitToast(B, 'みんなにみせる画面を開けませんでした');
  check('B1 開けなかったときは案内を出し、ルームはそのまま使える', /^[A-HJ-NP-Z2-9]{6}$/.test(code2) && (await L.screenActive(B)) === 'screen-host');
  check('B2 「みんなにみせる画面を開く」には印を付けない', !(await B.page.evaluate(() => document.querySelector('#host-guide .g-step[data-g="watch"]').classList.contains('done'))));
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
