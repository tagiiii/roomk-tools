// とおまわしクイズ E2E その2: 二度押し・お題が変わるときの入れちがい・画面の位置
//  A. 作成と参加の二度押し  B. スクロール  C. 進行ボタンの二度押し  D. 最後の番のパス  E. 前のお題への答え
const L = require('./lib.cjs');
const { check, sleep } = L;
const scrollY = (c) => c.page.evaluate(() => Math.round(scrollY));
// 同じ場所を続けて2回押す（2回目は、切り替わった画面のボタンに当たりうる）
async function doubleTap(c, sel) {
  await sleep(600); // 前の操作の二度押しと数えないように
  const target = c.page.locator(sel);
  await target.scrollIntoViewIfNeeded();
  const b = await target.boundingBox();
  await c.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await sleep(150);
  await c.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await sleep(500);
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('yu', { viewport: { width: 375, height: 667 } });

  // ── A. 作成・参加を続けて2回 ──
  const before = Object.keys((await L.rest('GET', L.ROOMS)) || {});
  await L.open(H);
  await H.page.click("button[onclick=\"showScreen('create')\"]");
  await H.page.fill('#create-nickname', 'メンター');
  await H.page.evaluate(() => { hostCreate(); hostCreate(); });
  await L.waitVisible(H, '#screen-waiting');
  await sleep(500);
  const made = Object.keys((await L.rest('GET', L.ROOMS)) || {}).filter((k) => !before.includes(k));
  check('A1 続けて押してもルームは1つ', made.length === 1, made);
  const code = (await L.text(H, '#waiting-code')).trim();
  await L.open(A, '?room=' + code);
  await A.page.fill('#join-nickname', 'ゆう');
  await A.page.evaluate(() => { guestJoin(); guestJoin(); });
  await L.waitVisible(A, '#screen-waiting');
  await sleep(300);
  check('A2 続けて押しても「その名前は使われているよ」と出ない', !(await A.page.evaluate(() => document.getElementById('join-error').classList.contains('visible'))));

  // ── B. 場面が変わったら、いちばん上から ──
  await H.page.setViewportSize({ width: 375, height: 667 });
  await H.page.waitForFunction(() => !document.getElementById('btn-start').disabled);
  await H.page.evaluate(() => scrollTo(0, 9999));
  check('B1 「始める」は下のほうにある', (await scrollY(H)) > 0);
  await H.page.click('#btn-start');
  await L.waitVisible(H, '#round-explainer');
  check('B2 お題から見える', (await scrollY(H)) === 0, await scrollY(H));
  await H.page.evaluate(() => scrollTo(0, 100));
  await H.page.evaluate(() => setAspect('かたち'));
  await L.waitText(H, '#round-aspect-text', 'かたち');
  check('B3 同じお題の描き直しでは動かない', (await scrollY(H)) > 0, await scrollY(H));

  // ── C. 進行のボタンを続けて2回 ──
  await H.page.setViewportSize({ width: 1280, height: 720 });
  const path = L.ROOMS + '/' + code;
  const base = await L.roomOf(code);
  await L.rest('PUT', path + '/round/answers/ゆう', { text: 'こたえ', at: 1 });
  await doubleTap(H, '#round-hostbar > .btn-primary');
  let room = await L.roomOf(code);
  check('C1 「正解発表」は1段だけ', room.status === 'reveal' && room.round.number === 1, [room.status, room.round.number]);
  await L.rest('PUT', path, { ...base, status: 'reveal', turnIndex: 1, round: { ...base.round, number: 2, explainer: 'ゆう' } });
  await doubleTap(H, '#reveal-judge > .btn-secondary');
  room = await L.roomOf(code);
  check('C2 最後の「次へ」で、もう1周まで始まらない', room.status === 'reveal' && room.round.number === 2 && room.round.result === 'nope', [room.status, room.round.number]);
  await sleep(600);
  await H.page.click('#reveal-lap > .btn-primary');
  await sleep(300);
  room = await L.roomOf(code);
  check('C3 そのあとの「もう1周」は押せる', room.status === 'explain' && room.round.number === 3, [room.status, room.round.number]);

  // ── D. 最後の番の参加者のパス ──
  await L.rest('PUT', path, { ...base, turnIndex: 1, round: { ...base.round, number: 2, explainer: 'ゆう' } });
  await L.waitVisible(A, '#round-explainer');
  await sleep(600);
  await A.page.click('#round-explainer .tw-quiet-btn');
  await L.waitToast(A, '次の説明役がいないよ');
  const toast = await L.text(A, '#roomk-toast');
  check('D1 参加者には、ホストに頼む案内', toast.includes('ホストに') && !toast.includes('正解発表'), toast);

  // ── E. お題が変わるのと入れちがいに届いた、前のお題への答え ──
  await L.rest('PUT', path, base);
  await L.waitVisible(A, '#round-listener');
  await A.page.click('#listener-choices button');
  await L.waitVisible(A, '#listener-mine');
  const sent = (await L.roomOf(code)).round.answers['ゆう'];
  await L.rest('PUT', path, { ...base, round: { ...base.round, number: 2, answers: { ゆう: sent } } });
  await L.waitText(H, '#round-count', '2つめ');
  await sleep(300);
  check('E1 次のお題の答えとして出ない', (await L.text(H, '#round-answers')).includes('まだ誰も') && !(await L.visible(A, '#listener-mine')), await L.text(H, '#round-answers'));

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
