// 好きなものマップ E2E その7: 操作が重なるとき・せまい画面（2026-12-25）
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const itemsOf = (r, name, gid) => arr(r?.maps?.[name]?.items?.[gid]);
const leaves = (c) => c.page.evaluate(() => [...document.querySelectorAll('#p-map .mp-node--leaf .mp-leaf__text')].map((n) => n.textContent));
const tap = (c, sel, label) => c.page.evaluate(([s, t]) => [...document.querySelectorAll(s)].find((n) => (n.getAttribute('aria-label') || n.textContent).includes(t)).dispatchEvent(new MouseEvent('click', { bubbles: true })), [sel, label]);
const item = (c, label) => tap(c, '#p-items .sm-item', label);
const node = (c, label) => tap(c, '#p-map .mp-node.is-tap', label);
const tab = (c, label) => tap(c, '#p-switch button', label);
async function waitFor(fn, timeout = 10000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (await fn()) return true; await sleep(100); }
  return !!(await fn());
}

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const yu = await L.newClient('yu');
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(yu, 'ゆう', code);
  await L.waitText(host, '#lobbyPlayers', 'ゆう');
  await L.rest('PATCH', `${L.ROOMS}/${code}/proxies`, { たろう: { addedAt: 1 } });
  await L.waitText(host, '#lobbyPlayers', 'たろう');
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#screen-pick');
  await L.waitVisible(host, '#screen-pick');
  const setTaro = (m) => L.rest('PUT', `${L.ROOMS}/${code}/maps/${encodeURIComponent('たろう')}`, { r: 1, genres: ['animal'], items: { animal: ['猫'] }, done: false, share: true, ...m });
  await node(yu, 'ジャンルを足す');
  await tap(yu, '#p-genres .sm-genre', '動物');

  // ── 押している間に、ほかの人の変化が届く ──
  const pressed = (t) => yu.page.evaluate((x) => [...document.querySelectorAll('#p-items .sm-item')].find((n) => n.textContent.includes(x)).getAttribute('aria-pressed'), t);
  let hit = 0;
  for (const [i, t] of ['犬', '猫', '鳥'].entries()) {
    await sleep(600);
    const box = await yu.page.locator('#p-items .sm-item', { hasText: t }).first().boundingBox();
    await yu.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await yu.page.mouse.down();
    await setTaro({ done: i % 2 === 0 });
    await sleep(250);
    await yu.page.mouse.up();
    if (await waitFor(async () => (await pressed(t)) === 'true', 1500)) hit += 1;
  }
  check('press: click works while others change', hit === 3, hit);
  await waitFor(async () => { const r = await roomOf(code); return ['犬', '猫', '鳥'].every((t) => itemsOf(r, 'ゆう', 'animal').includes(t)); });
  await setTaro({ done: false });
  await waitFor(async () => (await L.text(host, '#p-progress')).includes('0 / 3'));
  await host.page.mouse.move(5, 5);
  await host.page.mouse.down();
  await setTaro({ done: true });
  await host.page.mouse.up();
  check('press: screen updates after release', await waitFor(async () => (await L.text(host, '#p-progress')).includes('1 / 3')));

  // ── 見せあいをはじめる直前に選んだもの ──
  await node(host, 'ジャンルを足す');
  await tap(host, '#p-genres .sm-genre', '動物');
  await sleep(1000);
  await item(yu, '恐竜');
  await item(host, 'パンダ');
  await sleep(50);
  await host.page.evaluate(() => document.querySelector('#btn-show').click());
  await L.waitVisible(yu, '#screen-show');
  check('show: last picks are kept', await waitFor(async () => { const r = await roomOf(code); return itemsOf(r, 'ゆう', 'animal').includes('恐竜') && itemsOf(r, 'ホスト', 'animal').includes('パンダ'); }), (await roomOf(code)).maps);
  await host.page.click('#btn-back-pick');
  await L.waitVisible(yu, '#screen-pick');
  await L.waitVisible(host, '#screen-pick');
  check('show: picks stay after going back', await waitFor(async () => (await leaves(yu)).includes('恐竜')), await leaves(yu));

  // ── ホストが直した直後に、本人が読み直す ──
  await tab(host, 'ゆう');
  await node(host, '動物に足す');
  await item(host, 'うさぎ');
  await yu.page.reload();
  await L.waitVisible(yu, '#screen-pick', 20000);
  await waitFor(async () => host.page.evaluate(() => [...document.querySelectorAll('#p-switch button')].some((n) => n.textContent.includes('ゆう'))));
  await tab(host, 'ゆう');
  await node(yu, '動物に足す');
  await item(yu, 'カメ');
  await item(yu, '犬');
  const same = async () => { const a = (await leaves(host)).sort().join(); const b = (await leaves(yu)).sort().join(); const c = itemsOf(await roomOf(code), 'ゆう', 'animal').sort().join(); return a === b && b === c && a.includes('カメ') && !a.includes('犬'); };
  check('leave: host shows the same map after return', await waitFor(same), [await leaves(host), await leaves(yu)]);

  // ── せまい画面の長い言葉 ──
  await setTaro({ genres: ['animal'], items: { animal: ['WWWWWWWWWWWW', 'ああああああああああああ', 'いいいいいいいい', 'MOOMIN'] } });
  await tab(host, 'たろう');
  for (const [w, h] of [[320, 568], [375, 812], [1280, 720]]) {
    await host.page.setViewportSize({ width: w, height: h });
    await sleep(600);
    const bad = await host.page.evaluate(() => {
      const map = document.querySelector('#p-map svg').getBoundingClientRect();
      return [...document.querySelectorAll('#p-map .mp-node--leaf')].filter((n) => {
        const r = n.querySelector('rect').getBoundingClientRect();
        const t = n.querySelector('.mp-leaf__text').getBoundingClientRect();
        const x = n.querySelector('.mp-leaf__x').getBoundingClientRect();
        return r.right > map.right + 1 || t.left < r.left || t.right > x.left + 3;
      }).map((n) => n.textContent);
    });
    check(`narrow: long words fit (${w}px)`, bad.length === 0 && (await L.overflow(host)) <= 0, [bad, await L.overflow(host)]);
    await L.shot(host, `long-${w}`);
  }

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
