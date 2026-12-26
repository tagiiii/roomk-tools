// コトバペアを、はじめから終わりまで遊ぶ（ホスト・参加者3人）
//  A. 裏向き・12枚・ホストも遊ぶ: 参加の断り → めくり直し・そろわない・そろう・パス・手番の人が抜ける・戻る・途中参加・読み込みなおし
//     → ぜんぶそろえる → もういちど → 1組そろえて見せる → ここまでにする → パックを変える → 解散
//  B. 表向き・16枚・ホストは進行役: 文のパック（前半×後半は「それもつながるかも」）→ 1人だけになる → だれもいなくなる
// 手番・回数・そろった数は、apps/kotoba-pair/AGENTS.md「特有のルール」の表から、この検査の中で別に計算してくらべる
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('./lib.cjs')('kotoba-pair');
const { check, sees, hides, press, scene, room, sleep } = L;

// ひとことメモ（お題のデータ）だけは packs.js から読む
const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../apps/kotoba-pair/packs.js'), 'utf8'), box);
const packOf = (id) => box.window.KotobaPairPacks.find((p) => p.id === id);
const NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯';
const BOARD = '#game-board';

// 盤面と手番の控え。めくる・そろえるたびに、決まりどおりに自分で進める
function table(r, who) {
  const cards = r.board.order.map((id) => r.board.cards[id]);
  const g = { closed: r.mode === 'closed', cards, up: cards.map(() => false), done: cards.map(() => false), order: r.turnOrder, turn: 0, moves: 0, gone: new Set(), pack: packOf(r.packId), who };
  g.now = () => g.order[g.turn];
  g.next = () => { do { g.turn = (g.turn + 1) % g.order.length; } while (g.gone.has(g.now())); };
  g.here = () => Object.entries(who).filter(([n]) => !g.gone.has(n)).map(([, c]) => c);
  g.pairs = () => g.done.filter(Boolean).length / 2;
  g.mate = (i) => cards.findIndex((c, k) => k !== i && c.pairId === cards[i].pairId);
  g.left = () => cards.map((_, i) => i).filter((i) => !g.done[i]);
  // 盤面の文字。裏の札は番号だけ
  g.text = () => cards.map((c, i) => NUM[i] + (!g.closed || g.up[i] || g.done[i] ? c.text : '')).join('');
  return g;
}
const exact = (s) => new RegExp('^' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
const free = (c) => c.page.locator(`${BOARD} button:not([disabled])`).count();
async function until(label, fn, want, timeout = 8000) {
  const end = Date.now() + timeout;
  let v;
  do { v = await fn(); if (v === want) { check(label, true); return; } await sleep(60); } while (Date.now() < end);
  check(label, false, { いま: v, 正しくは: want });
}
// 全員の画面: 盤面・手番・回数・そろった数・押せる札
async function same(g, label, { shown = false } = {}) {
  const here = g.here();
  await sees(here, `${label}: 盤面`, exact(g.text().replace(/\s+/g, '')), { sel: BOARD });
  await sees(here, `${label}: そろった数と回数`, [`そろった${g.pairs()}/${g.cards.length / 2}ためした回数${g.moves}`], { sel: '#game-meta' });
  const me = g.who[g.now()];
  await sees(me, `${label}: 手番の人`, 'あなたの番！', { sel: '#game-turn-text' });
  await sees(here.filter((c) => c !== me), `${label}: 手番の人の名前`, `いまは${g.now()}さんの番`, { sel: '#game-turn-text' });
  for (const c of here) await until(`${label}: 押せる札の数 [${c.label}]`, () => free(c), c === me && !shown ? g.left().length : 0);
  // 裏の札の語は、読み上げの文字にも出ない
  if (g.closed) {
    for (const c of here) {
      const aria = (await c.page.locator(`${BOARD} button`).evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')))).join('');
      check(`${label}: 裏の札の語は読み上げにも出ない [${c.label}]`, g.cards.every((x, i) => aria.includes(`${NUM[i]}番 ${g.up[i] || g.done[i] ? x.text : '裏向きのカード'}`)), aria);
    }
  }
}
const tap = (g, i) => press(g.who[g.now()], new RegExp('^' + NUM[i]), { sel: BOARD + ' button' });
async function pick(g, i, label) { // 1枚目
  await tap(g, i); g.up[i] = true;
  await sees(g.here(), `${label}: 1枚目がみんなに見える`, exact(g.text().replace(/\s+/g, '')), { sel: BOARD });
}
async function second(g, i, j, label, photo) { // 2枚目 → 判定
  await tap(g, j); g.up[j] = true; g.moves += 1;
  const hit = g.cards[i].pairId === g.cards[j].pairId;
  if (hit) g.done[i] = g.done[j] = true;
  if (!(g.closed && hit)) g.next(); // 裏向きでそろえたときだけ、同じ人が続ける
  if (g.pairs() === g.cards.length / 2) return;
  const cross = g.pack.allowCross && g.cards[i].side !== g.cards[j].side;
  const say = hit ? 'つながった！' + g.pack.pairs[+g.cards[i].pairId.slice(1)].note : cross ? 'それもつながるかも！' : 'うーん、ちがうみたい';
  await sees(g.here(), `${label}: 判定の文`, say, { sel: '#game-banner' });
  await same(g, label + '（見せている間）', { shown: true });
  if (photo) await scene(photo, g.here());
  if (g.closed) for (const k of [i, j]) g.up[k] = false;
  await same(g, label);
  await hides(g.here(), `${label}: 判定の文は消える`, say, { sel: '#game-banner' });
}
const play = async (g, i, j, label, photo) => { await pick(g, i, label); await second(g, i, j, label, photo); };
const missOf = (g, i, sideDiff = true) => g.left().find((k) => k !== i && g.cards[k].pairId !== g.cards[i].pairId && (g.cards[k].side !== g.cards[i].side) === sideDiff);
// 結果のペアの一覧: 盤面にならぶ順に「前半 後半 メモ」
const listOf = (g) => {
  const ids = [...new Set(g.cards.filter((_, i) => g.done[i]).map((c) => c.pairId))];
  return ids.map((id) => { const p = g.pack.pairs[+id.slice(1)]; return p.a + p.b + p.note; }).join('').replace(/\s+/g, '');
};

async function make(c, name, options) {
  await L.open(c);
  await press(c, /^ルームをつくる$/);
  await c.page.fill('#create-nickname', name);
  for (const o of options) await press(c, o);
  await press(c, /^ルームをつくる$/, { sel: '#btn-create' });
  await L.waitVisible(c, '#waiting-room-code');
  return (await c.page.textContent('#waiting-room-code')).trim();
}

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 768, height: 1024 } });

  // ── A. 待合室 ──
  const code = await make(H, 'ほすと', [/^裏向き/, /^12枚/]);
  await sees(H, 'A 1人では始められない', 'あと1人ではじめられるよ');
  check('A 始めるボタンは押せない', await H.page.isDisabled('#btn-start-game'));
  await L.open(A);
  await press(A, /^ルームに参加する$/);
  await A.page.fill('#join-nickname', 'ほすと');
  await A.page.fill('#join-code', code.toLowerCase());
  await press(A, /^参加する$/);
  await sees(A, 'A 同じ名前は断る', 'その名前は使われているよ');
  await A.page.fill('#join-nickname', 'あお');
  await press(A, /^参加する$/);
  await L.joinRoom(B, 'みみ', code);
  await sees([H, A, B], 'A 待合室に3人', ['ほすとホスト', 'あお', 'みみ', code]);
  await sees(H, 'A 人数', '3人はいっているよ');
  await hides([A, B], 'A 始めるボタンと設定はホストだけ', ['ゲームをはじめる', '自分もプレイヤーとして']);
  await scene('待合室', [H, A, B]);

  // ── A. 裏向きの1回目 ──
  await press(H, /^ゲームをはじめる$/);
  const who = { ほすと: H, あお: A, みみ: B };
  let r = await room(code, 'A はじまる', (x) => x.status === 'playing' && x.turnOrder?.length === 3);
  let g = table(r, who);
  check('A 12枚で6組', g.cards.length === 12 && new Set(g.cards.map((c) => c.pairId)).size === 6);
  await same(g, 'A はじめ');
  await sees([H, A, B], 'A パックの名前', 'はんたいことば', { sel: '#game-meta' });
  await hides([A, B], 'A ホストの操作はホストだけ', 'ホストの操作');

  await pick(g, 0, 'A 押し間違い');
  await tap(g, 0); g.up[0] = false; // 同じ札を押すと、裏に戻して選び直せる
  await same(g, 'A 選び直し');
  await play(g, 0, missOf(g, 0), 'A そろわない', 'そろわない');
  await play(g, 1, g.mate(1), 'A そろう', 'そろった');
  // 1枚めくってパス: 札は裏に戻り、回数は増えない
  let i = g.left()[0];
  await pick(g, i, 'A パス');
  await press(g.who[g.now()], /^パスする$/);
  g.up[i] = false; g.next();
  await same(g, 'A パスのあと');

  // 手番の「あお」が、1枚めくったまま抜ける → 札は裏に戻り、次の人へ
  while (g.now() !== 'あお') {
    await press(H, /^ホストの操作/);
    await press(H, /^次の人へ$/);
    await press(H, /^ホストの操作/);
    g.next();
    await same(g, 'A 次の人へ');
  }
  i = g.left()[0];
  await pick(g, i, 'A 抜ける前');
  await press(A, /^退出する$/);
  await sees(A, 'A 抜けた人はトップへ', ['ルームをつくる', 'ルームに参加する']);
  g.up[i] = false; g.gone.add('あお'); g.next();
  await same(g, 'A 手番の人が抜けた');
  // 「あお」がもとの順番に戻り、「そら」がいちばん後ろに入る
  await L.joinRoom(A, 'あお', code);
  g.gone.delete('あお');
  await L.joinRoom(C, 'そら', code);
  who.そら = C;
  g.order = [...g.order, 'そら'];
  await same(g, 'A 戻る・途中参加');
  // 手番でない人が読み込みなおしても、続きから（みみ・ホスト）
  const idle = [B, H].find((c) => c !== who[g.now()]);
  await idle.page.reload();
  await L.gate(idle);
  await same(g, 'A 読み込みなおし');
  // 一周して、4人に順番が回る
  for (let k = 0; k < 4; k += 1) {
    await press(who[g.now()], /^パスする$/);
    g.next();
    await same(g, `A 一周 ${k + 1}`);
  }
  // 残りをぜんぶそろえる。そろえた人が続ける
  while (g.left().length) {
    i = g.left()[0];
    await play(g, i, g.mate(i), `A ${g.pairs() + 1}組目`);
  }
  const all = [H, A, B, C];
  await sees(all, 'A 結果: 回数', [`みんなで${g.moves}回でぜんぶそろえた！`, '6組ぜんぶそろったよ']);
  await sees(all, 'A 結果: ペアの一覧', exact(listOf(g)), { sel: '#result-pairs' });
  await hides([A, B, C], 'A もういちどはホストだけ', ['もういちど遊ぶ', 'パックを変えて']);
  await scene('ぜんぶそろえた', all);

  // ── A. もういちど → 1組見せる → ここまで ──
  await press(H, /^もういちど遊ぶ$/);
  r = await room(code, 'A もういちど', (x) => x.status === 'playing' && x.turnOrder?.length === 4);
  g = table(r, who);
  await same(g, 'A もういちどは、裏向き・0回から');
  await sees(all, 'A もういちど: 前の判定の文は残らない', /^$/, { sel: '#game-banner' });
  i = g.left()[1];
  await pick(g, i, 'A 見せる前の1枚');
  await press(H, /^ホストの操作/);
  await press(H, /^1組そろえて見せる$/);
  g.up[i] = false;
  g.done[0] = g.done[g.mate(0)] = true; // 並びの最初の組。回数も手番も動かない
  await same(g, 'A 1組見せた（見せている間）', { shown: true });
  await same(g, 'A 1組見せた');
  await play(g, g.left()[0], missOf(g, g.left()[0], false), 'A 見せたあとも続けられる');
  await scene('ホストの操作', [H]);
  await press(H, /^ここまでにする$/);
  await sees(all, 'A 途中の結果', ['ここまでで1組そろえたよ', 'ためした回数は1回']);
  await sees(all, 'A 途中の結果: ペアの一覧', exact(listOf(g)), { sel: '#result-pairs' });

  // ── A. パックを変える → そろえずに終わる → 解散 ──
  await press(C, /^おわる$/);
  await sees(C, 'A 結果で抜けられる', 'ルームをつくる');
  await room(code, 'A 抜けた人は消える', (x) => !x.players.そら);
  delete who.そら;
  await press(H, /^にてることば$/);
  r = await room(code, 'A 別のパック', (x) => x.status === 'playing' && x.packId === 'nita-1' && x.turnOrder?.length === 3);
  g = table(r, who);
  await same(g, 'A 別のパック');
  await sees([H, A, B], 'A 別のパックの名前', 'にてることば', { sel: '#game-meta' });
  await press(H, /^ここまでにする$/);
  await sees([H, A, B], 'A 1組もそろえない結果', ['ここまでで0組そろえたよ', 'ためした回数は0回', 'まだそろったペアはないよ']);
  await press(H, /^おわる$/);
  await sees([A, B], 'A 閉じたら知らせる', ['ルームが閉じられたよ', 'ルームをつくる']);
  await room(code, 'A ルームは消える', (x) => x === null);

  // ── B. 表向き・進行役 ──
  const code2 = await make(H, 'しんこ', [/文のまえとうしろ/, /^表向き/, /^16枚/]);
  await H.page.click('.kp-check');
  await L.joinRoom(A, 'あお', code2);
  await sees(H, 'B 進行役は人数に入らない', 'あと1人ではじめられるよ');
  await L.joinRoom(B, 'みみ', code2);
  await sees([H, A, B], 'B 進行役のしるし', 'しんこホスト進行役');
  await sees(H, 'B 人数', '遊ぶ人は2人だよ');
  await press(H, /^ゲームをはじめる$/);
  r = await room(code2, 'B はじまる（手番は2人）', (x) => x.status === 'playing' && [...(x.turnOrder || [])].sort().join() === 'あお,みみ');
  const who2 = { しんこ: H, あお: A, みみ: B };
  g = table(r, who2);
  await same(g, 'B はじめから全部見える');
  await hides(H, 'B 進行役にパスはない', 'パスする');
  await scene('表向き', [H, A, B]);
  await play(g, 0, missOf(g, 0, true), 'B 前半と後半', '交差');
  await play(g, 0, missOf(g, 0, false), 'B 同じ側どうし');
  await play(g, 2, g.mate(2), 'B そろえても交代');
  // 手番の人が抜ける → 残った1人が続けられる。その人も抜ける → 待つ表示
  const [first, last] = [g.now(), g.order.find((n) => n !== g.now())];
  await press(who2[first], /^退出する$/);
  g.gone.add(first); g.next();
  await same(g, 'B 残った1人の番');
  i = g.left()[0];
  await play(g, i, missOf(g, i), 'B 1人だけでも続く');
  await press(who2[last], /^退出する$/);
  await sees(H, 'B だれもいない', '遊ぶ人が戻るのを待っています');
  await L.joinRoom(who2[first], first, code2);
  g.gone.delete(first); g.gone.add(last); g.turn = g.order.indexOf(first);
  await same(g, 'B 戻ってきたら、その人の番');
  await press(H, /^ホストの操作/);
  await press(H, /^ここまでにする$/);
  await sees([H, who2[first]], 'B 結果', ['ここまでで1組そろえたよ', `ためした回数は${g.moves}回`]);
  await press(H, /^もういちど遊ぶ$/);
  await sees(H, 'B 人が足りないと始まらない', 'ホストのほかに2人以上ではじめられるよ');
  await press(H, /^おわる$/);
  await sees(who2[first], 'B 閉じたら知らせる', 'ルームが閉じられたよ');
  await room(code2, 'B ルームは消える', (x) => x === null);
});
