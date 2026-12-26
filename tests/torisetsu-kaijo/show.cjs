// 「みんなに見せる」（解除する人が、近くで見ているしかけ・手がかりの絵を出す）と、読む人の「聞くひとこと」の検査
// （1つの画面だけ。エミュレーターも Java も使わない。memdb.cjs。ほかの端末からの分は、データベースに直接置く）
// 使い方: PLAYWRIGHT=（playwright のフォルダ） node tests/torisetsu-kaijo/show.cjs [写真の出力先フォルダ]
const path = require('path');
const M = require('./memdb.cjs');
const { E, sleep } = M;

let pass = 0;
const failures = [];
function check(label, cond, detail) {
  if (cond) { pass += 1; return; }
  failures.push(label);
  console.log('  NG ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
}
// 表にコード・記号がならぶ爆弾（導火線は裏）
function pickSeed() {
  for (let seed = 1; seed < 5000; seed++) {
    const bomb = E.makeBomb(seed, 'normal', false);
    if (bomb.slots[0]?.type === 'cord' && bomb.slots[1]?.type === 'glyph' && bomb.slots.filter(Boolean).length === 5) return seed;
  }
  throw new Error('seed not found');
}

(async () => {
  const outDir = process.argv[2];
  const seed = pickSeed();
  const bomb = E.makeBomb(seed, 'normal', false);
  const empty = bomb.slots.findIndex((m) => !m);
  const server = await M.startServer();
  const { browser, page, bad, errors } = await M.openBrowser();
  await M.joinAsSora(page);
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
  const vis = (sel) => page.evaluate((s) => { const n = document.querySelector(s); return !!n && !n.closest('[hidden]') && n.getClientRects().length > 0; }, sel);
  const says = async () => Object.values((await M.readDb(page, 'say')) || {});
  const shot = async (name) => { if (outDir) await page.screenshot({ path: path.join(outDir, name + '.png'), fullPage: true }); };
  const startAt = () => Date.now() + 600000;   // 導火線に火がつかないよう、先の時刻にしておく

  // ── 解除する人（そら） ──
  await M.putGame(page, 1, seed, 'normal', E.newState('normal', false, startAt()));
  check('def: no ask buttons', !(await vis('#askRow')) && (await page.locator('#sayList .tk-saybtn').count()) === 9);
  check('def: nothing shown', !(await vis('#shown')));
  await page.evaluate(() => window.__tk.cube.showFace('front'));
  await sleep(700);
  await page.click('.tk-slot[data-slot="0"]');
  await page.waitForSelector('#zoomBody .tk-mod--big');
  check('def: show button', await vis('#btnZoomShow'));
  await page.click('#btnZoomShow');
  await page.waitForFunction(() => !document.querySelector('#shown').hidden);
  let list = await says();
  check('def: say written', list.length === 1 && list[0].z === 's0' && list[0].f === 'そら' && list[0].g === 1, list);
  // スマホ幅でも、上のボタンの文字が折れない
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 812 });
    await sleep(200);
    const head = await page.evaluate(() => ({ h: ['#btnZoomBack', '#btnZoomShow'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    check('def: zoom buttons on one line ' + width, head.h.every((h) => h <= 48) && head.over <= 0, head);
    if (width === 375) await shot('show-6-zoom-mobile');
  }
  await page.setViewportSize({ width: 1280, height: 1000 });
  check('def: own note without picture', (await text('#shownTitle')).includes('表の左のしかけ') && (await text('#shownTitle')).includes('見せているよ') && (await page.locator('#shownBody > *').count()) === 0 && !(await vis('#btnShownClose')));
  await shot('show-1-def');
  await page.click('#btnZoomShow');
  await sleep(300);
  check('def: 5s gap', (await says()).length === 1 && (await text('#roomk-toast')).includes('5秒'));
  // 底のふたは、開けてから見せる
  await page.click('#btnZoomBack');
  await page.evaluate(() => window.__tk.cube.showFace('bottom'));
  await sleep(700);
  await page.click('.tk-cluebtn[data-clue="bottom"]');
  await page.waitForSelector('#zoomBody .tk-clue--big');
  check('def: closed lid cannot be shown', !(await vis('#btnZoomShow')));
  await page.click('#zoomBody .btn-primary');
  await page.waitForFunction(() => !document.querySelector('#btnZoomShow').hidden);
  await page.evaluate(() => { window.__tk.state.sayAt = 0; });
  await page.click('#btnZoomShow');
  await page.waitForFunction(() => document.querySelector('#shownTitle').textContent.includes('底の面'));
  list = await says();
  check('def: clue written', list.length === 2 && list.some((v) => v.z === 'bottom'), list);

  // ── 説明書を読む人（そら。解除する人は みどり） ──
  const G = E.newState('normal', false, startAt());
  const game = { id: 2, seed, level: 'normal', slow: false, split: true, seats: ['そら', 'みどり', 'あお'], uids: ['shot-sora', 'shot-midori', 'shot-ao'], def: 1, ...E.toRoom(G) };
  await page.evaluate(([room, g]) => { const cur = window.__shotdb.read(room); window.__shotdb.write(room, { ...cur, status: 'play', lastGameId: 2, turn: 2, game: g, say: null }); }, [M.ROOM, game]);
  await page.waitForSelector('#viewRead:not([hidden]) .tk-tab');
  check('read: nothing shown at start', !(await vis('#shown')));
  const put = (id, v) => M.writeDb(page, 'say/' + id, { g: 2, at: Date.now(), ...v });

  // 聞くひとこと
  check('read: ask buttons', (await vis('#askRow')) && JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#askList .tk-saybtn')].map((b) => b.textContent))) === JSON.stringify(['シールは何色？', '番号の最後の数字は？', 'ねじは何本？', 'ふたの中の印は？']));
  await page.evaluate(() => { window.__tk.state.sayAt = 0; });
  await page.locator('#askList .tk-saybtn', { hasText: 'ねじは何本？' }).click();
  await page.waitForFunction(() => document.querySelector('#says').textContent.includes('ねじは何本？'));
  list = await says();
  check('read: ask written as number', list.length === 1 && list[0].k === 11 && list[0].f === 'そら', list);

  // 説明書の1行: 記号スイッチの行は、記号の絵も出る。ほかの行は文だけ
  const glyphLine = E.manual('glyph').lines.findIndex((l) => l.g === 3);
  await put('l1', { f: 'あお', c: 'glyph', l: glyphLine });
  await page.waitForFunction(() => document.querySelector('#says').textContent.includes('記号スイッチ'));
  check('line: glyph picture', (await page.locator('#says .tk-line__pic svg').count()) === 1);
  await put('l2', { f: 'あお', c: 'cord', l: 2, at: Date.now() + 1 });
  await page.waitForFunction(() => document.querySelector('#says').textContent.includes('説明書「コード」'));
  check('line: text only for others', (await page.locator('#says .tk-line__pic svg').count()) === 1);
  await shot('show-5-lines');

  // 見せられないもの: 解除する人ではない人・知らない場所・しかけのない場所・時間がすぎたもの・前の回
  await put('a1', { f: 'あお', z: 's0' });
  await put('a2', { f: 'みどり', z: 'front' });
  await put('a3', { f: 'みどり', z: 's' + empty });
  await put('a4', { f: 'みどり', z: 's0', at: Date.now() - 21000 });
  await put('a5', { f: 'みどり', z: 's0', g: 1 });
  await sleep(600);
  check('read: invalid ones ignored', !(await vis('#shown')));

  // しかけの絵
  await put('b1', { f: 'みどり', z: 's0' });
  await page.waitForFunction(() => !document.querySelector('#shown').hidden);
  check('read: module picture', (await text('#shownTitle')) === 'みどりが見せている: 表の左のしかけ' && (await page.locator('#shownBody > .tk-mod.tk-mod--cord:not(.tk-mod--big)').count()) === 1, await text('#shownTitle'));
  check('read: picture has no controls', (await page.locator('#shownBody button, #shownBody [data-a]').count()) === 0);
  check('read: no bomb on the page', (await page.locator('.tk-slot, #cube > *').count()) === 0);
  await shot('show-2-read-module');
  // 進み具合が変わると、絵も変わる（記号スイッチを1つ上にする）
  await put('b2', { f: 'みどり', z: 's1', at: Date.now() + 1 });
  await page.waitForFunction(() => document.querySelector('#shownTitle').textContent.includes('まん中'));
  check('read: glyph picture', (await page.locator('#shownBody .tk-switch').count()) === 4 && (await page.locator('#shownBody .tk-switch.is-up').count()) === 0);
  const G2 = E.act(bomb, E.fromRoom(await M.readDb(page, 'game')), { s: 1, k: 'tog', v: 2 }, Date.now()).G;
  await M.writeDb(page, 'game', { ...game, ...E.toRoom(G2) });
  await page.waitForFunction(() => document.querySelectorAll('#shownBody .tk-switch.is-up').length === 1);
  check('read: picture follows the state', true);
  // 「とじる」は、その絵だけ。次の絵は出る
  await page.click('#btnShownClose');
  await sleep(400);
  check('read: closed', !(await vis('#shown')));
  await put('b3', { f: 'みどり', z: 'bottom', at: Date.now() + 2 });
  await page.waitForFunction(() => !document.querySelector('#shown').hidden);
  check('read: clue picture with open lid', (await text('#shownTitle')).includes('底の面の手がかり') && (await text('#shownBody')).includes('ふたの中の印は「' + E.MARK_NAME[bomb.clues.mark] + '」') && (await page.locator('#shownBody button').count()) === 0);
  await shot('show-3-read-clue');
  await put('b4', { f: 'みどり', z: 'left', at: Date.now() + 3 });
  await page.waitForFunction(() => document.querySelector('#shownTitle').textContent.includes('左の側面'));
  check('read: seal picture', (await text('#shownBody')).includes(E.COLOR[bomb.clues.seal] + 'いシール'));

  // 導火線の絵: のこりの棒が、見せた絵でも動く
  await M.writeDb(page, 'game', { ...game, ...E.toRoom(E.newState('normal', false, Date.now() - 32000)) });
  await put('b4f', { f: 'みどり', z: 's' + bomb.fuse.slot, at: Date.now() + 3 });
  await page.waitForSelector('#shownBody [data-fuse-fill]');
  const fill = () => page.evaluate(() => parseFloat(document.querySelector('#shownBody [data-fuse-fill]').style.width));
  const w1 = await fill();
  await sleep(1500);
  const w2 = await fill();
  check('read: fuse rope moves', w1 - w2 > 4 && w1 - w2 < 20, { w1, w2 });
  await M.writeDb(page, 'game', { ...game, ...E.toRoom(G2) });

  // スマホ幅
  await put('b5', { f: 'みどり', z: 's0', at: Date.now() + 4 });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForFunction(() => document.querySelector('#shownTitle').textContent.includes('表の左'));
  await sleep(200);
  check('mobile no overflow', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  check('mobile buttons 48px', await page.evaluate(() => [...document.querySelectorAll('#askList .tk-saybtn')].every((b) => b.getBoundingClientRect().height >= 48)));
  await shot('show-4-read-mobile');
  await page.setViewportSize({ width: 1280, height: 1000 });

  // 20秒で消える・終わったら消える
  await M.writeDb(page, 'say', { c1: { f: 'みどり', g: 2, z: 's0', at: Date.now() - 19000 } });
  await page.waitForFunction(() => !document.querySelector('#shown').hidden);
  await page.waitForFunction(() => document.querySelector('#shown').hidden, null, { timeout: 4000 });
  check('read: gone after 20s', true);
  await put('c2', { f: 'みどり', z: 's0' });
  await page.waitForFunction(() => !document.querySelector('#shown').hidden);
  const G3 = E.fromRoom(await M.readDb(page, 'game'));
  G3.out = 'boom'; G3.why = 'x'; G3.endAt = Date.now();
  await M.writeDb(page, 'game', { ...game, ...E.toRoom(G3) });
  await page.waitForFunction(() => document.querySelector('#shown').hidden);
  check('read: gone at the end', true);

  // 結果の画面で退出して、入りなおす（結果の中身がまた出る）
  const before = await text('#resultBox');
  await page.click('#btnLeave');
  await page.waitForFunction(() => document.querySelector('.tk-screen.active').id === 'screen-top');
  await page.click('#btnGoJoin');
  await page.fill('#guestName', 'そら');
  await page.fill('#joinCode', M.CODE);
  await page.click('#btnJoinRoom');
  await page.waitForFunction(() => document.querySelector('.tk-screen.active').id === 'screen-game');
  await sleep(300);
  check('result kept after leave and rejoin', before.includes('ドカーン') && (await text('#resultBox')) === before, await text('#resultBox'));

  // ── やじるし: まちがえた直後に、はじめから正しく押しなおす（はじめの1回が捨てられない） ──
  const findArrow = (level, sol) => {
    for (let s = 1; s < 5000; s++) {
      const slot = E.makeBomb(s, level, false).slots.findIndex((m) => m && m.type === 'arrow' && m.sol === sol);
      if (slot >= 0) return { seed: s, slot };
    }
    throw new Error('arrow not found');
  };
  const openArrow = async (id, level, found, G) => {
    await M.putGame(page, id, found.seed, level, G);
    await page.evaluate((s) => document.querySelector(`.tk-slot[data-slot="${s}"]`).click(), found.slot);
    await page.waitForSelector('#zoomBody .tk-mod--big');
  };
  const dirs = async (seq) => { for (const d of seq) { await page.evaluate((x) => document.querySelector(`#zoomBody [data-a="dir:${x}"]`)?.click(), d); await sleep(60); } };
  const waitX = (n) => page.waitForFunction((x) => window.__tk.state.seen?.x === x, n);
  const e1 = findArrow('easy', 'URDR');
  await openArrow(3, 'easy', e1, E.newState('easy', false, startAt()));
  await dirs('UU');
  await waitX(1);
  await dirs('U');   // 指の二度打ちは受けない
  check('arrow: double tap ignored', !(await M.readDb(page, 'game/m/s' + e1.slot))?.p && (await M.readDb(page, 'game/x')) === 1);
  await sleep(300);
  await dirs('URDR');
  check('arrow: retry right after a strike', (await M.readDb(page, 'game/x')) === 1 && (await M.readDb(page, 'game/ok/s' + e1.slot)) === true, await M.readDb(page, 'game'));
  // 導火線がまにあわなかったまちがいの直後は、続きの操作がそのまま入る
  const e2 = findArrow('normal', 'LLUD');
  await openArrow(4, 'normal', e2, E.newState('normal', false, Date.now() - 48500));
  await dirs('L');
  await waitX(1);
  await dirs('LUD');
  check('arrow: goes on after a fuse miss', (await M.readDb(page, 'game/x')) === 1 && (await M.readDb(page, 'game/ok/s' + e2.slot)) === true, await M.readDb(page, 'game'));

  check('no console errors', errors.length === 0, errors.slice(0, 5));
  check('no production access', bad.length === 0, bad.slice(0, 5));
  console.log(`pass ${pass} / fail ${failures.length}`);
  await browser.close();
  server.close();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
