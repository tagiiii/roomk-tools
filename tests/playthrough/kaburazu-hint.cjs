// かぶらずヒントを、はじめから終わりまで遊ぶ（ホスト・参加者3人・みんなにみせる画面）
//  A. ホストも遊ぶ回: 待合室 → 4ラウンド（かぶり・ホストが手で除外・全部かぶってパス・未提出のまま締め切り）→ 最終結果 → もう一度 → 途中でゲーム終了 → 1人抜けてもう一度
//  B. ホストが進行だけの回: 回答者が画面を閉じたら「待たずに進む」→ 閉じた人の未提出で締め切り → 最終結果 → 解散
// かぶり・見えるヒント・正解数は、apps/kaburazu-hint/AGENTS.md「重複判定」「得点」「フェーズ別表示」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('kaburazu-hint');
const { check, sees, hides, press, scene, room } = L;

// 使うヒント。[書く文字, かぶりをくらべるときの形]。形は決まり（全角半角・カタカナ・小さい字・のばす音・空白・大文字）から手で書いた
const HINTS = {
  one: ['ＡＢＣ のなかま', 'abcのなかま'], oneSame: ['abcノナカマー', 'abcのなかま'],
  two: ['ミッケー！', 'みつけ'], twoSame: ['みっけ', 'みつけ'], twoSame2: ['みつけ。', 'みつけ'],
  u1: ['まるくておおきい', 'まるくておおきい'], u2: ['<b>ふとい</b>', '<b>ふとい<b>'], u3: ['とてもなつかしい', 'とてもなつかしい'],
};
// 回ごとのようす。k は、回答者のほかの人が（決まった順に）出すヒント。null は出さない人
const KIND = {
  かぶり: { k: ['one', 'u1', 'oneSame'], answer: 'ok' },
  手で除外: { k: ['u1', 'u2', 'u3'], drop: 1, answer: 'ng' },
  全部かぶり: { k: ['two', 'twoSame', 'twoSame2'], answer: 'pass' },
  未提出: { k: ['u3', null, 'u2'], answer: 'ok' },
};
const visibleOf = (sent, dropped = []) => sent.filter((s) => s.key && !dropped.includes(s.name) && sent.filter((x) => x.key && HINTS[x.key][1] === HINTS[s.key][1]).length === 1);
const marks = (c, sel) => c.page.evaluate((s) => [...document.querySelectorAll(s + ' [role="img"]')].map((x) => x.getAttribute('aria-label')).join(), sel);

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 568 } });
  const C = await L.newClient('そら');
  const W = await L.newClient('みせる画面', { viewport: { width: 1280, height: 720 } });

  // 1ラウンドを、ヒント → 確認 → 回答 → 判定 → 結果まで進める。log に、最終結果とくらべる記録をためる
  async function round({ code, who, host, hostPlays, no, total, kind, tag, watch = [], log, away = [] }) {
    const t = `${tag}${no}回目（${kind}）`;
    const plan = KIND[kind];
    const r = (await room(code, `${t}: ヒントの場面になる`, (x) => x?.status === 'clue-input' && x.round.number === no)).round;
    const word = r.secretWord, guesser = r.guesser, G = who[guesser];
    const names = Object.keys(who);
    const givers = names.filter((n) => n !== guesser && (hostPlays || n !== host));
    const here = names.filter((n) => !away.includes(n)).map((n) => who[n]);
    const others = here.filter((c) => c !== G);
    const outside = [...(here.includes(G) ? [G] : []), ...watch]; // お題を見てはいけない画面
    const head = [`ラウンド${no}/${total}`, `回答者:${guesser}`];

    // ヒント
    await sees([...here, ...watch], `${t}: 回答者と回数`, head);
    await sees(others, `${t}: 回答者のほかはお題が見える`, ['お題' + word], { sel: '#screen-clue' });
    await sees(outside, `${t}: 回答者は待つ`, ['みんながヒントを考えています', `0/${givers.length}人が送信済み`]);
    await hides(outside, `${t}: お題は回答者とみせる画面に出ない`, word);
    if (!hostPlays) check(`${t}: 進行役にヒントの欄は出ない`, !(await L.visible(who[host], '#clue-hint-input')));
    const sent = [];
    for (const [i, n] of givers.entries()) {
      const key = away.includes(n) ? null : plan.k[i], c = who[n];
      sent.push({ name: n, key });
      if (away.includes(n)) continue;
      check(`${t}: 前の回の書きかけ・エラーは残らない [${n}]`, await c.page.inputValue('#clue-hint-input') === '' && !(await L.visible(c, '#clue-error')) , await c.page.inputValue('#clue-hint-input'));
      if (!key) { // 空で送ってしまい、書きかけのまま止まっている子
        await press(c, /^ヒントを送る$/);
        await sees(c, `${t}: 空では送れない`, 'ヒントを入力してください');
        await c.page.fill('#clue-hint-input', 'かきかけ');
        continue;
      }
      await c.page.fill('#clue-hint-input', HINTS[key][0]);
      await press(c, /^ヒントを送る$/);
      if (i < givers.length - 1) {
        await sees(c, `${t}: 送ったとわかる`, 'ヒントを送りました！');
        await sees([...others, ...outside], `${t}: 送った人数`, `${sent.filter((s) => s.key).length}/${givers.length}人が送信済み`);
        await hides([...others.filter((x) => x !== c), ...outside], `${t}: 送った中身は、ほかの人に見えない`, HINTS[key][0]);
      }
    }
    if (sent.some((s) => !s.key)) {
      const off = sent.filter((s) => away.includes(s.name)).map((s) => s.name);
      await sees(who[host], `${t}: 締め切りの案内`, [`未提出の${sent.filter((s) => !s.key).length}人は未提出として進めます`, ...off.map((n) => `${n}さんを待っています（通信が切れています）`)]);
      await hides(here.filter((c) => c !== who[host]), `${t}: 締め切るボタンはホストだけ`, '締め切って');
      await press(who[host], /^ヒントを締め切って確認へ$/);
    }

    // 確認（ホストが回答者の回は、とばす）
    const dropped = [];
    if (guesser !== host) {
      const card = (s) => (s.key ? HINTS[s.key][0] : '（未提出）') + s.name + (!s.key ? '未提出' : visibleOf(sent).includes(s) ? '' : '重複');
      await sees(who[host], `${t}: ホストは、かぶりと未提出がわかる`, sent.map(card), { sel: '#review-hint-list' });
      const wait = [...here.filter((c) => c !== who[host]), ...watch];
      await sees(wait, `${t}: ほかの人は確認を待つ`, 'ホストがヒントを確認しています');
      await hides(wait, `${t}: 確認中のヒントは見えない`, [...sent.filter((s) => s.key).map((s) => HINTS[s.key][0]), 'ヒントを見せる']);
      await hides(outside, `${t}: 確認中もお題は出ない`, word);
      if (plan.drop !== undefined) {
        dropped.push(givers[plan.drop]);
        await press(who[host], null, { sel: `.kbz-hint-card[data-nick="${givers[plan.drop]}"] .kbz-hint-card__toggle`, once: true });
      }
      if (no === 2) await scene(`${tag}ヒントの確認`, [who[host], ...wait]);
      await press(who[host], /^ヒントを見せる$/);
    }

    // 回答
    const vis = visibleOf(sent, dropped), gone = sent.filter((s) => s.key && !vis.includes(s));
    const chips = (list) => list.map((s) => HINTS[s.key][0]);
    if (here.includes(G)) await sees(G, `${t}: 回答の画面`, vis.length ? 'ヒントを見て答えよう！' : '答えを考えよう！');
    await sees(others, `${t}: ほかの人は見守る`, `${guesser}が考え中`);
    await sees(watch, `${t}: みせる画面も見守る`, `${guesser}さんが答えを考えています`);
    for (const c of [...here, ...watch]) {
      const shown = await c.page.evaluate(() => [...document.querySelectorAll('.screen.active .kbz-visible-hint, #screen-spectator .kbz-visible-hint')].filter((x) => x.checkVisibility()).map((x) => x.textContent).sort().join('|'));
      check(`${t}: かぶらなかったヒントだけが見える [${c.label}]`, shown === chips(vis).sort().join('|'), { shown, 期待: chips(vis) });
    }
    // 1つも残らなかったときだけ、ヒントの所にそのことを出す。答えてもパスしてもよいことは、回答者にだけ
    const none = 'ヒントがぜんぶ消えちゃった！', ok2 = '思いついた言葉で答えても、パスしてもOK';
    if (!vis.length) {
      await sees([...here, ...watch], `${t}: ヒントが全部消えたとわかる`, none);
      if (here.includes(G)) await sees(G, `${t}: 答えてもパスしてもよいとわかる`, ok2);
      await hides([...others, ...watch], `${t}: 答え方の一言は、回答者にだけ`, ok2);
      await scene(`${tag}ヒントが全部消えた`, [...here, ...watch]);
    } else await hides([...here, ...watch], `${t}: 残っているときは、消えたとは出ない`, none);
    await hides(outside, `${t}: 回答中もお題は出ない`, word);
    if (no === 1) await scene(`${tag}回答`, [...here, ...watch]);

    let said = null;
    if (here.includes(G)) {
      check(`${t}: 答えの欄は空`, await G.page.inputValue('#answer-input') === '' && !(await L.visible(G, '#answer-error')));
      if (plan.answer === 'close') {
        await G.page.close();
        away.push(guesser);
        await sees(who[host], `${t}: 切れた回答者を待っているとわかる`, [`${guesser}さんを待っています（通信が切れています）`, '待たずに進む']);
        await hides(others.filter((c) => c !== who[host]), `${t}: 待たずに進むはホストだけ`, '待たずに進む');
        await press(who[host], /^待たずに進む$/);
      } else if (plan.answer === 'pass') await press(G, /^パスする$/);
      else {
        said = plan.answer === 'ok' ? word : 'ちがうこたえ';
        await G.page.fill('#answer-input', said);
        await press(G, /^回答する$/);
      }
    }
    const live = names.filter((n) => !away.includes(n)).map((n) => who[n]);
    const ok = plan.answer === 'ok';
    if (said) {
      await sees(who[host], `${t}: ホストが判定する`, ['判定してください', 'お題' + word, '回答' + said]);
      const wait = live.filter((c) => c !== who[host]);
      await sees(wait, `${t}: ほかの人は判定を待つ`, 'ホストが判定中です');
      await sees(watch, `${t}: みせる画面には回答だけ`, ['回答' + said, 'ホストが答えを確認しています']);
      if (!ok) await hides([...wait, ...watch], `${t}: 判定まで、お題は出ない`, [word, '不正解']);
      await press(who[host], ok ? /^正解$/ : /^不正解$/);
    }

    // 結果
    log.push({ no, word, guesser, said, ok });
    const score = `${log.filter((x) => x.ok).length}/${total}問正解`;
    await sees([...live, ...watch], `${t}: 結果`, [...head, (said || 'パス') + 'お題:' + word, score]);
    for (const [c, sel] of [...live.map((c) => [c, '#result-display']), ...watch.map((c) => [c, '#spec-content'])]) check(`${t}: 正解か不正解か [${c.label}]`, await marks(c, sel) === (ok ? '正解' : '不正解'));
    const lines = sent.filter((s) => s.key).map((s) => `${HINTS[s.key][0]}(${s.name})${gone.includes(s) ? '除外' : ''}`);
    const listed = await Promise.all(live.map((c) => L.seen(c, '#result-all-hints')));
    listed.forEach((txt, i) => check(`${t}: みんなのヒントと、消えたヒント [${live[i].label}]`, lines.every((l) => txt.includes(l.replace(/\s/g, ''))) && (txt.match(/除外/g) || []).length === gone.length, { txt, lines }));
    if (watch.length && gone.length) await hides(watch, `${t}: 消えたヒントは、みせる画面に出ない`, [...chips(gone), '除外']);
    await hides([...live.filter((c) => c !== who[host]), ...watch], `${t}: 進めるボタンはホストだけ`, ['次のラウンドへ', 'ゲーム終了']);
    check(`${t}: 最後の回に「次のラウンドへ」は出ない`, (await L.visible(who[host], '#btn-next-round')) === (no < total));
  }

  // 最終結果。order は回答者の順番、log は遊んだ回
  async function final(tag, clients, watch, order, log) {
    const lines = order.map((n, i) => {
      const x = log[i];
      return `ラウンド${i + 1}` + (x ? `${x.word}回答者:${n}/回答:${x.said || 'パス'}` : `未実施回答者:${n}`);
    });
    const want = ['ゲーム終了！', `${log.filter((x) => x.ok).length}/${order.length}問正解`, lines.join('')];
    await sees([...clients, ...watch], `${tag}最終結果: 正解数とふりかえり`, want);
    const icons = log.map((x) => (x.ok ? '正解' : '不正解')).join();
    for (const c of clients) check(`${tag}最終結果: 正解の印 [${c.label}]`, await marks(c, '#final-history') === icons);
    for (const c of watch) check(`${tag}最終結果: 正解の印 [${c.label}]`, await marks(c, '#spec-content') === icons);
    await hides([...clients.slice(1), ...watch], `${tag}最終結果: もう一度はホストだけ`, 'もう一度遊ぶ');
  }

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, 'A 1人のあいだは、あと2人とわかる', ['あと2人で開始できます', code, host + 'ホストあなた']);
  check('A 1人では始められない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(C, 'そら', code);
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#spectate-code', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await sees([H, A, B, C, W], 'A 待合室に4人が並ぶ', [code, host + 'ホスト', 'あお', 'みみ', 'そら']);
  await hides([A, B, C, W], 'A 始めるボタンと設定はホストだけ', ['ゲームを始める', '自分もプレイヤーとして']);
  await press(C, /^退出する$/);
  await sees(C, 'A 待合室で退出できる', ['ルームをつくる', 'ルームに参加する']);
  await sees(H, 'A 抜けた人は数えない', '3人参加中');
  await hides([H, A, B], 'A 抜けた人は一覧から消える', 'そら');
  await L.joinRoom(C, 'そら', code);
  await sees(H, 'A 入り直せる', '4人参加中');
  await scene('A待合室', [H, A, B, C, W]);

  // ── A. 4ラウンド ──
  const who = { [host]: H, あお: A, みみ: B, そら: C };
  await press(H, /^ゲームを始める$/);
  const order = (await room(code, 'A はじまる', (r) => r.status === 'clue-input' && r.turnOrder)).turnOrder;
  check('A 全員が1回ずつ回答者になる', [...order].sort().join() === Object.keys(who).sort().join(), order);
  const rest = ['手で除外', '全部かぶり', '未提出'];
  const log = [];
  for (let no = 1; no <= 4; no++) {
    await round({ code, who, host, hostPlays: true, no, total: 4, kind: order[no - 1] === host ? 'かぶり' : rest.shift(), tag: 'A ', watch: [W], log });
    if (no === 2) await scene('A結果', [H, A, B, C, W]);
    if (no === 4) for (const c of [A, B, C]) await c.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); // 結果を下まで読んでいるところ
    await press(H, no < 4 ? /^次のラウンドへ$/ : /^ゲーム終了$/);
  }
  check('A お題は4回ともちがう', new Set(log.map((x) => x.word)).size === 4, log.map((x) => x.word));
  await final('A ', [H, A, B, C], [W], order, log);
  for (const c of [A, B, C]) check(`A 最終結果は、画面の先頭から見える [${c.label}]`, await c.page.evaluate(() => document.getElementById('final-score').getBoundingClientRect().top >= 0), await c.page.evaluate(() => window.scrollY));
  await scene('A最終結果', [H, A, B, C, W]);

  // ── A. もう一度 → 途中でゲーム終了 → 1人抜けて、もう一度 ──
  await press(H, /^もう一度遊ぶ$/);
  const again = (await room(code, 'A もう一度: 1回目から', (r) => r.status === 'clue-input' && !r.history)).turnOrder;
  const log2 = [];
  await round({ code, who, host, hostPlays: true, no: 1, total: 4, kind: again[0] === host ? 'かぶり' : '未提出', tag: 'A もう一度 ', watch: [W], log: log2 });
  await press(H, /^ゲーム終了$/);
  await final('A 途中で終了 ', [H, A, B, C], [W], again, log2);
  await press(C, /^退出する$/);
  await sees(C, 'A 最終結果から退出できる', 'ルームに参加する');
  await room(code, 'A 抜けた人が消える', (r) => !r.players.そら);
  await press(H, /^もう一度遊ぶ$/);
  const three = (await room(code, 'A 3人でもう一度', (r) => r.status === 'clue-input')).turnOrder;
  check('A 抜けた人に回答者は回らない', [...three].sort().join() === [host, 'あお', 'みみ'].sort().join(), three);
  await sees([H, A, B, W], 'A 3人でもう一度', ['ラウンド1/3', '0/2人が送信済み']);
  await H.page.goto('about:blank'); // ホストが画面を閉じる
  await sees([A, B, W], 'A ホストが閉じたら、待っているとわかる', 'ホストが一時的に切断されました');
  await press(A, /^退出する$/);
  await sees(A, 'A 待たずに退出できる', 'ルームに参加する');
  await L.open(H); // 開き直すと、同じ所へもどる
  await sees([H, B, W], 'A ホストがもどると、続きから', ['ラウンド1/3', `0/${three[0] === 'あお' ? 2 : 1}人が送信済み`]);
  await hides([B, W], 'A ホストがもどると、待つ知らせは消える', 'ホストが一時的に', { within: 8000 });
  await H.page.evaluate(() => sessionStorage.clear()); // 別のルームを作る（前のルームは、ホストがいなくなったまま）
  await H.page.goto('about:blank');
  await press(B, /^退出する$/);

  // ── B. ホストは進行だけ ──
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await H.page.click('.kbz-check');
  await L.joinRoom(A, 'あお', code2);
  await L.joinRoom(B, 'みみ', code2);
  await sees(H, 'B 進行役は遊ぶ人に数えない', 'あと1人で開始できます');
  await L.joinRoom(C, 'そら', code2);
  await sees(H, 'B 遊ぶ人は3人', '遊ぶ人は3人（ホストは進行役）');
  await sees([H, A, B, C], 'B 進行役の札', host2 + 'ホスト進行役');
  await press(H, /^ゲームを始める$/);
  const order2 = (await room(code2, 'B はじまる', (r) => r.status === 'clue-input')).turnOrder;
  check('B 進行役に回答者は回らない', [...order2].sort().join() === ['あお', 'みみ', 'そら'].sort().join(), order2);
  KIND['閉じる'] = { k: ['u1', 'u2'], answer: 'close' };
  KIND['閉じた人が未提出'] = { k: ['u1', 'u1'], answer: 'ok' };
  KIND['2人'] = { k: ['u2', 'u3'], drop: 0, answer: 'ng' };
  const who2 = { [host2]: H, あお: A, みみ: B, そら: C };
  const log3 = [], away = [];
  for (const [i, kind] of ['2人', '閉じる', '閉じた人が未提出'].entries()) {
    await round({ code: code2, who: who2, host: host2, hostPlays: false, no: i + 1, total: 3, kind, tag: 'B ', log: log3, away });
    await press(H, i < 2 ? /^次のラウンドへ$/ : /^ゲーム終了$/);
  }
  const left = Object.keys(who2).filter((n) => !away.includes(n)).map((n) => who2[n]);
  await final('B ', left, [], order2, log3);
  await press(H, /^もう一度遊ぶ$/);
  await sees(H, 'B 切れた人がいると、もう一度は始められないとわかる', `${away[0]}さんの通信が切れているので`);
  await press(H, /^退出する$/);
  await room(code2, 'B ホストが退出すると、ルームは消える', (r) => r === null);
  await sees(left, 'B 残っていた人に知らせる', ['ルームが終了しました', 'ルームに参加する']);
});
