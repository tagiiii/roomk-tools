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
  E.cpuPlan = (g, o) => {
    window.__cpuG = g; window.__cpuOpts = o;
    // __cpuPrep があれば、置く所を決める前に CPU の盤を型ができた形にする（'four' = 4段そろう・'tspin' = T の回し入れの形）
    const prep = window.__cpuPrep;
    if (prep) {
      window.__cpuPrep = null;
      const c = o.well;
      g.board = E.emptyBoard();
      g.hidden = E.emptyHidden();
      for (let x = 0; x < E.W; x++) {
        if (prep === 'four') { if (x !== c) for (let y = E.H - 4; y < E.H; y++) g.board[y][x] = 'jama'; continue; }
        if (x !== c) g.board[E.H - 1][x] = 'jama';
        if (x < c - 1 || x > c + 1) g.board[E.H - 2][x] = 'jama';
        if (x === c + 1 || x === c + 2) g.board[E.H - 3][x] = 'jama'; // ひさし
      }
      if (prep === 'four') g.board[E.H - 5][5] = 'jama'; // 全部は消えないように、1マス残す
      g.piece = E.newPiece({ kind: prep === 'four' ? 'I' : 'T' });
      g.piece.y = -2;
      E.move(g, 0, 1); E.move(g, 0, 1);
    }
    const plan = orig(g, o);
    window.__cpuPlan = plan;
    return plan;
  };
});
// 3・2・1 が出て、消えるまで待つ（出る前に「消えている」と見ないように）
async function waitCountdown(P) {
  await L.waitVisible(P, '#countdown', 3000).catch(() => {});
  await waitFor(async () => !(await visible(P, '#countdown')), 5000);
}
const cpuPieces = (c) => c.page.evaluate(() => (window.__cpuG ? window.__cpuG.pieces : -1));

async function startCpu(P, level, style = 'flat') {
  await P.page.click('#btnGoSolo');
  await waitScreen(P, 'solo');
  await P.page.click('label:has(input[name="soloMode"][value="cpu"])');
  await P.page.click('label:has(input[name="soloCpu"][value="' + level + '"])');
  await P.page.click('label:has(input[name="soloCpuStyle"][value="' + style + '"])');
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
  check('C7 ふつうは、とっておくを使わず、ときどき1番でない所に置く（打ち方は平積み）', opts && opts.hold === false && opts.miss > 0 && opts.style === 'flat', opts);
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

  // ── CPU の打ち方（2026-12-16）: 4段ねらい・回し入れ・れんぞく・おまかせ ──
  const TECH = '#others [data-name="CPU"] .sb-mini__tech';
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await P.page.click('#btnGoSolo');
  await waitScreen(P, 'solo');
  await P.page.click('label:has(input[name="soloMode"][value="free"])');
  check('S1 「いつもの」では CPU の打ち方を出さない', !(await visible(P, '#soloCpuStyleSet')));
  await P.page.click('label:has(input[name="soloMode"][value="cpu"])');
  check('S2 CPUと対戦で「CPUの打ち方」（平積み・4段ねらい・回し入れ・れんぞく・おまかせ）を出す',
    await visible(P, '#soloCpuStyleSet')
    && (await P.page.$$eval('input[name="soloCpuStyle"]', (els) => els.map((e) => e.value).join(','))) === 'flat,four,tspin,ren,any'
    && (await P.page.$$eval('#soloCpuStyleSet .sb-seg__opt span', (els) => els.map((e) => e.textContent).join(','))) === '平積み,4段ねらい,回し入れ,れんぞく,おまかせ');
  await P.page.click('label:has(input[name="soloCpuStyle"][value="flat"])');
  const noteFlat = await text(P, '#soloCpuStyleNote');
  await P.page.click('label:has(input[name="soloCpuStyle"][value="four"])');
  const noteFour = await text(P, '#soloCpuStyleNote');
  check('S3 選んだ打ち方の説明を出す', noteFlat.includes('平らに積んで') && noteFour.includes('4段いっしょに消す'), { noteFlat, noteFour });
  await P.page.click('#btnSoloBack');
  await waitScreen(P, 'top');

  // 4段ねらい（つよい）: 4段そろう形で I を受けると、4段消して送ってくる
  await startCpu(P, 'strong', 'four');
  await waitCountdown(P);
  await waitFor(async () => (await cpuPieces(P)) >= 1, 6000);
  const fo = await P.page.evaluate(() => window.__cpuOpts);
  check('S4 4段ねらい: cpuPlan に打ち方・あけておく列・先読み・来るじゃまを渡す', fo && fo.style === 'four' && [0, 9].includes(fo.well) && fo.hold === true && fo.depth === 2 && fo.pending === 0, fo);
  check('S5 はじめは、CPU の盤の下に一言を出さない', (await text(P, TECH)) === '');
  await P.page.evaluate(() => { window.__cpuPrep = 'four'; });
  check('S6 4段いっしょに消すと、CPU の盤の下に「4段すとん！」', await waitFor(async () => (await text(P, TECH)).includes('4段すとん！'), 4000), await text(P, TECH));
  check('S7 4段ぶんのじゃまが来る', await waitFor(async () => (await text(P, '#playJama')) === '4段', 2000) && (await text(P, '#others [data-name="CPU"] .sb-mini__lines')).includes('送った4段'), await text(P, '#playJama'));
  check('S8 一言は、しばらくで消える', await waitFor(async () => (await text(P, TECH)) === '', 5000), await text(P, TECH));
  check('S9 一言の欄を足しても、CPU の欄は盤より下へのびず、横にもはみ出さない', (await overflow(P)) <= 0
    && await P.page.evaluate(() => document.querySelector('#others [data-name="CPU"]').getBoundingClientRect().bottom <= document.getElementById('board').getBoundingClientRect().bottom));
  await L.shot?.(P, 'cpu-style-four');
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  const fq = await text(P, '#resultBody');
  check('S10 結果の CPU の名前に打ち方', fq.includes('CPU（つよい・4段ねらい）が送ったじゃま 4段'), fq);

  // 回し入れ（ふつう）: 型を使う打ち方は、とっておくを使う。形ができた盤で T を受けると、落としてから回し入れる
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await startCpu(P, 'normal', 'tspin');
  await waitCountdown(P);
  await waitFor(async () => (await cpuPieces(P)) >= 1, 6000);
  const to = await P.page.evaluate(() => window.__cpuOpts);
  check('S11 回し入れ: ふつうでも、とっておくを使う・あけておく列は中ほど', to && to.style === 'tspin' && [2, 3, 6, 7].includes(to.well) && to.hold === true && to.miss > 0, to);
  await P.page.evaluate(() => { window.__cpuPrep = 'tspin'; window.__cpuOpts = null; });
  // まちがえる割合があるので、1番の所に置かせる
  await P.page.evaluate(() => { const r = Math.random; window.__rand = r; Math.random = () => 0.99; });
  check('S12 T を回し入れて消すと「回し入れ！」', await waitFor(async () => (await text(P, TECH)).includes('回し入れ！'), 5000), await text(P, TECH));
  await P.page.evaluate(() => { Math.random = window.__rand; });
  check('S13 回し入れの2段で、4段ぶんのじゃまが来る', await waitFor(async () => (await text(P, '#playJama')) === '4段', 2000), await text(P, '#playJama'));
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');

  // れんぞく・おまかせ
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await startCpu(P, 'weak', 'ren');
  await waitCountdown(P);
  await waitFor(async () => (await cpuPieces(P)) >= 1, 8000);
  const ro = await P.page.evaluate(() => window.__cpuOpts);
  check('S14 れんぞく: 左か右の4列をあける・よわいは先を1こ読む', ro && ro.style === 'ren' && [0, 9].includes(ro.well) && ro.depth === 1 && ro.hold === true, ro);
  check('S15 よわいでも CPU が置いていく（動かし方の通りに）', await waitFor(async () => (await cpuPieces(P)) >= 3, 8000), await cpuPieces(P));
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  check('S16 結果に「CPU（よわい・れんぞく）」', (await text(P, '#resultBody')).includes('CPU（よわい・れんぞく）が送ったじゃま'));
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await startCpu(P, 'strong', 'any');
  await waitFor(async () => !!(await P.page.evaluate(() => window.__cpuOpts && window.__cpuOpts.style === 'auto')), 8000);
  const ao = await P.page.evaluate(() => window.__cpuOpts);
  const ap = await P.page.evaluate(() => window.__cpuPlan);
  check('S17 おまかせ: cpuPlan に auto を渡し、選んだ打ち方と、打ち方ごとの点が返る', ao && ao.style === 'auto' && ao.prev === null
    && ap && ['four', 'tspin', 'ren', 'safe'].includes(ap.style) && typeof ap.eval.four === 'number' && typeof ap.eval.danger === 'number', [ao, ap]);
  check('S17b 2こ目からは、前に選んだ打ち方（prev）を渡す', await waitFor(async () => {
    const o = await P.page.evaluate(() => window.__cpuOpts);
    return !!o.prev && ['four', 'tspin', 'ren', 'safe'].includes(o.prev.style) && typeof o.prev.well === 'number';
  }, 8000), await P.page.evaluate(() => window.__cpuOpts));
  check('S18 あそんでいる間の CPU の名前は強さだけ', (await text(P, '#others [data-name="CPU"] .sb-mini__name')) === 'CPU（つよい）');
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  check('S19 おまかせの結果は「CPU（つよい・おまかせ）」', (await text(P, '#resultBody')).includes('CPU（つよい・おまかせ）が送ったじゃま'), await text(P, '#resultBody'));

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
  await P.page.click('label:has(input[name="soloCpuStyle"][value="any"])');
  await sleep(200);
  check('C25 375px の設定画面ではみ出さない（CPUの打ち方の5つも）', (await overflow(P)) <= 0
    && await P.page.$$eval('#soloCpuStyleSet .sb-seg__opt span', (els) => els.every((e) => e.scrollWidth <= e.clientWidth)));
  await L.shot?.(P, 'cpu-style-375');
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
