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

  // みんなで1人のマップ（ホストのマップを、みんなで作る）
  await L.seg(host, 'mode-opts', 'みんなで1人のマップを作る');
  await L.seg(host, 'focus-opts', 'ホスト');
  await host.page.click('#btnStart');
  await L.waitVisible(mio, '#screen-pick');
  await node(host, 'よさを足す').click();
  await pickYosa(host, 'ねばり強い');

  // [long] 16文字をこえる場面も、切れずに選べる
  const LONG = '作っているものがうまくいかないとき';
  await pickItem(host, LONG);
  const l1 = await waitRoom(code, (r) => itemsIn(r, 'ホスト', 'retry').length === 1);
  check('long: stored whole', itemsIn(l1, 'ホスト', 'retry')[0]?.t === LONG, itemsIn(l1, 'ホスト', 'retry'));
  check('long: button pressed', (await pressedOf(host, LONG)) === 'true');
  await L.shot(host, '40-long', false);
  await node(mio, 'ねばり強いの場面を選ぶ').click();
  await pickItem(mio, LONG);
  const l2 = await waitRoom(code, (r) => !!itemsIn(r, 'ホスト', 'retry')[0]?.from);
  check('long: others can mark it', arr(itemsIn(l2, 'ホスト', 'retry')[0]?.from).length === 1, itemsIn(l2, 'ホスト', 'retry'));

  // [name] 全角の空白が入った名前でも、自分が付けた印を外せる
  const OTHER = '長いお話';
  await pickItem(mio, OTHER);
  const n1 = await waitRoom(code, (r) => itemsIn(r, 'ホスト', 'retry').some((x) => x.t.includes(OTHER)));
  check('name: marked', itemsIn(n1, 'ホスト', 'retry').some((x) => x.t.includes(OTHER)));
  await sleep(300);
  check('name: my mark is shown', (await pressedOf(mio, OTHER)) === 'true');
  await pickItem(mio, OTHER);
  const n2 = await waitRoom(code, (r) => !itemsIn(r, 'ホスト', 'retry').some((x) => x.t.includes(OTHER)), 2000);
  check('name: my mark is removed', !itemsIn(n2, 'ホスト', 'retry').some((x) => x.t.includes(OTHER)), itemsIn(n2, 'ホスト', 'retry'));
  await closePop(mio);
  await closePop(host);

  // それぞれ自分のマップ
  await host.page.click('#p-done');
  await L.waitVisible(host, '#screen-show');
  await host.page.click('#btn-end');
  await L.waitVisible(host, '#screen-lobby');
  await L.seg(host, 'mode-opts', 'それぞれ自分のマップ');
  await host.page.click('#btnStart');
  await L.waitVisible(mio, '#screen-pick');

  // [scroll] よさの一覧の下のほうを選んでも、場面の一覧はいちばん上から見える
  await node(mio, 'よさを足す').click();
  const before = await mio.page.evaluate(() => { const b = document.querySelector('.ym-pop__body'); b.scrollTop = b.scrollHeight; return b.scrollTop; });
  await mio.page.locator('#p-genres .ym-genre').last().click();
  await sleep(400);
  const after = await mio.page.evaluate(() => document.querySelector('.ym-pop__body').scrollTop);
  check('scroll: scene list starts at the top', before > 0 && after === 0, [before, after]);
  await L.shot(mio, '41-scroll', false);
  await closePop(mio);

  // [press] ボタンを押しているあいだに、ほかの人の札が届いても、押した1回が効く
  for (const c of [sora, host]) { await node(c, 'よさを足す').click(); await pickYosa(c, 'やさしい'); }
  await sleep(400);
  const press = async (i, meanwhile) => {
    const box = await sora.page.locator('#p-items .ym-item').nth(i).boundingBox();
    await sora.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await sora.page.mouse.down();
    if (meanwhile) await host.page.locator('#p-items .ym-item').nth(i).click();
    await sleep(250);
    await sora.page.mouse.up();
    await sleep(250);
    return sora.page.evaluate((k) => document.querySelectorAll('#p-items .ym-item')[k].getAttribute('aria-pressed'), i);
  };
  check('press: alone', (await press(0, false)) === 'true');
  check('press: while another person adds', (await press(1, true)) === 'true');
  // 押しているあいだに届いた変化は、離したあとに描かれる
  const title = await sora.page.locator('#p-panel-title').boundingBox();
  await sora.page.mouse.move(title.x + 10, title.y + 10);
  await sora.page.mouse.down();
  await L.rest('PUT', `${L.ROOMS}/${code}/maps/${encodeURIComponent('そら')}/items/kind/2`, { t: await sora.page.evaluate(() => window.YOSA_MAP_DATA.yosa.find((y) => y.id === 'kind').items[4]), self: true });
  await sleep(400);
  await sora.page.mouse.up();
  await sleep(250);
  check('press: later updates are drawn', (await sora.page.evaluate(() => document.querySelectorAll('#p-items .ym-item')[4].getAttribute('aria-pressed'))) === 'true');

  // [focus] キーボードで選んだあと、フォーカスが同じボタンに残る
  await sora.page.locator('#p-items .ym-item').nth(2).focus();
  await sora.page.keyboard.press('Enter');
  await sleep(300);
  const at = () => sora.page.evaluate(() => [...document.querySelectorAll('#p-items .ym-item')].indexOf(document.activeElement));
  check('focus: stays on the button', (await at()) === 2, await at());
  await sora.page.keyboard.press('Tab');
  check('focus: Tab goes to the next one', (await at()) === 3, await at());
  await closePop(sora);

  // [radius] よさをたくさん足しても、よさの札が重ならない
  const ids = await sora.page.evaluate(() => window.YOSA_MAP_DATA.yosa.map((y) => y.id));
  const round = (await roomOf(code)).round;
  for (const n of [7, 10, 11, 12, 13, 14]) {
    await L.rest('PUT', `${L.ROOMS}/${code}/maps/${encodeURIComponent('そら')}`, { r: round, yosa: ids.slice(0, n), done: false, share: true });
    await sora.page.waitForFunction((k) => document.querySelectorAll('#p-map .mp-node--genre').length === k, n);
    await sleep(500); // 出てくる動きが終わるのを待つ
    const hit = await sora.page.evaluate(() => {
      const r = [...document.querySelectorAll('#p-map .mp-node--genre, #p-map .mp-node--add')].map((g) => [g.querySelector('.mp-genre__text, .mp-add__text').textContent, g.querySelector('rect').getBoundingClientRect()]);
      const out = [];
      r.forEach(([a, p], i) => r.slice(i + 1).forEach(([b, q]) => { if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom) out.push(a + '×' + b); }));
      return out;
    });
    check(`radius: ${n} yosa do not overlap`, hit.length === 0, hit);
    if (n === 7 || n === 14) await L.shot(sora, '42-radius-' + n);
  }

  await L.finishAll(server);
})().catch((error) => { console.error(error); process.exit(1); });
