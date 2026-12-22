// みんなでランキング E2E その1（2026-12-22）: 1つのお題をひととおり（ホスト・参加者2人〈1人は375px〉。隔離エミュレーター）
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

(async () => {
  const server = await L.startServer();
  await L.loadRules();
  await L.launch();
  const host = await L.newClient('host');
  const ao = await L.newClient('ao');
  const mi = await L.newClient('mi', { viewport: { width: 375, height: 812 } });
  const wide = async (label) => { for (const c of [host, ao, mi]) check(`${label}: 横にはみ出さない ${c.label}`, (await L.overflow(c)) <= 0, await L.overflow(c)); };
  const choose = async (c) => {
    await c.page.waitForFunction(() => document.querySelector('#guessChoices button:not([disabled])'), null, { timeout: 8000 });
    await c.page.locator('#guessChoices button:not([disabled])').first().click();
  };

  // ── 作成・参加・はじめる ──
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(ao, 'あお', code);
  await L.waitText(host, '#waitingPlayers', 'あお');
  check('待合室: 1人でははじめられない', await host.page.evaluate(() => document.querySelector('#btnStartRound').disabled));
  await L.joinRoom(mi, 'みどり', code);
  await L.waitText(host, '#waitingPlayers', 'みどり');
  await host.page.waitForFunction(() => !document.querySelector('#btnStartRound').disabled);
  await wide('待合室');
  await L.shot(host, '01-waiting');
  await host.page.click('#btnStartRound');

  // ── ランキングを作る。途中で読み込み直しても同じお題に戻る ──
  await Promise.all([ao, mi].map((c) => L.waitVisible(c, '#guestRankEditor')));
  await mi.page.reload();
  await L.waitVisible(mi, '#guestRankEditor');
  await sleep(500);
  check('読み込み直し: 在室に戻る', !!(await roomOf(code)).players['みどり']);
  await wide('ランキング');
  await L.shot(mi, '02-ranking-375');
  await ao.page.click('#btnSubmitRank');
  await L.waitVisible(ao, '#guestRankSubmitted');
  await host.page.reload();
  await L.waitVisible(host, '#hostRankTools');
  await sleep(500);
  check('読み込み直し: ホストのまま戻る', (await roomOf(code)).hostConnected === true && (await roomOf(code)).status === 'ranking');
  await mi.page.click('#btnSubmitRank');
  await L.waitVisible(mi, '#guestRankSubmitted');
  check('提出が2人分ある', Object.keys((await roomOf(code)).submissions || {}).length === 2);
  await host.page.click('#btnGoGuess');

  // ── 予想と公開を、人数ぶん ──
  for (let i = 0; i < 2; i += 1) {
    await L.waitVisible(host, '#screen-guess');
    const room = await roomOf(code);
    const target = room.targets[room.targetIndex || 0];
    await choose(target === 'あお' ? mi : ao);
    await L.waitText(host, '#guessProgress', '済み');
    if (i === 0) await wide('予想');
    await host.page.click('#btnReveal');
    await Promise.all([host, ao, mi].map((c) => L.waitVisible(c, '#screen-reveal')));
    check(`公開${i + 1}: ランキングが出る`, (await mi.page.locator('#revealRanking li').count()) > 0);
    if (i === 0) { await wide('公開'); await L.shot(mi, '03-reveal-375'); }
    await host.page.click('#btnNextReveal');
  }
  await Promise.all([host, ao, mi].map((c) => L.waitVisible(c, '#screen-done')));
  await wide('おわり');

  // ── つぎのお題・退出・閉じる ──
  await host.page.click('#btnNextTopic');
  await Promise.all([host, ao, mi].map((c) => L.waitVisible(c, '#screen-waiting')));
  await ao.page.click('#btnLeave');
  await L.waitVisible(ao, '#screen-top');
  await sleep(4500); // 在室の見回りが、退出した人を足し直さない
  check('退出: 在室が消えたまま', !(await roomOf(code)).players?.['あお'], (await roomOf(code)).players);
  await host.page.click('#btnLeave');
  await L.waitVisible(mi, '#screen-top');
  await L.waitVisible(host, '#screen-top');
  await sleep(500);
  check('閉じる: ルームが消える', (await roomOf(code)) === null);
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
