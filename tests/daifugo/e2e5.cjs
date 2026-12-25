// 大富豪の E2E その5（2026-12-25）: ホストが切れていた時間を数えない・場が流れたあとのしばりの案内・出せない理由・
// 「あなたの番！」が手札に重ならない・6人の卓の席・革命中の終わり・ルームが閉じたときの QR コード
const L = require('./lib.cjs');
const E = require('../../apps/daifugo/engine.js');
const { check, sleep, waitScreen, waitText, text } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('guest-ao', { viewport: { width: 375, height: 667 } });
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あお', code);
  await waitText(H, '#lobbyCount', 'あそぶ人 2人');
  await H.page.click('#btnAddCpu');
  await waitText(H, '#lobbyCount', 'あそぶ人 3人');
  const base = L.ROOMS + '/' + code;
  await L.rest('PATCH', base + '/settings', { time: { limit: 0, onTimeout: 'pass' } });
  await H.page.click('#btnStartGame');
  await waitScreen(A, 'game');
  const orig = JSON.parse((await L.roomOf(code)).game);
  const single = (c, by) => ({ field: { by, play: E.analyze([c], E.normRules({}))[0] }, pile: [{ by, cards: [c], as: null }] });

  // 局面を作る（席は メンター・あお・CPU の順。round を変えて、新しい回として描かせる）
  let q = 100;
  async function put(hands, rules, over, seats) {
    const G = JSON.parse(JSON.stringify(orig));
    const no = () => hands.map(() => false);
    q += 100;
    Object.assign(G.s, { rules: E.normRules(rules || {}), hands: hands.map(E.sortHand), n: hands.length, seq: q, turn: 1, field: null, pile: [], rev: false, pending: null, done: no(), passed: no(), places: [], fouls: [] }, over || {});
    G.s.last = { kind: 'start', by: 0, cards: [], fx: [] };
    G.deadline = over && over.deadline ? over.deadline : null;
    if (seats) G.seats = seats;
    await L.rest('PATCH', base, { game: JSON.stringify(G), round: q });
    const want = E.sortHand(hands[1]).slice().sort().join();
    await A.page.waitForFunction((h) => [...document.querySelectorAll('#hand .df-card')].map((x) => x.dataset.card).sort().join() === h, want, { timeout: 15000 }).catch(async () => { throw new Error('put: 手札がそろわない want ' + want + ' / got ' + (await L.handOf(A)).join() + ' / 席 ' + JSON.parse((await L.roomOf(code)).game).seats.map((x) => x.name).join()); });
    await sleep(1500);
  }
  const pick = async (cards) => { for (const c of cards) await A.page.click('#hand .df-card[data-card="' + c + '"]'); };

  // ══ 8切りで場が流れたら、もう効いていないしばりの案内を出さない ══
  await put([['H9', 'H10'], ['S8', 'C9', 'D3'], ['H14', 'C3']], { lock: true, numLock: true }, single('S7', 0));
  await pick(['S8']);
  await A.page.click('#btnPlay');
  await waitText(A, '#fieldNews', '場が流れた');
  check('8切り: しばりの案内を出さない', !/しばり/.test(await text(A, '#fieldNews')), await text(A, '#fieldNews'));
  check('8切り: できごとにもしばりを書かない', !/しばり/.test(JSON.parse((await L.roomOf(code)).game).log.slice(-1)[0].text));

  // ══ 出せない理由 ══
  await put([['H9', 'H10'], ['S14', 'C3'], ['C5', 'D9']], { numLock: true }, { ...single('S6', 0), numLock: 6 });
  await pick(['S14']);
  check('数しばりで出せない理由', /数しばり中だよ。次は 7 だけ/.test(await text(A, '#selMsg')), await text(A, '#selMsg'));

  // ══ 「あなたの番！」は手札・ボタン・番の文に重ならない（卓が画面より長くても） ══
  const deck = E.makeDeck(1);
  const pendTen = { by: 1, kind: 'discard', n: 1, to: -1, cut: false, skip: 0, then: [] };
  for (const [w, h, over] of [[375, 667, {}], [320, 568, {}], [375, 812, { pending: pendTen }], [1280, 720, {}]]) {
    await A.page.setViewportSize({ width: w, height: h });
    await put([deck.slice(0, 13), deck.slice(13, 26), deck.slice(26, 39)], { tenDiscard: true }, { ...single('C9', 0), ...over });
    const hit = await A.page.evaluate(() => {
      scrollTo(0, 0);
      const m = document.getElementById('myTurnMark').getBoundingClientRect();
      const n = [...document.querySelectorAll('#hand .df-card, #actPlay .btn, #gameStatus')].filter((x) => { const b = x.getBoundingClientRect(); return b.width && b.left < m.right && m.left < b.right && b.top < m.bottom && m.top < b.bottom; }).length;
      return { n, w: m.width, inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight };
    });
    check('あなたの番の札が重ならない ' + w + 'x' + h, hit.w > 0 && hit.n === 0 && hit.inside, hit);
    await A.page.screenshot({ path: L.OUT + '/e5-mark-' + w + 'x' + h + '.png' });
  }

  // ══ 5人・6人の卓: 上の席の名前と札が枠からはみ出さない ══
  const six = [...orig.seats, { id: 'c:c8', name: 'CPU 2', cpu: true }, { id: 'p:みなみのしまのこ', name: 'みなみのしまのこ', cpu: false }, { id: 'c:c9', name: 'CPU 3', cpu: true }];
  for (const [n, w] of [[6, 375], [6, 320], [5, 375], [5, 320]]) {
    await A.page.setViewportSize({ width: w, height: 812 });
    await put(Array.from({ length: n }, (_, i) => deck.filter((_x, j) => j % n === i)), {}, {}, six.slice(0, n));
    const bad = await A.page.$$eval('#players .df-player[data-side="top"]', (ns, slim) => ns.filter((p) => {
      const o = p.getBoundingClientRect();
      const name = p.querySelector('.df-player__name').getBoundingClientRect();
      return (slim && name.height > 45) || [...p.querySelectorAll('.df-player__name, .df-player__count, .df-tag')].some((x) => x.getBoundingClientRect().right > o.right + 1);
    }).map((p) => p.textContent), n === 6);
    check('上の席がはみ出さない ' + n + '人 ' + w, bad.length === 0, bad);
    await A.page.screenshot({ path: L.OUT + '/e5-seats-' + n + '-' + w + '.png' });
  }
  await A.page.setViewportSize({ width: 375, height: 812 });

  // ══ ホストの通信が切れていた時間は数えない ══
  await L.rest('PATCH', base + '/settings', { time: { limit: 15, onTimeout: 'pass' } });
  await put([['H9', 'H10'], ['S14', 'C3', 'D8'], ['C5', 'D9']], {}, { ...single('S6', 0), deadline: Date.now() + 6000 });
  await H.page.evaluate(() => firebase.database().goOffline());
  await A.page.waitForFunction(() => !document.getElementById('hostOffOverlay').hidden, null, { timeout: 8000 });
  check('ホストが切れている間は残り時間を出さない', !(await L.visible(A, '#timer')));
  await sleep(6500);
  await H.page.evaluate(() => firebase.database().goOnline());
  await A.page.waitForFunction(() => document.getElementById('hostOffOverlay').hidden, null, { timeout: 8000 });
  await sleep(1500);
  const back = JSON.parse((await L.roomOf(code)).game);
  check('もどった瞬間に時間切れにしない', back.s.turn === 1 && !back.s.passed[1] && !back.timeouts['p:あお'], back.timeouts);
  check('考える時間をはじめから数えなおす', back.deadline - Date.now() > 9000, back.deadline - Date.now());
  await L.rest('PATCH', base + '/settings', { time: { limit: 0, onTimeout: 'pass' } });

  // ══ 革命中に終わっても、結果の画面に「革命中」の札を残さない ══
  await put([[], ['H4'], ['D4', 'C6']], {}, { rev: true, done: [true, false, false], places: [0] });
  check('革命中の札が出ている', /革命中/.test(await text(A, '#modes')));
  await pick(['H4']);
  await A.page.click('#btnPlay');
  await A.page.waitForFunction(() => !document.getElementById('result').hidden, null, { timeout: 8000 });
  check('結果の画面には革命中の札を出さない', !(await L.visible(A, '#modes')));

  // ══ ルームが閉じたら QR コードも閉じる ══
  if (!(await L.visible(A, '#btnShowQr'))) await A.page.click('#btnRoomMore');
  await A.page.click('#btnShowQr');
  await A.page.waitForSelector('.roomk-qr.show', { timeout: 5000 });
  await L.rest('DELETE', base);
  await waitScreen(A, 'top');
  check('閉じたルームの QR コードが残らない', !(await A.page.$('.roomk-qr.show')));

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
