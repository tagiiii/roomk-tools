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
let seed = Number(process.env.SEED || 7);
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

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
const sceneOf = (r) => {
  const g = r?.game ? (typeof r.game === 'string' ? JSON.parse(r.game) : r.game) : null;
  return [r?.status, r?.phase, r?.match?.phase, r?.match?.step, r?.round?.phase, r?.game?.phase, g?.phase, g?.step?.kind, EIGO ? r?.game?.screen : null, r?.turn?.phase, r?.gameState?.turn?.phase, r?.board?.turn?.phase, r?.game?.turn?.phase, typeof r?.state?.go === 'string' ? r.state.go : null].filter((x) => typeof x === 'string').filter((x, i, a) => a.indexOf(x) === i).join('/');
};
const SKIP = new Set(['hostConnected', 'hostDisconnectedAt', 'connections', 'disconnectedAt']);
function flat(v, p = '', out = {}) {
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) if (!SKIP.has(k)) flat(v[k], p ? p + '/' + k : k, out); } else if (v !== undefined && v !== null) out[p] = v;
  return out;
}
function diff(a, b) {
  const x = flat(a), y = flat(b);
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]).map((k) => `${k}: ${String(JSON.stringify(x[k])).slice(0, 60)} → ${String(JSON.stringify(y[k])).slice(0, 60)}`);
}
// 本人の画面: 出ている画面の名前と、押せるもの・入力欄
const viewOf = (c) => c.page.evaluate(() => {
  const vis = (n) => n.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true }) && n.getClientRects().length > 0;
  const text = (n) => { const m = n.cloneNode(true); m.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove()); return m.textContent.replace(/\s+/g, ' ').trim().slice(0, 30); };
  const blocking = [...document.querySelectorAll('[data-roomk-blocking]')].filter(vis).map((n) => 'ふさぐ:' + (n.id || text(n)));
  const screens = [...document.querySelectorAll('.screen.active, .screen:not([hidden])')].filter(vis).map((n) => '画面:' + n.id);
  const items = [...document.querySelectorAll('button, input, textarea, select')].filter((n) => vis(n) && !n.disabled).map((n) => (n.tagName === 'BUTTON' ? '[' + text(n) + ']' : n.id || n.tagName) + (n.getAttribute('aria-pressed') === 'true' ? '*' : ''));
  return [...blocking, ...screens, ...items].sort();
}).catch((e) => ['画面を読めない ' + e.message.slice(0, 80)]);

// 切れていないほかの子（みどり）の画面の文字。時計・カウントダウンのように、放っておいても変わる行はのぞく
const textOf = (c) => (c ? c.page.evaluate(() => document.body.innerText.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !/\d+ ?(秒|分)|\d:\d\d|^\d+$/.test(x))).catch(() => []) : []);
const lack = (a, b) => { const rest = b.slice(); return a.filter((x) => { const i = rest.indexOf(x); if (i < 0) return true; rest.splice(i, 1); return false; }); };

const NEVER = 'コピー|QR|リンク|あそびかた|遊び方|使い方|help|feedback|フィードバック|ルームを(閉|と)じ|退出|トップ|ホーム|外す|全画面|音量|キャンセル|いいえ|待合室|さいしょから|最初から|やり直す|けす|消す|戻る|もどる|もどす|一覧|くわしい|このツール|ひとこと|進行だけ|かんたん表示';
const SOFT = 'スキップ|パス|待たずに|変える|かえる|選び直|えらび直|終わ|おわ|やめる|もう一度|もういちど|締め切|しめき|閉じる|とじる';
const Career = app === 'career-sugoroku' ? require('../career-sugoroku/e2e/lib.cjs') : null;
async function act(c, stuck, keep = false) { // keep: ゲームを終わらせるボタンは押さない
  if (Career) { const did = await Career.step(c, { hostProxyOnly: c.label === 'host' }).catch(() => ''); return did === 'wait' ? '' : did; }
  return c.page.evaluate(([never, soft, isStuck, r1, r2, windows]) => {
    // 「みんなにみせる画面をひらく」を押すたびに窓が増えると、端末が重くなって通信も詰まる（アプリの不具合に見えてしまう）。開くのは WINDOWS 枚まで
    if (!window.__open) { window.__open = window.open; window.__opened = 0; window.open = (...a) => ((window.__opened += 1) <= windows ? window.__open(...a) : null); }
    const vis = (n) => n.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true }) && n.getClientRects().length > 0;
    const text = (n) => { const m = n.cloneNode(true); m.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove()); return (m.textContent + ' ' + (n.getAttribute('aria-label') || '')).replace(/\s+/g, ' ').trim(); };
    // 出ている窓（モーダル）があれば、その中だけを操作する
    const dialogs = [...document.querySelectorAll('dialog[open], [role=dialog]')].filter(vis);
    const root = dialogs[dialogs.length - 1] || document;
    for (const n of root.querySelectorAll('input, textarea')) {
      if (!vis(n) || n.disabled || n.readOnly || ['checkbox', 'radio', 'hidden', 'color', 'file'].includes(n.type)) continue;
      if (n.type === 'range') { n.value = Number(n.min || 0) + Math.floor(r1 * (Number(n.max || 100) - Number(n.min || 0))); } else if (n.value) continue;
      else n.value = n.type === 'number' || n.inputMode === 'numeric' ? String(Math.max(Number(n.min || 1), 3 + Math.floor(r1 * 20))) : ['ねこ', 'りんご', 'そら', 'でんしゃ', 'たいこ', 'かさ'][Math.floor(r1 * 6)];
      n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (const n of root.querySelectorAll('canvas')) { // お絵かき: 線を1本ひく
      if (!vis(n)) continue;
      const b = n.getBoundingClientRect();
      const ev = (t, x, y) => n.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: b.x + b.width * x, clientY: b.y + b.height * y }));
      ev('pointerdown', r1 * 0.8 + 0.1, 0.3); ev('pointermove', r1 * 0.6 + 0.2, 0.5); ev('pointermove', r2 * 0.8 + 0.1, 0.6); ev('pointerup', r2 * 0.8 + 0.1, 0.6);
    }
    let list = [...root.querySelectorAll('button, [role=button], [onclick], select, input[type=radio], input[type=checkbox]')].filter((n) => vis(n) && !n.disabled && n.getAttribute('aria-disabled') !== 'true' && !n.closest('a, summary'))
      .filter((n) => { const t = text(n) + ' ' + n.id; return !new RegExp(never).test(t) && (isStuck || !new RegExp(soft).test(t)); });
    if (!list.length) return '';
    // 主ボタンを少し選ばれやすくする（選んでから決める画面で先へ進むように）
    const main = list.filter((n) => /primary/.test(n.className));
    const n = main.length && r2 < 0.45 ? main[Math.floor(r1 * main.length)] : list[Math.floor(r1 * list.length)];
    const t = text(n).slice(0, 30);
    n.click();
    return t || n.id || n.tagName;
  }, [NEVER + (keep ? '|終わ|おわ|終了|やめ' + (process.env.KEEP_NEVER ? '|' + process.env.KEEP_NEVER : '') : ''), SOFT, stuck, rnd(), rnd(), Number(process.env.WINDOWS || 0)]).catch(() => '');
}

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
  if (app === 'ikutsu-ieru') await host.page.fill('#w-theme-input', '丸いもの');
  if (app === 'kossori-word') await L.clickText(host, /おまかせでえらぶ$/);
  if (!EIGO) await L.clickText(host, app === 'kossori-word' ? /お題をくばる/ : /(はじめる|始める|スタート|開始)(する)?(（.*）)?$/);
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
