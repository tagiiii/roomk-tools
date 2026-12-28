// その15: 自分の票・スイッチの返事を待っているあいだに届いた、ほかの人の票・仕事・在室が消えない（2026-12-28）
// 小さな書き込み（票・はなしたスイッチ）の返事を待っているあいだに、同じ端末が r 全体を書くと（会議のしめきり・見つけた！ など）、
// そのあいだに届いた、ほかの人の書き込みが消えていた。端末から送るほうだけを止めて、決まった順で起こす
//  A. ホストが投票した直後に、会議の時間が終わる ／ B. ホストが投票した直後に「投票をしめきる」
//  C. ホストがスイッチからはなれた直後に「見つけた！」 ／ D. ねむらせ屋（参加者）がはなれた直後に「ねむらせる」 ／ E. そのあとも、ふつうに押せる
//  F. 「見つけた！」の返事を待つあいだに、同じ端末が小さな書き込みを続けても、押したことが消えない ／ G. ホストが投票した直後に「待合室にもどる」
// 待たせた・やり直した操作が、変わったあとの場面に使われない
//  H. 「投票をしめきる」の確認の画面を開いているあいだに、次の会議になっていた ／ I. 抜けた人にするところで、その人が戻ってきた
//  J. つながりなおした直後に、同じ端末の小さな書き込みと重なる ／ K. 待合室の設定を続けて変えている途中で切れる
//  L. 「ねむらせる」が届く前に切れて、そのあいだに次の回がはじまっていた
const L = require('./lib.cjs');
const { E, check, sleep } = L;

const dbPort = new URL(L.DB).port;
// 送るほうだけを止められるようにする（通信がおそくて、返事を待っているあいだを作る）
async function slowOut(c) {
  const net = { hold: false, queue: [], from: null };   // from: この形の書き込みから先を止める
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + dbPort), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      if (net.from && net.from.test(String(m))) { net.hold = true; net.from = null; }
      if (net.hold) net.queue.push([server, m]); else server.send(m);
    });
    server.onMessage((m) => ws.send(m));
  });
  net.release = () => { net.hold = false; for (const [to, m] of net.queue.splice(0)) to.send(m); };
  net.offline = async () => { net.hold = false; net.queue.length = 0; await c.page.evaluate(() => firebase.database().goOffline()); };
  net.online = () => c.page.evaluate(() => firebase.database().goOnline());
  return net;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const g1 = await L.newClient('g1');
  const g2 = await L.newClient('g2');
  const g3 = await L.newClient('g3');
  const late = await L.newClient('late');
  const netH = await slowOut(host);
  const net1 = await slowOut(g1);
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(g1, 'あお', code);
  await L.joinRoom(g2, 'みどり', code);
  await L.joinRoom(g3, 'そら', code);
  const all = [host, g1, g2, g3];
  await L.waitText(host, '#playerCount', '4人');
  await host.page.click('#btnStart');
  for (const c of all) { await L.waitScreen(c, 'game'); await L.dismissRole(c); }
  E.useMap(0);
  const far = Date.now() + 3600000;
  await L.patchGame(code, {
    roles: { 'ホスト': 'crew', 'あお': 'sleeper', 'みどり': 'crew', 'そら': 'crew' },
    tasks: Object.fromEntries(['ホスト', 'あお', 'みどり', 'そら'].map((id) => [id, [{ spot: 0, done: false }, { spot: 1, done: false }]])),
    cooldown: { 'あお': 1 }, darkReadyAt: far,
  });
  const game = async () => (await L.roomOf(code)).game;
  const votedIn = async (id) => (await game()).ballots?.[(await game()).meetingSeq]?.[id];
  const picks = async (c, name) => {
    await c.page.click('#meetingPeople .nk-vote__main:has-text("' + name + '")');
    await c.page.click('.nk-vote__go');
  };
  const openMeeting = async () => {
    await L.patchGame(code, { buttonReadyAt: 1, 'buttons/みどり': 1 });
    const t = E.spawnPoint(2, 4);
    await L.teleport(g2, t.x, t.y);
    await L.waitFor(async () => (await L.text(g2, '#actUseLabel')).startsWith('会議ボタン（あと1回）') && !(await g2.page.$eval('#actUse', (b) => b.disabled)));
    await g2.page.click('#actUse');
    for (const c of all) await L.waitVisible(c, '#ovMeeting');
    await sleep(300);
  };

  // ── A・B. 票 ──
  for (const how of ['時間切れ', '「投票をしめきる」']) {
    const label = (how === '時間切れ' ? 'A ' : 'B ') + how;
    await openMeeting();
    netH.hold = true;
    await picks(host, 'そら');
    check(label + ': ホストの票は、まだ返事を待っている', await L.waitFor(() => netH.queue.length > 0, 2000) && !(await votedIn('ホスト')));
    if (how === '時間切れ') {
      const from = Date.now();
      await L.patchGame(code, { 'meeting/endsAt': Date.now() - 1 });
      check(label + ': ホストの端末が会議を終わらせはじめる（返事はまだ）', await L.waitFor(() => host.page.evaluate((t) => window.__NK__.state.lastAdvanceTry >= t, from), 2500) && (await game()).stage === 'meeting');
    } else {
      await host.page.click('#btnCloseVote');
    }
    await Promise.all([picks(g1, 'そら'), picks(g2, 'そら')]);
    check(label + ': そのあいだに、ほかの2人の票が届く', await L.waitFor(async () => await votedIn('あお') === 'そら' && await votedIn('みどり') === 'そら', 2000));
    await sleep(200);
    netH.release();
    const r = (await L.roomWhen(code, (x) => x.game.stage === 'result')).game;
    check(label + ': 届いた2票も数えられて（ホストの票と合わせて3票）、そらがねむる', r.stage === 'result' && r.result?.target === 'そら' && r.result?.counts?.['そら'] === 3 && r.asleep?.['そら'] === 'voted', { stage: r.stage, result: r.result });
    check(label + ': まだ入れていない人だけがスキップになる', r.result?.counts?.['*skip'] === 1, r.result);
    // 次の場面へ: そらをおこして、結果をすぐ終わらせる
    await L.patchGame(code, { asleep: null, winner: null, 'result/until': 1 });
    for (const c of all) check(label + ': 会議のあと、遊びにもどる ' + c.label, await L.waitFor(async () => (await L.gameIn(c)).stage === 'play', 6000));
  }

  // ── C・D. スイッチ ──
  const p0 = E.pairOf('p0');
  const press = async (c, name) => {
    await L.teleport(c, p0.a.x, p0.a.y + 0.6);
    await L.waitFor(async () => (await L.text(c, '#actUseLabel')) === 'スイッチをおす' && !(await c.page.$eval('#actUse', (b) => b.disabled)));
    await c.page.click('#actUse');
    check(name + ': スイッチをおしている', await L.waitFor(async () => (await game()).pair?.p0?.a?.id === name));
  };
  // みどりが仕事のミニゲームをひらいておき、during のあいだに終わらせる
  const openTask = async () => {
    const spot = (await L.gameIn(g2)).tasks['みどり'].find((t) => !t.done).spot;
    await L.teleport(g2, E.SPOTS[spot].x, E.SPOTS[spot].y + 0.6);
    await L.waitFor(async () => (await L.text(g2, '#actUseLabel')) === '仕事をする' && !(await g2.page.$eval('#actUse', (b) => b.disabled)));
    await g2.page.click('#actUse');
    await L.waitVisible(g2, '#ovTask');
    return spot;
  };
  // はなれる → 返事を待つ → button を押す → そのあいだに、みどりの仕事がおわり、見学の子が入る
  const scene = async (label, c, net, name, button, came) => {
    await press(c, name);
    const spot = await openTask();
    const ready = () => c.page.$eval(button, (b) => !b.disabled && !b.hidden);
    check(label + ': ボタンが押せる', await L.waitFor(ready));
    net.hold = true;
    await L.teleport(c, p0.a.x + 1.9, p0.a.y + 0.6);
    check(label + ': はなした返事を待っている', await L.waitFor(() => net.queue.some(([, m]) => String(m).includes('pair/p0/a') && String(m).includes('"d":null')), 2000));
    await c.page.click(button);
    await L.solveTask(g2);
    await came();
    check(label + ': そのあいだに、みどりの仕事がおわる', await L.waitFor(async () => (await game()).done?.['みどり']?.[spot], 3000));
    await sleep(300);
    const seats = Object.keys((await L.roomOf(code)).players);
    net.release();
    return { spot, seats };
  };
  await L.patchGame(code, { 'asleep/そら': 'slept', 'sleptBy/そら': 'あお', 'bodies/そら': { x: p0.a.x + 0.9, y: p0.a.y + 0.6 }, 'cooldown/あお': far });
  let s = await scene('C 見つけた！', host, netH, 'ホスト', '#actFind', () => L.joinRoom(late, 'けんがく', code).catch(() => {}));
  await L.roomWhen(code, (x) => x.game.stage === 'meeting');
  await sleep(150);
  let room = await L.roomOf(code);
  const kept = (r, spot) => r.game.done?.['みどり']?.[spot] === r.game.id || (r.game.tasks?.['みどり'] || []).some((t) => t.spot === spot && t.done);
  check('C 見つけた！: 会議がひらく', room.game.stage === 'meeting' && room.game.meeting.caller === 'ホスト', room.game.stage);
  check('C 見つけた！: みどりのおわった仕事が残る', kept(room, s.spot), { spot: s.spot, done: room.game.done, tasks: room.game.tasks?.['みどり'] });
  check('C 見つけた！: 入った子が、途中で消えない', s.seats.includes('けんがく') && !!room.players['けんがく'], [s.seats, Object.keys(room.players)]);

  await host.page.click('#btnCloseVote');
  await L.roomWhen(code, (x) => x.game.stage === 'result');
  await L.patchGame(code, { asleep: null, sleptBy: null, winner: null, 'result/until': 1 });
  check('会議のあと、遊びにもどる', await L.waitFor(async () => (await L.gameIn(g1)).stage === 'play' && (await L.gameIn(g2)).stage === 'play', 6000));
  await L.patchGame(code, { 'cooldown/あお': 1 });
  await L.teleport(g3, p0.a.x + 1.2, p0.a.y + 0.6);
  await sleep(600);
  s = await scene('D ねむらせる', g1, net1, 'あお', '#actSleep', async () => {});
  room = await L.roomWhen(code, (x) => x.game.asleep?.['そら'] === 'slept');
  check('D ねむらせる: そらがねむる', room.game.asleep?.['そら'] === 'slept', room.game.asleep);
  check('D ねむらせる: みどりのおわった仕事が残る', kept(room, s.spot), { spot: s.spot, done: room.game.done, tasks: room.game.tasks?.['みどり'] });
  check('D ねむらせる: はなしたスイッチは消えている', !room.game.pair?.p0?.a, room.game.pair);

  // ── E. そのあとも、どちらの端末の書き込みも届く（SDK の中でエラーになると、だれにも届かなくなる） ──
  for (const [c, name] of [[host, 'ホスト'], [g1, 'あお']]) {
    await press(c, name);
    await L.teleport(c, p0.a.x + 4, p0.a.y + 0.6);
    check('E ' + name + ': はなすと消える', await L.waitFor(async () => !(await game()).pair?.p0?.a));
  }
  // ── F. 同じ端末の小さな書き込み（ここでは、ロボットのおわった仕事と同じ形の set）と重なると、SDK が全体の書き込みを中止する ──
  await L.patchGame(code, { 'asleep/そら': 'slept', 'sleptBy/そら': 'あお', 'bodies/そら': { x: p0.a.x + 0.9, y: p0.a.y + 0.6 }, 'cooldown/あお': far });
  await press(host, 'ホスト');
  check('F 見つけた！: ボタンが押せる', await L.waitFor(() => host.page.$eval('#actFind', (b) => !b.disabled && !b.hidden)));
  netH.hold = true;
  await L.teleport(host, p0.a.x + 1.9, p0.a.y + 0.6);
  check('F 見つけた！: はなした返事を待っている', await L.waitFor(() => netH.queue.some(([, m]) => String(m).includes('pair/p0/a') && String(m).includes('"d":null')), 2000));
  await host.page.evaluate(() => {   // 中止された回数を数える
    window.STOPPED = 0;
    const P = firebase.database.Reference.prototype;
    const run = P.transaction;
    P.transaction = function (...args) { const p = run.apply(this, args); p.catch((e) => { if (e.message === 'set') window.STOPPED += 1; }); return p; };
  });
  await host.page.click('#actFind');
  const small = async () => host.page.evaluate(([path, id]) => { firebase.database().ref(path).set(id); }, [`${L.ROOMS}/${code}/r/game/done/ホスト/1`, (await game()).id]);
  for (let i = 0; i < 6; i++) { await sleep(100); await small(); }
  await sleep(200);
  const stopped = await host.page.evaluate(() => window.STOPPED);
  check('F 見つけた！: 6回続けて中止された', stopped === 6, stopped);
  netH.release();
  room = await L.roomWhen(code, (x) => x.game.stage === 'meeting');
  check('F 見つけた！: 会議がひらく', room.game.stage === 'meeting' && room.game.meeting?.caller === 'ホスト', room.game.stage);

  const toPlay = async (label) => {
    await L.patchGame(code, { stage: 'play', meeting: null, result: null, asleep: null, sleptBy: null, bodies: null, left: null, winner: null, winReason: null, ended: false });
    for (const c of all) check(label + ': 遊びにもどる ' + c.label, await L.waitFor(async () => (await L.gameIn(c)).stage === 'play', 6000));
  };

  // ── H. 「投票をしめきる」の確認の画面を開いているあいだに、別の端末で会議がおわって、次の会議がひらいた ──
  await toPlay('H');
  await openMeeting();
  let dialog = null;
  host.page.removeAllListeners('dialog');
  host.page.on('dialog', (d) => { dialog = d; });
  const closeVote = async () => { dialog = null; host.page.click('#btnCloseVote').catch(() => {}); return L.waitFor(() => !!dialog, 3000); };
  check('H しめきる: 確認の画面がひらく', await closeVote());
  const seq = (await game()).meetingSeq;
  await L.patchGame(code, { stage: 'play', meeting: null });
  await sleep(200);
  await L.patchGame(code, { stage: 'meeting', meetingSeq: seq + 1, meeting: { seq: seq + 1, why: 'button', caller: 'みどり', endsAt: far } });
  await sleep(300);
  await dialog.accept();
  await sleep(1200);
  let now = await game();
  check('H しめきる: 次の会議は、しめきられない', now.stage === 'meeting' && now.meetingSeq === seq + 1, [now.stage, now.meetingSeq, now.result]);
  check('H しめきる: もう一度押すと、確認の画面がひらく', await closeVote());
  await dialog?.accept();
  now = (await L.roomWhen(code, (x) => x.game.stage === 'result')).game;
  check('H しめきる: その会議がおわる', now.stage === 'result', now.stage);
  host.page.removeAllListeners('dialog');
  host.page.on('dialog', (d) => d.accept());

  // ── I. 切れて1分たった人を「抜けた人」にする書き込みが届くまえに、その人が戻ってきた（ただ1人のねむらせ屋なので、抜けたことになると、そこでおしまいになる） ──
  await toPlay('I');
  await net1.offline();
  check('I もどった人: 切れると、席が消える', await L.waitFor(async () => !(await L.roomOf(code)).players['あお'], 5000));
  check('I もどった人: ホストの端末が、いなくなった時刻を覚える', await L.waitFor(() => host.page.evaluate(() => !!window.__NK__.state.awaySince['あお']), 5000));
  netH.hold = true;
  await host.page.evaluate(() => { window.__NK__.state.awaySince['あお'] = Date.now() - 61000; });
  check('I もどった人: 抜けた人にする書き込みが、まだ届いていない', await L.waitFor(() => netH.queue.some(([, m]) => String(m).includes('"left"')), 4000) && !(await game()).left);
  await net1.online();
  check('I もどった人: 席がもどる', await L.waitFor(async () => !!(await L.roomOf(code)).players['あお'], 8000));
  await sleep(300);
  netH.release();
  await sleep(1500);
  now = await game();
  check('I もどった人: 抜けた人にならず、ゲームがつづく', now.stage === 'play' && !now.left?.['あお'] && !now.winner, [now.stage, now.left, now.winner, now.winReason]);

  // ── J. ホストがつながりなおした直後の、在室の書き戻しが、同じ端末の小さな書き込みと重なる ──
  await host.page.evaluate(() => {
    window.TOASTS = [];
    setInterval(() => { const t = document.getElementById('roomk-toast')?.textContent; if (t && window.TOASTS.at(-1) !== t) window.TOASTS.push(t); }, 30);
    window.STOPPED = 0;
  });
  await netH.offline();
  check('J つながりなおす: 切れたことになる', await L.waitFor(async () => (await L.roomOf(code)).hostConnected === false, 5000));
  netH.from = new RegExp('"a":"p".*' + code + '/r".*"h":');
  await netH.online();
  check('J つながりなおす: 在室の書き戻しが、返事を待っている', await L.waitFor(() => netH.hold, 8000));
  await small();
  await L.patchGame(code, { darkReadyAt: far + 1 });   // ほかの人の書き込みが先に届いたので、計算しなおしになる（送ったあとは、このときだけ中止される）
  await sleep(200);
  netH.release();
  check('J つながりなおす: すぐに、つながっていることになる', await L.waitFor(async () => (await L.roomOf(code)).hostConnected === true, 1500));
  await sleep(300);
  check('J つながりなおす: 1回は中止された', await host.page.evaluate(() => window.STOPPED) >= 1);
  const toasts = await host.page.evaluate(() => window.TOASTS);
  check('J つながりなおす: 「再接続に失敗しました」と出ない', !toasts.some((t) => t.includes('失敗')), toasts);

  // ── L. 「ねむらせる」が届く前に切れて、そのあいだに次の回がはじまっていた（次の回は、番号を書きかえてまねる） ──
  for (const how of ['切れる前に押した', '切れたまま押した']) {
    const label = 'L ' + how + '「ねむらせる」';
    const canSleep = () => g1.page.$eval('#actSleep', (b) => !b.disabled && !b.hidden);
    const home = E.spawnPoint(2, 4);
    await toPlay(label);
    await L.patchGame(code, { 'cooldown/あお': 1, pair: null });
    await L.teleport(host, home.x, home.y);   // あおの近くには、そらだけがいる
    await L.teleport(g2, home.x, home.y);
    await sleep(600);
    if (how === '切れる前に押した') {
      await L.teleport(g3, p0.a.x + 1.2, p0.a.y + 0.6);
      await press(g1, 'あお');
      check(label + ': ボタンが押せる', await L.waitFor(canSleep));
      net1.hold = true;
      await L.teleport(g1, p0.a.x + 1.9, p0.a.y + 0.6);
      check(label + ': はなした返事を待っている', await L.waitFor(() => net1.queue.some(([, m]) => String(m).includes('pair/p0/a') && String(m).includes('"d":null')), 2000));
      await g1.page.click('#actSleep');
      await sleep(200);
      await net1.offline();
    } else {
      await L.teleport(g3, p0.a.x + 5.4, p0.a.y + 0.6);
      await L.teleport(g1, p0.a.x + 4.6, p0.a.y + 0.6);
      check(label + ': ボタンが押せる', await L.waitFor(canSleep));
      await net1.offline();
      await sleep(300);
      await g1.page.click('#actSleep');
    }
    await sleep(300);
    const next = (await game()).id + 1;
    check(label + ': まだ届いていない', !(await game()).asleep);
    await L.rest('PATCH', `${L.ROOMS}/${code}/r`, { lastGameId: next });
    await L.patchGame(code, { id: next, asleep: null, sleptBy: null, bodies: null, pair: null, 'cooldown/あお': 1 });
    await sleep(300);
    await net1.online();
    check(label + ': つながる', await L.waitFor(async () => !!(await L.roomOf(code)).players['あお'], 8000));
    await sleep(2500);
    now = await game();
    check(label + ': 次の回では、だれもねむらない', now.id === next && !now.asleep && now.cooldown['あお'] === 1, [now.id, now.asleep, now.cooldown]);
    for (const c of all) await L.dismissRole(c);   // 次の回の役のカード
    await L.teleport(g3, p0.a.x + 4.9, p0.a.y + 0.6);
    await L.teleport(g1, p0.a.x + 4, p0.a.y + 0.6);
    check(label + ': 次の回でも、ボタンが押せる', await L.waitFor(canSleep));
    await g1.page.click('#actSleep');
    check(label + ': 次の回で押すと、ねむる', await L.waitFor(async () => (await game()).asleep?.['そら'] === 'slept', 4000));
  }

  // ── G. 票の返事を待つあいだに「待合室にもどる」。そのあいだに入った子の席が残る ──
  await toPlay('G');
  await openMeeting();
  netH.hold = true;
  await picks(host, 'そら');
  check('G 待合室にもどる: ホストの票は、まだ返事を待っている', await L.waitFor(() => netH.queue.length > 0, 2000) && !(await votedIn('ホスト')));
  await host.page.evaluate(() => document.getElementById('btnMenuLobby').click());
  const last = await L.newClient('last');
  await L.joinRoom(last, 'あとから', code).catch(() => {});
  const cameIn = !!(await L.roomOf(code)).players['あとから'];
  await sleep(300);
  netH.release();
  room = await L.roomWhen(code, (x) => x.status === 'waiting');
  await sleep(300);
  room = await L.roomOf(code);
  check('G 待合室にもどる: みんな待合室へもどる', room.status === 'waiting', room.status);
  check('G 待合室にもどる: そのあいだに入った子の席が残る', cameIn && !!room.players['あとから'], [cameIn, Object.keys(room.players)]);

  // ── K. 会議の時間を続けて変えている途中で切れても、さいごに選んだものになる（前に選んだものを、あとからやり直さない） ──
  const pick = (v) => host.page.evaluate((x) => { const s = document.getElementById('set-meeting'); s.value = String(x); s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  const meetingTime = async () => (await L.roomOf(code)).settings?.meeting;
  await pick(60);
  check('K 設定: 1つ目がとどく', await L.waitFor(async () => (await meetingTime()) === 60, 4000));
  await sleep(300);
  netH.hold = true;
  await pick(90);
  await sleep(150);
  await pick(120);
  await sleep(150);
  await netH.offline();
  await sleep(600);
  await pick(150);
  await sleep(400);
  await netH.online();
  check('K 設定: さいごに選んだ時間になる', await L.waitFor(async () => (await meetingTime()) === 150, 8000), await meetingTime());
  await sleep(2500);
  check('K 設定: そのあとも変わらない', (await meetingTime()) === 150 && (await host.page.$eval('#set-meeting', (x) => x.value)) === '150', await meetingTime());
  await L.finishAll(server);
})().catch((e) => { console.error('例外', e); process.exit(1); });
