// ことばダッシュ！ E2E その4（2026-12-22）: 通信が切れているあいだに送ったこたえ
// 同じ回のあいだに戻ると届く。切れているあいだに次の回がはじまっていたら、つながっても書かない（次の回の当たりの数に入ってしまう）
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'あおい', code);
  await L.waitText(host, '#lobbyPlayers', 'あおい');
  // こたえる時間は決めない（途中で時間切れにしない）
  await rest('PATCH', `${L.ROOMS}/${code}/settings`, { limit: 0 });
  await host.page.click('#btnStart');
  await L.waitAnswerable(guest).catch(() => {});

  const answerOf = async () => (await roomOf(code)).answers?.[0]?.['あおい'] || null;
  const canAnswer = () => guest.page.waitForFunction(() => { const n = document.querySelector('#qPass'); return n && !n.disabled && n.getClientRects().length > 0; }, null, { timeout: 20000 });
  await canAnswer();
  await guest.context.setOffline(true);
  await L.answerNow(guest, code, 'right');
  await sleep(500);
  check('A1 切れている間は届かない', (await answerOf()) === null);
  await guest.context.setOffline(false);
  await sleep(3000);
  check('A2 同じ回のあいだに戻ると届く', (await answerOf())?.ok === true, await answerOf());

  // もう一度はじめて、切れているあいだに、次の回がはじまる
  const again = async () => {
    await rest('PATCH', `${L.ROOMS}/${code}`, { status: 'waiting', qs: null, q: null, inRound: null, answers: null, hits: null });
    await L.waitVisible(host, '#screen-lobby');
    await host.page.click('#btnStart');
    await L.waitVisible(host, '#screen-q');
  };
  await again();
  await canAnswer();
  await guest.context.setOffline(true);
  await L.answerNow(guest, code, 'right');
  await again();
  const game = (await roomOf(code)).game;
  await guest.context.setOffline(false);
  await sleep(3000);
  const room = await roomOf(code);
  check('B1 次の回になっている', room.game === game && game === 3 && room.q.idx === 0, room.game);
  check('B2 前の回のこたえを、次の回に書かない', (await answerOf()) === null, await answerOf());
  check('B3 参加者は在室に戻る', !!room.players['あおい']);
  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
