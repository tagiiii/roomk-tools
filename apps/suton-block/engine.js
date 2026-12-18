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
        const shift = x < x0 ? 'L' : 'R';
        out.push({ kind, rot, x, cells, path: dirs.map((d) => (d > 0 ? 'rotr' : 'rotl')).concat(new Array(Math.abs(x - x0)).fill(shift), 'drop') });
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

  // CPU が置く場所を決める。opts: hold（とっておくを使うか）・miss（いちばんよい所をやめる割合）・spread（まちがえるとき、上から何番目までにするか）・rand・
  // style（打ち方。'flat' = 平らに積む（はじめの値）/ 'four' = 4段ねらい / 'tspin' = T の回し入れ / 'ren' = れんぞく）・
  // well（あけておく列。'ren' は 0 = 左の4列・それ以外 = 右の4列）・depth（何こ先まで読むか）・pending（来るじゃまの数）。
  // { hold: とっておくを使うか, path: 動かし方（'rotr'・'rotl'・'L'・'R'・'sd' = 下まで落とす・'drop' = 置く）, rot・x（落とすだけの置き方のとき）} を返す。置けなければ null
  function cpuPlan(g, opts) {
    const o = Object.assign({ hold: false, miss: 0, spread: 1, rand: Math.random, style: 'flat', well: W - 1, depth: 0, pending: 0, prev: null }, opts);
    if (!g.piece || g.over) return null;
    if (o.style !== 'flat' && CPU_STYLES.includes(o.style)) return planStyle(g, o);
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
    return { hold: pick.hold, rot: pick.rot, x: pick.x, score: pick.score, path: pick.path };
  }

  /* ── CPU の打ち方（2026-12-16 フィードバック「CPU が平積みで消すだけで面白みがない・型を使った攻撃も」）──
     'flat' のほかは、盤を段ごとのビットにして、つぎのブロックを何こか先まで読んで決める（上位だけ残して読む）。
     ・four: 1列（well）をあけて積み、I で4段消す
     ・tspin: あけた列の上に T の回し入れの形（両どなりが1段低い＋片側にひさし）をつくり、T を回し入れて2段消す。4段もねらう
     ・ren: 4列をあけて、その底に種の3マスだけ入れ、残りの6列を高く積む。あけた4列に置くたびに1段消えて、また3マスにもどるので、れんぞくで消せる
     盤が高い（来るじゃまも足して）ときは、どの打ち方でも平らに積んで消すほうへ切りかえる。
     回し入れ・おまかせは、その手前（10〜14段）で、掘りながら回し入れもねらう（'dig'）。
     落としたあとに回す・ずらす置き方（回し入れ・すべりこみ）も探す */
  const CPU_STYLES = ['flat', 'four', 'tspin', 'ren', 'auto'];
  const N = HB + H;
  const FULL = (1 << W) - 1;
  const ROT = {};
  KINDS.forEach((k) => { let c = SHAPES[k].cells; ROT[k] = []; for (let r = 0; r < 4; r++) { ROT[k].push(c); c = rotateCells(c, SHAPES[k].n); } });
  const pop = (v) => { let n = 0; while (v) { v &= v - 1; n++; } return n; };
  const bitRows = (g) => fieldOf(g).map((r) => { let m = 0; for (let x = 0; x < W; x++) if (r[x]) m |= 1 << x; return m; });

  function fitsB(rows, cells, x, y) {
    for (const [cx, cy] of cells) {
      const bx = x + cx, by = y + cy;
      if (bx < 0 || bx >= W || by >= H) return false;
      if (by >= -HB && (rows[HB + by] >> bx) & 1) return false;
    }
    return true;
  }
  function rotB(rows, kind, s, dir) {
    const to = (s.rot + (dir < 0 ? 3 : 1)) % 4;
    const kicks = kicksFor(kind, s.rot, to);
    for (let i = 0; i < kicks.length; i++) {
      const x = s.x + kicks[i][0], y = s.y + kicks[i][1];
      if (fitsB(rows, ROT[kind][to], x, y)) return { x, y, rot: to, spun: true, kick: i };
    }
    return null;
  }
  function dropB(rows, cells, x, y) { while (fitsB(rows, cells, x, y + 1)) y++; return y; }
  // T を回して入れたか（spinOf と同じ見分け方）
  function spinB(rows, s) {
    const cx = s.x + 1, cy = s.y + 1;
    const filled = (x, y) => x < 0 || x >= W || y >= H || (y >= -HB && !!((rows[HB + y] >> x) & 1));
    const c = [filled(cx - 1, cy - 1), filled(cx + 1, cy - 1), filled(cx + 1, cy + 1), filled(cx - 1, cy + 1)];
    if (c.filter(Boolean).length < 3) return null;
    const front = [[0, 1], [1, 2], [2, 3], [3, 0]][s.rot];
    return (c[front[0]] && c[front[1]]) || s.kick === 4 ? 'spin' : 'mini';
  }

  // kind のブロックの置き方をならべる。from（いま落ちているブロック）を渡せばそのいまの位置から、渡さなければ出る所から。
  // はじめに「回す→横へずらす→すとん」の置き方、extra なら、そこから回す・ずらす・また落とす（3手まで）で入る所も足す
  function placementsB(rows, kind, from, extra) {
    let s0;
    if (from) s0 = { x: from.x, y: from.y, rot: from.rot || 0 };
    else {
      s0 = { x: Math.floor((W - SHAPES[kind].n) / 2), y: SPAWN_Y, rot: 0 };
      if (!fitsB(rows, ROT[kind][0], s0.x, s0.y)) return [];
      for (let i = 0; i < SPAWN_DROP && fitsB(rows, ROT[kind][0], s0.x, s0.y + 1); i++) s0.y++;
    }
    const out = [], seen = new Set(), queue = [];
    const emit = (s, path, spun) => {
      const spin = spun && kind === 'T' ? spinB(rows, s) : null;
      const ids = ROT[kind][s.rot].map(([cx, cy]) => (s.y + cy + HB) * W + s.x + cx).sort((a, b) => a - b).join(',');
      const key = spin ? ids + spin : ids;
      if (seen.has(key)) return null;
      seen.add(key);
      const pl = { kind, x: s.x, y: s.y, r: s.rot, spin, path };
      out.push(pl);
      return pl;
    };
    const turns = kind === 'O' ? [[]] : [[], [1], [1, 1], [-1]];
    turns.forEach((dirs, rot) => {
      let s = s0;
      for (const d of dirs) { s = rotB(rows, kind, s, d); if (!s) return; }
      const cells = ROT[kind][s.rot];
      const head = dirs.map((d) => (d > 0 ? 'rotr' : 'rotl'));
      const one = (x, shifts) => {
        const y = dropB(rows, cells, x, s.y);
        const pl = emit({ x, y, rot: s.rot }, head.concat(shifts, 'drop'), false);
        if (!pl) return;
        pl.rot = rot;
        queue.push({ x, y, rot: s.rot, path: head.concat(shifts, y > s.y ? ['sd'] : []), d: 0 });
      };
      one(s.x, []);
      for (let x = s.x - 1, sh = ['L']; fitsB(rows, cells, x, s.y); x--, sh = sh.concat('L')) one(x, sh);
      for (let x = s.x + 1, sh = ['R']; fitsB(rows, cells, x, s.y); x++, sh = sh.concat('R')) one(x, sh);
    });
    if (!extra) return out;
    const vis = new Set(queue.map((s) => s.x + ',' + s.y + ',' + s.rot));
    for (let qi = 0; qi < queue.length && qi < 600; qi++) {
      const s = queue[qi];
      if (s.d >= 3) continue;
      const cells = ROT[kind][s.rot];
      const nexts = [];
      if (fitsB(rows, cells, s.x - 1, s.y)) nexts.push([{ x: s.x - 1, y: s.y, rot: s.rot }, 'L']);
      if (fitsB(rows, cells, s.x + 1, s.y)) nexts.push([{ x: s.x + 1, y: s.y, rot: s.rot }, 'R']);
      if (kind !== 'O') {
        const a = rotB(rows, kind, s, 1), b = rotB(rows, kind, s, -1);
        if (a) nexts.push([a, 'rotr']);
        if (b) nexts.push([b, 'rotl']);
      }
      const y = dropB(rows, cells, s.x, s.y);
      if (y > s.y) nexts.push([{ x: s.x, y, rot: s.rot }, 'sd']);
      for (const [n, act] of nexts) {
        const path = s.path.concat(act);
        if (!fitsB(rows, ROT[kind][n.rot], n.x, n.y + 1)) emit(n, path.concat('drop'), !!n.spun);
        const k = n.x + ',' + n.y + ',' + n.rot;
        if (vis.has(k)) continue;
        vis.add(k);
        queue.push({ x: n.x, y: n.y, rot: n.rot, path, d: s.d + 1 });
      }
    }
    return out;
  }

  // 置いたあとの盤・消した段・送るじゃま（lock・attackOf と同じ数え方。盤は書きかえない）
  function applyB(rows, pl, st) {
    const nr = rows.slice();
    let allAbove = true, lo = 1e9, hi = -1e9;
    const touched = [];
    for (const [cx, cy] of ROT[pl.kind][pl.r]) {
      const by = pl.y + cy;
      if (by >= 0) allAbove = false;
      lo = Math.min(lo, by); hi = Math.max(hi, by);
      if (by >= -HB) { nr[HB + by] |= 1 << (pl.x + cx); touched.push([pl.x + cx, HB + by]); }
    }
    let lines = 0, out = nr;
    for (const [, i] of touched) if (nr[i] === FULL) { lines = 1; break; }
    if (lines) {
      out = nr.filter((r) => r !== FULL);
      lines = N - out.length;
      while (out.length < N) out.unshift(0);
    }
    const remain = lines ? touched.filter(([, i]) => nr[i] !== FULL) : touched;
    const allClear = lines > 0 && out.every((r) => !r);
    let combo = -1, b2b = st.b2b, attack = 0;
    if (lines) {
      combo = st.combo + 1;
      const big = lines === 4 || !!pl.spin;
      const base = pl.spin === 'spin' ? ATTACK_SPIN[lines] : pl.spin === 'mini' ? ATTACK_MINI[lines] : ATTACK_LINES[lines];
      attack = allClear ? ATTACK_ALL_CLEAR : (base || 0) + (big && st.b2b ? 1 : 0) + ATTACK_COMBO[Math.min(combo, ATTACK_COMBO.length - 1)];
      b2b = big;
    }
    return { rows: out, lines, attack, combo, b2b, remain, landing: H - (lo + hi) / 2 + lines / 2, dead: allAbove && !lines };
  }

  // 盤のでこぼこ（scorePlacement と同じ数え方）。virt の列はうまっているとみる（あけておく列を、かべのように扱う）
  function featB(rows, virt) {
    let top = 0;
    while (top < N && !rows[top]) top++;
    let rowT = 0, colT = 0, holes = 0, wells = 0;
    const lim = (1 << (W + 1)) - 1;
    for (let i = top; i < N; i++) {
      const e = ((rows[i] | virt) << 1) | 1 | (1 << (W + 1));
      rowT += pop((e ^ (e >> 1)) & lim);
    }
    const h = new Array(W).fill(0);
    for (let x = 0; x < W; x++) {
      const bit = 1 << x;
      if (virt & bit) {
        for (let i = top; i < N; i++) if (rows[i] & bit) { h[x] = N - i; break; }
        continue;
      }
      let roof = false, prev = false, well = 0;
      for (let i = Math.max(0, top - 1); i < N; i++) {
        const m = rows[i] | (i >= top ? virt : 0);
        const c = !!(m & bit);
        if (c !== prev) colT++;
        prev = c;
        if (c) { if (!roof) { roof = true; h[x] = N - i; } } else if (roof) holes++;
        if (!c && (x === 0 || (m >> (x - 1)) & 1) && (x === W - 1 || (m >> (x + 1)) & 1)) { well++; wells += well; } else well = 0;
      }
      if (!prev) colT++;
    }
    return { rowT, colT, holes, wells, h, top };
  }
  const featScore = (f) => CPU_WEIGHT.rowT * f.rowT + CPU_WEIGHT.colT * f.colT + CPU_WEIGHT.holes * f.holes + CPU_WEIGHT.wells * f.wells;

  // T の回し入れの形を見る（あけた列 c の上）。c の両どなりのいちばん上が同じ段（yb）にあり、その上の段（y）は3マスあいている。
  // 片側の y の1つ上にひさしがあれば stage 2（T を回し入れられる）、なければ stage 1。miss は、その2段でほかにあいているマスの数
  function tSlot(rows, h, c) {
    let best = null;
    for (const s of [c - 1, c + 1]) {
      const o = c * 2 - s;
      if (!h[s]) continue;
      const iyb = N - h[s], iy = iyb - 1;
      if (iy < 2 || h[c] >= h[s]) continue;
      if (!((rows[iyb] >> o) & 1) || (rows[iy] & (7 << (c - 1)))) continue;
      const stage = (rows[iy - 1] >> o) & 1 ? 2 : h[o] === h[s] ? 1 : 0;
      if (!stage) continue;
      const miss = pop(~rows[iyb] & FULL & ~(1 << c)) + pop(~rows[iy] & FULL & ~(7 << (c - 1)));
      if (!best || stage * 10 - miss > best.stage * 10 - best.miss) best = { stage, miss, iy, iyb };
    }
    return best;
  }

  // 4列あけ（れんぞく）の様子。floor = あけた4列がぜんぶうまっている、いちばん上の段（なければ盤の底）。
  // stack = その上で、残りの6列がうまっている段の数。res = あけた4列に入っているマスの数。cover = あけた4列で、上がふさがったあき
  function renInfo(rows, virt) {
    let floor = N;
    for (let i = 0; i < N; i++) if ((rows[i] & virt) === virt) { floor = i; break; }
    let stack = 0, res = 0, cover = 0, roof = 0, tall = 0;
    for (let i = 0; i < floor; i++) {
      if (!rows[i]) continue;
      if ((rows[i] | virt) === FULL) stack++;
      const w = rows[i] & virt;
      res += pop(w);
      if (w) tall++;
      cover += pop(roof & ~w & virt);
      roof |= w;
    }
    return { floor, stack, res, cover, tall };
  }

  // あけた4列の底に残っているマスの形（下の段から、4ビットずつ）。off = あけた4列の左はしの列。高すぎる形は null
  function renShape(rows, off, floor) {
    const out = [];
    for (let i = floor - 1; i >= 0; i--) {
      const w = (rows[i] >> off) & 15;
      if (!w) break;
      out.push(w);
    }
    return out.length <= 4 ? out.join(',') : null;
  }
  // 種の形ごとに、7種類のブロックのうち、いくつで「1段消して、また続く形」にできるか（0〜7）。
  // 3マスの平らな種からはじめて、置いて1段消したあとの形をすべてたどり、続かない形（4種類より少ない）を外していく
  let renTable = null;
  function renValues() {
    if (renTable) return renTable;
    const side = FULL & ~15, tall = 12;
    const next = new Map(); // 形 → ブロックの種類ごとの、つぎの形
    const todo = ['7', '14'];
    while (todo.length) {
      const key = todo.pop();
      if (next.has(key)) continue;
      const rows = new Array(N).fill(0);
      for (let i = 0; i < tall; i++) rows[N - 1 - i] = side;
      key.split(',').forEach((w, i) => { rows[N - 1 - i] |= Number(w); });
      const by = {};
      KINDS.forEach((k) => {
        by[k] = new Set();
        placementsB(rows, k, null, true).forEach((pl) => {
          const res = applyB(rows, pl, { combo: 0, b2b: false });
          if (res.lines !== 1 || res.dead) return;
          const to = renShape(res.rows, 0, N);
          if (to === null) return;
          by[k].add(to);
          if (!next.has(to)) todo.push(to);
        });
      });
      next.set(key, by);
    }
    const val = new Map();
    const count = (key) => KINDS.filter((k) => [...next.get(key)[k]].some((to) => val.has(to))).length;
    next.forEach((v, key) => val.set(key, 7));
    for (let changed = true; changed;) {
      changed = false;
      [...val.keys()].forEach((key) => { if (count(key) < 4) { val.delete(key); changed = true; } });
    }
    val.forEach((v, key) => val.set(key, count(key)));
    renTable = val;
    return val;
  }

  // 種のとちゅうの形（1〜2マス）か。どれかの種の形から、マスをへらした形ならよい
  function renPart(shape) {
    if (shape === null) return false;
    const a = shape.split(',').map(Number);
    for (const key of renValues().keys()) {
      const b = key.split(',').map(Number);
      if (a.length <= b.length && a.every((w, i) => (w & ~b[i]) === 0)) return true;
    }
    return false;
  }

  const REN_START = 10;  // れんぞくをはじめる、積んだ段の数
  const REN_SEED = 3;    // れんぞくの種（あけた4列に入れておくマスの数）
  // れんぞくは、わざと高く積む打ち方。積んでいるあいだに盤が高くなったら、種ができていれば消しはじめる（REN_GO）。
  // 消しているあいだは、1つ置くごとに1段さがるので、来るじゃまがなければ、ほかの打ち方（16段）より1段高く（REN_SAFE）なるまで、
  // 平らに積む見方に切りかえない。来るじゃまがあるときは、とぎれたときに入るので、いつもの16段のまま
  // （2026-12-18 フィードバック「れんぞくを積んだら、高すぎる見方に入って、積んだ形を使いきってしまう」）
  const REN_GO = 13;
  const REN_SAFE = 17;
  const DIG_FROM = 10;   // この高さ（来るじゃまも足して）から、掘りながら回し入れもねらう
  const DIG_UNTIL = 15;  // この高さ（来るじゃまも足して）までは、掘りながら回し入れもねらう。ここからは、消すだけ
  const DIG_SLOT = 24;   // 掘りながらのとき、回し入れの形（2段ぴったり消せるもの）ができた盤に足す点
  const CPU_BEAM = 8;    // 先を読むとき、残す数

  function planStyle(g, o0) {
    let o = o0;
    const rows = bitRows(g);
    fillQueue(g);
    const q = g.queue.map((s) => s.kind);
    const f0 = featB(rows, 0);
    const maxH = N - f0.top;
    // おまかせ（'auto'）は、いまの盤から打ち方と、あける列を決める
    const auto = o.style === 'auto' ? autoPick(rows, g, o, f0) : null;
    if (auto) o = Object.assign({}, o, { style: auto.style, well: auto.well });
    // 打ち方ごとの見方。盤が高いときは 'safe'（平らに積んで消す）
    const ctx = { mode: o.style, virt: 0, well: 0, off: 0, cancel: auto ? o.pending : 0 };
    if (o.style === 'ren') {
      ctx.off = auto ? auto.well : o.well === 0 ? 0 : W - 4;
      ctx.virt = 15 << ctx.off;
      const info = renInfo(rows, ctx.virt);
      const high = maxH + o.pending;
      ctx.mode = info.stack >= REN_START || (g.combo >= 0 && info.stack >= 1) || (high >= REN_GO && info.stack >= 1 && info.res === REN_SEED) ? 'combo' : 'build';
      if (high >= (ctx.mode === 'combo' && !o.pending ? REN_SAFE : 16)) ctx.mode = 'safe';
    } else {
      ctx.well = o.style === 'tspin' ? Math.max(1, Math.min(W - 2, o.well)) : Math.max(0, Math.min(W - 1, o.well));
      ctx.virt = 1 << ctx.well;
      if (maxH + o.pending >= 13) ctx.mode = 'safe';
    }
    if (auto && auto.style === 'safe') ctx.mode = 'safe';
    // 回し入れ・おまかせは、高いけれど、まだいっぱいまで間があるとき、掘りながら回し入れもねらう
    const mix = o0.style === 'tspin' || o0.style === 'auto';
    if (mix && ctx.mode !== 'combo' && ctx.mode !== 'build' && maxH + o.pending >= DIG_FROM && maxH + o.pending < DIG_UNTIL) ctx.mode = 'dig';
    if (ctx.mode === 'safe' || ctx.mode === 'dig') ctx.virt = 0;

    const board = (r) => {
      let rr = r, s = 0;
      if (ctx.mode === 'tspin') {
        const f = featB(r, ctx.virt);
        const t = tSlot(r, f.h, ctx.well);
        if (t && t.miss <= 2) {
          // 回し入れたあとの盤で見る（形をつくるための、ひさし・段差を悪く数えない）
          rr = r.slice();
          rr[t.iy] |= 7 << (ctx.well - 1);
          rr[t.iyb] |= 1 << ctx.well;
          if (t.miss === 0) { rr.splice(t.iy, 2); rr.unshift(0, 0); }
          s += t.stage === 2 ? (t.miss ? 16 : 30) : (t.miss ? 4 : 9);
        }
      } else if (ctx.mode === 'dig') {
        // 掘りながらの回し入れ: どの列でもよい。じゃまのあき（下穴）の上にひさしをかけて、わざとふさぐ形も、
        // T を回し入れて2段消せば、ふさいだマスごと消えて、あきがまた開く。そのときだけ「回し入れたあとの盤」で見る。
        // 消しきれない（その2段にほかのあきがある）ふさぎ方は、そのままの盤で見るので、穴として悪く数える
        const f = featB(r, 0);
        let t = null, tc = 0;
        for (let c = 1; c < W - 1; c++) {
          const u = tSlot(r, f.h, c);
          if (u && u.stage === 2 && u.miss === 0 && (!t || u.iy > t.iy)) { t = u; tc = c; }
        }
        if (t) {
          rr = r.slice();
          rr.splice(t.iy, 2);
          rr.unshift(0, 0);
          s += DIG_SLOT;
        }
      }
      const f = featB(rr, ctx.virt);
      s += featScore(f);
      if (f.top < HB) s -= 1000; // 見えない段にはみ出す
      if (ctx.mode === 'four' || ctx.mode === 'tspin') {
        // あけた列に入ってしまったマス（下にあきがあるもの）
        for (let bit = 1; bit <= ctx.virt; bit <<= 1) {
          if (!(ctx.virt & bit)) continue;
          let low = -1;
          for (let i = N - 1; i >= f.top; i--) if (!(rr[i] & bit)) { low = i; break; }
          for (let i = f.top; i < low; i++) if (rr[i] & bit) s -= 40;
        }
      } else if (ctx.mode === 'build' || ctx.mode === 'combo') {
        // 種（あけた4列の底の3マス）。3マスより多い・少ない形と、つぎのブロックで続けにくい形は、ひかえる
        const info = renInfo(rr, ctx.virt);
        const shape = renShape(rr, ctx.off, info.floor);
        if (info.res === REN_SEED) s += 6 * ((renValues().get(shape) || 0) - 7);
        else {
          s -= (ctx.mode === 'combo' ? 8 : 25) * Math.abs(info.res - REN_SEED) + 12 * info.cover;
          if (info.res < REN_SEED && info.res && !renPart(shape)) s -= 30; // どの種の形にもならない置き方
          // 種ができるまで、あけた4列のとなりの底をあけておく（種は、となりにまたがるブロックでつくる）
          if (ctx.mode === 'build' && info.res < REN_SEED && info.floor > 0) {
            const row = rr[info.floor - 1];
            if (ctx.off > 0 && (row >> (ctx.off - 1)) & 1) s -= 15;
            if (ctx.off + 4 < W && (row >> (ctx.off + 4)) & 1) s -= 15;
          }
        }
      }
      return s;
    };
    const action = (pl, res, before) => {
      let s = CPU_WEIGHT.height * res.landing;
      // 来るじゃまを、送るぶんで打ち消す（おまかせのとき）
      if (ctx.mode === 'safe') return s + CPU_WEIGHT.lines * res.lines + 2 * res.attack + 3 * Math.min(res.attack, ctx.cancel);
      // 掘りながら: 消すのがいちばん。回し入れで消せば、送るじゃまのぶんも足す
      if (ctx.mode === 'dig') return s + CPU_WEIGHT.lines * res.lines + (pl.spin ? 6 : 2) * res.attack + 3 * Math.min(res.attack, o.pending);
      s += 8 * res.attack;
      if (ctx.mode === 'four' || ctx.mode === 'tspin') {
        if (res.lines && res.lines < 4 && !pl.spin) s -= 12 * res.lines; // 4段・回し入れのほかの消し方は、ひかえる
        if (ctx.mode === 'tspin' && pl.kind === 'T' && !pl.spin) s -= 6;
        s -= 30 * res.remain.filter(([x]) => (ctx.virt >> x) & 1).length; // あけた列に残るマス
      } else if (ctx.mode === 'build') {
        // 積むあいだは消さない。あけた4列には、種の3マスまで（3マスより多く入っているときは、消してへらす）
        const was = renInfo(before.rows, ctx.virt).res;
        const put = res.remain.filter(([x]) => (ctx.virt >> x) & 1).length;
        s += was > REN_SEED ? 10 * res.lines : -60 * res.lines;
        if (put) s -= 60 * Math.max(0, was + put - REN_SEED);
      } else if (ctx.mode === 'combo') {
        // 消せるなら、あけた4列に置いて消す。消せないブロックは、種をくずさないように、積んだ側へ置く
        const put = res.remain.filter(([x]) => (ctx.virt >> x) & 1).length;
        if (res.lines) s += 25 - 12 * (res.remain.length - put);
        else s -= (before.combo >= 0 ? 30 : 4) + 20 * put;
      }
      return s;
    };

    // 根（いまのブロック・とっておくを使うなら、とっておいた／つぎのブロックも）
    let level = [];
    const st0 = { combo: g.combo, b2b: g.b2b };
    const expand = (list, base, kind, from, hold, holdKind, qi, extra, root) => {
      const pls = placementsB(base.rows, kind, from, extra);
      pls.forEach((pl) => {
        const res = applyB(base.rows, pl, base);
        if (res.dead) return;
        const acc = base.acc + action(pl, res, base);
        list.push({ rows: res.rows, combo: res.combo, b2b: res.b2b, holdKind, qi, acc, val: acc + board(res.rows), root: root || { pl, hold } });
      });
      return pls.length;
    };
    const base0 = Object.assign({ rows, acc: 0 }, st0);
    expand(level, base0, g.piece.kind, { x: g.piece.x, y: g.piece.y, rot: g.piece.rot || 0 }, false, g.hold ? g.hold.kind : null, 0, true);
    if (o.hold && !g.holdUsed) {
      if (g.hold) { if (g.hold.kind !== g.piece.kind) expand(level, base0, g.hold.kind, null, true, g.piece.kind, 0, true); }
      else if (q[0] !== g.piece.kind) expand(level, base0, q[0], null, true, g.piece.kind, 1, true);
    }
    if (!level.length) {
      // どこに置いても、いっぱい。置ける所があれば、そこへ
      const any = placementsB(rows, g.piece.kind, { x: g.piece.x, y: g.piece.y, rot: g.piece.rot || 0 }, false)[0];
      return any ? { hold: false, rot: any.rot, x: any.x, path: any.path, score: -1e9 } : null;
    }
    level.forEach((n) => { n.root.val = n.val; });
    const roots = level.map((n) => n.root);
    const deepT = ctx.mode === 'tspin' || ctx.mode === 'dig';
    for (let d = 0; d < o.depth; d++) {
      level.sort((a, b) => b.val - a.val);
      const next = [];
      level.slice(0, CPU_BEAM).forEach((n) => {
        const a = q[n.qi];
        if (!a) return;
        let any = expand(next, n, a, null, false, n.holdKind, n.qi + 1, deepT && a === 'T', n.root);
        if (o.hold) {
          if (n.holdKind) { if (n.holdKind !== a) any += expand(next, n, n.holdKind, null, false, a, n.qi + 1, deepT && n.holdKind === 'T', n.root); }
          else if (q[n.qi + 1] && q[n.qi + 1] !== a) any += expand(next, n, q[n.qi + 1], null, false, a, n.qi + 2, deepT && q[n.qi + 1] === 'T', n.root);
        }
      });
      if (!next.length) break;
      roots.forEach((r) => { r.val = -1e9; });
      next.forEach((n) => { if (n.val > n.root.val) n.root.val = n.val; });
      level = next;
    }
    const ranked = roots.filter((r) => r.val > -1e9).sort((a, b) => b.val - a.val);
    let pick = ranked[0] || roots[0];
    if (ranked.length > 1 && o.miss > 0 && o.rand() < o.miss) {
      const n = Math.min(ranked.length, Math.max(2, o.spread));
      pick = ranked[1 + Math.floor(o.rand() * (n - 1))];
    }
    const plan = { hold: pick.hold, rot: pick.pl.rot, x: pick.pl.x, path: pick.pl.path, score: pick.val, mode: ctx.mode };
    // おまかせ: 選んだ打ち方・あける列・打ち方ごとの点（つぎに置くとき prev で渡すと、同じ打ち方を続けやすくする）
    if (auto) Object.assign(plan, { style: auto.style, well: auto.well, eval: auto.eval });
    return plan;
  }

  /* ── おまかせ（'auto'）: 盤のようすを数にして、打ち方を選ぶ（2026-12-16 フィードバック
     「でたらめに戦法を選ぶのではなく、その盤面での組みやすさ・大事さを数にして決めてほしい」）──
     置くたびに、打ち方ごとの点（組みやすさと、決まったときの大きさ）を出し、いちばん高いものにする。
     ・tspin: T の回し入れの形（ひさしまであれば 100・まだなら 70。ほかのあき1つにつき −6）。形はまだでも、
       両どなりより低い1列のくぼみ（穴）があれば 56（屋根をつけて回し入れをねらう）。選んだ列は、あけたまま続ける
     ・ren: 左はし・まん中・右はしの4列に、種の形の3マスだけが入っている（50＋積めた段×4。消しているさいちゅうは 95。残りの列の穴1つにつき −8）
     ・four: はしの1列をあけて積む、いつもの打ち方（40＋そろっている段×3）
     ・safe: 盤の高さ＋来るじゃま（9段をこえた1段につき 12。16段からは、いつも。れんぞくを消しているさいちゅうで来るじゃまがなければ 17段から）。消すこと・来るじゃまを打ち消すことを先にする
     前に選んだ打ち方（prev）には AUTO_KEEP を足して、1手ごとに変わらないようにする */
  // c 列で、うまっているマスの数（穴がなければ、高さと同じ）
  const featCol = (rows, c) => { let n = 0; for (let i = 0; i < N; i++) if ((rows[i] >> c) & 1) n++; return n; };
  const AUTO_KEEP = 12;
  function autoPick(rows, g, o, f0) {
    const danger = N - f0.top + o.pending;
    const keep = (style, well) => !!o.prev && o.prev.style === style && o.prev.well === well;
    const cands = [];
    // 4段ねらい
    for (const c of [0, W - 1]) {
      let ready = 0;
      for (let i = f0.top; i < N; i++) if ((rows[i] | (1 << c)) === FULL && !((rows[i] >> c) & 1)) ready++;
      cands.push({ style: 'four', well: c, score: 40 + 3 * Math.min(4, ready) - (f0.h[c] ? 10 : 0) });
    }
    // T の回し入れ。形ができていれば高い。まだでも、両どなりより低い1列のくぼみ（穴）があれば、屋根をつけて回し入れをねらう。
    // 選んだら、その列をあけたまま続ける（4段もその列でねらう）
    for (let c = 1; c < W - 1; c++) {
      const t = tSlot(rows, f0.h, c);
      if (t && t.miss <= 2) { cands.push({ style: 'tspin', well: c, score: (t.stage === 2 ? 100 : 70) - 6 * t.miss }); continue; }
      const lo = Math.min(f0.h[c - 1], f0.h[c + 1]), gap = Math.abs(f0.h[c - 1] - f0.h[c + 1]);
      const kept = keep('tspin', c);
      if (f0.h[c] !== featCol(rows, c)) continue; // 列の中に穴がある
      if (kept ? lo >= f0.h[c] && gap <= 3 : lo > f0.h[c] && gap <= 1) cands.push({ style: 'tspin', well: c, score: 56 - 5 * gap });
    }
    // れんぞく
    for (const off of [0, 3, W - 4]) {
      const virt = 15 << off;
      const info = renInfo(rows, virt);
      if (info.res !== REN_SEED || !renValues().has(renShape(rows, off, info.floor))) continue;
      const going = g.combo >= 0 && info.stack >= 1;
      // 残りの6列に穴があると積みにくい
      const holes = featB(rows.map((r, i) => (i < info.floor ? r | virt : FULL)), 0).holes;
      cands.push({ style: 'ren', well: off, going, score: (going ? 95 : Math.min(90, 50 + 4 * info.stack)) - 8 * holes });
    }
    // 高いときは、消す・打ち消す（れんぞくを消しているさいちゅうで、来るじゃまがなければ REN_SAFE から）
    const renGoing = cands.some((c) => c.style === 'ren' && c.going);
    cands.push({ style: 'safe', well: 0, score: danger >= (renGoing && !o.pending ? REN_SAFE : 16) ? 1000 : 12 * (danger - 9) });
    cands.forEach((c) => { if (keep(c.style, c.well)) c.score += AUTO_KEEP; });
    cands.sort((a, b) => b.score - a.score);
    const best = cands[0];
    const ev = { danger };
    cands.forEach((c) => { if (!(c.style in ev)) ev[c.style] = c.score; });
    return { style: best.style, well: best.well, eval: ev };
  }

  return {
    W, H, HB, SHAPES, KINDS, kicksFor,
    rng, makeBag, newPiece, emptyBoard, emptyHidden, fits,
    createGame, spawn, move, rotate, dropY, lock, hardDrop, addGarbage, garbageGaps, hold, spinOf, attackOf,
    packBoard, unpackBoard, packHidden, unpackHidden, cellsOf, restoreGame, cpuPlan, CPU_STYLES, renValues,
  };
});
