// 3作品共通の投票テスト。sync-site.sh の隔離用コピーだけを開く。
const assert = require('node:assert/strict');
const L = require('./lib.cjs');

async function testVoting(app, rooms, card) {
  const url = new URL('/' + app + '/', L.BASE);
  const jinro = app === 'jinro';
  const eshi = app === 'magire-eshi';
  const selector = eshi ? '#vt-btns button' : '#vote-btns button';
  async function open(name, code) {
    const c = await L.newClient(app + name, code ? { viewport: { width: 375, height: 812 } } : {});
    const p = c.page;
    p.setDefaultTimeout(10000);
    await p.goto(url.href + (code ? '?room=' + code : ''));
    await L.gate(c);
    if (code) {
      await p.fill('#guest-nickname', name);
      await p.click('button[onclick="guestJoin()"]');
    } else {
      await p.click('button[onclick="goTo(\'host-setup\')"]');
      await p.fill('#host-nickname', name);
      await p.click('button[onclick="hostCreateRoom()"]');
    }
    await p.waitForSelector('#screen-waiting');
    return p;
  }
  const host = await open('そら');
  const code = (await host.innerText('#w-room-code')).trim();
  assert.match(code, /^[A-Z0-9]{6}$/);
  const path = rooms + '/' + code;
  const a = await open('はる', code);
  const b = await open('なつ', code);
  const observer = jinro ? await open('あき', code) : null;
  if (eshi) await host.check('#set-host-plays');
  await host.click('#btn-start');
  await a.waitForSelector(card);
  await a.click(card);
  await host.waitForSelector(card);
  if (eshi) assert.equal(await host.isVisible('#rv-host-secrets'), false);
  if (jinro) assert.equal(await a.innerText('#role-name-text'), (await L.rest('GET', path)).players['はる'].role);

  // 投票までの討論・描画・夜の処理を省略。人狼では「あき」が既に退場した場面にする。
  await L.rest('PATCH', path, jinro
    ? { status: 'vote', day: 2, voteRound: 1, 'players/あき/isAlive': false }
    : { status: 'voting' });
  await a.waitForSelector(selector);
  const target = await a.locator(selector).evaluateAll(buttons => {
    const first = buttons[0].firstElementChild.textContent;
    buttons[0].click();
    buttons[1].click();
    if (buttons.some(btn => !btn.disabled) || !buttons[0].classList.contains('selected')) {
      throw new Error('投票先を表示している間に別の人を選べた');
    }
    return first;
  });
  await a.waitForSelector(eshi ? '#vt-voted-msg' : '#voted-msg');
  const voteOf = name => L.rest('GET', path + '/players/' + name + '/vote');
  await host.waitForFunction(name => document.querySelector(name).textContent.includes('1 / 3'),
    eshi ? '#vt-progress' : jinro ? '#vote-wait-label' : '#vote-wait');
  assert.equal(await voteOf('はる'), target);
  await a.reload();
  await a.waitForSelector(eshi ? '#vt-voted-msg' : '#voted-msg');
  assert.equal(await a.locator(selector + ':visible').count(), 0);
  assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  if (jinro) {
    await observer.waitForSelector('#screen-vote');
    assert.equal(await observer.locator(selector).count(), 0);
    await b.locator(selector).first().click();
    await L.rest('PATCH', path, { voteRound: 2, runoffCandidates: ['そら', 'はる'], 'players/はる/vote': null });
    await b.waitForFunction(() => document.querySelector('#vote-title').textContent === '決選投票');
    await L.sleep(550); // 旧画面の400msの演出が終わっても決選に票を持ち込まない
    assert.equal(await voteOf('なつ'), null);
    await a.waitForSelector(selector);
    assert.equal(await a.locator(selector).count(), 1);
    await a.locator(selector).click();
    await a.waitForSelector('#voted-msg');
    assert.equal(await voteOf('はる'), 'そら');
    await b.locator(selector).first().click();
    await L.rest('PATCH', path, { status: 'execution' });
    await b.waitForSelector('#screen-execution');
    await L.sleep(550);
    assert.equal(await voteOf('なつ'), null);
  }
  console.log(app, 'OK');
}

(async () => {
  const server = await L.startServer();
  let browser;
  try {
    browser = await L.launch();
    await testVoting('word-wolf', 'wordwolf_rooms', '#flip-card');
    await testVoting('magire-eshi', 'magire_rooms', '#rv-card');
    await testVoting('jinro', 'jinro_rooms', '#role-flip-card');
    for (const c of L.clients) assert.deepEqual(c.errors, [], c.label);
    assert.deepEqual(L.T.violations, []);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
