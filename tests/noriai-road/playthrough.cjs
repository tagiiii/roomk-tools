// のりあいロードの通しプレイのテスト（2026-11-19）。
// どのステージも、2〜10人のどの人数でも、人の操作（左右・ジャンプ・下）だけでゴールまで進めるかを確かめる。
// 人・箱・ものを置いて確かめるルールのテスト（engine.test.cjs）では、前の場面から動かしたときに進めない形
// （シーソーの段で、箱を押した最後の1人が右のシーソーへ移れなかった。PR #369）を見落としたため。
// 区間ごとに「越え方」を1通り書いてあり、行き詰まったら、どの区間のどの場面かを出す。
// 新しい区間（SEG）を足したら、ここにも越え方を足す。
//   node tests/noriai-road/playthrough.cjs            全部（決まった道 × 2〜10人と、おまかせの道）
//   node tests/noriai-road/playthrough.cjs 5 2        ステージ5を2人で（区間ごとの時間も出す）
//   NR_SEEDS=100 node tests/noriai-road/playthrough.cjs 19   おまかせの道を、種100通りで
'use strict';
const { E, makeBot, Stuck, PW, PH } = require('./playthrough-bot.cjs');
const near = (a, b, e = 0.05) => Math.abs(a - b) <= e;

const freeSeat = (w, avoid = []) => (w.players.find((p) => !E.holdingOf(w, p.seat) && !avoid.includes(p.seat)) || {}).seat;
function holderOf(w, kind) { const it = w.items.find((x) => x.kind === kind && x.holder && !x.gone); return it ? it.holder : 0; }

// opts.seed・opts.len: おまかせの道の種と長さ
function play(stageIndex, n, opts = {}) {
  const w = E.createWorld(stageIndex, n, { seed: opts.seed, len: opts.len });
  const bot = makeBot(w);
  const P = bot.P;
  const all = w.players.map((p) => p.seat);
  const parts = w.parts;
  const org = w.checkpoints.map((c) => c - 0.6);
  const log = [];
  const T = 60 * 40; // 1つの待ちの上限（40秒）

  const live = () => w.players.filter((p) => !p.entered);
  const allPast = (x, seats = all) => seats.every((s) => P(s).entered || (P(s).x >= x && P(s).ground));
  function goAll(x, seats = all, label = 'goAll') {
    bot.setAll({ go: x, tol: 0.25, ropeJump: w.rope }, seats);
    bot.until(() => allPast(x - 0.3, seats), T, label);
  }
  // climber が base の頭に乗る
  function stackOn(climber, base, label) {
    const c = P(climber), b = P(base);
    bot.until(() => b.ground && Math.abs(b.vx) < 0.01, T, label + ' base');
    for (let tries = 0; tries < 6; tries++) {
      bot.set(climber, { go: b.x, tol: 0.12, hop: false });
      bot.until(() => Math.abs(c.x - b.x) < 0.15 && c.ground, T, label + ' align');
      bot.set(climber, { jumpNow: true, jumpHold: 30, hop: false });
      bot.run(3);
      bot.until(() => c.ground && c.vy === 0 && bot.hold[climber - 1] === 0, 120, label + ' jump');
      if (c.ground === 's' + base) { bot.set(climber, {}); return; }
    }
    throw new Stuck(label + ' (頭に乗れない)');
  }

  // その人が（人の頭をたどって）乗っているもの
  const rootIs = (s, ref) => E.rootOf(P(s).ground, w.players, 0) === ref;
  // 人の頭に乗っている人は、横へ歩いて降りる（下の人は止まる）
  function settle(label) {
    for (let k = 0; k < 4; k++) {
      const up = live().filter((p) => p.ground && p.ground[0] === 's');
      if (!up.length) return;
      bot.idle();
      // 降りる先に床がある向きへ（穴へ落ちないように）
      const floorAt = (x) => { const tx = Math.floor(x); for (let ty = 9; ty < E.H; ty++) if (E.solidTile(w, tx, ty, 0)) return true; return false; };
      up.forEach((p) => {
        const okL = floorAt(p.x - 1.2) && floorAt(p.x - 0.4), okR = floorAt(p.x + PW + 1.2) && floorAt(p.x + PW + 0.4);
        const d = okL && okR ? (k % 2 ? 1 : -1) : okR ? 1 : -1;
        // 3回目からは、行く先が段なら跳ぶ（頭の上で、かべと段にはさまれて歩いて降りられないとき）
        const wallTo = (dd) => E.solidTile(w, Math.floor(dd > 0 ? p.x + PW + 0.1 : p.x - 0.1), Math.floor(p.y + PH - 0.1), p.seat);
        const jump = k >= 2 && wallTo(d);
        bot.set(p.seat, jump ? { dir: d, hop: false, jumpNow: true, jumpHold: 30 } : { dir: d, hop: false });
      });
      // 頭から離れたら止まる
      for (let f = 0; f < 30; f++) {
        up.forEach((p) => { if (!(p.ground && p.ground[0] === 's')) bot.set(p.seat, {}); });
        if (up.every((p) => !(p.ground && p.ground[0] === 's'))) break;
        bot.step();
      }
      bot.idle();
      bot.run(40);
    }
    if (live().some((p) => p.ground && p.ground[0] === 's')) throw new Stuck(label + ' (頭から降りられない)');
  }
  function seg(name, arg, i) {
    const o = org[i];
    const next = org[i + 1] != null ? org[i + 1] : o + 6;
    const end = next - 0.3;
    const rope = w.rope;
    switch (name) {
      case 'start': return;
      case 'flat': case 'bump': case 'pit': case 'stairs': case 'floats': case 'springPit': {
        if (rope && (name === 'floats' || name === 'pit')) {
          // ひも: 足場ごとに、1人ずつ跳ぶ
          if (name === 'pit') { bot.setAll({ go: o + 1.8, tol: 0.1, hop: false, ropeJump: true }); bot.until(() => all.every((sN) => near(P(sN).x, o + 1.8, 0.2) && P(sN).ground), T, 'pit(rope) gather'); }
          else { bot.setAll({ go: o + 0.2, tol: 0.1, hop: false, ropeJump: true }); bot.until(() => all.every((sN) => near(P(sN).x, o + 0.2, 0.2) && P(sN).ground), T, 'floats(rope) gather'); }
          // [位置, 跳ぶか]（足場の上を歩くときは跳ばない）
          const stops = name === 'floats' ? [[3.1, 1], [4.2, 0], [7.1, 1], [8.2, 0], [11.1, 1], [12.2, 0], [14.1, 1]].map(([d, h]) => [o + d, h]) : [[o + arg + 2.0, 1]];
          for (const [x, hop] of stops) {
            for (const sN of all) {
              bot.set(sN, { go: x, tol: 0.15, ropeJump: true, hop: !!hop });
              bot.until(() => near(P(sN).x, x, 0.3) && P(sN).ground, 60 * 6, name + '(rope) ' + sN + ' to ' + (x - o).toFixed(1));
              bot.set(sN, {});
              bot.run(10);
            }
            settle(name + '(rope) settle');
          }
          goAll(end, all, name + '(rope) after');
          return;
        }
        goAll(end, all, name); return;
      }
      case 'ledge': {
        const g = w.gates.find((x) => near(x.x, o + 3)), sw = w.switches.find((x) => near(x.x, o + 7));
        if (!rope) {
          const H = 1, C = 2;
          bot.setAll({ go: o + 1.2, tol: 0.3 });
          bot.set(H, { go: o + 2.1, tol: 0.08, hop: false });
          bot.until(() => near(P(H).x, o + 2.1, 0.1), T, 'ledge H');
          stackOn(C, H, 'ledge C');
          bot.set(C, { go: sw.x + 0.2, tol: 0.1 });
          bot.until(() => sw.on, T, 'ledge switch');
          goAll(o + 14, all.filter((s) => s !== C), 'ledge under');
          goAll(end, all, 'ledge after');
          return;
        }
        // ひも: 最後の人を台にして順に頭から上がり、最後の人はひもで引き上げてもらう
        const B = n;
        bot.setAll({ go: o + 1.6, tol: 0.3 });
        bot.set(B, { go: o + 2.15, tol: 0.06, hop: false });
        bot.until(() => near(P(B).x, o + 2.15, 0.1), T, 'ledge(rope) base');
        for (let s = 1; s < n; s++) {
          stackOn(s, B, 'ledge(rope) climb ' + s);
          bot.set(s, { go: o + 3.6, tol: 0.1 });
          bot.until(() => P(s).ground === 't' && P(s).y < 8 - PH + 0.05, T, 'ledge(rope) up ' + s);
        }
        bot.setAll({ go: o + 5.2, tol: 0.2 }, all.filter((s) => s !== B));
        bot.set(B - 1, { go: o + 7.5, tol: 0.2 });
        bot.set(B, { dir: 1, hop: false, ropeJump: true });
        bot.until(() => P(B).ground === 't' && P(B).y < 8 - PH + 0.05, 60 * 10, 'ledge(rope) last pulled up');
        goAll(end, all, 'ledge(rope) after');
        return;
      }
      case 'colorGate': {
        const g = w.gates.find((x) => near(x.x, o + 3));
        const s = g.seatN;
        bot.setAll({ go: o + 2, tol: 0.3 });
        bot.set(s, { go: o + 5.3, tol: 0.1 });
        bot.until(() => g.open, T, 'colorGate open');
        goAll(o + 6.6, all.filter((x) => x !== s), 'colorGate pass');
        goAll(end, all, 'colorGate after');
        return;
      }
      case 'keyBlock': {
        const s = ((arg - 1) % n) + 1;
        bot.setAll({ go: o + 1.2, tol: 0.3 });
        bot.set(s, { go: o + 2.9, tol: 0.1, hop: false });
        bot.until(() => holderOf(w, 'key') === s, T, 'keyBlock key');
        goAll(end, all, 'keyBlock after');
        return;
      }
      case 'boxSwitch': {
        const box = w.boxes.find((b) => near(b.x0, o + 2));
        const k = box.need;
        const pushers = all.slice(0, k);
        bot.setAll({ go: o + 0.6, tol: 0.4 });
        bot.setAll({ go: box.x - PW - 0.02, tol: 0.05, hop: false }, pushers);
        bot.until(() => pushers.every((s) => P(s).x + PW <= box.x + 0.15 && box.x - (P(s).x + PW) < 0.25), T, 'boxSwitch line up');
        bot.setAll({ dir: 1, hop: false }, pushers);
        bot.until(() => box.x >= o + 8 - 0.02, T, 'boxSwitch push');
        bot.idle();
        bot.run(20);
        goAll(end, all, 'boxSwitch after');
        return;
      }
      case 'lift': case 'bridge': {
        const pi = w.plats.findIndex((p) => p.seesaw < 0 && near(p.ax, name === 'lift' ? o + 2 : o + 0.5));
        const pl = w.plats[pi];
        const crossedX = name === 'lift' ? o + 5 : o + 12;
        for (let round = 0; round < 4; round++) {
          const left = all.filter((s) => P(s).x + PW / 2 < crossedX);
          if (!left.length) break;
          const grp = left.slice(0, Math.min(E.ALL_CAP, left.length));
          const rest = left.filter((s) => !grp.includes(s));
          const standX = name === 'lift' ? o + 3.1 : o + 2.35;
          bot.setAll({ go: name === 'lift' ? o + 0.4 : o - 0.6, tol: 0.2 }, rest);
          bot.until(() => near(pl.x, pl.ax, 0.02) && near(pl.y, pl.ay, 0.02), T, name + ' plat home');
          bot.setAll({ go: standX, tol: 0.15, hop: false }, grp);
          bot.untilTick(() => near(pl.x, pl.bx, 0.02) && near(pl.y, pl.by, 0.02), T, name + ' ride ' + round + ' (need ' + pl.need + ', riders ' + pl.riders + ')',
            () => grp.forEach((s) => { if (P(s).ground === 'p' + pi) bot.set(s, {}); else if (!(pl.dx || pl.dy)) bot.set(s, { go: standX, tol: 0.15, hop: false }); }));
          goAll(end, grp, name + ' get off ' + round);
        }
        goAll(end, all, name + ' after');
        return;
      }
      case 'seesaw': {
        const ss = w.seesaws.find((s) => near(w.plats[s.left].x, o + 3));
        const L = w.plats[ss.left], R = w.plats[ss.right];
        const box = w.boxes.find((b) => near(b.x0, o + 1));
        const launch = L.x - PW - 1.5;
        bot.setAll({ go: o - 0.5, tol: 0.3 });
        bot.setAll({ go: box.x - PW - 0.02, tol: 0.05, hop: false }, [1, 2]);
        bot.until(() => [1, 2].every((s) => box.x - (P(s).x + PW) < 0.25 && P(s).x < box.x), T, 'seesaw line up');
        bot.setAll({ dir: 1, hop: false }, [1, 2]);
        bot.until(() => box.ground === 'p' + ss.left && box.x >= L.x - 0.01, T, 'seesaw push box');
        bot.idle();
        bot.until(() => near(R.y, 8.5, 0.02), T, 'seesaw right up');
        for (const s of all) {
          let ok = false;
          for (let tries = 0; tries < 5 && !ok; tries++) {
            bot.set(s, { go: launch, tol: 0.04, hop: false });
            bot.until(() => near(P(s).x, launch, 0.06) && P(s).ground === 't' && near(R.y, 8.5, 0.02), T, 'seesaw launch ' + s);
            bot.set(s, { dir: 1, hop: false });
            bot.run(20);
            bot.set(s, { dir: 1, hop: false, jumpNow: true, jumpHold: 30 });
            bot.run(3);
            bot.until(() => P(s).ground && bot.hold[s - 1] === 0, 200, 'seesaw jump ' + s);
            if (P(s).ground === 'p' + ss.right) {
              bot.set(s, { go: o + 9, tol: 0.1 });
              bot.until(() => P(s).ground === 't' && P(s).y < 7 - PH + 0.05, 300, 'seesaw to ledge ' + s);
              bot.set(s, { go: o + 11, tol: 0.2 });
              bot.until(() => P(s).ground === 't' && near(P(s).x, o + 11, 0.3), T, 'seesaw wait on ledge ' + s);
              ok = true;
            } else {
              bot.set(s, { go: launch, tol: 0.04, hop: true });
              bot.run(120);
            }
          }
          if (!ok) throw new Stuck('seesaw: ' + s + '番が右のシーソーに乗れない');
        }
        goAll(end, all, 'seesaw after');
        return;
      }
      case 'ballHoop': {
        const hoop = w.hoops.find((h) => near(h.x, o + 5));
        const g = w.gates.find((x) => near(x.x, o + 10));
        if (arg) { const F = freeSeat(w); bot.setAll({ go: o + 0.4, tol: 0.3 }); bot.set(F, { go: o + 1.2, tol: 0.1 }); bot.until(() => holderOf(w, 'ball'), T, 'ballHoop pick'); }
        const B = holderOf(w, 'ball');
        if (!B) throw new Stuck('ballHoop: ボールをだれも持っていない');
        // ボールを頭の上で受けとる人は、手があいていること（2人で、1人がカギ・1人がボールだと進めない。
        // ステージ5は 2026-11-19 にかごをシーソーの前へ移して、この形をなくした）
        const Tn = freeSeat(w, [B]);
        if (!Tn) throw new Stuck('ballHoop: ボールを受けとる人の手があいていない（カギを持っている）');
        const xB = opts.hoopX != null ? o + opts.hoopX : o + 2.2;
        bot.setAll({ go: o + 0.4, tol: 0.3 });
        bot.set(B, { go: xB, tol: 0.04, hop: false });
        bot.until(() => near(P(B).x, xB, 0.06), T, 'ballHoop B');
        stackOn(Tn, B, 'ballHoop T');
        // 下の人が右を向く（少しだけ押して戻す）
        bot.set(B, { dir: 1, hop: false }); bot.run(1); bot.set(B, { go: xB, tol: 0.04, hop: false }); bot.run(10);
        bot.set(B, { act: true }); bot.run(3);
        bot.until(() => holderOf(w, 'ball') === Tn, 30, 'ballHoop pass up');
        bot.set(Tn, { dir: 1, hop: false }); bot.run(1); bot.set(Tn, {}); bot.run(3);
        bot.set(Tn, { act: true });
        bot.until(() => hoop.done, 120, 'ballHoop score');
        bot.until(() => g.open, 60, 'ballHoop gate');
        goAll(end, all, 'ballHoop after');
        return;
      }
      case 'tower': {
        const row = n >= 3 ? 7 : 8;
        const sw = w.switches.find((x) => near(x.x, o + 4));
        const g = w.gates.find((x) => near(x.x, o + 3));
        const top = row - PH;
        bot.setAll({ go: o + 1.1, tol: 0.15 });
        const A = 1;
        bot.set(A, { go: o + 2.1, tol: 0.06, hop: false });
        bot.until(() => near(P(A).x, o + 2.1, 0.08), T, 'tower base');
        let C;
        if (n >= 3) {
          const Bm = 3; C = 2;
          stackOn(C, A, 'tower C on A');
          try { stackOn(Bm, A, 'tower B on A'); } catch (e) { if (!(e instanceof Stuck) || P(Bm).ground !== 's' + C) throw e; }
          // C は B の頭へ乗りなおす
          if (P(Bm).ground === 's' + C) { C = Bm; } else {
            bot.set(C, { jumpNow: true, jumpHold: 30, hop: false });
            bot.run(3);
            bot.until(() => P(C).ground && bot.hold[C - 1] === 0, 120, 'tower C hop');
            if (P(C).ground !== 's' + Bm) throw new Stuck('tower: C が B の頭に乗れない ground=' + P(C).ground);
          }
        } else {
          C = 2;
          stackOn(C, A, 'tower C on A');
        }
        bot.set(C, { go: sw.x + 0.25, tol: 0.08 });
        bot.until(() => sw.on, 300, 'tower switch');
        goAll(o + 5.2, all.filter((s) => s !== C), 'tower under');
        // 上の人も下の人も右へ（ひもでつながっていてもいっしょに）
        bot.setAll({ go: end, tol: 0.25 });
        bot.until(() => allPast(end - 0.3), T, 'tower after');
        return;
      }
      case 'boxStep': {
        const box = w.boxes.find((b) => near(b.x0, o + 2));
        bot.setAll({ go: o + 0.8, tol: 0.4 });
        bot.set(1, { go: box.x - PW - 0.02, tol: 0.05, hop: false });
        bot.until(() => box.x - (P(1).x + PW) < 0.2 && P(1).x < box.x, T, 'boxStep line up');
        bot.set(1, { dir: 1, hop: false });
        bot.until(() => box.x >= o + 6 - 0.02, T, 'boxStep push');
        bot.idle(); bot.run(10);
        goAll(end, all, 'boxStep climb');
        return;
      }
      case 'split': case 'numPair': {
        const lower = w.switches.find((x) => near(x.x, o + 2));
        const upper = w.switches.find((x) => near(x.x, name === 'split' ? o + 9 : o + 7));
        const g = w.gates.find((x) => x.latch && x.x > o && x.x < next);
        const A = 1, C = name === 'split' ? 2 : n;
        const baseX = name === 'split' ? o + 6.15 : o + 5.15;
        bot.setAll({ go: o + 3.5, tol: 0.4 });
        bot.set(A, { go: baseX, tol: 0.06, hop: false });
        bot.until(() => near(P(A).x, baseX, 0.08), T, name + ' base');
        stackOn(C, A, name + ' climb');
        bot.set(C, { go: upper.x + 0.25, tol: 0.08 });
        bot.until(() => upper.on, 300, name + ' upper');
        bot.set(A, { go: lower.x + 0.15, tol: 0.08, hop: false });
        bot.until(() => g.latched, T, name + ' latch');
        goAll(end, all, name + ' after');
        return;
      }
      case 'springWall': {
        const K = 1;
        bot.setAll({ go: o + 0.6, tol: 0.3 });
        bot.until(() => allPast(o + 0.2), T, 'springWall gather');
        if (arg) {
          let got = false;
          for (let tries = 0; tries < 6 && !got; tries++) {
            bot.set(K, { dir: 1, hop: false });
            bot.until(() => !P(K).ground && P(K).x > o + 4.15, 200, 'springWall bounce');
            bot.set(K, {});
            bot.until(() => P(K).ground, 200, 'springWall land');
            if (P(K).y < 6 - PH + 0.05) { bot.set(K, { go: o + 5.5, tol: 0.1 }); bot.until(() => holderOf(w, arg) === K, 120, 'springWall item'); got = true; }
            else { bot.set(K, { go: o + 0.6, tol: 0.2 }); bot.run(200); }
          }
          if (!got) throw new Stuck('springWall: かべの上に乗れない');
        }
        goAll(end, all, 'springWall after');
        return;
      }
      case 'springBlock': {
        const blk = w.blocks.find((k) => near(k.x, o + 2));
        const k = blk.need;
        const riders = all.slice(0, k);
        bot.setAll({ go: o + 0.5, tol: 0.3 });
        bot.setAll({ go: o + 2.6, tol: 0.15 }, riders);
        bot.until(() => blk.open, T, 'springBlock open (riders ' + blk.riders + '/' + k + ')');
        const S = freeSeat(w);
        bot.run(60);
        const it = w.items.find((x) => x.kind === 'spring' && !x.hidden && Math.abs(x.x0 - (o + 2.7)) < 0.5);
        bot.set(S, { go: it.x - 0.1, tol: 0.1, hop: false });
        bot.until(() => Math.abs(P(S).x - (it.x - 0.1)) < 0.15 && P(S).ground, T, 'springBlock near spring');
        bot.set(S, { act: true }); bot.run(3);
        bot.until(() => holderOf(w, 'spring') === S, 30, 'springBlock pick');
        bot.setAll({ go: o + 4.5, tol: 0.3 }, all.filter((s) => s !== S));
        bot.set(S, { go: o + 6.3, tol: 0.05 });
        bot.until(() => near(P(S).x, o + 6.3, 0.06) && P(S).ground, T, 'springBlock carry');
        bot.set(S, { dir: 1, hop: false }); bot.run(1); bot.set(S, {}); bot.run(2);
        bot.set(S, { act: true }); bot.run(3);
        bot.until(() => it.armed, 30, 'springBlock place');
        bot.run(30);
        bot.setAll({ go: end, tol: 0.25, hop: false });
        bot.until(() => allPast(end - 0.3), 60 * 20, 'springBlock cross');
        return;
      }
      case 'thinBridge': case 'thinBox': {
        // 細い橋: 橋に乗れる人数ずつ、順番にわたる（ほかの人は手前で待つ）
        const box = name === 'thinBox' ? w.boxes.find((b) => near(b.x0, o + 2)) : null;
        const bx0 = name === 'thinBox' ? o + 5 : o + 2;
        const pi = w.plats.findIndex((p) => p.cap && near(p.ax, bx0));
        const pl = w.plats[pi];
        const wait = o + 0.3;
        const far = name === 'thinBox' ? o + 12.2 : end;
        const home = () => near(pl.y, pl.ay, 0.02);
        let rest = all.slice();
        bot.setAll({ go: wait, tol: 0.3, hop: false });
        bot.until(() => all.every((s) => P(s).x < bx0 - PW - 0.1 && P(s).ground), T, name + ' wait');
        if (box) {
          // 1番が箱を押してわたる（箱と押す人で2人ぶん）
          bot.set(1, { go: box.x - PW - 0.02, tol: 0.05, hop: false });
          bot.until(() => box.x - (P(1).x + PW) < 0.2 && P(1).x < box.x && P(1).ground, T, name + ' line up');
          bot.set(1, { dir: 1, hop: false });
          bot.until(() => box.x >= o + 13 - 0.02, T, name + ' push (riders ' + pl.riders + ', y ' + pl.y.toFixed(2) + ')');
          bot.set(1, {});
          bot.until(() => P(1).ground && P(1).ground !== 'p' + pi && home(), T, name + ' push off');
          rest = rest.filter((s) => s !== 1);
        }
        while (rest.length) {
          const grp = rest.slice(0, pl.cap);
          rest = rest.slice(pl.cap);
          bot.until(home, T, name + ' home');
          bot.setAll({ go: far, tol: 0.3, hop: false }, grp);
          bot.until(() => grp.every((s) => P(s).x >= far - 0.35 && P(s).ground === 't'), T, name + ' cross (riders ' + pl.riders + ', y ' + pl.y.toFixed(2) + ')');
          bot.setAll({}, grp);
        }
        bot.until(home, T, name + ' home after');
        goAll(end, all, name + ' after');
        return;
      }
      case 'pulley': {
        // つるべの床: 1人が下の板をおさえて、ほかの人は床で上へ。さいごに、上の人が上の板をおさえて、下の板の人を上げる
        const pi = w.plats.findIndex((p) => p.sw && near(p.ax, o + 4));
        const pl = w.plats[pi];
        const low = w.switches.find((x) => x.pedal && near(x.x, o + 1));
        const high = w.switches.find((x) => x.pedal && near(x.x, o + 10));
        const A = 1, B = 2;
        const riders = all.filter((x) => x !== A);
        const topY = 5 - PH;
        bot.setAll({ go: o - 0.4, tol: 0.25, hop: false });
        bot.until(() => near(pl.y, pl.ay, 0.02), T, 'pulley home');
        bot.setAll({ go: o + 5.0, tol: 0.2, hop: false }, riders);
        bot.until(() => riders.every((x) => rootIs(x, 'p' + pi)), T, 'pulley board');
        bot.setAll({}, riders);
        bot.set(A, { go: low.x + 0.3, tol: 0.1, hop: false });
        bot.until(() => near(pl.y, pl.by, 0.02), T, 'pulley up');
        settle('pulley settle');
        bot.setAll({ go: o + 12.5, tol: 0.3, hop: false }, riders);
        bot.until(() => riders.every((x) => P(x).ground === 't' && P(x).y < topY + 0.05), T, 'pulley step off');
        // A は板からおりて床へ（床が下りるのを待つ）。乗ったら、上の B が板をふむ
        bot.set(A, { go: o + 5.0, tol: 0.2, hop: false });
        bot.until(() => P(A).ground === 'p' + pi && near(pl.y, pl.ay, 0.02), T, 'pulley A board');
        bot.set(A, {});
        bot.set(B, { go: high.x + 0.3, tol: 0.1, hop: false });
        bot.until(() => near(pl.y, pl.by, 0.02), T, 'pulley A up');
        bot.set(A, { go: o + 12.5, tol: 0.3, hop: false });
        bot.until(() => P(A).ground === 't' && P(A).y < topY + 0.05, T, 'pulley A off');
        goAll(end, all, 'pulley after');
        return;
      }
      case 'toggle': {
        // 切りかえブロック: 1人が手前のスイッチで切りかえ、ほかの人はかべの間を進む。さいごの人は、向こうの人が切りかえる
        const near1 = w.switches.find((x) => x.toggle && near(x.x, o + 1));
        const far1 = w.switches.find((x) => x.toggle && near(x.x, o + 13));
        const A = 1, B = 2;
        const rest = all.filter((x) => x !== A);
        const toggleTo = (want, sw, who, back, label) => {
          if (w.tog === want) return;
          bot.set(who, { go: sw.x + 0.15, tol: 0.08, hop: false });
          bot.until(() => w.tog === want, T, label + ' press');
          bot.set(who, { go: back, tol: 0.1, hop: false });
          bot.until(() => !sw.on, T, label + ' release');
        };
        const cells = [o + 3.0, o + 5.6, o + 8.6, o + 11.4];
        bot.setAll({ go: cells[0], tol: 0.15, hop: false });
        bot.until(() => all.every((x) => P(x).x < o + 3.3 && P(x).ground), T, 'toggle gather');
        bot.set(A, { go: o + 2.2, tol: 0.1, hop: false });
        bot.until(() => !near1.on && near(P(A).x, o + 2.2, 0.15), T, 'toggle A ready');
        for (let k = 1; k <= 3; k++) {
          toggleTo(k % 2, near1, A, o + 2.2, 'toggle ' + k);
          bot.setAll({ go: cells[k], tol: 0.15, hop: false }, rest);
          bot.until(() => rest.every((x) => near(P(x).x, cells[k], 0.3) && P(x).ground), T, 'toggle walk ' + k);
        }
        bot.set(A, { go: cells[1], tol: 0.15, hop: false });
        bot.until(() => near(P(A).x, cells[1], 0.3) && P(A).ground, T, 'toggle A in');
        bot.set(A, {});
        toggleTo(0, far1, B, cells[3], 'toggle far 1');
        bot.set(A, { go: cells[2], tol: 0.15, hop: false });
        bot.until(() => near(P(A).x, cells[2], 0.3) && P(A).ground, T, 'toggle A mid');
        bot.set(A, {});
        toggleTo(1, far1, B, cells[3], 'toggle far 2');
        goAll(o + 12.4, all.filter((x) => x !== B), 'toggle out');
        goAll(end, all, 'toggle after');
        return;
      }
      case 'carry': {
        // 運べるブロック: 1人を台にして C が台へ上がり、ブロックを台の右はしから下へ落とす。下の A が受けとって、かべの前に階段を作る
        const blocks = w.boxes.filter((b) => b.carry && b.x0 > o && b.x0 < o + 7);
        const A = freeSeat(w), C = freeSeat(w, [A]);
        if (!A || !C) throw new Stuck('carry: 手のあいている人が2人いない');
        bot.setAll({ go: o + 9.5, tol: 0.4 });
        bot.until(() => all.every((x) => P(x).x > o + 8.6 && P(x).ground), T, 'carry gather');
        bot.set(A, { go: o + 8.1, tol: 0.06, hop: false });
        bot.until(() => near(P(A).x, o + 8.1, 0.08), T, 'carry base');
        stackOn(C, A, 'carry C');
        bot.set(C, { go: o + 6.6, tol: 0.1 });
        bot.until(() => P(C).ground === 't' && P(C).y < 8 - PH + 0.05, 300, 'carry C on shelf');
        bot.set(A, { go: o + 9.2, tol: 0.08, hop: false });
        // [置く人の位置, 向き]: 12 に1つ、12 の上に1つ、11 に1つ（右へ1・2・3マスの階段）
        const spots = [[o + 11.2, 1], [o + 11.2, 1], [o + 10.2, 1]];
        const order = blocks.slice().sort((a, b) => b.x - a.x);
        for (let k = 0; k < order.length; k++) {
          const b = order[k];
          const cx = b.x + b.w + 0.3;
          bot.set(C, { go: cx, tol: 0.1, hop: false });
          bot.until(() => near(P(C).x, cx, 0.15) && P(C).ground, T, 'carry C to ' + k);
          bot.set(C, {}); bot.run(2);
          bot.set(C, { act: true }); bot.run(3);
          bot.until(() => b.holder === C, 30, 'carry C pick ' + k);
          bot.set(C, { go: o + 7.2, tol: 0.06, hop: false });
          bot.until(() => near(P(C).x, o + 7.2, 0.08), T, 'carry C to edge ' + k);
          bot.set(C, { dir: 1, hop: false }); bot.run(1); bot.set(C, {}); bot.run(2);
          bot.until(() => near(P(A).x, o + 9.2, 0.1), T, 'carry A wait ' + k);
          bot.set(C, { act: true }); bot.run(3);
          bot.until(() => !b.holder && b.ground, 120, 'carry drop ' + k);
          bot.set(A, { act: true }); bot.run(3);
          bot.until(() => b.holder === A, 30, 'carry A pick ' + k);
          const [sx, f] = spots[k];
          bot.set(A, { go: sx, tol: 0.05, hop: false });
          bot.until(() => near(P(A).x, sx, 0.07) && P(A).ground, T, 'carry A to spot ' + k);
          bot.set(A, { dir: f, hop: false }); bot.run(1); bot.set(A, {}); bot.run(2);
          bot.set(A, { act: true }); bot.run(3);
          bot.until(() => !b.holder && b.ground, 120, 'carry A place ' + k);
          bot.set(A, { go: o + 9.2, tol: 0.08, hop: false });
          bot.run(5);
        }
        bot.set(C, { go: o + 9.5, tol: 0.2 });
        bot.until(() => P(C).ground && P(C).y > 7.5, T, 'carry C down');
        goAll(o + 14.5, all, 'carry climb');
        goAll(end, all, 'carry after');
        return;
      }
      case 'wind': {
        // 風の道: 2人（さいごの組は3人のことも）ずつ、1人がもう1人を頭に乗せて、風の中を歩く
        // （みんなで1人の頭に乗ってもわたれるが、高く重なると塔がかたむいて、上の人が風の中へ落ちやすい）
        const z = w.winds.find((q) => near(q.x0, o + 3));
        const groups = [];
        for (let k = 0; k < n; k += 2) groups.push(all.slice(k, k + 2));
        if (groups[groups.length - 1].length === 1) groups[groups.length - 2].push(groups.pop()[0]);
        // 待つ人は、風のすぐ手前で（画面は横22マスなので、はなれすぎると先の組が風をぬけられない）
        bot.setAll({ go: o + 0.6, tol: 0.2, hop: false });
        bot.until(() => all.every((x) => P(x).x < o + 1.0 && P(x).ground), T, 'wind gather');
        for (const [A, ...riders] of groups) {
          bot.set(A, { go: o + 2.1, tol: 0.06, hop: false });
          bot.until(() => near(P(A).x, o + 2.1, 0.08) && P(A).ground, T, 'wind base ' + A);
          for (const r of riders) stackOn(r, A, 'wind ride ' + r);
          bot.set(A, { go: z.x1 + 0.3, tol: 0.05, hop: false });
          bot.until(() => P(A).x >= z.x1 + 0.2 && riders.every((r) => P(r).ground && P(r).ground[0] === 's'), T, 'wind cross ' + A);
          // 乗っていた人は、風のない右へ降りる（左へ降りると、風にもどされる）
          bot.set(A, {});
          bot.setAll({ go: z.x1 + 1.1, tol: 0.1, hop: false }, riders);
          bot.until(() => riders.every((r) => P(r).ground && P(r).ground !== 's' + A && P(r).x >= z.x1 + 0.5), T, 'wind get off ' + A);
          bot.set(A, { go: z.x1 + 1.1, tol: 0.1, hop: false });
        }
        goAll(end, all, 'wind after');
        return;
      }
      case 'windBox': {
        // 風よけの箱: みんなで箱の左のかげに入って押す。かべの前まで押したら、箱に乗って上がる
        const box = w.boxes.find((b) => near(b.x0, o + 2));
        // 並ぶ間に箱が少し動くことがあるので、行き先は箱の今の位置に合わせなおす
        bot.untilTick(() => all.every((x) => P(x).x + PW <= box.x + 0.15 && box.x - (P(x).x + PW) < 0.25 && P(x).ground), T, 'windBox line up',
          () => bot.setAll({ go: box.x - PW - 0.02, tol: 0.05, hop: false }));
        bot.setAll({ dir: 1, hop: false });
        bot.until(() => box.x >= o + 12 - 0.02, T, 'windBox push');
        bot.idle(); bot.run(10);
        goAll(end, all, 'windBox climb');
        return;
      }
      case 'sensor': {
        // 光のセンサー: C がブロックを頭の上に持って光の下に立ち、ほかの人が下を通る。C は、さいごに歩いて通る
        const blk = w.boxes.find((b) => b.carry && near(b.x0, o + 1.5));
        const beams = w.beams.filter((bm) => bm.x > o && bm.x < next);
        const C = freeSeat(w);
        if (!C) throw new Stuck('sensor: 手のあいている人がいない');
        const rest = all.filter((x) => x !== C);
        bot.setAll({ go: o + 0.2, tol: 0.2, hop: false });
        bot.until(() => all.every((x) => P(x).x < o + 0.6 && P(x).ground), T, 'sensor gather');
        bot.set(C, { go: blk.x - PW - 0.25, tol: 0.08, hop: false });
        bot.until(() => near(P(C).x, blk.x - PW - 0.25, 0.12) && P(C).ground, T, 'sensor to block');
        bot.set(C, { act: true }); bot.run(3);
        bot.until(() => blk.holder === C, 30, 'sensor pick');
        let waitX = o + 3.2;
        bot.setAll({ go: waitX, tol: 0.2, hop: false }, rest);
        for (const bm of beams) {
          bot.set(C, { go: bm.x - PW / 2, tol: 0.05, hop: false });
          bot.until(() => near(P(C).x, bm.x - PW / 2, 0.08) && E.beamEnd(w, bm, w.players) < 9, T, 'sensor cover ' + (bm.x - o));
          bot.until(() => rest.every((x) => P(x).x <= bm.x - PW - 0.1 && P(x).ground), T, 'sensor wait ' + (bm.x - o));
          waitX = bm.x + 1.1;
          bot.setAll({ go: waitX, tol: 0.2, hop: false }, rest);
          bot.until(() => rest.every((x) => P(x).x > bm.x + 0.3 && P(x).ground), T, 'sensor pass ' + (bm.x - o));
        }
        goAll(end, all, 'sensor after');
        // ブロックは、来たほうへ置いていく（次のしかけで両手を使えるように。進む先には置かない）
        bot.set(C, { dir: -1, hop: false }); bot.run(1); bot.set(C, {}); bot.run(2);
        bot.set(C, { act: true }); bot.run(3);
        bot.until(() => !blk.holder, 60, 'sensor put');
        return;
      }
      case 'tamaire': {
        // 玉入れ: 1こ入れて（下の人が頭の上の人へわたし、頭の上から投げる）、時間になるまで待つ
        const hoop = w.hoops.find((h) => h.count);
        // みんなでボールの所を通る（ふれた人がボールを持つ。ボールは人数の半分なので、手のあいた人が残る）
        bot.setAll({ go: hoop.x + 1.5, tol: 0.4, hop: false });
        bot.until(() => all.every((x) => P(x).x > hoop.x + 0.8 && P(x).ground), T, 'tamaire walk');
        const B = holderOf(w, 'ball');
        if (!B || w.tama.state !== 1) throw new Stuck('tamaire: はじまらない');
        const Tn = freeSeat(w, [B]);
        if (!Tn) throw new Stuck('tamaire: 手のあいている人がいない');
        const xB = hoop.x - 2.8;
        bot.set(B, { go: xB, tol: 0.04, hop: false });
        bot.until(() => near(P(B).x, xB, 0.06), T, 'tamaire B');
        stackOn(Tn, B, 'tamaire T');
        bot.set(B, { dir: 1, hop: false }); bot.run(1); bot.set(B, { go: xB, tol: 0.04, hop: false }); bot.run(10);
        bot.set(B, { act: true }); bot.run(3);
        bot.until(() => holderOf(w, 'ball') === Tn, 30, 'tamaire pass up');
        bot.set(Tn, { dir: 1, hop: false }); bot.run(1); bot.set(Tn, {}); bot.run(3);
        bot.set(Tn, { act: true });
        bot.until(() => w.tama.count === 1, 120, 'tamaire score');
        if (holderOf(w, 'ball') === Tn) throw new Stuck('tamaire: 入ったボールがもどらない');
        bot.idle();
        bot.until(() => w.clear, 60 * 70, 'tamaire time up');
        if (w.tama.count < 1) throw new Stuck('tamaire: 数が消えた');
        return;
      }
      case 'door': {
        const d = w.door;
        if (d.locked) {
          const K = holderOf(w, 'key');
          if (!K) throw new Stuck('door: カギをだれも持っていない');
          bot.set(K, { go: o + 2.3, tol: 0.1 });
          bot.until(() => !d.locked, T, 'door unlock');
        }
        bot.setAll({ go: o + 2.3, tol: 0.15 });
        bot.until(() => w.clear, T, 'door enter');
        return;
      }
      default: throw new Error('unknown seg ' + name);
    }
  }

  for (let i = 0; i < parts.length; i++) {
    const [name, arg] = parts[i];
    const f0 = bot.f;
    try { if (name !== 'start' && name !== 'door') settle('settle before ' + name); seg(name, arg, i); }
    catch (e) {
      if (!(e instanceof Stuck)) throw e;
      return { ok: false, at: i + ':' + name, why: e.message, frames: bot.f, falls: bot.falls, w, bot, players: w.players.map((p) => [p.seat, +p.x.toFixed(2), +p.y.toFixed(2), p.ground, p.entered]) };
    }
    log.push([name, ((bot.f - f0) / 60).toFixed(1)]);
  }
  return { ok: w.clear, frames: bot.f, falls: bot.falls, log, w, bot };
}

module.exports = { play };

if (require.main === module) {
  const st = process.argv[2] ? [Number(process.argv[2]) - 1] : E.STAGES.map((_, i) => i);
  const ns = process.argv[3] ? [Number(process.argv[3])] : [2, 3, 4, 5, 6, 7, 8, 9, 10];
  // おまかせの道は、種をかえて何通りも（NR_SEEDS 通り × 長さ3つ）
  const seeds = Number(process.env.NR_SEEDS) || 30;
  for (const s of st) {
    if (E.STAGES[s].random) {
      let ng = 0, total = 0;
      for (let seed = 1; seed <= seeds; seed++) {
        for (let len = 0; len < E.RANDOM_LEN.length; len++) {
          for (const n of ns) {
            total++;
            const r = play(s, n, { seed, len });
            if (!r.ok) { ng++; if (ng <= 15) console.log(`  stage ${s + 1} seed=${seed} len=${len} n=${n}: NG at ${r.at} — ${r.why}  parts=${JSON.stringify(r.w.parts.map((p) => p[0]))}`); }
          }
        }
      }
      console.log(`${ng ? 'NG' : 'ok'}  stage ${s + 1} ${E.STAGES[s].name}: ${total - ng}/${total}  (種 1〜${seeds} × 長さ ${E.RANDOM_LEN.join('・')} × n=${ns.join(',')})`);
      if (ng) process.exitCode = 1;
      continue;
    }
    const row = [];
    for (const n of ns) {
      const r = play(s, n);
      row.push(r.ok ? 'o' : 'x');
      if (!r.ok) console.log(`  stage ${s + 1} n=${n}: NG at ${r.at} — ${r.why}  ${JSON.stringify(r.players)}`);
      else if (process.argv[3]) console.log(`  stage ${s + 1} n=${n}: clear ${(r.frames / 60).toFixed(0)}s falls=${r.falls}`, JSON.stringify(r.log));
    }
    console.log(`${row.includes('x') ? 'NG' : 'ok'}  stage ${s + 1} ${E.STAGES[s].name}: ${row.join('')}  (n=${ns.join(',')})`);
    if (row.includes('x')) process.exitCode = 1;
  }
}
