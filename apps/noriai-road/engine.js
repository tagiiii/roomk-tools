/* のりあいロード — ステージと動きのきまり。画面と通信には触らない（node でも読める）
 *
 * 座標はマス単位。x は右へ、y は下へ増える。マス (tx, ty) は x∈[tx, tx+1]・y∈[ty, ty+1]。
 * ステージは「区間」を左からつないで作る。どの区間も、はじめと終わりの床の高さは y=10。
 *
 * 遅れに強くするための決まり（ルームで、それぞれの端末から遊ぶとき）:
 *  - 自分のキャラの動きは、自分の端末で計算する（stepPlayer）
 *  - 箱・動く床・とびら・カギ・ボールは、ホストの端末だけが計算する（stepObjects）
 *  - 人・動く床・箱の上に乗っているときは「なにの上の、どこに乗っているか」を送る（ground と rx）。
 *    受けとった側は、下の人の描く位置に乗せて描くので、遅れても下の人とずれない
 */
(function (root) {
  'use strict';

  const H = 13;               // 縦のマス数
  const VIEW = 22;            // 画面に映る横のマス数（全員がこの中にいる）
  const PW = 0.75;            // キャラの幅
  const PH = 0.9;             // キャラの高さ
  const GRAV = 38;
  const JUMP_H = 1.7;         // ひとりで跳べる高さ（2マスの段は、ひとりでは上がれない）
  const JUMP_V = Math.sqrt(2 * GRAV * JUMP_H);
  const SPEED = 6;
  const MAX_FALL = 18;
  const ROPE_LEN = 3.5;       // ひもの長さ（となりの番号の人まで）
  const BOX_SPEED = 2.2;
  const PUSH_REACH = 0.25;        // 止まっている箱を押しはじめる近さ
  const PUSH_REACH_MOVING = 2.0;  // 動いている箱を押しつづけていると数える近さ
  const PLAT_SPEED = 2.4;
  const PLAT_WAIT = 1.5;
  // 細い橋: 決まった人数より多く乗ると沈み、へると浮き上がる（2026-11-19）
  const SINK_SPEED = 1.0;
  const RISE_SPEED = 2.0;
  const SINK_BOTTOM = H + 2;   // ここまで沈むと、乗っている人は落ちる（人の y が H + 1 をこえる）
  const SUNK_WAIT = 1.0;       // 画面の下まで沈んでから人数がへっても、浮き上がりはじめるまで（秒）      // 人数がへってから戻りはじめるまで（秒）
  const SEESAW_UNIT = 1.5;    // 重さの差1つぶんで傾く高さ
  const SEESAW_MAX = 1.5;     // 傾きの上限（下がった側からも床へ跳んで出られる高さ）
  const SEESAW_SPEED = 2.2;
  const ITEM = 0.6;           // カギ・ボールの大きさ
  const THROW = { ball: { vx: 6.5, vy: -16 }, key: { vx: 4, vy: -7 }, lamp: { vx: 4, vy: -7 } };
  const PICK_REACH = 0.5;      // 持ち運べるばねを「ひろう」で取れる近さ
  const EPS = 1e-4;
  const LINKS = 'ABCDEFGH';
  const MAX_PLAYERS = 10;
  const ALL_CAP = 5;          // 「みんな」の数字の上限（人数が多いときは、5人ずつに分かれて動かす）
  const SPAWN_GAP = 1.05;     // はじめに並ぶ間かく
  const SPRING_H = 4.6;       // ばねで跳べる高さ（4マスのかべをこえられる）
  const SPRING_V = Math.sqrt(2 * GRAV * SPRING_H);
  // 風（2026-12-16）: 向かい風の中は、ひとりだと押しもどされる。人と重なっている人・箱のかげの人は、とばされない
  const WIND_BACK = 1.5;      // 風に向かって歩いても、この速さで押しもどされる
  const WIND_IDLE = 4;        // 止まっていると、この速さで流される
  const WIND_RUN = 10;        // 風と同じ向きへ歩く速さ
  const WIND_SLOW = 0.6;      // とばされない人も、風の中は少しゆっくり
  const WIND_SHADOW = 3;      // 箱のかげの長さ（箱の左、このマス数まで）
  const WIND_EDGE = 1;        // 風のはしは、1マスかけて強くなる（境目で行ったり来たりしないように）
  const TAMA_SEC = 60;        // 玉入れの時間（秒）

  /* ── ステージを作る道具 ── */
  function builder() {
    const cols = [];
    const meta = { gates: [], switches: [], plats: [], seesaws: [], boxes: [], items: [], hoops: [], springs: [], blocks: [], winds: [], beams: [], tama: false, checkpoints: [], door: null };
    let ox = 0;
    let link = 0;
    function ensure(x) {
      while (cols.length <= x) {
        const c = new Array(H).fill('.');
        for (let y = 10; y < H; y++) c[y] = '#';
        cols.push(c);
      }
    }
    function set(x, y, ch) { ensure(x); cols[x][y] = ch; }
    function fill(x0, x1, y0, y1, ch) {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) set(x, y, ch);
    }
    return {
      cols, meta, set, fill, ensure,
      get ox() { return ox; },
      nextLink() { return LINKS[link++ % LINKS.length]; },
      begin() { meta.checkpoints.push(ox + 0.6); },
      advance(len) { ensure(ox + len - 1); ox += len; },
    };
  }

  /* ── 区間（どれも左はしの床から始まり、右はしの床で終わる）。SEG.名前(b, ステージに書いた引数, 遊ぶ人数) ── */
  const SEG = {
    // はじめの場所。左のかべとスタート
    // n: 遊ぶ人数（多いときは、みんなが並べるように広くする）
    start(b, _, n) {
      b.begin();
      b.fill(0, 0, 0, H - 1, '#');
      b.meta.spawn = 1.2;
      b.advance(Math.max(7, Math.ceil(1.2 + (n || 1) * SPAWN_GAP + 1)));
    },
    // 平らな床（おまかせの道で、しかけの間をあけるのに使う）
    flat(b, w) {
      b.begin();
      b.advance(w || 3);
    },
    // 1マスの段（跳ぶ練習）
    bump(b) {
      b.begin();
      const o = b.ox;
      b.fill(o + 2, o + 3, 9, 9, '#');
      b.advance(6);
    },
    // 穴（落ちても、この区間のはじめにすぐ戻る）
    pit(b, w) {
      b.begin();
      const o = b.ox;
      b.fill(o + 2, o + 1 + w, 10, H - 1, '.');
      b.advance(w + 4);
    },
    // 人の階段: 2マスの台。上のスイッチをおさえている間だけ、下のとびらが開く
    ledge(b) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      b.fill(o + 3, o + 12, 8, 8, '#');
      b.meta.gates.push({ letter: L, x: o + 3, y0: 9, y1: 9, seat: 0 });
      b.meta.switches.push({ letter: L, x: o + 7, y: 7 });
      b.advance(14);
    },
    // 番号の人だけ通れるかべ。向こうのスイッチをその人がおさえると、みんな通れる
    colorGate(b, seat) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      b.meta.gates.push({ letter: L, x: o + 3, y0: 3, y1: 9, seat });
      b.meta.switches.push({ letter: L, x: o + 5, y: 9 });
      b.advance(8);
    },
    // 番号の人だけ入れるブロックの中のカギ
    keyBlock(b, seat) {
      b.begin();
      const o = b.ox;
      b.fill(o + 2, o + 4, 9, 9, String(seat));
      b.meta.items.push({ kind: 'key', x: o + 3.2, y: 9.4 });
      b.advance(7);
    },
    // 重い箱をスイッチまで押す（箱は、とびらで止まる）
    boxSwitch(b, need) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      b.meta.boxes.push({ x: o + 2, y: 9, need });
      b.meta.switches.push({ letter: L, x: o + 8, y: 9 });
      b.meta.gates.push({ letter: L, x: o + 9, y0: 3, y1: 9, seat: 0 });
      b.advance(11);
    },
    // 乗っている人数で上がるリフト
    lift(b, need) {
      b.begin();
      const o = b.ox;
      b.fill(o + 5, o + 14, 4, 9, '#');
      b.meta.plats.push({ x: o + 2, y: 10, w: 3, ax: o + 2, ay: 10, bx: o + 2, by: 4, need });
      b.advance(16);
    },
    // 乗っている人数で動く床（広い穴をわたる）
    bridge(b, need) {
      b.begin();
      const o = b.ox;
      b.fill(o + 3, o + 11, 10, H - 1, '.');
      b.meta.plats.push({ x: o + 0.5, y: 10, w: 2.5, ax: o + 0.5, ay: 10, bx: o + 11.5, by: 10, need });
      b.advance(15);
    },
    // シーソー: 重いほうが下がる。上がった側から、右の3マスの段（上にカギかボール）へ上がる。
    // 段は右のシーソーのすぐとなりで、下の床はない。最後の1人は、左に重い箱（重さ2）を乗せないと上がれない
    // （人は人の頭から上がれるが、最後の人の下にはだれもいないため。2026-11-18）
    // 上がった右のシーソーへは、左の床から跳び移れる近さにする（2026-11-19。前は左の板が 2.8 マスで遠く、
    // 箱を押した人のうち最後の1人が、左側から右のシーソーへ移れずに進めなかった）
    seesaw(b, item) {
      b.begin();
      const o = b.ox;
      b.fill(o + 3, o + 7, 10, H - 1, '.');
      b.fill(o + 8, o + 12, 7, 9, '#');
      const ss = b.meta.seesaws.length;
      b.meta.plats.push({ x: o + 3, y: 10, w: 1.8, ax: o + 3, ay: 10, bx: o + 3, by: 10, need: 0, seesaw: ss, side: -1 });
      b.meta.plats.push({ x: o + 5.2, y: 10, w: 2.8, ax: o + 5.2, ay: 10, bx: o + 5.2, by: 10, need: 0, seesaw: ss, side: 1 });
      b.meta.seesaws.push({ left: b.meta.plats.length - 2, right: b.meta.plats.length - 1, rest: 10, cx: o + 5.0 });
      b.meta.boxes.push({ x: o + 1, y: 9, need: 2 });
      if (item) b.meta.items.push({ kind: item, x: o + 10.7, y: 6.4 });
      b.advance(16);
    },
    // ボールを高いかごに入れると、とびらが開いたままになる。ボールを持つとジャンプできない
    ballHoop(b, withBall) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      if (withBall) b.meta.items.push({ kind: 'ball', x: o + 1.2, y: 9.4 });
      b.meta.hoops.push({ x: o + 5, y: 5, w: 1.6, h: 0.8, letter: L });
      b.meta.gates.push({ letter: L, x: o + 10, y0: 0, y1: 9, seat: 0 });
      b.advance(13);
    },
    // 1マスずつ上がる階段
    stairs(b) {
      b.begin();
      const o = b.ox;
      b.fill(o + 1, o + 3, 9, 9, '#');
      b.fill(o + 4, o + 6, 8, 9, '#');
      b.fill(o + 7, o + 9, 7, 9, '#');
      b.advance(12);
    },
    // 穴の上の小さな足場
    floats(b) {
      b.begin();
      const o = b.ox;
      b.fill(o + 1, o + 13, 10, H - 1, '.');
      b.fill(o + 3, o + 4, 9, 9, '#');
      b.fill(o + 7, o + 8, 9, 9, '#');
      b.fill(o + 11, o + 12, 9, 9, '#');
      b.advance(16);
    },
    // 人の塔: 3マスの台（2人なら2マス）。上のスイッチをおさえている間だけ、下のとびらが開く。
    // 3マスは、2人重なった上から跳ぶと上がれる（ひとりで跳べる 1.7マス＋頭2つぶん）
    tower(b, _, n) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      const row = 10 - (n >= 3 ? 3 : 2);
      b.fill(o + 3, o + 12, row, row, '#');
      b.meta.gates.push({ letter: L, x: o + 3, y0: row + 1, y1: 9, seat: 0 });
      // スイッチは、とびらのすぐ上（ひもでつながっていても、下の人がとびらを通れる近さ）
      b.meta.switches.push({ letter: L, x: o + 4, y: row - 1 });
      b.advance(14);
    },
    // 箱を足場にする: 2マスのかべ（下の通り道はない）。人は人の頭から上がれるが、
    // 最後の1人は、かべの前まで押した箱に乗らないと上がれない（2026-11-18。前は3マスの台とスイッチ）
    boxStep(b) {
      b.begin();
      const o = b.ox;
      b.meta.boxes.push({ x: o + 2, y: 9, need: 1 });
      b.fill(o + 7, o + 15, 8, 9, '#');
      b.advance(17);
    },
    // 手分け: 下のスイッチと、高い足場の上のスイッチを同時におさえると、とびらがずっと開く
    split(b) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      b.meta.switches.push({ letter: L, x: o + 2, y: 9 });
      b.fill(o + 7, o + 10, 8, 8, '#');
      b.meta.switches.push({ letter: L, x: o + 9, y: 7 });
      b.meta.gates.push({ letter: L, x: o + 13, y0: 0, y1: 9, seat: 0, all: true, latch: true });
      b.advance(16);
    },
    // 番号のスイッチ: 1番と、いちばん大きい番号の人が、同時におさえると、とびらがずっと開く（片方は高い足場の上）
    numPair(b) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      b.meta.switches.push({ letter: L, x: o + 2, y: 9, seat: 1 });
      b.fill(o + 6, o + 8, 8, 8, '#');
      b.meta.switches.push({ letter: L, x: o + 7, y: 7, seat: 'last' });
      b.meta.gates.push({ letter: L, x: o + 11, y0: 0, y1: 9, seat: 0, all: true, latch: true });
      b.advance(14);
    },
    // ばねで穴をこえる（ふつうのジャンプでは、とどかない幅）
    springPit(b) {
      b.begin();
      const o = b.ox;
      b.meta.springs.push({ x: o + 2, y: 10 });
      b.fill(o + 4, o + 7, 10, H - 1, '.');
      b.advance(11);
    },
    // ばねで4マスのかべをこえる。かべの上にカギなど
    springWall(b, item) {
      b.begin();
      const o = b.ox;
      b.meta.springs.push({ x: o + 2, y: 10 });
      b.fill(o + 4, o + 7, 6, 9, '#');
      if (item) b.meta.items.push({ kind: item, x: o + 5.7, y: 5.4 });
      b.advance(11);
    },
    // しかけブロック: 数字の人数がブロックに乗る（人の上に乗っている人も数える）と開いて、持ち運べるばねが出る。
    // その先の穴は5マスで、ふつうのジャンプでも人の頭からでもとどかない。ばねを穴の手前に置いて、
    // ばねで跳ぶとわたれる。最後の1人も、ばねがないとわたれない（2026-11-18）
    springBlock(b, need) {
      b.begin();
      const o = b.ox;
      b.fill(o + 2, o + 3, 9, 9, '#');
      b.meta.blocks.push({ x: o + 2, y: 9, w: 2, need });
      b.meta.items.push({ kind: 'spring', x: o + 2.7, y: 9 - ITEM - 0.01, hidden: true });
      b.fill(o + 8, o + 12, 10, H - 1, '.');
      b.advance(16);
    },
    // 細い橋: 6マスの穴にかかる橋。cap 人（人の頭の上の人・箱も数える）より多く乗ると、ゆっくり沈む。
    // へると浮き上がる。沈みきると乗っている人は落ちて、区間のはじめに戻る。人数は遊ぶ人数より1少ない数で頭打ち
    // （みんなで一度にわたれないように）。穴は6マスで、ふつうのジャンプでも人の頭からでもわたれない（2026-11-19）
    thinBridge(b, cap, n) {
      b.begin();
      const o = b.ox;
      b.fill(o + 2, o + 7, 10, H - 1, '.');
      const c = Math.max(1, Math.min(cap, (n || 2) - 1));
      b.meta.plats.push({ x: o + 2, y: 10, w: 6, ax: o + 2, ay: 10, bx: o + 2, by: 10, need: 0, cap: c });
      b.advance(10);
    },
    // 細い橋（2人まで）で箱をはこぶ: 押す人と箱で2人ぶん。向こうの2マスのかべは、最後の1人は箱に乗らないと上がれない
    thinBox(b) {
      b.begin();
      const o = b.ox;
      b.meta.boxes.push({ x: o + 2, y: 9, need: 1 });
      b.fill(o + 5, o + 10, 10, H - 1, '.');
      b.meta.plats.push({ x: o + 5, y: 10, w: 6, ax: o + 5, ay: 10, bx: o + 5, by: 10, need: 0, cap: 2 });
      b.fill(o + 14, o + 22, 8, 9, '#');
      b.advance(24);
    },
    // つるべの床（2026-12-03）: 板（下と、高い台の上に1つずつ）に乗っている間だけ、ひもでつながった床が上がる。
    // だれも板に乗っていないと、床は下へもどる。床に乗った人は、自分では板をおさえられない（板は床から遠い）。
    // 5マスの台は、ひとりでも2人重なっても上がれない。下の板はさいしょの人のために、上の板はさいごの人のために使う
    pulley(b) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      b.meta.switches.push({ letter: L, x: o + 1, y: 9, pedal: true });
      b.meta.plats.push({ x: o + 4, y: 10, w: 2.5, ax: o + 4, ay: 10, bx: o + 4, by: 5, need: 0, sw: L });
      b.fill(o + 7, o + 16, 5, 9, '#');
      b.meta.switches.push({ letter: L, x: o + 10, y: 4, pedal: true });
      b.advance(19);
    },
    // 切りかえブロック（2026-12-03）: 赤（r）と青（u）のかべ。切りかえスイッチをふむたびに、出ている色が入れかわる。
    // かべは天井まであって、こえられない。3枚（赤・青・赤）の間に入った人は、ほかの人に切りかえてもらって進む。
    // スイッチは、かべの手前と向こうに1つずつ（さいごの人は、向こうの人に切りかえてもらう）
    toggle(b) {
      b.begin();
      const o = b.ox;
      b.meta.switches.push({ letter: '', x: o + 1, y: 9, toggle: true });
      b.fill(o + 4, o + 4, 0, 9, 'r');
      b.fill(o + 7, o + 7, 0, 9, 'u');
      b.fill(o + 10, o + 10, 0, 9, 'r');
      b.meta.switches.push({ letter: '', x: o + 13, y: 9, toggle: true });
      b.advance(16);
    },
    // 運べるブロック（2026-12-03）: 宙に浮いた2マスの高さの台の左に、運べるブロックが3つ（台の下は歩いて通れる）。台へは人の頭から上がる（5マスはなれた向こうのかべへは、台から跳んでもとどかない）。
    // 「ひろう」で持ち、「置く」で目の前に置く（持っている間はジャンプできない）。向こうの3マスのかべは、
    // ブロックで階段を作って上がる（さいごの1人は、下にだれもいないので、ブロックがないと上がれない）
    carry(b) {
      b.begin();
      const o = b.ox;
      b.fill(o + 3, o + 7, 8, 8, '#');
      for (const dx of [3.1, 4.2, 5.3]) b.meta.boxes.push({ x: o + dx, y: 7, need: 1, carry: true });
      b.fill(o + 13, o + 21, 7, 9, '#');
      b.advance(23);
    },
    // 風の道（2026-12-16）: 向かい風が吹く平らな道。ひとりだと押しもどされて進めない。
    // 友だちの頭に乗って重なると（上の人も下の人も）とばされない。1人の頭に何人乗ってもよい
    wind(b) {
      b.begin();
      const o = b.ox;
      b.meta.winds.push({ x0: o + 3, x1: o + 12 });
      b.advance(15);
    },
    // 風よけの箱: 重い箱（2人で押す）を、風の中を押していく。箱の左のかげにいる人は、とばされない。
    // 風の先の2マスのかべは、さいごの1人は箱に乗らないと上がれない（箱の足場と同じ）
    windBox(b) {
      b.begin();
      const o = b.ox;
      b.meta.boxes.push({ x: o + 2, y: 9, need: 2 });
      b.meta.winds.push({ x0: o + 4.5, x1: o + 11.5 });
      b.fill(o + 13, o + 21, 8, 9, '#');
      b.advance(23);
    },
    // 光のセンサー（2026-12-16）: 天井から床までの光。ふれると、この区間のはじめに戻る。
    // 運べるブロックを頭の上に持って光の下に立つと、光はブロックで止まる。その間に、ほかの人が下を通る。
    // 持っている人は、いつも自分のブロックのかげにいるので、さいごに通れる
    sensor(b, count) {
      b.begin();
      const o = b.ox;
      const c = Math.max(1, Math.min(3, count || 1));
      b.meta.boxes.push({ x: o + 1.5, y: 9, need: 1, carry: true });
      for (let k = 0; k < c; k++) b.meta.beams.push({ x: o + 5.5 + k * 3 });
      b.advance(6 + c * 3);
    },
    // 玉入れ（2026-12-16）: 時間の中で、高いかごにボールを何こ入れられるか。入ったボールは、はじめの場所にもどる。
    // かごは地面から投げてもとどかない高さ（ボールとかごと同じ）。ボールは、遊ぶ人数の半分（1〜5こ）。
    // ゴールのとびらはなく、時間になったら終わり
    tamaire(b, _, n) {
      b.begin();
      const o = b.ox;
      const L = b.nextLink();
      const balls = Math.max(1, Math.min(5, Math.floor((n || 2) / 2)));
      for (let k = 0; k < balls; k++) b.meta.items.push({ kind: 'ball', x: o + 0.4 + k * 0.7, y: 9.4 });
      b.meta.hoops.push({ x: o + 8, y: 5, w: 1.6, h: 0.8, letter: L, count: true });
      b.meta.tama = true;
      b.fill(o + 14, o + 14, 0, H - 1, '#');
      b.advance(15);
    },
    // ゴールのとびら。locked ならカギを持った人がふれると開く
    door(b, locked) {
      b.begin();
      const o = b.ox;
      b.meta.door = { x: o + 2, y: 8, locked: !!locked };
      b.fill(o + 5, o + 5, 0, H - 1, '#');
      b.advance(6);
    },
  };

  /* ── ステージ ── */
  const STAGES = [
    {
      name: 'のりあいの練習',
      hint: '2マスの段は、友だちの頭に乗って上がる。台の上のスイッチをおさえている間だけ、下のとびらが開くよ。番号のかべは、その番号の人だけ通れる。カギを持ってとびらへ。',
      parts: [['start'], ['bump'], ['pit', 2], ['ledge'], ['colorGate', 2], ['keyBlock', 1], ['door', true]],
    },
    {
      name: '重い箱と動く床',
      hint: '箱の数字は、押すのに要る人数。リフトと動く床は、数字の人数が乗ると動くよ。人数が多いときは、何回かに分かれて乗ろう。',
      parts: [['start'], ['boxSwitch', 'all'], ['lift', 'all'], ['bridge', 'all'], ['door', false]],
    },
    {
      name: 'シーソーとボール',
      hint: 'シーソーは重いほうが下がる。重い箱は、人2人ぶんの重さだよ。シーソーの先の段は、最後の1人は箱を乗せないと上がれない。ボールを持つとジャンプできないので、投げてわたそう。高いかごに入れると、とびらが開く。',
      parts: [['start'], ['seesaw', 'ball'], ['ballHoop', false], ['door', false]],
    },
    {
      name: 'ひもでつながる',
      hint: 'となりの番号の人と、ひもでつながっている（5人からは、いくつかの組に分かれる）。はなれすぎると進めない。ぶら下がったら、ジャンプで上がれるよ。',
      rope: true,
      parts: [['start'], ['pit', 3], ['stairs'], ['floats'], ['ledge'], ['door', false]],
    },
    {
      name: 'ぜんぶ',
      hint: 'これまでのしかけが全部出てくる。ボールはかごの手前、カギはシーソーの先にあるよ。',
      // かごはシーソーの前（2026-11-19）。前はカギのあとにボールがあり、2人だと2人とも手がふさがって、
      // カギをいったん投げないとボールを頭の上で受けとれなかった
      parts: [['start'], ['ledge'], ['boxSwitch', 2], ['colorGate', 3], ['lift', 'all'], ['ballHoop', true], ['seesaw', 'key'], ['bridge', 'all'], ['door', true]],
    },
    {
      name: '高い台',
      hint: '3マスの台は、2人重なった上から跳ぶと上がれる（2人のときは2マス）。台の上のスイッチをおさえている間だけ、下のとびらが開く。2マスのかべは、最後の1人は、かべの前まで押した箱に乗って上がろう。',
      parts: [['start'], ['bump'], ['tower'], ['boxStep'], ['door', false]],
    },
    {
      name: 'ばねでとぶ',
      hint: 'ばねに乗ると、高く跳べる。ふつうのジャンプでとどかない穴や、高いかべをこえよう。カギはかべの上にあるよ。',
      parts: [['start'], ['springPit'], ['springWall', 'key'], ['pit', 2], ['door', true]],
    },
    {
      name: '手分けの道',
      hint: '同じしるしのスイッチを全部、同時におさえると、とびらがずっと開く。番号のスイッチは、その番号の人だけがおさえられるよ。',
      parts: [['start'], ['split'], ['numPair'], ['lift', 'all'], ['door', false]],
    },
    {
      name: 'ひもと高い台',
      hint: 'となりの番号の人と、ひもでつながっている（5人からは、いくつかの組に分かれる）。箱や友だちの頭を足場にして、高い台に上がろう。',
      rope: true,
      parts: [['start'], ['boxStep'], ['stairs'], ['tower'], ['door', false]],
    },
    {
      name: 'さいごの道',
      hint: 'これまでのしかけが全部出てくる。カギは、ばねで上がるかべの上にあるよ。',
      parts: [['start'], ['springPit'], ['split'], ['tower'], ['boxSwitch', 2], ['springWall', 'key'], ['bridge', 'all'], ['numPair'], ['door', true]],
    },
    // 11・12: むずかしい道（2026-11-18。これまでの区間を、長く・続けてつなぐ。新しいしかけはない）
    {
      name: 'ひもでつながる長い道',
      hint: 'となりの番号の人と、ひもでつながっている（5人からは、いくつかの組に分かれる）。穴・箱の足場・穴の上の足場・高い台が、何回も続く長い道。はなれすぎないように、声をかけ合って進もう。',
      rope: true,
      parts: [['start'], ['pit', 3], ['boxStep'], ['floats'], ['tower'], ['pit', 3], ['stairs'], ['ledge'], ['tower'], ['door', false]],
    },
    {
      name: 'いちばん長い道',
      hint: 'ステージ1〜10のしかけが、ほとんど全部出てくる長い道。ボールはシーソーの先、カギはばねで上がるかべの上にあるよ。',
      parts: [['start'], ['ledge'], ['tower'], ['boxSwitch', 'all'], ['springPit'], ['numPair'], ['seesaw', 'ball'], ['ballHoop', false], ['split'], ['lift', 'all'], ['springWall', 'key'], ['bridge', 'all'], ['colorGate', 2], ['door', true]],
    },
    // 13: しかけブロック（2026-11-18）
    {
      name: 'しかけブロック',
      hint: 'しかけブロックの数字の人数がブロックに乗ると、ばねが出てくる。ばねは「ひろう」で持って、「置く」で目の前に置ける。広い穴は、穴の手前に置いたばねで跳ばないとわたれないよ。',
      parts: [['start'], ['springBlock', 2], ['boxStep'], ['seesaw', 'key'], ['springBlock', 'all'], ['door', true]],
    },
    // 14: 細い橋（2026-11-19）
    {
      name: '細い橋',
      hint: '細い橋は、書いてある人数までしか乗れない。それより多く乗ると沈むよ（人の頭の上の人や、箱も数える）。「待って」「行くよ」と声をかけて、順番にわたろう。箱は、押す人と2人で橋をわたれる。',
      parts: [['start'], ['thinBridge', 1], ['ledge'], ['thinBox'], ['thinBridge', 2], ['door', false]],
    },
    // 15〜18: 新しいしかけ（2026-12-03。「同じ場面ばかりで飽きる」の声で、オーナーが4つとも選んだ）
    {
      name: 'つるべの床',
      hint: '板に乗っている間だけ、ひもでつながった床が上がる。床に乗った人は、板をおさえられない。下の板と、高い台の上の板があるよ。「乗ったよ」「上げるね」と声をかけよう。',
      parts: [['start'], ['pulley'], ['pit', 2], ['ledge'], ['pulley'], ['door', false]],
    },
    {
      name: '切りかえブロック',
      hint: '赤と青のかべは、切りかえスイッチをふむたびに、出ている色が入れかわる。かべの間に入ったら、ほかの人に切りかえてもらおう。スイッチは、かべの手前と向こうにあるよ。',
      parts: [['start'], ['toggle'], ['split'], ['toggle'], ['door', false]],
    },
    {
      name: '運べるブロック',
      hint: '台の上のブロックは「ひろう」で持って、「置く」で目の前に置ける。持っている間はジャンプできない。ブロックを積んで、高いかべに上がる階段を作ろう。',
      parts: [['start'], ['carry'], ['colorGate', 2], ['carry'], ['door', false]],
    },
    {
      name: 'あかりの道',
      dark: true,
      hint: '夜の道。ランプを持っている人のまわりだけ見える。ランプは、だれかが持つと、ほかの人は近くにいないと足もとが見えない。「こっち照らして」と声をかけよう。下で投げてわたせるよ。',
      parts: [['start'], ['bump'], ['pit', 2], ['ledge'], ['floats'], ['tower'], ['stairs'], ['door', false]],
    },
    // 19: おまかせの道（2026-12-03）。はじめるたびに、区間を並べかえた新しい道になる（parts は randomParts で作る）
    {
      name: 'おまかせの道',
      random: true,
      hint: 'はじめるたびに、しかけの並びがかわる道。どんなしかけが出てくるかは、進んでみてのおたのしみ。',
      parts: null,
    },
    // 20〜22: 風・光のセンサー・玉入れ（2026-12-16。「風を受けながら遊ぶ・レーザーを避ける・時間内に玉入れ」の声で、オーナーが3つとも選んだ）
    {
      name: '風の道',
      hint: '風の中は、ひとりだと押しもどされる。友だちの頭に乗って重なると、とばされずに進めるよ（1人の頭に何人乗ってもいい）。箱のかげに入っても、風をよけられる。重い箱は、かげに入っていっしょに押そう。',
      parts: [['start'], ['wind'], ['pit', 2], ['windBox'], ['bump'], ['wind'], ['door', false]],
    },
    {
      name: '光のセンサー',
      hint: '光にふれると、区間のはじめに戻る。ブロックを「ひろう」で頭の上に持って、光の下に立つと、光をさえぎれる。その間に、みんなで下を通ろう。持っている人は、そのまま歩いて通れるよ。',
      parts: [['start'], ['sensor', 1], ['ledge'], ['sensor', 2], ['pit', 2], ['sensor', 3], ['door', false]],
    },
    {
      name: '玉入れ',
      tama: true,
      hint: 'ボールをひろうと、60秒はじまる。高いかごに、みんなで何こ入れられるかな。地面から投げてもとどかないので、友だちの頭の上から投げよう。ボールを持つとジャンプできないので、投げてわたそう。入ったボールは、はじめの場所にもどるよ。',
      parts: [['start'], ['tamaire']],
    },
  ];

  /* ── おまかせの道 ──
   * 種（seed）から区間の並びを決める。ルームでは、ホストが決めた種で、みんなが同じ道を作る。
   * 決まり: 同じ区間は1回まで（穴・段はのぞく）。カギは1つまで、ボールは1つまで。ボールと運べるブロックはカギより前
   * （2人で、1人がカギ・1人がボールを持つと、頭の上で受けとれないため。ステージ5の 2026-11-19 の直し）。
   * カギがあれば、ゴールのとびらはカギつき。ひもは使わない（ひものステージに合わない区間があるため）
   */
  const RANDOM_LEN = [4, 6, 9];   // 短い・ふつう・長い（区間の数。はじめとゴールはのぞく）
  function rng(seed) {
    let a = (Number(seed) >>> 0) || 1;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // [名前, 引数を決める関数, 何回まで, 組（カギ・ボール）]
  const RANDOM_POOL = [
    ['bump', null, 2], ['pit', (r) => (r() < 0.5 ? 2 : 3), 2], ['stairs', null, 1], ['floats', null, 1],
    ['ledge', null, 1], ['colorGate', (r) => 2 + Math.floor(r() * 3), 1], ['tower', null, 1], ['boxStep', null, 1],
    ['boxSwitch', (r) => (r() < 0.5 ? 2 : 'all'), 1], ['lift', () => 'all', 1], ['bridge', () => 'all', 1],
    ['split', null, 1], ['numPair', null, 1], ['springPit', null, 1], ['springWall', null, 1],
    ['springBlock', (r) => (r() < 0.5 ? 2 : 'all'), 1], ['thinBridge', (r) => (r() < 0.5 ? 1 : 2), 1], ['thinBox', null, 1],
    ['seesaw', null, 1], ['pulley', null, 1], ['toggle', null, 1], ['carry', null, 1],
    ['wind', null, 1], ['windBox', null, 1], ['sensor', (r) => 1 + Math.floor(r() * 2), 1],
    ['keyBlock', (r) => 1 + Math.floor(r() * 4), 1, 'key'], ['springWall', () => 'key', 1, 'key'], ['seesaw', () => 'key', 1, 'key'],
    ['ballHoop', () => true, 1, 'ball'], ['seesaw', () => 'ball', 1, 'ball'],
  ];
  const TALL_END = ['boxStep', 'windBox', 'thinBox', 'lift', 'carry', 'pulley', 'ledge', 'stairs', 'tower'];
  function randomParts(seed, len) {
    const r = rng(seed);
    const want = RANDOM_LEN[len] || RANDOM_LEN[1];
    // 決まりに合わない並び（カギを後ろへ回して、同じ区間がとなり合ったとき）は、作りなおす
    for (let tries = 0; tries < 30; tries++) {
      const parts = randomOnce(r, want);
      if (parts.every((p, i) => i === 0 || p[0] !== parts[i - 1][0] || p[0] === 'flat')) return parts;
    }
    return randomOnce(r, want);
  }
  function randomOnce(r, want) {
    const used = {};
    const groups = {};
    const mid = [];
    let guard = 0;
    while (mid.length < want && guard++ < 500) {
      const [name, argFn, max, group] = RANDOM_POOL[Math.floor(r() * RANDOM_POOL.length)];
      if ((used[name] || 0) >= max) continue;
      if (group && groups[group] != null) continue;
      // カギ・ボールの区間は、長い道でだけ2つとも出る（短い道は1つまで）
      if (group && Object.keys(groups).length && want < RANDOM_LEN[2]) continue;
      const last = mid[mid.length - 1];
      if (last && last[0][0] === name) continue;
      const arg = argFn ? argFn(r) : undefined;
      // シーソーのボールは、すぐ後ろのかごといっしょ
      const unit = name === 'seesaw' && arg === 'ball' ? [[name, arg], ['ballHoop', false]] : [[name, arg]];
      // 高いかべ・台で終わる区間は、おりた先の床が1〜2マスしかない。次のしかけとの間に、平らな床をはさむ
      // （せまいと、おりた人が人の頭の上に重なって動けなくなりやすい）
      if (TALL_END.includes(name)) unit.push(['flat', 3]);
      used[name] = (used[name] || 0) + 1;
      if (name === 'seesaw' && arg === 'ball') used.ballHoop = 1;
      if (group) groups[group] = mid.length;
      mid.push(unit);
    }
    // ボールと運べるブロック（どちらも2人の手が要る）は、カギより前に
    if (groups.key != null) {
      const two = (u) => u.some(([nm, a]) => nm === 'ballHoop' || nm === 'carry' || (nm === 'seesaw' && a === 'ball'));
      let lastTwo = -1;
      mid.forEach((u, i) => { if (two(u)) lastTwo = i; });
      if (lastTwo > groups.key) {
        const [kU] = mid.splice(groups.key, 1);
        mid.splice(lastTwo, 0, kU);
      }
    }
    const parts = [['start']];
    for (const u of mid) for (const p of u) parts.push(p);
    parts.push(['door', groups.key != null]);
    return parts;
  }

  function stageParts(index, opts) {
    const st = STAGES[index];
    return st.random ? randomParts((opts && opts.seed) || 1, opts && opts.len) : st.parts;
  }
  function buildStage(index, n, opts) {
    const b = builder();
    for (const [name, arg] of stageParts(index, opts)) SEG[name](b, arg, n);
    return { cols: b.cols, meta: b.meta, W: b.cols.length };
  }

  /* ── 番号・人数 ── */
  const mapSeat = (seat, n) => ((seat - 1) % n) + 1;
  const resolveNeed = (need, n) => (need === 'all' ? Math.min(n, ALL_CAP) : Math.min(need, n));

  // ひもの組: 4人までは1本につながる。5人からは、4人までの組に分ける（10人なら 4・3・3）
  function ropeGroups(n) {
    const k = Math.ceil(n / 4);
    const out = [];
    let seat = 1;
    for (let g = 0; g < k; g++) {
      const size = Math.floor(n / k) + (g < n % k ? 1 : 0);
      out.push([seat, seat + size - 1]);
      seat += size;
    }
    return out;
  }
  // a と b（番号）がひもでつながっているか
  function ropeLinked(n, a, b) {
    if (Math.abs(a - b) !== 1 || a < 1 || b < 1 || a > n || b > n) return false;
    return ropeGroups(n).some(([lo, hi]) => a >= lo && a <= hi && b >= lo && b <= hi);
  }

  // 動く床が動くのに要る人数: 数字の人数と、まだ向こうへ行っていない人の少ないほう
  // （人数が多くて何回かに分けて運ぶとき、最後の組が数字より少なくても動けるように）
  function platNeed(p, players) {
    if (p.seesaw >= 0 || p.cap || p.sw) return 0;
    const edge = p.bx !== p.ax ? Math.max(p.ax, p.bx) : p.ax + p.w;
    let left = 0;
    for (const q of players) if (!q.entered && !q.absent && q.x + PW / 2 < edge) left++;
    return Math.max(1, Math.min(p.need, left));
  }

  /* ── ワールド ── */
  // opts: おまかせの道のときの { seed, len }
  function createWorld(stage, n, opts) {
    const { cols, meta, W } = buildStage(stage, n, opts);
    const st = STAGES[stage];
    const world = {
      stage, n, W, cols,
      parts: stageParts(stage, opts),
      seed: st.random ? (opts && opts.seed) || 1 : 0,
      len: st.random ? (RANDOM_LEN[opts && opts.len] ? opts.len : 1) : 0,
      rope: !!st.rope,
      dark: !!st.dark,
      tog: 0,
      gates: meta.gates.map((g) => ({ ...g, seatN: g.seat ? mapSeat(g.seat, n) : 0, open: false, latched: false, anim: 0 })),
      switches: meta.switches.map((s) => ({ ...s, seatN: s.seat === 'last' ? n : s.seat ? mapSeat(s.seat, n) : 0, on: false })),
      boxes: meta.boxes.map((b) => ({ x: b.x, y: b.y, w: 1, h: 1, x0: b.x, y0: b.y, need: resolveNeed(b.need, n), vx: 0, vy: 0, ground: null, dx: 0, dy: 0, pushers: 0, carry: !!b.carry, holder: 0 })),
      plats: meta.plats.map((p) => ({
        x: p.x, y: p.y, w: p.w, h: 0.35, ax: p.ax, ay: p.ay, bx: p.bx, by: p.by,
        need: p.seesaw == null && !p.cap && !p.sw ? resolveNeed(p.need, n) : 0, seesaw: p.seesaw == null ? -1 : p.seesaw, side: p.side || 0, cap: p.cap || 0, sw: p.sw || '',
        riders: 0, dx: 0, dy: 0,
      })),
      seesaws: meta.seesaws.map((s) => ({ ...s, off: 0, wl: 0, wr: 0 })),
      items: meta.items.map((it) => ({ kind: it.kind, x: it.x, y: it.y, x0: it.x, y0: it.y, w: ITEM, h: ITEM, vx: 0, vy: 0, holder: 0, cool: {}, hooped: false, gone: false, hidden: !!it.hidden, armed: false })),
      blocks: meta.blocks.map((k) => ({ x: k.x, y: k.y, w: k.w, need: resolveNeed(k.need, n), riders: 0, open: false })),
      hoops: meta.hoops.map((h) => ({ ...h, done: false })),
      springs: meta.springs.map((sp) => ({ ...sp })),
      winds: meta.winds.map((z) => ({ ...z })),
      // 光のセンサー: y1 は、光がとどく床の高さ
      beams: meta.beams.map((bm) => { let y1 = 10; for (let ty = 0; ty < H; ty++) if (cols[Math.floor(bm.x)][ty] === '#') { y1 = ty; break; } return { x: bm.x, y1 }; }),
      // 玉入れ: state 0 はじまる前・1 はかっている・2 おわり
      tama: meta.tama ? { state: 0, left: TAMA_SEC, count: 0 } : null,
      door: meta.door ? { x: meta.door.x, y: meta.door.y, w: 1.2, h: 2, locked: meta.door.locked } : null,
      checkpoints: meta.checkpoints.slice(),
      spawn: meta.spawn || 1.2,
      players: [],
      clear: false,
    };
    for (let s = 1; s <= n; s++) world.players.push(makePlayer(s, spawnX(world, s), 10 - PH));
    // あかりの道: ランプ（5人までは1つ、6人からは2つ）。はじめの場所の右に置く
    if (world.dark) {
      const x = spawnX(world, n) + 1.2;
      for (let k = 0; k < (n > 5 ? 2 : 1); k++) world.items.push({ kind: 'lamp', x: x + k * 1.2, y: 10 - ITEM, x0: x + k * 1.2, y0: 10 - ITEM, w: ITEM, h: ITEM, vx: 0, vy: 0, holder: 0, cool: {}, hooped: false, gone: false, hidden: false, armed: false });
    }
    return world;
  }
  function spawnX(world, seat) { return world.spawn + (seat - 1) * SPAWN_GAP; }

  function makePlayer(seat, x, y) {
    return {
      seat, x, y, w: PW, h: PH, vx: 0, vy: 0, face: 1, ground: null, coyote: 0, jumpBuf: 0,
      entered: false, dx: 0, dy: 0, inDir: 0, ropeTaut: false, blink: 0, rx: 0, boost: false,
    };
  }

  /* ── 当たり ── */
  // mode: 1〜4 はその番号の人、0 は箱、-1 はカギ・ボール
  function solidTile(world, tx, ty, mode) {
    if (tx < 0 || tx >= world.W) return true;
    if (ty < 0 || ty >= H) return false;
    const c = world.cols[tx][ty];
    if (c === '#') return true;
    // 切りかえブロック: tog が 0 なら赤、1 なら青が出ている
    if (c === 'r') return !world.tog;
    if (c === 'u') return !!world.tog;
    if (c >= '1' && c <= '4') {
      if (mode < 0) return false;
      return mode === 0 || mapSeat(+c, world.n) !== mode;
    }
    return false;
  }
  const overlapY = (e, r) => e.y < r.y + r.h - EPS && e.y + e.h > r.y + EPS;
  const overlapX = (e, r) => e.x < r.x + r.w - EPS && e.x + e.w > r.x + EPS;
  const overlap = (a, b) => overlapX(a, b) && overlapY(a, b);

  function gateRect(g) { return { x: g.x, y: g.y0, w: 1, h: g.y1 - g.y0 + 1 }; }

  // その人にとって通れないもの（箱・閉じたとびら）
  function solidsFor(mode, ctx, selfBox) {
    const out = [];
    for (const g of ctx.gates) {
      const closed = mode === 0 ? true : (!g.open && !(mode > 0 && g.seatN === mode));
      if (closed) out.push({ ...gateRect(g), ref: 'g' });
    }
    ctx.boxes.forEach((b, i) => { if (i !== selfBox && !b.holder) out.push({ x: b.x, y: b.y, w: b.w, h: b.h, ref: 'b' + i }); });
    return out;
  }
  // 上からだけ乗れるもの（動く床・人の頭）
  function topsFor(ctx, selfSeat) {
    const out = [];
    ctx.plats.forEach((p, i) => out.push({ x: p.x, y: p.y, w: p.w, h: p.h, ref: 'p' + i }));
    if (selfSeat != null) {
      for (const q of ctx.players) {
        if (q.seat === selfSeat || q.entered) continue;
        out.push({ x: q.x, y: q.y, w: PW, h: 0.2, ref: 's' + q.seat });
      }
    }
    return out;
  }

  // 1回に動かす量は半マスまで（ひもで大きく引かれたとき、かべ・床の向こうの列だけを見て、中に入ってしまわないように）
  const MOVE_STEP = 0.5;
  function moveX(e, dx, world, mode, solids) {
    if (!dx) return false;
    const n = Math.ceil(Math.abs(dx) / MOVE_STEP);
    if (n > 1) {
      for (let i = 0; i < n; i++) if (moveX1(e, dx / n, world, mode, solids)) return true;
      return false;
    }
    return moveX1(e, dx, world, mode, solids);
  }
  function moveX1(e, dx, world, mode, solids) {
    let nx = e.x + dx;
    let hit = false;
    const y0 = Math.floor(e.y + EPS);
    const y1 = Math.floor(e.y + e.h - EPS);
    if (dx > 0) {
      const tx = Math.floor(nx + e.w - EPS);
      if (tx !== Math.floor(e.x + e.w - EPS)) {
        for (let ty = y0; ty <= y1; ty++) if (solidTile(world, tx, ty, mode)) { nx = tx - e.w; hit = true; break; }
      }
    } else {
      const tx = Math.floor(nx + EPS);
      if (tx !== Math.floor(e.x + EPS)) {
        for (let ty = y0; ty <= y1; ty++) if (solidTile(world, tx, ty, mode)) { nx = tx + 1; hit = true; break; }
      }
    }
    for (const r of solids) {
      if (!overlapY(e, r)) continue;
      if (dx > 0 && e.x + e.w <= r.x + EPS && nx + e.w > r.x) { nx = r.x - e.w; hit = true; }
      if (dx < 0 && e.x >= r.x + r.w - EPS && nx < r.x + r.w) { nx = r.x + r.w; hit = true; }
    }
    e.x = nx;
    return hit;
  }

  // 返り値: { land: ref|null, bump: bool }
  function moveY(e, dy, world, mode, solids, tops) {
    const n = Math.ceil(Math.abs(dy) / MOVE_STEP);
    if (n > 1) {
      let res = { land: null, bump: false };
      for (let i = 0; i < n; i++) {
        res = moveY1(e, dy / n, world, mode, solids, tops);
        if (res.land || res.bump) break;
      }
      return res;
    }
    return moveY1(e, dy, world, mode, solids, tops);
  }
  function moveY1(e, dy, world, mode, solids, tops) {
    const res = { land: null, bump: false };
    if (!dy) return res;
    let ny = e.y + dy;
    const x0 = Math.floor(e.x + EPS);
    const x1 = Math.floor(e.x + e.w - EPS);
    if (dy > 0) {
      const ty = Math.floor(ny + e.h - EPS);
      if (ty !== Math.floor(e.y + e.h - EPS)) {
        for (let tx = x0; tx <= x1; tx++) if (solidTile(world, tx, ty, mode)) { ny = ty - e.h; res.land = 't'; break; }
      }
      for (const r of solids) {
        if (!overlapX(e, r)) continue;
        if (e.y + e.h <= r.y + EPS && ny + e.h > r.y) { ny = r.y - e.h; res.land = r.ref; }
      }
      if (tops) {
        for (const r of tops) {
          if (!overlapX(e, r)) continue;
          if (e.y + e.h <= r.y + 0.02 && ny + e.h > r.y - EPS) {
            if (r.y - e.h < ny + EPS) { ny = r.y - e.h; res.land = r.ref; }
          }
        }
      }
    } else {
      const ty = Math.floor(ny + EPS);
      if (ty !== Math.floor(e.y + EPS)) {
        for (let tx = x0; tx <= x1; tx++) if (solidTile(world, tx, ty, mode)) { ny = ty + 1; res.bump = true; break; }
      }
      for (const r of solids) {
        if (!overlapX(e, r)) continue;
        if (e.y >= r.y + r.h - EPS && ny < r.y + r.h) { ny = r.y + r.h; res.bump = true; }
      }
    }
    e.y = ny;
    return res;
  }

  // 箱やとびらに重なってしまったとき、近いほうへ押し出す
  function depenetrate(e, solids) {
    for (const r of solids) {
      if (!overlap(e, r)) continue;
      const left = e.x + e.w - r.x;
      const right = r.x + r.w - e.x;
      const up = e.y + e.h - r.y;
      const m = Math.min(left, right, up);
      if (m === up) e.y = r.y - e.h;
      else if (m === left) e.x = r.x - e.w;
      else e.x = r.x + r.w;
    }
  }

  // かべ・床の中に入ってしまった人を、近い空いている所へ出す（上を先に。見つからなければ区間のはじめへ）
  function inTerrain(world, e, mode) {
    for (let tx = Math.floor(e.x + EPS); tx <= Math.floor(e.x + e.w - EPS); tx++) {
      for (let ty = Math.floor(e.y + EPS); ty <= Math.floor(e.y + e.h - EPS); ty++) if (solidTile(world, tx, ty, mode)) return true;
    }
    return false;
  }
  function unstick(world, p) {
    const e = { x: p.x, y: p.y, w: PW, h: PH };
    if (!inTerrain(world, e, p.seat)) return false;
    const tries = [];
    for (let k = 1; k <= 4; k++) {
      tries.push([0, -k]);
      tries.push([-k, 0], [k, 0], [-k, -k], [k, -k]);
    }
    for (const [ox, oy] of tries) {
      // 1マスの目にそろえて置く（横は、いまの位置のマスのはし）
      const x = ox ? (ox < 0 ? Math.floor(p.x) + ox + 1 - PW - 0.01 : Math.floor(p.x + PW) + ox - 1 + 0.01) : p.x;
      const y = oy ? Math.floor(p.y + PH) + oy - PH : p.y;
      if (x < 0 || x + PW > world.W) continue;
      e.x = x; e.y = y;
      if (!inTerrain(world, e, p.seat)) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.ground = null; return true; }
    }
    respawn(world, p);
    return true;
  }

  function findPlayer(list, seat) {
    for (const q of list) if (q.seat === seat) return q;
    return null;
  }
  function carryOf(ref, ctx) {
    if (!ref || ref === 't' || ref === 'g') return null;
    const k = ref[0];
    const i = +ref.slice(1);
    if (k === 'p') return ctx.plats[i] || null;
    if (k === 'b') return ctx.boxes[i] || null;
    if (k === 's') return findPlayer(ctx.players, i);
    return null;
  }

  // 落ちた所のすぐ手前の区間のはじめ
  function respawnX(world, x) {
    let best = world.checkpoints[0];
    for (const c of world.checkpoints) if (c <= x + 1) best = c;
    return best;
  }
  function surfaceY(world, x) {
    const tx = Math.floor(x + PW / 2);
    for (let ty = 0; ty < H; ty++) if (solidTile(world, tx, ty, 99)) return ty;
    return 10;
  }

  /* ── 1人ぶんの動き ──
   * inp: { l, r, jump, jumpPressed, actPressed }
   * ctx: { gates, boxes, plats, players(ほかの人), cam: {l, r} | null, door, holding(seat) }
   * 返り値: 投げる・置くときは { throw: true }
   */
  function stepPlayer(world, p, inp, dt, ctx) {
    const out = {};
    p.dx = 0; p.dy = 0;
    p.blink = Math.max(0, p.blink - dt);
    if (p.entered) {
      // クリアのあとは出ない（おしまいの札が出ている）
      if (inp.actPressed && !world.clear) exitDoor(world, p, ctx.door);
      return out;
    }
    const x0 = p.x;
    const y0 = p.y;
    const solids = solidsFor(p.seat, ctx);
    const tops = topsFor(ctx, p.seat);
    depenetrate(p, solids);
    unstick(world, p);

    // 乗っているものといっしょに動く
    const carrier = carryOf(p.ground, ctx);
    if (carrier && (carrier.dx || carrier.dy)) {
      moveX(p, carrier.dx, world, p.seat, solids);
      if (carrier.dy) moveY(p, carrier.dy, world, p.seat, solids, null);
    }

    const dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    p.inDir = dir;
    if (dir) p.face = dir;
    p.vx = dir * SPEED;
    // 風: ひとりだと押しもどされる。人と重なっている・箱のかげにいる間は、少しゆっくり歩けるだけ
    const wd = windOn(world, p, ctx);
    p.wind = 0;
    if (wd) {
      if (wd.shelter) p.vx = dir * SPEED * (1 - (1 - WIND_SLOW) * wd.f);
      else {
        const blown = dir > 0 ? -WIND_BACK : dir < 0 ? -WIND_RUN : -WIND_IDLE;
        p.vx += (blown - p.vx) * wd.f;
        p.wind = wd.f;
      }
    }
    p.coyote = p.ground ? 0.08 : Math.max(0, p.coyote - dt);
    p.jumpBuf = inp.jumpPressed ? 0.12 : Math.max(0, p.jumpBuf - dt);
    const holdKind = ctx.holding ? ctx.holding(p.seat) : null;
    // ボールと運べるブロックは、持っている間ジャンプできない
    const canJump = holdKind !== 'ball' && holdKind !== 'block' && (p.coyote > 0 || p.ropeTaut);
    if (p.jumpBuf > 0 && canJump) {
      p.vy = -JUMP_V;
      p.jumpBuf = 0;
      p.coyote = 0;
      p.ground = null;
    }
    if (!inp.jump && !p.boost && p.vy < -JUMP_V * 0.45) p.vy = -JUMP_V * 0.45;
    if (p.vy >= 0) p.boost = false;
    p.vy = Math.min(MAX_FALL, p.vy + GRAV * dt);
    p.ropeTaut = false;

    // 横
    const bx = p.x;
    moveX(p, p.vx * dt, world, p.seat, solids);
    if (ctx.cam) {
      if (p.x < ctx.cam.l && p.x < bx) p.x = Math.max(p.x, Math.min(bx, ctx.cam.l));
      if (p.x + PW > ctx.cam.r && p.x > bx) p.x = Math.min(p.x, Math.max(bx, ctx.cam.r - PW));
    }
    // 縦
    const r = moveY(p, p.vy * dt, world, p.seat, solids, tops);
    if (r.land) { p.vy = 0; p.ground = r.land; } else { p.ground = null; if (r.bump) p.vy = Math.max(0, p.vy); }
    // ばね: 床のばねの上に立つと、高く跳ぶ（ジャンプのキーをはなしても、低くならない）
    if (r.land === 't' && onSpring(world, p)) { p.vy = -SPRING_V; p.ground = null; p.coyote = 0; p.boost = true; }
    // 人・動く床・箱の上では、乗っているものからの横の位置も書く（受けた側は、描いている乗りものの上に乗せる）
    if (p.ground && 'spb'.includes(p.ground[0])) {
      const q = carryOf(p.ground, ctx);
      p.rx = q ? p.x - q.x : 0;
    }

    if (world.rope) ropeFix(world, p, ctx, solids);

    // 光のセンサーにふれたら、手前の区間のはじめに戻る（頭の上のブロックで止まった光の下は通れる）
    for (const bm of world.beams) {
      if (p.x < bm.x && p.x + PW > bm.x && p.y < beamEnd(world, bm, ctx.players) - 0.05) { respawn(world, p); bm.flash = 0.5; break; }
    }
    // 落ちたら、手前の区間のはじめに戻る
    if (p.y > H + 1) respawn(world, p);

    // ゴールのとびら
    const d = ctx.door;
    if (d && !d.locked && overlap({ x: p.x, y: p.y, w: PW, h: PH }, d)) {
      p.entered = true;
      p.ground = null;
    }
    if (inp.actPressed && holdKind) out.throw = true;
    else if (inp.actPressed && pickable(world, p)) out.pick = true;

    p.dx = p.x - x0;
    p.dy = p.y - y0;
    return out;
  }

  // 風の中にいるか。{ f: 強さ（0〜1。はしは弱い）, shelter: とばされないか }。風の外は null
  // とばされない人: 人の頭に乗っている人・頭にだれかを乗せている人・箱の左のかげにいる人
  function windOn(world, p, ctx) {
    if (!world.winds.length) return null;
    const cx = p.x + PW / 2;
    const z = world.winds.find((q) => cx > q.x0 && cx < q.x1);
    if (!z) return null;
    const f = Math.max(0, Math.min(1, (cx - z.x0) / WIND_EDGE, (z.x1 - cx) / WIND_EDGE));
    const stacked = (p.ground && p.ground[0] === 's') || ctx.players.some((q) => q.seat !== p.seat && !q.entered && q.ground === 's' + p.seat);
    const shaded = ctx.boxes.some((b) => !b.holder && b.x >= p.x + PW - 0.3 && b.x - (p.x + PW) < WIND_SHADOW && p.y + PH > b.y + 0.1 && p.y < b.y + b.h - 0.1);
    return { f, shelter: stacked || shaded };
  }
  // 光のセンサーの光がとどく高さ。光の通り道に箱・運べるブロックがあれば、その上で止まる
  // （持っているブロックは、持っている人の頭の上にあるものとして見る）
  function beamEnd(world, bm, players) {
    let end = bm.y1;
    for (const b of world.boxes) {
      let bx = b.x, by = b.y;
      if (b.holder) {
        const q = findPlayer(players, b.holder);
        if (!q || q.entered) continue;
        bx = q.x + PW / 2 - b.w / 2; by = q.y - b.h - 0.02;
      }
      if (bm.x > bx && bm.x < bx + b.w && by < end) end = by;
    }
    return end;
  }

  function onSpring(world, p) {
    for (const sp of world.springs) {
      if (Math.abs(p.y + PH - sp.y) < 0.05 && p.x + PW > sp.x + 0.15 && p.x < sp.x + 0.85) return true;
    }
    // 床に置いてある、持ち運べるばね（だれかが「置く」で置いたものだけ。出てきたばね・落ちて戻ったばねは、乗っても跳ばない）
    for (const it of world.items) {
      if (it.kind !== 'spring' || it.holder || it.hidden || it.gone || !it.armed) continue;
      if (Math.abs(p.y + PH - (it.y + ITEM)) < 0.08 && p.x + PW > it.x + 0.1 && p.x < it.x + ITEM - 0.1) return true;
    }
    return false;
  }
  // 近くに「ひろう」で取れるばねがあれば、その番号（なければ -1）。何も持っていない人だけ
  function pickableIndex(world, p) {
    if (holdingOf(world, p.seat)) return -1;
    const r = { x: p.x - PICK_REACH, y: p.y - 0.2, w: PW + PICK_REACH * 2, h: PH + 0.4 };
    return world.items.findIndex((it) => it.kind === 'spring' && !it.holder && !it.hidden && !it.gone && overlap(it, r));
  }
  // 近くに「ひろう」で取れる運べるブロックがあれば、その番号（なければ -1）。足もとと同じ高さで、
  // だれも上に乗っていない・上にブロックが積まれていないものだけ
  function pickableBox(world, p, players) {
    if (holdingOf(world, p.seat)) return -1;
    const r = { x: p.x - PICK_REACH, y: p.y, w: PW + PICK_REACH * 2, h: PH };
    const feet = p.y + PH;
    return world.boxes.findIndex((b, i) => {
      if (!b.carry || b.holder || !(b.ground || b.rest) || Math.abs(b.y + b.h - feet) > 0.3 || !overlap(b, r)) return false;
      if ((players || world.players).some((q) => q.ground === 'b' + i && !q.entered)) return false;
      return !world.boxes.some((o) => o !== b && !o.holder && (o.ground || o.rest) === 'b' + i);
    });
  }
  const pickable = (world, p) => pickableIndex(world, p) >= 0 || pickableBox(world, p) >= 0;
  // ひろえるものの種類（ボタンの読み上げに使う）。ばねが先（pickItem と同じ順）
  const pickKind = (world, p) => (pickableIndex(world, p) >= 0 ? 'spring' : pickableBox(world, p) >= 0 ? 'block' : null);
  // 「ひろう」（ホスト・1台の画面が決める）。x, y はひろう人の位置
  function pickItem(world, seat, x, y) {
    const p = { seat, x, y };
    const k = pickableIndex(world, p);
    if (k >= 0) {
      const it = world.items[k];
      it.holder = seat;
      it.vx = 0; it.vy = 0;
      it.armed = false;
      return true;
    }
    const bi = pickableBox(world, p);
    if (bi < 0) return false;
    const b = world.boxes[bi];
    b.holder = seat;
    b.vx = 0; b.vy = 0; b.ground = null;
    return true;
  }
  // 運べるブロックを目の前に置く。足もとの高さに置けなければ、1つ上・2つ上（積んだブロックの上）をためす
  function placeBox(world, b, face, x, y) {
    // 立っている人の真ん中のマスの、となりのマス（体と少し重なったら、人のほうを押し出す）
    const tx = Math.floor(x + PW / 2) + (face > 0 ? 1 : -1);
    const ty = Math.round(y + PH) - 1;
    const others = world.boxes.filter((o) => o !== b && !o.holder);
    for (let lv = ty; lv >= ty - 2; lv--) {
      const r = { x: tx, y: lv, w: 1, h: 1 };
      if (solidTile(world, tx, lv, 0)) continue;
      if (others.some((o) => overlap(o, r))) continue;
      if (world.gates.some((g) => !g.open && overlap(gateRect(g), r))) continue;
      b.x = tx; b.y = lv; b.vx = 0; b.vy = 0; b.ground = null; b.holder = 0;
      return true;
    }
    return false;
  }

  // とびらから出る: とびらの左どなりの床に出す（とびらに重なったままだと、次のこまでまた入ってしまうため）
  function exitDoor(world, p, d) {
    p.entered = false;
    p.vx = 0; p.vy = 0; p.ground = null;
    if (!d) return;
    p.x = d.x - PW - 0.1;
    p.y = surfaceY(world, p.x + PW / 2) - PH;
    p.blink = 0.6;
  }

  // 通信が戻った人・読み込み直した人（2026-12-18 フィードバック）: 切れている間に、ほかの人がみんな先の区間へ進んでいたら、
  // いちばん後ろの人がいる区間のはじめへ出す（ひとりでは越えられない所の手前に残って、動けなくならないように。
  // その人が画面のはしをおさえて、ほかの人も先へ進めなくなる）。xs: ほかの人（いる人・とびらに入っていない人）の横の位置
  function catchUp(world, p, xs) {
    if (!p || p.entered || !xs.length) return false;
    const x = respawnX(world, Math.min(...xs));
    if (p.x >= x) return false;
    p.x = x;
    p.y = surfaceY(world, x) - PH - 1.5;
    p.vx = 0; p.vy = 0; p.ground = null; p.boost = false;
    p.blink = 1.2;
    return true;
  }

  function respawn(world, p) {
    const x = respawnX(world, p.x);
    p.x = x;
    p.y = surfaceY(world, x) - PH - 1.5;
    p.vx = 0; p.vy = 0; p.ground = null; p.boost = false;
    p.blink = 1.2;
  }

  // ひも: となりの番号の人から ROPE_LEN より遠くへは行けない
  function ropeFix(world, p, ctx, solids) {
    const e = { x: p.x, y: p.y, w: PW, h: PH };
    for (const s of [p.seat - 1, p.seat + 1]) {
      if (!ropeLinked(world.n, p.seat, s)) continue;
      const q = findPlayer(ctx.players, s);
      if (!q || q.entered) continue;
      const cx = p.x + PW / 2;
      const cy = p.y + PH / 2;
      const qx = q.x + PW / 2;
      const qy = q.y + PH / 2;
      const d = Math.hypot(qx - cx, qy - cy);
      if (d <= ROPE_LEN) continue;
      const k = (d - ROPE_LEN) / d;
      const mx = (qx - cx) * k;
      const my = (qy - cy) * k;
      e.x = p.x; e.y = p.y;
      moveX(e, mx, world, p.seat, solids);
      moveY(e, my, world, p.seat, solids, null);
      p.x = e.x; p.y = e.y;
      if ((mx > 0 && p.vx < 0) || (mx < 0 && p.vx > 0)) p.vx = 0;
      if (my < 0 && p.vy > 0) { p.vy = 0; if (qy < cy - 0.5) p.ropeTaut = true; }
    }
  }

  /* ── 箱・床・とびら・カギ・ボール（1人目の端末だけが動かす）──
   * players: 全員（自分は本当の位置、ほかの人は描く位置）
   */
  function rootOf(ref, players, depth) {
    if (!ref || depth > MAX_PLAYERS) return ref;
    if (ref[0] === 's') {
      const q = findPlayer(players, +ref.slice(1));
      return q && !q.entered ? rootOf(q.ground, players, depth + 1) : null;
    }
    return ref;
  }

  function stepObjects(world, dt, players) {
    const ctx = { gates: world.gates, boxes: world.boxes, plats: world.plats, players };
    const live = players.filter((q) => !q.entered);

    // 乗っている重さ
    const weight = world.plats.map(() => 0);
    for (const q of live) {
      const r = rootOf(q.ground, players, 0);
      if (r && r[0] === 'p') weight[+r.slice(1)] += 1;
    }
    // 箱の重さは、押すのに要る人数（シーソーの重い箱は2）
    world.boxes.forEach((b) => { if (b.ground && b.ground[0] === 'p') weight[+b.ground.slice(1)] += b.need; });
    // 細い橋では、橋の上の箱に乗っている人も数える
    for (const q of live) {
      const r = rootOf(q.ground, players, 0);
      if (!r || r[0] !== 'b') continue;
      const bx = world.boxes[+r.slice(1)];
      if (bx && bx.ground && bx.ground[0] === 'p' && world.plats[+bx.ground.slice(1)].cap) weight[+bx.ground.slice(1)] += 1;
    }

    // 動く床
    world.plats.forEach((p, i) => {
      p.riders = weight[i];
      if (p.seesaw >= 0) return;
      if (p.sw) {
        // つるべの床: 同じしるしの板のどれかに人が乗っている間、上へ。だれもいなければ下へ
        const on = world.switches.some((s) => s.letter === p.sw && s.on);
        const ty = on ? p.by : p.ay;
        const d = ty - p.y;
        const oy = p.y;
        p.y += Math.sign(d) * Math.min(Math.abs(d), PLAT_SPEED * dt);
        p.dx = 0; p.dy = p.y - oy;
        return;
      }
      if (p.cap) {
        // 沈みきったら、少しの間そのまま（ほかの人の画面は少し遅れて動くので、先に落ちた人で人数がへっても、
        // 遅れている人がいっしょに落ちるまで戻らない。2026-11-19 ルームの2ブラウザ確認で、参加者だけ残った）
        if (p.y >= H && p.riders > p.cap) p.sunk = SUNK_WAIT; // 画面の下まで沈んだら（乗っている人は、底に着く前に落ちはじめる）
        else p.sunk = Math.max(0, (p.sunk || 0) - dt);
        const over = p.riders > p.cap || p.sunk > 0;
        const ty = over ? SINK_BOTTOM : p.ay;
        const d = ty - p.y;
        const oy = p.y;
        p.y += Math.sign(d) * Math.min(Math.abs(d), (over ? SINK_SPEED : RISE_SPEED) * dt);
        p.dx = 0; p.dy = p.y - oy;
        return;
      }
      // 人数がそろったら向こうへ。へっても少し待ってから戻る（おりる間に下がらないように）
      if (p.riders >= platNeed(p, players)) p.hold = PLAT_WAIT; else p.hold = Math.max(0, (p.hold || 0) - dt);
      const toB = p.hold > 0;
      const tx = toB ? p.bx : p.ax;
      const ty = toB ? p.by : p.ay;
      const dx = tx - p.x;
      const dy = ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, PLAT_SPEED * dt);
      const ox = p.x, oy = p.y;
      if (d > EPS) { p.x += dx / d * step; p.y += dy / d * step; }
      p.dx = p.x - ox; p.dy = p.y - oy;
    });
    // シーソー
    for (const s of world.seesaws) {
      const L = world.plats[s.left];
      const R = world.plats[s.right];
      s.wl = L.riders; s.wr = R.riders;
      const target = Math.max(-SEESAW_MAX, Math.min(SEESAW_MAX, (s.wl - s.wr) * SEESAW_UNIT));
      const d = target - s.off;
      s.off += Math.sign(d) * Math.min(Math.abs(d), SEESAW_SPEED * dt);
      const ly = L.y, ry = R.y;
      L.y = s.rest + s.off; R.y = s.rest - s.off;
      L.dx = 0; R.dx = 0; L.dy = L.y - ly; R.dy = R.y - ry;
    }

    // 箱
    world.boxes.forEach((b, i) => {
      const ox = b.x, oy = b.y;
      // 運べるブロック: 持っている人の頭の上。持っている人がとびらに入ったら、はじめの場所へもどす
      if (b.holder) {
        const q = findPlayer(players, b.holder);
        if (!q || q.entered) { b.holder = 0; b.x = b.x0; b.y = b.y0; b.vy = 0; b.ground = null; }
        else { b.x = q.x + PW / 2 - b.w / 2; b.y = q.y - b.h - 0.02; b.vy = 0; b.ground = null; }
        b.dx = b.x - ox; b.dy = b.y - oy;
        return;
      }
      // 押している人: 箱の横で、箱へ向かって進もうとしている人。
      // 動きだしたあとは、少し後ろにいる人も数える（ほかのウィンドウの人は、遅れたぶん後ろに見えるため）
      let push = 0, sum = 0;
      const reach = b.vx ? PUSH_REACH_MOVING : PUSH_REACH;
      for (const q of live) {
        if (!q.ground || !q.inDir) continue;
        const e = { x: q.x, y: q.y, w: PW, h: PH };
        if (!(e.y < b.y + b.h - 0.1 && e.y + e.h > b.y + 0.1)) continue;
        if (q.inDir > 0 && e.x + PW <= b.x + 0.15 && b.x - (e.x + PW) < reach) { push++; sum++; }
        if (q.inDir < 0 && e.x >= b.x + b.w - 0.15 && e.x - (b.x + b.w) < reach) { push++; sum--; }
      }
      b.pushers = push;
      b.vx = push >= b.need && sum !== 0 && b.ground ? Math.sign(sum) * BOX_SPEED : 0;
      const solids = solidsFor(0, ctx, i);
      const carrier = carryOf(b.ground, ctx);
      if (carrier && (carrier.dx || carrier.dy)) {
        moveX(b, carrier.dx, world, 0, solids);
        if (carrier.dy) moveY(b, carrier.dy, world, 0, solids, null);
      }
      moveX(b, b.vx * dt, world, 0, solids);
      b.vy = Math.min(MAX_FALL, b.vy + GRAV * dt);
      const r = moveY(b, b.vy * dt, world, 0, solids, topsFor(ctx, null));
      if (r.land) { b.vy = 0; b.ground = r.land; } else b.ground = null;
      if (b.y > H + 1) { b.x = b.x0; b.y = b.y0; b.vy = 0; b.ground = null; }
      b.dx = b.x - ox; b.dy = b.y - oy;
    });

    // スイッチ
    for (const s of world.switches) {
      const plate = { x: s.x + 0.15, w: 0.7 };
      const top = s.y + 1;
      const pressed = (e) => e.y + e.h > top - 0.3 && e.y + e.h < top + 0.05 && e.x < plate.x + plate.w && e.x + e.w > plate.x;
      // 番号のスイッチは、その番号の人だけ（箱ではおさえられない）
      s.on = live.some((q) => (!s.seatN || q.seat === s.seatN) && pressed({ x: q.x, y: q.y, w: PW, h: PH })) || (!s.seatN && world.boxes.some((b) => !b.holder && pressed(b)));
      // 切りかえスイッチ: ふんだ（おさえていない → おさえた）ときに、出ている色を入れかえる
      if (s.toggle) { if (s.on && !s.was) world.tog = world.tog ? 0 : 1; s.was = s.on; }
    }

    // しかけブロック: 乗っている人数（人の上に乗っている人も数える）がそろうと開いて、ばねが出る
    world.blocks.forEach((k, bi) => {
      if (k.open) return;
      const on = (q) => Math.abs(q.y + PH - k.y) < 0.05 && q.x + PW > k.x + 0.05 && q.x < k.x + k.w - 0.05;
      const bottom = (q) => { let c = q; for (let d = 0; d <= MAX_PLAYERS && c && c.ground && c.ground[0] === 's'; d++) c = findPlayer(players, +c.ground.slice(1)); return c; };
      k.riders = live.filter((q) => { const b = bottom(q); return b && !b.entered && on(b); }).length;
      if (k.riders >= k.need) {
        k.open = true;
        let c = -1;
        for (let i = 0; i < world.items.length; i++) if (world.items[i].kind === 'spring' && world.items[i].hidden && c < 0 && Math.abs(world.items[i].x0 - (k.x + 0.7)) < 0.5) c = i;
        const it = world.items[c];
        if (it) { it.hidden = false; it.x = it.x0; it.y = it.y0; it.vx = 0; it.vy = -6; }
      }
    });

    // 玉入れ: はじめのボールをだれかが持ったら、時間をはかりはじめる。時間になったら終わり
    const tm = world.tama;
    if (tm) {
      if (tm.state === 0 && world.items.some((it) => it.kind === 'ball' && it.holder)) tm.state = 1;
      if (tm.state === 1) { tm.left -= dt; if (tm.left <= 0) { tm.left = 0; tm.state = 2; } }
    }

    // カギ・ボール・ばね
    const holding = {};
    world.items.forEach((it, i) => { if (!it.gone && it.holder) holding[it.holder] = i; });
    // 運べるブロックを持っている人も、カギなどはひろわない（両方は持てない）
    world.boxes.forEach((b) => { if (b.holder && holding[b.holder] == null) holding[b.holder] = -1; });
    world.items.forEach((it) => {
      if (it.gone || it.hooped || it.hidden) return;
      for (const k of Object.keys(it.cool)) { it.cool[k] -= dt; if (it.cool[k] <= 0) delete it.cool[k]; }
      if (it.holder) {
        const q = findPlayer(players, it.holder);
        if (!q) { it.holder = 0; return; }
        // 持っている人がいなくなった（通信が切れた・退出した）: その場に落とす。残った人がみんな先の区間にいるときは、
        // うしろへ戻れないので、いちばん後ろの人がいる区間のはじめに置く
        if (q.absent) {
          delete holding[it.holder];
          it.holder = 0;
          it.vx = 0; it.vy = 0; it.armed = false;
          const xs = live.filter((o) => !o.absent).map((o) => o.x);
          const back = xs.length ? respawnX(world, Math.min(...xs)) : it.x;
          if (it.x < back) { it.x = back; it.y = surfaceY(world, back) - ITEM - 0.5; }
          return;
        }
        // ランプを持ったままとびらに入ったら、とびらの左に置いていく（ほかの人が暗いままにならないように）
        // （away: ホストが読み込み直した直後など、位置がまだ届いていないだけの人は、とびらに入ったのではない）
        if (it.kind === 'lamp' && q.entered && !q.away && world.door) {
          delete holding[it.holder];
          it.holder = 0;
          it.x = world.door.x - 1.2; it.y = surfaceY(world, it.x) - ITEM; it.vx = 0; it.vy = 0;
          return;
        }
        it.x = q.x + PW / 2 - ITEM / 2;
        it.y = q.y - ITEM - 0.02;
        // カギを持ってとびらにふれると開く
        const d = world.door;
        if (it.kind === 'key' && d && d.locked && overlap({ x: q.x, y: q.y, w: PW, h: PH }, d)) {
          d.locked = false;
          it.gone = true;
          delete holding[it.holder];
          it.holder = 0;
        }
        return;
      }
      // 閉じたとびらはカギ・ボールも通さない（開いたとびらは通す）
      const blocks = [];
      for (const g of world.gates) if (!g.open) blocks.push(gateRect(g));
      world.boxes.forEach((b) => blocks.push(b));
      it.vy = Math.min(MAX_FALL, it.vy + GRAV * dt);
      const hx = moveX(it, it.vx * dt, world, -1, blocks);
      if (hx) it.vx = -it.vx * 0.4;
      const vyBefore = it.vy;
      const r = moveY(it, it.vy * dt, world, -1, blocks, topsFor(ctx, null));
      if (r.land) {
        it.vy = vyBefore > 4 ? -vyBefore * 0.3 : 0;
        it.vx *= 0.8;
        if (Math.abs(it.vx) < 0.05) it.vx = 0;
      } else if (r.bump) it.vy = Math.abs(it.vy) * 0.3;
      if (it.y > H + 1) {
        // ランプは、落ちた所の手前の区間のはじめに（はじめの場所まで戻ると、暗い中を取りに行けない）
        if (it.kind === 'lamp') { it.x = respawnX(world, it.x); it.y = surfaceY(world, it.x) - ITEM - 0.5; }
        else { it.x = it.x0; it.y = it.y0; }
        it.vx = 0; it.vy = 0; it.armed = false;
      }
      // かご: ふちより上から落ちてきたときだけ入る
      if (it.kind === 'ball' && vyBefore > 0) {
        const cx = it.x + ITEM / 2;
        const cy = it.y + ITEM / 2;
        const py = cy - vyBefore * dt;
        for (const h of world.hoops) {
          if (h.done || !(cx > h.x && cx < h.x + h.w && py < h.y && cy >= h.y)) continue;
          // 玉入れのかご: 数えて、ボールははじめの場所の上からもどす（時間が終わったあとは数えない）
          if (h.count) {
            if (tm && tm.state !== 2) { tm.count++; tm.state = 1; }
            it.x = it.x0; it.y = it.y0 - 2; it.vx = 0; it.vy = 0;
            break;
          }
          h.done = true;
          it.hooped = true;
          it.x = h.x + h.w / 2 - ITEM / 2;
          it.y = h.y + h.h - ITEM;
        }
      }
      if (it.hooped) return;
      // ひろう（ばねは「ひろう」の操作で取る。歩いて乗ると、ひろわずに跳ぶ）
      if (it.kind === 'spring') return;
      for (const q of live) {
        if (holding[q.seat] != null || it.cool[q.seat] > 0) continue;
        if (overlap(it, { x: q.x, y: q.y - 0.1, w: PW, h: PH + 0.1 })) {
          it.holder = q.seat;
          it.vx = 0; it.vy = 0;
          holding[q.seat] = world.items.indexOf(it);
          break;
        }
      }
    });

    // とびら
    for (const g of world.gates) {
      // all: 同じしるしのスイッチが全部おさえられたとき。latch: 一度開いたら、ずっと開いたまま
      const mine = world.switches.filter((s) => s.letter === g.letter);
      let want = (g.all ? mine.length > 0 && mine.every((s) => s.on) : mine.some((s) => s.on)) || world.hoops.some((h) => h.letter === g.letter && h.done);
      if (g.latch && want) g.latched = true;
      if (g.latched) want = true;
      const r = gateRect(g);
      const blocked = live.some((q) => overlap({ x: q.x, y: q.y, w: PW, h: PH }, r)) || world.boxes.some((b) => overlap(b, r));
      g.open = want || (g.open && blocked);
      g.anim += (g.open ? 1 : -1) * dt * 5;
      g.anim = Math.max(0, Math.min(1, g.anim));
    }

    // クリア: いる人がみんなとびらに入った（ルームからいなくなった人 absent は数えない）。
    // 一度クリアしたら、このステージの間はクリアのまま（切れていた人が戻っても、おしまいの札を消さない）
    world.clear = world.clear || players.length === world.n && players.some((q) => !q.absent) && players.every((q) => q.absent || (q.entered && !q.away));
    // 玉入れは、時間になったら終わり（とびらはない）
    if (tm) world.clear = tm.state === 2;
  }

  function holdingOf(world, seat) {
    for (const it of world.items) if (!it.gone && it.holder === seat) return it.kind;
    for (const b of world.boxes) if (b.holder === seat) return 'block';
    return null;
  }

  // 投げる（ボール）・そっと投げる（カギ）。x, y, face は投げた人の位置
  function throwItem(world, seat, face, x, y) {
    const b = world.boxes.find((o) => o.holder === seat);
    if (b) return placeBox(world, b, face, x, y);
    for (const it of world.items) {
      if (it.gone || it.holder !== seat) continue;
      it.holder = 0;
      it.cool[seat] = 0.4;
      // ばねは、目の前の足もとに置く
      if (it.kind === 'spring') {
        it.x = x + PW / 2 - ITEM / 2 + face * 0.9;
        it.y = y + PH - ITEM - 0.05;
        it.vx = 0; it.vy = 0;
        it.armed = true;
        return true;
      }
      const t = THROW[it.kind];
      it.x = x + PW / 2 - ITEM / 2;
      it.y = y - ITEM - 0.02;
      it.vx = face * t.vx;
      it.vy = t.vy;
      return true;
    }
    return false;
  }

  // 画面に映すところ（全員の真ん中）
  function camLeft(world, players) {
    const live = players.filter((q) => !q.entered);
    if (!live.length) return null;
    const mid = live.reduce((a, q) => a + q.x + PW / 2, 0) / live.length;
    return Math.max(0, Math.min(world.W - VIEW, mid - VIEW / 2));
  }

  // 1台の画面でみんなを動かすときの1こま
  function stepLocal(world, inputs, dt) {
    stepObjects(world, dt, world.players);
    const l = camLeft(world, world.players);
    const cam = l == null ? null : { l, r: l + VIEW };
    const order = world.players.slice().sort((a, b) => (b.y + PH) - (a.y + PH));
    const ctx = {
      gates: world.gates, boxes: world.boxes, plats: world.plats, players: world.players,
      cam, door: world.door, holding: (s) => holdingOf(world, s),
    };
    for (const p of order) {
      const o = stepPlayer(world, p, inputs[p.seat - 1] || {}, dt, ctx);
      if (o.throw) throwItem(world, p.seat, p.face, p.x, p.y);
      if (o.pick) pickItem(world, p.seat, p.x, p.y);
    }
  }


  /* ── ルームに置く形 ──
   * 人: [x, y, 向き, 乗っているもの, 押している向き, とびらに入った(0/1), 頭の上での横の位置]
   * ワールド（ホストが書く）: 箱・床・カギとボール・とびら・スイッチ・かご・ゴールのカギ・クリア
   */
  const r2 = (v) => Math.round(v * 100) / 100;
  // 1つの文字列にまとめて書く（配列より短く、通信量が少ない）。例 "12.3,9.1,1,0,0,0"
  function encodePlayer(p) {
    const out = [r2(p.x), r2(p.y), p.face < 0 ? -1 : 1, p.ground || 0, p.inDir || 0, p.entered ? 1 : 0];
    if (p.ground && 'spb'.includes(p.ground[0])) out.push(r2(p.rx));
    return out.join(',');
  }
  // こわれた値は null（前の版が書いた配列も読む）
  function decodePlayer(raw) {
    const v = typeof raw === 'string' ? raw.split(',').map((x, k) => (k === 3 ? x : Number(x))) : raw;
    if (!Array.isArray(v) || v.length < 6) return null;
    const x = Number(v[0]);
    const y = Number(v[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const g = typeof v[3] === 'string' && /^(t|g|[pbs]\d+)$/.test(v[3]) ? v[3] : null;
    return { x, y, face: v[2] < 0 ? -1 : 1, ground: g, inDir: v[4] > 0 ? 1 : v[4] < 0 ? -1 : 0, entered: Number(v[5]) === 1, rx: Number(v[6]) || 0 };
  }
  function snapshot(world) {
    const out = {
      // 運べるブロックは、持ち主と、乗っている所（参加者の画面の「ひろう」に使う。参加者は箱の動きを計算しないため）
      b: world.boxes.map((b) => (b.carry ? [r2(b.x), r2(b.y), b.holder, b.ground || 0] : [r2(b.x), r2(b.y)])),
      p: world.plats.map((p) => [r2(p.x), r2(p.y), p.riders]),
      i: world.items.map((it) => [r2(it.x), r2(it.y), it.holder, it.hooped ? 1 : 0, it.gone ? 1 : 0, it.hidden ? 1 : 0, it.armed ? 1 : 0]),
      k: world.blocks.map((k) => (k.open ? 'o' : String(Math.min(9, k.riders)))).join('') || '-',
      g: world.gates.map((g) => (g.open ? 1 : 0)).join('') || '-',
      s: world.switches.map((s) => (s.on ? 1 : 0)).join('') || '-',
      h: world.hoops.map((h) => (h.done ? 1 : 0)).join('') || '-',
      d: world.door && world.door.locked ? 1 : 0,
      c: world.clear ? 1 : 0,
      t: world.tog ? 1 : 0,
    };
    // 玉入れ: [ようす, のこりの秒（切り上げ）, 入った数]
    if (world.tama) out.m = [world.tama.state, Math.ceil(world.tama.left), world.tama.count];
    return out;
  }
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const listOf = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
  // とびら・スイッチなどの印と、カギ・ボールの持ち主を当てる（位置は positions のときだけ）
  function applySnapshot(world, w, positions) {
    if (!w || typeof w !== 'object') return;
    const bs = listOf(w.b), ps = listOf(w.p), is = listOf(w.i);
    const bit = (str, k) => typeof str === 'string' && str[k] === '1';
    world.gates.forEach((g, k) => { g.open = bit(w.g, k); });
    world.switches.forEach((s, k) => { s.on = bit(w.s, k); });
    world.hoops.forEach((h, k) => { h.done = bit(w.h, k); });
    world.blocks.forEach((b, k) => {
      const ch = typeof w.k === 'string' ? w.k[k] : null;
      if (ch === 'o') b.open = true; else if (ch && ch >= '0' && ch <= '9') { b.open = false; b.riders = +ch; }
    });
    if (world.door) world.door.locked = w.d === 1;
    world.clear = w.c === 1;
    world.tog = w.t === 1 ? 1 : 0;
    if (world.tama) {
      const m = listOf(w.m);
      if (m.length >= 3) {
        const st = Math.trunc(num(m[0], 0));
        world.tama.state = st === 1 || st === 2 ? st : 0;
        world.tama.left = Math.max(0, Math.min(TAMA_SEC, num(m[1], TAMA_SEC)));
        world.tama.count = Math.max(0, Math.trunc(num(m[2], 0)));
      }
    }
    world.boxes.forEach((b, k) => {
      if (!b.carry) return;
      const v = listOf(bs[k]);
      const holder = Math.trunc(num(v[2], 0));
      b.holder = holder >= 1 && holder <= world.n ? holder : 0;
      // 参加者の画面だけ、ホストの見た「乗っている所」を覚える（ホストの読み込み直しでは、自分で計算しなおす）
      b.rest = !positions && typeof v[3] === 'string' ? v[3] : null;
    });
    world.items.forEach((it, k) => {
      const v = listOf(is[k]);
      if (v.length < 5) return;
      const holder = Math.trunc(num(v[2], 0));
      it.holder = holder >= 1 && holder <= world.n ? holder : 0;
      it.hooped = v[3] === 1; it.gone = v[4] === 1; it.hidden = v[5] === 1; it.armed = v[6] === 1;
      if (positions) { it.x = num(v[0], it.x); it.y = num(v[1], it.y); it.vx = 0; it.vy = 0; }
    });
    world.plats.forEach((p, k) => {
      const v = listOf(ps[k]);
      if (v.length < 2) return;
      p.riders = Math.max(0, Math.trunc(num(v[2], 0)));
      if (positions) { p.x = num(v[0], p.x); p.y = num(v[1], p.y); }
    });
    if (positions) {
      world.boxes.forEach((b, k) => { const v = listOf(bs[k]); if (v.length >= 2) { b.x = num(v[0], b.x); b.y = num(v[1], b.y); b.vy = 0; b.ground = null; } });
      for (const s of world.switches) if (s.toggle) s.was = s.on;
      for (const s of world.seesaws) s.off = world.plats[s.left].y - s.rest;
      for (const g of world.gates) { g.anim = g.open ? 1 : 0; if (g.latch) g.latched = g.open; }
    }
  }

  const api = {
    H, VIEW, PW, PH, ITEM, ROPE_LEN, JUMP_H, GRAV, JUMP_V, SPEED, SPRING_H,
    STAGES, RANDOM_LEN, randomParts, stageParts, buildStage, createWorld, makePlayer, stepPlayer, stepObjects, stepLocal,
    throwItem, pickItem, pickable, pickKind, holdingOf, camLeft, mapSeat, solidTile, respawnX, surfaceY, catchUp, gateRect, rootOf,
    encodePlayer, decodePlayer, snapshot, applySnapshot, windOn, beamEnd, TAMA_SEC, WIND_SHADOW, MIN_PLAYERS: 2, MAX_PLAYERS, ALL_CAP, ropeGroups, ropeLinked, platNeed,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NoriaiEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
