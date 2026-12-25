// その13: 2026-12-25 の点検で直したこと（数字だけの名前（待合室の人数・待ち時間・投票でねむる・勝ち））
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

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
