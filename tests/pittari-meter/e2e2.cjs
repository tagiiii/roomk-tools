// ピッタリメーター E2E その2: 通信が切れた出題者と、結果発表の札（2026-12-24）
//  F. 切れているあいだに送ったヒント: 出題者の交代・終了・ルームの削除のあとなら捨てる。同じ回のままなら届く
const L = require('./lib.cjs');
const { check, sleep } = L;

const screenOf = (c) => c.page.evaluate(() => state.currentScreen);
const waitScreen = (c, name) => c.page.waitForFunction((n) => state.currentScreen === n, name, { timeout: 10000 });
const offline = (c) => c.page.evaluate(() => firebase.database().goOffline());
const online = (c) => c.page.evaluate(() => firebase.database().goOnline());
async function waitRoom(code, cond, timeout = 10000) {
  const until = Date.now() + timeout;
  let room = await L.roomOf(code);
  while (!cond(room) && Date.now() < until) { await sleep(100); room = await L.roomOf(code); }
  return room;
}
// ホスト（進行だけ）と参加者でゲームを始め、ヒントの画面まで進める
async function startGame(names) {
  const H = await L.newClient('host');
  await L.open(H);
  await H.page.click('button[onclick="goHostSetup()"]');
  await H.page.fill('#host-nickname', 'メンター');
  await H.page.click('#btn-create-room');
  await L.waitVisible(H, '#host-step-room', 10000);
  const code = await H.page.evaluate(() => state.roomCode);
  const G = {};
  for (const name of names) {
    const c = G[name] = await L.newClient(name, { viewport: { width: 375, height: 812 } });
    await L.open(c, '?room=' + code);
    await c.page.fill('#guest-nickname', name);
    await c.page.click('#btn-guest-join');
    await L.waitVisible(c, '#screen-waiting', 10000);
  }
  await H.page.waitForFunction((n) => document.getElementById('host-guest-count').textContent === String(n), names.length);
  await H.page.click('#btn-start-game');
  for (const c of [H, ...Object.values(G)]) await waitScreen(c, 'hinting');
  return { H, G, code, speaker: (await L.roomOf(code)).round.speaker };
}
async function drop(c, code, name) {
  await offline(c);
  await waitRoom(code, (room) => !room.players[name]);
}
async function sendHint(c, hint) {
  await c.page.fill('#hint-input', hint);
  await c.page.click('button[onclick="speakerSubmitHint()"]');
  await sleep(300);
}
async function changeSpeaker(H, code, from) {
  await L.waitVisible(H, '#hinting-host-actions');
  await H.page.click('button[onclick="hostChangeSpeaker()"]');
  return (await waitRoom(code, (room) => room.round.speaker !== from)).round.speaker;
}

(async () => {
  const server = await L.startServer();
  await L.launch();

  // F1. 同じ回のまま戻ると届く／F2. 出題者が交代していたら捨てる
  {
    const { H, G, code, speaker } = await startGame(['あお', 'べに', 'しろ']);
    await drop(G[speaker], code, speaker);
    await sendHint(G[speaker], 'ふるいヒント');
    const next = await changeSpeaker(H, code, speaker);
    await online(G[speaker]);
    let room = await waitRoom(code, (r) => !!r.players[speaker]);
    await sleep(1500);
    room = await L.roomOf(code);
    check('F2 交代のあとに届いた古いヒントは捨てる', room.status === 'hinting' && room.round.speaker === next && !room.round.hint && !!room.players[speaker], room.round);
    check('F2 新しい出題者はヒントの画面のまま', (await screenOf(G[next])) === 'hinting' && await L.visible(G[next], '#hinting-speaker'));
    check('F2 前の出題者も、ほかの人と同じ画面に戻る', (await screenOf(G[speaker])) === 'hinting' && await L.visible(G[speaker], '#hinting-waiting'));
    await drop(G[next], code, next);
    await sendHint(G[next], 'とどくヒント');
    await online(G[next]);
    room = await waitRoom(code, (r) => r.status === 'guessing' && !!r.players[next]);
    check('F1 同じ回のまま戻ると、ヒントが届く', room.status === 'guessing' && room.round.hint === 'とどくヒント' && !!room.players[next], room.round);
  }

  // F3. 終わったあと／F4. ルームが消えたあと
  {
    const { H, G, code, speaker } = await startGame(['いち', 'にい']);
    await drop(G[speaker], code, speaker);
    await sendHint(G[speaker], 'ふるいヒント');
    await H.page.click('#btn-hinting-finish');
    await waitRoom(code, (r) => r.status === 'done');
    await online(G[speaker]);
    await waitScreen(G[speaker], 'done').catch(() => {});
    await sleep(1500);
    const room = await L.roomOf(code);
    check('F3 終わったあとに届いた古いヒントは捨てる', room.status === 'done' && !room.round.hint, room);
    check('F3 みんな最終ランキングのまま', (await screenOf(H)) === 'done' && (await screenOf(G[speaker])) === 'done');
  }
  {
    const { H, G, code, speaker } = await startGame(['いち', 'にい']);
    await drop(G[speaker], code, speaker);
    await sendHint(G[speaker], 'ふるいヒント');
    await L.rest('DELETE', L.ROOMS + '/' + code);
    await waitScreen(H, 'top');
    await online(G[speaker]);
    await waitScreen(G[speaker], 'top').catch(() => {});
    await sleep(1500);
    check('F4 ルームが消えたあとに届いても、作り直さない', (await L.roomOf(code)) === null);
    check('F4 出題者はトップへ戻る', (await screenOf(G[speaker])) === 'top');
  }

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
