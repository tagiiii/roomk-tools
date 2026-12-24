// ことば探偵の E2E（隔離エミュレーター専用。README.md を参照）
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const APPS = path.resolve(process.env.KT_APPS || path.join(__dirname, '../../apps'));
const PORT = Number(process.env.E2E_PORT || 6391);
const PROJECT = 'demo-roomk-kt';
const AUTH = 'http://127.0.0.1:9391';
const DOCS = `http://127.0.0.1:9392/v1/projects/${PROJECT}/databases/(default)/documents`;
const BASE = `http://127.0.0.1:${PORT}/kotoba-tantei/`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };

let ng = 0;
let count = 0;
function check(name, ok, extra = '') {
  count += 1;
  if (!ok) ng += 1;
  console.log(`${ok ? 'OK' : 'NG'} ${name}${ok ? '' : ` ${extra}`}`);
}

function configForEmulator(source) {
  const out = source
    .replace(/apiKey: "[^"]*"/, 'apiKey: "demo"')
    .replace(/projectId: "[^"]*"/, `projectId: "${PROJECT}"`)
    .replace('import { getFirestore }', 'import { getFirestore, connectFirestoreEmulator }')
    .replace('browserSessionPersistence, signInAnonymously,', 'browserSessionPersistence, signInAnonymously, connectAuthEmulator,')
    .replace('// 匿名認証でサインイン', `connectFirestoreEmulator(db, "127.0.0.1", 9392);\nconnectAuthEmulator(auth, "${AUTH}", { disableWarnings: true });\n// 匿名認証でサインイン`);
  if ((out.match(/connect(Firestore|Auth)Emulator\(/g) || []).length !== 2 || !out.includes(`projectId: "${PROJECT}"`)) {
    throw new Error('firebase-config.js を差し替えられなかった');
  }
  return out;
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, BASE).pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(APPS, p);
  if (!file.startsWith(APPS) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  let body = fs.readFileSync(file);
  if (p.endsWith('/shared/js/firebase-config.js')) body = configForEmulator(body.toString('utf8'));
  if (p.endsWith('/shared/js/stats.js')) body = '';
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(body);
});

const prod = [];
const errors = [];
async function client(browser, name) {
  const context = await browser.newContext();
  await context.route((url) => /(firebaseio\.com|firebasedatabase\.app|firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com)$/.test(url.hostname), (route) => {
    prod.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  return page;
}

async function status(url, token) {
  const r = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  return r.status;
}

const see = (page, text) => page.waitForFunction((t) => document.querySelector('#app').innerText.includes(t), text, { timeout: 15000 }).then(() => true, () => false);

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const host = await client(browser, 'host');
    await host.goto(`${BASE}#create`);
    await host.fill('#create-form [name=nickname]', 'ホスト');
    await host.click('#create-form [type=submit]');
    check('ルームを作ると待合室に出る', await see(host, 'ホスト') && await host.waitForSelector('#btnCopyLink', { timeout: 15000 }).then(() => true, () => false));
    const code = await host.evaluate(() => JSON.parse(sessionStorage.getItem('kotobatantei_session')).roomId);

    // ルール
    const token = (await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"returnSecureToken":true}' })).json()).idToken;
    const list = `${DOCS}/kotobatantei_rooms`;
    check('未ログイン: 1ルームを読めない', await status(`${list}/${code}`) === 403);
    check('未ログイン: 一覧を読めない', await status(list) === 403);
    check('ログイン済み: コードを指定した1ルームは読める', await status(`${list}/${code}`, token) === 200);
    check('ログイン済み: 一覧は読めない', await status(list, token) === 403);

    const guest = await client(browser, 'guest');
    await guest.goto(`${BASE}?room=${code}`);
    await guest.fill('#join-form [name=nickname]', 'ゲスト');
    await guest.click('#join-form [type=submit]');
    check('参加した人の画面に待合室が出る', await see(guest, 'ホスト'));
    check('ホストの画面に参加した人が出る', await see(host, 'ゲスト'));

    const spec = await client(browser, 'spec');
    // ログインが遅いときも、終わるのを待ってから読む（待たずに読むと、ルールに断られる）
    await spec.route(/accounts:signUp/, async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.continue(); });
    await spec.goto(`${BASE}?watch=${code}`);
    check('みんなにみせる画面: ログインが遅くても読める', await see(spec, 'ゲスト'));

    const other = await client(browser, 'guest2');
    await other.goto(`${BASE}?room=${code}`);
    await other.fill('#join-form [name=nickname]', 'あとから');
    await other.click('#join-form [type=submit]');
    check('みんなにみせる画面: あとから入った人も出る', await see(spec, 'あとから'));

    await guest.reload();
    check('再読み込みで待合室にもどる', await see(guest, 'あとから'));

    const none = await client(browser, 'none');
    await none.goto(`${BASE}?watch=ZZZZZZ`);
    check('みんなにみせる画面: ないルームは「見つかりません」', await see(none, 'ルームが見つかりません'));

    // チーム・役割をそろえる（赤: ホスト・ゲスト（ヒント役）、青: あとから（ヒント役）・さいご）
    const last = await client(browser, 'guest3');
    await last.goto(`${BASE}?room=${code}`);
    await last.fill('#join-form [name=nickname]', 'さいご');
    await last.click('#join-form [type=submit]');
    await see(host, 'さいご');
    const seat = (name, button) => host.locator('.cn-player', { hasText: name }).locator(button);
    const assign = async (name, button) => {
      await seat(name, button).click();
      await host.waitForSelector(`.cn-player:has-text("${name}") ${button}[aria-pressed=true]:not([disabled])`, { timeout: 15000 });
    };
    await assign('ゲスト', '[data-role=spymaster]');
    await assign('あとから', '[data-team=blue]');
    await assign('あとから', '[data-role=spymaster]');
    await assign('さいご', '[data-team=blue]');
    await seat('さいご', '[data-team=blue]').click();
    check('選ばれているチームのボタンをもう一度押しても、ゲーム開始を押せる', await host.waitForSelector('#start-game:not([disabled])', { timeout: 5000 }).then(() => true, () => false));

    check('本番あての通信がない', prod.length === 0, prod.join(' '));
    check('コンソールのエラーがない', errors.length === 0, errors.join(' / '));
    if (process.env.SHOT) await spec.screenshot({ path: process.env.SHOT });
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`${count - ng}/${count} 合格`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
