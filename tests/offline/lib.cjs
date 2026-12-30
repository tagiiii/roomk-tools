// Firebase を使わないツールの検査の土台。apps/ をそのまま配信し、外への通信は全部止める（本番には接続しない）
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APPS = path.resolve(process.env.APPS_DIR || path.join(__dirname, '../../apps')); // ほかの版の apps/ を指定して、くらべることもできる
const OUT = process.env.SHOTS_DIR || '';                                              // 指定したときだけ、画面の写真を置く
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };

const T = { pass: 0, failures: [], outside: [], errors: [] };
function check(label, cond, detail) {
  if (cond) { T.pass += 1; return; }
  T.failures.push(label);
  console.log('  NG ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server; let browser; let base;
async function start() {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(APPS, p);
    if (!file.startsWith(APPS) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(Number(process.env.E2E_PORT || 0), '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ channel: 'chrome' });
}
async function open(app, viewport = { width: 1280, height: 720 }) {
  const context = await browser.newContext({ viewport });
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === '127.0.0.1') return route.continue();
    if (!/^fonts\.(googleapis|gstatic)\.com$|^www\.gstatic\.com$/.test(host)) T.outside.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => T.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|status of 404/.test(m.text())) T.errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(base + app + '/');
  return page;
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function shot(page, name) { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); } }
async function finish() {
  check('画面のエラーなし', T.errors.length === 0, T.errors.slice(0, 5));
  check('外への通信なし（書体をのぞく）', T.outside.length === 0, [...new Set(T.outside)].slice(0, 5));
  console.log(`pass ${T.pass} / fail ${T.failures.length}`);
  await browser.close();
  server.close();
  process.exit(T.failures.length ? 1 : 0);
}
module.exports = { APPS, T, check, sleep, start, open, overflow, shot, finish };
