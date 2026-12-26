/* ちゃりんバトン
   ・ルーム: Realtime Database。対戦する1〜6人がそれぞれの端末で答え、ほかの参加者は観戦する（勝ち残り。2人なら1対1。1人なら時計が0になるまで数えつづけ、正解の数が点数）
   ・1台の画面: このタブだけで遊ぶ（答えた金額を入れるのは画面を動かす人。通信しない）
   ・いっしょに数える: 時間なし・勝ち負けなし（通信しない）
   ・みんなにみせる画面（?watch=）: 見るだけ。ルームに書き込まない
   ルール（小銭の作り方・持ち時間・番の進め方）は engine.js。 */
const E = window.CharinEngine;

const MAX_PROXIES = 4;       // 端末なしの参加者（ホストが代わりに金額を入れる）
const MIN_SEATS = E.MIN_PLAYERS; // 参加している人みんなが対戦する（1〜6人。参加した順に答える。1人ならひとりで数えつづける）
const MAX_SEATS = E.MAX_PLAYERS;
const orderLabel = (i) => (i + 1) + '番目';
const TIMES = [30, 45, 60, 90, 120, 180];
const MAXES = [4, 5, 6, 8];
const ARRANGES = { scatter: 'ばらばら', sort: 'そろえる（大きい順）', move: 'うごく' };
// まぜる: 番でない人が、番の人の小銭をならべなおせる（ひとり何回まで。0 はなし）
const JAMS = { 0: 'なし', [E.JAM_MAX]: 'あり（ひとり' + E.JAM_MAX + '回まで）' };
const MOVE_MIN = 12;         // うごく小銭の速さ（トレーの目盛り／秒）
const MOVE_MAX = 22;
const FIRSTS = { random: 'くじで決める', top: 'いちばん上の人から' };
const KIND_LABEL = { all: 'ぜんぶ（6種類）', three: '1・10・100円だけ' };
// 持ち時間と小銭の種類はみんな同じ。hostPlays はホストも対戦するか（外すとホストは進行だけ）
const DEFAULT_SET = { time: 45, kinds: 'all', maxCoins: 5, arrange: 'scatter', first: 'random', hostPlays: true, jam: 0 };
const PHASES = ['ready', 'play', 'reveal', 'pass', 'out', 'over'];
const LOW_MS = 10000;        // 番の人の残りが10秒を切ったら札を赤くする（音は鳴らさない）
const CLOCK_MS = 200;
const RETRY_MS = 700;        // 時間で進める書き込みが通らなかったときに、もう一度ためすまで
const NG_SHOW_MS = 1600;
const INPUT_MAX = 5;

const { authReady, db } = RoomkRTDB.initFirebase(firebase);
const DB_PREFIX = 'charinbaton_rooms';
const SESSION_KEY = 'charinbaton_session';
const LOCAL_KEY = 'charinbaton_local';
const PAD_KEY = 'charinbaton_pad';
const ORPHAN_TTL_MS = 2 * 60 * 1000;
const PRESENCE_RETRY_MS = 3000;
const TX_RETRY_MAX = 3;
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const STATUS = { WAITING: 'waiting', PLAY: 'play' };
const DEFAULT_TITLE = document.title;
// マウスのある端末（PC）。キーボードで打てるので、画面の数字ボタンははじめは出さない
const PC_MQ = window.matchMedia('(hover: hover) and (pointer: fine)');

// 硬貨の見た目（本物の図柄は描かない。色・穴・大きさ・金額の数字だけ）
const LOOK = {
  1: { fill: '#E6E9EC', edge: '#8E98A1', ink: '#1A1A1A' },
  5: { fill: '#D8B24A', edge: '#94701A', ink: '#1A1A1A' },
  10: { fill: '#B86A3E', edge: '#73391A', ink: '#FFFFFF' },
  50: { fill: '#CFD5DA', edge: '#7D8790', ink: '#1A1A1A' },
  100: { fill: '#BFC6CD', edge: '#6F7983', ink: '#1A1A1A' },
  500: { fill: '#D9BC55', edge: '#8F6F16', ink: '#1A1A1A', rim: '#ECDDA6' },
};
const TRAY_BG = '#24506F';

const state = {
  role: null,          // 'host' | 'guest' | 'spectator'（みんなにみせる画面）| 'local'（1台の画面）| 'count'（いっしょに数える）
  nickname: null,
  roomCode: null,
  roomRef: null,
  room: null,
  joinedAt: null,
  currentScreen: null,
  timerInterval: null,
  orphanTimer: null,
  connectedRef: null,
  connectedCallback: null,
  roomCallback: null,
  isConnected: false,
  presenceDirty: false,
  presenceAt: 0,
  leaving: false,
  busy: false,
  answering: false,    // 正解・パスを送っている途中（二度押しよけ。ほかの操作の busy とは分ける）
  jamming: false,      // 「まぜる」を送っている途中
  mixSeen: '',         // 最後に出した小銭のならべなおしの回数（ならべなおしたときだけトレーをゆらす）
  watchTimer: null,
  // 端末の中だけで持つ状態
  local: null,         // 1台の画面の対決 { duel, savedAt }
  localSet: null,      // 1台の画面の準備中の設定（小銭の出し方）
  localPlayers: null,  // 1台の画面の対戦する人 [{ name, time, kinds }]（2〜6人）
  input: '',           // 入れている途中の金額（ほかの端末には送らない）
  ngUntil: 0,
  renderSig: null,
  tickKey: null,       // 時間で進める書き込みを、同じ場面で二度送らないための印
  savedAt: 0,
  clockTimer: null,
  showPad: false,
  count: { n: 3, kinds: 'all', arrange: 'scatter', problem: null, shown: false },
};
const $ = (id) => document.getElementById(id);

/* ── 共通 ── */
function showScreen(id) {
  // かくれる画面の入力欄にカーソルが残ると、数字キーがそちらに入ってしまうので外す
  const act = document.activeElement;
  if (act && act !== document.body && !act.closest('#screen-' + id)) act.blur();
  document.querySelectorAll('.cb-screen').forEach((node) => node.classList.remove('active'));
  $('screen-' + id).classList.add('active');
  state.currentScreen = id;
  const inApp = id === 'waiting' || id === 'game';
  $('appBar').hidden = !inApp;
  $('roomBar').hidden = !inApp || !state.roomRef;
  window.scrollTo(0, 0);
}

function setError(id, message) {
  const node = $(id);
  node.textContent = message || '';
  node.hidden = !message;
}

function toast(message, error = true) {
  RoomkRTDB.showToast(message, error);
}

function validNickname(value) {
  if (!value) return '名前を入れてね';
  if (value.length > 8) return '名前は8文字までだよ';
  if (/[.#$/[\]\u0000-\u001f\u007f]/.test(value)) return '名前に使えない文字があるよ';
  return '';
}

function currentUid() {
  return firebase.auth().currentUser?.uid || null;
}

function serverTimestamp() {
  return firebase.database.ServerValue.TIMESTAMP;
}

function makeElement(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = String(value);
  return node;
}

function msIcon(name, className) {
  const node = makeElement('span', 'material-symbols-rounded' + (className ? ' ' + className : ''), name);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return Object.values(value);
  return [];
}

const yen = (n) => Number(n).toLocaleString('ja-JP') + '円';
const secs = (ms) => Math.ceil(ms / 1000);
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/* ── 設定 ── */
function normSet(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    time: TIMES.includes(s.time) ? s.time : DEFAULT_SET.time,
    kinds: E.KINDS[s.kinds] ? s.kinds : DEFAULT_SET.kinds,
    maxCoins: MAXES.includes(s.maxCoins) ? s.maxCoins : DEFAULT_SET.maxCoins,
    arrange: ARRANGES[s.arrange] ? s.arrange : DEFAULT_SET.arrange,
    first: FIRSTS[s.first] ? s.first : DEFAULT_SET.first,
    hostPlays: typeof s.hostPlays === 'boolean' ? s.hostPlays : DEFAULT_SET.hostPlays,
    jam: JAMS[s.jam] ? Number(s.jam) : DEFAULT_SET.jam,
  };
}

function settingSummary(set) {
  return '持ち時間 ' + set.time + '秒・小銭は' + KIND_LABEL[set.kinds] + '・2枚から' + set.maxCoins + '枚まで増える・ならべ方は' + ARRANGES[set.arrange] + '・先に答える人は' + (set.first === 'random' ? 'くじで決める' : 'いちばん上の人') + (set.jam ? '・まぜるは' + JAMS[set.jam] : '');
}

// 対決のルールに渡す設定。names は答える順の名前、first は先に答える人の番号
function duelSettings(names, set, first) {
  return {
    players: names.map((name) => ({ name, time: set.time, kinds: set.kinds })),
    maxCoins: set.maxCoins,
    arrange: set.arrange,
    first,
    jam: set.jam,
  };
}
const firstOf = (set, n) => (set.first === 'random' ? Math.floor(Math.random() * n) : 0);

function selectField(labelText, id, options, value, onChange) {
  const wrap = makeElement('div', 'cb-field');
  const lab = makeElement('label', 'form-label', labelText);
  lab.htmlFor = id;
  const sel = makeElement('select', 'form-input cb-select');
  sel.id = id;
  options.forEach(([v, t]) => {
    const op = makeElement('option', '', t);
    op.value = String(v);
    sel.append(op);
  });
  sel.value = String(value);
  if (onChange) sel.addEventListener('change', () => onChange(sel.value));
  wrap.append(lab, sel);
  return wrap;
}
const timeOpts = TIMES.map((t) => [t, t + '秒']);
const kindOpts = Object.keys(E.KINDS).map((k) => [k, KIND_LABEL[k]]);

function buildCommon(box, set, onChange) {
  const grid = makeElement('div', 'cb-common');
  grid.append(
    selectField('持ち時間（ひとりずつ）', box.id + '-time', timeOpts, set.time, (v) => { set.time = Number(v); onChange(['time'], Number(v)); }),
    selectField('小銭の種類', box.id + '-kinds', kindOpts, set.kinds, (v) => { set.kinds = v; onChange(['kinds'], v); }),
    selectField('小銭の枚数', box.id + '-max', MAXES.map((m) => [m, m + '枚まで']), set.maxCoins, (v) => { set.maxCoins = Number(v); onChange(['maxCoins'], Number(v)); }),
    selectField('ならべ方', box.id + '-arrange', Object.keys(ARRANGES).map((k) => [k, ARRANGES[k]]), set.arrange, (v) => { set.arrange = v; onChange(['arrange'], v); }),
    selectField('先に答える人', box.id + '-first', Object.keys(FIRSTS).map((k) => [k, FIRSTS[k]]), set.first, (v) => { set.first = v; onChange(['first'], v); }),
    selectField('まぜる', box.id + '-jam', Object.keys(JAMS).map((k) => [k, JAMS[k]]), set.jam, (v) => { set.jam = Number(v); onChange(['jam'], Number(v)); }),
  );
  box.replaceChildren(grid, makeElement('p', 'cb-note', '持ち時間と小銭の種類は、みんな同じ。小銭は2枚からはじまり、正解2回ごとに1枚ずつ増える。時計が0になった人から「ここまで」で、最後まで残った人の勝ち（ひとりのときは、時計が0でおしまい。正解した数がその回の点数）。「うごく」は、小銭がトレーの中を動きまわる。「まぜる」をありにすると、番でない人が、番の人の小銭をならべなおせる。'));
}

/* ── 硬貨のトレー（SVG） ── */
const SVG_NS = $('svgNs').namespaceURI;
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, attrs[k]));
  return node;
}

// move: 'run'（動かす）／'hold'（動いた先で止めて見せる）／なし（置いた場所のまま）
function drawTray(box, coins, hide, move) {
  const svg = svgEl('svg', { viewBox: '0 0 ' + E.TRAY.w + ' ' + E.TRAY.h, role: 'img', class: 'cb-tray__svg' });
  svg.append(svgEl('rect', { x: 0, y: 0, width: E.TRAY.w, height: E.TRAY.h, rx: 6, fill: TRAY_BG }));
  if (coins && !hide) {
    svg.setAttribute('aria-label', '小銭が' + coins.length + '枚');
    if (move && box.id) {
      const key = box.id + '|' + coins.map((c) => c.v + ',' + c.x + ',' + c.y).join(';');
      if (motion.key !== key) initMotion(key, coins);
      motion.items.forEach((m) => { m.g = drawCoin(m); svg.append(m.g); });
    } else {
      coins.forEach((c) => svg.append(drawCoin(c)));
    }
  } else {
    svg.setAttribute('aria-label', '小銭はかくれています');
  }
  box.replaceChildren(svg);
  if (box.id && motion.key.startsWith(box.id + '|')) {
    stopMotion();
    if (coins && !hide && move === 'run' && !REDUCE_MQ.matches) {
      motion.last = performance.now();
      motion.raf = requestAnimationFrame(stepMotion);
    }
  }
}

/* ── うごく小銭 ──
   置いた場所から、この端末の中だけで動かす（ルームには書かない。端末ごとに場所はそろわない）。
   小銭どうし・トレーのふちではね返るので、重ならず、数字はいつも読める。
   端末の「動きを減らす」設定のときは動かさない。 */
const REDUCE_MQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const motion = { key: '', items: [], raf: 0, last: 0 };
const MOVE_GAP = 1.2;

function initMotion(key, coins) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const rng = E.makeRng(h);
  motion.key = key;
  motion.items = coins.map((c) => {
    const a = rng() * Math.PI * 2;
    const sp = MOVE_MIN + rng() * (MOVE_MAX - MOVE_MIN);
    return { v: c.v, x: c.x, y: c.y, rot: c.rot, r: E.COINS[c.v].d / 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: null };
  });
}

function stopMotion() {
  if (motion.raf) cancelAnimationFrame(motion.raf);
  motion.raf = 0;
}

function stepMotion(ts) {
  motion.raf = 0;
  const items = motion.items;
  if (!items.length || !items[0].g || !items[0].g.isConnected) return;
  // タブをかくしていた間は進めない（戻ったときに飛ばない）
  const dt = Math.min(0.05, Math.max(0, (ts - motion.last) / 1000));
  motion.last = ts;
  moveCoins(items, dt);
  items.forEach((m) => m.g.setAttribute('transform', 'translate(' + m.x.toFixed(2) + ' ' + m.y.toFixed(2) + ') rotate(' + m.rot + ')'));
  motion.raf = requestAnimationFrame(stepMotion);
}

function moveCoins(items, dt) {
  items.forEach((m) => {
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    const lo = m.r + MOVE_GAP;
    if (m.x < lo) { m.x = lo; m.vx = Math.abs(m.vx); }
    if (m.x > E.TRAY.w - lo) { m.x = E.TRAY.w - lo; m.vx = -Math.abs(m.vx); }
    if (m.y < lo) { m.y = lo; m.vy = Math.abs(m.vy); }
    if (m.y > E.TRAY.h - lo) { m.y = E.TRAY.h - lo; m.vy = -Math.abs(m.vy); }
  });
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const a = items[i];
      const b = items[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = a.r + b.r + MOVE_GAP;
      if (dist >= min || dist === 0) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const push = (min - dist) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      // 近づいているときだけ、ぶつかった向きの速さを入れかえる
      const p = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (p > 0) {
        a.vx -= p * nx; a.vy -= p * ny;
        b.vx += p * nx; b.vy += p * ny;
      }
    }
  }
}

/* ── まぜるの動き ──
   まぜる前に見えていた場所から、トレーのまん中のまわりを1回まわりながら新しい場所へ移す。
   金額は変わらないので、小銭の順番（i 番目どうし）をそのまま結ぶ。
   「うごく」なら、移りおわってからまた動きだす。動きを減らす設定では、トレーを小さくゆらすだけ */
const MIX_MS = 750;
const mixAnim = { raf: 0 };

// いまトレーに見えている小銭の場所（順番どおり）
function coinSpots(box) {
  return Array.from(box.querySelectorAll('.cb-tray__svg > g')).map((g) => {
    const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)\s*rotate\(([-\d.]+)\)/.exec(g.getAttribute('transform') || '');
    return m ? { x: Number(m[1]), y: Number(m[2]), rot: Number(m[3]) } : null;
  });
}

function mixTray(box, from) {
  if (mixAnim.raf) cancelAnimationFrame(mixAnim.raf);
  mixAnim.raf = 0;
  const gs = Array.from(box.querySelectorAll('.cb-tray__svg > g'));
  if (REDUCE_MQ.matches || !gs.length || !from || from.length !== gs.length || from.some((f) => !f)) {
    box.classList.remove('is-mixed');
    void box.offsetWidth;
    box.classList.add('is-mixed');
    return;
  }
  const to = coinSpots(box);
  // 「うごく」で動いていたら、まわしている間は止める
  const resume = box.id && motion.key.startsWith(box.id + '|') && motion.raf !== 0;
  if (resume) stopMotion();
  // 横長のトレーなので、だ円に沿って回し、ふちの内側におさめる
  const cx = E.TRAY.w / 2;
  const cy = E.TRAY.h / 2;
  const rs = gs.map((g) => Number(g.querySelector('circle')?.getAttribute('r')) || 0);
  const start = performance.now();
  const place = (k) => {
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const a = e * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    gs.forEach((g, i) => {
      const f = from[i];
      const t = to[i];
      const ux = (f.x + (t.x - f.x) * e - cx) / cx;
      const uy = (f.y + (t.y - f.y) * e - cy) / cy;
      const lo = rs[i] + MOVE_GAP;
      const x = Math.min(E.TRAY.w - lo, Math.max(lo, cx + (ux * cos - uy * sin) * cx));
      const y = Math.min(E.TRAY.h - lo, Math.max(lo, cy + (ux * sin + uy * cos) * cy));
      const rot = f.rot + (t.rot - f.rot) * e + e * 360;
      g.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + rot.toFixed(1) + ')');
    });
  };
  const step = (ts) => {
    mixAnim.raf = 0;
    // 途中で画面が描きなおされたら、そこでやめる（新しい画面は移った先で出ている）
    if (!gs[0].isConnected) return;
    const k = Math.min(1, (ts - start) / MIX_MS);
    place(k);
    if (k < 1) { mixAnim.raf = requestAnimationFrame(step); return; }
    gs.forEach((g, i) => g.setAttribute('transform', 'translate(' + to[i].x + ' ' + to[i].y + ') rotate(' + to[i].rot + ')'));
    if (resume && motion.items[0] && motion.items[0].g === gs[0]) {
      motion.last = performance.now();
      motion.raf = requestAnimationFrame(stepMotion);
    }
  };
  place(0);
  mixAnim.raf = requestAnimationFrame(step);
}

function drawCoin(c) {
  const info = E.COINS[c.v];
  const look = LOOK[c.v];
  const r = info.d / 2;
  const g = svgEl('g', { transform: 'translate(' + c.x + ' ' + c.y + ') rotate(' + c.rot + ')' });
  g.append(svgEl('circle', { r, fill: look.fill, stroke: look.edge, 'stroke-width': 0.9 }));
  if (look.rim) g.append(svgEl('circle', { r: r * 0.74, fill: 'none', stroke: look.rim, 'stroke-width': r * 0.2 }));
  g.append(svgEl('circle', { r: r * 0.86, fill: 'none', stroke: look.edge, 'stroke-width': 0.4, opacity: 0.5 }));
  const label = String(c.v);
  let fs;
  let ty = 0;
  if (info.hole) {
    g.append(svgEl('circle', { r: r * 0.2, fill: TRAY_BG, stroke: look.edge, 'stroke-width': 0.5 }));
    fs = r * 0.62;
    ty = r * 0.56;
  } else {
    fs = label.length >= 3 ? r * 0.68 : r * 0.9;
  }
  const t = svgEl('text', { x: 0, y: ty, 'font-size': fs, 'font-weight': 700, fill: look.ink, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-family': '"Noto Sans JP", sans-serif' });
  t.textContent = label;
  g.append(t);
  return g;
}

/* ── ルームの読み取り ── */
function byJoined(entries) {
  return entries
    .sort((a, b) => (Number(a[1]?.joinedAt) || 0) - (Number(b[1]?.joinedAt) || 0) || a[0].localeCompare(b[0], 'ja'))
    .map(([name]) => name);
}
// 在室している人を参加順に（ホストもふくむ）
const memberNames = (room) => byJoined(Object.entries(room?.players || {}));
const guestNames = (room) => memberNames(room).filter((name) => !room.players[name].isHost);
// 端末なしの参加者（ホストが代わりに入れる）。切断しない
const proxyNames = (room) => byJoined(Object.entries(room?.proxies || {}));
// 待合室で席に選べる人（在室の人と、端末なしの参加者）
// 在室の人は匿名IDがあるときだけ（壊れた在室で対決を作らない）
const seatable = (room, name) => typeof name === 'string' && ((typeof room?.players?.[name]?.uid === 'string' && !!room.players[name].uid) || !!room?.proxies?.[name]);

// 対戦する人（参加している人みんなと端末なしの参加者。参加した順に答える）。ホストは「ホストも対戦する」のときだけ
function seatList(room) {
  const hostPlays = normSet(room?.set).hostPlays;
  const all = Object.entries(room?.players || {}).concat(Object.entries(room?.proxies || {}));
  return byJoined(all).filter((name) => hostPlays || name !== room.host).slice(0, MAX_SEATS);
}
// 対戦する人の名前（いる人と端末なしの参加者。対決中は、通信が切れている席の人の枠も残す）
function playerNames(room) {
  const hostPlays = normSet(room?.set).hostPlays;
  const names = new Set(Object.keys(room?.players || {}).concat(Object.keys(room?.proxies || {})).filter((name) => hostPlays || name !== room.host));
  const game = room?.status === STATUS.PLAY ? gameOf(room) : null;
  if (game) game.seats.forEach((name) => names.add(name));
  return names;
}
// 対戦する人の数（参加できるか・端末なしの参加者を足せるかの判定に使う）
const playerCount = (room) => playerNames(room).size;
const FULL_MESSAGE = 'このルームはいっぱいだよ（対戦は' + MAX_SEATS + '人まで）。見るだけなら、トップの「みんなにみせる画面をひらく」から見てね';

function normCoins(list) {
  return asList(list)
    .filter((c) => c && E.COINS[c.v] && Number.isFinite(Number(c.x)) && Number.isFinite(Number(c.y)))
    .map((c) => ({ v: Number(c.v), x: Number(c.x), y: Number(c.y), rot: Number(c.rot) || 0 }));
}

// 対決の状態を読む。Realtime Database は空の配列と null を消すので、ここで埋めなおす。壊れた値は null
function normDuel(d) {
  if (!d || typeof d !== 'object') return null;
  const players = asList(d.settings?.players);
  const n = players.length;
  const coins = normCoins(d.problem?.coins);
  if (n < MIN_SEATS || n > MAX_SEATS || !coins.length) return null;
  // 進行に要る値が壊れていたら読み飛ばす（補って続けると、すぐ時間切れにして書き戻すことがあるため）
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const idx = (v) => Number.isInteger(v) && v >= 0 && v < n;
  const rem = asList(d.rem);
  const out = asList(d.out);
  if (!PHASES.includes(d.phase) || !idx(d.turn)) return null;
  if (rem.length !== n || !rem.every((v) => fin(v) && v >= 0)) return null;
  if (out.length !== n || !out.every((v) => typeof v === 'boolean')) return null;
  if (!fin(d.at) || !fin(d.phaseEnd) || !fin(d.rev) || d.rev < 0) return null;
  const correct = asList(d.correct);
  const values = coins.map((c) => c.v);
  return {
    settings: {
      players: players.map((p) => ({ name: String(p?.name || ''), time: TIMES.includes(p?.time) ? p.time : 45, kinds: E.KINDS[p?.kinds] ? p.kinds : 'all' })),
      maxCoins: MAXES.includes(d.settings.maxCoins) ? d.settings.maxCoins : 5,
      arrange: ARRANGES[d.settings.arrange] ? d.settings.arrange : 'scatter',
      first: idx(d.settings.first) ? d.settings.first : 0,
      jam: JAMS[d.settings.jam] ? Number(d.settings.jam) : 0,
    },
    phase: d.phase,
    turn: d.turn,
    rem: rem.slice(),
    at: num(d.at, 0),
    phaseEnd: num(d.phaseEnd, 0),
    correct: players.map((_, i) => num(correct[i], 0)),
    out: out.slice(),
    jam: players.map((_, i) => Math.max(0, Math.min(E.JAM_MAX, Math.floor(num(asList(d.jam)[i], 0))))),
    problem: { coins, key: E.keyOf(values), total: E.totalOf(values), mix: Math.max(0, Math.floor(num(d.problem?.mix, 0))) },
    history: asList(d.history)
      .map((h) => ({ coins: normCoins(h?.coins), how: ['ok', 'pass', 'timeout'].includes(h?.how) ? h.how : 'ok' }))
      .filter((h) => h.coins.length)
      .map((h) => ({ coins: h.coins, total: E.totalOf(h.coins.map((c) => c.v)), how: h.how })),
    // 正解の帯の金額は、いまの小銭から計算しなおす
    last: d.last && typeof d.last === 'object' ? { total: E.totalOf(values), by: idx(d.last.by) ? d.last.by : 0 } : null,
    lastOut: idx(d.lastOut) ? d.lastOut : null,
    winner: idx(d.winner) ? d.winner : null,
    rev: num(d.rev, 0),
    startedAt: num(d.startedAt, 0),
  };
}

// 対決を読む。壊れた値は読み飛ばす
function gameOf(room) {
  const g = room?.game;
  if (!g || typeof g !== 'object') return null;
  const duel = normDuel(g.duel);
  if (!duel) return null;
  const n = duel.settings.players.length;
  const seats = asList(g.seats);
  const uids = asList(g.uids);
  const proxy = asList(g.proxy);
  if (seats.length !== n || !seats.every((x) => typeof x === 'string' && x)) return null;
  return {
    id: Number(g.id) || 0,
    seats: seats.slice(),
    uids: seats.map((_, i) => (typeof uids[i] === 'string' ? uids[i] : '')),   // 端末なしの人は ''
    proxy: seats.map((_, i) => proxy[i] === true),
    duel,
    // 一度でもおわったか（finish を1回の対決に1回だけ数えるため）
    ended: g.ended === true,
  };
}

// その席の人が、いまルームにいるか（端末なしの参加者はいつもいる）
function seatPresent(room, game, i) {
  return game.proxy[i] || !!room?.players?.[game.seats[i]];
}

// その席の番に、この端末が答えてよいか。ホストは、端末なしの人と通信が切れた人の代わりに入れられる
function mayAnswer(room, game, i, uid, nickname, role) {
  if (role !== 'host' && role !== 'guest') return false;
  const isHost = role === 'host' && room.hostUid === uid;
  if (game.proxy[i]) return isHost;
  if (game.seats[i] === nickname && game.uids[i] === uid) return true;
  return isHost && !room.players?.[game.seats[i]];
}

// この端末の人の席の番号（自分の端末で対戦している人だけ。なければ -1）
function selfSeat(game, uid, nickname, role) {
  if (role !== 'host' && role !== 'guest') return -1;
  return game.seats.findIndex((name, i) => !game.proxy[i] && name === nickname && game.uids[i] === uid);
}

// 時間で進める書き込み（3・2・1 のおわり・正解の帯のおわり・「ここまで」のおわり・パスのおわり・時間切れ）をしてよい端末
function mayAdvance(room, game, uid, nickname, role) {
  if (role === 'host') return room.hostUid === uid;
  if (role !== 'guest') return false;
  return game.seats.some((name, i) => !game.proxy[i] && name === nickname && game.uids[i] === uid);
}

// 対決の席の名前の持ち主（匿名ID）。対決の間は、その名前を同じ人だけが使える
function reservedByOther(room, name, uid) {
  const game = gameOf(room);
  if (!game || room.status !== STATUS.PLAY) return false;
  return game.seats.some((x, i) => x === name && (game.proxy[i] || (game.uids[i] && game.uids[i] !== uid)));
}

// 時計の「いま」。ホストが切れている間は、切れた時刻で止める（戻ると 3・2・1 からつづける）
function roomNow(room) {
  const now = RoomkRTDB.now();
  if (room && room.hostConnected === false) return RoomkRTDB.getHostDisconnectedAt(room) ?? now;
  return now;
}

function isExpired(room) {
  // status を持たない room は、削除後に onDisconnect が発火して再生成されたゴースト
  return RoomkRTDB.isRoomExpired(room, ORPHAN_TTL_MS) || (!!room && !room.status);
}

async function removeExpired(ref, fallback) {
  try {
    // 手元には反映しない（applyLocally:false）。消えたルームを古い値で表示し直さないため
    await ref.transaction((room) => {
      const current = room || fallback;
      return current && isExpired(current) ? null : undefined;
    }, undefined, false);
  } catch (error) {
    console.warn('[charin-baton] expired room cleanup failed', error);
  }
}

// transaction の最初の計算が空のキャッシュで走らないよう、先に値を購読しておく
function warmRoomCache(ref) {
  return new Promise((resolve, reject) => {
    const callback = (snap) => {
      resolve({ snap, release: () => ref.off('value', callback) });
    };
    ref.on('value', callback, reject);
  });
}

// 送信後に通信が切れて中止された transaction は、やり直す（届いていたかは中で確かめる）
async function transactRetry(ref, update) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ref.transaction(update);
    } catch (error) {
      if (error?.message !== 'disconnect' || attempt >= TX_RETRY_MAX) throw error;
    }
  }
}

async function waitAuth() {
  try {
    await authReady;
    return true;
  } catch {
    toast('うまくつながらなかったよ。ページを読み直してね');
    return false;
  }
}

/* ── 再接続の記録 ── */
function saveSession() {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      role: state.role,
      nickname: state.nickname,
      roomCode: state.roomCode,
      uid: currentUid(),
      joinedAt: state.joinedAt,
    }));
  } catch {
    // 保存できないときは、再読み込みで戻れないだけ
  }
}

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // 何もしない
  }
}

/* ── ルームへの出入り ── */
function resetBoxes() {
  ['tray', 'answerBox', 'resultBox', 'tools', 'cards', 'lobbyPeople', 'lobbyCommon'].forEach((id) => $(id).replaceChildren());
  $('lobbyCommon')._key = null;
  // 端末なしの参加者を足す欄（次に作ったルームに、前の名前やエラーの文を残さない）
  $('proxyName').value = '';
  setError('proxyError', '');
  $('proxyMenu').open = false;
  state.input = '';
  state.ngUntil = 0;
  state.renderSig = null;
  state.tickKey = null;
  if ($('zoom').open) $('zoom').close();
}

function startClock() {
  clearInterval(state.clockTimer);
  state.tickKey = null;
  state.clockTimer = setInterval(updateClock, CLOCK_MS);
}

function stopClock() {
  clearInterval(state.clockTimer);
  state.clockTimer = null;
  state.tickKey = null;
}

function cleanupRoom() {
  clearInterval(state.timerInterval);
  stopClock();
  clearTimeout(state.orphanTimer);
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  if (state.connectedRef && state.connectedCallback) state.connectedRef.off('value', state.connectedCallback);
  if (state.roomRef && (state.role === 'host' || state.role === 'guest')) RoomkRTDB.cancelRoomOnDisconnect(state.roomRef);
  clearTimeout(state.watchTimer);
  Object.assign(state, {
    role: null,
    nickname: null,
    roomCode: null,
    roomRef: null,
    room: null,
    joinedAt: null,
    timerInterval: null,
    orphanTimer: null,
    connectedRef: null,
    connectedCallback: null,
    roomCallback: null,
    isConnected: false,
    presenceDirty: false,
    presenceAt: 0,
    leaving: false,
    watchTimer: null,
  });
  clearSession();
  resetBoxes();
  $('hostOffOverlay').hidden = true;
  $('btnOpenWatch').hidden = true;
  $('barMe').hidden = true;
  $('barMe').textContent = '';
}

function leaveLocally(message, isError = true) {
  cleanupRoom();
  showScreen('top');
  if (message) toast(message, isError);
}

function connectToRoom(role, nickname, code, ref, joinedAt) {
  // 念のため、前のルームの購読・タイマーが残っていたら片付けてからつなぐ
  if (state.roomRef) cleanupRoom();
  state.role = role;
  state.nickname = nickname;
  state.roomCode = code;
  state.roomRef = ref;
  state.joinedAt = Number(joinedAt) || RoomkRTDB.now();
  $('roomCodeLabel').textContent = code;
  $('btnLeave').textContent = role === 'host' ? 'ルームを閉じる' : '退出する';
  $('btnOpenWatch').hidden = role !== 'host';
  $('hostOffText').textContent = 'しばらく待っても戻らないときは退出してね。';
  $('btnOverlayLeave').textContent = '退出する';
  saveSession();
  // 参加用のリンク（?room=コード）でひらいたときは、つないだあとにコードをアドレスから外す
  if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);

  state.roomCallback = (snap) => {
    // 自分で退出・ルームを閉じている途中の変化は、退出処理の側で片付ける
    if (state.roomRef !== ref || state.leaving) return;
    if (!snap.exists()) {
      leaveLocally('ルームが閉じられたよ', false);
      return;
    }
    const room = snap.val();
    if (isExpired(room)) {
      removeExpired(ref, room);
      leaveLocally('このルームは終わったみたい');
      return;
    }
    state.room = room;
    handleRoom(room);
  };
  ref.on('value', state.roomCallback, (error) => {
    console.warn('[charin-baton] room listener failed', error);
    toast('ルームの読み込みに失敗しました');
  });

  state.connectedRef = db.ref('.info/connected');
  state.connectedCallback = (snap) => {
    state.isConnected = snap.val() === true;
    if (state.isConnected && state.roomRef === ref) {
      state.presenceDirty = true;
      ensurePresence(true);
    }
  };
  state.connectedRef.on('value', state.connectedCallback);
  state.timerInterval = setInterval(tickRoom, 1000);
  startClock();
}

function tickRoom() {
  if (state.room && needsPresence(state.room)) ensurePresence();
}

// 接続中なのに、ルームの上では切断・不在になっている
function needsPresence(room) {
  if (state.role === 'host') return room.hostConnected === false;
  if (state.role === 'guest') return !room.players?.[state.nickname];
  return false;
}

// 接続のたびに切断時の予約を張り直し、自分の在室を確かめる。
// 古い接続の切断予約が遅れて発火した場合も、ここで在室に戻す
async function ensurePresence(force = false) {
  const ref = state.roomRef;
  if (!ref || state.leaving || !state.isConnected || !state.room) return;
  if (!force && Date.now() - state.presenceAt < PRESENCE_RETRY_MS) return;
  state.presenceDirty = false;
  state.presenceAt = Date.now();
  const role = state.role;
  const nickname = state.nickname;
  const joinedAt = state.joinedAt;
  const uid = currentUid();
  try {
    if (role === 'host') {
      await ref.onDisconnect().update({
        hostConnected: false,
        hostDisconnectedAt: serverTimestamp(),
      });
      let finished = false;
      const result = await ref.transaction((room) => {
        finished = false;
        if (!room || room.hostUid !== uid || isExpired(room)) return;
        if (room.hostConnected === true && room.hostDisconnectedAt == null) return;
        const next = { ...room, hostConnected: true, hostDisconnectedAt: null };
        // ホストが切れている間は時計を止めていたので、止めた時刻の残りを残して 3・2・1 からつづける
        const game = gameOf(room);
        if (room.status === STATUS.PLAY && game && game.duel.phase !== 'over') {
          const now = RoomkRTDB.now();
          const frozenAt = room.hostConnected === false ? (RoomkRTDB.getHostDisconnectedAt(room) ?? now) : now;
          const duel = E.resume(game.duel, frozenAt, now, Math.random);
          finished = duel.phase === 'over' && !game.ended;
          next.game = { ...room.game, duel, ended: game.ended || duel.phase === 'over' };
        }
        return next;
      });
      if (result.committed && finished) window.RoomkStats?.count('finish');
    } else if (role === 'guest') {
      await ref.child('players/' + nickname).onDisconnect().remove();
      let full = false;
      let taken = false;
      await ref.transaction((room) => {
        full = false;
        taken = false;
        if (!room || isExpired(room) || room.players?.[nickname]) return;
        if (nickname === room.host || room.proxies?.[nickname] || reservedByOther(room, nickname, uid)) {
          taken = true;
          return;
        }
        // 戻るときは参加したときの順番のまま。対決中の席の人は人数の上限を見ない
        const game = gameOf(room);
        const seated = room.status === STATUS.PLAY && game && game.seats.includes(nickname);
        if (!seated && playerCount(room) >= MAX_SEATS) {
          full = true;
          return;
        }
        return {
          ...room,
          players: {
            ...(room.players || {}),
            [nickname]: { isHost: false, uid, joinedAt },
          },
        };
      });
      if ((full || taken) && state.roomRef === ref && !state.leaving) {
        await RoomkRTDB.cancelRoomOnDisconnect(ref);
        leaveLocally(full ? FULL_MESSAGE : '同じ名前の人がいるので、ルームから外れました。名前を変えて入りなおしてね');
      }
    }
  } catch (error) {
    console.warn('[charin-baton] presence recovery failed', error);
    // 定期的な確認の失敗は通知しない（接続し直したときだけ知らせる）
    if (force) toast('再接続に失敗しました。ページを読み直してね');
  }
}

async function createRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('hostName').value.trim();
  const error = validNickname(nickname);
  if (error) {
    setError('createError', error);
    return;
  }
  setError('createError', '');
  // 認証待ちの間の二度押しでルームが2つできないよう、待つ前にロックする
  state.busy = true;
  $('btnCreateRoom').disabled = true;
  try {
    if (!await waitAuth()) return;
    const uid = currentUid();
    const joinedAt = RoomkRTDB.now();
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = RoomkRTDB.generateRoomCode();
      const ref = db.ref(DB_PREFIX + '/' + code);
      const result = await transactRetry(ref, (room) => {
        // やり直しのとき、前の送信で自分が作ったルームが届いていたら、そのまま使う
        if (room) return room.hostUid === uid && room.players?.[nickname]?.joinedAt === joinedAt ? room : undefined;
        return {
          status: STATUS.WAITING,
          host: nickname,
          hostUid: uid,
          hostConnected: true,
          hostDisconnectedAt: null,
          createdAt: serverTimestamp(),
          lastGameId: 0,
          set: JSON.parse(JSON.stringify(DEFAULT_SET)),
          players: {
            [nickname]: { isHost: true, uid, joinedAt },
          },
        };
      });
      if (result.committed) {
        window.RoomkStats?.count('room-create');
        connectToRoom('host', nickname, code, ref, joinedAt);
        return;
      }
    }
    setError('createError', 'ルームを作れませんでした。もう一度ためしてね');
  } catch (err) {
    console.warn('[charin-baton] create failed', err);
    setError('createError', '接続できませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
    $('btnCreateRoom').disabled = false;
  }
}

// ルームコード: 日本語入力のまま打った全角の英数字は半角に、小文字は大文字にそろえて読む。
// 入力欄は打っている間に書き換えない（変換中に書き換えると文字が重なり、ローマ字が入らなくなる）
function normalizeRoomCode(raw) {
  return String(raw || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}
// ひらがななど半角にできない文字が残ったら、日本語入力の切り替え方を案内する
function roomCodeImeError(code) {
  return /[^\x00-\x7F]/.test(code)
    ? 'ルームコードはアルファベットと数字で入れてね。ひらがなになるときは、キーボードを英字に切り替えてね（「半角/全角」キー、Macは「英数」キー）'
    : '';
}

async function joinRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('guestName').value.trim();
  const code = normalizeRoomCode($('joinCode').value);
  const error = validNickname(nickname);
  if (error) {
    setError('joinError', error);
    return;
  }
  const imeError = roomCodeImeError(code);
  if (imeError) {
    setError('joinError', imeError);
    return;
  }
  if (!ROOM_CODE_PATTERN.test(code)) {
    setError('joinError', 'ルームコードは6文字で入れてね');
    return;
  }
  setError('joinError', '');
  state.busy = true;
  $('btnJoinRoom').disabled = true;
  let release = null;
  try {
    if (!await waitAuth()) return;
    const ref = db.ref(DB_PREFIX + '/' + code);
    const warm = await warmRoomCache(ref);
    release = warm.release;
    const initial = warm.snap.val();
    if (!initial) {
      setError('joinError', 'ルームが見つからないよ。コードを確かめてね');
      return;
    }
    if (isExpired(initial)) {
      await removeExpired(ref, initial);
      setError('joinError', 'このルームは終わったみたい');
      return;
    }
    const uid = currentUid();
    const joinedAt = RoomkRTDB.now();
    let reason = '';
    let rejoinAt = null;
    const result = await transactRetry(ref, (room) => {
      reason = '';
      rejoinAt = null;
      if (!room) { reason = '見つからない'; return; }
      if (isExpired(room)) { reason = '終了'; return; }
      // タブが落ちた直後・送信後の切断のやり直しなど、自分の在室が残っていたら入りなおしとして上書きする
      const stale = room.players?.[nickname];
      const mine = !!stale && !stale.isHost && stale.uid === uid;
      if (nickname === room.host || room.proxies?.[nickname] || (stale && !mine) || reservedByOther(room, nickname, uid)) {
        reason = '名前';
        return;
      }
      const game = gameOf(room);
      const seated = room.status === STATUS.PLAY && game && game.seats.includes(nickname);
      if (mine) rejoinAt = Number(stale.joinedAt) || joinedAt;
      else if (!seated && playerCount(room) >= MAX_SEATS) { reason = '満員'; return; }
      const next = {
        ...room,
        players: {
          ...(room.players || {}),
          [nickname]: { isHost: false, uid, joinedAt: rejoinAt || joinedAt },
        },
      };
      return next;
    });
    if (!result.committed) {
      const messages = {
        '見つからない': 'ルームが見つからないよ。コードを確かめてね',
        '終了': 'このルームは終わったみたい',
        '名前': 'その名前は使われているよ。少し変えてみてね',
        '満員': FULL_MESSAGE,
      };
      setError('joinError', messages[reason] || '参加できませんでした。もう一度ためしてね');
      return;
    }
    connectToRoom('guest', nickname, code, ref, rejoinAt || joinedAt);
  } catch (err) {
    console.warn('[charin-baton] join failed', err);
    setError('joinError', '接続できませんでした。もう一度ためしてね');
  } finally {
    release?.();
    state.busy = false;
    $('btnJoinRoom').disabled = false;
  }
}

async function tryReconnect() {
  const saved = loadSession();
  if (!saved || !saved.roomCode || !saved.nickname || !saved.role) return false;
  if (!ROOM_CODE_PATTERN.test(saved.roomCode) || validNickname(saved.nickname)) return false;
  if (state.busy || state.roomRef) return false;
  // 復帰の途中で「ルームを作る／参加する」が重ならないようにする
  state.busy = true;
  const tops = ['btnGoCreate', 'btnGoJoin', 'btnGoLocal', 'btnGoCount', 'btnGoWatch'];
  tops.forEach((id) => { $(id).disabled = true; });
  let release = null;
  try {
    if (!await waitAuth()) return false;
    const uid = currentUid();
    if (!uid || uid !== saved.uid) return false;
    const ref = db.ref(DB_PREFIX + '/' + saved.roomCode);
    const warm = await warmRoomCache(ref);
    release = warm.release;
    const room = warm.snap.val();
    if (!room) return false;
    if (isExpired(room)) {
      await removeExpired(ref, room);
      return false;
    }
    let joinedAt = Number(saved.joinedAt) || null;
    if (saved.role === 'host') {
      if (room.host !== saved.nickname || room.hostUid !== uid) return false;
      joinedAt = Number(room.players?.[saved.nickname]?.joinedAt) || joinedAt;
    } else if (saved.role === 'guest') {
      if (saved.nickname === room.host || room.proxies?.[saved.nickname]) return false;
      const player = room.players?.[saved.nickname];
      if (player && (player.isHost || player.uid !== uid)) return false;
      if (reservedByOther(room, saved.nickname, uid)) return false;
      if (player) joinedAt = Number(player.joinedAt) || joinedAt;
    } else {
      return false;
    }
    if (state.roomRef) return false;
    connectToRoom(saved.role, saved.nickname, saved.roomCode, ref, joinedAt);
    return true;
  } catch (error) {
    console.warn('[charin-baton] reconnect failed', error);
    return false;
  } finally {
    release?.();
    state.busy = false;
    tops.forEach((id) => { $(id).disabled = false; });
  }
}

async function leaveRoom() {
  if (state.role === 'spectator') {
    leaveWatch();
    return;
  }
  if (state.busy || !state.roomRef) return;
  const ref = state.roomRef;
  const role = state.role;
  const nickname = state.nickname;
  const uid = currentUid();
  if (role === 'host' && !window.confirm('ルームを閉じると、参加している人の画面もトップに戻ります。閉じますか？')) return;
  state.busy = true;
  state.leaving = true;
  try {
    await RoomkRTDB.cancelRoomOnDisconnect(ref);
    if (role === 'host') {
      await ref.remove();
    } else {
      // 自分の在室だけを消す（対決中の席は残し、ホストが代わりに入れられる）
      await ref.transaction((room) => {
        if (!room) return;
        const mine = room.players?.[nickname];
        // ほかの匿名IDの人がその名前で在室しているときは触らない（在室が一瞬消えている間の退出は、席だけ空ける）
        if (mine && mine.uid !== uid) return;
        const players = { ...(room.players || {}) };
        delete players[nickname];
        return { ...room, players };
      });
    }
  } catch (error) {
    console.warn('[charin-baton] leave failed', error);
    toast('退出できませんでした。もう一度ためしてね');
    state.leaving = false;
    state.busy = false;
    // 退出の前に取り消した切断予約を張り直す
    ensurePresence(true);
    if (state.room) handleRoom(state.room);
    return;
  }
  state.busy = false;
  leaveLocally('');
}

/* ── みんなにみせる画面（見るだけ） ── */
async function enterWatch(code, fromForm = false) {
  // 再接続・ルーム作成・参加と同時に進めない（同じ busy で排他する）
  if (state.busy || state.roomRef) return false;
  const fail = (message) => (fromForm ? setError('watchError', message) : toast(message));
  state.busy = true;
  $('btnWatchOpen').disabled = true;
  try {
    if (!await waitAuth()) return false;
    const ref = db.ref(DB_PREFIX + '/' + code);
    const room = (await ref.get()).val();
    if (state.roomRef) return false;
    if (!room) {
      fail('ルームが見つからないよ。コードを確かめてね');
      return false;
    }
    if (isExpired(room)) {
      fail('このルームは終わったみたい');
      return false;
    }
    connectWatch(code, ref);
    // 読み直しても同じ画面に戻れるよう、アドレスに残す
    history.replaceState(null, '', location.pathname + '?watch=' + code);
    return true;
  } catch (error) {
    console.warn('[charin-baton] watch failed', error);
    fail('接続できませんでした。もう一度ためしてね');
    return false;
  } finally {
    state.busy = false;
    $('btnWatchOpen').disabled = false;
  }
}

function connectWatch(code, ref) {
  state.role = 'spectator';
  startClock();
  // 共有するタブ・ウィンドウを選ぶときに見分けられるよう、題名と見出しを変える
  document.title = 'みんなにみせる画面 | ちゃりんバトン | あそびのたな';
  document.body.classList.add('is-watch');
  $('watchBadge').hidden = false;
  state.roomCode = code;
  state.roomRef = ref;
  $('roomCodeLabel').textContent = code;
  $('btnLeave').textContent = 'トップへ戻る';
  $('btnOpenWatch').hidden = true;
  $('hostOffText').textContent = 'しばらく待っても戻らないときは、トップへ戻ってね。';
  $('btnOverlayLeave').textContent = 'トップへ戻る';
  state.roomCallback = (snap) => {
    if (state.roomRef !== ref) return;
    if (!snap.exists()) {
      endWatch('このルームは閉じられました');
      return;
    }
    const room = snap.val();
    if (isExpired(room)) {
      endWatch('このルームは終わりました');
      return;
    }
    state.room = room;
    updateWatchOverlay(room);
    renderRoom(room);
  };
  ref.on('value', state.roomCallback, (error) => {
    console.warn('[charin-baton] watch listener failed', error);
    toast('ルームの読み込みに失敗しました');
  });
}

// ホストが切断している間はオーバーレイを出し、期限切れになったら終わりの表示にする（ルームは消さない）
function updateWatchOverlay(room) {
  const off = room.hostConnected === false;
  $('hostOffOverlay').hidden = !off;
  clearTimeout(state.watchTimer);
  state.watchTimer = null;
  if (!off) return;
  const at = RoomkRTDB.getHostDisconnectedAt(room);
  if (at == null) return;
  const ref = state.roomRef;
  const delay = Math.max(0, at + ORPHAN_TTL_MS - RoomkRTDB.now()) + 500;
  state.watchTimer = setTimeout(() => {
    state.watchTimer = null;
    if (state.roomRef === ref && state.room && isExpired(state.room)) endWatch('このルームは終わりました');
  }, delay);
}

// 購読とタイマーを止めて、アドレスから watch を外す（ルームには触らない）
function stopWatch() {
  clearTimeout(state.watchTimer);
  stopClock();
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  Object.assign(state, { role: null, roomCode: null, roomRef: null, room: null, roomCallback: null, watchTimer: null });
  resetBoxes();
  $('hostOffOverlay').hidden = true;
  document.title = DEFAULT_TITLE;
  document.body.classList.remove('is-watch');
  $('watchBadge').hidden = true;
  history.replaceState(null, '', location.pathname);
}

function endWatch(title) {
  stopWatch();
  $('watchEndTitle').textContent = title;
  showScreen('watch-end');
}

function leaveWatch() {
  stopWatch();
  showScreen('top');
}

/* ── ホストの操作 ── */
async function hostTransaction(update, failMessage, lock = true) {
  // 処理中の二度押しは何もしない（失敗の通知も出さない）
  if (state.role !== 'host' || !state.roomRef || (lock && state.busy)) return null;
  if (lock) state.busy = true;
  const uid = currentUid();
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.hostUid !== uid || isExpired(room)) return;
      return update(room);
    });
    return result.committed;
  } catch (error) {
    console.warn('[charin-baton] host action failed', error);
    toast(failMessage);
    return null;
  } finally {
    if (lock) state.busy = false;
  }
}

// 設定は続けて変えても取りこぼさないよう、二度押しよけのロックを使わない（中で今の値から作りなおす）
// 変えた項目だけを、今の設定に重ねて書く（2か所を続けて変えても、先に変えた値をもどさない）
// path: ['time'] などの項目。ホストを対戦に入れるときは、6人をこえないか確かめる
async function saveSet(path, value) {
  let reason = '';
  const ok = await hostTransaction((room) => {
    reason = '';
    if (room.status !== STATUS.WAITING) return;
    const next = normSet(room.set);
    if (path[0] === 'hostPlays' && value && !next.hostPlays && playerCount(room) >= MAX_SEATS) { reason = '対戦するのは' + MAX_SEATS + '人までだよ'; return; }
    next[path[0]] = value;
    return { ...room, set: normSet(next) };
  }, '設定を変えられませんでした。もう一度ためしてね', false);
  if (ok === false && reason) toast(reason, false);
  if (!ok && state.room) {
    $('lobbyCommon')._key = null;
    renderRoom(state.room);
  }
}

async function addProxy() {
  const name = $('proxyName').value.trim();
  const error = validNickname(name);
  if (error) {
    setError('proxyError', error);
    return;
  }
  setError('proxyError', '');
  let reason = '';
  const ok = await hostTransaction((room) => {
    reason = '';
    if (room.status !== STATUS.WAITING) { reason = 'はじめる前だけ足せるよ'; return; }
    if (room.players?.[name] || room.proxies?.[name] || name === room.host) { reason = '「' + name + '」はもういるよ'; return; }
    if (proxyNames(room).length >= MAX_PROXIES) { reason = '端末なしの参加者は' + MAX_PROXIES + '人までだよ'; return; }
    if (playerCount(room) >= MAX_SEATS) { reason = '対戦するのは' + MAX_SEATS + '人までだよ'; return; }
    return { ...room, proxies: { ...(room.proxies || {}), [name]: { joinedAt: RoomkRTDB.now() } } };
  }, '足せませんでした。もう一度ためしてね');
  if (ok) $('proxyName').value = '';
  else if (ok === false) setError('proxyError', reason || '足せませんでした。もう一度ためしてね');
}

async function removeProxy(name) {
  await hostTransaction((room) => {
    if (room.status !== STATUS.WAITING || !room.proxies?.[name]) return;
    const proxies = { ...room.proxies };
    delete proxies[name];
    return { ...room, proxies: Object.keys(proxies).length ? proxies : null };
  }, '外せませんでした。もう一度ためしてね');
}

// 席の人たちで新しい対決を作る（対戦する人がいなければ null）。first は先に答える人の番号（null なら設定のとおり）
function newGameFor(room, seats, first) {
  if (seats.length < MIN_SEATS || seats.length > MAX_SEATS || new Set(seats).size !== seats.length) return null;
  if (!seats.every((name) => seatable(room, name))) return null;
  const id = (Number(room.lastGameId) || 0) + 1;
  const proxy = seats.map((name) => !!room.proxies?.[name]);
  const uids = seats.map((name, i) => (proxy[i] ? '' : room.players[name].uid));
  const set = normSet(room.set);
  const order = first == null ? firstOf(set, seats.length) : first;
  const duel = E.createDuel(duelSettings(seats, set, order), RoomkRTDB.now(), Math.random);
  return { id, seats: seats.slice(), uids, proxy, duel, ended: false };
}

function countStart(n) {
  window.RoomkStats?.count('start');
  window.RoomkStats?.count('players-' + n);
}

async function startGame() {
  let n = 0;
  const ok = await hostTransaction((room) => {
    // 対決のデータが壊れて play のまま残ったときも、待合室の画面から始めなおせるようにする
    if (room.status !== STATUS.WAITING && !(room.status === STATUS.PLAY && !gameOf(room))) return;
    const game = newGameFor(room, seatList(room), null);
    if (!game) return;
    n = game.seats.length;
    return { ...room, status: STATUS.PLAY, lastGameId: game.id, game };
  }, 'はじめられませんでした。もう一度ためしてね');
  if (ok) countStart(n);
  else if (ok === false) toast('対戦する人がいないよ。だれかが入るのを待つか、「ホストも対戦する」をオンにしてね');
}

// 次の回の先に答える人: 前の回の先に答えた人の次の人（前の回の順で、いまもいる人）。人が入れかわっても同じ人から始めない
// （前の回の人が、先に答えた人しか残っていなければ、いまの順でその次の人）
function nextFirst(game, seats) {
  const prev = game.seats;
  const start = game.duel.settings.first;
  for (let k = 1; k <= prev.length; k += 1) {
    const i = seats.indexOf(prev[(start + k) % prev.length]);
    if (i >= 0 && prev[(start + k) % prev.length] !== prev[start]) return i;
  }
  return (seats.indexOf(prev[start]) + 1) % seats.length;
}

// もう一回（いま参加している人みんなで。先に答える人を、次の人にかえる）
async function playAgain() {
  const gid = gameOf(state.room)?.id;
  let reason = '';
  let n = 0;
  let left = [];
  const ok = await hostTransaction((room) => {
    reason = '';
    left = [];
    const game = gameOf(room);
    if (room.status !== STATUS.PLAY || !game || game.id !== gid || game.duel.phase !== 'over') return;
    const seats = seatList(room);
    const next = newGameFor(room, seats, nextFirst(game, seats));
    if (!next) { reason = 'そろっていない'; return; }
    n = next.seats.length;
    // 前の回に対戦した人で、いまいない人（通信が切れている・退出した）は入らない。ホストに知らせる
    left = game.seats.filter((name) => !next.seats.includes(name));
    return { ...room, lastGameId: next.id, game: next };
  }, 'はじめられませんでした。もう一度ためしてね');
  if (ok) {
    window.RoomkStats?.count('again');
    countStart(n);
    if (left.length) toast(left.join('・') + 'は、いないのでこの回には入っていないよ。戻ったら次の回から入るよ', false);
  } else if (ok === false && reason) {
    toast('対戦する人がいないよ。「待合室へ」でだれかが入るのを待ってね');
  }
}

// 待合室にもどる（「待合室へ（対戦する人を選びなおす）」・「この対決をやめる」）
async function backToLobby() {
  const game = gameOf(state.room);
  const gid = game?.id;
  const wasOver = game?.duel.phase === 'over';
  if (!wasOver && !window.confirm('この対決をやめて、待合室にもどる？')) return;
  const ok = await hostTransaction((room) => {
    const cur = gameOf(room);
    if (room.status !== STATUS.PLAY || !cur || cur.id !== gid) return;
    return { ...room, status: STATUS.WAITING, game: null };
  }, 'もどれませんでした。もう一度ためしてね');
  if (ok && wasOver) window.RoomkStats?.count('again');
}

/* ── 答える・パス・時間で進める（ルーム） ── */
// 押した時点の対決・場面（rev）と同じときだけ書く。古い操作で次の場面を変えない
async function duelTransaction(gid, rev, step, needSeat) {
  const uid = currentUid();
  const nickname = state.nickname;
  const role = state.role;
  let finished = false;
  const result = await state.roomRef.transaction((r) => {
    finished = false;
    // ホストが切れている間は書かない（参加者の画面はホストを待っていて押せない・時計も止まっている）
    if (!r || isExpired(r) || r.status !== STATUS.PLAY || r.hostConnected === false) return;
    const cur = gameOf(r);
    if (!cur || cur.id !== gid || cur.duel.rev !== rev) return;
    // needSeat: true は番の人（代わりに入れるホストも）・'self' は自分の席のある人（まぜる）・false は時間で進める端末
    const self = needSeat === 'self' ? selfSeat(cur, uid, nickname, role) : -1;
    if (needSeat === 'self' ? self < 0 : needSeat ? !mayAnswer(r, cur, cur.duel.turn, uid, nickname, role) : !mayAdvance(r, cur, uid, nickname, role)) return;
    const next = step(cur.duel, RoomkRTDB.now(), self);
    if (!next || next === cur.duel) return;
    finished = next.phase === 'over' && !cur.ended;
    return { ...r, game: { ...r.game, duel: next, ended: cur.ended || next.phase === 'over' } };
  // 手元には通る前の値を出さない（applyLocally:false）。時間で進める書き込みはホストと対戦する人の端末が
  // それぞれ送り、1つだけ通る。負けた端末に自分がくじで作った小銭が一瞬出て、同じ場面の番号のまま残るのを防ぐ
  }, undefined, false);
  if (result.committed && finished) window.RoomkStats?.count('finish');
  return result.committed;
}

async function answerRoom(value) {
  const V = viewModel();
  if (!V || !V.canAnswer() || state.answering) return;
  const D = V.duel;
  // まちがいはルームに書かない（この端末で知らせるだけ）。時計は止まらない
  if (value !== D.problem.total) { showNg(); return; }
  state.answering = true;
  try {
    await duelTransaction(V.game.id, D.rev, (duel, now) => E.answer(duel, duel.turn, value, now).state, true);
  } catch (error) {
    console.warn('[charin-baton] answer failed', error);
    toast('送れませんでした。もう一度ためしてね');
  } finally {
    state.answering = false;
  }
}

async function passRoom() {
  const V = viewModel();
  if (!V || !V.canAnswer() || state.answering) return;
  state.answering = true;
  try {
    await duelTransaction(V.game.id, V.duel.rev, (duel, now) => E.pass(duel, duel.turn, now), true);
  } catch (error) {
    console.warn('[charin-baton] pass failed', error);
    toast('パスできませんでした。もう一度ためしてね');
  } finally {
    state.answering = false;
  }
}

// まぜる（ルーム）。番でない、まだ残っている人が、番の人の小銭をならべなおす
async function jamRoom() {
  const V = viewModel();
  if (!V || V.local || state.jamming || !canJam(V, V.me)) return;
  state.jamming = true;
  try {
    await duelTransaction(V.game.id, V.duel.rev, (duel, now, self) => E.jam(duel, self, now, Math.random), 'self');
  } catch (error) {
    console.warn('[charin-baton] jam failed', error);
    toast('まぜられませんでした。もう一度ためしてね');
  } finally {
    state.jamming = false;
  }
}

// i 番の人が、いま「まぜる」を使えるか
function canJam(V, i) {
  const D = V.duel;
  return i >= 0 && D.phase === 'play' && i !== D.turn && !D.out[i] && D.jam[i] > 0 && (V.local || V.room.hostConnected !== false);
}

// 時間で進める。ホストと対戦する2人の端末がそれぞれためし、場面の番号（rev）の照合で1つだけ通る
function advanceRoom(V) {
  const key = V.key + ':' + V.duel.rev;
  if (state.tickKey === key) return;
  state.tickKey = key;
  duelTransaction(V.game.id, V.duel.rev, (duel, now) => (E.due(duel, now) ? E.tick(duel, now, Math.random) : null), false)
    .then((ok) => {
      // 端末どうしの時刻の差でまだと判定されたときは、少し待ってためしなおす
      if (!ok) setTimeout(() => { if (state.tickKey === key) state.tickKey = null; }, RETRY_MS);
    })
    .catch((error) => {
      console.warn('[charin-baton] advance failed', error);
      setTimeout(() => { if (state.tickKey === key) state.tickKey = null; }, RETRY_MS);
    });
}

/* ── 1台の画面 ── */
function saveLocal() {
  try {
    if (!state.local) return;
    state.savedAt = Date.now();
    sessionStorage.setItem(LOCAL_KEY, JSON.stringify({ duel: state.local.duel, savedAt: state.savedAt, set: state.localSet, players: state.localPlayers }));
  } catch {
    // 保存できないときは、再読み込みで続きから戻れないだけ
  }
}

function loadLocal() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(LOCAL_KEY));
    if (!saved || typeof saved !== 'object') return null;
    const duel = normDuel(saved.duel);
    if (!duel || duel.phase === 'over') return null;
    if (saved.set) state.localSet = normSet(saved.set);
    if (Array.isArray(saved.players)) state.localPlayers = normLocalPlayers(saved.players);
    // 読み込み直したら、閉じていた間は数えずに 3・2・1 からつづける
    const now = Date.now();
    return { duel: E.resume(duel, num(saved.savedAt, now), now, Math.random) };
  } catch {
    return null;
  }
}

function clearLocal() {
  try {
    sessionStorage.removeItem(LOCAL_KEY);
  } catch {
    // 何もしない
  }
}

const blankPlayer = () => ({ name: '' });
function normLocalPlayers(list) {
  const out = asList(list).slice(0, MAX_SEATS).map((p) => ({ name: String(p?.name || '').slice(0, 8) }));
  // はじめて開いたときは2人分の欄を出す（「この人を外す」で1人にすると、ひとりで数えつづける）
  if (!out.length) out.push(blankPlayer(), blankPlayer());
  while (out.length < MIN_SEATS) out.push(blankPlayer());
  return out;
}

function openLocalSetup() {
  state.localSet = normSet(state.localSet || DEFAULT_SET);
  state.localPlayers = normLocalPlayers(state.localPlayers);
  renderLocalSeats();
  buildCommon($('localCommon'), state.localSet, () => {});
  showScreen('local');
}

// 1台の画面の対戦する人の札（名前。1〜6人。1人ならひとりで数えつづける。持ち時間と小銭の種類はみんな同じ）
function renderLocalSeats() {
  const list = state.localPlayers;
  const cards = list.map((p, i) => {
    const card = makeElement('fieldset', 'cb-seat');
    card.append(makeElement('legend', 'cb-seat__title', (i + 1) + '人目'));
    const wrap = makeElement('div', 'cb-field');
    const lab = makeElement('label', 'form-label', '名前（なくてもいい）');
    lab.htmlFor = 'localName' + i;
    const inp = makeElement('input', 'form-input');
    inp.id = 'localName' + i;
    inp.type = 'text';
    inp.maxLength = 8;
    inp.autocomplete = 'off';
    inp.placeholder = (i + 1) + '人目';
    inp.value = p.name;
    inp.addEventListener('input', () => { p.name = inp.value; });
    submitOnEnter(inp, () => startLocal());
    wrap.append(lab, inp);
    card.append(wrap);
    if (list.length > MIN_SEATS) {
      const del = makeElement('button', 'cb-quiet cb-seat__del', 'この人を外す');
      del.type = 'button';
      del.dataset.once = '';
      del.addEventListener('click', () => { list.splice(i, 1); renderLocalSeats(); });
      card.append(del);
    }
    return card;
  });
  const add = makeElement('button', 'cb-quiet cb-seat__add');
  add.type = 'button';
  add.append(msIcon('person_add'), document.createTextNode('対戦する人を足す（' + MAX_SEATS + '人まで）'));
  add.hidden = list.length >= MAX_SEATS;
  add.addEventListener('click', () => {
    if (list.length >= MAX_SEATS) return;
    list.push(blankPlayer());
    renderLocalSeats();
    $('localName' + (list.length - 1))?.focus();
  });
  $('localSeats').replaceChildren(...cards, add);
}

function localNamesForDuel() {
  const used = new Set();
  return state.localPlayers.map((p, i) => {
    let name = String(p.name || '').trim().slice(0, 8) || (i + 1) + '人目';
    if (used.has(name)) name = (name + '（' + (i + 1) + '）').slice(0, 12);
    used.add(name);
    return name;
  });
}

function startLocal(first) {
  // 二度押しで対決を作りなおさない（はじまってすぐの 3・2・1 の間に、もう一度押されたら何もしない）
  const cur = state.local?.duel;
  if (state.role === 'local' && cur && cur.phase === 'ready' && Date.now() - cur.startedAt < 800) return;
  const set = normSet(state.localSet);
  const names = localNamesForDuel();
  const order = typeof first === 'number' ? first : firstOf(set, names.length);
  state.role = 'local';
  state.local = { duel: E.createDuel(duelSettings(names, set, order), Date.now(), Math.random) };
  state.input = '';
  state.renderSig = null;
  saveLocal();
  window.RoomkStats?.count('local-start');
  showScreen('game');
  startClock();
  renderGame();
}

function applyLocal(next) {
  const L = state.local;
  if (!L || next === L.duel) return;
  const first = next.phase === 'over' && L.duel.phase !== 'over';
  L.duel = next;
  if (first) {
    window.RoomkStats?.count('local-finish');
    clearLocal();
  } else {
    saveLocal();
  }
  renderGame();
}

function quitLocal() {
  const d = state.local?.duel;
  if (d && d.phase !== 'over') {
    const asked = Date.now();
    if (!window.confirm('この対決をやめて、トップへ戻る？')) {
      // 確認を出していた間は数えずに、3・2・1 からつづける
      applyLocal(E.resume(state.local.duel, asked, Date.now(), Math.random));
      return;
    }
  }
  clearLocal();
  state.local = null;
  state.role = null;
  stopClock();
  resetBoxes();
  showScreen('top');
}

/* ── 画面の更新 ── */
// 押している間は描きなおさない。ボタンを押してから離すまでの間に、ほかの人の「まぜる」や退出が届いて描きなおすと、
// 押していたボタンが作り直されて「押した」が届かない。離したあとに、まとめて描きなおす
let pressing = false;
let redrawWaiting = false;
let pressTimer = null;
function endPress() {
  if (!pressing) return;
  pressing = false;
  clearTimeout(pressTimer);
  if (!redrawWaiting) return;
  redrawWaiting = false;
  if (state.role === 'local') renderGame();
  else if (state.room) renderRoom(state.room);
}
document.addEventListener('pointerdown', () => {
  pressing = true;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(endPress, 2000);
}, true);
// 離したあとの「押した」（click）が届いてから、描きなおす
// click の途中で描くと、チェック欄の切り替え（change は click のあとに届く）が、描いた古い値にもどってしまう
document.addEventListener('click', () => setTimeout(endPress, 0));
['pointerup', 'pointercancel'].forEach((type) => document.addEventListener(type, () => setTimeout(endPress, 0), true));
window.addEventListener('blur', endPress);

function handleRoom(room) {
  if (state.role === 'guest') {
    const me = room.players?.[state.nickname];
    if (me && me.uid !== currentUid()) {
      leaveLocally('同じ名前の人が参加したので、ルームから外れました');
      return;
    }
  }
  if (state.presenceDirty) ensurePresence(true);
  else if (needsPresence(room)) ensurePresence();
  updateHostOverlay(room);
  renderRoom(room);
}

function renderRoom(room) {
  if (pressing) { redrawWaiting = true; return; }
  const playing = room.status === STATUS.PLAY && !!gameOf(room);
  const next = playing ? 'game' : 'waiting';
  if (state.currentScreen !== next) {
    if ($('zoom').open) $('zoom').close();
    state.renderSig = null;
    state.input = '';
    showScreen(next);
  }
  renderBar(room);
  if (playing) renderGame();
  else renderWaiting(room);
}

function updateHostOverlay(room) {
  if (state.role === 'guest' && room.hostConnected === false) {
    $('hostOffOverlay').hidden = false;
    // 切れたままのあいだに切れた時刻だけが新しくなったら（ホストの通信が短く揺れたとき）、期限のタイマーを仕掛けなおす。
    // 古い時刻のまま動くと「まだ期限前」で消せず、待つ画面のまま残る（2026-11-13）
    if (state.orphanTimer && state.orphanAt !== RoomkRTDB.getHostDisconnectedAt(room)) { clearTimeout(state.orphanTimer); state.orphanTimer = null; }
    if (!state.orphanTimer) {
      state.orphanAt = RoomkRTDB.getHostDisconnectedAt(room);
      const ref = state.roomRef;
      const at = RoomkRTDB.getHostDisconnectedAt(room);
      const delay = at == null ? ORPHAN_TTL_MS : Math.max(0, at + ORPHAN_TTL_MS - RoomkRTDB.now());
      state.orphanTimer = setTimeout(() => {
        state.orphanTimer = null;
        if (state.roomRef === ref && state.room) removeExpired(ref, state.room);
      }, delay);
    }
  } else {
    $('hostOffOverlay').hidden = true;
    clearTimeout(state.orphanTimer);
    state.orphanTimer = null;
  }
}

function mySeat(room) {
  const game = gameOf(room);
  const seats = room.status === STATUS.PLAY && game ? game.seats : seatList(room);
  return seats.indexOf(state.nickname);
}

function renderBar(room) {
  let me = '';
  if (state.role === 'host' || state.role === 'guest') {
    const seat = mySeat(room);
    me = (state.role === 'host' ? 'ホスト' : state.nickname) + (seat >= 0 ? '・対戦する人（' + orderLabel(seat) + '）' : state.role === 'guest' ? '・観戦中' : '');
  }
  $('barMe').hidden = !me;
  $('barMe').textContent = me;
}

function renderWaiting(room) {
  const host = state.role === 'host';
  const watch = state.role === 'spectator';
  const seats = seatList(room);
  const set = normSet(room.set);
  $('lobbyJoin').hidden = !watch;
  $('lobbyJoinCode').textContent = state.roomCode || '';

  // 対戦する人（参加している人みんな。参加した順に答える）
  const people = memberNames(room).concat(proxyNames(room)).filter((name) => !seats.includes(name));
  const ready = seats.length >= MIN_SEATS && seats.every((name) => seatable(room, name));
  let note = '';
  if (host) {
    if (seats.length < MIN_SEATS) note = 'だれかが入るか、「ホストも対戦する」をオンにすると、はじめられるよ';
    else if (seats.length === 1) note = 'ひとりで数えるよ。正解するたびに次の小銭が出て、時計が0になったらおしまい。正解した数が点数になるよ';
    else note = '上から順に答えるよ。時計が0になった人から「ここまで」で、最後まで残った人の勝ち';
  }
  $('seatNote').textContent = note;
  $('seatNote').hidden = !note;
  const row = (name, si) => {
    const proxy = !!room.proxies?.[name];
    const li = makeElement('li', 'cb-person');
    // 「端末なし」の印はホストの画面にだけ出す（子どもどうしの画面で区別しない）
    li.append(msIcon(host && proxy ? 'person_off' : 'person'));
    if (si >= 0) li.append(makeElement('span', 'cb-seat__order', orderLabel(si)));
    li.append(makeElement('span', 'cb-person__name', name));
    if (name === room.host) li.append(makeElement('span', 'cb-tag cb-tag--muted', si >= 0 ? 'ホスト' : 'ホスト（進行だけ）'));
    if (host && proxy) li.append(makeElement('span', 'cb-tag cb-tag--muted', '端末なし'));
    if (name === state.nickname && !watch) li.append(makeElement('span', 'cb-tag cb-tag--watch', 'あなた'));
    if (host && proxy) {
      const del = makeElement('button', 'cb-quiet cb-person__del', '外す');
      del.type = 'button';
      del.dataset.once = '';
      del.addEventListener('click', () => removeProxy(name));
      li.append(del);
    }
    return li;
  };
  $('lobbyPeople').replaceChildren(...seats.map((name, i) => row(name, i)), ...people.map((name) => row(name, -1)));
  $('proxyMenu').hidden = !host;
  $('hostPlaysBox').hidden = !host;
  if (host) $('hostPlays').checked = set.hostPlays;

  // 小銭の出し方（ホストは選ぶ。変えている途中の欄を作りなおさないよう、値が変わったときだけ作る）
  $('lobbyCommon').hidden = !host;
  $('lobbyCommonView').hidden = host;
  if (host) {
    const keyOf = (x) => JSON.stringify([x.time, x.kinds, x.maxCoins, x.arrange, x.first, x.jam]);
    const key = keyOf(set);
    if ($('lobbyCommon')._key !== key) {
      const common = JSON.parse(JSON.stringify(set));
      buildCommon($('lobbyCommon'), common, (path, value) => { $('lobbyCommon')._key = keyOf(common); saveSet(path, value); });
      $('lobbyCommon')._key = key;
    }
  } else {
    $('lobbyCommonView').textContent = settingSummary(set);
  }

  $('btnStartGame').hidden = !host;
  $('btnStartGame').disabled = !ready;
  $('lobbyWait').hidden = host || watch;
}

// 画面に出すための共通の形にそろえる（1台の画面とルーム）
function viewModel() {
  if (state.role === 'local') {
    const L = state.local;
    if (!L) return null;
    return {
      duel: L.duel,
      names: L.duel.settings.players.map((p) => p.name),
      now: Date.now(),
      away: () => false,
      proxy: () => false,
      mine: () => false,
      canAnswer: () => L.duel.phase === 'play',
      key: 'local:' + L.duel.startedAt,
      me: -1,
      local: true,
    };
  }
  const room = state.room;
  const game = gameOf(room);
  if (!room || !game) return null;
  const uid = currentUid();
  return {
    duel: game.duel,
    game,
    room,
    names: game.seats.slice(),
    now: roomNow(room),
    away: (i) => !seatPresent(room, game, i),
    proxy: (i) => game.proxy[i],
    mine: (i) => (state.role === 'host' || state.role === 'guest') && game.seats[i] === state.nickname && game.uids[i] === uid,
    canAnswer: () => game.duel.phase === 'play' && room.hostConnected !== false && mayAnswer(room, game, game.duel.turn, uid, state.nickname, state.role),
    mayAdvance: () => mayAdvance(room, game, uid, state.nickname, state.role),
    key: state.roomCode + ':' + game.id,
    me: selfSeat(game, uid, state.nickname, state.role),
    local: false,
  };
}

const canInput = () => { const V = viewModel(); return !!V && V.canAnswer(); };

function renderGame() {
  if (pressing) { redrawWaiting = true; return; }
  const V = viewModel();
  if (!V) return;
  const D = V.duel;
  // 同じ場面なら作りなおさない（入れている途中の数字・数字ボタンをそのまま残す）
  const n = D.settings.players.length;
  // 場面の番号に加えて、段階と小銭の組み合わせも見る（同じ番号のまま中身がかわっても作りなおす）
  const scene = D.rev + ':' + D.phase + ':' + D.turn + ':' + D.problem.key + ':' + D.startedAt;
  const sig = [V.key, scene, V.canAnswer(), V.names.map((_, i) => (V.away(i) ? 1 : 0)).join(''), state.role, state.showPad, PC_MQ.matches, D.jam.join(',') + ':' + D.problem.mix].join('|');
  if (sig === state.renderSig) { updateClock(); return; }
  // 場面が変わったら、入れている途中の数字を消す（番・小銭・答える人が変わっているため）
  const prev = state.renderSig ? state.renderSig.split('|') : [];
  if (prev[0] !== V.key || prev[1] !== scene) state.input = '';
  state.renderSig = sig;
  const live = D.phase !== 'over';
  // 結果の小銭を大きく見ている途中に次の対決が始まったら閉じる（トレーと数字キーをふさがない）
  if (live && $('zoom').open) $('zoom').close();
  const host = state.role === 'host';
  const names = V.names;
  // 1人のときは勝ち負けがなく、正解した数がその回の点数（記録も比較もしない）
  const solo = n === 1;

  // 対戦する人の札（2人のときは広い画面でトレーの左右に置く）
  $('board').classList.toggle('is-two', n === 2);
  $('cards').replaceChildren(...names.map((name, i) => {
    const out = D.out[i];
    const card = makeElement('div', 'cb-player' + (live && D.turn === i && !out ? ' is-turn' : '') + (!live && D.winner === i ? ' is-win' : '') + (out && !solo ? ' is-out' : ''));
    card.id = 'card' + i;
    const head = makeElement('p', 'cb-player__name');
    if (live && D.turn === i && !out) head.append(msIcon('play_arrow'));
    if (!live && D.winner === i) head.append(msIcon('emoji_events'));
    head.append(document.createTextNode(name + (V.mine(i) ? '（あなた）' : '')));
    const clock = makeElement('p', 'cb-player__clock');
    clock.id = 'clock' + i;
    // 残り時間のバー（数字を読まなくても、どれくらい減ったかが見える）
    const bar = makeElement('div', 'cb-player__bar');
    const fill = makeElement('span', 'cb-player__fill');
    fill.id = 'bar' + i;
    bar.append(fill);
    const tags = makeElement('div', 'cb-player__tags');
    if (out && n > 2) tags.append(makeElement('span', 'cb-tag cb-tag--muted', 'ここまで'));
    if (solo) tags.append(makeElement('span', 'cb-tag cb-tag--score', D.correct[i] + '点'));
    if (V.away(i)) tags.append(makeElement('span', 'cb-tag cb-tag--warn', '通信が切れた'));
    // 「端末なし」の印はホストの画面にだけ出す（子どもどうしの画面で区別しない）
    if (host && V.proxy(i)) tags.append(makeElement('span', 'cb-tag cb-tag--muted', '端末なし'));
    card.append(head, clock, bar, tags);
    return card;
  }));

  // いまの番を大きく出す（1台の画面で、メンターがだれの答えを入れるのか迷わないように）
  const turn = $('turnLine');
  turn.className = 'cb-turn';
  const nameOf = (i) => makeElement('span', 'cb-turn__name', V.mine(i) ? 'あなた' : names[i]);
  const text = (t) => document.createTextNode(t);
  const next = E.nextAlive(D, D.turn);
  // 3・2・1 は、はじめと、ホストが戻ったとき・読み込み直したときのつづき
  if (D.phase === 'ready') turn.replaceChildren(nameOf(D.turn), text(D.history.length || D.correct.some((c) => c > 0) || D.out.some((o) => o) ? ' からつづけるよ' : ' からはじまるよ'));
  else if (D.phase === 'play') turn.replaceChildren(nameOf(D.turn), text(' の番'));
  else if (solo && D.phase === 'reveal') turn.replaceChildren(text('次の小銭が出るよ'));
  else if (D.phase === 'reveal' || D.phase === 'out') turn.replaceChildren(text('次は '), nameOf(next), text(' の番'));
  else if (D.phase === 'pass') turn.replaceChildren(nameOf(D.turn), text(' はパス'));
  else if (solo) { turn.classList.add('is-over'); turn.replaceChildren(msIcon('flag'), text('おしまい！ '), nameOf(0), text(' は ' + D.correct[0] + '点')); }
  else { turn.classList.add('is-over'); turn.replaceChildren(msIcon('emoji_events'), nameOf(D.winner), text(' の勝ち！')); }

  // 小銭は、はじまる前とパスの間だけかくす。正解と時間切れは小銭を見せたまま、下に金額と内訳を出す
  // 「うごく」は、番の間だけ動かす（正解・時間切れの帯の間は、動いた先で止めて見せる）
  // ならべなおされたら、小銭がトレーの中をくるっと回って新しい場所へ移る（だれがまぜたかは出さない）
  const mixKey = V.key + ':' + scene;
  // problem.mix は、はじめてまぜるまで無い（0 とみなす）
  const mixN = D.problem.mix || 0;
  const mixed = state.mixSeen.startsWith(mixKey + '#') && Number(state.mixSeen.slice(mixKey.length + 1)) < mixN;
  state.mixSeen = mixKey + '#' + mixN;
  const mixFrom = mixed ? coinSpots($('tray')) : null;
  drawTray($('tray'), D.problem.coins, D.phase === 'pass' || D.phase === 'ready', D.settings.arrange === 'move' ? (D.phase === 'play' ? 'run' : 'hold') : null);
  if (mixed) mixTray($('tray'), mixFrom);
  const over = $('trayOver');
  over.hidden = !(D.phase === 'pass' || D.phase === 'ready');
  if (D.phase === 'ready') {
    const n = makeElement('p', 'cb-overlay__count');
    n.id = 'readyLeft';
    over.replaceChildren(n);
  } else if (D.phase === 'pass') {
    const left = makeElement('p', 'cb-overlay__small');
    left.id = 'passLeft';
    over.replaceChildren(makeElement('p', 'cb-overlay__big', 'パス'), left);
  } else {
    over.replaceChildren();
  }
  const band = $('trayBand');
  const lastH = D.history[D.history.length - 1];
  if (D.phase === 'reveal' && D.last) {
    band.hidden = false;
    band.className = 'cb-band cb-band--ok';
    band.replaceChildren(makeElement('p', 'cb-band__big', '正解！ ' + yen(D.last.total)), makeElement('p', 'cb-band__small', E.breakdown(D.problem.coins)));
  } else if ((D.phase === 'out' || D.phase === 'over') && lastH && lastH.how === 'timeout') {
    // 時計が0になった人の小銭。3人以上なら「○○はここまで」、2人なら「時間切れ」
    band.hidden = false;
    band.className = 'cb-band';
    const who = n > 2 && D.lastOut != null ? (V.mine(D.lastOut) ? 'あなた' : names[D.lastOut]) + 'はここまで' : '時間切れ';
    band.replaceChildren(makeElement('p', 'cb-band__big', 'この小銭は ' + yen(lastH.total)), makeElement('p', 'cb-band__small', who + '・' + E.breakdown(lastH.coins)));
  } else {
    band.hidden = true;
    band.replaceChildren();
  }

  renderInput(V);
  renderResult(V);
  renderTools(V);
  updateClock();
}

function renderInput(V) {
  const D = V.duel;
  const box = $('answerBox');
  box.replaceChildren();
  $('duel').classList.remove('is-nopad');
  if (D.phase === 'over' || state.role === 'spectator') { box.hidden = true; return; }
  box.hidden = false;
  const local = V.local;
  const seatTurnMine = V.mine(D.turn);
  // ルームで、この端末が答える番でないとき。「ここまで」の帯の間は、だれも答えないので案内だけ出す
  if (D.phase === 'out' || (!local && !(seatTurnMine || (state.role === 'host' && (V.proxy(D.turn) || V.away(D.turn)))))) {
    const who = V.names[D.turn];
    const ni = E.nextAlive(D, D.turn);
    const next = V.names[ni];
    const nextMine = V.mine(ni);
    const meOut = V.names.some((_, i) => V.mine(i) && D.out[i]);
    let note;
    if (D.phase === 'ready') note = 'もうすぐはじまるよ';
    else if (meOut) note = 'ここからは見る番だよ。最後まで見ていてね';
    else if (D.phase === 'reveal' && V.names.length === 1) note = 'もうすぐ次の小銭が出るよ';
    else if (D.phase === 'reveal' || D.phase === 'out') note = nextMine ? '次はあなたの番だよ' : '次は' + next + 'の番';
    else if (D.phase === 'pass') note = who + 'はパス。もうすぐ次の小銭が出るよ';
    else note = who + 'が数えているよ' + (nextMine ? '。次はあなたの番' : '');
    box.append(makeElement('p', 'cb-waitnote', note));
    // まぜる（ありのとき）。番でない、まだ残っている人の画面に出す
    if (!local && V.me >= 0 && D.settings.jam > 0 && !D.out[V.me] && V.me !== D.turn && (D.phase === 'play' || D.phase === 'pass')) {
      box.append(jamButton(V, V.me, 'まぜる', jamRoom));
    }
    return;
  }
  const active = V.canAnswer();
  // 正解・「ここまで」の帯の間は、金額の欄の場所に帯が出る（下のボタンは押せないまま残す）
  const revealing = D.phase === 'reveal' || D.phase === 'out';
  if (!local && state.role === 'host' && !seatTurnMine && !revealing) {
    box.append(makeElement('p', 'cb-proxynote', V.names[D.turn] + 'の番。代わりに入れてね'));
  }
  // 金額の欄。文字を打つ入力欄に見えるように、点滅するカーソルと「数字キーで入力」の案内を出す
  // （本物の入力欄にはしない。日本語入力の変換で数字がずれるのを避けるため）
  const disp = makeElement('div', 'cb-display' + (active ? ' is-active' : '') + (state.input ? '' : ' is-empty') + (Date.now() < state.ngUntil ? ' is-ng' : ''));
  disp.id = 'display';
  const kb = msIcon('keyboard', 'cb-display__kb cb-pc-only');
  const numNode = makeElement('span', 'cb-display__num', state.input);
  numNode.id = 'displayNum';
  const caret = makeElement('span', 'cb-display__caret');
  caret.setAttribute('aria-hidden', 'true');
  disp.append(kb, numNode, caret,
    makeElement('span', 'cb-display__ph cb-pc-only', '数字キーで入力'),
    makeElement('span', 'cb-display__ph cb-touch-only', '下のボタンで入力'),
    makeElement('span', 'cb-display__unit', '円'));
  const msg = makeElement('p', 'cb-ngmsg', Date.now() < state.ngUntil ? 'ちがうみたい。もう一回数えてみよう' : '');
  msg.id = 'ngMsg';
  msg.setAttribute('aria-live', 'polite');
  if (!revealing) box.append(disp, makeElement('p', 'cb-keyhint cb-pc-only', 'Enter で答える・Backspace で1つ消す'), msg);

  // 画面の数字ボタン。PC（マウスのある端末）はキーボードで打てるので、はじめは出さない。リンクで出せる
  const pc = PC_MQ.matches;
  const padOn = !pc || state.showPad;
  $('duel').classList.toggle('is-nopad', !padOn);
  if (padOn) {
    const pad = makeElement('div', 'cb-pad');
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].forEach((k) => {
      let b;
      if (k === 'del') {
        b = makeElement('button', 'cb-key cb-key--sub');
        b.append(msIcon('backspace'));
        b.setAttribute('aria-label', '1つ消す');
      } else if (k === 'ok') {
        b = makeElement('button', 'btn btn-primary cb-okkey', 'こたえる');
      } else {
        b = makeElement('button', 'cb-key', k);
      }
      b.type = 'button';
      b.disabled = !active;
      b.addEventListener('click', () => press(k));
      pad.append(b);
    });
    box.append(pad);
  }
  // パスはゲームの大事な操作なので、リンクでなく枠のボタンにする（主ボタンは「こたえる」）
  const acts = makeElement('div', 'cb-acts' + (padOn ? ' cb-acts--pad' : ''));
  const passBtn = makeElement('button', 'btn btn-secondary cb-passbtn');
  passBtn.type = 'button';
  passBtn.disabled = !active;
  passBtn.append(makeElement('span', '', 'パス'), makeElement('small', 'cb-passbtn__note', '3秒まって次へ'));
  passBtn.addEventListener('click', doPass);
  acts.append(passBtn);
  if (!padOn) {
    const ok = makeElement('button', 'btn btn-primary cb-answer', 'こたえる');
    ok.type = 'button';
    ok.disabled = !active;
    ok.addEventListener('click', () => press('ok'));
    acts.append(ok);
  }
  box.append(acts);
  // 1台の画面のまぜる: 番でない人が声で言ったら、画面を動かす人が押す
  if (local && D.settings.jam > 0 && !revealing) {
    const row = makeElement('div', 'cb-jams');
    V.names.forEach((name, i) => {
      if (i === D.turn || D.out[i]) return;
      row.append(jamButton(V, i, name + 'がまぜる', () => applyLocal(E.jam(state.local.duel, i, Date.now(), Math.random))));
    });
    if (row.childNodes.length) box.append(row);
  }
  if (pc) {
    const tog = makeElement('button', 'cb-quiet cb-padtoggle', padOn ? '画面の数字ボタンをかくす' : '画面の数字ボタンを出す');
    tog.type = 'button';
    tog.addEventListener('click', () => {
      state.showPad = !state.showPad;
      try { sessionStorage.setItem(PAD_KEY, state.showPad ? '1' : '0'); } catch { /* 何もしない */ }
      state.renderSig = null;
      renderGame();
    });
    box.append(tog);
  }
}

function jamButton(V, i, label, onClick) {
  const b = makeElement('button', 'btn btn-secondary cb-jambtn');
  b.type = 'button';
  b.append(msIcon('cyclone'), makeElement('span', '', label), makeElement('small', 'cb-jambtn__left', 'あと' + V.duel.jam[i] + '回'));
  b.disabled = !canJam(V, i);
  b.addEventListener('click', onClick);
  return b;
}

function refreshDisplay() {
  const n = $('displayNum');
  if (n) n.textContent = state.input;
  const d = $('display');
  if (d) d.classList.toggle('is-empty', !state.input);
}

function press(k) {
  if (!canInput()) return;
  if (k === 'del') { state.input = state.input.slice(0, -1); refreshDisplay(); return; }
  if (k === 'ok') { submitAnswer(); return; }
  if (state.input.length >= INPUT_MAX) return;
  if (state.input === '0') state.input = '';
  state.input += k;
  refreshDisplay();
}

function submitAnswer() {
  if (!state.input) return;
  const value = Number(state.input);
  state.input = '';
  refreshDisplay();
  if (state.role === 'local') {
    const L = state.local;
    const r = E.answer(L.duel, L.duel.turn, value, Date.now());
    if (r.result === 'ng') showNg();
    applyLocal(r.state);
  } else {
    answerRoom(value);
  }
}

function doPass() {
  if (!canInput()) return;
  state.input = '';
  refreshDisplay();
  if (state.role === 'local') applyLocal(E.pass(state.local.duel, state.local.duel.turn, Date.now()));
  else passRoom();
}

function showNg() {
  state.ngUntil = Date.now() + NG_SHOW_MS;
  const disp = $('display');
  if (disp) {
    disp.classList.remove('is-ng');
    void disp.offsetWidth; // ゆれをもう一度
    disp.classList.add('is-ng');
  }
  const msg = $('ngMsg');
  if (msg) msg.textContent = 'ちがうみたい。もう一回数えてみよう';
  refreshDisplay();
}

// 結果: 勝った人と、出た小銭の一覧（だれが解いたかは出さない。記録も残さない）
function renderResult(V) {
  const D = V.duel;
  const box = $('resultBox');
  box.replaceChildren();
  if (D.phase !== 'over') { box.hidden = true; return; }
  box.hidden = false;
  const acts = makeElement('div', 'cb-stack');
  if (V.local || state.role === 'host') {
    const again = makeElement('button', 'btn btn-primary btn-full', D.settings.players.length === 1 ? 'もう一回' : 'もう一回（先に答える人をかえる）');
    again.type = 'button';
    again.dataset.once = '';
    again.addEventListener('click', () => {
      if (V.local) startLocal((D.settings.first + 1) % D.settings.players.length);
      else playAgain();
    });
    const change = makeElement('button', 'btn btn-secondary btn-full', V.local ? '名前や設定を変える' : '待合室へ');
    change.type = 'button';
    change.dataset.once = '';
    change.addEventListener('click', () => {
      if (V.local) {
        clearLocal();
        state.local = null;
        state.role = null;
        stopClock();
        resetBoxes();
        openLocalSetup();
      } else {
        backToLobby();
      }
    });
    acts.append(again, change);
  } else if (state.role === 'guest') {
    acts.append(makeElement('p', 'cb-wait', 'ホストが次を決めるのを待っているよ'));
  }
  if (acts.childNodes.length) box.append(acts);
  const list = D.history;
  if (!list.length) return;
  box.append(makeElement('h2', 'cb-h2 mt-md', (D.settings.players.length === 1 ? 'この回で出た小銭（' : 'この対決で出た小銭（') + list.length + '回）'));
  box.append(makeElement('p', 'cb-note', '押すと大きく出て、何円玉が何枚かも見られるよ'));
  const grid = makeElement('div', 'cb-history');
  list.forEach((h, k) => {
    const b = makeElement('button', 'cb-hist');
    b.type = 'button';
    const tray = makeElement('div', 'cb-tray cb-tray--mini');
    drawTray(tray, h.coins, false);
    b.append(tray, makeElement('span', 'cb-hist__total', yen(h.total)));
    b.setAttribute('aria-label', (k + 1) + '回目 ' + yen(h.total));
    b.addEventListener('click', () => openZoom(h));
    grid.append(b);
  });
  box.append(grid);
}

function renderTools(V) {
  const box = $('tools');
  box.replaceChildren();
  if (V.local) {
    const b = makeElement('button', 'cb-quiet', V.duel.phase === 'over' ? 'トップへ戻る' : 'この対決をやめる');
    b.type = 'button';
    b.dataset.once = '';
    b.addEventListener('click', quitLocal);
    box.append(b);
  } else if (state.role === 'host' && V.duel.phase !== 'over') {
    const b = makeElement('button', 'cb-quiet', 'この対決をやめる（待合室へ）');
    b.type = 'button';
    b.dataset.once = '';
    b.addEventListener('click', backToLobby);
    box.append(b);
  }
}

function openZoom(h) {
  drawTray($('zoomTray'), h.coins, false);
  $('zoomTotal').textContent = 'ぜんぶで ' + yen(h.total);
  $('zoomBreak').textContent = E.breakdown(h.coins);
  $('zoom').showModal();
}

// 残り時間・3・2・1・パスの残りを出し、時間で進めるところがあれば進める
function updateClock() {
  if (state.currentScreen !== 'game') return;
  const V = viewModel();
  if (!V) return;
  const D = V.duel;
  const now = V.now;
  D.settings.players.forEach((_, i) => {
    const c = $('clock' + i);
    if (!c) return;
    const ms = E.remaining(D, i, now);
    const full = D.settings.players[i].time * 1000;
    const fill = $('bar' + i);
    if (fill) fill.style.width = Math.max(0, Math.min(100, (ms / full) * 100)) + '%';
    $('card' + i)?.classList.toggle('is-low', ms <= LOW_MS && D.phase !== 'over' && D.turn === i && !D.out[i]);
    c.replaceChildren(makeElement('span', 'cb-player__sec', secs(ms)), makeElement('span', 'cb-player__unit', '秒'));
    c.setAttribute('aria-label', 'のこり ' + secs(ms) + '秒');
  });
  const ready = $('readyLeft');
  if (ready && D.phase === 'ready') ready.textContent = String(Math.max(1, secs(D.phaseEnd - now)));
  const left = $('passLeft');
  if (left && D.phase === 'pass') left.textContent = 'あと ' + Math.max(1, secs(D.phaseEnd - now)) + '秒';
  if (state.ngUntil && Date.now() >= state.ngUntil) {
    state.ngUntil = 0;
    const msg = $('ngMsg');
    if (msg) msg.textContent = '';
    const disp = $('display');
    if (disp) disp.classList.remove('is-ng');
  }
  if (!E.due(D, now)) {
    // 1台の画面は、読み込み直しても続きから戻れるよう1秒ごとに残り時間をおぼえる
    if (V.local && Date.now() - state.savedAt > 1000) saveLocal();
    return;
  }
  if (V.local) applyLocal(E.tick(D, now, Math.random));
  else if (V.room.hostConnected !== false && V.mayAdvance()) advanceRoom(V);
}

/* ── いっしょに数える ── */
function openCount() {
  state.role = 'count';
  window.RoomkStats?.count('count-start');
  newCount();
  showScreen('count');
}

function newCount() {
  const C = state.count;
  C.problem = E.makeProblem(Math.random, { count: C.n, kinds: C.kinds, arrange: C.arrange, prevKey: C.problem ? C.problem.key : null });
  C.shown = false;
  renderCount();
}

function segmented(labelText, options, value, onPick) {
  const wrap = makeElement('div', 'cb-seg');
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', labelText);
  wrap.append(makeElement('span', 'cb-seg__label', labelText));
  options.forEach(([v, t]) => {
    const b = makeElement('button', 'cb-seg__btn' + (v === value ? ' is-on' : ''), t);
    b.type = 'button';
    b.setAttribute('aria-pressed', v === value ? 'true' : 'false');
    b.addEventListener('click', () => onPick(v));
    wrap.append(b);
  });
  return wrap;
}

function renderCount() {
  const C = state.count;
  const step = makeElement('div', 'cb-seg');
  step.append(makeElement('span', 'cb-seg__label', '枚数'));
  const minus = makeElement('button', 'cb-seg__btn');
  minus.type = 'button';
  minus.append(msIcon('remove'));
  minus.setAttribute('aria-label', '1枚へらす');
  minus.disabled = C.n <= 2;
  minus.addEventListener('click', () => { C.n -= 1; newCount(); });
  const plus = makeElement('button', 'cb-seg__btn');
  plus.type = 'button';
  plus.append(msIcon('add'));
  plus.setAttribute('aria-label', '1枚ふやす');
  plus.disabled = C.n >= 8;
  plus.addEventListener('click', () => { C.n += 1; newCount(); });
  step.append(minus, makeElement('span', 'cb-seg__num', C.n + '枚'), plus);
  $('countOpts').replaceChildren(
    step,
    segmented('種類', [['all', 'ぜんぶ'], ['three', '1・10・100円だけ']], C.kinds, (v) => { C.kinds = v; newCount(); }),
    segmented('ならべ方', [['scatter', 'ばらばら'], ['sort', 'そろえる'], ['move', 'うごく']], C.arrange, (v) => { C.arrange = v; newCount(); }),
  );
  drawTray($('countTray'), C.problem.coins, false, C.arrange === 'move' ? (C.shown ? 'hold' : 'run') : null);
  const ans = $('countAnswer');
  if (C.shown) ans.replaceChildren(makeElement('p', 'cb-countans__total', 'ぜんぶで ' + yen(C.problem.total)), makeElement('p', 'cb-countans__break', E.breakdown(C.problem.coins)));
  else ans.replaceChildren();
  $('btnCountGo').textContent = C.shown ? '次の小銭' : '答えを見る';
}

/* ── キーボード ── */
// 数字キー・テンキーで入れられる（全角の数字も受け付ける）
function keyDigit(event) {
  if (/^[0-9]$/.test(event.key)) return event.key;
  if (/^[０-９]$/.test(event.key)) return String(event.key.charCodeAt(0) - 0xff10);
  const m = /^Numpad([0-9])$/.exec(event.code || '');
  return m ? m[1] : null;
}

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || $('zoom').open || !$('hostOffOverlay').hidden) return;
  // あそびかた・説明スライド・QRコードを開いているときは、後ろの対決に数字や Enter を入れない
  if (document.querySelector('[aria-modal="true"].show')) return;
  const t = event.target;
  if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) && t.closest('.cb-screen.active')) return;
  if (state.currentScreen === 'game') {
    const d = keyDigit(event);
    if (d != null) { press(d); event.preventDefault(); }
    else if (event.key === 'Backspace' || event.key === 'Delete') { press('del'); event.preventDefault(); }
    else if (event.key === 'Enter' && canInput()) { press('ok'); event.preventDefault(); }
  } else if (state.currentScreen === 'count') {
    // いっしょに数える: Enter・スペースでも「答えを見る」「次の小銭」
    if (t && t.tagName === 'BUTTON') return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('btnCountGo').click(); }
  }
});

/* ── ボタン ── */
// 進行のボタン（data-once）を押すと画面が切り替わる。二度押しの2回目が、切り替わった画面の同じ場所のボタンに当たって、
// 答えを見ないまま次へ進んだり、対戦する人がふえたりしないよう、すぐあとの同じ場所の1回は捨てる
// 「外す」も同じ（行がつまって、次の人の「外す」や、下の「ホストも対戦する」が同じ場所に来る）。「外す」は、すぐあとの次の「外す」も捨てる
// （キーボードでは、選ばれているボタンが次の人の「外す」に移るので）
// （数字ボタン・「まぜる」のように続けて押すボタンと、ほかのキーボードの操作は対象にしない）
const ONCE_MS = 500;
const ONCE_PX = 12;
let onceAt = null;
document.addEventListener('click', (event) => {
  const del = !!event.target.closest?.('.cb-person__del, .cb-seat__del');
  if (event.detail === 0 && !del) return;
  if (onceAt && Date.now() - onceAt.t < ONCE_MS && ((del && onceAt.del) || (Math.abs(event.clientX - onceAt.x) <= ONCE_PX && Math.abs(event.clientY - onceAt.y) <= ONCE_PX))) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  onceAt = event.target.closest?.('[data-once]') ? { t: Date.now(), x: event.clientX, y: event.clientY, del } : null;
}, true);
// Enter を押しっぱなしにすると、くり返しの分で、次の人の「外す」まで押される
document.addEventListener('keydown', (event) => {
  if (event.repeat && event.key === 'Enter' && event.target.closest?.('.cb-person__del, .cb-seat__del')) event.preventDefault();
}, true);
function submitOnEnter(input, handler) {
  input.addEventListener('keydown', (event) => {
    // 日本語入力の確定の Enter では送らない（Safari は確定の Enter を isComposing=false・keyCode 229 で届ける）
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) handler();
  });
}

$('btnGoCreate').addEventListener('click', () => {
  setError('createError', '');
  showScreen('create');
});
$('btnGoJoin').addEventListener('click', () => {
  setError('joinError', '');
  $('joinLinkHint').hidden = true;
  showScreen('join');
});
$('btnGoLocal').addEventListener('click', openLocalSetup);
$('btnGoCount').addEventListener('click', openCount);
$('btnGoWatch').addEventListener('click', () => {
  setError('watchError', '');
  showScreen('watch-join');
});
['btnCreateBack', 'btnJoinBack', 'btnWatchBack', 'btnLocalBack', 'btnWatchEndTop'].forEach((id) => {
  $(id).addEventListener('click', () => showScreen('top'));
});
$('btnCountBack').addEventListener('click', () => {
  state.role = null;
  showScreen('top');
});
$('btnCreateRoom').addEventListener('click', createRoom);
$('btnJoinRoom').addEventListener('click', joinRoom);
submitOnEnter($('hostName'), createRoom);
submitOnEnter($('guestName'), joinRoom);
submitOnEnter($('joinCode'), joinRoom);

function openWatchFromForm() {
  const code = normalizeRoomCode($('watchCode').value);
  const imeError = roomCodeImeError(code);
  if (imeError) {
    setError('watchError', imeError);
    return;
  }
  if (!ROOM_CODE_PATTERN.test(code)) {
    setError('watchError', 'ルームコードは6文字で入れてね');
    return;
  }
  setError('watchError', '');
  enterWatch(code, true);
}
$('btnWatchOpen').addEventListener('click', openWatchFromForm);
submitOnEnter($('watchCode'), openWatchFromForm);

$('btnCopyCode').addEventListener('click', (event) => RoomkRTDB.copyRoomCode(state.roomCode, event.currentTarget));
$('btnCopyLink').addEventListener('click', (event) => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkRTDB.copyRoomLink(state.roomCode, event.currentTarget);
});
// 別の端末（スマホ・タブレット）で入る人向けに、参加用のリンクを QR コードで大きく出す（共通の RoomkQR、room-qr.js）
$('btnShowQr').addEventListener('click', () => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkQR.show(state.roomCode);
});
$('btnOpenWatch').addEventListener('click', () => {
  if (state.role !== 'host' || !state.roomCode) return;
  // ポップアップブロックを避けるため、クリックの中で同期的に開く。noopener で元のタブと切り離す
  window.open(location.pathname + '?watch=' + state.roomCode, '_blank', 'noopener');
});
$('btnLeave').addEventListener('click', leaveRoom);
$('btnOverlayLeave').addEventListener('click', leaveRoom);

$('btnAddProxy').addEventListener('click', addProxy);
$('hostPlays').addEventListener('change', (event) => saveSet(['hostPlays'], event.currentTarget.checked));
submitOnEnter($('proxyName'), addProxy);
$('btnStartGame').addEventListener('click', startGame);
$('btnLocalStart').addEventListener('click', () => startLocal());
$('btnZoomClose').addEventListener('click', () => $('zoom').close());
$('btnCountGo').addEventListener('click', () => {
  if (state.count.shown) newCount();
  else { state.count.shown = true; renderCount(); }
});
// 窓の幅が変わって PC 向け・タッチ向けの出し分けが変わったら、入力の部分を作りなおす
PC_MQ.addEventListener?.('change', () => { state.renderSig = null; if (state.currentScreen === 'game') renderGame(); });

// 参加用のリンクでひらいたとき: コードを入れた状態で参加画面を開き、名前だけ入れてもらう（コード欄は直せるように残す）
function openJoinFromLink(code) {
  setError('joinError', '');
  $('joinCode').value = code;
  $('joinLinkHint').hidden = false;
  showScreen('join');
  $('guestName').focus({ preventScroll: true });
}

// 再読み込みなどで、保存した記録から同じルームへ戻る。なければ、1台の画面の続き
function resumeFromSession() {
  if (!loadSession()) {
    resumeLocal();
    return;
  }
  tryReconnect().then((reconnected) => {
    if (!reconnected && !state.roomRef) clearSession();
  });
}

function resumeLocal() {
  const saved = loadLocal();
  if (!saved) return;
  state.role = 'local';
  state.local = saved;
  // 閉じる前に時計が0になっていたら、そこで負けとして数える
  if (saved.duel.phase === 'over') {
    window.RoomkStats?.count('local-finish');
    clearLocal();
  } else {
    saveLocal();
  }
  showScreen('game');
  startClock();
  renderGame();
}

try { state.showPad = sessionStorage.getItem(PAD_KEY) === '1'; } catch { state.showPad = false; }
showScreen('top');
const startParams = new URLSearchParams(location.search);
const watchParam = startParams.get('watch');
const roomParam = startParams.get('room');
if (watchParam !== null) {
  // みんなにみせる画面の入口。このタブでホスト・参加者として戻らないよう、再接続の記録は先に消す
  clearSession();
  const watchCode = normalizeRoomCode(watchParam);
  if (ROOM_CODE_PATTERN.test(watchCode)) {
    enterWatch(watchCode).then((ok) => {
      if (!ok) history.replaceState(null, '', location.pathname);
    });
  } else {
    toast('ルームコードが正しくないよ');
    history.replaceState(null, '', location.pathname);
  }
} else if (roomParam !== null) {
  // 参加用のリンク（?room=コード）の入口。コードを入れた状態で参加画面を開く。コードはつないだときにアドレスから外す（connectToRoom）
  const linkCode = normalizeRoomCode(roomParam);
  const saved = loadSession();
  if (!ROOM_CODE_PATTERN.test(linkCode)) {
    toast('ルームコードが正しくないよ');
    history.replaceState(null, '', location.pathname);
    resumeFromSession();
  } else if (saved && saved.roomCode === linkCode) {
    // 同じルームの記録が残っていれば、名前を入れなおさずに戻る。戻れなければ参加画面へ
    tryReconnect().then((reconnected) => {
      if (reconnected || state.roomRef) return;
      clearSession();
      openJoinFromLink(linkCode);
    });
  } else {
    // 別のルームの記録が残っていても、ひらいたリンクのルームを優先する
    if (saved) clearSession();
    openJoinFromLink(linkCode);
  }
} else {
  // ルームにいる途中で再読み込みしたときは、同じルームに戻る
  resumeFromSession();
}
