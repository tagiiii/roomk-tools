// 英語いろならべ — 遊びの状態と、状態を変える処理
//
// 2台モードでは、メンターとこどもが同じ状態（G）を持つ。
// 状態は JSON にできる値だけで作り、null は使わない（RTDB が null と空の配列を消すため）。
// 状態を変えるのは reduce(G, action) だけにする。乱数は action を作る側で決めて action に入れるので、
// reduce は同じ入力から必ず同じ結果を返す（RTDB の transaction に入れられる形）。
'use strict';

window.IroGame = (() => {
  const D = window.IroData;
  const STAGE_IDS = Object.keys(D.STAGES).map(Number);

  // むずかしさ。color=カードの色 / ja=カードの小さい日本語 / seatName=席の名前
  // decoys=まぎれカードの枚数 / longRate=長い文（いつ・どこ つき）が出る割合 / time=制限時間（秒・0はなし）
  // 「見つける」では: findRoles=置くふだ / findDecos=かざりのことばの数（2つのときは前と後ろ）/ jaLine=上の日本語の文を出すか
  // 時計。2台のときはサーバーの時刻に寄せた時計（RoomkRTDB.now）を使い、制限時間を2つの画面でそろえる
  const now = () => (window.RoomkRTDB && typeof window.RoomkRTDB.now === 'function' ? window.RoomkRTDB.now() : Date.now());
  const LEVELS = {
    easy:   { color: true,  ja: true,  seatName: true,  decoys: 0, longRate: 0,   time: 0,  findRoles: ['who', 'do'],         findDecos: 1, jaLine: true },
    normal: { color: false, ja: true,  seatName: true,  decoys: 1, longRate: 0.5, time: 0,  findRoles: ['who', 'do', 'what'], findDecos: 1, jaLine: true },
    hard:   { color: false, ja: false, seatName: false, decoys: 2, longRate: 1,   time: 60, findRoles: ['who', 'do', 'what'], findDecos: 2, jaLine: false },
  };
  const stageOf = (n) => D.STAGES[n] || D.STAGES[1];
  // その段階で、その遊び方が使えるか
  const canPlay = (play, stage) => !D.PLAYS[play] || (stage >= D.PLAYS[play][0] && stage <= D.PLAYS[play][1]);
  const listOf = (stage) => ({
    who: stageOf(stage).subjects,
    do: D.VERBS,
    what: stage >= 4 ? D.OBJECTS.concat(D.PERSON_OBJECTS) : D.OBJECTS,
    when: D.EXTRAS, be: D.BE, how: D.HOWS,
  });
  // be の文（段階3から）: だれが ＝ どんな。「だれが」には1人・1つ（is）も出る
  const BE_LISTS = { who: D.BE_SUBJECTS, be: D.BE, how: D.HOWS, when: D.EXTRAS };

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
  const weighted = (w) => {
    const keys = Object.keys(w);
    let r = Math.random() * keys.reduce((t, k) => t + w[k], 0);
    for (const k of keys) {
      r -= w[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  };

  // ── 文を作る ──
  // 文は { kind, parts:[{role,en,ja}], ja:[{role,text}], end:'.'|'?', longOk, traps:[{en,ja,colorRole}] }。
  // parts は英語の順。ja は日本語の順の色のふだ（いつ・どこ は入れない。使うところで「だれが」のあとに足す）。
  // traps は、まちがえやすいカード（まぎれカードにまず使う）
  const W = (role, w) => ({ role, en: w.en, ja: w.ja });
  const bare = (en) => en.replace(/^(a|an) /, '');
  const beWord = (who) => ({ en: D.beFor(who), ja: '＝' });
  const otherBe = (who) => shuffle(D.BE.filter((b) => b.en !== D.beFor(who))).map((b) => ({ en: b.en, ja: '＝', colorRole: 'be' }));
  // 「だれが」: 段階1は元の文のまま。段階2からは、2語以上の人も半分くらい出す
  function subjectFor(stage, baseSubject) {
    if (stage >= 2 && Math.random() < 0.5) return pick(D.SUBJECTS2);
    return D.find(D.SUBJECTS, baseSubject);
  }
  const base = () => {
    const [s, v, o] = pick(D.BASE_SENTENCES);
    return { s, verb: D.find(D.VERBS, v), obj: D.find(D.OBJECTS, o) };
  };
  // 段階4の「だれが」: 人の形（I・we・they・you）か、2語以上の人
  const personSubject = () => {
    if (Math.random() < 0.4) return { w: pick(D.SUBJECTS2), p: -1 };
    const p = Math.floor(Math.random() * D.PRONOUNS.length);
    return { w: { en: D.PRONOUNS[p].sub, ja: D.PRONOUNS[p].ja }, p };
  };
  // 人の4つの形のうち、正しい形のほかの3つ（まぎれカードにする）
  const otherForms = (P, keep) => [['sub', 'who'], ['obj', 'what'], ['pos', 'pos'], ['own', 'own']]
    .filter(([f], i, all) => f !== keep && P[f] !== P[keep] && all.findIndex(([g]) => P[g] === P[f]) === i)
    .map(([f, role]) => ({ en: P[f], ja: P.ja + (f === 'pos' ? 'の' : f === 'own' ? 'のもの' : ''), colorRole: role }));
  // 自分を自分に（I find me / you and I carry us）にならない組み合わせ。you and I は わたし・あなた・わたしたち と重なる
  const sameOne = (S, o) => o === S.p || (S.w.en === 'you and I' && o <= 2);

  const BUILD = {
    do(stage) {
      const b = base();
      const who = subjectFor(stage, b.s);
      return {
        parts: [W('who', who), W('do', b.verb), W('what', b.obj)],
        ja: [{ role: 'who', text: who.ja + 'が' }, { role: 'what', text: b.obj.ja + 'を' }, { role: 'do', text: b.verb.ja }],
        traps: stage >= 3 ? [{ en: D.beFor(who), ja: '＝', colorRole: 'be' }] : [],
      };
    },
    be() {
      const [s, h] = pick(D.BE_SENTENCES);
      const who = D.find(D.BE_SUBJECTS, s);
      const how = D.find(D.HOWS, h);
      return {
        parts: [W('who', who), W('be', beWord(who)), W('how', how)],
        ja: [{ role: 'who', text: who.ja + 'は' }, { role: 'be', text: '＝' }, { role: 'how', text: how.ja }],
        traps: otherBe(who),
      };
    },
    // なにをの席に人（They find me.）
    p1() {
      const S = personSubject();
      let o;
      do { o = Math.floor(Math.random() * D.PRONOUNS.length); } while (sameOne(S, o));
      const O = D.PRONOUNS[o];
      const verb = pick(D.PERSON_VERBS);
      return {
        parts: [W('who', S.w), W('do', verb), { role: 'what', en: O.obj, ja: O.ja }],
        ja: [{ role: 'who', text: S.w.ja + 'が' }, { role: 'what', text: O.ja + 'を' }, { role: 'do', text: verb.ja }],
        traps: shuffle(otherForms(O, 'obj')),
      };
    },
    // だれの（my）＋もの（We eat our cake.）
    p2() {
      const S = personSubject();
      const P = pick(D.PRONOUNS);
      const b = base();
      const noun = { en: bare(b.obj.en), ja: b.obj.ja };
      return {
        parts: [W('who', S.w), W('do', b.verb), { role: 'pos', en: P.pos, ja: P.ja + 'の' }, W('what', noun)],
        ja: [{ role: 'who', text: S.w.ja + 'が' }, { role: 'pos', text: P.ja + 'の' }, { role: 'what', text: noun.ja + 'を' }, { role: 'do', text: b.verb.ja }],
        traps: shuffle(otherForms(P, 'pos')),
      };
    },
    // 〜のもの（The cake is mine.）
    p3() {
      const who = pick(D.OWN_SUBJECTS);
      const P = pick(D.PRONOUNS);
      return {
        parts: [W('who', who), W('be', beWord(who)), { role: 'own', en: P.own, ja: P.ja + 'のもの' }],
        ja: [{ role: 'who', text: who.ja + 'は' }, { role: 'be', text: '＝' }, { role: 'own', text: P.ja + 'のもの' }],
        longOk: false,
        traps: shuffle(otherForms(P, 'own')),
      };
    },
    // don't（We don't eat curry.）
    n1(stage) {
      const b = base();
      const who = subjectFor(stage, b.s);
      return {
        parts: [W('who', who), W('neg', D.NEG_DO), W('do', b.verb), W('what', b.obj)],
        ja: [{ role: 'who', text: who.ja + 'は' }, { role: 'what', text: b.obj.ja + 'を' }, { role: 'do', text: b.verb.neg }],
        traps: [{ en: D.NEG_BE.en, ja: D.NEG_BE.ja, colorRole: 'neg' }, { en: D.beFor(who), ja: '＝', colorRole: 'be' }],
      };
    },
    // not（The cat is not sleepy.）
    n2() {
      const [s, h] = pick(D.BE_SENTENCES);
      const who = D.find(D.BE_SUBJECTS, s);
      const how = D.find(D.HOWS, h);
      return {
        parts: [W('who', who), W('be', beWord(who)), W('neg', D.NEG_BE), W('how', how)],
        ja: [{ role: 'who', text: who.ja + 'は' }, { role: 'be', text: '＝' }, { role: 'how', text: how.neg }],
        traps: [{ en: D.NEG_DO.en, ja: D.NEG_DO.ja, colorRole: 'neg' }].concat(otherBe(who)),
      };
    },
    // Do を前に（Do you eat curry?）。I は出さない
    q1(stage) {
      const b = base();
      let who;
      do { who = subjectFor(stage, b.s); } while (who.en === 'I');
      return {
        parts: [W('q', D.Q_DO), W('who', who), W('do', b.verb), W('what', b.obj)],
        ja: [{ role: 'who', text: who.ja + 'は' }, { role: 'what', text: b.obj.ja + 'を' }, { role: 'do', text: b.verb.ja }, { role: 'q', text: '？' }],
        end: '?',
        traps: [{ en: D.beFor(who), ja: '＝', colorRole: 'be' }, { en: D.NEG_BE.en, ja: D.NEG_BE.ja, colorRole: 'neg' }],
      };
    },
    // ＝ を前に（Are you hungry?）
    q2() {
      const [s, h] = pick(D.BE_SENTENCES);
      const who = D.find(D.BE_SUBJECTS, s);
      const how = D.find(D.HOWS, h);
      return {
        parts: [W('be', beWord(who)), W('who', who), W('how', how)],
        ja: [{ role: 'who', text: who.ja + 'は' }, { role: 'be', text: '＝' }, { role: 'how', text: how.ja }, { role: 'q', text: '？' }],
        end: '?',
        traps: [{ en: D.Q_DO.en, ja: D.Q_DO.ja, colorRole: 'q' }].concat(otherBe(who)),
      };
    },
  };
  const keyOf = (s) => s.parts.map((p) => p.en).join(' ');

  // その段階の出やすさで文を1つ作る。kind を渡すとその形。前と同じ文は続けない
  function makeSentence(stage, prevKey, kind) {
    let s;
    for (let t = 0; t < 8; t++) {
      const k = kind || weighted(stageOf(stage).kinds);
      s = Object.assign({ kind: k, end: '.', longOk: true, traps: [] }, BUILD[k](stage));
      s.key = keyOf(s);
      if (s.key !== prevKey) break;
    }
    return s;
  }

  // ── 新しい問題を作る（action を作る側で呼ぶ）──
  function newSort(stage) {
    const st = stageOf(stage).sortWords ? stage : 4;
    const words = stageOf(st).sortWords;
    return {
      seq: newSeq(),
      stage: st,
      words: shuffle(words.map((_, i) => i)), // 置き場に並ぶ順（ことばの番号）
      placed: words.map(() => ''),            // 入っている箱（'' はまだ）
      ok: words.map(() => false),
      msg: '',
    };
  }

  // いつ・どこ のふだを、日本語の「だれが」のあとに足す
  const withExtras = (ja, extras) => [ja[0]].concat(extras, ja.slice(1));

  // ならべる。sentence を渡すとその文（出題交代）
  function newOrder(level, prevKey, stage, sentence, quizBy) {
    const lv = LEVELS[level];
    const s = sentence || makeSentence(stage, prevKey);
    const parts = s.parts.slice();
    let ja = s.ja;
    // 出題交代では、候補に表示した文をそのまま使う。
    if (!sentence && s.longOk && Math.random() < lv.longRate) {
      const w = pick(D.EXTRAS);
      parts.push(W('when', w));
      ja = withExtras(ja, [{ role: 'when', text: w.ja }]);
    }
    const roles = parts.map((p) => p.role);
    const cards = parts.map((p) => ({ en: p.en, ja: p.ja, role: p.role, colorRole: p.role }));
    // まぎれカード: まず、まちがえやすいカード。足りなければ、文に使わない単語をちがう種類から
    const used = new Set(cards.map((c) => c.en));
    const lists = s.kind === 'be' || s.kind === 'n2' || s.kind === 'q2' || s.kind === 'p3' ? BE_LISTS : listOf(stage);
    const fill = shuffle(['who', 'do', 'what', 'when', 'how'].filter((k) => lists[k]));
    const pool = s.traps.slice();
    for (let k = 0; cards.length < parts.length + lv.decoys; k++) {
      let w = pool.shift();
      if (!w) {
        const dk = fill[k % fill.length];
        const cand = lists[dk].filter((x) => !used.has(x.en));
        if (!cand.length) continue;
        w = Object.assign({ colorRole: dk }, pick(cand));
      }
      if (used.has(w.en)) continue;
      used.add(w.en);
      cards.push({ en: w.en, ja: w.ja, role: 'decoy', colorRole: w.colorRole });
    }
    return {
      seq: newSeq(),
      level,
      stage,
      kind: s.kind,
      key: s.key,
      roles,
      parts,
      ja,
      end: s.end,
      cards,
      seats: roles.map(() => -1),            // 席ごとのカード番号（-1 は空き）
      tray: shuffle(cards.map((_, n) => n)), // 置き場のカード番号
      done: false,
      timedOut: false,
      deadline: lv.time ? now() + lv.time * 1000 : 0,
      quizBy: quizBy || '',                   // 出題交代で出した人（host / guest / solo）。'' はふつうの問題
    };
  }

  // 見つける（段階2〜5）: 長い文の中の「だれが」「どうする」（「なにを」）に、色のふだを置く。
  // 文のまとまり（chunks）が席、ふだ（cards）がカード。ならべると同じ動かし方（seats / tray）にする
  function newFind(level, prevKey, stage) {
    const lv = LEVELS[level];
    const s = makeSentence(Math.min(Math.max(stage, 2), 5), prevKey);
    // だれの（my）は、うしろのものといっしょに1つのまとまり（our cake）
    const core = [];
    s.parts.forEach((p) => {
      const last = core[core.length - 1];
      if (last && last.role === 'pos') core[core.length - 1] = { role: p.role, en: last.en + ' ' + p.en, ja: last.ja + p.ja };
      else core.push(Object.assign({}, p));
    });
    // かざりのことば: 1つなら前か後ろ、2つなら「いつ」を前・「どこ」を後ろ。たずねる文は後ろだけ
    let front = null;
    let back = null;
    if (lv.findDecos >= 2 && s.end === '.') {
      front = pick(D.EXTRAS.filter((x) => x.kind === 'time'));
      back = pick(D.EXTRAS.filter((x) => x.kind === 'place'));
    } else if (level === 'easy' || s.end === '?' || Math.random() < 0.5) {
      back = pick(D.EXTRAS);
    } else {
      front = pick(D.EXTRAS);
    }
    const deco = (w) => ({ en: w.en, ja: w.ja, role: 'deco' });
    const chunks = [].concat(front ? [deco(front)] : [], core, back ? [deco(back)] : []);
    // ふだ: だれが・どうする（・なにを）。be の文では どうする→＝、なにを→どんな／だれのもの
    const has = (r) => core.some((c) => c.role === r);
    const swap = { who: 'who', do: has('do') ? 'do' : 'be', what: ['what', 'how', 'own'].find(has) };
    const cards = lv.findRoles.map((r) => ({ role: swap[r] })).filter((c) => c.role);
    const decos = [front, back].filter(Boolean).map((w) => ({ role: 'deco', text: w.ja }));
    return {
      seq: newSeq(),
      level,
      stage,
      kind: s.kind,
      key: s.key,
      chunks,
      front: !!front,
      end: s.end,
      ja: withExtras(s.ja, decos),
      cards,
      seats: chunks.map(() => -1),       // まとまりごとに置いたふだの番号（-1 はなし）
      tray: cards.map((_, n) => n),      // まだ置いていないふだ（青・赤・緑の順）
      done: false,
      timedOut: false,
      deadline: lv.time ? now() + lv.time * 1000 : 0,
    };
  }

  // へんてこ文。段階3からは半分くらい be の文（だれが・どんな・いつどこ を選び、＝ は だれが に合わせて自動で決まる）。
  // 段階5では半分くらい「しない」の文（don't / not が自動で入る）
  function newHk(stage) {
    const st = stageOf(stage);
    const frame = Math.random() < (st.beRate || 0) ? 'be' : 'do';
    const seats = frame === 'be' ? ['who', 'how', 'when'] : st.hkSeats;
    const picks = {};
    seats.forEach((s) => { picks[s] = -1; });
    return { seq: newSeq(), stage, frame, neg: Math.random() < (st.negRate || 0), seats: seats.slice(), picks, revealed: false };
  }
  const hkLists = (h) => (h.frame === 'be' ? BE_LISTS : listOf(h.stage));

  // 出題交代（段階4〜6）: 出す人が4つの文から1つ選び、バラバラにして相手に出す
  // by=出す人（host / guest / solo。'' はまだ決めていない）
  function newQuiz(stage, by) {
    const cands = [];
    const keys = new Set();
    for (let t = 0; cands.length < 4 && t < 40; t++) {
      const s = makeSentence(stage, '');
      if (keys.has(s.key)) continue;
      keys.add(s.key);
      cands.push(s);
    }
    return { seq: newSeq(), stage, cands, pick: -1, by: by || '' };
  }

  function initial() {
    return {
      screen: 'top', stage: 1, optJa: true, level: 'easy',
      sort: newSort(1), order: newOrder('easy', '', 1), find: newFind('easy', '', 2), hk: newHk(1), quiz: newQuiz(4),
    };
  }

  // RTDB から読んだ値は、空の配列が消えたり、配列が番号つきのオブジェクトになったりする。読んだら形を戻す
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x !== undefined && x !== null) : Object.keys(v || {}).sort((a, b) => a - b).map((k) => v[k]));
  function normalize(G) {
    const arr = (v, len, fill) => Array.from({ length: len }, (_, k) => (v && v[k] !== undefined && v[k] !== null ? v[k] : fill));
    const sentence = (o) => {
      o.parts = list(o.parts);
      o.ja = list(o.ja);
      o.traps = list(o.traps);
      return o;
    };
    const puzzle = (o, slotsKey) => {
      o[slotsKey] = list(o[slotsKey]);
      o.cards = list(o.cards);
      o.seats = arr(o.seats, o[slotsKey].length, -1);
      o.tray = list(o.tray);
      sentence(o);
    };
    // ないものははじめの形で埋める
    const b = initial();
    Object.keys(b).forEach((k) => { if (G[k] === undefined) G[k] = b[k]; });
    G.stage = Number(G.stage) || 1;
    puzzle(G.order, 'roles');
    puzzle(G.find, 'chunks');
    const n = stageOf(G.sort.stage).sortWords.length;
    G.sort.words = arr(G.sort.words, n, 0);
    G.sort.placed = arr(G.sort.placed, n, '');
    G.sort.ok = arr(G.sort.ok, n, false);
    G.hk.seats = list(G.hk.seats);
    if (!G.hk.seats.length) G.hk.seats = stageOf(G.hk.stage).hkSeats.slice();
    const picks = {};
    G.hk.seats.forEach((s) => { picks[s] = G.hk.picks && G.hk.picks[s] !== undefined ? G.hk.picks[s] : -1; });
    G.hk.picks = picks;
    G.quiz.cands = list(G.quiz.cands).map(sentence);
    return G;
  }

  // ── action を作る（乱数はここで決める）──
  const act = {
    // by: 出題交代へ行くときの出す人（もう一回出すとき、前の出す人を引きつぐ）
    go: (G, screen, by) => ({
      type: 'go',
      screen,
      sort: screen === 'sort' ? newSort(G.stage) : undefined,
      order: screen === 'order' ? newOrder(G.level, G.order.key, G.stage) : undefined,
      find: screen === 'find' ? newFind(G.level, G.find.key, G.stage) : undefined,
      hk: screen === 'henteko' ? newHk(G.stage) : undefined,
      quiz: screen === 'quiz' ? newQuiz(G.stage, by) : undefined,
    }),
    stage: (n) => ({ type: 'stage', stage: n }),
    ja: (on) => ({ type: 'ja', on: !!on }),
    sortMove: (G, w, seat) => ({ type: 'sortMove', seq: G.sort.seq, w, seat }),
    sortCheck: (G) => ({ type: 'sortCheck', seq: G.sort.seq }),
    sortNew: (G) => ({ type: 'sortNew', sort: newSort(G.stage) }),
    level: (G, level) => {
      const by = G.screen === 'order' ? G.order.quizBy : '';
      return {
        type: 'level', level, screen: G.screen,
        seq: G.screen === 'find' ? G.find.seq : G.order.seq,
        order: newOrder(level, G.order.key, G.stage, by ? G.quiz.cands[G.quiz.pick] : undefined, by),
        find: newFind(level, G.find.key, G.stage),
      };
    },
    orderNew: (G) => ({ type: 'orderNew', order: newOrder(G.level, G.order.key, G.stage) }),
    orderMove: (G, n, target) => ({ type: 'orderMove', seq: G.order.seq, n, target }),
    orderTimeUp: (G) => ({ type: 'orderTimeUp', seq: G.order.seq }),
    findNew: (G) => ({ type: 'findNew', find: newFind(G.level, G.find.key, G.stage) }),
    findMove: (G, n, target) => ({ type: 'findMove', seq: G.find.seq, n, target }),
    findTimeUp: (G) => ({ type: 'findTimeUp', seq: G.find.seq }),
    hkSet: (G, seat, idx) => ({ type: 'hkSet', seq: G.hk.seq, seat, idx }),
    hkReveal: (G) => ({ type: 'hkReveal', seq: G.hk.seq }),
    hkNew: (G) => ({ type: 'hkNew', hk: newHk(G.stage) }),
    quizPick: (G, i) => ({ type: 'quizPick', seq: G.quiz.seq, i }),
    // by を渡すと出す人をかえる（'' で、どちらが出すかを決めなおす）
    quizNew: (G, by) => ({ type: 'quizNew', quiz: newQuiz(G.stage, by === undefined ? G.quiz.by : by) }),
    quizBy: (G, by) => ({ type: 'quizBy', seq: G.quiz.seq, by }),
    // 選んだ文をバラバラにして出す。by=出した人
    quizGo: (G, by) => ({
      type: 'quizGo',
      seq: G.quiz.seq,
      order: G.quiz.pick >= 0 ? newOrder(G.level, '', G.stage, G.quiz.cands[G.quiz.pick], by) : undefined,
    }),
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
        if (a.screen !== 'top' && !canPlay(a.screen === 'henteko' ? 'henteko' : a.screen, G.stage)) break;
        G.screen = a.screen;
        ['sort', 'order', 'find', 'hk', 'quiz'].forEach((k) => { if (a[k]) G[k] = a[k]; });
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
        if (a.screen !== G.screen || a.seq !== (G.screen === 'find' ? G.find.seq : G.order.seq)) break;
        if (G.level === a.level && (G.screen === 'order' || G.screen === 'find')) break;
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
        const n = hkLists(h)[a.seat].length;
        if (!(a.idx >= 0 && a.idx < n)) break;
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
      case 'quizNew':
        G.quiz = a.quiz;
        break;
      case 'quizBy':
        if (a.seq !== G.quiz.seq || G.quiz.by || !['host', 'guest', 'solo'].includes(a.by)) break;
        G.quiz.by = a.by;
        break;
      case 'quizPick':
        if (a.seq !== G.quiz.seq || !(a.i >= 0 && a.i < G.quiz.cands.length)) break;
        G.quiz.pick = a.i;
        break;
      case 'quizGo':
        if (a.seq !== G.quiz.seq || !a.order) break;
        G.order = a.order;
        G.screen = 'order';
        break;
      default:
        break;
    }
    return G;
  }

  return { now, LEVELS, STAGE_IDS, stageOf, canPlay, listOf, hkLists, makeSentence, initial, normalize, reduce, act, shuffle, pick };
})();
