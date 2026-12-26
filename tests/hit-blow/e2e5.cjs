// ヒット&ブロー E2E その5: 番の人がならべている途中の色が、ほかの人の画面・みんなにみせる画面にそのまま出る。
// みんなで対戦（本人・端末なしの子の代わりに押すホスト・読み込み直し・番が変わる）と、2人で対戦（答えを決める間は出さない）
const L = require('./lib.cjs');
const { E, check, sleep, waitFor } = L;

const nameToId = Object.fromEntries(E.COLORS.map((c) => [c.name, c.id]));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const slotSel = (i, box = 'guess') => `#${box}Slots .hbw-peg:nth-child(${i + 1})`;
const palSel = (id, box = 'guess') => `#${box}Palette .hbw-peg:nth-child(${E.COLORS.findIndex((x) => x.id === id) + 1})`;
// ほかの人のならべかけの表示（出ていなければ null）
const live = (c) => c.page.evaluate(() => {
  const box = document.querySelector('#liveBox');
  if (!box || box.closest('[hidden]') || !box.getClientRects().length) return null;
  return {
    label: document.querySelector('#liveLabel').textContent,
    aria: document.querySelector('#liveRow').getAttribute('aria-label'),
    pegs: Array.from(document.querySelectorAll('#liveRow .hbw-peg')).map((x) => (x.classList.contains('hbw-peg--empty') ? null : x.getAttribute('aria-label'))),
  };
}).then((v) => (v ? { ...v, pegs: v.pegs.map((x) => (x ? nameToId[x] : null)) } : null));
const liveIs = (c, pegs) => waitFor(async () => { const v = await live(c); return !!v && eq(v.pegs, pegs); }, 5000);
const mySlots = (c) => c.page.$$eval('#guessSlots .hbw-peg', (xs) => xs.map((x) => (x.classList.contains('hbw-peg--empty') ? null : x.getAttribute('aria-label').split(' ')[1].replace(/（.*$/, ''))))
  .then((xs) => xs.map((x) => (x ? nameToId[x] : null)));

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('aoi', { viewport: { width: 375, height: 800 } });
  const W = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });

  // ── P. みんなで対戦 ──
  const code = await L.createRoom(H, 'メンター');
  await H.page.click('#lobbyModeSeg .hbw-seg__btn:nth-child(2)');
  await L.roomWhen(code, (r) => r.mode === 'party');
  await L.joinRoom(A, 'あおい', code);
  await sleep(1200);   // 参加した順は時刻で決まる。機械が混んでいると端末ごとの時計のずれで入れかわるので、間をあける
  await H.page.fill('#proxyName', 'はると');
  await H.page.click('#btnAddProxy');
  await L.roomWhen(code, (r) => r.proxies?.['はると']);
  await L.open(W, '?watch=' + code);
  await L.waitScreen(W, 'waiting');
  await H.page.click('#btnStartGame');
  await L.waitScreen(A, 'game');
  await L.waitScreen(W, 'game');
  let g = await L.gameOf(code);
  const secret = g.S.secrets[0];
  const miss = L.missOf(secret, g.S.level);
  check('P0 メンター・あおい・はるとの順で、メンターの番', g.raw.names.join() === 'メンター,あおい,はると' && g.S.turn === 0, g.raw.names);

  await waitFor(() => live(A));
  let v = await live(A);
  check('P1 番でない人の画面に、空の場所が出る', !!v && v.label === 'メンターがならべている色' && eq(v.pegs, [null, null, null]), v);
  check('P2 みんなにみせる画面にも出る', eq((await live(W))?.pegs, [null, null, null]), await live(W));
  check('P3 番の人の画面には出ない', (await live(H)) === null && (await L.visible(H, '#guessBox')));
  check('P4 何もならべていない間は、ルームに書かない', (await L.roomOf(code)).draft == null);

  await H.page.click(palSel('red'));
  check('P5 色を1つ置くと、ほかの人の画面に出る', await liveIs(A, ['red', null, null]), await live(A));
  check('P6 みんなにみせる画面にも出る', await liveIs(W, ['red', null, null]), await live(W));
  let room = await L.roomOf(code);
  check('P7 ルームの draft（ゲームの番号・rev・番・色）', room.draft && room.draft.p === 'red,,' && room.draft.t === 0 && room.draft.g === room.game.id && room.draft.r === room.game.rev, room.draft);
  check('P8 読み上げ用の名前', (await live(A)).aria === '赤・まだ・まだ', (await live(A)).aria);

  // 場所を選んで置く・けす
  await H.page.click(slotSel(2));
  await H.page.click(palSel('blue'));
  check('P9 場所を選んで置いても、同じ場所に出る', await liveIs(A, ['red', null, 'blue']), await live(A));
  const popped = await W.page.evaluate(() => Array.from(document.querySelectorAll('#liveRow .hbw-peg')).map((x) => x.classList.contains('is-new')));
  await H.page.click(slotSel(0));
  check('P10 けすと、ほかの人の画面でも消える', await liveIs(A, [null, null, 'blue']) && await liveIs(W, [null, null, 'blue']), await live(A));
  check('P11 せまい画面（375px）で横にはみ出さない', (await L.overflow(A)) <= 0, await L.overflow(A));
  await L.shot(A, 'e5-live-guest-375');
  await L.shot(W, 'e5-live-watch');

  // 読み込み直すと、ならべかけから続く
  await H.page.reload();
  await L.waitScreen(H, 'game');
  await waitFor(() => L.visible(H, '#guessBox'));
  check('P12 番の人が読み込み直すと、ならべかけから続く', await waitFor(async () => eq(await mySlots(H), [null, null, 'blue'])), await mySlots(H));
  check('P13 ほかの人の画面はそのまま', eq((await live(A)).pegs, [null, null, 'blue']));

  await H.page.click('#btnGuessClear');
  check('P14 ぜんぶけすと、空にもどる', await liveIs(A, [null, null, null]), await live(A));

  // 続けて押してすぐ送っても、予想は通る（途中の色の書き込みが、予想の送信を止めない）
  await L.guess(H, miss);
  check('P15 色を押してすぐ「これで聞く」でも送れる', await waitFor(async () => (await L.gameOf(code)).S.log.length === 1));
  await waitFor(async () => (await live(H))?.label === 'あおいがならべている色');
  v = await live(H);
  check('P16 番が変わると、次の人の空の場所になる', !!v && v.label === 'あおいがならべている色' && eq(v.pegs, [null, null, null]), v);
  check('P17 番になった人の画面からは消える', (await live(A)) === null && (await L.visible(A, '#guessBox')));
  check('P18 予想を出すと、ルームの draft は消える', (await L.roomOf(code)).draft == null, (await L.roomOf(code)).draft);
  await sleep(400);
  check('P19 送ったあとに、古い色を書きなおさない', (await L.roomOf(code)).draft == null, (await L.roomOf(code)).draft);

  // 続けて押しても（1つめがルームに届いて描きなおす間に2つめを押しはじめても）、両方置ける
  const centerOf = async (sel) => { const r = await A.page.locator(sel).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const placed = [];
  for (let k = 0; k < 3; k += 1) {
    await A.page.locator(palSel('red')).scrollIntoViewIfNeeded();
    const [red, blue] = [await centerOf(palSel('red')), await centerOf(palSel('blue'))];
    for (const [px, py] of [red, blue]) {
      await A.page.mouse.move(px, py);
      await A.page.mouse.down();
      await sleep(90);
      await A.page.mouse.up();
      await sleep(80);
    }
    await sleep(400);
    placed.push((await mySlots(A)).filter(Boolean).length);
    await A.page.click('#btnGuessClear');
    await sleep(300);
  }
  check('P32 続けて押した2つの色が、どちらも置ける', eq(placed, [2, 2, 2]), placed);

  // 参加者がならべる → ホストとみんなにみせる画面に出る
  await A.page.click(palSel('green'));
  await A.page.click(palSel('yellow'));
  check('P20 参加者の色が、ホストの画面に出る', await liveIs(H, ['green', 'yellow', null]), await live(H));
  check('P21 みんなにみせる画面にも出る', await liveIs(W, ['green', 'yellow', null]), await live(W));
  check('P22 増えた色に動きが付く', popped[2] === true && popped[0] === false, popped);
  await L.shot(H, 'e5-live-host');

  // 番の参加者が読み込み直しても、代わりに押せるホストの端末が空で上書きしない
  await A.page.reload();
  await L.waitScreen(A, 'game');
  await waitFor(() => L.visible(A, '#guessBox'));
  await sleep(600);
  check('P27 番の参加者が読み込み直しても、ならべかけが残る', eq(await mySlots(A), ['green', 'yellow', null]) && (await L.roomOf(code)).draft?.p === 'green,yellow,', [await mySlots(A), (await L.roomOf(code)).draft]);

  // 参加者がいない間は、ホストが続きからならべる
  await A.page.goto('about:blank');
  await waitFor(() => L.visible(H, '#guessBox'));
  await sleep(400);
  check('P28 代わりに押すホストに、ならべかけが引き継がれる', eq(await mySlots(H), ['green', 'yellow', null]), await mySlots(H));
  await H.page.click(slotSel(1));
  await L.roomWhen(code, (r) => r.draft?.p === 'green,,');
  await L.open(A, '?room=' + code);
  await waitFor(() => L.visible(A, '#guessBox'));
  check('P29 戻った参加者は、ホストがならべた続きから', await waitFor(async () => eq(await mySlots(A), ['green', null, null]), 4000), await mySlots(A));

  // 同じ人が2つのタブで入っていても、書き合いにならない
  const A2tab = await L.newPage(A.context, 'aoi-tab2');
  await L.open(A2tab, '?room=' + code);
  await A2tab.page.fill('#guestName', 'あおい');
  await A2tab.page.click('#btnJoinRoom');
  await waitFor(() => L.visible(A2tab, '#guessBox'));
  await sleep(600);
  await W.page.evaluate(() => { window.__live = 0; new MutationObserver(() => { window.__live += 1; }).observe(document.querySelector('#liveRow'), { childList: true }); });
  await A2tab.page.click(palSel('blue'));
  await sleep(1500);
  const drawn = await W.page.evaluate(() => window.__live);
  check('P30 2つのタブで書き合わない', drawn <= 3 && eq((await live(W))?.pegs, ['green', 'blue', null]), [drawn, await live(W)]);
  check('P31 もう1つのタブにも同じならべかけが出る', eq(await mySlots(A), ['green', 'blue', null]) && eq(await mySlots(A2tab), ['green', 'blue', null]), [await mySlots(A), await mySlots(A2tab)]);
  await A2tab.page.close();
  await waitFor(async () => !!(await L.roomOf(code)).players?.['あおい']);
  await waitFor(() => L.visible(A, '#guessBox'));
  await A.page.click('#btnGuessClear');
  await L.guess(A, miss);
  await waitFor(async () => (await L.gameOf(code)).S.log.length === 2);

  // 端末なしの子の番: ホストが代わりにならべる色も出る
  await waitFor(() => L.visible(H, '#guessBox'));
  await waitFor(async () => (await live(A))?.label === 'はるとがならべている色');
  await H.page.click(palSel('purple'));
  v = null;
  await liveIs(A, ['purple', null, null]);
  v = await live(A);
  check('P23 端末なしの子の番は、ホストがならべた色が出る', !!v && v.label === 'はるとがならべている色' && eq(v.pegs, ['purple', null, null]), v);
  // 番をとばすと、ならべかけは読まれなくなる
  await H.page.click('#btnSkip');
  await waitFor(async () => (await L.gameOf(code)).S.turn === 0);
  await waitFor(async () => (await live(A))?.label === 'メンターがならべている色');
  v = await live(A);
  check('P24 番をとばすと、前の人の色は出ない', !!v && v.label === 'メンターがならべている色' && eq(v.pegs, [null, null, null]), v);
  check('P25 とばしたあと、ホストの入力も空', eq(await mySlots(H), [null, null, null]), await mySlots(H));
  // 当てる → 結果では出さない
  await L.guess(H, secret);
  await waitFor(async () => (await L.gameOf(code)).S.phase === 'end');
  await L.waitVisible(A, '#resultBox');
  check('P26 結果の画面には出ない', (await live(A)) === null && (await live(W)) === null && (await live(H)) === null);

  // ── D. 2人で対戦 ──
  const H2 = await L.newClient('host2');
  const A2 = await L.newClient('sora');
  const code2 = await L.createRoom(H2, 'メンター');
  await L.joinRoom(A2, 'そら', code2);
  await H2.page.click('#btnStartGame');
  await L.waitScreen(A2, 'game');
  await waitFor(() => L.visible(A2, '#setupBox'));
  await A2.page.click(palSel('red', 'setup'));
  await A2.page.click(palSel('blue', 'setup'));
  await sleep(600);
  check('D1 答えを決めている間の色は、ルームに書かない', (await L.roomOf(code2)).draft == null, (await L.roomOf(code2)).draft);
  check('D2 答えを決めている間は、相手の画面に出ない', (await live(H2)) === null);
  await A2.page.click(palSel('green', 'setup'));
  await A2.page.click('#btnSetupOk');
  await L.setSecret(H2, ['yellow', 'purple', 'orange']);
  await waitFor(async () => (await L.gameOf(code2)).S?.phase === 'play');
  g = await L.gameOf(code2);
  const P = g.S.turn === 0 ? H2 : A2;
  const Q = g.S.turn === 0 ? A2 : H2;
  const pName = g.raw.names[g.S.turn];
  await waitFor(() => L.visible(P, '#guessBox'));
  await waitFor(() => live(Q));
  check('D3 相手の番に、空の場所が出る', (await live(Q))?.label === pName + 'がならべている色' && (await live(P)) === null, await live(Q));
  await P.page.click(palSel('orange'));
  await P.page.click(palSel('red'));
  check('D4 相手がならべている色が出る', await liveIs(Q, ['orange', 'red', null]), await live(Q));
  await P.page.click(palSel('green'));
  await P.page.click('#btnGuessOk');
  await waitFor(async () => (await L.gameOf(code2)).S.log.length === 1);
  await waitFor(async () => (await live(P)) !== null);
  check('D5 番が変わると、出す側と見る側が入れかわる', (await live(Q)) === null && eq((await live(P))?.pegs, [null, null, null]), await live(P));
  await L.shot(P, 'e5-live-duel');

  // ── L. 待合室でタブを閉じた子 ──
  const H3 = await L.newClient('host3');
  const A3 = await L.newClient('riku');
  const B3 = await L.newClient('yui');
  const code3 = await L.createRoom(H3, 'メンター');
  await L.joinRoom(A3, 'りく', code3);
  await A3.page.goto('about:blank');
  await L.roomWhen(code3, (r) => !r.players?.['りく']);
  await H3.page.fill('#proxyName', 'りく');
  await H3.page.click('#btnAddProxy');
  room = await L.roomWhen(code3, (r) => r.proxies?.['りく']);
  check('L1 一覧から消えた子を、端末なしの参加者として足せる', !!room.proxies?.['りく'] && room.seated?.['りく'] === true && !(await L.visible(H3, '#proxyError')), room);
  await H3.page.click('#lobbyPeople .hbw-person:last-child .hbw-quiet:last-child');
  await L.roomWhen(code3, (r) => !r.proxies?.['りく']);
  // 新しいタブで入る（同じタブだと、自動で前のルームに戻る）
  const A3b = await L.newPage(A3.context, 'riku-tab2');
  await L.joinRoom(A3b, 'りく', code3);
  await A3b.page.close();
  await L.roomWhen(code3, (r) => !r.players?.['りく']);
  await L.joinRoom(B3, 'ゆい', code3);
  const A3c = await L.newPage(A3.context, 'riku-tab3');
  await L.joinRoom(A3c, 'りく', code3);
  await sleep(300);
  room = await L.roomOf(code3);
  check('L2 空きがなくなっていたら、戻った子は「見るだけ」で入り、「はじめる」を押せる', !room.seated?.['りく'] && room.seated?.['ゆい'] === true && !(await H3.page.isDisabled('#btnStartGame')), room.seated);

  await H3.page.fill('#proxyName', 'ゆい');
  await H3.page.click('#btnAddProxy');
  await waitFor(() => L.visible(H3, '#proxyError'));
  const shownBefore = await L.visible(H3, '#proxyError');
  await H3.page.click('#btnLeave');
  await L.waitScreen(H3, 'top');
  await L.createRoom(H3, 'メンター');
  check('L3 次のルームに、前の「端末なしの参加者を足す」の名前と案内が残らない', shownBefore && !(await L.visible(H3, '#proxyError')) && (await H3.page.inputValue('#proxyName')) === '', [shownBefore, await H3.page.inputValue('#proxyName')]);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
