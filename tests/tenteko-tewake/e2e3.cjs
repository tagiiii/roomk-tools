// てんてこてわけ E2E その3（2026-12-21）: 通信が切れたまま仕上げた札
// 切れているあいだに次の回がはじまっていたら、つながっても書かない。同じ回のあいだに戻ったら、ちゃんと届く
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const doneOf = (room) => Object.values(room?.play?.done || {}).filter((x) => x != null).length;
// どちらかの作業台の札が仕上がるまで、2つとも進める（ゲージは早めに止める）
async function finishOne(c) {
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    const done = await c.page.evaluate(() => {
      if (document.querySelector('.tw-slot__result')) return true;
      ['#slot0', '#slot1'].forEach((id) => {
        const b = Array.from(document.querySelectorAll(id + ' button')).find((x) => !x.disabled && /^(tap|use|ask|skip|heat|stop|pick0)$/.test(x.dataset.kind));
        if (b) b.click();
      });
      return false;
    });
    if (done) return true;
    await sleep(120);
  }
  return false;
}
async function start(host, guest) {
  await host.page.waitForFunction(() => !document.querySelector('#btnStart').disabled);
  await host.page.click('#btnStart');
  await guest.page.waitForFunction(() => document.querySelector('#slot0 .tw-step'), null, { timeout: 15000 });
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const third = await L.newClient('third');
  host.page.on('dialog', (d) => d.accept().catch(() => {}));
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'あおい', code);
  await L.joinRoom(third, 'みどり', code);

  // 同じ回のあいだに戻る
  await start(host, guest);
  await guest.context.setOffline(true);
  check('A1 切れていても札を仕上げられる', await finishOne(guest));
  check('A2 切れている間は届かない', doneOf(await roomOf(code)) === 0);
  await guest.context.setOffline(false);
  await sleep(3000);
  check('A3 同じ回のあいだに戻ると届く', doneOf(await roomOf(code)) === 1, (await roomOf(code)).play);

  // 切れているあいだに、次の回がはじまる
  await guest.page.waitForFunction(() => !document.querySelector('.tw-slot__result') && document.querySelectorAll('#slot0 .tw-step, #slot1 .tw-step').length > 0, null, { timeout: 8000 });
  await guest.context.setOffline(true);
  check('B1 切れたまま、もう1まい仕上げる', await finishOne(guest));
  await host.page.click('#btnEndNow');
  await L.waitVisible(host, '#screen-result');
  await host.page.click('#btnAgain');
  await L.waitVisible(host, '#screen-lobby');
  await start(host, third);
  const before = await roomOf(code);
  await guest.context.setOffline(false);
  await sleep(3000);
  const after = await roomOf(code);
  check('B2 次の回になっている', after.game === before.game && after.game === 2, after.game);
  check('B3 前の回の札を、次の回に書かない', doneOf(before) === 0 && doneOf(after) === 0, after.play.done);
  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
