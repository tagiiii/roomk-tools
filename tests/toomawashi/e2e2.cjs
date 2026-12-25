// とおまわしクイズ E2E その2
//  A. 作成と参加の二度押し  B. スクロール
const L = require('./lib.cjs');
const { check, sleep } = L;
const scrollY = (c) => c.page.evaluate(() => Math.round(scrollY));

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

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
