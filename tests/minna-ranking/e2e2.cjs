// みんなでランキング E2E その2（2026-12-24）: 途中で戻った子・タイの組・結果のあとの退出（隔離エミュレーター）
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

(async () => {
  const server = await L.startServer();
  await L.loadRules();
  await L.launch();
  const host = await L.newClient('host');
  const ao = await L.newClient('ao');
  const mi = await L.newClient('mi', { viewport: { width: 375, height: 812 } });
  const ki = await L.newClient('ki');
  const rows = (c, id) => c.page.evaluate((i) => [...document.querySelectorAll(`#${i} li`)].map((li) => [...li.children].slice(0, 2).map((n) => n.textContent).join(' ')), id);

  const code = await L.createRoom(host, 'ホスト');
  for (const [c, name] of [[ao, 'あお'], [mi, 'みどり'], [ki, 'きい']]) {
    await L.joinRoom(c, name, code);
    await L.waitText(host, '#waitingPlayers', name);
  }

  // ── 始める瞬間にいなかった子が戻ると、このお題の遊ぶ人に入る ──
  await ki.page.goto('about:blank');
  await host.page.waitForFunction(() => !document.querySelector('#waitingPlayers').textContent.includes('きい'));
  await host.page.click('#btnStartRound');
  await L.waitVisible(host, '#hostRankTools');
  check('始めたとき: いない子は入っていない', !(await roomOf(code)).roundOrder.includes('きい'));
  await L.open(ki);
  await L.waitVisible(ki, '#guestRankEditor');
  await L.waitText(host, '#rankProgress', 'きい');
  check('戻った子: このお題の遊ぶ人に入る', (await roomOf(code)).roundOrder.join() === 'あお,みどり,きい', (await roomOf(code)).roundOrder);
  // ── タイの組: 先頭をランク外にしても、組の間を通っても、選んでいないカードとタイにならない ──
  const press = (n, label) => mi.page.locator(`#rankList li:nth-child(${n}) button`, { hasText: label }).click();
  const names = (await rows(mi, 'rankList')).map((s) => s.split(' ')[1]);
  const order = async () => (await rows(mi, 'rankList')).slice(0, 4).join();
  await press(3, '上とタイ');
  await press(2, 'ランク外へ');
  check('タイの先頭をランク外: 残りは2位のまま', (await order()).startsWith(`1位 ${names[0]},2位 ${names[2]},3位 ${names[3]}`), await order());
  await press(3, '上とタイ');
  await press(4, '上へ');
  check('組をとびこす: タイの組はそのまま', (await order()) === `1位 ${names[0]},2位 ${names[4]},3位 ${names[2]},3位 ${names[3]}`, await order());

  // ── 戻った子だけが提出しても、予想・公開・結果に出る ──
  await ki.page.click('#btnSubmitRank');
  await L.waitVisible(ki, '#guestRankSubmitted');
  await L.waitText(host, '#rankProgress', '提出済み');
  await host.page.click('#btnGoGuess');
  await L.waitVisible(mi, '#guestGuessTools');
  const room = await roomOf(code);
  check('戻った子: 予想の対象になる', (room.targets || []).join() === 'きい', room.targets);
  const first = room.submissions['きい'].items[0].text;
  await mi.page.locator('#guessChoices button', { hasText: first }).first().click();
  await L.waitVisible(mi, '#guestGuessWait');
  await host.page.click('#btnReveal');
  await L.waitVisible(host, '#hostRevealTools');
  await host.page.click('#btnNextReveal');
  await L.waitVisible(mi, '#screen-done');
  check('結果: 3人とも出る', (await rows(mi, 'scoreList')).join() === 'あお 0ポイント,みどり 1ポイント,きい 0ポイント', await rows(mi, 'scoreList'));

  // ── 1人だけ提出した子が、結果のあとに退出しても、残った子のポイントは出たまま ──
  await ki.page.click('#btnLeave');
  await L.waitVisible(ki, '#screen-top');
  await mi.page.waitForFunction(() => !document.querySelector('#scoreList').textContent.includes('きい'));
  check('結果のあとの退出: 残った子のポイントが出る', (await rows(mi, 'scoreList')).join() === 'あお 0ポイント,みどり 1ポイント', await rows(mi, 'scoreList'));
  await host.page.click('#btnNextTopic');
  await L.waitVisible(host, '#screen-waiting');
  await sleep(300);
  check('次のお題: 公開の印が消える', (await roomOf(code)).revealed === undefined);

  await host.page.click('#btnLeave');
  await L.waitVisible(mi, '#screen-top');
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
