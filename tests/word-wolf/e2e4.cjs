// ワードウルフ E2E その4（2026-12-28）: 投票の途中で「退出する」で抜けた人への票は、数えない。入れていた人だけが、もう一度選べる
//  A. 知らせと候補が出るのは、抜けた人に入れていた人の画面にだけ。ほかの人は「投票しました！」のまま。読み込み直しても選べて、そろうと結果へ
//  B. 選び直さないうちにホストが締め切ると、入れなかった人と同じ（いちばん票の多い人が抜けても、残った票だけで決まる）
//  C. 最後の票と退出が重なる（ホストの結果の書きこみが届く前に抜ける）: 結果を出さないで、選び直しを待つ
//  D. ウルフ2人のうち1人が抜ける: 入れていた人（遊ぶホストも）が選び直して、続く
//  E. ウルフがいなくなったときは、いままでどおり「この回はおしまい」。選び直しは頼まない
//  F. 次々に抜けて、選べる人がいなくなっても、止まらない
//  G. 通信が切れただけの人への票は、数える
// 勝ち負けは、apps/word-wolf/AGENTS.md の決まりから、この検査の中で別に計算してくらべる
const L = require('./lib.cjs');
const { check, sleep } = L;

const HOST = 'そらの';
const AGAIN = '選んだ人が抜けました。もう一度選んでください';
const screenIs = (c, id, timeout = 8000) => c.page.waitForFunction((s) => state.currentScreen === s, id, { timeout }).then(() => true, () => false);

// ホストからの送信を止めておけるようにする（up に合うものから後ろを止める。pass で流す）
async function wire(c) {
  const net = { up: null, held: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (net.up && (net.held.length || net.up.test(m))) net.held.push([server, m]); else server.send(m); });
    server.onMessage((m) => ws.send(m));
  });
  net.pass = () => { net.up = null; for (const [server, m] of net.held.splice(0)) server.send(m); };
  return net;
}

// 期待する結果。入れた人も、入れられた人も、席がある票だけを数える。単独で最多の人がウルフなら、市民の勝ち
function expected(votes, seats, wolves) {
  const n = Object.fromEntries(seats.map((x) => [x, 0]));
  for (const [from, to] of Object.entries(votes)) if (seats.includes(from) && seats.includes(to)) n[to] += 1;
  const top = Math.max(...Object.values(n));
  const tops = seats.filter((x) => n[x] === top);
  return { win: top > 0 && tops.length === 1 && wolves.includes(tops[0]), rows: seats.map((x) => `${x}${n[x]}票`).sort().join(' ') };
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('a', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('b', { viewport: { width: 320, height: 568 } });
  const D = await L.newClient('d', { viewport: { width: 375, height: 667 } });
  const net = await wire(H);
  const code = await L.createRoom(H, HOST);
  const at = L.ROOMS + '/' + code;
  const who = { [HOST]: H, あおい: A, いつき: B, うたの: D };
  for (const n of ['あおい', 'いつき', 'うたの']) await L.joinRoom(who[n], n, code);

  const until = async (cond, timeout = 8000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(60)) if (cond(await L.roomOf(code))) return true;
    return false;
  };
  // 抜けた人を入れ直して、投票の画面から始める（討論はとばす）。くじの結果は、決めた人に置きかえる
  const start = async (wolves) => {
    const seats = Object.keys((await L.roomOf(code)).players);
    for (const [n, c] of Object.entries(who)) if (!seats.includes(n)) await L.joinRoom(c, n, code);
    await H.page.waitForFunction(() => state.currentScreen === 'waiting' && !document.getElementById('btn-start').disabled, null, { timeout: 15000 });
    await H.page.click('#btn-start');
    await until((r) => r.status === 'revealing');
    await L.rest('PATCH', at, { status: 'voting', ...Object.fromEntries(Object.keys(who).map((n) => [`players/${n}/isWolf`, wolves.includes(n)])) });
    for (const c of Object.values(who)) await screenIs(c, 'voting');
    await sleep(600); // 投票の画面が出たばかりの押しは、続けて2回押したと見て受けつけない
  };
  // 票が届くまで待つ（votes = { 入れる人: 入れられる人 }）
  const vote = async (votes) => {
    for (const [from, to] of Object.entries(votes)) {
      await who[from].page.locator('.vote-btn', { hasText: to }).click({ timeout: 5000 }).catch(() => check(`${from} が ${to} を選べる`, false));
      await until((r) => r.players[from]?.vote === to || r.status === 'result', 4000);
    }
  };
  const leave = async (n) => {
    await who[n].page.evaluate(() => leaveGame());
    check(`${n} が抜ける`, await until((r) => !r.players[n]));
  };
  const face = async (c) => ({
    screen: await c.page.evaluate(() => state.currentScreen),
    again: await L.visible(c, '#vote-again'),
    done: await L.visible(c, '#voted-msg'),
    names: await c.page.evaluate(() => [...document.querySelectorAll('.vote-btn')].filter((b) => b.getClientRects().length && !b.disabled).map((b) => b.dataset.nick).sort().join('・')),
  });
  const same = async (c, want) => {
    let v;
    for (const end = Date.now() + 5000; Date.now() < end; await sleep(80)) {
      v = await face(c);
      if (JSON.stringify(v) === JSON.stringify(want)) return [true];
    }
    return [false, v];
  };
  // 選び直す人の画面と、ほかの人の画面
  const asked = async (tag, names, seats) => {
    for (const n of names) {
      check(`${tag} ${n}: 知らせが出て、残っている人から選べる`, ...await same(who[n], { screen: 'voting', again: true, done: false, names: seats.filter((x) => x !== n).sort().join('・') }));
      check(`${tag} ${n}: 知らせの文`, (await L.text(who[n], '#vote-again'))?.trim() === AGAIN, await L.text(who[n], '#vote-again'));
      check(`${tag} ${n}: 横にはみ出さない`, (await L.overflow(who[n])) <= 0);
    }
    const count = (n) => `${seats.length - (n === HOST ? names.length : 0)} / ${seats.length} 人が投票済み`; // へるのは、ホストと本人の画面だけ
    for (const n of seats.filter((x) => !names.includes(x))) {
      check(`${tag} ${n}: 知らせも候補も出ないで、「投票しました！」のまま`, ...await same(who[n], { screen: 'voting', again: false, done: true, names: '' }));
      const txt = await who[n].page.evaluate(() => document.getElementById('screen-voting').innerText);
      check(`${tag} ${n}: だれが選び直しているかは出ない。人数がへるのは、ホストだけ`, txt.includes(count(n)) && !/抜け|選び直|もう一度/.test(txt) && !names.some((x) => txt.includes(x)), txt);
    }
    await sleep(700);
    check(`${tag} 選び直しているあいだは、結果にしない`, (await L.roomOf(code)).status === 'voting');
  };
  const opened = async (tag, votes, seats, wolves) => {
    const want = expected(votes, seats, wolves);
    for (const n of seats) {
      await screenIs(who[n], 'result');
      const got = await who[n].page.evaluate(() => ({
        winner: document.getElementById('result-winner').textContent,
        rows: [...document.querySelectorAll('.vote-row')].map((r) => r.querySelector('.player-name').firstChild.textContent + r.querySelector('.vote-num').textContent).sort().join(' '),
      }));
      check(`${tag} ${n}: 勝ち負けと票の数`, (await face(who[n])).screen === 'result' && got.winner.startsWith(want.win ? '市民の勝ち' : 'ウルフの勝ち') && got.rows === want.rows, { got, want });
    }
  };
  const again = async () => {
    if ((await L.roomOf(code)).status === 'voting') await H.page.click('#btn-force-close-vote', { timeout: 3000 }).catch(() => {});
    await screenIs(H, 'result');
    await sleep(1100); // 「この回はおしまい」が出てから1秒は、ボタンが効かない
    await H.page.click('#host-again-btn button');
    await screenIs(H, 'waiting');
  };
  const finishes = () => L.stats(H, 'finish');

  // A（票は いつき・うたの・あおい に1つずつ。前は、うたの が抜けたとたんに結果へ進み、抜けた うたの の1票と同数で「ウルフの勝ち」になった）
  await start(['いつき']);
  await vote({ [HOST]: 'いつき', いつき: 'あおい', あおい: 'うたの' });
  await leave('うたの');
  const three = [HOST, 'あおい', 'いつき'];
  await asked('A', ['あおい'], three);
  await L.shot(A, 'g4-again-375', false);
  await A.page.reload();
  await L.gate(A);
  await A.page.waitForFunction(() => guestCanAct(), null, { timeout: 15000 }).catch(() => {});
  await asked('A 読み込み直しても', ['あおい'], three);
  let done = await finishes();
  await vote({ あおい: 'いつき' });
  await opened('A 選び直すと', { [HOST]: 'いつき', いつき: 'あおい', あおい: 'いつき' }, three, ['いつき']);
  check('A finish を1回数える', await L.waitStats(H, 'finish', done + 1), await finishes());

  // B（残る票は いつき への1票だけ。前は、抜けた うたの の2票が最多になり「ウルフの勝ち」。表には いつき の1票しか出なかった）
  await again();
  await start(['いつき']);
  await vote({ [HOST]: 'いつき', あおい: 'うたの', いつき: 'うたの' });
  await leave('うたの');
  await asked('B', ['あおい', 'いつき'], three);
  await L.shot(B, 'g4-again-320', false);
  check('B ホストへの案内', (await L.text(H, '#vote-host-hint')) === '未投票の 2 人は票なしとして進めます', await L.text(H, '#vote-host-hint'));
  await H.page.click('#btn-force-close-vote', { timeout: 3000 }).catch(() => {});
  await opened('B 締め切ると', { [HOST]: 'いつき' }, three, ['いつき']);

  // C
  await again();
  await start(['いつき']);
  await vote({ [HOST]: 'いつき', あおい: 'うたの', いつき: 'うたの' });
  done = await finishes();
  await H.page.evaluate(() => { window.__screens = new Set(); setInterval(() => window.__screens.add(state.currentScreen), 10); });
  net.up = /"status":"result"/;
  await vote({ うたの: 'あおい' }); // 最後の票。ホストが結果を書きはじめる（まだ届かない）
  for (const end = Date.now() + 5000; Date.now() < end && !net.held.length; await sleep(30));
  check('C ホストが、結果を書きはじめている', net.held.length > 0);
  await leave('うたの');
  net.pass();
  await asked('C', ['あおい', 'いつき'], three);
  check('C ホストの画面に、結果が一瞬も出ない', await H.page.evaluate(() => [...window.__screens].join()) === 'voting', await H.page.evaluate(() => [...window.__screens]));
  check('C 締め切りのボタンは、また押せる', await H.page.isEnabled('#btn-force-close-vote'));
  check('C finish は、まだ数えない', (await finishes()) === done, await finishes());
  await vote({ あおい: 'いつき', いつき: HOST });
  await opened('C そろうと', { [HOST]: 'いつき', あおい: 'いつき', いつき: HOST }, three, ['いつき']);
  check('C finish を1回数える', await L.waitStats(H, 'finish', done + 1), await finishes());

  // D
  await again();
  await start(['あおい', 'いつき']);
  await vote({ [HOST]: 'あおい', うたの: 'あおい', いつき: 'うたの' });
  await leave('あおい');
  await asked('D', [HOST, 'うたの'], [HOST, 'いつき', 'うたの']);
  await L.shot(H, 'g4-again-1280', false);
  await vote({ [HOST]: 'いつき', うたの: 'いつき' });
  await opened('D 選び直すと', { [HOST]: 'いつき', うたの: 'いつき', いつき: 'うたの' }, [HOST, 'いつき', 'うたの'], ['いつき']);

  // E
  await again();
  await start(['いつき']);
  await vote({ [HOST]: 'いつき', あおい: 'いつき', うたの: 'あおい' });
  for (const n of [HOST, 'あおい', 'うたの']) {
    await who[n].page.evaluate(() => {
      window.__asked = 0;
      const p = document.getElementById('vote-again');
      if (p) new MutationObserver(() => { if (!p.hidden) window.__asked += 1; }).observe(p, { attributes: true });
    });
  }
  await leave('いつき');
  for (const n of [HOST, 'あおい', 'うたの']) {
    await screenIs(who[n], 'result');
    const v = await who[n].page.evaluate(() => [document.getElementById('result-winner').textContent, window.__asked]);
    check(`E ${n}: この回はおしまい。選び直しは頼まない`, v[0] === '抜けた人がいたので、この回はおしまい' && v[1] === 0, v);
  }

  // F
  await again();
  await start([HOST]);
  await vote({ [HOST]: 'いつき', あおい: 'いつき', いつき: HOST });
  await leave('いつき');
  check('F 抜けた人に入れていた人は、選び直せる', ...await same(A, { screen: 'voting', again: true, done: false, names: `うたの・${HOST}` }));
  await vote({ あおい: 'うたの' });
  await leave('うたの');
  await asked('F 2人だけになっても選べる', [HOST, 'あおい'], [HOST, 'あおい']);
  await leave('あおい');
  await opened('F 1人になったら、待たずに', {}, [HOST], [HOST]);

  // G（うたの は、タブを閉じただけ。席は残る）
  await again();
  await start(['いつき']);
  await vote({ [HOST]: 'うたの', あおい: 'うたの', いつき: 'あおい' });
  await D.page.goto('about:blank');
  check('G うたの の通信が切れた', await until((r) => !r.players['うたの']?.connections));
  await sleep(500);
  for (const n of three) check(`G ${n}: 選び直しは頼まない`, ...await same(who[n], { screen: 'voting', again: false, done: true, names: '' }));
  check('G 人数も変わらない', (await L.text(H, '#vote-wait')) === '3 / 4 人が投票済み', await L.text(H, '#vote-wait'));
  await H.page.click('#btn-force-close-vote');
  who['うたの'] = A; // うたの の画面はもうないので、うたの の行も ほかの人の画面で見る
  await opened('G 締め切ると', { [HOST]: 'うたの', あおい: 'うたの', いつき: 'あおい' }, [...three, 'うたの'], ['いつき']);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
