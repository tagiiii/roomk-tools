// ピッタリメーター E2E その2: 通信が切れた出題者と、結果発表の札（2026-12-24）
//  F. 切れているあいだに送ったヒント: 出題者の交代・終了・ルームの削除のあとなら捨てる。同じ回のままなら届く
//  G. 結果発表のメーター: 札が重ならない・画面からはみ出さない・名前と数字を省略しない（1280・375・320px）
//  H. 「出題者を変える」で番が戻ってきたとき、前のものさしで書きかけた文字が残らない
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

  // G. 結果発表の札
  for (const width of [1280, 375, 320]) {
    const c = await L.newClient('w' + width, { viewport: { width, height: 720 } });
    await L.open(c);
    const bad = await c.page.evaluate(() => {
      showScreen('reveal');
      const cases = [
        [0,   { 'たろう': 3, 'さくら': 40, 'みどり': 56 }, 'さくら'],
        [92,  { 'さくらもちこ': 30, 'たろう': 47, 'あいうえおかきく': 64, 'けんた': 81 }, 'たろう'],
        [100, { 'あいうえおかきく': 0, 'かきくけこさしす': 1, 'さしすせそたちつ': 99, 'たちつてとなにぬ': 100, 'は': 50 }, 'たちつてとなにぬ'],
      ];
      const found = [];
      for (const [target, results, me] of cases) {
        renderRevealMeter('reveal-meter', target, results, me);
        const labels = [...document.querySelectorAll('#reveal-meter .ptm-meter__flag, #reveal-meter .ptm-pin__name')];
        const boxes = labels.map((n) => n.getBoundingClientRect());
        labels.forEach((n, i) => {
          const b = boxes[i];
          if (b.left < 0 || b.right > innerWidth) found.push('はみ出し ' + n.textContent);
          if (n.scrollWidth > n.clientWidth) found.push('省略 ' + n.textContent);
          boxes.slice(0, i).forEach((a, j) => {
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) found.push('重なり ' + labels[j].textContent + ' と ' + n.textContent);
          });
        });
      }
      return found;
    });
    check('G 結果発表の札が読める ' + width + 'px', bad.length === 0, bad);
    check('G 横にはみ出さない ' + width + 'px', (await L.overflow(c)) <= 0);
    await L.shot(c, 'g-reveal-' + width);
  }

  // H. 番が戻ってきたときの入力欄
  {
    const { H, G, code, speaker } = await startGame(['あお', 'べに']);
    await G[speaker].page.fill('#hint-input', 'ふるい文字');
    const other = Object.keys(G).find((n) => n !== speaker);
    // 2人では片方が切れると交代できないので、もう1人が切れても足りるように、席だけを足しておく
    await L.rest('PUT', L.ROOMS + '/' + code + '/players/' + encodeURIComponent('みる'), { isHost: false, decided: false });
    await drop(G[speaker], code, speaker);
    await changeSpeaker(H, code, speaker);
    await online(G[speaker]);
    await waitRoom(code, (r) => !!r.players[speaker]);
    await drop(G[other], code, other);
    const back = await changeSpeaker(H, code, other);
    await L.waitVisible(G[speaker], '#hinting-speaker');
    check('H1 番が戻ってきたら、入力欄は空', back === speaker && (await G[speaker].page.inputValue('#hint-input')) === '', back);
    await G[speaker].page.fill('#hint-input', '書きかけ');
    await online(G[other]);
    await waitRoom(code, (r) => !!r.players[other]);
    await sleep(500);
    check('H2 同じ番のあいだは、書きかけの文字を消さない', (await G[speaker].page.inputValue('#hint-input')) === '書きかけ');
  }

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
