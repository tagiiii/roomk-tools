// 好きなものマップ E2E その6: 送っているさいちゅうの編集（2026-12-24）
// ホストの送信を遅らせておき、送信が確定する前に本人とホストの両方が編集しても、どちらの分も消えないことを確かめる
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const itemsOf = (r, name, gid) => arr(r?.maps?.[name]?.items?.[gid]);
const leaves = (c, box = '#p-map') => c.page.evaluate((b) => [...document.querySelectorAll(`${b} .mp-node--leaf .mp-leaf__text`)].map((n) => n.textContent), box);
// 続けて押す場面は、待ち時間の入らない形で押す
const tap = (c, sel, label) => c.page.evaluate(([s, t]) => [...document.querySelectorAll(s)].find((n) => (n.getAttribute('aria-label') || n.textContent).includes(t)).dispatchEvent(new MouseEvent('click', { bubbles: true })), [sel, label]);
const item = (c, label) => tap(c, '#p-items .sm-item', label);
const node = (c, label) => tap(c, '#p-map .mp-node.is-tap', label);
const tab = (c, label) => tap(c, '#p-switch button', label);
async function waitFor(fn, timeout = 10000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (await fn()) return true; await sleep(100); }
  return !!(await fn());
}
const waitRoom = async (code, test, timeout) => { await waitFor(async () => { const r = await roomOf(code); return !!r && test(r); }, timeout); return roomOf(code); };
// サーバーへの送信を ms 遅らせる（0 でもどす。順番が入れかわらないよう、送るものがないときに切りかえる）
const slowScript = () => {
  window.__slow = 0;
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (d) { if (!window.__slow) return send.call(this, d); setTimeout(() => { try { send.call(this, d); } catch { /* 閉じたあと */ } }, window.__slow); return undefined; };
};
const slow = (c, ms) => c.page.evaluate((v) => { window.__slow = v; }, ms);

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const yu = await L.newClient('yu', { viewport: { width: 375, height: 812 } });
  for (const c of [host, yu]) await c.page.addInitScript(slowScript);

  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(yu, 'ゆう', code);
  await L.waitText(host, '#lobbyPlayers', 'ゆう');
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#screen-pick');
  await L.waitVisible(host, '#screen-pick');
  await node(yu, 'ジャンルを足す');
  await tap(yu, '#p-genres .sm-genre', '動物');
  await item(yu, '猫');
  await waitRoom(code, (r) => itemsOf(r, 'ゆう', 'animal').includes('猫'));
  await tab(host, 'ゆう');
  await waitFor(async () => (await leaves(host)).includes('猫'));
  await node(host, '動物に足す');

  // ホストの送信が確定する前に、本人が足して・完成して・「みんなに出す」を外し、ホストは続けて押している
  // （続けて押しているあいだは、つぎの送信がはじまらない。1つめが確定したときに、送っていない編集がある形になる）
  await slow(host, 1500);
  await item(host, '犬');
  await sleep(600); // まとめて送るまでの間（350ms）をすぎて、送っているさいちゅう
  await item(yu, 'うさぎ');
  await yu.page.evaluate(() => { document.querySelector('#p-done').click(); document.querySelector('#p-share').click(); });
  await host.page.evaluate(() => { window.__tap = setInterval(() => [...document.querySelectorAll('#p-items .sm-item')].find((n) => n.textContent.includes('鳥')).click(), 150); });
  const r1 = await waitRoom(code, (r) => itemsOf(r, 'ゆう', 'animal').includes('犬'), 20000);
  await sleep(500);
  await host.page.evaluate(() => { clearInterval(window.__tap); });
  if (!(await leaves(host)).includes('鳥')) await item(host, '鳥');
  await waitRoom(code, (r) => itemsOf(r, 'ゆう', 'animal').includes('鳥'), 20000);
  await sleep(2500);
  const r2 = await roomOf(code);
  check('sending: all picks kept', ['猫', '犬', 'うさぎ', '鳥'].every((t) => itemsOf(r2, 'ゆう', 'animal').includes(t)), r1?.maps);
  check('sending: done and share kept', r2.maps['ゆう'].done === true && r2.maps['ゆう'].share === false, r2.maps['ゆう']);
  check('sending: guest stays finished', await L.visible(yu, '#p-sent') && !(await yu.page.isChecked('#p-share')));
  check('sending: host shows the same map', await waitFor(async () => { const l = await leaves(host); return ['猫', '犬', 'うさぎ', '鳥'].every((t) => l.includes(t)); }), await leaves(host));
  await slow(host, 0);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
