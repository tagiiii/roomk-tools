// ゲームの進んだ場面で通信が切れて戻る検査。共通の土台（lib.cjs・RP_WORK）を使う。README.md を参照
//   node tests/room-presence/deep.cjs {アプリのフォルダ名} [秒数の上限]
// ホストと参加者の画面を自動で操作して（見えているボタン・入力欄を選んで押す）ゲームを進める。新しい場面に着いたとき（1回目）と、
// その場面で何人かが操作したあと（2回目）に、操作を止め、参加者・ホストの順に切って戻し、ルームの中身と本人の画面をくらべる。
// 出力の「変わった所」は不具合とは限らない（時間切れ・残りの人だけで先へ進む作りなど）。人が読んで分ける
const net = require('net');
const L = require('./lib.cjs');
const { sleep, roomOf } = L;
const app = process.argv[2];
const LIMIT = Number(process.argv[3] || 240) * 1000;
const NAME = 'あおい';
const DB_PORT = Number(new URL(L.DB).port);
const PROXY = Number(process.env.PROXY_PORT || 14552);
const EIGO = app === 'eigo-iro-narabe'; // 1対1で名前がない。始める画面もなく、つないだらすぐ遊べる
const PLAYERS = { jinro: 3, 'moji-soroe': 3 };
const { rnd, sceneOf, flat, viewOf, act } = require('./auto.cjs')(app);

async function relay(c, port) {
  const conns = new Set();
  let closed = false;
  await new Promise((resolve) => net.createServer((b) => {
    b.on('error', () => {});
    if (closed) { b.destroy(); return; }
    const s = net.connect(DB_PORT, '127.0.0.1');
    const pair = { b, s };
    conns.add(pair);
    s.on('error', () => {});
    b.pipe(s); s.pipe(b);
    b.on('close', () => { s.destroy(); conns.delete(pair); });
    s.on('close', () => b.destroy());
  }).listen(port, '127.0.0.1', resolve));
  await c.context.route('**/rtdb-utils.js*', async (route) => {
    const res = await route.fetch();
    const src = await res.text();
    const from = `useEmulator('127.0.0.1', ${DB_PORT})`;
    if (!src.includes(from)) throw new Error('エミュレーターの設定が見つからない');
    await route.fulfill({ response: res, body: src.replace(from, `useEmulator('127.0.0.1', ${port})`) });
  });
  return { off: () => { closed = true; conns.forEach((x) => x.s.destroy()); }, on: () => { closed = false; } };
}
const hostOn = (r) => (r?.meta || r)?.hostConnected === true;
function guestOn(r) {
  if (EIGO) return !!r?.guest;
  if (r?.meta) { const dev = Object.values(r.seats || {}).find((s) => s.name === NAME)?.dev; return !!(dev && r.presence?.[dev]); }
  const p = r?.players?.[NAME];
  return !!p && p.connected !== false && !(p.presenceVersion && !p.connections);
}
function diff(a, b) {
  const x = flat(a), y = flat(b);
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]).map((k) => `${k}: ${String(JSON.stringify(x[k])).slice(0, 60)} → ${String(JSON.stringify(y[k])).slice(0, 60)}`);
}
// 切れていないほかの子（みどり）の画面の文字。時計・カウントダウンのように、放っておいても変わる行はのぞく
const textOf = (c) => (c ? c.page.evaluate(() => document.body.innerText.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !/\d+ ?(秒|分)|\d:\d\d|^\d+$/.test(x))).catch(() => []) : []);
const lack = (a, b) => { const rest = b.slice(); return a.filter((x) => { const i = rest.indexOf(x); if (i < 0) return true; rest.splice(i, 1); return false; }); };

(async () => {
  await L.startServer(); await L.launch(); await L.loadRules();
  const host = await L.newClient('host');
  const lines = { host: await relay(host, PROXY) };
  let code;
  if (EIGO) {
    await L.open(host);
    await host.page.click('#btnCreateRoom');
    await host.page.waitForFunction(() => /^[A-Z0-9]{6}$/.test(document.getElementById('hostCode').textContent.trim()), null, { timeout: 15000 });
    code = (await host.page.textContent('#hostCode')).trim();
  } else code = await L.createRoom(host, 'ほすと');
  const all = [host];
  let guest, other;
  if (EIGO) {
    guest = await L.newClient(NAME); lines.guest = await relay(guest, PROXY + 1);
    await L.open(guest, '?room=' + code);
    await guest.page.click('#btnJoin');
    await guest.page.waitForFunction(() => document.body.dataset.role === 'guest', null, { timeout: 15000 });
    all.push(guest);
  }
  for (const name of EIGO ? [] : [NAME, 'みどり', 'きいろ', 'しろう'].slice(0, PLAYERS[app] || 3)) {
    const c = await L.newClient(name);
    if (name === NAME) { guest = c; lines.guest = await relay(c, PROXY + 1); }
    await L.joinRoom(c, name, code);
    if (name === 'みどり') other = c;
    all.push(c);
  }
  if (!EIGO) await L.pressStart(host, app);
  await sleep(1500);

  const begin = Date.now();
  const tested = {};
  const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null; // この場面だけ切る
  const LONG = Number(process.env.LONG_MS || 0); // 長い切断（機内モードと同じく、ブラウザーも圏外にする）
  let firstScene = null;
  for (const x of (process.env.SKIP || '').split(',').filter(Boolean)) tested[x] = 2; // もう確かめた場面を飛ばす
  let bad = 0, last = '', lastChange = Date.now(), actsHere = 0, sceneNow = '';
  const until = async (fn, ms) => { const end = Date.now() + ms; let r = await roomOf(code); while (Date.now() < end && r && !fn(r)) { await sleep(100); r = await roomOf(code); } return r; };
  async function cut(who, label) {
    const c = who === 'host' ? host : guest, on = who === 'host' ? hostOn : guestOn;
    const before = await roomOf(code), viewA = await viewOf(c), seenA = await textOf(other);
    if (!before) return false;
    if (!on(before)) { console.log(`  ? ${label} ${who}: 切る前から不在`); return true; }
    lines[who].off();
    const gone = await until((r) => !on(r), 8000);
    await sleep(1200);
    const mid = await roomOf(code), seenMid = await textOf(other);
    lines[who].on();
    const t0 = Date.now();
    await until(on, Number(process.env.BACK_MS || 40000)); // 何度も続けて切ると、SDK がつなぎ直しの間隔を延ばす（数十秒）
    const took = Date.now() - t0;
    await sleep(1800);
    const after = await roomOf(code), viewB = await viewOf(c), seenB = await textOf(other);
    if (!after) { console.log(`  - ${label} ${who}: ルームがなくなった（終わったあとの自動削除など）`); return false; }
    const d = diff(before, after);
    const gonePart = viewA.filter((x) => !viewB.includes(x)), newPart = viewB.filter((x) => !viewA.includes(x));
    const ok = on(after) && !!gone && !on(gone);
    if (!ok) bad += 1;
    console.log(`  ${ok ? (d.length || gonePart.length || newPart.length ? '△' : '○') : '×'} ${label} ${who}: ${ok ? '戻った' : on(gone) ? '切れたことにならない' : '戻らない'} ${took}ms`);
    if (d.length) console.log(`      変わった所(${d.length}): ` + d.slice(0, 8).join(' ｜ ') + (sceneOf(mid) !== sceneOf(before) ? `  ※切れているあいだに ${sceneOf(before)}→${sceneOf(mid)}` : ''));
    if (gonePart.length || newPart.length) console.log(`      画面: 消えた ${JSON.stringify(gonePart.slice(0, 8))} 出た ${JSON.stringify(newPart.slice(0, 8))}`);
    const side = (name, x) => { const a = lack(seenA, x), b = lack(x, seenA); if (a.length || b.length) console.log(`      ほかの子の画面（${name}）: 消えた ${JSON.stringify(a.slice(0, 7)).slice(0, 330)} 出た ${JSON.stringify(b.slice(0, 7)).slice(0, 330)}`); };
    side('切れているあいだ', seenMid); side('戻ったあと', seenB);
    return true;
  }
  const scoresOf = (r) => { const f = flat(r), out = {}; for (const k of Object.keys(f)) if (new RegExp(`${NAME}(/(score|points?|total|wins))?$`).test(k) && typeof f[k] === 'number' && !/At$/.test(k)) out[k] = f[k]; return out; };
  // 長く切る。参加者が切れているあいだは、ほかの人が遊びつづける。戻ったあとの画面が、読み直した画面と同じかを見る
  async function longCut(who, label) {
    const c = who === 'host' ? host : guest, on = who === 'host' ? hostOn : guestOn;
    const before = await roomOf(code), seenA = await textOf(other), viewA = await viewOf(c);
    if (!before) return false;
    lines[who].off(); await c.context.setOffline(true);
    const t = Date.now(), gone = await until((r) => !on(r), 8000);
    while (Date.now() - t < LONG) {
      if (who === 'guest') { for (const x of all) if (x !== c) { await act(x, true, true); await sleep(500); } } else await sleep(1000);
      if (!(await roomOf(code))) break;
    }
    const mid = await roomOf(code);
    if (!mid) { console.log(`  - ${label} ${who}: 切れているあいだにルームがなくなった（${Math.round((Date.now() - t) / 1000)}秒）`); await c.context.setOffline(false); lines[who].on(); await sleep(4000); console.log('      本人の画面: ' + JSON.stringify((await viewOf(c)).slice(0, 8))); return false; }
    lines[who].on(); await c.context.setOffline(false);
    // 戻れなかったときに、本人に何と知らせたかを残す（お知らせはすぐ消えるので、出ているあいだに読む）
    const said = []; let reading = true;
    const seenC = await textOf(c);
    const reader = (async () => { while (reading) { for (const x of lack(await textOf(c), seenC)) if (!said.includes(x)) said.push(x); await sleep(200); } })();
    const t0 = Date.now(); await until(on, 15000); const took = Date.now() - t0;
    await sleep(2500); reading = false; await reader;
    const after = await roomOf(code), viewB = await viewOf(c), seenB = await textOf(other);
    if (!after) { console.log(`  - ${label} ${who}: 戻ったあとにルームがなくなった（つなぎ直して${took}ms）。本人の画面: ${JSON.stringify(said.slice(-12))}`); return false; }
    const ok = on(after) && !!gone && !on(gone);
    if (!ok) bad += 1;
    console.log(`  ${ok ? '○' : '×'} 長い ${label} ${who}: ${ok ? '戻った' : '戻らない'} ${took}ms  ${sceneOf(before)}→${sceneOf(mid)}→${sceneOf(after)}`);
    if (!ok) console.log('      本人の画面: ' + JSON.stringify(said.slice(-12)));
    const a = JSON.stringify(scoresOf(before)), b = JSON.stringify(scoresOf(after));
    if (a !== b) console.log(`      △ 得点: ${a} → ${b}`);
    if (who === 'host') {
      const d = diff(before, after); if (d.length) console.log(`      △ 変わった所(${d.length}): ` + d.slice(0, 8).join(' ｜ '));
      const x = lack(seenA, seenB), y = lack(seenB, seenA); if (x.length || y.length) console.log(`      △ ほかの子の画面: 消えた ${JSON.stringify(x.slice(0, 7))} 出た ${JSON.stringify(y.slice(0, 7))}`);
      const m = lack(viewA, viewB), n = lack(viewB, viewA); if (m.length || n.length) console.log(`      △ ホストの画面: 消えた ${JSON.stringify(m.slice(0, 8))} 出た ${JSON.stringify(n.slice(0, 8))}`);
    }
    await c.page.reload(); await sleep(4500);
    const viewC = await viewOf(c), m = lack(viewB, viewC), n = lack(viewC, viewB);
    if (m.length || n.length) console.log(`      △ 読み直すと画面が変わる: 消えた ${JSON.stringify(m.slice(0, 8))} 出た ${JSON.stringify(n.slice(0, 8))}`);
    if (!on(await roomOf(code))) { bad += 1; console.log('      × 読み直すと在室でなくなる'); }
    return true;
  }
  while (Date.now() - begin < LIMIT) {
    const r = await roomOf(code);
    if (!r) { console.log('  - ルームがなくなった'); break; }
    const s = sceneOf(r), body = JSON.stringify(flat(r));
    if (body !== last) { last = body; lastChange = Date.now(); }
    if (s !== sceneNow) { sceneNow = s; actsHere = 0; }
    if (firstScene === null) firstScene = s;
    if ((ONLY && !ONLY.test(s)) || (LONG && !ONLY && !EIGO && s === firstScene)) tested[s] = Math.max(tested[s] || 0, 2);
    const n = tested[s] || 0;
    if (LONG && n === 0) {
      await sleep(900);
      if (sceneOf(await roomOf(code)) !== s) continue;
      tested[s] = 2;
      if (!(await longCut('guest', s))) break;
      if (!(await longCut('host', sceneOf(await roomOf(code))))) break;
      last = ''; continue;
    }
    if (ONLY && r.status === 'playing' && (/settled/.test(s) || Date.now() - begin > 90000) && (await host.page.evaluate(() => typeof hostFinish === 'function'))) { await host.page.evaluate(() => hostFinish(false)); await sleep(800); continue; } // 最後の結果へ
    if (n === 0 || (n === 1 && actsHere >= 2)) {
      await sleep(900);
      if (sceneOf(await roomOf(code)) !== s) continue;
      tested[s] = n + 1;
      const label = `${s}・${n ? '操作のあと' : '着いたとき'}`;
      if (!(await cut('guest', label))) break;
      if (!(await cut('host', label))) break;
      last = ''; continue;
    }
    if (EIGO && n >= 2) { // 2回ためした画面からは、メニューにもどって、まだの遊びへ
      const todo = await host.page.evaluate((done) => { const b = [...document.querySelectorAll('[data-go]')].find((x) => !done.includes(x.dataset.go)); const back = [...document.querySelectorAll('[data-back]')].find((x) => x.getClientRects().length); if (back) back.click(); else if (b) b.click(); return !!b; }, Object.keys(tested).map((k) => k.split('/').pop()));
      await sleep(700);
      if (!todo) break;
      continue;
    }
    const stuck = Date.now() - lastChange > 9000;
    const order = all.slice().sort(() => rnd() - 0.5);
    for (const c of order) {
      const was = JSON.stringify(flat(await roomOf(code)));
      const did = await act(c, stuck);
      if (process.env.VERBOSE && did) console.log(`    ${c.label}: ${did}`);
      await sleep(350);
      const now = await roomOf(code);
      if (JSON.stringify(flat(now)) !== was) actsHere += 1;
      if (sceneOf(now) !== s) break;
      if (actsHere >= 2 && tested[s] === 1) break;
    }
    if (Date.now() - lastChange > 60000) { console.log('  - 60秒うごかないので終わり'); break; }
  }
  const errors = all.flatMap((c) => c.errors.filter((e) => /pageerror/.test(e)).map((e) => c.label + ' ' + e.slice(0, 160)));
  if (errors.length) { bad += 1; console.log('  × 画面のエラー: ' + [...new Set(errors)].slice(0, 5).join(' ｜ ')); }
  if (L.T.violations.length) { bad += 1; console.log('  × 本番あての通信'); }
  console.log(`${app} deep: 場面 ${Object.keys(tested).length}（${Object.entries(tested).map(([k, v]) => k + '×' + v).join('・')}） / 戻らない・エラー ${bad} / ${Math.round((Date.now() - begin) / 1000)}秒`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(`${app} deep: 例外 ${e.stack}`); process.exit(1); });
