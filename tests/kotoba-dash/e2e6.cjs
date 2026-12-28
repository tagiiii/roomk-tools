// ことばダッシュ！ E2E その6（2026-12-28）: 自分のこたえの返事を待っているあいだに届いた、ほかの人のこたえが消えない
//  A. ホストがこたえた直後に時間切れ／B. ホストがこたえた直後に「待たずにこたえを出す」／C. ホストが最後にこたえて、全員そろう
//  D. C のあいだに、ほかの人が入る／E. 参加者が「退出する」とほとんど同時にこたえを押す（退出も、ルーム全体の書き込み）
//  F. ホストがこたえた直後に「もう一回流す」／G. ホストの在室の書き戻しのあいだに、ホストがこたえる
// 送るほうの通信を止めて、おそい回線をまねる。問題は決まった言葉に差しかえる
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;

const word = (w) => ({ kind: 'plain', input: true, answer: w, reveal: w, hint: '', prompt: 'なんて書いてあった？', sprites: [{ text: w, path: 'rtl', lane: 0.5, t0: 0, dur: 1 }] });
async function waitUntil(fn, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (await fn()) return true; await sleep(50); }
  return !!(await fn());
}
// 送るほうの通信を止められるようにする（ページを開く前に呼ぶ）。release(n) は、止めたうちのはじめの n 個だけを通して、残りは止めたまま
async function slowOut(c) {
  const net = { hold: false, queue: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (net.hold) net.queue.push([server, m]); else server.send(m); });
    server.onMessage((m) => ws.send(m));
  });
  net.release = (n) => { if (n === undefined) net.hold = false; for (const [to, m] of net.queue.splice(0, n ?? net.queue.length)) to.send(m); };
  return net;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host');
  const g1 = await L.newClient('g1', { viewport: { width: 375, height: 812 } });
  const g2 = await L.newClient('g2');
  const net = await slowOut(host);
  const net2 = await slowOut(g2);
  const code = await L.createRoom(host, 'ほすと');
  const at = `${L.ROOMS}/${code}`;
  await L.joinRoom(g1, 'あおい', code);
  await L.joinRoom(g2, 'みどり', code);
  await L.waitText(host, '#lobbyPlayers', 'みどり');
  await rest('PATCH', at + '/settings', { limit: 30, auto: 'off' });
  await host.page.click('#btnStart');
  await L.waitVisible(g1, '#screen-q');
  await rest('PUT', at + '/qs', ['にんじん', 'たんぽぽ', 'ひまわり', 'ゆきだるま', 'あじさい', 'どんぐり', 'かたつむり'].map(word));

  const answers = async (idx) => (await roomOf(code)).answers?.[idx] || {};
  const revealed = async () => (await roomOf(code)).q.revealed === true;
  let people = [host, g1, g2];
  const ready = () => Promise.all(people.map((c) => L.waitAnswerable(c, 25000)));
  const next = async () => { await host.page.click('#btnNext'); await ready(); };
  // ホストがこたえる（まだ届かない）
  const hostAnswers = async () => {
    net.hold = true;
    await L.answerNow(host, code, 'right');
    await waitUntil(() => net.queue.length > 0);
  };

  // A. 時間切れ
  await ready();
  await hostAnswers();
  await rest('PATCH', at + '/q', { deadline: Date.now() - 1 });
  await sleep(700); // ホストの画面の見回りが、こたえを出す
  await L.answerNow(g1, code, 'right');
  check('A1 参加者のこたえが、先に届く', await waitUntil(async () => (await answers(0))['あおい']) && !(await answers(0))['ほすと'], await answers(0));
  await sleep(300);
  net.release();
  check('A2 こたえが出る', await waitUntil(revealed));
  await sleep(500);
  const a = await answers(0);
  check('A3 ホストのこたえも、そのあいだに届いた参加者のこたえも残る', a['ほすと']?.ok === true && a['あおい']?.ok === true, a);
  check('A4 参加者の画面は「あたり！」で、数にも入る', (await L.text(g1, '#qMine')) === 'あたり！' && (await L.text(g1, '#qMe')) === '1', [await L.text(g1, '#qMine'), await L.text(g1, '#qMe')]);

  // B. 「待たずにこたえを出す」
  await next();
  await hostAnswers();
  await host.page.click('#btnReveal');
  await sleep(200);
  await L.answerNow(g1, code, 'right');
  check('B1 参加者のこたえが、先に届く', await waitUntil(async () => (await answers(1))['あおい']), await answers(1));
  await sleep(300);
  net.release();
  check('B2 こたえが出る', await waitUntil(revealed));
  await sleep(500);
  const b = await answers(1);
  check('B3 両方のこたえが残る', b['ほすと']?.ok === true && b['あおい']?.ok === true, b);

  // C. 全員そろう（ルームの知らせの中から、こたえを出す）。返事を待つあいだに、こたえを出す時刻がすぎない
  //    （すぎると、どの画面でも「ゆっくりもう一度」の出だしが欠ける）
  await next();
  await L.answerNow(g1, code, 'right');
  await L.answerNow(g2, code, 'pass');
  await L.waitText(host, '#qProgress', '2人がこたえた');
  await hostAnswers();
  await sleep(900);
  const released = Date.now();
  net.release();
  check('C1 全員そろったら、こたえが出る', await waitUntil(revealed));
  const revealAt = (await roomOf(code)).q.revealAt;
  check('C2 ゆっくり流しはじめる時刻は、返事が来たあと', revealAt > released, revealAt - released);
  await L.waitVisible(g1, '#qSlow');

  // D. 全員そろう。そのあいだに入った人も残る
  await next();
  await L.answerNow(g1, code, 'right');
  await L.answerNow(g2, code, 'pass');
  await L.waitText(host, '#qProgress', '2人がこたえた');
  await hostAnswers();
  const late = await L.newClient('late');
  await L.joinRoom(late, 'きいろ', code);
  await sleep(300);
  net.release();
  check('D1 全員そろったら、こたえが出る', await waitUntil(revealed));
  await sleep(500);
  const c = await roomOf(code);
  check('D2 みんなのこたえと、そのあいだに入った人が残る', ['ほすと', 'あおい', 'みどり'].every((n) => c.answers[3][n]) && !!c.players['きいろ'], { answers: c.answers[3], players: Object.keys(c.players) });

  // E. 「退出する」の返事を待つあいだに、こたえを押す
  await next();
  net2.hold = true;
  await g2.page.click('#btnLeave');
  await waitUntil(() => net2.queue.length > 0);
  const n = net2.queue.length;
  await L.answerNow(g2, code, 'pass');
  await waitUntil(() => net2.queue.length > n);
  net2.release(n); // 退出の手前（切断の予約の取り消し）だけを通す。こたえは止めたまま、席を消す書き込みがはじまる
  await sleep(500);
  await L.answerNow(g1, code, 'right');
  check('E1 ほかの人のこたえが、先に届く', await waitUntil(async () => (await answers(4))['あおい']), await answers(4));
  await sleep(300);
  net2.release();
  await L.waitVisible(g2, '#screen-top');
  await sleep(500);
  const d = await roomOf(code);
  check('E2 退出した人だけがいなくなり、ほかの人のこたえは残る', !d.players['みどり'] && d.answers[4]?.['あおい']?.ok === true, { players: Object.keys(d.players), answers: d.answers[4] });
  await host.page.click('#btnReveal');
  people = [host, g1];

  // F. 「もう一回流す」
  await next();
  const shown = (await roomOf(code)).q.showAt;
  await hostAnswers();
  await host.page.click('#btnReplay');
  await sleep(200);
  await L.answerNow(g1, code, 'right');
  check('F1 参加者のこたえが、先に届く', await waitUntil(async () => (await answers(5))['あおい']), await answers(5));
  await sleep(300);
  net.release();
  check('F2 もう一回流れる', await waitUntil(async () => (await roomOf(code)).q.showAt > shown && !!(await answers(5))['ほすと']));
  await sleep(500);
  const f = await answers(5);
  check('F3 両方のこたえが残る', f['ほすと']?.ok === true && f['あおい']?.ok === true, f);
  await host.page.click('#btnReveal', { timeout: 20000 }); // 流れおわるまで押せない

  // G. ホストの在室の書き戻し（古い切断の予約が遅れて届いたとき）のあいだに、ホストがこたえる
  await next();
  await sleep(3200); // つづけては書き戻さない
  net.hold = true;
  await rest('PATCH', at, { hostConnected: false, hostDisconnectedAt: Date.now() });
  await waitUntil(() => net.queue.length > 0);
  const m = net.queue.length;
  const press = (who) => who.page.evaluate(() => document.querySelector('#qPass').click()); // 「接続を待っています」の下でも押す
  await press(host);
  await waitUntil(() => net.queue.length > m);
  net.release(m); // 切断の予約だけを通す。こたえは止めたまま、書き戻しがはじまる
  await sleep(500);
  await press(g1);
  check('G1 参加者のこたえが、先に届く', await waitUntil(async () => (await answers(6))['あおい']) && !(await answers(6))['ほすと'], await answers(6));
  await sleep(300);
  net.release();
  check('G2 ホストは「いる」にもどる', await waitUntil(async () => (await roomOf(code)).hostConnected === true));
  await sleep(500);
  const g = await answers(6);
  check('G3 両方のこたえが残る', !!g['ほすと'] && !!g['あおい'], g);

  // ホストのボタンは、そのあとも効く
  await host.page.click('#btnReveal');
  await L.waitVisible(host, '#btnNext');
  await host.page.click('#btnNext');
  await L.waitVisible(g1, '#screen-result');
  check('H1 結果の数は、全部の問題のぶん', (await L.text(g1, '#resMe')).includes('6 こ'), await L.text(g1, '#resMe'));

  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
