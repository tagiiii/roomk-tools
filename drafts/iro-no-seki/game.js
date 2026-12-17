// いろの席（試作）— 遊びの状態と、状態を変える処理
//
// 2台モードでは、メンターとこどもが同じ状態（G）を持つ。
// 状態は JSON にできる値だけで作り、null は使わない（RTDB が null と空の配列を消すため）。
// 状態を変えるのは reduce(G, action) だけにする。乱数は action を作る側で決めて action に入れるので、
// reduce は同じ入力から必ず同じ結果を返す（本体化で RTDB の transaction に入れられる形）。
'use strict';

window.IroGame = (() => {
  const D = window.IroData;
  const SEAT_ORDER = ['who', 'do', 'what'];

  // むずかしさ。color=カードの色 / ja=カードの小さい日本語 / seatName=席の名前
  // decoys=まぎれカードの枚数 / longRate=長い文（いつ・どこ つき）が出る割合 / time=制限時間（秒・0はなし）
  const LEVELS = {
    easy:   { color: true,  ja: true,  seatName: true,  decoys: 0, longRate: 0,   time: 0 },
    normal: { color: false, ja: true,  seatName: true,  decoys: 1, longRate: 0.5, time: 0 },
    hard:   { color: false, ja: false, seatName: false, decoys: 2, longRate: 1,   time: 60 },
  };
  const LIST_OF = { who: D.SUBJECTS, do: D.VERBS, what: D.OBJECTS, when: D.EXTRAS };

  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const newSeq = () => Math.random().toString(36).slice(2, 10);

  // ── 新しい問題を作る（action を作る側で呼ぶ）──
  function newSort() {
    return {
      seq: newSeq(),
      words: shuffle(D.SORT_WORDS.map((_, i) => i)), // 置き場に並ぶ順（SORT_WORDS の番号）
      placed: D.SORT_WORDS.map(() => ''),            // 入っている箱（'' はまだ）
      ok: D.SORT_WORDS.map(() => false),
      msg: '',
    };
  }

  function newOrder(level, prevBase) {
    const lv = LEVELS[level];
    let baseIndex;
    do { baseIndex = Math.floor(Math.random() * D.BASE_SENTENCES.length); } while (baseIndex === prevBase && D.BASE_SENTENCES.length > 1);
    const [s, v, o] = D.BASE_SENTENCES[baseIndex];
    const words = { who: D.find(D.SUBJECTS, s), do: D.find(D.VERBS, v), what: D.find(D.OBJECTS, o) };
    const roles = SEAT_ORDER.slice();
    if (Math.random() < lv.longRate) {
      words.when = pick(D.EXTRAS);
      roles.push('when');
    }
    const cards = roles.map((r) => ({ en: words[r].en, ja: words[r].ja, role: r, colorRole: r }));
    // まぎれカード: 文に使わない単語を、なるべくちがう種類から選ぶ
    const used = new Set(cards.map((c) => c.en));
    const kinds = shuffle(['who', 'do', 'what', 'when']);
    for (let k = 0; k < lv.decoys; k++) {
      const kind = kinds[k % kinds.length];
      const w = pick(LIST_OF[kind].filter((x) => !used.has(x.en)));
      used.add(w.en);
      cards.push({ en: w.en, ja: w.ja, role: 'decoy', colorRole: kind });
    }
    return {
      seq: newSeq(),
      level,
      baseIndex,
      roles,
      words,
      cards,
      seats: roles.map(() => -1),          // 席ごとのカード番号（-1 は空き）
      tray: shuffle(cards.map((_, n) => n)), // 置き場のカード番号
      done: false,
      timedOut: false,
      deadline: lv.time ? Date.now() + lv.time * 1000 : 0,
    };
  }

  function newHk() {
    return { seq: newSeq(), picks: { who: -1, do: -1, what: -1 }, revealed: false };
  }

  function initial() {
    return { screen: 'top', optJa: true, level: 'easy', sort: newSort(), order: newOrder('easy', -1), hk: newHk() };
  }

  // RTDB から読んだ値は、空の配列が消えたり、配列が番号つきのオブジェクトになったりする。読んだら形を戻す
  function normalize(G) {
    const arr = (v, len, fill) => Array.from({ length: len }, (_, k) => (v && v[k] !== undefined ? v[k] : fill));
    const o = G.order;
    o.roles = arr(o.roles, Object.keys(o.roles || {}).length, '');
    o.cards = arr(o.cards, Object.keys(o.cards || {}).length, null).filter(Boolean);
    o.seats = arr(o.seats, o.roles.length, -1);
    o.tray = Object.values(o.tray || {});
    const n = D.SORT_WORDS.length;
    G.sort.words = arr(G.sort.words, n, 0);
    G.sort.placed = arr(G.sort.placed, n, '');
    G.sort.ok = arr(G.sort.ok, n, false);
    G.hk.picks = Object.assign({ who: -1, do: -1, what: -1 }, G.hk.picks);
    return G;
  }

  // ── action を作る（乱数はここで決める）──
  const act = {
    go: (G, screen) => ({
      type: 'go',
      screen,
      sort: screen === 'sort' ? newSort() : undefined,
      order: screen === 'order' ? newOrder(G.level, G.order.baseIndex) : undefined,
      hk: screen === 'henteko' ? newHk() : undefined,
    }),
    ja: (on) => ({ type: 'ja', on: !!on }),
    sortMove: (G, w, seat) => ({ type: 'sortMove', seq: G.sort.seq, w, seat }),
    sortCheck: (G) => ({ type: 'sortCheck', seq: G.sort.seq }),
    sortNew: () => ({ type: 'sortNew', sort: newSort() }),
    level: (G, level) => ({ type: 'level', level, order: newOrder(level, G.order.baseIndex) }),
    orderNew: (G) => ({ type: 'orderNew', order: newOrder(G.level, G.order.baseIndex) }),
    orderMove: (G, n, target) => ({ type: 'orderMove', seq: G.order.seq, n, target }),
    orderTimeUp: (G) => ({ type: 'orderTimeUp', seq: G.order.seq }),
    hkSet: (G, seat, idx) => ({ type: 'hkSet', seq: G.hk.seq, seat, idx }),
    hkReveal: (G) => ({ type: 'hkReveal', seq: G.hk.seq }),
    hkNew: () => ({ type: 'hkNew', hk: newHk() }),
  };

  // ── 状態を変える（乱数を使わない）──
  // seq がちがう action（もう次の問題に変わったあとに届いた操作）は捨てる
  function orderCorrect(o) {
    return o.roles.every((r, k) => o.seats[k] >= 0 && o.cards[o.seats[k]].role === r);
  }

  function orderMove(o, n, target) {
    const si = o.seats.indexOf(n);
    const ti = o.tray.indexOf(n);
    if (si < 0 && ti < 0) return;
    if (target === 'tray') {
      if (si < 0) return;
      o.seats[si] = -1;
      o.tray.push(n);
      return;
    }
    const j = Number(target);
    if (!(j >= 0 && j < o.seats.length) || si === j) return;
    const other = o.seats[j];
    o.seats[j] = n;
    if (si >= 0) {
      o.seats[si] = other; // 席どうしは入れかえ
    } else {
      o.tray.splice(ti, 1, ...(other >= 0 ? [other] : [])); // 席にいたカードは置き場へ
    }
  }

  function reduce(G0, a) {
    const G = JSON.parse(JSON.stringify(G0));
    switch (a.type) {
      case 'go':
        G.screen = a.screen;
        if (a.sort) G.sort = a.sort;
        if (a.order) G.order = a.order;
        if (a.hk) G.hk = a.hk;
        break;
      case 'ja':
        G.optJa = a.on;
        break;
      case 'sortMove': {
        const s = G.sort;
        if (a.seq !== s.seq) break;
        s.placed[a.w] = a.seat || '';
        s.ok[a.w] = false;
        s.msg = '';
        break;
      }
      case 'sortCheck': {
        const s = G.sort;
        if (a.seq !== s.seq) break;
        let good = 0;
        let back = 0;
        D.SORT_WORDS.forEach((w, i) => {
          if (!s.placed[i]) return;
          if (s.placed[i] === w.seat) {
            s.ok[i] = true;
            good++;
          } else {
            s.placed[i] = '';
            back++;
          }
        });
        const msg = [];
        if (good) msg.push(good + '枚が箱の色になった。');
        if (back) msg.push(back + '枚がもどってきた。ほかの箱かもしれない。');
        s.msg = msg.join(' ') || 'まだ箱にカードがない。';
        break;
      }
      case 'sortNew':
        G.sort = a.sort;
        break;
      case 'level':
        G.level = a.level;
        G.order = a.order;
        break;
      case 'orderNew':
        G.order = a.order;
        break;
      case 'orderMove': {
        const o = G.order;
        if (a.seq !== o.seq || o.done) break;
        orderMove(o, a.n, a.target);
        if (orderCorrect(o)) o.done = true;
        break;
      }
      case 'orderTimeUp': {
        const o = G.order;
        if (a.seq !== o.seq || o.done) break;
        // ×は出さない。正しい順に置いて見せる
        o.seats = o.roles.map((r) => o.cards.findIndex((c) => c.role === r));
        o.tray = o.cards.map((_, n) => n).filter((n) => !o.seats.includes(n));
        o.done = true;
        o.timedOut = true;
        break;
      }
      case 'hkSet': {
        const h = G.hk;
        if (a.seq !== h.seq || h.revealed || !(a.seat in h.picks)) break;
        h.picks[a.seat] = a.idx;
        break;
      }
      case 'hkReveal': {
        const h = G.hk;
        if (a.seq !== h.seq) break;
        if (SEAT_ORDER.every((s) => h.picks[s] >= 0)) h.revealed = true;
        break;
      }
      case 'hkNew':
        G.hk = a.hk;
        break;
      default:
        break;
    }
    return G;
  }

  return { SEAT_ORDER, LEVELS, LIST_OF, initial, normalize, reduce, act, shuffle, pick };
})();
