// 休み時間ボードを、前の日から開いたままにしたとき・通信が切れていたときに、その日のプログラムが出るか
//   PLAYWRIGHT=/path/to/playwright node tests/yasumi-board/day-change.cjs
// エミュレーターは使わない。apps/ をこの中で配り、プログラムのデータと時計は検査が決める（日本時間）
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const SITE = process.env.SITE || path.join(__dirname, '..', '..', 'apps');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const daily = {}; // サーバーにある、その日のファイル
let reads = 0;
let answer = null; // (名前) => { status, wait, until }。返事を変えるとき（until: この約束がかなうまで返事をしない）
const program = (name) => JSON.stringify({ items: [{ start: '10:30', end: '11:15', name, place: 'A' }] });
const failures = [];
const check = (name, ok, got) => { console.log(`${ok ? '  OK' : '  NG'} ${name}${ok ? '' : ' → ' + JSON.stringify(got)}`); if (!ok) failures.push(name); };

const server = http.createServer((req, res) => {
  let p = new URL(req.url, 'http://x').pathname;
  const m = p.match(/daily\/(.*)$/);
  if (m) {
    if (/program/.test(m[1])) reads += 1;
    const { status, wait = 0, until } = answer?.(m[1]) || {};
    const send = () => { res.writeHead(status || (daily[m[1]] ? 200 : 404)); res.end(status ? '' : daily[m[1]] || ''); };
    if (until) until.then(send); else setTimeout(send, wait);
    return;
  }
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(path.join(SITE, p), (e, body) => { res.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(e ? '' : body); });
});

(async () => {
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}/yasumi-board/`;
  const browser = await chromium.launch();
  const errors = [];
  const open = async (at, query = '') => {
    const context = await browser.newContext({ timezoneId: 'Asia/Tokyo', viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route('**/*', (r) => (r.request().url().startsWith(base.replace('yasumi-board/', '')) ? r.continue() : r.abort()));
    await page.clock.install({ time: new Date(at) });
    await page.goto(base + query);
    await page.waitForTimeout(200);
    return page;
  };
  const text = async (page) => (await page.locator('#view').innerText()).replace(/\s+/g, ' ');
  const pass = async (page, ms) => { await page.clock.runFor(ms); await page.waitForTimeout(250); await page.clock.runFor(1100); await page.waitForTimeout(150); };
  const minutes = (n) => n * 60000;
  daily['once.json'] = '{"items":[]}';
  daily['2026-12-24.program.json'] = program('木のプログラム');

  // 日が変わる → まだない → 朝に用意される
  let page = await open('2026-12-24T23:50:00+09:00');
  await pass(page, minutes(11));
  check('日が変わると、その日の日付になる', await page.inputValue('#date') === '2026-12-25', await page.inputValue('#date'));
  check('まだ用意されていないとき', /見つかりません/.test(await text(page)), await text(page));
  let before = reads;
  await pass(page, minutes(60));
  check('用意されるまでは、10分ごとに読む（1時間で8回まで）', reads - before >= 5 && reads - before <= 8, reads - before);
  daily['2026-12-25.program.json'] = program('金のプログラム');
  await pass(page, minutes(11));
  check('用意されたら、11分以内に出る', /金のプログラム/.test(await text(page)), await text(page));
  before = reads;
  await pass(page, minutes(60));
  check('出たあとは、もう読まない', reads === before, reads - before);
  await page.context().close();

  // ノートPCを閉じて、次の日に開く。開いたときは、まだ通信がない
  page = await open('2026-12-24T15:00:00+09:00');
  await page.context().setOffline(true);
  await page.clock.fastForward(minutes(19 * 60 + 20));
  await pass(page, 1000);
  check('通信がないときは、そう知らせる', /読みこめませんでした/.test(await text(page)), await text(page));
  await page.context().setOffline(false);
  await pass(page, 16000);
  check('つながったら、20秒以内にその日のプログラムが出る', /金のプログラム/.test(await text(page)), await text(page));
  await page.context().close();

  // サーバーが一度だけ答えられない
  page = await open('2026-12-24T15:00:00+09:00');
  answer = () => ({ status: 503 });
  await page.clock.fastForward(minutes(19 * 60 + 20));
  await pass(page, 1000);
  answer = null;
  await pass(page, 16000);
  check('一度読めなくても、20秒以内に出る', /金のプログラム/.test(await text(page)), await text(page));
  await page.context().close();

  // 一度読めなかったあと、返事に17秒かかる（頼み直して、前の返事を捨てつづけない）
  page = await open('2026-12-24T15:00:00+09:00');
  answer = () => ({ status: 503 });
  await page.clock.fastForward(minutes(19 * 60 + 20));
  await pass(page, 1000);
  let hold = [];
  answer = (name) => ({ until: new Promise((go) => hold.push([name, go])) });
  await pass(page, 16000);
  before = reads;
  await pass(page, 17000);
  check('返事を待っているあいだは、頼み直さない', reads === before, reads - before);
  hold.forEach(([, go]) => go());
  await page.waitForTimeout(300);
  await pass(page, 1000);
  check('遅い返事でも、届いたら出る', /金のプログラム/.test(await text(page)), await text(page));
  await page.context().close();

  // 読んでいる途中の画面
  hold = [];
  page = await open('2026-12-25T09:00:00+09:00');
  await pass(page, 1000);
  check('返事を待っているあいだは「読みこんでいます」', /読みこんでいます/.test(await text(page)), await text(page));
  await pass(page, 62000);
  check('60秒待っても来なければ、頼み直す', hold.filter(([name]) => /program/.test(name)).length === 2, hold.map(([name]) => name));
  hold.forEach(([, go]) => go());
  answer = null;
  await page.context().close();

  // イベントの一覧だけ読めなかった
  daily['once.json'] = JSON.stringify({ items: [{ name: 'もうすぐの会', date: '2026-12-26', start: '10:30', end: '11:15' }] });
  answer = (name) => (/once/.test(name) ? { status: 503 } : null);
  page = await open('2026-12-25T09:00:00+09:00');
  await pass(page, 2000);
  answer = null;
  await pass(page, 16000);
  let seen = '';
  for (let i = 0; i < 6; i += 1) { await pass(page, 10000); seen += await text(page); }
  check('イベントの一覧だけ読めなかったときも、あとから出る', /もうすぐの会/.test(seen) && /金のプログラム/.test(seen), seen.slice(0, 300));
  await page.context().close();
  daily['once.json'] = '{"items":[]}';

  // 自動の読み直しの返事が遅いあいだに、別の日を選ぶ
  delete daily['2026-12-25.program.json'];
  page = await open('2026-12-25T06:00:00+09:00');
  answer = (name) => (name.startsWith('2026-12-25') ? { wait: 1200 } : null);
  await page.clock.runFor(minutes(10) + 1000);
  await page.fill('#date', '2026-12-24');
  await page.waitForTimeout(2000);
  await pass(page, 2000);
  check('選んだ日が、遅い返事で上書きされない', /木のプログラム|おつかれ|終わ|つぎの/.test(await text(page)) && !/見つかりません/.test(await text(page)), await text(page));
  answer = null;
  await pass(page, minutes(20));
  check('選んだ日のまま変わらない', await page.inputValue('#date') === '2026-12-24' && !/見つかりません/.test(await text(page)), await text(page));
  await page.context().close();

  check('エラーが出ない', !errors.length, errors.slice(0, 3));
  await browser.close();
  console.log(failures.length ? `不合格 ${failures.length}` : 'すべて合格');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
