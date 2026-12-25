// エサドリを、はじめから終わりまで遊ぶ（ホスト・参加者2人・見るだけの画面）
//  A. 待合室 → 15ラウンド（全員かぶり・2人かぶり・持ち越しの引き取り・マイナス・最後に残る持ち越し）→ 結果 → もう一度 → 途中で終わる → 解散
//  B. ホストが進行だけの回（手札が出ない・点の一覧に入らない）
// 点と1位は、apps/esadori/AGENTS.md「判定ルール」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('esadori');
const { check, sees, hides, press, scene, room } = L;

// かぶった数字は無効。プラスは最大、マイナスは最小の人が、持ち越しごと受けとる。みんなかぶったら次へ持ち越す
function judge(plays, esa, carry) {
  const nums = Object.values(plays);
  const alive = Object.entries(plays).filter(([, v]) => nums.filter((x) => x === v).length === 1).sort((a, b) => a[1] - b[1]);
  if (!alive.length) return { taker: null, cards: [], carry: [...carry, esa] };
  return { taker: (esa > 0 ? alive[alive.length - 1] : alive[0])[0], cards: [...carry, esa], carry: [] };
}
const label = (v) => (v > 0 ? '+' : '−') + Math.abs(v);
const sum = (a) => a.reduce((x, y) => x + y, 0);

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const W = await L.newClient('見るだけ', { viewport: { width: 1280, height: 720 } });
  const all = [H, A, B, W];

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, '1人のあいだは、あと1人とわかる', ['遊ぶ人1人', '遊ぶ人があと1人必要だよ', code]);
  check('1人では始められない', await H.page.isDisabled('#btn-start'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await L.open(W);
  await press(W, /^見るだけ$/);
  await W.page.fill('#top-board-code', code.toLowerCase());
  await press(W, /^見る$/);
  await sees([H, A, B, W], '待合室に3人が並ぶ', [host, 'あお', 'みみ']);
  await sees([H, A, B], '遊ぶ人は3人', '遊ぶ人3人');
  await scene('待合室', all);

  // ── A. 15ラウンド ──
  const who = { [host]: H, あお: A, みみ: B };
  const names = Object.keys(who);
  // 1〜15 を1回ずつ。1・2・8・15回目は全員かぶり（1・2回目は持ち越しが2枚になる）。4・11回目はホストとあお、7回目はあおとみみ、14回目はホストとみみがかぶる
  const plan = {
    [host]: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    あお: [1, 2, 5, 4, 6, 7, 3, 8, 10, 12, 11, 13, 14, 9, 15],
    みみ: [1, 2, 4, 6, 7, 5, 3, 8, 12, 9, 13, 10, 11, 14, 15],
  };
  const row = (n, points) => new RegExp(n + '(ホスト)?(あなた)?' + points + '点');
  const usedOf = (txt, n) => (txt.split(n)[1] || '').match(/出したカード：([\d・]+)/)?.[1] || '';
  await press(H, /^始める$/);
  const deck = (await room(code, 'はじまる', (r) => r.status === 'playing' && r.match?.deck)).match.deck;
  check('エサは +1〜+10 と −1〜−5 が1まいずつ', [...deck].sort((a, b) => a - b).join() === '-5,-4,-3,-2,-1,1,2,3,4,5,6,7,8,9,10', deck);
  let carry = [];
  const taken = Object.fromEntries(names.map((n) => [n, []]));
  const history = [];
  for (let r = 1; r <= 15; r++) {
    const esa = deck[r - 1];
    await sees([H, A, B], `${r}回目: 場のエサ`, [`ラウンド${r}/15`, label(esa)], { sel: '#game-field' });
    await sees(W, `${r}回目: 場のエサ（見るだけ）`, [`ラウンド${r}/15`, label(esa)], { sel: '#board-field' });
    for (const c of [H, A, B]) check(`${r}回目: 使っていない札だけ選べる [${c.label}]`, await c.page.locator('#game-hand button').count() === 16 - r);
    const order = [0, 1, 2].map((i) => names[(r + i) % 3]);
    const plays = {};
    for (const [i, n] of order.entries()) {
      const v = plan[n][r - 1];
      plays[n] = v;
      await press(who[n], new RegExp(`^${v}$`), { sel: '#game-hand button' });
      await press(who[n], /^このカードを出す$/);
      if (i === 0) {
        // 中身は、ほかの人と見るだけの画面には出ない
        await sees(order.slice(1).map((x) => who[x]), `${r}回目: 選んだことだけわかる`, new RegExp(n + '(ホスト)?-?\\d+点選んだ！'), { sel: '#game-members' });
        const before = plan[n].slice(0, r - 1).sort((a, b) => a - b).join('・');
        const shown = usedOf(await L.seen(W, '#board-members'), n);
        check(`${r}回目: 出した数字は、まだ見えない`, shown === before, { shown, before });
      }
    }
    const j = judge(plays, esa, carry);
    if (j.taker) taken[j.taker].push(...j.cards);
    const banner = j.taker
      ? `${label(esa)}は${j.taker}さんが${esa > 0 ? 'ゲット！' : '引き取り…'}${carry.length ? '持ち越しも一緒に！' : ''}`
      : 'みんなかぶった！次に持ち越し';
    history.push(`${r}${label(esa)}${j.taker ? j.taker + 'さん' : '持ち越し'}`);
    carry = j.carry;
    await sees([H, A, B], `${r}回目: 結果の文`, banner, { sel: '#game-phase' });
    await sees(W, `${r}回目: 結果の文（見るだけ）`, banner, { sel: '#board-phase' });
    const points = names.map((n) => row(n, sum(taken[n])));
    await sees([H, A, B], `${r}回目: 点`, points, { sel: '#game-members' });
    await sees(W, `${r}回目: 点（見るだけ）`, points, { sel: '#board-members' });
    await sees([H, A, B], `${r}回目: これまでのラウンド`, history.join(''), { sel: '#game-history' });
    await hides([A, B, W], `${r}回目: 進めるボタンはホストだけ`, /(次へ|結果を見る)$/, { sel: '.screen.active .esa-phase' });
    if (r === 1 || r === 8) await scene(`${r}回目の結果`, all);
    await press(H, r === 15 ? /^結果を見る$/ : /^次へ$/);
  }

  // ── A. 結果 ──
  const best = Math.max(...names.map((n) => sum(taken[n])));
  const first = names.filter((n) => sum(taken[n]) === best).join('さん、') + 'さん';
  const result = [`1位は${first}！`, '残ったエサはだれのものにもならなかったよ' + carry.map(label).join(''), ...names.map((n) => row(n, sum(taken[n])))];
  await sees([H, A, B], '結果: 1位・残ったエサ・点', result, { sel: '#result-main' });
  await sees(W, '結果: 1位・残ったエサ・点（見るだけ）', result, { sel: '#board-result' });
  await hides([A, B, W], '結果: もう一度はホストだけ', 'もう一度');
  await scene('結果', all);

  // ── A. もう一度 → 途中で終わる ──
  await press(H, /^もう一度$/);
  await sees([H, A, B], 'もう一度: 1回目から', 'ラウンド1/15', { sel: '#game-field' });
  await sees([H, A, B], 'もう一度: 点は0から', names.map((n) => row(n, 0)), { sel: '#game-members' });
  await sees([H, A, B, W], 'もう一度: 前の記録は残らない', 'まだないよ');
  for (const c of [H, A, B]) check(`もう一度: 手札は15まい [${c.label}]`, await c.page.locator('#game-hand button').count() === 15);
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await sees(all, '途中で終わる: 勝負はなし', '途中で終わったよ。勝負はなし！');
  await hides([H], '途中で終わったら、もう一度は出ない', 'もう一度');
  await hides(all, '途中で終わったら、1位は出ない', '1位は');
  await press(A, /^退出する$/);
  await sees(A, '参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await press(H, /^トップへ戻る$/);
  await room(code, 'ホストが戻ると、ルームは消える', (r) => r === null);
  await sees([B, W], '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームを作る']);

  // ── B. ホストは進行だけ ──
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await H.page.click('label.esa-check');
  await L.joinRoom(A, 'あお', code2);
  await L.joinRoom(B, 'みみ', code2);
  await sees([H, A, B], 'B 進行役の札と、遊ぶ人2人', [host2 + 'ホスト進行役', '遊ぶ人2人']);
  await press(H, /^始める$/);
  await sees(H, 'B 進行役の案内', 'あなたは進行役。みんなが選ぶのを待っているよ');
  check('B 進行役に手札は出ない', !(await L.visible(H, '#game-hand-wrap')));
  const m = (await room(code2, 'B 点の対象は2人', (r) => Object.keys(r.match?.members || {}).sort().join() === 'あお,みみ')).match;
  for (const [c, v] of [[A, 9], [B, 4]]) { await press(c, new RegExp(`^${v}$`), { sel: '#game-hand button' }); await press(c, /^このカードを出す$/); }
  const t = judge({ あお: 9, みみ: 4 }, m.deck[0], []).taker;
  await sees([H, A, B], 'B 結果の文', `${label(m.deck[0])}は${t}さんが`);
  await hides([H, A, B], 'B 点の一覧に進行役は入らない', host2, { sel: '#game-members' });
  await scene('B 進行だけ', [H, A, B]);
});
