// よさマップ E2E その4: 2026-12-25 に直した不具合が、もどっていないか（ホスト・参加する人2人〈1人は 375×667〉）
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const node = (c, label) => c.page.locator(`#p-map g.mp-node.is-tap[aria-label="${label}"]`);
const pickYosa = (c, label) => c.page.locator('#p-genres .ym-genre', { hasText: label }).first().click();
const pickItem = (c, label) => c.page.locator('#p-items .ym-item', { hasText: label }).first().click();
const closePop = async (c) => { await c.page.click('#p-pop-close'); await c.page.waitForFunction(() => !document.querySelector('#p-pop').open); };
const itemsIn = (room, name, yid) => arr(room?.maps?.[name]?.items?.[yid]);
const pressedOf = (c, label) => c.page.evaluate((t) => [...document.querySelectorAll('#p-items .ym-item')].find((b) => b.textContent.includes(t))?.getAttribute('aria-pressed'), label);
async function waitRoom(code, test, timeout = 3000) {
  const until = Date.now() + timeout;
  let room = null;
  while (Date.now() < until) { room = await roomOf(code); if (room && test(room)) return room; await sleep(100); }
  return room;
}

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const mio = await L.newClient('mio', { viewport: { width: 375, height: 667 } });
  const sora = await L.newClient('sora', { viewport: { width: 1280, height: 720 } });
  const MIO = 'みお　あ'; // 全角の空白が入った名前
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(mio, MIO, code);
  await L.joinRoom(sora, 'そら', code);
  await L.waitText(host, '#lobbyPlayers', 'そら');

  // [proxy] 通信が切れた人を、ホストが端末なしの参加者に足したあと、本人が戻る → 本人と入れかわる
  await sora.page.evaluate(() => firebase.database().goOffline());
  await waitRoom(code, (r) => !r.players['そら']);
  await host.page.fill('#proxyName', 'そら');
  await host.page.click('#btnAddProxy');
  const p1 = await waitRoom(code, (r) => !!r.proxies?.['そら']);
  check('proxy: added while away', !!p1.proxies?.['そら'] && !p1.players['そら']);
  await sora.page.evaluate(() => firebase.database().goOnline());
  const p2 = await waitRoom(code, (r) => !!r.players['そら'], 6000);
  check('proxy: replaced by the person', !!p2.players['そら'] && !p2.proxies?.['そら'], [p2.players, p2.proxies]);
  await sleep(300);
  const lobbyNames = await host.page.evaluate(() => [...document.querySelectorAll('#lobbyPlayers li')].map((n) => n.textContent));
  check('proxy: name shown once', lobbyNames.filter((n) => n.includes('そら')).length === 1, lobbyNames);

  await L.finishAll(server);
})().catch((error) => { console.error(error); process.exit(1); });
