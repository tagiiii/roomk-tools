/* すとんブロック 盤とブロックのしくみ（画面を持たない）
   ブラウザでは window.SutonEngine、node では require で読む。
   ・盤は横10・たて20。その上に見えない段が20段ある（y = -1 〜 -20。g.hidden）。それより上は空き
   ・ブロックは盤のすぐ上の見えない2段（y = -2・-1）に出て、入る所まで（2段まで）すぐ下がる
   ・おわるのは、つぎのブロックが出る所に入らないとき・置いたブロックが全部盤より上にあるとき・
     じゃまで見えない段のいちばん上より上へ押し出されたとき（よく知られた決まりと同じ）
   ・ブロックは4マスの7種類（I・O・T・S・Z・L・J）。回す・1つとっておく、ができる
   ・回せないときは、向きの組み合わせごとに決まった5通りのずらし方を順に試す（よく知られた回し方と同じ）
   ・横1段がうまったら消える。いっぱいになったら「おしまい」か「からにしてつづける」
   ・ルームで「じゃまあり」なら、下から1列あいた段（じゃまブロック）が押し上げてくる
   ・対戦で送るじゃまの数は、よく知られた対戦の表で決める（attackOf。回し入れ・つづけて大技・れんぞく・全部消す）。れんぞくの足し方だけは表より小さい */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SutonEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const W = 10;
  const H = 20;
  const HB = 20; // 盤の上の見えない段の数

  // 形は n×n の箱の中のマス [x, y]（はじめの向き）。色は画面側で kind から決める
  // 箱の中で回すと、よく知られた回し方と同じ向きの変わり方になる（I は4×4、O は2×2、ほかは3×3）
  const SHAPES = {
    I: { n: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
    O: { n: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    T: { n: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
    S: { n: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
    Z: { n: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
    L: { n: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] },
    J: { n: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
  };
  const KINDS = Object.keys(SHAPES);

  // 回せないときに試すずらし方。向きは 0 = はじめ・1 = 右に1回・2 = 2回・3 = 左に1回。
  // 「いまの向き > 回した先の向き」ごとに5通りを順に試す（y は負が上・正が下）。
  // I とそれ以外で表が分かれる。O は回しても形が変わらないので、その場だけ
  const KICKS_JLSTZ = {
    '0>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '1>0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '1>2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '2>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '2>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '3>2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '3>0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '0>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  };
  const KICKS_I = {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  };
  // 対戦で送るじゃまの数（よく知られた対戦の表と同じ）。消した段の数ごと
  const ATTACK_LINES = [0, 0, 1, 2, 4];       // ふつうに消した
  const ATTACK_SPIN = [0, 2, 4, 6];           // T を回し入れて消した
  const ATTACK_MINI = [0, 0, 1];              // 小さな回し入れ（ふつうと同じ数）
  // れんぞくで消した回数（1回目が0）ごとに足す。3〜7回目は1、8回目からは2。
  // 2026-11-11 フィードバック「れんぞくの火力が強すぎて20段くらい送れる」で、よく知られた表（0・0・1・1・2・2・3・3・4・4・4・5）から下げた
  // （1段ずつ10れんぞくで、前は20段＝盤の高さぶん。いまは11段）
  const ATTACK_COMBO = [0, 0, 1, 1, 1, 1, 1, 2];
  const ATTACK_ALL_CLEAR = 10;                // 盤が全部消えた
  function kicksFor(kind, from, to) {
    if (kind === 'O') return [[0, 0]];
    return (kind === 'I' ? KICKS_I : KICKS_JLSTZ)[from + '>' + to];
  }

  // 同じ種(seed)なら同じ順番でブロックが出る（ルームでみんなの出る順をそろえる）
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 7種類を1回ずつ混ぜた袋から順に出す
  function makeBag(rand) {
    const bag = KINDS.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    return bag.map((kind) => ({ kind }));
  }

  function rotateCells(cells, n) { return cells.map(([x, y]) => [n - 1 - y, x]); }

  const SPAWN_Y = -2; // 出る所（箱の上の段が y = -2）
  const SPAWN_DROP = 2; // 出たあと、すぐ下げる段の数
  // 出たあと、入る所まで（2段まで）すぐ下げる。ふだんは盤のいちばん上の2段に見える。
  // 2026-11-06 まではよく知られた出かたと同じ1段だった（ブロックの上の段が盤の上の帯に出ていた）
  function dropIn(g) {
    const p = g.piece;
    for (let i = 0; i < SPAWN_DROP; i++) {
      if (!p || !fitsG(g, p, p.cells, p.x, p.y + 1)) return;
      p.y++;
    }
  }

  function newPiece(spec) {
    const s = SHAPES[spec.kind];
    return { kind: spec.kind, n: s.n, rot: 0, cells: s.cells.map((c) => c.slice()), x: Math.floor((W - s.n) / 2), y: -1 };
  }

  // 盤をからにしてつづける。れんぞく・つづけて大技もそこまで
  function resetBoard(g) {
    g.board = emptyBoard();
    g.hidden = emptyHidden();
    g.resets++;
    g.b2b = false;
    g.combo = -1;
  }

  function emptyBoard() {
    const b = [];
    for (let y = 0; y < H; y++) b.push(new Array(W).fill(null));
    return b;
  }

  function emptyHidden() {
    const b = [];
    for (let i = 0; i < HB; i++) b.push(new Array(W).fill(null));
    return b;
  }

  // hidden（盤の上の見えない段）を渡すと、y < 0 もそこで確かめる。渡さなければ y < 0 は空き
  function fits(board, p, cells, x, y, hidden) {
    for (const [cx, cy] of cells) {
      const bx = x + cx;
      const by = y + cy;
      if (bx < 0 || bx >= W || by >= H) return false;
      if (by >= 0) { if (board[by][bx]) return false; }
      else if (hidden && by >= -HB && hidden[HB + by][bx]) return false;
    }
    return true;
  }
  const fitsG = (g, p, cells, x, y) => fits(g.board, p, cells, x, y, g.hidden);

  // 見えない段と盤をつないだ1つの列（上から）。分けもどすのは splitField
  const fieldOf = (g) => g.hidden.concat(g.board);
  function splitField(g, f) { g.hidden = f.slice(0, HB); g.board = f.slice(HB); }

  function createGame(opts) {
    const o = Object.assign({ seed: 1, onFull: 'clear' }, opts);
    const rand = rng(o.seed);
    const g = {
      board: emptyBoard(),
      hidden: emptyHidden(), // 盤の上の見えない段（hidden[HB + y] が y 段目。y は -1 〜 -HB）
      piece: null,
      queue: [],
      lines: 0,
      pieces: 0,
      resets: 0,
      allClears: 0,     // 段を消して盤を全部消した回数（「全部消えた」。いっぱいでからにした resets とは別）
      taken: 0,         // 出る順番の列から取り出した数（読み込み直したとき、同じところから続けるため）
      over: false,
      overBy: null,     // おしまいになったわけ（'spawn' = つぎが出る所に入らない / 'top' = 全部が盤より上で置いた / 'jama' = じゃまで見えない段より上へ押し出された）
      hold: null,       // とっておいたブロック（{ kind }）
      holdUsed: false,  // いまのブロックで、もう「とっておく」を使ったか
      onFull: o.onFull, // 'clear' = からにしてつづける / 'end' = おしまい
      b2b: false,       // 前に消したのが大技（4段・回し入れ）だったか
      combo: -1,        // れんぞくで消した回数（消さずに置くと -1 にもどる）
      rand,
    };
    fillQueue(g);
    spawn(g);
    return g;
  }

  // 「つぎ」に5つ出せるよう、いつも5つ以上先まで並べておく（袋を足すのが早まるだけで、出る順番は変わらない）
  function fillQueue(g) {
    while (g.queue.length < 5) g.queue.push(...makeBag(g.rand));
  }

  // つぎのブロックを出す。盤のすぐ上の見えない2段に出し、入る所まで（2段まで）下げる（盤のいちばん上の2段に見える）。
  // 出る所に入らないときは、いっぱい
  function spawn(g, spec) {
    fillQueue(g);
    if (!spec) g.taken++;
    const p = newPiece(spec || g.queue.shift());
    fillQueue(g);
    g.holdUsed = !!spec;
    p.y = SPAWN_Y;
    if (!fitsG(g, p, p.cells, p.x, p.y)) {
      // おしまいのときは、出せなかったブロックを重なったまま残す（なぜここまでになったか盤で見えるように。もう動かせない）
      if (g.onFull === 'end') { g.piece = p; g.over = true; g.overBy = 'spawn'; return { full: true }; }
      resetBoard(g);
      g.piece = p;
      dropIn(g);
      return { full: true, cleared: true };
    }
    g.piece = p;
    dropIn(g);
    return { full: false };
  }

  function move(g, dx, dy) {
    const p = g.piece;
    if (!p || g.over) return false;
    if (!fitsG(g, p, p.cells, p.x + dx, p.y + dy)) return false;
    p.x += dx; p.y += dy;
    p.spun = false;
    return true;
  }

  // dir: 1 = 右回り / -1 = 左回り
  function rotate(g, dir) {
    const p = g.piece;
    if (!p || g.over) return false;
    let cells = rotateCells(p.cells, p.n);
    if (dir < 0) cells = rotateCells(rotateCells(cells, p.n), p.n);
    const from = p.rot || 0;
    const to = (from + (dir < 0 ? 3 : 1)) % 4;
    const kicks = kicksFor(p.kind, from, to);
    for (let i = 0; i < kicks.length; i++) {
      const [kx, ky] = kicks[i];
      if (fitsG(g, p, cells, p.x + kx, p.y + ky)) {
        p.cells = cells; p.rot = to; p.x += kx; p.y += ky;
        // 最後に回したか・何番目のずらし方で回ったか（回し入れの見分けに使う）
        p.spun = true; p.kick = i;
        return true;
      }
    }
    return false;
  }

  function dropY(g) {
    const p = g.piece;
    if (!p) return 0;
    let y = p.y;
    while (fitsG(g, p, p.cells, p.x, y + 1)) y++;
    return y;
  }

  // T を回して入れたか（よく知られた見分け方）。最後の動きが回すで、T のまん中のまわり4すみのうち3つ以上がうまっている。
  // 出っぱりの側の2すみの片方があいていれば小さな回し入れ（5番目のずらし方で入ったときはふつうの回し入れ）
  function spinOf(g, p) {
    if (p.kind !== 'T' || !p.spun) return null;
    const cx = p.x + 1, cy = p.y + 1;
    const filled = (x, y) => x < 0 || x >= W || y >= H || (y >= 0 ? !!g.board[y][x] : y >= -HB && !!g.hidden[HB + y][x]);
    const c = [filled(cx - 1, cy - 1), filled(cx + 1, cy - 1), filled(cx + 1, cy + 1), filled(cx - 1, cy + 1)]; // 左上・右上・右下・左下
    if (c.filter(Boolean).length < 3) return null;
    const front = [[0, 1], [1, 2], [2, 3], [3, 0]][p.rot || 0];
    return (c[front[0]] && c[front[1]]) || p.kick === 4 ? 'spin' : 'mini';
  }

  // 消した段の数と回し入れから、送るじゃまの数を出す。れんぞく・つづけて大技も、ここで進める
  function attackOf(g, lines, spin, allClear) {
    if (!lines) {
      g.combo = -1;
      return { attack: 0, b2b: false, combo: -1 };
    }
    g.combo++;
    const big = lines === 4 || !!spin;
    const b2b = big && g.b2b;
    g.b2b = big;
    const base = spin === 'spin' ? ATTACK_SPIN[lines] : spin === 'mini' ? ATTACK_MINI[lines] : ATTACK_LINES[lines];
    const attack = allClear ? ATTACK_ALL_CLEAR : (base || 0) + (b2b ? 1 : 0) + ATTACK_COMBO[Math.min(g.combo, ATTACK_COMBO.length - 1)];
    return { attack, b2b, combo: g.combo };
  }

  // 置いて、うまった段を消し、つぎを出す。消した段数・いっぱいになったか・対戦で送るじゃまの数を返す。
  // 盤より上（見えない段）にはみ出したマスはそのまま残る。全部が盤より上で置いたときだけ、いっぱい
  function lock(g) {
    const p = g.piece;
    if (!p || g.over) return { lines: 0, attack: 0 };
    const spin = spinOf(g, p);
    let f = fieldOf(g);
    let allAbove = true;
    for (const [cx, cy] of p.cells) {
      const by = p.y + cy;
      if (by >= 0) allAbove = false;
      if (by >= -HB) f[HB + by][p.x + cx] = p.kind;
    }
    g.pieces++;
    g.holdUsed = false;
    const rows = [];
    for (let i = 0; i < f.length; i++) if (f[i].every((c) => c)) rows.push(i - HB);
    if (rows.length) {
      f = f.filter((r) => !r.every((c) => c));
      while (f.length < HB + H) f.unshift(new Array(W).fill(null));
      g.lines += rows.length;
    }
    splitField(g, f);
    const allClear = rows.length > 0 && f.every((r) => r.every((c) => !c));
    if (allClear) g.allClears++;
    const atk = attackOf(g, rows.length, spin, allClear);
    let res;
    if (allAbove && !rows.length) {
      // 全部が盤より上で置いた＝いっぱい
      if (g.onFull === 'end') { g.piece = null; g.over = true; g.overBy = 'top'; res = { full: true }; }
      else { resetBoard(g); res = Object.assign({ full: true, cleared: true }, spawnOnly(g)); }
    } else {
      res = spawn(g);
    }
    return Object.assign({ lines: rows.length, rows, spin, allClear }, atk, res);
  }

  function spawnOnly(g) {
    fillQueue(g);
    g.taken++;
    g.piece = newPiece(g.queue.shift());
    fillQueue(g);
    return {};
  }

  // とっておく: いまのブロックをはじめの向きでしまい、しまってあったもの（なければ、つぎ）を出す。
  // 1つのブロックにつき1回だけ（置いたら、また使える）
  function hold(g) {
    const p = g.piece;
    if (!p || g.over || g.holdUsed) return false;
    const out = g.hold;
    g.hold = { kind: p.kind };
    const res = out ? spawn(g, out) : spawn(g);
    g.holdUsed = true;
    return Object.assign({ held: true }, res);
  }

  // じゃまのあく列を、1回に入る段の数だけ決める（上の段から順）。1段目はでたらめ。
  // 2段目からは、7割で上の段と同じ列、のこりの3割でほかの9列からでたらめ（2026-12-15 フィードバックボード）
  const GAP_KEEP = 0.7;
  function garbageGaps(rows, rand) {
    const r = rand || Math.random;
    const gaps = [];
    for (let i = 0; i < rows; i++) {
      if (i === 0) { gaps.push(Math.min(W - 1, Math.floor(r() * W))); continue; }
      const prev = gaps[i - 1];
      if (r() < GAP_KEEP) { gaps.push(prev); continue; }
      const k = Math.min(W - 2, Math.floor(r() * (W - 1)));
      gaps.push(k >= prev ? k + 1 : k);
    }
    return gaps;
  }

  // じゃまブロック（ルームで「じゃまあり」のとき）。下から rows 段、gapX の列だけあけて押し上げる。
  // gapX は列の数（全部の段で同じ列）か、段ごとの列の並び（上の段から。garbageGaps）
  // 押し上げたマスは盤の上の見えない段に入る。見えない段のいちばん上より上へ押し出したら、いっぱいと同じ扱い。
  // いま落ちているブロックは重なるぶん上へよける
  function addGarbage(g, rows, gapX) {
    if (g.over || rows <= 0) return { full: false };
    rows = Math.min(rows, H);
    let f = fieldOf(g);
    const spill = f.slice(0, rows).some((r) => r.some(Boolean));
    if (spill && g.onFull !== 'end') {
      resetBoard(g);
      return { full: true, cleared: true };
    }
    f = f.slice(rows);
    for (let i = 0; i < rows; i++) {
      const row = new Array(W).fill('jama');
      const gx = Array.isArray(gapX) ? gapX[i] : gapX;
      row[((gx % W) + W) % W] = null;
      f.push(row);
    }
    splitField(g, f);
    // おしまいのときは、じゃまを入れて押し上げた盤のまま止める（なぜここまでになったか盤で見えるように）
    if (spill) { g.piece = null; g.over = true; g.overBy = 'jama'; return { full: true }; }
    const p = g.piece;
    if (p) {
      let up = 0;
      while (!fitsG(g, p, p.cells, p.x, p.y) && up < rows) { p.y--; up++; }
    }
    return { full: false };
  }

  function hardDrop(g) {
    if (!g.piece || g.over) return { lines: 0, dist: 0 };
    const y = dropY(g);
    const dist = y - g.piece.y;
    g.piece.y = y;
    if (dist > 0) g.piece.spun = false; // 回したあと落ちたら、回し入れではない
    return Object.assign({ dist }, lock(g));
  }

  // ルームでほかの人に見せる盤（ブロックの種類の頭文字、空きは .）
  const CODE = { I: 'a', O: 'b', T: 'c', S: 'd', L: 'e', Z: 'f', J: 'g', jama: 'j' };
  const UNCODE = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
  function packBoard(board) { return board.map((r) => r.map((c) => (c ? CODE[c] : '.')).join('')).join(''); }
  // 見えない段（読み込み直し用）。何もなければ空の文字
  function packHidden(hidden) { return hidden.some((r) => r.some(Boolean)) ? packBoard(hidden) : ''; }
  function unpackHidden(s) {
    const b = emptyHidden();
    if (typeof s !== 'string' || s.length !== W * HB) return b;
    for (let i = 0; i < s.length; i++) b[Math.floor(i / W)][i % W] = UNCODE[s[i]] || null;
    return b;
  }
  function unpackBoard(s) {
    const b = emptyBoard();
    if (typeof s !== 'string' || s.length !== W * H) return b;
    for (let i = 0; i < s.length; i++) b[Math.floor(i / W)][i % W] = UNCODE[s[i]] || null;
    return b;
  }

  function cellsOf(spec) { return newPiece(spec); }

  // 読み込み直したとき: 同じ種で作りなおし、列から取り出した数まで進めて、盤・段の数・とっておいたものを戻す。
  // 落ちていた途中のブロックは、はじめの位置から出なおす
  function restoreGame(opts, saved) {
    const g = createGame(opts);
    const s = saved || {};
    const taken = Math.max(1, Math.min(100000, Number(s.taken) || 1));
    while (g.taken < taken) spawnOnly(g);
    g.board = unpackBoard(s.b);
    g.hidden = unpackHidden(s.h);
    g.lines = Math.max(0, Number(s.lines) || 0);
    g.pieces = Math.max(0, Number(s.pieces) || 0);
    g.resets = Math.max(0, Number(s.resets) || 0);
    g.allClears = Math.max(0, Number(s.allClears) || 0);
    g.hold = s.hold && SHAPES[s.hold.kind] ? { kind: s.hold.kind } : null;
    g.holdUsed = !!s.holdUsed;
    g.b2b = s.b2b === true;
    g.combo = Number.isInteger(s.combo) && s.combo >= -1 ? s.combo : -1;
    if (s.out === true) {
      g.over = true;
      g.overBy = ['spawn', 'top', 'jama'].includes(s.overBy) ? s.overBy : null;
      // つぎが出る所に入らなかったときは、出せなかったブロック（列から最後に取り出したもの）を出る所に戻す。
      // とっておくで出したときは、どのブロックだったか残っていないので出さない
      if (g.overBy === 'spawn' && !s.holdUsed) g.piece.y = SPAWN_Y;
      else g.piece = null;
      return g;
    }
    // 落ちていた途中のブロックは、出る所から出なおす
    const p = g.piece;
    p.y = SPAWN_Y;
    if (!fitsG(g, p, p.cells, p.x, p.y)) {
      if (g.onFull === 'end') { g.over = true; g.overBy = 'spawn'; return g; }
      resetBoard(g);
    }
    dropIn(g);
    return g;
  }

  /* ── CPU（ひとりであそぶの「CPUと対戦」。2026-12-14 フィードバックボード）──
     いまのブロック（とっておくを使うなら、とっておいた／つぎのブロックも）を、出る所から回して横へずらし、
     すとんと落とせる置き方をすべて試して、盤のよさで点をつける。点のつけ方はよく知られた評価の重み
     （置いた高さ・消した段・横と縦のすき間の境目・穴・井戸）。強さは、まちがえる割合と、とっておくを使うかで変える */
  const CPU_WEIGHT = { height: -4.5, lines: 3.42, rowT: -3.22, colT: -9.35, holes: -7.9, wells: -3.39 };

  // kind のブロックを、回した数ごと・横の位置ごとに、置ける所をならべる（同じ置き方は1つに）。
  // from（いま落ちているブロック）を渡せば、そのいまの位置から。渡さなければ（とっておくで出すもの）出る所から
  function placementsOf(g, kind, from) {
    const out = [];
    const seen = new Set();
    const turns = [[], [1], [1, 1], [-1]]; // 回さない・右に1回・右に2回・左に1回
    turns.forEach((dirs, rot) => {
      const p = from ? Object.assign({}, from, { cells: from.cells.map((c) => c.slice()) }) : newPiece({ kind });
      const t = { board: g.board, hidden: g.hidden, piece: p, over: false };
      if (!from) {
        p.y = SPAWN_Y;
        if (!fitsG(t, p, p.cells, p.x, p.y)) return;
        dropIn(t);
      }
      for (const d of dirs) if (!rotate(t, d)) return;
      const x0 = p.x, y0 = p.y;
      const xs = [x0];
      for (let x = x0 - 1; fitsG(t, p, p.cells, x, y0); x--) xs.push(x);
      for (let x = x0 + 1; fitsG(t, p, p.cells, x, y0); x++) xs.push(x);
      xs.forEach((x) => {
        p.x = x; p.y = y0;
        const y = dropY(t);
        const cells = p.cells.map(([cx, cy]) => [x + cx, y + cy]);
        const key = cells.map((c) => c.join(',')).sort().join(';');
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ kind, rot, x, cells });
      });
    });
    return out;
  }

  // 置いたあとの盤のよさ（大きいほどよい）
  function scorePlacement(g, cells) {
    const f = fieldOf(g).map((r) => r.slice());
    let allAbove = true;
    cells.forEach(([x, y]) => { if (y >= 0) allAbove = false; if (y >= -HB) f[HB + y][x] = 'x'; });
    const rows = f.filter((r) => r.every(Boolean)).length;
    if (allAbove && !rows) return -1e9; // いっぱい
    const left = f.filter((r) => !r.every(Boolean));
    while (left.length < HB + H) left.unshift(new Array(W).fill(null));
    const ys = cells.map((c) => c[1]);
    const height = H - (Math.min(...ys) + Math.max(...ys)) / 2 + rows / 2;
    let rowT = 0, colT = 0, holes = 0, wells = 0;
    const filled = (x, y) => x < 0 || x >= W || y >= HB + H || !!left[y][x];
    for (let y = 0; y < HB + H; y++) {
      if (!left[y].some(Boolean)) continue;
      for (let x = 0; x <= W; x++) if (filled(x - 1, y) !== filled(x, y)) rowT++;
    }
    for (let x = 0; x < W; x++) {
      let roof = false, prev = false, well = 0; // 盤の上は空き・底はうまっているとみる
      for (let y = 0; y < HB + H; y++) {
        const c = filled(x, y);
        if (c !== prev) colT++;
        prev = c;
        if (c) roof = true;
        else if (roof) holes++;
        if (!c && filled(x - 1, y) && filled(x + 1, y)) { well++; wells += well; } else well = 0;
      }
      if (!prev) colT++;
    }
    // 見えない段にはみ出す置き方は、ほかにないときだけ
    const over = cells.some(([, y]) => y < 0) ? 1000 : 0;
    const w = CPU_WEIGHT;
    return w.height * height + w.lines * rows + w.rowT * rowT + w.colT * colT + w.holes * holes + w.wells * wells - over;
  }

  // CPU が置く場所を決める。opts: hold（とっておくを使うか）・miss（いちばんよい所をやめる割合）・spread（まちがえるとき、上から何番目までにするか）・rand。
  // { hold: とっておくを使うか, rot: 回した数（0〜2 は右に、3 は左に1回）, x: ずらしたあとの x } を返す。置けなければ null
  function cpuPlan(g, opts) {
    const o = Object.assign({ hold: false, miss: 0, spread: 1, rand: Math.random }, opts);
    if (!g.piece || g.over) return null;
    let list = placementsOf(g, g.piece.kind, g.piece).map((c) => Object.assign(c, { hold: false }));
    if (o.hold && !g.holdUsed) {
      fillQueue(g);
      const other = g.hold ? g.hold.kind : g.queue[0].kind;
      if (other !== g.piece.kind) list = list.concat(placementsOf(g, other).map((c) => Object.assign(c, { hold: true })));
    }
    if (!list.length) return null;
    list.forEach((c) => { c.score = scorePlacement(g, c.cells); });
    list.sort((a, b) => b.score - a.score);
    let pick = list[0];
    if (list.length > 1 && o.miss > 0 && o.rand() < o.miss) {
      const n = Math.min(list.length, Math.max(2, o.spread));
      pick = list[1 + Math.floor(o.rand() * (n - 1))];
    }
    return { hold: pick.hold, rot: pick.rot, x: pick.x, score: pick.score };
  }

  return {
    W, H, HB, SHAPES, KINDS, kicksFor,
    rng, makeBag, newPiece, emptyBoard, emptyHidden, fits,
    createGame, spawn, move, rotate, dropY, lock, hardDrop, addGarbage, garbageGaps, hold, spinOf, attackOf,
    packBoard, unpackBoard, packHidden, unpackHidden, cellsOf, restoreGame, cpuPlan,
  };
});
