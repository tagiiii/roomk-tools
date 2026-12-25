// E2E その3: 作成・参加の transaction を送ったあとに通信が切れる（Error('disconnect')）→ やり直して1つだけできる。終わるの直後に切れても終われる
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, roomWhen, open, screen, waitScreen, text, visible, msgs, waitMsgs, sendText } = L;

// transaction の送信（state.cancel のときは、切断時の予約の取り消し。state.reserve のときは、切断時の予約）をサーバーへ通したあと、応答を捨ててページ側の接続を閉じる（1回だけ）
async function armDrop(page, state) {
  await page.routeWebSocket(/127\.0\.0\.1:9482/, (ws) => {
    if (state.hold) { ws.close(); return; } // 切れたままにする
    const server = ws.connectToServer();
    let drop = false;
    ws.onMessage((msg) => {
      server.send(msg);
      const hit = typeof msg === 'string' && (state.reserve ? /"a":"om?"/.test(msg) : state.cancel ? msg.includes('"a":"oc"') : msg.includes('"a":"p"') && msg.includes('"h"'));
      if (state.armed && hit) {
        state.armed = false;
        state.fired += 1;
        drop = true;
        setTimeout(() => ws.close(), 60);
      }
    });
    server.onMessage((msg) => { if (!drop) ws.send(msg); });
  });
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  await rest('DELETE', 'sakusenchat_rooms');

  // ── 作成
  const H = await L.newClient('host');
  const hs = { armed: false, fired: 0 };
  await armDrop(H.page, hs);
  await L.mentorTop(H);
  await H.page.fill('#hostName', 'メンター');
  hs.armed = true;
  await H.page.click('#btnCreateRoom');
  await waitScreen(H, 'chat', 20000);
  check('create: the drop happened', hs.fired === 1, hs);
  await H.page.waitForFunction(() => document.querySelectorAll('.sc-topic').length === 2);
  const key = await H.page.evaluate(() => JSON.parse(sessionStorage.getItem('sakusenchat_session')).key);
  let all = await rest('GET', 'sakusenchat_rooms');
  check('create: exactly one room', Object.keys(all).length === 1 && Object.keys(all)[0] === key, Object.keys(all));
  let room = await roomWhen(key, (r) => r.meta.hostConnected === true, 15000);
  check('create: host is connected (reservation is set)', room.meta.hostConnected === true, room.meta);
  check('create: counted once', (await H.page.evaluate(() => window.__STATS__.filter((x) => x === 'room-create').length)) === 1);

  // ── 参加
  const A = await L.newClient('guest');
  const gs = { armed: false, fired: 0 };
  await armDrop(A.page, gs);
  await open(A, '?room=' + key);
  await waitScreen(A, 'join');
  await A.page.fill('#guestName', 'たろう');
  gs.armed = true;
  await A.page.click('#btnJoinRoom');
  await waitScreen(A, 'chat', 20000);
  check('join: the drop happened', gs.fired === 1, gs);
  room = await roomWhen(key, (r) => Object.keys(r.meta.guests || {}).length === 1, 15000);
  check('join: exactly one seat', Object.values(room.meta.guests).map((g) => g.name).join() === 'たろう', room.meta.guests);
  await sendText(A, 'とどく？');
  await waitMsgs(H, 1);
  check('join: can talk', (await msgs(H)).join() === 'たろう:とどく？');
  // 切断時の予約が生きている: 閉じると席が消える
  await A.page.close();
  room = await roomWhen(key, (r) => !r.meta.guests, 15000);
  check('join: seat is removed on close', !room.meta.guests, room.meta.guests);
  // メンターも閉じると切断中になる
  await H.page.close({ runBeforeUnload: false });
  room = await roomWhen(key, (r) => r.meta.hostConnected === false, 15000);
  check('create: marked disconnected on close', room.meta.hostConnected === false);
  // ── 残りかす: meta だけが消えて会話が残った（削除よりあとに書き込みが届いた形）→ 開いている端末が残りを消す
  const H2 = await L.newClient('host2');
  const made = await L.createRoom(H2, 'メンター');
  const G = await L.newClient('guest2');
  await L.joinOk(G, made.key, 'じろう');
  await sendText(G, 'のこりかす');
  await waitMsgs(H2, 1);
  await H2.page.close({ runBeforeUnload: false });
  await roomWhen(made.key, (r) => r.meta.hostConnected === false);
  await rest('DELETE', 'sakusenchat_rooms/' + made.key + '/meta');
  await waitScreen(G, 'end');
  room = await roomWhen(made.key, (r) => r === null, 8000);
  check('leftover: messages without meta are removed by the open client', room === null, room);
  await sleep(500);
  check('leftover: forgotten after it is cleared', (await G.page.evaluate(() => JSON.parse(localStorage.getItem('sakusenchat_my_rooms') || '[]').length)) === 0);

  // ── 参加: 切断時の予約の返事が来る前に切れても、つながり直して入れる
  // ── 終わる: 予約の取り消しの返事が来る前に切れても、つながり直して、会話ごと消える。切れている間は、切れていると知らせる
  const H3 = await L.newClient('host3');
  const fs3 = { armed: false, fired: 0, cancel: true };
  await armDrop(H3.page, fs3);
  await L.mentorTop(H3);
  const last = await L.createRoom(H3, 'メンター');
  await sendText(H3, 'きえる会話');
  await roomWhen(last.key, (r) => JSON.stringify(r).includes('きえる会話'));
  const G3 = await L.newClient('guest3');
  const js = { armed: false, fired: 0, reserve: true };
  await armDrop(G3.page, js);
  await open(G3, '?room=' + last.key);
  await waitScreen(G3, 'join');
  await G3.page.fill('#guestName', 'さぶろう');
  js.armed = true;
  await G3.page.click('#btnJoinRoom');
  await waitScreen(G3, 'chat', 20000);
  check('join: the drop happened at the reservation', js.fired === 1, js);
  await G3.page.close();
  await H3.page.click('#btnFinish');
  fs3.armed = fs3.hold = true;
  await H3.page.click('#btnConfirmOk');
  while (!fs3.fired) await sleep(20);
  await H3.context.setOffline(true);
  check('finish: told that the line is down', await H3.page.waitForSelector('#offlineNote', { state: 'visible', timeout: 15000 }).then(() => true, () => false));
  fs3.hold = false;
  await H3.context.setOffline(false);
  await waitScreen(H3, 'end', 20000);
  check('finish: the drop happened', fs3.fired === 1, fs3);
  check('finish: room and messages are gone', (await roomWhen(last.key, (r) => r === null)) === null);

  await rest('DELETE', 'sakusenchat_rooms');
  for (const c of L.clients) c.errors = c.errors.filter((e) => !/WebSocket|ERR_|disconnect/i.test(e));
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(2); });
