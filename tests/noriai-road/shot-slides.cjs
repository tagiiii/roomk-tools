// のりあいロード: 説明スライドの画面の例（apps/noriai-road/slides-art/{wind,sensor,tamaire}.png）を撮る
// （通信しない「1台のパソコンで遊ぶ」。本番には接続しない。エミュレーターも要らない）
// 使い方: NR_WORK=… PLAYWRIGHT=… node tests/noriai-road/shot-slides.cjs → $NR_WORK/out/slide-{wind,sensor,tamaire}-raw.png
// 2026-12-16: ステージ20「風の道」・21「光のセンサー」・22「玉入れ」。4人で、位置・数・時間・カメラは撮影用に置き、
// 撮る間だけ動きを止める。ステージの枠の左16マス・上1マスと下1.5マスを切った範囲を、2倍の細かさで撮る
const L = require('./lib.cjs');
const path = require('path');

const SCENES = {
  // 風の中を、2番の頭に乗った3番が重なって進む。ひとりの1番は押しもどされて「待って」。4番は風の手前
  wind: {
    stage: 20,
    place: (s, E) => {
      const w = s.world;
      const z = w.winds[0];
      const at = [[z.x0 + 1.6, 10 - E.PH, 1, null], [z.x0 + 5.2, 10 - E.PH, 1, null], [z.x0 + 5.2, 10 - E.PH * 2, 1, 's2'], [z.x0 - 1.6, 10 - E.PH, 1, null]];
      w.players.forEach((p, i) => { p.x = at[i][0]; p.y = at[i][1]; p.vx = 0; p.vy = 0; p.face = at[i][2]; p.ground = at[i][3]; });
      return z.x0 - 3.6;
    },
    says: { 1: '待って', 3: '行くよ' },
  },
  // 2番がブロックを頭の上に持って1本目の光の下に立ち、光がブロックで止まっている。通ったあとの1番が「ありがとう」、3番・4番はこれから
  sensor: {
    stage: 21,
    place: (s, E) => {
      const w = s.world;
      const bm = w.beams[1], bm2 = w.beams[2];
      const box = w.boxes.filter((b) => b.carry && b.x0 < bm.x).pop();
      const at = [[bm.x + 1.5, 10 - E.PH, 1], [bm.x - E.PW / 2, 10 - E.PH, 1], [bm.x - 1.9, 10 - E.PH, 1], [bm.x - 3.6, 10 - E.PH, 1]];
      w.players.forEach((p, i) => { p.x = at[i][0]; p.y = at[i][1]; p.vx = 0; p.vy = 0; p.face = at[i][2]; p.ground = null; });
      const q = w.players[1];
      Object.assign(box, { holder: 2, x: q.x + E.PW / 2 - 0.5, y: q.y - 1 - 0.02, vx: 0, vy: 0, ground: null });
      return bm2.x - 10.6;
    },
    says: { 1: 'ありがとう' },
  },
  // サムネイル（shot.cjs）と同じ場面
  tamaire: {
    stage: 22,
    place: (s, E) => {
      const w = s.world;
      const hoop = w.hoops.find((h) => h.count);
      const o = hoop.x - 8;
      const balls = w.items.filter((it) => it.kind === 'ball');
      const at = [[o + 2.6, 10 - E.PH, 1, null], [o + 6.2, 10 - E.PH, 1, null], [o + 6.25, 10 - E.PH * 2, 1, 's2'], [o + 10.9, 10 - E.PH, -1, null]];
      w.players.forEach((p, i) => { p.x = at[i][0]; p.y = at[i][1]; p.vx = 0; p.vy = 0; p.face = at[i][2]; p.ground = at[i][3]; });
      const q = w.players[0];
      Object.assign(balls[0], { holder: 1, x: q.x + E.PW / 2 - balls[0].w / 2, y: q.y - balls[0].h - 0.02, vx: 0, vy: 0 });
      Object.assign(balls[1], { holder: 0, x: hoop.x - 0.55, y: hoop.y - 1.15, vx: 0, vy: 0 });
      Object.assign(w.tama, { state: 1, left: 38, count: 7 });
      return o + 0.9;
    },
    says: { 3: '行くよ', 4: 'いいね' },
  },
};

(async () => {
  const server = await L.startServer();
  await L.launch();
  try {
    for (const [name, sc] of Object.entries(SCENES)) {
      const c = await L.newClient('shot-' + name, { viewport: { width: 600, height: 760 }, scale: 2 });
      await L.open(c);
      await c.page.click('#btnGoLocal');
      await L.waitScreen(c, 'local');
      await c.page.click('#localCountSeg .nr-seg__btn:nth-child(3)'); // 4人
      await c.page.click(`#localStageSeg .nr-seg__btn:nth-child(${sc.stage})`);
      await c.page.click('#btnLocalStart');
      await L.waitScreen(c, 'game');
      await c.page.evaluate(`window.__place = ${sc.place.toString()}`);
      await L.st(c, (s, E) => {
        const camL = window.__place(s, E);
        E.stepLocal = () => {}; // 撮る間だけ、動きを止める（描くのは続ける）
        E.camLeft = () => camL;
        s.camX = camL;
        return 1;
      });
      await c.page.waitForTimeout(1500);
      await L.st(c, new Function('s', `const says = ${JSON.stringify(sc.says)}; for (const k of Object.keys(says)) s.says[k] = { text: says[k], until: performance.now() + 60000 }; return 1;`));
      await c.page.evaluate(() => {
        document.querySelectorAll('[class*="fab"]').forEach((n) => { if (n !== document.body && n !== document.documentElement) n.style.visibility = 'hidden'; });
      });
      await c.page.waitForTimeout(600);
      const r = await c.page.evaluate(() => {
        const cv = document.querySelector('#stageBox canvas').getBoundingClientRect();
        const T = cv.height / 13; // 画面の高さは13マス
        return { x: Math.round(cv.x), y: Math.round(cv.y + scrollY + T), width: Math.round(T * 16), height: Math.round(T * 10.5), T, cw: cv.width, ch: cv.height };
      });
      console.log(name, JSON.stringify(r));
      await c.page.screenshot({ path: path.join(L.OUT, `slide-${name}-raw.png`), clip: { x: r.x, y: r.y, width: r.width, height: r.height }, fullPage: true });
    }
  } catch (e) {
    console.log(e && e.stack || e);
  } finally {
    await L.browser.close();
    server.close();
  }
})();
