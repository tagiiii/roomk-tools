// のりあいロード: ツール一覧のサムネイルを撮る（通信しない「1台のパソコンで遊ぶ」。本番には接続しない）
// 使い方: NR_WORK=… PLAYWRIGHT=… node tests/noriai-road/shot.cjs → $NR_WORK/out/thumb-raw.png
// 2026-11-18: ステージ12「いちばん長い道」のはじめ。4人で、1番が2マスの台の上のスイッチをおさえてとびらを開け、
// 3マスの人の塔の手前で3番が2番の頭に乗り、4番に「乗って」と出している場面（位置は撮影用に置いたもの）。
// 同じ日に、タイムアタックをオンにして、上の行（ステージ名と「タイム 0:42」）もいっしょに撮るようにした（時間は撮影用に置いたもの）
// 時計の字が読めるよう、画面の幅を600（ステージの枠が幅いっぱいになる幅）にして、2倍の細かさで撮る
// 同じ日に、ステージ13「しかけブロック」の場面にした: 開いたしかけブロックの上に3番、穴の手前に置いたばね、
// その手前に4番と1番、ばねで穴を跳んでいる2番（「行くよ」）。位置・時間は撮影用に置き、撮る間だけ動きを止める
// 2026-11-19、ステージ14「細い橋」の場面にした: 「1人まで」の橋の上に2番、手前で待つ1番（「待って」）と3番、
// わたり終えた4番。時計は「タイム 0:48」（位置・時間・カメラは撮影用。撮る間だけ動きを止める。
// 説明スライドの3枚目は、この画像を正方形に左から切って出すので、場面が左の約15マスに入るようカメラを置く）
// 2026-12-03、ステージ17「運べるブロック」の場面にした: 台の上に1番、ブロックを頭の上に持って歩く2番、
// かべの手前に置いたブロック2つ（1段目の上で3番が「待って」）、かべの上の4番（「いいね」）。時計は「タイム 1:12」
// 2026-12-16、ステージ22「玉入れ」の場面にした: ボールを持って歩く1番、かごの手前で頭を貸す2番、
// その頭の上の3番（「行くよ」）、かごへ飛んでいるボール、かごの右の4番（「いいね」）。板は「みんなで 7 こ」「のこり 38秒」
// （玉入れは時計を出さないので、タイムアタックはオンにしない。位置・数・時間・カメラは撮影用）
// → $NR_WORK/out/thumb-raw.png（上の行からステージの枠の下まで）
const L = require('./lib.cjs');
const path = require('path');

(async () => {
  const server = await L.startServer();
  await L.launch();
  try {
    const c = await L.newClient('shot', { viewport: { width: 600, height: 760 }, scale: 2 });
    await L.open(c);
    await c.page.click('#btnGoLocal');
    await L.waitScreen(c, 'local');
    await c.page.click('#localCountSeg .nr-seg__btn:nth-child(3)'); // 4人
    await c.page.click('#localStageSeg .nr-seg__btn:nth-child(22)');
    await c.page.click('#btnLocalStart');
    await L.waitScreen(c, 'game');
    const place = (s, E) => {
      const w = s.world;
      const hoop = w.hoops.find((h) => h.count);
      const o = hoop.x - 8; // 区間のはじめ
      const balls = w.items.filter((it) => it.kind === 'ball');
      // 1番はボールを持って歩く、2番はかごの手前で頭を貸す、3番はその頭の上（投げたところ）、4番はかごの右
      const at = [[o + 2.6, 10 - E.PH, 1], [o + 6.2, 10 - E.PH, 1], [o + 6.25, 10 - E.PH * 2, 1], [o + 10.9, 10 - E.PH, -1]];
      w.players.forEach((p, i) => { p.x = at[i][0]; p.y = at[i][1]; p.vx = 0; p.vy = 0; p.ground = null; p.face = at[i][2]; });
      const q = w.players[0];
      Object.assign(balls[0], { holder: 1, x: q.x + E.PW / 2 - balls[0].w / 2, y: q.y - balls[0].h - 0.02, vx: 0, vy: 0 });
      // もう1つは、かごへ飛んでいるところ
      Object.assign(balls[1], { holder: 0, x: hoop.x - 0.55, y: hoop.y - 1.15, vx: 0, vy: 0 });
      // 入れた数と、のこりの時間（撮影用）
      Object.assign(w.tama, { state: 1, left: 38, count: 7 });
      // 撮る間だけ、動きを止める（描くのは続ける）
      E.stepLocal = () => {};
      // カメラは撮影用に決める: 説明スライドは画像を正方形に左から切って出すので、場面を左の約15マスに入れる
      const camL = o - 2.5;
      E.camLeft = () => camL;
      s.camX = camL;
      return 1;
    };
    await L.st(c, place);
    await c.page.waitForTimeout(1500);
    await L.st(c, (s) => { s.says[3] = { text: '行くよ', until: performance.now() + 60000 }; s.says[4] = { text: 'いいね', until: performance.now() + 60000 }; return 1; });
    await c.page.evaluate(() => {
      // 右下の「？」とフィードバックのボタンは撮影時だけ隠す（body の howto-has-fab は残す）
      document.querySelectorAll('[class*="fab"]').forEach((n) => { if (n !== document.body && n !== document.documentElement) n.style.visibility = 'hidden'; });
      // 上の行の右の「しかけの説明」「トップへ戻る」も撮影時だけ隠す
      for (const id of ['btnHint', 'btnLocalTop']) document.getElementById(id).style.visibility = 'hidden';
    });
    await c.page.waitForTimeout(600);
    const info = await L.st(c, (s) => s.world.players.map((p) => [p.seat, +p.x.toFixed(2), +p.y.toFixed(2), p.ground && (p.ground.kind || p.ground)]));
    console.log(JSON.stringify(info));
    const r = await c.page.evaluate(() => {
      const b = document.querySelector('#stageBox').getBoundingClientRect();
      const h = document.querySelector('#stageName').getBoundingClientRect();
      const x = Math.floor(Math.min(b.x, h.x - 8));
      const y = Math.floor(h.y + scrollY - 12);
      return { x, y, width: Math.ceil(b.right - x), height: Math.ceil(b.bottom + scrollY - y) };
    });
    console.log('time:', await L.text(c, '#timeLine'));
    await c.page.screenshot({ path: path.join(L.OUT, 'thumb-raw.png'), clip: r, fullPage: true });
    console.log('box', JSON.stringify(r));
    await c.page.screenshot({ path: path.join(L.OUT, 'thumb-page.png') });
  } catch (e) {
    console.log(e && e.stack || e);
  } finally {
    await L.browser.close();
    server.close();
  }
})();
