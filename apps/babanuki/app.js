/* ババ抜き — ルーム型（Realtime Database）。ルームまわりは大富豪（apps/daifugo/app.js）と同じ作り。
   ・ゲームの状態（手札・番・できごと・締め切り）は room.game に JSON の文字列で持つ。
     RTDB は空の配列を消すので、ルールの状態をそのまま置くと読み戻せないため。
   ・引く人が選んでいるカード（何枚目か）は room.aim に置く（ゲームの状態とは別。選びなおすたびに書くので）。
   ・CPU の席・通信が切れた人・まかせた人の番と、時間切れは、ホストの画面が transaction で進める
     （ホストの通信が切れている間は止まる）。
   ・手札は自分の分だけ画面に出す（DevTools で見えるのは性善説で許容）。 */
const E = window.BabanukiEngine;
const { authReady, db } = RoomkRTDB.initFirebase(firebase);
const DB_PREFIX = 'babanuki_rooms';
const SESSION_KEY = 'babanuki_session';
const ORPHAN_TTL_MS = 2 * 60 * 1000;
const PRESENCE_RETRY_MS = 3000;
const TX_RETRY_MAX = 3;
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const STATUS = { WAITING: 'waiting', PLAYING: 'playing' };
const DEFAULT_TITLE = document.title;

const MAX_GUESTS = 12;
const TICK_MS = 250;
const LEAVE_GRACE_MS = 3000;   // 通信が切れてから、CPU が代わりに引くまで待つ時間（読み込み直しならその間にもどれる）
const CPU_AIM_MS = 900;        // CPU がカードを選んでから引くまで（選んでいるカードをみんなに見せる）
const CPU_THINK_MS = 700;      // 番が来てから CPU が選ぶまで
const AUTO_AFTER = 2;          // 時間切れがこの回数続いたら CPU にまかせる
const LOG_MAX = 8;
const FLY_MS = 560;
const DRAW_ROOM_PX = 64; // 「このカードを引く」が出る分の高さ
const TURN_GLOW_MS = 1600;     // 番の人の枠の光の1回分（style.css の bb-turn と同じ）

const TIME_OPTS = [[0, 'なし'], [15, '15秒'], [30, '30秒'], [60, '60秒']];
const DEFAULT_TIME = { limit: 0 };

const state = {
  role: null,          // 'host' | 'guest' | 'spectator'
  nickname: null,
  roomCode: null,
  roomRef: null,
  room: null,
  view: null,
  joinedAt: null,
  currentScreen: null,
  timerInterval: null,
  orphanTimer: null,
  orphanAt: null,
  connectedRef: null,
  connectedCallback: null,
  roomCallback: null,
  isConnected: false,
  presenceDirty: false,
  presenceAt: 0,
  leaving: false,
  busy: false,
  watchTimer: null,
  tickTimer: null,
  roomFold: null,
  // ホストだけが使う
  hostBusy: false,
  cpuKey: null,
  cpuPlan: null,       // { pos, mix, at, aimed }
  awaySince: {},
  seenAway: null,
  tickRound: null,
  // 端末の中だけで持つ状態
  acting: false,
  pick: null,          // 自分が選んでいるカード { round, seq, pos, mix }
  fxSeq: -1,
  fxRound: -1,
  fxMyTurn: false,
  gameCache: { raw: null, val: null },
  rulesKey: null,
};
const $ = (id) => document.getElementById(id);

/* ── 共通 ── */
function showScreen(id) {
  if (id === 'game' && state.currentScreen !== 'game') window.scrollTo(0, 0);
  document.querySelectorAll('.bb-screen').forEach((node) => node.classList.remove('active'));
  $('screen-' + id).classList.add('active');
  state.currentScreen = id;
  $('roomBar').hidden = !state.roomRef;
  const fold = id === 'game';
  $('roomBar').classList.toggle('is-fold', fold);
  $('btnRoomMore').hidden = !fold;
  if (state.roomFold !== fold) { setRoomMore(false); state.roomFold = fold; }
  if (id !== 'game' && state.role !== 'spectator') document.title = DEFAULT_TITLE;
}

function setRoomMore(open) {
  $('roomBar').classList.toggle('is-open', open);
  $('btnRoomMore').setAttribute('aria-expanded', open ? 'true' : 'false');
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
  if (/^CPU/i.test(value)) return '「CPU」ではじまる名前は使えないよ';
  return '';
}

function currentUid() {
  return firebase.auth().currentUser?.uid || null;
}

function serverTimestamp() {
  return firebase.database.ServerValue.TIMESTAMP;
}

function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = String(value);
  return node;
}

function msIcon(name, className) {
  const node = el('span', 'material-symbols-rounded' + (className ? ' ' + className : ''), name);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function parseJson(raw) {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/* ── ルームの読み取り ── */
function byJoined(a, b) {
  return (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0) || String(a.name).localeCompare(String(b.name), 'ja');
}

function settingsOf(room) {
  const limit = Number(room?.settings?.time?.limit);
  return { time: { limit: TIME_OPTS.some(([v]) => v === limit) ? limit : DEFAULT_TIME.limit } };
}

// ゲームの状態を読む。壊れていたら null（読み取り専用の画面はキャッシュを使い、書きかえるときは毎回読み直す）
function parseGame(raw, fresh = false) {
  if (!fresh && state.gameCache.raw === raw) return state.gameCache.val;
  const G = parseJson(raw);
  const n = Array.isArray(G?.seats) ? G.seats.length : 0;
  const ok = n >= E.PLAYERS_MIN && n <= E.PLAYERS_MAX
    && G.seats.every((x) => x && typeof x.id === 'string' && typeof x.name === 'string')
    && G.s && Array.isArray(G.s.hands) && G.s.hands.length === n && Number.isInteger(G.s.seq)
    && Array.isArray(G.s.mix) && Array.isArray(G.s.done);
  const val = ok ? {
    seats: G.seats,
    first: Number(G.first) || 0,
    s: G.s,
    log: Array.isArray(G.log) ? G.log.filter((x) => x && typeof x.text === 'string') : [],
    logN: Number(G.logN) || 0,
    deadline: Number(G.deadline) || null,
    auto: G.auto && typeof G.auto === 'object' ? G.auto : {},
    timeouts: G.timeouts && typeof G.timeouts === 'object' ? G.timeouts : {},
  } : null;
  if (!fresh) state.gameCache = { raw, val };
  return val;
}

// 席の人のいまの様子。CPU の席・通信が切れた人・まかせた人は CPU が動かす。
// self: ホストの画面で使うとき。ホスト自身の席は、この画面が動いているので在室とみなす
function seatState(room, G, i, self = false) {
  const seat = G.seats[i];
  if (!seat || seat.cpu) return { kind: 'cpu', away: false, auto: false, cpu: true };
  const away = seat.name === room.host ? !self && room.hostConnected === false : !room.players?.[seat.name];
  const auto = !!G.auto[seat.id];
  return { kind: 'human', away, auto, cpu: away || auto };
}

// 画面に出すための形にそろえる（席は id: 'p:名前' か 'c:CPUのキー'）
function makeView(room) {
  const G = room.status === STATUS.PLAYING ? parseGame(room.game) : null;
  const people = [];
  Object.entries(room.players || {}).forEach(([name, p]) => {
    people.push({ id: 'p:' + name, name, kind: 'human', joinedAt: p?.joinedAt, away: name === room.host && room.hostConnected === false && state.role !== 'host' });
  });
  Object.entries(room.cpus || {}).forEach(([key, c]) => {
    people.push({ id: 'c:' + key, name: String(c?.name || 'CPU'), kind: 'cpu', joinedAt: c?.joinedAt });
  });
  people.sort(byJoined);
  if (G) {
    G.seats.forEach((seat, i) => {
      let p = people.find((x) => x.id === seat.id);
      if (!p) {
        p = { id: seat.id, name: seat.name, kind: seat.cpu ? 'cpu' : 'human' };
        people.push(p);
      }
      const st = seatState(room, G, i, state.role === 'host');
      p.away = st.away;
      p.auto = st.auto;
      // ホストの通信が切れているあいだは、だれも代わりに進めない（CPU とは数えない）
      p.hostAway = st.away && seat.name === room.host;
    });
  }
  const settings = settingsOf(room);
  const round = Number(room.round) || 0;
  return {
    code: state.roomCode,
    phase: G ? 'play' : 'lobby',
    people,
    seats: G ? G.seats.map((x) => x.id) : [],
    seatNames: G ? G.seats.map((x) => x.name) : [],
    hostId: 'p:' + room.host,
    hostPlays: !!room.hostPlays,
    time: settings.time,
    game: G ? G.s : null,
    log: G ? G.log : [],
    deadline: G ? G.deadline : null,
    round,
    aim: G ? aimOf(room.aim, G.s, round) : null,
    G,
  };
}

// いま有効な「選んでいるカード」（いまの番・いまの並びのものだけ）
function aimOf(aim, g, round) {
  if (!aim || typeof aim !== 'object' || g.over) return null;
  const from = E.targetOf(g);
  const pos = Number(aim.pos);
  if (Number(aim.round) !== round || Number(aim.seq) !== g.seq || Number(aim.by) !== g.turn) return null;
  if (from < 0 || Number(aim.mix) !== (g.mix[from] || 0)) return null;
  if (!Number.isInteger(pos) || pos < 0 || pos >= g.hands[from].length) return null;
  return { pos, from };
}

const myId = () => (state.nickname ? 'p:' + state.nickname : null);
const personOf = (R, id) => R.people.find((p) => p.id === id);
const seatName = (R, i) => R.seatNames[i] || '（いない人）';
const seatPerson = (R, i) => personOf(R, R.seats[i]);
const dueSeats = (g) => (g.over ? [] : [g.turn]);
function cpuSeat(R, i) {
  const p = seatPerson(R, i);
  if (!p) return true;
  if (p.hostAway) return false;
  return p.kind === 'cpu' || !!p.away || !!p.auto;
}
// あそぶ人（「はじめる」で席に入る人）
const canSit = (R) => R.people.filter((p) => (p.kind === 'cpu' || !p.away) && (p.id !== R.hostId || R.hostPlays));
const players = (R) => canSit(R).slice(0, E.PLAYERS_MAX);
const discardedPairs = (g) => Math.floor((53 - g.hands.reduce((a, h) => a + h.length, 0)) / 2);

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
    console.warn('[babanuki] expired room cleanup failed', error);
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

/* ── ゲームを進める ── */
function pushLog(G, text) {
  if (!text) return;
  G.logN += 1;
  G.log.push({ n: G.logN, text });
  if (G.log.length > LOG_MAX) G.log.shift();
}

function resetClock(G, settings) {
  G.deadline = !G.s.over && settings.time.limit ? RoomkRTDB.now() + settings.time.limit * 1000 : null;
}

// できごと（みんなに見える分だけ。何を引いたかは書かない。そろって捨てたカードは書く）
function describe(G, g, cause) {
  const L = g.last;
  const name = (i) => (G.seats[i] ? G.seats[i].name : '（いない人）');
  const human = G.seats[L.by] && !G.seats[L.by].cpu;
  const who = name(L.by) + (cause === 'cpu' && human ? '（CPUが代わり）' : '');
  const pre = cause === 'timeout' ? '時間切れ。' : '';
  const parts = [pre + who + 'が ' + name(L.from) + 'から1枚引いた'];
  if (L.pair) parts.push(L.pair.map(E.cardLabel).join('と') + 'がそろって捨てた');
  L.done.forEach((i) => parts.push(name(i) + 'があがり！（' + (g.places.indexOf(i) + 1) + '番）'));
  if (g.over) parts.push('おしまい！');
  return parts.join('　');
}

function applyDraw(G, i, pos, mix, cause, settings) {
  const ng = E.draw(G.s, i, pos, mix);
  if (!ng) return false;
  G.s = ng;
  pushLog(G, describe(G, ng, cause));
  resetClock(G, settings);
  return true;
}

// 時間切れ: CPU が代わりに1枚引く
function timeUp(G, i, settings) {
  const p = E.cpuPick(G.s);
  if (!p || !applyDraw(G, i, p.pos, p.mix, 'timeout', settings)) {
    resetClock(G, settings);
    return;
  }
  const seat = G.seats[i];
  G.timeouts[seat.id] = (Number(G.timeouts[seat.id]) || 0) + 1;
  if (G.timeouts[seat.id] >= AUTO_AFTER && !G.auto[seat.id]) {
    G.auto[seat.id] = true;
    pushLog(G, seat.name + 'は時間切れが' + AUTO_AFTER + '回続いたので、CPUが代わりに引くよ（「自分でやる」でもどれる）');
  }
}

function startText(G) {
  const g = G.s;
  const name = (i) => G.seats[i].name;
  const pairs = g.last.pairs.reduce((a, b) => a + b, 0);
  const parts = ['配ったよ。そろっていた' + pairs + '組を、はじめに捨てた'];
  g.last.done.forEach((i) => parts.push(name(i) + 'は配ったときにぜんぶそろって、あがり！'));
  if (!g.over) parts.push(name(g.turn) + 'が ' + name(E.targetOf(g)) + 'から引くところから');
  return parts.join('。');
}

// 送信後に通信が切れた・同じ端末の ref.child('aim').set() と重なって中止された transaction は、やり直す
// （中止は 'disconnect' か 'set'。やり直しは今の値から計算しなおすので、二重には進まない）
async function txRetry(ref, update) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ref.transaction(update);
    } catch (error) {
      const m = error?.message;
      if ((m !== 'disconnect' && m !== 'set') || attempt >= TX_RETRY_MAX) throw error;
    }
  }
}

// ゲームの状態を transaction で書きかえる。mutate が false を返したら書かない。
// round: 押した時点の回。配りなおすをはさんだ古い操作を、新しい回に当てはめないように確かめる
async function gameTx(mutate, failMessage, round) {
  const ref = state.roomRef;
  if (!ref) return null;
  const uid = currentUid();
  let finished = false;
  try {
    const result = await txRetry(ref, (room) => {
      finished = false;
      if (!room || isExpired(room) || room.status !== STATUS.PLAYING) return;
      if (round != null && (Number(room.round) || 0) !== round) return;
      const G = parseGame(room.game, true);
      if (!G) return;
      const settings = settingsOf(room);
      const wasOver = G.s.over;
      if (!mutate(room, G, settings, uid)) return;
      finished = !wasOver && G.s.over;
      return { ...room, game: JSON.stringify(G) };
    });
    if (result.committed && finished) window.RoomkStats?.count('finish');
    return result.committed;
  } catch (error) {
    console.warn('[babanuki] game update failed', error);
    if (failMessage) toast(failMessage);
    return null;
  }
}

// この画面の人の席（名前の持ち主であることも確かめる）
function mySeatIn(room, G, uid) {
  if (!state.nickname || state.role === 'spectator') return -1;
  const owns = state.role === 'host' ? room.hostUid === uid && room.host === state.nickname : room.players?.[state.nickname]?.uid === uid;
  if (!owns) return -1;
  return G.seats.findIndex((x) => !x.cpu && x.name === state.nickname);
}

// 自分で1枚引く
async function drawCard(pos, mix) {
  if (state.acting || !state.view?.game) return;
  state.acting = true;
  const seq = state.view.game.seq;
  const round = state.view.round;
  try {
    let stale = false;
    const ok = await gameTx((room, G, settings, uid) => {
      stale = false;
      if (G.s.seq !== seq) return false;
      const i = mySeatIn(room, G, uid);
      if (i < 0 || G.s.turn !== i) return false;
      const from = E.targetOf(G.s);
      if (from >= 0 && (G.s.mix[from] || 0) !== mix) { stale = true; return false; }
      if (!applyDraw(G, i, pos, mix, 'self', settings)) return false;
      const id = G.seats[i].id;
      G.auto[id] = false;
      G.timeouts[id] = 0;
      return true;
    }, '引けませんでした。もう一度ためしてね', round);
    state.pick = null;
    if (ok === false) toast(stale ? '相手が手札をまぜたよ。もう一度選んでね' : 'そのあいだに番が変わったよ', false);
  } finally {
    state.acting = false;
  }
}

// 選んでいるカードをみんなに見せる（ゲームの状態とは別のところに置く）
function sendAim(R, pos, mix) {
  const ref = state.roomRef;
  if (!ref || !R.game) return;
  ref.child('aim').set({ round: R.round, seq: R.game.seq, by: R.game.turn, pos, mix }).catch((error) => {
    console.warn('[babanuki] aim failed', error);
  });
}

// 自分の手札をまぜる
async function mixMine() {
  if (state.acting || !state.view?.game) return;
  state.acting = true;
  const round = state.view.round;
  const seq = state.view.game.seq;
  const myIdx = state.view.seats.indexOf(myId());
  const before = myIdx >= 0 ? state.view.game.mix[myIdx] || 0 : -1;
  try {
    await gameTx((room, G, settings, uid) => {
      const i = mySeatIn(room, G, uid);
      // 押したあとに引かれた・まぜたなら、そのときの手札でないのでまぜない
      if (i < 0 || G.s.seq !== seq || (G.s.mix[i] || 0) !== before) return false;
      const ng = E.mix(G.s, i);
      if (!ng) return false;
      G.s = ng;
      return true;
    }, 'まぜられませんでした。もう一度ためしてね', round);
  } finally {
    state.acting = false;
  }
}

// 「自分でやる」: CPU にまかせていたのをもどす
async function takeBack() {
  const round = state.view?.round;
  await gameTx((room, G, settings, uid) => {
    const i = mySeatIn(room, G, uid);
    if (i < 0 || !G.auto[G.seats[i].id]) return false;
    const id = G.seats[i].id;
    G.auto[id] = false;
    G.timeouts[id] = 0;
    pushLog(G, G.seats[i].name + 'が自分で引くのにもどった');
    if (dueSeats(G.s).includes(i)) {
      resetClock(G, settings);
      room.aim = null; // CPUが選んでいたカードは引きつがない
    }
    return true;
  }, 'もどせませんでした。もう一度ためしてね', round);
}

/* ── ホストが進める（CPU・時間切れ・通信が切れた人） ── */
async function hostRun(mutate, round) {
  if (state.hostBusy) return null;
  state.hostBusy = true;
  try {
    return await gameTx(mutate, '', round);
  } finally {
    state.hostBusy = false;
  }
}

function hostTick() {
  const room = state.room;
  const R = state.view;
  if (state.role !== 'host' || !room || !R || R.phase !== 'play' || state.hostBusy || state.leaving || !state.isConnected) return;
  // もどった直後は、考える時間を入れなおす（ensurePresence）まで進めない。古い締め切りで時間切れにしないように
  if (room.hostConnected === false) return;
  const g = R.game;
  const G = R.G;
  if (g.over) return;
  const now = Date.now();
  if (state.tickRound !== R.round) {
    state.tickRound = R.round;
    state.seenAway = null;
    state.awaySince = {};
    state.cpuKey = null;
    state.cpuPlan = null;
  }

  // 席の人の通信が切れた・もどったら、できごとに書く（自分の番にもどったら、考える時間をはじめから）
  const awayNow = {};
  G.seats.forEach((seat, i) => {
    if (seat.cpu || g.done[i]) return;
    const st = seatState(room, G, i, true);
    awayNow[seat.id] = st.away;
    if (st.away && !state.awaySince[seat.id]) state.awaySince[seat.id] = now;
    if (!st.away) delete state.awaySince[seat.id];
  });
  if (!state.seenAway) state.seenAway = awayNow;
  const changed = Object.keys(awayNow).filter((id) => !!state.seenAway[id] !== awayNow[id]);
  if (changed.length) {
    const snapshot = awayNow;
    hostRun((rm, GG, settings) => {
      changed.forEach((id) => {
        const i = GG.seats.findIndex((x) => x.id === id);
        if (i < 0) return;
        if (snapshot[id]) pushLog(GG, GG.seats[i].name + 'の通信が切れた。もどるまでCPUが代わりに引くよ');
        else {
          pushLog(GG, GG.seats[i].name + 'がもどってきた');
          GG.timeouts[id] = 0;
          if (!GG.auto[id] && dueSeats(GG.s).includes(i)) resetClock(GG, settings);
        }
      });
      return true;
    }, R.round).then((ok) => { if (ok === true) state.seenAway = snapshot; });
    return;
  }

  const i = g.turn;
  const since = state.awaySince[G.seats[i]?.id];
  const grace = !!since && now - since < LEAVE_GRACE_MS;
  if (cpuSeat(R, i) && !grace) {
    // CPU: 少し考えて、引くカードを選ぶ（みんなに見せる）→ 少し待って引く
    // 相手がまぜても選びなおさない（まぜ続けられて引けなくならないように）。選んだ位置のまま引く
    const key = R.round + ':' + g.seq + ':' + i;
    if (state.cpuKey !== key) {
      state.cpuKey = key;
      state.cpuPlan = { at: now + CPU_THINK_MS, aimed: false };
      return;
    }
    const plan = state.cpuPlan;
    if (!plan || now < plan.at) return;
    if (!plan.aimed) {
      const p = E.cpuPick(g);
      if (!p) return;
      Object.assign(plan, p, { aimed: true, at: now + CPU_AIM_MS });
      sendAim(R, p.pos, p.mix);
      return;
    }
    const seq = g.seq;
    hostRun((rm, GG, settings) => {
      if (GG.s.seq !== seq || GG.s.turn !== i || !seatState(rm, GG, i, true).cpu) return false;
      // みんなに見せた位置と引く位置をそろえる（あとから別の選択が書かれていたら、選びなおす）
      const a = rm.aim;
      if (!a || Number(a.round) !== R.round || Number(a.seq) !== seq || Number(a.by) !== i || Number(a.pos) !== plan.pos) return false;
      return applyDraw(GG, i, plan.pos, null, 'cpu', settings);
    }, R.round).then((ok) => {
      // 引けなかったら（そのあいだに相手がまぜたなど）、選びなおす
      if (ok === false) state.cpuKey = null;
    });
  } else if (!cpuSeat(R, i) && R.deadline && RoomkRTDB.now() >= R.deadline) {
    const seq = g.seq;
    const deadline = R.deadline;
    hostRun((rm, GG, settings) => {
      if (GG.s.seq !== seq || GG.deadline !== deadline || seatState(rm, GG, i, true).cpu) return false;
      timeUp(GG, i, settings);
      return true;
    }, R.round);
  }
}

/* ── 再接続用の記録（手札は保存しない） ── */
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
  ['lobbyPeople', 'lobbyRulesView', 'lobbyRules', 'players', 'spread', 'news', 'log', 'hand', 'resultList', 'gameRules'].forEach((id) => $(id).replaceChildren());
  state.rulesKey = null;
  state.pick = null;
  state.fxSeq = -1;
  state.fxRound = -1;
  state.fxMyTurn = false;
  document.getElementById('fxLayer')?.replaceChildren();
}

function cleanupRoom() {
  clearInterval(state.timerInterval);
  state.tickTimer?.stop();
  clearTimeout(state.orphanTimer);
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  if (state.connectedRef && state.connectedCallback) state.connectedRef.off('value', state.connectedCallback);
  if (state.roomRef && state.role !== 'spectator') RoomkRTDB.cancelRoomOnDisconnect(state.roomRef);
  clearTimeout(state.watchTimer);
  Object.assign(state, {
    role: null,
    nickname: null,
    roomCode: null,
    roomRef: null,
    room: null,
    view: null,
    joinedAt: null,
    timerInterval: null,
    tickTimer: null,
    orphanTimer: null,
    orphanAt: null,
    connectedRef: null,
    connectedCallback: null,
    roomCallback: null,
    isConnected: false,
    presenceDirty: false,
    presenceAt: 0,
    leaving: false,
    watchTimer: null,
    hostBusy: false,
    cpuKey: null,
    cpuPlan: null,
    awaySince: {},
    seenAway: null,
    tickRound: null,
    acting: false,
  });
  clearSession();
  resetBoxes();
  $('hostOffOverlay').hidden = true;
  $('btnOpenWatch').hidden = true;
  $('roomBar').hidden = true;
}

function leaveLocally(message, isError = true) {
  cleanupRoom();
  showScreen('top');
  if (message) toast(message, isError);
}

function connectToRoom(role, nickname, code, ref, joinedAt) {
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
    console.warn('[babanuki] room listener failed', error);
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
  state.tickTimer = startTicker(() => {
    hostTick();
    updateTimer();
  });
}

// ホストのタブは「みんなにみせる画面」を開くと裏に回る。裏のタブのタイマーは間引かれるので、進行の時計は Worker で回す
function startTicker(fn) {
  try {
    const src = 'function tick() { postMessage(0); setTimeout(tick, ' + TICK_MS + '); } tick();';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = fn;
    return { stop: () => worker.terminate() };
  } catch {
    const id = setInterval(fn, TICK_MS);
    return { stop: () => clearInterval(id) };
  }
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

// 接続のたびに切断時の予約を張り直し、自分の在室を確かめる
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
      await ref.transaction((room) => {
        if (!room || room.hostUid !== uid || isExpired(room)) return;
        if (room.hostConnected === true && room.hostDisconnectedAt == null) return;
        const next = { ...room, hostConnected: true, hostDisconnectedAt: null };
        // 切れていた間はだれも引けなかったので、いまの番の考える時間をはじめからにする（時間切れに数えない）
        const G = room.hostConnected === false && room.status === STATUS.PLAYING ? parseGame(room.game, true) : null;
        if (G && G.deadline && !G.s.over) {
          resetClock(G, settingsOf(room));
          next.game = JSON.stringify(G);
        }
        return next;
      });
    } else if (role === 'guest') {
      await ref.child('players/' + nickname).onDisconnect().remove();
      let full = false;
      await ref.transaction((room) => {
        full = false;
        if (!room || isExpired(room) || room.players?.[nickname] || nickname === room.host) return;
        // 席のある人（もどってくる人）は人数の上限を見ない
        const G = room.status === STATUS.PLAYING ? parseGame(room.game, true) : null;
        const seated = !!G && G.seats.some((x) => !x.cpu && x.name === nickname);
        if (!seated && Object.keys(room.players || {}).length - 1 >= MAX_GUESTS) {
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
      if (full && state.roomRef === ref && !state.leaving) {
        await RoomkRTDB.cancelRoomOnDisconnect(ref);
        leaveLocally('このルームはいっぱいだよ');
      }
    }
  } catch (error) {
    console.warn('[babanuki] presence recovery failed', error);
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
          hostPlays: true,
          hostConnected: true,
          hostDisconnectedAt: null,
          createdAt: serverTimestamp(),
          round: 0,
          cpuN: 0,
          settings: { time: { ...DEFAULT_TIME } },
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
    console.warn('[babanuki] create failed', err);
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
      if (nickname === room.host || (stale && !mine)) { reason = '名前'; return; }
      // あそんでいる途中に、席のある人が入りなおすときは、人数の上限を見ない
      const G = room.status === STATUS.PLAYING ? parseGame(room.game, true) : null;
      const seated = !!G && G.seats.some((x) => !x.cpu && x.name === nickname);
      if (mine) rejoinAt = Number(stale.joinedAt) || joinedAt;
      else if (!seated && Object.keys(room.players || {}).length - 1 >= MAX_GUESTS) { reason = '満員'; return; }
      return {
        ...room,
        players: {
          ...(room.players || {}),
          [nickname]: { isHost: false, uid, joinedAt: rejoinAt || joinedAt },
        },
      };
    });
    if (!result.committed) {
      const messages = {
        '見つからない': 'ルームが見つからないよ。コードを確かめてね',
        '終了': 'このルームは終わったみたい',
        '名前': 'その名前は使われているよ。少し変えてみてね',
        '満員': 'このルームはいっぱいだよ',
      };
      setError('joinError', messages[reason] || '参加できませんでした。もう一度ためしてね');
      return;
    }
    connectToRoom('guest', nickname, code, ref, rejoinAt || joinedAt);
  } catch (err) {
    console.warn('[babanuki] join failed', err);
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
  state.busy = true;
  $('btnGoCreate').disabled = true;
  $('btnGoJoin').disabled = true;
  $('btnGoWatch').disabled = true;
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
      if (saved.nickname === room.host) return false;
      const player = room.players?.[saved.nickname];
      if (player && (player.isHost || player.uid !== uid)) return false;
      if (player) joinedAt = Number(player.joinedAt) || joinedAt;
    } else {
      return false;
    }
    if (state.roomRef) return false;
    connectToRoom(saved.role, saved.nickname, saved.roomCode, ref, joinedAt);
    return true;
  } catch (error) {
    console.warn('[babanuki] reconnect failed', error);
    return false;
  } finally {
    release?.();
    state.busy = false;
    $('btnGoCreate').disabled = false;
    $('btnGoJoin').disabled = false;
    $('btnGoWatch').disabled = false;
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
  if (role === 'guest' && state.view?.phase === 'play' && state.view.seats.includes(myId()) && !state.view.game.over
    && !window.confirm('退出すると、あなたの番はCPUが代わりに引くよ。同じ名前で入りなおすと、また自分で引けるよ。退出しますか？')) return;
  state.busy = true;
  state.leaving = true;
  try {
    await RoomkRTDB.cancelRoomOnDisconnect(ref);
    if (role === 'host') {
      await ref.remove();
    } else {
      // 自分の在室だけを消す（席と手札はゲームが終わるまで残す。入りなおせるように）
      await ref.transaction((room) => {
        if (!room) return;
        const mine = room.players?.[nickname];
        if (mine && mine.uid !== uid) return; // 手元に席がないだけなら、サーバーの値で確かめる（やめると、席を残したままトップにもどる）
        const next = { ...(room.players || {}) };
        delete next[nickname];
        return { ...room, players: next };
      });
    }
  } catch (error) {
    console.warn('[babanuki] leave failed', error);
    toast('退出できませんでした。もう一度ためしてね');
    state.leaving = false;
    state.busy = false;
    ensurePresence(true);
    if (state.room) handleRoom(state.room);
    return;
  }
  state.busy = false;
  leaveLocally('');
}

/* ── 画面の更新 ── */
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
  const R = makeView(room);
  state.view = R;
  if (R.phase === 'lobby') {
    state.seenAway = null;
    state.awaySince = {};
    renderLobby(R);
    showScreen('lobby');
  } else {
    renderGame(R);
    showScreen('game');
  }
}

function updateHostOverlay(room) {
  if (state.role === 'guest' && room.hostConnected === false) {
    $('hostOffOverlay').hidden = false;
    // 切れたままのあいだに切れた時刻だけが新しくなったら、期限のタイマーを仕掛けなおす（rtdb.md「再接続」）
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

/* ── 待合室 ── */
// concurrent: 待合室の設定のように、ルームを読み直して1項目だけ変える操作。前の保存が終わる前に押しても捨てない
async function hostTransaction(update, failMessage, concurrent) {
  if (state.role !== 'host' || (!concurrent && state.busy) || !state.roomRef) return null;
  if (!concurrent) state.busy = true;
  const uid = currentUid();
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.hostUid !== uid || isExpired(room)) return;
      return update(room);
    });
    return result.committed;
  } catch (error) {
    console.warn('[babanuki] host action failed', error);
    toast(failMessage);
    return null;
  } finally {
    if (!concurrent) state.busy = false;
  }
}

const SETTING_FAIL = '設定を変えられませんでした。もう一度ためしてね';
function setTimeLimit(limit) {
  return hostTransaction((room) => {
    if (room.status !== STATUS.WAITING) return;
    return { ...room, settings: { ...(room.settings || {}), time: { limit } } };
  }, SETTING_FAIL, true);
}

function setHostPlays(value) {
  return hostTransaction((room) => (room.status === STATUS.WAITING ? { ...room, hostPlays: !!value } : undefined), SETTING_FAIL, true);
}

function addCpu() {
  return hostTransaction((room) => {
    if (room.status !== STATUS.WAITING) return;
    const R = makeView(room);
    if (players(R).length >= E.PLAYERS_MAX) return;
    const n = (Number(room.cpuN) || 0) + 1;
    return { ...room, cpuN: n, cpus: { ...(room.cpus || {}), ['c' + n]: { name: 'CPU ' + n, joinedAt: RoomkRTDB.now() } } };
  }, 'CPUを足せませんでした。もう一度ためしてね');
}

// 「外す」を続けて2回押すと、行がつまって、2回目が次のCPUに当たる。押してから0.5秒は受けつけない
let removedAt = -Infinity;
function removeCpu(key) {
  if (performance.now() - removedAt < 500) return;
  removedAt = performance.now();
  return hostTransaction((room) => {
    if (room.status !== STATUS.WAITING || !room.cpus?.[key]) return;
    const cpus = { ...room.cpus };
    delete cpus[key];
    return { ...room, cpus, cpuN: Object.keys(cpus).length ? room.cpuN : 0 };
  }, 'CPUを外せませんでした。もう一度ためしてね');
}

// もう一回の席: 同じ人たちの席をまぜる（引く順番を変える。2026-12-18 フィードバック）。
// 3人からは、時計回りのまわり順が前の回と同じにならないようにする（2人では、まわり順は1通り）
function shuffleSeats(seats) {
  const ring = (list) => {
    const ids = list.map((x) => x.id);
    const k = ids.indexOf(seats[0].id);
    return ids.slice(k).concat(ids.slice(0, k)).join('|');
  };
  const before = ring(seats);
  let next = seats;
  for (let n = 0; n < 20; n++) {
    next = E.shuffle(seats.slice());
    if (seats.length < 3 || ring(next) !== before) break;
  }
  return next;
}

// 配る（again: 同じ人たちでもう一回。席をまぜ、はじめに引く人は、前の回にはじめに引いた人の次の人）
async function startGame(again = false) {
  let count = 0;
  const ok = await hostTransaction((room) => {
    if (again ? room.status !== STATUS.PLAYING : room.status !== STATUS.WAITING) return;
    let seats;
    let first = 0;
    if (again) {
      const old = parseGame(room.game, true);
      if (!old || !old.s.over) return;
      const nextId = old.seats[((Number(old.first) || 0) + 1) % old.seats.length].id;
      seats = shuffleSeats(old.seats);
      first = Math.max(0, seats.findIndex((x) => x.id === nextId));
    } else {
      seats = players(makeView(room)).map((p) => ({ id: p.id, name: p.name, cpu: p.kind === 'cpu' }));
    }
    if (seats.length < E.PLAYERS_MIN) return;
    const settings = settingsOf(room);
    const G = {
      seats,
      first,
      s: E.newGame(seats.length, undefined, first),
      log: [], logN: 0, deadline: null, auto: {}, timeouts: {},
    };
    if (again && seats.length >= 3) pushLog(G, '席をまぜたよ。引く順番がかわる');
    pushLog(G, startText(G));
    resetClock(G, settings);
    count = seats.length;
    return { ...room, status: STATUS.PLAYING, round: (Number(room.round) || 0) + 1, game: JSON.stringify(G), aim: null };
  }, 'はじめられませんでした。もう一度ためしてね');
  if (ok) {
    window.RoomkStats?.count(again ? 'again' : 'start');
    window.RoomkStats?.count('players-' + count);
  }
}

function backToLobby() {
  return hostTransaction((room) => (room.status === STATUS.PLAYING ? { ...room, status: STATUS.WAITING, game: null, aim: null } : undefined),
    '待合室にもどれませんでした。もう一度ためしてね');
}

function segment(name, opts, value, onPick) {
  const seg = el('div', 'bb-seg');
  seg.style.setProperty('--n', String(opts.length));
  opts.forEach(([v, label]) => {
    const lb = el('label', 'bb-seg__opt');
    const r = el('input');
    r.type = 'radio';
    r.name = name;
    r.value = String(v);
    r.checked = value === v;
    r.addEventListener('change', () => onPick(v));
    lb.append(r, el('span', '', label));
    seg.append(lb);
  });
  return seg;
}

function rulesEditor(box, R) {
  const fs = el('fieldset', 'bb-fieldset');
  fs.append(el('legend', 'bb-legend', '1回に考える時間'));
  fs.append(segment('time-limit', TIME_OPTS, R.time.limit, (v) => setTimeLimit(v)));
  fs.append(el('p', 'bb-note', '時間をすぎると、CPUが代わりに1枚引く。' + AUTO_AFTER + '回続けて時間切れになった人は、CPUが代わりに引く（「自分でやる」でもどれる）。'));
  box.replaceChildren(fs);
}

function rulesSummary(R) {
  const items = [
    ['カード', 'トランプ52枚とジョーカー1枚'],
    ['考える時間', R.time.limit ? R.time.limit + '秒（時間切れはCPUが代わりに1枚引く）' : 'なし'],
  ];
  return items.map(([k, v]) => {
    const li = el('li', 'bb-rulesview__item');
    li.append(el('span', 'bb-rulesview__key', k), el('span', 'bb-rulesview__val', v));
    return li;
  });
}

function renderLobby(R) {
  const isHost = state.role === 'host';
  const watch = state.role === 'spectator';
  $('lobbyJoin').hidden = !watch;
  $('lobbyJoinCode').textContent = R.code || '';

  const inGame = new Set(players(R).map((p) => p.id));
  $('lobbyPeople').replaceChildren(...R.people.map((p) => {
    const li = el('li', 'bb-person');
    li.append(msIcon(p.kind === 'cpu' ? 'smart_toy' : 'person'), el('span', 'bb-person__name', p.name + (p.id === myId() && !watch ? '（あなた）' : '')));
    if (p.id === R.hostId) li.append(el('span', 'bb-tag bb-tag--muted', 'ホスト'));
    if (p.kind === 'cpu') li.append(el('span', 'bb-tag bb-tag--cpu', 'CPU'));
    if (p.away) li.append(el('span', 'bb-tag bb-tag--warn', '通信が切れた'));
    else li.append(el('span', 'bb-tag ' + (inGame.has(p.id) ? 'bb-tag--play' : 'bb-tag--watch'), inGame.has(p.id) ? 'あそぶ' : '見る'));
    if (isHost && p.kind === 'cpu') {
      const del = el('button', 'bb-quiet bb-person__del', '外す');
      del.type = 'button';
      del.addEventListener('click', () => removeCpu(p.id.slice(2)));
      li.append(del);
    }
    return li;
  }));
  const n = inGame.size;
  let note = 'あそぶ人 ' + n + '人（' + E.PLAYERS_MIN + '〜' + E.PLAYERS_MAX + '人）。';
  if (n < E.PLAYERS_MIN) note += 'あと' + (E.PLAYERS_MIN - n) + '人でいっしょにあそべるよ。' + (isHost ? 'CPUを足してもいい' : '');
  else if (canSit(R).length > E.PLAYERS_MAX) note += E.PLAYERS_MAX + '人をこえた人は、見る人になるよ';
  $('lobbyCount').textContent = note;
  $('lobbyHostSeat').hidden = !isHost;
  if (isHost) {
    $('hostPlays').checked = !!R.hostPlays;
    $('btnAddCpu').disabled = n >= E.PLAYERS_MAX;
  }

  $('lobbyRules').hidden = !isHost;
  $('lobbyRulesView').hidden = isHost;
  if (isHost) {
    const key = JSON.stringify(R.time);
    if (state.rulesKey !== key) {
      rulesEditor($('lobbyRules'), R);
      state.rulesKey = key;
    }
  } else $('lobbyRulesView').replaceChildren(...rulesSummary(R));

  $('lobbyHost').hidden = !isHost;
  if (isHost) $('btnStartGame').disabled = n < E.PLAYERS_MIN;
  $('lobbyWait').hidden = isHost || watch;
}

/* ── あそんでいる間 ── */
function cardEl(c, tag) {
  const joker = E.isJoker(c);
  const red = !joker && (E.suitOf(c) === 'H' || E.suitOf(c) === 'D');
  const b = el(tag || 'span', 'bb-card' + (joker ? ' is-joker' : red ? ' is-red' : ''));
  if (joker) {
    b.append(msIcon('sentiment_very_satisfied', 'bb-card__face'), el('span', 'bb-card__suit bb-card__suit--joker', 'JOKER'));
  } else {
    b.append(el('span', 'bb-card__rank', E.rankLabel(E.rankOf(c))), el('span', 'bb-card__suit', E.SUIT_MARK[E.suitOf(c)]));
  }
  b.setAttribute('aria-label', E.cardLabel(c));
  return b;
}

function backEl(tag) {
  const b = el(tag || 'span', 'bb-card bb-card--back');
  b.setAttribute('aria-label', '裏向きのカード');
  return b;
}

// 自分（下）以外の席の置き場所。時計回りに 左→上（左から）→右。グリッドは12列×3行（2行目の4〜9列が場）
// 8人（ほかの人が7人）のときは、上に5つは入らないので、自分の左下・右下（3行目のはし）にも置く: 左下→左→上3つ→右→右下
function seatSlots(k) {
  const L = { row: 2, col: '1 / 4', side: 'left' };
  const Rt = { row: 2, col: '10 / 13', side: 'right' };
  const top = (m) => Array.from({ length: m }, (_, j) => ({ row: 1, col: (1 + (12 / m) * j) + ' / ' + (1 + (12 / m) * (j + 1)), side: 'top' }));
  if (k <= 0) return [];
  if (k === 1) return [{ row: 1, col: '4 / 10', side: 'top' }];
  if (k === 2) return [L, Rt];
  if (k >= 7) return [{ row: 3, col: '1 / 4', side: 'lower-left' }, L, ...top(k - 4), Rt, { row: 3, col: '10 / 13', side: 'lower-right' }];
  return [L, ...top(k - 2), Rt];
}

// いちばん新しい手で起きたこと（みんなに見える分だけ）
function centerNews(R, g) {
  const L = g.last;
  if (!L || L.kind !== 'draw') return [];
  const name = (i) => seatName(R, i);
  const out = [['info', name(L.by) + 'が ' + name(L.from) + 'から1枚引いた', L.pair ? '' : 'そろわなかった']];
  if (L.pair) out.push(['pair', 'そろった！', L.pair.map(E.cardLabel).join('と') + 'を捨てた']);
  L.done.forEach((i) => out.push(['win', name(i) + 'があがり！', (g.places.indexOf(i) + 1) + '番']));
  return out;
}

// 引いた人・引かれた人にだけ出す、何が動いたか
function privateNote(R, g, myIdx) {
  const L = g.last;
  if (!L || L.kind !== 'draw' || myIdx < 0) return '';
  if (L.by === myIdx) {
    const got = E.cardLabel(L.card);
    if (L.pair) return seatName(R, L.from) + 'から ' + got + ' を引いた。' + E.cardLabel(L.pair[0]) + 'とそろったので捨てたよ';
    if (L.joker) return seatName(R, L.from) + 'から ジョーカー を引いた…！ 手札のどこかに入ったよ';
    return seatName(R, L.from) + 'から ' + got + ' を引いた。そろわなかったので、手札に入れたよ（光っているカード）';
  }
  if (L.from === myIdx) {
    return seatName(R, L.by) + 'に ' + E.cardLabel(L.card) + ' を引かれたよ' + (L.joker ? '（ジョーカーがなくなった！）' : '');
  }
  return '';
}

function renderGame(R) {
  const g = R.game;
  const isHost = state.role === 'host';
  const watch = state.role === 'spectator';
  const myIdx = watch ? -1 : R.seats.indexOf(myId());
  const drawer = g.over ? -1 : g.turn;
  const target = g.over ? -1 : E.targetOf(g);
  const fresh = R.round === state.fxRound && g.seq !== state.fxSeq;
  const before = fresh ? seatRects(R, myIdx) : null;
  // 番や並びが変わったら、自分の選びかけは消す
  if (state.pick && (state.pick.round !== R.round || state.pick.seq !== g.seq || drawer !== myIdx || state.pick.mix !== (g.mix[target] || 0))) state.pick = null;

  // あそぶ人（卓のまわりの置き場所。自分＝見る人なら最初の席を下に、そこから時計回りに 左→上→右）
  const bottom = myIdx >= 0 ? myIdx : 0;
  const n = R.seats.length;
  const others = Array.from({ length: n - 1 }, (_, k) => (bottom + 1 + k) % n);
  const slots = seatSlots(others.length);
  const slotOf = new Map([[bottom, { row: 3, col: '4 / 10' }]]);
  others.forEach((i, k) => slotOf.set(i, slots[k]));
  $('center').style.gridColumn = others.length >= 2 ? '4 / 10' : '1 / 13';
  $('players').replaceChildren(...R.seats.map((id, i) => {
    const p = personOf(R, id);
    const turn = i === drawer;
    const box = el('div', 'bb-player' + (turn ? ' is-turn' : '') + (i === target ? ' is-target' : '') + (g.done[i] ? ' is-done' : '') + (i === myIdx ? ' is-me' : ''));
    box.dataset.seat = String(i);
    const top = el('div', 'bb-player__top');
    top.append(msIcon(p && p.kind === 'cpu' ? 'smart_toy' : 'person', 'bb-player__icon'));
    top.append(el('span', 'bb-player__name', seatName(R, i) + (i === myIdx ? '（あなた）' : '')));
    const count = el('span', 'bb-player__count');
    if (!g.done[i]) count.append(el('strong', '', String(g.hands[i].length)), document.createTextNode('枚'));
    top.append(count);
    const backs = el('div', 'bb-backs');
    backs.setAttribute('aria-hidden', 'true');
    if (!g.done[i] && !g.over) backs.append(...Array.from({ length: Math.min(14, g.hands[i].length) }, () => el('span', 'bb-back')));
    const tags = el('div', 'bb-player__tags');
    const place = g.places.indexOf(i);
    if (g.over) tags.append(el('span', 'bb-tag ' + (i === g.loser ? 'bb-tag--muted' : 'bb-tag--win'), i === g.loser ? 'ジョーカーが残った' : (place + 1) + '番'));
    else if (g.done[i] && place >= 0) tags.append(el('span', 'bb-tag bb-tag--win', (place + 1) + '番であがり'));
    else if (turn) tags.append(el('span', 'bb-tag bb-tag--turn', '引く番'));
    else if (i === target) tags.append(el('span', 'bb-tag bb-tag--target', '引かれる'));
    if (!g.over && p && p.hostAway) tags.append(el('span', 'bb-tag bb-tag--warn', '通信が切れた'));
    else if (!g.over && p && p.away) tags.append(el('span', 'bb-tag bb-tag--warn', '通信が切れた・CPUが代わり'));
    else if (!g.over && p && p.auto) tags.append(el('span', 'bb-tag bb-tag--cpu', 'CPUが代わり'));
    box.append(top, backs, tags);
    if (turn && !g.over) {
      const tm = el('div', 'bb-player__time');
      tm.hidden = true;
      tm.append(el('span', 'bb-player__timebar'), el('span', 'bb-player__timenum'));
      box.append(tm);
    }
    // 自分の席は、下に固定した手札の欄に番・枚数を出すので、卓の上では隠す（結果の画面では出す）
    if (i === myIdx && !g.over) box.classList.add('is-self');
    const slot = slotOf.get(i);
    box.style.gridRow = String(slot.row);
    box.style.gridColumn = slot.col;
    box.dataset.side = slot.side || (i === bottom ? 'bottom' : 'top');
    return box;
  }));

  // 真ん中: 引かれる人の手札（裏向き）。引く人の画面では押せる
  const mine = drawer === myIdx && myIdx >= 0 && !cpuSeat(R, myIdx);
  // 読み込み直したあとも、選んでいたカードの続きから（「このカードを引く」を出す）
  if (mine && !state.pick && R.aim) state.pick = { round: R.round, seq: g.seq, pos: R.aim.pos, mix: g.mix[target] || 0 };
  const aimPos = mine && state.pick ? state.pick.pos : R.aim ? R.aim.pos : -1;
  if (target >= 0) {
    $('centerHead').textContent = (target === myIdx ? 'あなた' : seatName(R, target)) + 'の手札'
      + (mine ? '（1枚選んでね）' : aimPos >= 0 ? '（' + (drawer === myIdx ? 'CPU' : seatName(R, drawer)) + 'が選んでいるカード）' : '');
    $('spread').replaceChildren(...g.hands[target].map((c, k) => {
      const b = backEl(mine ? 'button' : 'span');
      if (k === aimPos) b.classList.add('is-aim');
      if (mine) {
        b.type = 'button';
        b.setAttribute('aria-label', '左から' + (k + 1) + '枚目' + (k === aimPos ? '（選んでいる）' : ''));
        b.addEventListener('click', () => pickCard(k));
      }
      return b;
    }));
    $('spread').classList.toggle('is-pickable', mine);
  } else {
    $('centerHead').textContent = '';
    $('spread').replaceChildren();
  }
  $('center').hidden = g.over;

  const news = g.over ? [] : centerNews(R, g);
  $('news').replaceChildren(...news.map(([kind, head, sub]) => {
    const row = el('div', 'bb-news__item bb-news__item--' + kind);
    row.append(el('strong', 'bb-news__head', head));
    if (sub) row.append(el('span', 'bb-news__sub', sub));
    return row;
  }));
  $('news').hidden = !news.length;
  $('trash').textContent = '捨てたカード ' + discardedPairs(g) + '組';
  const logs = R.log.slice();
  $('log').replaceChildren(...logs.map((x, k) => el('li', 'bb-log__item' + (k === logs.length - 1 ? ' is-new' : ''), x.text)));

  // いまの番
  let status = '';
  if (g.over) status = 'おしまい！';
  else if (myIdx >= 0 && g.done[myIdx]) status = 'あがり！（' + (g.places.indexOf(myIdx) + 1) + '番）。みんなが終わるまで見ていてね';
  else if (drawer === myIdx && !mine) status = 'あなたの番は、CPUが代わりに引くよ';
  else if (mine) status = 'あなたが引く番。' + seatName(R, target) + 'の手札から1枚選んでね';
  else if (target === myIdx) status = seatName(R, drawer) + 'が、あなたのカードを選んでいるよ' + (cpuSeat(R, drawer) ? '（CPU）' : '');
  else status = seatName(R, drawer) + 'が ' + seatName(R, target) + 'から引く番' + (cpuSeat(R, drawer) ? '（CPUが引くよ）' : '');
  $('gameStatus').textContent = status;
  const myTurnNow = mine; // CPUが代わりに引いている間は、自分の番の合図を出さない
  $('gameStatus').classList.toggle('is-mine', myTurnNow || target === myIdx);
  $('turnBox').hidden = g.over;
  const seatedNow = myIdx >= 0 && !g.over;
  $('myCount').hidden = !seatedNow || g.done[myIdx];
  $('myCount').textContent = seatedNow ? 'のこり' + g.hands[myIdx].length + '枚' : '';
  $('dock').classList.toggle('is-seated', seatedNow);
  $('dock').classList.toggle('is-myturn', myTurnNow);
  $('dock').classList.toggle('is-target', seatedNow && target === myIdx);
  $('myTurnMark').hidden = !myTurnNow;
  if (!watch) document.title = myTurnNow ? '●あなたの番 | ' + DEFAULT_TITLE : DEFAULT_TITLE;
  updateTimer();

  // 自分の手札（並びはそのまま。引かれる人には、選ばれているカードに印）
  $('mine').hidden = !seatedNow;
  if (seatedNow) renderMine(R, g, myIdx, target);

  // 結果
  $('result').hidden = !g.over;
  if (g.over) {
    const winners = g.places.filter((i) => i !== g.loser);
    $('resultList').replaceChildren(...winners.map((i, k) => {
      const li = el('li', 'bb-result__item' + (i === myIdx ? ' is-me' : ''));
      li.append(el('span', 'bb-result__place', (k + 1) + '番'), el('span', 'bb-result__name', seatName(R, i) + (i === myIdx ? '（あなた）' : '')));
      return li;
    }));
    $('resultLast').textContent = g.loser >= 0 ? 'ジョーカーは、' + (g.loser === myIdx ? 'あなた' : seatName(R, g.loser)) + 'のところに残ったよ' : '';
    $('resultHost').hidden = !isHost;
    $('resultWait').hidden = isHost || watch;
  }

  $('gameRules').replaceChildren(...rulesSummary(R));
  $('gameTools').hidden = !isHost || g.over;

  const phase = -(Date.now() % TURN_GLOW_MS) + 'ms';
  document.querySelectorAll('#players .bb-player.is-turn').forEach((b) => { b.style.animationDelay = phase; });
  const myTurnStart = myTurnNow && !state.fxMyTurn;
  state.fxMyTurn = myTurnNow;
  if (R.round !== state.fxRound) {
    state.fxRound = R.round;
    state.fxSeq = g.seq;
  } else if (fresh) {
    state.fxSeq = g.seq;
    runFx(R, g, before, myIdx);
  }
  if (myTurnStart) requestAnimationFrame(showSpread);
  if (myTurnStart && motionOK()) {
    $('mine').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 480, easing: 'ease-out' });
  }
}

// 自分の番になったとき、引くカードが下に固定した手札の欄にかくれていたら（または上に流れていたら）、見える所まで送る
function showSpread() {
  if (state.currentScreen !== 'game' || !$('spread').classList.contains('is-pickable')) return;
  const top = $('centerHead').getBoundingClientRect().top - 8;
  // 選ぶと「このカードを引く」が出て手札の欄が高くなる分もあけておく
  const under = $('spread').getBoundingClientRect().bottom + DRAW_ROOM_PX - $('dock').getBoundingClientRect().top;
  const by = top < 0 ? top : Math.min(under, top);
  if (top < 0 || by > 0) window.scrollBy({ top: by, behavior: motionOK() ? 'smooth' : 'auto' });
}

function renderMine(R, g, myIdx, target) {
  const me = personOf(R, myId());
  const done = g.done[myIdx];
  const L = g.last;
  $('autoBanner').hidden = !(me && me.auto) || done;
  $('mineDone').hidden = !done;
  $('mineDone').textContent = done ? 'あがり！ 手札はもうないよ' : '';
  const note = privateNote(R, g, myIdx);
  $('gotNote').hidden = !note;
  $('gotNote').textContent = note;
  $('gotNote').classList.toggle('is-joker', !!(L && L.kind === 'draw' && L.joker && (L.by === myIdx || L.from === myIdx)));
  const aimed = target === myIdx && R.aim ? R.aim.pos : -1;
  // 引いて手札に入ったカード（まぜて位置が変わっても光らせる）
  const got = L && L.kind === 'draw' && L.by === myIdx && !L.pair ? L.card : null;
  $('hand').hidden = done;
  $('hand').replaceChildren(...g.hands[myIdx].map((c, k) => {
    const node = cardEl(c);
    if (k === aimed) node.classList.add('is-aimed');
    if (c === got) node.classList.add('is-got');
    return node;
  }));
  const myTurn = !g.over && g.turn === myIdx && !cpuSeat(R, myIdx);
  $('actDraw').hidden = !myTurn || !state.pick;
  $('actMix').hidden = done || g.hands[myIdx].length < 2;
}

// 引く人が裏向きのカードを押した: はじめは選ぶ（みんなに見せる）、同じカードをもう一度押すと引く
function pickCard(pos) {
  const R = state.view;
  const g = R?.game;
  if (!g || g.over || state.acting) return;
  const myIdx = R.seats.indexOf(myId());
  if (g.turn !== myIdx) return;
  const target = E.targetOf(g);
  const mix = g.mix[target] || 0;
  if (state.pick && state.pick.pos === pos && state.pick.seq === g.seq && state.pick.mix === mix) {
    drawCard(pos, mix);
    return;
  }
  state.pick = { round: R.round, seq: g.seq, pos, mix };
  sendAim(R, pos, mix);
  renderGame(R);
}

function updateTimer() {
  const R = state.view;
  const g = R && R.game;
  const show = !!(R && R.phase === 'play' && g && !g.over && R.deadline && R.time.limit && !cpuSeat(R, g.turn));
  $('timer').hidden = !show;
  const seatTimers = document.querySelectorAll('#players .bb-player__time');
  seatTimers.forEach((t) => { t.hidden = !show; });
  if (!show) return;
  const left = Math.max(0, R.deadline - RoomkRTDB.now());
  const sec = Math.ceil(left / 1000);
  const pct = Math.min(100, (left / (R.time.limit * 1000)) * 100) + '%';
  seatTimers.forEach((t) => {
    t.querySelector('.bb-player__timebar').style.setProperty('--left', pct);
    t.querySelector('.bb-player__timenum').textContent = sec + '秒';
    t.classList.toggle('is-low', sec <= 5);
  });
  $('timerNum').textContent = 'のこり ' + sec + '秒';
  $('timerBar').style.width = pct;
  $('timer').classList.toggle('is-low', sec <= 5);
}

/* ── 動き（引いたカードが席から席へ。そろった2枚は真ん中へ）。音は鳴らさない。動きを減らす設定なら出さない ── */
function motionOK() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches && !document.hidden;
}

function rectCenter(r) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// 席の位置（自分の席は卓の上では隠しているので、下の手札の欄）。描きかえる前にとっておく
function seatRects(R, myIdx) {
  const out = {};
  R.seats.forEach((id, i) => {
    if (i === myIdx) {
      const r = $('hand').getBoundingClientRect();
      if (r.width) out[i] = r;
      return;
    }
    const box = $('players').querySelector('[data-seat="' + i + '"]');
    if (box && box.offsetParent) out[i] = box.getBoundingClientRect();
  });
  const aimed = $('spread').querySelector('.is-aim');
  if (aimed) out.aim = aimed.getBoundingClientRect();
  return out;
}

function fxLayer() {
  let layer = $('fxLayer');
  if (!layer) {
    layer = el('div', 'bb-fx');
    layer.id = 'fxLayer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);
  }
  return layer;
}

function fxGhost(node, x, y) {
  node.classList.add('bb-fx__card');
  node.style.left = x + 'px';
  node.style.top = y + 'px';
  fxLayer().append(node);
  return node;
}

function runFx(R, g, before, myIdx) {
  const L = g.last;
  if (!L || L.kind !== 'draw' || !motionOK() || !before) return;
  const fromR = before.aim || before[L.from];
  const toR = before[L.by];
  if (!fromR || !toR) return;
  const s = rectCenter(fromR);
  const t = rectCenter(toR);
  // 何を引いたかは、引いた人と引かれた人にだけ表で見せる
  const show = myIdx >= 0 && (L.by === myIdx || L.from === myIdx);
  const node = fxGhost(show ? cardEl(L.card) : backEl(), t.x, t.y);
  const a = node.animate([
    { transform: 'translate(-50%, -50%) translate(' + (s.x - t.x) + 'px, ' + (s.y - t.y) + 'px) scale(1.1)', opacity: 1 },
    { transform: 'translate(-50%, -50%) translate(' + ((s.x - t.x) / 2) + 'px, ' + ((s.y - t.y) / 2 - 40) + 'px) rotate(-8deg) scale(1.15)', opacity: 1, offset: 0.5 },
    { transform: 'translate(-50%, -50%) scale(0.85)', opacity: L.pair ? 1 : 0 },
  ], { duration: FLY_MS, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
  a.finished.then(() => {
    node.remove();
    if (!L.pair) return;
    // そろった2枚: 引いた人の席から真ん中（捨てたカード）へ、表向きで
    const trash = $('trash').getBoundingClientRect();
    const c = trash.width ? rectCenter(trash) : t;
    L.pair.forEach((card, k) => {
      const p = fxGhost(cardEl(card), c.x + (k ? 18 : -18), c.y);
      const b = p.animate([
        { transform: 'translate(-50%, -50%) translate(' + (t.x - c.x) + 'px, ' + (t.y - c.y) + 'px) scale(0.85)', opacity: 1 },
        { transform: 'translate(-50%, -50%) rotate(' + (k ? 8 : -8) + 'deg) scale(1)', opacity: 1, offset: 0.6 },
        { transform: 'translate(-50%, -50%) rotate(' + (k ? 8 : -8) + 'deg) scale(0.9)', opacity: 0 },
      ], { duration: 900, easing: 'ease-in-out', fill: 'both' });
      b.finished.then(() => p.remove(), () => p.remove());
    });
  }, () => node.remove());
  [...$('news').children].forEach((x, k) => {
    x.classList.add('is-fresh');
    x.style.setProperty('--i', String(k));
  });
  if (g.over) {
    [...$('resultList').children].forEach((x, k) => {
      x.classList.add('is-reveal');
      x.style.setProperty('--i', String(k));
    });
  }
}

/* ── みんなにみせる画面（見るだけ。書き込まない） ── */
async function enterWatch(code, fromForm = false) {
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
    history.replaceState(null, '', location.pathname + '?watch=' + code);
    return true;
  } catch (error) {
    console.warn('[babanuki] watch failed', error);
    fail('接続できませんでした。もう一度ためしてね');
    return false;
  } finally {
    state.busy = false;
    $('btnWatchOpen').disabled = false;
  }
}

function connectWatch(code, ref) {
  state.role = 'spectator';
  state.tickTimer?.stop();
  state.tickTimer = startTicker(updateTimer);
  document.title = 'みんなにみせる画面 | ババ抜き | あそびのたな';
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
    console.warn('[babanuki] watch listener failed', error);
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

function stopWatch() {
  clearTimeout(state.watchTimer);
  state.tickTimer?.stop();
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  Object.assign(state, { role: null, roomCode: null, roomRef: null, room: null, view: null, roomCallback: null, watchTimer: null, tickTimer: null });
  resetBoxes();
  $('hostOffOverlay').hidden = true;
  $('roomBar').hidden = true;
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

/* ── ボタン ── */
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
$('btnCreateBack').addEventListener('click', () => showScreen('top'));
$('btnJoinBack').addEventListener('click', () => showScreen('top'));
$('btnCreateRoom').addEventListener('click', createRoom);
$('btnJoinRoom').addEventListener('click', joinRoom);
submitOnEnter($('hostName'), createRoom);
submitOnEnter($('guestName'), joinRoom);
submitOnEnter($('joinCode'), joinRoom);
$('btnRoomMore').addEventListener('click', () => setRoomMore(!$('roomBar').classList.contains('is-open')));
$('btnCopyCode').addEventListener('click', (event) => RoomkRTDB.copyRoomCode(state.roomCode, event.currentTarget));
$('btnCopyLink').addEventListener('click', (event) => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkRTDB.copyRoomLink(state.roomCode, event.currentTarget);
});
$('btnShowQr')?.addEventListener('click', () => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkQR.show(state.roomCode);
});

function openJoinFromLink(code) {
  setError('joinError', '');
  $('joinCode').value = code;
  $('joinLinkHint').hidden = false;
  showScreen('join');
  $('guestName').focus({ preventScroll: true });
}

function resumeFromSession() {
  if (!loadSession()) return;
  tryReconnect().then((reconnected) => {
    if (!reconnected && !state.roomRef) clearSession();
  });
}
$('btnGoWatch').addEventListener('click', () => {
  setError('watchError', '');
  showScreen('watch-join');
});
$('btnWatchBack').addEventListener('click', () => showScreen('top'));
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
$('btnWatchEndTop').addEventListener('click', () => showScreen('top'));
$('btnOpenWatch').addEventListener('click', () => {
  if (state.role !== 'host' || !state.roomCode) return;
  window.open(location.pathname + '?watch=' + state.roomCode, '_blank', 'noopener');
});
$('btnLeave').addEventListener('click', leaveRoom);
$('btnOverlayLeave').addEventListener('click', leaveRoom);

$('hostPlays').addEventListener('change', (event) => setHostPlays(event.currentTarget.checked));
$('btnAddCpu').addEventListener('click', addCpu);
$('btnStartGame').addEventListener('click', () => startGame(false));
$('btnDraw').addEventListener('click', () => {
  if (state.pick) drawCard(state.pick.pos, state.pick.mix);
});
$('btnMix').addEventListener('click', mixMine);
$('btnSelf').addEventListener('click', takeBack);
$('btnAgain').addEventListener('click', () => startGame(true));
$('btnRelobby').addEventListener('click', backToLobby);
$('btnStop').addEventListener('click', () => {
  if (window.confirm('この回をやめて、待合室にもどる？')) backToLobby();
});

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
  // 参加用のリンク（?room=コード）の入口
  const linkCode = normalizeRoomCode(roomParam);
  const saved = loadSession();
  if (!ROOM_CODE_PATTERN.test(linkCode)) {
    toast('ルームコードが正しくないよ');
    history.replaceState(null, '', location.pathname);
    resumeFromSession();
  } else if (saved && saved.roomCode === linkCode) {
    tryReconnect().then((reconnected) => {
      if (reconnected || state.roomRef) return;
      clearSession();
      openJoinFromLink(linkCode);
    });
  } else {
    if (saved) clearSession();
    openJoinFromLink(linkCode);
  }
} else {
  resumeFromSession();
}
