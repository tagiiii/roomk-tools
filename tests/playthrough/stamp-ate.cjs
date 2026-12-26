// スタンプあてゲームを、はじめから終わりまで遊ぶ（ホスト・参加者3人・みんなにみせる画面）
//  A. ホストは進行だけの回: 5回とおして、ちがった数がチームの人数をこえる → 「今回はここまで」
//     （お題のとりかえ・1つ戻す・紙を回す・しめきり・押す人と当てる人の通信切れ・当てる人の代わりに選ぶ）
//  B. もう一回: ホストも遊ぶ・よけいなお題・大きさを変える設定。ちがった数がチームの人数ちょうど → 「クリア！」
//  C. もう一回 → 途中でやめる → 参加者の退出 → 解散
// 期待する値の根拠は apps/stamp-ate/AGENTS.md「ルール」: 当てる人は order の順番、押せる回数は 5・4・3・2・1、
// ちがった数の合計がチームの人数までならクリア。お題は答え合わせまで、押す本人の画面にだけ出る。
// お題・当てる人の順番・絵の並びは抽選なので、ルームから読む。伝わった数は、どの絵にどのお題を置くかから、この検査で数える
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs')('stamp-ate');
const { check, sees, hides, press, scene, room } = L;

// お題の文（ルームには番号だけがある）
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'stamp-ate', 'app.js'), 'utf8');
const TOPICS = Function('return ' + src.match(/const TOPICS = (\[[\s\S]*?\n\]);/)[1])();
const NUM = '①②③④⑤⑥⑦⑧⑨';
const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PAPER = '#sheetBox svg.sa-sheet';

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 667, height: 375 } });
  const W = await L.newClient('見るだけ', { viewport: { width: 1280, height: 720 } });
  const all = [H, A, B, C, W];
  const who = { あお: A, みみ: B, そら: C };
  let code;

  // 紙の上の、見た目の位置（0〜1）でスタンプを押す。n は、押したあとのスタンプの数
  async function stamp(c, name, kind, fx, fy, n) {
    await press(c, new RegExp('^' + kind + '$'), { sel: '#stampPalette button' });
    const paper = c.page.locator(PAPER);
    await paper.scrollIntoViewIfNeeded();
    const box = await paper.boundingBox();
    await paper.click({ position: { x: box.width * fx, y: box.height * fy } });
    return room(code, `${name}のスタンプが${n}こになる`, (r) => (r.game.sheets?.[name]?.s || []).length === n);
  }
  // 絵の見え方: スタンプごとの、紙に対する中心と大きさの割合。押した人の画面と、当てる画面で同じはず
  const look = (c, sel) => c.page.evaluate((s) => {
    const svg = document.querySelector(s);
    if (!svg) return null;
    const p = svg.getBoundingClientRect();
    const f = (v) => Math.round(v * 100) / 100;
    return [...svg.querySelectorAll('.sa-sheet__ink .sa-stamp')].map((n) => { const b = n.getBoundingClientRect(); return [f((b.x + b.width / 2 - p.x) / p.width), f((b.y + b.height / 2 - p.y) / p.height), f(b.width / p.width), f(b.height / p.height)]; });
  }, sel);
  const same = (a, b) => !!a && !!b && a.length === b.length && a.every((s, i) => s.every((v, j) => Math.abs(v - b[i][j]) <= 0.03));
  // いまの画面に、その文字だけの部品が見えているか（お題は「山」のような短い語もあるので、部分一致では見ない）
  const shows = (c, words) => c.page.evaluate((ws) => [...document.querySelectorAll('.sa-screen.active *')].filter((n) => !n.children.length && n.checkVisibility() && ws.includes(n.textContent.trim())).map((n) => n.textContent.trim()), words);
  const done = async (c) => { await press(c, /^完了$/); };

  // 1回ぶんの始まり: 当てる人・お題・押せる回数・見えてはいけないもの
  async function begin(tag, round, order, clients) {
    const captain = order[(round - 1) % order.length];
    const painters = order.filter((n) => n !== captain);
    const r = await room(code, `${tag}: 当てる人は順番どおり`, (x) => x.status === 'stamping' && x.game.round === round && x.game.captain === captain);
    const topics = Object.fromEntries(painters.map((n) => [n, TOPICS[r.game.topics[n]]]));
    check(`${tag}: お題は全員ちがう`, new Set([...Object.values(r.game.topics), ...(r.game.decoys || [])]).size === painters.length + (r.game.decoys || []).length);
    await sees(clients, `${tag}: 何回目・何回まで`, `${round}回目/全5回押せるのは${6 - round}回まで`);
    await sees(who[captain], `${tag}: 当てる人の画面`, ['あなたが当てる番だよ', ...painters.map((n) => n + 'まだ')]);
    for (const n of painters) {
      await sees(who[n], `${tag}: 押す人の画面`, ['あなたのお題' + topics[n], captain + 'さんが当てる番', `あと${6 - round}回押せるよ`]);
      check(`${tag}: 紙はまっさら [${n}]`, (await look(who[n], PAPER))?.length === 0);
    }
    for (const c of clients) {
      const own = painters.find((n) => who[n] === c);
      const seen = await shows(c, painters.filter((n) => n !== own).map((n) => topics[n]));
      check(`${tag}: ほかの人のお題は見えない [${c.label}]`, seen.length === 0, seen);
    }
    return { captain, painters, topics };
  }

  // 当てる番: slots の絵ごとに、置くお題を決めて選ぶ。wrong はちがう答えにする枚数
  async function guess(tag, clients, op, { captain, topics }, wrong, looks) {
    const g = (await room(code, `${tag}: 当てる番になる`, (x) => x.status === 'guessing')).game;
    const slots = g.slots;
    const truth = slots.map((n) => topics[n]);
    const decoys = (g.decoys || []).map((i) => TOPICS[i]);
    const plan = truth.slice();
    if (decoys.length) for (let i = 0; i < wrong; i++) plan[i] = decoys[i];
    else for (let i = 0; i < wrong; i++) plan[i] = truth[(i + 1) % wrong];
    await sees(clients.filter((c) => c !== who[captain]), `${tag}: 当てる人がわかる`, captain + 'さんが当てる番');
    for (const c of clients) {
      const chips = await c.page.locator('#guessChoices .sa-choice__text').allTextContents();
      check(`${tag}: お題の一覧 [${c.label}]`, [...chips].sort().join() === [...truth, ...decoys].sort().join(), chips);
      const txt = (await L.seen(c, '#guessPictures')) || '';
      check(`${tag}: だれの絵かは出ない（自分の絵だけわかる） [${c.label}]`, !Object.keys(who).some((n) => txt.includes(n)) && txt === slots.map((n, i) => NUM[i] + (who[n] === c ? 'あなたの絵' : '') + '？').join(''), txt);
      for (const [i, n] of slots.entries()) {
        const l = await look(c, `#guessPictures .sa-pic:nth-child(${i + 1}) svg.sa-sheet`);
        check(`${tag}: ${n}の絵が、押したとおりに見える [${c.label}]`, same(l, looks[n]), { 見え方: l, 押した人: looks[n] });
      }
    }
    const watchers = clients.filter((c) => c !== who[captain] && c !== H);
    await hides(watchers, `${tag}: 決めるボタンは、当てる人とホストだけ`, 'これで決める');
    check(`${tag}: 全部決めるまで進めない`, await op.page.isDisabled('#btnDecide'));
    await sees(op, `${tag}: はじめは①の絵から`, '①の絵のお題は？');
    for (const [i, t] of plan.entries()) {
      await press(op, new RegExp('^' + rx(t.replace(/\s/g, '')) + '[①-⑨]?$'), { sel: '#guessChoices button' });
      await sees(clients, `${tag}: 選び途中もみんなに見える`, new RegExp(NUM[i] + '(あなたの絵)?' + rx(t)), { sel: '#guessPictures' });
    }
    await scene(tag + ' 当てる', clients);
    await press(op, /^これで決める$/);
    const ok = plan.filter((t, i) => t === truth[i]).length;
    return { slots, plan, truth, ok, total: slots.length };
  }

  async function answer(tag, clients, res, misses, team, resting = []) {
    await sees(clients, `${tag}: 伝わった数と、ここまでのちがった数`, [`${res.total}枚のうち${res.ok}枚伝わったよ`, `ここまでのちがった数${misses}（チームの人数の${team}までならクリア）`]);
    const cards = res.slots.map((n, i) => `${NUM[i]}${n}(あなた)?お題${rx(res.truth[i])}${res.plan[i] === res.truth[i] ? '伝わった' : '当てた答え:' + rx(res.plan[i])}`).join('');
    await sees(clients, `${tag}: 絵ごとの答え合わせ`, new RegExp('^' + cards + '$'), { sel: '#revealPictures' });
    if (resting.length) await sees(clients, `${tag}: 絵のなかった人`, `今回は${resting.join('さん、')}さんの絵はなかったよ。`);
    else await hides(clients, `${tag}: 前の「絵はなかったよ」が残らない`, '絵はなかったよ');
    await hides(clients.filter((c) => c !== H), `${tag}: 進めるボタンはホストだけ`, /(つぎの回へ|結果を見る)/);
    await scene(tag + ' 答え合わせ', clients);
  }

  // ── A. 待合室 ──
  code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  who[host] = H;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await sees(H, 'ホストは進行だけなので、2人ではまだ', [host + 'あなたホスト（進行）', '遊ぶ人2人', '遊ぶ人が3人以上になったら始められます（いま2人）']);
  check('2人では始められない', await H.page.isDisabled('#btnStartGame'));
  await L.joinRoom(C, 'そら', code);
  await sees([H, A, B, C], '待合室に3人が並ぶ', ['遊ぶ人3人', host, 'あお', 'みみ', 'そら']);
  await hides([A, B, C], '設定と始めるボタンはホストだけ', ['はじめる', 'よけいなお題', '自分もプレイヤー']);
  await scene('待合室', [H, A, B, C]);
  await press(H, /^はじめる$/);
  const order = (await room(code, 'はじまる', (r) => r.status === 'stamping')).game.order;
  check('遊ぶ人は3人', [...order].sort().join() === ['あお', 'みみ', 'そら'].sort().join(), order);

  // 途中からは入れない。見るだけの画面はひらける
  await L.open(W, '?room=' + code);
  await W.page.fill('#guestName', 'うみ');
  await press(W, /^参加する$/);
  await sees(W, '途中からは入れないとわかる', 'もうゲームが始まっているよ');
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#watchCode', code);
  await press(W, /^画面をひらく$/);
  await sees(W, '見るだけの画面', ['みんなにみせる画面', 'みんながスタンプを押しています']);

  // ── A. 5回とおす ──
  const history = [];
  let misses = 0;
  for (let r = 1; r <= 5; r++) {
    const tag = `A${r}回目`;
    const turn = await begin(tag, r, order, all);
    const [p, q] = turn.painters;
    const [P, Q] = [who[p], who[q]];
    if (r === 1) {
      await press(P, /^ほかのお題にする$/);
      const old = turn.topics[p];
      const x = await room(code, 'お題がかわる', (y) => TOPICS[y.game.topics[p]] !== old);
      turn.topics[p] = TOPICS[x.game.topics[p]];
      await sees(P, 'かわったお題が出る', 'あなたのお題' + turn.topics[p]);
      check('ほかの人のお題とは重ならない', turn.topics[p] !== turn.topics[q]);
      const s = (await stamp(P, p, '赤い丸', 0.25, 0.7, 1)).game.sheets[p].s[0];
      check('押した所にスタンプが付く', Math.abs(s.x - 150) <= 12 && Math.abs(s.y - 560) <= 12, s);
      await hides(P, '押したあとは、お題を変えられない', 'ほかのお題にする');
      await stamp(P, p, '黄色い長方形', 0.6, 0.3, 2);
      await press(P, /^1つ戻す$/);
      await sees(P, '1つ戻すと、押せる回数も戻る', 'あと4回押せるよ');
      await press(P, /^紙を回す$/);
      await room(code, '紙が回る', (y) => y.game.sheets[p].o === 1);
      await press(P, /^スタンプの向きを回す$/);
      await stamp(P, p, '緑の三角', 0.2, 0.3, 2);
      await P.page.waitForFunction((x) => document.querySelectorAll(x + ' .sa-sheet__ink .sa-stamp').length === 2, PAPER);
      const turned = await P.page.evaluate((x) => ['#stampPalette .is-selected .sa-stamp', x + ' .sa-sheet__ink .sa-stamp:last-child'].map((q) => { const m = document.querySelector(q).getScreenCTM(); return (Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) + 360) % 360; }), PAPER);
      check('紙を回してあっても、下の見本と同じ向きで付く', turned[0] === 45 && turned[1] === 45, turned);
      await sees([H, W], '押した数だけわかる', p + '押している（2/5）');
    } else await stamp(P, p, '青い四角', 0.4, 0.4, 1);
    const looks = {};
    let resting = [];
    if (r === 3) {
      // みんなそろわないので、ホストがしめきる。押していない人の絵は出ない
      looks[p] = await look(P, PAPER);
      await hides(all.filter((c) => c !== H), 'しめきるのはホストだけ', 'しめきる');
      await press(H, /^しめきる$/);
      resting = [q];
    } else {
      await stamp(Q, q, '緑の三角', 0.7, 0.6, 1);
      if (r === 2) {
        // 押す人の通信が切れても、絵は残り、戻って続きから押せる
        const before = await look(Q, PAPER);
        await Q.page.goto('about:blank');
        await sees(H, '押す人の通信が切れたとわかる', [q + 'さんの接続が切れています', '「しめきる」で今ある絵のまま']);
        await L.open(Q);
        await sees(Q, '戻ると、自分のお題と残りの回数', ['あなたのお題' + turn.topics[q], 'あと3回押せるよ']);
        check('戻っても、押した絵が残っている', same(await look(Q, PAPER), before));
        await hides(H, '戻ったら、案内は消える', '接続が切れています', { within: 8000 });
      }
      if (r === 5) {
        await sees(Q, '5回目は1回だけ', 'もう押せないよ');
        await Q.page.locator(PAPER).click({ position: { x: 20, y: 20 } }); // 付いてしまうと、当てる番の絵がちがって見える
      }
      looks[p] = await look(P, PAPER);
      looks[q] = await look(Q, PAPER);
      if (r === 1) await scene(tag + ' 押す', all);
      await done(Q);
      await sees(Q, '完了したとわかる', '完了したよ。みんなを待っています。');
      if (r === 2) {
        await press(Q, /^なおす$/);
        await stamp(Q, q, '赤い丸', 0.3, 0.2, 2);
        looks[q] = await look(Q, PAPER);
        await done(Q);
      }
      await sees([H, W, who[turn.captain]], '進み具合', q + '完了');
      await done(P);
    }
    // 4回目は、当てる人の通信が切れて、ホストが代わりに選ぶ
    const cap = who[turn.captain];
    let on = all;
    let op = cap;
    if (r === 4) {
      await room(code, '当てる番になる', (y) => y.status === 'guessing');
      await cap.page.goto('about:blank');
      on = all.filter((c) => c !== cap);
      op = H;
      await sees(H, '当てる人の通信が切れたら、代わりに選べるとわかる', `当てる人の${turn.captain}さんの接続が切れています。戻るのを待つか、声やチャットで答えを聞いて代わりに選んでね。`);
      await sees([P, Q, W], '当てる人の通信が切れたとわかる', `${turn.captain}さんの接続が切れています。戻るのを待ってね。`);
    }
    const res = await guess(tag, on, op, turn, r === 2 || r === 4 ? 2 : 0, looks);
    misses += res.total - res.ok;
    history.push(`${r}回目（${6 - r}回まで）当てる人${turn.captain}${res.ok}/${res.total}枚伝わった`);
    if (r === 4) { await L.open(cap); await sees(cap, '戻ると、答え合わせに戻れる', '答え合わせ'); }
    await answer(tag, all, res, misses, 3, resting);
    if (r < 5) await hides(H, '5回目までは「結果を見る」は出ない', '結果を見る');
    await press(H, r === 5 ? /^結果を見る$/ : /^つぎの回へ$/);
  }
  check('A ちがった数は4（3人をこえる）', misses === 4, misses);
  await sees(all, 'A おしまい: チームの人数をこえた', ['今回はここまで', 'ちがった数は合計4。チームの人数（3）をこえちゃった']);
  await sees(all, 'A おしまい: それぞれの回', new RegExp('^' + rx(history.join('')) + '$'), { sel: '#endRounds' });
  await hides([A, B, C, W], 'もう一回はホストだけ', 'もう一回あそぶ');
  await scene('A おしまい', all);

  // ── B. もう一回: ホストも遊ぶ・よけいなお題・大きさ ──
  await press(H, /^もう一回あそぶ$/);
  await sees(all, 'B 待合室に戻る', ['みんながそろうのを待っています', '遊ぶ人3人']);
  await H.page.check('#hostPlays');
  await sees(all, 'B ホストも遊ぶ', ['遊ぶ人4人', 'ホスト（遊ぶ）']);
  await H.page.check('#extraTopics');
  await H.page.check('#stampSizes');
  await room(code, 'B 設定が入る', (r) => r.hostPlays && r.extraTopics && r.stampSizes);
  await press(H, /^はじめる$/);
  const order2 = (await room(code, 'B はじまる', (r) => r.status === 'stamping')).game.order;
  check('B 遊ぶ人は4人', order2.length === 4 && order2.includes(host), order2);
  const history2 = [];
  misses = 0;
  for (let r = 1; r <= 5; r++) {
    const tag = `B${r}回目`;
    const turn = await begin(tag, r, order2, all);
    const looks = {};
    for (const [i, n] of turn.painters.entries()) {
      const c = who[n];
      if (r === 1) await press(c, [/^小さい$/, /^ふつう$/, /^大きい$/][i], { sel: '#sizePicker button' });
      await stamp(c, n, ['赤い丸', '青い四角', '緑の三角'][i], 0.3 + i * 0.15, 0.5, 1);
      looks[n] = await look(c, PAPER);
      if (r === 1 && i === 2) await scene(tag + ' 押す', all);
      await done(c);
    }
    if (r === 1) {
      const w = turn.painters.map((n) => looks[n][0][2]);
      check('B えらんだ大きさで付く（赤い丸は0.6倍、青い四角は1倍、緑の三角は1.5倍）', w[0] < w[1] && w[1] < w[2], w);
    }
    if (r === 1) await sees([W], 'B よけいなお題があるとわかる', 'どの絵のものでもないお題が2つまざっているよ');
    const res = await guess(tag, all, who[turn.captain], turn, [1, 1, 0, 2, 0][r - 1], looks);
    misses += res.total - res.ok;
    history2.push(`${r}回目（${6 - r}回まで）当てる人${turn.captain}${res.ok}/3枚伝わった`);
    await answer(tag, all, res, misses, 4);
    await press(H, r === 5 ? /^結果を見る$/ : /^つぎの回へ$/);
  }
  await sees(all, 'B おしまい: チームの人数ちょうどはクリア', ['クリア！', 'ちがった数は合計4。チームの人数（4）までに収まったよ']);
  await sees(all, 'B おしまい: 今回の回だけが並ぶ', new RegExp('^' + rx(history2.join('')) + '$'), { sel: '#endRounds' });

  // ── C. 途中でやめる → 退出 → 解散 ──
  await press(H, /^もう一回あそぶ$/);
  await sees(all, 'C 待合室に戻る', '遊ぶ人4人');
  check('C 設定は残る', await H.page.isChecked('#hostPlays') && await H.page.isChecked('#extraTopics') && await H.page.isChecked('#stampSizes'));
  await press(H, /^はじめる$/);
  await sees(all, 'C 1回目から', '1回目/全5回');
  await hides(all.filter((c) => c !== H), 'C やめるのはホストだけ', 'ゲームをやめて待合室へ戻る');
  await press(H, /^ゲームをやめて待合室へ戻る$/);
  await sees(all, 'C 途中でやめると、待合室に戻る', 'みんながそろうのを待っています');
  await press(B, /^退出する$/);
  await sees(B, 'C 参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await sees([H, A, C, W], 'C 遊ぶ人が1人へる', '遊ぶ人3人');
  await hides([H, A, C, W], 'C 退出した人は並ばない', 'みみ', { sel: '#waitingPlayers' });
  await press(H, /^はじめる$/);
  const last = (await room(code, 'C 残った3人で始まる', (r) => r.status === 'stamping')).game.order;
  check('C 退出した人は順番に入らない', last.length === 3 && !last.includes('みみ'), last);
  await press(H, /^ルームを閉じる$/);
  await room(code, 'ホストが閉じると、ルームは消える', (r) => r === null);
  await sees([A, C], '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームを作る']);
  await sees(W, '見るだけの画面にも知らせる', 'このルームは閉じられました');
});
