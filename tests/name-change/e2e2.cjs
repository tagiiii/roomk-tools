// ネームチェンジ E2E その2: 1ゲームの通しで、前に見つかった不具合が起きないこと（2026-12-24）
//  A. 進行のボタンのダブルクリックで、進んでいるのに失敗のお知らせが出ない
//  B. 「名前を変えていない」をキーボードだけで選べる
//  C. 投票で全部に答えたあとも、「投票する」を押す前なら選び直せる（ほかのカードの人を押すと、こちらへ移る）
//  D. 上限の長さの名前でも、結果発表の行が読める（375px・320px・PC）
//  E. ゲーム終了のあとに GM がタブを閉じても、切断の案内がかぶさらない
//  F. 続けて別のルームに入ったとき、変更後の名前の欄が空
//  G. 320px で、長いお知らせが画面の中に収まる
const L = require('./lib.cjs');
const { check, sleep } = L;

async function createRoom(c, name) {
  await L.open(c);
  await c.page.click('button[onclick="goHostSetup()"]');
  await c.page.fill('#host-nickname', name);
  await c.page.click('#host-create-btn');
  await L.waitVisible(c, '#waiting-host-ctrl', 10000);
  return c.page.evaluate(() => state.roomCode);
}
async function joinRoom(c, name, code) {
  await L.open(c, '?room=' + code);
  await c.page.fill('#guest-nickname', name);
  await c.page.click('#guest-join-btn');
  await L.waitVisible(c, '#waiting-guest-msg', 10000);
}
const waitScreen = (c, name, timeout = 10000) => c.page.waitForFunction((n) => state.currentScreen === n, name, { timeout });
const waitReady = (c, n) => c.page.waitForFunction((x) => state.lastRoom && Object.values(state.lastRoom.players).filter((p) => !p.isHost && p.ready).length === x, n);
const failToast = (c) => c.page.evaluate(() => {
  const t = document.getElementById('toast');
  return t.classList.contains('show') && /失敗|ませんでした/.test(t.textContent) ? t.textContent : '';
});
const pick = (c, changer, original) => c.page.evaluate(([a, b]) => {
  document.querySelector(`.vote-card[data-changer="${a}"] .vote-opt[data-original="${b}"]`).click();
  return { votes: { ...state.myVotes }, answered: document.querySelectorAll('.vote-card.answered').length, canSubmit: !document.getElementById('voting-submit-btn').disabled };
}, [changer, original]);
const mobile = { viewport: { width: 375, height: 812 } };
const LONG1 = 'あいうえおかきくけこさし';
const LONG2 = 'たちつてとなにぬねのはひ';

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('gm', { viewport: { width: 1280, height: 720 } });
  const A = await L.newClient('a', mobile);
  const B = await L.newClient('b', mobile);
  const V = await L.newClient('v', mobile);
  const code = await createRoom(H, 'ジーエム');
  await joinRoom(A, LONG1, code);
  await joinRoom(B, LONG2, code);
  await joinRoom(V, 'みく', code);

  // A. 開始のダブルクリック
  await H.page.waitForFunction(() => !document.getElementById('waiting-start-btn').disabled && Object.keys(state.lastRoom.players).length === 4);
  await H.page.dblclick('#waiting-start-btn');
  await waitScreen(H, 'naming');
  await sleep(700);
  check('A1 開始のダブルクリックで、失敗のお知らせが出ない', (await failToast(H)) === '', await failToast(H));

  // B. キーボードで投票役を選ぶ
  await waitScreen(V, 'naming');
  await L.shot(V, 'b-naming-375');
  let reached = false;
  for (let i = 0; i < 12 && !reached; i++) {
    await V.page.keyboard.press('Tab');
    reached = await V.page.evaluate(() => (document.activeElement.getAttribute('onclick') || '') === 'submitAsVoter()');
  }
  check('B1 Tab で「名前を変えていない」に止まる', reached);
  await V.page.setViewportSize({ width: 1280, height: 720 });
  await L.shot(V, 'b-naming-1280', false);
  await V.page.setViewportSize(mobile.viewport);
  if (reached) await V.page.keyboard.press('Enter'); else await V.page.evaluate(() => submitAsVoter());
  await V.page.waitForFunction(() => state.gameRole === 'voter');
  await A.page.fill('#changed-name-input', 'うちゅうねこ');
  await A.page.click('button[onclick="submitChangedName()"]');
  await B.page.fill('#changed-name-input', 'とてもながいなまえのドラゴンだよん');
  await B.page.click('button[onclick="submitChangedName()"]');
  await waitReady(H, 3);
  await H.page.locator('button[onclick="hostStartVoting()"]:visible').first().dblclick();
  await waitScreen(V, 'voting');
  await sleep(700);
  check('A2 投票へのダブルクリックで、失敗のお知らせが出ない', (await failToast(H)) === '', await failToast(H));

  // C. 選び直し
  await pick(V, LONG1, LONG2);
  let r = await pick(V, LONG2, LONG1);
  check('C1 全部に答えると投票できる', r.answered === 2 && r.canSubmit, r);
  await L.shot(V, 'c-vote-all-375');
  r = await pick(V, LONG1, LONG1);
  check('C2 ほかのカードの人を押すと、こちらへ移る', r.votes[LONG1] === LONG1 && !(LONG2 in r.votes) && r.answered === 1, r);
  check('C3 答えていないカードができたら「投票する」は押せない', !r.canSubmit);
  await L.shot(V, 'c-vote-moved-375');
  r = await pick(V, LONG2, LONG2);
  check('C4 選び直しおわると投票できる', r.votes[LONG2] === LONG2 && r.answered === 2 && r.canSubmit, r);
  await V.page.setViewportSize({ width: 1280, height: 720 });
  await L.shot(V, 'c-vote-1280', false);
  await V.page.setViewportSize(mobile.viewport);
  await V.page.click('#voting-submit-btn');
  await H.page.waitForFunction(() => state.lastRoom.players['みく'].votes);
  const votes = (await L.roomOf(code)).players['みく'].votes;
  check('C5 選び直した答えが送られる', votes[LONG1] === LONG1 && votes[LONG2] === LONG2, votes);

  // A・D. 結果発表
  await H.page.locator('button[onclick="hostStartRevealing()"]:visible').first().dblclick();
  await waitScreen(V, 'revealing');
  await sleep(700);
  check('A3 結果発表へのダブルクリックで、失敗のお知らせが出ない', (await failToast(H)) === '', await failToast(H));
  for (const [width, height] of [[1280, 720], [375, 812], [320, 640]]) {
    await V.page.setViewportSize({ width, height });
    await L.shot(V, 'd-result-' + width);
    const rows = await V.page.evaluate(() => [...document.querySelectorAll('.result-item')].map((row) => ({
      over: row.scrollWidth - row.clientWidth,
      changed: Math.round(row.querySelector('.result-changed').getBoundingClientRect().width),
      original: Math.round(row.querySelector('.result-original').getBoundingClientRect().width),
    })));
    check(`D ${width}px: 結果の行がはみ出さず、名前の幅がある`, (await L.overflow(V)) <= 0
      && rows.length === 2 && rows.every((x) => x.over <= 0 && x.changed >= 80 && x.original >= 80), rows);
  }
  await V.page.setViewportSize(mobile.viewport);

  // E. 終了のあとに GM がタブを閉じる
  await H.page.click('button[onclick="hostFinish()"]');
  for (const c of [A, V]) await waitScreen(c, 'done');
  await H.page.close();
  await V.page.waitForFunction(() => state.lastRoom.hostConnected === false, null, { timeout: 10000 });
  check('E1 終了の画面に、GM の切断の案内がかぶさらない', !(await V.page.evaluate(() => document.getElementById('host-gone-overlay').classList.contains('show'))));
  await L.shot(V, 'e-done-375');

  // F. 続けて別のルームへ
  await A.page.click('#screen-done button');
  await waitScreen(A, 'top');
  const H2 = await L.newClient('gm2');
  const code2 = await createRoom(H2, 'ジーエム');
  await A.page.click('button[onclick="goGuestJoin()"]');
  await A.page.fill('#guest-nickname', 'かわ');
  await A.page.fill('#guest-code', code2);
  await sleep(600); // 開いてすぐ・同じ場所の押しは、二度押しの守りが捨てる
  await A.page.click('#guest-join-btn');
  await L.waitVisible(A, '#waiting-guest-msg', 10000);
  await joinRoom(B, 'もも', code2);
  await H2.page.waitForFunction(() => !document.getElementById('waiting-start-btn').disabled);
  await H2.page.click('#waiting-start-btn');
  await waitScreen(A, 'naming');
  check('F1 変更後の名前の欄が空', (await A.page.inputValue('#changed-name-input')) === '', await A.page.inputValue('#changed-name-input'));

  // G. 長いお知らせ
  await A.page.setViewportSize({ width: 320, height: 640 });
  const box = await A.page.evaluate(() => {
    toast('投票できませんでした。現在の表示を確認してください');
    const q = document.getElementById('toast').getBoundingClientRect();
    return [q.left, q.right];
  });
  check('G1 320px: 長いお知らせが画面の中に収まる', box[0] >= 0 && box[1] <= 320, box);
  await L.shot(A, 'g-toast-320', false);

  await L.finishAll(server);
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
