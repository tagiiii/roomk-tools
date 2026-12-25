// 「ルームを作る」「参加する」の途中で通信が切れ、待っているあいだに「戻る」を押す・作り直す・別のルームに入る
//   node tests/room-presence/entry.cjs {アプリのフォルダ名} [場合…]     例: entry.cjs blackjack off-h-b lost-g-bo
// 場合 = {切れ方}-{役}-{そのあとの操作}。書かなければ、ALL の16通り（1つ20秒あまり）
//   切れ方: off（先に切れている）・lost（切断の予約の返事が失われて切れる）・hold（通信が止まり、あとでまとめて流れる）・slow（返事がおそい）
//   役: h（ホストで作る）・g（参加する）
//   操作: b（戻る）・r（同じボタンをもう一度）・c（作る）・j（同じルームに参加）・o（別のルームに参加）
// 見るのは、つながったあとに、最後に押したとおりの場所にいるか（戻ったなら、待合室が勝手に開かない・席もルームも残らない。作り直したなら、ルームは1つだけ）
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, ROOMS } = L;
const { atTop } = require('./steps.cjs');
const DB_PORT = new URL(L.DB).port;
const ALL = ['lost-h-b', 'lost-h-r', 'lost-h-bcbc', 'hold-h-b', 'off-h-b', 'off-h-bo', 'slow-h-b', 'slow-h-bcbc',
  'lost-g-b', 'lost-g-bo', 'lost-g-bjbj', 'hold-g-b', 'off-g-b', 'off-g-bo', 'slow-g-b', 'slow-g-bjbj'];
const CREATE = /^ルームを(つくる|作る|作成)/, JOIN_TOP = /^ルームに(参加する|入る)/, JOIN = /^参加する$/, BACK = /(戻る|もどる)$/;
const newName = () => 'v' + Math.random().toString(36).slice(2, 6);

// ブラウザーとサーバーの間の通信を、おくらせる・ためる・切る。armed に合うものがサーバーへ届いたら、その返事を捨てて切る
async function wire(c) {
  const line = { armed: null, lost: 0, held: false, delay: 0, queue: [] };
  line.flush = () => { line.held = false; line.queue.splice(0).forEach((f) => f()); };
  await c.page.routeWebSocket(new RegExp(`:${DB_PORT}/`), (ws) => {
    const server = ws.connectToServer();
    let dead = false, mute = false;
    const go = (f) => { if (line.held) line.queue.push(f); else if (line.delay) setTimeout(f, line.delay); else f(); };
    ws.onMessage((m) => {
      if (dead) return;
      go(() => {
        if (dead) return;
        server.send(m);
        if (!line.armed?.test(String(m))) return;
        line.armed = null; line.lost += 1; mute = true;
        setTimeout(() => { dead = true; server.close(); ws.close(); }, 30);
      });
    });
    server.onMessage((m) => { if (!dead && !mute) go(() => { if (!dead) ws.send(m); }); });
  });
  return line;
}
// 見えていて押せるボタンを押す。押せなければ、そのわけ（none: ない・disabled: 押せない印・covered: 「接続を待っています」などがかぶさっている）
const tap = (c, re) => c.page.evaluate((src) => {
  const labelOf = (b) => { const n = b.cloneNode(true); n.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove()); return n.textContent.replace(/\s+/g, ''); };
  const covered = (b) => { b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !e || !(b === e || b.contains(e)); };
  const all = [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length && new RegExp(src).test(labelOf(x)));
  const b = all.find((x) => !x.disabled && !covered(x));
  if (b) { b.click(); return 'ok'; }
  return !all.length ? 'none' : all.every((x) => x.disabled) ? 'disabled' : 'covered';
}, re.source);
const fill = async (c, src, value) => {
  const id = await c.page.evaluate((s) => [...document.querySelectorAll('input')].find((x) => x.getClientRects().length && new RegExp(s, 'i').test(x.id))?.id, src);
  if (id) await c.page.fill('#' + id, value);
};
async function create(c, name) { await tap(c, CREATE); await sleep(80); await fill(c, 'nick|name', name); return tap(c, CREATE); }
async function join(c, name, code) { await tap(c, JOIN_TOP); await sleep(80); await fill(c, 'code', code); await fill(c, 'nick|name', name); return tap(c, JOIN); }
const roomsWith = async (name) => Object.entries((await rest('GET', ROOMS)) || {}).filter(([, r]) => r && JSON.stringify(r).includes('"' + name + '"'));
const hostOn = (r) => (r.meta || r).hostConnected;
async function hostRoom(label, name) {
  const c = await L.newClient(label);
  await L.open(c);
  await create(c, name);
  for (let i = 0; i < 100; i++) { const hit = await roomsWith(name); if (hit.length) { await sleep(500); return [c, hit[0][0]]; } await sleep(100); }
  throw new Error('ルームができない');
}

async function run(spec) {
  const [mode, role, seq] = spec.split('-');
  const name = newName();
  const me = await L.newClient('わたし');
  const line = await wire(me);
  const [host, target] = await hostRoom('ホスト', newName());
  const [other, second] = seq.includes('o') ? await hostRoom('別のホスト', newName()) : [];
  await L.open(me);
  await sleep(500);
  const off = async (on) => { await me.context.setOffline(on); await me.page.evaluate((x) => (x ? firebase.database().goOffline() : firebase.database().goOnline()), on); };
  const first = () => (role === 'h' ? create(me, name) : join(me, name, target));
  const steps = [];
  if (mode === 'lost') {
    line.armed = /"a":"om?"/; // 切断の予約（onDisconnect）
    steps.push(await first());
    for (let i = 0; i < 1000 && !line.lost; i++) await sleep(10);
    await off(true);
    await sleep(3500);
    check(spec + ' 予約の返事が失われた', line.lost === 1, line.lost);
  } else if (mode === 'off') { await off(true); await sleep(300); steps.push(await first()); await sleep(500);
  } else if (mode === 'hold') { line.held = true; steps.push(await first()); await sleep(1200);
  } else { line.delay = 500; steps.push(await first()); }
  for (const s of seq) {
    steps.push(s + ':' + await ({ b: () => tap(me, BACK), r: () => tap(me, role === 'h' ? CREATE : JOIN), c: () => create(me, name), j: () => join(me, name, target), o: () => join(me, name, second) })[s]());
    await sleep(mode === 'slow' ? 60 : 250);
  }
  if (mode === 'lost' || mode === 'off') await off(false);
  if (mode === 'hold') line.flush();
  // もう待合室に入っていて「戻る」がない・「接続を待っています」がふさいでいる・押せない印のときは、戻れなくてよい。入れていれば合格
  const stuck = steps.some((s) => /^b:(none|covered|disabled)$/.test(s));
  const last = seq[seq.length - 1];
  const want = stuck || last === 'r' ? (role === 'h' ? 'c' : 'j') : last;
  await sleep(mode === 'slow' ? 9000 : 6000);
  for (const [when, wait] of [['6秒', 0], ['11秒', 5000]]) { // 遅れて届いたもので、あとから変わらないか
    await sleep(wait);
    const seat = JSON.stringify((await roomOf(target)) || {}).includes('"' + name + '"');
    const seat2 = !!second && JSON.stringify((await roomOf(second)) || {}).includes('"' + name + '"');
    const mine = (await roomsWith(name)).filter(([k]) => k !== target && k !== second);
    const top = await me.page.evaluate(atTop);
    const good = { b: top && !mine.length && !seat && !seat2, c: !top && mine.length === 1 && hostOn(mine[0][1]) !== false && !seat, j: !top && seat && !mine.length && !seat2, o: !top && seat2 && !seat && !mine.length }[want];
    check(`${spec} ${when}: ${{ b: 'トップにいて、席もルームも残らない', c: '自分のルームが1つだけあり、その画面にいる', j: 'ルームに入っている', o: '別のルームだけに入っている' }[want]}`, good, { 押したもの: steps, top, 自分のルーム: mine.map(([k]) => k), seat, seat2 });
  }
  me.errors = me.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e));
  check(spec + ' 画面のエラーがない', !me.errors.length, me.errors.slice(0, 3));
  console.log('  ' + spec + ' ' + steps.join(' ') + (stuck ? '（「戻る」は押せない）' : ''));
  for (const c of [me, host, other]) if (c) await c.context.close().catch(() => {});
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const [, , app, ...specs] = process.argv;
  for (const spec of specs.length ? specs : ALL) await run(spec);
  check('本番に触れていない', !L.T.violations.length, L.T.violations.slice(0, 3));
  console.log(`${app} entry: pass ${L.T.pass} / fail ${L.T.failures.length}`);
  process.exit(L.T.failures.length ? 1 : 0);
})().catch((e) => { console.error('例外 ' + e.stack); process.exit(1); });
