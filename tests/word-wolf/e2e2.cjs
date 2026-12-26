// ワードウルフ E2E その2: 通信の遅れ・切れ・二度押し・退出で、画面が食い違わない（2026-12-24）
//  A. 「ルームを作成する」の二度押しでルームは1つ
//  B. 参加の画面を開き直すと、前のエラーの文は消えている（まちがったコード・「参加する」の二度押し）
//  C. 開始の書き込みがサーバーで計算し直されても、ホストのお題は確定したもの
//  D. お題のカードをキーボードで開ける。320px でお題・札がくずれない
//  E. 投票中に退出した人のボタンが消える。送れなかった投票は知らせて選び直せる
//  F. 締め切りと最後の票が重なっても、全員の結果が同じ
//  G. 「もう一度」と開始のあいだだけ切れていた人も、次の回で投票できる
const L = require('./lib.cjs');
const { check, sleep } = L;

// 通信を遅らせる・黙って止める（サーバー側の接続は残る）ための中継
async function wire(c) {
  const net = { delay: 0, hold: false, links: [] };
  await c.context.routeWebSocket(/127\.0\.0\.1:9752/, (ws) => {
    const server = ws.connectToServer();
    const link = { ws, server, dead: false };
    net.links.push(link);
    const pass = (to) => (m) => { if (net.hold) link.dead = true; if (!link.dead) setTimeout(() => { if (!link.dead) to.send(m); }, net.delay); };
    ws.onMessage(pass(server));
    server.onMessage(pass(ws));
  });
  net.cut = () => { net.hold = true; net.links.forEach((l) => { l.dead = true; }); };
  net.back = async () => { net.hold = false; for (const l of net.links.filter((x) => x.dead)) { await l.ws.close().catch(() => {}); await l.server.close().catch(() => {}); } };
  return net;
}
const HOST = 'ながいなまえだよ';
const JOIN = 'button[onclick="guestJoin()"]';
const screenIs = (c, id, timeout = 15000) => c.page.waitForFunction((s) => state.currentScreen === s, id, { timeout });
const names = (c) => c.page.evaluate(() => [...document.querySelectorAll('.vote-btn span:first-child')].map((n) => n.textContent));
const pick = (c, name) => c.page.locator('.vote-btn', { hasText: name }).click();
const result = (c) => c.page.evaluate(() => document.getElementById('result-winner').textContent + ' | '
  + [...document.querySelectorAll('.vote-row')].map((r) => r.querySelector('.player-name').firstChild.textContent + r.querySelector('.vote-num').textContent).sort().join(' '));

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('a', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('b', { viewport: { width: 320, height: 640 } });
  const D = await L.newClient('d');
  const hostNet = await wire(H);
  const aNet = await wire(A);

  // A
  await L.open(H);
  await H.page.click("button[onclick=\"goTo('host-setup')\"]");
  await H.page.fill('#host-nickname', HOST);
  await H.page.dblclick('button[onclick="hostCreateRoom()"]');
  await screenIs(H, 'waiting');
  await sleep(800);
  const made = Object.entries((await L.rest('GET', L.ROOMS)) || {}).filter(([, r]) => r.host === HOST).map(([k]) => k);
  check('A1 二度押しでもルームは1つ', made.length === 1, made);
  check('A2 作成の回数も1', (await L.stats(H, 'room-create')) === 1, await L.stats(H, 'room-create'));
  const code = await H.page.evaluate(() => state.roomCode);
  const at = L.ROOMS + '/' + code;

  // B
  const openJoin = () => A.page.click('button[onclick="openJoinFromTop()"]');
  await L.open(A);
  await openJoin();
  await A.page.fill('#guest-nickname', 'あ');
  await A.page.fill('#guest-code', 'ZZZZZZ');
  await A.page.click(JOIN);
  await L.waitVisible(A, '#join-form-error');
  await A.page.click("#screen-guest-join button[onclick=\"goTo('top')\"]");
  await openJoin();
  check('B1 開き直すと前のエラーは出ていない', !(await L.visible(A, '#join-form-error')), await L.text(A, '#join-form-error'));
  await A.page.fill('#guest-code', code);
  await A.page.dblclick(JOIN);
  await screenIs(A, 'waiting');
  await sleep(800);
  check('B2 参加の二度押しで、参加できたのにエラーを残さない', !(await A.page.evaluate(() => document.getElementById('join-form-error').textContent)), await L.text(A, '#join-form-error'));
  await L.joinRoom(B, 'い', code);
  await L.joinRoom(D, 'う', code);

  // C: 開始の書き込みが届く前に、参加者の接続の記録が増える
  const start = async () => {
    await H.page.waitForFunction(() => state.currentScreen === 'waiting' && !document.getElementById('btn-start').disabled, null, { timeout: 15000 });
    await H.page.evaluate(() => document.getElementById('btn-start').click());
  };
  hostNet.delay = 400;
  await start();
  await L.rest('PUT', at + '/players/う/connections/extra', true);
  await screenIs(H, 'revealing');
  await sleep(2500);
  hostNet.delay = 0;
  await L.rest('DELETE', at + '/players/う/connections/extra');
  const dealt = (await L.roomOf(code)).players[HOST].word;
  check('C1 ホストのお題は、確定したお題', !!dealt && (await L.text(H, '#my-word')) === dealt, { db: dealt, screen: await L.text(H, '#my-word') });

  // D
  for (const c of [A, B, D]) await screenIs(c, 'revealing');
  let focused = false;
  for (let i = 0; i < 6 && !focused; i++) {
    await A.page.keyboard.press('Tab');
    focused = await A.page.evaluate(() => document.activeElement.id === 'flip-card');
  }
  check('D1 Tab でお題のカードに止まる', focused);
  await L.shot(A, 'd-focus-375');
  if (focused) await A.page.keyboard.press('Enter');
  check('D2 Enter でカードが開き「確認した！」が出る', await L.visible(A, '#btn-ready'));
  await B.page.evaluate(() => { document.getElementById('my-word').textContent = 'だるまさんがころんだ'; });
  const ready = async (list) => {
    for (const c of list) {
      await screenIs(c, 'revealing');
      if (!(await L.visible(c, '#btn-ready'))) await c.page.click('#flip-card');
      await c.page.click('#btn-ready');
    }
  };
  await ready([H, A, B, D]);
  await sleep(700);
  await L.shot(B, 'd-word-320');
  await L.shot(A, 'd-word-375');
  await L.shot(H, 'd-host-1280');
  const gap = await B.page.evaluate(() => {
    const box = document.querySelector('.word-flip-front').getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(document.getElementById('my-word'));
    const t = range.getBoundingClientRect();
    return [t.left - box.left, box.right - t.right].map(Math.round);
  });
  check('D3 320px で長いお題が枠から離れ、中央にある', gap.every((n) => n >= 12) && Math.abs(gap[0] - gap[1]) <= 2, gap);
  await H.page.setViewportSize({ width: 320, height: 640 });
  await L.shot(H, 'd-tags-320');
  const tags = await H.page.evaluate(() => [...document.querySelectorAll('#r-player-list .player-tag')].map((n) => Math.round(n.getBoundingClientRect().height)));
  check('D4 320px で札が折れない', tags.every((h) => h <= 24), tags);
  check('D5 320px で横にはみ出さない', (await L.overflow(H)) <= 0 && (await L.overflow(B)) <= 0);
  await H.page.setViewportSize({ width: 1280, height: 720 });

  // E: 「う」を選んだ直後に「う」が退出する
  const toVoting = async (list) => {
    await H.page.click('#host-discuss-btn button');
    await screenIs(H, 'discussing');
    await H.page.click('#host-vote-btn button');
    for (const c of list) await screenIs(c, 'voting');
  };
  // 1回でまとめて書く（1人ずつ書くと、ウルフのいない瞬間ができて、その回がおしまいになる。2026-12-26）
  const setWolf = async (wolf) => L.rest('PATCH', at + '/players', Object.fromEntries(
    Object.keys((await L.roomOf(code)).players).map((n) => [n + '/isWolf', n === wolf])));
  await toVoting([H, A, B, D]);
  await setWolf('あ');
  // 押すのを先に確定させる（同時に流すと、退出が先に届いて「う」のボタンが消え、クリックが30秒待って落ちることがある）
  await B.page.evaluate(() => [...document.querySelectorAll('.vote-btn')].find((b) => b.textContent.includes('う')).click());
  await D.page.evaluate(() => leaveGame());
  await sleep(1500);
  check('E1 退出した人のボタンが消える', !(await names(B)).includes('う') && !(await names(A)).includes('う'), { b: await names(B), a: await names(A) });
  check('E2 残った人を選べる', await B.page.evaluate(() => { const b = [...document.querySelectorAll('.vote-btn')]; return b.length > 1 && b.every((x) => !x.disabled) && !!b[0].getClientRects().length; }));
  await B.page.evaluate(() => { document.querySelector('#roomk-toast')?.remove(); return submitVote('う'); });
  check('E3 送れなかった投票は知らせて、選び直せる', /投票できませんでした/.test((await L.text(B, '#roomk-toast')) || '') && await L.visible(B, '#vote-btns'), await L.text(B, '#roomk-toast'));
  await L.shot(B, 'e-vote-320');

  // F
  await pick(H, 'あ');
  await pick(A, HOST);
  await H.page.waitForFunction(() => document.getElementById('vote-wait').textContent.startsWith('2 / 3'), null, { timeout: 8000 });
  hostNet.delay = 400;
  await H.page.evaluate(() => document.getElementById('btn-force-close-vote').click());
  await B.page.evaluate(() => submitVote('あ'));
  await sleep(3000);
  hostNet.delay = 0;
  for (const c of [H, A, B]) await screenIs(c, 'result');
  const shown = await Promise.all([H, A, B].map(result));
  const room = await L.roomOf(code);
  check('F1 全員の結果が同じ', new Set(shown).size === 1, shown);
  check('F2 ホストの画面は確定した勝敗と票', room.citizenWin === true && room.voteCounts['あ'] === 2 && shown[0].startsWith('市民の勝ち') && shown[0].includes('あ2票'), { shown: shown[0], db: room.voteCounts });
  check('F3 finish は1回', await L.waitStats(H, 'finish', 1), await L.stats(H, 'finish'));
  await L.shot(H, 'f-result-1280');
  await L.shot(A, 'f-result-375');

  // G
  aNet.cut();
  await H.page.click('button[onclick="playAgain()"]');
  await start();
  await screenIs(H, 'revealing');
  check('G0 切れていた人は、待合室を見ていない', (await A.page.evaluate(() => state.currentScreen)) === 'result');
  await aNet.back();
  await screenIs(A, 'revealing', 30000);
  await A.page.waitForFunction(() => guestCanAct(), null, { timeout: 15000 });
  await ready([H, A, B]);
  await toVoting([H, A, B]);
  check('G1 次の回で投票のボタンが出る', await L.visible(A, '#vote-btns') && !(await L.visible(A, '#voted-msg')), await A.page.evaluate(() => state.myVote));
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
