// ブラックジャックを、はじめから終わりまで遊ぶ（ホスト・参加者2人・途中から来る1人）
//  A. 待合室 → 6ラウンド（勝ち・負け・引き分け・バースト・ピッタリ21・ディーラーのピッタリ21・チャージ・合間の参加・最後の1人の退出）
//     → ここで終わる → もう一度（配られたままの山札で、同時に押す）→ 途中で終わる → 解散
//  B. ホストが進行だけの回（通信が切れた人を待つ・遊ぶ人がいなくなる）
//  C. 通信が切れた人を、ホストが外して続ける（かける番・引く番・ラウンドの合間）。同じ名前で入り直すと、ポイントはそのまま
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
  const knock = async (c, name, code) => { // 名前とコードを入れて、参加を押す（入れるかどうかは、このあと見る）
    await L.open(c, '?room=' + code);
    await c.page.fill('#top-guest-nickname', name);
    await press(c, /^参加する$/);
  };
  // 画面は開いたまま、通信だけが切れる・つながる
  const online = (c, on) => c.page.evaluate((x) => firebase.database()[x ? 'goOnline' : 'goOffline'](), on);
  // ホストへの確認の窓: 出た文をためて、answer の順に答える（なければ「はい」）。関数なら、窓を開いたままそれを待って「はい」
  const asked = []; const answer = [];
  H.page.removeAllListeners('dialog');
  H.page.on('dialog', async (d) => {
    H.askedAt = Date.now(); asked.push(d.message());
    const a = answer.length ? answer.shift() : true;
    if (typeof a === 'function') await a();
    await (a ? d.accept() : d.dismiss());
  });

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
  await sees(H, 'B 切れた人を待っていることと、進め方がわかる', /みみさんを待ってるよ（通信が切れています）。戻ってこないときは、「待たずに進む」で、いる人だけで続けられるよ待たずに進む$/, { sel: '#game-my' });
  await sees(A, 'B 参加者にも、切れた人がわかる', rx('みみ', p2.みみ, 'ポイント考え中…通信が切れています'), { sel: '#game-members' });
  await hides(H, 'B 「途中で終わる」は、たたんだまま', 'いまのラウンドはなしになるよ');
  await hides(A, 'B 参加者には、案内もボタンも出ない', ['待ってるよ（通信が切れています）', '待たずに進む']);
  await knock(C, 'みみ', code2);
  await sees(C, 'B 切れた人を待つあいだは、入れないとわかる', 'いまは入れないよ。ホストに伝えてね');
  await scene('B 通信が切れた人を待つ', [H, A]);
  const finished = await L.stats(H, 'finish');
  await press(H, /^待たずに進む$/);
  const away2 = { みみ: p2.みみ }; // 外したままの人のポイント（まとめで並ぶ）
  delete p2.みみ; p2.あお += 2; // あおは19、ディーラーは18
  await sees([H, A], 'B 待たずに進むと、いる人だけの結果が出る', rx(/^/, 'あお', /(あなた)?/, p2.あお, 'ポイント勝ち+2'), { sel: '#game-members' });
  check('B 利用回数: 結果まで進めたホストが、1回だけ数える', await L.waitStats(H, 'finish', finished + 1) && !await L.stats(A, 'finish'), await L.stats(A, 'finish'));
  // いる人がだれもいないとき: 次のラウンドは始めない。途中なら、進めようがないので、終え方を案内する
  const before = asked.length;
  await online(A, false);
  await room(code2, 'B 合間に、あおの通信が切れる', (r) => !r.players.あお && r.match.members.あお);
  await press(H, /^次のラウンド$/);
  await L.waitToast(H, '遊ぶ人がつながっていないので、次のラウンドは始められないよ').catch(() => check('B 始められないとわかる', false));
  await room(code2, 'B だれもいなければ、始めない', (r) => r.match.phase === 'settled' && r.match.round === 2 && r.match.members.あお);
  await online(A, true);
  await room(code2, 'B つながると、席に戻る', (r) => !!r.players.あお);
  await press(H, /^次のラウンド$/);
  await sees([H, A], 'B 3回目', 'ラウンド3', { sel: '#game-dealer' });
  check('B どちらも、たずねない', asked.length === before, asked.at(-1));
  await online(A, false);
  await sees(H, 'B だれもいないときは、終え方がわかる', ['あおさんを待ってるよ（通信が切れています）。戻ってこないときは、下の「そのほかの操作」の「途中で終わる」で終われるよ', 'いまのラウンドはなしになるよ']);
  await hides(H, 'B だれもいないときは、待たずに進めない', '待たずに進む');
  await online(A, true);
  await room(code2, 'B もう一度、席に戻る', (r) => !!r.players.あお);
  await press(H, /^途中で終わる$/);
  const sum2 = { ...p2, ...away2 };
  await sees([H, A], 'B まとめは、2回目までの点。外れたままの人も、残しておいたポイントで並ぶ', [...finals(sum2), rx(/^/, best(sum2), 'あお', /(あなた)?/, p2.あお, 'ポイントみみ', away2.みみ, 'ポイント', /$/)], { sel: '#result-main' });
  await press(H, /^もう一度$/);
  await sees([H, A], 'B もう一度は、つながっている人だけ', rx(/^/, 'あお', /(あなた)?/, '20ポイント考え中…', /$/), { sel: '#game-members' });
  await press(A, /^退出する$/);
  await sees(H, 'B 遊ぶ人がいなくなったら、まとめへ', '遊んでいる人がいなくなったよ', { sel: '#result-main' });
  await press(H, /^トップへ戻る$/);
  await room(code2, 'B ルームは消える', (r) => r === null);

  // ── C. 通信が切れた人を、ホストが外して続ける ──
  const code3 = await L.createRoom(H, 'ほすと');
  const host3 = (await L.roomOf(code3)).host;
  for (const [c, name] of [[A, 'あお'], [B, 'みみ'], [C, 'そら']]) await L.joinRoom(c, name, code3);
  await press(H, /^始める$/);
  await sees([H, A, B, C], 'C はじまる', 'ラウンド1', { sel: '#game-dealer' });
  const gone = (names) => room(code3, `C ${names.join('・')}の通信が切れる`, (r) => names.every((n) => !r.players[n] && r.match.members[n]));
  let from = asked.length; // 確認の窓が出た数。見るたびに、ふえた分だけを見る
  const newAsks = () => { const x = asked.slice(from); from = asked.length; return x.join('／'); };
  const lost = '通信が切れているあいだに、ゲームが先に進んだよ。名前とコードは入っているので、ラウンドの合間に「参加する」を押してね。';
  // 外れた人が戻ると、名前とコードの入った参加画面が開く（stay: 知らせが、しばらくたっても残っているかも見る）
  const outed = async (c, name, code, why, { msg = lost, stay } = {}) => {
    await sees(c, why, [msg, '参加する'], { sel: '#screen-guest-join' });
    const [n, k] = await c.page.evaluate(() => ['top-guest-nickname', 'top-guest-code'].map((id) => document.getElementById(id).value));
    check(`${why}: 名前とコードが入っている`, n === name && k === code, [n, k]);
    if (stay) { await L.sleep(3300); await sees(c, `${why}: 知らせが残っている`, msg, { sel: '#screen-guest-join' }); }
  };
  const back = 'は、ラウンドの合間に、同じ名前で入り直せるよ（ポイントはそのまま）';
  const row = (x, ...rest) => rx(x, /(ホスト)?(あなた)?/, ...rest);
  const put = (c, v) => press(c, new RegExp(`^${v}ポイント$`), { sel: '.bj-bet-btn' });
  // 前のラウンドまでの点。みみは33点、そらは7点になっていたことにする
  const p3 = { [host3]: 20, あお: 20, みみ: 33, そら: 7 };
  await L.rest('PATCH', `${L.ROOMS}/${code3}/match`, { points: p3, deck: stack('10 9 10 8 10 7 10 8') });
  await sees([H, A, B, C], 'C 前のラウンドまでの点', [row('みみ', '33ポイント'), row('そら', '7ポイント')], { sel: '#game-members' });

  // C-1. かける番: 切れた人がいても、ほかの人が選んでいるあいだは出さない。止まったら出す
  await online(B, false);
  await gone(['みみ']);
  await put(B, 3); // 切れているのに気づかずに押した
  await put(A, 2);
  await sees(H, 'C ほかの人が選び終わると出る、とわかる', /みみさんを待ってるよ（通信が切れています）。戻ってこないときは、ほかのみんなが選び終わると、ここに「待たずに進む」が出るよ$/, { sel: '#game-my' });
  await hides(H, 'C 「途中で終わる」は、たたんだまま', 'いまのラウンドはなしになるよ');
  await online(C, false);
  await gone(['みみ', 'そら']);
  await sees(H, 'C のこりがホスト本人だけのときは、自分が選び終わると出る、とわかる', /みみ、そらさんを待ってるよ（通信が切れています）。戻ってこないときは、あなたが選び終わると、ここに「待たずに進む」が出るよ$/, { sel: '#game-my' });
  await put(H, 1);
  await sees(H, 'C 切れた人だけを待っているときは、待たずに進める', /みみ、そらさんを待ってるよ（通信が切れています）。戻ってこないときは、「待たずに進む」で、いる人だけで続けられるよ待たずに進む$/, { sel: '#game-my' });
  await hides(A, 'C 参加者には、案内もボタンも出ない', ['待ってるよ（通信が切れています）', '待たずに進む']);
  await scene('C 切れた人だけを待つ', [H, A]);
  answer.push(false);
  await press(H, /^待たずに進む$/);
  let ask = newAsks();
  check('C 進める前に、確かめる', ask === `みみさん、そらさんを待たずに進む？\nいまのラウンドは、いる人だけで続けるよ。みみさん、そらさん${back}`, ask);
  await L.sleep(400);
  await room(code3, 'C 「いいえ」なら、そのまま待つ', (r) => r.match.phase === 'betting' && Object.keys(r.match.members).length === 4);
  // 確かめているあいだに戻った人は、「はい」でも外さない
  answer.push(async () => { await online(C, true); await room(code3, 'C 確かめているあいだに、そらが戻る', (r) => !!r.players.そら); });
  await press(H, /^待たずに進む$/);
  await room(code3, 'C 外すのは、まだいない人だけ。戻った人を待つ', (r) => r.match.phase === 'betting' && Object.keys(r.match.members).join() === [host3, 'あお', 'そら'].sort().join() && r.match.awayPoints.みみ === 33 && Object.keys(r.match.awayPoints).length === 1 && !('みみ' in r.match.points));
  await sees([H, A, C], 'C 外れた人は、並ばない', rx(/^/, row(host3, '20ポイントかけた！'), row('あお', '20ポイントかけた！'), row('そら', '7ポイント考え中…'), /$/), { sel: '#game-members' });
  await online(B, true); // 切れていただけの人が、つながり直した
  await sees(B, 'C 外れた人への文', lost, { sel: '#screen-guest-join' });
  await L.sleep(300);
  check('C 切れたまま押した操作の「もう一度押してね」は、参加画面に重ならない', await B.page.evaluate(() => !document.getElementById('roomk-toast')));
  await outed(B, 'みみ', code3, 'C 外れた人への文', { stay: true });
  await scene('C 外れた人の画面', [B]);
  await B.page.reload(); // 合間を待つあいだに、画面が読み込み直された
  await sees(B, 'C 読み込み直しても、参加の画面のまま', 'ルームに参加する', { sel: '#screen-guest-join' });
  check('C 読み込み直しても、コードは残る', await B.page.inputValue('#top-guest-code') === code3);
  await B.page.fill('#top-guest-nickname', 'みみ');
  await press(B, /^参加する$/);
  await sees(B, 'C ラウンドの途中は、終わったら入れるとわかる', 'いまのラウンドが終わったら入れるよ');
  await put(C, 3);
  // いる人だけに、席の順で配る（みみの分は飛ばす）
  await sees([H, A, C], 'C いる人だけに配る', [row(host3, '20ポイント考え中…10♠9♠合計19'), row('あお', '20ポイント考え中…10♥8♠合計18'), row('そら', '7ポイント考え中…10♦7♠合計17')], { sel: '#game-members' });

  // C-2. 引く番: たずねているあいだに戻ったら進めない。いる人が全員終わっていれば、結果まで進む
  // ホスト本人の通信が切れたときは、自分を外すボタンは出ない
  await online(H, false);
  await sees(H, 'C ホスト本人が切れたとき', `${host3}さんを待ってるよ（通信が切れています）。戻ってこないときは、下の「そのほかの操作」の「途中で終わる」で終われるよ`, { sel: '#game-my' });
  await hides(H, 'C ホスト本人は外せない', '待たずに進む');
  await online(H, true);
  await room(code3, 'C ホストが戻る', (r) => r.hostConnected === true && r.players[host3]);
  await press(H, /^これでストップ$/);
  await press(A, /^これでストップ$/);
  await online(C, false);
  await gone(['そら']);
  answer.push(async () => { await online(C, true); await room(code3, 'C 確かめているあいだに、そらがまた戻る', (r) => !!r.players.そら); });
  await press(H, /^待たずに進む$/);
  await L.waitToast(H, 'そらさんが戻ってきたよ').catch(() => check('C 戻ってきたとわかる', false));
  await room(code3, 'C 戻った人は、外れない', (r) => r.match.phase === 'acting' && r.match.members.そら && r.match.hands.そら.length === 2);
  await online(C, false);
  await gone(['そら']);
  const count = await L.stats(H, 'finish');
  await press(H, /^待たずに進む$/);
  Object.assign(p3, { [host3]: 21, あお: 20 }); // ディーラーは18。19は勝ち、18は引き分け
  await sees([H, A], 'C いる人だけの結果', rx(/^/, row(host3, '21ポイント勝ち+110♠9♠合計19'), row('あお', '20ポイント引き分け±010♥8♠合計18'), /$/), { sel: '#game-members' });
  check('C 利用回数: 結果まで進めたホストが、1回だけ数える', await L.waitStats(H, 'finish', count + 1) && !await L.stats(A, 'finish'));
  await room(code3, 'C 外した人のポイントは、かける前のまま残る', (r) => r.match.phase === 'settled' && r.match.awayPoints.みみ === 33 && r.match.awayPoints.そら === 7 && Object.keys(r.match.points).length === 2);
  await online(C, true);
  await outed(C, 'そら', code3, 'C 外れた人への文（引く番）');

  // C-3. 合間に、同じ名前で入り直す。切れている人がいなければ、たずねずに次のラウンドへ
  for (const x of [B, C]) await press(x, /^参加する$/);
  await sees([H, A, B, C], 'C 入り直しても、ポイントはそのまま', [row('みみ', '33ポイント次のラウンドから参加'), row('そら', '7ポイント次のラウンドから参加')], { sel: '#game-members' });
  await room(code3, 'C 残しておいたポイントは、戻したら消える', (r) => r.match.points.みみ === 33 && r.match.points.そら === 7 && !r.match.awayPoints && Object.keys(r.match.members).length === 4);
  newAsks();
  const fours = await L.stats(H, 'players-4');
  await press(H, /^次のラウンド$/);
  const who3 = { [host3]: H, あお: A, みみ: B, そら: C };
  await round(code3, 2, who3, p3, { [host3]: 1, あお: 1, みみ: 5, そら: 5 }, { [host3]: 0, あお: 0, みみ: 0, そら: 0 }, { cards: '10 9 A K 10 9 10 7 10 8', label: 'C 2回目' });
  ask = newAsks();
  check('C 切れている人がいなければ、たずねない', ask === '', ask);
  check('C 利用回数: 4人', await L.waitStats(H, 'players-4', fours + 1));

  // C-4. 合間に切れている人がいたら、名前を出してたずねる。たずねているあいだに戻った人は外さない
  await A.page.goto('about:blank'); // 画面を閉じた（あとで、同じタブで開き直す）
  await online(B, false);
  await gone(['あお', 'みみ']);
  answer.push(false);
  await press(H, /^次のラウンド$/);
  ask = newAsks();
  check('C 切れている人がいたら、名前を出してたずねる', ask === `あおさん、みみさんの通信が切れているよ。いる人だけで、次のラウンドを始める？\nあおさん、みみさん${back}`, ask);
  await L.sleep(400);
  await room(code3, 'C 「いいえ」なら、始めない', (r) => r.match.phase === 'settled' && r.match.round === 2 && Object.keys(r.match.members).length === 4);
  answer.push(async () => { await online(B, true); await room(code3, 'C たずねているあいだに、みみが戻る', (r) => !!r.players.みみ); });
  const threes = await L.stats(H, 'players-3');
  await press(H, /^次のラウンド$/);
  await room(code3, 'C 外すのは、まだいない人だけ', (r) => r.match.round === 3 && r.match.phase === 'betting' && Object.keys(r.match.members).join() === [host3, 'みみ', 'そら'].sort().join() && JSON.stringify(r.match.awayPoints) === JSON.stringify({ あお: p3.あお }));
  check('C 利用回数: いる人の数', await L.waitStats(H, 'players-3', threes + 1));
  await L.open(A); // 同じタブで開き直した
  await outed(A, 'あお', code3, 'C 開き直した人への文');
  await press(A, /^←戻る$/);
  await press(A, /^ルームに参加する$/);
  await hides(A, 'C トップから開き直すと、知らせは出ない', lost);
  const away3 = { あお: p3.あお }; // 外したままの人のポイント（まとめで並ぶ）
  delete who3.あお; delete p3.あお;
  await round(code3, 3, who3, p3, { [host3]: 1, みみ: 1, そら: 1 }, { [host3]: 0, みみ: 0, そら: 0 }, { cards: '10 9 10 8 10 7 10 8', label: 'C 3回目' });

  // C-5. まとめには、外れたままの人も、残しておいたポイントで並ぶ。もう一度で、そのポイントも消える
  await online(C, false);
  await gone(['そら']);
  await press(H, /^次のラウンド$/);
  await room(code3, 'C 4回目は、そらぬき', (r) => r.match.round === 4 && !r.match.members.そら);
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  away3.そら = p3.そら;
  delete who3.そら; delete p3.そら;
  const sum3 = finals({ ...p3, ...away3 });
  await sees([H, B], 'C まとめに、外れたままの人も並ぶ', sum3, { sel: '#result-main' });
  await online(C, true);
  await sees(C, 'C 外れた人も、まとめのあいだにつながれば、まとめに戻る', ['ホストが「もう一度」を押すと、あなたも参加できるよ', ...sum3]);
  await online(C, false);
  await room(code3, 'C まとめで、そらの通信がまた切れる', (r) => !r.players.そら);
  await press(H, /^もう一度$/);
  const p4 = { [host3]: 20, みみ: 20 };
  await round(code3, 1, who3, p4, { [host3]: 1, みみ: 1 }, { [host3]: 0, みみ: 0 }, { cards: '10 9 10 8 10 8', label: 'C もう一度1回目' });
  await room(code3, 'C もう一度で、残しておいたポイントも消える', (r) => !r.match.awayPoints);
  await online(C, true);
  await outed(C, 'そら', code3, 'C 切れているあいだに、もう一度がはじまった人への文');
  for (const [c, name] of [[A, 'あお'], [C, 'そら']]) await knock(c, name, code3);
  await sees([H, A, C], 'C もう一度のあとに入ると、20点から', ['あお', 'そら'].map((n) => row(n, '20ポイント次のラウンドから参加')), { sel: '#game-members' });

  // C-6. 外れているあいだに、ルームがいっぱいになった
  await press(H, /^次のラウンド$/);
  await sees([H, A, B, C], 'C もう一度2回目', 'ラウンド2', { sel: '#game-dealer' });
  for (const c of [H, A, B]) await put(c, 1);
  await online(C, false);
  await gone(['そら']);
  await press(H, /^待たずに進む$/);
  await room(code3, 'C 待たずに配る', (r) => r.match.phase !== 'betting' && !r.match.members.そら);
  await L.rest('PATCH', `${L.ROOMS}/${code3}/players`, Object.fromEntries(['もも', 'りん', 'なつ', 'ふゆ', 'はる'].map((n, i) => [n, { isHost: false, seat: 10 + i }]))); // ほかの5人が入って、8人になった
  await online(C, true);
  await outed(C, 'そら', code3, 'C いっぱいのときの文', { msg: 'ルームがいっぱいで戻れなかったよ' });
  await hides(C, 'C いっぱいのときは、「参加する」をすすめない', '「参加する」を押してね。');
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await press(H, /^トップへ戻る$/);
  await room(code3, 'C ルームは消える', (r) => r === null);
});
