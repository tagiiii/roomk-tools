// 英語いろならべ — 遊びの状態の単体テスト（data.js・game.js）。node tests/eigo-iro-narabe/logic.test.cjs
const path = require('path').resolve(__dirname, '../../apps/eigo-iro-narabe');
global.window = {};
require(path + '/data.js'); require(path + '/game.js');
const D = window.IroData;
const { initial, reduce, act, normalize, LEVELS, canPlay } = window.IroGame;
let fails = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fails++; } else console.log('ok', m); };
const solveOrder = (G) => { const o = G.order; o.roles.forEach((r, k) => { const n = G.order.cards.findIndex((c, i) => c.role === r && !G.order.seats.includes(i)); G = reduce(G, act.orderMove(G, n, k)); }); return G; };
const EXPECT = { 1: ['do'], 2: ['do'], 3: ['do', 'be'], 4: ['do', 'be', 'p1', 'p2', 'p3'], 5: ['do', 'be', 'n1', 'n2', 'q1', 'q2'], 6: ['do', 'be', 'p1', 'p2', 'p3', 'n1', 'n2', 'q1', 'q2'] };
const DO_KINDS = ['do', 'p1', 'p2', 'n1', 'q1'];
let G = initial();
for (const st of [1, 2, 3, 4, 5, 6]) {
  G = reduce(G, act.stage(st));
  for (const lv of ['easy', 'normal', 'hard']) {
    let bad = '';
    const kinds = new Set();
    for (let t = 0; t < 300; t++) {
      G = reduce(G, act.level(G, lv));
      const o = G.order;
      kinds.add(o.kind);
      const need = o.roles.length + LEVELS[lv].decoys;
      if (o.cards.length !== need) bad = 'count ' + o.key + ' ' + o.cards.map(c => c.en);
      if (new Set(o.cards.map(c => c.en)).size !== o.cards.length) bad = 'dup ' + o.cards.map(c => c.en);
      if (!o.roles.every(r => o.cards.some(c => c.role === r))) bad = 'missing role';
      if (o.ja[0].role !== 'who') bad = 'ja start';
      if ((o.kind === 'q1' || o.kind === 'q2') !== (o.end === '?')) bad = 'end';
      if (DO_KINDS.includes(o.kind) && o.parts.find(p => p.role === 'who') && D.BE_SUBJECTS.some(b => b.one && b.en === o.parts.find(p => p.role === 'who').en)) bad = 'third person with verb ' + o.key;
      if (o.kind === 'q1' && o.parts[1].en === 'I') bad = 'Do I';
      const g2 = solveOrder(JSON.parse(JSON.stringify(G)));
      if (!g2.order.done) bad = 'not solvable ' + o.key;
      if (st >= 2 && st <= 5) {
        const f = G.find;
        if (!f.cards.every(c => f.chunks.some(ch => ch.role === c.role))) bad = 'find token without chunk ' + f.key;
        let g3 = JSON.parse(JSON.stringify(G));
        g3.find.cards.forEach((c, n) => { g3 = reduce(g3, act.findMove(g3, n, g3.find.chunks.findIndex((ch, k) => ch.role === c.role && g3.find.seats[k] < 0))); });
        if (!g3.find.done) bad = 'find not solvable ' + f.key;
      }
    }
    ok(!bad, `stage${st} ${lv}: 300 problems valid ${bad}`);
    ok(EXPECT[st].every(k => kinds.has(k)) && [...kinds].every(k => EXPECT[st].includes(k)), `stage${st} ${lv}: kinds ${[...kinds].sort()}`);
  }
}
// decoys are the instructive traps
G = reduce(G, act.stage(4));
let trapOk = true;
for (let t = 0; t < 200; t++) {
  G = reduce(G, act.level(G, 'normal'));
  const o = G.order;
  if (o.kind === 'p1') { const P = D.PRONOUNS.find(p => p.obj === o.parts[2].en); const d = o.cards.find(c => c.role === 'decoy'); if (![P.sub, P.pos, P.own].includes(d.en)) trapOk = false; }
}
ok(trapOk, 'stage4 p1: decoy is another form of the same person');
// wrong form does not finish
do { G = reduce(G, act.level(G, 'normal')); } while (G.order.kind !== 'p1');
let o = G.order;
G = reduce(G, act.orderMove(G, o.cards.findIndex(c => c.role === 'who'), 0));
G = reduce(G, act.orderMove(G, o.cards.findIndex(c => c.role === 'do'), 1));
// 「ふつう」で「いつ・どこ」が付いた場合も、比較する席以外を先に埋める。
if (o.roles.includes('when')) G = reduce(G, act.orderMove(G, o.cards.findIndex(c => c.role === 'when'), o.roles.indexOf('when')));
G = reduce(G, act.orderMove(G, o.cards.findIndex(c => c.role === 'decoy'), 2));
ok(!G.order.done, 'stage4: wrong pronoun form is not done');
G = reduce(G, act.orderMove(G, o.cards.findIndex(c => c.role === 'what'), 2));
ok(G.order.done, 'stage4: right form is done');
// plays per stage
ok(!canPlay('sort', 5) && canPlay('sort', 4) && !canPlay('find', 6) && canPlay('quiz', 4) && !canPlay('quiz', 3) && !canPlay('henteko', 6), 'plays per stage');
G = reduce(G, act.stage(6)); const before = G.screen; G = reduce(G, act.go(G, 'sort'));
ok(G.screen === before, 'go to sort at stage 6 is refused');
// sort stage 4
G = reduce(G, act.stage(4)); G = reduce(G, act.go(G, 'sort'));
ok(G.sort.words.length === 14 && G.screen === 'sort', 'stage4 sort 14 words');
const iMe = D.SORT_WORDS4.findIndex(w => w.en === 'me');
G = reduce(G, act.sortMove(G, iMe, 'what')); G = reduce(G, act.sortCheck(G));
ok(G.sort.ok[iMe], 'me goes to the なにを box');
// henteko stage 5 neg
G = reduce(G, act.stage(5)); let negSeen = 0, objPerson = 0;
for (let t = 0; t < 200; t++) { G = reduce(G, act.hkNew(G)); if (G.hk.neg) negSeen++; }
ok(negSeen > 50 && negSeen < 150, 'stage5 henteko: neg about half (' + negSeen + ')');
G = reduce(G, act.stage(4)); G = reduce(G, act.go(G, 'henteko'));
ok(window.IroGame.hkLists(Object.assign({}, G.hk, { frame: 'do' })).what.some(w => w.en === 'me'), 'stage4 henteko: me in なにを');
// quiz
G = reduce(G, act.go(G, 'quiz'));
ok(G.screen === 'quiz' && G.quiz.cands.length === 4 && new Set(G.quiz.cands.map(c => c.key)).size === 4, 'quiz: 4 different sentences');
G = reduce(G, act.quizGo(G, 'guest'));
ok(G.screen === 'quiz', 'quiz: cannot go before picking');
G = reduce(G, act.quizBy(G, 'guest')); G = reduce(G, act.quizBy(G, 'host'));
ok(G.quiz.by === 'guest', 'quiz: first who-sets wins');
G = reduce(G, act.quizPick(G, 2)); const key = G.quiz.cands[2].key;
G = reduce(G, act.quizGo(G, 'guest'));
ok(G.screen === 'order' && G.order.quizBy === 'guest' && G.order.key === key, 'quiz: order made from the picked sentence');
for (const level of ['hard', 'normal', 'easy']) {
  G = reduce(G, act.level(G, level));
  const q = G.quiz.cands[2];
  ok(G.order.quizBy === 'guest' && G.order.level === level && G.order.end === q.end &&
    JSON.stringify(G.order.parts) === JSON.stringify(q.parts) && JSON.stringify(G.order.ja) === JSON.stringify(q.ja) &&
    G.order.cards.length === q.parts.length + LEVELS[level].decoys && solveOrder(G).order.done, 'quiz: exact sentence at ' + level);
}
const fixed = reduce(G, act.orderMove(G, G.order.tray[0], 0));
ok(JSON.stringify(reduce(fixed, act.level(fixed, 'easy'))) === JSON.stringify(fixed), 'quiz: same level keeps placed cards');
const hard = reduce(G, act.level(G, 'hard'));
const hardQuiz = reduce(hard, act.go(hard, 'quiz', 'host'));
hardQuiz.quiz.cands[0] = window.IroGame.makeSentence(4, '', 'do');
const picked = reduce(hardQuiz, act.quizPick(hardQuiz, 0));
const exact = reduce(picked, act.quizGo(picked, 'host')).order;
ok(exact.parts.length === 3 && exact.deadline > 0 && exact.quizBy === 'host', 'quiz: hard starts without extra words');
G = solveOrder(G); ok(G.order.done, 'quiz: solvable');
const n0 = G.quiz.seq; G = reduce(G, act.quizNew(G)); ok(G.quiz.by === 'guest' && G.quiz.seq !== n0, 'quiz: other sentences keep who');
// normalize: simulate RTDB (drop empty arrays, arrays -> objects)
const rtdb = (v) => { if (Array.isArray(v)) { if (!v.length) return undefined; const o = {}; v.forEach((x, i) => { const y = rtdb(x); if (y !== undefined) o[i] = y; }); return o; } if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach(k => { const y = rtdb(v[k]); if (y !== undefined) o[k] = y; }); return o; } return v; };
G = reduce(G, act.stage(5)); G = reduce(G, act.level(G, 'easy')); G = reduce(G, act.go(G, 'find'));
const N = normalize(rtdb(JSON.parse(JSON.stringify(G))));
ok(JSON.stringify(N.order.cards) === JSON.stringify(G.order.cards) && JSON.stringify(N.find.ja) === JSON.stringify(G.find.ja) && Array.isArray(N.quiz.cands[0].parts) && Array.isArray(N.order.traps || []), 'normalize after RTDB round trip');
const N2 = reduce(N, act.findMove(N, 0, N.find.chunks.findIndex(c => c.role === N.find.cards[0].role)));
ok(N2.find.tray.length === N.find.tray.length - 1, 'move works after normalize');
process.exitCode = fails ? 1 : 0;
