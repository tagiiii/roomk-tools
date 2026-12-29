// 4コマまわし E2E その2: 「書きなおす」で直しているあいだは進まない（2026-12-28 オーナー判断）
//  A. 直しているあいだに、ほかの人がそろっても進まない。送り直すと、直した文で進む
//  B. ホストが「待たずに進む」を押すと、前に送った文で進み、本人に知らせる
//  C. 直している途中で読み直しても、書く画面から続ける。直している人が退出したら、前の文で進む
//  D. ホストが直しているときも同じ／最後のコマ（読む画面へ進むとき）
//  E. 直すボタンと、ほかの人の「送る」が重なる
//  F. 直した人がさいごに送ったときは、直した文で進む。「前に送った文で進んだよ」は出ない（ホストも、参加者も）
//  G. 直した文を送って、返事が来る前に通信が切れる: つながり直したとき、「前に送った文で進んだよ」は出ない
//  H. 直した文を送るのと、ホストの「待たずに進む」が重なる: 前の文で進み、知らせは1回だけ、いつもの色で出る
//  I. ひとりでに進む瞬間に、ホストの通信が切れる: つながると進む。ホストに「進められませんでした」とは出さない（押していないため）
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const toastOf = (c) => c.page.evaluate(() => { const t = document.getElementById('roomk-toast'); return t && getComputedStyle(t).opacity !== '0' ? t.textContent : ''; });
const waitStep = (c, n) => L.waitText(c, '#wRound', `${n + 1}コマ目`);
async function roomWhen(code, fn, timeout = 8000) {
  const until = Date.now() + timeout;
  let room = null;
  while (Date.now() < until) { room = await roomOf(code); if (room && fn(room)) return room; await sleep(100); }
  return room;
}
async function send(c, words) {
  await L.waitVisible(c, '#wFormBox');
  await c.page.fill('#wText', words);
  await c.page.click('#wSend');
}
// 参加者の通信を止めたり切ったりする（hold = 送ったものを止める・deaf = 届いたものを捨てる）
async function wire(c) {
  const net = { hold: false, deaf: false, held: [], links: [] };
  await c.context.routeWebSocket(new RegExp('127\\.0\\.0\\.1:' + new URL(L.DB).port), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (net.hold) net.held.push([server, m]); else server.send(m); });
    server.onMessage((m) => { if (!net.deaf) ws.send(m); });
    net.links.push(ws, server);
  });
  net.pass = () => { net.hold = false; for (const [server, m] of net.held.splice(0)) server.send(m); };
  net.cut = async () => { for (const x of net.links.splice(0)) await x.close().catch(() => {}); net.deaf = false; };
  return net;
}
const sentOf = async (code, name) => (await roomOf(code)).sub?.[name] || null;
const texts = (room) => arr(room.stories).flatMap((s) => arr(s).map((k) => k.t));

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const yu = await L.newClient('yu', { viewport: { width: 320, height: 568 } });
  const mio = await L.newClient('mio', { viewport: { width: 375, height: 812 } });
  const net = await wire(yu);
  const hostNet = await wire(host);
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(yu, 'ゆう', code);
  await L.joinRoom(mio, 'みお', code);
  await L.waitText(host, '#lobbyPlayers', 'みお');
  await host.page.click('#btnStart');
  for (const c of [host, yu, mio]) await waitStep(c, 0);

  // ── A. 直しているあいだは進まない ──
  await send(yu, 'ゆうの1回め');
  await L.waitVisible(yu, '#wRedo');
  await sleep(600);
  await yu.page.click('#wRedo');
  await L.waitVisible(yu, '#wFormBox');
  check('A1 前に送った文が、欄に残っている', (await yu.page.inputValue('#wText')) === 'ゆうの1回め');
  let room = await roomWhen(code, (r) => r.sub?.['ゆう']?.edit === true);
  check('A2 送った文は消さずに、直している印を付ける', room.sub['ゆう'].t === 'ゆうの1回め' && room.sub['ゆう'].edit === true, room.sub);
  await L.waitText(host, '#wProgress', '送った人 0 / 3人');
  check('A3 ホストの「送った人」に数えない', true);
  await yu.page.fill('#wText', 'ゆうが直した文');
  await send(mio, 'みおの文');
  await send(host, 'ホストの文');
  await L.waitText(mio, '#wSentRest', 'あと1人');
  await sleep(1500);
  room = await roomOf(code);
  check('A4 ほかの人がそろっても、進まない', room.step === 0 && room.status === 'write', [room.step, room.status]);
  check('A5 直している文は、そのまま残っている', (await yu.page.inputValue('#wText')) === 'ゆうが直した文' && await L.visible(yu, '#wFormBox'));
  await L.shot(yu, 'redo-320', false);
  await yu.page.click('#wSend');
  room = await roomWhen(code, (r) => r.step === 1);
  check('A6 送り直すと、直した文で進む', room.step === 1 && texts(room).includes('ゆうが直した文') && !texts(room).includes('ゆうの1回め'), texts(room));
  check('A7 直して送ったときは、知らせを出さない', !(await toastOf(yu)).includes('前に送った文'), await toastOf(yu));
  for (const c of [host, yu, mio]) await waitStep(c, 1);

  // ── B. 「待たずに進む」 ──
  await send(yu, 'ゆうの2コマ目');
  await L.waitVisible(yu, '#wRedo');
  await sleep(600);
  await yu.page.click('#wRedo');
  await yu.page.fill('#wText', '送っていない文');
  await send(mio, 'みおの2コマ目');
  await send(host, 'ホストの2コマ目');
  await L.waitText(host, '#wProgress', '送った人 2 / 3人');
  await sleep(600);
  await host.page.click('#btnAdvance');
  await L.waitToast(yu, '前に送った文で進んだよ');
  room = await roomWhen(code, (r) => r.step === 2);
  check('B1 前に送った文が入る（おまかせにならない）', texts(room).includes('ゆうの2コマ目') && !texts(room).includes('送っていない文'), texts(room));
  check('B2 本人にだけ知らせる', !(await toastOf(mio)).includes('前に送った文') && !(await toastOf(host)).includes('前に送った文'));
  await waitStep(yu, 2);
  check('B3 つぎのコマの欄は、からっぽから始まる', (await yu.page.inputValue('#wText')) === '' && await L.visible(yu, '#wFormBox'));

  // ── C. 読み直し・退出 ──
  await send(yu, 'ゆうの3コマ目');
  await L.waitVisible(yu, '#wRedo');
  await sleep(600);
  await yu.page.click('#wRedo');
  await roomWhen(code, (r) => r.sub?.['ゆう']?.edit === true);
  await yu.page.reload();
  await L.waitVisible(yu, '#wFormBox');
  check('C1 読み直しても、前に送った文から直せる', (await yu.page.inputValue('#wText')) === 'ゆうの3コマ目');
  await send(host, 'ホストの3コマ目');
  await send(mio, 'みおの3コマ目');
  await L.waitText(mio, '#wSentRest', 'あと1人');
  await sleep(1000);
  check('C2 読み直したあとも、進まずに待つ', (await roomOf(code)).step === 2);
  await yu.page.click('#btnLeave');
  room = await roomWhen(code, (r) => r.step === 3);
  check('C3 直していた人が退出したら、前に送った文で進む', room.step === 3 && texts(room).includes('ゆうの3コマ目'), [room.step, texts(room)]);
  await L.joinRoom(yu, 'ゆう', code);

  // ── D. ホストが直しているとき・最後のコマ ──
  await waitStep(host, 3);
  await waitStep(yu, 3);
  await send(host, 'ホストの4コマ目');
  await L.waitVisible(host, '#wRedo');
  await sleep(600);
  await host.page.click('#wRedo');
  await roomWhen(code, (r) => r.sub?.['ホスト']?.edit === true);
  await send(mio, 'みおの4コマ目');
  await send(yu, 'ゆうの4コマ目');
  await L.waitText(mio, '#wSentRest', 'あと1人');
  await sleep(1000);
  room = await roomOf(code);
  check('D1 ホストが直しているあいだも、進まない', room.status === 'write' && room.step === 3, [room.status, room.step]);
  await host.page.click('#btnAdvance');
  await L.waitToast(host, '前に送った文で進んだよ');
  room = await roomWhen(code, (r) => r.status === 'show');
  check('D2 最後のコマも、前に送った文で読む画面へ進む', room.status === 'show' && texts(room).includes('ホストの4コマ目'), texts(room));

  // ── E. 「書きなおす」と、さいごの人の「送る」が重なる（どちらが先でも、だれの文も消えない） ──
  await sleep(600);
  await host.page.click('#btnEnd');
  await L.waitVisible(host, '#btnAgain');
  await sleep(600);
  await host.page.click('#btnAgain');
  await L.waitVisible(host, '#btnStart');
  await host.page.click('#btnStart');
  room = await roomWhen(code, (r) => r.status === 'write' && r.game === 2);
  let stopped = 0; let passed = 0;
  for (let step = 0; step < 4 && room.status === 'write'; step += 1) {
    await roomWhen(code, (r) => r.step === step);
    for (const c of [host, yu, mio]) await waitStep(c, step);
    await send(yu, `ゆう前${step}`);
    await send(host, `ホスト${step}`);
    await L.waitVisible(yu, '#wRedo');
    await L.waitVisible(mio, '#wFormBox');
    await mio.page.fill('#wText', `みお${step}`);
    await sleep(600);
    await Promise.all([mio.page.click('#wSend'), yu.page.click('#wRedo', { timeout: 1500 }).catch(() => {})]); // 先に進むと、直すボタンはなくなる
    await sleep(1200);
    room = await roomOf(code);
    const waiting = room.status === 'write' && room.step === step;
    if (waiting) {
      stopped += 1;
      check(`E-${step} 待っているときは、印が付いている`, room.sub?.['ゆう']?.edit === true, room.sub);
      await yu.page.fill('#wText', `ゆう後${step}`);
      await yu.page.click('#wSend');
      room = await roomWhen(code, (r) => r.status !== 'write' || r.step !== step);
      check(`E-${step} 送り直した文で進む`, texts(room).includes(`ゆう後${step}`) && texts(room).includes(`みお${step}`), texts(room));
    } else {
      passed += 1;
      check(`E-${step} 先に進んだときは、前に送った文が入る`, texts(room).includes(`ゆう前${step}`) && texts(room).includes(`みお${step}`), texts(room));
    }
  }
  console.log(`  （重なった4回のうち、待った ${stopped} 回・先に進んだ ${passed} 回）`);
  check('E9 4コマとも終わって、読む画面へ進む', (await roomWhen(code, (r) => r.status === 'show')).status === 'show');

  // ── F. 直した人がさいごに送る（ホストは、返事が来る前に自分の画面がつぎへ進む） ──
  await sleep(600);
  await host.page.click('#btnEnd');
  await L.waitVisible(host, '#btnAgain');
  await sleep(600);
  await host.page.click('#btnAgain');
  await L.waitVisible(host, '#btnStart');
  await host.page.click('#btnStart');
  await roomWhen(code, (r) => r.status === 'write' && r.game === 3);
  for (const c of [host, yu, mio]) {
    await c.page.evaluate(() => {
      window.__toasts = [];
      new MutationObserver(() => {
        const t = document.getElementById('roomk-toast')?.textContent;
        if (t && window.__toasts.at(-1) !== t) window.__toasts.push(t);
        if (t) window.__color = document.getElementById('roomk-toast').style.background || getComputedStyle(document.getElementById('roomk-toast')).backgroundColor;
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
  }
  for (const [step, last] of [[0, host], [1, yu], [2, host], [3, host]]) {
    for (const c of [host, yu, mio]) await waitStep(c, step);
    await send(last, `前の文${step}`);
    await L.waitVisible(last, '#wRedo');
    await sleep(600);
    await last.page.click('#wRedo');
    await roomWhen(code, (r) => Object.values(r.sub || {}).some((x) => x.edit === true));
    for (const c of [host, yu, mio]) if (c !== last) await send(c, `${c.label}${step}`);
    await L.waitText(host, '#wProgress', '送った人 2 / 3人');
    await last.page.evaluate(() => { window.__toasts = []; });
    await last.page.fill('#wText', `直した文${step}`);
    await last.page.click('#wSend');
    room = await roomWhen(code, (r) => r.status !== 'write' || r.step !== step);
    await sleep(700);
    check(`F-${step} さいごに送った、直した文で進む（${last.label}）`, texts(room).includes(`直した文${step}`) && !texts(room).includes(`前の文${step}`), texts(room));
    const said = await last.page.evaluate(() => window.__toasts);
    check(`F-${step} 「前に送った文で進んだよ」は出ない（${last.label}）`, !said.some((t) => t.includes('前に送った文')), said);
  }
  // ── G・H. 参加者（ゆう）が、直した文を送るときに切れる／重なる ──
  await sleep(600);
  await host.page.click('#btnEnd');
  await L.waitVisible(host, '#btnAgain');
  await sleep(600);
  await host.page.click('#btnAgain');
  await L.waitVisible(host, '#btnStart');
  await host.page.click('#btnStart');
  await roomWhen(code, (r) => r.status === 'write' && r.game === 4);
  const redoing = async (step) => {
    for (const c of [host, yu, mio]) await waitStep(c, step);
    check(`G-${step} だれも直していないときは、ホストに「前に送った文で進むよ」を出さない`, !(await L.visible(host, '#wRedoNote')));
    await send(yu, `ゆうの前の文${step}`);
    await L.waitVisible(yu, '#wRedo');
    await sleep(600);
    await yu.page.click('#wRedo');
    await roomWhen(code, (r) => r.sub?.['ゆう']?.edit === true);
    await send(host, `ホスト${step}`);
    await send(mio, `みお${step}`);
    await L.waitText(host, '#wProgress', '送った人 2 / 3人');
    check(`G-${step} 直している人がいるあいだは、ホストに「前に送った文で進むよ」を出す`, await L.visible(host, '#wRedoNote'));
    await yu.page.evaluate(() => { document.getElementById('roomk-toast')?.remove(); window.__toasts = []; window.__color = ''; }); // 前の知らせが残っていると、数えてしまう
    await yu.page.fill('#wText', `ゆうの直した文${step}`);
  };
  await redoing(0);
  net.deaf = true;
  await yu.page.click('#wSend');
  room = await roomWhen(code, (r) => r.step === 1);
  await net.cut();
  await waitStep(yu, 1);
  await sleep(800);
  check('G1 送った直後に切れても、直した文で進む', texts(room).includes('ゆうの直した文0') && !texts(room).includes('ゆうの前の文0'), texts(room));
  let said = await yu.page.evaluate(() => window.__toasts);
  check('G2 つながり直しても「前に送った文で進んだよ」は出ない', !said.some((t) => t.includes('前に送った文')), said);
  await redoing(1);
  net.hold = true;
  await yu.page.click('#wSend');
  await sleep(600);
  await host.page.click('#btnAdvance');
  room = await roomWhen(code, (r) => r.step === 2);
  await sleep(300);
  net.pass();
  await waitStep(yu, 2);
  await sleep(800);
  check('H1 ホストが先に進めていたら、前に送った文で進む', texts(room).includes('ゆうの前の文1') && !texts(await roomOf(code)).includes('ゆうの直した文1'), texts(room));
  said = await yu.page.evaluate(() => window.__toasts);
  check('H2 知らせは「前に送った文で進んだよ」の1回だけ', JSON.stringify(said) === JSON.stringify(['前に送った文で進んだよ']), said);
  const colors = await yu.page.evaluate(() => { const now = window.__color; RoomkRTDB.showToast('いつもの色', false); const usual = document.getElementById('roomk-toast').style.background || getComputedStyle(document.getElementById('roomk-toast')).backgroundColor; return [now, usual]; });
  check('H3 知らせは、まちがいの赤ではなく、いつもの色', colors[0] && colors[0] === colors[1], colors);

  // ── I. ひとりでに進む瞬間に、ホストの通信が切れる ──
  await send(host, 'ホスト2');
  await send(yu, 'ゆう2');
  await L.waitText(host, '#wProgress', '送った人 2 / 3人');
  await host.page.evaluate(() => {
    window.__said = [];
    const f = RoomkRTDB.showToast;
    RoomkRTDB.showToast = function (m) { window.__said.push(m); return f.apply(this, arguments); };
  });
  hostNet.hold = true;
  await send(mio, 'みお2');
  await sleep(500);
  check('I1 ホストが送ったものは、まだ届いていない', (await roomOf(code)).step === 2);
  hostNet.held.length = 0;
  hostNet.hold = false;
  await hostNet.cut();
  room = await roomWhen(code, (r) => r.step === 3, 15000);
  for (const c of [host, yu, mio]) await waitStep(c, 3);
  await sleep(800);
  check('I2 つながると、1コマだけ進む', room.step === 3 && (await roomOf(code)).step === 3 && ['ホスト2', 'ゆう2', 'みお2'].every((t) => texts(room).includes(t)), texts(room));
  said = await host.page.evaluate(() => window.__said);
  check('I3 「進められませんでした」とは出ない', !said.some((t) => t.includes('進められませんでした')), said);

  for (const c of [host, yu, mio]) check('横にはみ出さない: ' + c.label, (await L.overflow(c)) <= 0);
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
