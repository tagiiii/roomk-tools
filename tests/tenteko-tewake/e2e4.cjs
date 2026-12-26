// てんてこてわけ E2E その4（2026-12-25）: 遊ぶ画面の細かい食い違い
// 札のでき具合（done）は、ルームに直接書いて順番を決める
const path = require('path');
const L = require('./lib.cjs');
const { check, sleep, text, visible, waitVisible, waitText, roomOf, rest, shot } = L;
const DATA = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'data.js'));
const Engine = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'engine.js'));

const mapOf = (v) => Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x != null));
// 1つの注文（番号は0から）を、まとめて仕上げたことにする。odd: 1まいだけ、まちがいの印を付ける。返すのは注文の名前
async function finishOrder(code, order, odd) {
  const { play } = await roomOf(code);
  const theme = DATA.themes.find((t) => t.id === play.theme);
  const patch = {};
  const done = {};
  for (let p = 0; p < play.parts; p += 1) {
    const t = order * play.parts + p;
    const { dish } = Engine.ticketInfo(theme, play.seed, play.parts, t);
    const marks = dish.steps.flatMap((s, k) => ['l', 'e', 's', 'p'].map((x) => x + k));
    done[t] = odd && p === 0 ? marks.find((m) => Engine.resultName(dish, m).odd) : '-';
    patch[`done/${t}`] = done[t];
    if (mapOf(play.claim)[t] == null) patch[`claim/${t}`] = play.seats[0];
  }
  await rest('PATCH', `${L.ROOMS}/${code}/play`, patch);
  return Engine.completedOrders(theme, play.seed, play.parts, done)[0].title;
}
async function start(host, guest, theme) {
  await L.seg(host, 'themeOpts', theme);
  await waitText(guest, '#lobbyRule', theme);
  await host.page.click('#btnStart');
  await Promise.all([host, guest].map((c) => c.page.waitForFunction(() => document.querySelector('#slot0 .tw-step') && document.querySelector('#slot1 .tw-step') && document.querySelector('#playReady').hidden, null, { timeout: 15000 })));
}
async function endGame(host, again = true) {
  await host.page.click('#btnEndNow');
  await waitVisible(host, '#screen-result');
  if (!again) return;
  await host.page.click('#btnAgain');
  await waitVisible(host, '#screen-lobby');
}
const newsIs = async (c, title) => { await waitText(c, '#newsTitle', title, 3000).catch(() => {}); return (await visible(c, '#playNews')) && (await text(c, '#newsTitle')) === `そろった！ ${title}`; };

(async () => {
  const server = await L.startServer();
  await L.loadRules();
  await L.launch();
  const host = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'あおい', code);

  // ── つぎの回の知らせに、前の回の名前と絵を残さない ──
  await start(host, guest, 'ごはん');
  const first = await finishOrder(code, 0, true);
  check('A1 1回目の知らせ', await newsIs(host, first) && await newsIs(guest, first), await text(host, '#newsTitle'));
  await endGame(host);
  await start(host, guest, 'そうじ');
  const second = await finishOrder(code, 0, false);
  check('A2 2回目の知らせは、2回目の注文', await newsIs(host, second) && await newsIs(guest, second), { want: second, host: await text(host, '#newsTitle'), guest: await text(guest, '#newsTitle') });


  // ── 番号の大きい注文が先にそろっても、あとからそろったほうを知らせる ──
  const late = await finishOrder(code, 2, false);
  check('B1 3つめが先にそろった', await newsIs(host, late), await text(host, '#newsTitle'));
  const back = await finishOrder(code, 1, true);
  check('B2 あとからそろった2つめを知らせる', await newsIs(host, back) && await newsIs(guest, back), { want: back, host: await text(host, '#newsTitle'), guest: await text(guest, '#newsTitle') });


  // ── 通信が切れているあいだに、ほかの人が仕上げた・引きついだ札は、作業台に残さない ──
  const slotTickets = (c) => c.page.evaluate(() => ['slot0', 'slot1'].map((id) => Number((document.getElementById(id).dataset.sig || '').split('|')[0])));
  const held = await slotTickets(guest);
  await guest.context.setOffline(true);
  await sleep(500);
  await rest('PATCH', `${L.ROOMS}/${code}/play`, { [`claim/${held[0]}`]: 'ほすと', [`done/${held[0]}`]: '-', [`claim/${held[1]}`]: 'ほすと' });
  await guest.context.setOffline(false);
  await guest.page.waitForFunction((old) => ['slot0', 'slot1'].every((id) => { const sig = document.getElementById(id).dataset.sig || ''; return /^\d+\|/.test(sig) && !old.includes(Number(sig.split('|')[0])); }), held, { timeout: 12000 }).catch(() => {});
  const now2 = await slotTickets(guest);
  check('C1 もどったら、つぎの札になる', now2.every((t) => !held.includes(t)), { held, now2 });
  const claimed = mapOf((await roomOf(code)).play.claim);
  check('C2 作業台の札は、自分の名前の札', now2.every((t) => claimed[t] === 'あおい'), { now2, claimed });
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x)); // 切っているあいだは、ブラウザーが出す（想定どおり）


  // ── 「たのむ」をつづけて押しても、同じ場所に出る「なしで進む」は押したことにしない ──
  let ask = null;
  for (let i = 0; i < 300 && !ask; i += 1) {
    ask = await guest.page.evaluate(() => {
      for (const id of ['slot0', 'slot1']) {
        const b = document.querySelector(`#${id} .tw-act:not(:disabled)`);
        if (!b) continue;
        if (b.dataset.kind === 'ask') return id;
        if (b.dataset.kind !== 'stop' || document.querySelector(`#${id} .tw-gauge__fill.is-zone`)) b.click();
      }
      return null;
    });
    if (!ask) await sleep(100);
  }
  const askBtn = guest.page.locator(`#${ask} .tw-act[data-kind="ask"]`);
  await askBtn.scrollIntoViewIfNeeded();
  const r = await askBtn.boundingBox();
  const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
  const slotState = () => guest.page.evaluate((id) => ({ step: document.getElementById(id).dataset.sig.split('|').slice(0, 2).join('|'), kind: document.querySelector(`#${id} .tw-act`)?.dataset.kind, odd: document.querySelectorAll(`#${id} .is-odd`).length }), ask);
  const s0 = await slotState();
  await guest.page.mouse.click(x, y);
  await sleep(200);
  await guest.page.mouse.click(x, y);
  await sleep(200);
  const s1 = await slotState();
  check('D1 つづけて押しても、同じ手順で待つ', s1.step === s0.step && s1.kind === 'skip' && s1.odd === s0.odd, { s0, s1 });
  await sleep(700);
  await guest.page.click(`#${ask} .tw-act[data-kind="skip"]`);
  await sleep(200);
  const s2 = await slotState();
  check('D2 少したてば「なしで進む」が押せる', s2.step !== s0.step, s2);


  // ── 1まいも仕上げずに終わったとき ──
  await endGame(host);
  await start(host, guest, 'ごはん');
  await endGame(host, false);
  await waitVisible(guest, '#screen-result');
  check('E1 0まいのおしまい', (await text(host, '#resSub')) === '仕上げた札は 0まい' && await visible(host, '#resNone'));
  check('E2 「ぜんぶきれいに仕上がった」は出さない', !(await visible(host, '#resOddNone')) && !(await visible(guest, '#resOddNone')));
  await shot(host, 'zero');
  await shot(guest, 'zero-375');


  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
