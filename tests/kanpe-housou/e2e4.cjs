// カンペ放送局 E2E その4: 続けて押したとき・押している間にほかの人の操作が届いたとき。
// 待合室の「読まない」の続けての切りかえ・「つぎへ」・判定（自分の分と端末のない人の分）・「おしまいの画面へ」の二度押し・
// 判定のボタンを押している間に届いた判定・ホストが読む番の「届いた言葉をたしかめる」。
// 段階は、ルームのデータを直接書きかえて進める（ボタンの動きだけを見るため）
const L = require('./lib.cjs');
const { check, sleep } = L;

// 通信の往復を遅くする（操作の確定を待つ間に、次の操作をするため）
const lag = (c, ms) => c.page.routeWebSocket(/.*/, (ws) => {
  const server = ws.connectToServer();
  ws.onMessage((m) => setTimeout(() => server.send(m), ms));
  server.onMessage((m) => setTimeout(() => ws.send(m), ms));
});
// 同じ場所を2回押す。2回目の真下にあったボタンの文字を返す
async function twice(c, scope, label, gap) {
  const b = c.page.locator(scope + ' button', { hasText: label }).first();
  await b.scrollIntoViewIfNeeded();
  const r = await b.boundingBox();
  const at = [r.x + r.width / 2, r.y + r.height / 2];
  await c.page.mouse.click(...at);
  await sleep(gap);
  const under = await c.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.textContent || '', at);
  await c.page.mouse.click(...at);
  await sleep(700);
  return under;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const code = await L.createRoom(H, 'ホスト');
  const A = await L.newClient('アキラ', { viewport: { width: 375, height: 667 } });
  await lag(A, 60);
  await L.joinRoom(A, 'アキラ', code);
  const B = await L.newClient('イツキ', { viewport: { width: 375, height: 812 } });
  await L.joinRoom(B, 'イツキ', code);
  const P = L.ROOMS + '/' + code;
  const gameOf = async () => (await L.roomOf(code)).game;

  // ── 待合室: 「読まない（書くだけ）」を続けて切りかえても、画面と設定が同じ ──
  for (const [n, count, want] of [['A1', 2, false], ['A2', 3, true], ['A3', 2, true]]) {
    const r = await A.page.locator('.kh-noread input').boundingBox();
    for (let i = 0; i < count; i += 1) { await A.page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await sleep(80); }
    await sleep(1200);
    const ui = await A.page.isChecked('.kh-noread input');
    const db = !!(await L.roomOf(code)).noRead?.['アキラ'];
    check(n + ' 続けて' + count + '回押したあと、画面と設定が最後に選んだほうになる', ui === want && db === want, { ui, db });
  }
  await L.rest('DELETE', P + '/noRead');
  for (const n of ['たろう', 'じろう']) { await H.page.fill('#nodev-name', n); await H.page.press('#nodev-name', 'Enter'); await L.waitText(H, '#lobby-people', n); }
  await L.clickText(H, '#lobby-host', '放送をはじめる');
  await L.waitPhaseAll([H, A, B], 'write');

  // reader が読む番の、その段階にする
  async function set(reader, patch) {
    const g = await gameOf();
    const writers = g.players.filter((x) => x !== reader);
    await L.rest('PATCH', P + '/game', Object.assign({
      reader, round: g.order.indexOf(reader), step: g.step + 1,
      blanks: g.blanks.map((b, i) => ({ ...b, writer: writers[i % writers.length], word: 'もちもち' })),
      submitted: Object.fromEntries(writers.map((x) => [x, true])), judges: writers, verdicts: null, pos: g.k + 1,
    }, patch));
    await sleep(600);
  }

  // ── 読む: 「つぎへ」の二度押しで2行進まない ──
  for (const gap of [150, 300]) {
    await set('アキラ', { phase: 'read', pos: 1 });
    const under = await twice(A, '#stage', 'つぎへ', gap);
    check('B1 「つぎへ」の二度押し（' + gap + 'ミリ秒）で1行だけ進む', (await gameOf()).pos === 2, { pos: (await gameOf()).pos, under });
  }
  await L.clickText(A, '#stage', 'つぎへ');
  check('B2 間をあけて押せば、次の行に進む', await L.waitFor(async () => (await gameOf()).pos === 3));

  // ── 判定: 二度押しで、別の人の判定が出ない ──
  await set('アキラ', { phase: 'judge' });
  await L.shot(H, 'm-judge-host', { fullPage: false });
  let under = await twice(H, '#stage', '笑わずに読めた', 250);
  check('C1 自分の判定の二度押しで、端末のない人の判定は出ない', JSON.stringify(Object.keys((await gameOf()).verdicts || {})) === '["ホスト"]', { v: (await gameOf()).verdicts, under });
  await set('アキラ', { phase: 'judge' });
  under = await twice(H, '#tools', '笑った', 150);
  check('C2 代わりの判定の二度押しで、次の人の判定は出ない', Object.keys((await gameOf()).verdicts || {}).length === 1, { v: (await gameOf()).verdicts, under });
  await L.clickText(H, '#tools', '笑った');
  check('C3 間をあけて押せば、次の人の分も出せる', await L.waitFor(async () => Object.keys((await gameOf()).verdicts || {}).length === 2));

  // ── 判定: 押している間に、ほかの人の判定が届いても、押した判定が出る ──
  await set('ホスト', { phase: 'judge' });
  await A.page.locator('#stage button', { hasText: '笑わずに読めた' }).scrollIntoViewIfNeeded();
  const r = await A.page.locator('#stage button', { hasText: '笑わずに読めた' }).boundingBox();
  await A.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await A.page.mouse.down();
  await L.clickText(B, '#stage', '笑った');
  await L.waitFor(async () => !!(await gameOf()).verdicts?.['イツキ']);
  await sleep(300);
  await A.page.mouse.up();
  check('D1 押した判定が出る', await L.waitFor(async () => (await gameOf()).verdicts?.['アキラ'] === 'ok', 3000), (await gameOf()).verdicts);
  check('D2 離したあと、届いていた変化も画面に出る', await L.waitFor(async () => (await L.text(A, '#game-status')).includes('出したよ') && !(await L.text(A, '#game-sub')).includes('イツキ'), 3000), await L.text(A, '#game-sub'));
  await L.shot(A, 'm-judge-guest', { fullPage: false });

  // ── おしまい: 「おしまいの画面へ」の二度押しで、次のゲームが始まらない ──
  const g0 = await gameOf();
  const last = g0.order[g0.order.length - 1];
  const scene = { reader: last, prog: g0.prog, k: g0.k, blanks: g0.blanks, success: true };
  for (const n of [1, 2, 3]) {
    const gid = (await gameOf()).gid;
    await set(last, { phase: 'result', success: true, history: Array(n).fill(scene) });
    under = await twice(H, '#stage', 'おしまいの画面へ', 200);
    const g = await gameOf();
    check('E1 ふりかえりが' + n + '本のとき、おしまいの画面で止まる', g.phase === 'end' && g.gid === gid, { phase: g.phase, gid: g.gid, under });
  }
  await L.shot(H, 'm-end', { fullPage: false });

  // ── ホストが読む番になったら、ひらいたままの「届いた言葉」をとじる ──
  await set('アキラ', { phase: 'write', submitted: null, pos: -1 });
  await L.clickText(H, '#tools', '届いた言葉をたしかめる');
  await L.waitVisible(H, '.kh-checkwords');
  await set('イツキ', { phase: 'write', submitted: { アキラ: true }, pos: -1 });
  check('F1 ほかの人が読む番なら、ひらいたまま', await L.visible(H, '.kh-checkwords'));
  await set('ホスト', { phase: 'write', submitted: { アキラ: true }, pos: -1 });
  check('F2 ホストが読む番になると、届いた言葉はとじる', !(await L.visible(H, '.kh-checkwords')) && !(await L.text(H, '#screen-room')).includes('もちもち'));
  await L.shot(H, 'm-reader-host', { fullPage: false });
  await L.clickText(H, '#tools', '届いた言葉をたしかめる');
  await L.waitVisible(H, '.kh-checkwords');
  await L.rest('PATCH', P + '/game/submitted', { イツキ: true });
  await sleep(500);
  check('F3 自分でひらけば見られて、ほかの人が出してもひらいたまま', await L.visible(H, '.kh-checkwords'));

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
