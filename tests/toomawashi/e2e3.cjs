// とおまわしクイズ E2E その3: ふりかえりの画面とホストの切断
//  A. ふりかえり中にホストが切れて2分を過ぎても、読み直した人・切れて戻った人が続きを読める  B. ホストが戻る
//  C. 1時間を過ぎたら、これまでどおり消える  D. ふりかえりの前は、これまでどおり2分
const L = require('./lib.cjs');
const { check, sleep } = L;
const MIN = 60 * 1000;
const active = (c) => c.page.evaluate(() => document.querySelector('.screen.active')?.id || '');
const until = async (fn, timeout = 10000) => { const end = Date.now() + timeout; let v; while (Date.now() < end) { v = await fn().catch(() => null); if (v) return v; await sleep(100); } return v; };
// ホストの端末がつながらなくなって、minutes 分たったことにする
async function hostGone(path, minutes) {
  await L.rest('PATCH', path, { hostConnected: false, hostDisconnectedAt: Date.now() - minutes * MIN });
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('yu', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('haru', { viewport: { width: 375, height: 812 } });
  const C = await L.newClient('new', { viewport: { width: 375, height: 812 } });

  // ── A. ふりかえりまで進めて、ホストが切れる ──
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'ゆう', code);
  await L.joinRoom(B, 'はる', code);
  await H.page.waitForFunction(() => !document.getElementById('btn-start').disabled);
  await H.page.click('#btn-start');
  await L.waitVisible(H, '#round-explainer');
  const topic = (await L.text(H, '#explain-topic')).trim();
  await H.page.click('#round-hostbar > .btn-primary');
  await L.waitVisible(H, '#screen-reveal.active');
  await sleep(600);
  await H.page.click('#reveal-judge > .btn-primary');
  await L.waitVisible(H, '#screen-round.active');
  await sleep(600);
  await H.page.click('#btn-host-finish');
  for (const c of [H, A, B]) await L.waitVisible(c, '#screen-final.active');
  check('A1 ふりかえりに、やったお題が出る', (await L.text(A, '#final-history')).includes(topic), topic);
  const path = L.ROOMS + '/' + code;
  await H.context.setOffline(true); // ホストの端末がつながらなくなる
  await until(async () => (await L.roomOf(code)).hostConnected === false, 90000);
  await hostGone(path, 3);
  await A.page.reload();
  check('A2 ホストが切れて3分たっても、読み直した人はふりかえりに戻る', await until(async () => (await active(A)) === 'screen-final'), await active(A));
  check('A3 やったお題も、そのまま読める', (await L.text(A, '#final-history')).includes(topic));
  check('A4 ルームは消えていない', !!(await L.roomOf(code))?.status);
  check('A5 ほかの人の画面も、ふりかえりのまま', (await active(B)) === 'screen-final', await active(B));
  // 通信が一度切れて戻った人
  await B.context.setOffline(true);
  await until(async () => !(await L.roomOf(code)).players?.['はる'], 90000);
  await B.context.setOffline(false);
  check('A6 切れて戻った人も、ふりかえりのまま席に戻る', await until(async () => !!(await L.roomOf(code))?.players?.['はる'], 30000) && (await active(B)) === 'screen-final', await active(B));
  // いま入ろうとした人には、ホストが切れていることを伝える（ルームは消さない）
  await L.open(C, '?room=' + code);
  await C.page.fill('#join-nickname', 'あとから');
  await C.page.click('button[onclick="guestJoin()"]');
  check('A7 新しく入ろうとした人には「ホストの通信が切れているみたい」', await until(async () => (await L.text(C, '#join-error')).includes('ホストの通信が切れているみたい')), await L.text(C, '#join-error'));
  check('A8 入ろうとしても、ルームは消えない', !!(await L.roomOf(code))?.status);

  // ── B. ホストが10分後に戻る ──
  await hostGone(path, 10);
  await H.context.setOffline(false);
  await H.page.reload();
  check('B1 ホストも、ふりかえりに戻れる', await until(async () => (await active(H)) === 'screen-final', 30000), await active(H));
  check('B2 ホストがつながっている印にもどる', await until(async () => (await L.roomOf(code))?.hostConnected === true));

  // ── C. 1時間を過ぎたら、読み直したときに消える ──
  await H.context.setOffline(true);
  await until(async () => (await L.roomOf(code)).hostConnected === false, 90000);
  await hostGone(path, 59);
  await A.page.reload();
  check('C1 59分なら、まだ読める', await until(async () => (await active(A)) === 'screen-final'), await active(A));
  await hostGone(path, 61);
  await A.page.reload();
  check('C2 61分なら、ルームは終わる', await until(async () => (await L.roomOf(code)) === null) && (await until(async () => (await active(A)) === 'screen-top')), await active(A));
  check('C3 ほかの人もトップへ', await until(async () => (await active(B)) === 'screen-top'), await active(B));

  // ── D. ふりかえりの前は、2分のまま ──
  await H.context.setOffline(false);
  await H.page.goto('about:blank');
  const code2 = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'ゆう', code2);
  await L.joinRoom(B, 'はる', code2);
  await H.page.waitForFunction(() => !document.getElementById('btn-start').disabled);
  await H.page.click('#btn-start');
  await L.waitVisible(A, '#screen-round.active');
  await H.context.setOffline(true);
  await until(async () => (await L.roomOf(code2)).hostConnected === false, 90000);
  check('D1 ゲーム中にホストが切れると、待つ画面が出る', await until(() => L.visible(A, '#host-off-overlay')));
  await hostGone(L.ROOMS + '/' + code2, 3);
  check('D2 ゲーム中は、これまでどおり2分で終わる', await until(async () => (await L.roomOf(code2)) === null, 15000));
  check('D3 参加者はトップへ', await until(async () => (await active(A)) === 'screen-top'), await active(A));

  // 通信をわざと切ったときに、ブラウザが出す「つながらない」の記録は、不具合ではない
  for (const c of [H, A, B]) c.errors = c.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e));
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
