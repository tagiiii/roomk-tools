// ひらめき大喜利 E2E その3（2026-12-26）: 一本になった答えを「却下」したあとの、答えの受付
//  A. その一本しかないとき: 受付を開き直す（書きかけの答えも残る・却下された人もほかの人も、また出せる・もう一度一本が出たら結果へ）
//  B. 順番待ちの答えがあるとき: 受付を開き直して、順番待ちも出る
//  C. 先に出た一本が残っているとき: 受付は締め切ったまま、結果へ
//  D. ホストが先に締め切っていたとき（確認の窓を出しているあいだに一本が出たときも）・時間で締め切ったとき: 締め切ったまま、結果へ
//  E. 一本になっていない答えの却下では、何も変わらない（「時間で」区切るときも）
//  F. 締め切りに間に合わなかった「締め切ったよ」は、欄がまた出るときに消える（参加者・ホストの「代わりに答えを書く」）。
//     「出す」を押した直後に通信が切れたときの「出せなかったよ」は、つながり直しても残る
//  G. 「いいね！」の返事を待っているあいだに届いた、ほかの人の答え・ホストの締め切りを、その端末の「一本になった」が消さない
//  H. 一本を大きく出しているあいだも、ホストの「却下」はかくれない（A〜G の却下のたびに見る）
const path = require('path');
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, roomWhen, text, visible, waitScreen, overflow, waitUntil, stage, listRows, ipponOn, answer } = L;

const CLOSED = '一本が出たので、答えの受付はおしまい';
// 送るほうだけを止められるようにする（通信がおそくて、返事を待っているあいだを作る）
async function slowOut(c) {
  const net = { hold: false, queue: [], links: [] };
  await c.context.routeWebSocket(/127\.0\.0\.1:9682/, (ws) => {
    const server = ws.connectToServer();
    net.links.push(ws, server);
    ws.onMessage((m) => { if (net.hold) net.queue.push([server, m]); else server.send(m); });
    server.onMessage((m) => ws.send(m));
  });
  net.release = () => { net.hold = false; for (const [to, m] of net.queue.splice(0)) to.send(m); };
  // 止めているものを捨てて、通信を1回切る（すぐつながり直せる）
  net.cut = async () => { net.queue.length = 0; net.hold = false; for (const s of net.links.splice(0)) await s.close().catch(() => {}); };
  return net;
}
const shot = (c, name) => c.page.screenshot({ path: path.join(L.OUT, name + '.png'), fullPage: true });

(async () => {
  const server = await L.startServer();
  await L.launch();
  const h = await L.newClient('host');
  const code = await L.createRoom(h, 'メンター');
  const at = L.ROOMS + '/' + code;
  const g1 = await L.newClient('g1', { viewport: { width: 375, height: 812 } });
  const g2 = await L.newClient('g2');
  const net2 = await slowOut(g2);
  await L.joinRoom(g1, 'あお', code);
  await L.joinRoom(g2, 'みどり', code);
  const watch = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
  await L.open(watch, '?watch=' + code);
  await waitScreen(watch, 'waiting');
  await h.page.click('#btnStart');

  const all = [h, g1, g2, watch];
  const topic = async () => {
    await waitScreen(h, 'pick');
    await h.page.click('#pickCands .og-cand >> nth=0');
    for (const c of all) await waitScreen(c, 'play');
  };
  const next = async () => { await h.page.click('#btnNext'); await topic(); };
  const show = (t) => waitUntil(async () => (await stage(h)) === t && (await stage(g1)) === t && (await stage(g2)) === t, 10000);
  // 一本になったら、すぐホストが却下する（審査員はほかの2人。半分は1人）
  const pressUntilIppon = async (c, t) => {
    await c.page.click('#btnPress');
    return waitUntil(async () => await ipponOn(h) && (await text(h, '#ipponTitle')) === '一本！' && (await text(h, '#ipponText')) === t);
  };
  // 一本を出しているあいだ、箱が「却下」にかぶっている割合（いちばん多かったとき）
  let covered = 0;
  const reject = async () => {
    covered = Math.max(covered, await h.page.evaluate(() => {
      if (document.getElementById('ipponPop').hidden) return 0;
      const b = document.getElementById('btnReject').getBoundingClientRect(), p = document.querySelector('.og-ippon__box').getBoundingClientRect();
      const w = Math.min(b.right, p.right) - Math.max(b.left, p.left), t = Math.min(b.bottom, p.bottom) - Math.max(b.top, p.top);
      return w > 0 && t > 0 ? (w * t) / (b.width * b.height) : 0;
    }));
    await h.page.click('#btnReject');
    return waitUntil(async () => await ipponOn(g1) && (await text(g1, '#ipponTitle')) === '却下！');
  };
  const isOpen = async () => {
    for (const c of [h, g1, g2]) if (!(await visible(c, '#answerForm')) || await visible(c, '#playClosed')) return false;
    return !(await visible(watch, '#playClosed')) && await visible(watch, '#playRule');
  };
  const game = async () => (await roomOf(code)).game;

  // ── A. その一本しかないとき ──
  await topic();
  await answer(g1, 'えーいち');
  check('A1 答えが出る', await show('えーいち'));
  await g2.page.fill('#answerInput', 'かきかけ');
  check('A2 一本', await pressUntilIppon(g2, 'えーいち'));
  check('A3 一本が出たら、受付は締め切る', await waitUntil(async () => !(await visible(g2, '#answerForm')) && (await text(g2, '#playClosed')).includes(CLOSED)));
  check('A4 却下', await reject());
  check('A5 受付が開き直る（ホスト・参加者・みんなにみせる画面）', await waitUntil(isOpen), { host: await visible(h, '#answerForm'), g1: await visible(g1, '#answerForm'), g2: await visible(g2, '#answerForm'), closed: await text(g2, '#playClosed') });
  const a = await game();
  check('A6 ルームの記録も、締め切っていない', a.closing === false && a.endBy === undefined, { closing: a.closing, endBy: a.endBy });
  check('A7 ホストは「答えを締め切る」をまた押せる', await visible(h, '#btnClose'));
  check('A8 書きかけの答えは残っている', (await g2.page.inputValue('#answerInput')) === 'かきかけ');
  await waitUntil(async () => !(await ipponOn(g1)) && (await stage(g1)) === '', 8000);
  await sleep(2500);
  check('A9 結果へ進まずに、続いている', (await L.screen(h)) === 'play' && (await L.screen(g1)) === 'play' && (await L.screen(watch)) === 'play');
  check('A10 却下した答えは、書いた人の画面にだけ「却下」', (await listRows(g1, '#mineList')).some((r) => r.t === 'えーいち' && r.w === '却下') && !(await text(g2, '#shownList')).includes('えーいち'));
  check('A11 幅375pxで横にはみ出さない', (await overflow(g1)) <= 0);
  await shot(g1, 'v3-reopen-375');
  await shot(h, 'v3-reopen-host');
  if (await visible(g2, '#btnAnswer')) await g2.page.click('#btnAnswer');
  check('A12 開き直したあとも、答えを出せる', await show('かきかけ'));
  await answer(g1, 'えーに');
  await waitUntil(async () => (await text(h, '#queueList')).includes('えーに'));
  await h.page.click('#btnReject');
  check('A12b 却下された人も、次の答えを出せる', await show('えーに'));
  await h.page.click('#btnReject');
  await waitUntil(async () => (await stage(g1)) === '', 8000);
  await answer(g2, 'かきかけ');
  await show('かきかけ');
  check('A13 もう一度、一本が出る', await pressUntilIppon(g1, 'かきかけ'));
  check('A14 また締め切って、結果へ', await waitUntil(async () => (await L.screen(g1)) === 'result', 10000));
  check('A15 結果の一本は、却下していない答えだけ', (await listRows(g1, '#resultIppon')).map((r) => r.t).join() === 'かきかけ' && !(await text(g1, '#resultOthers')).includes('えーいち'), await listRows(g1, '#resultIppon'));

  // ── B. 順番待ちの答えがあるとき ──
  await next();
  await answer(g1, 'びーいち');
  await show('びーいち');
  await answer(g2, 'びーに');
  await waitUntil(async () => (await text(h, '#queueList')).includes('びーに'));
  await pressUntilIppon(g2, 'びーいち');
  await reject();
  check('B1 受付が開き直る', await waitUntil(isOpen));
  check('B2 順番待ちの答えも出る', await show('びーに'));
  await rest('PATCH', at + '/game/cur', { endsAt: Date.now() - 1000 });
  await waitUntil(async () => (await stage(g1)) === '');
  await sleep(1500);
  check('B3 一本がないので、続いている', (await L.screen(g1)) === 'play' && await isOpen());
  await h.page.click('#btnClose');
  check('B4 「答えを締め切る」で結果へ', await waitUntil(async () => (await L.screen(g1)) === 'result', 8000));
  check('B5 一本のないお題', (await listRows(g1, '#resultIppon')).every((r) => !r.ippon) && (await text(g1, '#resultOthers')).includes('びーに'));

  // ── C. 先に出た一本が残っているとき ──
  await next();
  await answer(g1, 'しーいち');
  await show('しーいち');
  await answer(g2, 'しーに');
  await waitUntil(async () => (await text(h, '#queueList')).includes('しーに'));
  await pressUntilIppon(g2, 'しーいち');
  check('C1 一本のあと、順番待ちの答えが出る', await show('しーに'));
  check('C2 2つめも一本', await pressUntilIppon(g1, 'しーに'));
  await reject();
  await sleep(400);
  check('C3 先の一本があるので、締め切ったまま', !(await visible(g1, '#answerForm')) && (await text(g1, '#playClosed')).includes(CLOSED) && (await game()).closing === true);
  check('C4 結果へ（先の一本だけ）', await waitUntil(async () => (await L.screen(g1)) === 'result', 10000) && (await listRows(g1, '#resultIppon')).map((r) => r.t).join() === 'しーいち', await listRows(g1, '#resultIppon'));

  // ── D. ホストが先に締め切っていたとき・時間で締め切ったとき ──
  await next();
  await answer(g1, 'でぃーいち');
  await show('でぃーいち');
  await h.page.click('#btnClose');
  await waitUntil(async () => (await text(g1, '#playClosed')).includes('締め切ったよ'));
  await pressUntilIppon(g2, 'でぃーいち');
  await reject();
  await sleep(400);
  check('D1 ホストが締め切ったあとは、締め切ったまま', !(await visible(g1, '#answerForm')) && (await game()).endBy === 'host');
  check('D2 結果へ（一本なし）', await waitUntil(async () => (await L.screen(g1)) === 'result', 10000) && (await listRows(g1, '#resultIppon')).every((r) => !r.ippon));
  // 確認の窓を出しているあいだに一本が出る → 「OK」→ 却下（窓が出ているあいだ、ホストの画面は止まっている）
  await next();
  await answer(g1, 'でぃーさん');
  await show('でぃーさん');
  let ask = null;
  h.page.removeAllListeners('dialog');
  h.page.once('dialog', (d) => { ask = d; });
  const closing = h.page.click('#btnClose');
  await waitUntil(async () => !!ask);
  await g2.page.click('#btnPress');
  await waitUntil(async () => await ipponOn(g1) && (await text(g1, '#ipponTitle')) === '一本！');
  await ask.accept();
  await closing;
  h.page.on('dialog', (d) => { h.dialogs.push(d.message()); d.accept(); });
  check('D3 窓を出しているあいだに一本が出ても、「OK」でホストの締め切りになる', await waitUntil(async () => (await game()).endBy === 'host'), (await game()).endBy);
  await waitUntil(async () => ipponOn(h));
  await reject();
  await sleep(400);
  check('D4 その一本を却下しても、締め切ったまま', !(await visible(g1, '#answerForm')) && (await game()).closing === true);
  check('D5 結果へ（一本なし）', await waitUntil(async () => (await L.screen(g1)) === 'result', 10000) && (await listRows(g1, '#resultIppon')).every((r) => !r.ippon));
  await rest('PATCH', at + '/rule', { cut: 'time', minutes: 3 });
  await next();
  await answer(g1, 'でぃーに');
  await show('でぃーに');
  await rest('PATCH', at + '/game', { roundEndsAt: Date.now() - 500 });
  await waitUntil(async () => (await text(g1, '#playClosed')).includes('時間になったよ'));
  await pressUntilIppon(g2, 'でぃーに');
  await reject();
  await sleep(400);
  check('D6 時間で締め切ったあとは、締め切ったまま', !(await visible(g1, '#answerForm')) && (await game()).endBy === 'time');
  check('D7 結果へ', await waitUntil(async () => (await L.screen(g1)) === 'result', 10000));

  // ── E. ふつうの却下 ──
  await next();
  await answer(g1, 'いーいち');
  await show('いーいち');
  await pressUntilIppon(g2, 'いーいち');
  await reject();
  await waitUntil(async () => (await stage(g1)) === '', 8000);
  check('E1 「時間で」は、一本を却下しても続く', (await L.screen(g1)) === 'play' && await visible(g1, '#answerForm') && await visible(g1, '#playLeft') && (await game()).closing === false);
  await rest('PATCH', at + '/rule', { cut: 'ippon' });
  await h.page.click('#btnClose');
  await waitUntil(async () => (await L.screen(g1)) === 'result', 8000);
  await next();
  await answer(g1, 'いーに');
  await show('いーに');
  await reject();
  await waitUntil(async () => (await stage(g1)) === '', 8000);
  check('E2 一本になる前の却下は、これまでどおり続く', (await L.screen(g1)) === 'play' && await isOpen() && !!(await roomWhen(code, (r) => r.game.closing === false)));

  // ── F. 間に合わなかった「締め切ったよ」は、欄がまた出るときに消える ──
  await h.page.click('#btnClose');
  await waitUntil(async () => (await L.screen(h)) === 'result', 8000);
  if (!(await h.page.$eval('#proxyAdmin', (e) => e.open))) await h.page.click('#proxyAdmin > summary');
  await h.page.fill('#proxyName', 'そら');
  await h.page.click('#btnAddProxy');
  await waitUntil(async () => (await h.page.$$('#proxyAdminList li')).length === 1);
  await next();
  await answer(g1, 'えふいち');
  await show('えふいち');
  await g2.page.click('#btnPress'); // 審査員は3人（ホスト・みどり・そら）。2人で一本
  await h.page.click('#btnPress');
  await waitUntil(async () => await ipponOn(g2) && await ipponOn(h) && !(await visible(g2, '#answerForm')) && !(await visible(h, '#proxyAnswer')));
  // 一本が自分の画面に届く前に「出す」を押したのと同じ形（送ったときには、もう締め切られている）
  await g2.page.evaluate(() => { document.getElementById('answerInput').value = 'まにあわない'; document.getElementById('btnAnswer').click(); });
  await h.page.evaluate(() => { document.getElementById('proxyInput').value = 'かわりのまにあわない'; document.getElementById('btnProxyAnswer').click(); });
  check('F1 間に合わなかった答えは出ない', await waitUntil(async () => (await text(g2, '#answerMsg')) === '締め切ったよ' && (await text(h, '#proxyMsg')) === '締め切ったよ', 3000) && ((await game()).queue || []).length === 0, [await text(g2, '#answerMsg'), await text(h, '#proxyMsg')]);
  await reject();
  await waitUntil(isOpen);
  check('F2 欄がまた出たとき、「締め切ったよ」は残らない（参加者）', (await text(g2, '#answerMsg')) === '' && (await g2.page.$('#answerMsg.is-error')) === null, await text(g2, '#answerMsg'));
  check('F3 欄がまた出たとき、「締め切ったよ」は残らない（ホストの代わりに書く欄）', await visible(h, '#proxyAnswer') && (await text(h, '#proxyMsg')) === '' && (await h.page.$('#proxyMsg.is-error')) === null, await text(h, '#proxyMsg'));
  check('F4 書いた答えは残っていて、そのまま出せる', (await g2.page.inputValue('#answerInput')) === 'まにあわない' && (await h.page.inputValue('#proxyInput')) === 'かわりのまにあわない');
  await g2.page.click('#btnAnswer');
  check('F5 もう一度押すと出る', await show('まにあわない'));
  // 送ったものが届かないまま通信が切れる。欄は、在室が消えたあいだ隠れて、戻るとまた出る
  await h.page.click('#btnReject');
  await waitUntil(async () => (await stage(g2)) === '' && !(await g2.page.$eval('#btnAnswer', (b) => b.disabled)), 8000);
  await g2.page.fill('#answerInput', 'とちゅうできれた');
  net2.hold = true;
  await g2.page.click('#btnAnswer');
  await sleep(500);
  await net2.cut();
  await waitUntil(async () => !(await roomOf(code)).players?.['みどり'], 5000);
  await waitUntil(async () => !!(await roomOf(code)).players?.['みどり'] && await visible(g2, '#answerForm'), 20000);
  await sleep(500);
  check('F6 通信が切れて届かなかった答えは、つながり直したあとも「出せなかったよ」とわかる', (await text(g2, '#answerMsg')) === '出せなかったよ。もう一度押してね' && (await g2.page.inputValue('#answerInput')) === 'とちゅうできれた' && ((await game()).queue || []).length === 0 && !(await game()).cur, [await text(g2, '#answerMsg'), await g2.page.inputValue('#answerInput'), (await game()).queue, (await game()).cur]);
  await g2.page.click('#btnAnswer');
  check('F7 もう一度押すと出る', await show('とちゅうできれた'));

  // ── G. 「いいね！」の返事を待っているあいだに届いたもの ──
  // みどりの「いいね！」で一本になる。みどりの端末から送るものが止まっているあいだに、ほかの人が during をする
  const lateIppon = async (t, during) => {
    await h.page.click('#btnClose');
    await waitUntil(async () => (await L.screen(h)) === 'result', 15000);
    await next();
    await answer(g1, t + 'いち');
    await show(t + 'いち');
    await rest('PATCH', at + '/game/cur', { endsAt: Date.now() + 60000 });
    await answer(h, t + 'に');
    await waitUntil(async () => (await text(h, '#queueList')).includes(t + 'に'));
    await h.page.click('#btnPress');
    await waitUntil(async () => (await game()).cur?.presses?.['メンター'] === true);
    await sleep(300);
    net2.hold = true;
    await g2.page.click('#btnPress');
    await sleep(500); // みどりの端末が「一本になった」に気づいて、書きこみを列にならべるまで
    await during();
    await sleep(300);
    net2.release();
    return waitUntil(async () => (await game()).cur?.state === 'ippon');
  };
  check('G1 おそい「いいね！」でも一本になる', await lateIppon('じーあ', async () => {
    await h.page.fill('#proxyInput', 'じーあさん');
    await h.page.click('#btnProxyAnswer');
    await waitUntil(async () => JSON.stringify((await game()).queue || '').includes('じーあさん'));
  }));
  check('G2 そのあいだに届いた答えは、消えずに順番を待っている', JSON.stringify((await game()).queue || '').includes('じーあさん'), (await game()).queue);
  check('G3 一本で締め切る', (await game()).endBy === 'ippon');
  await reject();
  check('G4 却下すると、受付が開き直る', await waitUntil(isOpen));
  check('G5 おそい「いいね！」でも一本になる', await lateIppon('じーい', async () => {
    await h.page.click('#btnClose');
    await waitUntil(async () => (await game()).endBy === 'host');
  }));
  check('G6 そのあいだに締め切ったのは、ホストの締め切りのまま', (await game()).endBy === 'host', (await game()).endBy);
  await reject();
  await sleep(400);
  check('G7 その一本を却下しても、締め切ったまま', !(await visible(g1, '#answerForm')) && (await game()).closing === true);
  check('H 一本を大きく出しているあいだも、ホストの「却下」はかくれない', covered === 0, covered);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
