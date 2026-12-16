// ババ抜きの E2E その2: ホストは遊ばない＋8人（CPU 6）の並び・CPU だけの番が進む・ホストの画面に手札が出ない・
// 1280px と 375px の見た目・はみ出し。
const L = require('./lib.cjs');
const { check, sleep, roomOf, roomWhen, visible, waitScreen, waitText, overflow, table, humanMove } = L;
const game = (room) => (room && typeof room.game === 'string' ? JSON.parse(room.game) : null);

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host', { viewport: { width: 1280, height: 900 } });
  const g1 = await L.newClient('g1');
  const g2 = await L.newClient('g2', { viewport: { width: 375, height: 760 } });

  const code = await L.createRoom(host, 'すすめる人');
  await L.joinRoom(g1, 'あお', code);
  await L.joinRoom(g2, 'みどり', code);
  await host.page.uncheck('#hostPlays');
  await roomWhen(code, (r) => r.hostPlays === false);
  for (let k = 0; k < 7; k++) await host.page.click('#btnAddCpu').catch(() => {});
  const room0 = await roomWhen(code, (r) => r.cpus && Object.keys(r.cpus).length === 6);
  check('cpu capped at 8 players', Object.keys(room0.cpus).length === 6, room0.cpus);
  check('add cpu disabled at 8', !(await host.page.isEnabled('#btnAddCpu')));
  await waitText(g1, '#lobbyCount', '8人');
  await host.page.screenshot({ path: L.OUT + '/e2e2-lobby-host.png', fullPage: true });
  await g2.page.screenshot({ path: L.OUT + '/e2e2-lobby-375.png', fullPage: true });
  check('lobby 375 no overflow', (await overflow(g2)) <= 0);

  await host.page.click('#btnStartGame');
  await waitScreen(g1, 'game');
  let G = game(await roomOf(code));
  check('8 seats, host not seated', G.seats.length === 8 && !G.seats.some((x) => x.name === 'すすめる人'), G.seats.map((x) => x.name));
  check('host no hand', !(await visible(host, '#mine')));
  const tb = await table(host);
  check('host table shows 8', tb.length === 8, tb.length);

  // しばらく進める（人の番は引く。CPU の番はホストの画面が引く）
  const people = [{ name: 'あお', c: g1 }, { name: 'みどり', c: g2 }];
  const startSeq = G.s.seq;
  for (let k = 0; k < 120; k++) {
    G = game(await roomOf(code));
    if (G.s.over || G.s.seq - startSeq >= 14) break;
    const d = G.seats[G.s.turn];
    const p = people.find((x) => x.name === d.name);
    if (p && await visible(p.c, '#spread button.bb-card')) {
      const seq = G.s.seq;
      await humanMove(p.c);
      await roomWhen(code, (r) => game(r).s.seq !== seq, 5000);
    } else await sleep(300);
  }
  G = game(await roomOf(code));
  check('game progressed (cpu turns ran)', G.s.seq - startSeq >= 8 || G.s.over, G.s.seq - startSeq);
  check('cpu logs', G.log.some((x) => /CPU \dが/.test(x.text)), G.log.map((x) => x.text));
  await sleep(1200);
  await host.page.screenshot({ path: L.OUT + '/e2e2-game-host-1280.png', fullPage: false });
  await g2.page.screenshot({ path: L.OUT + '/e2e2-game-375.png', fullPage: false });
  await g1.page.screenshot({ path: L.OUT + '/e2e2-game-g1.png', fullPage: false });
  check('game 375 no overflow', (await overflow(g2)) <= 0, await overflow(g2));
  check('game 1280 no overflow', (await overflow(host)) <= 0);

  await host.page.click('#btnLeave');
  await waitScreen(g1, 'top');
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(2); });
