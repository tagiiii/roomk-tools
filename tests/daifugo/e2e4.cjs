// 大富豪の E2E その4（2026-12-04 フィードバック）: これまでの順位（呼び名ごとの点・マイナスあり）
// 大富豪 +2・富豪 +1・平民 0・貧民 −1・大貧民 −2 を回ごとに足す。2回目から結果の下に出し、「待合室にもどる」で数え直す。
// 手札はくじなので、配ったあとにルームの game を REST で書きかえて、あがる順を決める
const L = require('./lib.cjs');
const { check, sleep, waitScreen, waitText, visible, text, handOf, isOver } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('guest-ao');
  const W = await L.newClient('watch');

  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あお', code);
  await waitText(H, '#lobbyCount', 'あそぶ人 2人');
  await H.page.click('#btnAddCpu');
  await waitText(H, '#lobbyCount', 'あそぶ人 3人');
  await H.page.click('#btnAddCpu');
  await waitText(H, '#lobbyCount', 'あそぶ人 4人');
  await H.page.click('#lobbyRules input[name="time-limit"][value="0"]', { force: true });
  await waitText(A, '#lobbyRulesView', '考える時間');
  await L.open(W, '?watch=' + code);
  await waitScreen(W, 'lobby');

  // 局面を作る（場は空・turn の人から）。手札は1枚ずつにして、出す順にあがらせる
  async function setState(turn, hands) {
    const room = await L.roomOf(code);
    const G = JSON.parse(room.game);
    const s = G.s;
    s.turn = turn; s.field = null; s.passed = s.passed.map(() => false); s.pending = null; s.exchange = null;
    s.rev = false; s.back = false; s.lock = null; s.over = false;
    s.done = s.done.map(() => false); s.places = []; s.fouls = []; s.fallen = null;
    s.last = { kind: 'start', by: turn, cards: [], fx: [] };
    s.hands = hands;
    await L.rest('PUT', L.ROOMS + '/' + code + '/game', JSON.stringify(G));
    const want = hands[0].slice().sort().join();
    const got = await H.page.waitForFunction((h) => Array.from(document.querySelectorAll('#hand .df-card')).map((x) => x.dataset.card).sort().join() === h, want, { timeout: 8000 }).then(() => true, () => false);
    if (!got) throw new Error('setState: hand mismatch ' + (await handOf(H)).join());
  }
  async function playCards(c, cards) {
    await c.page.waitForFunction(() => !document.querySelector('#btnPlay').closest('[hidden]'), null, { timeout: 8000 });
    if (await visible(c, '#btnClear')) await c.page.click('#btnClear');
    for (const card of cards) await c.page.click('#hand .df-card[data-card="' + card + '"]');
    await c.page.waitForFunction(() => !document.querySelector('#btnPlay').disabled, null, { timeout: 4000 });
    await c.page.click('#btnPlay');
  }
  const totals = (c) => c.page.$$eval('#totalsList li', (xs) => xs.map((x) => x.textContent.replace(/\s+/g, '')));
  const overOn = async (c) => c.page.waitForFunction(() => !document.querySelector('#result').hidden, null, { timeout: 15000 }).then(() => true, () => false);

  // ══ 1回目: メンター → あお → CPU 1 → CPU 2 ══
  await H.page.click('#btnStartGame');
  await waitScreen(A, 'game');
  await setState(0, [['C3'], ['H4'], ['D5'], ['S6']]);
  await playCards(H, ['C3']);
  await playCards(A, ['H4']);
  check('1回目が終わる', await overOn(H) && await overOn(A));
  const titles1 = await H.page.$$eval('#resultList li .df-tag--rank', (xs) => xs.map((x) => x.textContent));
  check('1回目の呼び名', titles1.join() === '大富豪,富豪,貧民,大貧民', titles1);
  check('1回目は「これまでの順位」を出さない', !(await visible(H, '#totalsBox')) && !(await visible(A, '#totalsBox')));
  const r1 = await L.roomOf(code);
  const t1 = JSON.parse(r1.totals || 'null');
  check('ルームに点が入る（+2・+1・−1・−2）', t1 && t1.games === 1 && t1.rows['p:メンター'].pts === 2 && t1.rows['p:あお'].pts === 1
    && Object.values(t1.rows).filter((r) => r.pts === -1).length === 1 && Object.values(t1.rows).filter((r) => r.pts === -2).length === 1, r1.totals);

  // ══ 2回目（もう一回）: あお → CPU 1 → CPU 2 → メンター ══
  await H.page.click('#btnAgain');
  await A.page.waitForFunction(() => document.querySelector('#result').hidden && document.querySelectorAll('#hand .df-card').length > 0, null, { timeout: 8000 });
  check('もう一回でも点は続く', JSON.parse((await L.roomOf(code)).totals).games === 1);
  await setState(1, [['C4'], ['H3'], ['D5'], ['S6']]);
  await playCards(A, ['H3']);
  check('2回目が終わる', await overOn(H) && await overOn(A) && await overOn(W));
  check('2回目から「これまでの順位（2回）」', await visible(H, '#totalsBox') && (await text(H, '#totalsTitle')) === 'これまでの順位（2回）');
  const rows = await totals(H);
  // あお +1+2=3、メンター +2−2=0、CPU 1 −1+1=0、CPU 2 −2−1=−3
  check('点の多い順・同じ点は同じ順位・マイナスも出す', rows.length === 4 && rows[0] === '1位あお+3点' && rows[1].startsWith('2位') && rows[2].startsWith('2位') && rows[3] === '4位CPU 2−3点'.replace(/\s+/g, '')
    && rows.some((x) => x === '2位メンター（あなた）0点') && rows.some((x) => x === '2位CPU10点'), rows);
  check('自分の行に印（ホスト）', await H.page.$eval('#totalsList li.is-me', (x) => x.textContent.includes('メンター')).catch(() => false));
  const rowsA = await totals(A);
  check('参加者にも出て、自分の行に「あなた」', rowsA[0] === '1位あお（あなた）+3点' && await A.page.$eval('#totalsList li.is-me', (x) => x.textContent.includes('あお')).catch(() => false), rowsA);
  check('みんなにみせる画面にも出る', await visible(W, '#totalsBox') && (await totals(W)).length === 4);
  check('点のつけ方の説明', (await text(H, '#totalsBox')).includes('大貧民 −2点'));
  await H.page.screenshot({ path: L.OUT + '/e4-01-totals.png', fullPage: true });
  await A.page.setViewportSize({ width: 375, height: 812 });
  await sleep(200);
  check('375px で横にはみ出さない', await A.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await A.page.screenshot({ path: L.OUT + '/e4-02-totals-375.png', fullPage: true });

  // ══ 待合室にもどると数え直す ══
  await H.page.click('#btnRelobby');
  await waitScreen(A, 'lobby');
  check('待合室にもどると点を消す', !(await L.roomOf(code)).totals);
  await H.page.click('#btnStartGame');
  await waitScreen(A, 'game');
  await setState(0, [['C3'], ['H4'], ['D5'], ['S6']]);
  await playCards(H, ['C3']);
  await playCards(A, ['H4']);
  check('数え直した1回目は出さない', await overOn(H) && !(await visible(H, '#totalsBox')));
  check('ルームの点は1回分から', JSON.parse((await L.roomOf(code)).totals).games === 1);
  check('結果が出ている', await isOver(H));

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
