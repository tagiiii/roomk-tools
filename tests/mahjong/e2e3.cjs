// 麻雀の E2E その3（隔離エミュレーター）: 役ありのルール。待合室で選ぶ・ドラ表示牌・自風・リーチ（捨てる牌を選ぶ・
// 宣言牌の印・リーチ中は引いた牌だけ）・ツモの結果に役と翻数・裏ドラ・次の局（東2局・親が移る）・暗槓・ルールの板（役の一覧・開いたまま打てる・せまい画面で下から）。
// 配ったあとに game を REST で書きかえて局面を作る
const L = require('./lib.cjs');
const { check, sleep } = L;
const id = (k, copy) => k * 4 + copy;

// 手を作りかえる（ほかの牌は山・王牌に回す。同じ牌が2回出ないことを確かめる）
function rebuild(s, hands, turn, drawn) {
  const used = new Set(hands.flat());
  if (used.size !== hands.flat().length) throw new Error('same tile twice in test hands');
  const pool = [];
  for (let i = 0; i < 136; i += 1) if (!used.has(i)) pool.push(i);
  s.seats.forEach((x, i) => { x.hand = hands[i].slice(); x.river = []; x.melds = []; x.riichi = null; x.ippatsu = false; x.furitenTemp = false; x.furitenRiichi = false; });
  s.dead = { rinshan: pool.splice(0, 4), dora: pool.splice(0, 5), ura: pool.splice(0, 5) };
  s.wall = pool;
  s.turn = turn; s.drawn = drawn; s.phase = 'discard'; s.pending = null; s.claim = null; s.chankan = null;
  s.noCall = true; s.kuikae = []; s.doraN = 1; s.pendDora = 0; s.kans = 0; s.kanBy = [];
}
async function putGame(code, G) {
  await L.rest('PUT', L.ROOMS + '/' + code + '/game', JSON.stringify(G));
}
const F = (k0, n, copy) => Array.from({ length: n }, (_, i) => id(k0 + i, copy));

(async () => {
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest');
  const code = await L.createRoom(host, 'そら');
  await L.joinRoom(guest, 'うみ', code);

  // ── 待合室: ルールを選ぶ ──
  await host.page.click('label.mj-seg__opt:has(input[name="rule-kind"][value="yaku"])');
  await L.waitText(guest, '#lobbyRulesView', '役あり');
  await host.page.click('label.mj-seg__opt:has(input[name="time-limit"][value="0"])');
  await L.roomWhen(code, (r) => r.settings.rule === 'yaku' && r.settings.time === 0);
  check('chiitoi option hidden in yaku', !(await host.page.$('input[data-rule="chiitoi"]')));
  check('calls label mentions kan', (await L.text(host, '#lobbyRules')).includes('ポン・チー・カン'));
  // はじめの番の人も、せまい画面で手牌が見える所まで動く（2026-12-25）
  await host.page.setViewportSize({ width: 320, height: 568 });
  await host.page.click('#btnStartGame');
  await Promise.all([L.waitScreen(host, 'game'), L.waitScreen(guest, 'game')]);
  await sleep(900);
  const firstHand = () => host.page.evaluate(() => { const r = document.querySelector('#me .mj-hand').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight - 80; });
  check('320: first turn hand is on screen', await firstHand());
  await host.page.setViewportSize({ width: 1100, height: 900 });
  check('stats rule-yaku', await L.waitStats(host, 'rule-yaku', 1));
  check('round line 東1局', (await L.text(host, '#roundLine')).startsWith('東1局'));
  check('dora line shown', await L.visible(host, '#doraLine') && (await host.page.$$('#doraLine .mj-tile')).length === 2);
  check('seat wind tag (host is 東・親)', (await L.text(host, '#me .mj-seat__head')).includes('東・親'));
  // ── ルールの板（2026-11-19）: 広い画面は右に立てる・役ありは「役」がある・Esc で閉じてボタンへもどる ──
  await host.page.setViewportSize({ width: 1280, height: 860 });
  check('rule button', await L.visible(host, '#btnRules'));
  await host.page.click('#btnRules');
  await L.waitVisible(host, '#rulePanel');
  const tabs = await host.page.$$eval('#ruleTabs button', (xs) => xs.map((x) => x.textContent));
  check('rule tabs (yaku)', JSON.stringify(tabs) === JSON.stringify(['あがりの形', '打ちかた', '役', 'いまの設定']), tabs);
  check('rule panel: focus on title', await host.page.evaluate(() => document.activeElement?.id === 'rulePanelTitle'));
  check('rule panel: side on wide screen', await host.page.evaluate(() => {
    const p = document.getElementById('rulePanel').getBoundingClientRect();
    const w = document.querySelector('.wrapper').getBoundingClientRect();
    return p.right >= window.innerWidth - 1 && p.height >= window.innerHeight - 1 && w.right <= p.left;
  }));
  check('rule panel: agari tiles', (await host.page.$$('#ruleBody .mj-rulepanel__page[data-tab="agari"]:not([hidden]) .mj-tile')).length >= 14);
  check('rule panel: kokushi shown in yaku rule', (await L.text(host, '#ruleBody')).includes('国士無双'));
  await host.page.click('#ruleTabs button:text-is("役")');
  check('rule panel: yaku page', (await L.visible(host, '#ruleBody [data-tab="yaku"]')) && !(await L.visible(host, '#ruleBody [data-tab="agari"]')));
  const yakuText = await host.page.$eval('#ruleBody [data-tab="yaku"]', (n) => n.textContent);
  check('rule panel: yaku names', ['断么九（タンヤオ）', '立直（リーチ）', '清一色（チンイツ）', '九蓮宝燈'].every((x) => yakuText.includes(x)));
  check('rule panel: now tab has settings', (await L.text(host, '#ruleBody [data-tab="now"]')).includes('役あり'));
  await host.page.screenshot({ path: L.OUT + '/rules-wide.png' });
  await host.page.keyboard.press('Escape');
  check('rule panel: Esc closes', !(await L.visible(host, '#rulePanel')) && (await host.page.evaluate(() => document.activeElement?.id === 'btnRules')));
  check('rule panel: aria-expanded false', (await host.page.getAttribute('#btnRules', 'aria-expanded')) === 'false');
  await host.page.setViewportSize({ width: 1280, height: 720 });
  // うみはリーチの間、板を開いたまま打つ（下の「リーチ」の局面）
  await guest.page.click('#btnRules');
  await L.waitVisible(guest, '#rulePanel');
  let room = await L.roomOf(code);
  let G = L.gameOf(room);
  check('dead wall 14', G.s.dead.rinshan.length + G.s.dead.dora.length + G.s.dead.ura.length === 14);

  // ── リーチ ──
  // うみ（席1）の番: 234萬 345筒 678索 2345索 中 を持ち、中を引いた
  const umi = [id(1, 0), id(2, 0), id(3, 0), id(11, 0), id(12, 0), id(13, 0), id(23, 0), id(24, 0), id(25, 0), id(19, 0), id(20, 0), id(21, 0), id(22, 0), id(33, 0)];
  const sora = [...F(27, 4, 0), ...F(27, 4, 1), id(31, 0), id(31, 1), id(32, 0), id(32, 1), id(30, 2)];
  const c2 = [...F(0, 9, 2), id(28, 2), id(29, 2), id(31, 2), id(32, 2)];
  const c3 = [...F(9, 9, 2), id(28, 3), id(29, 3), id(31, 3), id(32, 3)];
  rebuild(G.s, [sora, umi, c2, c3], 1, id(33, 0));
  G.s.rev += 1;
  await putGame(code, G);
  await guest.page.waitForFunction(() => document.querySelectorAll('#me .mj-hand button').length === 14);
  await L.waitText(guest, '#hintLine', 'リーチ');
  check('riichi hint', true);
  const acts = await guest.page.$$eval('#actions button', (xs) => xs.map((x) => x.textContent));
  check('riichi button', acts.includes('リーチ'), acts);
  await guest.page.click('#actions button:text-is("リーチ")');
  await L.waitText(guest, '#gameStatus', 'リーチ：');
  const enabled = await guest.page.$$eval('#me .mj-hand button:not(:disabled)', (xs) => xs.map((x) => Number(x.dataset.id)));
  check('riichi: 中 can be discarded', enabled.includes(id(33, 0)), enabled);
  check('riichi: non-tenpai discard locked', !enabled.includes(id(1, 0)));
  check('cancel button', (await guest.page.$$eval('#actions button', (xs) => xs.map((x) => x.textContent))).includes('リーチをやめる'));
  await guest.page.click('#me .mj-hand button[data-id="' + id(33, 0) + '"]');
  room = await L.roomWhen(code, (r) => L.gameOf(r).s.seats[1].riichi);
  G = L.gameOf(room);
  check('riichi set', !!G.s.seats[1].riichi);
  check('rule panel stayed open while playing', await L.visible(guest, '#rulePanel'));
  await guest.page.click('#btnRulesClose');
  check('rule panel closed by button', !(await L.visible(guest, '#rulePanel')));
  await host.page.waitForFunction(() => document.querySelector('#opps .mj-tag--riichi'));
  check('host sees riichi tag', true);
  check('riichi tile marked in river', (await host.page.$$('#opps .mj-river .is-riichi')).length === 1);
  check('log riichi', (await L.text(host, '#log')).includes('うみがリーチ'));

  // ── リーチ中: 引いた牌だけ押せる。5索を引いてツモ ──
  // ほかの人の番を飛ばして、うみが 5索 を引いたところにする
  room = await L.roomOf(code);
  G = L.gameOf(room);
  const s = G.s;
  const take = s.wall.indexOf(id(22, 1));
  s.wall.splice(take, 1);
  s.seats[1].hand.push(id(22, 1));
  s.turn = 1; s.drawn = id(22, 1); s.phase = 'discard'; s.pending = null; s.claim = null; s.rev += 1;
  await putGame(code, G);
  await guest.page.waitForFunction(() => document.querySelectorAll('#me .mj-hand button').length === 14);
  const en2 = await guest.page.$$eval('#me .mj-hand button:not(:disabled)', (xs) => xs.map((x) => Number(x.dataset.id)));
  check('in riichi only drawn tile enabled', en2.length === 1 && en2[0] === id(22, 1), en2);
  check('status in riichi', (await L.text(guest, '#gameStatus')).includes('リーチ中'));
  // ツモであがれるときは、牌を1回押しても捨てない（選んだ印がつく）
  await guest.page.click('#me .mj-hand button[data-id="' + id(22, 1) + '"]');
  check('first tap only picks when tsumo is possible', (await guest.page.$$('#me .mj-hand .is-picked')).length === 1);
  check('picked status', (await L.text(guest, '#gameStatus')).includes('もう一度押すと捨てる'));
  check('still 14 tiles after first tap', (await guest.page.$$('#me .mj-hand button')).length === 14);
  await guest.page.keyboard.press('Escape');
  check('Esc unpicks', (await guest.page.$$('#me .mj-hand .is-picked')).length === 0);
  // ほかの人が手牌のあたりを見ていても、終わったら結果のカードが見える所まで動く（2026-12-25）
  await host.page.setViewportSize({ width: 375, height: 667 });
  await host.page.evaluate(() => window.scrollTo(0, window.scrollY + document.getElementById('gameStatus').getBoundingClientRect().top));
  await guest.page.click('#actions button:text-is("ツモ（あがる）")');
  await Promise.all([L.waitVisible(host, '#result'), L.waitVisible(guest, '#result')]);
  await sleep(900);
  const resTop = await host.page.evaluate(() => document.getElementById('result').getBoundingClientRect().top);
  check('375: result card is on screen after the round ends', resTop >= 0 && resTop < 200, resTop);
  await host.page.setViewportSize({ width: 1100, height: 900 });
  const yk = await host.page.$$eval('#resultYaku .mj-yaku__name', (xs) => xs.map((x) => x.textContent));
  check('yaku listed', yk.includes('門前清自摸和') && yk.includes('合計') && yk.some((x) => /立直/.test(x)), yk);
  check('han shown', /翻$/.test(await L.text(host, '#resultYaku .mj-yaku__total .mj-yaku__han')));
  check('ura dora shown for riichi', (await L.text(host, '#resultDora')).includes('裏ドラ表示牌'));
  check('no points shown', !/点/.test(await L.text(host, '#result')));
  room = await L.roomOf(code);
  check('wins counted', JSON.parse(room.wins)['p:うみ'] === 1);
  await host.page.screenshot({ path: L.OUT + '/yaku-result.png', fullPage: true });

  // ── 次の局: 子があがったので親が移って東2局 ──
  await host.page.click('#btnAgain');
  room = await L.roomWhen(code, (r) => r.round === 2);
  G = L.gameOf(room);
  check('kyoku 1 (東2局)', G.kyoku === 1 && G.s.dealer === 1, [G.kyoku, G.s.dealer]);
  await L.waitText(guest, '#roundLine', '東2局');
  check('guest is dealer now', (await L.text(guest, '#me .mj-seat__head')).includes('東・親'));

  // ── 暗槓: うみ（親）が白を4枚持って引いた ──
  const umi2 = [id(31, 0), id(31, 1), id(31, 2), id(31, 3), ...F(0, 9, 0), id(9, 0)];
  const sora2 = [...F(18, 9, 0), id(27, 0), id(27, 1), id(27, 2), id(28, 0)];
  const c22 = [...F(0, 9, 1), id(28, 1), id(29, 1), id(30, 1), id(32, 1)];
  const c32 = [...F(9, 9, 1), id(28, 2), id(29, 2), id(30, 2), id(32, 2)];
  rebuild(G.s, [sora2, umi2, c22, c32], 1, id(9, 0));
  G.s.dealer = 1;
  G.s.rev += 1;
  await putGame(code, G);
  await guest.page.waitForFunction(() => document.querySelectorAll('#me .mj-hand button').length === 14);
  const kanBtn = await guest.page.$$eval('#actions button', (xs) => xs.map((x) => x.textContent));
  check('kan button', kanBtn.some((t) => t.startsWith('カン')), kanBtn);
  await guest.page.click('#actions .mj-callbtn');
  room = await L.roomWhen(code, (r) => L.gameOf(r).s.kans === 1);
  G = L.gameOf(room);
  check('ankan meld', G.s.seats[1].melds[0].type === 'ankan');
  await guest.page.waitForFunction(() => document.querySelectorAll('#doraLine .mj-tile').length === 4);
  check('kan dora revealed (2 indicators)', true);
  check('ankan shows 2 backs', (await guest.page.$$('#me .mj-meld .mj-tile--back')).length === 2);
  check('after kan: guest draws rinshan (11 in hand)', (await guest.page.$$('#me .mj-hand button')).length === 11);
  check('log kan', (await L.text(host, '#log')).includes('うみがカン'));
  await guest.page.screenshot({ path: L.OUT + '/yaku-kan.png', fullPage: true });

  // 375px
  await guest.page.setViewportSize({ width: 375, height: 812 });
  await sleep(300);
  check('375 no overflow', (await L.overflow(guest)) <= 0, await L.overflow(guest));
  await guest.page.screenshot({ path: L.OUT + '/yaku-375.png', fullPage: true });
  check('375: opponents in 3 columns', await guest.page.evaluate(() => {
    const xs = [...document.querySelectorAll('#opps .mj-opp')].map((n) => n.getBoundingClientRect().top);
    return xs.length === 3 && Math.max(...xs) - Math.min(...xs) < 2;
  }));
  check('375: hand starts within first screen', await guest.page.evaluate(() => document.querySelector('#me .mj-hand').getBoundingClientRect().top + window.scrollY < 760));
  await guest.page.setViewportSize({ width: 320, height: 640 });
  await sleep(300);
  check('320 no overflow', (await L.overflow(guest)) <= 0, await L.overflow(guest));
  await guest.page.screenshot({ path: L.OUT + '/yaku-320.png', fullPage: true });

  // せまい画面で自分の番が来たら、手牌と操作のボタンが右下の丸ボタン（意見・？）の下に入らないところまで動かす（2026-11-15）
  const underFab = () => guest.page.evaluate(() => {
    const fabs = [...document.querySelectorAll('.howto-fab, .howto-feedback-fab')].map((n) => n.getBoundingClientRect()).filter((r) => r.width);
    // 下から出したルールの板も、隠れる所として数える（2026-11-19）
    const panel = document.getElementById('rulePanel');
    if (!panel.hidden) fabs.push(panel.getBoundingClientRect());
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    // 手牌・操作のボタン・ヒントの文が、丸ボタンに重なるか、画面の下からはみ出していたら挙げる
    const hint = document.getElementById('hintLine');
    return [...document.querySelectorAll('#me .mj-hand button, #actions button')].concat(hint.textContent ? [hint] : [])
      .filter((n) => { const r = n.getBoundingClientRect(); return r.bottom > window.innerHeight || fabs.some((f) => hit(r, f)); })
      .map((n) => n.dataset.id || n.id || n.textContent);
  });
  for (const [w, h, rules] of [[320, 640, false], [375, 812, false], [375, 812, true]]) {
    await guest.page.setViewportSize({ width: w, height: h });
    // ほかの人の番にしてから、うみの番にする（自分の番に「なった」ときに動かすので）
    room = await L.roomOf(code);
    G = L.gameOf(room);
    const umi3 = [...F(0, 9, 3), id(9, 3), id(10, 3), id(11, 3), id(12, 3), id(13, 3)];
    const sora3 = [...F(18, 9, 3), id(27, 3), id(28, 3), id(29, 3), id(30, 3)];
    const c23 = [...F(14, 4, 2), id(31, 2), id(32, 2), id(33, 2), id(27, 2), id(28, 2), id(29, 2), id(30, 2), id(26, 2), id(25, 2)];
    const c33 = [...F(14, 4, 1), id(31, 1), id(32, 1), id(33, 1), id(27, 1), id(28, 1), id(29, 1), id(30, 1), id(26, 1), id(25, 1)];
    rebuild(G.s, [sora3, umi3.slice(0, 13), c23, c33], 0, null);
    G.s.dealer = 1;
    G.s.wall = G.s.wall.filter((x) => x !== id(17, 3) && x !== umi3[13]);
    G.s.seats[0].hand.push(id(17, 3));
    G.s.drawn = id(17, 3);
    G.s.rev += 1;
    await putGame(code, G);
    await guest.page.waitForFunction(() => document.querySelectorAll('#me .mj-hand button').length === 13);
    if (rules) {
      await guest.page.click('#btnRules');
      await L.waitVisible(guest, '#rulePanel');
      check('375: rule panel is a bottom sheet', await guest.page.evaluate(() => {
        const p = document.getElementById('rulePanel').getBoundingClientRect();
        return p.left === 0 && Math.abs(p.bottom - window.innerHeight) < 1 && p.height < window.innerHeight * 0.5;
      }));
    }
    await guest.page.evaluate(() => window.scrollTo(0, 0));
    await sleep(200);
    G.s.seats[0].hand = G.s.seats[0].hand.filter((x) => x !== id(17, 3));
    G.s.seats[0].river.push({ id: id(17, 3), called: false, riichi: false });
    G.s.seats[1].hand.push(umi3[13]);
    G.s.turn = 1; G.s.drawn = umi3[13]; G.s.disc += 1; G.s.rev += 1;
    await putGame(code, G);
    await guest.page.waitForFunction(() => document.querySelectorAll('#me .mj-hand button:not(:disabled)').length === 14);
    await sleep(900);
    const hidden = await underFab();
    check(w + (rules ? ' with rules' : '') + ': my turn: tiles, buttons and hint are above the round buttons and on screen', hidden.length === 0, hidden);
    if (rules) {
      check('375 with rules: no overflow', (await L.overflow(guest)) <= 0, await L.overflow(guest));
      await guest.page.screenshot({ path: L.OUT + '/rules-375.png' });
      await guest.page.click('#btnRulesClose');
    } else await guest.page.screenshot({ path: L.OUT + '/yaku-375-turn.png' });
  }

  // ── 途中流局（あがった人がいない終わり方）も書きこめて、結果が出る（2026-12-25） ──
  // 九種九牌: ホストが「流す」を押す
  const ORPHAN = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33].map((k) => id(k, 0));
  room = await L.roomOf(code);
  G = L.gameOf(room);
  rebuild(G.s, [ORPHAN, [...F(0, 9, 1), ...F(27, 4, 1)], [...F(9, 9, 1), ...F(27, 4, 2)], [...F(18, 9, 1), ...F(27, 4, 3)]], 0, id(1, 0));
  G.s.wall = G.s.wall.filter((x) => x !== id(1, 0));
  G.s.seats[0].hand.push(id(1, 0));
  G.s.dealer = 0; G.s.rev += 1;
  await putGame(code, G);
  await host.page.click('#actions button:text-is("流す（九種九牌）")');
  await L.waitVisible(guest, '#result');
  check('kyushu: result shown', (await L.text(guest, '#resultTitle')) === '途中流局（九種九牌）', await L.text(guest, '#resultTitle'));
  // 四風連打: 最後の北を CPU が捨てる
  room = await L.roomOf(code);
  const winsBefore = room.wins;
  G = L.gameOf(room);
  const norths = [0, 1, 2].map((c) => id(30, c));
  rebuild(G.s, [[...F(0, 9, 1), ...F(18, 4, 1)], [...F(9, 9, 1), ...F(22, 4, 1)], [...F(0, 9, 2), ...F(18, 4, 2)], [...F(1, 6, 0), ...F(10, 6, 0), id(22, 0), id(30, 3)]], 3, id(30, 3));
  G.s.wall = G.s.wall.filter((x) => !norths.includes(x));
  norths.forEach((x, i) => { G.s.seats[i].river = [{ id: x, called: false, riichi: false }]; });
  G.s.opts.level = 'normal'; G.s.result = null; G.s.disc = 3; G.s.last = { seat: 2, id: norths[2] }; G.s.rev += 1;
  await putGame(code, G);
  await L.waitText(guest, '#resultTitle', '四風連打');
  check('abort by CPU discard: result shown, wins unchanged', (await L.roomOf(code)).wins === winsBefore);

  // ── だれかが抜けている間にホストが読み込み直しても、「通信が切れた」は1回だけ（2026-12-25） ──
  await host.page.click('#btnAgain');
  await guest.page.waitForFunction(() => document.getElementById('result').hidden);
  await guest.page.click('#btnLeave');
  await L.waitText(host, '#log', 'うみの通信が切れた');
  await host.page.reload();
  await L.waitScreen(host, 'game');
  await sleep(4500);
  const cut = async () => (await L.text(host, '#log')).split('うみの通信が切れた').length - 1;
  check('away line is written once after host reload', (await cut()) === 1, await L.text(host, '#log'));

  await host.page.click('#btnLeave');
  await L.waitScreen(host, 'top', 10000);
  await L.finishAll(server);
})().catch(async (e) => {
  console.error('FATAL', e);
  process.exit(2);
});
