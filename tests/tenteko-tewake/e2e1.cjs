// てんてこてわけ E2E その1: ホスト・参加者2人（1人は375px）・途中参加1人
// 作成・参加・設定・はじめる・札を取る・手順（押す・使う・たのむ・わたす・なしで進む・ゲージ・選ぶ）・そろう・
// 読み直し・退出した人の札を引きつぐ・途中参加・時間切れ・おしまい・もう一回・進行だけのホスト・ここでおしまい・ルームを閉じる
const path = require('path');
const L = require('./lib.cjs');
const { check, sleep, text, visible, waitVisible, waitHidden, waitText, overflow, rest, roomOf, shot } = L;
const DATA = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'data.js'));
const Engine = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'engine.js'));

const mapOf = (v) => { const o = {}; if (!v) return o; if (Array.isArray(v)) v.forEach((x, i) => { if (x != null) o[i] = x; }); else Object.keys(v).forEach((k) => { if (v[k] != null) o[k] = v[k]; }); return o; };
const themeOf = (room) => DATA.themes.find((t) => t.id === room.play.theme);
const completedOf = (room) => Engine.completedOrders(themeOf(room), room.play.seed, room.play.parts, mapOf(room.play.done));

// 画面のボタンを順に押す代役。good: まちがえない / わたすも押す
function startBot(c) {
  return c.page.evaluate(() => {
    clearInterval(window.__botT);
    window.__gives = window.__gives || 0;
    window.__botT = setInterval(() => {
      document.querySelectorAll('#askList .tw-ask__btn:not(:disabled)').forEach((b) => { window.__gives += 1; b.click(); });
      for (const id of ['slot0', 'slot1']) {
        const box = document.getElementById(id);
        const b = (k) => box.querySelector(`.tw-act[data-kind="${k}"]:not(:disabled)`);
        if (b('next')) { b('next').click(); continue; }
        if (b('tap')) { b('tap').click(); continue; }
        if (b('use')) { b('use').click(); continue; }
        if (b('ask')) { b('ask').click(); continue; }
        if (b('heat')) { b('heat').click(); continue; }
        if (b('stop')) { if (box.querySelector('.tw-gauge__fill.is-zone')) b('stop').click(); continue; }
        if (b('pick0')) { b('pick0').click(); continue; }
      }
    }, 120);
  });
}
const stopBot = (c) => c.page.evaluate(() => clearInterval(window.__botT));
const kindOf = (c, slot) => c.page.evaluate((id) => document.querySelector(`#${id} .tw-act:not(:disabled)`)?.dataset.kind || '', slot);
const clickKind = (c, slot, kind) => c.page.evaluate(([id, k]) => { const b = document.querySelector(`#${id} .tw-act[data-kind="${k}"]:not(:disabled)`); if (b) b.click(); return !!b; }, [slot, kind]);
const waitGo = (c) => c.page.waitForFunction(() => !!document.querySelector('#slot0 .tw-slot__dish'), null, { timeout: 12000 });

(async () => {
  const server = await L.startServer();
  await L.loadRules();
  await L.launch();
  const host = await L.newClient('host');
  const ao = await L.newClient('ao');
  const mi = await L.newClient('midori', { viewport: { width: 375, height: 800 } });

  // ── はじめの画面 ──
  await L.open(host);
  check('A1 title', (await host.page.title()) === 'てんてこてわけ | あそびのたな');
  check('A2 entry buttons', await visible(host, '#btnGoCreate') && await visible(host, '#btnGoJoin'));
  await L.open(mi);
  check('A3 top 375 no overflow', (await overflow(mi)) <= 0, await overflow(mi));
  await shot(host, 'top');

  // ── 作成・参加・待合室 ──
  await host.page.click('#btnGoCreate');
  await host.page.click('#btnCreateRoom');
  check('B1 empty name error', (await text(host, '#createError')).includes('名前'));
  const code = await L.createRoom(host, 'ホスト');
  check('B2 stats room-create', await L.waitStats(host, 'room-create', 1));
  await L.joinRoom(ao, 'あお', code);
  await L.joinRoom(mi, 'みどり', code);
  await waitText(host, '#lobbyCount', '3人');
  check('B3 lobby count', (await text(host, '#lobbyCount')) === '3人');
  check('B4 host sees settings', await visible(host, '#lobbyHost') && !(await visible(host, '#lobbyInfo')));
  check('B5 guest sees summary', await visible(ao, '#lobbyInfo') && !(await visible(ao, '#lobbyHost')));
  check('B6 start note', (await text(host, '#startNote')).includes('3人'));
  check('B7 url cleaned', !(await ao.page.evaluate(() => location.search)));
  await L.seg(host, 'themeOpts', 'せんたく');
  await waitText(ao, '#lobbyRule', 'せんたく');
  check('B8 theme note', (await text(host, '#themeNote')).includes('洗濯かご'));
  await L.seg(host, 'themeOpts', 'おまかせ');
  await waitText(ao, '#lobbyRule', 'おまかせ');
  await L.seg(host, 'themeOpts', 'ごはん');
  await L.seg(host, 'minOpts', '2分');
  await L.seg(host, 'levelOpts', 'ゆっくり');
  await waitText(ao, '#lobbyRule', 'ゆっくり');
  await L.seg(host, 'levelOpts', 'ふつう');
  await waitText(mi, '#lobbyRule', '題材: ごはん　時間: 2分　ゲージの速さ: ふつう');
  check('B9 lobby 375 no overflow', (await overflow(mi)) <= 0, await overflow(mi));
  await shot(host, 'lobby-host');
  await shot(mi, 'lobby-375');

  // ── はじめる ──
  await host.page.click('#btnStart');
  await waitVisible(ao, '#screen-play');
  check('C1 ready shown', await visible(ao, '#playReady') && /^[123]$/.test(await text(ao, '#readyText')));
  check('C2 stats', await L.waitStats(host, 'start', 1) && await L.waitStats(host, 'players-3', 1) && await L.waitStats(host, 'theme-gohan', 1) && await L.waitStats(host, 'level-normal', 1));
  let room = await roomOf(code);
  check('C3 play data', room.status === 'play' && room.play.theme === 'gohan' && room.play.parts === 4 && room.play.seats.length === 3 && room.play.endAt - room.play.startAt === 120000, room.play);
  await Promise.all([waitGo(host), waitGo(ao), waitGo(mi)]);
  await waitHidden(ao, '#playReady');
  await sleep(600);
  room = await roomOf(code);
  const claim0 = mapOf(room.play.claim);
  check('C4 six tickets claimed, all different', Object.keys(claim0).length === 6 && new Set(Object.keys(claim0)).size === 6, claim0);
  check('C5 two each', ['ホスト', 'あお', 'みどり'].every((n) => Object.values(claim0).filter((x) => x === n).length === 2), claim0);
  check('C6 shelf has items', (await host.page.evaluate(() => document.querySelectorAll('#shelfList .tw-chip').length)) >= 2);
  check('C7 tip shown', (await text(host, '#slot0 .tw-slot__tip')).length > 5);

  // ── ホストが手で進める（わざと変なできあがりにする）──
  let flawed = false;
  const hostT = await host.page.evaluate(() => 0);
  for (let guard = 0; guard < 40; guard += 1) {
    if (await host.page.evaluate(() => !!document.querySelector('#slot0 .tw-slot__result'))) break;
    const kind = await kindOf(host, 'slot0');
    if (kind === 'heat') {
      await clickKind(host, 'slot0', 'heat');
      check('D1 gauge runs', await visible(host, '#slot0 .tw-gauge'));
      // 止めずに放っておくと、おそい側でひとりでに終わる
      await host.page.waitForFunction(() => !document.querySelector('#slot0 .tw-gauge'), null, { timeout: 15000 });
      flawed = true;
    } else if (kind === 'ask') {
      await clickKind(host, 'slot0', 'ask');
      await host.page.waitForFunction(() => !!document.querySelector('#slot0 .tw-act[data-kind="skip"]'));
      const asks = (await roomOf(code)).play.asks || {};
      check('D2 ask written', Object.values(asks).some((a) => a.from === 'ホスト' && a.to && a.item), asks);
      await sleep(900); // たのんだすぐあとは、「なしで進む」を受け付けない
      await clickKind(host, 'slot0', 'skip');
      flawed = true;
    } else if (kind.startsWith('pick')) {
      await clickKind(host, 'slot0', 'pick1');
      flawed = true;
    } else if (kind) {
      await clickKind(host, 'slot0', kind);
    }
    await sleep(120);
  }
  check('D3 host finished a ticket', await visible(host, '#slot0 .tw-slot__result'));
  if (flawed) check('D4 odd result card', await host.page.evaluate(() => document.querySelector('#slot0').classList.contains('tw-slot--odd')));
  room = await roomOf(code);
  const doneVals = Object.values(mapOf(room.play.done));
  check('D5 done holds only marks', doneVals.length >= 1 && doneVals.every((v) => v === '-' || Engine.CODE_RE.test(v)), doneVals);
  check('D6 flaw recorded', !flawed || doneVals.some((v) => v !== '-'), doneVals);
  await shot(host, 'play-host-result-card');

  // ── 代役でみんな進める ──
  await Promise.all([startBot(host), startBot(ao), startBot(mi)]);
  await host.page.waitForFunction(() => Number(document.querySelector('#hudCount').textContent) >= 1, null, { timeout: 70000 });
  check('E1 news shown', await visible(host, '#playNews') && (await text(host, '#newsTitle')).startsWith('そろった！'));
  await ao.page.waitForFunction(() => Number(document.querySelector('#hudCount').textContent) >= 1, null, { timeout: 5000 });
  check('E2 board lists done order', (await host.page.evaluate(() => document.querySelectorAll('#doneList .tw-doneitem').length)) >= 1);
  await shot(host, 'play-host');
  await shot(mi, 'play-375');
  check('E3 play 375 no overflow', (await overflow(mi)) <= 0, await overflow(mi));
  check('E4 play 1100 no overflow', (await overflow(host)) <= 0, await overflow(host));
  await sleep(4000);
  const gives = (await Promise.all([host, ao, mi].map((c) => c.page.evaluate(() => window.__gives || 0)))).reduce((a, b) => a + b, 0);
  check('E5 items were handed over', gives >= 1, gives);
  // だれが仕上げたかは画面に出ない
  const boardText = await text(host, '#board');
  check('E6 board has no player names', !['あお', 'みどり'].some((n) => boardText.includes(n)), boardText.slice(0, 80));

  // ── 読み直し: 自分の札にもどる ──
  // 読み直すあいだは在室が消えるので、手のあいた作業台があると、ほかの人が札を引きつぐ（決まりどおり）。
  // みんなの代役を止め、全員の作業台が2まいともうまるのを待ってから読み直す（引きつぎが起きにくい形にする）
  await Promise.all([stopBot(host), stopBot(ao), stopBot(mi)]);
  const full = () => ['slot0', 'slot1'].every((id) => /^\d+\|/.test(document.getElementById(id).dataset.sig || ''));
  await Promise.all([host, ao, mi].map((c) => c.page.waitForFunction(full, null, { timeout: 8000 })));
  await sleep(300);
  room = await roomOf(code);
  const mine = (r) => Object.entries(mapOf(r.play.claim)).filter(([t, n]) => n === 'あお' && mapOf(r.play.done)[t] == null).map(([t]) => t).sort();
  const aoBefore = mine(room);
  await ao.page.reload();
  await L.gate(ao);
  await waitGo(ao);
  await ao.page.waitForFunction(full, null, { timeout: 8000 });
  room = await roomOf(code);
  const aoAfter = mine(room);
  const aoDom = (await ao.page.evaluate(() => ['slot0', 'slot1'].map((id) => document.getElementById(id).dataset.sig.split('|')[0]))).sort();
  // 残っていた自分の札にもどる。読み直すあいだに仕上がった・引きつがれた札は、なくならずにだれかの札になっている
  const kept = aoBefore.filter((t) => aoAfter.includes(t));
  const moved = aoBefore.filter((t) => !aoAfter.includes(t));
  const movedOk = moved.every((t) => mapOf(room.play.done)[t] != null || (mapOf(room.play.claim)[t] && mapOf(room.play.claim)[t] !== 'あお'));
  check('F1 reload keeps own tickets', aoBefore.length === 2 && kept.length >= 1 && movedOk && aoAfter.length === 2 && JSON.stringify(aoDom) === JSON.stringify(aoAfter), { aoBefore, aoAfter, aoDom, moved, claim: room.play.claim });
  await Promise.all([startBot(host), startBot(mi)]);
  await startBot(ao);

  // ── 退出した人の札を、ほかの人が引きつぐ ──
  await stopBot(mi);
  await mi.page.click('#btnLeave');
  await waitVisible(mi, '#screen-top');
  await host.page.waitForFunction(() => true);
  let orphanLeft = -1;
  for (let i = 0; i < 80; i += 1) {
    room = await roomOf(code);
    const done = mapOf(room.play.done);
    orphanLeft = Object.entries(mapOf(room.play.claim)).filter(([t, n]) => n === 'みどり' && done[t] == null).length;
    if (orphanLeft === 0) break;
    await sleep(250);
  }
  check('G1 left player tickets taken over', orphanLeft === 0, orphanLeft);
  check('G2 left player removed', !room.players['みどり']);

  // ── 途中参加: すぐ遊べる ──
  const ki = await L.newClient('kiiro');
  await L.joinRoom(ki, 'きいろ', code);
  await waitVisible(ki, '#screen-play');
  await waitGo(ki);
  check('H1 late joiner gets tickets', await visible(ki, '#slot0 .tw-slot__dish'));
  check('H2 late joiner shelf note', (await text(ki, '#shelfList')).includes('持っていない'));
  await startBot(ki);
  await sleep(3000);

  // ── 時間切れ → おしまい ──
  await rest('PUT', `${L.ROOMS}/${code}/play/endAt`, Date.now() + 1500);
  await waitVisible(host, '#screen-result', 12000);
  await waitVisible(ao, '#screen-result');
  await waitVisible(ki, '#screen-result');
  room = await roomOf(code);
  const completed = completedOf(room);
  check('I1 status result', room.status === 'result');
  check('I2 result number', Number(await text(host, '#resNum')) === completed.length && completed.length >= 1, { shown: await text(host, '#resNum'), want: completed.length });
  check('I3 same number for guest', (await text(ao, '#resNum')) === (await text(host, '#resNum')));
  check('I4 result list', (await host.page.evaluate(() => document.querySelectorAll('#resList .tw-doneitem').length)) === completed.length);
  check('I5 host again button, guest waits', await visible(host, '#btnAgain') && !(await visible(ao, '#btnAgain')) && await visible(ao, '#resWait'));
  const oddNames = new Set();
  Object.entries(mapOf(room.play.done)).forEach(([t, v]) => { const info = Engine.ticketInfo(themeOf(room), room.play.seed, room.play.parts, Number(t)); const r = Engine.resultName(info.dish, v); if (r.odd) oddNames.add(r.name); });
  check('I6 odd list', (await host.page.evaluate(() => document.querySelectorAll('#resOdd .tw-zukan__item').length)) === oddNames.size, oddNames.size);
  check('I7 tips shown', (await host.page.evaluate(() => document.querySelectorAll('#resTips li').length)) >= 1);
  const resultText = await text(host, '#screen-result');
  check('I8 result has no player names', !['あお', 'みどり', 'きいろ'].some((n) => resultText.includes(n)));
  if (oddNames.size) {
    check('I9 zukan saved on this device', await host.page.evaluate(() => (JSON.parse(localStorage.getItem('tentekotewake_zukan') || '{}').gohan || []).length) >= 1);
    check('I10 first time badge', (await host.page.evaluate(() => document.querySelectorAll('#resOdd .tw-zukan__new').length)) >= 1);
  }
  await shot(host, 'result-host');
  await ao.page.setViewportSize({ width: 375, height: 800 });
  check('I11 result 375 no overflow', (await overflow(ao)) <= 0, await overflow(ao));
  await shot(ao, 'result-375');
  await ao.page.setViewportSize({ width: 1100, height: 900 });
  // 読み直しても、おしまいの画面にもどる。「はじめて」の印は出しなおさない（ずかんに入ったあと）
  await host.page.reload();
  await L.gate(host);
  await waitVisible(host, '#screen-result');
  check('I12 result after reload', Number(await text(host, '#resNum')) === completed.length);

  // ── もう一回 ──
  await host.page.click('#btnAgain');
  await waitVisible(ao, '#screen-lobby');
  await waitVisible(ki, '#screen-lobby');
  room = await roomOf(code);
  check('J1 back to lobby', room.status === 'waiting' && !room.play && room.settings.lastTheme === 'gohan', room.settings);
  check('J2 stats again', await L.waitStats(host, 'again', 1));

  // ── 進行だけのホスト・おべんとう・ここでおしまい ──
  await host.page.uncheck('#setHostPlays');
  await waitText(ao, '#lobbyPlayers', '進行役');
  await L.seg(host, 'themeOpts', 'おべんとう');
  await waitText(host, '#startNote', '2人');
  await host.page.click('#btnStart');
  await waitVisible(host, '#screen-play');
  await Promise.all([waitGo(ao), waitGo(ki)]);
  room = await roomOf(code);
  check('K1 three parts for two players', room.play.parts === 3 && room.play.seats.length === 2 && room.play.theme === 'bento', room.play);
  check('K2 host has no station', !(await visible(host, '#station')) && await visible(host, '#board'));
  await Promise.all([startBot(ao), startBot(ki)]);
  await host.page.waitForFunction(() => Number(document.querySelector('#hudCount').textContent) >= 1, null, { timeout: 60000 });
  check('K3 watching host sees done order', (await host.page.evaluate(() => document.querySelectorAll('#doneList .tw-doneitem').length)) >= 1);
  await shot(host, 'play-watch');
  await host.page.click('#btnEndNow');
  await waitVisible(ao, '#screen-result');
  check('K4 ended by host', (await roomOf(code)).status === 'result' && (await text(ao, '#resLabel')).includes('おべんとう'));

  // ── ルームを閉じる ──
  await host.page.click('#btnLeave');
  await waitVisible(host, '#screen-top');
  await waitVisible(ao, '#screen-top');
  await L.waitToast(ao, 'ルームが閉じられた');
  check('L1 room removed', (await roomOf(code)) === null);

  await L.finishAll(server);
})().catch(async (error) => { console.error(error); process.exit(1); });
