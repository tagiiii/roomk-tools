// こえだけシアターを、はじめから終わりまで遊ぶ（ホスト・参加者3人）
//  A. ホストは進行だけ: 演じる人を選ぶ → 選び直す → 投票 → 結果 → 次のラウンド（投票の途中の読み込みなおし・演じる人の通信が切れる・投票なし）
//     → 投票の途中で終わる → おしまい（ホストの端末が30秒後にルームを消す）
//  B. ホストも遊ぶ: ホストが演じる番は、場面をたたんでおく → ホストも投票する → みんなが抜ける → 終わる
//  C. 待合室でホストが閉じる
// ポイントは、apps/koedake-theater/AGENTS.md「得点ルール」から、この検査の中で別に計算してくらべる
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('./lib.cjs')('koedake-theater');
const { check, sees, hides, press, scene, room, sleep } = L;

// お題カード（コンテンツ）だけは index.html から読む
const CARDS = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../apps/koedake-theater/index.html'), 'utf8').match(/const CARDS = (\[[\s\S]*?\n\]);/)[1]);
const NUM = '①②③④⑤⑥';
const SECRET = 'きみのシチュエーション';
const exact = (s) => new RegExp('^' + s.replace(/\s+/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
const line = (g, i) => NUM[i] + g.card.situations[i];

// 行やチップを、ならび順に関係なくくらべる
async function same(c, label, sel, want) {
  const norm = (a) => a.map((x) => x.replace(/\s+/g, '')).sort().join(' / ');
  const end = Date.now() + 8000;
  let now;
  do {
    now = norm(await c.page.evaluate((s) => [...document.querySelectorAll(s)].map((el) => { const x = el.cloneNode(true); x.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove()); return x.textContent; }), sel).catch(() => []));
    if (now === norm(want)) { check(label, true); return; }
    await sleep(60);
  } while (Date.now() < end);
  check(`${label} [${c.label}]`, false, { いま: now, 正しくは: norm(want) });
}
const points = (g, sel, label) => Promise.all(g.here().map(([me, c]) => same(c, `${label}: ポイント [${me}]`, `${sel} .kdt-score__chip`,
  g.playing().map((n) => `${n}${n === me ? '（あなた）' : ''}${g.score[n]}pt`))));

// 場の控え。who = 名前 → 画面、host が進行だけなら role
function table(who, host, role) {
  const g = { who, host, role, score: Object.fromEntries(Object.keys(who).map((n) => [n, 0])), gone: new Set(), used: [], no: 0 };
  g.here = () => Object.entries(who).filter(([n]) => !g.gone.has(n));
  g.all = () => g.here().map(([, c]) => c);
  g.playing = () => Object.keys(who).filter((n) => !g.gone.has(n) && !(role && n === host));
  g.H = who[host];
  return g;
}
// 演じる人えらび: 全員に同じセリフと6つの場面。前のラウンドの選択は残らない
async function casting(g, code, label, fresh = true) {
  const r = await room(code, `${label}: 演じる人えらびになる`, (x) => x.status === 'casting' && x.round.number === (fresh ? g.no + 1 : g.no));
  if (fresh) {
    g.no += 1;
    check(`${label}: 使っていないカードが出る`, !g.used.includes(r.round.cardIndex), g.used);
    g.used.push(r.round.cardIndex);
    g.card = CARDS[r.round.cardIndex];
  }
  await sees(g.all(), `${label}: お題`, [`ラウンド${g.no}`, `今回のセリフ「${g.card.serifu}」`, g.card.situations.map((_, i) => line(g, i)).join('')], { sel: '#screen-casting' });
  const guests = g.here().filter(([n]) => n !== g.host).map(([, c]) => c);
  await sees(guests, `${label}: 参加者の案内`, '演じる人を選んでいます');
  await hides(guests, `${label}: 選ぶのはホストだけ`, ['きめた', 'ランダムに選ぶ', '終わる']);
  await same(g.H, `${label}: 候補は遊ぶ人だけ`, '#cast-guest-btns .kdt-choice', g.playing().map((n) => n + (n === g.host ? 'あなた' : '')));
  check(`${label}: 前に選んだ人は残らない`, await g.H.page.isDisabled('#btn-cast-confirm') && await g.H.page.locator('#cast-guest-btns .selected').count() === 0);
}
// 演じる人を決める: 場面が見えるのは演じる人だけ（ホストが演じるときは、たたんである）
async function acting(g, code, name, label) {
  if (name) await press(g.H, new RegExp(`^${name}`), { sel: '#cast-guest-btns .kdt-choice' });
  else await press(g.H, /^ランダムに選ぶ$/);
  await press(g.H, /^きめた$/, { sel: '#btn-cast-confirm' });
  const r = await room(code, `${label}: 演技になる`, (x) => x.status === 'acting' && x.round.actor && (!name || x.round.actor === name));
  g.actor = r.round.actor;
  g.answer = r.round.answerIndex;
  check(`${label}: 演じる人は遊ぶ人から`, g.playing().includes(g.actor), g.actor);
  for (const [n, c] of g.here()) {
    await sees(c, `${label}: セリフと場面 [${n}]`, [`ラウンド${g.no}`, `セリフ「${g.card.serifu}」`, g.card.situations.map((_, i) => line(g, i)).join('')], { sel: '#screen-acting' });
    if (n === g.actor) {
      await sees(c, `${label}: 演じる人の案内`, 'マイクをオンにして、セリフをどうぞ');
      if (n !== g.host) { await sees(c, `${label}: 自分の場面`, `${SECRET}は${line(g, g.answer)}この気持ちで`); continue; }
      await sees(c, `${label}: ホストの場面はたたんである`, `${SECRET}（タップで見る）`);
      check(`${label}: たたんだ中は見えない`, !(await L.seen(c, '#act-host-secret-situ')));
    } else {
      await sees(c, `${label}: 聞く人の案内`, `${g.actor}さんの声を聞いて`);
      await hides(c, `${label}: 聞く人に場面は出ない`, SECRET);
    }
    if (n !== g.host) await hides(c, `${label}: 進めるのはホストだけ`, ['投票へ', 'そのほかの操作']);
  }
}
const voters = (g) => g.playing().filter((n) => n !== g.actor);
async function count(g, n, label) {
  const people = g.here().filter(([x]) => x === g.host || x === g.actor || g.votes[x] !== undefined).map(([, c]) => c);
  await sees(people, `${label}: 投票した人数`, `${n}/${voters(g).length}人が投票済み`);
}
// 投票: ballots = { 名前: 番号 }。書いていない人は投票しない。中身は、結果までだれにも出ない
async function voting(g, code, ballots, label) {
  await press(g.H, /^投票へ$/);
  g.votes = {};
  for (const [n, c] of g.here()) {
    await sees(c, `${label}: 投票の画面 [${n}]`, [`ラウンド${g.no}`, `セリフ「${g.card.serifu}」`], { sel: '#screen-voting' });
    if (n === g.actor && n !== g.host) await sees(c, `${label}: 演じる人には自分の場面`, [`${SECRET}は${line(g, g.answer)}`, 'みんなが投票中']);
    if (n === g.actor && n === g.host) check(`${label}: ホストの場面は、またたたまれる`, !(await L.seen(c, '#vote-host-secret-situ')));
    if (n !== g.actor) await hides(c, `${label}: 当てる人に場面は出ない`, SECRET);
    const votes = voters(g).includes(n);
    if (votes) await sees(c, `${label}: 選択肢`, exact(g.card.situations.map((_, i) => line(g, i)).join('')), { sel: '#vote-btns' });
    check(`${label}: 投票できるのは当てる人だけ [${n}]`, await L.seen(c, '#vote-guest-area') !== '' === votes);
    if (votes) check(`${label}: 選ぶまで決められない [${n}]`, await c.page.isDisabled('#btn-vote-confirm'));
  }
  await count(g, 0, label);
  for (const [n, i] of Object.entries(ballots)) {
    await press(g.who[n], new RegExp('^' + NUM[i]), { sel: '#vote-btns .kdt-choice' });
    await press(g.who[n], /^きめた$/, { sel: '#btn-vote-confirm' });
    g.votes[n] = i;
    await sees(g.who[n], `${label}: 投票した [${n}]`, '投票しました');
    await count(g, Object.keys(g.votes).length, label);
  }
}
// 結果: 当てた人に1ポイント、演じた人に当てた人数ぶん
async function reveal(g, code, label) {
  await press(g.H, /^結果を見る$/);
  const hit = voters(g).filter((n) => g.votes[n] === g.answer);
  for (const n of hit) g.score[n] += 1;
  g.score[g.actor] += hit.length;
  await sees(g.all(), `${label}: 正解`, [`ラウンド${g.no}`, `正解のシチュエーション${line(g, g.answer)}演じたのは${g.actor}さん`, `当てた人${hit.length}人（当てた人に1pt、${g.actor}さんに${hit.length}pt）`], { sel: '#screen-reveal' });
  for (const [me, c] of g.here()) {
    await same(c, `${label}: みんなの投票 [${me}]`, '#rev-votes .kdt-vote-row', voters(g).map((n) => `${n}${n === me ? 'あなた' : ''}${g.votes[n] === undefined ? '投票なし' : line(g, g.votes[n])}`));
    await same(c, `${label}: 当てた人のしるし [${me}]`, '#rev-votes .kdt-vote-row--hit .kdt-player-list__name', hit.map((n) => n + (n === me ? 'あなた' : '')));
    if (me !== g.host) await hides(c, `${label}: 次へ進めるのはホストだけ`, ['次のラウンドへ', 'そのほかの操作']);
  }
  await points(g, '#rev-score', label);
}
const wrong = (g, k = 1) => (g.answer + k) % 6;
// 「そのほかの操作」の中のボタン。たたんであれば、ひらいてから押す
async function more(c, want) {
  if (!(await L.seen(c, '.screen.active .kdt-hostmenu__row'))) await press(c, /^そのほかの操作/);
  await press(c, want);
}
async function finish(g, label) {
  await more(g.H, /^終わる$/);
  await sees(g.all(), `${label}: おしまい`, ['おしまい', '遊んでくれてありがとう']);
  await points(g, '#done-score', label);
}

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 768, height: 1024 } });
  const K = await L.newClient('ホスト2');

  // ── C. 待合室でホストが閉じる ──
  const code0 = await L.createRoom(K, 'さいしょ');
  await L.joinRoom(A, 'あお', code0);
  await sees(K, 'C 1人では始められない', 'あと1人必要です');
  check('C 始めるボタンは押せない', await K.page.isDisabled('#btn-start'));
  await press(K, /^退出する$/);
  await sees(A, 'C 閉じたら知らせる', ['ホストがルームを終了しました', 'ルームを作る']);
  await room(code0, 'C ルームは消える', (x) => x === null);

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(C, 'そら', code);
  await sees([H, A, B, C], 'A 待合室: 進行役と遊ぶ人3人', [host + 'ホスト進行役', 'あお', 'みみ', 'そら', '遊ぶ人3人']);
  await hides([A, B, C], 'A 始めるボタンと設定はホストだけ', ['ゲームスタート', '自分もプレイヤーとして']);
  await scene('待合室', [H, A, B]);
  await press(H, /^ゲームスタート$/);
  const g = table({ [host]: H, あお: A, みみ: B, そら: C }, host, true);

  // ── A. ラウンド1: 選び直してから、1人だけ当たる ──
  await casting(g, code, 'A1');
  await scene('演じる人えらび', [H, A, B]);
  await acting(g, code, 'そら', 'A1 そら');
  await more(H, /^演じる人を選び直す$/);
  await casting(g, code, 'A1 選び直し', false);
  await acting(g, code, 'あお', 'A1 あお');
  await scene('演技', [H, A, B]);
  await voting(g, code, { みみ: g.answer, そら: wrong(g) }, 'A1 投票');
  await scene('投票', [H, A, B]);
  await reveal(g, code, 'A1 結果');
  await scene('結果', [H, A, B]);

  // ── A. ラウンド2: おまかせで選ぶ・全員当たる。投票した人が読み込みなおしても、票は残る ──
  await press(H, /^次のラウンドへ$/);
  await casting(g, code, 'A2');
  await acting(g, code, null, 'A2 おまかせ');
  const [v1, v2] = voters(g);
  await voting(g, code, { [v1]: g.answer, [v2]: g.answer }, 'A2 投票');
  await g.who[v1].page.reload();
  await L.gate(g.who[v1]);
  await count(g, 2, 'A2 読み込みなおしても票は残る');
  await sees(g.who[v1], 'A2 もう一度は投票しない', '投票しました');
  await reveal(g, code, 'A2 結果');

  // ── A. ラウンド3: 演じる人の通信が切れる → 選び直す → 戻ってきて投票。1人は投票しない ──
  await press(H, /^次のラウンドへ$/);
  await casting(g, code, 'A3');
  await acting(g, code, 'みみ', 'A3 みみ');
  await B.page.goto('about:blank');
  await sees(H, 'A3 切れたことがわかる', 'みみさんを待っています（通信が切れています）');
  await hides([A, C], 'A3 参加者には出さない', '通信が切れています');
  await more(H, /^演じる人を選び直す$/);
  g.gone.add('みみ');
  await casting(g, code, 'A3 選び直し', false);
  await L.open(B);
  g.gone.delete('みみ');
  await same(H, 'A3 戻ると候補に戻る', '#cast-guest-btns .kdt-choice', g.playing());
  await acting(g, code, 'そら', 'A3 そら');
  await voting(g, code, { みみ: g.answer }, 'A3 投票');
  await sees(H, 'A3 投票していない人がいても進める', 'まだの人がいても、結果を見ることができます');
  await reveal(g, code, 'A3 結果（戻った人のポイントは続きから）');
  await scene('投票なしの結果', [H, B]);

  // ── A. ラウンド4: 投票の途中で終わる。このラウンドのポイントは入らない ──
  await press(H, /^次のラウンドへ$/);
  await casting(g, code, 'A4');
  await acting(g, code, 'みみ', 'A4');
  await voting(g, code, { あお: g.answer }, 'A4 投票');
  await finish(g, 'A 途中で終わる');
  const ended = Date.now();
  await scene('おしまい', [H, A, B]);

  // ── B. ホストも遊ぶ ──
  const code2 = await L.createRoom(K, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await K.page.click('.kdt-check');
  await sees(K, 'B ホストも遊ぶ人に入る', ['1人', 'あと1人必要です']);
  await L.joinRoom(A, 'あお', code2);
  await L.joinRoom(B, 'みみ', code2);
  await sees([K, A, B], 'B 遊ぶ人は3人', '参加者3人');
  await hides([K, A, B], 'B 進行役のしるしは出ない', '進行役');
  await press(K, /^ゲームスタート$/);
  const g2 = table({ [host2]: K, あお: A, みみ: B }, host2, false);
  await casting(g2, code2, 'B1');
  await acting(g2, code2, host2, 'B1 ホストが演じる');
  await scene('ホストが演じる', [K]);
  await press(K, /^きみのシチュエーション/);
  await sees(K, 'B1 ひらくと見える', line(g2, g2.answer), { sel: '#act-host-secret-situ' });
  await voting(g2, code2, { あお: g2.answer, みみ: g2.answer }, 'B1 投票');
  await reveal(g2, code2, 'B1 結果');
  await press(K, /^次のラウンドへ$/);
  await casting(g2, code2, 'B2');
  await acting(g2, code2, 'あお', 'B2');
  await voting(g2, code2, { [host2]: g2.answer, みみ: wrong(g2, 2) }, 'B2 ホストも投票');
  await scene('ホストも投票', [K]);
  await reveal(g2, code2, 'B2 結果');
  // みんなが抜けても、ホストは終われる
  await press(K, /^次のラウンドへ$/);
  await casting(g2, code2, 'B3');
  for (const [n, c] of [['あお', A], ['みみ', B]]) { await c.page.goto('about:blank'); g2.gone.add(n); }
  await sees(K, 'B3 遊ぶ人が足りない案内', '遊ぶ人が足りないので、「そのほかの操作」の「終わる」でおしまいにできるよ');
  await finish(g2, 'B 終わる');
  await press(K, /^退出する$/);
  await room(code2, 'B ホストが退出すると、ルームは消える', (x) => x === null);

  // ── A の続き: 30秒後にルームは消えるが、おしまいの画面は残る ──
  await room(code, 'A 30秒後にルームは消える', (x) => x === null, Math.max(0, ended + 40000 - Date.now()));
  await sees([H, C], 'A おしまいの画面とポイントは残る', ['おしまい', new RegExp(`今日のポイント.*そら(（あなた）)?${g.score['そら']}pt`)]);
  await press(C, /^退出する$/);
  await sees(C, 'A おしまいから抜けられる', 'ルームを作る');
});
