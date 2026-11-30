// 制限時間の設定の検査（1つの画面だけ。エミュレーターも Java も使わない。memdb.cjs）。
// 待合室の「制限時間」: はじめは「むずかしさのとおり」・えらぶと設定と説明が変わる・「ゆっくり」とは片方だけ・
// えらんだ時間で回がはじまる・「むずかしさのとおり」にもどすと、むずかしさの時間・スマホ幅ではみ出さない
// 使い方: PLAYWRIGHT=（playwright のフォルダ） node tests/torisetsu-kaijo/time.cjs
const M = require('./memdb.cjs');
const { E, sleep } = M;

let pass = 0;
const failures = [];
function check(label, cond, detail) {
  if (cond) { pass += 1; return; }
  failures.push(label);
  console.log('  NG ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
}

(async () => {
  const server = await M.startServer();
  const { browser, page, bad, errors } = await M.openBrowser();
  // 「この回をやめて待合室へ」の確かめは「OK」にする
  page.on('dialog', (d) => d.accept());
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel);
  const screen = (id) => page.waitForFunction((x) => document.querySelector('.tk-screen.active')?.id === 'screen-' + x, id);
  const openAll = () => page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
  const on = () => page.evaluate(() => [...document.querySelectorAll('#timeSeg .tk-seg__btn.is-on')].map((b) => b.textContent));
  const pick = (label) => page.locator('#timeSeg .tk-seg__btn', { hasText: label }).click();

  // ホストとしてルームを作り、遊ぶ人を2人置く（名前は検査用）
  await page.goto(M.BASE);
  await page.waitForFunction(() => window.__shotdb && document.querySelector('.tk-screen.active'));
  await page.click('#btnGoCreate');
  await page.fill('#hostName', 'メンター');
  await page.click('#btnCreateRoom');
  await screen('waiting');
  const code = (await text('#roomCodeLabel')).trim();
  const ROOM = 'torisetsukaijo_rooms/' + code;
  const read = (sub) => page.evaluate(([p]) => window.__shotdb.read(p), [ROOM + (sub ? '/' + sub : '')]);
  const write = (sub, v) => page.evaluate(([p, x]) => window.__shotdb.write(p, x), [ROOM + '/' + sub, v]);
  const setWhen = (fn, arg) => page.waitForFunction(([p, f, a]) => new Function('s', 'a', 'return ' + f)(window.__shotdb.read(p + '/set') || {}, a), [ROOM, fn, arg]);
  await write('players/みどり', { isHost: false, uid: 'shot-midori', joinedAt: Date.now() + 1 });
  await write('players/あお', { isHost: false, uid: 'shot-ao', joinedAt: Date.now() + 2 });
  await page.waitForFunction(() => document.querySelector('#peopleCount')?.textContent === '2人');
  await openAll();

  // はじめは「むずかしさのとおり」
  const labels = await page.evaluate(() => [...document.querySelectorAll('#timeSeg .tk-seg__btn')].map((b) => b.textContent));
  check('choices', JSON.stringify(labels) === JSON.stringify(['むずかしさのとおり', '2分', '3分', '4分', '5分', '7分', '10分']), labels);
  check('default = level', JSON.stringify(await on()) === '["むずかしさのとおり"]' && !(await read('set'))?.sec);
  check('default note', (await text('#timeNote')).includes('5分') && (await text('#levelNote')).includes('5分'));
  await page.locator('#levelSeg .tk-seg__btn', { hasText: 'むずかしい' }).click();
  await setWhen("s.level === 'hard'");
  await page.waitForFunction(() => document.querySelector('#levelNote').textContent.includes('4分'));
  check('hard note 4min', (await text('#timeNote')).includes('4分'));

  // えらぶ
  await pick('3分');
  await setWhen('s.sec === 180');
  await page.waitForFunction(() => document.querySelector('#levelNote').textContent.includes('3分'));
  check('3min picked', JSON.stringify(await on()) === '["3分"]' && (await text('#levelNote')) === 'しかけ5つ・3分・導火線あり', await text('#levelNote'));
  check('3min note hidden', await page.evaluate(() => document.querySelector('#timeNote').hidden));
  check('pressed state', await page.evaluate(() => [...document.querySelectorAll('#timeSeg .tk-seg__btn')].filter((b) => b.getAttribute('aria-pressed') === 'true').length === 1));

  // 「ゆっくり」とは片方だけ
  await page.check('#setSlow');
  await setWhen('s.slow === true');
  await page.waitForFunction(() => document.querySelector('#levelNote').textContent.includes('時間をはからない'));
  check('slow: none picked + note', (await on()).length === 0 && (await text('#timeNote')).includes('ゆっくり') && !(await page.evaluate(() => document.querySelector('#timeNote').hidden)));
  await pick('10分');
  await setWhen('s.sec === 600 && s.slow === false');
  await page.waitForFunction(() => document.querySelector('#levelNote').textContent.includes('10分'));
  check('pick time: slow off', !(await page.isChecked('#setSlow')) && JSON.stringify(await on()) === '["10分"]');

  // スマホ幅ではみ出さない
  await page.setViewportSize({ width: 375, height: 812 });
  await sleep(200);
  await openAll();
  check('mobile no overflow', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  check('mobile buttons 48px', await page.evaluate(() => [...document.querySelectorAll('#timeSeg .tk-seg__btn')].every((b) => b.getBoundingClientRect().height >= 48)));
  if (process.argv[2]) await page.screenshot({ path: process.argv[2], fullPage: true });
  await page.setViewportSize({ width: 1280, height: 1000 });

  // えらんだ時間ではじまる
  await pick('2分');
  await setWhen('s.sec === 120');
  await page.click('#btnStartGame');
  await screen('game');
  let g = await read('game');
  check('2min game', g.t.left === 120000 && g.t.rate === 1 && g.sec === 120 && g.level === 'hard' && g.slow === false, g.t);
  check('2min bomb = hard', E.regularSlots(E.makeBomb(g.seed, g.level, false)).length === 5);
  check('2min clock', ['2:00', '1:59', '1:58'].includes(await text('#hudTime')), await text('#hudTime'));

  // 「むずかしさのとおり」にもどす
  await openAll();
  await page.click('#btnLobby');
  await screen('waiting');
  await openAll();
  check('choice kept in lobby', JSON.stringify(await on()) === '["2分"]');
  await pick('むずかしさのとおり');
  await setWhen('s.sec === 0');
  await page.click('#btnStartGame');
  await screen('game');
  g = await read('game');
  check('level time game', g.t.left === 240000 && !g.sec, g);

  // こわれた値は「むずかしさのとおり」
  await openAll();
  await page.click('#btnLobby');
  await screen('waiting');
  await write('set/sec', 77);
  await sleep(200);
  await openAll();
  check('bad value = level', JSON.stringify(await on()) === '["むずかしさのとおり"]' && (await text('#levelNote')).includes('4分'));
  await page.click('#btnStartGame');
  await screen('game');
  check('bad value game', (await read('game')).t.left === 240000);

  check('no console errors', errors.length === 0, errors.slice(0, 5));
  check('no production access', bad.length === 0, bad.slice(0, 5));
  console.log(`pass ${pass} / fail ${failures.length}`);
  await browser.close();
  server.close();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
