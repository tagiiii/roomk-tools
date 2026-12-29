// すとんブロック E2E その20: 着地してから動かせるのは15回まで（2026-12-28）
// 前は、回して少し浮くたびに着地の待ちを入れ直したので、左右交互に回しつづけると、いつまでも置かれなかった。
// 盤とブロックを決めた形に入れかえて、画面の中から決めた間かくでキーを押す。回し入れは、キーボードで押して見る
const L = require('./lib.cjs');
const { check, sleep, text, waitScreen, waitFor, key } = L;

// 画面の中の部品。createGame・move・lock を包んで、盤と、最後に落ちた時刻・ひとりでに置かれた時刻を取り出す
const parts = (c) => c.page.evaluate(() => {
  const E = window.SutonEngine;
  const make = E.createGame, move = E.move, lock = E.lock;
  E.createGame = (o) => (window.__g = make(o));
  window.__fellAt = 0;
  E.move = (g, dx, dy) => { const ok = move(g, dx, dy); if (ok && dy) window.__fellAt = performance.now(); return ok; };
  window.__locks = []; // E.lock はひとりでに置かれたときだけ（すとんは hardDrop）
  E.lock = (g) => { const r = lock(g); window.__locks.push({ at: performance.now(), lines: r.lines, spin: r.spin || null }); return r; };
  window.__key = (k) => ['keydown', 'keyup'].forEach((t) => document.body.dispatchEvent(new KeyboardEvent(t, { key: k, bubbles: true, cancelable: true })));
  window.__ground = () => { const g = window.__g, p = g.piece; return !E.fits(g.board, p, p.cells, p.x, p.y + 1, g.hidden); };
  // いまのブロックを置いてから、決めた盤（下の段から。X がうまっている）とブロックに入れかえる
  window.__put = (kind, rows, at) => {
    window.__key(' ');
    const g = window.__g;
    g.board = E.emptyBoard(); g.hidden = E.emptyHidden();
    rows.forEach((line, i) => [...line].forEach((ch, x) => { if (ch === 'X') g.board[E.H - rows.length + i][x] = 'jama'; }));
    g.piece = Object.assign(E.newPiece({ kind }), at);
  };
  const until = (fn, cap) => new Promise((resolve) => {
    const t0 = performance.now();
    const t = setInterval(() => { const v = fn(); if (v || performance.now() - t0 > cap) { clearInterval(t); resolve(v || null); } }, 5);
  });
  // 着地したら、iv ミリ秒ごとに keys を順に押しつづける。置かれるまでの時間（cap まで置かれなければ null）と、押した回数
  window.__mash = async (keys, iv, cap) => {
    const n0 = window.__locks.length;
    await until(() => window.__ground(), 8000);
    const t0 = performance.now(); let n = 0;
    const done = await until(() => {
      if (window.__locks.length > n0) return window.__locks[n0];
      if (performance.now() >= t0 + 50 + n * iv) window.__key(keys[n++ % keys.length]);
      return null;
    }, cap);
    return { ms: done && Math.round(done.at - t0), n };
  };
  // 着地したら keys を続けて押し、そのあと最後に落ちてから置かれるまでの時間
  window.__waitAfter = async (keys, then) => {
    const n0 = window.__locks.length;
    await until(() => window.__ground(), 8000);
    keys.forEach((k) => window.__key(k));
    const float = !window.__ground();
    if (then) window.__key(then);
    const done = await until(() => window.__locks[n0], 8000);
    return { float, ms: done && Math.round(done.at - window.__fellAt) };
  };
  // 着地したら keys を続けて押して浮かせ、side で横の段の上へ動かしてから、置かれるまでの時間
  window.__sideAfter = async (keys, side) => {
    const n0 = window.__locks.length;
    await until(() => window.__ground(), 8000);
    keys.forEach((k) => window.__key(k));
    const float = !window.__ground(), t0 = performance.now();
    window.__key(side);
    const on = window.__ground();
    const done = await until(() => window.__locks[n0], 8000);
    return { float, on, ms: done && Math.round(done.at - t0) };
  };
});
const turns = (n) => Array.from({ length: n }, (_, i) => (i % 2 ? 'z' : 'x'));

(async () => {
  const server = await L.startServer();
  await L.launch();
  const P = await L.newClient('solo');
  await L.open(P);
  await parts(P);
  await P.page.click('#btnGoSolo');
  await waitScreen(P, 'solo');
  await P.page.click('#btnSoloStart');
  await waitScreen(P, 'play');
  await sleep(200);

  // ── 左右交互に回しつづける（0.1秒ごと）──
  for (const kind of ['I', 'O', 'T', 'S', 'Z', 'L', 'J']) {
    const r = await P.page.evaluate((k) => { window.__put(k, [], { y: 17 }); return window.__mash(['x', 'z'], 100, 6000); }, kind);
    check('K1 ' + kind + ': 左右交互に回しつづけても、15回を使ったら置かれる', r.ms !== null && r.ms < 5000 && r.n >= 15, r);
  }

  // ── 使いきったあと。T は床で、右→左と回すと1段浮く ──
  const used = await P.page.evaluate((k) => { window.__put('T', [], { y: 17 }); return window.__waitAfter(k); }, turns(16));
  check('K2 使いきってから浮いて着きなおすと、待たずに置かれる', used.float && used.ms !== null && used.ms < 300, used);
  const side = await P.page.evaluate((k) => { window.__put('T', ['XX........'], { y: 17 }); return window.__sideAfter(k, 'ArrowLeft'); }, turns(16));
  check('K2 使いきってからでも、左右に動かして着いたら0.5秒待つ', side.float && side.on && side.ms >= 450 && side.ms < 900, side);

  // ── マウスを止めずに左右へ動かしつづける。1列だけ高い所の上を通っただけでは、そこに置かれない（2026-12-29）──
  const box = await P.page.$eval('#board', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const tower = [...Array(4).fill('.....X....'), ...Array(8).fill('XXXXXXXXXX')];
  for (const kind of ['T', 'I', 'O']) {
    const at = (col) => P.page.mouse.move(box.x + (col + 0.5) * box.w / 10, box.y + box.h / 2);
    await at(2);
    const n0 = await P.page.evaluate(([k, rows]) => { window.__put(k, rows, { y: 5 }); return window.__locks.length; }, [kind, tower]);
    let col = 2; let step = 1; const t0 = Date.now(); let locked = false;
    while (Date.now() - t0 < 4000 && !locked) {
      if (col >= 8) step = -1; else if (col <= 1) step = 1;
      col += step;
      await at(col);
      await sleep(16);
      locked = await P.page.evaluate((n) => window.__locks.length > n, n0);
    }
    check('K9 ' + kind + ': 高い列の上を行き来しているだけでは、4秒たっても置かれない', !locked, Date.now() - t0);
  }
  const down = await P.page.evaluate((k) => { window.__put('T', [], { y: 17 }); return window.__waitAfter(k, 'ArrowDown'); }, turns(16));
  check('K3 下を押して着きなおしても同じ', down.float && down.ms !== null && down.ms < 300, down);
  const some = await P.page.evaluate((k) => { window.__put('T', [], { y: 17 }); return window.__waitAfter(k); }, turns(8));
  check('K4 使いきっていなければ、着きなおしても0.5秒は待つ', some.float && some.ms >= 400 && some.ms < 1500, some);

  // ── 数え直し ──
  // 3段の台の上で15回（O は回しても場所が変わらない）→ 右へ出て、台の下の床へ
  const lower = await P.page.evaluate(async () => {
    window.__put('O', ['XXXXX.....', 'XXXXX.....', 'XXXXX.....'], { x: 3, y: 14 });
    window.__key('ArrowDown');
    const on = window.__ground();
    for (let i = 0; i < 15; i++) window.__key('x');
    ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown'].forEach((k) => window.__key(k));
    return { on, floor: window.__ground() && window.__g.piece.y, ...(await window.__mash(['x'], 100, 6000)) };
  });
  check('K5 使いきっても、いちばん低い段を更新したら、また15回', lower.on && lower.floor === 18 && lower.ms !== null && lower.n >= 15, lower);
  const held = await P.page.evaluate(async (k) => {
    window.__put('T', [], { y: 17 });
    window.__key('ArrowDown');
    k.forEach((x) => window.__key(x));
    window.__key('c');
    const kind = window.__g.piece.kind;
    window.__g.piece.y = 17;
    return { kind, ...(await window.__mash(['x', 'z'], 100, 6000)) };
  }, turns(16));
  check('K6 とっておいたら、つぎのブロックはまた15回', held.ms !== null && held.n >= 15, held);

  // ── T の回し入れ（キーボードで。ひさしの下へ2段・屋根の下の深いすき間へ3段。左右の両方）──
  const flip = (rows) => rows.map((l) => [...l].reverse().join(''));
  const two = ['...X......', 'XXX...XXXX', 'XXXX.XXXXX'];
  const three = ['...XXXXXXX', '....XXXXXX', 'XXX.XXXXXX', 'XX..XXXXXX', 'XXX.XXXXXX'];
  const spins = [
    ['2段', two, 2, ['ArrowUp'], [], 'ArrowUp'],
    ['2段（左右反対）', flip(two), 2, ['z', 'ArrowRight'], [], 'z'],
    ['3段', three, 3, ['ArrowLeft', 'ArrowLeft', 'ArrowLeft'], ['ArrowRight'], 'z'],
    ['3段（左右反対）', flip(three), 3, ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'], ['ArrowLeft'], 'x'],
  ];
  for (const [name, rows, lines, first, slide, last] of spins) {
    // 通り道でないほうのはしに1マス足して、全部は消えないようにする
    await P.page.evaluate(([r, x]) => { window.__put('T', r, { y: 8 }); window.__g.board[12][x] = 'jama'; window.__n0 = window.__locks.length; }, [rows, name.includes('反対') ? 0 : 9]);
    for (const k of first) await key(P, k);
    for (let i = 0; i < 14 && !(await P.page.evaluate(() => window.__ground())); i++) await key(P, 'ArrowDown');
    for (const k of slide) await key(P, k);
    await sleep(250);
    await key(P, last);
    const got = await waitFor(() => P.page.evaluate(() => window.__locks.length > window.__n0), 3000);
    const res = await P.page.evaluate(() => window.__locks[window.__n0]);
    const word = await text(P, '#playNote');
    check('K7 T の回し入れ ' + name + ' が入る', got && res.lines === lines && res.spin === 'spin' && word.includes('回し入れ！'), { res, word });
  }

  // ── ルームでも同じ（時計がちがう）──
  const H = await L.newClient('host');
  await L.createRoom(H, 'メンター');
  await parts(H);
  await H.page.click('#btnStartGame');
  await L.waitPlaying(H);
  const room = await H.page.evaluate(() => { window.__put('T', [], { y: 17 }); return window.__mash(['x', 'z'], 100, 6000); });
  check('K8 ルームでも、左右交互に回しつづけたら置かれる', room.ms !== null && room.ms < 5000 && room.n >= 15, room);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
