// ドまんなかを、はじめから終わりまで遊ぶ
//  A. ホストも答える（4人）: 待合室 → 6問（偶数人数・いいセンなし・片方だけいいセン・途中で1人抜ける・締め切り・ホストの読み込み直し）
//     → 終了 → 優勝した子が閉じても順位は同じ → もう一度遊ぶ → 30秒後にルームが消えても、残った子は順位を見ていられる
//  B. ホストは進行だけ（答える3人）: 点が前の回から残らない・ホストが切れて戻る・全員抜けたら終了できる
// 点・いいセン・順位は、apps/do-mannaka/AGENTS.md「得点ルール」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('do-mannaka');
const { check, sleep, sees, hides, press, scene, room } = L;

// 答え { 名前: 数 } → 点の動き。真ん中（偶数なら2つ）が +50、最大・最小が -10。最大・最小と同じ数は真ん中にしない。真ん中がなければ全員 0
function judge(answers) {
  const v = Object.values(answers).sort((a, b) => a - b);
  const [lo, hi] = [v[0], v[v.length - 1]];
  const mid = (v.length % 2 ? [v[(v.length - 1) / 2]] : [v[v.length / 2 - 1], v[v.length / 2]]).filter((x) => x > lo && x < hi);
  return Object.fromEntries(Object.entries(answers).map(([n, x]) => [n, !mid.length ? 0 : mid.includes(x) ? 50 : x === lo || x === hi ? -10 : 0]));
}
// 同じ点は同じ順位（1位・1位・3位）
const rankOf = (total, n) => 1 + Object.values(total).filter((x) => x > total[n]).length;

L.main(async () => {
  // 一覧の行が、期待どおりの集まりになるまで待つ（同じ数・同じ点の並び順は決まりがないので、順番は別に見る）
  async function rows(clients, label, sel, want) {
    for (const c of clients) {
      const until = Date.now() + 8000;
      const w = want(c).sort().join(' / ');
      let got = '';
      do {
        got = (await c.page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).map((e) => {
          const x = e.cloneNode(true); x.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove()); return x.textContent.replace(/\s+/g, '');
        }), sel)).sort().join(' / ');
        if (got === w) break;
        await sleep(60);
      } while (Date.now() < until);
      check(`${label} [${c.label}]`, got === w, { got, w });
    }
  }
  const you = (c, n) => (c.nick === n ? '（あなた）' : '');
  const answerIn = async (c, v) => { await c.page.fill('#answer-input', String(v)); await press(c, /^回答を送信$/); };
  // 結果の画面（答えの表・点・順位）を、全員の画面で見くらべる。total に点を足す
  async function result(clients, label, answers, total) {
    const d = judge(answers);
    for (const [n, x] of Object.entries(d)) total[n] += x;
    const none = Object.values(d).every((x) => x === 0);
    await sees(clients, `${label}: 結果の画面`, ['結果発表！', '現在のスコア']);
    await rows(clients, `${label}: 答えと点の動き`, '#result-list .result-item', (c) => Object.entries(answers).map(([n, x]) =>
      `${x}${n}${you(c, n)}${d[n] === 50 ? 'いいセン！+50pt' : d[n] === -10 ? 'アウト！-10pt' : '±0pt'}`));
    await rows(clients, `${label}: いまの点と順位`, '#score-list .score-item', (c) => Object.keys(total).map((n) => `${rankOf(total, n)}位${n}${you(c, n)}${total[n]}pt`));
    for (const c of clients) {
      const nums = (await c.page.locator('#result-list .result-answer').allTextContents()).map(Number);
      check(`${label}: 答えは小さい順 [${c.label}]`, nums.every((x, i) => !i || nums[i - 1] <= x), nums);
      check(`${label}: いいセンなしの説明 [${c.label}]`, (await L.visible(c, '#result-no-median')) === none);
    }
  }
  // ホストが問題を選ぶ。候補の3問はホストにだけ見える
  const asked = [];
  async function pick(H, guests, code, round) {
    const r = await room(code, `${round}問目: 候補が3問`, (x) => x?.status === 'selecting' && x.pendingQuestions?.length === 3);
    const q = r.pendingQuestions.map((x) => x.q);
    check(`${round}問目: 前に出た問題は候補に出ない`, !q.some((x) => asked.includes(x)), q);
    await sees([H], `${round}問目: 候補`, ['問題を選ぼう', ...q]);
    await sees(guests, `${round}問目: 参加者は待つ`, 'ホストが問題を選んでいます');
    await hides(guests, `${round}問目: 候補は参加者に出ない`, q);
    if (round === 1) await scene('問題選び', [H, ...guests]);
    const i = round % 3;
    await press(H, null, { sel: '.question-choice', nth: i });
    asked.push(q[i]);
    await sees([H, ...guests], `${round}問目: お題`, [`第${round}問`, q[i], new RegExp(`0人/\\d人が回答済み`)]);
  }

  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 812 } });

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  Object.assign(H, { nick: host }); A.nick = 'あお'; B.nick = 'みみ'; C.nick = 'そら';
  await sees([H], '待合室: コードと、あと2人', [code, '答える人1人', '答える人があと2人必要です']);
  check('1人では始められない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(A, 'あお', code);
  // 同じ名前では入れない
  await L.open(B, '?room=' + code);
  await B.page.fill('#guest-nickname', 'あお');
  await press(B, /^参加する$/);
  await sees([B], '同じ名前では入れない', 'そのニックネームはすでに使われています');
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(C, 'そら', code);
  const all = [H, A, B, C];
  await sees(all, '待合室に4人が並ぶ', [host, 'あお', 'みみ', 'そら']);
  await sees([H], '答える人は4人', '答える人4人');
  await hides([A, B, C], '始めるのはホストだけ', [/ゲームを始める(?!まで)/, '自分もプレイヤーとして']);
  await scene('待合室', all);
  await press(H, /^ゲームを始める$/);

  // ── A. 1問目: 偶数人数。真ん中の2人が +50 ──
  const total = { [host]: 0, あお: 0, みみ: 0, そら: 0 };
  const who = { [host]: H, あお: A, みみ: B, そら: C };
  await pick(H, [A, B, C], code, 1);
  check('まだ1人も答えていないときは、締め切れない', await H.page.isDisabled('#btn-force-close-answer'));
  await press(A, /^回答を送信$/);
  await sees([A], '空では送れない', '0以上の整数を入力してください');
  for (const v of ['-3', '1.5']) { await A.page.fill('#answer-input', v); await press(A, /^回答を送信$/); await sees([A], `${v} は送れない`, '0以上の整数を入力してください'); }
  await A.page.fill('#answer-input', '100000000000000');
  await press(A, /^回答を送信$/);
  await sees([A], '15桁は送れない', '14桁までで入力してください');
  check('送れなかった答えは残らない', (await L.roomOf(code)).players['あお'].answer === undefined);
  let ans = { あお: 7771, みみ: 7772, [host]: 7773, そら: 7774 };
  await answerIn(A, 7771);
  await sees([A], '送ると、送信済み', '送信済み');
  await sees(all, '1人が答えた', '1人/4人が回答済み');
  await hides([H, B, C], 'ほかの人の答えは、まだ見えない', '7771');
  await hides([A, B, C], '締め切りはホストだけ', '回答を締め切って');
  await answerIn(B, 7772);
  await answerIn(H, 7773);
  await sees([H], '未回答の人数', ['3人/4人が回答済み', '未回答の1人は集計から除外して進めます']);
  await hides([H, C], '3人の答えは、まだ見えない', ['7771', '7772']);
  await scene('回答中', all);
  await answerIn(C, 7774);
  await result(all, '1問目', ans, total);
  await hides([A, B, C], '進めるボタンはホストだけ', ['次の問題へ', 'ゲームを終了する']);
  await scene('結果', all);

  // ── A. 2問目: 5・5・3・3 → いいセンなし ／ 3問目: 1・2・3・3 → 2だけ ──
  for (const [r, v] of [[2, [5, 5, 3, 3]], [3, [3, 1, 2, 3]]]) {
    await press(H, /^次の問題へ/);
    await pick(H, [A, B, C], code, r);
    for (const c of all) check(`${r}問目: 前の答えは残らない [${c.label}]`, await c.page.inputValue('#answer-input') === '' && !(await L.visible(c, '#answer-submitted-area')));
    ans = Object.fromEntries(Object.keys(total).map((n, i) => [n, v[i]]));
    await Promise.all(Object.entries(ans).map(([n, x]) => answerIn(who[n], x))); // 同時に送る
    await result(all, `${r}問目`, ans, total);
    if (r === 2) await scene('いいセンなし', [H, B]);
  }

  // ── A. 4問目: 答えたそらが抜ける → 残りの人だけで採点 ──
  await press(H, /^次の問題へ/);
  await pick(H, [A, B, C], code, 4);
  await answerIn(C, 5000);
  await sees([H, A, B], '4問目: 1人が答えた', '1人/4人が回答済み');
  await C.page.close();
  await sees([H, A, B], '4問目: 抜けた人は数えない', '0人/3人が回答済み');
  delete total['そら'];
  const three = [H, A, B];
  ans = { [host]: 120, あお: 100, みみ: 110 };
  for (const [n, x] of Object.entries(ans)) await answerIn(who[n], x);
  await result(three, '4問目', ans, total);
  // 途中からは入れない
  const D = await L.newClient('なぎ', { viewport: { width: 375, height: 812 } });
  await L.open(D, '?room=' + code);
  await D.page.fill('#guest-nickname', 'なぎ');
  await press(D, /^参加する$/);
  await sees([D], '始まったあとは入れない', 'すでにゲームが始まっています');

  // ── A. 5問目: 締め切り（2人の答えだけ → いいセンなし。答えていない人は表に出ない） ──
  await press(H, /^次の問題へ/);
  await pick(H, [A, B], code, 5);
  await B.page.fill('#answer-input', '555'); // 書きかけのまま締め切られる
  await answerIn(H, 10);
  await answerIn(A, 30);
  await sees([H], '5問目: 2人が答えた', '2人/3人が回答済み');
  await press(H, /^回答を締め切って結果へ$/);
  await result(three, '5問目', { [host]: 10, あお: 30 }, total);

  // ── A. 6問目: 0 と14桁。答えたホストが読み込み直しても、送信済みのまま ──
  await press(H, /^次の問題へ/);
  await pick(H, [A, B], code, 6);
  check('6問目: 締め切られた書きかけは残らない', await B.page.inputValue('#answer-input') === '');
  await answerIn(H, 99999999999999);
  await sees([H], '6問目: 送信済み', '送信済み');
  await H.page.reload();
  await L.gate(H);
  await sees([H], '6問目: 読み込み直しても送信済み', ['第6問', '送信済み', '1人/3人が回答済み']);
  await room(code, '6問目: ホストは、いる', (r) => r.hostConnected === true && r.players[host]?.answer === 99999999999999);
  await answerIn(B, 0);
  await answerIn(A, 42);
  await result(three, '6問目', { [host]: 99999999999999, あお: 42, みみ: 0 }, total);
  await scene('14桁の結果', three);
  // 結果の画面で読み込み直した参加者も、点が残る
  await A.page.reload();
  await L.gate(A);
  await rows(three, '読み込み直しても、点は同じ', '#score-list .score-item', (c) => Object.keys(total).map((n) => `${rankOf(total, n)}位${n}${you(c, n)}${total[n]}pt`));

  // ── A. 終了 → 最終結果 ──
  await press(H, /^ゲームを終了する$/);
  const ended = Date.now();
  const final = async (clients, label) => {
    const best = Math.max(...Object.values(total));
    const win = Object.keys(total).filter((n) => total[n] === best);
    await sees(clients, `${label}: 優勝と点`, ['優勝！', ...win, `${best}pt`], { sel: '#final-winner-block' });
    await hides(clients, `${label}: 優勝でない人は優勝の欄に出ない`, Object.keys(total).filter((n) => !win.includes(n)), { sel: '#final-winner-block' });
    await rows(clients, `${label}: 最終順位`, '#final-ranking .score-item', (c) => Object.keys(total).map((n) => `${rankOf(total, n)}位${n}${you(c, n)}${total[n]}pt`));
  };
  await final(three, '最終結果');
  await scene('最終結果', three);
  await A.page.close(); // 優勝した子が閉じる
  await room(code, '抜けた', (r) => !r.players['あお']);
  await final([H, B], '優勝した子が閉じたあと');
  await press(H, /^もう一度遊ぶ$/);
  await sees([H], 'トップへ戻る', ['ルームを作る（ホスト）', 'ルームに参加する']);
  await hides([B], 'ホストが戻っても、覆いは出ない', 'ホストが一時的に');

  // ── B. ホストは進行だけ ──
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = H.nick = (await L.roomOf(code2)).host;
  check('B 新しいルーム', code2 !== code);
  await sees([H], 'B 前の参加者は残らない', '答える人1人');
  await H.page.click('label.dm-check');
  await sees([H], 'B 進行だけなら、答える人は0人', ['答える人0人', 'ホスト・進行役', '答える人があと3人必要です']);
  const E = await L.newClient('みどり', { viewport: { width: 375, height: 812 } });
  const F = await L.newClient('きいろ', { viewport: { width: 320, height: 640 } });
  D.nick = 'なぎ'; E.nick = '<b>み&'; F.nick = 'きいろきいろきい';
  await L.joinRoom(D, D.nick, code2);
  await L.joinRoom(E, E.nick, code2);
  await sees([H], 'B 答える人2人では足りない', '答える人があと1人必要です');
  check('B ホストを足した3人では始められない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(F, F.nick, code2);
  await sees([D, E, F], 'B 進行役の札', [host2 + 'ホスト・進行役', E.nick, F.nick]);
  await scene('B 待合室', [H, F]);
  asked.length = 0;
  await press(H, /^ゲームを始める$/);
  await pick(H, [D, E, F], code2, 1);
  await sees([H], 'B 進行役の案内', ['みんなが答えを入れています', '0人/3人が回答済み']);
  check('B 進行役に回答欄は出ない', !(await L.visible(H, '#answer-input-area')));
  const total2 = { [D.nick]: 0, [E.nick]: 0, [F.nick]: 0 };
  await answerIn(D, 8);
  // ホストの画面が切れて、戻る
  await H.page.goto('about:blank');
  await sees([D, E, F], 'B ホストが切れたと知らせる', ['ホストが一時的に接続を失いました', '退出する']);
  await scene('B ホストが切れた', [F]);
  await L.open(H);
  await sees([D, E, F], 'B ホストが戻ると、続けられる', '1人/3人が回答済み');
  await hides([D, E, F], 'B 覆いは消える', 'ホストが一時的に', { within: 8000 });
  await sees([H], 'B 進行役の画面に戻る', ['第1問', '1人/3人が回答済み', 'みんなが答えを入れています']);
  check('B 戻っても、進行役に回答欄は出ない', !(await L.visible(H, '#answer-input-area')) && !(await L.visible(H, '#answer-submitted-area')));
  await answerIn(E, 6);
  await answerIn(F, 9);
  await result([H, D, E, F], 'B 1問目', { [D.nick]: 8, [E.nick]: 6, [F.nick]: 9 }, total2);
  await scene('B 結果', [H, F]);
  await press(H, /^次の問題へ/);
  await pick(H, [D, E, F], code2, 2);
  for (const c of [D, E, F]) await c.page.close();
  await sees([H], 'B 答える人がいなくなった', ['0人/0人が回答済み', '答える人がいなくなりました']);
  await press(H, /^ゲームを終了する$/);
  await sees([H], 'B 最終結果は空', '遊んだ人はいませんでした');
  await hides([H], 'B 優勝は出ない', '優勝！');

  // ── A のルームは、終了の30秒後に消える。残った子の順位は、そのまま ──
  await room(code, '終わったルームは消える', (r) => r === null, Math.max(0, ended + 34000 - Date.now()) + 3000);
  await sees([B], 'ルームが消えても、順位を見ていられる', ['最終順位', '優勝！', 'あお']);
  await press(B, /^もう一度遊ぶ$/);
  await sees([B], '残った子もトップへ戻れる', ['ルームを作る（ホスト）', 'ルームに参加する']);
});
