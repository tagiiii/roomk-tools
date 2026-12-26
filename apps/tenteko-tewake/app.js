/* てんてこてわけ
   題材（ごはん・せんたく・おべんとう・そうじ）を1つ選び、みんなが同時に札（品）を進めて、そろえる協力ゲーム。
   - 札は番号の小さい順に、手のあいた人が取る（play/claim/{番号} の transaction）。だれかを待つ人が出ない
   - 仕上げた札は play/done/{番号} に結果の印だけを書く（だれが仕上げたかは書かない・出さない）
   - 道具をたのむ・わたすは play/asks/{札_手順}
   - ホストの操作（設定・はじめる・おしまい・待合室へ）は、hostUid を確かめるルームの transaction
   どの札がどの品か・だれがどの道具を持つかは、seed から端末ごとに計算する（engine.js）。 */

const DATA = window.TENTEKO_TEWAKE_DATA;
const Engine = window.TentekoEngine;
const { authReady, db } = RoomkRTDB.initFirebase(firebase);
const DB_PREFIX = 'tentekotewake_rooms';
const SESSION_KEY = 'tentekotewake_session';
const ZUKAN_KEY = 'tentekotewake_zukan';
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const ORPHAN_TTL_MS = 2 * 60 * 1000;
const PRESENCE_RETRY_MS = 3000; // 在室の直しをくり返すときの間
const MAX_GUESTS = 9;   // ホストと合わせて10人
const STATUS = { WAITING: 'waiting', PLAY: 'play', RESULT: 'result' };
const READY_MS = 4000;      // 「はじめる」から動きだすまで
const HOLD_MS = 900;        // 押しつづける手順にかかる時間
const HOLD_CLICK = 0.34;    // 押しつづけるかわりに、短く押したときに進む量（3回で終わる）
const SKIP_GUARD_MS = 800;  // 「たのむ」のすぐあとの「なしで進む」は、このあいだ受け付けない
const THANKS_MS = 5000;     // 「ありがとう」を出しておく時間
const FLASH_MS = 1600;      // 仕上がった札を見せておく時間
const NEWS_MS = 6000;       // 「そろった」の知らせを出しておく時間
const TICK_MS = 100;
const SLOT_COUNT = 2;
const MINUTES = [2, 3, 5];
const THEME_IDS = DATA.themes.map((t) => t.id);
const DEFAULT_SETTINGS = { hostPlays: true, theme: 'gohan', minutes: 3, level: 'normal' };
const CLEAN = '-';          // まちがいのない札の印

const $ = (id) => document.getElementById(id);
const rand = (a) => a[Math.floor(Math.random() * a.length)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = (name, cls) => {
  const s = el('span', 'material-symbols-rounded' + (cls ? ' ' + cls : ''), name);
  s.setAttribute('aria-hidden', 'true');
  return s;
};
// 絵（apps/tenteko-tewake/art/{名前}.webp）。読めないときは、下のアイコンがそのまま出る
const ART_V = '20261216c';
const artLoaded = new Set();
function pic(name, iconName, cls) {
  const box = el('span', 'tw-pic' + (cls ? ' ' + cls : ''));
  box.setAttribute('aria-hidden', 'true');
  box.appendChild(icon(iconName, 'tw-pic__icon'));
  if (!name) return box;
  const img = document.createElement('img');
  img.className = 'tw-pic__img';
  img.alt = '';
  img.decoding = 'async';
  img.width = 240;
  img.height = 240;
  if (artLoaded.has(name)) box.classList.add('has-img');
  img.addEventListener('load', () => { artLoaded.add(name); box.classList.add('has-img'); });
  img.addEventListener('error', () => { artLoaded.delete(name); box.classList.remove('has-img'); img.remove(); });
  img.src = `art/${name}.webp?v=${ART_V}`;
  box.appendChild(img);
  return box;
}
// 品の絵。まちがいのある仕上がりは、絵の色あいを変えて見せる（l: おそい・e: 早い・s: なしで進んだ・p: えらびまちがい）
function dishPic(dish, code, cls) {
  const box = pic(dish.id, dish.i, cls);
  if (code != null && Engine.resultName(dish, String(code)).odd) {
    const flaws = Engine.parseCode(String(code));
    const kind = ['l', 'p', 's', 'e'].find((k) => flaws.some((f) => f[0] === k));
    if (kind) box.classList.add('tw-pic--' + kind);
  }
  return box;
}
// 道具・材料の絵（art/item-{題材}-{道具}.webp）
const itemPic = (theme, it, cls) => pic(`item-${theme.id}-${it.k}`, it.i, 'tw-itempic' + (cls ? ' ' + cls : ''));
// 同じ入れ物の絵を、名前が変わったときだけ入れかえる
function setPic(box, name, iconName, cls) {
  if (box.dataset.name === name) return;
  box.dataset.name = name;
  box.textContent = '';
  box.appendChild(pic(name, iconName, cls));
}
const REDUCED = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
// 動きをはじめからやり直す
function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}
// わたしたものが、ふわっと飛んでいく
function flyNode(from, s) {
  if (REDUCED.matches || !from.animate) return;
  const r = from.getBoundingClientRect();
  s.classList.add('tw-fly');
  s.style.left = `${r.left + r.width / 2 - 28}px`;
  s.style.top = `${r.top}px`;
  document.body.appendChild(s);
  const done = () => s.remove();
  s.animate([{ transform: 'translateY(0) scale(1)', opacity: 1 }, { transform: 'translateY(-96px) scale(1.5)', opacity: 0 }], { duration: 650, easing: 'ease-out' }).onfinish = done;
  setTimeout(done, 1200);
}
const now = () => RoomkRTDB.now();
// RTDB は 0,1,2… のキーを配列で返すことがある。どちらでも { 番号: 値 } にそろえる
function mapOf(v) {
  const out = {};
  if (!v) return out;
  if (Array.isArray(v)) { v.forEach((x, i) => { if (x != null) out[i] = x; }); return out; }
  Object.keys(v).forEach((k) => { if (v[k] != null) out[k] = v[k]; });
  return out;
}
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x != null) : (v ? Object.values(v) : []));
const settingsOf = (room) => ({ ...DEFAULT_SETTINGS, ...(room?.settings || {}) });
const themeById = (id) => DATA.themes.find((t) => t.id === id) || DATA.themes[0];
const themeLabel = (id) => (id === 'omakase' ? 'おまかせ' : themeById(id).name);
const minutesOf = (room) => (MINUTES.includes(settingsOf(room).minutes) ? settingsOf(room).minutes : DEFAULT_SETTINGS.minutes);
const levelKeyOf = (v) => (Engine.LEVELS[v] ? v : DEFAULT_SETTINGS.level);

// ══════════════════════════════════════════════
// 状態
// ══════════════════════════════════════════════
const state = {
  role: null,
  nickname: null,
  roomCode: null,
  roomRef: null,
  room: null,
  currentScreen: null,
  timerInterval: null,
  orphanTimer: null,
  orphanAt: null,
  connectedRef: null,
  connectedCallback: null,
  roomCallback: null,
  busy: false,
  leaving: false,
  isConnected: false,
  presenceAt: 0,
  presenceTimer: null,
};
// 遊んでいるあいだの、この端末だけの状態（札の途中の手順はルームに書かない）
const P = { game: null, slots: [], claiming: false, sent: new Set(), seenDone: null, news: null, newsUntil: 0, ending: false, endAsked: false, waitShown: false, zukanGame: null, fresh: [], partSt: {} };
function resetPlay(game) {
  P.game = game == null ? null : game;
  P.slots = Array.from({ length: SLOT_COUNT }, () => null);
  P.claiming = false;
  P.sent = new Set(); // 仕上げを送った札。返事が来るまでは done に出ないので、同じ札をもう一度作業台に入れないために覚えておく
  P.seenDone = null;
  P.news = null;
  delete $('playNews').dataset.order; // 残すと、次の回の同じ番号の注文で、知らせが前の回のままになる
  P.newsUntil = 0;
  P.ending = false;
  P.endAsked = false;
  P.waitShown = false;
  P.partSt = {};
  for (let i = 0; i < SLOT_COUNT; i += 1) { const box = $('slot' + i); if (box) { box.dataset.sig = ''; box.textContent = ''; } }
}

function showScreen(id) {
  if (state.currentScreen !== id) window.scrollTo(0, 0); // 前の画面で下まで送っていても、新しい画面は先頭から見せる
  document.querySelectorAll('.tw-screen').forEach((node) => node.classList.remove('active'));
  $('screen-' + id).classList.add('active');
  state.currentScreen = id;
  $('roomBar').hidden = !state.roomRef;
  document.querySelector('.tw-wrap').classList.toggle('is-top', id === 'top');
  document.querySelector('.tw-wrap').classList.toggle('is-play', id === 'play');
}
function setError(id, message) {
  const node = $(id);
  node.textContent = message || '';
  node.hidden = !message;
}
const toast = (message, error = true) => RoomkRTDB.showToast(message, error);

function validNickname(value) {
  if (!value) return '名前を入れてね';
  if (value.length > 8) return '名前は8文字までだよ';
  if (/[.#$/[\]\u0000-\u001f\u007f]/.test(value)) return '記号 . # $ [ ] / は使えないよ';
  return '';
}
const guestNames = (room) => Object.entries(room.players || {}).filter(([, p]) => !p.isHost).map(([n]) => n);
const hostPlaysOf = (room) => settingsOf(room).hostPlays !== false;
// 遊ぶ人（進行だけのホストは含めない）。参加した順
function playerNames(room) {
  const plays = hostPlaysOf(room);
  return Object.entries(room.players || {})
    .filter(([, p]) => !p.isHost || plays)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0], 'ja'))
    .map(([n]) => n);
}
const canPlay = (room) => !!room.players?.[state.nickname] && (state.role !== 'host' || hostPlaysOf(room));

function isExpired(room) {
  return RoomkRTDB.isRoomExpired(room, ORPHAN_TTL_MS) || (!!room && !room.status);
}
async function removeExpired(ref, fallback) {
  try {
    await ref.transaction((room) => {
      const current = room || fallback;
      return current && isExpired(current) ? null : undefined;
    }, undefined, false); // 手元には反映しない（圏外のあいだに手元の時計だけで期限が来たとき、続いているルームを「閉じられた」と見ないため）
  } catch (error) {
    console.warn('[tenteko-tewake] expired room cleanup failed', error);
  }
}
// transaction の最初の計算が空のキャッシュで走らないよう、先に値を購読しておく
function warmRoomCache(ref) {
  return new Promise((resolve, reject) => {
    const callback = (snap) => resolve({ snap, release: () => ref.off('value', callback) });
    ref.on('value', callback, reject);
  });
}
// 送信したあとに通信が切れると Error('disconnect')、同じ端末が配下へ書くと Error('set') で、ルームの transaction は中止される。
// 少しだけやり直す。update は、前の送信が届いていたら成功として扱うように書く。
// ルームの一部だけの transaction（partly）の返事を待っているあいだは、決まる前に自分の画面へ出さない（3つめの引数）。
// 出すと、そのあいだに届いたほかの人の書きこみに気づかないまま、上から書いて消してしまう。
// leaf は、中に何もない1つの値だけを書くとき（ホストの在室の印）。消すものがないので、すぐ自分の画面へ出す
const TX_RETRY_MAX = 3;
let partsWaiting = 0;
async function transactRetry(ref, update, leaf = false) {
  await null; // ルームの知らせ（value）の中で、すぐに transaction を始めない。SDK がやり直しの途中だと、中でエラーになる
  for (let attempt = 0; ; attempt++) {
    try {
      return await ref.transaction(update, undefined, leaf || !partsWaiting);
    } catch (error) {
      if (!['disconnect', 'set'].includes(error?.message) || attempt >= TX_RETRY_MAX) throw error;
    }
  }
}
// 札（claim・done・asks・play 全体）や在室の印など、ルームの一部だけの transaction は、これに通して数える
async function partly(run) {
  partsWaiting += 1;
  try {
    await null; // transactRetry と同じ理由
    return await run();
  } finally {
    partsWaiting -= 1;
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

function saveSession() {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    role: state.role, nickname: state.nickname, roomCode: state.roomCode, uid: firebase.auth().currentUser?.uid,
  }));
}
function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
}

function cleanupRoom() {
  clearInterval(state.presenceTimer);
  clearInterval(state.timerInterval);
  clearTimeout(state.orphanTimer);
  state.timerInterval = null;
  state.orphanTimer = null;
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  if (state.connectedRef && state.connectedCallback) state.connectedRef.off('value', state.connectedCallback);
  if (state.roomRef) RoomkRTDB.cancelRoomOnDisconnect(state.roomRef);
  Object.assign(state, {
    role: null, nickname: null, roomCode: null, roomRef: null, room: null,
    connectedRef: null, connectedCallback: null, roomCallback: null,
    presenceTimer: null, isConnected: false, presenceAt: 0, leaving: false,
  });
  resetPlay(null);
  sessionStorage.removeItem(SESSION_KEY);
  $('hostOffOverlay').hidden = true;
  $('playHostOff').hidden = true;
  $('roomBar').hidden = true;
}

function connectToRoom(role, nickname, code, ref) {
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  if (state.connectedRef && state.connectedCallback) state.connectedRef.off('value', state.connectedCallback);
  state.role = role;
  state.nickname = nickname;
  state.roomCode = code;
  state.roomRef = ref;
  $('roomCodeLabel').textContent = code;
  $('btnLeave').textContent = role === 'host' ? 'ルームを閉じる' : '退出する';
  saveSession();
  // 参加用のリンク（?room=コード）でひらいたときは、つないだあとにコードをアドレスから外す
  if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);

  state.roomCallback = (snap) => {
    if (state.roomRef !== ref) return;
    if (!snap.exists()) {
      cleanupRoom();
      showScreen('top');
      toast('ルームが閉じられたよ', false);
      return;
    }
    const room = snap.val();
    if (isExpired(room)) {
      removeExpired(ref, room);
      cleanupRoom();
      showScreen('top');
      toast('このルームは終わったみたい');
      return;
    }
    // 通信が切れているあいだに、同じ名前で別の人（別の端末）が入っていたら、こちらは外れる。
    // そのまま残ると、2人が同じ名前で動き、こちらが閉じたときに相手の在室まで消える
    const own = room.players?.[nickname];
    if (role === 'guest' && own && own.uid !== firebase.auth().currentUser?.uid) {
      cleanupRoom();
      showScreen('top');
      toast('同じ名前の人が参加したので、ルームから外れました');
      return;
    }
    state.room = room;
    checkPresence();
    handleRoom(room);
  };
  ref.on('value', state.roomCallback, () => toast('ルームの読み込みに失敗しました'));

  state.connectedRef = db.ref('.info/connected');
  state.connectedCallback = (snap) => {
    state.isConnected = snap.val() === true;
    if (state.isConnected && state.roomRef === ref) ensurePresence(true);
  };
  state.connectedRef.on('value', state.connectedCallback);
  clearInterval(state.presenceTimer);
  state.presenceTimer = setInterval(checkPresence, 1000);
  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(tick, TICK_MS);
}

// つながっているのに、ルームの上では切断・不在になっていたら直す。
// 読み直したあとに、前の接続の切断がサーバーに遅れて届くと、こうなる（ホストは、いるのに2分後にルームが消える）
function checkPresence() {
  const room = state.room;
  if (!room || !state.isConnected || state.leaving) return;
  const gone = state.role === 'host' ? room.hostConnected === false : !room.players?.[state.nickname];
  if (gone && Date.now() - state.presenceAt >= PRESENCE_RETRY_MS) ensurePresence();
}
// 切断時の予約を張り直し、自分の在室を確かめる（つながるたびと、checkPresence から）
async function ensurePresence(notify = false) {
  const ref = state.roomRef;
  const { role, nickname } = state;
  if (!ref || state.leaving) return;
  state.presenceAt = Date.now();
  try {
    if (role === 'host') {
      await ref.onDisconnect().update({ hostConnected: false, hostDisconnectedAt: firebase.database.ServerValue.TIMESTAMP });
      if (state.roomRef !== ref || state.leaving) return;
      if (state.room && state.room.hostUid !== firebase.auth().currentUser?.uid) return;
      // ルーム全体でなく、「いる」の印だけを戻す。参加者は札を進めつづけているので、ルーム全体の transaction は
      // ほかの人の書きこみとぶつかりつづけ、回線が遅いと、戻っているのに2分の期限が来てルームが消える。
      // 印が false のときだけ true にする（ルームがもう消えていれば null のままで、中身のないルームはできない）。
      // 自分の画面には、返事を待たずに出す（leaf）。待つと、期限ぎりぎりで戻ったとき、返事が来る前にこの画面だけが
      // 「期限が切れた」と見てルームから抜け、参加者だけが残る
      await partly(() => transactRetry(ref.child('hostConnected'), (flag) => (flag === false ? true : flag === null ? null : undefined), true));
      await partly(() => transactRetry(ref.child('hostDisconnectedAt'), (at) => (at === null ? undefined : null), true));
    } else {
      const playerRef = ref.child('players/' + nickname);
      await playerRef.onDisconnect().remove();
      if (state.roomRef !== ref || state.leaving) return;
      await transactRetry(ref, (room) => {
        if (!room || isExpired(room)) return undefined;
        if (room.players?.[nickname]) return undefined;
        const uid = firebase.auth().currentUser?.uid;
        // 通信が切れて在室が消えたあとに戻ったとき。遊んでいる途中でも、同じ名前のまま戻る
        return { ...room, players: { ...(room.players || {}), [nickname]: { isHost: false, uid, joinedAt: now() } } };
      });
    }
  } catch (error) {
    console.warn('[tenteko-tewake] presence recovery failed', error);
    if (notify && state.roomRef === ref) toast('再接続に失敗しました。ページを読み直してね');
  }
}

function handleRoom(room) {
  const hostOff = state.role === 'guest' && room.hostConnected === false;
  // 遊んでいるあいだは、画面をかくさずに知らせだけを出す（ゲージは進みつづけるので、かくすと止められない）
  const playing = room.status === STATUS.PLAY;
  $('hostOffOverlay').hidden = !hostOff || playing;
  $('playHostOff').hidden = !hostOff || !playing;
  if (hostOff) {
    // 切れたままのあいだに切れた時刻だけが新しくなったら（ホストの通信が短く揺れたとき）、期限のタイマーを仕掛けなおす。
    // 古い時刻のまま動くと「まだ期限前」で消せず、待つ画面のまま残る
    if (state.orphanTimer && state.orphanAt !== RoomkRTDB.getHostDisconnectedAt(room)) { clearTimeout(state.orphanTimer); state.orphanTimer = null; }
    if (!state.orphanTimer) {
      state.orphanAt = RoomkRTDB.getHostDisconnectedAt(room);
      const at = RoomkRTDB.getHostDisconnectedAt(room);
      const delay = at == null ? ORPHAN_TTL_MS : Math.max(0, at + ORPHAN_TTL_MS - now());
      state.orphanTimer = setTimeout(() => {
        state.orphanTimer = null;
        if (state.roomRef && state.room) removeExpired(state.roomRef, state.room);
      }, delay);
    }
  } else {
    clearTimeout(state.orphanTimer);
    state.orphanTimer = null;
  }
  render();
}

// ══════════════════════════════════════════════
// 作成・参加・退出
// ══════════════════════════════════════════════
async function createRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('hostName').value.trim();
  const error = validNickname(nickname);
  if (error) { setError('createError', error); return; }
  setError('createError', '');
  state.busy = true;
  $('btnCreateRoom').disabled = true;
  try {
    if (!await waitAuth()) return;
    const uid = firebase.auth().currentUser.uid;
    const joinedAt = now();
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
          game: 0,
          settings: { ...DEFAULT_SETTINGS },
          players: { [nickname]: { isHost: true, uid, joinedAt } },
        };
      });
      if (result.committed) {
        window.RoomkStats?.count('room-create');
        connectToRoom('host', nickname, code, ref);
        return;
      }
    }
    setError('createError', 'ルームをつくれませんでした。もう一度ためしてね');
  } catch (error) {
    console.warn('[tenteko-tewake] create failed', error);
    setError('createError', '接続できませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
    $('btnCreateRoom').disabled = false;
  }
}

// ルームコード: 日本語入力のまま打った全角の英数字は半角に、小文字は大文字にそろえて読む（打っている間は書き換えない）
const normalizeRoomCode = (raw) => String(raw || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
const roomCodeImeError = (code) => (/[^\x00-\x7F]/.test(code)
  ? 'ルームコードはアルファベットと数字で入れてね。ひらがなになるときは、キーボードを英字に切り替えてね（「半角/全角」キー、Macは「英数」キー）'
  : '');

async function joinRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('guestName').value.trim();
  const code = normalizeRoomCode($('joinCode').value);
  const error = validNickname(nickname);
  if (error) { setError('joinError', error); return; }
  const imeError = roomCodeImeError(code);
  if (imeError) { setError('joinError', imeError); return; }
  if (!ROOM_CODE_PATTERN.test(code)) { setError('joinError', 'ルームコードは6文字で入れてね'); return; }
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
    if (!initial) { setError('joinError', 'ルームが見つからないよ。コードを確かめてね'); return; }
    if (isExpired(initial)) {
      await removeExpired(ref, initial);
      setError('joinError', 'このルームは終わったみたい');
      return;
    }
    const uid = firebase.auth().currentUser.uid;
    const joinedAt = now();
    let reason = '';
    const result = await transactRetry(ref, (current) => {
      reason = '';
      if (!current) { reason = '見つからない'; return undefined; }
      if (isExpired(current)) { reason = '終了'; return undefined; }
      // 自分の在室がもう入っている（前の送信が届いていた）ときは、そのまま参加とする
      const own = current.players?.[nickname];
      if (own && !own.isHost && own.uid === uid) return current;
      if (own) { reason = '名前'; return undefined; }
      if (guestNames(current).length >= MAX_GUESTS) { reason = '満員'; return undefined; }
      // 遊んでいる途中でも入れる（入ったら、すぐに札を取れる）
      return { ...current, players: { ...(current.players || {}), [nickname]: { isHost: false, uid, joinedAt } } };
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
    connectToRoom('guest', nickname, code, ref);
  } catch (error) {
    console.warn('[tenteko-tewake] join failed', error);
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
  if (!await waitAuth()) return false;
  const uid = firebase.auth().currentUser?.uid;
  if (!uid || uid !== saved.uid) return false;
  const ref = db.ref(DB_PREFIX + '/' + saved.roomCode);
  try {
    const snap = await ref.get();
    if (!snap.exists()) return false;
    const room = snap.val();
    if (isExpired(room)) { await removeExpired(ref, room); return false; }
    if (saved.role === 'host') {
      if (room.host !== saved.nickname || room.hostUid !== uid) return false;
    } else if (saved.role === 'guest') {
      const player = room.players?.[saved.nickname];
      if (player && (player.isHost || player.uid !== uid)) return false;
    } else {
      return false;
    }
    connectToRoom(saved.role, saved.nickname, saved.roomCode, ref);
    return true;
  } catch (error) {
    console.warn('[tenteko-tewake] reconnect failed', error);
    return false;
  }
}

async function leaveRoom() {
  if (state.busy || !state.roomRef) return;
  state.busy = true;
  state.leaving = true;
  const ref = state.roomRef;
  const role = state.role;
  const nickname = state.nickname;
  try {
    await RoomkRTDB.cancelRoomOnDisconnect(ref);
    if (state.roomRef !== ref) { state.busy = false; return; } // 待つあいだにルームから外れた。同じ名前で入った、別の端末の席は消さない
    if (role === 'host') {
      await ref.remove();
    } else {
      // 取っていた札は残す（ほかの人が引きつぐ）
      await ref.child('players/' + nickname).remove();
    }
  } catch (error) {
    console.warn('[tenteko-tewake] leave failed', error);
    toast('退出できませんでした。もう一度ためしてね');
    state.busy = false;
    state.leaving = false;
    ensurePresence(true); // 取り消した切断の予約を張り直す
    return;
  }
  cleanupRoom();
  showScreen('top');
  state.busy = false;
}

// ══════════════════════════════════════════════
// ホストの操作
// ══════════════════════════════════════════════
const isMyRoom = (room) => room && room.hostUid === firebase.auth().currentUser?.uid;
async function hostTx(update, failMessage) {
  if (state.role !== 'host' || !state.roomRef) return null;
  try {
    return await transactRetry(state.roomRef, (room) => (isMyRoom(room) ? update(room) : undefined));
  } catch (error) {
    console.warn('[tenteko-tewake] host action failed', error);
    if (failMessage) toast(failMessage);
    return null;
  }
}
function setSetting(key, value) {
  hostTx((room) => {
    if (room.status !== STATUS.WAITING) return undefined;
    return { ...room, settings: { ...settingsOf(room), [key]: value } };
  }, '設定を変えられませんでした。もう一度ためしてね');
}
async function setHostPlays(checked) {
  const input = $('setHostPlays');
  input.disabled = true;
  await hostTx((room) => (room.status === STATUS.WAITING ? { ...room, settings: { ...settingsOf(room), hostPlays: checked } } : undefined),
    '設定を変えられませんでした。もう一度ためしてね');
  input.disabled = false;
}
async function startGame() {
  const room0 = state.room;
  if (!room0) return;
  // transaction の関数は何度も走ることがあるので、くじは先に引いておく
  const s0 = settingsOf(room0);
  const pool = THEME_IDS.filter((id) => id !== s0.lastTheme);
  const drawn = rand(pool.length ? pool : THEME_IDS);
  const seed = 1 + Math.floor(Math.random() * 2000000000);
  $('btnStart').disabled = true;
  const result = await hostTx((room) => {
    if (room.status !== STATUS.WAITING) return undefined;
    const seats = playerNames(room);
    if (!seats.length) return undefined;
    const s = settingsOf(room);
    const theme = s.theme === 'omakase' ? drawn : themeById(s.theme).id;
    const startAt = now() + READY_MS;
    return {
      ...room,
      status: STATUS.PLAY,
      game: (room.game || 0) + 1,
      settings: { ...s, lastTheme: theme },
      play: {
        theme, seed, level: levelKeyOf(s.level), parts: Engine.partsFor(seats.length), seats,
        startAt, endAt: startAt + minutesOf(room) * 60000,
      },
    };
  }, 'はじめられませんでした。もう一度ためしてね');
  $('btnStart').disabled = false;
  if (result?.committed) {
    const play = result.snapshot.val().play;
    window.RoomkStats?.count('start');
    window.RoomkStats?.count(`players-${arr(play.seats).length}`);
    window.RoomkStats?.count(`theme-${play.theme}`);
    window.RoomkStats?.count(`level-${play.level}`);
  }
}
async function endGame() {
  if (P.ending) return;
  P.ending = true;
  // ホストの在室も、いっしょに戻す（書けたときは、ホストはつながっている）。ホストの端末が眠っているあいだに 0:00 になると、
  // 起きたときに「おしまい」が在室より先に届き、参加者のおしまいの画面が、待つ画面で一瞬ふさがる
  const result = await hostTx((room) => (room.status === STATUS.PLAY
    ? { ...room, status: STATUS.RESULT, hostConnected: true, hostDisconnectedAt: null } : undefined),
  'おしまいにできませんでした。もう一度ためしてね');
  if (!result?.committed) P.ending = false;
}
async function backToLobby() {
  const result = await hostTx((room) => (room.status === STATUS.RESULT ? { ...room, status: STATUS.WAITING, play: null } : undefined),
    '待合室にもどれませんでした。もう一度ためしてね');
  if (result?.committed) window.RoomkStats?.count('again');
}

// ══════════════════════════════════════════════
// 遊ぶ（札・手順）
// ══════════════════════════════════════════════
const playOf = (room) => room?.play || {};
const themeOf = (room) => themeById(playOf(room).theme);
const seatsOf = (room) => arr(playOf(room).seats);
const partsOf = (room) => Math.max(1, Math.min(4, playOf(room).parts || 4));
const durOf = (room) => Engine.levelOf(playOf(room).level).dur;
function phaseOf(room) {
  const play = playOf(room);
  const t = now();
  if (t < (play.startAt || 0)) return 'ready';
  if (t >= (play.endAt || 0)) return 'over';
  return 'go';
}
// その道具をいま持っている人。持ち主がルームにいないとき・遊ぶ人でないときは、だれでも使える（null）
function holderOf(room, itemKey) {
  const owner = Engine.itemOwners(themeOf(room), playOf(room).seed, seatsOf(room))[itemKey];
  if (!owner || !room.players?.[owner]) return null;
  if (room.players[owner].isHost && !hostPlaysOf(room)) return null;
  return owner;
}
const askKey = (t, s) => `${t}_${s}`;
const stepOfSlot = (slot) => slot.info.dish.steps[slot.step];

function newSlot(room, t) {
  return { t, info: Engine.ticketInfo(themeOf(room), playOf(room).seed, partsOf(room), t), step: 0, flaws: [], asks: {}, heatStart: null, flashUntil: 0, result: null };
}

// 手のあいた作業台に、つぎの札を入れる
async function fillSlots() {
  if (P.claiming) return;
  const room = state.room;
  if (!room || room.status !== STATUS.PLAY || phaseOf(room) !== 'go' || !canPlay(room)) return;
  const idx = P.slots.findIndex((s) => !s);
  if (idx < 0) return;
  const game = room.game;
  const me = state.nickname;
  const claim = mapOf(playOf(room).claim);
  const done = mapOf(playOf(room).done);
  const held = new Set(P.slots.filter(Boolean).map((s) => s.t));
  const nums = Object.keys(claim).map(Number).sort((a, b) => a - b);
  // 1. 自分が取ったままの札（読み直したあとなど）  2. いなくなった人の札  3. まだだれも取っていない、いちばん小さい番号
  let t = nums.find((n) => claim[n] === me && done[n] == null && !held.has(n) && !P.sent.has(n));
  let expected = me;
  if (t == null) {
    t = nums.find((n) => done[n] == null && claim[n] !== me && !room.players?.[claim[n]]);
    expected = t == null ? null : claim[t];
  }
  if (t == null) {
    t = 0;
    while (claim[t] != null) t += 1;
    expected = null;
  }
  if (expected !== me) {
    P.claiming = true;
    try {
      const result = await partly(() => state.roomRef.child(`play/claim/${t}`).transaction((cur) => ((cur == null ? null : cur) === expected ? me : undefined)));
      if (!result.committed) return;
    } catch (error) {
      console.warn('[tenteko-tewake] claim failed', error);
      return;
    } finally {
      P.claiming = false;
    }
    if (!state.room || state.room.game !== game || state.room.status !== STATUS.PLAY || P.game !== game) return;
  }
  if (P.slots[idx]) return;
  P.slots[idx] = newSlot(state.room, t);
  drawSlot(idx);
}

// 通信が切れているあいだに、ほかの人が引きついだ札・仕上げた札は、作業台から外す（つぎの札が入る）
function dropLostSlots(room) {
  const claim = mapOf(playOf(room).claim);
  const done = mapOf(playOf(room).done);
  P.slots.forEach((slot, i) => {
    if (slot && !slot.result && (done[slot.t] != null || claim[slot.t] !== state.nickname)) P.slots[i] = null;
  });
}
function removeAsk(slot, s) {
  if (!slot.asks[s]) return;
  delete slot.asks[s];
  state.roomRef?.child(`play/asks/${askKey(slot.t, s)}`).remove().catch(() => { /* 残っても、つぎの回で消える */ });
}
// use の手順のようす: own（持っている）/ ask（たのむ前）/ wait（たのんだ）/ got（届いた）
function useState(room, slot) {
  const step = stepOfSlot(slot);
  const holder = holderOf(room, step.item);
  if (!holder || holder === state.nickname) return 'own';
  const mine = slot.asks[slot.step];
  if (!mine) return 'ask';
  const entry = playOf(room).asks?.[askKey(slot.t, slot.step)];
  if (entry?.ok === true || now() - mine.at >= Engine.ASK_AUTO_MS) return 'got';
  return 'wait';
}
function advance(i) {
  const slot = P.slots[i];
  if (!slot) return; // 直前の書きこみ（removeAsk）で期限切れに気づき、部屋がもう片づいている
  slot.step += 1;
  slot.heatStart = null;
  slot.taps = 0;
  slot.holdAcc = 0;
  slot.holdFrom = null;
  if (slot.step >= slot.info.dish.steps.length) finishSlot(i);
  else drawSlot(i);
}
// 仕上げた札を書く（ほかの人がもう仕上げていたら、書きかえない）。通信が切れているあいだの書き込みは、つながったときに届く。
// そのときに次の回がはじまっていたら書かない（同じ番号の、まだだれも作っていない札ができたことになる）
function sendDone(t, code) {
  const playRef = state.roomRef.child('play');
  const seed = playOf(state.room).seed;
  const sendLate = () => partly(() => transactRetry(playRef, (play) => {
    if (!play || play.seed !== seed) return undefined;
    const done = mapOf(play.done);
    return done[t] != null ? undefined : { ...play, done: { ...done, [t]: code } };
  }));
  if (!state.isConnected) return sendLate();
  return partly(() => playRef.child(`done/${t}`).transaction((cur) => (cur == null ? code : undefined))).catch((error) => {
    // 送ったところで通信が切れた。つながったときに、回を確かめて送り直す
    if (error?.message !== 'disconnect') throw error;
    return sendLate();
  });
}
function finishSlot(i) {
  const slot = P.slots[i];
  const code = Engine.makeCode(slot.flaws) || CLEAN;
  slot.result = Engine.resultName(slot.info.dish, code);
  slot.flashUntil = Date.now() + FLASH_MS;
  const { sent } = P;
  sent.add(slot.t);
  sendDone(slot.t, code).catch((error) => {
    sent.delete(slot.t); // 届かなかった札は、もう一度作業台に入れて作りなおせるようにする
    console.warn('[tenteko-tewake] done failed', error);
    toast('送れませんでした。通信を確かめてね');
  });
  drawSlot(i);
}
function act(i, kind, arg) {
  const room = state.room;
  const slot = P.slots[i];
  if (!room || !slot || room.status !== STATUS.PLAY) return;
  if (kind === 'next') { P.slots[i] = null; drawSlot(i); fillSlots(); return; }
  if (slot.result || phaseOf(room) !== 'go') return;
  const step = stepOfSlot(slot);
  if (kind === 'tap' && step.k === 'tap') {
    if (step.hold) {
      // 押しつづけるかわりに短く押しても、少しずつ進む（キーボード・スイッチでも終えられる）
      slot.holdAcc = (slot.holdAcc || 0) + HOLD_CLICK;
      if (holdOf(slot) >= 1) advance(i); else updateHold(i);
      return;
    }
    if (step.n) {
      slot.taps = (slot.taps || 0) + 1;
      if (slot.taps >= step.n) advance(i); else drawSlot(i);
      return;
    }
    advance(i);
    return;
  }
  if (step.k === 'use') {
    const st = useState(room, slot);
    if (kind === 'use' && (st === 'own' || st === 'got')) { removeAsk(slot, slot.step); advance(i); return; }
    if (kind === 'thanks' && st === 'got') {
      const entry = playOf(room).asks?.[askKey(slot.t, slot.step)];
      if (!entry || entry.ok !== true || !entry.to || slot.thanked?.[slot.step]) return;
      slot.thanked = { ...(slot.thanked || {}), [slot.step]: true };
      state.roomRef.child(`play/thanks/${askKey(slot.t, slot.step)}`).set({ from: state.nickname, to: entry.to, item: step.item, at: now() })
        .catch((error) => console.warn('[tenteko-tewake] thanks failed', error));
      drawSlot(i);
      return;
    }
    if (kind === 'ask' && st === 'ask') {
      const holder = holderOf(room, step.item);
      slot.asks[slot.step] = { at: now() };
      state.roomRef.child(`play/asks/${askKey(slot.t, slot.step)}`).set({ from: state.nickname, to: holder, item: step.item, at: now() })
        .catch((error) => console.warn('[tenteko-tewake] ask failed', error));
      drawSlot(i);
      return;
    }
    if (kind === 'skip' && st === 'wait') {
      // 「たのむ」と同じ場所に出るので、つづけて押したぶんは数えない
      if (now() - slot.asks[slot.step].at < SKIP_GUARD_MS) return;
      slot.flaws.push('s' + slot.step);
      removeAsk(slot, slot.step);
      advance(i);
      return;
    }
  }
  if (step.k === 'time') {
    if (kind === 'heat' && slot.heatStart == null) { slot.heatStart = Date.now(); drawSlot(i); return; }
    if (kind === 'stop' && slot.heatStart != null) {
      const flaw = Engine.judgeTime((Date.now() - slot.heatStart) / durOf(room));
      if (flaw) slot.flaws.push(flaw + slot.step);
      advance(i);
      return;
    }
  }
  if (kind === 'pick' && step.k === 'pick') {
    if (arg !== 0) slot.flaws.push('p' + slot.step);
    advance(i);
  }
}
// 押しつづける手順の進み（0〜1）
function holdOf(slot) {
  return (slot.holdAcc || 0) + (slot.holdFrom ? (Date.now() - slot.holdFrom) / HOLD_MS : 0);
}
function updateHold(i) {
  const slot = P.slots[i];
  if (!slot) return;
  const fill = $('slot' + i).querySelector('.tw-act__fill');
  if (fill) fill.style.width = `${Math.min(100, holdOf(slot) * 100)}%`;
}
// 押すだけの手順のボタン（1回・n 回・押しつづける）
function tapButton(i, slot, step) {
  if (step.hold) {
    const b = el('button', 'tw-act tw-act--hold');
    b.type = 'button';
    b.dataset.kind = 'tap';
    b.append(el('i', 'tw-act__fill'), el('span', 'tw-act__label', step.l), el('small', 'tw-act__hint', '押しつづける'));
    const stop = () => { if (slot.holdFrom) { slot.holdAcc = holdOf(slot); slot.holdFrom = null; } };
    b.addEventListener('pointerdown', (event) => {
      if (b.disabled || event.button > 0) return;
      slot.holdFrom = Date.now();
      slot.heldLong = false;
      try { b.setPointerCapture(event.pointerId); } catch { /* なくても動く */ }
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((name) => b.addEventListener(name, () => { slot.heldLong = !!slot.holdFrom && Date.now() - slot.holdFrom > 250; stop(); }));
    b.addEventListener('contextmenu', (event) => event.preventDefault());
    // 長く押したあとに指をはなしたときの click では、足さない（押していた時間ぶんはもう数えてある）
    b.addEventListener('click', () => { if (slot.heldLong) { slot.heldLong = false; return; } act(i, 'tap'); });
    return b;
  }
  const b = actButton(i, 'tap', step.l);
  if (step.n) {
    b.classList.add('tw-act--multi');
    const pips = el('span', 'tw-act__pips');
    pips.setAttribute('aria-label', `${step.n}回のうち${slot.taps || 0}回`);
    for (let k = 0; k < step.n; k += 1) pips.appendChild(el('i', k < (slot.taps || 0) ? 'is-on' : null));
    b.appendChild(pips);
  }
  return b;
}
// たのまれたものをわたす
async function giveAsk(key) {
  try {
    await partly(() => state.roomRef.child(`play/asks/${key}`).transaction((cur) => (cur && cur.from ? { ...cur, ok: true } : undefined)));
  } catch (error) {
    console.warn('[tenteko-tewake] give failed', error);
  }
}

// ══════════════════════════════════════════════
// 画面
// ══════════════════════════════════════════════
function segButtons(box, entries, current, onPick) {
  const sig = JSON.stringify([entries, current]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.textContent = '';
  entries.forEach(([value, label]) => {
    const b = el('button', null, label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(value === current));
    b.addEventListener('click', () => onPick(value));
    box.appendChild(b);
  });
}
// 題材をえらぶボタン（絵つき）
function themeButtons(box, current, onPick) {
  const entries = DATA.themes.map((t) => [t.id, t.name, 'theme-' + t.id, t.icon]).concat([['omakase', 'おまかせ', null, 'shuffle']]);
  const sig = JSON.stringify([entries.map((e) => e[0]), current]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.textContent = '';
  entries.forEach(([value, label, art, ic]) => {
    const b = el('button', 'tw-themebtn');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(value === current));
    b.append(pic(art, ic, 'tw-themebtn__pic'), el('span', 'tw-themebtn__name', label));
    b.addEventListener('click', () => onPick(value));
    box.appendChild(b);
  });
}
function actButton(i, kind, label, cls, arg) {
  const b = el('button', 'tw-act' + (cls ? ' ' + cls : ''), label);
  b.type = 'button';
  b.dataset.kind = kind + (arg == null ? '' : arg);
  b.addEventListener('click', () => act(i, kind, arg));
  return b;
}

function render() {
  const room = state.room;
  if (!room || !state.roomRef) return undefined;
  if (room.status === STATUS.WAITING) return renderLobby(room);
  if (room.status === STATUS.PLAY) return renderPlay(room);
  if (room.status === STATUS.RESULT) return renderResult(room);
  return undefined;
}

function renderLobby(room) {
  if (state.currentScreen !== 'lobby') showScreen('lobby');
  if (P.game !== null) resetPlay(null);
  const host = state.role === 'host';
  const plays = hostPlaysOf(room);
  const s = settingsOf(room);
  const ul = $('lobbyPlayers');
  ul.textContent = '';
  const names = [room.host].filter((n) => room.players?.[n]).concat(guestNames(room).sort((a, b) => (room.players[a].joinedAt || 0) - (room.players[b].joinedAt || 0)));
  names.forEach((n) => {
    const li = el('li', null, n);
    if (n === room.host) li.append(el('small', null, plays ? 'ホスト' : '進行役'));
    ul.append(li);
  });
  $('lobbyCount').textContent = `${names.length}人`;
  $('hostPlaysField').hidden = !host;
  $('lobbyWait').hidden = host;
  $('lobbyHost').hidden = !host;
  $('lobbyInfo').hidden = host;
  if (s.theme === 'omakase') setPic($('lobbyPic'), '', 'shuffle', 'tw-rulepic'); else setPic($('lobbyPic'), 'theme-' + s.theme, themeById(s.theme).icon, 'tw-rulepic');
  $('lobbyRule').textContent = `題材: ${themeLabel(s.theme)}　時間: ${minutesOf(room)}分　ゲージの速さ: ${Engine.levelOf(s.level).name}`;
  if (!host) return;
  $('setHostPlays').checked = plays;
  themeButtons($('themeOpts'), s.theme, (v) => setSetting('theme', v));
  $('themeNote').textContent = s.theme === 'omakase' ? '4つの題材から、そのつど1つ選ばれるよ' : themeById(s.theme).lead;
  segButtons($('minOpts'), MINUTES.map((m) => [m, `${m}分`]), minutesOf(room), (v) => setSetting('minutes', v));
  segButtons($('levelOpts'), Object.entries(Engine.LEVELS).map(([k, v]) => [k, v.name]), levelKeyOf(s.level), (v) => setSetting('level', v));
  const count = playerNames(room).length;
  const enough = names.length >= 2 && count >= 1;
  $('btnStart').disabled = !enough;
  $('startNote').textContent = !enough ? '2人からはじめられるよ。参加用のリンクを送ってね' : `遊ぶ人は${count}人`;
}

const fmtTime = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function renderPlay(room) {
  if (state.currentScreen !== 'play') showScreen('play');
  if (P.game !== room.game) resetPlay(room.game);
  const theme = themeOf(room);
  const playing = canPlay(room);
  $('hudIcon').textContent = theme.icon;
  $('hudTheme').textContent = theme.name;
  $('hudUnit').textContent = theme.unit;
  setPic($('readyPic'), 'theme-' + theme.id, theme.icon, 'tw-ready__pic');
  $('station').hidden = !playing;
  $('playHost').hidden = state.role !== 'host';
  document.querySelector('.tw-wrap').classList.toggle('is-watch', !playing);
  drawBoard(room);
  if (playing) {
    dropLostSlots(room);
    drawAsks(room);
    drawShelf(room);
    for (let i = 0; i < SLOT_COUNT; i += 1) drawSlot(i);
  }
  tick();
}

function drawShelf(room) {
  const theme = themeOf(room);
  const mine = theme.items.filter((it) => holderOf(room, it.k) === state.nickname);
  const sig = mine.map((it) => it.k).join(',');
  const ul = $('shelfList');
  if (ul.dataset.sig === sig && ul.childElementCount) return;
  ul.dataset.sig = sig;
  ul.textContent = '';
  if (!mine.length) { ul.appendChild(el('li', 'tw-shelf__none', 'いまは持っていないよ。足りないものは、持っている人にたのもう')); return; }
  mine.forEach((it) => { const li = el('li', 'tw-chip'); li.append(itemPic(theme, it), el('span', null, it.n)); ul.appendChild(li); });
}

function incomingAsks(room) {
  const asks = playOf(room).asks || {};
  const t = now();
  return Object.entries(asks)
    .filter(([, a]) => a && a.to === state.nickname && a.ok !== true && a.from && room.players?.[a.from] && t - (a.at || 0) < Engine.ASK_AUTO_MS)
    .sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
}
// 届いた「ありがとう」（わたした人の画面に、少しのあいだ出す）
function drawThanks(room) {
  const t = now();
  const list = Object.entries(playOf(room).thanks || {})
    .filter(([, a]) => a && a.to === state.nickname && a.from && t - (a.at || 0) < THANKS_MS)
    .sort((a, b) => (a[1].at || 0) - (b[1].at || 0))
    .slice(-3); // 札の下（たなの中）に、新しいものを3つまで。札の位置は動かさない
  const sig = list.map(([k]) => k).join(',');
  const ul = $('thanksList');
  $('thanksBox').hidden = !list.length;
  if (ul.dataset.sig === sig) return;
  ul.dataset.sig = sig;
  ul.textContent = '';
  list.forEach(([, a]) => {
    const li = el('li', 'tw-thanks__item');
    li.append(icon('sentiment_very_satisfied'), el('b', null, String(a.from).slice(0, 8)), el('span', null, '「ありがとう」'));
    ul.appendChild(li);
  });
}
function drawAsks(room) {
  const list = phaseOf(room) === 'go' ? incomingAsks(room) : [];
  const sig = list.map(([k]) => k).join(',');
  const ul = $('askList');
  $('askBox').hidden = !list.length;
  if (ul.dataset.sig === sig) return;
  ul.dataset.sig = sig;
  ul.textContent = '';
  const theme = themeOf(room);
  list.forEach(([key, a]) => {
    const it = Engine.itemOf(theme, a.item);
    if (!it) return;
    const li = el('li', 'tw-ask');
    const text = el('span', 'tw-ask__text');
    text.append(itemPic(theme, it), el('b', null, String(a.from).slice(0, 8)), el('span', null, `が「${it.n}」をください`));
    const b = el('button', 'btn btn-primary tw-ask__btn', 'わたす');
    b.type = 'button';
    b.dataset.key = key;
    b.addEventListener('click', () => { b.disabled = true; flyNode(b, itemPic(theme, it)); giveAsk(key); });
    li.append(text, b);
    ul.appendChild(li);
  });
}

function stepLine(step) {
  if (step.k === 'time') return step.l;
  return step.l;
}
function drawSlot(i) {
  const box = $('slot' + i);
  const room = state.room;
  if (!room || room.status !== STATUS.PLAY) return;
  const slot = P.slots[i];
  const phase = phaseOf(room);
  let sig;
  if (!slot) sig = 'empty|' + phase;
  else if (slot.result) sig = `done|${slot.t}`;
  else {
    const step = stepOfSlot(slot);
    let extra = '';
    if (step.k === 'use') {
      extra = useState(room, slot);
      if (extra === 'got') extra += (playOf(room).asks?.[askKey(slot.t, slot.step)]?.ok === true ? 'p' : '') + (slot.thanked?.[slot.step] ? 't' : '');
    } else if (step.k === 'time') extra = slot.heatStart == null ? 'idle' : 'run';
    else if (step.k === 'tap' && step.n) extra = 'n' + (slot.taps || 0);
    sig = `${slot.t}|${slot.step}|${extra}|${phase}`;
  }
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.textContent = '';
  box.className = 'tw-slot';
  const theme = themeOf(room);
  if (!slot) {
    box.classList.add('tw-slot--empty');
    box.appendChild(icon(phase === 'over' ? 'flag' : 'receipt_long', 'tw-slot__emptyicon'));
    box.appendChild(el('p', 'tw-slot__empty', phase === 'ready' ? 'もうすぐ札が来るよ' : phase === 'over' ? 'おしまい！' : 'つぎの札を取っているよ'));
    return;
  }
  const dish = slot.info.dish;
  // 動き: 札が来たとき・手順が進んだときだけ（道具が届いたなどの描き直しでは動かさない）
  const fresh = slot.seen == null;
  const stepped = !fresh && slot.seen !== slot.step;
  slot.seen = slot.step;
  if (fresh) box.classList.add('is-enter');
  const head = el('div', 'tw-slot__head');
  const artBox = el('span', 'tw-slot__art');
  const art = dishPic(dish, slot.result ? (Engine.makeCode(slot.flaws) || CLEAN) : null, 'tw-slot__pic');
  if (stepped && !slot.result) art.classList.add('is-bump');
  artBox.style.setProperty('--prog', String(slot.result ? 1 : slot.step / dish.steps.length));
  artBox.appendChild(art);
  for (let k = 0; k < 3; k += 1) artBox.appendChild(el('i', 'tw-bubble'));
  if (slot.result) for (let k = 0; k < 6; k += 1) artBox.appendChild(el('i', 'tw-spark'));
  head.append(artBox);
  const names = el('div', 'tw-slot__names');
  names.append(el('p', 'tw-slot__order', `${slot.info.order + 1}つめの${theme.order}・${theme.cats[slot.info.cat].name}`), el('h3', 'tw-slot__dish', dish.n));
  head.append(names);
  box.appendChild(head);

  if (slot.result) {
    box.classList.add(slot.result.odd ? 'tw-slot--odd' : 'tw-slot--ok');
    const res = el('div', 'tw-slot__result');
    res.append(icon(slot.result.odd ? 'auto_awesome' : 'check_circle'), el('p', 'tw-slot__resname', slot.result.name));
    box.appendChild(res);
    const tip = el('p', 'tw-slot__tip');
    tip.append(icon('lightbulb'), el('span', null, dish.tip));
    box.appendChild(tip);
    box.appendChild(actButton(i, 'next', 'つぎの札へ', 'tw-act--next'));
    return;
  }

  const ol = el('ol', 'tw-steps');
  dish.steps.forEach((s, k) => {
    const li = el('li', 'tw-step' + (k < slot.step ? ' is-past' : k === slot.step ? ' is-now' : ''));
    const kind = s.k === 'tap' && s.hold ? 'pan_tool' : s.k === 'tap' && s.n ? 'ads_click' : s.k === 'use' ? (Engine.itemOf(theme, s.item)?.i || 'handshake') : s.k === 'time' ? 'timer' : s.k === 'pick' ? 'alt_route' : 'touch_app';
    li.append(el('span', 'tw-step__text', stepLine(s)), icon(kind, 'tw-step__kind'));
    if (k === slot.step && stepped) li.classList.add('is-new');
    if (k < slot.step && slot.flaws.some((f) => Number(f.slice(1)) === k)) li.classList.add('is-odd');
    if (k === slot.step) li.setAttribute('aria-current', 'step');
    ol.appendChild(li);
  });
  box.appendChild(ol);

  const zone = el('div', 'tw-slot__act');
  const step = stepOfSlot(slot);
  const locked = phase !== 'go';
  if (step.k === 'tap') {
    zone.appendChild(tapButton(i, slot, step));
    if (step.n && slot.taps) art.classList.add('is-bump');
  } else if (step.k === 'use') {
    const st = useState(room, slot);
    const it = Engine.itemOf(theme, step.item);
    if (st === 'own' || st === 'got') {
      if (st === 'got') { const p = el('p', 'tw-slot__msg tw-slot__msg--got'); p.append(itemPic(theme, it), el('span', null, `「${it.n}」が届いたよ`)); zone.appendChild(p); }
      zone.appendChild(actButton(i, 'use', step.l));
      // 人がわたしてくれたときだけ、ひとこと返せる（ひとりでに届いたときは出さない）
      if (st === 'got' && playOf(room).asks?.[askKey(slot.t, slot.step)]?.ok === true) {
        if (slot.thanked?.[slot.step]) { const q = el('p', 'tw-slot__thanked'); q.append(icon('sentiment_very_satisfied'), el('span', null, '「ありがとう」を送ったよ')); zone.appendChild(q); }
        else zone.appendChild(actButton(i, 'thanks', '「ありがとう」を送る', 'tw-act--thanks'));
      }
    } else if (st === 'ask') {
      const holder = holderOf(room, step.item);
      const p = el('p', 'tw-slot__msg tw-slot__msg--need'); p.append(itemPic(theme, it), el('span', null, `「${it.n}」は ${holder} が持っているよ`)); zone.appendChild(p);
      zone.appendChild(actButton(i, 'ask', `「${it.n}」をたのむ`, 'tw-act--ask'));
    } else {
      const p = el('p', 'tw-slot__msg tw-slot__msg--wait'); p.append(itemPic(theme, it), el('span', null, `「${it.n}」をたのんだよ。届くまで、もう1つの札を進めよう`)); zone.appendChild(p);
      zone.appendChild(actButton(i, 'skip', 'なしで進む', 'tw-act--quiet'));
    }
  } else if (step.k === 'time') {
    if (slot.heatStart == null) {
      zone.appendChild(actButton(i, 'heat', `${step.l}（はじめる）`));
    } else {
      const g = el('div', 'tw-gauge');
      g.setAttribute('role', 'img');
      g.setAttribute('aria-label', `${step.l}のゲージ`);
      const z = el('div', 'tw-gauge__zone');
      z.style.left = `${(Engine.ZONE_START / Engine.AUTO_LATE) * 100}%`;
      z.style.width = `${((1 - Engine.ZONE_START) / Engine.AUTO_LATE) * 100}%`;
      z.appendChild(el('span', null, 'ここ'));
      const fill = el('div', 'tw-gauge__fill');
      g.append(z, fill);
      art.classList.add('is-cook');
      zone.appendChild(g);
      zone.appendChild(actButton(i, 'stop', step.stop, 'tw-act--stop'));
    }
  } else if (step.k === 'pick') {
    zone.appendChild(el('p', 'tw-slot__msg tw-slot__msg--ask', step.l));
    const row = el('div', 'tw-picks');
    Engine.pickOrder(playOf(room).seed, slot.t, slot.step).forEach((o) => row.appendChild(actButton(i, 'pick', step.opts[o], 'tw-act--pick', o)));
    zone.appendChild(row);
  }
  if (locked) zone.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  box.appendChild(zone);
  const tip = el('p', 'tw-slot__tip');
  tip.append(icon('lightbulb'), el('span', null, dish.tip));
  box.appendChild(tip);
  updateGauge(i);
}
function updateGauge(i) {
  const slot = P.slots[i];
  if (!slot || slot.heatStart == null || !state.room) return;
  const fill = $('slot' + i).querySelector('.tw-gauge__fill');
  if (!fill) return;
  const p = (Date.now() - slot.heatStart) / durOf(state.room);
  fill.style.width = `${Math.min(100, (p / Engine.AUTO_LATE) * 100)}%`;
  const just = p >= Engine.ZONE_START && p <= 1;
  fill.classList.toggle('is-zone', just);
  fill.classList.toggle('is-late', p > 1);
  // 絵とゲージも、いまの具合に合わせる（まだ・ちょうど・やりすぎ）
  fill.parentNode.classList.toggle('is-zone', just);
  const art = $('slot' + i).querySelector('.tw-slot__pic');
  if (art) {
    art.classList.toggle('is-raw', p < Engine.ZONE_START);
    art.classList.toggle('is-just', just);
    art.classList.toggle('is-over', p > 1);
  }
}

// みんなの注文のようす（だれがどの札かは出さない）
function drawBoard(room) {
  const theme = themeOf(room);
  const play = playOf(room);
  const parts = partsOf(room);
  const claim = mapOf(play.claim);
  const done = mapOf(play.done);
  const completed = Engine.completedOrders(theme, play.seed, parts, done);
  const doneSet = new Set(completed.map((o) => o.order));
  if ($('hudCount').textContent !== String(completed.length)) {
    $('hudCount').textContent = String(completed.length);
    if (completed.length > 0) replay($('hudCount'), 'is-bump');
  }
  // そろったときの知らせ（読み直した直後は、前のぶんを出しなおさない）
  if (!P.seenDone) P.seenDone = new Set(doneSet);
  // 番号の順にそろうとは限らないので、まだ知らせていない注文を番号で見分ける
  const fresh = completed.filter((o) => !P.seenDone.has(o.order));
  if (fresh.length) {
    fresh.forEach((o) => P.seenDone.add(o.order));
    P.news = fresh[fresh.length - 1];
    P.newsUntil = Date.now() + NEWS_MS;
  }
  const nums = Object.keys(claim).map(Number);
  const maxOrder = nums.length ? Math.floor(Math.max(...nums) / parts) : 0;
  const open = [];
  for (let o = 0; o <= maxOrder && open.length < 3; o += 1) if (!doneSet.has(o)) open.push(o);
  const sig = JSON.stringify([open.map((o) => Array.from({ length: parts }, (_, p) => { const t = o * parts + p; return done[t] != null ? String(done[t]) : claim[t] != null ? 'c' : ''; })), open, completed.length, play.theme]);
  const box = $('board');
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  $('boardTitle').textContent = `いま作っている${theme.order}`;
  const ol = $('orderList');
  ol.textContent = '';
  open.forEach((o) => {
    const li = el('li', 'tw-order');
    li.appendChild(el('p', 'tw-order__no', `${o + 1}つめ`));
    const row = el('div', 'tw-order__parts');
    for (let p = 0; p < parts; p += 1) {
      const t = o * parts + p;
      const info = Engine.ticketInfo(theme, play.seed, parts, t);
      const st = done[t] != null ? 'done' : claim[t] != null ? 'doing' : 'none';
      const res = st === 'done' ? Engine.resultName(info.dish, String(done[t])) : null;
      const chip = el('span', `tw-part tw-part--${st}` + (res?.odd ? ' tw-part--odd' : ''));
      chip.append(dishPic(info.dish, st === 'done' ? String(done[t]) : null, 'tw-part__pic'), el('span', 'tw-part__name', res ? res.name : info.dish.n));
      if (st === 'done') chip.append(icon(res.odd ? 'auto_awesome' : 'check_circle', 'tw-part__mark'));
      if (P.partSt[t] && P.partSt[t] !== st) chip.classList.add('is-new');
      P.partSt[t] = st;
      chip.setAttribute('aria-label', `${res ? res.name : info.dish.n}: ${st === 'done' ? 'できた' : st === 'doing' ? '作っているところ' : 'これから'}`);
      row.appendChild(chip);
    }
    li.appendChild(row);
    ol.appendChild(li);
  });
  $('doneTitle').hidden = !completed.length;
  $('doneTitle').textContent = `そろった${theme.order}`;
  drawDone($('doneList'), theme, completed.slice().reverse().slice(0, canPlay(room) ? 3 : 8));
}
function drawDone(ol, theme, list) {
  ol.textContent = '';
  list.forEach((o) => {
    const li = el('li', 'tw-doneitem' + (o.odd ? ' tw-doneitem--odd' : ''));
    li.appendChild(el('p', 'tw-doneitem__title', o.title));
    li.appendChild(el('p', 'tw-doneitem__say', `「${Engine.reaction(theme, o.order, o.odd)}」`));
    const row = el('div', 'tw-doneitem__items');
    o.items.forEach((x) => {
      const s = el('span', 'tw-doneitem__item' + (x.odd ? ' is-odd' : ''));
      s.append(dishPic(x.dish, x.code, 'tw-doneitem__pic'), el('span', null, x.name));
      row.appendChild(s);
    });
    li.appendChild(row);
    ol.appendChild(li);
  });
}

// 0.1秒ごと: 時計・ゲージ・届いた道具・つぎの札・時間切れ
function tick() {
  const room = state.room;
  if (!room || !state.roomRef || room.status !== STATUS.PLAY || state.currentScreen !== 'play') return;
  const play = playOf(room);
  const phase = phaseOf(room);
  const t = now();
  $('hudTime').textContent = phase === 'ready' ? fmtTime((play.endAt || 0) - (play.startAt || 0)) : fmtTime((play.endAt || 0) - t);
  $('hudTime').classList.toggle('is-last', phase === 'go' && (play.endAt || 0) - t <= 10000);
  const span = Math.max(1, (play.endAt || 0) - (play.startAt || 0));
  $('hudBar').style.width = `${phase === 'ready' ? 100 : Math.max(0, Math.min(100, (((play.endAt || 0) - t) / span) * 100))}%`;
  $('hudBar').classList.toggle('is-last', phase === 'go' && (play.endAt || 0) - t <= 10000);
  // 時間切れの「おしまい」はホストの画面が出すので、0:00 のあとはホストの戻りを待つ
  // 自分の通信も切れているあいだは、作業台が出ない（canPlay）ので、「進められる」とは書かない
  const offNext = !canPlay(room) ? 'この画面の通信も切れているので、もどるまで待ってね'
    : phase === 'over' ? 'もどったら、おしまいの画面に進むよ' : '札はこのまま進められるよ';
  if ($('playHostOffNext').textContent !== offNext) $('playHostOffNext').textContent = offNext;
  // 0:00 のあとは札を進められないので、下へ送って遊んでいた人にも見えるように、1回だけ知らせの所まで送る
  const waiting = phase === 'over' && !$('playHostOff').hidden;
  if (waiting && !P.waitShown) requestAnimationFrame(() => $('playHostOff').scrollIntoView({ block: 'nearest' }));
  P.waitShown = waiting;
  const ready = $('playReady');
  ready.hidden = phase === 'go';
  if (phase === 'ready') {
    const num = String(Math.max(1, Math.min(3, Math.ceil(((play.startAt || 0) - t) / 1000))));
    if ($('readyText').textContent !== num) { $('readyText').textContent = num; replay($('readyText'), 'is-pop'); }
    $('readySub').textContent = `${themeOf(room).name}を、手分けして仕上げよう`;
  } else if (phase === 'over') {
    $('readyText').textContent = 'おしまい！';
    $('readySub').textContent = state.role === 'host' && !state.isConnected ? '通信がもどったら、おしまいの画面に進むよ' : '';
    if (state.role === 'host') P.endAsked = true;
  }
  // 切れているあいだは「おしまい」を書かず、在室が戻ってから書く。先に「おしまい」だけが届くと、
  // 参加者の画面が「ホストの戻りを待っています」で一瞬ふさがり、押そうとした指が「退出する」に当たる
  if (P.endAsked && state.isConnected && room.hostConnected !== false) endGame();
  const news = $('playNews');
  const showNews = !!P.news && Date.now() < P.newsUntil && phase !== 'ready';
  news.hidden = !showNews;
  if (showNews && news.dataset.order !== String(P.news.order)) {
    news.dataset.order = String(P.news.order);
    news.classList.toggle('tw-news--odd', P.news.odd);
    $('newsTitle').textContent = `そろった！ ${P.news.title}`;
    $('newsSay').textContent = `「${Engine.reaction(themeOf(room), P.news.order, P.news.odd)}」`;
    const pics = $('newsPics');
    pics.textContent = '';
    P.news.items.forEach((x) => pics.appendChild(dishPic(x.dish, x.code, 'tw-news__pic')));
    const fx = $('newsFx');
    fx.textContent = '';
    for (let k = 0; k < 14; k += 1) { const c = el('i'); c.style.setProperty('--x', `${4 + ((k * 37) % 92)}%`); c.style.setProperty('--d', `${(k % 7) * 60}ms`); c.style.setProperty('--h', String((k * 53) % 5)); fx.appendChild(c); }
    replay(news, 'is-show');
  }
  if (!canPlay(room)) return;
  drawAsks(room);
  drawThanks(room);
  for (let i = 0; i < SLOT_COUNT; i += 1) {
    const slot = P.slots[i];
    if (!slot) continue;
    if (slot.result) {
      if (Date.now() >= slot.flashUntil && phase === 'go') { P.slots[i] = null; }
    } else if (phase === 'go' && slot.heatStart != null && (Date.now() - slot.heatStart) / durOf(room) >= Engine.AUTO_LATE) {
      // 放っておいたら、おそい側でひとりでに終わる（作業台がふさがったままにならない）
      slot.flaws.push('l' + slot.step);
      advance(i);
      continue;
    }
    if (phase === 'go' && slot.holdFrom && holdOf(slot) >= 1) { advance(i); continue; }
    drawSlot(i);
    updateGauge(i);
    updateHold(i);
  }
  if (phase === 'go') fillSlots();
}

// ══════════════════════════════════════════════
// おしまい
// ══════════════════════════════════════════════
function loadZukan() {
  try { const v = JSON.parse(localStorage.getItem(ZUKAN_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function renderResult(room) {
  if (state.currentScreen !== 'result') showScreen('result');
  const theme = themeOf(room);
  const play = playOf(room);
  const parts = partsOf(room);
  const done = mapOf(play.done);
  const completed = Engine.completedOrders(theme, play.seed, parts, done);
  setPic($('resPic'), 'theme-' + theme.id, theme.icon, 'tw-total__pic');
  $('resLabel').textContent = `${theme.name}・できた${theme.order}`;
  $('resNum').textContent = String(completed.length);
  $('resUnit').textContent = theme.unit;
  const tickets = Object.keys(done).map(Number).filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => a - b)
    .map((t) => { const info = Engine.ticketInfo(theme, play.seed, parts, t); return { dish: info.dish, code: String(done[t]), ...Engine.resultName(info.dish, String(done[t])) }; });
  $('resSub').textContent = `仕上げた札は ${tickets.length}まい`;
  drawDone($('resList'), theme, completed);
  $('resNone').hidden = completed.length > 0;

  // めずらしいできあがり（この端末のずかんに足す。1回の遊びにつき1度だけ）
  const odd = Array.from(new Set(tickets.filter((x) => x.odd).map((x) => x.name)));
  const all = Engine.oddNames(theme);
  const zukan = loadZukan();
  const known = new Set(Array.isArray(zukan[theme.id]) ? zukan[theme.id].filter((n) => all.includes(n)) : []);
  const gameKey = `${state.roomCode}-${room.game}`;
  if (P.zukanGame !== gameKey) {
    P.zukanGame = gameKey;
    P.fresh = odd.filter((n) => !known.has(n));
    odd.forEach((n) => known.add(n));
    try { localStorage.setItem(ZUKAN_KEY, JSON.stringify({ ...zukan, [theme.id]: Array.from(known) })); } catch { /* 残せなくても遊べる */ }
  }
  const ul = $('resOdd');
  ul.textContent = '';
  odd.forEach((n) => {
    const li = el('li', 'tw-zukan__item');
    const hit = tickets.find((x) => x.odd && x.name === n);
    li.append(dishPic(hit.dish, hit.code, 'tw-zukan__pic'), el('span', null, n));
    if (P.fresh.includes(n)) li.appendChild(el('small', 'tw-zukan__new', 'はじめて'));
    ul.appendChild(li);
  });
  $('resOddNone').hidden = odd.length > 0 || !tickets.length;
  $('resZukan').textContent = `この端末で見つけた「${theme.name}」のめずらしいできあがり: ${known.size} / ${all.length}`;

  const tips = Array.from(new Set(tickets.map((x) => x.dish.tip))).slice(0, 6);
  const tl = $('resTips');
  tl.textContent = '';
  tips.forEach((tip) => { const li = el('li'); li.append(icon('lightbulb'), el('span', null, tip)); tl.appendChild(li); });
  tl.closest('.card').hidden = !tips.length;

  $('btnAgain').hidden = state.role !== 'host';
  $('resWait').hidden = state.role === 'host';
}

// ══════════════════════════════════════════════
// はじめる
// ══════════════════════════════════════════════
$('btnGoCreate').addEventListener('click', () => { showScreen('create'); $('hostName').focus(); });
$('btnGoJoin').addEventListener('click', () => { $('joinLinkHint').hidden = true; showScreen('join'); $('guestName').focus(); });
$('btnCreateBack').addEventListener('click', () => showScreen('top'));
$('btnJoinBack').addEventListener('click', () => showScreen('top'));
$('btnCreateRoom').addEventListener('click', createRoom);
$('btnJoinRoom').addEventListener('click', joinRoom);
$('btnLeave').addEventListener('click', leaveRoom);
$('btnOverlayLeave').addEventListener('click', leaveRoom);
$('btnCopyCode').addEventListener('click', (event) => RoomkRTDB.copyRoomCode(state.roomCode, event.currentTarget));
$('btnCopyLink').addEventListener('click', (event) => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) { toast('ルームコードがありません'); return; }
  RoomkRTDB.copyRoomLink(state.roomCode, event.currentTarget);
});
$('btnShowQr').addEventListener('click', () => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) { toast('ルームコードがありません'); return; }
  RoomkQR.show(state.roomCode);
});
$('setHostPlays').addEventListener('change', (event) => setHostPlays(event.currentTarget.checked));
$('btnStart').addEventListener('click', startGame);
$('btnEndNow').addEventListener('click', () => {
  if (!window.confirm('ここでおしまいにする？ できた数の画面に進むよ')) return;
  P.endAsked = true; // 書くのは tick()
  if (!state.isConnected) toast('通信がもどったら、おしまいの画面に進むよ', false);
});
$('btnAgain').addEventListener('click', backToLobby);
// Enter でも作成・参加できる（日本語の変換の確定は除く）
[['hostName', createRoom], ['guestName', joinRoom], ['joinCode', joinRoom]].forEach(([id, fn]) => {
  $(id).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    fn();
  });
});

// 参加用のリンクでひらいたとき: コードを入れた状態で参加画面を開き、名前だけ入れてもらう
function openJoinFromLink(code) {
  setError('joinError', '');
  $('joinCode').value = code;
  $('joinLinkHint').hidden = false;
  showScreen('join');
  $('guestName').focus({ preventScroll: true });
}
function resumeFromSession() {
  tryReconnect().then((reconnected) => {
    if (!reconnected) {
      sessionStorage.removeItem(SESSION_KEY);
      showScreen('top');
    }
  });
}

showScreen('top');
const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam !== null) {
  const linkCode = normalizeRoomCode(roomParam);
  const saved = loadSession();
  if (!ROOM_CODE_PATTERN.test(linkCode)) {
    toast('ルームコードが正しくないよ');
    history.replaceState(null, '', location.pathname);
    resumeFromSession();
  } else if (saved && saved.roomCode === linkCode) {
    tryReconnect().then((reconnected) => {
      if (reconnected || state.roomRef) return;
      sessionStorage.removeItem(SESSION_KEY);
      openJoinFromLink(linkCode);
    });
  } else {
    if (saved) sessionStorage.removeItem(SESSION_KEY);
    openJoinFromLink(linkCode);
  }
} else {
  resumeFromSession();
}
