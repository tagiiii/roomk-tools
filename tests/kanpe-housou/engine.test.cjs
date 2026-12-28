// カンペ放送局のルールと原稿のテスト。実行: node tests/kanpe-housou/engine.test.cjs
const E = require("../../apps/kanpe-housou/engine.js");
const D = require("../../apps/kanpe-housou/data.js");
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('  NG', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const ids = (n) => Array.from({ length: n }, (_, i) => 'p' + i);

// 空らんの数
ok(E.blanksFor(2) === 4, 'B1 書く人2人なら空らん4つ');
ok(E.blanksFor(3) === 3 && E.blanksFor(6) === 6, 'B2 3人からは1人1つ');
ok(E.blanksFor(7) === 7, 'B3 7人なら7つ（8人で遊んだとき）');
for (let n = E.MIN; n <= E.MAX; n += 1) {
  const w = n - 1;
  const k = E.blanksFor(w);
  ok(k <= E.LINES, 'B4 行が足りる ' + n);
  const writers = E.pickWriters(ids(w), {});
  ok(writers.length === Math.min(w, E.LINES), 'B6 書く人は空らんの数まで ' + n);
  const blanks = E.assign(writers, D.PROGRAMS[0], k);
  const per = writers.map((id) => blanks.filter((b) => b.writer === id).length);
  ok(per.every((c) => c >= 1) && Math.max(...per) - Math.min(...per) <= 1, 'B5 書く人みんなに1つ以上・かたよらない ' + n, per);
}
ok(E.MAX === 12, 'B7 12人まで遊べる');

// 書く人が空らんより多いとき（12人で遊ぶ＝書く人の候補11人）。書いた回数の少ない人から交代
{
  const cands = ids(11);
  const wrote = {};
  for (let r = 0; r < 12; r += 1) {
    const ws = E.pickWriters(cands, wrote);
    ok(new Set(ws).size === ws.length && ws.every((id) => cands.includes(id)), 'W1 候補の中から、かぶらずに選ぶ ' + r);
    ws.forEach((id) => { wrote[id] = (wrote[id] || 0) + 1; });
    const c = cands.map((id) => wrote[id] || 0);
    ok(Math.max(...c) - Math.min(...c) <= 1, 'W2 書いた回数の差は1まで ' + r, c);
  }
  const ws = E.pickWriters(cands, { p0: 3, p1: 3, p2: 3, p3: 3 });
  ok(!ws.some((id) => ['p0', 'p1', 'p2', 'p3'].includes(id)), 'W3 多く書いた人はあとまわし', ws);
  ok(E.pickWriters(ids(5), { p0: 9 }).length === 5, 'W4 空らんが足りるときは、みんな書く');
}

// 原稿の形
const hintKeys = Object.keys(D.HINTS);
const progIds = new Set();
D.PROGRAMS.forEach((p) => {
  ok(!progIds.has(p.id), 'P1 番組の id がかぶらない ' + p.id);
  progIds.add(p.id);
  ok(p.lines.length === E.LINES, 'P2 行は' + E.LINES + 'つ ' + p.id);
  ok(p.open && p.close && p.title && p.icon, 'P3 書き出し・締め・名前・アイコンがある ' + p.id);
  ok(!/\{/.test(p.open + p.close), 'P4 書き出しと締めに空らんはない ' + p.id);
  p.lines.forEach((line, i) => {
    const n = (line.match(/\{[a-z]+\}/g) || []).length;
    ok(n === 1, 'P5 1行に空らん1つ ' + p.id + ':' + i, line);
    ok(hintKeys.includes(E.hintOf(line)), 'P6 ヒントがある ' + p.id + ':' + i, E.hintOf(line));
    const s = E.splitLine(line);
    ok(s.before + '{' + E.hintOf(line) + '}' + s.after === line, 'P7 前と後に分けられる ' + p.id + ':' + i);
  });
});
hintKeys.forEach((k) => {
  const h = D.HINTS[k];
  ok(h.label && h.example && h.words.length >= 5, 'H1 ヒントに名前・例・おまかせ5つ以上 ' + k);
  ok(h.words.every((w) => w.length <= 12), 'H2 おまかせは12文字まで ' + k);
  ok(new Set(h.words).size === h.words.length, 'H3 おまかせがかぶらない ' + k);
});

// ふりがな（原稿とおまかせの言葉の漢字すべてに読みがある・文字は変わらない）
const kanji = /[\u4e00-\u9fff々]/;
const rubyTargets = [];
D.PROGRAMS.forEach((p) => rubyTargets.push(p.open, ...p.lines, p.close));
hintKeys.forEach((k) => rubyTargets.push(...D.HINTS[k].words));
rubyTargets.forEach((t) => {
  const parts = E.rubyParts(t, D.RUBY);
  ok(parts.map((x) => x.text).join('') === t, 'R1 ふりがなを付けても文字は変わらない', t);
  const miss = parts.filter((x) => kanji.test(x.text) && !x.rt).map((x) => x.text);
  ok(!miss.length, 'R2 漢字すべてにふりがな', t + ' ' + miss.join(''));
});
const rr = (t) => E.rubyParts(t, D.RUBY).map((x) => (x.rt ? x.text + '(' + x.rt + ')' : x.text)).join('');
ok(rr('お皿を入れてください') === 'お皿(さら)を入(い)れてください', 'R3 送りがなで読みを変える（入れ）');
ok(rr('お湯に入っています') === 'お湯(ゆ)に入(はい)っています', 'R4 送りがなで読みを変える（入っ）');
ok(rr('大好きな') === '大(だい)好(す)きな', 'R5 1字ずつの読み');
ok(rr('ABCかな') === 'ABCかな' && E.rubyParts('', D.RUBY).length === 0, 'R6 漢字がなければそのまま');
ok(rr('謎') === '謎', 'R7 辞書にない字はふりがななし');

// 番組を選ぶ
const used = [];
for (let i = 0; i < D.PROGRAMS.length; i += 1) used.push(E.pickProgram(D.PROGRAMS, used).id);
ok(new Set(used).size === D.PROGRAMS.length, 'G1 使いきるまで同じ番組は出ない');
ok(!!E.pickProgram(D.PROGRAMS, used), 'G2 使いきったら、また全部から');
// ルームの中では、ゲームをまたいでも同じ番組が出ない（「もう一回」・待合室にもどったあと）
{
  const play = (seen, count) => { // 1ゲームぶん選ぶ
    const ids = [];
    let now = seen;
    for (let i = 0; i < count; i += 1) {
      const r = E.nextProgram(D.PROGRAMS, now, ids);
      ids.push(r.program.id);
      now = r.seen;
    }
    return { ids, seen: now };
  };
  const total = D.PROGRAMS.length;
  for (let trial = 0; trial < 30; trial += 1) {
    const a = play([], 24);
    const b = play(a.seen, 24);
    const c = play(b.seen, 24); // 60本の途中で使いきる
    const firstTotal = [...a.ids, ...b.ids, ...c.ids].slice(0, total);
    if (new Set(firstTotal).size !== total) { ok(false, 'G3 使いきるまで、ゲームをまたいで同じ番組は出ない', trial); break; }
    if (new Set(c.ids).size !== c.ids.length) { ok(false, 'G4 使いきって数え直しても、いまのゲームで使った番組は出ない', c.ids); break; }
    if (c.seen.length !== c.ids.length || new Set(c.seen).size !== c.seen.length) { ok(false, 'G5 数え直したあとに残るのは、いまのゲームの分だけ', c.seen); break; }
    if (trial === 29) ok(true, 'G3〜G5 ゲームをまたいでも同じ番組が出ない');
  }
  // 使った番組の記録がないルーム（前の版で作ったもの）は、いまのゲームの分だけを避ける
  const old = play([], 3).ids;
  const next = E.nextProgram(D.PROGRAMS, [], old);
  ok(!old.includes(next.program.id) && next.seen.length === 4, 'G6 記録がないルームでも、いまのゲームで使った番組は出ない', next.seen);
}

// 判定
const blanks = [
  { writer: 'a', word: 'カレー', auto: false },
  { writer: 'b', word: 'ドカーン', auto: false },
  { writer: 'a', word: 'かさ', auto: false },
  { writer: 'c', word: 'パンダ', auto: true },
];
ok(E.judge({ a: 'ok', b: 'ok', c: 'laugh' }).success === true, 'J1 半分より多くが読めたなら読みきった');
ok(E.judge({ a: 'ok', b: 'laugh' }).success === false, 'J2 同じ数なら読みきったにしない');
ok(E.judge({ a: 'laugh', b: 'laugh', c: 'ok' }).success === false, 'J3 笑ったが多ければ読みきっていない');
ok(E.judge({ a: 'ok' }).success === true && E.judge({}).success === false, 'J4 1人だけ・だれもいないとき');
const j = E.judge({ a: 'ok', b: 'laugh', c: 'ok' });
ok(j.ok === 2 && j.laugh === 1, 'J5 数を数える');
let pts = E.roundPoints(blanks, 'r', true);
ok(JSON.stringify(pts) === '{"r":1}', 'P8 読みきったら読む人に1点', pts);
pts = E.roundPoints(blanks, 'r', false);
ok(pts.a === 1 && pts.b === 1 && pts.c === undefined && pts.r === undefined, 'P9 笑ったら書いた人に1点ずつ（おまかせだけの人は入らない・2つ書いても1点）', pts);

ok(JSON.stringify(E.readOrder(['x', 'y'], 2)) === '["x","y","x","y"]', 'O1 2周の順番');
ok(JSON.stringify(E.readOrder(['x', 'y', 'z'], 2, ['y'])) === '["x","z","x","z"]', 'O3 書くだけの人は読む番に入らない');
ok(D.HINTS.food.words.includes(E.omakase(D.HINTS, 'food')), 'O2 おまかせはヒントの言葉から');

console.log(`engine: ${pass} OK / ${fail} NG`);
process.exit(fail ? 1 : 0);
