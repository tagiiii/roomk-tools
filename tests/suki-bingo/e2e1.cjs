// 好きなものビンゴ E2E その1: 候補の数（16・20・24個）と、おまかせに入れないもの（2026-11-30）
const L = require('./lib.cjs');
const { check, rest, roomOf, roomWhen, launch, newClient, open, text, visible, waitScreen, waitFor, overflow, waitStats, createRoom, joinRoom, shot, finishAll } = L;

const cands = (c) => c.page.$$eval('#pickCands .sb-cand', (xs) => xs.map((x) => ({
  pressed: x.getAttribute('aria-pressed') === 'true',
  disabled: x.getAttribute('aria-disabled') === 'true',
  avoid: x.classList.contains('is-avoid'),
  label: x.getAttribute('aria-label'),
})));
const segs = (c, id) => c.page.$$eval('#' + id + ' .sb-seg__btn', (xs) => xs.map((x) => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')));
const clickCand = (c, i) => c.page.click('#pickCands .sb-cand[data-index="' + i + '"]', { force: true });
const cardsOf = (room) => room?.cards?.['r' + room.round] || {};
const sorted = (xs) => xs.slice().sort((a, b) => a - b);

(async () => {
  const server = await L.startServer();
  await launch();
  const host = await newClient('host');
  const g1 = await newClient('g1');
  const g2 = await newClient('g2-375', { viewport: { width: 375, height: 800 } });

  const code = await createRoom(host, 'ホスト');
  await joinRoom(g1, 'あおい', code);
  await joinRoom(g2, 'みどり', code);
  const watch = await newClient('watch');
  await open(watch, '?watch=' + code);
  await waitScreen(watch, 'waiting');

  // ── 待機: 候補の数とひく回数 ──
  check('count choices', JSON.stringify(await segs(host, 'countChoices')) === JSON.stringify(['16個*', '20個', '24個']), await segs(host, 'countChoices'));
  check('draws for 16', JSON.stringify(await segs(host, 'drawChoices')) === JSON.stringify(['8回', '10回*', '12回']), await segs(host, 'drawChoices'));
  await host.page.click('#countChoices .sb-seg__btn[data-value="24"]');
  check('draws for 24', JSON.stringify(await segs(host, 'drawChoices')) === JSON.stringify(['12回', '15回*', '18回']), await segs(host, 'drawChoices'));
  await host.page.click('#countChoices .sb-seg__btn[data-value="20"]');
  check('draws for 20', JSON.stringify(await segs(host, 'drawChoices')) === JSON.stringify(['10回', '13回*', '15回']), await segs(host, 'drawChoices'));
  await host.page.click('#countChoices .sb-seg__btn[data-value="24"]');
  check('guest has no count choices', !(await visible(g1, '#countChoices')));
  const themeId = await host.page.$eval('#themeChoices .sb-theme', (x) => x.dataset.id);
  await host.page.click('#themeChoices .sb-theme');
  await shot(host, 'a1-waiting-24');
  await host.page.click('#btnStartPicking');

  let room = await roomWhen(code, (r) => r.status === 'picking');
  const items = room.items || [];
  check('24 items in room', items.length === 24 && new Set(items).size === 24, items);
  check('wideThemeId for 24', room.wideThemeId === themeId && room.themeId == null, { w: room.wideThemeId, t: room.themeId });
  check('drawTotal 15', room.drawTotal === 15, room.drawTotal);
  check('stats theme', await waitStats(host, 'theme-' + themeId, 1));

  // ── ゲスト1: 入れないものを上限まで選んで、おまかせ ──
  await waitScreen(g1, 'picking');
  let list = await cands(g1);
  check('g1 sees 24 candidates', list.length === 24, list.length);
  check('avoid button visible', await visible(g1, '#btnAvoid'));
  await g1.page.click('#btnAvoid');
  check('avoid mode pressed', (await g1.page.getAttribute('#btnAvoid', 'aria-pressed')) === 'true');
  check('avoid mode count text', (await text(g1, '#pickCount')).includes('あと15個まで'), await text(g1, '#pickCount'));
  for (let i = 0; i < 15; i++) await clickCand(g1, i);
  list = await cands(g1);
  check('15 avoided', list.filter((x) => x.avoid).length === 15, list.filter((x) => x.avoid).length);
  check('avoid label', list[0].label.includes('おまかせに入れない'), list[0].label);
  check('avoid limit text', (await text(g1, '#pickCount')).includes('15個まで'), await text(g1, '#pickCount'));
  check('16th blocked', list[15].disabled && !list[15].avoid);
  await clickCand(g1, 15);
  check('16th stays not avoided', !(await cands(g1))[15].avoid);
  check('no chosen while avoiding', (await cands(g1)).every((x) => !x.pressed));
  await shot(g1, 'a2-avoid-mode');
  await g1.page.click('#btnAvoid');
  check('avoid button shows count', (await text(g1, '#btnAvoidText')).includes('15個'), await text(g1, '#btnAvoidText'));
  check('normal count text', (await text(g1, '#pickCount')).includes('あと9個'), await text(g1, '#pickCount'));
  await g1.page.click('#btnAutoPick');
  list = await cands(g1);
  const g1Chosen = list.map((x, i) => (x.pressed ? i : -1)).filter((i) => i >= 0);
  check('auto picked only the 9 not avoided', JSON.stringify(g1Chosen) === JSON.stringify([15, 16, 17, 18, 19, 20, 21, 22, 23]), g1Chosen);
  check('avoid button hidden when full', !(await visible(g1, '#btnAvoid')));
  await g1.page.click('#btnSubmitCard');
  room = await roomWhen(code, (r) => cardsOf(r)['あおい']);
  check('g1 card in room', JSON.stringify(sorted(cardsOf(room)['あおい']?.cells || [])) === JSON.stringify([15, 16, 17, 18, 19, 20, 21, 22, 23]), cardsOf(room)['あおい']);
  check('avoid not written to room', !JSON.stringify(room).includes('avoid'));

  // ── ゲスト2（375px）: 選んだものに ✕・✕ をつけたものを自分で選ぶ・おまかせ ──
  await waitScreen(g2, 'picking');
  await clickCand(g2, 0);
  await clickCand(g2, 1);
  await g2.page.click('#btnAvoid');
  await clickCand(g2, 1); // 選んでいたものに ✕ → カードから外れる
  await clickCand(g2, 2);
  await clickCand(g2, 3);
  list = await cands(g2);
  check('chosen then avoided is removed', !list[1].pressed && list[1].avoid, list[1]);
  check('g2 still has 0 chosen', list[0].pressed);
  await g2.page.click('#btnAvoid');
  await clickCand(g2, 3); // ✕ をつけたものを自分で押す → 選べて ✕ は外れる
  list = await cands(g2);
  check('avoided then picked manually', list[3].pressed && !list[3].avoid, list[3]);
  check('375 no overflow', (await overflow(g2)) <= 0, await overflow(g2));
  await shot(g2, 'a3-g2-375');
  await g2.page.click('#btnAutoPick');
  list = await cands(g2);
  const g2Chosen = list.map((x, i) => (x.pressed ? i : -1)).filter((i) => i >= 0);
  check('g2 auto keeps manual and skips avoided', g2Chosen.length === 9 && g2Chosen.includes(0) && g2Chosen.includes(3) && !g2Chosen.includes(1) && !g2Chosen.includes(2), g2Chosen);
  await g2.page.click('#btnSubmitCard');

  // 作りなおすと、前のカードが入った状態から（✕ も残る）
  await g2.page.waitForSelector('#btnRedoCard:not([hidden])');
  await g2.page.click('#btnRedoCard');
  await waitFor(async () => (await cands(g2)).filter((x) => x.pressed).length === 9);
  list = await cands(g2);
  check('redo keeps avoid marks', list[1].avoid && list[2].avoid, [list[1], list[2]]);
  await g2.page.click('#btnSubmitCard');

  // ── ホスト: 代わりのカード（入れないものつき）と自分のカード ──
  await host.page.click('#btnAvoid');
  await clickCand(host, 0);
  await host.page.click('#btnAvoid');
  check('host marked own first item', (await cands(host))[0].avoid);
  await host.page.click('#pickingMenu summary');
  await host.page.click('#btnAddProxy');
  await host.page.fill('#proxyName', 'たろう');
  check('proxy starts with no avoid', (await cands(host)).every((x) => !x.avoid));
  await host.page.click('#btnAvoid');
  for (const i of [4, 5, 6]) await clickCand(host, i);
  await host.page.click('#btnAvoid');
  await host.page.click('#btnAutoPick');
  list = await cands(host);
  const proxyChosen = list.map((x, i) => (x.pressed ? i : -1)).filter((i) => i >= 0);
  check('proxy auto skips avoided', proxyChosen.length === 9 && ![4, 5, 6].some((i) => proxyChosen.includes(i)), proxyChosen);
  await host.page.click('#btnSubmitCard');
  room = await roomWhen(code, (r) => cardsOf(r)['たろう']);
  check('proxy card in room', cardsOf(room)['たろう']?.proxy === true);
  // 保存後も代理用の候補とおまかせボタンは一瞬見える。本人の画面に戻ってから調べる。
  await host.page.waitForSelector('#proxyNameWrap[hidden]', { state: 'attached' });
  await host.page.waitForSelector('#btnAutoPick:enabled');
  list = await cands(host);
  check('host retained only own avoid mark', list.length === 24 && list.every((x, i) => x.avoid === (i === 0)));
  await host.page.click('#btnAutoPick');
  await host.page.click('#btnSubmitCard');
  room = await roomWhen(code, (r) => Object.keys(cardsOf(r)).length === 4);
  check('4 cards', Object.keys(cardsOf(room)).length === 4, Object.keys(cardsOf(room)));

  // みんなにみせる画面: 24個の番号つき候補
  const watchCount = await watch.page.$$eval('#watchCands .sb-cand', (xs) => xs.length);
  check('watch shows 24', watchCount === 24, watchCount);
  check('watch last number', (await watch.page.$$eval('#watchCands .sb-cand__num', (xs) => xs.at(-1).textContent)) === '㉔');
  await shot(watch, 'a4-watch-24');

  // ── ビンゴ: 15回ひいて結果 ──
  await host.page.click('#btnStartPlaying');
  await waitScreen(host, 'playing');
  for (let i = 0; i < 15; i++) {
    await host.page.waitForSelector('#btnDraw:not([aria-disabled])');
    // はじめの2回はキーボードで: 演出が終わってもボタンにフォーカスが残り、つづけて Enter でひける
    if (i === 0) await host.page.focus('#btnDraw');
    if (i === 0) await host.page.keyboard.press('Enter');
    else if (i === 1) {
      // 押しっぱなしにしても、1回しかひかない（自動のくり返しで結果まで進まない）
      const from = Date.now();
      while (Date.now() - from < 3000) { await host.page.keyboard.down('Enter'); await host.page.waitForTimeout(40); }
      await host.page.keyboard.up('Enter');
      const held = ((await roomOf(code)).drawn || []).length;
      check('holding Enter draws once', held === 2, held);
    } else await host.page.click('#btnDraw');
    await roomWhen(code, (r) => (r.drawn || []).length === i + 1);
  }
  room = await roomOf(code);
  check('15 drawn, all in range', room.drawn.length === 15 && new Set(room.drawn).size === 15 && room.drawn.every((x) => x >= 0 && x < 24), room.drawn);
  await host.page.waitForSelector('#btnDraw:not([aria-disabled])');
  check('button becomes result', (await text(host, '#btnDraw')).includes('結果を見る'), await text(host, '#btnDraw'));
  check('progress shows 15', (await text(host, '#playingProgress')).includes('15'), await text(host, '#playingProgress'));
  await shot(g1, 'a5-playing-24');
  await host.page.click('#btnDraw');
  await waitScreen(g2, 'result');
  check('375 result no overflow', (await overflow(g2)) <= 0);
  await shot(g1, 'a6-result');

  // ── もう一度: 16個のゲームは themeId に置く・入れないものは7個まで ──
  await host.page.click('#btnAgain');
  await waitScreen(host, 'waiting');
  check('count kept as 24', (await segs(host, 'countChoices')).includes('24個*'), await segs(host, 'countChoices'));
  await host.page.click('#countChoices .sb-seg__btn[data-value="16"]');
  check('draws back to 16 options', JSON.stringify(await segs(host, 'drawChoices')) === JSON.stringify(['8回', '10回*', '12回']));
  await host.page.click('#themeChoices .sb-theme');
  await host.page.click('#btnStartPicking');
  room = await roomWhen(code, (r) => r.status === 'picking' && r.round === 2);
  check('16 items, themeId', (room.items || []).length === 16 && room.themeId === themeId && room.wideThemeId == null, { n: (room.items || []).length, t: room.themeId, w: room.wideThemeId });
  check('drawTotal 10', room.drawTotal === 10);
  await waitFor(async () => (await cands(g1)).length === 16);
  check('g1 avoid reset for new game', (await cands(g1)).every((x) => !x.avoid));
  await g1.page.click('#btnAvoid');
  check('limit 7 for 16', (await text(g1, '#pickCount')).includes('あと7個まで'), await text(g1, '#pickCount'));
  for (let i = 0; i < 8; i++) await clickCand(g1, i);
  check('only 7 avoided', (await cands(g1)).filter((x) => x.avoid).length === 7);
  await g1.page.click('#btnAutoPick');
  list = await cands(g1);
  check('auto exits avoid mode', (await g1.page.getAttribute('#btnAvoid', 'aria-pressed')) === 'false');
  check('16: auto picks the rest', list.filter((x) => x.pressed).length === 9 && list.slice(0, 7).every((x) => !x.pressed), list.map((x) => x.pressed));

  // ── 20・24個のルームは、16個しか知らない古い画面では「画面が古いみたい」になる（wideThemeId を読まない） ──
  // （ここでは、知らない wideThemeId のルームを今の画面が古い案内にすることだけを確かめる）
  await rest('PATCH', L.ROOMS + '/' + code, { wideThemeId: 'no-such-theme', themeId: null });
  await waitFor(async () => (await text(g1, '#waitingLead')).includes('画面が古い'));
  check('unknown wide theme shows stale', (await text(g1, '#waitingLead')).includes('画面が古い'));

  await finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
