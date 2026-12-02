// ヒット&ブロー E2E その4: 色をならべる操作（場所を選んで置く・ドラッグで入れかえる）・同じ色あり・動き。
// 前半は1台の画面（通信しない）。後半（ルームの「同じ色」）はエミュレーターが要る。HB_NO_EMU=1 で前半だけ流せる
const L = require('./lib.cjs');
const { E, check, sleep, waitFor } = L;

const localS = (c) => c.page.evaluate(() => JSON.parse(sessionStorage.getItem('hitblow_local') || 'null')?.S || null);
const nameToId = Object.fromEntries(E.COLORS.map((c) => [c.name, c.id]));
// ならべている色（空いた場所は null）
const slots = (c, box = 'guess') => c.page.$$eval(`#${box}Slots .hbw-peg`, (xs) => xs.map((x) => (x.classList.contains('hbw-peg--empty') ? null : x.getAttribute('aria-label').split(' ')[1].replace(/（.*$/, ''))))
  .then((xs) => xs.map((x) => (x ? nameToId[x] : null)));
const nextSlot = (c, box = 'guess') => c.page.$$eval(`#${box}Slots .hbw-peg`, (xs) => xs.findIndex((x) => x.classList.contains('is-next')));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const center = (c, sel) => c.page.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const slotSel = (i, box = 'guess') => `#${box}Slots .hbw-peg:nth-child(${i + 1})`;
const palSel = (id, box = 'guess') => `#${box}Palette .hbw-peg:nth-child(${E.COLORS.findIndex((x) => x.id === id) + 1})`;

async function mouseDrag(c, from, to) {
  await c.page.mouse.move(from.x, from.y);
  await c.page.mouse.down();
  await c.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await c.page.mouse.move(to.x, to.y, { steps: 4 });
  await c.page.mouse.up();
  // はなしたあと、色がすべる動き（約0.25秒）がおわるのを待つ（動いている間は位置がずれて見える）
  await sleep(320);
}

// 1台の画面の答えを決まったものにして、読み込み直す
async function fixSecret(c, secrets) {
  await c.page.evaluate((s) => {
    const raw = JSON.parse(sessionStorage.getItem('hitblow_local'));
    raw.S.secrets = s;
    sessionStorage.setItem('hitblow_local', JSON.stringify(raw));
  }, secrets);
  await c.page.reload();
  await L.waitScreen(c, 'game');
}

async function startLocalParty(c, { level, dup }) {
  await c.page.click('#btnGoLocal');
  await L.waitScreen(c, 'local');
  await c.page.click('#localModeSeg .hbw-seg__btn:nth-child(2)');
  await c.page.click(`#localLevelSeg .hbw-seg__btn:nth-child(${['easy', 'normal', 'hard'].indexOf(level) + 1})`);
  await c.page.click(`#localDupSeg .hbw-seg__btn:nth-child(${dup ? 2 : 1})`);
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const M = await L.newClient('local');
  await L.open(M);

  // ── 場所を選んで置く ──
  await M.page.click('#btnGoLocal');
  await L.waitScreen(M, 'local');
  check('N0 「同じ色」ははじめ「なし」', (await M.page.getAttribute('#localDupSeg .hbw-seg__btn:nth-child(1)', 'aria-pressed')) === 'true' && (await L.text(M, '#localLevelNote')).includes('同じ色を使わずに'));
  await M.page.click('#btnLocalBack');
  await startLocalParty(M, { level: 'normal', dup: false });
  await M.page.click('#btnLocalStart');
  await L.waitScreen(M, 'game');
  await fixSecret(M, [['purple', 'orange', 'red', 'blue']]);
  check('N1 はじめは左の場所に入る', (await nextSlot(M)) === 0 && eq(await slots(M), [null, null, null, null]));
  await M.page.click(slotSel(2));
  check('N2 空いた場所を押すと、そこが次に入る場所', (await nextSlot(M)) === 2 && eq(await slots(M), [null, null, null, null]));
  await M.page.click(palSel('red'));
  check('N3 色は選んだ場所に入り、次は左の空いた場所', eq(await slots(M), [null, null, 'red', null]) && (await nextSlot(M)) === 0, await slots(M));
  await M.page.click(palSel('blue'));
  check('N4 続けて押すと左の空いた場所から', eq(await slots(M), ['blue', null, 'red', null]) && (await nextSlot(M)) === 1);
  await M.page.click(slotSel(0));
  check('N5 ならべた色を押すとけせて、そこが次に入る場所', eq(await slots(M), [null, null, 'red', null]) && (await nextSlot(M)) === 0);
  await M.page.click(slotSel(3));
  await M.page.click(palSel('green'));
  check('N6 右はしから置ける', eq(await slots(M), [null, null, 'red', 'green']));
  check('N7 使った色は押せない（同じ色なし）', (await M.page.isDisabled(palSel('red'))) && !(await M.page.isDisabled(palSel('yellow'))));
  check('N8 そろうまで「これで聞く」は押せない', await M.page.isDisabled('#btnGuessOk'));

  // ── ドラッグで入れかえる（マウス） ──
  await mouseDrag(M, await center(M, slotSel(2)), await center(M, slotSel(3)));
  check('G1 ならべた色どうしは入れかわる', eq(await slots(M), [null, null, 'green', 'red']), await slots(M));
  await mouseDrag(M, await center(M, slotSel(3)), await center(M, slotSel(0)));
  check('G2 空いた場所には移る', eq(await slots(M), ['red', null, 'green', null]), await slots(M));
  check('G3 はなしたあと、ゴーストと印は残らない', (await M.page.$$('.hbw-ghost, .hbw-peg.is-dragging, .hbw-peg.is-over')).length === 0
    && !(await M.page.evaluate(() => document.body.classList.contains('is-dragging-peg'))));
  // 場所の外ではなすと元のまま
  const c0 = await center(M, slotSel(0));
  await mouseDrag(M, c0, { x: c0.x, y: c0.y + 260 });
  check('G4 場所の外ではなすと元のまま', eq(await slots(M), ['red', null, 'green', null]));
  // 同じ場所にもどしても、けさない
  await M.page.mouse.move(c0.x, c0.y);
  await M.page.mouse.down();
  await M.page.mouse.move(c0.x + 30, c0.y, { steps: 3 });
  await M.page.mouse.move(c0.x, c0.y, { steps: 3 });
  await M.page.mouse.up();
  await sleep(50);
  check('G5 同じ場所ではなしても、けさない', eq(await slots(M), ['red', null, 'green', null]));
  // ドラッグ中は、動かしている色がうすくなり、重ねた場所に印が出る
  const c2 = await center(M, slotSel(2));
  await M.page.mouse.move(c0.x, c0.y);
  await M.page.mouse.down();
  await M.page.mouse.move(c2.x, c2.y, { steps: 5 });
  const mid = await M.page.evaluate(() => ({
    ghost: document.querySelectorAll('.hbw-ghost').length,
    dragging: Array.from(document.querySelectorAll('#guessSlots .hbw-peg')).findIndex((n) => n.classList.contains('is-dragging')),
    over: Array.from(document.querySelectorAll('#guessSlots .hbw-peg')).findIndex((n) => n.classList.contains('is-over')),
  }));
  check('G6 ドラッグ中の見た目（ゴースト・元の場所・重ねた場所）', mid.ghost === 1 && mid.dragging === 0 && mid.over === 2, mid);
  await M.page.mouse.up();
  check('G7 入れかわる', eq(await slots(M), ['green', null, 'red', null]), await slots(M));
  // はなした直後の click は通さないが、そのあとのふつうのクリックは通る
  await sleep(450);
  await M.page.click(slotSel(0));
  check('G8 少しあとのクリックはふつうにけせる', eq(await slots(M), [null, null, 'red', null]));
  // 下の色をドラッグして、場所に置く
  await mouseDrag(M, await center(M, palSel('yellow')), await center(M, slotSel(3)));
  check('G9 下の色をドラッグして場所に置ける', eq(await slots(M), [null, null, 'red', 'yellow']), await slots(M));
  await mouseDrag(M, await center(M, palSel('blue')), await center(M, slotSel(2)));
  check('G10 色のある場所に置くと、置きかわる', eq(await slots(M), [null, null, 'blue', 'yellow']), await slots(M));
  await sleep(450);
  await M.page.click('#btnGuessClear');
  check('G11 「ぜんぶけす」で空にもどる', eq(await slots(M), [null, null, null, null]) && (await nextSlot(M)) === 0);

  // ── 予想を出したときの動き ──
  await L.pickColors(M, 'guess', ['red', 'purple', 'green', 'yellow']);
  await M.page.click('#btnGuessOk');
  await waitFor(async () => (await L.tries(M)).length === 1);
  const row = () => M.page.evaluate(() => {
    const r = document.querySelector('#boards .hbw-try');
    const name = (n) => (n ? getComputedStyle(n).animationName : null);
    return {
      isNew: r.classList.contains('is-new'),
      t0: r.style.getPropertyValue('--t0'),
      row: name(r), peg: name(r.querySelector('.hbw-peg')), dot: name(r.querySelector('.hbw-dot')), text: name(r.querySelector('.hbw-try__text')),
      none: getComputedStyle(r.querySelector('.hbw-dot.is-none') || r).transform,
    };
  });
  let rw = await row();
  check('M1 増えた行は、色・ヒントの点・文字が順に出る', rw.isNew && rw.row.includes('hbw-slide') && rw.peg === 'hbw-appear' && rw.dot === 'hbw-appear' && rw.text === 'hbw-fade', rw);
  check('M2 ヒントは ヒット0・ブロー2', eq(await L.tries(M), ['ヒット0・ブロー2']), await L.tries(M));
  // 動いている間に描きなおしても、途中から続く（はじめからやり直さない）
  await sleep(300);
  await M.page.click(slotSel(1));
  rw = await row();
  check('M3 描きなおしても動きは途中から続く', rw.isNew && Number(rw.t0.replace('ms', '')) <= -250, rw);
  await sleep(2300);
  await M.page.click(slotSel(2));
  rw = await row();
  check('M4 おわったあとの描きなおしでは動かない', !rw.isNew && rw.peg === 'none', rw);
  check('M5 入っていない色の点は小さいまま', rw.none !== 'none', rw);
  // 読み込み直したときは動かさない
  await M.page.reload();
  await L.waitScreen(M, 'game');
  check('M6 読み込み直したときは動かさない', !(await row()).isNew);
  // 動きをへらす設定では動かさない
  await M.page.emulateMedia({ reducedMotion: 'reduce' });
  await L.pickColors(M, 'guess', ['green', 'yellow', 'purple', 'red']);
  await M.page.click('#btnGuessOk');
  await waitFor(async () => (await L.tries(M)).length === 2);
  const reduced = await M.page.evaluate(() => {
    const r = document.querySelectorAll('#boards .hbw-try')[1];
    return [r, r.querySelector('.hbw-peg'), r.querySelector('.hbw-dot'), r.querySelector('.hbw-try__text')].map((n) => getComputedStyle(n).animationName);
  });
  check('M7 動きをへらす設定では動かさない', reduced.every((x) => x === 'none'), reduced);
  // この設定でも、ドラッグの入れかえはできる
  await L.pickColors(M, 'guess', ['red', 'blue']);
  await mouseDrag(M, await center(M, slotSel(0)), await center(M, slotSel(1)));
  check('M8 動きをへらす設定でも入れかえられる', eq(await slots(M), ['blue', 'red', null, null]), await slots(M));
  await M.page.emulateMedia({ reducedMotion: 'no-preference' });
  await sleep(450);
  await M.page.click('#btnGuessClear');

  // ── 当てたときの動き ──
  await L.guess(M, ['purple', 'orange', 'red', 'blue']);
  await waitFor(async () => (await L.status(M)).includes('当てた'));
  const endFx = await M.page.evaluate(() => ({
    answers: document.querySelector('#resultAnswers').classList.contains('is-new'),
    peg: getComputedStyle(document.querySelector('#resultAnswers .hbw-peg')).animationName,
    seat: !!document.querySelector('#seats .hbw-seat.is-new'),
    solved: getComputedStyle(document.querySelector('#boards .hbw-try.is-solved')).animationName,
  }));
  check('M9 当てたとき: 答え・当てた人の印・当たりの行が動く', endFx.answers && endFx.peg === 'hbw-appear' && endFx.seat && endFx.solved.includes('hbw-cheer'), endFx);
  await M.page.reload();
  await L.waitScreen(M, 'game');
  check('M10 結果を読み込み直したときは動かさない', !(await M.page.evaluate(() => document.querySelector('#resultAnswers').classList.contains('is-new') || !!document.querySelector('#seats .hbw-seat.is-new'))));
  await L.shot(M, 'e4-result');

  // ── 同じ色あり（1台の画面） ──
  await M.page.click('#btnRelobby');
  await L.waitScreen(M, 'local');
  await M.page.click('#localDupSeg .hbw-seg__btn:nth-child(2)');
  check('D1 「あり」にすると説明が出る', (await L.text(M, '#localDupNote')).includes('同じ色が入ることがある') && !(await L.text(M, '#localLevelNote')).includes('同じ色を使わずに'));
  await M.page.click('#btnLocalStart');
  await L.waitScreen(M, 'game');
  let S = await localS(M);
  check('D2 ゲームが「同じ色あり」になる', S.dup === true && (await L.text(M, '#gameSub')).includes('同じ色あり'), S);
  await fixSecret(M, [['red', 'red', 'blue', 'green']]);
  S = await localS(M);
  check('D3 読み込み直しても、同じ色の答えのまま', S.dup === true && eq(S.secrets[0], ['red', 'red', 'blue', 'green']));
  await L.pickColors(M, 'guess', ['red', 'blue', 'red']);
  check('D4 同じ色を続けてならべられる（使った色も押せる）', eq(await slots(M), ['red', 'blue', 'red', null]) && !(await M.page.isDisabled(palSel('red'))));
  await mouseDrag(M, await center(M, palSel('red')), await center(M, slotSel(3)));
  check('D5 同じ色をドラッグで置いても、ほかの場所の同じ色は残る', eq(await slots(M), ['red', 'blue', 'red', 'red']), await slots(M));
  await sleep(450);
  await M.page.click('#btnGuessOk');
  await waitFor(async () => (await L.tries(M)).length === 1);
  // 答え 赤赤青緑・予想 赤青赤赤: ヒット1（1つめの赤）。赤は答えに2つなので、もう1つだけブロー。青もブロー
  check('D6 同じ色のヒントは、答えに入っている数まで', eq(await L.tries(M), ['ヒット1・ブロー2']), await L.tries(M));
  await L.guess(M, ['red', 'red', 'blue', 'green']);
  await waitFor(async () => (await L.status(M)).includes('当てた'));
  check('D7 同じ色の答えを当てられる', (await L.tries(M))[1] === 'ぜんぶヒット');
  await M.page.click('#btnAgain');
  await waitFor(async () => (await localS(M)).phase === 'play');
  check('D8 「もう一回」でも同じ色ありのまま', (await localS(M)).dup === true && (await L.text(M, '#gameSub')).includes('同じ色あり'));
  await M.page.click('#btnReset');
  check('D9 「最初からやりなおす」でも同じ色ありのまま', (await localS(M)).dup === true);
  // くじの答えに同じ色が入ることがある（何回か作って確かめる）
  let sawDup = false;
  for (let k = 0; k < 40 && !sawDup; k++) {
    await M.page.click('#btnReset');
    const s = (await localS(M)).secrets[0];
    sawDup = new Set(s).size < s.length;
  }
  check('D10 くじの答えに同じ色が入ることがある', sawDup);
  // 「あそびかたを変える」で準備の画面にもどると、「あり」のまま
  await L.guess(M, (await localS(M)).secrets[0]);
  await waitFor(async () => (await L.status(M)).includes('当てた'));
  await M.page.click('#btnRelobby');
  await L.waitScreen(M, 'local');
  check('D11 「あそびかたを変える」で、「あり」が引き継がれる', (await M.page.getAttribute('#localDupSeg .hbw-seg__btn:nth-child(2)', 'aria-pressed')) === 'true');
  await M.page.click('#btnLocalBack');

  // ── せまい画面 ──
  await M.page.setViewportSize({ width: 375, height: 760 });
  await startLocalParty(M, { level: 'hard', dup: true });
  check('W1 375px: 準備の画面は横にはみ出さない', (await L.overflow(M)) <= 0, await L.overflow(M));
  await M.page.click('#btnLocalStart');
  await L.waitScreen(M, 'game');
  await M.page.click(slotSel(3));
  await M.page.click(palSel('brown'));
  check('W2 375px: 右はしから置けて、はみ出さない', eq(await slots(M), [null, null, null, 'brown']) && (await L.overflow(M)) <= 0, await L.overflow(M));
  await L.shot(M, 'e4-375-input');
  await M.page.click('#btnQuit');
  await M.context.close();

  // ── 指でドラッグ ──
  const tctx = await L.newContext('touch', { viewport: { width: 390, height: 800 }, touch: true });
  const T = await L.newPage(tctx, 'touch');
  await L.open(T);
  await startLocalParty(T, { level: 'normal', dup: false });
  await T.page.click('#btnLocalStart');
  await L.waitScreen(T, 'game');
  await T.page.tap(palSel('red'));
  await T.page.tap(palSel('blue'));
  check('T1 指で押してならべられる', eq(await slots(T), ['red', 'blue', null, null]), await slots(T));
  check('T2 ならべた色は、指でドラッグしても画面がスクロールしない設定', (await T.page.$eval(slotSel(0), (n) => getComputedStyle(n).touchAction)) === 'none'
    && (await T.page.$eval(slotSel(2), (n) => getComputedStyle(n).touchAction)) !== 'none');
  const cdp = await tctx.newCDPSession(T.page);
  const touchDrag = async (from, to) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
    for (let k = 1; k <= 6; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * k / 6, y: from.y + (to.y - from.y) * k / 6 }] });
      await sleep(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(350);
  };
  await touchDrag(await center(T, slotSel(0)), await center(T, slotSel(1)));
  check('T3 指のドラッグで入れかわる', eq(await slots(T), ['blue', 'red', null, null]), await slots(T));
  await touchDrag(await center(T, slotSel(1)), await center(T, slotSel(3)));
  check('T4 指のドラッグで空いた場所に移る', eq(await slots(T), ['blue', null, null, 'red']), await slots(T));
  await sleep(450);
  await T.page.tap(slotSel(0));
  check('T5 指で押すとけせる', eq(await slots(T), [null, null, null, 'red']), await slots(T));
  await touchDrag(await center(T, palSel('green')), await center(T, slotSel(1)));
  check('T6 下の色は、指ではドラッグしない', (await T.page.$$('.hbw-ghost')).length === 0 && (await slots(T))[1] === null, await slots(T));
  await tctx.close();

  if (process.env.HB_NO_EMU === '1') {
    console.log('（HB_NO_EMU=1: ルームの検査はとばした）');
    await L.finishAll(server);
    return;
  }

  // ── ルームの「同じ色」 ──
  const H = await L.newClient('host');
  const A = await L.newClient('guest');
  const W = await L.newClient('watch');
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あおい', code);
  check('R1 はじめは「なし」', (await H.page.getAttribute('#lobbyDupSeg .hbw-seg__btn:nth-child(1)', 'aria-pressed')) === 'true' && (await L.roomOf(code)).dup !== true);
  await H.page.click('#lobbyDupSeg .hbw-seg__btn:nth-child(2)');
  await L.roomWhen(code, (r) => r.dup === true);
  check('R2 ホストが「あり」にするとルームに入る', (await L.roomOf(code)).dup === true);
  await L.waitText(A, '#lobbyModeView', '同じ色あり');
  check('R3 参加者の待合室にも出る', (await L.text(A, '#lobbyModeView')).includes('同じ色あり') && (await L.text(A, '#lobbyModeNote')).includes('同じ色が入ることがある'));
  check('R4 参加者は切りかえられない', !(await L.visible(A, '#lobbyDupSeg')));
  await H.page.click('#btnStartGame');
  await L.waitScreen(H, 'game');
  await L.waitScreen(A, 'game');
  let g = await L.gameOf(code);
  check('R5 ゲームが同じ色ありで始まる', g.S.dup === true && g.S.phase === 'setup' && (await L.text(A, '#gameSub')).includes('同じ色あり'));
  // 2人が、同じ色の入った答えを決める（場所を選んで置く・ドラッグもまぜる）
  await A.page.click(slotSel(2, 'setup'));
  await A.page.click(palSel('red', 'setup'));
  await A.page.click(palSel('red', 'setup'));
  await A.page.click(palSel('blue', 'setup'));
  check('R6 答えにも同じ色をならべられる', eq(await slots(A, 'setup'), ['red', 'blue', 'red']), await slots(A, 'setup'));
  await mouseDrag(A, await center(A, slotSel(1, 'setup')), await center(A, slotSel(2, 'setup')));
  check('R7 答えもドラッグで入れかえられる', eq(await slots(A, 'setup'), ['red', 'red', 'blue']), await slots(A, 'setup'));
  await sleep(450);
  await A.page.click('#btnSetupOk');
  await L.setSecret(H, ['green', 'green', 'green']);
  g = { S: null };
  await waitFor(async () => { g = await L.gameOf(code); return g.S && g.S.phase === 'play'; });
  check('R8 同じ色の答えが保存される', eq(g.S.secrets[1], ['red', 'red', 'blue']) && eq(g.S.secrets[0], ['green', 'green', 'green']), g.S.secrets);
  // みんなにみせる画面
  await L.open(W, '?watch=' + code);
  await L.waitScreen(W, 'game');
  check('R9 みんなにみせる画面にも「同じ色あり」', (await L.text(W, '#gameSub')).includes('同じ色あり'));
  // 番の人が、同じ色の予想を出す
  const first = g.S.turn;
  const P = first === 0 ? H : A;
  const Q = first === 0 ? A : H;
  await waitFor(() => L.visible(P, '#guessBox'));
  // P は相手の答えを当てる。ホスト（席0）は あおい の答え 赤赤青、あおい（席1）はホストの答え 緑緑緑
  await L.guess(P, first === 0 ? ['blue', 'red', 'red'] : ['green', 'red', 'green']);
  await waitFor(async () => (await L.gameOf(code)).S.log.length === 1);
  g = await L.gameOf(code);
  check('R10 同じ色の予想のヒント', first === 0 ? (g.S.log[0].hit === 1 && g.S.log[0].blow === 2) : (g.S.log[0].hit === 2 && g.S.log[0].blow === 0), g.S.log[0]);
  await waitFor(async () => (await L.tries(Q)).length === 1);
  const fx = await Q.page.evaluate(() => document.querySelector('#boards .hbw-try').classList.contains('is-new'));
  const fxW = await W.page.evaluate(() => document.querySelector('#boards .hbw-try')?.classList.contains('is-new'));
  check('R11 ほかの人の画面・みんなにみせる画面でも、増えた行が動く', fx && fxW === true, { fx, fxW });
  // 送った人の画面は、送ったあとの描きなおしでも動きが続く
  check('R12 送った人の画面でも動きが切れない', await P.page.evaluate(() => document.querySelector('#boards .hbw-try').classList.contains('is-new')));
  check('R13 番が変わると、組み立て中の予想と選んだ場所は空にもどる', eq(await slots(Q), [null, null, null]) && (await nextSlot(Q)) === 0);
  // ドラッグの途中でルームが変わっても、こわれない（Q がドラッグ中に、番をとばせないので P 側の画面で確かめる代わりに、Q が置いてからドラッグ中に描きなおしを起こす）
  await L.pickColors(Q, 'guess', ['red', 'blue']);
  const q0 = await center(Q, slotSel(0));
  const q1 = await center(Q, slotSel(1));
  await Q.page.mouse.move(q0.x, q0.y);
  await Q.page.mouse.down();
  await Q.page.mouse.move(q1.x, q1.y, { steps: 5 });
  // ルームに関係のない値を書いて、全員の画面を描きなおさせる
  await L.rest('PUT', L.ROOMS + '/' + code + '/e2eTick', Date.now());
  await sleep(300);
  const midRoom = await Q.page.evaluate(() => ({
    ghost: document.querySelectorAll('.hbw-ghost').length,
    dragging: Array.from(document.querySelectorAll('#guessSlots .hbw-peg')).findIndex((n) => n.classList.contains('is-dragging')),
  }));
  check('R14 ドラッグ中に画面が描きなおされても、ドラッグは続く', midRoom.ghost === 1 && midRoom.dragging === 0, midRoom);
  await Q.page.mouse.up();
  check('R15 そのままはなすと入れかわる', eq(await slots(Q), ['blue', 'red', null]), await slots(Q));
  await sleep(450);
  // 待合室にもどっても「あり」のまま
  await H.page.click('#btnReset');
  await L.waitScreen(H, 'waiting');
  check('R16 待合室にもどっても「あり」のまま', (await L.roomOf(code)).dup === true && (await H.page.getAttribute('#lobbyDupSeg .hbw-seg__btn:nth-child(2)', 'aria-pressed')) === 'true');
  await H.page.click('#lobbyDupSeg .hbw-seg__btn:nth-child(1)');
  await L.roomWhen(code, (r) => r.dup === false);
  check('R17 「なし」にもどせる', (await L.roomOf(code)).dup === false);
  await H.page.click('#btnStartGame');
  await L.waitScreen(A, 'game');
  await L.pickColors(A, 'setup', ['red']);
  check('R18 「なし」のゲームでは、使った色は押せない', (await L.gameOf(code)).S.dup === false && (await A.page.isDisabled(palSel('red', 'setup'))));
  await L.shot(A, 'e4-room-setup');

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
