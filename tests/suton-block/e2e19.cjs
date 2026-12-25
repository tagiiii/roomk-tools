// すとんブロック E2E その19: 「押して選べる」のボタン（2026-12-25）
// 送る相手を押している間にほかの人の盤が届いても選べる。スマホで6人のとき、操作のボタン2段が画面に収まる
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, roomWhen, text, waitText, waitFor, shot, overflow, ROOMS } = L;

const waitFalling = (c, timeout = 9000) => c.page.waitForFunction(() => document.querySelector('#screen-play.active') && document.querySelector('#countdown').hidden, null, { timeout });
const targetOf = (c, sel) => c.page.$$eval(sel + ' .sb-target.is-target', (els) => els.map((el) => el.querySelector('.sb-mini__name, .sb-otherlist__name')?.textContent));
const EXTRA = ['そら', 'うみ', 'もり', 'かぜ'];

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('aoi', { viewport: { width: 390, height: 664 } });
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あおい', code);
  await waitText(H, '#lobbyPeople', 'あおい');
  // のこりの4人は、データだけの人にする
  const like = (await roomOf(code)).players['あおい'];
  for (const [i, name] of EXTRA.entries()) await rest('PUT', `${ROOMS}/${code}/players/${name}`, { ...like, uid: 'extra-' + i, joinedAt: Number(like.joinedAt) + i + 1 });
  await waitText(H, '#lobbyPeople', 'かぜ');
  await H.page.click('label:has(input[name="roomMode"][value="battle"])');
  await H.page.click('label:has(input[name="roomTime"][value="0"])');
  await H.page.click('label:has(input[name="roomPick"][value="on"])');
  await roomWhen(code, (r) => r.settings.mode === 'battle' && r.settings.time === 0 && r.settings.pick === true);
  await H.page.click('#btnStartGame');
  await Promise.all([H, A].map((c) => waitFalling(c)));
  const R = (await roomOf(code)).round;
  check('V0 6人ではじまる', R.players.length === 6, R.players);

  // sel のボタンの上で押したまま、ほかの人（かぜ）の盤を届かせてから離す
  let sent = 0;
  async function pressDuringUpdate(c, sel) {
    const box = await (await c.page.$(sel)).boundingBox();
    await c.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await c.page.mouse.down();
    sent += 1;
    await rest('PUT', `${ROOMS}/${code}/boards/かぜ`, { round: R.id, lines: 0, pieces: 1, sent, done: false, out: false });
    await sleep(500);
    await c.page.mouse.up();
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  await pressDuringUpdate(H, '#others [data-name="うみ"]');
  check('V1 広い画面: 押している間にほかの人の盤が届いても、押した人が送る相手になる', await waitFor(async () => same(await targetOf(H, '#others'), ['うみ']), 1500), await targetOf(H, '#others'));
  check('V2 押している間に届いた盤も、離したあとに出る', await waitFor(async () => (await text(H, '#others [data-name="かぜ"] .sb-mini__lines')).startsWith(sent + '段'), 1500), await text(H, '#others [data-name="かぜ"]'));
  await pressDuringUpdate(H, '#counterBtn');
  check('V3 「ねらってきた人みんなに送る」も同じ', await waitFor(() => H.page.$eval('#counterBtn', (el) => el.classList.contains('is-on')), 1500));
  await pressDuringUpdate(A, '#othersList [data-name="うみ"] button');
  check('V4 スマホの一覧も同じ', await waitFor(async () => same(await targetOf(A, '#othersList'), ['うみ']), 1500), await targetOf(A, '#othersList'));
  // ボタンの外で離したら選ばない。そのあとも、ほかの人の欄は新しくなる
  const box = await (await H.page.$('#others [data-name="もり"]')).boundingBox();
  await H.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await H.page.mouse.down();
  await H.page.mouse.move(5, 300);
  await H.page.mouse.up();
  sent += 1;
  await rest('PATCH', `${ROOMS}/${code}/boards/かぜ`, { sent });
  check('V5 外で離すと選ばず、ほかの人の欄は新しくなる', await waitFor(async () => (await text(H, '#others [data-name="かぜ"] .sb-mini__lines')).startsWith(sent + '段'), 1500) && !(await targetOf(H, '#others')).includes('もり'));
  await shot(H, 'e2e19-wide');
  // ── スマホで、操作のボタン2段が画面に収まる ──
  for (const [width, height] of [[390, 664], [375, 667], [375, 812]]) {
    await A.page.setViewportSize({ width, height });
    await sleep(300);
    const m = await A.page.evaluate(() => ({ pad: Math.round(document.querySelector('.sb-pad').getBoundingClientRect().bottom + scrollY), rows: [...document.querySelectorAll('#othersList .sb-target')].map((el) => el.offsetHeight), counter: document.querySelector('#counterBtn').offsetHeight }));
    check(`V6 ${width}×${height}: 操作のボタンが下に切れない`, m.pad <= height && m.rows.length === 4 && m.rows.every((h) => h >= 28) && m.counter >= 44, m);
    check(`V7 ${width}×${height}: 横にはみ出さない`, (await overflow(A)) <= 0);
    await shot(A, `e2e19-${width}x${height}`, { fullPage: false });
  }

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
