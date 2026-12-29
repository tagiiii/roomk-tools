/* 4コマまわし
   みんなが同時に1コマ書き、1コマごとに話がとなりへ回る。4コマそろったら、ホストが1コマずつめくって読む。
   ホストの操作はルームの transaction（hostUid を確かめる）。書いたコマは参加する人がルームの transaction で書く。
   だれがどのコマを書いたかは画面に出さない（状態には入るが性善説。AGENTS.md「セキュリティ方針」）。 */

const DATA = window.YONKOMA_MAWASHI_DATA;
const { authReady, db } = RoomkRTDB.initFirebase(firebase);
const DB_PREFIX = 'yonkomamawashi_rooms';
const SESSION_KEY = 'yonkomamawashi_session';
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const ORPHAN_TTL_MS = 2 * 60 * 1000;
const PRESENCE_RETRY_MS = 3000; // 在室の直しをくり返すときの間
const MAX_GUESTS = 14;   // ホストと合わせて15人
const STATUS = { WAITING: 'waiting', WRITE: 'write', SHOW: 'show', RESULT: 'result' };
const TEXT_MAX = 40;     // 1コマの文字数
const KOMA = 4;

const STEPS = [
  { mark: '起', name: 'はじまり', ask: 'お話のはじまりを書こう', starters: ['ある日、', '朝起きたら、', '気がつくと、'] },
  { mark: '承', name: 'つづき', ask: 'このあと、どうなった？', starters: ['そこで、', 'すると、', 'しかたなく、'] },
  { mark: '転', name: 'まさかの', ask: 'ここで、思いがけないことが起きる！', starters: ['ところが、', 'そのとき、', 'なんと、'] },
  { mark: '結', name: 'おしまい', ask: 'さいごは、どうなった？', starters: ['けっきょく、', 'こうして、', 'それからというもの、'] },
];
const SEE_MODES = { prev: '直前の1コマだけ', all: 'それまでのぜんぶ' };
const DEFAULT_SETTINGS = { hostPlays: true, see: 'prev' };
const ICON_KEYS = new Set(DATA.icons.map((i) => i.k));

const $ = (id) => document.getElementById(id);
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const rand = (a) => a[Math.floor(Math.random() * a.length)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// フォント未取得時も、絵の選択肢とコマを同じ名前で読めるようにする。
const iconLabels = new Map(DATA.icons.map(({ k, l }) => [k, l]));
if (document.fonts) {
  document.fonts.load('400 24px "Material Symbols Rounded"').then((faces) => {
    if (faces.length) document.querySelector('.ym-wrap').classList.add('ym-symbols-ready');
  }).catch(() => { /* 絵の名前をそのまま使う */ });
}
const icon = (name, cls) => {
  const s = el('span', 'material-symbols-rounded' + (cls ? ' ' + cls : ''), name);
  s.setAttribute('aria-hidden', 'true');
  if (iconLabels.has(name)) s.dataset.label = iconLabels.get(name);
  return s;
};
const now = () => RoomkRTDB.now();
const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const validPic = (k) => (ICON_KEYS.has(k) ? k : '');
const settingsOf = (room) => ({ ...DEFAULT_SETTINGS, ...(room?.settings || {}) });
const seeOf = (room) => (settingsOf(room).see === 'all' ? 'all' : 'prev');
// i 番めの人が step コマ目に書く話
const storyIdx = (i, step, n) => (((i - step) % n) + n) % n;

// 候補の文を1つ作る。決まった文と、型に部品をはめた文の両方から出すので、何回遊んでも切れない
function genCand(step, avoid = []) {
  const S = DATA.steps[step];
  for (let tries = 0; tries < 30; tries += 1) {
    let c;
    if (Math.random() < S.fixed.length / (S.fixed.length + S.templates.length * 12)) {
      c = rand(S.fixed);
    } else {
      const tpl = rand(S.templates);
      const parts = { who: rand(DATA.who), where: rand(DATA.where), thing: rand(DATA.thing), food: rand(DATA.food) };
      const t = tpl.t.replace(/\{(who|where|thing|food)\}/g, (_, k) => parts[k].w).replace('{act}', () => rand(DATA.act));
      c = { t, p: parts[tpl.p]?.p || '' };
    }
    if (c.t.length <= TEXT_MAX && !avoid.includes(c.t)) return { t: c.t, p: validPic(c.p) };
  }
  const f = rand(S.fixed);
  return { t: f.t, p: validPic(f.p) };
}
function genCands(step, n, avoid = []) {
  const out = [];
  while (out.length < n) out.push(genCand(step, avoid.concat(out.map((c) => c.t))));
  return out;
}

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
  // 書く画面の下書き（この画面だけ）
  draft: { key: null, text: '', pic: '', cands: null, sent: false },
  redoKey: null, // 「書きなおす」で直しているコマ（draftKey）。送らないうちに進んだら知らせる
  redoSent: null, // 送りなおした文と絵（{ key, t, p }）。返事が来ないうちに進んだとき、どちらの文で進んだのかを見分ける
  drawnShow: '',
  drawnWrite: '',
  // 待っているあいだに自分でめくる、おまかせの4コマ（この画面だけ。ルームには書かない）
  toy: { story: null, shown: 1 },
};

function showScreen(id) {
  if (state.currentScreen !== id) window.scrollTo(0, 0); // 前の画面で下まで送っていても、新しい画面は先頭から見せる
  document.querySelectorAll('.ym-screen').forEach((node) => node.classList.remove('active'));
  $('screen-' + id).classList.add('active');
  state.currentScreen = id;
  $('roomBar').hidden = !state.roomRef;
  document.querySelector('.ym-wrap').classList.toggle('is-top', id === 'top');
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
// 書く人になれる人（進行だけのホストは含めない）。参加した順
function playerNames(room) {
  const plays = hostPlaysOf(room);
  return Object.entries(room.players || {})
    .filter(([, p]) => !p.isHost || plays)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0], 'ja'))
    .map(([n]) => n);
}
const orderOf = (room) => arr(room.order);
const stepOf = (room) => Math.max(0, Math.min(KOMA - 1, room.step || 0));
const storiesOf = (room) => arr(room.stories).map((s) => arr(s));
const subOf = (room, name) => { const s = room.sub?.[name]; return s && s.step === stepOf(room) ? s : null; };
// 送りおわった人か。「書きなおす」を押して直している人（edit）は、送りおわるまで待つ。前に送った文は残してある
// （「待たずに進む」や退出のときは、前の文で進む。2026-12-28 オーナー判断。直す前は、直しているあいだに
// ほかの人がそろうと、直していた文が消えて先へ進んだ）
const isSent = (room, name) => { const s = subOf(room, name); return !!s && !s.edit; };
// まだ送っていない書く人（退出した人は待たない）
const waitingOf = (room) => orderOf(room).filter((n) => room.players?.[n] && !isSent(room, n));
const hiddenOf = (room) => arr(room.hidden);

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
    console.warn('[yonkoma-mawashi] expired room cleanup failed', error);
  }
}
// transaction の最初の計算が空のキャッシュで走らないよう、先に値を購読しておく
function warmRoomCache(ref) {
  return new Promise((resolve, reject) => {
    const callback = (snap) => resolve({ snap, release: () => ref.off('value', callback) });
    ref.on('value', callback, reject);
  });
}
// 送信したあとに通信が切れると、transaction は Error('disconnect') で中止される（届いたかは分からない）。
// ルームの作成と参加は少しだけやり直す。update は、前の送信が届いていたら成功として扱うように書く
const TX_RETRY_MAX = 3;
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

function saveSession() {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    role: state.role, nickname: state.nickname, roomCode: state.roomCode, uid: firebase.auth().currentUser?.uid,
  }));
}
function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
}
function resetDraft() {
  state.draft = { key: null, text: '', pic: '', cands: null, sent: false };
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
    presenceTimer: null, isConnected: false, presenceAt: 0, leaving: false, redoKey: null, redoSent: null, drawnShow: '', drawnWrite: '',
  });
  resetDraft();
  sessionStorage.removeItem(SESSION_KEY);
  $('hostOffOverlay').hidden = true;
  $('roomBar').hidden = true;
  $('toyCard').hidden = true;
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
      await ref.transaction((room) => {
        if (!room || room.hostUid !== firebase.auth().currentUser?.uid) return;
        return { ...room, hostConnected: true, hostDisconnectedAt: null };
      });
    } else {
      const playerRef = ref.child('players/' + nickname);
      await playerRef.onDisconnect().remove();
      if (state.roomRef !== ref || state.leaving) return;
      await ref.transaction((room) => {
        if (!room || isExpired(room)) return;
        if (room.players?.[nickname]) return;
        const uid = firebase.auth().currentUser?.uid;
        // 通信が切れて在室が消えたあとに戻ったとき。遊んでいる途中でも、同じ名前のまま戻る（書く順番も名前で持っている）
        return { ...room, players: { ...(room.players || {}), [nickname]: { isHost: false, uid, joinedAt: now() } } };
      });
    }
  } catch (error) {
    console.warn('[yonkoma-mawashi] presence recovery failed', error);
    if (notify && state.roomRef === ref) toast('再接続に失敗しました。ページを読み直してね');
  }
}

function handleRoom(room) {
  if (state.role === 'guest' && room.hostConnected === false) {
    $('hostOffOverlay').hidden = false;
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
    $('hostOffOverlay').hidden = true;
    clearTimeout(state.orphanTimer);
    state.orphanTimer = null;
  }
  render();
  if (state.role === 'host') maybeAdvance(room);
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
          round: 0,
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
    console.warn('[yonkoma-mawashi] create failed', error);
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
      if (!current) { reason = '見つからない'; return; }
      if (isExpired(current)) { reason = '終了'; return; }
      // 自分の在室がもう入っている（前の送信が届いていた）ときは、そのまま参加とする
      const own = current.players?.[nickname];
      if (own && !own.isHost && own.uid === uid) return current;
      if (own) { reason = '名前'; return; }
      if (guestNames(current).length >= MAX_GUESTS) { reason = '満員'; return; }
      // 遊んでいる途中でも入れる（つぎの回から書く）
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
    console.warn('[yonkoma-mawashi] join failed', error);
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
    console.warn('[yonkoma-mawashi] reconnect failed', error);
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
    if (role === 'host') {
      await ref.remove();
    } else {
      // 書く順番は残す（来なかったコマは、進むときにおまかせで埋まる）
      // 待つあいだに同じ名前で入った、別の端末の席は消さない（消すと、その人が書いているコマを飛ばして進む）
      const uid = firebase.auth().currentUser?.uid;
      await transactRetry(ref.child('players/' + nickname), (seat) => (!seat || seat.uid === uid ? null : undefined));
    }
  } catch (error) {
    console.warn('[yonkoma-mawashi] leave failed', error);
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
    return await state.roomRef.transaction((room) => (isMyRoom(room) ? update(room) : undefined));
  } catch (error) {
    console.warn('[yonkoma-mawashi] host action failed', error);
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

// 回のはじめ（room を書きかえて返す）。書く人と回す順番を決める
function prepRound(room, round) {
  const writers = shuffle(playerNames(room));
  if (!writers.length) return undefined;
  return { ...room, status: STATUS.WRITE, round, order: writers, step: 0, sub: null, stories: null, show: null, hidden: null };
}
async function startGame() {
  const result = await hostTx((room) => {
    if (room.status !== STATUS.WAITING) return undefined;
    return prepRound({ ...room, game: (room.game || 0) + 1, book: null }, 0);
  }, 'はじめられませんでした。もう一度ためしてね');
  if (result?.committed) {
    window.RoomkStats?.count('start');
    window.RoomkStats?.count(`players-${orderOf(result.snapshot.val()).length}`);
    window.RoomkStats?.count(`see-${seeOf(result.snapshot.val())}`);
  }
}
// みんなが送ったら進む（ホストの画面が行う）
let advancing = false;
function maybeAdvance(room) {
  if (advancing || room.status !== STATUS.WRITE || !orderOf(room).length || waitingOf(room).length) return;
  advance(stepOf(room), true);
}
// いまのコマを話に入れて、つぎのコマへ。まだの所は候補からおまかせで埋める。4コマ目のあとは読む画面へ
// auto: みんなが送ったので進む。同じころに「書きなおす」が届いていたら、進まずに待つ
async function advance(step, auto = false) {
  advancing = true;
  let readOrder = null; // 読む順は1回だけまぜる（ほかの人の送信と重なって計算しなおしになっても、変わらないように）
  let held = false;
  try {
    await null; // ルームの知らせの中で、すぐに transaction を始めない（docs/development/rtdb.md）
    await hostTx((room) => {
      held = false;
      if (room.status !== STATUS.WRITE || stepOf(room) !== step) return undefined;
      if (auto && waitingOf(room).length) { held = true; return undefined; }
      const order = orderOf(room);
      const n = order.length;
      const stories = storiesOf(room).map((s) => s.slice(0, step));
      while (stories.length < n) stories.push([]);
      const used = [];
      order.forEach((name, i) => {
        const got = subOf(room, name);
        const t = got ? clean(got.t, TEXT_MAX) : '';
        // a: 書いた人（読んだあとの「書いた人を見る」で出す）。おまかせで入ったコマには付けない
        if (t) { stories[storyIdx(i, step, n)][step] = { t, p: validPic(got.p), a: name }; used.push(t); }
      });
      stories.forEach((s) => {
        if (!s[step]) { s[step] = genCand(step, used); used.push(s[step].t); }
      });
      if (step < KOMA - 1) return { ...room, stories, step: step + 1, sub: null };
      if (readOrder?.length !== stories.length) readOrder = shuffle(stories.map((_, i) => i));
      return { ...room, stories, sub: null, status: STATUS.SHOW, hidden: null, show: { order: readOrder, idx: 0, shown: 1 } };
    }, auto ? '' : '進められませんでした。もう一度ためしてね'); // ひとりでに進むときは、つながると、またひとりでに進む（押していないのに出さない）
  } finally {
    advancing = false;
  }
  if (held && state.room) maybeAdvance(state.room); // 待っているうちに、直していた人が送りおわっていることがある
}
function nextKoma() {
  hostTx((room) => (room.status === STATUS.SHOW && room.show.shown < KOMA ? { ...room, show: { ...room.show, shown: room.show.shown + 1 } } : undefined));
}
function nextStory() {
  hostTx((room) => (room.status === STATUS.SHOW && room.show.idx < arr(room.show.order).length - 1
    ? { ...room, show: { ...room.show, idx: room.show.idx + 1, shown: 1, names: null } } : undefined));
}
// 4コマぜんぶめくったあとに、その4コマの書いた人をみんなの画面に出す
function showNames() {
  hostTx((room) => {
    if (room.status !== STATUS.SHOW || room.show.shown < KOMA || room.show.names) return undefined;
    if (hiddenOf(room).includes(arr(room.show.order)[room.show.idx])) return undefined;
    return { ...room, show: { ...room.show, names: true } };
  });
}
function hideStory() {
  hostTx((room) => {
    if (room.status !== STATUS.SHOW) return undefined;
    const cur = arr(room.show.order)[room.show.idx];
    const hidden = hiddenOf(room);
    return hidden.includes(cur) ? undefined : { ...room, hidden: hidden.concat(cur) };
  });
}
// とばさなかった4コマを、おしまいの一覧に入れる
function keepRound(room) {
  const stories = storiesOf(room);
  const hidden = hiddenOf(room);
  const keep = arr(room.show?.order).filter((i) => !hidden.includes(i) && stories[i]?.length === KOMA)
    .map((i) => stories[i].map((k) => ({ t: clean(k?.t, TEXT_MAX), p: validPic(k?.p) })));
  return arr(room.book).concat(keep);
}
async function nextRound() {
  const result = await hostTx((room) => {
    if (room.status !== STATUS.SHOW) return undefined;
    const book = keepRound(room);
    return prepRound({ ...room, book }, (room.round || 0) + 1) || { ...room, book, status: STATUS.RESULT };
  }, 'つぎの回にできませんでした。もう一度ためしてね');
  if (result?.committed) window.RoomkStats?.count('round');
}
function endGame() {
  hostTx((room) => (room.status === STATUS.SHOW ? { ...room, book: keepRound(room), status: STATUS.RESULT } : undefined),
    'おしまいにできませんでした。もう一度ためしてね');
}
async function backToLobby() {
  const result = await hostTx((room) => (room.status === STATUS.RESULT
    ? { ...room, status: STATUS.WAITING, order: null, step: null, sub: null, stories: null, show: null, hidden: null }
    : undefined), '待合室にもどれませんでした。もう一度ためしてね');
  if (result?.committed) window.RoomkStats?.count('again');
}

// ══════════════════════════════════════════════
// コマ（絵と文）
// ══════════════════════════════════════════════
// kind: '' ふつう / 'secret' ひみつ / 'blank' まだめくっていない / 'mine' いま書いているコマ
// by: true のとき、書いた人（おまかせで入ったコマは「おまかせ」）を文の下に出す
function komaNode(step, panel, kind, by) {
  const k = el('div', 'ym-koma' + (kind ? ' ym-koma--' + kind : ''));
  const pic = el('div', 'ym-koma__pic');
  const p = panel && !['secret', 'blank'].includes(kind) ? validPic(panel.p) : '';
  if (kind === 'secret') pic.appendChild(icon('lock'));
  else if (p) pic.appendChild(icon(p));
  else pic.appendChild(el('span', 'ym-koma__kanji', STEPS[step].mark));
  const body = el('div', 'ym-koma__body');
  body.appendChild(el('span', 'ym-koma__mark', `${step + 1}コマ目・${STEPS[step].mark}`));
  const text = kind === 'secret' ? 'ひみつ（あとのお楽しみ）' : kind === 'blank' ? '' : (panel?.t || '');
  body.appendChild(el('p', 'ym-koma__text', text));
  if (by && !kind) {
    const a = typeof panel?.a === 'string' ? clean(panel.a, 20) : '';
    const line = el('p', 'ym-koma__by');
    line.append(icon(a ? 'edit' : 'auto_awesome'), el('span', null, a ? `${a} が書いた` : 'おまかせ'));
    body.appendChild(line);
  }
  k.append(pic, body);
  return k;
}

// コピーする文（チャットにはる用）。文だけで、絵と書いた人の名前は入れない。
const COPY_HEAD = '【4コマまわし】';
const storyText = (story) => arr(story).slice(0, KOMA).map((panel, k) => `${STEPS[k].mark}：${typeof panel?.t === 'string' ? panel.t : ''}`).join('\n');
const bookText = (book) => [`${COPY_HEAD}きょうできた4コマ`].concat(book.map((story, i) => `${i + 1}本目\n${storyText(story)}`)).join('\n\n');
const copyOut = (text, button, ok) => RoomkRTDB.copyText(text, button, ok, 'コピーできませんでした。もう一度ためしてね');
const copySrc = { story: null, book: [] };

// ══════════════════════════════════════════════
// 書く（参加する人・遊ぶホスト）
// ══════════════════════════════════════════════
const draftKey = (room) => `${room.game}-${room.round}-${stepOf(room)}`;

function drawSteps(step) {
  const box = $('wSteps');
  box.textContent = '';
  STEPS.forEach((s, i) => {
    const c = el('div', 'ym-step' + (i === step ? ' is-now' : i < step ? ' is-past' : ''));
    c.append(el('b', null, s.mark), el('span', null, s.name));
    box.appendChild(c);
  });
  box.setAttribute('aria-label', `${step + 1}コマ目（4コマのうち）`);
}
function drawPreview() {
  const room = state.room;
  if (!room) return;
  const step = stepOf(room);
  const D = state.draft;
  const node = komaNode(step, { t: D.text || 'ここに、きみのコマが入るよ', p: D.pic }, 'mine');
  $('wMine').replaceChildren(node);
  $('wCount').textContent = `${D.text.length} / ${TEXT_MAX}`;
  $('wSend').disabled = !clean(D.text, TEXT_MAX);
}
function drawIcons() {
  const box = $('wIcons');
  box.textContent = '';
  DATA.icons.forEach((ic) => {
    const b = el('button', 'ym-icon');
    b.type = 'button';
    b.setAttribute('aria-label', ic.l);
    b.title = ic.l;
    b.setAttribute('aria-pressed', String(state.draft.pic === ic.k));
    b.appendChild(icon(ic.k));
    b.addEventListener('click', () => {
      state.draft.pic = state.draft.pic === ic.k ? '' : ic.k;
      box.querySelectorAll('.ym-icon').forEach((x) => x.setAttribute('aria-pressed', String(x === b && !!state.draft.pic)));
      drawPreview();
    });
    box.appendChild(b);
  });
}
function drawCands() {
  const room = state.room;
  const box = $('wCands');
  box.textContent = '';
  const open = !!state.draft.cands;
  box.hidden = !open;
  $('wMore').hidden = !open;
  $('wCandOpen').lastChild.textContent = open ? '候補をとじる' : '候補から選ぶ';
  if (!open || !room) return;
  state.draft.cands.forEach((c) => {
    const b = el('button', 'ym-cand');
    b.type = 'button';
    b.append(icon(c.p || 'edit', 'ym-cand__pic'), el('span', null, c.t));
    b.addEventListener('click', () => {
      state.draft.text = c.t;
      state.draft.pic = c.p;
      $('wText').value = c.t;
      drawIcons();
      drawPreview();
    });
    box.appendChild(b);
  });
}
function buildWrite(room) {
  const D = state.draft;
  const step = stepOf(room);
  const mine = subOf(room, state.nickname);
  D.key = draftKey(room);
  D.text = mine ? clean(mine.t, TEXT_MAX) : '';
  D.pic = mine ? validPic(mine.p) : '';
  D.cands = null;
  D.sent = isSent(room, state.nickname);
  if (mine?.edit) state.redoKey = D.key; // 直している途中で読み直したときも、書く画面から続ける
  $('wText').value = D.text;
  $('wText').placeholder = `例: ${genCand(step).t}`;
  const chips = $('wStarters');
  chips.textContent = '';
  STEPS[step].starters.forEach((w) => {
    const b = el('button', 'ym-chip', w);
    b.type = 'button';
    b.addEventListener('click', () => {
      const ta = $('wText');
      if (!ta.value.startsWith(w)) ta.value = (w + ta.value).slice(0, TEXT_MAX);
      D.text = ta.value;
      drawPreview();
      ta.focus();
    });
    chips.appendChild(b);
  });
  drawIcons();
  drawCands();
  drawPreview();
}
// 送った文を直す。直しているあいだは進まないように、送った文に印を付ける（文は消さない）
const REDO_PASSED = '前に送った文で進んだよ';
async function redoWrite() {
  const room = state.room;
  if (!room || room.status !== STATUS.WRITE || !subOf(room, state.nickname)) return;
  const { game, round } = room;
  const step = stepOf(room);
  const me = state.nickname;
  state.draft.sent = false;
  state.redoKey = draftKey(room);
  state.redoSent = null;
  render();
  drawPreview(); // 送ったときに止めた「送る」を戻す
  $('wText').focus();
  try {
    await state.roomRef.transaction((cur) => {
      if (!cur || cur.status !== STATUS.WRITE || cur.round !== round || cur.game !== game || stepOf(cur) !== step) return undefined;
      const mine = subOf(cur, me);
      return mine ? { ...cur, sub: { ...cur.sub, [me]: { ...mine, edit: true } } } : undefined;
    });
  } catch (error) {
    console.warn('[yonkoma-mawashi] redo mark failed', error); // 印が付かなくても、そのまま直して送れる
  }
}
// 直しているあいだに「待たずに進む」などで進んだら、前に送った文が入ったことを知らせる
function noticeRedoPassed(room) {
  if (!state.redoKey || (room.status === STATUS.WRITE && state.redoKey === draftKey(room))) return;
  const { redoKey, redoSent } = state; // redoSent は消さない（transaction のやり直しで、進んだ画面が一度もどって、また進むことがある）
  state.redoKey = null;
  if (!redoKey.startsWith(`${room.game}-${room.round}-`) || (room.status !== STATUS.WRITE && room.status !== STATUS.SHOW)) return;
  // 直した文が入っていれば知らせない（ホストがさいごに送ると、返事が来る前に自分の画面がつぎへ進む。送った直後に切れたときは、つながり直してからここに来る）
  const step = Number(redoKey.split('-')[2]);
  const used = redoSent?.key === redoKey && storiesOf(room).some((story) => story[step]?.a === state.nickname && story[step].t === redoSent.t && (story[step].p || '') === redoSent.p);
  if (!used) toast(REDO_PASSED, false);
}
async function sendWrite() {
  const room = state.room;
  const D = state.draft;
  if (!room || room.status !== STATUS.WRITE) return;
  const t = clean(D.text, TEXT_MAX);
  if (!t) return;
  const p = validPic(D.pic);
  const { game, round } = room;
  const step = stepOf(room);
  const key = draftKey(room);
  const redo = state.redoKey === key;
  if (redo) state.redoSent = { key, t, p };
  $('wSend').disabled = true;
  try {
    const result = await state.roomRef.transaction((cur) => {
      if (!cur || cur.status !== STATUS.WRITE || cur.round !== round || cur.game !== game || stepOf(cur) !== step) return undefined;
      if (!orderOf(cur).includes(state.nickname)) return undefined;
      return { ...cur, sub: { ...(cur.sub || {}), [state.nickname]: { t, p, step } } };
    });
    if (!result.committed) {
      // 直しているうちに進んでいたときの知らせは、画面が進むときに noticeRedoPassed が出している
      if (!redo || state.redoKey === key) toast('送れませんでした。もう次のコマに進んでいるかもしれないよ');
      drawPreview();
      return;
    }
    if (state.redoKey === key) state.redoKey = null;
    D.sent = true;
    render();
  } catch (error) {
    console.warn('[yonkoma-mawashi] send failed', error);
    toast('送れませんでした。もう一度ためしてね');
    drawPreview();
  }
}

// ══════════════════════════════════════════════
// 待っているあいだの「おまかせ4コマ」（自分の画面だけ）
// ══════════════════════════════════════════════
function newToy() {
  state.toy = { story: STEPS.map((_, k) => genCand(k)), shown: 1 };
}
function drawToy(visible) {
  const card = $('toyCard');
  card.hidden = !visible;
  if (!visible) return;
  if (!state.toy.story) newToy();
  const T = state.toy;
  const sig = T.story.map((c) => c.t).join('|') + T.shown;
  const box = $('toyKomas');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.textContent = '';
    T.story.forEach((panel, k) => {
      const node = komaNode(k, panel, k < T.shown ? '' : 'blank');
      if (k === T.shown - 1) node.classList.add('is-new');
      box.appendChild(node);
    });
  }
  $('toyNext').hidden = T.shown >= KOMA;
  $('toyNew').hidden = T.shown < KOMA;
}

// ══════════════════════════════════════════════
// 画面
// ══════════════════════════════════════════════
function segButtons(box, entries, current, onPick) {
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

function render() {
  const room = state.room;
  if (!room || !state.roomRef) return undefined;
  noticeRedoPassed(room);
  if (room.status === STATUS.WAITING) return renderLobby(room);
  if (room.status === STATUS.WRITE) return renderWrite(room);
  if (room.status === STATUS.SHOW) return renderShow(room);
  if (room.status === STATUS.RESULT) return renderResult(room);
  return undefined;
}

function renderLobby(room) {
  if (state.currentScreen !== 'lobby') showScreen('lobby');
  resetDraft();
  const host = state.role === 'host';
  const plays = hostPlaysOf(room);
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
  $('lobbyRule').textContent = `書くときに見えるコマ: ${SEE_MODES[seeOf(room)]}`;
  drawToy(!host);
  if (!host) return;
  $('setHostPlays').checked = plays;
  segButtons($('seeOpts'), Object.entries(SEE_MODES), seeOf(room), (v) => setSetting('see', v));
  $('seeNote').textContent = seeOf(room) === 'prev'
    ? '前の人が書いた1コマだけを見て続きを書くよ。話が思わぬほうへ進む'
    : 'それまでのコマをぜんぶ見て書くよ。話がつながりやすい';
  const count = playerNames(room).length;
  const enough = names.length >= 2 && count >= 1;
  $('btnStart').disabled = !enough;
  $('startNote').textContent = !enough ? '2人からはじめられるよ。参加用のリンクを送ってね' : `書く人は${count}人。4コマが${count}本できるよ`;
}

function renderWrite(room) {
  if (state.currentScreen !== 'write') showScreen('write');
  const host = state.role === 'host';
  const order = orderOf(room);
  const n = order.length;
  const step = stepOf(room);
  const i = order.indexOf(state.nickname);
  const writer = i >= 0;
  $('wRound').textContent = `${(room.round || 0) + 1}回め　${step + 1}コマ目（4コマのうち）`;
  drawSteps(step);
  // つぎのコマになったら、前のコマで下まで送っていても、見出しと前の人のコマから見せる
  const at = `${room.game}-${room.round}-${step}`;
  if (state.drawnWrite !== at) { state.drawnWrite = at; window.scrollTo(0, 0); }
  if (writer && state.draft.key !== draftKey(room)) buildWrite(room);
  const sentHere = writer && state.draft.sent && !!subOf(room, state.nickname);
  $('wStory').hidden = !writer;
  $('wFormBox').hidden = !writer || sentHere;
  $('wSent').hidden = !sentHere;
  $('wWatch').hidden = writer || host;
  if (writer) {
    $('wAsk').textContent = STEPS[step].ask;
    $('wFrom').hidden = step === 0;
    const story = storiesOf(room)[storyIdx(i, step, n)] || [];
    // コマの中身も見る（「待たずに進む」と「送る」が重なると、ホストの画面で先に出したおまかせの文が、あとから本当の文に変わる）
    const sig = `${draftKey(room)}-${seeOf(room)}-${JSON.stringify(story.slice(0, step))}`;
    const box = $('wPrev');
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.textContent = '';
      for (let k = 0; k < step; k += 1) {
        const visible = seeOf(room) === 'all' || k === step - 1;
        box.appendChild(komaNode(k, story[k], visible ? '' : 'secret'));
      }
    }
    if (sentHere) {
      $('wSentKoma').replaceChildren(komaNode(step, subOf(room, state.nickname), ''));
      const rest = waitingOf(room).length;
      $('wSentRest').textContent = rest ? `あと${rest}人を待っているよ` : '';
    }
    $('wMineBox').hidden = sentHere;
  }
  drawToy(sentHere || (!writer && !host));
  $('wHost').hidden = !host;
  if (host) {
    $('wProgress').textContent = `送った人 ${order.filter((name) => isSent(room, name)).length} / ${n}人`;
    const redoNote = $('wRedoNote'); // 公開の直後は、控えに残った前の版のページ（この部品がない）で動くことがある
    if (redoNote) redoNote.hidden = !waitingOf(room).some((name) => subOf(room, name)?.edit);
  }
}

function renderShow(room) {
  if (state.currentScreen !== 'show') showScreen('show');
  resetDraft();
  drawToy(false);
  const host = state.role === 'host';
  const order = arr(room.show?.order);
  const idx = room.show?.idx || 0;
  const shown = room.show?.shown || 1;
  const cur = order[idx];
  const story = storiesOf(room)[cur] || [];
  const hidden = hiddenOf(room).includes(cur);
  const last = idx >= order.length - 1;
  const done = hidden || shown >= KOMA;
  const names = !hidden && shown >= KOMA && room.show?.names === true;
  $('sRound').textContent = `${idx + 1}本目（${order.length}本のうち）`;
  // コマの中身も見る（理由は renderWrite と同じ）
  const sig = `${room.game}-${room.round}-${idx}-${shown}-${hidden}-${names}-${cur}-${JSON.stringify(story.slice(0, shown))}`;
  if (sig !== state.drawnShow) {
    const was = state.drawnShow.split('-');
    const fresh = was.slice(0, 3).join('-') === `${room.game}-${room.round}-${idx}`;
    state.drawnShow = sig;
    const box = $('sKomas');
    box.textContent = '';
    box.hidden = hidden;
    $('sHidden').hidden = !hidden;
    for (let k = 0; k < KOMA; k += 1) {
      const node = komaNode(k, story[k], k < shown ? '' : 'blank', names);
      if (k === shown - 1 && !names && (fresh || shown === 1)) node.classList.add('is-new');
      box.appendChild(node);
    }
    // つぎの4コマは、「○本目」と1コマ目が見える所まで。めくれたコマが画面の外に出たときも、見える所まで送る（見えていれば動かない）
    if (!fresh) { box.firstElementChild?.scrollIntoView({ block: 'nearest' }); $('sRound').scrollIntoView({ block: 'nearest' }); }
    else if (shown > Number(was[3])) box.querySelector('.is-new')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  // ぜんぶめくった4コマは、だれの画面からでも文をコピーできる（とばした4コマは出さない）
  copySrc.story = !hidden && shown >= KOMA && story.length === KOMA ? story : null;
  $('sCopyRow').hidden = !copySrc.story;
  $('sHost').hidden = !host;
  $('btnKoma').hidden = done;
  $('btnNextStory').hidden = !done || last;
  $('btnRound').hidden = !done || !last;
  // 「おしまい」はいつでも押せる（人数が多いとき、ぜんぶ読みきらなくても終われるように）
  $('btnNames').hidden = hidden || shown < KOMA || names;
  $('btnHide').disabled = hidden;
  $('sWait').hidden = host;
  $('sWait').textContent = !done ? 'ホストが1コマずつめくるよ' : (last ? 'ホストが次にすすめるのを待っているよ' : 'ホストがつぎの4コマを出すのを待っているよ');
}

function renderResult(room) {
  if (state.currentScreen !== 'result') showScreen('result');
  drawToy(false);
  const book = arr(room.book);
  const ol = $('endBook');
  ol.textContent = '';
  copySrc.book = book;
  $('endCopyRow').hidden = book.length === 0;
  book.forEach((story, i) => {
    const li = el('li', 'ym-book__item');
    const head = el('div', 'ym-book__head');
    const btn = el('button', 'btn btn-ghost ym-btn-sub');
    btn.type = 'button';
    btn.dataset.copy = String(i);
    btn.setAttribute('aria-label', `${i + 1}本目をコピー`);
    btn.append(icon('content_copy'), el('span', null, 'コピー'));
    head.append(el('p', 'ym-book__no', `${i + 1}本目`), btn);
    li.appendChild(head);
    arr(story).forEach((panel, k) => { if (k < KOMA) li.appendChild(komaNode(k, panel, '')); });
    ol.appendChild(li);
  });
  $('endNone').hidden = book.length > 0;
  $('btnAgain').hidden = state.role !== 'host';
  $('endWait').hidden = state.role === 'host';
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
// 二度押しの守り: 進めるボタン（data-step）は、前のクリックから間をおかずに同じ場所を押したら捨てる
// （2コマいっぺんにめくれないように。めくったコマは戻せない）。キーボードの操作は止めない
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 12;
let lastTap = null;
document.addEventListener('click', (event) => {
  if (event.detail === 0) return;
  const prev = lastTap;
  lastTap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
  if (!prev || !event.target.closest('[data-step]')) return;
  if (event.timeStamp - prev.at < DOUBLE_TAP_MS && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) <= DOUBLE_TAP_PX) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
$('btnAdvance').addEventListener('click', () => { if (state.room) advance(stepOf(state.room)); });
$('btnKoma').addEventListener('click', nextKoma);
$('btnNextStory').addEventListener('click', nextStory);
$('btnHide').addEventListener('click', hideStory);
$('btnNames').addEventListener('click', showNames);
$('btnCopyStory').addEventListener('click', (event) => {
  if (copySrc.story) copyOut(`${COPY_HEAD}\n${storyText(copySrc.story)}`, event.currentTarget, '4コマをコピーしました');
});
$('btnCopyAll').addEventListener('click', (event) => {
  if (copySrc.book.length) copyOut(bookText(copySrc.book), event.currentTarget, `4コマを${copySrc.book.length}本コピーしました`);
});
$('endBook').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-copy]');
  const story = btn && copySrc.book[Number(btn.dataset.copy)];
  if (story) copyOut(`${COPY_HEAD}\n${storyText(story)}`, btn, '4コマをコピーしました');
});
$('btnRound').addEventListener('click', nextRound);
$('btnEnd').addEventListener('click', endGame);
$('btnAgain').addEventListener('click', backToLobby);
$('toyNext').addEventListener('click', () => { state.toy.shown = Math.min(KOMA, state.toy.shown + 1); drawToy(true); });
$('toyNew').addEventListener('click', () => { newToy(); drawToy(true); });

// 日本語の変換中に Enter を押しても、変換の確定だけにする。変換していないときの Enter は「送る」
let composing = false;
document.addEventListener('compositionstart', () => { composing = true; });
document.addEventListener('compositionend', () => { setTimeout(() => { composing = false; }, 0); });
$('wText').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!composing && !e.isComposing) sendWrite();
  }
});
$('wText').addEventListener('input', () => { state.draft.text = $('wText').value.replace(/\n/g, ' '); drawPreview(); });
$('wSend').addEventListener('click', sendWrite);
$('wRedo').addEventListener('click', redoWrite);
$('wCandOpen').addEventListener('click', () => {
  state.draft.cands = state.draft.cands ? null : genCands(stepOf(state.room), 3);
  drawCands();
});
$('wMore').addEventListener('click', () => {
  state.draft.cands = genCands(stepOf(state.room), 3, (state.draft.cands || []).map((c) => c.t));
  drawCands();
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
