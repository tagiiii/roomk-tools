// ことばひろい E2E その2（2026-12-22）: 通信が切れているあいだに送った言葉
// 同じ回のあいだに戻ると届く。切れているあいだに次の回がはじまっていたら、つながっても書かない（次の回のボードに、前の問題の言葉が入ってしまう）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'kotoba-hiroi', 'data.js'), 'utf8'), ctx);
const PUZ = Object.fromEntries(ctx.window.KOTOBA_HIROI_PUZZLES.map((p) => [p.id, p]));

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'あおい', code);
  await L.waitText(host, '#lobbyPlayers', 'あおい');
  await host.page.click('#btnStart');
  await L.waitVisible(guest, '#screen-play');

  const makeWord = async () => {
    const room = await roomOf(code);
    const word = PUZ[room.order[0]].answers[0];
    for (const ch of Array.from(word)) await guest.page.locator('#pTiles button:not([disabled])', { hasText: ch }).first().click();
    await guest.page.click('#btnSubmit');
    await sleep(500);
    return word;
  };
  const wordsOf = (room) => ['found', 'extra', 'pending'].flatMap((k) => Object.keys(room[k]?.[0] || {}));

  await guest.context.setOffline(true);
  const first = await makeWord();
  check('A1 切れている間は届かない', wordsOf(await roomOf(code)).length === 0);
  await guest.context.setOffline(false);
  await sleep(3000);
  check('A2 同じ回のあいだに戻ると届く', wordsOf(await roomOf(code)).join() === first, await roomOf(code).then(wordsOf));

  // 切れているあいだに、次の回がはじまる
  const again = async () => {
    await rest('PATCH', `${L.ROOMS}/${code}`, { status: 'waiting', order: null, q: null, found: null, pending: null, extra: null, hints: null });
    await L.waitVisible(host, '#screen-lobby');
    await host.page.click('#btnStart');
    await L.waitVisible(host, '#screen-play');
  };
  await again();
  await guest.page.waitForFunction(() => document.querySelectorAll('#pTiles button:not([disabled])').length > 0);
  await sleep(500);
  await guest.context.setOffline(true);
  await makeWord();
  await again();
  await guest.context.setOffline(false);
  await sleep(3000);
  const room = await roomOf(code);
  check('B1 次の回になっている', room.game === 3 && room.q.idx === 0, room.game);
  check('B2 前の回の言葉を、次の回に書かない', wordsOf(room).length === 0, wordsOf(room));
  check('B3 参加者は在室に戻る', !!room.players['あおい']);
  check('B4 前の回の言葉の知らせを出さない', !/見つけた|見つかっている|たしかめ/.test((await L.text(guest, '#pFeedback')) || ''), await L.text(guest, '#pFeedback'));
  // 戻ったあとは、ふつうに送れる
  const word = await makeWord();
  check('B5 戻ったあとの言葉は届く', wordsOf(await roomOf(code)).join() === word, wordsOf(await roomOf(code)));
  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
