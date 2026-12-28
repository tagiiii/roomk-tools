// 4コマまわし E2E その2: 「書きなおす」で直しているあいだは進まない（2026-12-28 オーナー判断）
//  A. 直しているあいだに、ほかの人がそろっても進まない。送り直すと、直した文で進む
//  B. ホストが「待たずに進む」を押すと、前に送った文で進み、本人に知らせる
//  C. 直している途中で読み直しても、書く画面から続ける。直している人が退出したら、前の文で進む
//  D. ホストが直しているときも同じ／最後のコマ（読む画面へ進むとき）
//  E. 直すボタンと、ほかの人の「送る」が重なる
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
const sentOf = async (code, name) => (await roomOf(code)).sub?.[name] || null;
const texts = (room) => arr(room.stories).flatMap((s) => arr(s).map((k) => k.t));

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const yu = await L.newClient('yu', { viewport: { width: 320, height: 568 } });
  const mio = await L.newClient('mio', { viewport: { width: 375, height: 812 } });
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
    await Promise.all([mio.page.click('#wSend'), yu.page.click('#wRedo')]);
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
  for (const c of [host, yu, mio]) check('横にはみ出さない: ' + c.label, (await L.overflow(c)) <= 0);
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
