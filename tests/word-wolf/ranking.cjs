// 既存の隔離環境で、ルーム作成から最終順位まで4人で遊ぶ。
const assert = require('node:assert/strict');
const L = require('./lib.cjs');

async function play(app) {
  const voting = app === 'tatoe-gp';
  const names = ['そら', 'はる', 'なつ', 'あき'];
  const answers = voting ? ['りんご', 'ぶどう', 'みかん', 'もも'] : ['1', '2', '3', '4'];
  const clients = [];
  try {
    let code;
    for (const name of names) {
      const c = await L.newClient(app + name, code ? { viewport: { width: 375, height: 812 } } : {});
      clients.push(c);
      const p = c.page;
      p.setDefaultTimeout(10000);
      await p.goto(new URL('/' + app + '/' + (code ? '?room=' + code : ''), L.BASE).href);
      await L.gate(c);
      if (!code) {
        await p.locator('#screen-top button:visible').first().click();
        await p.fill('#host-nickname', name);
        await p.click('[onclick="hostCreateRoom()"]');
        await p.waitForSelector('#host-room-code-display');
        code = (await p.innerText('#host-room-code-display')).trim();
        assert.match(code, /^[A-Z0-9]{6}$/);
      } else {
        await p.fill('#guest-nickname', name);
        await p.click('[onclick="guestJoin()"]');
        await clients[0].page.getByText(name, { exact: true }).first().waitFor();
      }
    }
    const pages = clients.map(c => c.page);
    const host = pages[0];
    await host.click('#btn-start-game');
    await host.click(voting ? '.tg-theme-choice' : '.question-choice');
    await pages[3].waitForSelector('#answer-input', { state: 'visible' });
    await L.sleep(600); // 画面が変わってすぐの押しは、続けて2回押したときの守りで受けつけない
    for (const [i, p] of pages.entries()) {
      await p.fill('#answer-input', answers[i]);
      await p.click('[onclick="submitAnswer()"]');
    }
    if (voting) {
      // 全員が1票ずつ。自分の回答には投票しない。
      for (const [i, p] of pages.entries()) {
        await p.locator('.tg-vote-card').filter({ hasText: answers[(i + 1) % 4] }).locator('button').click();
      }
      await host.waitForSelector('#screen-result');
      assert.deepEqual(await host.locator('.tg-result-rank').allTextContents(), Array(4).fill('1位'));
    }
    const ranks = voting ? Array(4).fill('1位') : ['1位', '1位', '3位', '3位'];
    const selector = voting ? '.tg-score-rank' : '.score-rank';
    for (const p of pages) {
      await p.waitForSelector('#screen-result');
      assert.deepEqual(await p.locator('#score-list ' + selector).allTextContents(), ranks);
    }
    if (voting) {
      // 同じタブで退出中に次のお題に進んでも、前の回答・票は持ち越さない。
      const guest = pages[1];
      const url = guest.url();
      const path = 'tatoegp_rooms/' + code + '/players/' + names[1];
      await guest.goto('about:blank');
      for (let i = 0; i < 50 && await L.rest('GET', path); i++) await L.sleep(100);
      assert.equal(await L.rest('GET', path), null);
      await host.click('[onclick="hostNextRound()"]');
      await host.click('.tg-theme-choice');
      await host.waitForSelector('#answer-input');
      await guest.goto(url);
      await L.gate(clients[1]);
      await guest.waitForSelector('#screen-answering');
      const restored = await L.rest('GET', path);
      assert.equal(restored.answer, undefined);
      assert.equal(restored.vote, undefined);
      assert.equal(restored.score, 10);
      await guest.fill('#answer-input', 'すいか');
      await guest.click('[onclick="submitAnswer()"]');
      await guest.waitForSelector('#answer-submitted-area');
      await host.waitForSelector('#btn-force-close-answer:enabled');
      await guest.reload();
      await guest.waitForSelector('#answer-submitted-area');
      assert.equal((await L.rest('GET', path)).answer, 'すいか');
      await host.click('#btn-force-close-answer');
      await host.click('#btn-force-close-vote');
      await host.waitForSelector('#screen-result');
    }
    await host.click('#screen-result [onclick="hostEndGame()"]');
    for (const c of clients) {
      await c.page.waitForSelector('#screen-final');
      const winners = await c.page.innerText('#final-winner-name');
      assert.deepEqual(winners.split('、').sort(), (voting ? names.slice() : names.slice(1, 3)).sort());
      assert.deepEqual(await c.page.locator('#final-ranking ' + selector).allTextContents(), ranks);
      assert.ok(await L.overflow(c) <= 0, c.label);
      assert.deepEqual(c.errors, [], c.label);
    }
    console.log(app, 'OK');
  } finally {
    await Promise.all(clients.map(c => c.context.close()));
  }
}

(async () => {
  const server = await L.startServer();
  let browser;
  try {
    browser = await L.launch();
    await play('do-mannaka');
    await play('tatoe-gp');
    assert.deepEqual(L.T.violations, []);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
