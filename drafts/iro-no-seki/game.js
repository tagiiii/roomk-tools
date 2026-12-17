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
  const STAGE_IDS = Object.keys(D.STAGES).map(Number);

  // むずかしさ。color=カードの色 / ja=カードの小さい日本語 / seatName=席の名前
  // decoys=まぎれカードの枚数 / longRate=長い文（いつ・どこ つき）が出る割合 / time=制限時間（秒・0はなし）
  // 「見つける」では: findRoles=置くふだ / findDecos=かざりのことばの数（2つのときは前と後ろ）/ jaLine=上の日本語の文を出すか
  const LEVELS = {
    easy:   { color: true,  ja: true,  seatName: true,  decoys: 0, longRate: 0,   time: 0,  findRoles: ['who', 'do'],         findDecos: 1, jaLine: true },
    normal: { color: false, ja: true,  seatName: true,  decoys: 1, longRate: 0.5, time: 0,  findRoles: ['who', 'do', 'what'], findDecos: 1, jaLine: true },
    hard:   { color: false, ja: false, seatName: false, decoys: 2, longRate: 1,   time: 60, findRoles: ['who', 'do', 'what'], findDecos: 2, jaLine: false },
  };
  const stageOf = (n) => D.STAGES[n] || D.STAGES[1];
  const listOf = (stage) => ({ who: stageOf(stage).subjects, do: D.VERBS, what: D.OBJECTS, when: D.EXTRAS, be: D.BE, how: D.HOWS });
  // be の文（段階3から）: だれが ＝ どんな。「だれが」には1人・1つ（is）も出る
  const BE_LISTS = { who: D.BE_SUBJECTS, be: D.BE, how: D.HOWS, when: D.EXTRAS };
  // 文の形。do=だれが どうする なにを / be=だれが ＝ どんな
  const FRAMES = { do: ['who', 'do', 'what'], be: ['who', 'be', 'how'] };
  const isBeTurn = (stage) => Math.random() < (stageOf(stage).beRate || 0);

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
  const otherBase = (prev, list = D.BASE_SENTENCES) => {
    let b;
    do { b = Math.floor(Math.random() * list.length); } while (b === prev && list.length > 1);
    return b;
  };

  // 文の中身を決める。kind=do なら動きの文、be なら be の文。baseIndex はもとの文の番号（同じ文が続かないように）
  function pickCore(kind, prevBase, stage) {
    if (kind === 'be') {
      const baseIndex = otherBase(prevBase, D.BE_SENTENCES);
      const [s, h] = D.BE_SENTENCES[baseIndex];
      const who = D.find(D.BE_SUBJECTS, s);
      return { baseIndex, words: { who, be: { en: D.beFor(who), ja: '＝' }, how: D.find(D.HOWS, h) } };
    }
    const baseIndex = otherBase(prevBase);
    const [s, v, o] = D.BASE_SENTENCES[baseIndex];
    return { baseIndex, words: { who: subjectFor(stage, s), do: D.find(D.VERBS, v), what: D.find(D.OBJECTS, o) } };
  }

  // ── 新しい問題を作る（action を作る側で呼ぶ）──
  function newSort(stage) {
    const words = stageOf(stage).sortWords;
    return {
      seq: newSeq(),
      stage,
      words: shuffle(words.map((_, i) => i)), // 置き場に並ぶ順（ことばの番号）
      placed: words.map(() => ''),            // 入っている箱（'' はまだ）
      ok: words.map(() => false),
      msg: '',
    };
  }

  // 「だれが」: 段階1は元の文のまま。段階2からは、2語以上の人も半分くらい出す
  function subjectFor(stage, baseSubject) {
    if (stage >= 2 && Math.random() < 0.5) return pick(D.SUBJECTS2);
    return D.find(D.SUBJECTS, baseSubject);
  }

  function newOrder(level, prevBase, stage) {
    const lv = LEVELS[level];
    const kind = isBeTurn(stage) ? 'be' : 'do';
    const { baseIndex, words } = pickCore(kind, prevBase, stage);
    const roles = FRAMES[kind].slice();
    if (Math.random() < lv.longRate) {
      words.when = pick(D.EXTRAS);
      roles.push('when');
    }
    const cards = roles.map((r) => ({ en: words[r].en, ja: words[r].ja, role: r, colorRole: r }));
    // まぎれカード: 文に使わない単語を、なるべくちがう種類から選ぶ。
    // 段階3からは、1枚目を be にする（be の文ではちがう形、動きの文では「I am eat」になる形）
    const used = new Set(cards.map((c) => c.en));
    const lists = kind === 'be' ? BE_LISTS : listOf(stage);
    const kinds = stage >= 3 ? ['be'].concat(shuffle(kind === 'be' ? ['who', 'how', 'when'] : ['who', 'do', 'what', 'when']))
      : shuffle(['who', 'do', 'what', 'when']);
    for (let k = 0; k < lv.decoys; k++) {
      const dk = kinds[k % kinds.length];
      const w = dk === 'be' && kind === 'do' ? { en: D.beFor(words.who), ja: '＝' } : pick(lists[dk].filter((x) => !used.has(x.en)));
      used.add(w.en);
      cards.push({ en: w.en, ja: w.ja, role: 'decoy', colorRole: dk });
    }
    return {
      seq: newSeq(),
      level,
      stage,
      kind,
      baseIndex,
      roles,
      words,
      cards,
      seats: roles.map(() => -1),            // 席ごとのカード番号（-1 は空き）
      tray: shuffle(cards.map((_, n) => n)), // 置き場のカード番号
      done: false,
      timedOut: false,
      deadline: lv.time ? Date.now() + lv.time * 1000 : 0,
    };
  }

  // 見つける（段階2から）: 長い文の中の「だれが」「どうする」（「なにを」）に、色のふだを置く。
  // 文のまとまり（chunks）が席、ふだ（cards）がカード。ならべると同じ動かし方（seats / tray）にする
  function newFind(level, prevBase, stage) {
    const lv = LEVELS[level];
    const kind = isBeTurn(stage) ? 'be' : 'do';
    const { baseIndex, words } = pickCore(kind, prevBase, Math.max(stage, 2));
    const core = FRAMES[kind].map((r) => ({ en: words[r].en, ja: words[r].ja, role: r }));
    // かざりのことば: 1つなら前か後ろ、2つなら「いつ」を前・「どこ」を後ろ
    let front = null;
    let back = null;
    if (lv.findDecos >= 2) {
      front = pick(D.EXTRAS.filter((x) => x.kind === 'time'));
      back = pick(D.EXTRAS.filter((x) => x.kind === 'place'));
    } else if (level === 'easy' || Math.random() < 0.5) {
      back = pick(D.EXTRAS);
    } else {
      front = pick(D.EXTRAS);
    }
    const deco = (w) => ({ en: w.en, ja: w.ja, role: 'deco' });
    const chunks = [].concat(front ? [deco(front)] : [], core, back ? [deco(back)] : []);
    // ふだ: do の文は だれが・どうする（・なにを）、be の文は だれが・＝（・どんな）
    const swap = { do: kind === 'be' ? 'be' : 'do', what: kind === 'be' ? 'how' : 'what', who: 'who' };
    const cards = lv.findRoles.map((r) => ({ role: swap[r] }));
    return {
      seq: newSeq(),
      level,
      stage,
      kind,
      baseIndex,
      chunks,
      front: !!front,
      cards,
      seats: chunks.map(() => -1),       // まとまりごとに置いたふだの番号（-1 はなし）
      tray: cards.map((_, n) => n),      // まだ置いていないふだ（青・赤・緑の順）
      done: false,
      timedOut: false,
      deadline: lv.time ? Date.now() + lv.time * 1000 : 0,
    };
  }

  // へんてこ文。段階3からは半分くらい be の文（だれが・どんな・いつどこ を選び、＝ は だれが に合わせて自動で決まる）
  function newHk(stage) {
    const frame = isBeTurn(stage) ? 'be' : 'do';
    const seats = frame === 'be' ? ['who', 'how', 'when'] : stageOf(stage).hkSeats;
    const picks = {};
    seats.forEach((s) => { picks[s] = -1; });
    return { seq: newSeq(), stage, frame, seats: seats.slice(), picks, revealed: false };
  }
  const hkLists = (h) => (h.frame === 'be' ? BE_LISTS : listOf(h.stage));

  function initial() {
    return {
      screen: 'top', stage: 1, optJa: true, level: 'easy',
      sort: newSort(1), order: newOrder('easy', -1, 1), find: newFind('easy', -1, 2), hk: newHk(1),
    };
  }

  // RTDB から読んだ値は、空の配列が消えたり、配列が番号つきのオブジェクトになったりする。読んだら形を戻す
  function normalize(G) {
    const arr = (v, len, fill) => Array.from({ length: len }, (_, k) => (v && v[k] !== undefined ? v[k] : fill));
    const count = (v) => Object.keys(v || {}).length;
    const puzzle = (o, slotsKey) => {
      o[slotsKey] = arr(o[slotsKey], count(o[slotsKey]), '').filter((x) => x !== '');
      o.cards = arr(o.cards, count(o.cards), null).filter(Boolean);
      o.seats = arr(o.seats, o[slotsKey].length, -1);
      o.tray = Object.values(o.tray || {});
    };
    // 前の版で記録した状態には、あとから足した遊びがないことがある。ないものははじめの形で埋める
    const base = initial();
    Object.keys(base).forEach((k) => { if (G[k] === undefined) G[k] = base[k]; });
    G.stage = Number(G.stage) || 1;
    puzzle(G.order, 'roles');
    puzzle(G.find, 'chunks');
    const n = stageOf(G.sort.stage).sortWords.length;
    G.sort.words = arr(G.sort.words, n, 0);
    G.sort.placed = arr(G.sort.placed, n, '');
    G.sort.ok = arr(G.sort.ok, n, false);
    G.hk.seats = Object.values(G.hk.seats || {});
    if (!G.hk.seats.length) G.hk.seats = stageOf(G.hk.stage).hkSeats.slice();
    const picks = {};
    G.hk.seats.forEach((s) => { picks[s] = G.hk.picks && G.hk.picks[s] !== undefined ? G.hk.picks[s] : -1; });
    G.hk.picks = picks;
    return G;
  }

  // ── action を作る（乱数はここで決める）──
  const act = {
    go: (G, screen) => ({
      type: 'go',
      screen,
      sort: screen === 'sort' ? newSort(G.stage) : undefined,
      order: screen === 'order' ? newOrder(G.level, G.order.baseIndex, G.stage) : undefined,
      find: screen === 'find' ? newFind(G.level, G.find.baseIndex, G.stage) : undefined,
      hk: screen === 'henteko' ? newHk(G.stage) : undefined,
    }),
    stage: (n) => ({ type: 'stage', stage: n }),
    ja: (on) => ({ type: 'ja', on: !!on }),
    sortMove: (G, w, seat) => ({ type: 'sortMove', seq: G.sort.seq, w, seat }),
    sortCheck: (G) => ({ type: 'sortCheck', seq: G.sort.seq }),
    sortNew: (G) => ({ type: 'sortNew', sort: newSort(G.stage) }),
    level: (G, level) => ({
      type: 'level',
      level,
      order: newOrder(level, G.order.baseIndex, G.stage),
      find: newFind(level, G.find.baseIndex, G.stage),
    }),
    orderNew: (G) => ({ type: 'orderNew', order: newOrder(G.level, G.order.baseIndex, G.stage) }),
    orderMove: (G, n, target) => ({ type: 'orderMove', seq: G.order.seq, n, target }),
    orderTimeUp: (G) => ({ type: 'orderTimeUp', seq: G.order.seq }),
    findNew: (G) => ({ type: 'findNew', find: newFind(G.level, G.find.baseIndex, G.stage) }),
    findMove: (G, n, target) => ({ type: 'findMove', seq: G.find.seq, n, target }),
    findTimeUp: (G) => ({ type: 'findTimeUp', seq: G.find.seq }),
    hkSet: (G, seat, idx) => ({ type: 'hkSet', seq: G.hk.seq, seat, idx }),
    hkReveal: (G) => ({ type: 'hkReveal', seq: G.hk.seq }),
    hkNew: (G) => ({ type: 'hkNew', hk: newHk(G.stage) }),
  };

  // ── 状態を変える（乱数を使わない）──
  // seq がちがう action（もう次の問題に変わったあとに届いた操作）は捨てる
  const orderCorrect = (o) => o.roles.every((r, k) => o.seats[k] >= 0 && o.cards[o.seats[k]].role === r);
  // 見つける: ふだが全部、同じ役のまとまりに置かれている
  const findCorrect = (f) => f.tray.length === 0 && f.seats.every((n, k) => n < 0 || f.cards[n].role === f.chunks[k].role);

  // カード n を target（'tray' か席の番号）へ。席どうしは入れかえ、席にいたカードは置き場へ
  function move(o, n, target) {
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
      o.seats[si] = other;
    } else {
      o.tray.splice(ti, 1, ...(other >= 0 ? [other] : []));
    }
  }

  function reduce(G0, a) {
    const G = JSON.parse(JSON.stringify(G0));
    switch (a.type) {
      case 'go':
        G.screen = a.screen;
        ['sort', 'order', 'find', 'hk'].forEach((k) => { if (a[k]) G[k] = a[k]; });
        break;
      case 'stage':
        if (STAGE_IDS.includes(a.stage)) G.stage = a.stage;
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
        stageOf(s.stage).sortWords.forEach((w, i) => {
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
        G.find = a.find;
        break;
      case 'orderNew':
        G.order = a.order;
        break;
      case 'orderMove': {
        const o = G.order;
        if (a.seq !== o.seq || o.done) break;
        move(o, a.n, a.target);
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
      case 'findNew':
        G.find = a.find;
        break;
      case 'findMove': {
        const f = G.find;
        if (a.seq !== f.seq || f.done) break;
        move(f, a.n, a.target);
        if (findCorrect(f)) f.done = true;
        break;
      }
      case 'findTimeUp': {
        const f = G.find;
        if (a.seq !== f.seq || f.done) break;
        f.seats = f.chunks.map((c) => f.cards.findIndex((x) => x.role === c.role));
        f.tray = [];
        f.done = true;
        f.timedOut = true;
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
        if (h.seats.every((s) => h.picks[s] >= 0)) h.revealed = true;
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

  return { SEAT_ORDER, FRAMES, LEVELS, STAGE_IDS, stageOf, listOf, hkLists, initial, normalize, reduce, act, shuffle, pick };
})();
