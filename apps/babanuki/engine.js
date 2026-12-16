/* ババ抜きのルールだけ。画面・通信に触らない（node でも読める）。
   カードは文字列: マーク（S H D C）＋数（1〜13。1=A 11=J 12=Q 13=K）。ジョーカーは 'X'。
   状態は JSON にできる形だけで持つ（ルームに文字列にして置くため）。
   手札の並びは意味を持つ（引く人は、引かれる人の手札の「何枚目」を選ぶ）。並べかえは本人の「まぜる」だけ。 */
(function (root) {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_MARK = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const PLAYERS_MIN = 2;
  const PLAYERS_MAX = 8;

  const isJoker = (c) => c === 'X';
  const rankOf = (c) => (isJoker(c) ? 0 : Number(c.slice(1)));
  const suitOf = (c) => c[0];
  const rankLabel = (r) => LABEL[r] || String(r);
  const cardLabel = (c) => (isJoker(c) ? 'ジョーカー' : SUIT_MARK[suitOf(c)] + rankLabel(rankOf(c)));
  const clone = (x) => JSON.parse(JSON.stringify(x));

  function makeDeck() {
    const d = [];
    SUITS.forEach((s) => { for (let r = 1; r <= 13; r += 1) d.push(s + r); });
    d.push('X');
    return d;
  }

  function shuffle(a, rnd) {
    const r = rnd || Math.random;
    for (let i = a.length - 1; i > 0; i -= 1) {
      const k = Math.floor(r() * (i + 1));
      [a[i], a[k]] = [a[k], a[i]];
    }
    return a;
  }

  // 手札から同じ数の2枚組をできるだけ捨てる（並びはのこったカードの順のまま）。捨てた組を返す
  function dropPairs(hand) {
    const pairs = [];
    const keep = [];
    const open = {}; // 数 → keep の中の位置
    hand.forEach((c) => {
      if (isJoker(c)) { keep.push(c); return; }
      const r = rankOf(c);
      if (open[r] != null) {
        const k = open[r];
        pairs.push([keep[k], c]);
        keep[k] = null;
        delete open[r];
      } else {
        open[r] = keep.length;
        keep.push(c);
      }
    });
    return { hand: keep.filter((c) => c != null), pairs };
  }

  // まだ手札がある人
  const active = (s, i) => !s.done[i];
  const activeCount = (s) => s.done.filter((d) => !d).length;

  // i の次の、まだ手札がある人（いなければ -1）
  function nextActive(s, i) {
    for (let k = 1; k <= s.n; k += 1) {
      const j = (i + k) % s.n;
      if (active(s, j)) return j;
    }
    return -1;
  }

  // いまの番の人が引く相手（次の、まだ手札がある人）
  function targetOf(s) {
    if (s.over) return -1;
    const j = nextActive(s, s.turn);
    return j === s.turn ? -1 : j;
  }

  // 手札がなくなった人をあがりにする（同じ手で2人あがることもある。番の人を先に）
  function finishEmpty(s, order) {
    const out = [];
    order.forEach((i) => {
      if (!s.done[i] && s.hands[i].length === 0) {
        s.done[i] = true;
        s.places.push(i);
        out.push(i);
      }
    });
    return out;
  }

  // のこりが1人になったらおしまい（その人がジョーカーを持っている）
  function checkOver(s) {
    if (activeCount(s) > 1) return false;
    const last = s.done.findIndex((d) => !d);
    s.over = true;
    s.loser = last;
    if (last >= 0) {
      s.done[last] = true;
      s.places.push(last);
    }
    return true;
  }

  // 配る。first: はじめに引く人（なければ 0）
  function newGame(n, rnd, first) {
    const deck = shuffle(makeDeck(), rnd);
    const hands = Array.from({ length: n }, () => []);
    deck.forEach((c, k) => hands[k % n].push(c));
    const dealt = hands.map((h) => h.length);
    const firstPairs = [];
    const s = {
      n,
      hands: [],
      done: Array(n).fill(false),
      places: [],
      turn: 0,
      seq: 0,
      over: false,
      loser: -1,
      mix: Array(n).fill(0), // まぜた回数（引く人が選んだ「何枚目」が古い並びのものでないか確かめる）
      last: null,
    };
    hands.forEach((h, i) => {
      const r = dropPairs(shuffle(h, rnd));
      s.hands[i] = r.hand;
      firstPairs[i] = r.pairs.length;
    });
    // 配ってすぐに手札がなくなった人（2人のときなどにまれに起きる）
    const fin = finishEmpty(s, Array.from({ length: n }, (_, i) => i));
    const t = Number.isInteger(first) && first >= 0 && first < n ? first : 0;
    s.turn = active(s, t) ? t : nextActive(s, t);
    s.last = { kind: 'start', dealt, pairs: firstPairs, done: fin };
    checkOver(s);
    return s;
  }

  // 番の人 i が、相手の手札の pos 枚目を引く。mix: 選んだときの相手のまぜた回数（ちがえば引かない。null なら見ない）
  // 同じ数があれば、その2枚を捨てる。なければ手札のでたらめな位置に入れる
  // （本物では引いた人が好きな所へ差し込む。いつも右はしだと、引かれた人にジョーカーの位置がわかってしまう）
  function draw(s0, i, pos, mix, rnd) {
    if (!s0 || s0.over || s0.turn !== i) return null;
    const from = targetOf(s0);
    if (from < 0) return null;
    if (mix != null && Number(mix) !== (s0.mix[from] || 0)) return null;
    const src = s0.hands[from];
    if (!Number.isInteger(pos) || pos < 0 || pos >= src.length) return null;
    const s = clone(s0);
    const card = s.hands[from].splice(pos, 1)[0];
    let pair = null;
    const mine = s.hands[i];
    if (!isJoker(card)) {
      const k = mine.findIndex((c) => !isJoker(c) && rankOf(c) === rankOf(card));
      if (k >= 0) pair = [mine.splice(k, 1)[0], card];
    }
    let at = -1;
    if (!pair) {
      at = Math.floor((rnd || Math.random)() * (mine.length + 1));
      mine.splice(at, 0, card);
    }
    const done = finishEmpty(s, [i, from]);
    s.seq += 1;
    s.last = { kind: 'draw', by: i, from, pos, card, pair, at, done, joker: isJoker(card) };
    if (!checkOver(s)) {
      // 次は引かれた人（あがっていたら、その次の人）
      s.turn = active(s, from) ? from : nextActive(s, i);
    }
    return s;
  }

  // 自分の手札をまぜる（並びが変わるだけ。番は進まない）
  function mix(s0, i, rnd) {
    if (!s0 || s0.over || s0.done[i] || s0.hands[i].length < 2) return null;
    const s = clone(s0);
    s.hands[i] = shuffle(s.hands[i], rnd);
    s.mix[i] = (s.mix[i] || 0) + 1;
    return s;
  }

  // CPU が引く場所（どれを引いても同じなので、でたらめに）
  function cpuPick(s, rnd) {
    const from = targetOf(s);
    if (from < 0) return null;
    const r = rnd || Math.random;
    return { pos: Math.floor(r() * s.hands[from].length), mix: s.mix[from] || 0 };
  }

  const api = {
    SUITS, SUIT_MARK, PLAYERS_MIN, PLAYERS_MAX,
    isJoker, rankOf, suitOf, rankLabel, cardLabel,
    makeDeck, shuffle, dropPairs, nextActive, targetOf, activeCount,
    newGame, draw, mix, cpuPick,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BabanukiEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
