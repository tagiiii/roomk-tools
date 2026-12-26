// ブラックジャックを、はじめから終わりまで遊ぶ（ホスト・参加者2人・途中から来る1人）
//  A. 待合室 → 6ラウンド（勝ち・負け・引き分け・バースト・ピッタリ21・ディーラーのピッタリ21・チャージ・合間の参加・最後の1人の退出）
//     → ここで終わる → もう一度（配られたままの山札で、同時に押す）→ 途中で終わる → 解散
//  B. ホストが進行だけの回（通信が切れた人を待つ・遊ぶ人がいなくなる）
// 点と勝ち負けは、apps/blackjack/AGENTS.md「ゲームルール」から、この検査の中で別に計算してくらべる。
// A の1〜6ラウンドは、起きてほしい場面を順に出すため、抽選で決まる山札だけを、配る前に並べかえる（操作は全部画面から）
const L = require('./lib.cjs')('blackjack');
const { check, sees, hides, press, scene, room } = L;

// ── トランプ ──
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = '♠♥♦♣';
const face = (id) => RANKS[(id % 52) % 13] + SUITS[Math.floor((id % 52) / 13)];
// 「K 6 A」の並びから山札を作る。残りは使っていない札で104まいにする
function stack(words) {
  const used = new Set();
  const top = words.split(' ').map((w) => { for (let i = RANKS.indexOf(w); ; i += 13) if (!used.has(i)) { used.add(i); return i; } });
  return [...top, ...Array.from({ length: 104 }, (_, i) => i).filter((i) => !used.has(i))];
}
// A は 1 か 11。21をこえないうちの、いちばん大きい数え方
function total(hand) {
  let sums = [0];
  for (const id of hand) {
    const r = RANKS[(id % 52) % 13];
    sums = sums.flatMap((s) => (r === 'A' ? [s + 1, s + 11] : [s + (Number(r) || 10)]));
  }
  const ok = sums.filter((s) => s <= 21);
  return ok.length ? Math.max(...ok) : Math.min(...sums);
}
const pitari = (hand) => hand.length === 2 && total(hand) === 21;
const signed = (d) => (d > 0 ? '+' + d : d < 0 ? '−' + -d : '±0');
const rx = (...parts) => new RegExp(parts.map((p) => (p instanceof RegExp ? p.source : String(p).replace(/\s+/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join(''));

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 812 } });

  // 1ラウンド遊ぶ。who: 名前→画面（席の順）、points: 持ち点（書きかえる）、bets: かける点、draws: 引くまい数（関数なら合計で決める）
  async function round(code, n, who, points, bets, draws, { cards, together, last, watch = [], label = `${n}回目` } = {}) {
    const names = Object.keys(who);
    const all = [...Object.values(who), ...watch];
    const row = (x) => [x, /(ホスト)?(あなた)?/, points[x], 'ポイント'];
    await sees(all, `${label}: かける番`, [`ラウンド${n}ディーラーみんながかけたらカードを配るよ`], { sel: '#game-dealer' });
    await sees(all, `${label}: みんな考え中・点`, names.map((x) => rx(...row(x), '考え中…')), { sel: '#game-members' });
    const m0 = (await L.roomOf(code)).match;
    check(`${label}: 山札は104まい（2組）`, [...m0.deck].sort((a, b) => a - b).join() === Array.from({ length: 104 }, (_, i) => i).join());
    if (cards) await L.rest('PUT', `${L.ROOMS}/${code}/match/deck`, stack(cards));
    const deck = cards ? stack(cards) : m0.deck;
    for (const x of names) {
      const open = await who[x].page.$$eval('.bj-bet-btn', (b) => b.filter((y) => !y.disabled).map((y) => y.textContent.replace(/\D/g, '')).join());
      check(`${label}: 残りの点までかけられる [${x}]`, open === [1, 2, 3, 5].filter((v) => v <= points[x]).join(), { open, points: points[x] });
    }
    const bet = (x) => press(who[x], new RegExp(`^${bets[x]}ポイント$`), { sel: '.bj-bet-btn' });
    if (together) await Promise.all(names.map(bet));
    else {
      for (const [i, x] of names.entries()) {
        await bet(x);
        if (i < names.length - 1) {
          await sees(who[x], `${label}: かけた点と、待っている人`, `${bets[x]}ポイントかけたよ${names.slice(i + 1).join('、')}さんを待ってるよ`, { sel: '#game-my' });
          await sees(all, `${label}: かけたことがわかる`, rx(...row(x), 'かけた！'), { sel: '#game-members' });
        }
      }
    }

    // 配る: 席の順に2まいずつ、さいごにディーラー
    let pos = 0;
    const hand = {}; const done = {};
    const take = () => deck[pos++];
    for (const x of names) { hand[x] = [take(), take()]; if (pitari(hand[x])) done[x] = 'bj'; }
    let dealer = [take(), take()];
    const show = (h, st) => h.map(face).join('') + (st === 'bust' ? `バースト（${total(h)}）` : st === 'bj' ? 'ピッタリ21' : `合計${total(h)}`);
    const state = (x) => rx(...row(x), { bust: 'バースト', stand: 'ストップ', bj: 'ストップ' }[done[x]] || '考え中…', show(hand[x], done[x]));
    const acting = async (when) => {
      await sees(all, `${label} ${when}: みんなの手札`, names.map(state), { sel: '#game-members' });
      await sees(all, `${label} ${when}: ディーラーの2枚目は伏せてある`, rx(/^/, `ラウンド${n}ディーラー${face(dealer[0])}?`, /$/), { sel: '#game-dealer' });
    };
    const left = () => names.filter((x) => !done[x]);
    const act = async (x) => {
      const goal = typeof draws[x] === 'function' ? draws[x] : (h) => h.length < 2 + draws[x];
      while (!done[x]) {
        if (goal(hand[x])) {
          await press(who[x], /^カードを引く$/);
          if (together) { const len = hand[x].length + 1; hand[x] = (await room(code, `${label}: 引いた札が届く`, (r) => r.match.hands[x].length === len)).match.hands[x]; } else hand[x].push(take());
          if (total(hand[x]) > 21) done[x] = 'bust';
          else if (total(hand[x]) === 21) done[x] = 'stand';
          if (!together && left().length) await acting(`${x}が引く`);
          if (!done[x]) await sees(who[x], `${label}: 自分の手札`, hand[x].map(face).join('') + `合計${total(hand[x])}`, { sel: '#game-my' });
        } else { await press(who[x], /^これでストップ$/); done[x] = 'stand'; }
      }
    };
    if (left().length) await acting('配る');
    if (left().length && n === 2) {
      await sees(who[names[1]], `${label}: ピッタリ21は、自動でストップ`, ['ピッタリ21！', 'さんを待ってるよ'], { sel: '#game-my' });
      await hides(who[names[1]], `${label}: ピッタリ21の人に、引くボタンは出ない`, 'カードを引く');
    }
    if (last) { await last({ names, act, hand, left }); return; }
    if (together) {
      await Promise.all(left().map(act));
      pos = names.reduce((s, x) => s + hand[x].length, 2);
      check(`${label}: 同時に引いても、同じ札は配られない`, new Set([...dealer, ...names.flatMap((x) => hand[x])]).size === pos, hand);
      check(`${label}: 山札の上から順に配られる`, [...dealer, ...names.flatMap((x) => hand[x])].sort().join() === deck.slice(0, pos).sort().join());
    } else for (const x of left()) await act(x);

    // ディーラーは、ストップした人がいるときだけ、17以上になるまで引く
    if (names.some((x) => done[x] === 'stand')) while (total(dealer) < 17) dealer = [...dealer, take()];
    const d = total(dealer);
    const boss = pitari(dealer);
    await sees(all, `${label}: ディーラーの手札`, rx(dealer.map(face).join(''), boss ? 'ディーラーはピッタリ21！' : d > 21 ? `ディーラーはバースト（${d}）` : `ディーラーは${d}`, /$/), { sel: '#game-dealer' });
    for (const x of names) {
      const h = total(hand[x]);
      let res; let delta;
      if (done[x] === 'bust') { res = '負け'; delta = -bets[x]; }
      else if (done[x] === 'bj') { res = boss ? '引き分け' : 'ピッタリ21'; delta = boss ? 0 : bets[x] * 2; }
      else if (d <= 21 && (boss || h < d)) { res = '負け'; delta = -bets[x]; }
      else if (h === d) { res = '引き分け'; delta = 0; }
      else { res = '勝ち'; delta = bets[x]; }
      points[x] += delta;
      const charge = points[x] <= 0;
      if (charge) points[x] = 10;
      const main = { 負け: '負け…', 引き分け: '引き分け', 勝ち: '勝ち！', ピッタリ21: 'ピッタリ21！' }[res];
      await sees(who[x], `${label}: 自分の結果 ${x}`, [`あなたのポイント${points[x]}`, `${main}${signed(delta)}ポイント`, `かけたポイント:${bets[x]}`], { sel: '#game-my' });
      await sees(all, `${label}: ${x}の結果と点`, rx(...row(x), `${res}${signed(delta)}`, charge ? 'チャージ+10' : '', show(hand[x], done[x])), { sel: '#game-members' });
      const why = (await L.seen(who[x], '#game-my'));
      check(`${label}: チャージの知らせは、0になった人だけ [${x}]`, why.includes('ポイントが0になったから、10ポイントチャージしたよ') === charge, why);
      check(`${label}: 21で負けたわけは、その人だけ [${x}]`, why.includes('ディーラーがピッタリ21のときは') === (res === '負け' && h === 21), why);
    }
    await hides([A, B, C].filter((c) => all.includes(c)), `${label}: 進めるボタンはホストだけ`, [/次のラウンド(?!」)/, 'ここで終わる'], { sel: '#game-my' });
  }
  const best = (points) => {
    const max = Math.max(...Object.values(points));
    return 'いちばん多かったのは' + Object.keys(points).filter((x) => points[x] === max).join('さん、') + 'さん！';
  };
  const finals = (points) => [best(points), ...Object.entries(points).map(([x, p]) => rx(x, /(あなた)?/, p, 'ポイント'))];

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, '1人でも始められる', [code, '遊ぶ人1人', '1人でも始められるよ']);
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await sees([H, A, B], '待合室に3人が並ぶ', [host + 'ホスト', 'あお', 'みみ', '遊ぶ人3人'], { sel: '#screen-lobby' });
  await hides([A, B], '始める・設定はホストだけ', [/始める(?!の)/, '自分もプレイヤーとして参加する', 'リンクをコピー']);
  await scene('待合室', [H, A, B]);

  // ── A. 6ラウンド ──
  await press(H, /^始める$/);
  const who = { [host]: H, あお: A, みみ: B };
  const points = { [host]: 20, あお: 20, みみ: 20 };
  const bet = (h, a, m) => ({ [host]: h, あお: a, みみ: m });
  const next = () => press(H, /^次のラウンド$/);
  // 1: ホストは20で勝ち、2人はバースト。ディーラーは 9＋5＋5＝19
  await round(code, 1, who, points, bet(5, 3, 5), bet(0, 1, 2), { cards: 'K Q 10 6 5 7 9 5 J 3 9 5' });
  await scene('1回目の結果', [H, A, B]);
  await next();
  // 2: 引き分け・ピッタリ21（2倍）・17で負け
  await round(code, 2, who, points, bet(2, 5, 5), bet(0, 0, 0), { cards: 'K 8 A K 9 8 Q 8' });
  await scene('2回目の結果', [H, A, B]);
  await next();
  // 3: ディーラーがピッタリ21。3まいの21は負け、ピッタリ21は引き分け
  await round(code, 3, who, points, bet(3, 2, 3), bet(1, 0, 0), { cards: '7 7 A Q K J A K 7' });
  await scene('3回目の結果', [H, A, B]);
  await next();
  // 4: ディーラーがバースト。A は 11 から 1 に数えなおす。みみは残り2点になる
  await round(code, 4, who, points, bet(1, 5, 5), bet(0, 2, 1), { cards: '10 2 A 6 K 5 10 6 9 A 8 J' });
  check('4回目まで: 残り2点の人ができた', points.みみ === 2, points);
  await next();
  // 5: みんなバースト。ディーラーは16でも引かない。0点になった人はチャージ
  await L.open(C, '?room=' + code);
  await C.page.fill('#top-guest-nickname', 'そら');
  await press(C, /^参加する$/);
  await sees(C, 'ラウンドの途中は、終わったら入れるとわかる', 'いまのラウンドが終わったら入れるよ');
  await round(code, 5, who, points, bet(5, 1, 2), bet(1, 1, 1), { cards: '10 6 9 7 8 8 J 6 K Q J' });
  await scene('5回目の結果', [H, A, B]);
  await press(C, /^参加する$/);
  who.そら = C; points.そら = 20;
  await sees([H, A, B, C], '合間に来た人は、20点で次から', rx('そら', /(あなた)?/, '20ポイント次のラウンドから参加'), { sel: '#game-members' });
  await next();
  // 6: 最後に残ったみみが退出すると、待たずに結果が出る
  await round(code, 6, who, points, { ...bet(3, 5, 1), そら: 5 }, {}, {
    cards: '10 9 10 7 2 3 K 9 10 8',
    last: async ({ act }) => {
      await Promise.all([press(H, /^これでストップ$/), press(A, /^これでストップ$/), press(C, /^これでストップ$/)]);
      await sees([H, A, C], '6回目: みみを待つ', 'みみさんを待ってるよ', { sel: '#game-my' });
      await press(B, /^退出する$/);
      await sees(B, '遊んでいる途中でも退出できる', ['ルームを作る', 'ルームに参加する']);
    },
  });
  delete who.みみ; delete points.みみ;
  points[host] += 3; points.あお -= 5; points.そら += 5; // ディーラー18 対 19・17・19
  await sees([H, A, C], '6回目: 残った人の結果', [rx(host, /ホスト(あなた)?/, points[host], 'ポイント勝ち+3'), rx('あお', /(あなた)?/, points.あお, 'ポイント負け−5'), rx('そら', /(あなた)?/, points.そら, 'ポイント勝ち+5')], { sel: '#game-members' });
  await hides([H, A, C], '6回目: 退出した人は並ばない', 'みみ', { sel: '#game-members' });

  // ── A. まとめ → もう一度 → 途中で終わる ──
  await press(H, /^ここで終わる$/);
  await sees([H, A, C], 'まとめ: いちばん多い人と点', finals(points), { sel: '#result-main' });
  await hides([A, C], 'まとめ: もう一度はホストだけ', ['もう一度', 'トップへ戻る']);
  await scene('まとめ', [H, A, C]);
  await L.joinRoom(B, 'みみ', code);
  await sees(B, 'まとめ中に来た人は、もう一度を待つ', ['ホストが「もう一度」を押すと、あなたも参加できるよ', best(points)]);
  await press(H, /^もう一度$/);
  const who2 = { [host]: H, あお: A, そら: C, みみ: B };
  const points2 = Object.fromEntries(Object.keys(who2).map((x) => [x, 20]));
  await sees([H, A, B, C], 'もう一度: 20点から', Object.keys(who2).map((x) => rx(x, /(ホスト)?(あなた)?/, '20ポイント考え中…')), { sel: '#game-members' });
  const till = (n) => (h) => total(h) < n;
  await round(code, 1, who2, points2, { [host]: 5, あお: 3, そら: 2, みみ: 1 }, { [host]: till(17), あお: till(15), そら: till(18), みみ: till(12) }, { together: true, label: 'もう一度1回目' });
  await press(H, /^次のラウンド$/);
  await sees([H, A, B, C], 'もう一度: 2回目', 'ラウンド2', { sel: '#game-dealer' });
  await press(A, /^5ポイント$/, { sel: '.bj-bet-btn' });
  await hides([A, B, C], '途中で終わるは、ホストだけ', ['途中で終わる', 'そのほかの操作']);
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await sees([H, A, B, C], '途中で終わる: 終わったラウンドまでの点', finals(points2), { sel: '#result-main' });
  await press(C, /^退出する$/);
  await sees(C, 'まとめから退出できる', 'ルームに参加する');
  await press(H, /^トップへ戻る$/);
  await room(code, 'ホストが戻ると、ルームは消える', (r) => r === null);
  await sees([A, B], '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームを作る']);

  // ── B. ホストは進行だけ ──
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await press(H, null, { sel: '#lobby-host-setting label' });
  await sees(H, 'B 遊ぶ人0人では始められない', ['遊ぶ人0人', '遊ぶ人があと1人必要だよ']);
  check('B 始めるは押せない', await H.page.isDisabled('#btn-start'));
  await L.joinRoom(A, 'あお', code2);
  await L.joinRoom(B, 'みみ', code2);
  await sees([H, A, B], 'B 進行役の札と、遊ぶ人2人', [host2 + 'ホスト進行役', '遊ぶ人2人']);
  await press(H, /^始める$/);
  await sees(H, 'B 進行役の案内', ['あなたは進行役だよ', 'あお、みみさんがかけるのを待ってるよ'], { sel: '#game-my' });
  const p2 = { あお: 20, みみ: 20 };
  await round(code2, 1, { あお: A, みみ: B }, p2, { あお: 1, みみ: 5 }, { あお: 0, みみ: 0 }, { cards: '10 9 10 8 10 8', watch: [H], label: 'B 1回目' });
  await hides([H, A, B], 'B みんなの欄に進行役は入らない', host2, { sel: '#game-members' });
  await scene('B 進行だけの結果', [H, A, B]);
  // 合間に画面を閉じた人は、同じ名前で自分の席に戻る（点はそのまま）
  await B.page.evaluate(() => sessionStorage.clear()); // 読み直しではなく、タブを閉じた人にする
  await B.page.goto('about:blank');
  await room(code2, 'B 画面を閉じても、席は残る', (r) => !r.players.みみ && r.match.members.みみ);
  await L.open(B, '?room=' + code2);
  await B.page.fill('#top-guest-nickname', 'みみ');
  await press(B, /^参加する$/);
  await sees([H, A, B], 'B 合間に戻っても、点はそのまま', rx('みみ', /(あなた)?/, p2.みみ, 'ポイント'), { sel: '#game-members' });
  await room(code2, 'B 戻っても、席は増えない', (r) => r.players.みみ && Object.keys(r.match.members).length === 2 && r.match.points.みみ === p2.みみ);
  await press(H, /^次のラウンド$/);
  await L.rest('PUT', `${L.ROOMS}/${code2}/match/deck`, stack('10 9 10 8 10 8'));
  await sees([A, B], 'B 2回目', 'ラウンド2');
  for (const c of [A, B]) await press(c, /^2ポイント$/, { sel: '.bj-bet-btn' });
  await press(A, /^これでストップ$/);
  await B.page.goto('about:blank'); // みみのタブが閉じた
  await sees(H, 'B 切れた人を待っていることと、終え方がわかる', ['みみさんを待ってるよ（通信が切れています）', '途中で終わる', 'いまのラウンドはなしになるよ']);
  await sees(A, 'B 参加者にも、切れた人がわかる', rx('みみ', p2.みみ, 'ポイント考え中…通信が切れています'), { sel: '#game-members' });
  await L.open(C, '?room=' + code2);
  await C.page.fill('#top-guest-nickname', 'みみ');
  await press(C, /^参加する$/);
  await sees(C, 'B 切れた人を待つあいだは、入れないとわかる', 'いまは入れないよ。ホストに伝えてね');
  await scene('B 通信が切れた人を待つ', [H, A]);
  await press(H, /^途中で終わる$/);
  await sees([H, A], 'B まとめは、1回目までの点', finals(p2), { sel: '#result-main' });
  await press(H, /^もう一度$/);
  await sees([H, A], 'B もう一度は、つながっている人だけ', rx(/^/, 'あお', /(あなた)?/, '20ポイント考え中…', /$/), { sel: '#game-members' });
  await press(A, /^退出する$/);
  await sees(H, 'B 遊ぶ人がいなくなったら、まとめへ', '遊んでいる人がいなくなったよ', { sel: '#result-main' });
  await press(H, /^トップへ戻る$/);
  await room(code2, 'B ルームは消える', (r) => r === null);
});
