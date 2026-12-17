// 英語いろならべ E2E その2: 見つける・しわけ箱・へんてこ文を2台で、メンターの切断と期限切れ、期限切れのルームへの参加
const L = require('./lib.cjs');
const path = require('path');
const { check, sleep } = L;

(async () => {
  const server = await L.startServer();
  check('rules loaded', await L.loadRules(path.join(__dirname, '../../database.rules.json')));
  await L.launch();

  const host = await L.newClient('host');
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(host);
  await L.joinRoom(guest, code);
  await L.waitText(host, '#hostWait', 'つながっている');

  // ── 見つける（段階2）: こどもがふだをドラッグして置く ──
  await host.page.click('[data-stage="2"]');
  await host.page.click('[data-go="find"]');
  await L.waitScreen(guest, 'find');
  let room = await L.roomOf(code);
  const f = room.game.find;
  const chunks = Object.values(f.chunks);
  const cards = Object.values(f.cards);
  for (let i = 0; i < cards.length; i++) {
    room = await L.roomOf(code);
    const g = room.game.find;
    const tray = Object.values(g.tray || {});
    const seats = Object.values(g.seats);
    const n = tray[0];
    const k = chunks.findIndex((c, j) => c.role === cards[n].role && Number(seats[j]) < 0);
    await L.drag(guest, '#findTray .is-token', `#findChunks [data-drop="seat:${k}"]`);
    await L.roomWhen(code, (r) => Number(Object.values(r.game.find.seats)[k]) === n);
  }
  await host.page.waitForFunction(() => document.getElementById('screen-find').classList.contains('is-done'));
  await guest.page.waitForFunction(() => document.getElementById('screen-find').classList.contains('is-done'));
  check('find: done on both', true);
  check('find: guest 375 no overflow', (await L.overflow(guest)) <= 0, await L.overflow(guest));

  // ── しわけ箱: こどもが3つ箱へ、メンターが「たしかめる」 ──
  await host.page.click('[data-back]:visible');
  await host.page.click('[data-go="sort"]');
  await L.waitScreen(guest, 'sort');
  const seatsOf = await guest.page.evaluate(() => window.IroGame.stageOf(2).sortWords.map((w) => w.seat));
  for (let i = 0; i < 3; i++) {
    room = await L.roomOf(code);
    const s = room.game.sort;
    const words = Object.values(s.words);
    const placed = Object.values(s.placed || {});
    const w = words.find((x) => !placed[x]);
    await L.drag(guest, '#sortTray .is-card', `#sortBoxes [data-drop="${seatsOf[w]}"]`);
    await L.roomWhen(code, (r) => Object.values(r.game.sort.placed)[w] === seatsOf[w]);
  }
  await host.page.click('#btnSortCheck');
  await guest.page.waitForFunction(() => document.querySelectorAll('#sortBoxes .is-card.is-ok').length === 3);
  check('sort: 3 words colored on guest', true);

  // ── へんてこ文: こどもが「おまかせ」、メンターが「めくる」 ──
  await host.page.click('[data-back]:visible');
  await host.page.click('[data-go="henteko"]');
  await L.waitScreen(guest, 'henteko');
  const autos = guest.page.locator('#hkSeats button:text-is("おまかせ")');
  const nAuto = await autos.count();
  for (let i = 0; i < nAuto; i++) {
    await autos.nth(i).click();
    await L.roomWhen(code, (r) => Object.values(r.game.hk.picks).filter((v) => v >= 0).length >= i + 1);
  }
  await host.page.waitForFunction(() => !document.getElementById('btnHkReveal').disabled);
  await host.page.click('#btnHkReveal');
  await L.waitVisible(guest, '#hkResult');
  const hs = await L.text(host, '#hkSentence');
  check('henteko: same sentence on both', hs && hs === (await L.text(guest, '#hkSentence')), hs);

  // ── メンターの切断: こどもの画面に待つお知らせ → 2分で期限切れ → ルームを消して1台の画面へ ──
  host.offlineOk = true;
  await host.context.setOffline(true);
  room = await L.roomWhen(code, (r) => r.hostConnected === false, 120000);
  check('host offline detected by server', room && room.hostConnected === false && room.hostDisconnectedAt > 0);
  await L.waitVisible(guest, '#hostGone', 10000);
  check('guest: host-gone notice', (await L.text(guest, '#hostGoneTitle')).includes('戻るのを待って'));
  check('guest: notice is a dialog', await guest.page.evaluate(() => document.getElementById('hostGone').getAttribute('role') === 'dialog'));
  await guest.page.screenshot({ path: path.join(L.OUT, 'guest-host-gone.png') });
  // 2分たったことにする（切れた時刻を前へずらす）
  await L.rest('PATCH', `${L.ROOMS}/${code}`, { hostDisconnectedAt: Date.now() - 3 * 60 * 1000 });
  room = await L.roomWhen(code, (r) => r === null, 15000);
  check('expired room removed by guest', room === null, room);
  await guest.page.waitForFunction(() => document.body.dataset.role === 'solo', null, { timeout: 8000 });
  await L.waitHidden(guest, '#hostGone');
  check('guest: back to solo, notice hidden', true);
  await host.context.setOffline(false);

  // ── 期限切れのルームに参加しようとすると、消して「見つからない」 ──
  await L.rest('PUT', `${L.ROOMS}/QQQQ22`, { status: 'playing', hostUid: 'x', hostConnected: false, hostDisconnectedAt: Date.now() - 5 * 60 * 1000, game: { stage: 1 } });
  const late = await L.newClient('late');
  await L.open(late, '?room=QQQQ22');
  await L.waitVisible(late, '#connectJoin');
  await late.page.click('#btnJoin');
  await L.waitText(late, '#joinError', '見つからない', 15000);
  room = await L.roomWhen('QQQQ22', (r) => r === null);
  check('join: expired room removed', room === null, room);

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
