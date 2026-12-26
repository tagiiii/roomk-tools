// のりあいロードのエンジンのテスト。node tests/noriai-road/engine.test.cjs
'use strict';
const assert = require('assert');
const E = require('../../apps/noriai-road/engine.js');

const DT = 1 / 60;
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok  ' + name); }
  catch (e) { console.log('NG  ' + name + '\n    ' + (e && e.stack || e)); process.exitCode = 1; }
}
// inputs(frame) → 人ごとの入力の配列
function run(world, frames, inputs) {
  let prev = world.players.map(() => ({}));
  for (let f = 0; f < frames; f++) {
    const cur = (inputs ? inputs(f) : []) || [];
    const ins = world.players.map((p, i) => {
      const c = cur[i] || {};
      return { ...c, jumpPressed: !!c.jump && !prev[i].jump, actPressed: !!c.act && !prev[i].act };
    });
    E.stepLocal(world, ins, DT);
    prev = world.players.map((p, i) => cur[i] || {});
  }
}
function place(p, x, y) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.ground = null; }
const near = (a, b, e = 0.05) => Math.abs(a - b) <= e;

test('どのステージも作れて、スタートの場所が空いている', () => {
  E.STAGES.forEach((st, i) => {
    for (let n = 2; n <= E.MAX_PLAYERS; n++) {
      const w = E.createWorld(i, n);
      for (const p of w.players) {
        for (let tx = Math.floor(p.x); tx <= Math.floor(p.x + E.PW); tx++) {
          assert(!E.solidTile(w, tx, 9, p.seat), `stage ${i} seat ${p.seat} が壁の中`);
        }
      }
      run(w, 30);
      for (const p of w.players) assert(p.ground, `stage ${i} seat ${p.seat} が立てていない`);
      assert(w.door || st.tama, 'とびらがある（玉入れは、とびらがない）');
    }
  });
});

test('ひもで大きく引かれても、かべ・床の中に入らない（穴に落ちた人に引かれたとき）', () => {
  // 2026-11-19 フィードバック「ロープのコースで道にめりこんで抜け出せない」。前は1こまで2マス以上引かれると、
  // 行き先の列だけを見て止める位置をかべの内側にしていた
  const inside = (w, p) => {
    for (let tx = Math.floor(p.x + 0.01); tx <= Math.floor(p.x + E.PW - 0.01); tx++) {
      for (let ty = Math.floor(p.y + 0.01); ty <= Math.floor(p.y + E.PH - 0.01); ty++) if (E.solidTile(w, tx, ty, p.seat)) return true;
    }
    return false;
  };
  E.STAGES.forEach((st, i) => {
    if (!st.rope) return;
    const w0 = E.createWorld(i, 2);
    for (let ax = 3; ax < w0.W - 20; ax += 1.5) {
      for (const off of [2, 4, 6, 9]) {
        for (const oy of [-4, 0, 3]) {
          const w = E.createWorld(i, 2);
          const [a, b] = w.players;
          place(a, ax, E.surfaceY(w, ax) - E.PH);
          place(b, ax + off, E.surfaceY(w, ax + off) - E.PH + oy);
          if (inside(w, a) || inside(w, b)) continue;
          run(w, 5);
          assert(!inside(w, a) && !inside(w, b), `stage ${i} ax=${ax} off=${off} oy=${oy} で中に入った`);
        }
      }
    }
  });
});

test('かべ・床の中に入ってしまった人は、外へ出て動ける', () => {
  const w = E.createWorld(3, 2);
  const [a, b] = w.players;
  place(b, 2, 10 - E.PH);
  place(a, 5.1, 10.5); // 床の中
  run(w, 2);
  assert(a.y + E.PH <= 10 + 0.01, '床の上に出ていない y=' + a.y);
  const x = a.x;
  run(w, 20, () => [{ r: true }]);
  assert(a.x > x + 0.3, '動けない');
});

test('2マスの段は、ひとりでは上がれない', () => {
  const w = E.createWorld(0, 2);
  const g = w.gates[0]; // 台の下のとびら（台の左はしと同じ x）
  const [a] = w.players;
  place(a, g.x - 1.5, 10 - E.PH);
  place(w.players[1], 2, 10 - E.PH);
  run(w, 10);
  run(w, 60, () => [{ r: true, jump: true }]);
  assert(a.y > 8.5, '台に乗れてしまった y=' + a.y);
});

test('友だちの頭に乗ると、2マスの段に上がれる', () => {
  const w = E.createWorld(0, 2);
  const g = w.gates[0];
  const [a, b] = w.players;
  place(b, g.x - 1.0, 10 - E.PH);
  place(a, g.x - 1.0, 10 - E.PH * 2 - 0.05);
  run(w, 20);
  assert.strictEqual(a.ground, 's2', '頭に乗っている');
  run(w, 60, (f) => [{ r: true, jump: f < 20 }]);
  assert(near(a.y, 8 - E.PH), '台の上 y=' + a.y);
});


test('床から跳んで、友だちの頭に乗れる', () => {
  const w = E.createWorld(0, 2);
  const [a, b] = w.players;
  place(b, 5, 10 - E.PH);
  place(a, 3, 10 - E.PH);
  run(w, 10);
  // 右へ走りながら跳び、頭の上で止まる
  run(w, 40, (f) => [{ r: f < 14, jump: f < 12 }, {}]);
  assert.strictEqual(a.ground, 's2', '頭に乗った x=' + a.x + ' y=' + a.y);
});

test('台の上のスイッチをおさえている間だけ、とびらが開く', () => {
  const w = E.createWorld(0, 2);
  const s = w.switches[0];
  const [a] = w.players;
  place(a, s.x + 0.1, s.y + 1 - E.PH);
  run(w, 10);
  assert(w.gates[0].open, '開いた');
  place(a, s.x + 3, s.y + 1 - E.PH);
  run(w, 10);
  assert(!w.gates[0].open, '閉じた');
});

test('番号のかべは、その番号の人だけ通れる', () => {
  const w = E.createWorld(0, 2);
  const g = w.gates.find((x) => x.seatN);
  assert.strictEqual(g.seatN, 2);
  const [a, b] = w.players;
  place(a, g.x - 1.2, 10 - E.PH);
  place(b, g.x - 1.2, 10 - E.PH);
  run(w, 60, () => [{ r: true }, {}]);
  assert(a.x + E.PW <= g.x + 0.01, '1番は止まる');
  run(w, 25, () => [{}, { r: true }]);
  assert(b.x > g.x + 1, '2番は通る');
  // 2番が向こうのスイッチに乗ると、みんな通れる
  const s = w.switches.find((x) => x.letter === g.letter);
  place(b, s.x + 0.1, 10 - E.PH);
  run(w, 60, () => [{ r: true }, {}]);
  assert(a.x > g.x + 1, '1番も通れた');
});

test('人の上に乗ったまま、下の人が歩くといっしょに動く', () => {
  const w = E.createWorld(0, 2);
  const [a, b] = w.players;
  place(b, 3, 10 - E.PH);
  place(a, 3, 10 - E.PH * 2 - 0.05);
  run(w, 20);
  run(w, 30, () => [{}, { r: true }]);
  assert.strictEqual(a.ground, 's2');
  assert(near(a.x, b.x, 0.02), '同じだけ動いた');
});

test('番号のブロックの中のカギは、その人だけがとれて、とびらを開けられる', () => {
  const w = E.createWorld(0, 2);
  const key = w.items[0];
  const [a, b] = w.players;
  place(b, key.x - 1.5, 10 - E.PH);
  run(w, 90, () => [{}, { r: true }]);
  assert.strictEqual(key.holder, 0, '2番はブロックに入れない');
  place(a, key.x - 1.5, 10 - E.PH);
  run(w, 40, () => [{ r: true }, {}]);
  assert.strictEqual(key.holder, 1, '1番が持った');
  // とびらへ
  const d = w.door;
  place(a, d.x - 0.2, 10 - E.PH);
  run(w, 5);
  assert(!d.locked, 'カギで開いた');
  assert(key.gone);
  place(b, d.x, 10 - E.PH);
  run(w, 5);
  assert(w.players.every((p) => p.entered), '全員が入った');
  assert(w.clear, 'クリア');
});

test('とびらに入った人は、下（投げる）で出られて、出たまま歩ける', () => {
  const w = E.createWorld(1, 2);
  const d = w.door;
  const [a, b] = w.players;
  place(a, d.x, 10 - E.PH);
  place(b, d.x - 6, 10 - E.PH);
  run(w, 5);
  assert(a.entered, '入った');
  run(w, 2, (f) => [{ act: f === 0 }, {}]);
  run(w, 30);
  assert(!a.entered, '出たまま（すぐ入りなおさない）');
  assert(a.x + E.PW <= d.x && a.ground, 'とびらの左の床に出た x=' + a.x);
  assert(!w.clear, 'クリアにならない');
  // 左へ歩ける・右へ戻るとまた入れる
  const x0 = a.x;
  run(w, 20, () => [{ l: true }, {}]);
  assert(a.x < x0 - 0.5, '左へ歩けた');
  run(w, 60, () => [{ r: true }, {}]);
  assert(a.entered, 'また入れた');
});

test('重い箱は、数字の人数で押すと動く', () => {
  const w = E.createWorld(1, 3);
  const box = w.boxes[0];
  assert.strictEqual(box.need, 3);
  const ps = w.players;
  ps.forEach((p) => place(p, box.x - E.PW, 10 - E.PH));
  run(w, 5);
  const x0 = box.x;
  run(w, 30, () => [{ r: true }, { r: true }, {}]);
  assert(near(box.x, x0), '2人では動かない');
  run(w, 30, () => [{ r: true }, { r: true }, { r: true }]);
  assert(box.x > x0 + 0.5, '3人で動く');
  // スイッチまで押すと、とびらで止まり、とびらが開いたままになる
  run(w, 240, () => [{ r: true }, { r: true }, { r: true }]);
  const s = w.switches[0];
  assert(near(box.x, s.x, 0.01), '箱がスイッチの上 x=' + box.x);
  assert(s.on && w.gates[0].open, 'とびらが開いた');
});

test('リフトは、数字の人数が乗ると上がり、おりると下がる', () => {
  const w = E.createWorld(1, 2);
  const lift = w.plats[0];
  const [a, b] = w.players;
  place(a, lift.x + 0.2, lift.y - E.PH);
  place(b, lift.x - 2, 10 - E.PH);
  run(w, 60);
  assert(near(lift.y, lift.ay), '1人では上がらない');
  place(b, lift.x + 1.4, lift.y - E.PH);
  run(w, 200);
  assert(near(lift.y, lift.by), '2人で上がった y=' + lift.y);
  assert(near(a.y, lift.by - E.PH, 0.05) && near(b.y, lift.by - E.PH, 0.05), 'いっしょに上がった');
  // 上の台へ歩いて出る
  run(w, 60, () => [{ r: true }, { r: true }]);
  assert(near(a.y, 4 - E.PH, 0.05), '台に出た');
  // 最後の人がおりてから1.5秒待って下がる
  run(w, 300);
  assert(near(lift.y, lift.ay), 'おりたら下がった');
});

test('人の上に人が乗っても、リフトの人数に数える', () => {
  const w = E.createWorld(1, 2);
  const lift = w.plats[0];
  const [a, b] = w.players;
  place(b, lift.x + 1, lift.y - E.PH);
  place(a, lift.x + 1, lift.y - E.PH * 2 - 0.05);
  run(w, 60);
  assert(lift.y < lift.ay - 0.5, '上がりはじめた');
});

test('動く床は、数字の人数が乗ると向こうへわたる', () => {
  const w = E.createWorld(1, 2);
  const br = w.plats[1];
  const [a, b] = w.players;
  place(a, br.x + 0.2, 10 - E.PH);
  place(b, br.x + 1.2, 10 - E.PH);
  run(w, 300);
  assert(near(br.x, br.bx), 'わたった');
  assert(a.x > br.bx - 0.1 && a.y < 10, '乗ったまま運ばれた');
});

test('シーソーは重いほうが下がり、箱も重さに入る', () => {
  const w = E.createWorld(2, 2);
  const [L, R] = [w.plats[0], w.plats[1]];
  const [a, b] = w.players;
  place(a, R.x + 1.8, R.y - E.PH);
  place(b, L.x + 0.3, L.y - E.PH);
  run(w, 120);
  assert(near(L.y, R.y), '1人ずつならつり合う');
  // 箱を左に乗せる
  const box = w.boxes[0];
  box.x = L.x + L.w - 1; box.y = L.y - 1; box.vy = 0;
  run(w, 120);
  assert(near(R.y, 10 - 1.5, 0.05), '右が上がった y=' + R.y);
  // 右から台へ
  run(w, 60, (f) => [{ r: true, jump: f < 20 }, {}]);
  assert(near(a.y, 7 - E.PH, 0.05), '台に上がれた y=' + a.y);
});

test('シーソーで下がった側からも、床へ跳んで出られる', () => {
  const w = E.createWorld(2, 2);
  const [L] = [w.plats[0]];
  const [a, b] = w.players;
  place(a, L.x + 0.3, L.y - E.PH);
  const box = w.boxes[0];
  box.x = L.x + L.w - 1; box.y = L.y - 1;
  place(b, 2, 10 - E.PH);
  run(w, 120);
  assert(near(L.y, 11.5, 0.05), '左が下がった');
  run(w, 60, (f) => [{ l: true, jump: f < 20 }, {}]);
  assert(near(a.y, 10 - E.PH, 0.05) && a.x < L.x, '左の床に出た y=' + a.y);
});

test('ボールを持つとジャンプできない', () => {
  const w = E.createWorld(2, 2);
  const ball = w.items[0];
  const [a] = w.players;
  ball.holder = 1;
  place(a, 3, 10 - E.PH);
  run(w, 10);
  run(w, 30, () => [{ jump: true }]);
  assert(near(a.y, 10 - E.PH), '跳ばない');
});

function hoopTry(standOnFriend) {
  // かごの手前で、いろいろな所から投げて、入るものがあるか
  let ok = false;
  const base = E.createWorld(2, 2);
  const h = base.hoops[0];
  for (let dx = -6; dx <= 2 && !ok; dx += 0.25) {
    for (const face of [1, -1]) {
      const w = E.createWorld(2, 2);
      const [a, b] = w.players;
      const ball = w.items[0];
      const x = h.x + dx;
      place(b, x, 10 - E.PH);
      if (standOnFriend) place(a, x, 10 - E.PH * 2 - 0.05); else { place(a, x, 10 - E.PH); place(b, x - 3, 10 - E.PH); }
      run(w, 15);
      ball.holder = 1;
      run(w, 2);
      a.face = face;
      run(w, 2, () => [{ act: true }]);
      run(w, 120);
      if (w.hoops[0].done) { ok = true; break; }
    }
  }
  return ok;
}
test('ボールは、地面からはかごにとどかず、友だちの頭の上からなら入る', () => {
  assert(!hoopTry(false), '地面から入ってしまう');
  assert(hoopTry(true), '頭の上からも入らない');
});

test('かごにボールが入ると、とびらが開いたままになる', () => {
  const w = E.createWorld(2, 2);
  w.hoops[0].done = true;
  run(w, 5);
  const g = w.gates.find((x) => x.letter === w.hoops[0].letter);
  assert(g.open);
});

test('ひも: となりの人から、ひもの長さより遠くへは行けない', () => {
  const w = E.createWorld(3, 2);
  const [a, b] = w.players;
  run(w, 10);
  run(w, 120, () => [{ r: true }, {}]);
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  assert(d <= E.ROPE_LEN + 0.05, 'はなれすぎ d=' + d);
});

test('落ちても、手前の区間のはじめに戻る', () => {
  const w = E.createWorld(0, 2);
  const [a] = w.players;
  place(a, 15.5, 11);
  run(w, 90);
  assert(a.y < 10 && a.ground, '床に戻った');
  assert(a.x < 15, '手前に戻った x=' + a.x);
});

test('全員が画面の中にいる（ひとりだけ先へ行けない）', () => {
  const w = E.createWorld(1, 2);
  run(w, 10);
  run(w, 300, () => [{ r: true }, {}]);
  const [a, b] = w.players;
  assert(a.x - b.x <= E.VIEW, 'はなれすぎ ' + (a.x - b.x));
});

test('ルームに置く形: 人は書いて読むと同じ', () => {
  const p = E.makePlayer(2, 3.456, 8.2);
  p.ground = 's1'; p.rx = 0.123; p.face = -1; p.inDir = 1;
  const enc = E.encodePlayer(p);
  assert.strictEqual(typeof enc, 'string', '1つの文字列で書く');
  const d = E.decodePlayer(JSON.parse(JSON.stringify(enc)));
  assert.deepStrictEqual([d.x, d.y, d.face, d.ground, d.inDir, d.entered, d.rx], [3.46, 8.2, -1, 's1', 1, false, 0.12]);
  assert.strictEqual(E.decodePlayer(['a', 1, 1, 0, 0, 0]), null, 'こわれた値は null');
  assert.strictEqual(E.decodePlayer([1, 1, 1, 'x9', 0, 0]).ground, null, '知らない乗りものは null');
  assert.strictEqual(E.decodePlayer('a,1,1,0,0,0'), null, 'こわれた文字列は null');
  const q = E.makePlayer(3, 21.2, 9.1); q.ground = 'p0'; q.rx = 1.2;
  assert.deepStrictEqual([E.decodePlayer(E.encodePlayer(q)).ground, E.decodePlayer(E.encodePlayer(q)).rx], ['p0', 1.2], '動く床の上の位置も書く');
  assert.strictEqual(E.decodePlayer('1,2'), null, '短い文字列は null');
  assert.strictEqual(E.decodePlayer('1,2,1,0,0,0').ground, null, '乗っていない');
  assert.strictEqual(E.decodePlayer('1,2,1,t,-1,1').entered, true);
  // 前の版が書いた配列も読める
  assert.deepStrictEqual(E.decodePlayer([3.46, 8.2, -1, 's1', 1, 0, 0.12]), d);
});

test('ルームに置く形: ワールドを書いて読みこむと、印と位置がそろう', () => {
  const w = E.createWorld(4, 3);
  w.boxes[0].x += 2; w.gates[1].open = true; w.items[0].holder = 2; w.hoops[0].done = true; w.door.locked = false;
  w.plats[0].y = 6; w.seesaws[0].off = 1.5; w.plats[w.seesaws[0].left].y = 11.5; w.plats[w.seesaws[0].right].y = 8.5;
  const snap = JSON.parse(JSON.stringify(E.snapshot(w)));
  const v = E.createWorld(4, 3);
  E.applySnapshot(v, snap, true);
  assert(near(v.boxes[0].x, w.boxes[0].x));
  assert(v.gates[1].open && v.items[0].holder === 2 && v.hoops[0].done && !v.door.locked);
  assert(near(v.plats[0].y, 6) && near(v.seesaws[0].off, 1.5));
  // 位置なし: 印だけ
  const u = E.createWorld(4, 3);
  E.applySnapshot(u, snap, false);
  assert(u.gates[1].open && near(u.boxes[0].x, u.boxes[0].x0));
  // こわれた値でも落ちない
  E.applySnapshot(u, { b: 'x', p: null, i: [[1]], g: 5 }, true);
});

test('いなくなった人は、クリアの数に入れない', () => {
  const w = E.createWorld(0, 3);
  w.door.locked = false;
  w.players[2].absent = true; w.players[2].entered = true;
  w.players.slice(0, 2).forEach((p) => { p.x = w.door.x; p.y = 9.1; });
  run(w, 5);
  assert(w.clear);
});

/* ── 大人数（5〜10人） ── */
test('「みんな」の数字は5までで、ほかの数字は人数で頭打ち', () => {
  assert.strictEqual(E.MAX_PLAYERS, 10);
  for (let n = 2; n <= 10; n++) {
    const w = E.createWorld(1, n);
    assert.strictEqual(w.boxes[0].need, Math.min(n, 5), 'box n=' + n);
    assert.strictEqual(w.plats[0].need, Math.min(n, 5), 'lift n=' + n);
    const v = E.createWorld(4, n);
    assert.strictEqual(v.boxes[0].need, 2, '数字2の箱 n=' + n);
  }
});

test('10人でも、はじめの場所に全員が並べる', () => {
  const w = E.createWorld(0, 10);
  const bump = w.checkpoints[1];
  for (const p of w.players) assert(p.x + E.PW < bump + 2, 'seat ' + p.seat + ' が次の区間に入っている x=' + p.x);
  run(w, 30);
  for (const p of w.players) assert(p.ground === 't', 'seat ' + p.seat + ' が床に立っていない');
});

test('7人: リフトは5人で上がり、残りの2人だけでも上がれる', () => {
  const w = E.createWorld(1, 7);
  const lift = w.plats[0];
  const ps = w.players;
  ps.slice(0, 5).forEach((p, k) => place(p, lift.x + 0.1 + k * 0.5, lift.y - E.PH));
  ps.slice(5).forEach((p, k) => place(p, lift.x - 2 - k * 0.5, 10 - E.PH));
  run(w, 10);
  assert.strictEqual(E.platNeed(lift, ps), 5);
  run(w, 200);
  assert(near(lift.y, lift.by), '5人で上がった y=' + lift.y);
  // 5人は上の台へ出る
  run(w, 90, () => ps.map((p, k) => (k < 5 ? { r: true } : {})));
  ps.slice(0, 5).forEach((p) => assert(p.x + E.PW / 2 > lift.x + lift.w && p.y < 4, 'seat ' + p.seat + ' が台に出た'));
  run(w, 240);
  assert(near(lift.y, lift.ay), '下がってきた');
  assert.strictEqual(E.platNeed(lift, ps), 2, '残りは2人');
  ps.slice(5).forEach((p, k) => place(p, lift.x + 0.3 + k, lift.y - E.PH));
  run(w, 200);
  assert(near(lift.y, lift.by), '2人で上がった');
});

test('通信が切れた人は、動く床の人数に入れない', () => {
  const w = E.createWorld(1, 3);
  const br = w.plats[1];
  const [a, b, c] = w.players;
  c.absent = true;
  assert.strictEqual(E.platNeed(br, w.players), 2);
  place(a, br.x + 0.2, 10 - E.PH);
  place(b, br.x + 1.2, 10 - E.PH);
  run(w, 300);
  assert(near(br.x, br.bx), '2人でわたった');
});

test('ひもの組: 4人までは1本、5人からは4人までの組', () => {
  assert.deepStrictEqual(E.ropeGroups(4), [[1, 4]]);
  assert.deepStrictEqual(E.ropeGroups(5), [[1, 3], [4, 5]]);
  assert.deepStrictEqual(E.ropeGroups(8), [[1, 4], [5, 8]]);
  assert.deepStrictEqual(E.ropeGroups(10), [[1, 4], [5, 7], [8, 10]]);
  for (let n = 2; n <= 10; n++) {
    const gs = E.ropeGroups(n);
    assert.strictEqual(gs[gs.length - 1][1], n);
    assert(gs.every(([lo, hi]) => hi - lo + 1 >= 2 && hi - lo + 1 <= 4), 'n=' + n);
  }
  assert(E.ropeLinked(10, 3, 4) && !E.ropeLinked(10, 4, 5) && E.ropeLinked(10, 5, 6) && !E.ropeLinked(10, 7, 8));
  assert(!E.ropeLinked(10, 1, 3) && !E.ropeLinked(4, 4, 5));
});

test('ひも: 組がちがう人とは、はなれられる', () => {
  const w = E.createWorld(3, 6);
  run(w, 10);
  // 1〜3番は右へ、4〜6番は止まる
  run(w, 150, () => w.players.map((p) => (p.seat <= 3 ? { r: true } : {})));
  const [p1, p2, p3, p4] = w.players;
  assert(Math.hypot(p1.x - p2.x, p1.y - p2.y) <= E.ROPE_LEN + 0.05, '同じ組ははなれない');
  assert(Math.hypot(p2.x - p3.x, p2.y - p3.y) <= E.ROPE_LEN + 0.05, '同じ組ははなれない');
  assert(p3.x - p4.x > E.ROPE_LEN + 0.5, '組がちがうとはなれられる d=' + (p3.x - p4.x));
});

test('10人: 頭の上に積み重なっても、リフトの人数に数える', () => {
  const w = E.createWorld(1, 10);
  const lift = w.plats[0];
  const ps = w.players;
  for (let k = 0; k < 5; k++) place(ps[k], lift.x + 1, lift.y - E.PH * (k + 1) - 0.02 * k);
  ps.slice(5).forEach((p, k) => place(p, lift.x - 3 - k * 0.4, 10 - E.PH));
  run(w, 60);
  assert.strictEqual(lift.riders, 5);
  assert(lift.y < lift.ay - 0.5, '上がりはじめた');
});


/* ── ステージ6〜10のしかけ ── */
const STAGE = Object.fromEntries(E.STAGES.map((st, i) => [st.name, i]));
const GROUND = 10 - E.PH;

test('ステージは22こ（19 は、おまかせの道。20〜22 は風・光のセンサー・玉入れ）', () => {
  assert.strictEqual(E.STAGES.length, 22);
  for (const name of ['高い台', 'ばねでとぶ', '手分けの道', 'ひもと高い台', 'さいごの道', 'ひもでつながる長い道', 'いちばん長い道', 'しかけブロック', '細い橋', 'つるべの床', '切りかえブロック', '運べるブロック', 'あかりの道', 'おまかせの道']) assert(name in STAGE, name);
  assert(E.STAGES[18].random, '19 がおまかせの道');
  assert.deepStrictEqual(E.STAGES.slice(19).map((st) => st.name), ['風の道', '光のセンサー', '玉入れ']);
});
test('むずかしい道（11・12）: これまでのステージで使った区間だけで、前より長い', () => {
  const old = E.STAGES.slice(0, 10);
  const used = (rope) => new Set(old.filter((st) => !!st.rope === rope).flatMap((st) => st.parts.map((p) => p[0])));
  for (const k of [10, 11]) {
    const st = E.STAGES[k];
    // ひもがあるステージは、ひもがあるステージで使った区間だけ（ひもでこえられるとわかっている区間）
    const ok = used(!!st.rope);
    for (const [name] of st.parts) assert(ok.has(name), 'stage ' + (k + 1) + ' の ' + name + ' は、これまでの同じ種類のステージで使っていない');
    for (let n = 2; n <= E.MAX_PLAYERS; n++) {
      const W = E.createWorld(k, n).W;
      const longest = Math.max(...old.map((o, i) => E.createWorld(i, n).W));
      assert(W > longest, 'stage ' + (k + 1) + '（' + n + '人）は、これまででいちばん長いステージより長い');
    }
  }
});

test('ばね: 乗ると高く跳び、ふつうのジャンプでとどかない穴をこえられる', () => {
  const w = E.createWorld(STAGE['ばねでとぶ'], 2);
  const sp = w.springs[0];
  const [a, b] = w.players;
  // ふつうのジャンプでは穴に落ちる（穴の手前のはしから跳ぶ）
  place(b, sp.x - 4, GROUND);
  place(a, sp.x + 2 - E.PW + 0.0, GROUND); // 穴のすぐ手前（ばねの右）
  run(w, 5);
  let minY = 99;
  run(w, 50, (f) => { minY = Math.min(minY, a.y); return [{ r: true, jump: f < 30 }, {}]; });
  assert(a.x < sp.x + 5 || a.y > 10, 'ふつうのジャンプで穴をこえてしまった x=' + a.x);
  // ばねから
  place(a, sp.x + 0.1, GROUND);
  run(w, 1);
  minY = 99;
  let landed = false;
  run(w, 80, () => { minY = Math.min(minY, a.y); if (a.ground === 't' && a.x > sp.x + 5) landed = true; return [{ r: true }, {}]; });
  assert(GROUND - minY > 4.2, 'ばねで高く跳んだ h=' + (GROUND - minY));
  assert(landed, '穴の向こうに着いた x=' + a.x);
});

test('ばね: 4マスのかべをこえて、上のカギをとれる。ふつうのジャンプではこえられない', () => {
  const w = E.createWorld(STAGE['ばねでとぶ'], 2);
  const sp = w.springs[1];
  const key = w.items.find((it) => it.kind === 'key');
  const [a, b] = w.players;
  place(b, sp.x - 3, GROUND);
  place(a, sp.x - 1.5, GROUND);
  run(w, 5);
  run(w, 40, (f) => [{ r: true, jump: f < 25 }, {}]);
  // ばねの上に来るので、跳んで上がってしまうことはある。ばねを使わずに、かべの手前から跳ぶ
  place(a, sp.x + 2 - E.PW, GROUND);
  run(w, 3);
  run(w, 40, (f) => [{ r: true, jump: f < 25 }, {}]);
  assert(a.x + E.PW <= sp.x + 2.01 || a.y > 5, 'ふつうのジャンプでかべに上がった');
  place(a, sp.x + 0.1, GROUND);
  run(w, 1);
  run(w, 70, () => [{ r: true }, {}]);
  assert.strictEqual(key.holder, 1, 'かべの上のカギをとった');
});

test('高い台: 2人なら2マス、3人からは3マス。3マスは2人重なった上から跳ぶと上がれる', () => {
  const w2 = E.createWorld(STAGE['高い台'], 2);
  const w3 = E.createWorld(STAGE['高い台'], 3);
  const s2 = w2.switches[0], s3 = w3.switches[0];
  assert.strictEqual(s2.y + 1, 8, '2人: 台の上は8');
  assert.strictEqual(s3.y + 1, 7, '3人: 台の上は7');
  const g = w3.gates[0];
  const [a, b, c] = w3.players;
  // ひとりの頭の上からでは、3マスにとどかない
  place(a, g.x - 1.0, GROUND);
  place(b, g.x - 1.0, GROUND - E.PH - 0.02);
  place(c, g.x - 5, GROUND);
  run(w3, 10);
  run(w3, 50, (f) => [{}, { r: true, jump: f < 30 }, {}]);
  assert(b.y > 7, '頭1つでは上がれない y=' + b.y);
  // 2人重なった上から
  place(a, g.x - 1.0, GROUND);
  place(b, g.x - 1.0, GROUND - E.PH - 0.02);
  place(c, g.x - 1.0, GROUND - E.PH * 2 - 0.04);
  run(w3, 10);
  assert.strictEqual(c.ground, 's2', '3人目が2人目の頭に乗った');
  run(w3, 50, (f) => [{}, {}, { r: true, jump: f < 30 }]);
  assert(c.y < 7 && c.ground === 't', '3マスの台に上がった y=' + c.y);
  // スイッチで下のとびらが開く
  place(c, s3.x + 0.1, 7 - E.PH);
  run(w3, 5);
  assert(w3.switches[0].on && g.open, 'とびらが開いた');
});

// 箱の足場（2026-11-18 から）: 2マスのかべ。人は人の頭から上がれるが、最後の1人は箱に乗らないと上がれない
function wallOf(w) {
  const box = w.boxes[0];
  let x = Math.floor(box.x) + 1;
  while (!E.solidTile(w, x, 9, 0)) x++;
  return x;
}
test('箱の足場: 2マスのかべは、ひとりでは上がれず、箱をかべの前まで押して乗ると上がれる（最後の人）', () => {
  for (const n of [2, 5]) {
    const w = E.createWorld(STAGE['高い台'], n);
    const box = w.boxes[0];
    const wx = wallOf(w);
    assert(E.solidTile(w, wx, 8, 0) && !E.solidTile(w, wx, 7, 0), '2マスのかべ');
    const ps = w.players;
    ps.forEach((p, k) => place(p, box.x - 3 - k, GROUND));
    // ひとりで跳んでも上がれない
    const a = ps[0];
    place(a, wx - 1.2, GROUND);
    run(w, 60, (f) => [{ r: true, jump: f < 30 }]);
    assert(a.y > 8.5, 'ひとりでは上がれない y=' + a.y);
    // 箱をかべの前まで押す
    place(a, box.x - E.PW, GROUND);
    run(w, 5);
    run(w, 200, () => [{ r: true }]);
    assert(near(box.x + 1, wx, 0.02), '箱はかべの前で止まる x=' + box.x);
    place(a, box.x + 0.1, 9 - E.PH);
    run(w, 5);
    run(w, 60, (f) => [{ r: true, jump: f < 30 }]);
    assert(a.y < 8 && a.ground === 't', '箱の上から上がれた y=' + a.y);
  }
});
test('箱の足場: 人の頭からも2マスのかべに上がれる（最後の人のほかは箱がなくてもよい）', () => {
  const w = E.createWorld(STAGE['高い台'], 2);
  const wx = wallOf(w);
  const [a, b] = w.players;
  place(a, wx - 1, GROUND);
  place(b, wx - 1, GROUND - E.PH - 0.02);
  run(w, 10);
  assert.strictEqual(b.ground, 's1');
  run(w, 60, (f) => [{}, { r: true, jump: f < 30 }]);
  assert(b.y < 8 && b.ground === 't', '頭から上がれた y=' + b.y);
});

test('手分け: スイッチ1つでは開かず、2つ同時で開き、はなれても開いたまま', () => {
  const w = E.createWorld(STAGE['手分けの道'], 2);
  const [s1, s2] = w.switches;
  const g = w.gates[0];
  assert(g.all && g.latch);
  const [a, b] = w.players;
  place(a, s1.x + 0.1, GROUND);
  place(b, s1.x - 2, GROUND);
  run(w, 10);
  assert(s1.on && !g.open, '1つでは開かない');
  place(b, s2.x + 0.1, 8 - E.PH);
  run(w, 10);
  assert(g.open, '2つで開いた');
  place(a, s1.x - 3, GROUND);
  place(b, s1.x - 2, GROUND);
  run(w, 30);
  assert(g.open, 'はなれても開いたまま');
  // 書いて読みこんでも（ホストの読み込み直し）開いたまま
  const v = E.createWorld(STAGE['手分けの道'], 2);
  E.applySnapshot(v, JSON.parse(JSON.stringify(E.snapshot(w))), true);
  run(v, 10);
  assert(v.gates[0].open, '読み込み直しても開いたまま');
});

test('番号のスイッチ: その番号の人だけがおさえられる（1番といちばん大きい番号）', () => {
  for (const n of [2, 5, 10]) {
    const w = E.createWorld(STAGE['手分けの道'], n);
    const sw = w.switches.filter((s) => s.seatN);
    assert.deepStrictEqual(sw.map((s) => s.seatN), [1, n], 'n=' + n);
    const [lo, hi] = sw;
    const g = w.gates[1];
    const ps = w.players;
    ps.forEach((p, k) => place(p, lo.x - 3 - k * 0.3, GROUND));
    // 2番が1番のスイッチに乗っても、おさえられない
    place(ps[1], lo.x + 0.1, GROUND);
    run(w, 5);
    assert(!lo.on, '番号のちがう人ではおさえられない n=' + n);
    place(ps[1], lo.x - 3, GROUND);
    place(ps[0], lo.x + 0.1, GROUND);
    place(ps[n - 1], hi.x + 0.1, 8 - E.PH);
    run(w, 10);
    assert(lo.on && hi.on && g.open, '番号の人どうしで開いた n=' + n);
  }
});

test('ひもと高い台（2人）: 台の上でスイッチをおさえたまま、ひもでつながった人がとびらを通れる', () => {
  const w = E.createWorld(STAGE['ひもと高い台'], 2);
  assert(w.rope);
  for (const k of [0]) {
    const sw = w.switches[k];
    const g = w.gates[k];
    const top = sw.y + 1;
    const [a, b] = w.players;
    place(b, sw.x + 0.1, top - E.PH);
    place(a, g.x - 1.2, GROUND);
    run(w, 5);
    assert(g.open, '開いた k=' + k);
    run(w, 60, () => [{ r: true }, {}]);
    assert(a.x > g.x + 1, 'ひもでつながったまま、とびらの向こうへ通れた k=' + k + ' x=' + a.x);
    assert(Math.hypot(a.x - b.x, a.y - b.y) <= E.ROPE_LEN + 0.05);
  }
});

// シーソー（2026-11-18 から）: 右の3マスの段へは、上がった右のシーソーから上がる。最後の1人は、左に重い箱がないと上がれない
test('シーソー: 箱は重さ2（押すのに2人）。最後の1人は、左に箱を乗せると右が上がって段に上がれる', () => {
  const w = E.createWorld(2, 2);
  const [L, R] = [w.plats[0], w.plats[1]];
  const box = w.boxes[0];
  assert.strictEqual(box.need, 2, '重い箱');
  const [a, b] = w.players;
  place(b, R.x + 30, GROUND); // もう向こうへ行った人（遠くに置く）
  b.entered = true;
  place(a, R.x + 1.8, R.y - E.PH);
  run(w, 120);
  run(w, 60, (f) => [{ r: true, jump: f < 30 }, {}]);
  assert(a.y > 8, '箱がないと、ひとりでは段に上がれない y=' + a.y);
  place(a, L.x - 3, GROUND);
  run(w, 120);
  box.x = L.x + L.w - 1; box.y = L.y - 1; box.vy = 0;
  run(w, 120);
  assert(near(R.y, 10 - 1.5, 0.05), '箱1つで右が上がった y=' + R.y);
  place(a, R.x + 1.8, R.y - E.PH);
  run(w, 30);
  assert(near(R.y, 10 - 1.5, 0.05), '最後の1人が乗っても、右は上がったまま y=' + R.y);
  run(w, 60, (f) => [{ r: true, jump: f < 30 }, {}]);
  assert(near(a.y, 7 - E.PH, 0.05), '段に上がれた y=' + a.y);
});
// 2026-11-19: 前は、上がった右のシーソーが左の床から遠く、箱を押した人のうち最後の1人が進めなかった
const SEESAW_STAGES = E.STAGES.map((st, i) => ((st.parts || []).some(([name]) => name === 'seesaw') ? i : -1)).filter((i) => i >= 0);
test('シーソー: 2人で押すと、箱は左のシーソーに乗って右が上がる', () => {
  for (const stage of SEESAW_STAGES) {
    const w = E.createWorld(stage, 2);
    const ss = w.seesaws[0];
    const [L, R] = [w.plats[ss.left], w.plats[ss.right]];
    const box = w.boxes.find((b) => near(b.x, L.x - 2, 0.01)); // シーソーのすぐ左の重い箱
    const [a, b] = w.players;
    place(a, box.x - E.PW - 0.1, GROUND);
    place(b, box.x - E.PW - 0.15, GROUND);
    run(w, 10);
    // 箱が左のシーソーに乗ったら、押すのをやめる
    let f = 0;
    while (f < 300 && !(box.ground === 'p' + ss.left && box.x >= L.x - 0.01)) { run(w, 1, () => [{ r: true }, { r: true }]); f++; }
    assert.strictEqual(box.ground, 'p' + ss.left, 'stage ' + stage + ' 箱が左のシーソーに乗った');
    run(w, 1);
    // 押した2人は、左の床に戻る（板の上に落ちていたら跳んで出る）
    for (const p of [a, b]) { place(p, L.x - E.PW - 2, GROUND); p.entered = true; p.away = true; }
    run(w, 150);
    assert(near(R.y, 10 - 1.5, 0.05), 'stage ' + stage + ' 右が上がった y=' + R.y);
    assert(near(box.y, L.y - 1, 0.05), 'stage ' + stage + ' 箱は左のシーソーの上');
  }
});
test('シーソー: 箱が左に乗っていれば、最後の1人は左の床から右のシーソーへ跳び移り、段に上がれる', () => {
  for (const stage of SEESAW_STAGES) {
    const w = E.createWorld(stage, 2);
    const ss = w.seesaws[0];
    const [L, R] = [w.plats[ss.left], w.plats[ss.right]];
    const box = w.boxes.find((b) => near(b.x, L.x - 2, 0.01)); // シーソーのすぐ左の重い箱
    const [a, b] = w.players;
    place(b, R.x + 40, GROUND); b.entered = true; b.away = true;
    box.x = L.x + L.w - 1; box.y = L.y - 1; box.vy = 0;
    place(a, L.x - E.PW - 1.5, GROUND);
    run(w, 150);
    assert(near(R.y, 10 - 1.5, 0.05), 'stage ' + stage + ' 右が上がった');
    // 走って、床のはしで跳ぶ（跳ぶのが少し早くても遅くても届く）
    for (const delay of [16, 20, 24]) {
      place(a, L.x - E.PW - 1.5, GROUND);
      run(w, 10);
      run(w, 120, (k) => [{ r: true, jump: k >= delay && k < delay + 30 }, {}]);
      assert.strictEqual(a.ground, 'p' + ss.right, 'stage ' + stage + ' delay ' + delay + ' 右のシーソーに乗った x=' + a.x + ' y=' + a.y);
      assert(near(R.y, 10 - 1.5, 0.05), '最後の1人が乗っても、右は上がったまま');
    }
    run(w, 60, (k) => [{ r: true, jump: k < 30 }, {}]);
    assert(near(a.y, 7 - E.PH, 0.05), 'stage ' + stage + ' 段に上がれた y=' + a.y);
  }
});
test('シーソー: 段の下に床はなく、右のシーソーのすぐとなり', () => {
  const w = E.createWorld(2, 2);
  const R = w.plats[1];
  const bx = Math.round(R.x + R.w);
  for (const ty of [7, 8, 9]) assert(E.solidTile(w, bx, ty, 0), '段 ty=' + ty);
  assert(!E.solidTile(w, bx, 6, 0));
});

// しかけブロック（2026-11-18）
function blockStage(n) {
  const w = E.createWorld(STAGE['しかけブロック'], n);
  return { w, k: w.blocks[0], sp: w.items.find((it) => it.kind === 'spring') };
}
test('しかけブロック: 数字の人数が乗ると開いて、ばねが出る（人の上に乗っている人も数える）', () => {
  const { w, k, sp } = blockStage(3);
  assert.strictEqual(k.need, 2);
  assert(sp.hidden, 'はじめはばねは出ていない');
  const [a, b, c] = w.players;
  place(c, k.x - 4, GROUND);
  place(a, k.x + 0.2, k.y - E.PH);
  run(w, 10);
  assert(!k.open && k.riders === 1, '1人では開かない');
  place(b, k.x + 0.2, k.y - E.PH * 2 - 0.02);
  run(w, 10);
  assert.strictEqual(b.ground, 's1');
  assert(k.open, '頭の上の人も数えて開いた');
  run(w, 60);
  assert(!sp.hidden && !sp.holder, 'ばねが出た');
  assert(near(sp.y + E.ITEM, k.y, 0.05), 'ばねはブロックの上 y=' + sp.y);
});
test('持ち運べるばね: 歩いてもひろわない。「ひろう」で持ち、持ったまま跳べる。「置く」で目の前に置く', () => {
  const { w, k, sp } = blockStage(2);
  k.open = true; sp.hidden = false;
  const [a, b] = w.players;
  place(b, k.x - 4, GROUND);
  place(a, k.x + 1.2, k.y - E.PH);
  run(w, 60);
  assert(!sp.holder, '重なってもひろわない');
  run(w, 2, (f) => [f === 0 ? { act: true } : {}, {}]);
  assert.strictEqual(sp.holder, 1, 'ひろった');
  place(a, k.x + 3, GROUND);
  run(w, 10);
  const y0 = a.y;
  let top = a.y;
  for (let f = 0; f < 40; f++) { run(w, 1, () => [{ jump: f < 30 }, {}]); top = Math.min(top, a.y); }
  assert(top < y0 - 1, '持ったまま跳べる');
  run(w, 60);
  a.face = 1;
  run(w, 2, (f) => [f === 0 ? { act: true } : {}, {}]);
  assert(!sp.holder, '置いた');
  run(w, 30);
  assert(sp.x > a.x + 0.3 && near(sp.y + E.ITEM, 10, 0.05), '目の前の床に置いた x=' + sp.x + ' y=' + sp.y);
});
test('しかけブロックの先の穴: ふつうのジャンプでも、2人重なった頭からでもわたれず、手前に置いたばねからならわたれる', () => {
  const { w, k, sp } = blockStage(3);
  // 穴のはじめ
  let px = k.x + 2;
  while (E.solidTile(w, px, 10, 99)) px++;
  let pe = px;
  while (!E.solidTile(w, pe, 10, 99)) pe++;
  assert.strictEqual(pe - px, 5, '穴は5マス');
  const across = (p) => p.x > pe - 0.2 && p.y < 10 && p.ground === 't';
  const [a, b, c] = w.players;
  // ふつうに走って跳ぶ
  place(b, k.x - 4, GROUND); place(c, k.x - 5, GROUND);
  place(a, px - 3, GROUND);
  let ok = false;
  for (let f = 0; f < 90; f++) { run(w, 1, () => [{ r: true, jump: a.x + E.PW > px - 0.1 }, {}, {}]); if (across(a)) ok = true; }
  assert(!ok, 'ふつうのジャンプではわたれない');
  // 2人重なった頭（いちばん上は3人目）から
  place(a, px - 1 - E.PW, GROUND);
  place(b, px - 1 - E.PW, GROUND - E.PH - 0.02);
  place(c, px - 1 - E.PW, GROUND - E.PH * 2 - 0.04);
  run(w, 15);
  ok = false;
  for (let f = 0; f < 90; f++) { run(w, 1, () => [{}, {}, { r: true, jump: f < 30 }]); if (across(c)) ok = true; }
  assert(!ok, '2人重なった頭からでもわたれない');
  // 手前にばねを置く
  k.open = true; sp.hidden = false; sp.holder = 0;
  sp.x = px - E.ITEM - 0.05; sp.y = 10 - E.ITEM; sp.vx = 0; sp.vy = 0; sp.armed = true;
  place(b, k.x - 4, GROUND); place(c, k.x - 5, GROUND);
  place(a, px - 4, GROUND);
  ok = false;
  for (let f = 0; f < 120; f++) { run(w, 1, () => [{ r: true }, {}, {}]); if (across(a)) ok = true; }
  assert(ok, 'ばねからならわたれた x=' + a.x);
});
test('持ち運べるばね: 出てきたばねに乗っても跳ばない（置いたばねだけ跳ぶ）', () => {
  const { w, k, sp } = blockStage(2);
  const [a, b] = w.players;
  place(a, k.x + 0.2, k.y - E.PH);
  place(b, k.x + 1.1, k.y - E.PH);
  run(w, 90);
  assert(k.open && !sp.hidden, '開いた');
  assert(near(a.y, k.y - E.PH, 0.05) && near(b.y, k.y - E.PH, 0.05), 'ブロックの上の人は跳ばない a=' + a.y + ' b=' + b.y);
  // ひろって置くと、跳ぶ
  run(w, 2, (f) => [f === 0 ? { act: true } : {}, {}]);
  assert.strictEqual(sp.holder, 1);
  place(a, k.x + 3, GROUND); place(b, k.x - 3, GROUND);
  run(w, 30);
  a.face = 1;
  run(w, 2, (f) => [f === 0 ? { act: true } : {}, {}]);
  run(w, 30);
  assert(sp.armed && near(sp.y + E.ITEM, 10, 0.05), '床に置いたばね y=' + sp.y);
  place(b, sp.x - 1.5, GROUND);
  let top = 99;
  for (let f = 0; f < 40; f++) { run(w, 1, () => [{}, { r: f < 12 }]); top = Math.min(top, b.y); }
  assert(top < GROUND - 3, '置いたばねでは跳ぶ top=' + top);
});
test('持ち運べるばね: 穴に落ちると、しかけブロックの上に戻る', () => {
  const { w, k, sp } = blockStage(2);
  k.open = true; sp.hidden = false;
  let px = k.x + 2;
  while (E.solidTile(w, px, 10, 99)) px++;
  sp.x = px + 2; sp.y = 9; sp.vy = 0; sp.armed = true;
  w.players.forEach((p, i) => place(p, k.x - 3 - i, GROUND));
  run(w, 90);
  assert(near(sp.x, sp.x0, 0.01) && near(sp.y + E.ITEM, k.y, 0.05), 'ブロックの上に戻った x=' + sp.x + ' y=' + sp.y);
  assert(!sp.armed, '戻ったばねは、乗っても跳ばない');
});
test('しかけブロック: ルームに置く形（ばねが出ているか・開いたか・乗っている人数）', () => {
  const { w, k, sp } = blockStage(2);
  k.riders = 1;
  let v = blockStage(2).w;
  E.applySnapshot(v, JSON.parse(JSON.stringify(E.snapshot(w))), false);
  assert(!v.blocks[0].open && v.blocks[0].riders === 1 && v.items.find((it) => it.kind === 'spring').hidden);
  k.open = true; sp.hidden = false;
  v = blockStage(2).w;
  E.applySnapshot(v, JSON.parse(JSON.stringify(E.snapshot(w))), true);
  assert(v.blocks[0].open && !v.items.find((it) => it.kind === 'spring').hidden);
});


/* ── 細い橋（ステージ14。2026-11-19）── */
test('細い橋: 人数までなら沈まず、こえると沈み、へると戻る（頭の上の人も数える）', () => {
  const w = E.createWorld(STAGE['細い橋'], 2);
  const br = w.plats[0];
  assert.strictEqual(br.cap, 1, '2人のときは1人まで');
  const [a, b] = w.players;
  place(a, br.x + 2.5, br.y - E.PH);
  place(b, 2, GROUND);
  run(w, 60);
  assert(near(br.y, 10), '1人では沈まない y=' + br.y);
  place(b, br.x + 2.5, br.y - E.PH * 2 - 0.05);
  run(w, 20);
  assert.strictEqual(b.ground, 's1', '頭に乗った');
  assert(br.y > 10.15, '2人で沈みはじめる y=' + br.y);
  // 上の人が向こうの床へ跳んで戻ると、浮き上がる
  place(b, br.x - 1.5, GROUND);
  run(w, 90);
  assert(near(br.y, 10), '戻った y=' + br.y);
  assert(a.ground === 'p0', '下の人は橋に乗ったまま');
});
test('細い橋: 沈みきると、乗っている人は区間のはじめに戻り、橋は戻る', () => {
  const w = E.createWorld(STAGE['細い橋'], 3);
  const br = w.plats[0];
  assert.strictEqual(br.cap, 1);
  const [a, b] = w.players;
  place(a, br.x + 3, br.y - E.PH);
  place(b, br.x + 4, br.y - E.PH);
  run(w, 60 * 7);
  assert(a.x < br.x && b.x < br.x, '区間のはじめに戻った ' + a.x + ',' + b.x);
  run(w, 60 * 4);
  assert(near(br.y, 10), '橋が戻った y=' + br.y);
});
test('細い橋: 橋がないと、ふつうのジャンプでも人の頭からでもわたれない（6マス）', () => {
  for (let k = 1; k <= 4; k++) {
    const w = E.createWorld(STAGE['細い橋'], 4);
    const br = w.plats[0];
    br.y = br.ay = 40; br.cap = 99;
    const edge = br.x;
    const ps = w.players.slice(0, k);
    // k 人重なった上から、穴のふちで跳ぶ
    ps.forEach((p, i) => place(p, edge - E.PW - 0.02, GROUND - i * (E.PH + 0.01)));
    w.players.slice(k).forEach((p, i) => place(p, 2 + i, GROUND));
    run(w, 30);
    const top = ps[k - 1];
    let crossed = false;
    for (let f = 0; f < 90; f++) {
      run(w, 1, () => { const r = []; r[k - 1] = { r: true, jump: f < 40 }; return r; });
      if (top.ground === 't' && top.x > edge + 5.9) crossed = true;
    }
    assert(!crossed, k + '人重なった上から、わたれてしまった');
  }
});
test('細い橋で箱をはこぶ: 押す人と箱で2人ぶん、3人ぶんで沈む。箱に乗っている人も数える', () => {
  const w = E.createWorld(STAGE['細い橋'], 4);
  const br = w.plats[1];
  const box = w.boxes[0];
  assert.strictEqual(br.cap, 2);
  place(box, br.x + 2, br.y - 1);
  box.x0 = box.x; box.y0 = box.y;
  const [a, b, c] = w.players;
  place(a, br.x + 0.5, br.y - E.PH);
  w.players.slice(1).forEach((p, i) => place(p, 2 + i, GROUND));
  run(w, 60);
  assert(near(br.y, 10), '箱と1人では沈まない y=' + br.y);
  assert.strictEqual(br.riders, 2);
  place(b, box.x + 0.1, box.y - E.PH - 0.05);
  run(w, 20);
  assert.strictEqual(b.ground, 'b0', '箱に乗った');
  assert(br.y > 10.1, '箱に乗った人も数えて沈む y=' + br.y);
  void c;
});
test('細い橋: 画面の下まで沈んだら、人数がへっても1秒ほど戻らない（遅れて動く人もいっしょに落ちるように）', () => {
  const w = E.createWorld(STAGE['細い橋'], 3);
  const br = w.plats[0];
  const [a, b] = w.players;
  place(a, br.x + 2, br.y - E.PH);
  place(b, br.x + 3.5, br.y - E.PH);
  let f = 0;
  while (br.y < E.H + 0.2 && f++ < 60 * 8) run(w, 1);
  assert(br.y >= E.H + 0.2, '画面の下まで沈んだ');
  // 1人だけ先に落ちて、人数がへったとする（もう1人は、遅れてまだ橋の上）
  place(a, 2, GROUND);
  b.y = br.y - E.PH; b.ground = 'p0';
  const keep = br.y;
  E.stepObjects(w, DT * 30, w.players);
  assert(br.y >= keep - 0.01, '人数がへっても、すぐには戻らない y=' + br.y);
  run(w, 60 * 5);
  assert(near(br.y, 10), 'あとで戻る y=' + br.y);
});

/* ── 2026-12-03 新しいしかけ・おまかせの道 ── */
const segOrigin = (w, name) => w.checkpoints[w.parts.findIndex((p) => p[0] === name)] - 0.6;
test('つるべの床: 板に人が乗っている間だけ上がり、おりると下がる。上の板でも上がる', () => {
  const w = E.createWorld(STAGE['つるべの床'], 2);
  const o = segOrigin(w, 'pulley');
  const pl = w.plats.find((p) => p.sw);
  const [a, b] = w.players;
  place(a, o + 4.5, 10 - E.PH);
  place(b, o - 1, GROUND);
  run(w, 90);
  assert(near(pl.y, 10), '板にだれもいないと上がらない y=' + pl.y);
  place(b, o + 1.1, GROUND);
  run(w, 150);
  assert(near(pl.y, 5), '下の板に乗ると上がる y=' + pl.y);
  assert(near(a.y + E.PH, 5, 0.06), '床に乗った人もいっしょに上がる');
  place(b, o - 1, GROUND);
  run(w, 150);
  assert(near(pl.y, 10), '板からおりると下がる y=' + pl.y);
  place(b, o + 10.1, 5 - E.PH);
  run(w, 150);
  assert(near(pl.y, 5), '上の板でも上がる y=' + pl.y);
});
test('つるべの床: 5マスの台は、2人重なっても上がれない', () => {
  const w = E.createWorld(STAGE['つるべの床'], 2);
  const o = segOrigin(w, 'pulley');
  assert(E.solidTile(w, o + 7, 5, 1) && !E.solidTile(w, o + 7, 4, 1), '台の上は y=5');
  assert(2 * E.PH + E.JUMP_H < 5, '頭2つぶん＋ジャンプでもとどかない');
});
test('切りかえブロック: ふむたびに赤と青が入れかわる（おさえたままでは1回だけ）', () => {
  const w = E.createWorld(STAGE['切りかえブロック'], 2);
  const o = segOrigin(w, 'toggle');
  const [a, b] = w.players;
  place(b, o - 1, GROUND);
  assert(E.solidTile(w, o + 4, 9, 1) && !E.solidTile(w, o + 7, 9, 1), 'はじめは赤が出ている');
  place(a, o + 1.1, GROUND);
  run(w, 60);
  assert.strictEqual(w.tog, 1, 'ふむと入れかわる');
  assert(!E.solidTile(w, o + 4, 9, 1) && E.solidTile(w, o + 7, 9, 1), '青が出て、赤が消える');
  run(w, 60);
  assert.strictEqual(w.tog, 1, 'おさえたままでは、もう入れかわらない');
  place(a, o - 2, GROUND); run(w, 20);
  place(a, o + 1.1, GROUND); run(w, 20);
  assert.strictEqual(w.tog, 0, 'もう一度ふむと、もどる');
  const w2 = E.createWorld(STAGE['切りかえブロック'], 2);
  E.applySnapshot(w2, E.snapshot(w), false);
  assert.strictEqual(w2.tog, 0);
  w.tog = 1; E.applySnapshot(w2, E.snapshot(w), false);
  assert.strictEqual(w2.tog, 1, 'ほかの端末にも伝わる');
});
test('切りかえブロック: かべは天井まであって、頭に乗ってもこえられない', () => {
  const w = E.createWorld(STAGE['切りかえブロック'], 2);
  const o = segOrigin(w, 'toggle');
  for (let y = 0; y <= 9; y++) assert(E.solidTile(w, o + 4, y, 1), 'y=' + y);
});
test('運べるブロック: ひろうと頭の上に持ち、持っている間はジャンプできず、置くと目の前に落ちる', () => {
  const w = E.createWorld(STAGE['運べるブロック'], 2);
  const o = segOrigin(w, 'carry');
  const blk = w.boxes.filter((b) => b.carry && b.x0 > o && b.x0 < o + 7);
  assert.strictEqual(blk.length, 3);
  const [a, b] = w.players;
  place(b, o - 2, GROUND);
  run(w, 10);
  const top = blk[2];
  place(a, top.x + 1.15, 8 - E.PH);
  run(w, 10);
  assert(E.pickable(w, a), 'となりのブロックはひろえる');
  run(w, 3, () => [{ act: true }]);
  assert.strictEqual(top.holder, 1, 'ひろった');
  assert.strictEqual(E.holdingOf(w, 1), 'block');
  const y0 = a.y;
  run(w, 20, (f) => [{ jump: f < 10 }]);
  assert(near(a.y, y0, 0.01), '持っている間はジャンプできない');
  place(a, o + 6.3, 8 - E.PH); a.face = 1;
  run(w, 5);
  run(w, 3, () => [{ act: true }]);
  run(w, 60);
  assert(!top.holder, '置いた');
  assert(near(top.x, o + 7) && near(top.y, 7), '台の上の目の前に置く x=' + (top.x - o) + ' y=' + top.y);
  const s1 = E.snapshot(w);
  const w2 = E.createWorld(STAGE['運べるブロック'], 2);
  top.holder = 1;
  E.applySnapshot(w2, E.snapshot(w), true);
  assert.strictEqual(w2.boxes[w.boxes.indexOf(top)].holder, 1, '持ち主がほかの端末にも伝わる');
  void s1;
});
test('運べるブロック: 参加者の画面（箱の動きを計算しない）でも、近くのブロックは「ひろう」になる', () => {
  const w = E.createWorld(STAGE['運べるブロック'], 2);
  const o = segOrigin(w, 'carry');
  const blk = w.boxes.filter((b) => b.carry && b.x0 > o && b.x0 < o + 7);
  run(w, 10);
  const top = blk[2];
  // 参加者の画面: ホストのワールドを受け取るだけ
  const v = E.createWorld(STAGE['運べるブロック'], 2);
  E.applySnapshot(v, JSON.parse(JSON.stringify(E.snapshot(w))), false);
  const me = v.players[1];
  place(me, top.x + 1.15, 8 - E.PH);
  assert(E.pickable(v, me), '参加者の画面でも、となりのブロックはひろえる');
  // 上にブロックが積まれていたら、参加者の画面でもひろえない
  const k = w.boxes.indexOf(top), j = w.boxes.indexOf(blk[1]);
  w.boxes[j].x = top.x; w.boxes[j].y = top.y - 1; w.boxes[j].vy = 0;
  run(w, 5);
  assert.strictEqual(w.boxes[j].ground, 'b' + k, '積んだ');
  E.applySnapshot(v, JSON.parse(JSON.stringify(E.snapshot(w))), false);
  assert(!E.pickable(v, me), '積まれたブロックは参加者の画面でもひろえない');
  // ホストの読み込み直しでは覚えない（自分で計算しなおす）
  E.applySnapshot(v, E.snapshot(w), true);
  assert(v.boxes.every((b) => !b.rest));
});

test('運べるブロック: 積んだブロックの上にも置けて、階段になる。台はひとりでは上がれない', () => {
  const w = E.createWorld(STAGE['運べるブロック'], 2);
  const o = segOrigin(w, 'carry');
  const blk = w.boxes.filter((b) => b.carry && b.x0 > o && b.x0 < o + 7);
  const [a, b] = w.players;
  place(b, o - 2, GROUND);
  for (const k of [0, 1]) {
    blk[k].holder = 1; blk[k].ground = null;
    place(a, o + 11.2, GROUND); a.face = 1;
    run(w, 5);
    run(w, 3, () => [{ act: true }]);
    run(w, 60);
  }
  assert(near(blk[0].x, o + 12) && near(blk[0].y, 9), '1つ目は足もと');
  assert(near(blk[1].x, o + 12) && near(blk[1].y, 8), '2つ目は1つ目の上');
  assert(!E.solidTile(w, o + 3, 9, 1) && E.solidTile(w, o + 3, 8, 1), '台は宙に浮いていて、下を通れる');
  assert(E.PH + E.JUMP_H > 2 && E.JUMP_H < 2, '台（2マス）は頭からでないと上がれない');
});
test('あかりの道: ランプがあり（6人から2つ）、ふれると持つ。持ったままとびらに入ると、とびらの左に置いていく', () => {
  const w = E.createWorld(STAGE['あかりの道'], 2);
  assert(w.dark);
  const lamps = w.items.filter((it) => it.kind === 'lamp');
  assert.strictEqual(lamps.length, 1);
  assert.strictEqual(E.createWorld(STAGE['あかりの道'], 6).items.filter((it) => it.kind === 'lamp').length, 2);
  const [a, b] = w.players;
  place(a, lamps[0].x - 0.2, GROUND);
  run(w, 5);
  assert.strictEqual(lamps[0].holder, 1, 'ふれると持つ');
  place(b, 3, GROUND);
  place(a, w.door.x + 0.2, w.door.y + 2 - E.PH);
  run(w, 10);
  assert(a.entered, 'とびらに入った');
  assert(!lamps[0].holder && lamps[0].x < w.door.x, 'ランプは、とびらの左に置いていく');
});
test('おまかせの道: 同じ種なら同じ道。種がちがうと道もかわる', () => {
  const R = STAGE['おまかせの道'];
  const a = E.createWorld(R, 3, { seed: 12345, len: 1 });
  const b = E.createWorld(R, 3, { seed: 12345, len: 1 });
  assert.deepStrictEqual(a.parts, b.parts);
  assert.strictEqual(a.W, b.W);
  const kinds = new Set();
  for (let seed = 1; seed <= 30; seed++) kinds.add(JSON.stringify(E.randomParts(seed, 1)));
  assert(kinds.size >= 25, 'ちがう道になる ' + kinds.size);
});
test('おまかせの道の決まり: 長さ・カギは1つまで・ボールと運べるブロックはカギより前・カギがあればとびらはカギつき', () => {
  for (let seed = 1; seed <= 400; seed++) {
    for (let len = 0; len < 3; len++) {
      const parts = E.randomParts(seed, len);
      const mid = parts.filter(([nm]) => nm !== 'start' && nm !== 'door' && nm !== 'flat' && !(nm === 'ballHoop' && parts[parts.indexOf(parts.find((p) => p[0] === 'ballHoop')) - 1][1] === 'ball'));
      assert.strictEqual(mid.length, E.RANDOM_LEN[len], 'seed ' + seed + ' len ' + len + ' ' + JSON.stringify(parts));
      assert.strictEqual(parts[0][0], 'start');
      const keyAt = parts.findIndex(([nm, a]) => nm === 'keyBlock' || ((nm === 'springWall' || nm === 'seesaw') && a === 'key'));
      const keys = parts.filter(([nm, a]) => nm === 'keyBlock' || ((nm === 'springWall' || nm === 'seesaw') && a === 'key')).length;
      assert(keys <= 1, 'カギは1つまで ' + JSON.stringify(parts));
      assert.strictEqual(parts[parts.length - 1][0], 'door');
      assert.strictEqual(parts[parts.length - 1][1], keys === 1, 'カギがあれば、とびらはカギつき');
      const twoHands = parts.map(([nm, a], i) => (nm === 'ballHoop' || nm === 'carry' || (nm === 'seesaw' && a === 'ball') ? i : -1)).filter((i) => i >= 0);
      if (keyAt >= 0) for (const i of twoHands) assert(i < keyAt, 'ボール・運べるブロックはカギより前 ' + JSON.stringify(parts));
      for (let i = 1; i < parts.length; i++) assert(parts[i][0] !== parts[i - 1][0] || parts[i][0] === 'flat', 'となりに同じ区間を並べない ' + JSON.stringify(parts));
      assert(!parts.some(([nm]) => nm === 'start' && parts.indexOf(['start']) > 0));
    }
  }
});

/* ── 風・光のセンサー・玉入れ（ステージ20〜22。2026-12-16）── */
const idle = () => [];
test('風: ひとりだと、歩いても押しもどされて進めない。止まると流され、風の外で止まる', () => {
  const w = E.createWorld(STAGE['風の道'], 2);
  const z = w.winds[0];
  const [a, b] = w.players;
  place(b, 2, GROUND);
  place(a, z.x0 + 3, GROUND);
  run(w, 240, () => [{ r: true }]);
  assert(a.x + E.PW / 2 < z.x0 + 1.01, '風の入口まで押しもどされる ' + a.x);
  assert(a.x + E.PW / 2 > z.x0, '入口の少し中でつり合う（境目で行ったり来たりしない）');
  const x1 = a.x;
  run(w, 30, () => [{ r: true }]);
  assert(near(a.x, x1, 0.02), 'つり合ったまま動かない');
  place(a, z.x0 + 5, GROUND);
  run(w, 240, idle);
  assert(a.x + E.PW / 2 <= z.x0 + 0.05, '止まっていると、風の外まで流される ' + a.x);
  // 跳んでも進めない
  place(a, z.x0 + 3, GROUND);
  run(w, 240, (f) => [{ r: true, jump: f % 40 < 20 }]);
  assert(a.x + E.PW / 2 < z.x0 + 1.5, '跳んでも進めない ' + a.x);
});
test('風: 友だちの頭に乗って重なると、上の人も下の人もとばされず、風をぬけられる', () => {
  const w = E.createWorld(STAGE['風の道'], 2);
  const z = w.winds[0];
  const [a, b] = w.players;
  place(a, z.x0 - 1.5, GROUND);
  place(b, z.x0 - 1.5, GROUND - E.PH);
  run(w, 10, idle);
  assert.strictEqual(b.ground, 's1');
  run(w, 400, () => [a.x < z.x1 + 1 ? { r: true } : {}]);
  assert(a.x > z.x1 + 0.5, '下の人が風をぬける ' + a.x);
  assert.strictEqual(b.ground, 's1', '上の人は乗ったまま');
  assert(b.x > z.x1, '上の人もいっしょに風をぬける');
  // 風の中で降りると、流される
  const w2 = E.createWorld(STAGE['風の道'], 2);
  const [c, d] = w2.players;
  place(c, z.x0 + 4, GROUND);
  place(d, z.x0 + 4, GROUND - E.PH);
  run(w2, 10, idle);
  const cx0 = c.x;
  run(w2, 60, idle);
  assert(near(c.x, cx0, 0.01), '重なっていれば、止まっていても流されない');
  run(w2, 40, () => [null, { r: true }]);
  run(w2, 200, idle);
  assert(c.x + E.PW / 2 <= z.x0 + 0.05 && d.x + E.PW / 2 <= z.x0 + 0.05, '降りると2人とも流される');
});
test('風よけの箱: 箱の左のかげにいる人はとばされない。重い箱は2人で、かげに入って押す。風の先のかべは箱に乗って上がる', () => {
  const w = E.createWorld(STAGE['風の道'], 3);
  const o = segOrigin(w, 'windBox');
  const box = w.boxes.find((b) => near(b.x0, o + 2));
  const z = w.winds.find((q) => near(q.x0, o + 4.5));
  const [a, b, c] = w.players;
  assert.strictEqual(box.need, 2);
  place(c, o + 0.5, GROUND);
  // ひとりでは押せない
  place(a, box.x - E.PW - 0.02, GROUND);
  place(b, o + 0.5, GROUND);
  run(w, 120, () => [{ r: true }]);
  assert(near(box.x, o + 2, 0.01), 'ひとりでは動かない');
  // 2人で押すと、風の中も進める（かげにいるので、とばされない）
  place(b, box.x - E.PW - 0.02, GROUND);
  run(w, 600, () => [{ r: true }, { r: true }]);
  assert(near(box.x, o + 12, 0.02), '箱がかべの前まで進む ' + box.x);
  assert(a.x > z.x1 - 1 && b.x > z.x1 - 1, '押した2人も風をぬける');
  // かげの外の人は、流される
  place(c, z.x0 + 3, GROUND);
  run(w, 200, () => [null, null, { r: true }]);
  assert(c.x + E.PW / 2 < z.x0 + 1.01, 'かげの外の人は進めない ' + c.x);
  // 箱のかげ（箱の左、3マスまで）に置くと、流されない
  box.x = z.x0 + 6; box.y = 9;
  place(c, box.x - E.PW - 1.5, GROUND);
  run(w, 60, idle);
  assert(near(c.x, box.x - E.PW - 1.5, 0.05), 'かげの中は流されない');
  place(c, box.x - E.PW - E.WIND_SHADOW - 0.5, GROUND);
  run(w, 30, idle);
  assert(c.x < box.x - E.PW - E.WIND_SHADOW - 1, 'かげより遠いと流される');
});
test('光のセンサー: ふれると区間のはじめに戻る。跳んでもこえられない', () => {
  const w = E.createWorld(STAGE['光のセンサー'], 2);
  const o = segOrigin(w, 'sensor');
  const bm = w.beams[0];
  const [a, b] = w.players;
  place(b, o - 2, GROUND);
  place(a, bm.x - 2, GROUND);
  run(w, 60, () => [{ r: true }]);
  assert(a.x < bm.x - 2.5 && a.blink > 0, '区間のはじめに戻る ' + a.x);
  assert(near(a.x, o + 0.6, 1.5), '戻る先は、この区間のはじめ');
  place(a, bm.x - 2, GROUND);
  run(w, 60, (f) => [{ r: true, jump: f < 20 }]);
  assert(a.x < bm.x - 2.5, '跳んでもこえられない');
  // 友だちの頭の上からでもこえられない（光は天井まで）
  assert.strictEqual(E.beamEnd(w, bm, w.players), 10);
});
test('光のセンサー: ブロックを頭の上に持って光の下に立つと、光が止まり、ほかの人が下を通れる。持っている人も通れる', () => {
  const w = E.createWorld(STAGE['光のセンサー'], 2);
  const o = segOrigin(w, 'sensor');
  const bm = w.beams[0];
  const blk = w.boxes.find((x) => x.carry && near(x.x0, o + 1.5));
  const [a, b] = w.players;
  place(b, o + 0.2, GROUND);
  place(a, blk.x - E.PW - 0.2, GROUND);
  run(w, 20, idle);
  run(w, 3, () => [{ act: true }]);
  assert.strictEqual(blk.holder, 1, 'ひろう');
  // 光の下まで歩いて止まる
  run(w, 300, () => [a.x < bm.x - E.PW / 2 - 0.05 ? { r: true } : {}]);
  assert(!a.blink, '持っている人は、光にふれても戻らない');
  assert(E.beamEnd(w, bm, w.players) < 9, '光がブロックで止まる ' + E.beamEnd(w, bm, w.players));
  // ほかの人が下を通る
  run(w, 200, () => [null, b.x < bm.x + 1 ? { r: true } : {}]);
  assert(b.x > bm.x + 0.5 && !b.blink, '下を通れる ' + b.x);
  // 下で跳ぶと、光にふれる
  place(b, bm.x - E.PW / 2, GROUND);
  run(w, 30, (f) => [null, { jump: f < 15 }]);
  assert(b.x < bm.x - 2, 'ブロックの下で跳ぶと、光にふれて戻る');
  // 持っている人は、そのまま歩いて通れる
  run(w, 120, () => [{ r: true }]);
  assert(a.x > bm.x + 1 && !a.blink, '持っている人も通れる');
  // 床に置いたブロックは、光を止めても下を通れない（上に乗ると光にふれる）
  assert.strictEqual(E.holdingOf(w, 1), 'block');
});
test('玉入れ: ボールは人数の半分（1〜5こ）。とびらはなく、ひろうと60秒はじまり、時間になったら終わり', () => {
  for (const [n, balls] of [[2, 1], [3, 1], [4, 2], [7, 3], [10, 5]]) {
    const w = E.createWorld(STAGE['玉入れ'], n);
    assert.strictEqual(w.items.filter((it) => it.kind === 'ball').length, balls, n + '人');
    assert.strictEqual(w.door, null);
  }
  const w = E.createWorld(STAGE['玉入れ'], 2);
  run(w, 120, idle);
  assert.deepStrictEqual([w.tama.state, w.tama.left, w.tama.count], [0, E.TAMA_SEC, 0], 'ひろうまでは、はじまらない');
  const ball = w.items.find((it) => it.kind === 'ball');
  place(w.players[0], ball.x, GROUND);
  run(w, 5, idle);
  assert.strictEqual(ball.holder, 1);
  assert.strictEqual(w.tama.state, 1, 'ひろうと、はじまる');
  run(w, 60 * 59, idle);
  assert(!w.clear && w.tama.state === 1, '59秒では終わらない');
  run(w, 60 * 2, idle);
  assert(w.clear && w.tama.state === 2 && w.tama.left === 0, '時間になったら終わり');
});
test('玉入れ: かごは地面から投げてもとどかず、友だちの頭の上から投げると入る。入ったボールは数えて、はじめの場所にもどる', () => {
  const w = E.createWorld(STAGE['玉入れ'], 2);
  const hoop = w.hoops.find((h) => h.count);
  const ball = w.items.find((it) => it.kind === 'ball');
  const [a, b] = w.players;
  const xB = hoop.x - 2.8;
  // 地面から
  for (let dx = 0.5; dx <= 4; dx += 0.25) {
    place(a, hoop.x - dx, GROUND); place(b, 2, GROUND);
    a.face = 1;
    ball.holder = 1; ball.cool = {};
    run(w, 2, idle);
    run(w, 3, () => [{ act: true }]);
    run(w, 120, idle);
    assert.strictEqual(w.tama.count, 0, '地面からは入らない dx=' + dx);
  }
  // 頭の上から
  place(a, 1, GROUND); place(b, xB, GROUND);
  run(w, 60, idle);
  ball.holder = 0; ball.cool = {}; place(ball, 6, 9.4);
  place(a, xB, GROUND - E.PH);
  run(w, 10, idle);
  assert.strictEqual(a.ground, 's2');
  a.face = 1;
  ball.holder = 1;
  run(w, 2, idle);
  run(w, 3, () => [{ act: true }]);
  run(w, 120, idle);
  assert.strictEqual(w.tama.count, 1, '頭の上からは入る');
  assert(!ball.hooped && near(ball.x, ball.x0, 0.3), 'ボールは、はじめの場所にもどる ' + ball.x);
  // 時間が終わったあとは、数えない
  w.tama.state = 2;
  place(a, xB, GROUND - E.PH);
  run(w, 10, idle);
  a.face = 1; ball.holder = 1; ball.cool = {};
  run(w, 2, idle);
  run(w, 3, () => [{ act: true }]);
  run(w, 120, idle);
  assert.strictEqual(w.tama.count, 1, '終わったあとは数えない');
});
test('玉入れ: ルームに置く形（ようす・のこりの秒・入った数）', () => {
  const w = E.createWorld(STAGE['玉入れ'], 4);
  Object.assign(w.tama, { state: 1, left: 41.3, count: 7 });
  const snap = JSON.parse(JSON.stringify(E.snapshot(w)));
  assert.deepStrictEqual(snap.m, [1, 42, 7]);
  const g = E.createWorld(STAGE['玉入れ'], 4);
  E.applySnapshot(g, snap, false);
  assert.deepStrictEqual([g.tama.state, g.tama.left, g.tama.count], [1, 42, 7]);
  E.applySnapshot(g, { ...snap, m: 'x' }, false);
  assert.deepStrictEqual([g.tama.state, g.tama.left, g.tama.count], [1, 42, 7], 'こわれた値は読み飛ばす');
  E.applySnapshot(g, { ...snap, m: [9, -5, -2] }, false);
  assert.deepStrictEqual([g.tama.state, g.tama.left, g.tama.count], [0, 0, 0], '範囲の外は丸める');
  // ほかのステージには付けない
  assert.strictEqual(E.snapshot(E.createWorld(0, 2)).m, undefined);
});
test('おまかせの道: 風・風よけの箱・光のセンサーも出る。玉入れは出ない', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 300; seed++) for (const [nm] of E.randomParts(seed, 2)) seen.add(nm);
  for (const nm of ['wind', 'windBox', 'sensor']) assert(seen.has(nm), nm);
  assert(!seen.has('tamaire'));
});
test('通信が戻った人: ほかの人がみんな先の区間なら、いちばん後ろの人の区間のはじめへ（2026-12-18）', () => {
  const w = E.createWorld(0, 3);
  const cp = w.checkpoints;
  assert(cp.length >= 4);
  const me = w.players[2];
  me.x = cp[0] + 1; me.ground = 't';
  // ほかの人が同じ区間・うしろにいる: 動かさない
  assert.strictEqual(E.catchUp(w, me, [cp[0] + 3, cp[2] + 1]), false);
  assert.strictEqual(me.x, cp[0] + 1);
  // ほかの人がいない・とびらの中の人だけ（呼ぶ側で外す）: 動かさない
  assert.strictEqual(E.catchUp(w, me, []), false);
  // みんな先の区間: いちばん後ろの人の区間のはじめへ。地面の上に出る
  assert.strictEqual(E.catchUp(w, me, [cp[3] + 2, cp[2] + 1.5]), true);
  assert.strictEqual(me.x, cp[2]);
  assert(me.y + E.PH <= E.surfaceY(w, me.x) && me.ground === null && me.vx === 0 && me.vy === 0);
  // とびらに入っている人は動かさない
  const d = w.players[1];
  d.entered = true; d.x = cp[0];
  assert.strictEqual(E.catchUp(w, d, [cp[3] + 1]), false);
});
test('カギ・ボール・ばね・ランプを持った人がいなくなると、その場に落ちて、ほかの人がひろえる（2026-12-24）', () => {
  for (const [stage, kind] of [['のりあいの練習', 'key'], ['玉入れ', 'ball'], ['しかけブロック', 'spring'], ['あかりの道', 'lamp']]) {
    const w = E.createWorld(STAGE[stage], 3);
    const it = w.items.find((x) => x.kind === kind);
    run(w, 30);
    it.hidden = false; it.holder = 3;
    run(w, 5);
    const x = it.x;
    // app.js の updateRemotes と同じ形（いない人は entered = true）
    Object.assign(w.players[2], { absent: true, entered: true });
    for (let k = 0; k < 90; k++) E.stepObjects(w, DT, w.players.map((p) => (p.seat === 3 ? p : { ...p, x: x - 2.5 })));
    assert.strictEqual(it.holder, 0, kind);
    assert(near(it.x, x, 0.1) && near(it.y + E.ITEM, 10, 0.1), `${kind} はその場の地面に ${it.x},${it.y}`);
    const me = w.players[0];
    place(me, it.x, GROUND);
    if (kind === 'spring') E.pickItem(w, 1, me.x, me.y); else E.stepObjects(w, DT, w.players);
    assert.strictEqual(it.holder, 1, kind + ' をひろえる');
  }
});
test('カギを持った人がいなくなったとき、残った人がみんな先の区間なら、その区間のはじめに置く（2026-12-24）', () => {
  const w = E.createWorld(STAGE['のりあいの練習'], 3);
  const key = w.items.find((x) => x.kind === 'key');
  run(w, 30);
  key.holder = 3;
  run(w, 2);
  const cp = w.checkpoints;
  place(w.players[0], cp[3] + 2, GROUND); place(w.players[1], cp[2] + 2, GROUND);
  Object.assign(w.players[2], { absent: true, entered: true });
  E.stepObjects(w, DT, w.players);
  assert.strictEqual(key.holder, 0);
  assert.strictEqual(key.x, cp[2]);
});
test('ランプ: 位置がまだ届いていない人（ホストの読み込み直しのすぐあと）が持っていても、とびらの前へ飛ばない（2026-12-24）', () => {
  const w = E.createWorld(STAGE['あかりの道'], 3);
  const it = w.items.find((x) => x.kind === 'lamp');
  run(w, 30);
  it.holder = 3;
  Object.assign(w.players[2], { away: true, entered: true });
  E.stepObjects(w, DT, w.players);
  assert.strictEqual(it.holder, 3);
  assert(it.x < w.door.x - 10);
});
test('一度クリアしたら、切れていた人が戻っても、とびらの人が下を押しても、クリアのまま（2026-12-24）', () => {
  const w = E.createWorld(STAGE['高い台'], 3);
  run(w, 30);
  Object.assign(w.players[2], { absent: true, entered: true });
  w.players[0].entered = true;
  E.stepObjects(w, DT, w.players);
  assert(!w.clear, 'いる人がまだ1人、外にいる');
  // クリアの前は、下でとびらから出られる
  run(w, 2, (f) => [{ act: f === 0 }]);
  assert(!w.players[0].entered);
  w.players[0].entered = true; w.players[1].entered = true;
  E.stepObjects(w, DT, w.players);
  assert(w.clear);
  Object.assign(w.players[2], { absent: false, entered: false });
  E.stepObjects(w, DT, w.players);
  assert(w.clear, '戻っても');
  run(w, 2, (f) => [{ act: f === 0 }]);
  assert(w.players[0].entered && w.clear, '下を押しても');
});
test('運べるブロックを持ったままカギにふれても、ひろわない。ジャンプもできないまま（2026-12-24）', () => {
  const w = E.createWorld(STAGE['おまかせの道'], 2, { seed: 367, len: 1 });
  const b = w.boxes.find((x) => x.carry);
  const key = w.items.find((x) => x.kind === 'key');
  run(w, 30);
  b.holder = 1;
  place(w.players[0], key.x, GROUND);
  for (let k = 0; k < 20; k++) E.stepObjects(w, DT, w.players);
  assert.strictEqual(key.holder, 0);
  assert.strictEqual(E.holdingOf(w, 1), 'block');
  // 置いたら、ひろえる
  b.holder = 0; b.x = key.x - 3; b.y = 9;
  E.stepObjects(w, DT, w.players); E.stepObjects(w, DT, w.players);
  assert.strictEqual(key.holder, 1);
});
console.log(`\n${passed} ok`);
