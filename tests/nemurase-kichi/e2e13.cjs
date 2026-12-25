// その13: 2026-12-25 の点検で直したこと（数字だけの名前（待合室の人数・待ち時間・投票でねむる・勝ち）・マップを変えた次の回のドアの部屋の一覧・あそびかたをひらいている間のキー・遊ぶ人の色が重ならない（抜けた子が戻る・進行だけの10人）・前のルームの位置を使わない・近道の中で待合室にもどったあとの進行役の画面）
const L = require('./lib.cjs');
const { E, check, sleep } = L;

const okRole = async (...cs) => { for (const c of cs) if (await L.visible(c, '#ovRole')) await c.page.click('#btnRoleOk'); };
const addBots = async (host, n) => { for (let i = 0; i < n; i++) { await host.page.click('#btnAddBot'); await sleep(250); } };
const far = () => Date.now() + 3600000;
// 役を決める。sleepers のほかは隊員。ロボットのねむらせ屋は動かないように待ち時間を先に置く
const setRoles = async (code, sleepers, patch = {}) => {
  const r = await L.roomOf(code);
  const roles = {};
  r.game.players.forEach((id) => { roles[id] = sleepers.includes(id) ? 'sleeper' : 'crew'; });
  await L.patchGame(code, { roles, cooldown: Object.fromEntries(sleepers.map((id) => [id, far()])), darkReadyAt: 0, doorReadyAt: 0, ...patch });
};
const toLobby = async (host) => {
  await host.page.click('#btnMenu');
  await host.page.click('#btnMenuLobby');
  await L.waitScreen(host, 'waiting');
};
// 1つの場面が途中で止まっても、のこりは確かめる
const part = async (label, fn) => {
  console.log('== ' + label);
  try { await fn(); } catch (e) { check(label + ': 途中で止まった', false, String(e.message).split('\n')[0]); }
};

(async () => {
  const server = await L.startServer();
  await L.launch();

  await part('数字だけの名前（RTDB が配列にして返す）', async () => {
    const host = await L.newClient('num-host');
    const g1 = await L.newClient('num-guest');
    const code = await L.createRoom(host, '0');
    check('ホストの名前が「0」でも、待合室の人数に入る', await L.waitFor(async () => (await L.text(host, '#playerCount')) === '1人', 3000), await L.text(host, '#playerCount'));
    await L.joinRoom(g1, '1', code);
    check('「0」と「1」の2人', await L.waitFor(async () => (await L.text(host, '#playerCount')) === '2人', 3000), await L.text(host, '#playerCount'));
    await addBots(host, 4);
    await host.page.click('#btnStart');
    for (const c of [host, g1]) await L.dismissRole(c);
    await setRoles(code, ['1'], { buttonReadyAt: 1 });
    check('ねむらせ屋「1」に待ち時間が出る', await L.waitFor(async () => (await L.text(g1, '#actSleepCd')) !== '', 3000));
    E.useMap(0);
    await L.teleport(host, E.TABLE.x, E.TABLE.y + E.TABLE.r + 0.3);
    await L.waitText(host, '#actUseLabel', '会議ボタン');
    await host.page.click('#actUse');
    const r = await L.roomWhen(code, (x) => x.game.stage === 'meeting');
    const seq = r.game.meeting.seq;
    for (const id of r.game.players.filter((x) => x.startsWith('*'))) await L.rest('PUT', L.ROOMS + '/' + code + '/r/game/ballots/' + seq + '/' + id, '1');
    await host.page.locator('.nk-vote__row', { hasText: '1' }).filter({ hasNotText: 'ロボ' }).locator('button.nk-vote__main').first().click();
    await host.page.click('.nk-vote__go');
    await g1.page.click('#btnVoteSkip');
    const shown = await L.roomWhen(code, (x) => x.game.result, 20000);
    check('「0」の票も数える（ロボット4つと合わせて5票）', shown.game.result?.counts?.['1'] === 5, shown.game.result);
    const end = await L.roomWhen(code, (x) => x.game.stage === 'end', 20000);
    check('みんなに選ばれた「1」がねむる', JSON.stringify(end.game.asleep || null).includes('voted'), end.game.asleep);
    check('隊員の勝ちでおわる', end.game.stage === 'end' && end.game.winner === 'crew', [end.game.stage, end.game.winner]);
  });

  await part('マップを変えた次の回の「ドアをしめる」', async () => {
    const host = await L.newClient('door-host');
    const code = await L.createRoom(host, 'ホスト', { keepMap: true });
    await addBots(host, 3);
    const openDoors = async () => {
      await host.page.click('#btnStart');
      await L.waitScreen(host, 'game');
      await setRoles(code, ['ホスト']);
      await sleep(400);
      await okRole(host);
      await host.page.click('#actSab');
      await host.page.click('#sabDoor');
      return host.page.$$eval('#sabRooms .nk-word', (xs) => xs.map((b) => b.dataset.room));
    };
    const park = await openDoors();
    E.useMap(1);
    check('パークの部屋が出る', JSON.stringify(park) === JSON.stringify(E.DOOR_ROOMS), park);
    await host.page.click('#btnSabClose');
    await toLobby(host);
    await host.page.selectOption('#set-map', '0');
    await L.roomWhen(code, (r) => r.settings.map === 0);
    const kichi = await openDoors();
    E.useMap(0);
    check('次の回は、ひみつ基地の部屋に変わる', JSON.stringify(kichi) === JSON.stringify(E.DOOR_ROOMS), kichi);
    await L.shot(host, 'e2e13-doors');
    await host.page.click('#sabRooms .nk-word');
    check('押すとドアがしまる', !!(await L.roomWhen(code, (r) => r.game.doors, 3000)).game.doors);
  });

  await part('あそびかたをひらいている間は、キーがゲームに効かない', async () => {
    const host = await L.newClient('howto-host');
    const code = await L.createRoom(host, 'ホスト');
    await addBots(host, 3);
    await host.page.click('#btnStart');
    await L.dismissRole(host);
    await setRoles(code, ['*1'], { buttonReadyAt: 1 });
    E.useMap(0);
    await L.teleport(host, E.TABLE.x, E.TABLE.y + E.TABLE.r + 0.3);
    await L.waitText(host, '#actUseLabel', '会議ボタン');
    await host.page.click('.howto-fab--right');
    await L.waitVisible(host, '.howto-close');
    const before = await L.me(host);
    await host.page.keyboard.down('ArrowDown');
    await sleep(600);
    await host.page.keyboard.up('ArrowDown');
    const after = await L.me(host);
    check('↓を押しても歩かない', before.y === after.y, [before.y, after.y]);
    await host.page.focus('.howto-close');
    await host.page.keyboard.press('Space');
    await sleep(800);
    check('スペースは「とじる」に効く', !(await L.visible(host, '.howto-close')));
    check('会議はひらかない', (await L.roomOf(code)).game.stage === 'play');
    await host.page.keyboard.down('ArrowDown');
    await sleep(500);
    await host.page.keyboard.up('ArrowDown');
    check('とじたら、また歩ける', (await L.me(host)).y > after.y);
  });

  await part('遊ぶ人の色が重ならない', async () => {
    const host = await L.newClient('color-host');
    const a = await L.newClient('color-a');
    const b = await L.newClient('color-b');
    const code = await L.createRoom(host, 'ホスト');
    await L.joinRoom(a, 'あおい', code);
    await addBots(host, 2);
    await host.page.click('#btnStart');
    await L.waitScreen(a, 'game');
    await setRoles(code, ['*2']);
    await sleep(300);
    await okRole(host, a);
    // あおいが抜けたあとに、びーたが途中から入る → あおいが戻る
    await a.page.click('#btnMenu');
    await a.page.click('#btnMenuLeave');
    await L.waitScreen(a, 'top');
    await L.open(b, '?room=' + code);
    await b.page.fill('#guestName', 'びーた');
    await b.page.click('#btnJoinRoom');
    await L.waitScreen(b, 'game');
    await a.page.click('#btnGoJoin');
    await a.page.fill('#guestName', 'あおい');
    await a.page.fill('#joinCode', code);
    await a.page.click('#btnJoinRoom');
    await L.waitScreen(a, 'game');
    let r = await L.roomWhen(code, (x) => x.players['あおい'] && x.players['びーた']);
    check('途中から入った子は、抜けている子とちがう色', r.players['あおい'].color !== r.players['びーた'].color, [r.players['あおい'].color, r.players['びーた'].color]);
    // 前の回から重なったままのルームでも、次の回のはじめに分かれる
    await toLobby(host);
    await L.rest('PUT', L.ROOMS + '/' + code + '/r/players/' + encodeURIComponent('びーた') + '/color', 'blue');
    // 「進行だけ」で、遊ぶ人をちょうど10人にする
    await host.page.selectOption('#set-hostPlays', '0');
    await L.roomWhen(code, (x) => x.settings.hostPlays === 0);
    await addBots(host, 6);
    check('遊ぶ人は10人', await L.waitFor(async () => (await L.text(host, '#playerCount')) === '10人'), await L.text(host, '#playerCount'));
    await host.page.click('#btnStart');
    r = await L.roomWhen(code, (x) => x.status === 'play');
    const colors = Object.values(r.game.colors);
    check('10人とも、ちがう色', colors.length === 10 && new Set(colors).size === 10, r.game.colors);
    check('重なった2人のうち1人は、もとの色のまま', [r.game.colors['あおい'], r.game.colors['びーた']].includes('blue'), r.game.colors);
    const same = r.game.players.every((id) => (id.startsWith('*') ? r.bots[id] : r.players[id]).color === r.game.colors[id]);
    check('待合室の色も同じになる', same, [r.players, r.bots]);
  });

  await part('前のルームの位置を、別のルームで使わない', async () => {
    const host = await L.newClient('pos-host');
    const host2 = await L.newClient('pos-host2');
    const g = await L.newClient('pos-guest');
    const code = await L.createRoom(host, 'ホスト');
    await L.joinRoom(g, 'げすと', code);
    await addBots(host, 2);
    await host.page.click('#btnStart');
    await L.waitScreen(g, 'game');
    await setRoles(code, ['*2']);
    await sleep(300);
    await okRole(host, g);
    E.useMap(0);
    const spot = E.SPOTS.reduce((x, y) => (E.dist(y, E.TABLE) > E.dist(x, E.TABLE) ? y : x));
    await L.teleport(g, spot.x, spot.y + 0.6);
    await sleep(900);
    // 同じルームの読み込み直しは、これまでどおり元の場所から
    await g.page.reload();
    await L.waitScreen(g, 'game');
    await sleep(500);
    check('読み込み直しは元の場所から', E.dist(await L.me(g), { x: spot.x, y: spot.y + 0.6 }) < 0.3, await L.me(g));
    const code2 = await L.createRoom(host2, 'ホスト2');
    await addBots(host2, 2);
    await L.joinRoom(g, 'げすと', code2);
    await host2.page.click('#btnStart');
    await L.waitScreen(g, 'game');
    await sleep(500);
    const at = await L.me(g);
    check('別のルームの1回目は、テーブルのまわりから', E.dist(at, E.TABLE) < E.TABLE.r + 4, [at, E.TABLE]);
  });

  await part('近道の中で待合室にもどったあと、進行だけでも箱が残らない', async () => {
    const host = await L.newClient('vent-host');
    const code = await L.createRoom(host, 'ホスト');
    await addBots(host, 4);
    await host.page.click('#btnStart');
    await L.waitScreen(host, 'game');
    await setRoles(code, ['ホスト']);
    await sleep(400);
    await okRole(host);
    E.useMap(0);
    await L.teleport(host, E.VENTS[0].x, E.VENTS[0].y);
    await sleep(300);
    await host.page.click('#actUse');
    check('近道の箱が出る', await L.waitFor(() => L.visible(host, '#ventBox')));
    await toLobby(host);
    await host.page.selectOption('#set-hostPlays', '0');
    await L.roomWhen(code, (r) => r.settings.hostPlays === 0);
    await host.page.click('#btnStart');
    await L.waitScreen(host, 'game');
    await sleep(800);
    check('進行役の画面に、近道の箱が残らない', !(await L.visible(host, '#ventBox')));
    check('進行役の画面に、使えない地図のボタンが残らない', !(await L.visible(host, '#btnMap')));
    await L.shot(host, 'e2e13-host-only');
  });

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
