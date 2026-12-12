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
    await p.dblclick('[data-answer="aru"]');
    assert.equal(await progress(), '2 / 20');
    await p.click('#btn-back');
    assert.equal(await p.getAttribute('[data-answer="aru"]', 'aria-pressed'), 'true');
    await p.click('[data-answer="nai"]');
    assert.equal(await progress(), '2 / 20');
    await p.click('#btn-finish');
    await p.click('#btn-resume');
    for (let i = 2; i <= 20; i++) {
      assert.equal(await progress(), i + ' / 20');
      if (i > 2) await p.waitForTimeout(320);
      await p.click('[data-answer="naka"]');
    }
    await p.waitForSelector('#screen-summary');
    assert.equal(await p.isVisible('#btn-resume'), false);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.click('#btn-restart');
    await p.click('#btn-start');
    assert.equal(await progress(), '1 / 20');
    assert.equal(await p.locator('.ty-choice-btn[aria-pressed="true"]').count(), 0);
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
