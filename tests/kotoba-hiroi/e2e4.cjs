// ことばひろい E2E その4（2026-12-28）: 自分の言葉の返事を待っているあいだに、同じ端末がルーム全体を書いても、
// そのあいだに届いたほかの人の言葉が消えない。端末の送るほうの通信を止めて、決まった順で起こす
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'kotoba-hiroi', 'data.js'), 'utf8'), ctx);
const PUZ = Object.fromEntries(ctx.window.KOTOBA_HIROI_PUZZLES.map((p) => [p.id, p]));

// c の送るほうの通信を止められるようにする（ページを開く前に呼ぶ。届くほうは止めない）
async function slowOut(c) {
  const net = { hold: false, queue: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (net.hold) net.queue.push([server, m]); else server.send(m); });
    server.onMessage((m) => ws.send(m));
  });
  const pass = (list) => { for (const [to, m] of list) to.send(m); };
  net.release = () => { net.hold = false; pass(net.queue.splice(0)); };
  net.passNow = () => pass(net.queue.splice(0)); // いまある分だけ通す（このあとの分は止めたまま）
  net.passUntil = (word) => pass(net.queue.splice(0, net.queue.findIndex(([, m]) => String(m).includes(word)))); // word を含むものの手前まで通す
  return net;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const broken = []; // SDK の中のエラー（起きると、その端末の書き込みがだれにも届かなくなる）
  const newClient = async (name) => {
    const c = await L.newClient(name);
    c.page.on('console', (m) => { if (/INTERNAL ASSERT|FIREBASE FATAL/.test(m.text())) broken.push(name + ' ' + m.text().slice(0, 160)); });
    c.net = await slowOut(c);
    return c;
  };
  const host = await newClient('host');
  const g1 = await newClient('g1');
  const g2 = await newClient('g2');
  const all = [host, g1, g2];
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(g1, 'あおい', code);
  await L.joinRoom(g2, 'みどり', code);
  await L.waitText(host, '#lobbyPlayers', 'あおい');
  await L.waitText(host, '#lobbyPlayers', 'みどり');
  const at = `${L.ROOMS}/${code}`;

  const until = async (cond, ms = 6000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (cond(await roomOf(code))) return true;
    return false;
  };
  const start = async () => {
    await rest('PATCH', at, { status: 'waiting', order: null, q: null, found: null, pending: null, extra: null, hints: null });
    for (const c of all) await L.waitVisible(c, '#screen-lobby');
    await host.page.click('#btnStart');
    for (const c of all) await L.waitVisible(c, '#screen-play');
    await sleep(300);
    return PUZ[(await roomOf(code)).order[0]];
  };
  const say = async (c, word) => {
    for (const ch of Array.from(word)) await c.page.locator('#pTiles button:not([disabled])', { hasText: ch }).first().click();
    await c.page.click('#btnSubmit');
  };
  // words を、みどりが見つけたことにする（全員の画面に出るまで待つ）
  const found = async (words) => {
    await rest('PATCH', at + '/found/0', Object.fromEntries(words.map((w) => [w, { by: 'みどり', at: 1 }])));
    for (const c of all) await L.waitText(c, '#pBoardHead', `${words.length} /`);
  };
  // 一覧にない言葉
  const oddOf = (p) => {
    for (const a of p.tiles) for (const b of p.tiles) for (const c of p.tiles) {
      const w = a + b + c;
      if (new Set([a, b, c]).size === 3 && ![...p.answers, ...p.gray, ...p.ng].includes(w)) return w;
    }
    throw new Error('一覧にない言葉がつくれない ' + p.id);
  };
  const by = (room, w) => room.found?.[0]?.[w]?.by;
  // ホストの言葉（1つめの答え）の返事を待たせる → ホストの端末がルーム全体を書く（act）→ ほかの人の言葉が届く（other）→ 通す
  const cross = async (p, act, other, landed, done) => {
    host.net.hold = true;
    await say(host, p.answers[0]);
    await sleep(200);
    await act();
    await sleep(400); // タイマーは0.25秒ごと
    await other();
    const ok = await until(landed);
    await sleep(200);
    const mid = await roomOf(code);
    host.net.release();
    await until(done);
    await sleep(400);
    return { ok: ok && !done(mid) && !by(mid, p.answers[0]), room: await roomOf(code) };
  };
  const both = (label, p, r) => {
    check(label + '1 決めた順で起きている', r.ok);
    check(label + '2 ほかの人の言葉も、自分の言葉も残る', by(r.room, p.answers[1]) === 'あおい' && by(r.room, p.answers[0]) === 'ほすと', r.room.found);
  };

  // ── A 時間になった ──
  let p = await start();
  let r = await cross(p, () => rest('PATCH', at + '/q', { endAt: Date.now() - 1 }), () => say(g1, p.answers[1]), (x) => by(x, p.answers[1]), (x) => x.q.ended);
  both('A', p, r);
  check('A3 時間でおしまいになる', r.room.q.endedBy === 'time', r.room.q);

  // ── B のこりのこたえを出す ──
  p = await start();
  r = await cross(p, () => host.page.click('#btnOpen'), () => say(g1, p.answers[1]), (x) => by(x, p.answers[1]), (x) => x.q.ended);
  both('B', p, r);
  check('B3 おしまいになる', r.room.q.endedBy === 'host', r.room.q);

  // ── C ヒントを出す（返事が来る前に、もう一度押す。二度押しの守りにかからない間をあける） ──
  p = await start();
  r = await cross(p, async () => { await host.page.click('#btnHint'); await sleep(600); await host.page.click('#btnHint'); }, () => say(g1, p.answers[1]), (x) => by(x, p.answers[1]), (x) => x.hints);
  both('C', p, r);
  check('C3 ヒントが、押した数だけ出る', Object.keys(r.room.hints?.[0] || {}).length === 2, r.room.hints);

  // ── D 一覧にない言葉をたしかめる ──
  p = await start();
  const odd = oddOf(p);
  await say(g2, odd);
  await L.waitVisible(host, '#pCheckBox');
  r = await cross(p, () => host.page.locator('#pCheck button', { hasText: 'OK' }).click(), () => say(g1, p.answers[1]), (x) => by(x, p.answers[1]), (x) => x.extra);
  both('D', p, r);
  check('D3 OK にした言葉が入る', r.room.extra?.[0]?.[odd]?.by === 'みどり' && !r.room.pending, [r.room.extra, r.room.pending]);

  // ── E ほかの人の言葉で全部うまった（ルームの知らせの中から、おしまいにする） ──
  p = await start();
  await found(p.answers.slice(2));
  const late = oddOf(p);
  r = await cross(p, () => say(g1, p.answers[1]), () => say(g2, late), (x) => x.pending?.[0]?.[late], (x) => x.q.ended);
  both('E', p, r);
  check('E3 そのあとに届いた言葉も残る', !!r.room.pending?.[0]?.[late], r.room.pending);
  check('E4 全部うまっておしまいになる', r.room.q.endedBy === 'all', r.room.q);

  // ── F 最後の言葉を、ほかの人に先に見つけられた（自分の言葉がやり直しになる）あとも、ホストの操作が届く ──
  p = await start();
  await found(p.answers.slice(1));
  host.net.hold = true;
  await say(host, p.answers[0]);
  await sleep(200);
  await say(g1, p.answers[0]);
  await until((x) => by(x, p.answers[0]));
  await sleep(200);
  host.net.release();
  check('F1 おしまいになる', await until((x) => x.q.ended && x.q.endedBy === 'all'));
  check('F2 先に見つけた人の言葉のまま', by(await roomOf(code), p.answers[0]) === 'あおい');
  await L.waitVisible(host, '#btnNext');
  await sleep(600);
  await host.page.click('#btnNext');
  check('F3 次の問題へ進める', await until((x) => x.q.idx === 1));
  await L.waitText(g1, '#pNo', '2 /');

  // ── G 参加者の在室の書き戻しでも、ほかの人の言葉が消えない ──
  p = await start();
  g1.net.hold = true;
  await rest('DELETE', at + '/players/' + encodeURIComponent('あおい'));
  for (let i = 0; i < 100 && !g1.net.queue.length; i += 1) await sleep(50); // 切断の予約を頼む（まだ送れない）
  await say(g1, p.answers[0]);
  await sleep(200);
  const waiting = g1.net.queue.length;
  g1.net.passUntil('/found/0/'); // 予約の返事だけが来て、在室を書き戻しはじめる
  await sleep(400);
  const left = g1.net.queue.length;
  await say(g2, p.answers[1]);
  await until((x) => by(x, p.answers[1]));
  await sleep(200);
  const mid = await roomOf(code);
  g1.net.release();
  await until((x) => x.players['あおい']);
  await sleep(400);
  const room = await roomOf(code);
  check('G1 決めた順で起きている', waiting > left && left > 0 && !mid.players['あおい'] && !by(mid, p.answers[0]), [waiting, left]);
  check('G2 在室に戻る', !!room.players['あおい'], room.players);
  check('G3 ほかの人の言葉も、自分の言葉も残る', by(room, p.answers[1]) === 'みどり' && by(room, p.answers[0]) === 'あおい', room.found);

  // ── H 「のこりのこたえを出す」を押したら、おしまいが決まるのを待っているあいだも、ホストは次の言葉を出せない ──
  p = await start();
  host.net.hold = true;
  await say(host, p.answers[0]);
  await sleep(200);
  await host.page.click('#btnOpen');
  await sleep(200);
  host.net.passNow(); // 1つめの言葉だけが届く（おしまいは、その返事が来てから送られるので、止まる）
  await until((x) => by(x, p.answers[0]));
  await sleep(300);
  const held = host.net.queue.length;
  const before = await roomOf(code);
  await host.page.evaluate((word) => {
    for (const ch of Array.from(word)) [...document.querySelectorAll('#pTiles button')].find((b) => !b.disabled && b.textContent === ch)?.click();
    document.getElementById('btnSubmit').click();
  }, p.answers[1]);
  await sleep(300);
  host.net.release();
  check('H1 決めた順で起きている', held > 0 && !before.q.ended && by(before, p.answers[0]) === 'ほすと', held);
  check('H2 おしまいになる', await until((x) => x.q.ended && x.q.endedBy === 'host'));
  await sleep(400);
  check('H3 押したあとの言葉は入らない', !by(await roomOf(code), p.answers[1]), (await roomOf(code)).found);

  // ── I おしまいの返事が来ないうちに（通信が切れているときなど）次の問題へ進んでも、ホストは言葉を出せる ──
  await start();
  host.net.hold = true;
  await host.page.click('#btnOpen'); // 自分の言葉を待っていないので、画面はすぐ変わる
  await L.waitVisible(host, '#btnNext');
  await sleep(600);
  await host.page.click('#btnNext');
  await L.waitText(host, '#pNo', '2 /');
  const q2 = PUZ[(await roomOf(code)).order[1]];
  await say(host, q2.answers[0]);
  const shown = await L.waitText(host, '#pBoardHead', '1 /').then(() => true, () => false);
  const notYet = await roomOf(code);
  host.net.release();
  check('I1 決めた順で起きている', !notYet.q.ended && notYet.q.idx === 0, notYet.q);
  check('I2 次の問題の言葉が、自分の画面に出る', shown);
  check('I3 通したあと、その言葉が届く', await until((x) => x.q.idx === 1 && x.found?.[1]?.[q2.answers[0]]?.by === 'ほすと'), (await roomOf(code)).found);

  check('SDK の中のエラーが起きない', broken.length === 0, broken);
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
