// すとんブロック E2E その16: ひとりであそぶの「CPUと対戦」（2026-12-14 フィードバック）
// 通信しないのでエミュレーターなしでも流せる。CPU の盤は engine の cpuPlan を差しかえて window.__cpuG に取り出して見る
const L = require('./lib.cjs');
const { check, sleep, text, visible, waitScreen, waitFor, key, fitsHeight, overflow } = L;

// CPU の盤を取り出す（cpuPlan に渡る盤が CPU のもの）
const grabCpu = (c) => c.page.evaluate(() => {
  const E = window.SutonEngine;
  if (E.__grab) return;
  E.__grab = true;
  const orig = E.cpuPlan;
  E.cpuPlan = (g, o) => { window.__cpuG = g; window.__cpuOpts = o; return orig(g, o); };
});
// 3・2・1 が出て、消えるまで待つ（出る前に「消えている」と見ないように）
async function waitCountdown(P) {
  await L.waitVisible(P, '#countdown', 3000).catch(() => {});
  await waitFor(async () => !(await visible(P, '#countdown')), 5000);
}
const cpuPieces = (c) => c.page.evaluate(() => (window.__cpuG ? window.__cpuG.pieces : -1));

async function startCpu(P, level) {
  await P.page.click('#btnGoSolo');
  await waitScreen(P, 'solo');
  await P.page.click('label:has(input[name="soloMode"][value="cpu"])');
  await P.page.click('label:has(input[name="soloCpu"][value="' + level + '"])');
  await grabCpu(P);
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const P = await L.newClient('cpu', { viewport: { width: 1100, height: 860 } });
  await L.open(P);
  await P.page.click('#btnGoSolo');
  await waitScreen(P, 'solo');
  check('C1 はじめは CPU の強さを出さない', !(await visible(P, '#soloCpuSet')) && !(await visible(P, '#soloCpuNote')) && await visible(P, '#soloFullSet'));
  await P.page.click('label:has(input[name="soloMode"][value="cpu"])');
  check('C2 「CPUと対戦」で強さと説明を出し、時間・いっぱいのときの欄をかくす',
    await visible(P, '#soloCpuSet') && await visible(P, '#soloCpuNote') && !(await visible(P, '#soloTimeSet')) && !(await visible(P, '#soloFullSet')));
  check('C3 強さは、よわい・ふつう・つよい（はじめは、よわい）',
    (await P.page.$$eval('input[name="soloCpu"]', (els) => els.map((e) => e.value).join(','))) === 'weak,normal,strong'
    && await P.page.$eval('input[name="soloCpu"][value="weak"]', (e) => e.checked));
  await P.page.click('#btnSoloBack');
  await waitScreen(P, 'top');

  // ── ふつう: カウントダウン・CPU の盤・置いていく・とめる ──
  await startCpu(P, 'normal');
  check('C4 はじめに 3・2・1 のカウントダウン', await L.waitVisible(P, '#countdown', 3000).then(() => true, () => false));
  check('C5 送ったじゃま・来るじゃまの欄を出す', (await text(P, '#playLinesLabel')) === '送ったじゃま' && await visible(P, '#jamaBox'));
  check('C6 広い画面では、右に CPU の盤（名前と強さ）', await visible(P, '#others [data-name="CPU"] canvas') && (await text(P, '#others [data-name="CPU"] .sb-mini__name')) === 'CPU（ふつう）');
  await waitCountdown(P);
  const opts = await P.page.evaluate(() => window.__cpuOpts);
  check('C7 ふつうは、とっておくを使わず、ときどき1番でない所に置く', opts && opts.hold === false && opts.miss > 0, opts);
  check('C8 CPU がブロックを置いていく（ふつうは1つ0.9秒ほど）', await waitFor(async () => (await cpuPieces(P)) >= 3, 6000), await cpuPieces(P));
  await P.page.click('#btnPause');
  await sleep(200);
  const n1 = await cpuPieces(P);
  await sleep(2000);
  check('C9 とめている間は CPU も止まる', (await cpuPieces(P)) === n1, { n1, n2: await cpuPieces(P) });
  await P.page.click('#btnResume');
  check('C10 つづけると CPU も続ける', await waitFor(async () => (await cpuPieces(P)) > n1, 3000));

  // ── CPU がじゃまを送ってくる（CPU の置いた結果に3段足す）──
  await P.page.evaluate(() => {
    const E = window.SutonEngine;
    const orig = E.hardDrop;
    E.hardDrop = (g) => { const r = orig(g); if (g === window.__cpuG) { E.hardDrop = orig; return Object.assign(r, { attack: 3 }); } return r; };
  });
  check('C11 CPU が送ったじゃまが、来るじゃまに入る', await waitFor(async () => (await text(P, '#playJama')) === '3段', 4000), await text(P, '#playJama'));
  check('C12 CPU の盤に、CPU が送った数', (await text(P, '#others [data-name="CPU"] .sb-mini__lines')).includes('送った3段'));
  // 自分が段を消さずに置くと、来るじゃまが入る（ブロックを押し上げる）
  await key(P, 'Space');
  check('C13 段を消さずに置くと、来るじゃまが盤に入って0段にもどる', await waitFor(async () => (await text(P, '#playJama')) === '0段', 2000), await text(P, '#playJama'));

  // ── 自分がじゃまを送る → CPU の盤に入り、いっぱいになったら勝ち ──
  await P.page.evaluate(() => {
    const E = window.SutonEngine;
    const origDrop = E.hardDrop;
    // 自分の置いた結果を「2段消して2段送る」にする（盤は変えない）
    E.hardDrop = (g) => { if (g === window.__cpuG) return origDrop(g); E.hardDrop = origDrop; const r = origDrop(g); return Object.assign(r, { attack: 2 }); };
    // CPU にじゃまが入ったら、CPU の盤をいっぱいにする
    const origG = E.addGarbage;
    E.addGarbage = (g, rows, gap) => { if (g !== window.__cpuG) return origG(g, rows, gap); window.__cpuGot = rows; E.addGarbage = origG; g.over = true; g.overBy = 'jama'; return { full: true }; };
  });
  await key(P, 'Space');
  check('C14 送ったじゃまの数が上がる', await waitFor(async () => (await text(P, '#playLines')) === '2', 2000), await text(P, '#playLines'));
  await waitScreen(P, 'result', 6000);
  const win = await text(P, '#resultBody');
  check('C15 CPU に送ったじゃまは、CPU が段を消さずに置いたときに入る', (await P.page.evaluate(() => window.__cpuGot)) === 2);
  check('C16 CPU の盤がいっぱいになったら「あなたの勝ち！」と送りあったじゃま',
    win.includes('あなたの勝ち！') && win.includes('送ったじゃま 2段') && win.includes('CPU（ふつう）が送ったじゃま 3段') && !win.includes('からにした'), win);
  check('C17 結果は「もう一回」「トップへ戻る」', await visible(P, '#btnAgain') && await visible(P, '#btnResultTop'));

  // ── もう一回（同じ強さ）→ 自分がいっぱいになったら CPU の勝ち ──
  await P.page.click('#btnAgain');
  await waitScreen(P, 'play');
  check('C18 もう一回も CPU と対戦（来るじゃま・送ったじゃまは0から）', (await text(P, '#playLinesLabel')) === '送ったじゃま' && (await text(P, '#playLines')) === '0' && (await text(P, '#playJama')) === '0段');
  await waitCountdown(P);
  // 自分の盤を置けば上まで届く形にして、すとん（CPU の盤には触らない）
  await P.page.evaluate(() => {
    const E = window.SutonEngine;
    const orig = E.hardDrop;
    E.hardDrop = (g) => { if (g === window.__cpuG) return orig(g); E.hardDrop = orig; const r = orig(g); g.over = true; g.overBy = 'spawn'; return r; };
  });
  await key(P, 'Space');
  await waitScreen(P, 'result', 4000);
  const lose = await text(P, '#resultBody');
  check('C19 自分の盤がいっぱいになったら「CPU（ふつう）の勝ち」', lose.includes('CPU（ふつう）の勝ち') && !lose.includes('あなたの勝ち'), lose);

  // ── つよい: とっておくを使う・とちゅうで「おわる」は勝ち負けを出さない ──
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await startCpu(P, 'strong');
  await waitFor(async () => (await cpuPieces(P)) >= 2, 8000);
  const sopts = await P.page.evaluate(() => window.__cpuOpts);
  check('C20 つよいは、とっておくを使い、まちがえない', sopts && sopts.hold === true && sopts.miss === 0, sopts);
  check('C21 CPU の盤の欄に「つよい」', (await text(P, '#others [data-name="CPU"] .sb-mini__name')) === 'CPU（つよい）');
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  const quit = await text(P, '#resultBody');
  check('C22 とちゅうで「おわる」と、勝ち負けは出さず送りあったじゃま', !quit.includes('勝ち') && quit.includes('送ったじゃま') && quit.includes('CPU（つよい）が送ったじゃま'), quit);

  // ── ほかのあそびかたにもどすと、CPU の盤は出さない ──
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await P.page.click('#btnGoSolo');
  await P.page.click('label:has(input[name="soloMode"][value="free"])');
  check('C23 「いつもの」にもどすと時間・いっぱいのときの欄が出る', await visible(P, '#soloTimeSet') && await visible(P, '#soloFullSet') && !(await visible(P, '#soloCpuSet')));
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
  await sleep(300);
  check('C24 いつものでは CPU の盤を出さない', !(await visible(P, '#othersCol')) && (await text(P, '#playLinesLabel')) === '消した段' && !(await visible(P, '#jamaBox')));
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');

  // ── 375px: CPU は名前と送った数の一覧 ──
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await P.page.setViewportSize({ width: 375, height: 812 });
  await P.page.click('#btnGoSolo');
  await P.page.click('label:has(input[name="soloMode"][value="cpu"])');
  await P.page.click('label:has(input[name="soloCpu"][value="weak"])');
  await sleep(200);
  check('C25 375px の設定画面ではみ出さない', (await overflow(P)) <= 0);
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
  await sleep(400);
  check('C26 375px では CPU を名前と送った数の一覧で出す', await visible(P, '#othersList [data-name="CPU"]') && !(await visible(P, '#othersCol'))
    && (await text(P, '#othersList [data-name="CPU"]')) === 'CPU0段', await text(P, '#othersList'));
  check('C26b 375px の CPU の名前は欄に収まる', await P.page.$eval('#othersList .sb-otherlist__name', (e) => e.scrollWidth <= e.clientWidth));
  check('C27 375px のあそぶ画面が1画面に収まる', (await overflow(P)) <= 0 && await fitsHeight(P));
  await L.shot?.(P, 'cpu-375');

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
