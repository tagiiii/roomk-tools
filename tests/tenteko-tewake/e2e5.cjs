// てんてこてわけ E2E その5（2026-12-26）: ホストの通信が切れているあいだの、参加者の画面
//  A. 遊んでいるあいだは、画面をかくさない。知らせだけを出して、ゲージも止められる・札も仕上がる。
//     自分の通信も切れた人（作業台が出ない）には、「進められる」と書かない
//  B. 切れているあいだに読み直しても・ホストが戻っても、そのまま続けられる。
//     参加者の書きこみが続いていて、ホストの回線が遅くても、すぐ戻れる（2分の期限の直前でも、ルームは消えない）
//  C. 時間が 0:00 になったら、知らせの文が変わり、下へ送っていた人にも見える所まで送る。ホストが戻ると、待つ画面をはさまずに、おしまいの画面へ
//  D. 待合室・おしまいの画面では、これまでどおり待つ画面を出す
//  E. 切れて2分たつと、遊んでいる途中でもルームは消える。待たずに「退出する」こともできる
//  F. 期限ぎりぎりで戻り、「いる」の印がサーバーに届く前に期限が来ても、ホストの画面だけがルームから抜けない
//  G. ホストの端末が眠っているあいだに 0:00 になっても、起きたら、待つ画面をはさまずに、おしまいの画面へ
const L = require('./lib.cjs');
const { check, sleep, text, visible, waitVisible, waitHidden, overflow, rest, roomOf, shot } = L;

const mapOf = (v) => Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x != null));

// 通信を切る・つなぐ・おくらせる（切ると、サーバーもすぐ切断に気づく。切れているあいだは、つなぎ直しも通さない。lag は片道のミリ秒。
// hush は、端末が眠った形: サーバーは切断と見るが、端末は気づかない。wake で、切れていたことに気づいて、つなぎ直す）
async function wire(c) {
  const net = { down: false, hushed: false, links: [], lag: 0 };
  // つなぎ直しのはじめは、WebSocket でない送り方が使われる。こちらも同じだけおくらせる
  await c.context.route(/127\.0\.0\.1:9522\//, async (route) => {
    if (net.down) return route.abort().catch(() => {});
    if (!net.lag) return route.continue().catch(() => {});
    await sleep(net.lag);
    const response = net.down ? null : await route.fetch({ timeout: 0 }).catch(() => null);
    await sleep(net.lag);
    return (response && !net.down ? route.fulfill({ response }) : route.abort()).catch(() => {});
  });
  await c.context.routeWebSocket(/127\.0\.0\.1:9522/, (ws) => {
    if (net.down) { ws.close(); return; }
    const server = ws.connectToServer();
    net.links.push([ws, server]);
    server.onClose(() => { if (!net.hushed) ws.close().catch(() => {}); });
    const pass = (to) => { // 順番は変えない
      let last = Promise.resolve();
      return (message) => {
        if (net.hushed) return;
        const due = Date.now() + net.lag;
        last = last.then(() => sleep(Math.max(0, due - Date.now()))).then(() => { try { to.send(message); } catch { /* 切ったあと */ } });
      };
    };
    ws.onMessage(pass(server));
    server.onMessage(pass(ws));
  });
  net.cut = async () => { net.down = true; for (const pair of net.links.splice(0)) for (const s of pair) await s.close().catch(() => {}); };
  net.back = () => { net.down = false; };
  net.hush = async () => { net.hushed = true; for (const [, server] of net.links) await server.close().catch(() => {}); };
  net.wake = async () => { net.hushed = false; for (const pair of net.links.splice(0)) for (const s of pair) await s.close().catch(() => {}); };
  return net;
}
// 2つの作業台を、ほんとうのマウスで進める（上に何かかぶっていると、押せずに止まる）。ゲージが動いたら、色の変わった所で止める
async function work(c, until, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await until()) return true;
    const kind = await c.page.evaluate(() => {
      for (const id of ['slot0', 'slot1']) {
        const b = document.querySelector(`#${id} .tw-act:not(:disabled)`);
        if (!b || (b.dataset.kind === 'stop' && !document.querySelector(`#${id} .tw-gauge__fill.is-zone`))) continue;
        document.querySelectorAll('[data-push]').forEach((x) => x.removeAttribute('data-push'));
        b.dataset.push = '1';
        return b.dataset.kind;
      }
      return '';
    });
    if (kind) {
      let ok = await c.page.click('[data-push="1"]', { timeout: 800 }).then(() => true, () => false);
      // 止めるボタンは、押したあとにボタンが消える（次の手順へ進む）ところまで見る
      if (ok && kind === 'stop') ok = await c.page.waitForFunction(() => !document.querySelector('[data-push="1"]'), null, { timeout: 500 }).then(() => true, () => false);
      c.pushed = c.pushed || {};
      if (ok) c.pushed[kind] = (c.pushed[kind] || 0) + 1;
    }
    await sleep(kind === 'ask' ? 150 : 40);
  }
  return false;
}
// 待つ画面が出た回数を数える（window.__off。ページを読み直したら、もう一度よぶ）
const watchOff = (c) => c.page.evaluate(() => {
  const overlay = document.querySelector('#hostOffOverlay');
  window.__off = 0;
  new MutationObserver(() => { if (!overlay.hidden) window.__off += 1; }).observe(overlay, { attributes: true });
});
// いちばん上にある物が、作業台のボタンか（待つ画面がかぶっていないか）
const onTop = (c) => c.page.evaluate(() => {
  const b = document.querySelector('#slot0 .tw-act, #slot1 .tw-act');
  if (!b) return null;
  b.scrollIntoView({ block: 'center' });
  const r = b.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + 12, r.top + r.height / 2);
  return !!top && (top === b || b.contains(top));
});

(async () => {
  const server = await L.startServer();
  await L.loadRules();
  await L.launch();
  const host = await L.newClient('host');
  const ao = await L.newClient('ao', { viewport: { width: 375, height: 812 } });
  const mi = await L.newClient('midori', { viewport: { width: 1280, height: 720 } });
  const net = await wire(host);
  const aoNet = await wire(ao);
  const code = await L.createRoom(host, 'ホスト');
  const at = `${L.ROOMS}/${code}`;
  await L.joinRoom(ao, 'あお', code);
  await L.joinRoom(mi, 'みどり', code);
  const guests = [ao, mi];
  const doneBy = async (name) => { const { play } = await roomOf(code); const done = mapOf(play.done); return Object.entries(mapOf(play.claim)).filter(([t, n]) => n === name && done[t] != null).length; };
  const start = async () => {
    await host.page.waitForFunction(() => !document.querySelector('#btnStart').disabled);
    await host.page.click('#btnStart');
    for (const c of guests) await c.page.waitForFunction(() => document.querySelector('#slot0 .tw-step') && document.querySelector('#playReady').hidden, null, { timeout: 15000 });
  };
  const hostOff = async () => { await net.cut(); for (const c of guests) await c.page.waitForFunction(() => !document.querySelector('#hostOffOverlay').hidden || document.querySelector('#playHostOff')?.hidden === false, null, { timeout: 15000 }).catch(() => {}); };

  // ── D（1）. 待合室 ──
  await hostOff();
  check('D1 待合室では、待つ画面を出す', await visible(ao, '#hostOffOverlay') && !(await visible(ao, '#playHostOff')));
  net.back();
  await waitHidden(ao, '#hostOffOverlay', 40000);
  await waitHidden(mi, '#hostOffOverlay', 40000);

  // ── A. 遊んでいるあいだ ──
  await host.page.waitForFunction(() => !document.querySelector('#btnStart').disabled);
  await host.page.click('#btnStart');
  await waitVisible(ao, '#playReady', 5000);
  await hostOff();
  check('A0 「3・2・1」のあいだも、待つ画面を出さない', await visible(ao, '#playReady') && /^[123]$/.test(await text(ao, '#readyText')) && !(await visible(ao, '#hostOffOverlay')) && await visible(ao, '#playHostOff'), await text(ao, '#readyText'));
  for (const c of guests) await c.page.waitForFunction(() => document.querySelector('#slot0 .tw-step') && document.querySelector('#playReady').hidden, null, { timeout: 15000 });
  for (const c of guests) {
    check(`A1 ${c.label}: 待つ画面を出さず、知らせを出す`, !(await visible(c, '#hostOffOverlay')) && (await visible(c, '#playHostOff')) && /ホストの通信が切れています。札はこのまま進められるよ/.test(await text(c, '#playHostOff')), await text(c, '#playHostOff'));
    check(`A2 ${c.label}: 作業台のボタンの上に、何もかぶっていない`, (await onTop(c)) === true);
    check(`A3 ${c.label}: 横にはみ出さない`, (await overflow(c)) <= 0);
  }
  await shot(ao, 'hostoff-375');
  await shot(mi, 'hostoff-1280');
  await ao.page.setViewportSize({ width: 320, height: 640 });
  check('A4 幅320pxでも横にはみ出さない', (await overflow(ao)) <= 0);
  await shot(ao, 'hostoff-320');
  await ao.page.setViewportSize({ width: 375, height: 812 });
  check('A5 ホストには出ない', !(await visible(host, '#playHostOff')));
  // みどりが、ゲージを動かして止めるところまで進める
  check('A6 ゲージを止められる', await work(mi, async () => (mi.pushed?.stop || 0) >= 1), mi.pushed);
  check('A7 札を仕上げると、届く', await work(ao, async () => (await doneBy('あお')) >= 1), ao.pushed);
  await aoNet.cut();
  await ao.page.waitForFunction(() => document.querySelector('#station').hidden, null, { timeout: 15000 });
  await sleep(300);
  check('A8 自分の通信も切れた人には、もどるまで待つように書く', await visible(ao, '#playHostOff') && /ホストの通信が切れています。この画面の通信も切れているので、もどるまで待ってね/.test(await text(ao, '#playHostOff')), await text(ao, '#playHostOff'));
  check('A8 ほかの人は、そのまま進められる', /札はこのまま進められるよ/.test(await text(mi, '#playHostOff')) && (await onTop(mi)) === true);
  await ao.page.setViewportSize({ width: 320, height: 640 });
  check('A8 幅320pxでも横にはみ出さない', (await overflow(ao)) <= 0);
  await shot(ao, 'hostoff-both-320');
  await ao.page.setViewportSize({ width: 375, height: 812 });
  aoNet.back();
  await ao.page.waitForFunction(() => !document.querySelector('#station').hidden, null, { timeout: 40000 });
  await sleep(300);
  check('A8 自分の通信がもどると、また進められる', /ホストの通信が切れています。札はこのまま進められるよ/.test(await text(ao, '#playHostOff')) && (await onTop(ao)) === true, await text(ao, '#playHostOff'));

  // ── B. 読み直し・ホストの戻り ──
  await ao.page.reload();
  await L.gate(ao);
  await ao.page.waitForFunction(() => document.querySelector('#slot0 .tw-step'), null, { timeout: 15000 });
  check('B1 読み直しても、知らせだけ', !(await visible(ao, '#hostOffOverlay')) && await visible(ao, '#playHostOff') && (await onTop(ao)) === true);
  net.back();
  for (const c of guests) await waitHidden(c, '#playHostOff', 40000).catch(() => {});
  check('B2 ホストが戻ると、知らせは消える', !(await visible(ao, '#playHostOff')) && !(await visible(mi, '#playHostOff')) && !(await visible(ao, '#hostOffOverlay')));
  check('B3 遊ぶ画面のまま', await visible(ao, '#screen-play') && await visible(host, '#screen-play'));
  // 大人数が札を進めているのと同じ速さで、ルームに書きこみつづける（1秒に20回くらい。アプリの使わない場所）
  await hostOff();
  let writing = true;
  let writes = 0;
  const others = Promise.all([0, 1].map(async (k) => { while (writing) { writes += 1; await rest('PUT', `${at}/others/${k}`, writes); await sleep(80); } }));
  net.lag = 200;
  await rest('PATCH', at, { hostDisconnectedAt: Date.now() - 110000 }); // 期限まで10秒
  const expire = Date.now() + 10000;
  net.back();
  await host.page.evaluate(() => { const d = firebase.database(); d.goOffline(); d.goOnline(); }); // つなぎ直しを待たせない
  const t0 = Date.now();
  while (Date.now() < expire && (await roomOf(code))?.hostConnected !== true) await sleep(50);
  const took = Date.now() - t0;
  check('B4 書きこみが続いていて、回線が遅くても、ホストはすぐ戻れる', took < 9000, { took, writes });
  await sleep(Math.max(0, expire - Date.now()) + 1500);
  writing = false;
  await others;
  net.lag = 0;
  const kept = await roomOf(code);
  check('B5 戻ったルームは、期限をすぎても消えない', kept?.hostConnected === true && kept.hostDisconnectedAt === undefined && await visible(ao, '#screen-play') && !(await visible(ao, '#playHostOff')), { host: kept?.hostConnected, at: kept?.hostDisconnectedAt });
  check('B6 ホストに「再接続に失敗しました」は出ない', !/再接続/.test(await text(host, '#roomk-toast') || ''), await text(host, '#roomk-toast'));

  // ── C. 時間が 0:00 ──
  // 0:00 になる前に切れて、ホストの端末でも切れたまま 0:00 になる
  const endAt = Date.now() + 6000;
  await rest('PUT', `${at}/play/endAt`, endAt);
  await sleep(300);
  await hostOff();
  await ao.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); // 下の作業台まで送って遊んでいる人
  await sleep(Math.max(0, endAt - Date.now() - 1500));
  check('C0 0:00 の前は、下へ送ったまま動かない', await ao.page.evaluate(() => window.scrollY > 0 && document.querySelector('#playHostOff').getBoundingClientRect().bottom < 0), await ao.page.evaluate(() => [window.scrollY, document.querySelector('#playHostOff').getBoundingClientRect().bottom]));
  for (const c of guests) await c.page.waitForFunction(() => document.querySelector('#hudTime').textContent === '0:00' && !document.querySelector('#playReady').hidden, null, { timeout: 8000 });
  await sleep(500);
  const inView = (c, sel) => c.page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= -1 && r.bottom <= window.innerHeight + 1; }, sel);
  for (const c of guests) check(`C0 ${c.label}: 0:00 のあと、知らせと「おしまい！」が画面の中にある`, await inView(c, '#playHostOff') && await inView(c, '#readyText'));
  check('C0 切れているホストの画面は、「おしまい！」のまま待つ', await visible(host, '#screen-play') && (await text(host, '#readyText')) === 'おしまい！');
  for (const c of guests) {
    check(`C1 ${c.label}: 0:00 の知らせ`, (await text(c, '#playHostOff')) === 'ホストの通信が切れています。もどったら、おしまいの画面に進むよ' && await visible(c, '#playHostOff') && !(await visible(c, '#hostOffOverlay')), await text(c, '#playHostOff'));
    check(`C2 ${c.label}: 「おしまい！」と、遊ぶ画面のまま`, (await text(c, '#readyText')) === 'おしまい！' && await visible(c, '#screen-play'));
    check(`C3 ${c.label}: 横にはみ出さない`, (await overflow(c)) <= 0);
  }
  await shot(ao, 'hostoff-over-375');
  await shot(mi, 'hostoff-over-1280');
  for (const c of guests) await watchOff(c);
  net.lag = 150;
  net.back();
  for (const c of guests) await waitVisible(c, '#screen-result', 40000);
  check('C4 ホストが戻ると、おしまいの画面へ', (await roomOf(code)).status === 'result' && !(await visible(ao, '#hostOffOverlay')));

  await sleep(1000);
  net.lag = 0;
  for (const c of guests) check(`C5 ${c.label}: おしまいの画面へ進むあいだに、待つ画面をはさまない`, (await c.page.evaluate(() => window.__off)) === 0);

  // ── D（2）. おしまいの画面 ──
  await hostOff();
  check('D2 おしまいの画面では、待つ画面を出す', await visible(ao, '#hostOffOverlay') && !(await visible(ao, '#playHostOff')));
  net.back();
  await waitHidden(ao, '#hostOffOverlay', 40000);
  await host.page.waitForFunction(() => !document.querySelector('#btnAgain').hidden);
  await host.page.click('#btnAgain');
  await waitVisible(ao, '#screen-lobby');

  // ── E. 待たずに出る・2分たったとき ──
  await start();
  check('E1 つぎの回に、前の知らせは残らない', !(await visible(ao, '#playHostOff')) && !(await visible(mi, '#playHostOff')));
  await hostOff();
  await mi.page.click('#btnLeave');
  await waitVisible(mi, '#screen-top', 10000);
  check('E2 待たずに「退出する」ができる', !(await roomOf(code)).players['みどり'] && !(await visible(mi, '#playHostOff')));
  await rest('PATCH', at, { hostDisconnectedAt: Date.now() - 119000 });
  await waitVisible(ao, '#screen-top', 15000).catch(() => {});
  check('E3 2分たつと、ルームは消えてトップへ', await visible(ao, '#screen-top') && (await roomOf(code)) === null && !(await visible(ao, '#hostOffOverlay')) && !(await visible(ao, '#playHostOff')));

  // ── F. 期限ぎりぎりで戻ったとき ──
  // 参加者の端末は切っておく（先に期限切れで片づけないように）。ホストが「いる」の印を送ったすぐあとに、期限が来たことにする。
  // 印の返事は0.8秒かかるので、期限の切れたルームの知らせ（0.4秒）が、返事より先にホストへ届く
  net.back();
  await host.page.evaluate(() => sessionStorage.clear()); // もうないルームへ戻ろうとして、作る欄が閉じるのと重ならないように
  const code2 = await L.createRoom(host, 'ホスト');
  const at2 = `${L.ROOMS}/${code2}`;
  await L.joinRoom(ao, 'あお', code2);
  await host.page.waitForFunction(() => !document.querySelector('#btnStart').disabled);
  await host.page.click('#btnStart');
  await host.page.waitForFunction(() => document.querySelector('#slot0 .tw-step') && document.querySelector('#playReady').hidden, null, { timeout: 15000 });
  await net.cut();
  await waitVisible(ao, '#playHostOff', 15000);
  await ao.page.evaluate(() => firebase.database().goOffline());
  let marked = null;
  await host.page.exposeFunction('__marked', async () => { marked = marked || rest('PATCH', at2, { hostDisconnectedAt: Date.now() - 121000 }); await marked; });
  await host.page.evaluate(() => {
    const proto = Object.getPrototypeOf(firebase.database().ref());
    const { transaction } = proto;
    proto.transaction = function (...args) { if (/\/hostConnected$/.test(this.toString())) window.__marked(); return transaction.apply(this, args); };
  });
  net.lag = 400;
  net.back();
  const until2 = Date.now() + 20000;
  while (Date.now() < until2 && !(marked && (await roomOf(code2))?.hostConnected === true)) await sleep(50);
  await sleep(1500);
  const back = await roomOf(code2);
  check('F1 期限ぎりぎりで戻っても、ホストの画面はルームに残る', !!marked && await visible(host, '#screen-play') && back?.hostConnected === true && back.hostDisconnectedAt === undefined, { marked: !!marked, top: await visible(host, '#screen-top'), host: back?.hostConnected, at: back?.hostDisconnectedAt });
  net.lag = 0;

  // ── G. ホストの端末が眠っているあいだに 0:00 になったとき ──
  await ao.page.evaluate(() => firebase.database().goOnline());
  await ao.page.waitForFunction(() => !document.querySelector('#station').hidden && document.querySelector('#playHostOff').hidden, null, { timeout: 40000 });
  await rest('PUT', `${at2}/play/endAt`, Date.now() + 4000);
  await sleep(300);
  await net.hush();
  await waitVisible(ao, '#playHostOff', 15000);
  for (const c of [host, ao]) await c.page.waitForFunction(() => document.querySelector('#hudTime').textContent === '0:00' && !document.querySelector('#playReady').hidden, null, { timeout: 10000 });
  await sleep(500);
  check('G0 眠っているホストの端末は、切れたことに気づいていない', !/通信がもどったら/.test(await text(host, '#readySub')) && (await roomOf(code2)).status === 'play', await text(host, '#readySub'));
  await watchOff(ao);
  net.lag = 150;
  await net.wake();
  await waitVisible(ao, '#screen-result', 40000);
  await sleep(1500);
  net.lag = 0;
  const woke = await roomOf(code2);
  check('G1 起きると、待つ画面をはさまずに、おしまいの画面へ', (await ao.page.evaluate(() => window.__off)) === 0 && !(await visible(ao, '#hostOffOverlay')) && await visible(host, '#screen-result'), await ao.page.evaluate(() => window.__off));
  check('G2 ホストは、ルームにいることになっている', woke.status === 'result' && woke.hostConnected === true && woke.hostDisconnectedAt === undefined, { host: woke.hostConnected, at: woke.hostDisconnectedAt });

  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  for (const c of [host, ao]) c.errors = c.errors.filter((x) => !/ERR_FAILED|WebSocket/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
