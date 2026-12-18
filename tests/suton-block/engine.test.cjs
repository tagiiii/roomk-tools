// すとんブロックのしくみを確かめる。実行: node tests/suton-block/engine.test.cjs
const assert = require('assert');
const E = require('../../apps/suton-block/engine.js');
let n = 0;
const t = (name, fn) => { fn(); n++; };

t('同じ種なら同じ順番で出る', () => {
  const a = E.createGame({ seed: 42 }), b = E.createGame({ seed: 42 });
  for (let i = 0; i < 30; i++) {
    assert.strictEqual(a.piece.kind, b.piece.kind);
    assert.deepStrictEqual(a.piece.cells, b.piece.cells);
    E.hardDrop(a); E.hardDrop(b);
  }
});

t('7種類（I・O・T・S・Z・L・J）が袋ごとに1回ずつ出る', () => {
  const r = E.rng(7);
  const bag = E.makeBag(r).map((x) => x.kind).sort();
  assert.deepStrictEqual(bag, E.KINDS.slice().sort());
  assert.deepStrictEqual(E.KINDS.slice().sort(), ['I', 'J', 'L', 'O', 'S', 'T', 'Z']);
  for (const k of E.KINDS) assert.strictEqual(E.SHAPES[k].cells.length, 4, k + ' は4マス');
});

t('かべの外へは動かない', () => {
  const g = E.createGame({ seed: 1 });
  for (let i = 0; i < 20; i++) E.move(g, -1, 0);
  const minX = Math.min(...g.piece.cells.map(([x]) => g.piece.x + x));
  assert.strictEqual(minX, 0);
});

t('広いところで4回回すと、元の場所・元の向きにもどる（どの形も、右回り・左回り）', () => {
  for (const kind of E.KINDS) for (const dir of [1, -1]) {
    const g = E.createGame({ seed: 3 });
    g.board = E.emptyBoard();
    g.piece = E.newPiece({ kind });
    g.piece.y = 8;
    const at = () => JSON.stringify(g.piece.cells.map(([x, y]) => [g.piece.x + x, g.piece.y + y]).sort());
    const before = at();
    for (let i = 0; i < 4; i++) assert.ok(E.rotate(g, dir));
    assert.strictEqual(at(), before, kind);
    assert.strictEqual(g.piece.rot, 0);
  }
});

t('かべぎわで回すと、ずらして回る', () => {
  const g = E.createGame({ seed: 1 });
  g.piece = E.newPiece({ kind: 'I' });
  E.rotate(g, 1); // たて
  g.piece.y = 5;
  for (let i = 0; i < 10; i++) E.move(g, 1, 0);
  assert.ok(E.rotate(g, 1), 'よこにもどせる');
  const xs = g.piece.cells.map(([x]) => g.piece.x + x);
  assert.ok(Math.max(...xs) <= E.W - 1 && Math.min(...xs) >= 0);
});

// 回した先がふさがっているとき、表の d 番目のずらし方だけが通るように盤をうめて、d 番目で回ることを確かめる
const cellsAt = (cells, x, y) => cells.map(([cx, cy]) => (x + cx) + ',' + (y + cy));
t('回せないときは、向きの組み合わせごとの5通りを順に試す（I・T・S・Z・L・J のすべての回し方）', () => {
  let checked = 0;
  for (const kind of E.KINDS.filter((k) => k !== 'O')) for (let from = 0; from < 4; from++) for (const dir of [1, -1]) {
    const to = (from + (dir < 0 ? 3 : 1)) % 4;
    const kicks = E.kicksFor(kind, from, to);
    assert.strictEqual(kicks.length, 5);
    for (let d = 0; d < 5; d++) {
      const g = E.createGame({ seed: 1 });
      g.board = E.emptyBoard();
      const p = E.newPiece({ kind });
      g.piece = p;
      for (let i = 0; i < from; i++) assert.ok(E.rotate(g, 1));
      p.x = 3; p.y = 8;
      let cells = p.cells;
      const rot = (c) => c.map(([x, y]) => [p.n - 1 - y, x]);
      cells = dir > 0 ? rot(cells) : rot(rot(rot(cells)));
      const keep = new Set([...cellsAt(p.cells, p.x, p.y), ...cellsAt(cells, p.x + kicks[d][0], p.y + kicks[d][1])]);
      let ok = true;
      for (let e = 0; e < d; e++) {
        const block = cellsAt(cells, p.x + kicks[e][0], p.y + kicks[e][1]).filter((c) => !keep.has(c));
        if (!block.length) { ok = false; break; }
        const [bx, by] = block[0].split(',').map(Number);
        g.board[by][bx] = 'jama';
      }
      if (!ok) continue; // 前のずらし方と同じマスしか使わないときは、ふさげない
      assert.ok(E.rotate(g, dir), kind + ' ' + from + '>' + to + ' #' + d);
      assert.deepStrictEqual([p.x - 3, p.y - 8], kicks[d], kind + ' ' + from + '>' + to + ' #' + d);
      assert.strictEqual(p.rot, to);
      checked++;
    }
  }
  assert.ok(checked > 200, '確かめた数 ' + checked);
});

t('ずらし方の表（よく知られた回し方の表と同じ値）', () => {
  assert.deepStrictEqual(E.kicksFor('T', 0, 1), [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]);
  assert.deepStrictEqual(E.kicksFor('L', 3, 0), [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]);
  assert.deepStrictEqual(E.kicksFor('I', 0, 1), [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]]);
  assert.deepStrictEqual(E.kicksFor('I', 1, 2), [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]]);
  assert.deepStrictEqual(E.kicksFor('O', 0, 1), [[0, 0]]);
});

// 2026-11-02 フィードバックボードの盤。左向きの T を右に回すと、下の穴には入らず、上へ2マスずれて回る
t('入らないはずの穴には入らず、上へずれて回る', () => {
  const rows = ['XXX..XXXXX', 'XXX...XXXX', 'XXXXX.XXXX', 'XXXX..XXXX', 'XXXXX.XXXX'];
  const g = E.createGame({ seed: 1 });
  g.board = E.emptyBoard();
  rows.forEach((line, i) => [...line].forEach((ch, x) => { if (ch === 'X') g.board[E.H - 5 + i][x] = 'jama'; }));
  const p = E.newPiece({ kind: 'T' });
  g.piece = p;
  p.y = 5;
  assert.ok(E.rotate(g, -1)); // 左向き
  p.x = 3; p.y = E.H - 6;     // (4,14) (3,15) (4,15) (4,16)
  assert.ok(E.fits(g.board, p, p.cells, p.x, p.y));
  assert.ok(E.rotate(g, 1));
  const cells = p.cells.map(([x, y]) => [p.x + x, p.y + y]).sort().join(' ');
  assert.strictEqual(cells, [[4, 12], [3, 13], [4, 13], [5, 13]].sort().join(' '), '上へ2マス');
  assert.strictEqual(p.rot, 0);
});

// 屋根の下の深いすき間（下3段に縦3マス＋まん中の出っぱり）へ、T を回して縦に入れる。右回りは左右を反転した盤
t('屋根の下の深いすき間へ、T を回して縦に入れられる（3段・2段消える）', () => {
  const rows = ['...XXXXXXX', '....XXXXXX', 'XXX.XXXXXX', 'XX..XXXXXX', 'XXX.XXXXXX'];
  for (const [mirror, full] of [[false, 3], [true, 3], [false, 2], [true, 2]]) {
    const g = E.createGame({ seed: 1 });
    g.board = E.emptyBoard();
    rows.forEach((line, i) => [...line].forEach((ch, x) => {
      if (i === 2 && x === 9 && full === 2) return; // 1段だけうめずに、2段消しの形にする
      if (ch === 'X') g.board[E.H - 5 + i][mirror ? 9 - x : x] = 'jama';
    }));
    const p = E.newPiece({ kind: 'T' });
    p.y = E.H - 5;
    p.x = mirror ? 6 : 1;
    g.piece = p;
    assert.ok(E.fits(g.board, p, p.cells, p.x, p.y));
    assert.ok(E.rotate(g, mirror ? 1 : -1));
    const c = mirror ? 6 : 3, nub = mirror ? 7 : 2, r = E.H - 3;
    const cells = g.piece.cells.map(([x, y]) => [g.piece.x + x, g.piece.y + y]).sort().join(' ');
    assert.strictEqual(cells, [[c, r], [c, r + 1], [c, r + 2], [nub, r + 1]].sort().join(' '), (mirror ? '右' : '左') + '回り');
    assert.strictEqual(E.lock(g).lines, full);
  }
});

t('O は回しても動かない', () => {
  const g = E.createGame({ seed: 1 });
  g.board = E.emptyBoard();
  g.piece = E.newPiece({ kind: 'O' });
  g.piece.y = 5;
  const at = () => JSON.stringify(g.piece.cells.map(([x, y]) => [g.piece.x + x, g.piece.y + y]).sort());
  const before = at();
  assert.ok(E.rotate(g, 1));
  assert.strictEqual(at(), before);
  assert.ok(E.rotate(g, -1));
  assert.strictEqual(at(), before);
});

t('横1段がうまると消えて数える', () => {
  const g = E.createGame({ seed: 1 });
  for (let x = 0; x < E.W - 1; x++) g.board[E.H - 1][x] = 'jama';
  g.board[E.H - 2][0] = 'jama';
  g.piece = { kind: 'I', n: 4, rot: 1, cells: [[2, 0], [2, 1], [2, 2], [2, 3]], x: E.W - 3, y: 0 };
  const res = E.hardDrop(g);
  assert.strictEqual(res.lines, 1);
  assert.strictEqual(g.lines, 1);
  // 1段下がる
  assert.strictEqual(g.board[E.H - 1][0], 'jama');
  assert.strictEqual(g.board[E.H - 1][E.W - 1], 'I');
  assert.strictEqual(g.board[E.H - 1].filter(Boolean).length, 2);
});

t('いっぱいになったら、からにしてつづける（つぎが出る所に入らない）', () => {
  const g = E.createGame({ seed: 5, onFull: 'clear' });
  // 盤の上の見えない2段（出る所）のまん中をうめる
  for (const y of [-2, -1]) for (let x = 3; x < 7; x++) g.hidden[E.HB + y][x] = 'jama';
  const r = E.spawn(g);
  assert.ok(r.full && r.cleared);
  assert.ok(!g.over);
  assert.strictEqual(g.board.flat().filter(Boolean).length + g.hidden.flat().filter(Boolean).length, 0);
});

t('出る所: 盤のすぐ上に出て2段下がる。盤のいちばん上の段がうまっていても、出る所があいていればつづく', () => {
  const g = E.createGame({ seed: 5, onFull: 'end' });
  assert.strictEqual(g.piece.y, 0, 'からの盤では2段下がって、盤のいちばん上の2段に見える');
  for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) if (x !== 9) g.board[y][x] = 'jama';
  const r = E.spawn(g);
  assert.ok(!r.full && !g.over, '盤のいちばん上の段までうまっていても、出る所（見えない2段）に入ればつづく');
  assert.strictEqual(g.piece.y, -2, '下がれないときは出た所のまま');
});

t('出る所: 1段だけ下がれるときは1段で止まる。7種類とも、からの盤では2段下がって全部のマスが盤の中', () => {
  for (const kind of E.KINDS) {
    const g = E.createGame({ seed: 5, onFull: 'end' });
    const r = E.spawn(g, { kind });
    assert.ok(!r.full, kind);
    assert.strictEqual(g.piece.y, 0, kind);
    assert.ok(g.piece.cells.every(([, cy]) => g.piece.y + cy >= 0), kind + ' は全部のマスが盤の中');
    // 2段下がったときにブロックのいちばん下が来る段をふさぐと、1段だけ下がる
    const h = E.createGame({ seed: 5, onFull: 'end' });
    const low = Math.max(...E.SHAPES[kind].cells.map(([, cy]) => cy));
    for (let x = 0; x < E.W; x++) h.board[low][x] = 'jama';
    E.spawn(h, { kind });
    assert.strictEqual(h.piece.y, -1, kind + ' は1段で止まる');
  }
});

t('いっぱいになったら、おしまい', () => {
  const g = E.createGame({ seed: 5, onFull: 'end' });
  let guard = 0;
  while (!g.over && guard++ < 500) E.hardDrop(g);
  assert.ok(g.over);
});

t('積みつづけても、からにしてつづける', () => {
  const g = E.createGame({ seed: 9, onFull: 'clear' });
  for (let i = 0; i < 300; i++) E.hardDrop(g);
  assert.ok(!g.over);
  assert.ok(g.resets > 0);
});

t('盤をつめて送り、もどせる', () => {
  const g = E.createGame({ seed: 2 });
  for (let i = 0; i < 12; i++) E.hardDrop(g);
  const s = E.packBoard(g.board);
  assert.strictEqual(s.length, E.W * E.H);
  assert.deepStrictEqual(E.unpackBoard(s), g.board);
  assert.deepStrictEqual(E.unpackBoard('へん'), E.emptyBoard());
});

t('じゃまブロックが下から入り、1列だけあいている', () => {
  const g = E.createGame({ seed: 4 });
  g.board[E.H - 1][0] = 'jama';
  const r = E.addGarbage(g, 2, 3);
  assert.ok(!r.full);
  assert.strictEqual(g.board[E.H - 3][0], 'jama', 'もとの段は2段上がる');
  for (const y of [E.H - 2, E.H - 1]) {
    assert.strictEqual(g.board[y][3], null);
    assert.strictEqual(g.board[y].filter((c) => c === 'jama').length, E.W - 1);
  }
  assert.ok(E.fits(g.board, g.piece, g.piece.cells, g.piece.x, g.piece.y));
  assert.strictEqual(E.unpackBoard(E.packBoard(g.board))[E.H - 1][0], 'jama', '送れる');
});

t('じゃまのあいた列にブロックを入れると消える', () => {
  const g = E.createGame({ seed: 4 });
  g.board = E.emptyBoard();
  E.addGarbage(g, 1, 9);
  g.piece = { kind: 'I', n: 4, rot: 1, cells: [[2, 0], [2, 1], [2, 2], [2, 3]], x: 7, y: 0 };
  const res = E.hardDrop(g);
  assert.strictEqual(res.lines, 1);
});

t('じゃまのあく列: 1段目はでたらめ・7割で上と同じ列・のこりはほかの9列から', () => {
  // 決めた数を順に返す rand で、続く／変わるを確かめる
  const seq = (xs) => { let i = 0; return () => xs[i++]; };
  assert.deepStrictEqual(E.garbageGaps(4, seq([0.35, 0.1, 0.69, 0.5])), [3, 3, 3, 3], '7割未満は続く');
  assert.deepStrictEqual(E.garbageGaps(2, seq([0.35, 0.7, 0])), [3, 0], '続かないときは、ほかの列（0）');
  assert.deepStrictEqual(E.garbageGaps(2, seq([0.35, 0.9, 0.34])), [3, 4], '同じ列（3）をとばして選ぶ');
  assert.deepStrictEqual(E.garbageGaps(2, seq([0.99, 0.9, 0.99])), [9, 8], 'はしでも盤の外に出ない');
  assert.deepStrictEqual(E.garbageGaps(0), []);
  // たくさん作って割合を見る（4段そろって続くのは 0.7^3 ≒ 34.3%・変わったときに同じ列にならない）
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let keep = 0, pairs = 0, all4 = 0;
  const first = new Array(E.W).fill(0);
  const N = 20000;
  for (let n = 0; n < N; n++) {
    const gs = E.garbageGaps(4, rnd);
    first[gs[0]]++;
    if (gs.every((x) => x === gs[0])) all4++;
    for (let i = 1; i < 4; i++) { pairs++; if (gs[i] === gs[i - 1]) keep++; }
    assert.ok(gs.every((x) => Number.isInteger(x) && x >= 0 && x < E.W));
  }
  assert.ok(Math.abs(keep / pairs - 0.7) < 0.02, `続く割合 ${keep / pairs}`);
  assert.ok(Math.abs(all4 / N - 0.343) < 0.02, `4段そろう割合 ${all4 / N}`);
  assert.ok(first.every((c) => Math.abs(c / N - 0.1) < 0.02), `1段目の列 ${first}`);
});

t('じゃまの段ごとにあく列を変えられる（上の段から）', () => {
  const g = E.createGame({ seed: 4 });
  g.board = E.emptyBoard();
  E.addGarbage(g, 3, [2, 2, 7]);
  assert.strictEqual(g.board[E.H - 3][2], null);
  assert.strictEqual(g.board[E.H - 2][2], null);
  assert.strictEqual(g.board[E.H - 1][7], null);
  for (const y of [E.H - 3, E.H - 2, E.H - 1]) assert.strictEqual(g.board[y].filter((c) => c === 'jama').length, E.W - 1);
});

t('じゃまで押し上げても、見えない段に入るのでつづく（盤の上に出たマスは消えない）', () => {
  const g = E.createGame({ seed: 4, onFull: 'end' });
  g.board[1][5] = 'L';
  const r = E.addGarbage(g, 3, 0);
  assert.ok(!r.full && !g.over);
  assert.strictEqual(g.hidden[E.HB - 2][5], 'L', '盤の1段目のマスは、3段上がって見えない段の -2 段目に');
});

t('じゃまで見えない段のいちばん上より上へ押し出したら、からにしてつづける', () => {
  const g = E.createGame({ seed: 4, onFull: 'clear' });
  g.hidden[1][5] = 'L'; // y = -19
  const r = E.addGarbage(g, 3, 0);
  assert.ok(r.full && r.cleared && !g.over);
  assert.strictEqual(g.board.flat().filter(Boolean).length + g.hidden.flat().filter(Boolean).length, 0);
});

t('じゃまで押し上げられても、落ちているブロックは重ならない', () => {
  const g = E.createGame({ seed: 4 });
  g.board = E.emptyBoard();
  g.piece = { kind: 'O', n: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]], x: 2, y: E.H - 3 };
  E.addGarbage(g, 2, 9);
  assert.ok(E.fits(g.board, g.piece, g.piece.cells, g.piece.x, g.piece.y));
  assert.strictEqual(g.piece.y, E.H - 4);
});

t('とっておく: しまって、つぎが出る。もう一度は置くまで使えない', () => {
  const g = E.createGame({ seed: 11 });
  const first = g.piece.kind;
  const second = g.queue[0].kind;
  E.rotate(g, 1);
  assert.ok(E.hold(g));
  assert.strictEqual(g.hold.kind, first);
  assert.strictEqual(g.piece.kind, second);
  assert.strictEqual(E.hold(g), false, '同じブロックで2回目はできない');
  E.hardDrop(g);
  const third = g.piece.kind;
  assert.ok(E.hold(g), '置いたらまた使える');
  assert.strictEqual(g.piece.kind, first, 'しまってあったものが出る');
  assert.deepStrictEqual(g.piece.cells, E.newPiece({ kind: first }).cells, 'はじめの向きで出る');
  assert.strictEqual(g.piece.rot, 0);
  assert.strictEqual(g.hold.kind, third);
});

t('とっておいても、出る順番（種）は変わらない', () => {
  const a = E.createGame({ seed: 21 }), b = E.createGame({ seed: 21 });
  E.hold(a);
  const seqA = [a.piece.kind, ...a.queue.slice(0, 3).map((x) => x.kind)];
  E.hardDrop(b);
  const seqB = [b.piece.kind, ...b.queue.slice(0, 3).map((x) => x.kind)];
  assert.deepStrictEqual(seqA, seqB);
});

t('読み込み直し: 同じ種・取り出した数から、同じ順番の続きになる', () => {
  const a = E.createGame({ seed: 31 });
  for (let i = 0; i < 7; i++) E.hardDrop(a);
  E.hold(a);
  E.hardDrop(a);
  const saved = { b: E.packBoard(a.board), lines: a.lines, pieces: a.pieces, resets: a.resets, taken: a.taken, hold: a.hold, holdUsed: a.holdUsed };
  const b = E.restoreGame({ seed: 31 }, saved);
  assert.strictEqual(b.piece.kind, a.piece.kind, 'いま落ちているブロック');
  assert.deepStrictEqual(b.queue.slice(0, 5).map((x) => x.kind), a.queue.slice(0, 5).map((x) => x.kind), 'つぎの順番');
  assert.deepStrictEqual(b.board, a.board);
  assert.strictEqual(b.hold.kind, a.hold.kind);
  assert.strictEqual(b.lines, a.lines);
  for (let i = 0; i < 20; i++) { E.hardDrop(a); E.hardDrop(b); }
  assert.deepStrictEqual(b.board, a.board, '続けても同じ');
});

t('読み込み直し: こわれた記録でも動く', () => {
  const g = E.restoreGame({ seed: 5 }, { b: 'x', taken: 'abc', hold: { kind: 'nai' } });
  assert.ok(g.piece && !g.over);
  assert.strictEqual(g.hold, null);
  assert.strictEqual(g.taken, 1);
});

t('上にはみ出して置いても、つづく（はみ出したマスは見えない段に残る）。段が消えれば下がって入る', () => {
  const g = E.createGame({ seed: 3, onFull: 'end' });
  g.board = E.emptyBoard();
  for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) if (x !== 0 && (y >= E.H - 2)) g.board[y][x] = 'jama';
  for (let y = 2; y < E.H - 2; y++) g.board[y][1] = 'jama';
  g.piece = { kind: 'I', n: 4, rot: 1, cells: [[0, 0], [0, 1], [0, 2], [0, 3]], x: 0, y: -2 };
  // 0列に、上2マスがはみ出した状態で置く（下の2マスは 0・1段目）。一部が盤の中なのでつづく
  const r1 = E.lock(g);
  assert.ok(!r1.full && !g.over, '一部が盤の中ならつづく');
  assert.strictEqual(g.hidden[E.HB - 1][0], 'I');
  assert.strictEqual(g.hidden[E.HB - 2][0], 'I');
  const h = E.createGame({ seed: 3 });
  h.board = E.emptyBoard();
  for (let y = 0; y < E.H; y++) for (let x = 1; x < E.W; x++) h.board[y][x] = 'jama';
  h.piece = { kind: 'I', n: 4, rot: 1, cells: [[0, 0], [0, 1], [0, 2], [0, 3]], x: 0, y: -2 };
  const r2 = E.lock(h);
  assert.ok(!r2.full, '2段消えて、はみ出した2マスは入る');
  assert.strictEqual(r2.lines, 2);
  assert.strictEqual(h.board[0][0], 'I');
  assert.strictEqual(h.board[1][0], 'I');
  assert.strictEqual(h.hidden.flat().filter(Boolean).length, 0);
});

// ── 対戦で送るじゃま（よく知られた対戦の表）──
// 下の段から文字で盤を作る（X はうまっている）
function boardFrom(rows) {
  const b = E.emptyBoard();
  rows.forEach((row, i) => {
    const y = E.H - rows.length + i;
    for (let x = 0; x < E.W; x++) if (row[x] === 'X') b[y][x] = 'jama';
  });
  return b;
}
// 向き rot の T を (x, y) に置いて、最後の動きを回すにする
function tAt(rot, x, y, kick = 0) {
  const p = E.newPiece({ kind: 'T' });
  for (let i = 0; i < rot; i++) p.cells = p.cells.map(([cx, cy]) => [p.n - 1 - cy, cx]);
  return Object.assign(p, { rot, x, y, spun: true, kick });
}
// たての棒を列 x に、下の4段へ置く
function iDown(x) {
  return { kind: 'I', n: 4, rot: 1, cells: [[0, 0], [0, 1], [0, 2], [0, 3]], x, y: E.H - 4 };
}
// うめていない1列を残して、下の n 段をうめる。その上に1マス残して、消しても全部は消えないようにする
function wellRows(n, gap) {
  return ['........X.'].concat(Array.from({ length: n }, () => 'XXXXXXXXXX'.split('').map((c, x) => (x === gap ? '.' : c)).join('')));
}

t('回し入れダブルは4段、つづけて4段消すと 4＋1（つづけて大技）', () => {
  const g = E.createGame({ seed: 1 });
  // まん中に T のすき間。左上がひさしになっている
  g.board = boardFrom(['...X......', 'XXX...XXXX', 'XXXX.XXXXX']);
  g.piece = tAt(2, 3, E.H - 3);
  const r = E.lock(g);
  assert.strictEqual(r.lines, 2);
  assert.strictEqual(r.spin, 'spin');
  assert.strictEqual(r.attack, 4);
  g.board = boardFrom(wellRows(4, 0));
  g.piece = iDown(0);
  const r2 = E.lock(g);
  assert.strictEqual(r2.lines, 4);
  assert.ok(r2.b2b);
  assert.strictEqual(r2.attack, 5, '4＋つづけて大技1（れんぞく2回目は0）');
});

t('1段0・2段1・3段2・4段4。ふつうに消すと、つづけて大技が切れる', () => {
  const lines = (n) => {
    const g = E.createGame({ seed: 1 });
    g.board = boardFrom(wellRows(n, 0));
    g.piece = iDown(0);
    return E.lock(g).attack;
  };
  assert.deepStrictEqual([1, 2, 3, 4].map(lines), [0, 1, 2, 4]);
  const g = E.createGame({ seed: 1 });
  g.board = boardFrom(wellRows(4, 0)); g.piece = iDown(0); E.lock(g);
  g.board = boardFrom(wellRows(2, 0)); g.piece = iDown(0); E.lock(g);
  assert.ok(!g.b2b, '2段で切れる');
  g.board = E.emptyBoard(); g.piece = iDown(0); E.lock(g); // 消さずに置いて、れんぞくを切る
  g.board = boardFrom(wellRows(4, 0)); g.piece = iDown(0);
  assert.strictEqual(E.lock(g).attack, 4, '切れたあとの4段は4のまま');
});

t('れんぞくで消すと 0・0・1・1・1・1・1・2…と足す（8回目からは2。消さずに置くともどる。つづけて大技はのこる）', () => {
  const g = E.createGame({ seed: 1 });
  const got = [];
  for (let i = 0; i < 12; i++) {
    g.board = boardFrom(wellRows(2, 0)); g.piece = iDown(0);
    got.push(E.lock(g).attack);
  }
  // 2段消し（1）＋れんぞく。12回つづけても、れんぞくのぶんは 0+0+1+1+1+1+1+2+2+2+2+2=15
  assert.deepStrictEqual(got, [1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3]);
  g.board = boardFrom(wellRows(4, 0)); g.piece = iDown(0); E.lock(g);
  g.board = E.emptyBoard(); g.piece = iDown(0);
  const r = E.lock(g);
  assert.strictEqual(r.combo, -1);
  assert.ok(g.b2b, '消さずに置いても、つづけて大技は切れない');
});

t('盤が全部消えたら10段', () => {
  const g = E.createGame({ seed: 1 });
  g.board = boardFrom(['....XXXXXX']);
  g.piece = Object.assign(E.newPiece({ kind: 'I' }), { x: 0, y: E.H - 2 });
  const r = E.lock(g);
  assert.ok(r.allClear);
  assert.strictEqual(r.attack, 10);
});

t('全部消した回数（allClears）: 全部消えたら1つ増え、いっぱいでからにしたのとは別に数える・読み込み直しで戻る（2026-11-11）', () => {
  const g = E.createGame({ seed: 1 });
  assert.strictEqual(g.allClears, 0);
  g.board = boardFrom(['....XXXXXX']);
  g.piece = Object.assign(E.newPiece({ kind: 'I' }), { x: 0, y: E.H - 2 });
  E.lock(g);
  assert.strictEqual(g.allClears, 1);
  assert.strictEqual(g.resets, 0, '全部消えたのは、からにした回数に入れない');
  // 消したあと盤が残るときは数えない
  g.board = boardFrom(['X.........', '....XXXXXX']);
  g.piece = Object.assign(E.newPiece({ kind: 'I' }), { x: 0, y: E.H - 2 });
  const r = E.lock(g);
  assert.ok(r.lines >= 1 && !r.allClear);
  assert.strictEqual(g.allClears, 1);
  // いっぱいでからにしても増えない
  const f = E.createGame({ seed: 5, onFull: 'clear' });
  for (let i = 0; i < 200 && f.resets === 0; i++) E.hardDrop(f);
  assert.ok(f.resets >= 1);
  assert.strictEqual(f.allClears, 0);
  const b = E.restoreGame({ seed: 1 }, { b: E.packBoard(E.emptyBoard()), taken: 3, allClears: 2 });
  assert.strictEqual(b.allClears, 2);
  assert.strictEqual(E.restoreGame({ seed: 1 }, { taken: 3, allClears: 'x' }).allClears, 0);
});

t('小さな回し入れ（出っぱりの側のすみが1つあいている）は、ふつうに消したのと同じ', () => {
  const g = E.createGame({ seed: 1 });
  // 右向きの T を左はしに。うしろ（左）のすみはかべ。出っぱりの側は右下だけうまっている
  g.board = boardFrom(['..........', '..XXXXXXXX', '.XXXXXXXXX']);
  g.piece = tAt(1, -1, E.H - 3);
  const r = E.lock(g);
  assert.strictEqual(r.spin, 'mini');
  assert.strictEqual(r.lines, 2);
  assert.strictEqual(r.attack, 1, '小さな回し入れの2段は、ふつうの2段と同じ1');
  // 5番目のずらし方で入ったときは、ふつうの回し入れ
  const h = E.createGame({ seed: 1 });
  h.board = boardFrom(['..........', '..XXXXXXXX', '.XXXXXXXXX']);
  h.piece = tAt(1, -1, E.H - 3, 4);
  assert.strictEqual(E.lock(h).spin, 'spin');
});

t('回したあと動かした・落ちた T は回し入れにならない。回すと回し入れの目じるしがつく', () => {
  const g = E.createGame({ seed: 1 });
  g.board = E.emptyBoard();
  g.piece = E.newPiece({ kind: 'T' });
  g.piece.y = 5;
  assert.ok(E.rotate(g, 1));
  assert.ok(g.piece.spun);
  assert.ok(E.move(g, 1, 0));
  assert.ok(!g.piece.spun);
  assert.ok(E.rotate(g, 1));
  E.hardDrop(g);
  assert.strictEqual(E.spinOf(g, { kind: 'T', spun: false }), null);
});

t('読み込み直し: ここまでになった人は、そのまま', () => {
  const g = E.restoreGame({ seed: 5, onFull: 'end' }, { b: '.'.repeat(200), taken: 3, out: true, b2b: true, combo: 2 });
  assert.ok(g.over);
  assert.strictEqual(g.piece, null);
  assert.ok(g.b2b);
  assert.strictEqual(g.combo, 2);
});

t('おしまい: つぎが出る所に入らないときは、出せなかったブロックを残す（動かせない）', () => {
  const g = E.createGame({ seed: 5, onFull: 'end' });
  for (const y of [-2, -1]) for (let x = 0; x < E.W; x++) if (x !== 0) g.hidden[E.HB + y][x] = 'jama';
  const r = E.spawn(g);
  assert.ok(r.full && g.over);
  assert.strictEqual(g.overBy, 'spawn');
  assert.ok(g.piece, '出せなかったブロックが残る');
  assert.strictEqual(g.piece.y, -2);
  assert.ok(!E.fits(g.board, g.piece, g.piece.cells, g.piece.x, g.piece.y, g.hidden));
  const before = JSON.stringify(g.piece);
  assert.ok(!E.move(g, 1, 0) && !E.rotate(g, 1));
  assert.strictEqual(JSON.stringify(g.piece), before);
  assert.strictEqual(E.hardDrop(g).lines, 0);
  assert.strictEqual(E.hold(g), false);
});

t('おしまい: じゃまで見えない段より上へ押し出されたら、じゃまが入った盤のまま止まる', () => {
  const g = E.createGame({ seed: 4, onFull: 'end' });
  g.board = E.emptyBoard();
  g.hidden[1][5] = 'L'; // y = -19
  g.board[E.H - 1][2] = 'T';
  const r = E.addGarbage(g, 3, 0);
  assert.ok(r.full && g.over && !r.cleared);
  assert.strictEqual(g.overBy, 'jama');
  assert.strictEqual(g.piece, null);
  for (const y of [E.H - 3, E.H - 2, E.H - 1]) {
    assert.strictEqual(g.board[y][0], null);
    assert.strictEqual(g.board[y].filter((c) => c === 'jama').length, E.W - 1);
  }
  assert.strictEqual(g.board[E.H - 4][2], 'T', 'もとの段は3段上がる');
  assert.strictEqual(E.unpackBoard(E.packBoard(g.board))[E.H - 1][1], 'jama', '入ったじゃまも送る盤に入る');
});

t('おしまい: 全部が盤より上で置いたら、わけは top。一部でも盤の中ならつづく', () => {
  const g = E.createGame({ seed: 4, onFull: 'end' });
  g.board = E.emptyBoard();
  for (let y = 0; y < E.H; y++) g.board[y][0] = 'jama';
  g.piece = { kind: 'I', n: 4, rot: 1, cells: [[2, 0], [2, 1], [2, 2], [2, 3]], x: -2, y: -6 };
  E.hardDrop(g);
  assert.ok(g.over);
  assert.strictEqual(g.overBy, 'top');
  const h = E.createGame({ seed: 4, onFull: 'end' });
  h.board = E.emptyBoard();
  for (let y = 2; y < E.H; y++) h.board[y][0] = 'jama';
  h.piece = { kind: 'I', n: 4, rot: 1, cells: [[2, 0], [2, 1], [2, 2], [2, 3]], x: -2, y: -6 };
  E.hardDrop(h);
  assert.ok(!h.over, '2マスが盤の中ならつづく');
});

t('読み込み直し: 見えない段も送って戻せる', () => {
  const g = E.createGame({ seed: 8, onFull: 'end' });
  assert.strictEqual(E.packHidden(g.hidden), '', '何もなければ空の文字');
  g.hidden[E.HB - 1][3] = 'S';
  g.hidden[E.HB - 3][0] = 'jama';
  const h = E.packHidden(g.hidden);
  assert.strictEqual(h.length, E.W * E.HB);
  const r = E.restoreGame({ seed: 8, onFull: 'end' }, { b: E.packBoard(g.board), h, taken: 1 });
  assert.deepStrictEqual(r.hidden, g.hidden);
  assert.deepStrictEqual(E.unpackHidden('へん'), E.emptyHidden());
});

t('出る所: 出る所に入らなければ、1段下があいていてもおしまい（先に出る所を確かめる）', () => {
  const g = E.createGame({ seed: 5, onFull: 'end' });
  const kind = g.queue[0].kind;
  const p = E.newPiece({ kind });
  // 出る所（y = -2）でブロックが使うマスのうち、1段下では使わないマスを1つうめる
  const at = (y) => p.cells.map(([cx, cy]) => (p.x + cx) + ',' + (y + cy));
  const lower = new Set(at(-1));
  const [x, y] = at(-2).find((k) => !lower.has(k)).split(',').map(Number);
  g.hidden[E.HB + y][x] = 'jama';
  const r = E.spawn(g);
  assert.ok(r.full && g.over && g.overBy === 'spawn', kind);
  const c = E.createGame({ seed: 5, onFull: 'clear' });
  c.hidden[E.HB + y][x] = 'jama';
  const rc = E.spawn(c);
  assert.ok(rc.full && rc.cleared && !c.over);
  assert.strictEqual(c.piece.y, 0, 'からにしたあとも、すぐ2段下がる');
});

t('読み込み直し: ここまでになったわけと、出せなかったブロックが戻る', () => {
  const g = E.createGame({ seed: 5, onFull: 'end' });
  for (const y of [-2, -1]) for (let x = 3; x < 7; x++) g.hidden[E.HB + y][x] = 'jama';
  E.spawn(g);
  assert.strictEqual(g.overBy, 'spawn');
  const saved = { b: E.packBoard(g.board), h: E.packHidden(g.hidden), taken: g.taken, out: true, overBy: g.overBy, holdUsed: g.holdUsed };
  const r = E.restoreGame({ seed: 5, onFull: 'end' }, saved);
  assert.ok(r.over && r.overBy === 'spawn');
  assert.ok(r.piece && r.piece.kind === g.piece.kind && r.piece.y === -2 && r.piece.x === g.piece.x);
  const r2 = E.restoreGame({ seed: 5, onFull: 'end' }, { ...saved, overBy: 'jama' });
  assert.ok(r2.over && r2.overBy === 'jama' && r2.piece === null);
  const r3 = E.restoreGame({ seed: 5, onFull: 'end' }, { ...saved, overBy: 'へん' });
  assert.ok(r3.over && r3.overBy === null && r3.piece === null);
});

// ── CPU（2026-12-14）: 決めた置き方は、回す・ずらす・すとんで、その通りに置ける ──
function playPlan(g, plan) {
  if (plan.hold) assert.ok(E.hold(g));
  (plan.rot === 3 ? [-1] : Array(plan.rot).fill(1)).forEach((d) => assert.ok(E.rotate(g, d)));
  while (g.piece.x < plan.x && E.move(g, 1, 0));
  while (g.piece.x > plan.x && E.move(g, -1, 0));
  assert.strictEqual(g.piece.x, plan.x);
  return E.hardDrop(g);
}
t('CPU: 決めた置き方の通りに置ける（つよいは200個置いても、いっぱいにならない）', () => {
  const g = E.createGame({ seed: 3, onFull: 'end' });
  let held = 0;
  for (let i = 0; i < 200; i++) {
    const plan = E.cpuPlan(g, { hold: true });
    assert.ok(plan && [0, 1, 2, 3].includes(plan.rot));
    if (plan.hold) held++;
    playPlan(g, plan);
    assert.ok(!g.over, 'いっぱいになった: ' + i);
  }
  assert.ok(g.lines >= 70 && held > 0, JSON.stringify({ lines: g.lines, held }));
});
t('CPU: 平らな盤で I を受けると、4段そろう所に置く', () => {
  const g = E.createGame({ seed: 1, onFull: 'end' });
  g.board = E.emptyBoard();
  for (let y = E.H - 4; y < E.H; y++) for (let x = 0; x < E.W - 1; x++) g.board[y][x] = 'jama';
  g.piece = E.newPiece({ kind: 'I' }); g.piece.y = -2;
  E.move(g, 0, 1); E.move(g, 0, 1);
  const res = playPlan(g, E.cpuPlan(g, {}));
  assert.strictEqual(res.lines, 4);
});
t('CPU: じゃまで上へ押し上げられたブロックも、いまの位置から置く所を決めて、その通りに置ける', () => {
  const g = E.createGame({ seed: 4, onFull: 'end' });
  // 出る所のまん中をふさぎ、ブロックを見えない段へ押し上げる（左右にはずらせる）
  E.addGarbage(g, 18, 0);
  for (let x = 3; x <= 6; x++) { g.hidden[E.HB - 1][x] = 'jama'; g.hidden[E.HB - 2][x] = 'jama'; } // 出る所（見えない段の下2段）
  g.piece.y = -4;
  const from = { x: g.piece.x, y: g.piece.y };
  const plan = E.cpuPlan(g, {});
  assert.ok(plan, '置く所がない');
  playPlan(g, plan);
  assert.ok(g.pieces === 1 && from.y === -4);
});
t('CPU: まちがえる割合が1なら、いちばんよい所には置かない', () => {
  const g = E.createGame({ seed: 9, onFull: 'end' });

// ── CPU の打ち方（2026-12-16）: 4段ねらい・回し入れ・れんぞく ──
// 決めた動かし方（path）の通りに動かして置く。動かせない手があれば落ちる
function playPath(g, plan) {
  if (plan.hold) assert.ok(E.hold(g));
  let res = null;
  plan.path.forEach((a, i) => {
    if (a === 'rotr') assert.ok(E.rotate(g, 1), 'rotr');
    else if (a === 'rotl') assert.ok(E.rotate(g, -1), 'rotl');
    else if (a === 'L') assert.ok(E.move(g, -1, 0), 'L');
    else if (a === 'R') assert.ok(E.move(g, 1, 0), 'R');
    else if (a === 'sd') while (E.move(g, 0, 1));
    else { assert.ok(a === 'drop' && i === plan.path.length - 1, a); res = E.hardDrop(g); }
  });
  return res;
}
function runStyle(opts, seed, n) {
  const g = E.createGame({ seed, onFull: 'end' });
  const st = { four: 0, tsd: 0, combo: 0, atk: 0 };
  for (let i = 0; i < n; i++) {
    const res = playPath(g, E.cpuPlan(g, opts));
    assert.ok(!g.over, 'いっぱいになった: ' + i);
    if (res.lines === 4) st.four++;
    if (res.spin === 'spin' && res.lines === 2) st.tsd++;
    st.combo = Math.max(st.combo, res.combo);
    st.atk += res.attack;
  }
  return st;
}
t('CPU: 平積みの置き方も、動かし方（path）の通りに置ける', () => {
  const g = E.createGame({ seed: 3, onFull: 'end' });
  for (let i = 0; i < 100; i++) {
    playPath(g, E.cpuPlan(g, { hold: true }));
    assert.ok(!g.over);
  }
  assert.deepStrictEqual(E.CPU_STYLES, ['flat', 'four', 'tspin', 'ren', 'auto']);
});
t('CPU: 4段ねらいは、1列をあけて積み、4段いっしょに消す', () => {
  for (const well of [0, 9]) {
    const st = runStyle({ style: 'four', well, depth: 2, hold: true }, 5, 200);
    assert.ok(st.four >= 12, JSON.stringify(st));
  }
  // 先を1こだけ読む・ときどきまちがえる（よわい）でも、いっぱいにならずに4段を消す
  const weak = runStyle({ style: 'four', well: 9, depth: 1, hold: true, miss: 0.3, spread: 3, rand: E.rng(1) }, 5, 200);
  assert.ok(weak.four >= 4, JSON.stringify(weak));
});
t('CPU: 回し入れは、形ができた盤で T を受けると、回し入れて2段消す', () => {
  const g = E.createGame({ seed: 1, onFull: 'end' });
  g.board = E.emptyBoard();
  // あけた列 x=6。下の段は x=6 だけ、その上の段は x=5〜7 があき、x=7 の上（x=7・8）にひさし
  for (let x = 0; x < E.W; x++) { if (x !== 6) g.board[E.H - 1][x] = 'jama'; if (x < 5 || x > 7) g.board[E.H - 2][x] = 'jama'; }
  g.board[E.H - 3][7] = 'jama'; g.board[E.H - 3][8] = 'jama';
  g.piece = E.newPiece({ kind: 'T' }); g.piece.y = -2;
  E.move(g, 0, 1); E.move(g, 0, 1);
  const plan = E.cpuPlan(g, { style: 'tspin', well: 6, depth: 1, hold: true });
  assert.ok(plan.path.includes('sd') && /^rot/.test(plan.path[plan.path.length - 2]), plan.path.join(' '));
  const res = playPath(g, plan);
  assert.ok(res.spin === 'spin' && res.lines === 2 && res.attack === 4, JSON.stringify(res));
});
t('CPU: 回し入れは、自分で形をつくって回し入れる（4段もねらう）', () => {
  for (const well of [2, 3, 6, 7]) {
    const st = runStyle({ style: 'tspin', well, depth: 2, hold: true }, 5, 300);
    assert.ok(st.tsd >= 5 && st.four >= 5, well + ' ' + JSON.stringify(st));
  }
});
t('CPU: れんぞくは、4列をあけて、種の3マスだけ入れて積み、つづけて消す', () => {
  // 種の形（下の段から、あけた4列の4ビットずつ）は、よく知られた10通り
  const seeds = E.renValues();
  assert.strictEqual(seeds.size, 10);
  assert.ok(seeds.has('7') && seeds.has('14') && seeds.has('3,1') && seeds.has('9,8') && !seeds.has('5') && !seeds.has('15'));
  for (const well of [0, 9]) {
    const g = E.createGame({ seed: 5, onFull: 'end' });
    const cols = well === 0 ? [0, 1, 2, 3] : [6, 7, 8, 9];
    const inWell = () => g.board.reduce((n, r) => n + cols.filter((x) => r[x]).length, 0);
    const shape = () => g.board.slice().reverse().map((r) => cols.reduce((m, x, i) => m | (r[x] ? 1 << i : 0), 0)).filter(Boolean).join(',');
    // 積むあいだ（10段そろうまで）は消さない。あけた4列には、種の3マスまで
    for (let i = 0; i < 14; i++) {
      const plan = E.cpuPlan(g, { style: 'ren', well, depth: 2, hold: true });
      assert.strictEqual(plan.mode, 'build');
      assert.strictEqual(playPath(g, plan).lines, 0);
      assert.ok(inWell() <= 3, 'あけた4列に3マスより多く置いた: ' + i);
    }
    assert.ok(inWell() === 3 && seeds.has(shape()), '種ができていない: ' + shape());
    // 消しはじめたら、1つ置くごとに1段消して、あけた4列はまた3マスにもどる
    let res = null, n = 0;
    for (let i = 0; i < 40 && !(res && res.combo >= 0); i++) res = playPath(g, E.cpuPlan(g, { style: 'ren', well, depth: 2, hold: true }));
    for (; res.combo >= 0 && n < 30; n++) {
      assert.ok(res.lines === 1 && inWell() === 3, n + ' ' + shape());
      res = playPath(g, E.cpuPlan(g, { style: 'ren', well, depth: 2, hold: true }));
    }
    assert.ok(n >= 8, 'つづいた数 ' + n);
    const st = runStyle({ style: 'ren', well, depth: 2, hold: true }, 5, 300);
    assert.ok(st.combo >= 9, JSON.stringify(st));
  }
});
// ── おまかせ（2026-12-16）: 盤のようすを数にして、打ち方を選ぶ ──
t('CPU: おまかせは、盤のようすから打ち方と、あける列を選ぶ', () => {
  const fresh = (fill) => { const g = E.createGame({ seed: 1, onFull: 'end' }); g.board = E.emptyBoard(); if (fill) fill(g.board); return g; };
  const auto = (g, more) => E.cpuPlan(g, Object.assign({ style: 'auto', depth: 1, hold: true }, more));
  // 何もない盤は、はしの1列をあける4段ねらい。打ち方ごとの点（eval）を返す
  let plan = auto(fresh());
  assert.ok(plan.style === 'four' && [0, 9].includes(plan.well) && plan.mode === 'four', JSON.stringify(plan));
  assert.ok(plan.eval.four === 40 && plan.eval.danger === 0 && plan.eval.safe < 0 && !('tspin' in plan.eval) && !('ren' in plan.eval), JSON.stringify(plan.eval));
  // 前に選んだ打ち方・列を続ける
  assert.strictEqual(auto(fresh(), { prev: { style: 'four', well: 0 } }).well, 0);
  assert.strictEqual(auto(fresh(), { prev: { style: 'four', well: 9 } }).well, 9);
  // 両どなりより低い1列のくぼみ（穴）が1つ → その列で回し入れをねらう
  plan = auto(fresh((b) => { for (let x = 0; x < E.W; x++) if (x !== 4) { b[E.H - 1][x] = 'jama'; b[E.H - 2][x] = 'jama'; } }));
  assert.ok(plan.style === 'tspin' && plan.well === 4 && plan.eval.tspin === 56 && plan.mode === 'tspin', JSON.stringify(plan));
  // T の回し入れの形（ひさしまで）ができている → 100点で回し入れ、T が来ていれば回し入れて2段消す
  const slot = fresh((b) => {
    for (let x = 0; x < E.W; x++) { if (x !== 6) b[E.H - 1][x] = 'jama'; if (x < 5 || x > 7) b[E.H - 2][x] = 'jama'; }
    b[E.H - 3][7] = 'jama'; b[E.H - 3][8] = 'jama';
  });
  slot.piece = E.newPiece({ kind: 'T' }); slot.piece.y = -2;
  E.move(slot, 0, 1); E.move(slot, 0, 1);
  plan = auto(slot);
  assert.ok(plan.style === 'tspin' && plan.well === 6 && plan.eval.tspin === 100, JSON.stringify(plan));
  const res = playPath(slot, plan);
  assert.ok(res.spin === 'spin' && res.lines === 2, JSON.stringify(res));
  // はし・まん中の4列に、種の形の3マスだけ → れんぞく（その4列をあける）
  plan = auto(fresh((b) => { b[E.H - 1][0] = b[E.H - 1][1] = b[E.H - 1][2] = 'jama'; }));
  assert.ok(plan.style === 'ren' && plan.well === 0 && plan.eval.ren === 50 && plan.mode === 'build', JSON.stringify(plan));
  plan = auto(fresh((b) => { b[E.H - 1][4] = b[E.H - 1][5] = b[E.H - 1][6] = 'jama'; }));
  assert.ok(plan.style === 'ren' && plan.well === 3, JSON.stringify(plan));
  plan = auto(fresh((b) => { b[E.H - 1][7] = b[E.H - 1][8] = b[E.H - 1][9] = 'jama'; }));
  assert.ok(plan.style === 'ren' && plan.well === 6, JSON.stringify(plan));
  // 種の形でない3マス（まん中があく）は、れんぞくにしない
  plan = auto(fresh((b) => { b[E.H - 1][0] = b[E.H - 1][2] = 'jama'; b[E.H - 2][0] = 'jama'; }));
  assert.notStrictEqual(plan.style, 'ren');
  // 盤が高い・来るじゃまが多い → 消すほうを先に（点は、高さ＋来るじゃまで上がる）
  const e10 = auto(fresh(), { pending: 10 }).eval, e14 = auto(fresh(), { pending: 14 }).eval;
  assert.ok(e10.danger === 10 && e10.safe === 12 && e14.safe === 60, JSON.stringify([e10, e14]));
  plan = auto(fresh(), { pending: 14 });
  assert.ok(plan.style === 'safe' && plan.mode === 'dig', JSON.stringify(plan)); // 15段までは、掘りながら回し入れもねらう
  assert.strictEqual(auto(fresh(), { pending: 15 }).mode, 'safe');
  assert.strictEqual(auto(fresh(), { pending: 17 }).mode, 'safe');
});
t('CPU: おまかせで置きつづけると、4段・回し入れ・れんぞくがまざる（じゃまが来ても、動かし方の通りに置ける）', () => {
  const tot = { four: 0, tsd: 0, combo: 0, styles: {} };
  for (const seed of [3, 5, 7]) {
    const g = E.createGame({ seed, onFull: 'end' });
    let prev = null;
    for (let i = 0; i < 300; i++) {
      const plan = E.cpuPlan(g, { style: 'auto', depth: 2, hold: true, prev });
      prev = plan;
      tot.styles[plan.style] = (tot.styles[plan.style] || 0) + 1;
      const res = playPath(g, plan);
      assert.ok(!g.over, 'いっぱいになった: ' + seed + ' ' + i);
      if (res.lines === 4) tot.four++;
      if (res.spin === 'spin' && res.lines === 2) tot.tsd++;
      tot.combo = Math.max(tot.combo, res.combo);
    }
  }
  assert.ok(tot.four >= 8 && tot.tsd >= 8 && tot.combo >= 8, JSON.stringify(tot));
  assert.ok(tot.styles.four >= 30 && tot.styles.tspin >= 100 && tot.styles.ren >= 100, JSON.stringify(tot));
  for (const lv of [{ depth: 2 }, { depth: 1, miss: 0.3, spread: 3 }]) {
    const g = E.createGame({ seed: 8, onFull: 'end' });
    const rand = E.rng(8);
    let prev = null;
    for (let i = 0; i < 300 && !g.over; i++) {
      prev = E.cpuPlan(g, Object.assign({ style: 'auto', hold: true, prev, rand }, lv));
      const res = playPath(g, prev);
      if (i % 10 === 9 && !res.lines && !g.over) E.addGarbage(g, 2, E.garbageGaps(2, rand));
    }
  }
});
// ── 掘りながら回し入れ（2026-12-16）: 高いけれど、まだ間があるとき ──
t('CPU: 回し入れ・おまかせは、高さ10〜14段で、掘りながら回し入れもねらう（下穴の上にひさしをかけて、回し入れで消す）', () => {
  // 見方の切りかわり（盤の高さ＋来るじゃま）: 回し入れは 10段から掘りながら・15段から消すだけ。4段ねらい・れんぞくは変えない
  const g0 = E.createGame({ seed: 2, onFull: 'end' });
  const mode = (style, pending) => E.cpuPlan(g0, { style, well: 6, depth: 1, pending }).mode;
  assert.deepStrictEqual([9, 10, 14, 15].map((p) => mode('tspin', p)), ['tspin', 'dig', 'dig', 'safe']);
  assert.deepStrictEqual([10, 12, 13].map((p) => mode('four', p)), ['four', 'four', 'safe']);
  assert.deepStrictEqual([10, 15, 16].map((p) => mode('ren', p)), ['build', 'build', 'safe']);
  // じゃま rows 段（あきは gap の列）の上に、gap の両どなりまであけた段を1つのせた盤
  const dug = (rows, gap, seed) => {
    const g = E.createGame({ seed: seed || 1, onFull: 'end' });
    g.board = E.emptyBoard();
    const top = E.H - rows;
    for (let y = top; y < E.H; y++) for (let x = 0; x < E.W; x++) if (x !== gap) g.board[y][x] = 'jama';
    for (let x = 0; x < E.W; x++) if (x < gap - 1 || x > gap + 1) g.board[top - 1][x] = 'jama';
    return g;
  };
  const give = (g, kind) => { g.piece = E.newPiece({ kind }); g.piece.y = -2; E.move(g, 0, 1); E.move(g, 0, 1); };
  // ひさしまでできていれば、T を回し入れて、じゃまの段ごと2段消す。あき（下穴）は開いたまま
  for (const style of ['tspin', 'auto']) {
    const g = dug(12, 4);
    g.board[E.H - 14][5] = 'jama'; g.board[E.H - 14][6] = 'jama';
    give(g, 'T');
    const plan = E.cpuPlan(g, { style, well: 7, depth: 1, hold: true });
    assert.strictEqual(plan.mode, 'dig');
    const res = playPath(g, plan);
    assert.ok(res.spin === 'spin' && res.lines === 2 && res.attack === 4, style + JSON.stringify(res));
    assert.ok(g.board.every((r, y) => y < E.H - 11 || !r[4]) && g.board[E.H - 11].filter(Boolean).length === 9, 'あきがふさがった');
  }
  // ひさしがなくても、T をとっておいてあれば、自分でひさしをかけて回し入れることがある（4こ置くうちに）
  let tsd = 0, n = 0;
  for (const style of ['tspin', 'auto']) for (const kind of ['O', 'S', 'Z', 'L', 'J', 'I']) for (const gap of [4, 2, 7]) for (const seed of [1, 2, 3]) {
    const g = dug(9, gap, seed);
    g.hold = { kind: 'T' };
    give(g, kind);
    let prev = null;
    n++;
    for (let i = 0; i < 4; i++) {
      prev = E.cpuPlan(g, { style, well: 7, depth: 2, hold: true, prev });
      const res = playPath(g, prev);
      if (res.spin === 'spin' && res.lines === 2) { tsd++; break; }
    }
  }
  assert.ok(n === 108 && tsd >= 24, 'ひさしをかけて回し入れた数 ' + tsd + '/' + n);
  // じゃまを入れつづけても、掘りながらの回し入れが出て、いっぱいにならない
  for (const style of ['tspin', 'auto']) {
    let dig = 0;
    for (const seed of [1, 2, 3, 4]) {
      const g = E.createGame({ seed, onFull: 'end' });
      const rand = E.rng(seed);
      let prev = null, pending = 0;
      for (let i = 0; i < 300; i++) {
        if (i % 10 === 9) pending += 2;
        prev = E.cpuPlan(g, { style, well: 6, depth: 2, hold: true, prev, pending });
        const res = playPath(g, prev);
        assert.ok(!g.over, style + ' いっぱいになった: ' + seed + ' ' + i);
        pending -= Math.min(pending, res.attack);
        if (res.spin === 'spin' && res.lines === 2 && prev.mode === 'dig') dig++;
        if (!res.lines && pending) { E.addGarbage(g, pending, E.garbageGaps(pending, rand)); pending = 0; }
      }
    }
    assert.ok(dig >= 3, style + ' 掘りながらの回し入れ ' + dig);
  }
});
t('CPU: れんぞくは、わざと高く積んだ盤では、すぐ平らに積む見方に切りかえない（2026-12-18）', () => {
  // 右の6列を rows 段（その上に extra 段ぶん、右はしの2列だけ）積み、左の4列の底に種の3マス（x=0〜2）を入れた盤
  const renBoard = (rows, extra, combo) => {
    const g = E.createGame({ seed: 4, onFull: 'end' });
    g.board = E.emptyBoard();
    for (let i = 0; i < rows + extra; i++) for (let x = i < rows ? 4 : 8; x < E.W; x++) g.board[E.H - 1 - i][x] = 'jama';
    for (let x = 0; x < 3; x++) g.board[E.H - 1][x] = 'jama';
    g.combo = combo;
    return g;
  };
  const mode = (g, style, pending) => E.cpuPlan(g, { style, well: 0, depth: 1, pending }).mode;
  // 消しているさいちゅう: 来るじゃまがなければ 16段でも消しつづける。17段・来るじゃまがあるときは、いつもの通り
  assert.strictEqual(mode(renBoard(16, 0, 2), 'ren', 0), 'combo');
  assert.strictEqual(mode(renBoard(17, 0, 2), 'ren', 0), 'safe');
  assert.strictEqual(mode(renBoard(15, 0, 2), 'ren', 1), 'safe');
  // 積んでいるあいだ（そろった段が10より少ない）でも、高さが13段に届いて種ができていれば、消しはじめる
  assert.strictEqual(mode(renBoard(8, 4, -1), 'ren', 0), 'build');
  assert.strictEqual(mode(renBoard(8, 5, -1), 'ren', 0), 'combo');
  // おまかせも、れんぞくを消しているさいちゅうは 16段で切りかえない
  const a16 = E.cpuPlan(renBoard(16, 0, 2), { style: 'auto', depth: 1, prev: { style: 'ren', well: 0 } });
  assert.ok(a16.style === 'ren' && a16.mode === 'combo', JSON.stringify(a16));
  const a16p = E.cpuPlan(renBoard(15, 0, 2), { style: 'auto', depth: 1, pending: 1, prev: { style: 'ren', well: 0 } });
  assert.strictEqual(a16p.style, 'safe');
});
t('CPU: 盤が高い・来るじゃまが多いときは、どの打ち方も平らに積んで消すほうへ切りかえる', () => {
  for (const style of ['four', 'tspin', 'ren']) {
    const g = E.createGame({ seed: 2, onFull: 'end' });
    assert.notStrictEqual(E.cpuPlan(g, { style, well: 6, depth: 1 }).mode, 'safe');
    assert.strictEqual(E.cpuPlan(g, { style, well: 6, depth: 1, pending: 17 }).mode, 'safe');
    E.addGarbage(g, 16, 4);
    const plan = E.cpuPlan(g, { style, well: 6, depth: 1 });
    assert.strictEqual(plan.mode, 'safe');
    playPath(g, plan);
  }
  // じゃまを入れつづけても、決めた動かし方の通りに置ける
  for (const style of ['four', 'tspin', 'ren']) {
    const g = E.createGame({ seed: 8, onFull: 'end' });
    const rand = E.rng(8);
    for (let i = 0; i < 300 && !g.over; i++) {
      const res = playPath(g, E.cpuPlan(g, { style, well: style === 'tspin' ? 3 : 9, depth: 2, hold: true }));
      if (i % 10 === 9 && !res.lines && !g.over) E.addGarbage(g, 2, E.garbageGaps(2, rand));
    }
  }
  // 知らない打ち方は平積み
  const g = E.createGame({ seed: 9, onFull: 'end' });
  assert.deepStrictEqual(E.cpuPlan(g, { style: 'へん' }), E.cpuPlan(g, {}));
});
  const best = E.cpuPlan(g, {});
  const miss = E.cpuPlan(g, { miss: 1, spread: 3, rand: () => 0 });
  assert.ok(miss.score <= best.score && (miss.x !== best.x || miss.rot !== best.rot));
  assert.strictEqual(E.cpuPlan(Object.assign(E.createGame({ seed: 1, onFull: 'end' }), { over: true }), {}), null);
});

console.log('engine: ' + n + ' 項目 OK');
