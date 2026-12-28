// ことばダッシュ！ E2E その7（2026-12-28）: 自分のこたえの返事を待っているあいだの、時間切れと、通信が切れたとき（その6の続き）
//  A. 返事を待つあいだに「もう一回流す」を押し、そのあいだに時間切れになっても、流しなおす
//  B. ホストのこたえは届いたが、返事の前に切れる → 切れたままもう一度こたえる → そのあいだに最後の人がこたえる → 戻ると、こたえが出て、つぎへも進める
//  C. ホストのこたえが届く前に切れたら、待っていた「待たずにこたえを出す」は書かない。もう一度こたえられて、もう一度押せる
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;
const word = (w) => ({ kind: 'plain', input: true, answer: w, reveal: w, hint: '', prompt: 'なんて書いてあった？', sprites: [{ text: w, path: 'rtl', lane: 0.5, t0: 0, dur: 1 }] });
async function waitUntil(fn, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (await fn()) return true; await sleep(50); }
  return !!(await fn());
}
// 送るほうの通信を止める（hold）・届くほうを捨てる（mute）・切る（cut。止めていたものは届かない）
async function slowOut(c) {
  const net = { hold: false, mute: false, queue: [], links: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    net.links.push([ws, server]);
    ws.onMessage((m) => { if (net.hold) net.queue.push([server, m]); else server.send(m); });
    server.onMessage((m) => { if (!net.mute) ws.send(m); });
  });
  net.release = () => { net.hold = false; for (const [to, m] of net.queue.splice(0)) to.send(m); };
  net.cut = async () => {
    net.queue.length = 0;
    for (const [ws, server] of net.links.splice(0)) { await ws.close().catch(() => {}); await server.close().catch(() => {}); }
    net.hold = false;
    net.mute = false;
  };
  return net;
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host');
  const g1 = await L.newClient('g1', { viewport: { width: 375, height: 812 } });
  const net = await slowOut(host);
  const code = await L.createRoom(host, 'ほすと');
  const at = `${L.ROOMS}/${code}`;
  await L.joinRoom(g1, 'あおい', code);
  await L.waitText(host, '#lobbyPlayers', 'あおい');
  await rest('PATCH', at + '/settings', { limit: 30, auto: 'off' });
  await host.page.click('#btnStart');
  await L.waitVisible(g1, '#screen-q');
  await rest('PUT', at + '/qs', ['にんじん', 'たんぽぽ', 'ひまわり', 'ゆきだるま'].map(word));
  const answers = async (idx) => (await roomOf(code)).answers?.[idx] || {};
  const revealed = async () => (await roomOf(code)).q.revealed === true;
  const formShown = () => host.page.evaluate(() => !document.querySelector('#qForm').hidden);
  const ready = () => Promise.all([host, g1].map((c) => L.waitAnswerable(c, 25000)));
  const next = async () => { await host.page.click('#btnNext'); await ready(); };

  // A. 「もう一回流す」と時間切れ
  await ready();
  const shown = (await roomOf(code)).q.showAt;
  net.hold = true;
  await L.answerNow(host, code, 'right');
  await waitUntil(() => net.queue.length > 0);
  await host.page.click('#btnReplay');
  await rest('PATCH', at + '/q', { deadline: Date.now() - 1 });
  await sleep(700); // ホストの画面の見回りが、時間切れに気づく
  net.release();
  check('A1 もう一回流れる', await waitUntil(async () => (await roomOf(code)).q.showAt > shown));
  await sleep(700);
  check('A2 流しなおしのあいだに、こたえを出さない', !(await revealed()));
  await host.page.click('#btnReveal', { timeout: 20000 }); // 流れおわるまで押せない
  await L.waitVisible(host, '#btnNext');

  // B. 届いたが、返事の前に切れる → 切れたままもう一度こたえる → 最後の人がこたえる → 戻る
  await next();
  net.mute = true;
  await L.answerNow(host, code, 'right');
  await waitUntil(async () => (await answers(1))['ほすと']);
  await host.context.setOffline(true);
  await net.cut();
  await waitUntil(formShown);
  await L.answerNow(host, code, 'right');
  await sleep(200);
  await g1.page.evaluate(() => document.querySelector('#qPass').click()); // サーバーがまだ切断に気づいていないあいだのこと。ここでは「ホストの戻りを待っています」の下でも押す
  await waitUntil(async () => (await answers(1))['あおい']);
  await sleep(200);
  await host.context.setOffline(false);
  await host.page.evaluate(() => window.dispatchEvent(new Event('online')));
  check('B1 戻ると、こたえが出る', await waitUntil(revealed, 20000));
  await L.waitVisible(host, '#btnNext');
  await sleep(500);
  await host.page.click('#btnNext');
  check('B2 そのあとも「つぎの問題へ」が効く', await waitUntil(async () => (await roomOf(code)).q.idx === 2));
  check('B3 画面のエラーがない', !host.errors.some((e) => /INTERNAL/.test(e)), host.errors.filter((e) => /INTERNAL/.test(e)));

  // C. 届く前に切れる
  await ready();
  net.hold = true;
  await L.answerNow(host, code, 'right');
  await waitUntil(() => net.queue.length > 0);
  await host.page.click('#btnReveal');
  await sleep(200);
  await net.cut();
  check('C1 もう一度こたえられる', await waitUntil(formShown, 20000));
  await waitUntil(async () => (await roomOf(code)).hostConnected === true, 20000);
  await sleep(700);
  check('C2 待っていた「こたえを出す」は書かない', !(await revealed()) && !(await answers(2))['ほすと'], (await roomOf(code)).q);
  await L.answerNow(host, code, 'right');
  await waitUntil(async () => (await answers(2))['ほすと']);
  await host.page.click('#btnReveal');
  check('C3 もう一度押せる', await waitUntil(revealed) && (await answers(2))['ほすと']?.ok === true, await answers(2));

  host.errors.splice(0); // 圏外にしたときの、つながらない知らせは数えない
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
