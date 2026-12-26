// ワードウルフ E2E その3（2026-12-26）: ウルフが途中で「退出する」で抜けたら、その回はおしまいにする
//  A. 討論の途中: 全員が「この回はおしまい」の画面へ。2つのお題は見せ、票と、だれがウルフだったかは出さない。finish は数えない
//  B. 「もう一度」のあとの回は、ふつうに終わる（勝ち負けと票が出る）
//  C. 投票の途中: 残りの全員が投票ずみでも「ウルフの勝ち」にしない
//  D. お題の確認の途中
//  E. ウルフが2人のときは、1人抜けても続く。2人とも抜けたらおしまい
//  F. 市民が抜けても・ウルフの通信が切れただけでも、続く
//  G. ホストの通信が切れているあいだに、ウルフが待つ画面の「退出する」を押す（ホストが戻ると、おしまいになる）
//  H. 進行だけのホスト: 遊ぶ人が全員抜けても、ホストは待合室へ戻れる
//  I. 投票を押そうとした指が、急に出た画面の「退出する」「もう一度」に当たっても、効かない（続けて押しているあいだも）
//  J. 「投票を締め切って結果へ」・最後の票と、ウルフの「退出する」が重なる（ホストの回線が遅く、結果の書きこみが届く前に抜ける）
//  K. だまって切れていた参加者が、次の回がはじまってから戻る: 新しい回のお題・新しい回の結果に描き直す
//  L. ホストが、通信が切れたことに気づかずにウルフへ投票し、そのあいだにウルフが待つ画面から抜ける。戻ったあとも、ホストの操作がみんなに届く
//  M. ホストの票は届いたのに、返事が来る前に通信が切れる。切れたまま選び直しているあいだに、最後の票が入る（戻ったときに、全員の票がそろう）。結果のあとも、ホストの操作がみんなに届く
const L = require('./lib.cjs');
const { check, sleep } = L;

const OVER = '抜けた人がいたので、この回はおしまい';
const HOST = 'そら';
const screenIs = (c, id, timeout = 15000) => c.page.waitForFunction((s) => state.currentScreen === s, id, { timeout });
const screenOf = (c) => c.page.evaluate(() => state.currentScreen);

// 通信を切る・つなぐ・おくらせる（切ると、サーバーもすぐ切断に気づく。切れているあいだは、つなぎ直しも通さない。lag は片道のミリ秒。
// hush は、だまって止まる形: 端末もサーバーも切れたことに気づかない。wake でつなぎ直す。deaf は、サーバーから届くものだけを捨てる）
async function wire(c) {
  const net = { down: false, hushed: false, deaf: false, links: [], lag: 0 };
  await c.context.route(/127\.0\.0\.1:9752\//, (route) => (net.down ? route.abort() : route.continue()));
  await c.context.routeWebSocket(/127\.0\.0\.1:9752/, (ws) => {
    if (net.down) { ws.close(); return; }
    const server = ws.connectToServer();
    net.links.push([ws, server]);
    const pass = (to) => { // 順番は変えない
      let last = Promise.resolve();
      return (message) => {
        if (net.hushed || (net.deaf && to === ws)) return;
        const due = Date.now() + net.lag;
        last = last.then(() => sleep(Math.max(0, due - Date.now()))).then(() => { try { to.send(message); } catch { /* 切ったあと */ } });
      };
    };
    ws.onMessage(pass(server));
    server.onMessage(pass(ws));
  });
  net.cut = async () => { net.down = true; for (const pair of net.links.splice(0)) for (const s of pair) await s.close().catch(() => {}); };
  net.back = () => { net.down = false; };
  net.hush = () => { net.hushed = true; };
  net.wake = async () => {
    net.hushed = false;
    for (const pair of net.links.splice(0)) for (const s of pair) await s.close().catch(() => {}); // つなぎ直しは通す
    await c.page.evaluate(() => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')); }); // つなぎ直しを待たせない
    await c.page.waitForFunction(() => guestCanAct(), null, { timeout: 40000 });
  };
  return net;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('a', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('b', { viewport: { width: 320, height: 640 } });
  const D = await L.newClient('d');
  const hostNet = await wire(H);
  const aNet = await wire(A);
  const dNet = await wire(D);
  const code = await L.createRoom(H, HOST);
  const at = L.ROOMS + '/' + code;
  await L.joinRoom(A, 'あ', code);
  await L.joinRoom(B, 'い', code);
  await L.joinRoom(D, 'う', code);

  // くじの結果を、決めた人に置きかえる（ウルフのいない瞬間を作らないよう、1回でまとめて書く）
  const setWolves = async (names) => L.rest('PATCH', at + '/players', Object.fromEntries(
    Object.keys((await L.roomOf(code)).players).map((n) => [n + '/isWolf', names.includes(n)])));
  const start = async (list, wolves) => {
    await H.page.waitForFunction(() => state.currentScreen === 'waiting' && !document.getElementById('btn-start').disabled, null, { timeout: 15000 });
    await H.page.click('#btn-start');
    for (const c of list) await screenIs(c, 'revealing');
    await setWolves(wolves);
  };
  const discuss = async (list) => {
    for (const c of list) { await c.page.click('#flip-card'); await c.page.click('#btn-ready'); }
    await H.page.click('#host-discuss-btn button');
    for (const c of list) await screenIs(c, 'discussing');
  };
  const vote = async (list) => {
    await H.page.click('#host-vote-btn button');
    for (const c of list) await screenIs(c, 'voting');
  };
  const leave = (c) => c.page.evaluate(() => leaveGame());
  // 「この回はおしまい」が出てから1秒は、ボタンが効かない（I）。待ってから押す
  const settled = (c) => c.page.waitForFunction(() => performance.now() - overShownAt > OVER_GUARD_MS);
  const again = async (list) => {
    await settled(H);
    await H.page.click('button[onclick="playAgain()"]');
    for (const c of list) await screenIs(c, 'waiting');
  };
  const over = async (c) => ({
    screen: await screenOf(c),
    winner: await L.text(c, '#result-winner'),
    words: [await L.text(c, '#result-citizen'), await L.text(c, '#result-wolf-word')].sort().join('・'),
    votes: await L.visible(c, '#result-votes'),
    wait: await L.visible(c, '#result-wait'),
    tags: await c.page.evaluate(() => [...document.querySelectorAll('#screen-result .player-tag.wolf')].filter((n) => n.getClientRects().length).length),
  });
  const closed = async (label, list) => {
    for (const c of list) await screenIs(c, 'result', 10000).catch(() => {});
    const room = await L.roomOf(code);
    const words = [room.citizenWord, room.wolfWord].sort().join('・');
    for (const c of list) {
      const v = await over(c);
      check(`${label} ${c.label}: この回はおしまい`, v.screen === 'result' && v.winner === OVER, v);
      check(`${label} ${c.label}: 2つのお題は見せる`, v.words === words && words.length > 2, { v, words });
      check(`${label} ${c.label}: 票と、だれがウルフだったかは出さない`, !v.votes && v.tags === 0, v);
      check(`${label} ${c.label}: 次の回を待つ案内は、参加者にだけ`, v.wait === (c !== H), v);
      check(`${label} ${c.label}: 横にはみ出さない`, (await L.overflow(c)) <= 0);
    }
    const again = await Promise.all(list.map((c) => L.visible(c, '#host-again-btn')));
    check(`${label} 「もう一度」はホストにだけ`, list.every((c, i) => again[i] === (c === H)), again);
    check(`${label} ルームの記録`, room.status === 'result' && room.noContest === true && room.citizenWin === undefined && room.voteCounts === undefined, { status: room.status, noContest: room.noContest, citizenWin: room.citizenWin });
  };

  // 「ホストが一時的に切断されました」が消える（ホストの在室は、「おしまい」のすぐあとに書き戻る）
  const curtainGone = async (label, list) => {
    const gone = await Promise.all(list.map((c) => c.page.waitForFunction(() => !document.getElementById('host-off-overlay').classList.contains('show'), null, { timeout: 8000 }).then(() => true, () => false)));
    check(`${label} 待つ画面は消える`, gone.every(Boolean), gone);
  };

  // A
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await leave(A);
  await closed('A', [H, B, D]);
  await L.shot(H, 'g3-over-1280');
  await L.shot(B, 'g3-over-320');
  check('A 退出した人はトップへ', (await screenOf(A)) === 'top');
  check('A finish は数えない', (await L.stats(H, 'finish')) === 0);

  // B
  await again([H, B, D]);
  check('B 「もう一度」で記録が消える', (await L.roomOf(code)).noContest === undefined);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  for (const c of [H, B, D]) await c.page.locator('.vote-btn', { hasText: 'あ' }).click();
  await A.page.locator('.vote-btn').first().click();
  for (const c of [H, A, B, D]) await screenIs(c, 'result');
  const normal = await Promise.all([H, A, B, D].map(over));
  check('B 次の回は、勝ち負けと票が出る', normal.every((v) => v.winner.startsWith('市民の勝ち') && v.votes && v.tags === 1 && !v.wait), normal);
  check('B finish を1回数える', await L.waitStats(H, 'finish', 1), await L.stats(H, 'finish'));

  // C: 残った3人は、もう全員が投票している
  await again([H, A, B, D]);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  await H.page.locator('.vote-btn', { hasText: 'い' }).click();
  await B.page.locator('.vote-btn', { hasText: 'う' }).click();
  await D.page.locator('.vote-btn', { hasText: 'い' }).click();
  await H.page.waitForFunction(() => document.getElementById('vote-wait').textContent.startsWith('3 / 4'), null, { timeout: 8000 });
  await leave(A);
  await closed('C', [H, B, D]);
  check('C finish は増えない', (await L.stats(H, 'finish')) === 1);

  // D
  await again([H, B, D]);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  await leave(A);
  await closed('D', [H, B, D]);

  // E・F: ウルフ2人（あ・い）。あ の通信が切れただけ・市民（う）が抜けた・ウルフが1人抜けた、では続く
  await again([H, B, D]);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ', 'い']);
  await discuss([H, A, B, D]);
  await aNet.cut();
  await H.page.waitForFunction(() => /接続を待っています/.test(document.getElementById('d-player-list').textContent), null, { timeout: 15000 });
  await sleep(500);
  check('F ウルフの通信が切れただけなら、続く', (await screenOf(H)) === 'discussing' && (await L.roomOf(code)).status === 'discussing');
  aNet.back();
  await A.page.waitForFunction(() => guestCanAct(), null, { timeout: 40000 });
  await leave(D);
  await sleep(800);
  check('F 市民が抜けても、続く', (await screenOf(H)) === 'discussing' && (await screenOf(B)) === 'discussing');
  await leave(B);
  await sleep(800);
  check('E ウルフが1人残っていれば、続く', (await screenOf(H)) === 'discussing' && (await screenOf(A)) === 'discussing');
  await leave(A);
  await closed('E', [H]);

  // G: ホストの通信が切れて、参加者に「ホストが一時的に切断されました」が出ているあいだに、ウルフが「退出する」を押す
  await again([H]);
  for (const [c, n] of [[A, 'あ'], [B, 'い'], [D, 'う']]) await L.joinRoom(c, n, code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await hostNet.cut();
  await L.waitVisible(A, '#host-off-overlay', 15000);
  await A.page.click('#host-off-overlay button');
  await screenIs(A, 'top');
  hostNet.back();
  await closed('G', [H, B, D]);
  await curtainGone('G', [B, D]);

  // H
  await again([H, B, D]);
  await L.joinRoom(A, 'あ', code);
  await H.page.uncheck('#set-host-plays');
  await H.page.waitForFunction(() => /遊ぶ人は3人/.test(document.getElementById('w-start-hint').textContent), null, { timeout: 8000 });
  await start([H, A, B, D], ['あ']);
  for (const c of [B, D, A]) await leave(c);
  await closed('H', [H]);
  await again([H]);
  await L.joinRoom(A, 'あ', code);
  check('H 待合室に戻って、また入れる', (await screenOf(A)) === 'waiting');

  // I: 投票を押そうとした指が、急に出た「この回はおしまい」の「退出する」「もう一度」に当たっても、効かない
  await H.page.check('#set-host-plays');
  for (const [c, n] of [[B, 'い'], [D, 'う']]) await L.joinRoom(c, n, code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  const LEAVE = '#screen-result button[onclick="leaveGame()"]', AGAIN = '#host-again-btn button';
  // 画面が変わったところで、すぐ押す（マウスの1回押しと同じ形）
  const tapAtOnce = (c, sel) => c.page.waitForFunction((q) => {
    if (state.currentScreen !== 'result') return false;
    document.querySelector(q).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    return true;
  }, sel, { timeout: 15000 });
  const taps = [tapAtOnce(H, LEAVE), tapAtOnce(B, LEAVE), tapAtOnce(D, LEAVE)];
  await leave(A);
  await Promise.all(taps);
  await sleep(700);
  const still = await L.roomOf(code);
  check('I すぐの「退出する」では、だれも抜けない・ルームも消えない', still?.status === 'result' && Object.keys(still.players).sort().join() === ['い', 'う', HOST].sort().join()
    && (await Promise.all([H, B, D].map(screenOf))).every((x) => x === 'result'), { status: still?.status, players: Object.keys(still?.players || {}) });
  await settled(B);
  await B.page.click(LEAVE);
  await screenIs(B, 'top');
  check('I 1秒たてば、「退出する」で抜けられる', !(await L.roomOf(code)).players['い'] && (await screenOf(H)) === 'result');
  await again([H, D]);
  for (const [c, n] of [[A, 'あ'], [B, 'い']]) await L.joinRoom(c, n, code);
  await start([H, A, B, D], ['あ']);
  // 画面が変わったところで「もう一度」、そのあと「退出する」を0.25秒おきに押しつづける
  const mash = H.page.evaluate(([again, leaveBtn]) => new Promise((done) => {
    const tap = (q) => document.querySelector(q).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    const wait = setInterval(() => {
      if (state.currentScreen !== 'result') return;
      clearInterval(wait);
      tap(again);
      let n = 0, last = performance.now(), gap = 0;
      const timer = setInterval(() => {
        gap = Math.max(gap, performance.now() - last);
        last = performance.now();
        tap(leaveBtn);
        n += 1;
        if (n === 7) { clearInterval(timer); done(gap); }
      }, 250);
    }, 20);
  }), [AGAIN, LEAVE]);
  await leave(A);
  await sleep(700);
  check('I すぐの「もう一度」も効かず、「この回はおしまい」が見える', (await L.roomOf(code)).status === 'result' && (await over(D)).winner === OVER);
  const gap = await mash;
  await sleep(300);
  // 検査の機械がおそくて、押す間が0.5秒近くあいたときは、押しなおしと同じなので見ない
  if (gap < 450) check('I 続けて押しているあいだは、1秒をすぎても「退出する」が効かない', (await L.roomOf(code))?.status === 'result' && (await screenOf(H)) === 'result', { gap });
  // キーボードの操作は、すぐでも効く
  await H.page.evaluate((q) => document.querySelector(q).click(), AGAIN);
  for (const c of [H, B, D]) await screenIs(c, 'waiting');

  // J
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  const finished = await L.stats(H, 'finish');
  await sleep(600); // 投票の画面が出たばかりの押しは、続けて2回押したと見て受けつけない
  hostNet.lag = 500;
  await H.page.click('#btn-force-close-vote');
  await leave(A);
  await closed('J 締め切り', [H, B, D]);
  hostNet.lag = 0;
  await again([H, B, D]);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  for (const [c, n] of [[H, 'い'], [A, 'い'], [D, 'い']]) await c.page.locator('.vote-btn', { hasText: n }).click();
  await H.page.waitForFunction(() => document.getElementById('vote-wait').textContent.startsWith('3 / 4'), null, { timeout: 8000 });
  hostNet.lag = 500;
  await B.page.locator('.vote-btn', { hasText: 'う' }).click();
  for (let i = 0; i < 100 && (await L.roomOf(code)).players['い'].vote !== 'う'; i++) await sleep(50);
  await sleep(450); // ホストが最後の票を受けとって、結果を書きはじめるころ
  await leave(A);
  await closed('J 最後の票', [H, B, D]);
  hostNet.lag = 0;
  check('J finish は増えない', (await L.stats(H, 'finish')) === finished);

  // K（お題の確認どうし・結果どうし。画面の種類が同じなので、前は、前の回のもののままだった）
  await again([H, B, D]);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  for (const c of [H, B, D]) { await c.page.click('#flip-card'); await c.page.click('#btn-ready'); }
  const card = () => D.page.evaluate(() => ({ word: document.getElementById('my-word').textContent, flipped: document.getElementById('flip-card').classList.contains('flipped'), ready: document.getElementById('btn-ready').disabled }));
  const before = await card();
  dNet.hush();
  await leave(A);
  await closed('K 1回目', [H, B]);
  await again([H, B]);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B], ['い']);
  await dNet.wake();
  await sleep(800);
  const mine = (await L.roomOf(code)).players['う'];
  const now2 = await card();
  check('K 戻った人のお題は、新しい回のもの', before.word !== mine.word && now2.word === mine.word && !now2.flipped && !now2.ready, { before, now2, mine });
  await discuss([H, A, B, D]);
  check('K 討論の「あなたのお題」も、新しい回のもの', (await L.text(D, '#d-my-word')) === mine.word, mine);
  await vote([H, A, B, D]);
  for (const [c, n] of [[H, 'い'], [A, 'い'], [D, 'い'], [B, 'う']]) await c.page.locator('.vote-btn', { hasText: n }).click();
  await screenIs(D, 'result');
  dNet.hush();
  await again([H, A, B]);
  await start([H, A, B], ['あ']);
  await leave(A);
  await closed('K 2回目', [H, B]);
  await dNet.wake();
  await sleep(800);
  const words = await L.roomOf(code);
  const late = await over(D);
  check('K 戻った人の結果も、新しい回のもの', late.winner === OVER && !late.votes && late.words === [words.citizenWord, words.wolfWord].sort().join('・'), { late, words: [words.citizenWord, words.wolfWord] });

  // L（戻ったとき、票の送り直しの途中でウルフがいないと気づく。前は SDK の中でエラーになり、そのあとホストの操作がだれにも届かなかった）
  await again([H, B, D]);
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  await sleep(600);
  await hostNet.cut();
  await L.waitVisible(A, '#host-off-overlay', 15000);
  await H.page.locator('.vote-btn', { hasText: 'あ' }).click();
  await sleep(700);
  await A.page.click('#host-off-overlay button');
  await screenIs(A, 'top');
  hostNet.back();
  await closed('L', [H, B, D]);
  await curtainGone('L', [B, D]);
  await settled(H);
  await H.page.click('#host-again-btn button');
  const lobby = await Promise.all([H, B, D].map((c) => screenIs(c, 'waiting', 8000).then(() => true, () => false)));
  const back = await L.roomOf(code);
  check('L 「もう一度」で、みんなが待合室へ', lobby.every(Boolean) && back.status === 'waiting' && back.hostConnected === true, { lobby, status: back.status, hostConnected: back.hostConnected });

  // M（戻ったとき、票の送り直しの途中で「全員の票がそろった」と気づく。前は L と同じ形で、「もう一度」がだれにも届かなかった）
  await L.joinRoom(A, 'あ', code);
  await start([H, A, B, D], ['あ']);
  await discuss([H, A, B, D]);
  await vote([H, A, B, D]);
  await A.page.locator('.vote-btn', { hasText: 'い' }).click();
  await B.page.locator('.vote-btn', { hasText: 'あ' }).click();
  await H.page.waitForFunction(() => /^2 \/ 4/.test(document.getElementById('vote-wait').textContent));
  hostNet.deaf = true;
  await H.page.locator('.vote-btn', { hasText: 'あ' }).click();
  const until = Date.now() + 5000;
  while (Date.now() < until && !(await L.roomOf(code)).players[HOST].vote) await sleep(50);
  await D.page.locator('.vote-btn', { hasText: 'あ' }).click(); // 選んだ印が見えてから0.4秒で送る
  await hostNet.cut();
  hostNet.deaf = false;
  await H.page.waitForFunction(() => !state.myVote, null, { timeout: 8000 });
  await H.page.locator('.vote-btn', { hasText: 'あ' }).click();
  await sleep(900);
  const votes = Object.values((await L.roomOf(code)).players).filter((p) => p.vote).length;
  hostNet.back();
  const counted = await Promise.all([H, A, B, D].map((c) => screenIs(c, 'result', 40000).then(() => true, () => false)));
  const sum = await L.roomOf(code);
  check('M 戻ると、結果へ', votes === 4 && counted.every(Boolean) && sum.citizenWin === true && sum.voteCounts?.['あ'] === 3, { votes, counted, counts: sum.voteCounts, win: sum.citizenWin });
  await curtainGone('M', [A, B, D]);
  await H.page.click('#host-again-btn button');
  const lobby2 = await Promise.all([H, A, B, D].map((c) => screenIs(c, 'waiting', 8000).then(() => true, () => false)));
  const back2 = await L.roomOf(code);
  check('M 「もう一度」で、みんなが待合室へ', lobby2.every(Boolean) && back2.status === 'waiting' && back2.hostConnected === true, { lobby: lobby2, status: back2.status, hostConnected: back2.hostConnected });

  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  for (const c of [H, A, D]) c.errors = c.errors.filter((x) => !/ERR_FAILED|WebSocket/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
