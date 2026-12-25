// 「ルームを作る」「参加する」の途中で通信が切れ、待っているあいだに「戻る」を押す・作り直す・別のルームに入る
//   node tests/room-presence/entry.cjs {アプリのフォルダ名} [場合…]     例: entry.cjs blackjack off-h-b lost-g-bo
// 場合 = {切れ方}-{役}-{そのあとの操作}。書かなければ、ALL の29通り（1つ20秒あまり）
//   切れ方: off（先に切れている）・lost（切断の予約の返事が失われて切れる）・hold（通信が止まり、あとでまとめて流れる）・slow（返事がおそい）
//     login（ログインの返事がおそい）・mid（席・ルームの書き込みが流れている途中）
//     sent（席・ルームの書き込みは届いたのに、返事が失われて切れ、すぐつながり直す）・close（返事がおそいとき、ルームを閉じて、すぐ作る）
//     gap（ゲームの途中で画面を閉じた人が、ラウンドの合間に自分の席へ戻る途中。blackjack・moji-soroe だけ）
//     taken（lost のあと、切れているあいだに、同じ名前で別の端末が入る）・started（予約が届かずに切れ、席が残ったまま、ホストがゲームをはじめる）
//   役: h（ホストで作る）・g（参加する）
//   操作: b（戻る）・r（同じボタンをもう一度）・c（作る）・j（同じルームに参加）・o（別のルームに参加）
// 見るのは、つながったあとに、最後に押したとおりの場所にいるか（戻ったなら、待合室が勝手に開かない・席もルームも残らない。作り直したなら、ルームは1つだけ）
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, ROOMS } = L;
const { atTop, inRoom } = require('./steps.cjs');
const DB_PORT = new URL(L.DB).port;
const ALL = ['lost-h-b', 'lost-h-r', 'lost-h-bcbc', 'hold-h-b', 'off-h-b', 'off-h-bo', 'slow-h-b', 'slow-h-bcbc',
  'lost-g-b', 'lost-g-bo', 'lost-g-bjbj', 'hold-g-b', 'off-g-b', 'off-g-bo', 'slow-g-b', 'slow-g-bjbj',
  'login-h-bc', 'login-g-bj', 'mid-h-bc', 'mid-g-bj', 'taken-g-b', 'started-g-b',
  'sent-h-b', 'sent-h-r', 'sent-g-b', 'sent-g-r', 'sent-g-bj', 'close-h-c', 'gap-g-b'];
const MEMBERS_STAY = ['esadori']; // ふつうに退出しても、手番の表（match.members）には残る作り
// ラウンドの合間の中身（gap）。点は、わたしだけちがう数にしておく
const GAP = {
  blackjack: (names, me) => ({ phase: 'settled', dealer: [6, 9], pos: 8, bets: all(names, 1), hands: all(names, [8, 20]), done: all(names, 'stand'), outcome: all(names, { res: 'win', delta: 1 }), points: { ...all(names, 20), [me]: 35 } }),
  'moji-soroe': (names, me) => ({ phase: 'settled', endReason: 'stock', winner: null, wins: { ...all(names, 0), [me]: 3 } }),
};
const all = (names, v) => Object.fromEntries(names.map((n) => [n, v]));
const OTHERS = { 'oshitsuke-zukan': 2, 'tatoe-gp': 2, 'kaburazu-hint': 2, jinro: 4 }; // ゲームをはじめるのに、わたしのほかに要る参加者
const CREATE = /^ルームを(つくる|作る|作成)/, JOIN_TOP = /^ルームに(参加する|入る)/, JOIN = /^参加する$/, BACK = /(戻る|もどる)$/;
const newName = () => 'v' + Math.random().toString(36).slice(2, 6);

// ブラウザーとサーバーの間の通信を、おくらせる・ためる・切る。armed に合うものがサーバーへ届いたら、その返事を捨てて切る（drop なら、届く前に切る）。
// sent なら、書き込みがサーバーに受け取られた（ok の）返事を捨てて切る。断られた返事（手元の値が古かった）は通して、次の書き込みを待つ
async function wire(c) {
  const line = { armed: null, sent: false, drop: false, keep: false, wait: 30, lost: 0, held: false, delay: 0, queue: [], writes: 0 };
  line.flush = () => { line.held = false; line.queue.splice(0).forEach((f) => f()); };
  await c.page.routeWebSocket(new RegExp(`:${DB_PORT}/`), (ws) => {
    const server = ws.connectToServer();
    let dead = false, mute = false;
    const puts = new Set(), back = []; // 返事を待っている書き込みの番号と、そのあいだに届いたもの
    const go = (f) => { if (line.held) line.queue.push(f); else if (line.delay) setTimeout(f, line.delay); else f(); };
    const lose = () => {
      line.armed = null; line.sent = false; line.lost += 1; mute = true;
      if (!line.keep) setTimeout(() => { dead = true; server.close(); ws.close(); }, line.wait);
    };
    const idOf = (m) => Number((String(m).match(/"r":(\d+)/) || [])[1]);
    ws.onMessage((m) => {
      if (dead) return;
      const put = /"a":"p"/.test(String(m));
      if (put) line.writes += 1;
      go(() => {
        if (dead) return;
        const hit = line.armed?.test(String(m));
        if (put && line.sent) puts.add(idOf(m));
        if (!(hit && line.drop)) server.send(m);
        if (hit) lose();
      });
    });
    server.onMessage((m) => {
      if (dead || mute) return;
      if (puts.size) {
        const id = idOf(m);
        if (puts.has(id) && /"s":"ok"/.test(String(m))) { lose(); return; }
        puts.delete(id); back.push(m);
        if (!puts.size) back.splice(0).forEach((x) => ws.send(x));
        return;
      }
      go(() => { if (!dead) ws.send(m); });
    });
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
  if (mode === 'gap' && !GAP[L.APP]) { console.log(`  ${spec} 流さない（ゲームの途中の席に戻れない作り）`); return; }
  const name = newName();
  const me = await L.newClient('わたし');
  const line = await wire(me);
  let login = mode !== 'login'; // ログインの返事を、止めておく
  if (!login) await me.context.route(/^http:\/\/127\.0\.0\.1:9551\//, async (route) => { while (!login) await sleep(50); await route.continue().catch(() => {}); });
  const [host, target] = await hostRoom('ホスト', newName());
  const [other, second] = seq.includes('o') ? await hostRoom('別のホスト', newName()) : [];
  await L.open(me);
  await sleep(500);
  const off = async (on) => { await me.context.setOffline(on); await me.page.evaluate((x) => (x ? firebase.database().goOffline() : firebase.database().goOnline()), on); };
  const first = () => (role === 'h' ? create(me, name) : join(me, name, target));
  const steps = [];
  const others = [];
  if (mode === 'gap') { // わたしの前の画面とほかの1人が入って、はじめる → ラウンドの合間にする → 前の画面を閉じる
    const before = await L.newClient('わたしの前の画面');
    const c = await L.newClient('ほかの参加者'); others.push(c);
    await L.open(before); await join(before, name, target); await sleep(800);
    await L.open(c); await join(c, 'ほか', target); await sleep(800);
    await L.pressStart(host, L.APP); await sleep(1500);
    await rest('PATCH', `${ROOMS}/${target}/match`, GAP[L.APP](Object.keys((await roomOf(target)).match.members), name)); await sleep(500);
    await before.context.close(); await sleep(1500);
  }
  const points = async () => { const m = (await roomOf(target))?.match; return (m?.points || m?.wins)?.[name]; };
  const had = mode === 'gap' ? await points() : null;
  const cut = ['lost', 'taken', 'started'].includes(mode);
  if (mode === 'started') for (let i = 0; i < (OTHERS[L.APP] || 1); i++) {
    const c = await L.newClient('ほかの参加者' + (i + 1)); others.push(c);
    await L.open(c); await join(c, 'ほか' + (i + 1), target); await sleep(800);
  }
  if (cut) {
    line.armed = /"a":"om?"/; // 切断の予約（onDisconnect）
    line.drop = mode === 'started';
    line.keep = mode === 'taken'; // サーバーが予約を受け取るのを待ってから、下の off で切る（切れたら席が消えて、同じ名前で入れる）
    steps.push(await first());
    for (let i = 0; i < 1000 && !line.lost; i++) await sleep(10);
    if (line.keep) await sleep(800);
    await off(true);
    await sleep(3500);
    check(spec + ' 予約の返事が失われた', line.lost === 1, line.lost);
  } else if (mode === 'login') {
    steps.push(await first()); await sleep(600);
  } else if (mode === 'sent') { // 1つの操作なら、「入れなかったよ」と出てから押す。続けて押すなら、返事を待っているあいだに押しはじめる
    line.sent = true; line.wait = seq.length > 1 ? 600 : 30; steps.push(await first());
    for (let i = 0; i < 1000 && !line.lost; i++) await sleep(10);
    check(spec + ' 書き込みの返事が失われた', line.lost === 1, line.lost);
    await sleep(seq.length > 1 ? 100 : 2000);
  } else if (mode === 'close') {
    steps.push(await first()); await sleep(3000); line.delay = 500;
    if (await L.closeRoom(me).then(() => false, () => true)) { console.log(`  ${spec} 流さない（待合室に「退出する」がない作り）`); for (const c of [me, host]) await c.context.close().catch(() => {}); return; }
     for (let i = 0; i < 1000 && !await me.page.evaluate(atTop); i++) await sleep(10);
  } else if (mode === 'mid' || mode === 'gap') {
    line.delay = 500; steps.push(await first());
    for (let i = 0; i < 1000 && !line.writes; i++) await sleep(10);
    await sleep(100);
  } else if (mode === 'off') { await off(true); await sleep(300); steps.push(await first()); await sleep(500);
  } else if (mode === 'hold') { line.held = true; steps.push(await first()); await sleep(1200);
  } else { line.delay = 500; steps.push(await first()); }
  // 切れているあいだに、ほかの端末で起きること
  let rival = null, rivalSeat = null;
  if (mode === 'taken') {
    // 切れても席が残る作りは、ホストが「外す」を押したことにする
    if ((await roomOf(target))?.players?.[name]) { await L.rest('DELETE', `${L.ROOMS}/${target}/players/${encodeURIComponent(name)}`); await sleep(500); }
    rival = await L.newClient('同じ名前の別の端末'); others.push(rival);
    await L.open(rival); await join(rival, name, target); await sleep(1500);
    rivalSeat = JSON.stringify((await roomOf(target))?.players?.[name]);
    check(spec + ' 別の端末が、同じ名前で入れた', !!rivalSeat && await inRoom(rival), rivalSeat);
  }
  if (mode === 'started') {
    await L.pressStart(host, L.APP).catch(() => {});
    await sleep(1500);
    const started = await roomOf(target);
    if (started?.status === 'waiting') { console.log(`  ${spec} 流さない（切れた人がいると、はじめられない作り）`); for (const c of [me, host, ...others]) await c.context.close().catch(() => {}); return; }
    check(spec + ' 席が残ったまま、はじまった', !!started?.players?.[name], started?.status);
  }
  for (const s of seq) {
    steps.push(s + ':' + await ({ b: () => tap(me, BACK), r: () => tap(me, role === 'h' ? CREATE : JOIN), c: () => create(me, name), j: () => join(me, name, target), o: () => join(me, name, second) })[s]());
    await sleep(line.delay ? 60 : 250);
  }
  // もう待合室に入っていて「戻る」がない・「接続を待っています」がふさいでいる・押せない印のときは、戻れなくてよい。入れていれば合格
  const stuck = steps.some((s) => /^b:(none|covered|disabled)$/.test(s));
  if (rival && stuck) { console.log(`  ${spec} 流さない（切れているあいだ「戻る」を押せない作り）`); for (const c of [me, host, ...others]) await c.context.close().catch(() => {}); return; }
  if (cut || mode === 'off') await off(false);
  if (mode === 'hold') line.flush();
  if (mode === 'login') login = true;
  if (rival) {
    const seen = new Set();
    for (let i = 0; i < 60; i++) { seen.add(JSON.stringify((await roomOf(target))?.players?.[name]) || 'なし'); await sleep(100); }
    check(spec + ' 別の端末の席は、そのまま', seen.size === 1 && seen.has(rivalSeat) && await inRoom(rival), [...seen]);
  }
  const last = seq[seq.length - 1];
  const want = stuck || last === 'r' ? (role === 'h' ? 'c' : 'j') : last;
  await sleep(line.delay ? 9000 : 6000);
  if (mode === 'started' && !stuck) { // ふつうに「退出する」を押したときと同じ形で、ゲームから抜けているか
    const r = await roomOf(target);
    const seat = r?.players?.[name];
    check(spec + ' わたしはトップにいて、ゲームからは抜けている', await me.page.evaluate(atTop) && (!seat || seat.connected === false) && (MEMBERS_STAY.includes(L.APP) || !r?.match?.members?.[name]), { seat, members: r?.match?.members });
    check(spec + ' ほかの人は、ゲームを続けている', r?.status !== 'waiting' && !(await Promise.all([host, ...others].map(inRoom))).includes(false), r?.status);
  }
  if (mode === 'gap') {
    const r = await roomOf(target);
    check(spec + ' わたしはトップにいて、席はなく、点はもとのまま', await me.page.evaluate(atTop) && !r.players[name] && had > 0 && await points() === had, { had, now: await points() });
    line.delay = 0; await join(me, name, target); await sleep(2500);
    check(spec + ' もう一度参加すると、もとの点のまま戻れる', await inRoom(me) && !!(await roomOf(target)).players[name] && await points() === had, { had, now: await points() });
  }
  for (const [when, wait] of ['started', 'gap'].includes(mode) || rival ? [] : [['6秒', 0], ['11秒', 5000]]) { // 遅れて届いたもので、あとから変わらないか
    await sleep(wait);
    const seat = JSON.stringify((await roomOf(target)) || {}).includes('"' + name + '"');
    const seat2 = !!second && JSON.stringify((await roomOf(second)) || {}).includes('"' + name + '"');
    const mine = (await roomsWith(name)).filter(([k]) => k !== target && k !== second);
    const top = await me.page.evaluate(atTop), inside = await inRoom(me);
    const good = { b: top && !mine.length && !seat && !seat2, c: inside && mine.length === 1 && hostOn(mine[0][1]) !== false && !seat, j: inside && seat && !mine.length && !seat2, o: inside && seat2 && !seat && !mine.length }[want];
    check(`${spec} ${when}: ${{ b: 'トップにいて、席もルームも残らない', c: '自分のルームが1つだけあり、その画面にいる', j: 'ルームに入っている', o: '別のルームだけに入っている' }[want]}`, good, { 押したもの: steps, top, inside, 自分のルーム: mine.map(([k]) => k), seat, seat2 });
  }
  me.errors = me.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e) && !(mode === 'sent' && /(create|join) failed Error: disconnect/.test(e))); // 返事が失われたことの記録は、出てよい
  check(spec + ' 画面のエラーがない', !me.errors.length, me.errors.slice(0, 3));
  console.log('  ' + spec + ' ' + steps.join(' ') + (stuck ? '（「戻る」は押せない）' : ''));
  if (rival) check(spec + ' わたしはトップにいる', await me.page.evaluate(atTop));
  for (const c of [me, host, other, ...others]) if (c) await c.context.close().catch(() => {});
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
