// たとえグランプリを、はじめから終わりまで遊ぶ（ホスト・参加者3人）
//  A. ホストも遊ぶ: 待合室 → 1回目（単独トップ）→ 2回目（出さない人・投票しない人・同率トップ）→ 3回目（回答が1つだけ・読み直し）→ 最終結果（優勝が2人）→ 優勝した人が閉じる → 30秒後にルームが消える
//  B. ホストは進行だけ: 1回 → 結果の画面で1人が抜ける → ホストの通信が切れているあいだに1人が退出 → 遊ぶ人がいなくなって終了
// 点と順位は apps/tatoe-gp/AGENTS.md「投票と得点」（1票 +10・単独トップだけ +10・同じ点は同じ順位）から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('tatoe-gp');
const { check, sleep, sees, hides, press, scene, room } = L;

// 画面から読んだ値が want と同じになるまで待つ
async function same(c, label, read, want, timeout = 8000) {
  const until = Date.now() + timeout, w = JSON.stringify(want);
  let got;
  do { got = JSON.stringify(await c.page.evaluate(read).catch(() => null)); if (got === w) break; await sleep(60); } while (Date.now() < until);
  check(`${label} [${c.label}]`, got === w, { got, want: w });
}
const readScores = () => [...document.querySelectorAll('.tg-score-item')].filter((x) => x.checkVisibility()).map((x) => ['rank', 'name', 'pts'].map((k) => x.querySelector('.tg-score-' + k).textContent.replace('（あなた）', '')).join(' '));
const readResults = () => [...document.querySelectorAll('.tg-result-item')].filter((x) => x.checkVisibility()).map((x) => ['.tg-result-rank', '.tg-result-answer', '.tg-result-meta', '.tg-vote-count', '.tg-delta'].map((k) => x.querySelector(k).textContent.trim().replace('（あなた）', '')).join(' '));
const readAnswers = () => [...document.querySelectorAll('.tg-vote-answer')].filter((x) => x.checkVisibility()).map((x) => x.textContent);
// 点の多い順。同じ点は同じ順位で、名前の順
const ranking = (scores) => Object.entries(scores).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([n, v]) => `${Object.values(scores).filter((x) => x > v).length + 1}位 ${n} ${v}pt`);

L.main(async () => {
  let H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら');
  const used = {}; // これまでに選んだお題（ルームごと）

  // 1回分。who: いまいる遊ぶ人 → 画面、text: 書くたとえ（null は書きかけのまま出さない）、vote: だれのに入れるか（null は投票しない）、holding: [押している途中の人, そのとき票を入れる人]
  async function round({ t, code, no, who, moderator, text, vote, scores, afterPick, holding, shoot }) {
    const names = Object.keys(who), all = [...new Set([H, ...Object.values(who)])], guests = all.filter((c) => c !== H);
    // お題選び
    const themes = (await room(code, `${t}: お題選びになる`, (x) => x?.status === 'selecting')).pendingThemes.map((x) => x.t);
    await sees(H, `${t}: ホストは3つから選ぶ`, ['お題を選ぼう', ...themes.map((x) => `「${x}」って、たとえるなら？`)]);
    await sees(guests, `${t}: 参加者は待つ`, 'ホストがお題を選んでいます…');
    await hides(guests, `${t}: 選ぶ前のお題は、参加者に出ない`, themes);
    used[code] = used[code] || [];
    check(`${t}: 前に遊んだお題は出ない`, new Set(themes).size === 3 && !themes.some((x) => used[code].includes(x)), themes);
    const theme = themes[no % 3];
    used[code].push(theme);
    await press(H, null, { sel: `.tg-theme-choice:nth-child(${(no % 3) + 1})` });

    // 回答
    await sees(all, `${t}: お題`, [`第${no}ラウンド`, `「${theme}」って、たとえるなら？`, `0人/${names.length}人が回答済み`]);
    if (moderator) {
      await sees(H, `${t}: 進行役の案内`, '進行役です。みんなの回答を待っています');
      check(`${t}: 進行役に回答欄は出ない`, !(await L.visible(H, '#answer-input')));
    }
    if (afterPick) await afterPick();
    const sent = {};
    for (const n of [...names].sort((a, b) => !text[a] - !text[b])) { // 出さない人は、あとで
      const c = who[n];
      check(`${t}: 前の書きかけは残らない [${n}]`, await c.page.inputValue('#answer-input') === '');
      if (!text[n]) { await c.page.fill('#answer-input', 'かきかけのたとえ'); continue; }
      await c.page.fill('#answer-input', text[n]);
      await press(c, /^回答を送信$/);
      sent[n] = text[n];
      if (Object.keys(sent).length === names.length) break; // 全員そろうと、自動で投票へ
      await sees(c, `${t}: 送ったとわかる`, '送信済み');
      await sees(all, `${t}: 回答した人数`, `${Object.keys(sent).length}人/${names.length}人が回答済み`);
      await hides(all.filter((x) => x !== c), `${t}: 中身は、まだ見えない`, sent[n]);
    }
    const missing = names.filter((n) => !sent[n]).length;
    if (missing) {
      await sees(H, `${t}: 締め切りの案内`, `未回答の${missing}人は回答なしとして進めます`);
      await hides(guests, `${t}: 締め切るのはホストだけ`, '締め切って');
      await press(H, /^回答を締め切って投票へ$/);
    }

    // 投票
    const order = (await room(code, `${t}: 投票になる`, (x) => x?.status === 'voting')).answerOrder;
    check(`${t}: 出した回答だけがならぶ`, [...order].sort().join() === Object.keys(sent).sort().join(), order);
    for (const c of all) await same(c, `${t}: みんな同じならび`, readAnswers, order.map((n) => sent[n]));
    await hides(all, `${t}: だれの回答かは出ない`, names, { sel: '.screen.active' });
    if (moderator) await hides(H, `${t}: 進行役は投票しない`, 'この回答に投票');
    if (shoot) await scene(`${t}の投票`, all);
    const voters = names.filter((n) => Object.keys(sent).some((x) => x !== n)); // 投票先がない人は待たない
    const votes = {};
    if (holding) { // ほかの人の票が届いた瞬間に、指でボタンを押している人
      const [slow, quick] = holding, page = who[slow].page;
      const btn = page.locator(`#vote-list > :nth-child(${order.indexOf(vote[slow]) + 1}) button`);
      await btn.scrollIntoViewIfNeeded();
      const b = await btn.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await press(who[quick], /^この回答に投票$/, { sel: `#vote-list > :nth-child(${order.indexOf(vote[quick]) + 1}) button` });
      votes[quick] = vote[quick];
      await sees(who[slow], `${t}: 押しているあいだに、1票届く`, `1人/${voters.length}人が投票済み`);
      await page.mouse.up();
      await sleep(700);
      const got = (await L.roomOf(code)).players[slow].vote;
      check(`${t}: ほかの人の票が届いても、押している途中の投票が入る`, got === vote[slow], { got });
      if (got) votes[slow] = got;
    }
    for (const n of voters) {
      const c = who[n];
      if (votes[n]) continue;
      if (sent[n]) {
        await sees(c, `${t}: 自分の回答がわかる`, `回答${order.indexOf(n) + 1}あなた`, { sel: '#vote-list' });
        check(`${t}: 自分には投票できない [${n}]`, await c.page.isDisabled(`#vote-list > :nth-child(${order.indexOf(n) + 1}) button`));
      }
      if (!vote[n]) continue;
      await press(c, /^この回答に投票$/, { sel: `#vote-list > :nth-child(${order.indexOf(vote[n]) + 1}) button` });
      votes[n] = vote[n];
      if (Object.keys(votes).length === voters.length) break; // 全員そろうと、自動で結果へ
      await sees(c, `${t}: 投票したとわかる`, '投票済みほかの人の投票を待っています');
      await sees(all, `${t}: 投票した人数`, `${Object.keys(votes).length}人/${voters.length}人が投票済み`);
    }
    const quiet = voters.length - Object.keys(votes).length;
    if (quiet) {
      await sees(H, `${t}: 投票の締め切りの案内`, `未投票の${quiet}人は0票として進めます`);
      await hides(guests, `${t}: 投票を締め切るのはホストだけ`, '締め切って');
      for (const c of guests) await c.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); // 下まで送って、迷っているところ
      await press(H, /^投票を締め切って結果へ$/);
    }

    // 結果
    const count = Object.fromEntries(order.map((n) => [n, Object.values(votes).filter((x) => x === n).length]));
    const max = Math.max(...Object.values(count)), top = order.filter((n) => count[n] === max);
    const grand = max > 0 && top.length === 1 ? top[0] : null;
    const gain = (n) => count[n] * 10 + (n === grand ? 10 : 0);
    for (const n of names) scores[n] = (scores[n] || 0) + (sent[n] ? gain(n) : 0);
    const lines = [...order].sort((a, b) => count[b] - count[a] || order.indexOf(a) - order.indexOf(b))
      .map((n) => `${order.filter((x) => count[x] > count[n]).length + 1}位 ${sent[n]} ${n}${n === grand ? ' ・ グランプリ' : ''} ${count[n]}票 ${gain(n) ? `+${gain(n)}pt` : '±0pt'}`);
    await sees(all, `${t}: 結果の文`, ['結果発表！', `お題:「${theme}」`, grand ? `${grand}さんがグランプリ！${max}票+ボーナス10pt` : max ? `同率トップが${top.length}人いたため` : '今回は全員0票でした']);
    for (const c of guests) check(`${t}: 結果は、画面の先頭から見える [${c.label}]`, await c.page.evaluate(() => document.querySelector('#screen-result h2').getBoundingClientRect().top >= 0), await c.page.evaluate(() => window.scrollY));
    for (const c of all) {
      await same(c, `${t}: 回答した人・票・加点`, readResults, lines);
      await same(c, `${t}: 合計の点と順位`, readScores, ranking(scores));
    }
    await hides(guests, `${t}: 進めるボタンはホストだけ`, ['次のラウンドへ', 'ゲームを終了する']);
    if (shoot) await scene(`${t}の結果`, all);
    return lines;
  }

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, 'A 1人のあいだは、あと2人とわかる', [code, '遊ぶ人1人', '遊ぶ人があと2人必要です']);
  check('A 1人では始められない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(C, 'そら', code);
  await sees([H, A, B, C], 'A 待合室に4人が並ぶ', [host + 'ホスト', 'あお', 'みみ', 'そら']);
  await sees(H, 'A 遊ぶ人は4人', '遊ぶ人4人');
  await hides([A, B, C], 'A 始めるボタンと設定はホストだけ', ['コードをコピー', '自分もプレイヤーとして']);
  await scene('A待合室', [H, A, B, C]);
  await press(H, /^ゲームを始める$/);

  // ── A. 3回 ──
  const who = { [host]: H, あお: A, みみ: B, そら: C }, scores = {};
  await round({
    t: 'A 1回目', code, no: 1, who, scores, shoot: true, holding: ['あお', 'そら'],
    text: { [host]: 'ふとんがにげだすくらい', あお: '<b>こおりのうえ</b>でダンス', みみ: 'ポケットのなかの大きなクジラがくしゃみをしたときのようす！！', そら: 'ひるねのつづき' },
    vote: { [host]: 'あお', あお: host, みみ: 'あお', そら: 'あお' },
  });
  await press(H, /^次のラウンドへ/);
  await round({
    t: 'A 2回目', code, no: 2, who, scores,
    text: { [host]: null, あお: 'まるいつきがふたつならんでいるようなきもち', みみ: 'しかくいかぜがほっぺたをとおりすぎるかんじ', そら: null },
    vote: { [host]: null, あお: 'みみ', みみ: null, そら: 'あお' },
  });
  await press(H, /^次のラウンドへ/);
  await round({
    t: 'A 3回目', code, no: 3, who, scores,
    text: { [host]: null, あお: null, みみ: 'ゆめのはしっこ', そら: null },
    vote: { [host]: 'みみ', あお: 'みみ', そら: 'みみ' },
    afterPick: async () => { // みみが読み直しても、続きから遊べる（点は、結果でくらべる）
      await L.open(B);
      await sees(B, 'A 3回目: 読み直しても、続きから', ['第3ラウンド', '0人/4人が回答済み']);
      await sees([H, A, C], 'A 3回目: 読み直した人も数える', '0人/4人が回答済み');
    },
  });

  // ── A. 最終結果 ──
  await press(H, /^ゲームを終了する$/);
  const best = Math.max(...Object.values(scores));
  const winners = Object.keys(scores).filter((n) => scores[n] === best);
  check('A 優勝が2人になる遊び方をした', winners.length === 2, scores);
  const final = async (cs, label) => {
    await sees(cs, `${label}: 優勝`, new RegExp(`優勝！(${winners.join('、')}|${[...winners].reverse().join('、')})${best}pt`));
    for (const c of cs) await same(c, `${label}: 順位`, readScores, ranking(scores));
  };
  await final([H, A, B, C], 'A 最終結果');
  await scene('A最終結果', [H, A, B, C]);
  await B.page.goto('about:blank'); // 優勝した人が閉じる
  await sleep(600);
  await final([H, A, C], 'A 優勝した人が閉じても、変わらない');
  await press(H, /^もう一度遊ぶ$/);
  await sees(H, 'A ホストは、トップへもどる', 'ルームに参加する');
  await sleep(300);
  await final([A, C], 'A ホストがもどっても、結果は残る');
  await press(A, /^もう一度遊ぶ$/);
  const endAt = Date.now();

  // ── B. ホストは進行だけ ──（そらの画面は、最終結果のまま開いておく）
  const D = await L.newClient('くも');
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await H.page.click('.tg-check');
  await L.joinRoom(A, 'あお', code2);
  await L.joinRoom(B, 'みみ', code2);
  await sees(H, 'B 進行役は遊ぶ人に数えない', ['遊ぶ人2人', '遊ぶ人があと1人必要です']);
  await L.joinRoom(D, 'くも', code2);
  await sees([H, A, B, D], 'B 進行役の札', host2 + 'ホスト進行役');
  await press(H, /^ゲームを始める$/);
  const who2 = { あお: A, みみ: B, くも: D }, scores2 = {};
  const lines = await round({
    t: 'B 1回目', code: code2, no: 1, who: who2, moderator: true, scores: scores2, shoot: true,
    text: { あお: 'あまいかみなり', みみ: 'すっぱいにじ', くも: 'やわらかいいし' },
    vote: { あお: 'くも', みみ: 'くも', くも: 'あお' },
  });
  await D.page.goto('about:blank'); // グランプリの人が、結果の画面で抜ける
  delete scores2.くも;
  for (const c of [H, A, B]) {
    await same(c, 'B 抜けた人は、いまの点から消える', readScores, ranking(scores2));
    await same(c, 'B だれかが抜けても、この回の結果は変わらない', readResults, lines);
  }
  await press(H, /^次のラウンドへ/);
  await press(H, null, { sel: '.tg-theme-choice' });
  await sees([H, A, B], 'B 2回目は2人で', ['第2ラウンド', '0人/2人が回答済み']);
  await H.page.goto('about:blank');
  await sees([A, B], 'B ホストが切れたとわかる', 'ホストが一時的に接続を失いました');
  await press(A, /^退出する$/);
  await sees(A, 'B 待たずに退出できる', 'ルームに参加する');
  await L.open(H); // 開き直すと、同じ所へもどる
  await sees([H, B], 'B ホストがもどると、続きから', ['第2ラウンド', '0人/1人が回答済み']);
  await hides(B, 'B 切れた知らせは消える', 'ホストが一時的に', { within: 8000 });
  await B.page.goto('about:blank');
  await sees(H, 'B 遊ぶ人がいなくなったとわかる', '遊ぶ人がいなくなりました');
  await press(H, /^ゲームを終了する$/);
  await sees(H, 'B 優勝の欄は出ない', '遊んだ人はいませんでした');
  await hides(H, 'B 優勝の欄は出ない', '優勝');

  await room(code, 'A 終わったルームは、30秒で消える', (r) => r === null, Math.max(3000, endAt + 36000 - Date.now()));
  await final([C], 'A ルームが消えても、結果は残る');
});
