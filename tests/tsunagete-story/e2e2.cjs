// つなげてストーリー E2E その2: お題を「みんなで投票」で決める（2026-12-14 フィードバック）
// ホスト（書く）・参加者2人（1人は375px）。投票・入れかえ・投票した人の数だけ出す・多いお題に決まる・同じ数ならおまかせ
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const vote = (c, i) => c.page.locator('#tChoices .ts-choice').nth(i).click();
const votesText = (c) => L.text(c, '#tVotes');

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const yu = await L.newClient('yu');
  const mio = await L.newClient('mio', { viewport: { width: 375, height: 812 } });

  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(yu, 'ゆう', code);
  await L.joinRoom(mio, 'みお', code);
  await L.waitText(host, '#lobbyPlayers', 'みお');
  check('V1 お題の選び方は、はじめは「ホストが選ぶ」', (await L.text(yu, '#lobbyRule')).includes('お題: ホストが選ぶ') && (await roomOf(code)).settings.themeMode === 'on');
  check('V2 お題は ホストが選ぶ・みんなで投票・なし の3つ', (await host.page.$$eval('#themeOpts button', (b) => b.map((x) => x.textContent).join(','))) === 'ホストが選ぶ,みんなで投票,なし');
  await L.seg(host, 'themeOpts', 'みんなで投票');
  await L.waitText(yu, '#lobbyRule', 'お題: みんなで投票');
  check('V3 「みんなで投票」を選ぶと、ルームと説明が変わる', (await roomOf(code)).settings.themeMode === 'vote' && (await L.text(host, '#themeNote')).includes('票がいちばん多いお題'));

  // ── 1回め: 投票 → 入れかえ → 多いお題に決まる ──
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#screen-theme');
  await L.waitVisible(mio, '#screen-theme');
  let room = await roomOf(code);
  const c1 = arr(room.themeChoices);
  check('V4 お題が3つ出て、まだ決まっていない', c1.length === 3 && !room.theme && !room.votes, room);
  check('V5 参加する人もカードを押せる', await yu.page.evaluate(() => document.querySelectorAll('#tChoices button.ts-choice').length === 3));
  check('V6 投票した人 0 / 3人', (await votesText(yu)) === '投票した人 0 / 3人', await votesText(yu));
  check('V7 ホストのボタンは「投票をしめきって書きはじめる」で、だれも投票していないうちは押せない',
    (await L.text(host, '#btnBegin')) === '投票をしめきって書きはじめる' && await host.page.evaluate(() => document.querySelector('#btnBegin').disabled));
  check('V8 参加する人には、しめきりの説明', (await L.text(yu, '#tWait')).includes('同じ数のときはおまかせ') && !(await L.visible(yu, '#tHost')));

  await vote(yu, 0);
  await L.waitText(host, '#tVotes', '1 / 3');
  room = await roomOf(code);
  check('V9 押すと自分の票がルームに入る（入れた人の uid つき）', room.votes?.['ゆう']?.t === c1[0] && room.votes['ゆう'].uid === room.players['ゆう'].uid, room.votes);
  check('V10 自分の票のカードに色と「投票した」', await yu.page.evaluate(() => {
    const on = document.querySelectorAll('#tChoices .ts-choice.is-on');
    return on.length === 1 && on[0] === document.querySelectorAll('#tChoices .ts-choice')[0] && on[0].textContent.includes('投票した');
  }));
  check('V11 ほかの人の画面には、だれが何に入れたかを出さない', await host.page.evaluate(() => document.querySelectorAll('#tChoices .ts-choice.is-on').length === 0)
    && !(await L.text(host, '#tChoices')).includes('ゆう'));
  check('V12 ホストは1票からしめきれる', await host.page.evaluate(() => !document.querySelector('#btnBegin').disabled));
  await vote(yu, 1);
  await yu.page.waitForFunction(() => document.querySelectorAll('#tChoices .ts-choice')[1].classList.contains('is-on'));
  room = await roomOf(code);
  check('V13 ほかのカードを押すと入れかわる（数は1のまま）', room.votes?.['ゆう']?.t === c1[1] && (await votesText(host)) === '投票した人 1 / 3人', room.votes);
  // 退出した人と同じ名前で別の人が入ったときのように、uid のちがう票は数えない
  await L.rest('PATCH', L.ROOMS + '/' + code + '/votes', { 'みお': { t: c1[0], uid: 'someone-else' } });
  await sleep(600);
  check('V13b uid のちがう票は数えず、色もつかない', (await votesText(host)) === '投票した人 1 / 3人'
    && await mio.page.evaluate(() => document.querySelectorAll('#tChoices .ts-choice.is-on').length === 0), await votesText(host));
  await vote(mio, 1);
  await vote(host, 2);
  await L.waitText(yu, '#tVotes', '3 / 3');
  check('V14 みんな投票したら一言', (await votesText(yu)).includes('みんな投票したよ'), await votesText(yu));
  check('V15 お題ごとの票の数は出さない', !/[0-9０-９]+\s*票/.test(await L.text(host, '#tChoices')) && !/[0-9０-９]+\s*票/.test(await L.text(yu, '#tChoices')));
  await L.shot(mio, 'v1-vote-375');
  check('V16 375px ではみ出さない', (await L.overflow(mio)) <= 0);
  await host.page.click('#btnBegin');
  await L.waitVisible(yu, '#screen-write');
  room = await roomOf(code);
  check('V17 票がいちばん多いお題（2票）に決まって書きはじめる', room.status === 'write' && room.theme === c1[1] && arr(room.usedThemes).includes(c1[1]) && !room.votes, [room.theme, c1, room.votes]);
  check('V18 書く画面にお題', (await L.text(yu, '#wTheme')).includes('お題'));
  check('V19 利用回数に決まったお題', await L.waitStats(host, 'theme-' + c1[1], 1));

  // ── 2回め: 同じ数（1票ずつ）ならおまかせ ──
  await host.page.click('#btnReadNow');
  await L.waitVisible(yu, '#screen-read', 10000);
  await L.waitVisible(host, '#btnRound', 15000);
  await host.page.click('#btnRound');
  await L.waitVisible(yu, '#screen-theme');
  room = await roomOf(code);
  const c2 = arr(room.themeChoices);
  check('V20 2回めは票が空からはじまる', !room.votes && (await votesText(yu)) === '投票した人 0 / 3人' && !c2.includes(c1[1]), [room.votes, c2]);
  await vote(yu, 0);
  await vote(mio, 2);
  await L.waitText(host, '#tVotes', '2 / 3');
  // おまかせは同じ数のお題の中から（並びの最後を引くようにして、1つめを選ぶだけでないことを見る）
  await host.page.evaluate(() => { window.__rand = Math.random; Math.random = () => 0.999; });
  await host.page.click('#btnBegin');
  await L.waitVisible(yu, '#screen-write');
  await host.page.evaluate(() => { Math.random = window.__rand; });
  room = await roomOf(code);
  check('V21 同じ数のときは、そのお題の中からおまかせ（票のないお題にはならない）', room.theme === c2[2] && room.theme !== c2[1], [room.theme, c2]);

  // ── 3回め: 「ほかの3つにする」で票が消える ──
  await host.page.click('#btnReadNow');
  await L.waitVisible(host, '#btnRound', 15000);
  await host.page.click('#btnRound');
  await L.waitVisible(yu, '#screen-theme');
  await vote(yu, 1);
  await L.waitText(host, '#tVotes', '1 / 3');
  const before = arr((await roomOf(code)).themeChoices);
  await host.page.click('#btnTheme');
  await host.page.waitForFunction((b) => {
    const t = [...document.querySelectorAll('#tChoices .ts-choice__title')].map((n) => n.textContent);
    return t.length === 3;
  }, before);
  await L.waitText(yu, '#tVotes', '0 / 3');
  room = await roomOf(code);
  check('V22 「ほかの3つにする」で票は消える', !room.votes && arr(room.themeChoices).every((id) => !before.includes(id)), [room.votes, room.themeChoices]);
  check('V23 入れかえたあとは、どのカードにも色がない', await yu.page.evaluate(() => document.querySelectorAll('#tChoices .ts-choice.is-on').length === 0));

  // ── ホストが選ぶにもどすと、いままでどおり（参加する人は押せない）──
  // お題の画面に「おしまい」はないので、決めて書いて読んでからおしまいにする
  await vote(host, 0);
  await host.page.waitForFunction(() => !document.querySelector('#btnBegin').disabled);
  await host.page.click('#btnBegin');
  await L.waitVisible(host, '#btnReadNow');
  await host.page.click('#btnReadNow');
  await L.waitVisible(host, '#btnEnd', 15000);
  await host.page.click('#btnEnd');
  await L.waitVisible(yu, '#screen-result');
  await host.page.click('#btnAgain');
  await L.waitVisible(yu, '#screen-lobby');
  await L.seg(host, 'themeOpts', 'ホストが選ぶ');
  await L.waitText(yu, '#lobbyRule', 'お題: ホストが選ぶ');
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#screen-theme');
  check('V24 ホストが選ぶでは、参加する人は押せず、投票した人の数も出さない',
    await yu.page.evaluate(() => document.querySelectorAll('#tChoices button').length === 0) && !(await L.visible(yu, '#tVotes')) && (await L.text(host, '#btnBegin')) === 'このお題で書きはじめる');

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
