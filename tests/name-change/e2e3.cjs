// ネームチェンジ E2E その3: 2人が同じ「変更後の名前」にした回（2026-12-28 オーナー判断）
//  A. 見分けられないカードどうしで入れかわっていても、正解に数える
//  B. ちがう名前の人と取りちがえた分は、数えない。だれの正解かも、ずれない
const L = require('./lib.cjs');
const { check, sleep } = L;

async function createRoom(c, name) {
  await L.open(c);
  await c.page.click('button[onclick="goHostSetup()"]');
  await c.page.fill('#host-nickname', name);
  await c.page.click('#host-create-btn');
  await L.waitVisible(c, '#waiting-host-ctrl', 10000);
  return c.page.evaluate(() => state.roomCode);
}
async function joinRoom(c, name, code) {
  await L.open(c, '?room=' + code);
  await c.page.fill('#guest-nickname', name);
  await c.page.click('#guest-join-btn');
  await L.waitVisible(c, '#waiting-guest-msg', 10000);
}
const waitScreen = (c, name, timeout = 10000) => c.page.waitForFunction((n) => state.currentScreen === n, name, { timeout });
const pick = (c, changer, original) => c.page.click(`.vote-card[data-changer="${changer}"] .vote-opt[data-original="${original}"]`);
const mobile = { viewport: { width: 375, height: 812 } };

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('gm', { viewport: { width: 1280, height: 720 } });
  const names = { あお: 'ねこ', みどり: 'ねこ', そら: 'いぬ' }; // 元の名前: 変更後の名前
  const people = {};
  const code = await createRoom(H, 'ジーエム');
  for (const n of [...Object.keys(names), 'みく', 'りく', 'かい']) { people[n] = await L.newClient(n, mobile); await joinRoom(people[n], n, code); }
  await H.page.waitForFunction(() => !document.getElementById('waiting-start-btn').disabled && Object.keys(state.lastRoom.players).length === 7);
  await H.page.click('#waiting-start-btn');
  for (const c of Object.values(people)) await waitScreen(c, 'naming');
  await sleep(600);
  for (const [n, to] of Object.entries(names)) {
    await people[n].page.fill('#changed-name-input', to);
    await people[n].page.click('button[onclick="submitChangedName()"]');
  }
  for (const n of ['みく', 'りく', 'かい']) await people[n].page.click('button[onclick="submitAsVoter()"]');
  await H.page.waitForFunction(() => Object.values(state.lastRoom.players).filter((p) => !p.isHost && p.ready).length === 6);
  await H.page.locator('button[onclick="hostStartVoting()"]:visible').first().click();
  for (const n of ['みく', 'りく', 'かい']) await waitScreen(people[n], 'voting');
  await sleep(600);

  // カード（出した人）→ えらんだ人
  const votes = {
    みく: { あお: 'みどり', みどり: 'あお', そら: 'そら' }, // 「ねこ」の2人が入れかわり → 3人とも正解
    りく: { みどり: 'あお', あお: 'そら', そら: 'みどり' }, // 「ねこ」のどちらかで「あお」をえらんだだけ → あおだけ正解
    かい: { あお: 'あお', みどり: 'みどり', そら: 'そら' }, // そのまま → 3人とも正解
  };
  for (const [n, v] of Object.entries(votes)) {
    for (const [card, who] of Object.entries(v)) await pick(people[n], card, who);
    await people[n].page.click('#voting-submit-btn');
  }
  await H.page.waitForFunction(() => ['みく', 'りく', 'かい'].every((n) => state.lastRoom.players[n].votes));
  check('A0 同じ名前のカードが2枚ならぶ', (await people['みく'].page.$$eval('.vote-card .changed-name-label', (els) => els.map((e) => e.textContent.trim()))).filter((t) => t === 'ねこ').length === 2);
  await H.page.locator('button[onclick="hostStartRevealing()"]:visible').first().click();
  const all = [H, ...Object.values(people)];
  for (const c of all) await waitScreen(c, 'revealing');

  // 期待する正解の数を、決まりから数える: その人と同じ変更後の名前のカードのどれかで、その人をえらんだ人
  const want = Object.fromEntries(Object.keys(names).map((n) => [n,
    Object.values(votes).filter((v) => Object.entries(v).some(([card, who]) => who === n && names[card] === names[n])).length]));
  check('A1 決まりから数えた正解の数（あお3・みどり2・そら2）', want['あお'] === 3 && want['みどり'] === 2 && want['そら'] === 2, want);
  for (const c of all) {
    const rows = await c.page.$$eval('.result-item', (els) => Object.fromEntries(els.map((e) => [e.querySelector('.result-original').textContent.trim(), e.querySelector('.result-count').textContent.trim()])));
    check(`B1 結果の人数 [${c.label}]`, Object.keys(names).every((n) => rows[n] === `3人中${want[n]}人正解`), rows);
  }
  await L.shot(H, 'twins-result-1280', false);
  await L.shot(people['みく'], 'twins-result-375');

  // ── C. 発表のあいだに、同じ名前の片方が抜ける（GMの通信が切れたときの「トップへ戻る」）。のこった人の正解の数は変わらない ──
  await H.page.evaluate(() => firebase.database().goOffline());
  const exit = people['みどり'].page.locator('button:visible', { hasText: 'トップへ戻る' }).first();
  await exit.waitFor({ timeout: 8000 });
  await sleep(600);
  await exit.click();
  await people['あお'].page.waitForFunction(() => !state.lastRoom.players['みどり']);
  await H.page.evaluate(() => firebase.database().goOnline());
  await H.page.waitForFunction(() => !state.lastRoom.players['みどり'] && state.lastRoom.hostConnected === true);
  for (const c of all.filter((x) => x !== people['みどり'])) {
    const rows = await c.page.$$eval('.result-item', (els) => Object.fromEntries(els.map((e) => [e.querySelector('.result-original').textContent.trim(), e.querySelector('.result-count').textContent.trim()])));
    check(`C1 片方が抜けても、のこった人の数は同じ [${c.label}]`, !rows['みどり'] && ['あお', 'そら'].every((n) => rows[n] === `3人中${want[n]}人正解`), rows);
  }
  await L.finishAll(server);
})().catch(async (e) => { console.error(e); process.exit(1); });
