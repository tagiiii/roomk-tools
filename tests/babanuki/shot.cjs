// ツール一覧のサムネイル（apps/assets/thumbnails/babanuki.png）を撮る。
// エミュレーターも Java も使わない（memdb.cjs。本番にも、ほかのどこにも接続しない。本番あての通信が出たら失敗にする）。
// 使い方: PLAYWRIGHT=（playwright のフォルダ） node tests/babanuki/shot.cjs <出力先.png>
// できた画像は 256 色にしてから apps/assets/thumbnails/babanuki.png へ写す（docs/development/thumbnails.md）
const M = require('./memdb.cjs');
const { E, sleep } = M;

const SEATS = [
  { id: 'p:そら', name: 'そら', cpu: false },
  { id: 'p:みどり', name: 'みどり', cpu: false },
  { id: 'p:あお', name: 'あお', cpu: false },
];
// 3人にする（4人以上だと上の席の行が増えて、縦が 700px をこえる）

// いつも同じ並びになるくじ
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 何手か進めて、「あおがそらから引いてそろった → そらの番」になった場面をさがす
// （そらの手札 7〜8枚でジョーカーあり、引かれるみどりの手札 5〜7枚、まだだれもあがっていない）
function findScene() {
  for (let seed = 1; seed < 20000; seed++) {
    const rnd = rng(seed);
    let s = E.newGame(3, rnd, 0);
    const log = [];
    for (let step = 0; step < 12 && s && !s.over; step++) {
      const p = E.cpuPick(s, rnd);
      s = E.draw(s, s.turn, p.pos, p.mix, rnd);
      if (!s) break;
      log.push(s.last);
      const L = s.last;
      if (step >= 3 && s.turn === 0 && L.by === 2 && L.from === 0 && L.pair && !s.done.some(Boolean)
        && s.hands[0].length >= 7 && s.hands[0].length <= 8 && s.hands[0].includes('X')
        && s.hands[1].length >= 5 && s.hands[1].length <= 7) {
        return { seed, s, log };
      }
    }
  }
  throw new Error('scene not found');
}

// app.js の describe と同じ形のできごと
function describe(L) {
  const name = (i) => SEATS[i].name;
  const parts = [name(L.by) + 'が ' + name(L.from) + 'から1枚引いた'];
  if (L.pair) parts.push(L.pair.map(E.cardLabel).join('と') + 'がそろって捨てた');
  return parts.join('　');
}

(async () => {
  const out = process.argv[2];
  if (!out) throw new Error('出力先を指定してね');
  const { seed, s, log } = findScene();
  const texts = ['配ったよ。はじめに捨てた組は捨てたよ。そらが みどりから引くところから', ...log.map(describe)].slice(-8);
  const G = {
    seats: SEATS,
    first: 0,
    s,
    log: texts.map((text, k) => ({ n: k + 1, text })),
    logN: texts.length,
    deadline: null, auto: {}, timeouts: {},
  };

  const server = await M.startServer();
  const { browser, page, bad, errors } = await M.openBrowser({ scale: Number(process.env.SHOT_SCALE || 1) });
  await M.joinAsSora(page);
  await M.putGame(page, 1, G);

  // そらが、みどりの手札から1枚選ぶ（持ち上がる・「このカードを引く」が出る）
  const pick = Math.min(2, s.hands[1].length - 1);
  await page.click(`#spread .bb-card--back >> nth=${pick}`);
  await page.waitForSelector('#actDraw:not([hidden])');
  await page.waitForFunction(([room]) => window.__shotdb.read(room + '/aim') !== null, [M.ROOM]);

  // 右下の「？」とフィードバックの丸ボタン、手札の上の一言（「あおに ♦K を引かれたよ」。そらだけに出る）は撮影時だけ隠す
  // （一言を出すと縦が 700px をこえる）
  await page.addStyleTag({ content: '.howto-fab,.howto-feedback-fab,#gotNote{display:none!important}' });
  await page.mouse.move(2, 2);
  await page.evaluate(() => document.fonts.ready);
  await sleep(1200);
  if (process.env.SHOT_FULL) await page.screenshot({ path: out.replace(/\.png$/, '-full.png'), fullPage: true });
  const t = await page.locator('#table').boundingBox();
  const m = await page.locator('#mine').boundingBox();
  const left = Math.min(t.x, m.x);
  const right = Math.max(t.x + t.width, m.x + m.width);
  const pad = 10;
  await page.screenshot({ path: out, clip: { x: left - pad, y: t.y - pad, width: right - left + pad * 2, height: m.y + m.height - t.y + pad * 2 } });
  console.log('shot', out, 'seed', seed, 'hands', s.hands.map((h) => h.length).join(','), 'mine', s.hands[0].join(' '), 'pair', s.last.pair.join('+'));
  if (errors.length) console.log('console errors', errors.slice(0, 5));
  if (bad.length) console.log('本番あての通信', bad.slice(0, 5));
  await browser.close();
  server.close();
  process.exit(errors.length || bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
