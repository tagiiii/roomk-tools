// ババ抜きの E2E その3: 番になったら引くカードが見える所に来る・ホストの通信が切れてもどると考える時間がはじめから・まかせている間は自分の番の合図を出さない・選んで読み込み直すと続きから・「自分でやる」は選び直し・まぜても引いたカードが光る。
// 手札と番は game を REST で直接入れて作る。
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, roomWhen, visible, waitScreen, waitText } = L;
const game = (room) => (room && typeof room.game === 'string' ? JSON.parse(room.game) : null);

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 667 } });
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'げすと', code);
  await host.page.click('.bb-seg__opt:has(input[value="60"])');
  await roomWhen(code, (r) => r.settings?.time?.limit === 60);
  await host.page.click('#btnStartGame');
  await waitScreen(guest, 'game');
  const base = game(await roomOf(code));
  const gi = base.seats.findIndex((x) => x.name === 'げすと');
  let seq = 100;
  // turn の人の番にする（gHand: 参加者の手札、hHand: ホストの手札）
  const put = async (turn, gHand, hHand, over = {}) => {
    seq += 1;
    const hands = gi === 0 ? [gHand, hHand] : [hHand, gHand];
    const G = {
      ...base, auto: {}, timeouts: {}, deadline: Date.now() + 60000, ...over,
      s: { n: 2, hands, done: [false, false], places: [], turn, seq, over: false, loser: -1, mix: [0, 0], last: { kind: 'draw', by: 1 - turn, from: turn, pos: 0, card: 'S13', pair: null, at: 0, done: [], joker: false } },
    };
    await rest('PUT', L.ROOMS + '/' + code + '/game', JSON.stringify(G));
    await sleep(500);
  };
  const G4 = ['S1', 'S2', 'S3', 'S4', 'S5'];
  const H4 = ['H6', 'H7', 'X', 'H9'];

  const many = (suit, n) => Array.from({ length: n }, (_, k) => suit + (k + 1));
  await put(1 - gi, many('S', 10), [...many('H', 10), 'X']);
  await guest.page.evaluate(() => window.scrollTo(0, 0));
  await put(gi, many('S', 10), [...many('H', 10), 'X']);
  await sleep(700);
  const seen = await guest.page.$$eval('#spread button', (xs) => xs.map((b) => {
    const r = b.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * 0.8);
    return !!at && b.contains(at);
  }));
  check('cards to draw are visible at turn start', seen.length === 11 && seen.every(Boolean), seen);
  await put(gi, G4, H4);
  const url = host.page.url();
  await host.page.goto('about:blank');
  await L.waitVisible(guest, '#hostOffOverlay');
  const old = game(await roomOf(code));
  await rest('PUT', L.ROOMS + '/' + code + '/game', JSON.stringify({ ...old, deadline: Date.now() - 1000 }));
  await host.page.goto(url);
  await waitScreen(host, 'game');
  await sleep(1500);
  const back = game(await roomOf(code));
  check('host back: no time-up', back.s.seq === old.s.seq && !Object.keys(back.timeouts).length, [back.s.seq, back.timeouts]);
  check('host back: clock restarted', back.deadline > Date.now() + 40000, back.deadline - Date.now());
  check('host back: overlay closed', !(await visible(guest, '#hostOffOverlay')));
  await put(gi, G4, H4, { auto: { 'p:げすと': true } });
  await waitText(guest, '#gameStatus', 'CPUが代わりに引くよ');
  check('auto: no my-turn mark', !(await visible(guest, '#myTurnMark')) && !(await guest.page.title()).startsWith('●'));
  await put(gi, G4, H4);
  await guest.page.click('#spread button >> nth=3');
  await roomWhen(code, (r) => r.aim?.pos === 3);
  await guest.page.reload();
  await waitScreen(guest, 'game');
  await sleep(500);
  check('reload keeps pick', (await visible(guest, '#spread .is-aim')) && (await visible(guest, '#btnDraw')));
  await guest.page.click('#spread button >> nth=3');
  await roomWhen(code, (r) => game(r).s.turn !== gi);
  check('reload then press again draws', game(await roomOf(code)).s.last.card === 'H9');
  await put(gi, G4, H4, { auto: { 'p:げすと': true } });
  await guest.page.waitForSelector('#spread .is-aim');
  await guest.page.click('#btnSelf');
  await guest.page.waitForSelector('#spread button');
  check('take back clears cpu pick', !(await visible(guest, '#spread .is-aim')) && !(await visible(guest, '#btnDraw')));
  await put(gi, G4, H4);
  await guest.page.click('#spread button >> nth=3');
  await guest.page.click('#btnDraw');
  await roomWhen(code, (r) => game(r).s.turn !== gi);
  for (let k = 0; k < 4; k++) {
    const mix = game(await roomOf(code)).s.mix[gi];
    await guest.page.click('#btnMix');
    await roomWhen(code, (r) => game(r).s.mix[gi] > mix);
    await sleep(100);
    const glow = await guest.page.$$eval('#hand .is-got', (xs) => xs.map((x) => x.getAttribute('aria-label')));
    check('drawn card still marked after mix ' + k, glow.length === 1 && glow[0] === '♥9', glow);
  }

  await host.page.click('#btnLeave');
  await waitScreen(guest, 'top');
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(2); });
