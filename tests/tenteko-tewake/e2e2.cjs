// てんてこてわけ E2E その2: 8人（ホストも遊ぶ＋参加7人。1人は375px）・そうじ・2分
// 人数が多いときの札の数（4まいで1つ）・押し方（3回押す・押しつづけるを、ほんとうのマウスで）・
// 「ありがとう」が届く・絵が読める・375px・全員の結果がそろう。動きのコマ（f-*.png）も撮る
const path = require('path');
const L = require('./lib.cjs');
const { check, sleep, text, visible, waitVisible, waitText, overflow, roomOf, rest, shot } = L;
const DATA = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'data.js'));
const Engine = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'engine.js'));

// ホストの作業台1に、「ゲージ＋押しつづける」（流し）と「押しつづける＋3回押す」（まど）の札が続けて来るようにする。
// 札はくじで決まるので、そのままだと、1分のあいだにどれかの押し方が1回も出ないことがある。
// 自分が取った札は番号の小さい順に作業台1・2へ入るので、あいだに1まいはさむ（はじまる前に、取ったことにしておく）
async function dealHost(code, name) {
  const { play } = await roomOf(code);
  const theme = DATA.themes.find((t) => t.id === play.theme);
  const ids = Array.from({ length: 80 }, (_, t) => Engine.ticketInfo(theme, play.seed, play.parts, t).dish.id);
  const want = ['nagashi', 'mado'];
  const a = ids.findIndex((id) => want.includes(id));
  const c = ids.findIndex((id, t) => t > a + 1 && want.includes(id) && id !== ids[a]);
  await rest('PATCH', `${L.ROOMS}/${code}/play/claim`, { [a]: name, [a + 1]: name, [c]: name });
}

// 代役: わたす・ありがとう・手順を押す。届いた「ありがとう」を見たら覚えておく
function startBot(c) {
  return c.page.evaluate(() => {
    clearInterval(window.__botT);
    window.__botT = setInterval(() => {
      if (!document.getElementById('thanksBox').hidden) window.__thxSeen = true;
      document.querySelectorAll('#askList .tw-ask__btn:not(:disabled)').forEach((b) => b.click());
      for (const id of ['slot0', 'slot1']) {
        const box = document.getElementById(id);
        const b = (k) => box.querySelector(`.tw-act[data-kind="${k}"]:not(:disabled)`);
        if (b('thanks')) { window.__thxSent = (window.__thxSent || 0) + 1; b('thanks').click(); continue; }
        for (const k of ['next', 'tap', 'use', 'ask', 'heat']) if (b(k)) { b(k).click(); break; }
        if (b('stop') && box.querySelector('.tw-gauge__fill.is-zone')) b('stop').click();
        if (b('pick0')) b('pick0').click();
      }
    }, 120);
  });
}
const sigOf = (c) => c.page.evaluate(() => document.getElementById('slot0').dataset.sig || '');
const frame = async (c, sel, name) => { const n = c.page.locator(sel); if (await n.count()) await n.first().screenshot({ path: path.join(process.env.TW_WORK, 'out', name + '.png') }).catch(() => {}); };

(async () => {
  const server = await L.startServer();
  await L.loadRules();
  await L.launch();
  const names = ['ホスト', 'あお', 'みどり', 'そら', 'ひかり', 'はる', 'なつ', 'あき'];
  const cs = [];
  for (let i = 0; i < names.length; i += 1) cs.push(await L.newClient('p' + i, i === 2 ? { viewport: { width: 375, height: 800 } } : {}));
  const host = cs[0];
  await L.open(host);
  const code = await L.createRoom(host, names[0]);
  for (let i = 1; i < cs.length; i += 1) await L.joinRoom(cs[i], names[i], code);
  await waitText(host, '#lobbyCount', '8人');
  await L.seg(host, 'themeOpts', 'そうじ');
  await L.seg(host, 'minOpts', '2分');
  check('A1 theme pictures load', (await host.page.evaluate(() => document.querySelectorAll('#themeOpts .tw-pic.has-img').length)) === 4);
  await host.page.click('#btnStart');
  await waitVisible(host, '#screen-play');
  await dealHost(code, names[0]);
  await Promise.all(cs.map((c) => c.page.waitForFunction(() => !!document.querySelector('#slot0 .tw-slot__dish'), null, { timeout: 15000 })));
  let room = await roomOf(code);
  check('A2 four parts for eight players', room.play.parts === 4 && room.play.seats.length === 8 && room.play.theme === 'souji', room.play);
  await host.page.waitForFunction(() => !document.querySelector('#slot0 .tw-act:disabled') && !!document.querySelector('#slot0 .tw-act'), null, { timeout: 8000 });
  await Promise.all(cs.slice(1).map(startBot));

  // ── ホストの作業台1を、ほんとうのマウスで進める（作業台2は代役なし。動きのコマも撮る） ──
  const seen = { multi: false, hold: false, heat: false, result: false, item: false };
  const until = Date.now() + 60000;
  while (Date.now() < until && !(seen.multi && seen.hold && seen.heat && seen.result)) {
    const st = await host.page.evaluate(() => {
      const box = document.getElementById('slot0');
      const b = box.querySelector('.tw-act:not(:disabled)');
      return { kind: b ? b.dataset.kind : '', multi: !!box.querySelector('.tw-act--multi'), hold: !!box.querySelector('.tw-act--hold'), done: box.classList.contains('tw-slot--ok') || box.classList.contains('tw-slot--odd'), itemPic: !!box.querySelector('.tw-itempic.has-img'), dishPic: !!box.querySelector('.tw-slot__pic.has-img') };
    });
    if (st.itemPic) seen.item = true;
    if (st.done) {
      if (!seen.result) { seen.result = true; for (const ms of [0, 200, 500]) { await sleep(ms ? 200 : 0); await frame(host, '#slot0', 'f-result-' + ms); } check('B4 dish picture on result', st.dishPic); }
      // 仕上がった札は1.6秒でひとりでに次へ進み、「次へ」が消える。消えたボタンを長く待たない
      await host.page.click('#slot0 .tw-act[data-kind="next"]', { timeout: 2000 }).catch(() => {});
    } else if (st.kind === 'tap' && st.hold) {
      const before = await sigOf(host);
      const hold = host.page.locator('#slot0 .tw-act--hold');
      // 「たのまれごと」が届くたびに、作業台は下へずれる。画面の外なら見える所まで送り、押す直前にずれて外したときは、押しなおす
      await hold.hover({ timeout: 2000 }).catch(() => {});
      await host.page.mouse.down();
      if (!(await hold.evaluate((el) => el.matches(':active'), null, { timeout: 2000 }).catch(() => false))) { await host.page.mouse.up(); await sleep(120); continue; }
      await sleep(450);
      if (!seen.hold) await frame(host, '#slot0', 'f-hold');
      await sleep(800);
      await host.page.mouse.up();
      await sleep(150);
      if (!seen.hold) check('B2 hold advances the step', (await sigOf(host)) !== before, before);
      seen.hold = true;
    } else if (st.kind === 'tap' && st.multi) {
      const before = await sigOf(host);
      await host.page.click('#slot0 .tw-act--multi');
      const mid = await host.page.evaluate(() => document.querySelectorAll('#slot0 .tw-act__pips i.is-on').length);
      if (!seen.multi) await frame(host, '#slot0', 'f-multi');
      await host.page.click('#slot0 .tw-act--multi');
      await host.page.click('#slot0 .tw-act--multi');
      await sleep(100);
      if (!seen.multi) check('B1 three presses advance the step', mid === 1 && (await sigOf(host)) !== before, { mid, before });
      seen.multi = true;
    } else if (st.kind === 'heat') {
      await host.page.click('#slot0 .tw-act[data-kind="heat"]');
      if (!seen.heat) { await sleep(700); await frame(host, '#slot0', 'f-cook-raw'); }
      // 「ちょうど」の絵は、ゲージが緑のあいだだけ出る。コマを撮るあいだに過ぎることがあるので、撮る前に見る
      const just = await host.page.waitForFunction(() => !!document.querySelector('#slot0 .tw-gauge__fill.is-zone') && !!document.querySelector('#slot0 .tw-slot__pic.is-just'), null, { timeout: 12000 }).then(() => true, () => false);
      if (!seen.heat) { check('B3 picture shows just right', just); await frame(host, '#slot0', 'f-cook-just'); }
      await host.page.click('#slot0 .tw-act[data-kind="stop"]', { timeout: 2000 }).catch(() => {});
      seen.heat = true;
    } else if (st.kind) {
      if (st.kind === 'ask' && !seen.ask) { seen.ask = true; await frame(host, '#slot0', 'f-ask'); }
      await host.page.click(`#slot0 .tw-act[data-kind="${st.kind}"]`, { timeout: 2000 }).catch(() => {});
    }
    await sleep(120);
  }
  check('B5 saw every press type', seen.multi && seen.hold && seen.heat && seen.result, seen);
  await startBot(host);

  // ── そろう・ありがとう・見た目 ──
  await host.page.waitForFunction(() => Number(document.querySelector('#hudCount').textContent) >= 1, null, { timeout: 80000 });
  for (const ms of [0, 250, 600]) { await sleep(ms ? 250 : 0); await frame(host, '#playNews', 'f-news-' + ms); }
  check('C1 item pictures load', (await host.page.evaluate(() => document.querySelectorAll('#shelfList .tw-itempic').length === 0 || document.querySelectorAll('#shelfList .tw-itempic.has-img').length > 0)));
  check('C2 board pictures load', (await host.page.evaluate(() => document.querySelectorAll('#orderList .tw-pic.has-img').length)) >= 4);
  await shot(host, 'play8-host');
  await shot(cs[2], 'play8-375');
  check('C3 play 375 no overflow', (await overflow(cs[2])) <= 0, await overflow(cs[2]));
  check('C4 play 1100 no overflow', (await overflow(host)) <= 0, await overflow(host));
  const boardText = await text(host, '#board');
  check('C5 board has no player names', !names.slice(1).some((n) => boardText.includes(n)), boardText.slice(0, 80));

  // ── おしまい: 全員の結果がそろう ──
  await Promise.all(cs.map((c) => waitVisible(c, '#screen-result', 150000)));
  const sent = (await Promise.all(cs.map((c) => c.page.evaluate(() => window.__thxSent || 0)))).reduce((a, b) => a + b, 0);
  const seenThx = (await Promise.all(cs.map((c) => c.page.evaluate(() => !!window.__thxSeen)))).filter(Boolean).length;
  check('D1 thanks sent and shown', sent >= 1 && seenThx >= 1, { sent, seenThx });
  room = await roomOf(code);
  check('D2 thanks stored under play', sent === 0 || Object.keys(room.play.thanks || {}).length >= 1);
  const nums = await Promise.all(cs.map((c) => text(c, '#resNum')));
  check('D3 everyone sees the same count', new Set(nums).size === 1 && Number(nums[0]) >= 2, nums);
  check('D4 result pictures load', (await host.page.evaluate(() => document.querySelectorAll('#resList .tw-pic.has-img').length)) >= 4);
  check('D5 result 375 no overflow', (await overflow(cs[2])) <= 0, await overflow(cs[2]));
  await shot(host, 'result8-host');

  await host.page.click('#btnLeave');
  await waitVisible(host, '#screen-top');
  check('E1 room removed', (await roomOf(code)) === null);
  await L.finishAll(server);
})().catch(async (error) => { console.error(error); process.exit(1); });
