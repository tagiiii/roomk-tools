// すとんブロック E2E その14: ひとりであそぶの「40段タイム」（2026-12-04 フィードバック）
// 通信しないのでエミュレーターなしでも流せる。40段は消さずに、置く前に盤の段の数を差しかえて見る
const L = require('./lib.cjs');
const { check, sleep, text, visible, waitScreen, waitFor, key, fitsHeight, overflow, shot } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const P = await L.newClient('sprint');
  await L.open(P);
  await P.page.click('#btnGoSolo');
  await waitScreen(P, 'solo');
  check('T1 はじめは「いつもの」で、時間の欄が出る', await P.page.$eval('input[name="soloMode"][value="free"]', (e) => e.checked) && await visible(P, '#soloTimeSet') && !(await visible(P, '#soloSprintNote')));
  await P.page.click('label:has(input[name="soloTime"][value="120"])');
  await P.page.click('label:has(input[name="soloMode"][value="sprint"])');
  check('T2 「40段タイム」を選ぶと時間の欄をかくして説明を出す', !(await visible(P, '#soloTimeSet')) && await visible(P, '#soloSprintNote'));
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
  check('T3 のこりの段 40 から', (await text(P, '#playLinesLabel')) === 'のこりの段' && (await text(P, '#playLines')) === '40');
  check('T4 時間を選んでいても、はかる時計（0:00.0 から上がる）', await visible(P, '#playTimer') && await waitFor(async () => /^0:0[1-9]\.\d$/.test(await text(P, '#playTimer')), 3000), await text(P, '#playTimer'));
  // 1段消したことにする（のこりが減る）
  await P.page.evaluate(() => {
    const E = window.SutonEngine;
    const orig = E.hardDrop;
    E.hardDrop = (g) => { E.hardDrop = orig; const r = orig(g); g.lines = 1; return Object.assign(r, { lines: 1 }); };
  });
  await key(P, 'Space');
  check('T5 1段消すと のこり 39', await waitFor(async () => (await text(P, '#playLines')) === '39'));
  // とめている間は時計も止まる
  await P.page.click('#btnPause');
  await sleep(200);
  const t1 = await text(P, '#playTimer');
  await sleep(1200);
  check('T6 とめている間は時計が止まる', (await text(P, '#playTimer')) === t1, t1);
  await P.page.click('#btnResume');
  check('T7 つづけると時計が進む', await waitFor(async () => (await text(P, '#playTimer')) !== t1, 2000));
  // 40段に届いたら結果
  await P.page.evaluate(() => {
    const E = window.SutonEngine;
    const orig = E.hardDrop;
    E.hardDrop = (g) => { E.hardDrop = orig; const r = orig(g); g.lines = 40; return Object.assign(r, { lines: 1 }); };
  });
  await key(P, 'Space');
  await waitScreen(P, 'result');
  const body = await text(P, '#resultBody');
  check('T8 40段消したら、かかった時間を出して結果へ', /40段\s*0:0\d\.\d/.test(body) && body.includes('置いたブロック'), body);
  check('T9 結果は「もう一回」「トップへ戻る」', await visible(P, '#btnAgain') && await visible(P, '#btnResultTop'));
  await P.page.click('#btnAgain');
  await waitScreen(P, 'play');
  check('T10 もう一回も 40段タイム', (await text(P, '#playLines')) === '40' && (await text(P, '#playLinesLabel')) === 'のこりの段');
  await sleep(300);
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  const body2 = await text(P, '#resultBody');
  check('T11 とちゅうで「おわる」と、消した段と時間', body2.includes('消した段') && /時間 0:0\d\.\d/.test(body2), body2);
  // とめたまま「おわる」: とめていた時間は結果の時間に入れない（2026-12-25）
  await P.page.click('#btnAgain');
  await waitScreen(P, 'play');
  await waitFor(async () => /^0:0[1-9]\.\d$/.test(await text(P, '#playTimer')), 5000);
  await P.page.click('#btnPause');
  await sleep(300);
  const t2 = await text(P, '#playTimer');
  await sleep(3000);
  await shot(P, 'e2e14-paused');
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  const body3 = await text(P, '#resultBody');
  const sec = (s) => { const m = /(\d+):(\d\d\.\d)/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
  check('T17 とめたまま「おわる」と、時間はとめた所のまま', Math.abs(sec(body3) - sec(t2)) < 1, [t2, body3]);
  await shot(P, 'e2e14-paused-end');
  // いつものにもどすと、時間の欄と消した段
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await P.page.click('#btnGoSolo');
  await P.page.click('label:has(input[name="soloMode"][value="free"])');
  check('T12 「いつもの」にもどすと時間の欄が出る', await visible(P, '#soloTimeSet'));
  await P.page.click('label:has(input[name="soloTime"][value="0"])');
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
  check('T13 いつものは「消した段」0 で、時間なしなら時計を出さない', (await text(P, '#playLinesLabel')) === '消した段' && (await text(P, '#playLines')) === '0' && !(await visible(P, '#playTimer')));
  await P.page.click('#btnPlayEnd');
  await waitScreen(P, 'result');
  check('T14 いつもの結果に時間は出さない', !(await text(P, '#resultBody')).includes('時間'));
  // 375px
  await P.page.click('#btnResultTop');
  await waitScreen(P, 'top');
  await P.page.setViewportSize({ width: 375, height: 812 });
  await P.page.click('#btnGoSolo');
  await P.page.click('label:has(input[name="soloMode"][value="sprint"])');
  await sleep(200);
  check('T15 375px の設定画面ではみ出さない', (await overflow(P)) <= 0);
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
  await sleep(300);
  check('T16 375px のあそぶ画面が1画面に収まる（時計つき）', (await overflow(P)) <= 0 && await fitsHeight(P) && await visible(P, '#playTimer'));

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
