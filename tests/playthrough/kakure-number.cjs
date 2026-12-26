// かくれナンバーを、はじめから終わりまで遊ぶ（ホスト・参加者・みんなにみせる画面）
//  A. ホストは進行だけ（3人）: 待合室 → ぴったり・同着と締め切り・予想した人が抜ける → 人が足りず待合室にもどる
//     → 新しい人とホストも入って4人 → ホストが切れて戻る → 読み込み直し → おしまい → ホストが戻っても画面は残り、30秒後にルームが消える
//  B. 数字だけの名前の人で遊ぶ → 予想タイムにみんな抜けたら、待合室にもどれる
// 点（いちばん近い +2・ぴったりはさらに +1・抜けた人は入らない）と予想の範囲（(人数+1)×1〜×10）は、
// apps/kakure-number/AGENTS.md「得点ルール」から、この検査の中で別に計算してくらべる。配られた数字だけはルームから読む
const L = require('./lib.cjs')('kakure-number');
const { check, sleep, sees, hides, press, scene, room } = L;

// 名前が数字だけの人がならぶと、ルームの中身は配列で届く（いない番号は空）
const dealtOf = (r) => Object.fromEntries(Object.entries(r.numbers).filter(([, v]) => v !== null));
const sum = (a) => a.reduce((x, y) => x + y, 0);
// 予想 { 名前: 数 } → 点。here は、答え合わせのときにいる人
function judge(guesses, total, here) {
  const g = Object.entries(guesses).filter(([n]) => here.includes(n)).map(([n, x]) => [n, Math.abs(x - total)]);
  const best = Math.min(...g.map(([, d]) => d));
  return Object.fromEntries(g.filter(([, d]) => d === best).map(([n, d]) => [n, d === 0 ? 3 : 2]));
}

L.main(async () => {
  // 一覧の行が、期待どおりの集まりになるまで待つ（並び順は見ない）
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
  const guess = async (c, v) => { await c.page.fill('#guess-input', String(v)); await press(c, /^きめた$/); };
  const names = (o) => Object.keys(o);

  // 予想タイム: 自分の数字と隠しカードだけ「？」。数字は、進行だけのホストとみんなにみせる画面には出ない
  async function thinking(code, r, players, { host, watch }) {
    const n = names(players).length;
    const R = await room(code, `ラウンド${r}: 配る`, (x) => x?.status === 'thinking' && x.round.number === r && names(dealtOf(x.round)).sort().join() === names(players).sort().join());
    const { fieldNumber, total } = R.round;
    const numbers = dealtOf(R.round);
    check(`ラウンド${r}: 数字はどれも 1〜10`, [...Object.values(numbers), fieldNumber].every((x) => Number.isInteger(x) && x >= 1 && x <= 10), R.round);
    check(`ラウンド${r}: 合計は隠しカードも入れた数`, total === sum(Object.values(numbers)) + fieldNumber, R.round);
    const cs = Object.values(players);
    await sees(cs, `ラウンド${r}: 予想の範囲`, [`ラウンド${r}`, `予想できるのは${n + 1}〜${(n + 1) * 10}`]);
    await rows(cs, `ラウンド${r}: 自分と隠しカードだけ「？」`, '#thinking-number-grid .kkn-number-card', (c) => ['隠しカード？', ...names(numbers).map((x) => `${x}${you(c, x)}${x === c.nick ? '？' : numbers[x]}`)]);
    for (const c of cs) check(`ラウンド${r}: 前の予想・書きかけは残らない [${c.label}]`, await c.page.inputValue('#guess-input') === String(Math.round((n + 1) * 5.5)) && !(await L.visible(c, '#guess-submitted-area')));
    await status(code, r, players, [], { host, watch });
    return { numbers, fieldNumber, total };
  }
  // 提出のようす（ホストの進行欄・みんなにみせる画面）。名前と「きめた」だけで、数字は1つも出ない
  async function status(code, r, players, done, { host, watch, gone = [] }) {
    const list = names(players).map((n) => `${n}${done.includes(n) ? 'きめた' : gone.includes(n) ? '退出中' : '考え中…'}`);
    for (const [c, sel] of [[host, '#thinking-host'], [watch, '#spec-content']]) {
      if (!c) continue;
      await sees([c], `ラウンド${r}: ${done.length}人がきめた`, `${done.length}人/${list.length}人がきめた`, { sel });
      await rows([c], `ラウンド${r}: 提出のようす`, `${sel} .kkn-submit-item`, () => list);
      const txt = names(players).reduce((t, n) => t.replaceAll(n, ''), await L.seen(c, sel)).replace(/ラウンド\d+|「？」は2枚|\d+人\/\d+人がきめた|まだの\d+人|予想が1件以上/g, '');
      check(`ラウンド${r}: 数字は出ない [${c.label}]`, !/\d/.test(txt), txt);
    }
  }
  // 答え合わせ: 合計・数字と予想・点・これまでのポイントを、全員の画面で見くらべる。score に点を足す
  async function reveal(r, clients, watch, { numbers, fieldNumber, total }, guesses, here, score) {
    const d = judge(guesses, total, here);
    for (const [n, x] of Object.entries(d)) score[n] += x;
    const line = (c, n) => `${numbers[n]}${n}${you(c, n)}${here.includes(n) ? '' : '（退出）'}${n in guesses ? `予想${guesses[n]}` : '予想なし'}${d[n] === 3 ? 'ぴったり+3' : d[n] ? 'いちばん近い+2' : ''}`;
    for (const [cs, box, chips] of [[clients, '#screen-reveal', '#reveal-score-chips'], [watch ? [watch] : [], '#spec-content', '#spec-content']]) {
      await sees(cs, `答え合わせ${r}: 本当の合計`, ['答え合わせ', `ラウンド${r}本当の合計${total}みんなの`], { sel: box });
      await rows(cs, `答え合わせ${r}: 数字・予想・点`, `${box} .kkn-reveal-row`, (c) => [`${fieldNumber}隠しカード誰にも見えなかった1枚`, ...names(numbers).map((n) => line(c, n))]);
      await rows(cs, `答え合わせ${r}: これまでのポイント`, `${chips} .kkn-score-chip`, () => here.map((n) => `${n}${score[n]}pt`));
    }
  }

  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 812 } });
  const W = await L.newClient('みせる画面', { viewport: { width: 1280, height: 720 } });

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = H.nick = (await L.roomOf(code)).host;
  A.nick = 'あお'; B.nick = 'みみ'; C.nick = 'そら';
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#spectate-code', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await sees([H], '待合室: あと1人', ['遊ぶ人2人', '遊ぶ人があと1人必要です', 'ホスト・進行役']);
  check('2人では始められない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(C, 'そら', code);
  await sees([H, A, B, C, W], '待合室に4人が並ぶ', [host, 'あお', 'みみ', 'そら']);
  await sees([W], '見せる画面: コードと人数', [code, '遊ぶ人3人', 'はじまるのを待っています']);
  check('見せる画面は、参加者に入らない', names((await L.roomOf(code)).players).length === 4);
  await scene('待合室', [H, B, W]);

  // ── A. ラウンド1: ぴったりの人・はずれた人 → 全員がきめたら自動で答え合わせ ──
  const P = { あお: A, みみ: B, そら: C };
  const score = { あお: 0, みみ: 0, そら: 0 };
  const off = (total, d, n) => (total + d <= (n + 1) * 10 ? total + d : total - d); // 合計から d はなれた、範囲の中の数
  await press(H, /^はじめる$/);
  let D = await thinking(code, 1, P, { host: H, watch: W });
  await A.page.fill('#guess-input', '3');
  await press(A, /^きめた$/);
  await sees([A], '範囲の外は送れない', '4〜40の間で入力してください');
  await A.page.fill('#guess-input', '40');
  await press(A, null, { sel: '.kkn-stepper__btn', nth: 1 });
  check('ステッパーは範囲をこえない', await A.page.inputValue('#guess-input') === '40');
  await press(A, null, { sel: '.kkn-stepper__btn', nth: 0 });
  check('ステッパーで1へる', await A.page.inputValue('#guess-input') === '39');
  check('送れなかった予想は残らない', !(await L.roomOf(code)).round.guesses);
  let g = { あお: D.total, みみ: off(D.total, 1, 3), そら: off(D.total, 3, 3) };
  await guess(A, g['あお']);
  await sees([A], 'きめた人の画面', ['きめた！', String(g['あお']), '1人/3人がきめた']);
  await status(code, 1, P, ['あお'], { host: H, watch: W });
  await scene('予想タイム', [H, A, B, W]);
  await guess(B, g['みみ']);
  await guess(C, g['そら']);
  await reveal(1, [H, A, B, C], W, D, g, names(P), score);
  await hides([A, B, C, W], '進めるボタンはホストだけ', ['つぎへ', 'おわる', '待合室にもどる'], { sel: '.screen.active' });
  await hides([H], '人が足りていれば、待合室にもどるは出ない', '待合室にもどる');
  await scene('答え合わせ', [H, A, B, W]);

  // ── A. ラウンド2: 同着の2人・決めない1人 → 締め切る ──
  await press(H, /^つぎへ$/);
  D = await thinking(code, 2, P, { host: H, watch: W });
  check('だれも決めていないと、締め切れない', await H.page.isDisabled('#btn-close-round'));
  const near = [D.total + 2, D.total - 2].every((x) => x >= 4 && x <= 40) ? [D.total + 2, D.total - 2] : [off(D.total, 2, 3), off(D.total, 2, 3)];
  g = { あお: near[0], みみ: near[1] };
  await C.page.fill('#guess-input', '7'); // 書きかけのまま締め切られる
  await guess(A, g['あお']);
  await guess(B, g['みみ']);
  await status(code, 2, P, ['あお', 'みみ'], { host: H, watch: W });
  await sees([H], 'まだの人数', 'まだの1人を待たずに進めます');
  await press(H, /^締め切る$/);
  await reveal(2, [H, A, B, C], W, D, g, names(P), score);

  // ── A. ラウンド3: ぴったりの予想をした人が抜ける → 点は残りの人から ──
  await press(H, /^つぎへ$/);
  D = await thinking(code, 3, P, { host: H, watch: W });
  g = { みみ: D.total, あお: off(D.total, 4, 3), そら: off(D.total, 2, 3) };
  await guess(B, g['みみ']);
  await status(code, 3, P, ['みみ'], { host: H, watch: W });
  await B.page.close();
  await room(code, 'みみが抜けた', (r) => !r.players['みみ']);
  await rows([A], '抜けた人の数字は残る', '#thinking-number-grid .kkn-number-card', () => ['隠しカード？', 'あお（あなた）？', `みみ${D.numbers['みみ']}`, `そら${D.numbers['そら']}`]);
  await guess(A, g['あお']);
  await guess(C, g['そら']);
  await reveal(3, [H, A, C], W, D, g, ['あお', 'そら'], score);
  await sees([H], '2人では、つぎへ進めない', ['遊ぶ人が足りないので（あと1人）', '待合室にもどる']);
  check('2人のあいだ、つぎへは押せない', await H.page.isDisabled('#btn-next-round'));
  await scene('人が足りない', [H]);
  delete score['みみ'];

  // ── A. 待合室にもどる → 新しい人とホストも入る ──
  await press(H, /^待合室にもどる$/);
  await sees([H, A, C], '待合室にもどった', '参加者');
  await sees([W], '見せる画面も待合室にもどる', 'はじまるのを待っています');
  const E = await L.newClient('なぎ', { viewport: { width: 320, height: 640 } });
  E.nick = '<i>なぎ&';
  await L.joinRoom(E, E.nick, code);
  await H.page.click('label.kkn-check');
  await sees([H], 'ホストも遊ぶと4人', '遊ぶ人4人');
  await hides([H, A, C, E, W], '進行役の札は消える', '進行役');
  const P4 = { [host]: H, あお: A, そら: C, [E.nick]: E };
  Object.assign(score, { [host]: 0, [E.nick]: 0 });
  await press(H, /^はじめる$/);
  D = await thinking(code, 4, P4, { host: H, watch: W });
  await scene('ホストも遊ぶ', [H, E]);
  g = { [host]: off(D.total, 5, 4), あお: off(D.total, 6, 4), そら: off(D.total, 1, 4), [E.nick]: off(D.total, 7, 4) };
  await guess(H, g[host]);
  // ホストが切れて、戻る
  await H.page.goto('about:blank');
  await sees([A, C, E, W], 'ホストが切れたと知らせる', 'ホストが一時的に接続を失いました');
  await L.open(H);
  await sees([H], 'ホストが戻ると、きめたまま', ['ラウンド4', 'きめた！', String(g[host])]);
  await rows([H], '戻っても、自分の数字は「？」', '#thinking-number-grid .kkn-number-card', (c) => ['隠しカード？', ...names(D.numbers).map((x) => `${x}${you(c, x)}${x === host ? '？' : D.numbers[x]}`)]);
  await sees([A, C, E], '覆いが消えて、続けられる', '予想できるのは5〜50');
  await hides([A, C, E, W], '覆いは残らない', 'ホストが一時的に', { within: 8000 });
  await guess(A, g['あお']);
  // 予想した人が読み込み直しても、予想と点は残る
  await A.page.reload();
  await L.gate(A);
  await sees([A], '読み込み直しても、きめたまま', ['ラウンド4', 'きめた！', String(g['あお'])]);
  await room(code, 'あおは、いる', (r) => r.players['あお']?.score === score['あお']);
  await status(code, 4, P4, [host, 'あお'], { host: H, watch: W });
  await guess(C, g['そら']);
  await guess(E, g[E.nick]);
  await reveal(4, [H, A, C, E], W, D, g, names(P4), score);
  await scene('答え合わせ4', [E]);

  // ── A. おしまい ──
  await press(H, /^そのほかの操作/);
  await press(H, /^おわる$/);
  const ended = Date.now();
  const all = names(score).map((n) => `${n}${score[n]}pt`);
  await sees([H, A, C, E, W], 'おしまい', ['おしまい！', 'きょうのポイント']);
  await rows([H, A, C, E], 'おしまいのポイント', '#done-score-chips .kkn-score-chip', () => all);
  await rows([W], 'おしまいのポイント', '#spec-content .kkn-score-chip', () => all);
  await scene('おしまい', [H, E, W]);
  await press(H, /^トップへ戻る$/);
  await sees([H], 'ホストはトップへ', ['ルームを作る', 'ルームに参加する']);

  // ── B. 数字だけの名前で遊ぶ ──
  const code2 = await L.createRoom(H, 'しんこ');
  await sees([H], 'B 前の設定は残らない', ['遊ぶ人0人', 'ホスト・進行役']);
  check('B 「自分も参加する」は、はじめはオフ', !(await H.page.isChecked('#set-host-plays')));
  const N = {};
  for (const [n, size] of [['1', 375], ['2', 320], ['4', 375]]) {
    N[n] = await L.newClient('名前' + n, { viewport: { width: size, height: 640 } });
    N[n].nick = n;
    await L.joinRoom(N[n], n, code2);
  }
  await sees([H], 'B 3人そろった', '遊ぶ人3人');
  await press(H, /^はじめる$/);
  const score2 = { 1: 0, 2: 0, 4: 0 };
  D = await thinking(code2, 1, N, {});
  g = { 1: off(D.total, 1, 3), 2: D.total, 4: off(D.total, 2, 3) };
  for (const n of names(N)) await guess(N[n], g[n]);
  await reveal(1, [H, ...Object.values(N)], null, D, g, names(N), score2);
  await press(H, /^つぎへ$/);
  await thinking(code2, 2, N, {});
  for (const c of Object.values(N)) await c.page.close();
  await sees([H], 'B みんな退出中', ['遊ぶ人がみんな退出中です', '待合室にもどる']);
  await press(H, /^待合室にもどる$/);
  await sees([H], 'B 待合室にもどる', [code2, '遊ぶ人0人', '遊ぶ人があと3人必要です']);

  // ── A のルームは、終わりの30秒後に消える。残った画面は、そのまま ──
  await room(code, '終わったルームは消える', (r) => r === null, Math.max(0, ended + 34000 - Date.now()) + 3000);
  await sees([A, C, E], 'ルームが消えても、おしまいの画面は残る', ['おしまい！', 'きょうのポイント', 'トップへ戻る']);
  await rows([W], 'ルームが消えても、見せる画面のポイントは残る', '#spec-content .kkn-score-chip', () => all);
  await press(A, /^トップへ戻る$/);
  await sees([A], '参加者もトップへ戻れる', ['ルームを作る', 'ルームに参加する']);
});
