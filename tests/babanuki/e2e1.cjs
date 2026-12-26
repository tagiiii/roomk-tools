// ババ抜きの E2E その1: 作成・参加・CPU・配る・選ぶ（みんなに見える）・引く・まぜる・ぬけた人の番は CPU・入りなおし・
// 読み込み直し・時間切れ・最後まで・結果・もう一回・375px・ルームを閉じる。
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, roomWhen, text, visible, waitVisible, waitScreen, waitText, waitToast, overflow, stats, waitStats, table, handOf, logText, isOver, humanMove } = L;

const game = (room) => (room && typeof room.game === 'string' ? JSON.parse(room.game) : null);
const seatIdx = (G, name) => G.seats.findIndex((x) => x.name === name);

// みんなの画面で、人の番なら引く（CPU はホストの画面が引く）。終わるまで
async function playOut(code, people, limit = 400) {
  for (let k = 0; k < limit; k++) {
    const room = await roomOf(code);
    const G = game(room);
    if (!G || G.s.over) return G;
    const drawer = G.seats[G.s.turn];
    const c = people.find((p) => p.name === drawer.name && !drawer.cpu);
    if (c && await visible(c.client, '#spread button.bb-card')) {
      const seq = G.s.seq;
      await humanMove(c.client, k % 2 ? 'button' : 'twice');
      await roomWhen(code, (r) => game(r).s.seq !== seq || game(r).s.over, 5000);
    } else {
      await sleep(250);
    }
  }
  return game(await roomOf(code));
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const watch = await L.newClient('watch');

  // ── 作成・参加 ──
  const code = await L.createRoom(host, 'ホスト');
  check('room code', /^[A-HJ-NP-Z2-9]{6}$/.test(code), code);
  check('stats room-create', await waitStats(host, 'room-create', 1));
  await L.joinRoom(guest, 'ゲスト', code);
  let room = await roomWhen(code, (r) => r.players && r.players['ゲスト']);
  check('guest in room', !!room.players['ゲスト']);
  // 同じ名前・CPU ではじまる名前は入れない
  const dup = await L.newClient('dup');
  await L.open(dup, '?room=' + code);
  await waitScreen(dup, 'join');
  await dup.page.fill('#guestName', 'ゲスト');
  await dup.page.click('#btnJoinRoom');
  await waitText(dup, '#joinError', '使われている');
  await dup.page.fill('#guestName', 'CPUくん');
  await dup.page.click('#btnJoinRoom');
  await waitText(dup, '#joinError', 'CPU');
  await dup.context.close();
  L.clients.splice(L.clients.indexOf(dup), 1);

  // 2人からはじめられる。CPU を足す
  check('start enabled with 2', await host.page.isEnabled('#btnStartGame'));
  await host.page.click('#btnAddCpu');
  room = await roomWhen(code, (r) => r.cpus && Object.keys(r.cpus).length === 1);
  check('cpu added', !!room.cpus);
  await waitText(guest, '#lobbyPeople', 'CPU 1');
  check('guest sees rules view', await visible(guest, '#lobbyRulesView'));
  check('guest no start', !(await visible(guest, '#btnStartGame')));

  // みんなにみせる画面
  await L.open(watch, '?watch=' + code);
  await waitScreen(watch, 'lobby');
  check('watch join info', (await text(watch, '#lobbyJoinCode')) === code);

  // ── 配る ──
  await host.page.click('#btnStartGame');
  await waitScreen(host, 'game');
  await waitScreen(guest, 'game');
  await waitScreen(watch, 'game');
  room = await roomOf(code);
  let G = game(room);
  check('3 seats', G.seats.length === 3, G.seats);
  const total = G.s.hands.reduce((a, h) => a + h.length, 0);
  check('53 cards accounted (odd = joker left)', (53 - total) % 2 === 0 && G.s.hands.flat().filter((x) => x === 'X').length === 1, total);
  check('no pairs in any hand', G.s.hands.every((h) => {
    const r = h.filter((c) => c !== 'X').map((c) => c.slice(1));
    return new Set(r).size === r.length;
  }));
  check('stats start', await waitStats(host, 'start', 1));
  check('stats players-3', await waitStats(host, 'players-3', 1));
  const gi = seatIdx(G, 'ゲスト');
  const gHand = await handOf(guest);
  check('guest hand = own hand', gHand.length === G.s.hands[gi].length, [gHand.length, G.s.hands[gi].length]);
  check('watch has no hand', !(await visible(watch, '#mine')));
  const tb = await table(watch);
  check('watch table counts', tb.every((s) => s.count === G.s.hands[seatIdx(G, s.name)].length), tb);
  check('one turn and one target', tb.filter((s) => s.turn).length === 1 && tb.filter((s) => s.target).length === 1, tb);
  check('log start', (await logText(host)).includes('配ったよ'));

  // ── 人の番になるまで待つ（CPU は引く）→ 選ぶ・みんなに見える ──
  const people = [{ name: 'ホスト', client: host }, { name: 'ゲスト', client: guest }];
  let drawerC = null;
  for (let k = 0; k < 40 && !drawerC; k++) {
    G = game(await roomOf(code));
    const d = G.seats[G.s.turn];
    const tgt = G.seats[(() => { for (let j = 1; j <= 3; j++) { const x = (G.s.turn + j) % 3; if (!G.s.done[x]) return x; } return -1; })()];
    if (!d.cpu && !tgt.cpu) drawerC = people.find((p) => p.name === d.name);
    else if (!d.cpu && tgt.cpu) {
      // ほかの人の手札から引く場面でもいい（まぜるの確かめは、相手が人のときだけ）
      const c = people.find((p) => p.name === d.name);
      await waitVisible(c.client, '#spread button.bb-card');
      const seq = G.s.seq;
      await humanMove(c.client);
      await roomWhen(code, (r) => game(r).s.seq !== seq, 5000);
    } else await sleep(400);
  }
  check('found a human-to-human draw', !!drawerC);
  if (drawerC) {
    const targetC = people.find((p) => p !== drawerC);
    await waitVisible(drawerC.client, '#spread button.bb-card');
    G = game(await roomOf(code));
    const ti = seatIdx(G, targetC.name);
    const nBacks = await drawerC.client.page.$$eval('#spread button.bb-card', (xs) => xs.length);
    check('spread = target hand count', nBacks === G.s.hands[ti].length, [nBacks, G.s.hands[ti].length]);
    check('drawer status', (await text(drawerC.client, '#gameStatus')).includes('あなたが引く番'));
    check('target status', (await text(targetC.client, '#gameStatus')).includes('あなたのカードを選んでいる'));
    check('target cannot pick', (await targetC.client.page.$$eval('#spread button', (xs) => xs.length)) === 0);
    await drawerC.client.page.click('#spread button.bb-card >> nth=0');
    room = await roomWhen(code, (r) => r.aim && r.aim.pos === 0);
    check('aim written', room.aim && room.aim.pos === 0 && room.aim.seq === G.s.seq, room.aim);
    await watch.page.waitForSelector('#spread .bb-card.is-aim');
    check('watch sees aim at 0', await watch.page.$eval('#spread', (x) => [...x.children].findIndex((n) => n.classList.contains('is-aim'))) === 0);
    await targetC.client.page.waitForSelector('#hand .bb-card.is-aimed');
    check('target sees own aimed card at 0', await targetC.client.page.$eval('#hand', (x) => [...x.children].findIndex((n) => n.classList.contains('is-aimed'))) === 0);
    check('draw button shown after pick', await visible(drawerC.client, '#btnDraw'));
    // 選びなおし
    if (nBacks > 1) {
      await drawerC.client.page.click('#spread button.bb-card >> nth=1');
      await roomWhen(code, (r) => r.aim && r.aim.pos === 1);
      await targetC.client.page.waitForFunction(() => [...document.querySelectorAll('#hand .bb-card')].findIndex((n) => n.classList.contains('is-aimed')) === 1);
      check('re-aim reached target', true);
    }
    // ── まぜる: 選んでいるあいだに相手がまぜたら、古い並びでは引けない ──
    if (nBacks > 1) {
      const before = game(await roomOf(code)).s.mix[ti];
      await targetC.client.page.click('#btnMix');
      await roomWhen(code, (r) => game(r).s.mix[ti] === before + 1);
      check('mix counted', game(await roomOf(code)).s.mix[ti] === before + 1);
      await watch.page.waitForFunction(() => !document.querySelector('#spread .is-aim'));
      check('aim cleared on mix (watch)', true);
      // 引く人の画面は選びかけが消える（もう一度選ぶ）
      await drawerC.client.page.waitForFunction(() => !document.querySelector('#spread .is-aim'));
      check('drawer pick cleared on mix', !(await visible(drawerC.client, '#btnDraw')));
    }
    // ── 引く ──
    const seq = game(await roomOf(code)).s.seq;
    const tHandBefore = game(await roomOf(code)).s.hands[ti].slice();
    await drawerC.client.page.click('#spread button.bb-card >> nth=0');
    await drawerC.client.page.click('#btnDraw');
    room = await roomWhen(code, (r) => game(r).s.seq === seq + 1);
    G = game(room);
    const last = G.s.last;
    check('drew from target pos 0', last.kind === 'draw' && last.from === ti && last.card === tHandBefore[0], last);
    await waitVisible(drawerC.client, '#gotNote');
    const dn = await text(drawerC.client, '#gotNote');
    check('drawer private note has card', dn.includes('を引いた'), dn);
    await waitVisible(targetC.client, '#gotNote');
    check('target private note', (await text(targetC.client, '#gotNote')).includes('を引かれた'));
    check('watch no private note', !(await visible(watch, '#gotNote')));
    // みんなに見えるできごとに、そろわなかったカードは書かない
    const lg = await logText(watch);
    const cardLabel = (c) => (c === 'X' ? 'ジョーカー' : { S: '♠', H: '♥', D: '♦', C: '♣' }[c[0]] + ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[Number(c.slice(1))] || c.slice(1)));
    if (!last.pair) check('log hides drawn card', !lg.split('\n').pop().includes(cardLabel(last.card)), lg);
    else check('log shows pair', lg.includes(cardLabel(last.pair[0])), lg);
    check('aim gone after draw', !room.aim || room.aim.seq !== G.s.seq || !(await watch.page.$('#spread .is-aim')));
  }

  // ── 読み込み直し（ゲスト）──
  await guest.page.reload();
  await waitScreen(guest, 'game', 12000);
  check('guest back after reload', (await handOf(guest)).length === game(await roomOf(code)).s.hands[gi].length);

  // ── 退出した人の番は CPU が代わり → 同じ名前で入りなおすと自分で ──
  await guest.page.click('#btnLeave');
  await waitScreen(guest, 'top');
  room = await roomWhen(code, (r) => !r.players['ゲスト']);
  // ゲストの番が来て CPU が代わりに引くまで（ホストの番は人が引く）
  let cpuDrew = false;
  for (let k = 0; k < 80 && !cpuDrew; k++) {
    G = game(await roomOf(code));
    if (G.s.over) break;
    if (G.log.some((x) => x.text.includes('ゲスト（CPUが代わり）'))) { cpuDrew = true; break; }
    if (G.seats[G.s.turn].name === 'ホスト' && await visible(host, '#spread button.bb-card')) {
      const seq = G.s.seq;
      await humanMove(host);
      await roomWhen(code, (r) => game(r).s.seq !== seq, 5000);
    } else await sleep(300);
  }
  G = game(await roomOf(code));
  check('away guest played by CPU (or game over)', cpuDrew || G.s.over, G.log.map((x) => x.text));
  check('log says away', G.log.some((x) => x.text.includes('ゲストの通信が切れた')) || G.s.over);
  if (!G.s.over) {
    await L.joinRoom(guest, 'ゲスト', code, 'game');
    check('rejoined to seat', (await handOf(guest)).length === game(await roomOf(code)).s.hands[gi].length || game(await roomOf(code)).s.done[gi]);
    await roomWhen(code, (r) => game(r).log.some((x) => x.text.includes('ゲストがもどってきた')), 6000);
    check('log back', game(await roomOf(code)).log.some((x) => x.text.includes('ゲストがもどってきた')));
  }

  // ── 最後まで ──
  G = await playOut(code, people);
  check('game over', G.s.over, G.s);
  check('places = 3', G.s.places.length === 3, G.s.places);
  check('loser holds only joker', G.s.loser >= 0 && G.s.hands[G.s.loser].length === 1 && G.s.hands[G.s.loser][0] === 'X', G.s.hands);
  await waitVisible(host, '#result');
  await waitVisible(watch, '#result');
  const items = await host.page.$$eval('#resultList li', (xs) => xs.length);
  check('result lists 2 finishers', items === 2, items);
  check('result last joker', (await text(watch, '#resultLast')).includes('ジョーカー'));
  // 数えるのは、最後のカードを引いた端末（ホストのことも、ゲストのこともある）
  const finishes = async () => (await stats(host, 'finish')) + (await stats(guest, 'finish'));
  for (let k = 0; k < 60 && (await finishes()) < 1; k++) await sleep(50);
  check('stats finish', (await finishes()) === 1, await finishes());
  check('guest waits', await visible(guest, '#resultWait'));

  // ── もう一回（席をまぜる・はじめに引く人は前の回の次の人）──
  const oldIds = G.seats.map((x) => x.id);
  const nextId = oldIds[((G.first || 0) + 1) % oldIds.length];
  const ring = (ids) => { const k = ids.indexOf(oldIds[0]); return ids.slice(k).concat(ids.slice(0, k)).join('|'); };
  await host.page.click('#btnAgain');
  room = await roomWhen(code, (r) => Number(r.round) === 2);
  G = game(room);
  const newIds = G.seats.map((x) => x.id);
  check('round 2', Number(room.round) === 2);
  check('same people, seats shuffled', newIds.slice().sort().join('|') === oldIds.slice().sort().join('|') && ring(newIds) !== ring(oldIds), [oldIds, newIds]);
  check('first is the next person of last round', G.seats[G.first].id === nextId, [nextId, G.first, newIds]);
  check('log says seats shuffled', G.log.some((x) => x.text.includes('席をまぜたよ')), G.log);
  check('stats again', await waitStats(host, 'again', 1));
  await waitScreen(guest, 'game');
  check('result hidden in round 2', !(await isOver(guest)));

  // ── 時間切れ: 待合室で 15秒にして、締め切りを REST で早送り ──
  await host.page.click('#btnStop');
  await waitScreen(host, 'lobby');
  await host.page.check('input[name="time-limit"][value="15"]');
  await roomWhen(code, (r) => r.settings && r.settings.time && r.settings.time.limit === 15);
  await waitText(guest, '#lobbyRulesView', '15秒');
  // CPU を外して2人に（人の番がすぐ来る）
  await host.page.click('#lobbyPeople .bb-person__del');
  await roomWhen(code, (r) => !r.cpus || !Object.keys(r.cpus).length);
  await host.page.click('#btnStartGame');
  await waitScreen(guest, 'game');
  for (let n = 1; n <= 2; n++) {
    room = await roomOf(code);
    G = game(room);
    if (G.s.over) break;
    const who = G.seats[G.s.turn].name;
    const c = who === 'ホスト' ? host : guest;
    await waitVisible(c, '#timer');
    G.deadline = Date.now() - 1000;
    await rest('PUT', L.ROOMS + '/' + code + '/game', JSON.stringify(G));
    room = await roomWhen(code, (r) => game(r).s.seq !== G.s.seq || game(r).s.over, 6000);
    check('timeout drew ' + n, game(room).log.some((x) => x.text.includes('時間切れ。')), game(room).log.map((x) => x.text));
    // 同じ人の次の番を作るために、相手の番を進める
    let G2 = game(room);
    if (!G2.s.over && G2.seats[G2.s.turn].name !== who) {
      const oc = who === 'ホスト' ? guest : host;
      await waitVisible(oc, '#spread button.bb-card');
      const seq = G2.s.seq;
      await humanMove(oc);
      room = await roomWhen(code, (r) => game(r).s.seq !== seq, 5000);
    }
    if (n === 2) {
      G2 = game(await roomOf(code));
      const id = G2.seats.find((x) => x.name === who).id;
      check('auto after 2 timeouts', !!G2.auto[id] || G2.s.over, G2.auto);
      if (G2.auto[id] && !G2.s.over) {
        await waitVisible(c, '#autoBanner');
        await c.page.click('#btnSelf');
        room = await roomWhen(code, (r) => !game(r).auto[id]);
        check('take back', !game(room).auto[id]);
      }
    }
  }

  // ── 375px ──
  await guest.page.setViewportSize({ width: 375, height: 760 });
  await sleep(300);
  check('375 no overflow', (await overflow(guest)) <= 0, await overflow(guest));
  await guest.page.screenshot({ path: L.OUT + '/e2e1-375.png', fullPage: false });
  await host.page.screenshot({ path: L.OUT + '/e2e1-host.png', fullPage: true });
  await watch.page.screenshot({ path: L.OUT + '/e2e1-watch.png', fullPage: false });

  // ── ルームを閉じる ──
  await host.page.click('#btnLeave');
  await waitScreen(host, 'top');
  await waitScreen(guest, 'top');
  await waitScreen(watch, 'watch-end');
  check('room removed', (await roomOf(code)) === null);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(2); });
