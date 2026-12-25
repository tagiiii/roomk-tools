// おしつけずかんを、はじめから終わりまで遊ぶ（ホスト・参加者3人・見るだけの画面）
//  A. ホストも遊ぶ4人: ホント・ウソ・こっそり見て回す（全員が見るまで）・読み込みなおし → 8種類そろって負け
//     → 1人抜ける → もう一度（3人で配り直し）→ 同じ生き物4枚で負け → もう一度 → 途中で終わる → 解散
//  B. ホストは進行だけの3人: 手札がなくなって負け → 人が足りないと、もう一度はできない
// 手札・ずかん・ログ・負けは、apps/oshitsuke-zukan/AGENTS.md「ゲームルール」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('oshitsuke-zukan');
const { check, sees, hides, press, scene, room } = L;

const NUM = '①②③④⑤⑥⑦⑧';
const IDS = ['namekuji', 'mukade', 'ka', 'mimizu', 'hebi', 'gejigeji', 'hiru', 'karasu'];
const NAMES = ['ナメクジ', 'ムカデ', 'カ', 'ミミズ', 'ヘビ', 'ゲジゲジ', 'ヒル', 'カラス']; // 生き物は、この並びの番号（0〜7）で持つ
const exact = (s) => new RegExp('^' + s.replace(/\s+/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
const sum = (a) => a.reduce((x, y) => x + y, 0);

// 場の控え。渡す・見る・回す・当てるのたびに、決まりどおりに自分で進める
function table(r, who, { host, board, role = false, opening }) {
  const seats = Object.entries(r.players).sort((a, b) => a[1].seat - b[1].seat).map(([n]) => n).filter((n) => !role || n !== host);
  const hand = {};
  const dex = {};
  for (const n of seats) { hand[n] = Array(8).fill(0); dex[n] = Array(8).fill(0); }
  for (const c of Object.values(r.match.cards)) hand[c.owner][IDS.indexOf(c.kind)] += 1;
  return { who, host, board, role, seats, hand, dex, gone: new Set(), actor: r.match.turn.actor, from: null, card: null, claim: null, seen: [], done: null, log: [opening], loser: null };
}
const clientsOf = (g) => [...new Set([...g.seats, g.host])].filter((n) => !g.gone.has(n)).map((n) => [n, g.who[n]]);
const everyone = (g) => [...clientsOf(g).map(([, c]) => c), g.board];

const rows = (g, me) => (g.role ? `${g.host}ホスト進行役${me === g.host ? 'あなた' : ''}` : '') + g.seats.map((n) => {
  const chips = g.dex[n].map((k, i) => (k ? `${NUM[i]}${NAMES[i]}×${k}` : '')).join('');
  return n + (n === g.host ? 'ホスト' : '') + (n === me ? 'あなた' : '') + `手札${sum(g.hand[n])}枚` + (g.gone.has(n) ? '通信が切れています' : '')
    + (chips || 'ずかんまだなし') + (g.dex[n].filter(Boolean).length === 7 ? 'あと1種類でずかんが全部埋まっちゃう！' : '');
}).join('');
const banner = (g, me) => (g.card === null ? (g.actor === me ? 'あなたの番です。カードを選んでね' : `${g.actor}さんがカードを選んでいます`)
  : `${g.from}さん${g.done ? g.done.judge : g.actor}さん「これは${NAMES[g.claim]}です」`);
const outcome = (g) => `カードは${NAMES[g.card]}でした！${g.done.judge}さんの『${g.done.guess ? 'ホント' : 'ウソ'}』は${g.done.right ? '当たり！' : '外れ…'}カードは${g.done.taker}さんのずかんへ`;

// 全員の画面: 宣言・みんなのずかん・ログ・自分の手札・見たカード（見た人だけ）
async function same(g, label) {
  const log = exact(g.log.slice(-8).join(''));
  await Promise.all([...clientsOf(g), [null, g.board]].map(async ([me, c]) => {
    const p = me ? 'game' : 'board';
    await sees(c, `${label}: 宣言`, exact(banner(g, me)), { sel: `#${p}-banner` });
    await sees(c, `${label}: みんなのずかん`, exact(rows(g, me)), { sel: `#${p}-player-list` });
    await sees(c, `${label}: ログ`, log, { sel: `#${p}-log` });
    await sees(c, `${label}: 結果の欄`, exact(g.done ? outcome(g) : ''), { sel: `#${p}-resolved-panel` });
    if (!me) { await hides(c, `${label}: 見るだけの画面に、手札や見たカードは出ない`, ['あなた', '見たカード']); return; }
    await sees(c, `${label}: 自分の手札`, exact(g.hand[me] ? g.hand[me].map((k, i) => `${NUM[i]}${NAMES[i]}${k}枚`).join('') : ''), { sel: '#game-my-hand' });
    await sees(c, `${label}: 見たカードは、見た人だけ`, exact(g.card !== null && g.seen.includes(me) ? `あなたが見たカード: ${NAMES[g.card]}` : ''), { sel: '#game-seen-reminder' });
    if (me !== g.actor) check(`${label}: 番でない人に、操作は出ない [${me}]`, !(await L.seen(c, '#game-action-area')));
  }));
}

const others = (g, n) => g.seats.filter((x) => x !== n && !g.gone.has(x));
const goOff = (c) => c.page.isDisabled('#game-action-area .btn-primary');
// 宣言と相手をえらぶ
async function aim(g, label, to, claim, can) {
  const c = g.who[g.actor];
  await sees(c, `${label}: えらべる相手`, can.map((n) => n + 'さん'), { sel: '#game-action-area .ozk-target-grid' });
  check(`${label}: えらべない相手は出ない`, await c.page.locator('.ozk-target-btn').count() === can.length);
  check(`${label}: えらぶまでは進めない（前の選択が残らない）`, await goOff(c));
  await press(c, exact(NUM[claim] + NAMES[claim]), { sel: '.ozk-claim-btn' });
  await press(c, exact(to + 'さん'), { sel: '.ozk-target-btn' });
}
async function pass(g, to, kind, claim, label) {
  const me = g.actor;
  const c = g.who[me];
  await aim(g, label, to, claim, others(g, me));
  check(`${label}: カードをえらぶまでは渡せない`, await goOff(c));
  await press(c, exact(`${NUM[kind]}${NAMES[kind]}${g.hand[me][kind]}枚`), { sel: '#game-my-hand button' });
  await press(c, /^渡す$/);
  g.hand[me][kind] -= 1;
  Object.assign(g, { from: me, actor: to, card: kind, claim, seen: [me] });
  g.log.push(`${me}さんが${to}さんにカードを渡した『${NAMES[claim]}です』`);
  await same(g, label);
}
async function peek(g, label) {
  const me = g.actor;
  await press(g.who[me], /^こっそり見る$/);
  g.seen.push(me);
  g.log.push(`${me}さんがカードを見た`);
  await same(g, label);
}
async function forward(g, to, claim, label) {
  const me = g.actor;
  await aim(g, label, to, claim, others(g, me).filter((n) => !g.seen.includes(n)));
  await press(g.who[me], /^回す$/);
  Object.assign(g, { from: me, actor: to, claim });
  g.log.push(`${me}さんが${to}さんに回した『${NAMES[claim]}です』`);
  await same(g, label);
}
async function judge(g, guess, label) {
  const me = g.actor;
  await press(g.who[me], guess ? /^ホント$/ : /^ウソ$/);
  const right = guess === (g.card === g.claim);
  const taker = right ? g.from : me; // 当たりなら直前に出した人、外れなら当てた人が引き取る
  g.dex[taker][g.card] += 1;
  Object.assign(g, { actor: taker, done: { judge: me, guess, right, taker } });
  g.log.push(`${me}さんは『${guess ? 'ホント' : 'ウソ'}』を選んだ → ${right ? '当たり！' : '外れ…'}`);
  // 負け: 同じ4枚 → 8種類 → 手札0枚 の順
  const why = g.dex[taker][g.card] >= 4 ? `ずかんが${NAMES[g.card]}でいっぱいになっちゃった！`
    : g.dex[taker].every(Boolean) ? 'ずかんに8種類全部そろっちゃった！' : !sum(g.hand[taker]) ? '手札が0枚になっちゃった！' : null;
  if (why) { g.loser = `${taker}さんの${why}今回は${taker}さんの負け！`; return; }
  await same(g, label);
}
async function next(g, label) {
  await press(g.who[g.actor], /^次へ$/);
  Object.assign(g, { from: null, card: null, claim: null, seen: [], done: null });
  await same(g, label);
}
// 1枚を、ねらった人に引き取らせる。自分なら本当のことを言って当ててもらい、ほかの人なら外してもらう
async function give(g, taker, kind, label) {
  const me = g.actor;
  const lie = (kind + 3) % 8;
  if (taker === me) { await pass(g, others(g, me)[0], kind, kind, label); await judge(g, true, label + ' → 当たり'); } else {
    await pass(g, taker, kind, lie, label); await judge(g, true, label + ' → 外れ');
  }
  if (!g.loser) await next(g, label + ' → 次へ');
}
// 引き取っても負けない生き物（多く持っているものから）
const safe = (g, n, taker, ban = []) => [...Array(8).keys()].filter((k) => g.hand[n][k] && g.dex[taker][k] < 2 && !ban.includes(k) && (g.dex[taker][k] || g.dex[taker].filter(Boolean).length < 6))
  .sort((a, b) => g.hand[n][b] - g.hand[n][a])[0];
// target が need の生き物をそろえるまで続ける
async function hunt(g, target, need, label) {
  for (let k = 1; k <= 30 && !g.loser; k += 1) {
    const want = need(g.dex[target]);
    const here = want.find((x) => g.hand[g.actor][x]);
    if (here !== undefined) { await give(g, target, here, `${label}${k}`); continue; }
    const owner = others(g, g.actor).find((n) => want.some((x) => g.hand[n][x]));
    await give(g, owner, safe(g, g.actor, owner, owner === target ? want : []), `${label}${k}（番をまわす）`);
  }
}
async function lost(g, label) {
  await sees(clientsOf(g).map(([, c]) => c), `${label}: 負けの文`, exact(g.loser), { sel: '#result-lose-text' });
  await sees(g.board, `${label}: 負けの文（見るだけ）`, exact(g.loser), { sel: '#board-result' });
  for (const [me, c] of clientsOf(g)) {
    await sees(c, `${label}: 最後のずかん [${me}]`, exact(rows(g, me)), { sel: '#result-player-list' });
    await sees(c, `${label}: 最後のカード [${me}]`, exact(outcome(g)), { sel: '#result-resolved-panel' });
    if (me !== g.host) await hides(c, `${label}: もう一度はホストだけ [${me}]`, 'もう一度');
  }
  await sees(g.board, `${label}: 最後のずかん（見るだけ）`, exact(rows(g, null)), { sel: '#board-player-list' });
  await scene(label, everyone(g));
}
async function watch(c, code) {
  await L.open(c);
  await press(c, /^見るだけ$/);
  await c.page.fill('#board-room-code', code.toLowerCase());
  await press(c, null, { sel: '#screen-board-join .btn-primary' });
}

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 768, height: 1024 } });
  const W = await L.newClient('見るだけ', { viewport: { width: 1280, height: 720 } });

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await sees(H, 'A 2人では始められない', 'あと1人待ってね');
  check('A 始めるボタンは押せない', await H.page.isDisabled('#btn-start-game'));
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(C, 'そら', code);
  await watch(W, code);
  await sees([H, A, B, C, W], 'A 待合室に4人', [host + 'ホスト', 'あお', 'みみ', 'そら']);
  await sees([H, A, B, C], 'A 人数', '参加者4人');
  await hides([A, B, C, W], 'A 始めるボタンと設定はホストだけ', ['QRコードを出す', '自分もプレイヤーとして']);
  await scene('待合室', [H, A, B, C, W]);
  await press(H, /始める$/, { sel: '#btn-start-game' });
  let r = await room(code, 'A はじまる', (x) => x.status === 'playing' && x.match?.cards);
  const who = { [host]: H, あお: A, みみ: B, そら: C };
  let g = table(r, who, { host, board: W, opening: 'ゲームが始まりました' });
  check('A 4人に16まいずつ', g.seats.every((n) => sum(g.hand[n]) === 16) && g.seats.length === 4);
  await same(g, 'A はじめ');
  await hides([A, B, C, W], 'A 途中で終わるはホストだけ', 'そのほかの操作');

  // ── A. 見て回す: 1人目が見て読み込みなおし、2人目も見て、最後の人は当てるだけ ──
  const [x, y, z] = others(g, g.actor);
  const k0 = safe(g, g.actor, y);
  await pass(g, x, k0, (k0 + 1) % 8, 'A 渡す');
  await scene('渡された', [who[g.from], who[x], W]);
  await peek(g, 'A 1人目が見た');
  await scene('見た人が回す', [who[x]]);
  await who[x].page.reload();
  await L.gate(who[x]);
  await same(g, 'A 読み込みなおしても、続きから');
  await forward(g, y, (k0 + 2) % 8, 'A 回す');
  await peek(g, 'A 2人目が見た');
  await forward(g, z, k0, 'A もう一度回す');
  await sees(who[z], 'A 全員が見たら、当てるしかない', '回せる相手がいないので「こっそり見る」は選べません');
  check('A 「こっそり見る」は押せない', await who[z].page.locator('#game-action-area .btn-ghost').isDisabled());
  await judge(g, true, 'A 「ホント」が当たり'); // 引き取るのは、最初に出した人ではなく、直前に回した人
  await scene('当たり', [who[z], W]);
  await next(g, 'A 次へ');
  // 「ウソ」が外れると、当てた人が引き取る。当たると、出した人が引き取って、もう一度その人の番
  const k1 = safe(g, g.actor, others(g, g.actor)[1]);
  await pass(g, others(g, g.actor)[1], k1, k1, 'A 本当の宣言');
  await judge(g, false, 'A 「ウソ」が外れ');
  await next(g, 'A 外した人の番');
  const k2 = safe(g, g.actor, g.actor);
  await pass(g, others(g, g.actor)[1], k2, (k2 + 1) % 8, 'A ウソの宣言');
  await judge(g, false, 'A 「ウソ」が当たり');
  await next(g, 'A 当てられた人の番');

  // ── A. 8種類そろって負け → 1人抜ける → もう一度 ──
  const late = 'みみ';
  await hunt(g, late, (d) => d.map((n, i) => (n ? -1 : i)).filter((i) => i >= 0), 'A 8種類へ ');
  await lost(g, 'A 8種類そろった');
  check('A 8種類で負け', /8種類全部/.test(g.loser), g.loser);
  await press(C, /退出する$/);
  await sees(C, 'A 抜けた人はトップへ', ['ルームを作る', 'ルームに参加する']);
  await sees([H, A, B, W], 'A 抜けたことがわかる', '通信が切れています');
  await press(H, /もう一度$/);
  r = await room(code, 'A もう一度は、残った3人だけ', (v) => v.status === 'playing' && Object.keys(v.players).length === 3);
  delete who.そら;
  g = table(r, who, { host, board: W, opening: 'つながっているメンバーでもう一度始まりました' });
  check('A 3人に21まいずつ', g.seats.every((n) => sum(g.hand[n]) === 21) && g.seats.length === 3);
  await same(g, 'A もう一度: ずかんもログも、はじめから');
  await L.open(C, '?room=' + code);
  await C.page.fill('#guest-nickname', 'そら');
  await press(C, /参加する$/, { sel: '#screen-guest-join .btn-primary' });
  await sees(C, 'A 始まったあとは入れない', 'このルームはすでにゲームが始まっています');

  // ── A. 同じ生き物4枚で負け → もう一度 → 途中で終わる ──
  const best = [...Array(8).keys()].sort((a, b) => sum(g.seats.map((n) => g.hand[n][b])) - sum(g.seats.map((n) => g.hand[n][a])))[0];
  await hunt(g, 'あお', () => [best], 'A 同じ4枚へ ');
  await lost(g, 'A 同じ4枚');
  check('A 同じ4枚で負け', g.loser.includes(NAMES[best] + 'でいっぱい'), g.loser);
  await press(H, /もう一度$/);
  r = await room(code, 'A 3回目', (v) => v.status === 'playing');
  g = table(r, who, { host, board: W, opening: 'つながっているメンバーでもう一度始まりました' });
  await same(g, 'A 3回目もはじめから');
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await sees([H, A, B], 'A 途中で終わる', '途中で終わったよ。負けはなし！');
  await sees(W, 'A 途中で終わる（見るだけ）', '負けはなし！');
  await hides([H, A, B, W], 'A 途中で終わったら、負けの文は出ない', 'の負け！');
  await hides([H, A, B], 'A 途中で終わったら、もう一度は出ない', 'もう一度');
  await press(H, /トップへ戻る$/);
  await room(code, 'A ルームは消える', (v) => v === null);
  await sees([A, B, W], 'A 残っていた人に知らせる', ['ルームが終わりました', 'ルームを作る']);

  // ── B. ホストは進行だけ ──
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await H.page.click('.ozk-check');
  await L.joinRoom(A, 'あお', code2);
  await L.joinRoom(B, 'みみ', code2);
  await sees(H, 'B 進行役は人数に入らない', ['遊ぶ人2人', 'あと1人待ってね']);
  await L.joinRoom(C, 'そら', code2);
  await watch(W, code2);
  await sees([H, A, B, C, W], 'B 進行役のしるし', host2 + 'ホスト進行役');
  await press(H, /始める$/, { sel: '#btn-start-game' });
  r = await room(code2, 'B はじまる', (v) => v.status === 'playing' && v.match?.cards);
  // 手札がなくなる終わり方は20手ほどかかるので、最初の人の手札だけ、残り2枚（ちがう生き物）から始める
  const f = r.match.turn.actor;
  const mine = Object.entries(r.match.cards).filter(([, c]) => c.owner === f);
  const keep = [mine[0][0], mine.find(([, c]) => c.kind !== mine[0][1].kind)[0]];
  await L.rest('PATCH', `${L.ROOMS}/${code2}/match/cards`, Object.fromEntries(mine.filter(([id]) => !keep.includes(id)).map(([id]) => [id, null])));
  r = await room(code2, 'B 手札を減らす', (v) => Object.values(v.match.cards).filter((c) => c.owner === f).length === 2);
  const who2 = { [host2]: H, あお: A, みみ: B, そら: C };
  g = table(r, who2, { host: host2, board: W, role: true, opening: 'ゲームが始まりました' });
  await same(g, 'B はじめ');
  await hides(H, 'B 進行役に手札はない', 'あなたの手札');
  await scene('B 進行だけ', [H]);
  // 最後の1枚を渡して、ほかの人が引き取るうちは負けない。自分が引き取ると負け
  const other = others(g, f)[0];
  await give(g, other, g.hand[f].findIndex(Boolean), 'B 残り1枚へ');
  await give(g, f, safe(g, other, f, [g.hand[f].findIndex(Boolean)]), 'B 1枚残っていれば続く');
  await give(g, f, g.hand[f].findIndex(Boolean), 'B 最後の1枚');
  await lost(g, 'B 手札が0枚');
  check('B 手札0枚で負け', g.loser.includes('手札が0枚'), g.loser);
  await press(A, /退出する$/);
  await sees([H, B, C, W], 'B 抜けたことがわかる', 'あお手札');
  await sees(H, 'B 抜けた人のしるし', '通信が切れています');
  await press(H, /もう一度$/);
  await sees(H, 'B 人が足りないと、もう一度はできない', '3人より少ないので、もう一度はできないよ');
  await sees([B, C], 'B 結果のまま', g.loser);
  await press(H, /トップへ戻る$/);
  await sees([B, C, W], 'B 閉じたら知らせる', 'ルームが終わりました');
  await room(code2, 'B ルームは消える', (v) => v === null);
});
