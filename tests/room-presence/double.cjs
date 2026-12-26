// 続けて2回押したときの検査。共通の土台（lib.cjs・RP_WORK）を使う。README.md を参照
//   node tests/room-presence/double.cjs {アプリのフォルダ名} [秒数]
// ホストと参加者の画面を自動で操作して、ルームを作る所からゲームを進め、押すたびに、少しあと（GAP_MS。ふつうは150ミリ秒）に
// 同じ場所をもう一度押す（あわてて2回押した人）。1回目で画面が変わり、2回目が同じ場所に出た別の物に当たったものを書き出す。
//   「守」 アプリの側で2回目を捨てている（二度押しの守り）
//   「効」 2回目が効いた。不具合とは限らない（選び直せるもの・コピーなど）。場面や結果が飛ぶ・取り消せないものがないか、人が読んで分ける
//   「遅」 端末が重くて、2回目が450ミリ秒より遅れて届いた（二度押しではなくなっている。流し直して見る）
//   「幅」 いまの大きさでは当たらないが、ほかの画面の大きさ（SIZES）やボタンの端では当たり、守りの印（data-step）からも外れているもの。
//          押さずに、場所だけを調べる。守りの作り（同じボタンは止めない・1回目に印があれば何に当たっても捨てる）は、アプリの書き方から読みとる
//   「2つ」 同じボタンの2回押しで、番号（ラウンド・番など）が2つ進んだもの
//   HOST_VP / GUEST_VP: 実際に押す画面の大きさ（1280x720 など） / SIZES=0: ほかの大きさを調べない
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const { sleep, roomOf } = L;
const app = process.argv[2];
const LIMIT = Number(process.argv[3] || 60) * 1000;
const GAP = Number(process.env.GAP_MS || 150);
const { rnd, sceneOf, flat, act } = require('./auto.cjs')(app);
const wh = (v) => { const [width, height] = v.split('x').map(Number); return { width, height }; };
const HOST_VP = { viewport: wh(process.env.HOST_VP || '1280x720') }, GUEST_VP = { viewport: wh(process.env.GUEST_VP || '375x667') };
const SIZES = process.env.SIZES === '0' ? [] : { host: ['1024x768', '1366x768', '1440x900', '1536x730', '1920x1080'], guest: ['320x568', '360x800', '390x844', '412x915', '768x1024', '1280x720'] };
const POINTS = [[0.5, 0.5], [0.12, 0.5], [0.88, 0.5], [0.5, 0.15], [0.5, 0.85]]; // ボタンのどこを押すか
const NAMES = ['あおい', 'みどり', 'きいろ'];

// アプリの守りの作り: step＝印の物だけ捨てる ／ first＝1回目に印があれば、2回目は何に当たっても捨てる ／ any＝印に関係なく、別のボタンなら捨てる ／ null＝なし
const guard = (() => {
  const dir = path.join(process.env.RP_WORK, 'site', app);
  const src = fs.readdirSync(dir).filter((f) => /\.(js|html)$/.test(f) && f !== 'slides.html').map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const at = src.search(/Math\.hypot\(\w+\.clientX/);
  const body = at < 0 ? '' : src.slice(Math.max(0, at - 700), at + 420);
  return !body ? null : /(prev|lastTap)\.step/.test(body) ? 'first' : /data-step/.test(body) ? 'step' : /closest\('button/.test(body) ? 'any' : null;
})();

const pairs = new Map();
const add = (key, kind, at) => { const p = pairs.get(key) || { n: 0, kept: 0, where: new Set(), kinds: new Set() }; p.n += 1; if (kind === '守') p.kept += 1; p.kinds.add(kind); p.where.add(at); pairs.set(key, p); };
const TOOLS = () => {
  const SEL = 'button, a[href], [role="button"], summary, label, input, select, textarea';
  const name = (n) => {
    const m = n.cloneNode(true); m.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove());
    return ((n.matches('label') ? '（欄）' : n.matches('input, select, textarea') ? '（入力）' + n.id : '') + (m.textContent.replace(/\s+/g, '') || n.getAttribute('aria-label') || n.id)).slice(0, 34);
  };
  window.__dbl = {
    at(x, y) {
      const n = document.elementFromPoint(x, y)?.closest(SEL);
      if (!n || n.disabled || n.getAttribute('aria-disabled') === 'true' || n.closest('fieldset:disabled') || (n.matches('label') && (n.control ? n.control.disabled : true))) return null;
      return { name: name(n), step: !!n.closest('[data-step]'), button: n.matches('button') };
    },
    hold(x, y) { window.__first = document.elementFromPoint(x, y)?.closest(SEL); return this.at(x, y); },
    spots(points) {
      const n = window.__first;
      if (!n?.isConnected || !n.getClientRects().length) return null;
      n.scrollIntoView({ block: 'nearest' });
      const b = n.getBoundingClientRect();
      return { y: window.scrollY, p: points.map(([fx, fy]) => [b.x + b.width * fx, b.y + b.height * fy]) };
    },
    look({ y, p }) { jump.call(window, 0, window.__toTop ? 0 : y); return p.map(([a, b]) => this.at(a, b)); },
  };
  // アプリが「いちばん上へ」を呼んだか
  const jump = window.scrollTo;
  window.scrollTo = function (...a) { if ((typeof a[0] === 'object' ? a[0]?.top : a[1]) === 0) window.__toTop = true; return jump.apply(this, a); };
};
const run = (c, fn, arg) => c.page.evaluate(fn, arg).catch(() => null);
const settle = (c) => run(c, () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
const plain = (t) => String(t).replace(/[０-９0-9]+/g, '#').replace(new RegExp(`(${['ほすと', ...NAMES].join('|')})#?`, 'g'), '○').replace(/\s+/g, '');
const numbers = (room) => Object.entries(flat(room || {})).filter(([k, v]) => typeof v === 'number' && v < 1000 && /(round|turn|index|idx|order|step|count|pos|no|num)$/i.test(k));

// (x, y) の物を、続けて2回押す
async function press(c, x, y, scene) {
  const base = c.page.viewportSize(), role = c.host ? 'host' : 'guest';
  const first = await run(c, ([a, b]) => window.__dbl.hold(a, b), [x, y]);
  if (!first) { await c.page.mouse.click(x, y); return; }
  const before = {};
  for (const s of SIZES[role] || []) {
    await c.page.setViewportSize(wh(s)); await settle(c);
    before[s] = await run(c, (p) => window.__dbl.spots(p), POINTS);
  }
  if (SIZES[role]) await c.page.setViewportSize(base);
  await settle(c);
  const own = await run(c, (p) => window.__dbl.spots(p), POINTS);
  if (own) [x, y] = own.p[0];
  await run(c, () => { window.__toTop = false; window.__at = null; window.addEventListener('click', (e) => { window.__at = e.timeStamp; }, { capture: true, once: true }); });
  const room = c.code && await roomOf(c.code);
  const from = Date.now();
  await c.page.mouse.click(x, y);
  await sleep(GAP);
  if (c.askedAt >= from) return; // 確認の窓が出たら、2回目は窓に当たって、画面のボタンには届かない
  const next = await run(c, ([a, b]) => window.__dbl.at(a, b), [x, y]);
  const who = c.host ? 'ホスト' : '参加者', A = plain(first.name);
  const other = (n) => n && plain(n.name) !== A;
  const kept = (n) => (guard === 'any' && n.button) || (guard && guard !== 'any' && n.step) || (guard === 'first' && first.step);
  if (next) { // 同じボタンのままなら、そのまま2回目を押して、番号が2つ進まないかを見る
    await run(c, () => { window.__dropped = null; window.addEventListener('click', (e) => { window.__gap = e.timeStamp - window.__at; setTimeout(() => { window.__dropped = e.defaultPrevented; }); }, { capture: true, once: true }); });
    await c.page.mouse.click(x, y);
    await sleep(60);
    const dropped = await run(c, () => window.__dropped);
    const late = !dropped && (await run(c, () => window.__gap)) > 450; // 端末が重く、2回目が遅れて届いた。二度押しではなくなっているので、くらべない
    if (other(next)) add(`${who} ${A} → ${plain(next.name)}`, dropped ? '守' : late ? '遅' : '効', scene);
    else if (!dropped && room) {
      await sleep(400);
      const now = Object.fromEntries(numbers(await roomOf(c.code)));
      for (const [k, v] of numbers(room)) if (now[k] - v >= 2) add(`${who} ${A} ×2`, '2つ', `${k.split('/').pop()} ${v}→${now[k]}`);
    }
    if (dropped === null || !SIZES[role]) return; // 画面が変わった（読み込み直しなど）
    if (!dropped) return; // 2回目が効いて先へ進んだので、ほかの大きさはくらべられない
  }
  await sleep(120);
  const seen = new Map();
  const look = async (label, spots) => {
    if (!spots) return;
    const hits = await run(c, (s) => window.__dbl.look(s), spots);
    (hits || []).forEach((n) => { if (other(n) && !kept(n)) { const k = plain(n.name); if (!seen.has(k)) seen.set(k, new Set()); seen.get(k).add(label); } });
  };
  await look('端', own);
  for (const s of SIZES[role] || []) { await c.page.setViewportSize(wh(s)); await settle(c); await look(s, before[s]); }
  if (SIZES[role]) await c.page.setViewportSize(base);
  for (const [k, where] of seen) add(`${who} ${A} → ${k}`, '幅', [...where].join(','));
}
async function twice(c, stuck, scene) {
  const at = await act(c, stuck, false, true);
  if (!at || typeof at === 'string') return; // career-sugoroku は、専用の進め方でもう押してある
  if (at.y < 0 || at.y > c.page.viewportSize().height) return;
  await press(c, at.x, at.y, scene);
}
// 字の合うボタンを、続けて2回押す（ルームを作る・参加する）
async function pressText(c, re, scene) {
  const h = await c.page.waitForFunction((src) => {
    const t = (b) => { const n = b.cloneNode(true); n.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove()); return n.textContent.replace(/\s+/g, ''); };
    const b = [...document.querySelectorAll('button')].find((x) => !x.disabled && x.getClientRects().length && new RegExp(src).test(t(x)));
    if (!b) return null;
    b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, re.source, { timeout: 10000 });
  const p = await h.jsonValue();
  await press(c, p.x, p.y, scene);
}
// 入口を2回押しで通る（ルームを作る・参加する）。2回目で別の画面へ行くことがあるので、確かめるだけにして、ルームは L.createRoom などで作り直す
async function entrance(host) {
  await L.open(host);
  await pressText(host, /^ルームを(つくる|作る)/, 'トップ');
  await L.open(host);
  await L.clickText(host, /^ルームを(つくる|作る)/);
  const named = async (c, name) => {
    const id = await c.page.waitForFunction(() => [...document.querySelectorAll('input')].find((x) => /nick|name/i.test(x.id) && x.getClientRects().length)?.id, null, { timeout: 8000 });
    await c.page.fill('#' + (await id.jsonValue()), name);
  };
  const name = 'つくる' + (Number(process.env.E2E_PORT || 6551) % 1000); // 並べて流しても、となりの検査のルームを拾わない（このあと消すので）
  await named(host, name);
  const had = new Set(Object.keys((await L.rest('GET', L.ROOMS)) || {}));
  await pressText(host, /^ルームを(つくる|作る|作成)/, '作る画面');
  await sleep(600);
  let code; // 端末が重いと、ルームができるまで時間がかかる。残したまま進むと、読み込み直したときにこのルームへ戻ってしまう
  for (let i = 0; i < 30 && !code; i += 1) {
    code = Object.entries((await L.rest('GET', L.ROOMS)) || {}).find(([k, r]) => !had.has(k) && JSON.stringify(r).includes(name))?.[0];
    if (!code) await sleep(200);
  }
  if (!code) return;
  const guest = await L.newClient('いりぐち', GUEST_VP);
  await L.open(guest, '?room=' + code);
  await named(guest, 'はいる');
  await pressText(guest, /^参加する$/, '入る画面');
  await sleep(300);
  await guest.context.close();
  L.clients.splice(L.clients.indexOf(guest), 1);
  await L.rest('DELETE', L.ROOMS + '/' + code); await sleep(1500);
}

(async () => {
  await L.startServer(); await L.launch(); await L.loadRules();
  const host = await L.newClient('host', HOST_VP);
  host.host = true;
  await host.page.addInitScript(TOOLS);
  const create = L.newClient;
  L.newClient = async (...a) => { const c = await create(...a); await c.page.addInitScript(TOOLS); return c; };
  await entrance(host).catch((e) => console.log('  入口は確かめられない: ' + String(e.message).split('\n')[0].slice(0, 120)));
  const begin = Date.now();
  let rounds = 0, all = [];
  const scenes = new Set();
  while (Date.now() - begin < LIMIT && rounds < 6) { // ルームが閉じたら、作り直して続ける
    rounds += 1;
    const code = await L.createRoom(host, 'ほすと');
    all = [host];
    for (const [i, name] of NAMES.entries()) {
      const c = L.clients.find((x) => x.label === name) || await L.newClient(name, GUEST_VP);
      try { await L.joinRoom(c, name, code, 6000); all.push(c); } catch { if (i === 0) throw new Error('参加できない'); break; } // 人数の決まったアプリ
    }
    all.forEach((c) => { c.code = code; });
    await L.beforeStart(host, app).catch(() => {});
    await pressText(host, L.startButton(app), sceneOf(await roomOf(code))).catch(() => {});
    let last = '', changed = Date.now();
    while (Date.now() - begin < LIMIT) {
      await sleep(250);
      const r = await roomOf(code);
      if (!r) break;
      const s = sceneOf(r), body = JSON.stringify(flat(r));
      scenes.add(s);
      if (body !== last) { last = body; changed = Date.now(); }
      const stuck = Date.now() - changed > 6000;
      if (Date.now() - changed > 30000) break;
      // ホストの進行のボタンを多めに押す
      for (const c of [host, ...all.slice().sort(() => rnd() - 0.5)]) { await twice(c, stuck, s); await sleep(120); if (!(await roomOf(code))) break; }
    }
    // 作り直す前に、前のルームを消して、みんなをトップへ戻す（残っていると、読み込んだときに前のルームへ戻ってしまう）
    await L.rest('DELETE', L.ROOMS + '/' + code); await sleep(1500);
  }
  const rows = [...pairs].sort((a, b) => b[1].n - a[1].n);
  for (const [k, p] of rows) console.log(`  ${p.kept === p.n ? '守' : [...p.kinds].filter((x) => x !== '守').join('・')} ${k}  ×${p.n}  ${[...p.where].slice(0, 3).join(' ')}`);
  const errors = L.clients.flatMap((c) => c.errors.filter((e) => /pageerror/.test(e)).map((e) => c.label + ' ' + e.slice(0, 200)));
  if (errors.length) console.log('  × 画面のエラー: ' + [...new Set(errors)].slice(0, 5).join(' ｜ '));
  if (L.T.violations.length) console.log('  × 本番あての通信');
  console.log(`${app} double: 守りの作り ${guard || 'なし'} / 別の物に当たった組 ${rows.length}（捨てていない ${rows.filter(([, p]) => p.kept < p.n).length}） / ルーム ${rounds} / 場面 ${[...scenes].join('・')}`);
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.log(`${app} double: 例外 ${e.stack.split('\n').slice(0, 5).join(' | ')}`); process.exit(1); });
