// てんてこてわけ E2E その3（2026-12-21）: 通信が切れたまま仕上げた札
// 切れているあいだに次の回がはじまっていたら、つながっても書かない。同じ回のあいだに戻ったら、ちゃんと届く
// 届くときに、切れているあいだに進んだ、ほかの人の札を消さない。仕上げた札は、届くまでのあいだに、もう一度作業台に入らない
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
  // 作業台は2つあるので、2まいが同時に仕上がることもある
  check('A3 同じ回のあいだに戻ると届く', doneOf(await roomOf(code)) >= 1, (await roomOf(code)).play);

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
  // 切れているあいだに、たのまれたものを「わたす」・札を仕上げる。そのあいだに、みどりも進める
  await host.page.click('#btnEndNow');
  await L.waitVisible(host, '#screen-result');
  await host.page.click('#btnAgain');
  await L.waitVisible(host, '#screen-lobby');
  await guest.page.waitForFunction(() => !document.querySelector('#screen-lobby').hidden);
  await start(host, guest);
  await third.page.waitForFunction(() => document.querySelector('#slot0 .tw-step'), null, { timeout: 15000 });
  const item = await guest.page.evaluate((play) => { // あおいが持っている道具
    const theme = window.TENTEKO_TEWAKE_DATA.themes.find((t) => t.id === play.theme);
    const owners = window.TentekoEngine.itemOwners(theme, play.seed, play.seats);
    return Object.keys(owners).find((k) => owners[k] === 'あおい');
  }, (await roomOf(code)).play);
  await L.rest('PUT', `${L.ROOMS}/${code}/play/asks/99_0`, { from: 'みどり', to: 'あおい', item, at: Date.now() });
  await L.waitVisible(guest, '.tw-ask__btn');
  await guest.context.setOffline(true);
  await guest.page.evaluate(() => { // 作業台に入った札の番号を、ずっと書きとめる
    window.__sigs = [];
    setInterval(() => ['slot0', 'slot1'].forEach((id) => { const sig = document.getElementById(id).dataset.sig; if (!window.__sigs.includes(sig)) window.__sigs.push(sig); }), 20);
    document.querySelector('.tw-ask__btn').click();
  });
  check('C1 切れていても、わたす・仕上げるを押せる', await finishOne(guest));
  await sleep(100);
  const late = await guest.page.evaluate(() => window.__sigs.map((x) => (x.match(/^done\|(\d+)$/) || [])[1]).filter(Boolean));
  await finishOne(third);
  await third.page.waitForFunction(() => ['slot0', 'slot1'].every((id) => /^\d/.test(document.getElementById(id).dataset.sig)), null, { timeout: 8000 }); // つぎの札も取った
  const { play: ahead } = await roomOf(code);
  await guest.page.evaluate(() => { window.__sigs = []; });
  await guest.context.setOffline(false);
  const arrived = await (async () => { for (let k = 0; k < 80; k += 1) { const { play } = await roomOf(code); if (late.every((t) => play.done?.[t] != null)) return true; await sleep(100); } return false; })();
  await sleep(1500);
  const { play: later } = await roomOf(code);
  check('C2 切れているあいだに仕上げた札・わたしたものが届く', late.length > 0 && arrived && later.asks?.['99_0']?.ok === true, { late, done: later.done, asks: later.asks });
  // あおいが取ったままの札は、いないあいだに、ほかの人が引きつぐことがある
  const lost = (key) => Object.entries(ahead[key] || {}).filter(([t, v]) => v != null && v !== 'あおい' && later[key]?.[t] !== v);
  check('C3 そのあいだに、みどりが仕上げた札・取った札は消えない', lost('done').length === 0 && lost('claim').length === 0, { done: lost('done'), claim: lost('claim') });
  const again = await guest.page.evaluate(() => window.__sigs.filter((x) => /^\d/.test(x)));
  check('C4 仕上げた札が、もう一度作業台に入ることはない', again.length > 0 && !again.some((x) => late.includes(x.split('|')[0])), { late, again });
  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
