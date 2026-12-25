// カギあわせを、はじめから終わりまで遊ぶ（ホスト・参加者3人・みんなにみせる画面）
//  1. 2人・1〜8・ワナ1つ: ランプを全部つけてから、全部あけてクリア（ひとりであける・残ったワナが見えるところまで）
//  2. ホストも遊んで4人・1〜12・ワナ2つ: しめきる・通信が切れた人の番をとばす・戻って続き・ワナで終わり
//  3. 2人・ワナなし: ランプをこえるまちがいで終わり → もう一回 → 途中でやめる → 退出 → 解散
// 配られたカギだけをデータベースから読み（1 だけは、残ったワナが見える場面のために配りなおす）、だれに何が見えるか・番・ランプ・あいた数・手の文は、
// apps/kagi-awase/AGENTS.md「ルール」「秘匿情報の扱い」から、この検査の中で別に計算して、全員の画面とくらべる
const L = require('./lib.cjs')('kagi-awase');
const { check, sees, hides, press, scene, room, sleep } = L;

// 盤面を、人ごとの列・カギごとに読む（読み上げの文・見えている字・押せるか・目印）
const readBoard = (c) => c.page.evaluate(() => [...document.querySelectorAll('#screen-game.active #board .kag-row')].map((r) => [
  r.querySelector('.kag-row__name').textContent, r.querySelector('.kag-row__status')?.textContent || '',
  ...[...r.querySelectorAll('.kag-tile')].map((t) => {
    const x = t.cloneNode(true);
    x.querySelectorAll('.material-symbols-rounded, .kag-tile__pos').forEach((i) => i.remove());
    return `${t.getAttribute('aria-label')} ${x.textContent}${t.tagName === 'BUTTON' ? ' 押せる' : ''}${t.classList.contains('is-recent') ? ' 目印' : ''}`;
  }),
])).catch(() => null);

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 812 } });
  const W = await L.newClient('みせる画面', { viewport: { width: 1280, height: 720 } });

  // ── 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await sees([H, A], '進行だけのホストは、遊ぶ人に入らない', ['参加者（遊ぶ人1人）', host, 'あお']);
  check('遊ぶ人1人では始められない', await H.page.isDisabled('#btnStartGame'));
  await L.joinRoom(B, 'みみ', code);
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#watchCode', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await sees(H, '待合室: まちがえてよい回数は、遊ぶ人の数', ['参加者（遊ぶ人2人）', 'まちがえてよいのは2回']);
  check('待合室: はじめは 1〜8・ワナ1つ', await H.page.isChecked('input[name="maxNum"][value="8"]') && await H.page.isChecked('input[name="traps"][value="1"]'));
  await sees([A, B, W], '待合室: 参加者とルール', ['参加者（遊ぶ人2人）', 'カギの数字は1〜8', 'ワナのカギ1つ', 'まちがえてよいのは2回'], { sel: '#screen-waiting' });
  await hides([A, B, W], '待合室: 設定と始めるはホストだけ', ['はじめる', '自分もプレイヤーとして参加する']);
  await scene('待合室', [H, A, B, W]);

  const who = { [host]: H, あお: A, みみ: B, そら: C };
  let g;
  let views = []; // 盤面を見ている画面（名前と画面。遊ばない人の名前は null）
  const opens = (t) => !t.t && !t.o;
  const work = (n) => g.hands[n].some(opens);
  const left = (v) => g.order.flatMap((n) => g.hands[n].filter((t) => opens(t) && t.v === v));
  const place = (n, i) => `${n}さんの${i + 1}番目`;
  const pick = (c, n, i) => press(c, null, { sel: `#board button.kag-tile[aria-label^="${place(n, i)}のカギ（"]` });
  // 次の番: 席の順で、まだあけるカギがある人
  const pass = () => { for (let k = 1; k <= g.order.length; k++) { const n = g.order[(g.order.indexOf(g.turn) + k) % g.order.length]; if (work(n)) { g.turn = n; return; } } };

  // 全員の画面を、計算したとおりか確かめる
  async function look(when) {
    const total = Object.values(g.hands).flat().filter((t) => !t.t).length;
    const opened = Object.values(g.hands).flat().filter((t) => t.o).length;
    const state = `あいたカギ${opened}/${total}本`;
    const lamp = g.phase === 'end' ? `ランプ${Math.min(g.misses, g.order.length)}/${g.order.length}`
      : g.misses < g.order.length ? `ランプ${g.misses}/${g.order.length}あと${g.order.length - g.misses}回まちがえても大丈夫` : 'ランプが全部ついたよ。次にまちがえると警報が鳴るよ';
    await Promise.all(views.map(async ([me, c]) => {
      const want = g.order.map((n) => {
        const away = g.away === n;
        const status = g.phase === 'setup' ? (g.shown.has(n) ? '見せた' : away ? '接続が切れています' : '選んでいる')
          : g.phase === 'play' ? (away ? '接続が切れています' : g.turn === n ? (n === me ? 'あなたの番' : 'この人の番') : work(n) ? '' : '全部あけた') : '';
        return [n + (n === me ? 'あなた' : ''), status, ...g.hands[n].map((t, i) => {
          const face = g.phase === 'end' || n === me || t.o || t.h ? (t.t ? 'ワナ' : String(t.v)) : '';
          const desc = !face ? 'まだ見えない' : t.t ? 'ワナ' : t.v + (t.o ? '（あいた）' : t.h ? '（みんなに見えている）' : '');
          const can = g.phase === 'setup' ? n === me && !g.shown.has(n) && opens(t) : g.phase === 'play' && g.turn === me && (n === me ? opens(t) : !t.o && !(t.t && t.h));
          return `${place(n, i)}のカギ（${desc}） ${face}${can ? ' 押せる' : ''}${g.spots.includes(n + i) ? ' 目印' : ''}`;
        })];
      });
      const until = Date.now() + 8000;
      let got;
      do { got = await readBoard(c); if (JSON.stringify(got) === JSON.stringify(want)) break; await sleep(60); } while (Date.now() < until);
      const flat = (x) => (x || []).flat();
      const ok = JSON.stringify(got) === JSON.stringify(want);
      check(`${when}: カギの列 [${c.label}]`, ok, ok ? 0 : { 画面: flat(got).filter((x, i) => x !== flat(want)[i]).slice(0, 6), 正しい: flat(want).filter((x, i) => x !== flat(got)[i]).slice(0, 6) });
      await sees(c, `${when}: ランプとあいた数`, lamp + state, { sel: '#gameStatus' });
      if (g.phase === 'play') await sees(c, `${when}: だれの番か`, g.turn === me ? 'あなたの番だよ' : `${g.turn}さんの番`, { sel: '#gameTitle' });
      if (g.log.length) await sees(c, `${when}: さっきの手`, g.log[0], { sel: '#lastMove' });
      if (g.log.length > 1) await sees(c, `${when}: これまでの流れ`, 'これまでの流れ' + g.log.join(''), { sel: '#historyPanel' });
      if (g.phase === 'play' && g.turn !== me) await hides(c, `${when}: 番でない人に、あわせるは出ない`, [/であわせる$/, '自分のカギ：'], { sel: '.wrapper' });
    }));
  }
  // 始める。配られたカギを読み、決まりどおりかを確かめる
  async function start(label, max, traps, names, layout) {
    await press(H, /^はじめる$/);
    const game = (await room(code, `${label}: 配られる`, (r) => r.status === 'setup' && r.game?.hands)).game;
    g = { order: game.order, hands: game.hands, turn: null, misses: 0, phase: 'setup', shown: new Set(), log: [], spots: [], away: null };
    check(`${label}: 遊ぶ人だけに配る`, [...g.order].sort().join() === [...names].sort().join() && Object.keys(g.hands).length === names.length, g.order);
    const all = Object.values(g.hands).flat();
    const count = (v) => all.filter((t) => !t.t && t.v === v).length;
    check(`${label}: 1〜${max} が4本ずつ`, all.filter((t) => !t.t).length === max * 4 && Array.from({ length: max }, (_, i) => count(i + 1)).every((x) => x === 4));
    const gaps = all.filter((t) => t.t).map((t) => t.v);
    check(`${label}: ワナは${traps}つ、ちがう間に`, gaps.length === traps && new Set(gaps).size === traps && gaps.every((v) => v >= 1 && v < max), gaps);
    check(`${label}: 小さい順`, Object.values(g.hands).every((h) => h.every((t, i) => !i || h[i - 1].v + (h[i - 1].t ? 0.5 : 0) <= t.v + (t.t ? 0.5 : 0))));
    const sizes = Object.values(g.hands).map((h) => h.length);
    check(`${label}: 本数の差は1本まで`, Math.max(...sizes) - Math.min(...sizes) <= 1, sizes);
    if (layout) { // 起きてほしい場面のために、同じ33本を配りなおす（小数はワナ）
      g.order.forEach((n, i) => { g.hands[n] = layout[i].map((v) => (v % 1 ? { v: Math.floor(v), t: true } : { v })); });
      await L.rest('PUT', `${L.ROOMS}/${code}/game/hands`, g.hands);
    }
    await look(`${label} 配る`);
  }
  async function show(n) {
    const i = g.hands[n].findIndex(opens);
    await pick(who[n], n, i);
    await sees(who[n], `${n}: 見せるカギ`, `${i + 1}番目の「${g.hands[n][i].v}」を見せるよ`, { sel: '#setupActions' });
    await press(who[n], /^このカギを見せる$/);
    g.hands[n][i].h = true; g.shown.add(n);
    if (g.shown.size === g.order.length) begin();
    await look(`${n}が見せる`);
  }
  const begin = () => { g.phase = 'play'; g.turn = g.order.find(work); };
  // 番の人が、自分の i 番目と、to の j 番目をあわせる
  async function match(i, to, j) {
    const me = g.turn;
    const [mine, target] = [g.hands[me][i], g.hands[to][j]];
    await pick(who[me], me, i);
    await pick(who[me], to, j);
    await sees(who[me], '選んだカギ', `自分のカギ「${mine.v}」／${place(to, j)}のカギ`, { sel: '#turnPick' });
    await press(who[me], new RegExp(`^「${mine.v}」であわせる$`));
    const text = `${me}さんが${place(to, j)}のカギに「${mine.v}」をあわせた→`;
    if (target.t) { target.h = true; g.phase = 'end'; g.log.unshift(text + 'ワナのカギだった！'); g.spots = [to + j]; } else if (target.v === mine.v) {
      mine.o = target.o = true; g.log.unshift(text + 'あいた！'); g.spots = [to + j, me + i]; after();
    } else {
      target.h = true; g.misses += 1; g.spots = [to + j];
      g.log.unshift(text + `ちがった。本当は「${target.v}」。ランプが1つついた`);
      if (g.misses > g.order.length) g.phase = 'end'; else pass();
    }
    await look(`${g.log.length}手目`);
  }
  // 全部あけた人に残ったワナは見せる。全部あいたら終わり
  function after() {
    if (g.order.every((n) => !work(n))) { g.phase = 'end'; return; }
    for (const n of g.order) if (!work(n)) g.hands[n].forEach((t) => { if (t.t) t.h = g.revealed = true; });
    pass();
  }
  const find = (n, f) => g.hands[n].findIndex(f);
  const others = () => g.order.filter((n) => n !== g.turn);
  // あう手を1つ打つ。のこりを全部自分が持っている数字は、ひとりであける
  async function good() {
    const me = g.turn;
    const i = find(me, opens);
    const v = g.hands[me][i].v;
    const rest = left(v);
    const own = g.hands[me].filter((t) => opens(t) && t.v === v);
    if (own.length < rest.length) {
      const to = others().find((n) => g.hands[n].some((t) => opens(t) && t.v === v));
      await match(i, to, find(to, (t) => opens(t) && t.v === v));
      return;
    }
    await pick(who[me], me, i);
    await press(who[me], new RegExp(`^「${v}」のカギ${own.length}本を、ひとりであける$`));
    g.spots = g.hands[me].flatMap((t, k) => (own.includes(t) ? [me + k] : []));
    own.forEach((t) => { t.o = true; });
    g.log.unshift(`${me}さんが「${v}」のカギ${own.length}本を、ひとりであけた`);
    after();
    await look(`${g.log.length}手目（ひとり）`);
  }
  // ちがう数字を選ぶ（まだ見えていない、ワナでないカギ）
  async function bad() {
    const i = find(g.turn, opens);
    const v = g.hands[g.turn][i].v;
    const to = others().find((n) => g.hands[n].some((t) => opens(t) && !t.h && t.v !== v));
    await match(i, to, find(to, (t) => opens(t) && !t.h && t.v !== v));
  }

  // ── 1. クリアまで ──
  views = [[null, H], ['あお', A], ['みみ', B], [null, W]];
  // 先に全部あけた人の手もとに、ワナだけが残る配り方
  await start('1', 8, 1, ['あお', 'みみ'], [[1, 1, 2, 2, 3, 3, 3.5, 4, 4, 5, 5, 6, 6, 6, 6, 7, 8], [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 7, 7, 7, 8, 8, 8]]);
  await sees([H, W], '1 遊ばない画面の案内', 'みんなが見せるカギを選んでいます');
  await hides([H, W], '1 遊ばない画面に、見せるは出ない', /^.*このカギを見せる$/, { sel: '#setupActions' });
  await scene('1 さいしょに見せる', [H, A, B, W]);
  await show('みみ');
  await sees(B, '1 見せたら待つ', 'みんなが見せるカギを選ぶのを待っています');
  await show('あお');
  await good();
  await bad();
  await bad();
  // わかっているまちがいは押せない
  {
    const me = g.turn; const c = who[me];
    const to = others()[0];
    const j = find(to, (t) => opens(t) && t.h);
    const i = find(me, (t) => opens(t) && t.v !== g.hands[to][j].v);
    await pick(c, me, i);
    await pick(c, to, j);
    await sees(c, '1 見えているちがう数字は、あわせられない', `そのカギは「${g.hands[to][j].v}」だとみんなに見えているよ`, { sel: '#turnPick' });
    check('1 「あわせる」は押せない', await c.page.isDisabled('#btnMatch'));
    await scene('1 わかっているまちがい', [c]);
    await pick(c, me, i);
    await pick(c, to, j); // もう一度押すと外れる
    await sees(c, '1 選びなおせる', '自分のカギ：まだ／仲間のカギ：まだ', { sel: '#turnPick' });
  }
  await scene('1 ランプが全部ついた', [H, A, B, W]);
  await L.open(C, '?room=' + code);
  await C.page.fill('#guestName', 'そら');
  await press(C, /^参加する$/);
  await sees(C, '1 途中では入れないとわかる', 'もうゲームが始まっているよ。終わって、ホストが「もう一回あそぶ」を押したら参加できるよ');
  for (let k = 0; k < 40 && g.phase === 'play'; k++) await good();
  check('1 全部あけた人に残ったワナが見えた', g.revealed === true);
  await sees([H, A, B, W], '1 クリア', ['宝箱があいた！', '数字のカギを全部あけたよ。まちがえは2回。', 'あいたカギ32/32本']);
  await hides([A, B, W], '1 もう一回はホストだけ', 'もう一回あそぶ');
  await sees([A, B], '1 ホストを待つ', 'ホストが次を決めるまで待ってね');
  await scene('1 クリア', [H, A, B, W]);

  // ── 2. ホストも遊ぶ・ワナで終わる ──
  await press(H, /^もう一回あそぶ$/);
  await sees([H, A, B, W], '2 待合室に戻る', 'みんながそろうのを待っています');
  await hides([H, A, B, W], '2 前の回の結果は残らない', ['宝箱があいた', 'これまでの流れ', 'ひとりであけた']);
  await press(C, /^参加する$/);
  await press(H, null, { sel: '.kag-check' });
  await sees(H, '2 ホストも遊ぶ', '参加者（遊ぶ人4人）');
  await press(H, /^1〜12/, { sel: '.kag-radio' });
  await sees([A, C, W], '2 数字の設定が届く', 'カギの数字は1〜12');
  await press(H, /^2つ$/, { sel: '.kag-radio' });
  await sees(H, '2 まちがえてよい回数', 'まちがえてよいのは4回');
  await sees([A, B, C, W], '2 こんどのルール', ['参加者（遊ぶ人4人）', 'カギの数字は1〜12', 'ワナのカギ2つ', 'まちがえてよいのは4回'], { sel: '#screen-waiting' });
  views = [[host, H], ['あお', A], ['みみ', B], ['そら', C], [null, W]];
  await start('2', 12, 2, [host, 'あお', 'みみ', 'そら']);
  await scene('2 配ったところ', [H, B, W]);
  for (const n of g.order.filter((x) => x !== 'そら')) await show(n);
  await press(H, /^しめきる$/);
  begin();
  await look('2 しめきる');
  await good();
  await bad();
  while (g.turn !== 'そら') await good();
  // そらの番に、そらの通信が切れる → ホストがとばす → 戻ると、同じカギの続きから
  await C.page.goto('about:blank');
  views = views.filter(([n]) => n !== 'そら');
  g.away = 'そら';
  await sees(H, '2 切れた人の番: ホストへの案内', 'そらさんの接続が切れています。戻るのを待つか、「この番をとばす」で次の人の番にできます。', { sel: '#awayNote' });
  await sees([A, B, W], '2 切れた人の番: ほかの人', 'そらさんの接続が切れています。戻るのを待ってね。', { sel: '#awayNote' });
  await hides([A, B, W], '2 とばすはホストだけ', 'この番をとばす');
  await look('2 切れているあいだ');
  await press(H, /^この番をとばす$/);
  pass();
  g.log.unshift('そらさんの番をとばした'); g.spots = [];
  await look('2 とばしたあと');
  await L.open(C);
  views.push(['そら', C]); g.away = null;
  await look('2 戻ってきた');
  await good();
  // ワナでないカギを持っている人が、ほかの人のワナを選ぶ
  while (!others().some((n) => g.hands[n].some((t) => t.t && !t.h))) await good();
  const to = others().find((n) => g.hands[n].some((t) => t.t && !t.h));
  const j = find(to, (t) => t.t && !t.h);
  const openedNow = Object.values(g.hands).flat().filter((t) => t.o).length;
  await match(find(g.turn, opens), to, j);
  await sees([H, A, B, C, W], '2 ワナで終わり', ['今回はここまで', `${place(to, j)}はワナのカギだった。`, `あけたカギは${openedNow}/48本`]);
  await scene('2 ワナ', [H, A, B, W]);

  // ── 3. ランプをこえて終わり → 途中でやめる → 解散 ──
  await press(H, /^もう一回あそぶ$/);
  await press(C, /^退出する$/);
  await sees(C, '3 退出できる', ['ルームを作る', 'ルームに参加する']);
  await press(H, null, { sel: '.kag-check' });
  await sees(H, '3 遊ぶ人は2人', '参加者（遊ぶ人2人）');
  await press(H, /^1〜8/, { sel: '.kag-radio' });
  await sees(A, '3 数字の設定が届く', 'カギの数字は1〜8');
  await press(H, /^なし$/, { sel: '.kag-radio' });
  await sees([A, B, W], '3 こんどのルール', ['カギの数字は1〜8', 'ワナのカギなし', 'まちがえてよいのは2回']);
  views = [[null, H], ['あお', A], ['みみ', B], [null, W]];
  await start('3', 8, 0, ['あお', 'みみ']);
  for (const n of g.order) await show(n);
  for (let k = 0; k < 3; k++) await bad();
  await sees([H, A, B, W], '3 警報で終わり', ['今回はここまで', 'ランプが全部ついたあとにまちがえて、警報が鳴っちゃった。', 'あけたカギは0/32本']);
  await scene('3 警報', [H, A, B, W]);
  await press(H, /^もう一回あそぶ$/);
  await start('4', 8, 0, ['あお', 'みみ']);
  await show(g.order[0]);
  await hides([A, B, W], '4 やめるはホストだけ', 'ゲームをやめて待合室へ戻る');
  await press(H, /^ゲームをやめて待合室へ戻る$/);
  await sees([H, A, B, W], '4 やめると待合室へ', ['みんながそろうのを待っています', '参加者（遊ぶ人2人）']);
  await room(code, '4 配ったカギは消える', (r) => r.status === 'waiting' && !r.game);
  await press(A, /^退出する$/);
  await sees([H, B, W], '4 退出した人は、参加者から消える', '参加者（遊ぶ人1人）');
  await press(H, /^ルームを閉じる$/);
  await room(code, 'ルームは消える', (r) => r === null);
  await sees(B, '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームを作る']);
  await sees(W, 'みせる画面にも知らせる', 'このルームは閉じられました');
});
