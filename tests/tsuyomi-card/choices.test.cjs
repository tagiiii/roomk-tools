// PLAYWRIGHT=（Playwrightの場所） node tests/tsuyomi-card/choices.test.cjs
// 外部通信なし。画面だけ確認し、回答内容を保存しない。
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '../../apps');

async function check(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 820 } });
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://localhost' || url.pathname === '/shared/js/stats.js') {
        return route.fulfill({ status: 200, body: '' });
      }
      return route.fulfill({ path: path.join(root, url.pathname) });
    });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(4000);
    await p.goto('http://localhost/tsuyomi-card/index.html');
    await p.click('#btn-start');
    const progress = () => p.innerText('#card-progress');
    // 画面が変わる押し方を続けるときは、間をあける（500ミリ秒以内に同じ場所へ来たクリックは、二度押しとして捨てられる）
    const press = async sel => { await p.waitForTimeout(550); await p.click(sel); };
    await p.dblclick('[data-answer="aru"]');
    assert.equal(await progress(), '2 / 20');
    await p.click('#btn-back');
    assert.equal(await p.getAttribute('[data-answer="aru"]', 'aria-pressed'), 'true');
    await p.click('[data-answer="nai"]');
    assert.equal(await progress(), '2 / 20');
    await press('#btn-finish');
    await press('#btn-resume');
    await p.waitForTimeout(550);
    for (let i = 2; i <= 20; i++) {
      assert.equal(await progress(), i + ' / 20');
      if (i > 2) await p.waitForTimeout(320);
      await p.click('[data-answer="naka"]');
    }
    await p.waitForSelector('#screen-summary');
    assert.equal(await p.isVisible('#btn-resume'), false);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await press('#btn-restart');
    await press('#btn-start');
    assert.equal(await progress(), '1 / 20');
    assert.equal(await p.locator('.ty-choice-btn[aria-pressed="true"]').count(), 0);
    // 「はじめる」「今日はここまで」の二度押しで、同じ場所に出た別のボタンに当たらない
    await press('#btn-finish');
    await press('#btn-restart');
    const twice = async sel => {
      await p.waitForTimeout(550);
      const b = await p.locator(sel).boundingBox();
      for (let i = 0; i < 2; i++) await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    };
    await twice('#btn-start');
    assert.equal(await progress(), '1 / 20');
    for (let i = 0; i < 3; i++) {
      await p.click('[data-answer="aru"]');
      await p.waitForTimeout(320);
    }
    await twice('#btn-finish');
    assert.equal(await p.isVisible('#screen-summary'), true);
    assert.equal(await p.locator('.ty-summary-card').count(), 3);
    assert.deepEqual(errors, []);
    console.log('OK', width);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' });
  try {
    for (const width of [320, 375, 1280]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
