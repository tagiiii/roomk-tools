// すとんブロック E2E その15: 「のこりがへったら」で速さをそのままにできる（2026-12-09 フィードバック）
// 設定は対戦の「ここまで」のときだけ出る・はじめは「速くする」・「速さはそのまま」がルームと回に入る・
// 参加者のいまの設定に出る・のこり2人（1対1）になっても速くならず一言も出ない
const L = require('./lib.cjs');
const { check, sleep, roomOf, roomWhen, text, waitText, waitFor, key } = L;

const waitFalling = (c, timeout = 9000) => c.page.waitForFunction(() => document.querySelector('#screen-play.active') && document.querySelector('#countdown').hidden, null, { timeout });
const stage = (c) => c.page.evaluate(() => document.getElementById('screen-play').dataset.speedUp);
const shown = (c) => c.page.evaluate(() => !document.getElementById('fsSpeedUp').hidden);
async function goOut(c, code, name) {
  for (let i = 0; i < 80 && !(await roomOf(code)).boards?.[name]?.out; i++) { await key(c, 'Space'); await sleep(40); }
  await roomWhen(code, (r) => r.boards?.[name]?.out === true);
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const vp = { viewport: { width: 1280, height: 900 } };
  const H = await L.newClient('host', vp);
  const A = await L.newClient('aoi', vp);
  const B = await L.newClient('haru', vp);
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あおい', code);
  await L.joinRoom(B, 'はる', code);
  await waitText(H, '#lobbyPeople', 'はる');
  await H.page.evaluate(() => { document.getElementById('moreSettings').open = true; });
  check('V1 段の数をくらべるときは出さない', !(await shown(H)));
  await H.page.click('label:has(input[name="roomMode"][value="battle"])');
  check('V2 対戦の「ここまで」で出る', await waitFor(() => shown(H)));
  check('V3 はじめは「速くする」', await H.page.evaluate(() => document.querySelector('input[name="roomSpeedUp"][value="on"]').checked));
  await H.page.click('label:has(input[name="roomFull"][value="clear"])');
  check('V4 「からにしてつづける」では出さない', await waitFor(async () => !(await shown(H))));
  await H.page.click('label:has(input[name="roomFull"][value="out"])');
  await H.page.click('label:has(input[name="roomTime"][value="0"])');
  await H.page.click('label:has(input[name="roomSpeedUp"][value="off"])');
  check('V5 ルームの設定に speedUp: false', await waitFor(async () => (await roomOf(code)).settings?.speedUp === false));
  check('V6 見出しの横に「速さはそのまま」', (await text(H, '#moreSub')).includes('速さはそのまま'));
  check('V7 参加者のいまの設定に「速さはそのまま」', await waitFor(async () => (await text(A, '#lobbySettings')).includes('速さはそのまま')));

  await L.shot(H, 'v-lobby-1280');
  await H.page.setViewportSize({ width: 375, height: 812 });
  await sleep(300);
  check('V7b 375px で横にはみ出さない', (await L.overflow(H)) <= 0);
  await L.shot(H, 'v-lobby-375');
  await H.page.setViewportSize({ width: 1280, height: 900 });
  await H.page.click('#btnStartGame');
  await Promise.all([H, A, B].map((c) => waitFalling(c)));
  check('V8 回にも speedUp: false', (await roomOf(code)).round?.speedUp === false);
  await goOut(B, code, 'はる');
  await sleep(1200);
  check('V9 のこり2人でも段階0のまま', (await stage(A)) === '0' && (await stage(H)) === '0');
  check('V10 1対1の一言を出さない', !((await text(A, '#playNote')) || '').includes('1対1'));

  const all = [H, A, B];
  check('V11 エラーなし', all.every((c) => c.errors.length === 0), all.flatMap((c) => c.errors));
  await H.page.click('#btnPlayEnd').catch(() => {});
  await sleep(300);
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
