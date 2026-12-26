// うそつき辞書を、はじめから終わりまで遊ぶ（ホスト・参加者3人・みんなにみせる画面）
//  A. ホストは進行だけ: 待合室 → 1回目（意味を知ってる → ことばを変える → 全員が書いて投票）→ 2回目（出さない人・投票しない人・読み直し）→ 3回目（書いた人が抜ける）→ おしまい → 30秒後にルームが消える
//  B. ホストも遊ぶ: 1回 → ホストの通信が切れているあいだに1人が退出 → 遊ぶ人が足りなくなって、おわる
//  C. 待合室でルームを閉じる
// 点は apps/uso-jisho/AGENTS.md「得点ルール」（本物に投票 +2・自分のうそに1票 +1）から、この検査の中で別に計算してくらべる
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs')('uso-jisho');
const { check, sleep, sees, hides, press, scene, room } = L;

// お題の一覧（データだけ）。文は「前 + 穴 + 後」
const src = fs.readFileSync(path.join(__dirname, '../../apps/uso-jisho/index.html'), 'utf8');
const WORDS = new Function('return ' + src.match(/const WORDS = (\[[\s\S]*?\n\s*\]);/)[1])();
const tight = (s) => s.replace(/\s+/g, '');
const full = (w, fill) => tight((w.pre || '') + fill + w.post);
const NUM = '①②③④⑤⑥⑦⑧⑨⑩';

// 画面から読んだ値が want と同じになるまで待つ
async function same(c, label, read, want, timeout = 8000) {
  const until = Date.now() + timeout, w = JSON.stringify(want);
  let got;
  do { got = JSON.stringify(await c.page.evaluate(read).catch(() => null)); if (got === w) break; await sleep(60); } while (Date.now() < until);
  check(`${label} [${c.label}]`, got === w, { got, want: w });
}
const readScores = () => [...document.querySelectorAll('.uj-score')].filter((x) => x.checkVisibility()).map((x) => [x.querySelector('.uj-score__name').textContent.replace('（あなた）', ''), x.querySelector('.uj-score__delta')?.textContent || '', x.querySelector('.uj-score__pts').textContent].join(' ')).sort();
const readCards = () => [...document.querySelectorAll('.uj-choice')].filter((x) => x.checkVisibility()).map((x) => [x.querySelector('.uj-choice__num').textContent, x.querySelector('.uj-choice__text').textContent.replace(/\s+/g, '')].join(' '));
const readDone = () => [...document.querySelectorAll('.uj-chip')].filter((x) => x.checkVisibility()).map((x) => x.textContent.replace(/check_circle|edit/, '').trim() + (x.classList.contains('is-done') ? '○' : '')).sort();

L.main(async () => {
  let H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら');
  const W = await L.newClient('みせる画面', { viewport: { width: 1280, height: 720 } });
  const said = [];
  for (const c of [H, A]) c.page.on('dialog', (d) => said.push(c.label + ':' + d.message()));

  // 1ラウンド。who: いまいる遊ぶ人 → 画面、text: 書くことば（null は出さない）、vote: だれのうそに入れるか（'本物'／null は投票しない）、afterWrite・afterVote: 途中ですること
  async function round({ t, code, no, who, moderator, watch = [], text, vote, scores, afterWrite, afterVote, shoot }) {
    const everyone = () => [...new Set([H, ...Object.values(who)])];
    const r = await room(code, `${t}: 書く場面になる`, (x) => x?.status === 'writing' && x.round === no);
    const w = WORDS[r.wordIndex];
    const secret = [full(w, w.fill), ...(((w.pre || '') + w.post + w.word + w.kana).includes(w.fill) ? [] : [w.fill])];
    await sees([...everyone(), ...watch], `${t}: お題と、穴のあいた文`, [`第${no}ラウンド`, w.kana + w.word, full(w, '？？？')]);
    if (moderator) {
      await press(H, /^本当の意味（タップで見る）$/);
      await sees(H, `${t}: 進行役は本当の意味を見られる`, full(w, w.fill));
      check(`${t}: 進行役に書く欄は出ない`, !(await L.visible(H, '#entry-input')));
    } else await hides(H, `${t}: 遊ぶホストに本当の意味は出ない`, [...secret, '本当の意味']);
    await hides([...Object.values(who), ...watch], `${t}: 本当の意味は出ない`, [...secret, '本当の意味（']);
    const names = Object.keys(who), sent = {};
    for (const n of names) {
      check(`${t}: 前の書きかけは残らない [${n}]`, await who[n].page.inputValue('#entry-input') === '');
      if (!text[n]) continue;
      await who[n].page.fill('#entry-input', text[n]);
      sent[n] = text[n].replace(/[。、]+$/, ''); // 文のおわりの「。」「、」は、文がこわれないように取る
      await sees(who[n], `${t}: できあがりの文`, full(w, sent[n]));
      await press(who[n], /^だす$/);
      await sees(who[n], `${t}: 出したとわかる`, 'だしました');
      const chips = names.map((x) => x + (sent[x] ? '○' : '')).sort();
      for (const c of [...everyone(), ...watch]) await same(c, `${t}: かき終わった人`, readDone, chips);
      await hides([...everyone().filter((c) => c !== who[n]), ...watch], `${t}: 書いた中身は、まだ見えない`, sent[n]);
    }
    if (afterWrite) await afterWrite();
    await hides([...everyone().filter((c) => c !== H), ...watch], `${t}: 進めるボタンはホストだけ`, ['投票にすすむ', '先にすすむ']);
    await press(H, names.every((n) => sent[n]) ? /^投票にすすむ$/ : /^先にすすむ$/);

    // 投票
    const choices = (await room(code, `${t}: 投票の場面になる`, (x) => x?.status === 'voting')).choices;
    const real = choices.findIndex((x) => x.text === w.fill && !x.author);
    check(`${t}: 本物が1つと、出したうそが全部ならぶ`, real >= 0 && choices.length === Object.keys(sent).length + 1 && Object.entries(sent).every(([n, x]) => choices.some((y) => y.author === n && y.text === x)), choices);
    const cards = choices.map((x, i) => `${NUM[i]} ${full(w, x.text)}`);
    for (const c of [...everyone(), ...watch]) await same(c, `${t}: みんな同じならび`, readCards, cards);
    await hides([...everyone(), ...watch], `${t}: 投票中は、だれのうそか・どれが本物かは出ない`, [/さんのうそ/, 'あてた人', '投票:', /ポイント(?!を出)/]);
    if (moderator) await hides(H, `${t}: 進行役は投票しない`, '投票する');
    if (shoot) await scene(`${t}の投票`, [...everyone(), ...watch]);
    const live = Object.keys(who), votes = {};
    for (const n of live) {
      if (sent[n]) await sees(who[n], `${t}: 自分のには投票できない`, 'じぶんのには投票できません', { sel: '#voting-list' });
      if (!vote[n]) continue;
      const at = vote[n] === '本物' ? real : choices.findIndex((x) => x.author === vote[n]);
      votes[n] = at;
      await press(who[n], /^投票する$/, { sel: `#voting-list > :nth-child(${at + 1}) button` });
      await sees(who[n], `${t}: 投票したとわかる`, [`${NUM[at]}投票した`], { sel: '#voting-list' });
      await sees([...everyone(), ...watch], `${t}: 投票した人数`, `${Object.keys(votes).length}人/${live.length}人が投票済み`);
      await hides(watch, `${t}: だれが投票したかは、みせる画面に出ない`, live);
    }
    if (afterVote) await afterVote();
    await hides([...everyone().filter((c) => c !== H), ...watch], `${t}: 結果をみるはホストだけ`, ['結果をみる', '先にすすむ']);
    await press(H, live.every((n) => vote[n]) ? /^結果をみる$/ : /^先にすすむ$/);

    // 結果
    const gain = Object.fromEntries(live.map((n) => [n, (vote[n] === '本物' ? 2 : 0) + live.filter((x) => vote[x] === n).length]));
    for (const n of live) scores[n] = (scores[n] || 0) + gain[n];
    await sees([...everyone(), ...watch], `${t}: 本物の意味`, ['本物の意味はこれ' + w.kana + w.word + full(w, w.fill)]);
    const rows = live.map((n) => `${n} ${gain[n] ? '+' + gain[n] : ''} ${scores[n]}ポイント`).sort();
    for (const c of [...everyone(), ...watch]) {
      const txt = (await L.seen(c)) || '';
      check(`${t}: 答え合わせ（だれのうそか・だれが投票したか） [${c.label}]`, choices.every((x, i) => {
        const by = live.filter((n) => votes[n] === i).sort();
        const head = NUM[i] + (i === real ? '本物' : x.author + 'さんのうそ') + full(w, x.text);
        if (!by.length) return txt.includes(head + '投票なし');
        const got = txt.split(head)[1]?.match(/^投票:(.+?)・(.+?ポイント)/);
        return got && got[1].split('、').sort().join() === by.join() && got[2] === (i === real ? 'あてた人+2ポイント' : `${x.author}さん+${by.length}ポイント`);
      }), txt.slice(0, 500));
      await same(c, `${t}: 点`, readScores, rows);
    }
    await hides([...everyone().filter((c) => c !== H), ...watch], `${t}: つぎへはホストだけ`, ['つぎへ', /おわる/]);
    if (shoot) await scene(`${t}の結果`, [...everyone(), ...watch]);
  }

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, 'A 進行役のホストは、遊ぶ人に数えない', [code, host + '（あなた）ホスト進行役', '遊ぶ人0人', 'あと2人必要です']);
  check('A 1人では始められない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(C, 'そら', code);
  await press(C, /^退出する$/);
  await sees(C, 'A 待合室で退出できる', 'ルームに参加する');
  await sees(H, 'A 抜けた人は数えない', ['遊ぶ人1人', 'あと1人必要です']);
  await hides([H, A], 'A 抜けた人は一覧から消える', 'そら');
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(C, 'そら', code);
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#spectate-code', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await sees([H, A, B, C, W], 'A 待合室に4人が並ぶ', [host, 'あお', 'みみ', 'そら']);
  await sees([H, W], 'A 遊ぶ人は3人', [code, '遊ぶ人3人']);
  await hides([A, B, C, W], 'A 始めるボタンはホストだけ', ['設定', 'ルームを閉じる', '自分もプレイヤーとして']);
  await scene('A待合室', [H, A, B, C, W]);
  await press(H, /^はじめる$/);

  // ── A. 1回目: 意味を知ってる → ことばを変える ──
  const who = { あお: A, みみ: B, そら: C }, scores = {};
  const old = await room(code, 'A 書く場面になる', (r) => r.status === 'writing');
  await press(B, /^意味を知ってる$/);
  await sees(B, 'A 知ってると伝わったとわかる', ['ホストに伝えました', '取り消す']);
  await sees([H, W], 'A 知ってる人がわかる', '意味を知ってる人：みみ');
  await hides([A, C], 'A ほかの参加者には、知ってる人は出ない', '意味を知ってる人');
  await A.page.fill('#entry-input', 'はやく出したこたえ');
  await press(A, /^だす$/);
  await sees(A, 'A 早く出した人', 'だしました');
  await C.page.fill('#entry-input', 'かきかけ');
  for (const c of [H, W]) await same(c, 'A 1人だけ出した', readDone, ['あお○', 'みみ', 'そら'].sort());
  await press(H, /^ことばを変える$/);
  const now = await room(code, 'A お題が変わる', (r) => r.wordIndex !== old.wordIndex);
  check('A 変える前に、答えが消えることを確かめる', said.some((x) => x.startsWith('ホスト:ことばを変えると、もう出た答えは消えます')), said);
  check('A お題を変えても、1回目のまま', now.round === 1);
  await sees([A, B, C], 'A 変わったと知らせる', 'ことばが変わりました');
  await hides([A, B, C, W], 'A 前のお題は残らない', [WORDS[old.wordIndex].word, '意味を知ってる人', 'ホストに伝えました']);
  for (const c of [H, A, W]) await same(c, 'A 前の答えは消える', readDone, ['あお', 'みみ', 'そら'].sort());
  await round({
    t: 'A 1回目', code, no: 1, who, moderator: true, watch: [W], scores, shoot: true,
    text: { あお: 'ぴかぴかの<i>くつ</i>。', みみ: 'ねむたいカエルのうた、', そら: 'あさからばんまでずっとおなじところをぐるぐるまわりつづける' },
    vote: { あお: '本物', みみ: 'あお', そら: 'あお' },
  });
  await press(H, /^つぎへ$/);

  // ── A. 2回目: 出さない人・投票しない人・読み直す人 ──
  await hides([A, B, C, W], 'A 2回目: 前の答えは残らない', ['ぴかぴか', 'ねむたいカエル']);
  await round({
    t: 'A 2回目', code, no: 2, who, moderator: true, watch: [W], scores,
    text: { あお: 'からっぽのはこ', みみ: 'まるいまど', そら: null },
    vote: { あお: null, みみ: '本物', そら: 'みみ' },
    afterVote: async () => { // みみが読み直しても、投票と点が残る
      await L.open(B);
      await sees(B, 'A 2回目: 読み直しても、投票したまま', ['第2ラウンド・投票', '投票した', '2人/3人が投票済み']);
      await sees([H, A, C, W], 'A 2回目: 読み直した人も数える', '2人/3人が投票済み');
    },
  });
  await press(H, /^つぎへ$/);

  // ── A. 3回目: 書いた人が画面を閉じる ──
  await round({
    t: 'A 3回目', code, no: 3, who, moderator: true, watch: [W], scores,
    text: { あお: 'しろいけむり', みみ: 'ちいさなはし', そら: 'なつのゆうがた' },
    vote: { あお: 'そら', みみ: '本物' },
    afterWrite: async () => {
      await C.page.goto('about:blank');
      delete who.そら; delete scores.そら;
      for (const c of [H, A, B, W]) await same(c, 'A 3回目: 抜けた人は待たない', readDone, ['あお○', 'みみ○'].sort());
    },
  });
  await press(H, /^おわる$/);
  const end = Object.entries(scores).map(([n, v]) => `${n}  ${v}ポイント`).sort();
  await sees([H, A, B, W], 'A おしまい', 'おしまい！');
  for (const c of [H, A, B, W]) await same(c, 'A おしまい: 合計の点', readScores, end);
  await scene('Aおしまい', [H, A, B, W]);
  await press(A, /^トップへ戻る$/);
  await sees(A, 'A おしまいから、トップへ', 'ルームに参加する');
  await B.page.goto('about:blank');
  await sleep(500);
  for (const c of [H, W]) await same(c, 'A 閉じた人・もどった人も、点の一覧に残る', readScores, end);
  const endAt = Date.now();
  await press(H, /^トップへ戻る$/);

  // ── B. ホストも遊ぶ ──（A のホストは、おしまいから30秒でルームを片づけるので、そのまま開いておく）
  H = await L.newClient('ホスト2');
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await L.joinRoom(A, 'あお', code2);
  await sees(H, 'B 遊ぶ人は1人', 'あと1人必要です');
  await H.page.click('.uj-check');
  await sees(H, 'B ホストも数える', '遊ぶ人2人');
  await L.joinRoom(B, 'みみ', code2);
  await hides([H, A, B], 'B 進行役の札は出ない', '進行役');
  await press(H, /^はじめる$/);
  const who2 = { [host2]: H, あお: A, みみ: B }, scores2 = {};
  await round({
    t: 'B 1回目', code: code2, no: 1, who: who2, moderator: false, scores: scores2, shoot: true,
    text: { [host2]: 'おおきなゆびわ', あお: 'あまいにおい', みみ: 'とおいまち' },
    vote: { [host2]: 'みみ', あお: host2, みみ: '本物' },
  });
  await press(H, /^つぎへ$/);
  await sees([H, A, B], 'B 2回目がはじまる', '第2ラウンド');
  await H.page.goto('about:blank');
  await sees([A, B], 'B ホストが切れたとわかる', 'ホストが一時的に接続を失いました');
  await press(A, /^退出する$/);
  await sees(A, 'B 待たずに退出できる', 'ルームに参加する');
  await L.open(H); // 開き直すと、同じ所へもどる
  await sees([H, B], 'B ホストがもどると、続きから', '第2ラウンド');
  await hides(B, 'B 切れた知らせは消える', 'ホストが一時的に', { within: 8000 });
  await same(H, 'B 退出した人は待たない', readDone, [host2, 'みみ'].sort());
  await B.page.goto('about:blank');
  await sees(H, 'B 遊ぶ人が足りないとわかる', '遊ぶ人が足りないので、ここで終わりにできるよ');
  await press(H, /^おわる$/);
  await sees(H, 'B 途中でもおしまいにできる', 'おしまい！');
  await same(H, 'B おしまい: 残った人の点', readScores, [`${host2}  ${scores2[host2]}ポイント`]);
  await press(H, /^トップへ戻る$/);

  // ── C. 待合室でルームを閉じる ──
  const code3 = await L.createRoom(H, 'とじる');
  await L.joinRoom(A, 'あお', code3);
  if (!(await H.page.evaluate(() => document.getElementById('room-host-menu').open))) await press(H, /^そのほかの操作$/);
  await press(H, /^ルームを閉じる$/);
  await room(code3, 'C ルームが消える', (r) => r === null);
  await sees([H, A], 'C みんなトップへもどる', 'ルームに参加する');
  check('C 残っていた人に知らせる', said.includes('あお:ホストがルームを閉じました'), said);

  await room(code, 'A おしまいのルームは、30秒で消える', (r) => r === null, Math.max(3000, endAt + 36000 - Date.now()));
  await sees(W, 'A ルームが消えても、みせる画面の点は残る', ['おしまい！', 'ポイント']);
});
