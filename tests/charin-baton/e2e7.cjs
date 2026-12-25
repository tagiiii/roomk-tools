// ちゃりんバトン E2E その7: 2026-12-25 に直した所（押している間の描きなおし・開いた窓の後ろに数字が入らない・進行のボタンの二度押し・先に答える人・次のルームに残さない）
const L = require('./lib.cjs');
const { check, sleep, waitFor } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('aoi', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(H, 'ホスト');
  await L.joinRoom(A, 'あおい', code);
  await L.rest('PATCH', L.ROOMS + '/' + code + '/set', { jam: 3, time: 180, first: 'top' });
  await waitFor(async () => !(await H.page.isDisabled('#btnStartGame')));
  await H.page.click('#btnStartGame');
  await L.waitActive(H);

  // ── A. 押している間に「まぜる」が届いても、押したことになる ──
  await H.page.click('.cb-padtoggle');
  const box = await H.page.locator('.cb-key', { hasText: /^5$/ }).boundingBox();
  await H.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await H.page.mouse.down();
  await A.page.click('.cb-jambtn');
  await L.roomWhen(code, (r) => r.game.duel.problem.mix === 1);
  await sleep(300);
  await H.page.mouse.up();
  check('A1 押している間に「まぜる」が届いても、数字が入る', await waitFor(async () => (await L.text(H, '#displayNum')) === '5'), await L.text(H, '#displayNum'));
  await H.page.keyboard.press('Backspace');
  // ── B. あそびかたを開いている間は、後ろの対決に数字と Enter を入れない ──
  await H.page.click('.howto-fab');
  await H.page.keyboard.type('12');
  check('B1 後ろの金額の欄に入らない', (await L.text(H, '#displayNum')) === '', await L.text(H, '#displayNum'));
  await H.page.keyboard.press('Enter');
  check('B2 「とじる」の Enter で閉じる', await waitFor(() => H.page.evaluate(() => !document.querySelector('.howto-modal').classList.contains('show'))));
  await H.page.keyboard.type('7');
  check('B3 閉じたあとは数字が入る', (await L.text(H, '#displayNum')) === '7');
  // ── C. 結果 ──
  const toOver = async (winner) => {
    const d = await L.duelOf(code);
    await L.rest('PATCH', L.ROOMS + '/' + code + '/game', { ended: true, duel: { ...d, phase: 'over', turn: 1 - winner, winner, lastOut: 1 - winner, out: [winner !== 0, winner !== 1], rem: winner === 0 ? [90000, 0] : [0, 90000], rev: d.rev + 1 } });
    await L.waitVisible(H, '#resultBox .btn-primary');
  };
  await toOver(0);
  const again = await H.page.locator('#resultBox .btn-primary').boundingBox();
  await H.page.mouse.move(again.x + 40, again.y + again.height / 2);
  await H.page.mouse.down();
  await A.page.click('#btnLeave');
  await L.roomWhen(code, (r) => !r.players['あおい']);
  await sleep(300);
  await H.page.mouse.up();
  const g1 = (await L.roomWhen(code, (r) => r.game.duel.phase !== 'over')).game;
  check('C1 「もう一回」を押している間に人が抜けても始まる', g1.duel.phase !== 'over' && g1.seats.length === 1, [g1.duel.phase, g1.seats]);
  // ── D. 先に答えた人だけが残って、別の人が入ったら、入った人から始まる ──
  await L.waitScreen(H, 'game');
  const d1 = await L.duelOf(code);
  await L.rest('PATCH', L.ROOMS + '/' + code + '/game', { ended: true, duel: { ...d1, phase: 'over', turn: 0, winner: null, lastOut: 0, out: [true], rem: [0], rev: d1.rev + 1 } });
  await L.open(A, '?room=' + code);
  await L.waitScreen(A, 'join');
  await A.page.fill('#guestName', 'みどり');
  await A.page.click('#btnJoinRoom');
  await L.roomWhen(code, (r) => !!r.players['みどり']);
  await L.waitVisible(H, '#resultBox .btn-primary');
  await H.page.click('#resultBox .btn-primary');
  const g2 = (await L.roomWhen(code, (r) => r.game.seats.length === 2)).game;
  check('D1 前の回に先だった人の次の人から', g2.seats[1] === 'みどり' && g2.duel.settings.first === 1, [g2.seats, g2.duel.settings.first]);
  // ── E. 端末なしの参加者の欄を、次のルームに残さない ──
  await H.page.click('#tools .cb-quiet');
  await L.waitScreen(H, 'waiting');
  await H.page.fill('#proxyName', 'みどり');
  await H.page.click('#btnAddProxy');
  check('E1 同じ名前は足せない', await waitFor(async () => (await L.text(H, '#proxyError')).includes('もういるよ')));
  await H.page.click('#btnLeave');
  await L.waitScreen(H, 'top');
  await H.page.click('#btnGoCreate');
  await H.page.click('#btnCreateRoom');
  await L.waitScreen(H, 'waiting');
  check('E2 前の名前とエラーの文が残らない', (await H.page.inputValue('#proxyName')) === '' && (await L.text(H, '#proxyError')) === '', await L.text(H, '#proxyError'));
  // ── F. 進行のボタンの二度押し ──
  const P = await L.newClient('local', { viewport: { width: 375, height: 812 } });
  await L.open(P);
  await P.page.click('#btnGoCount');
  await P.page.dblclick('#btnCountGo');
  check('F1 「答えを見る」の二度押しで、答えが出たまま', (await L.text(P, '#countAnswer')).includes('ぜんぶで') && (await L.text(P, '#btnCountGo')) === '次の小銭', await L.text(P, '#btnCountGo'));
  await sleep(600);
  await P.page.click('#btnCountGo');
  check('F2 少し待って押すと次の小銭', (await L.text(P, '#btnCountGo')) === '答えを見る');
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
