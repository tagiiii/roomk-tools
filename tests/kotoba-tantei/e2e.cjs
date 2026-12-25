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

    // 画面は、いつもゲームの段階に合わせる（色が見えているカードの枚数も見る）
    const colored = (page) => page.locator('.cn-card:not(.cn-card--hidden)').count();
    const at = (page, route) => page.waitForFunction((h) => location.hash === h && document.querySelector('.cn-board, #start-game, .cn-condition-list'), `#${route}`, { timeout: 20000 }).then(() => true, () => false);
    host.on('dialog', (d) => d.accept());
    await host.click('#start-game');
    await at(last, 'game');
    await last.goBack();
    await last.waitForTimeout(500);
    check('ゲーム中に「戻る」を押しても、ゲーム画面のまま', await at(last, 'game') && await last.locator('.cn-turn-banner').count() === 1);
    await host.click('#host-menu summary');
    await host.click('[data-finish-winner=red]');
    check('終わると結果画面で全部の色が見える', await at(last, 'finish') && await colored(last) === 25);
    await host.click('#restart-game');
    await at(last, 'lobby');
    await last.goBack();
    await last.waitForTimeout(500);
    check('「もう一度」のあと待合室で「戻る」を押しても、次の盤面が見えない', await at(last, 'lobby') && await colored(last) === 0);
    await host.click('#start-game');
    await at(last, 'game');
    await host.click('#host-menu summary');
    await host.click('[data-finish-winner=red]');
    await at(last, 'finish');
    await last.context().setOffline(true);
    await host.click('#restart-game');
    await host.click('#start-game:not([disabled])');
    await at(host, 'game');
    await last.context().setOffline(false);
    check('結果画面で通信が切れている間に次のゲームが始まったら、つながったあとゲーム画面になる', await at(last, 'game') && await colored(last) === 0);

    // 通信が不安定なときの読み込み直し（はじめの1.5秒だけ、Firestore につながらない）
    const flaky = async (page, go) => {
      const firestore = (url) => url.port === '9392';
      await page.route(firestore, (route) => route.abort());
      await go();
      await page.waitForTimeout(1500);
      await page.unroute(firestore);
    };
    await flaky(last, () => last.reload());
    check('つながりにくいときに読み込み直しても、席の記録が消えずゲームに戻る', await at(last, 'game') && await last.evaluate(() => Boolean(sessionStorage.getItem('kotobatantei_session'))));
    const spec2 = await client(browser, 'spec2');
    await flaky(spec2, () => spec2.goto(`${BASE}?watch=${code}`));
    check('みんなにみせる画面: つながりにくくても、つながれば盤面が出る', await spec2.waitForSelector('.cn-spec-board', { timeout: 20000 }).then(() => true, () => false));

    // 「ターンを進める」の確認を出している間に、番が変わる
    const sendHint = async (page, word) => {
      await page.waitForSelector('#hint-form');
      await page.fill('[name=hintWord]', word);
      await page.click('#hint-form [type=submit]');
    };
    await host.click('#force-end-turn');
    await sendHint(other, 'うみ');
    await last.waitForSelector('#end-turn:not([disabled])');
    host.removeAllListeners('dialog');
    host.once('dialog', async (d) => {
      await last.click('#end-turn');
      await guest.waitForSelector('#hint-form');
      await d.accept();
      host.on('dialog', (next) => next.accept());
    });
    await host.click('#force-end-turn');
    check('「ターンを進める」の確認中に番が変わったら、次のチームの番を飛ばさない', await see(host, 'ターンが切り替わりました') && await guest.locator('#hint-form').count() === 1);

    // ヒントを打っている途中に、ホストが参加者管理でチームを変える
    if (await guest.locator('#hint-form').count()) {
      await guest.fill('[name=hintWord]', 'のりもの');
      await guest.selectOption('[name=hintCount]', '4');
      await guest.focus('[name=hintWord]');
    }
    await host.evaluate(() => { document.querySelector('#host-menu').open = true; });
    await host.click('.cn-player:has-text("さいご") [data-team=red]');
    await last.waitForSelector('.cn-role-chip:has-text("赤チーム")');
    await guest.waitForTimeout(500);
    check('打っている途中のヒントが、ホストの操作で消えない', await guest.evaluate(() => {
      const form = document.querySelector('#hint-form');
      return Boolean(form) && form.elements.hintWord.value === 'のりもの' && form.elements.hintCount.value === '4' && document.activeElement === form.elements.hintWord;
    }));
    if (process.env.SHOT_DIR) await guest.screenshot({ path: `${process.env.SHOT_DIR}/hint.png`, fullPage: true });

    // 待合室で削除された人の画面
    await host.click('#abort-to-lobby');
    await at(last, 'lobby');
    await host.click('.cn-player:has-text("さいご") [data-remove-player-id]');
    check('待合室で削除された人の画面に「参加者が見つかりません」と出る', await see(last, '参加者が見つかりません'));
    if (process.env.SHOT_DIR) {
      await last.setViewportSize({ width: 375, height: 812 });
      await last.screenshot({ path: `${process.env.SHOT_DIR}/missing.png` });
    }
    await last.click('#leave-room');
    check('削除された人は「ホームへ戻る」で戻れる', await last.waitForFunction(() => location.hash === '#home' && document.querySelector('[data-route=join]'), null, { timeout: 5000 }).then(() => true, () => false));

    // 参加に失敗しても、入れた名前とコードが残る
    await last.click('[data-route=join]');
    await last.fill('#join-form [name=nickname]', 'ゲスト');
    await last.fill('#join-form [name=roomId]', code);
    await last.click('#join-form [type=submit]');
    await see(last, '同じ名前');
    check('参加に失敗しても、入れた名前とルームコードが残る', await last.inputValue('#join-form [name=nickname]') === 'ゲスト' && await last.inputValue('#join-form [name=roomId]') === code);
    if (process.env.SHOT_DIR) await last.screenshot({ path: `${process.env.SHOT_DIR}/join.png` });

    check('本番あての通信がない', prod.length === 0, prod.join(' '));
    // このテストで、わざと通信を切ったときの分は数えない
    const unexpected = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|ERR_FAILED|ERR_TUNNEL_CONNECTION_FAILED|Could not reach Cloud Firestore/.test(e));
    check('コンソールのエラーがない', unexpected.length === 0, unexpected.join(' / '));
    if (process.env.SHOT) await spec.screenshot({ path: process.env.SHOT });
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`${count - ng}/${count} 合格`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
