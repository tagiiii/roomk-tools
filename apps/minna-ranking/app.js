// みんなでランキング：お題とルーム進行
const TOPICS = [
  // たべもの
  { title: 'コンビニおにぎりの具', items: ['ツナマヨ', 'さけ', 'うめ', 'こんぶ', '明太子', 'たまご', 'おかか'] },
  { title: 'アイスのフレーバー', items: ['バニラ', 'チョコ', 'ストロベリー', '抹茶', 'クッキー&クリーム', 'ソーダ', 'キャラメル'] },
  { title: 'おでんの具', items: ['たまご', '大根', 'もち巾着', 'ちくわ', 'こんにゃく', 'はんぺん', '牛すじ'] },
  { title: '最強の朝ごはん', items: ['たまごかけごはん', 'トースト', 'パンケーキ', 'おにぎり', 'シリアル', 'フレンチトースト', 'ヨーグルト'] },
  { title: 'パン屋さんのパン', items: ['メロンパン', 'クリームパン', 'カレーパン', 'あんパン', 'チョココロネ', '焼きそばパン', 'クロワッサン'] },
  { title: 'ラーメンの味', items: ['しょうゆ', 'みそ', 'とんこつ', 'しお', '担々麺', '鶏白湯'] },
  { title: 'おすしのネタ', items: ['サーモン', 'まぐろ', 'えび', 'いくら', 'たまご', 'はまち', 'ツナマヨ軍艦'] },
  { title: 'からあげのおとも', items: ['レモン', 'マヨネーズ', 'そのままがいい', 'しお', 'タルタルソース', 'ケチャップ'] },
  { title: 'お鍋の種類', items: ['すき焼き', 'しゃぶしゃぶ', 'キムチ鍋', '水炊き', 'もつ鍋', 'カレー鍋', 'チーズ鍋'] },
  { title: 'ジュース・ドリンク', items: ['オレンジジュース', 'りんごジュース', 'メロンソーダ', 'コーラ', 'カルピス', 'レモネード', 'ぶどうジュース'] },
  { title: 'お祭りの屋台グルメ', items: ['たこ焼き', 'かき氷', 'りんごあめ', '焼きそば', 'チョコバナナ', 'わたあめ', 'フランクフルト'] },
  { title: 'ピザのトッピング', items: ['チーズもりもり', 'てりやきチキン', 'コーン', 'ソーセージ', 'パイナップル', 'ベーコン', 'フレッシュトマト'] },
  { title: 'カレーに入れたい具', items: ['じゃがいも', 'にんじん', '玉ねぎ', 'ビーフ', 'チキン', 'チーズ', 'ゆでたまご'] },
  { title: 'ファミレスでたのみたいメニュー', items: ['ハンバーグ', 'オムライス', 'パフェ', 'ドリア', 'スパゲッティ', 'フライドポテト', 'ピザ'] },
  { title: 'おやつの定番', items: ['ポテトチップス', 'チョコレート', 'グミ', 'クッキー', 'せんべい', 'プリン', 'ドーナツ'] },
  { title: '和スイーツ', items: ['みたらしだんご', 'いちご大福', 'どらやき', 'たいやき', 'わらびもち', 'カステラ'] },
  { title: 'フルーツ', items: ['いちご', 'もも', 'ぶどう', 'りんご', 'みかん', 'スイカ', 'バナナ', 'マンゴー'] },
  { title: 'コンビニスイーツ', items: ['シュークリーム', 'プリン', 'ロールケーキ', 'チーズケーキ', 'エクレア', 'フルーツサンド', '大福'] },
  { title: '回転寿司のサイドメニュー', items: ['ラーメン', 'フライドポテト', 'プリン', 'ケーキ', '茶わんむし', 'うどん', 'からあげ'] },
  { title: 'たき火で焼いたらおいしそうなもの', items: ['マシュマロ', 'さつまいも', 'ソーセージ', 'とうもろこし', 'おもち', 'チーズ'] },
  { title: '自動販売機で売ってたらうれしいもの', items: ['ラーメン', 'ソフトクリーム', 'たこ焼き', 'ピザ', 'からあげ', 'ホットケーキ', 'おでん'] },
  { title: 'トーストにのせたいもの', items: ['バター', 'チーズ', 'はちみつ', 'ジャム', 'あんこ', 'ピザ風', 'チョコクリーム'] },

  // もしも・空想
  { title: 'ひみつ道具ほしい順', items: ['どこでもドア', 'タケコプター', 'タイムマシン', 'ほんやくコンニャク', 'スモールライト', 'もしもボックス', 'グルメテーブルかけ'] },
  { title: 'もしもの能力ほしい順', items: ['空を飛べる', 'とうめいになれる', '動物と話せる', '時間を止められる', '瞬間移動できる', '怪力になれる', '水中で息ができる'] },
  { title: 'ロボットにやってほしいこと', items: ['そうじ', '料理', '荷物もち', 'マッサージ', 'ゲームの対戦相手', 'おしゃべり相手', 'ペットの散歩'] },
  { title: '無人島に持っていくなら', items: ['ナイフ', 'ライター', 'なべ', 'つりざお', 'テント', '毛布', 'まんが全巻', 'ソーラー充電器'] },
  { title: 'タイムマシンで見に行きたい時代', items: ['恐竜時代', '原始時代', '江戸時代', '100年後の未来', '1000年後の未来', '恐竜がうまれる前の海'] },
  { title: 'じゃんけんに追加したら強そうな手', items: ['マグマ', '水', '竜巻', 'ロボット', 'ブラックホール', '忍者'] },
  { title: '飼ってみたい空想の生き物', items: ['ドラゴン', 'ユニコーン', 'フェニックス', 'ペガサス', 'マーメイド', '小さい妖精'] },
  { title: 'ポケットに入ってたらうれしいもの', items: ['あたりくじ', 'ラムネ', '四つ葉のクローバー', 'きれいな石', 'ひみつのメモ', '小さいぬいぐるみ'] },

  // ばしょ・のりもの
  { title: '行ってみたい場所', items: ['宇宙', '深海', '南極', 'ジャングル', '雲の上', '恐竜のいた島', '無人島'] },
  { title: '住んでみたい家', items: ['ツリーハウス', 'お城', '地下基地', '船の家', '山小屋', 'タワーの最上階', '洞窟ハウス'] },
  { title: '行ってみたい世界の場所', items: ['サバンナ', 'ピラミッド', 'さばくのオアシス', 'オーロラの北極圏', 'アマゾン', 'サンゴ礁の海', 'サンタクロースの村'] },
  { title: 'のってみたい乗り物', items: ['気球', '潜水艦', '寝台列車', 'ヘリコプター', '豪華客船', '犬ぞり', 'ロケット'] },
  { title: '遊園地のアトラクション', items: ['ジェットコースター', '観覧車', 'メリーゴーラウンド', 'コーヒーカップ', 'ゴーカート', '巨大迷路', '急流すべり'] },

  // いきもの
  { title: 'ペットにしてみたい生き物', items: ['柴犬', 'ねこ', 'ハムスター', 'インコ', 'カメ', 'ウーパールーパー', 'ハリネズミ', 'カピバラ'] },
  { title: '動物園の人気者（どうぶつ）', items: ['パンダ', 'ライオン', 'ゾウ', 'キリン', 'ペンギン', 'コアラ', 'レッサーパンダ'] },
  { title: '水族館の生き物', items: ['イルカ', 'ペンギン', 'ラッコ', 'クラゲ', 'チンアナゴ', 'ジンベエザメ', 'カワウソ'] },
  { title: '恐竜', items: ['ティラノサウルス', 'トリケラトプス', 'ブラキオサウルス', 'プテラノドン', 'ステゴサウルス', 'モササウルス'] },
  { title: 'もふもふしたい動物', items: ['アルパカ', '子犬', '長毛ねこ', 'うさぎ', 'ハムスター', 'レッサーパンダ'] },

  // きせつ・くらし
  { title: '冬のたのしみ', items: ['こたつ', '雪あそび', 'あったかい鍋', 'イルミネーション', '温泉', 'ホットココア', 'そり・スキー'] },
  { title: '夏のたのしみ', items: ['プール', 'かき氷', '花火', 'スイカ', '虫とり', '海', 'アイス食べ放題'] },
  { title: '雨の日のすごし方', items: ['ゲーム', '映画・アニメ', 'お菓子づくり', 'ごろごろ昼寝', 'まんが', '工作', '音楽'] },
  { title: 'ねむりの最強アイテム', items: ['ふかふかの枕', 'ぬいぐるみ', 'もふもふ毛布', '抱き枕', 'ハンモック', 'こたつ'] },
  { title: '雲の形で見つけたらうれしいもの', items: ['ドラゴン', 'ソフトクリーム', 'ねこ', 'ハート', 'くじら', '恐竜'] },
];

const { authReady, db } = RoomkRTDB.initFirebase(firebase);
const DB_PREFIX = 'minnaranking_rooms';
const SESSION_KEY = 'minnaranking_session';
const DRAFT_KEY = 'minnaranking_draft';
// ルームコードの形（共通の generateRoomCode と同じ文字。参加用のリンクの検査に使う）
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const ORPHAN_TTL_MS = 2 * 60 * 1000;
const PRESENCE_RETRY_MS = 3000; // 在室の直しをくり返すときの間
const GUIDE_MS = 3 * 60 * 1000;
const MAX_GUESTS = 4;
const STATUS = {
  WAITING: 'waiting',
  RANKING: 'ranking',
  GUESS: 'guess',
  REVEAL: 'reveal',
  DONE: 'done',
};
const state = {
  role: null,
  nickname: null,
  roomCode: null,
  roomRef: null,
  room: null,
  currentScreen: null,
  timerInterval: null,
  orphanTimer: null,
  connectedRef: null,
  connectedCallback: null,
  roomCallback: null,
  leaving: false,
  isConnected: false,
  presenceAt: 0,
  presenceTimer: null,
  selectedTopic: TOPICS[0],
  lastTopicIndex: -1,
  draftRound: null,
  items: [],
  out: [],
  busy: false,
};
const $ = (id) => document.getElementById(id);
// 公開直後に古い index.html（キャッシュ）と新しい app.js が組み合わさっても動くよう、
// ホストの参加の画面部品がないときは従来どおり（ホストは進行だけ）として扱う
const HOST_PLAYS_UI = !!$('hostRankSecret');

function closeHostSecret() {
  if (HOST_PLAYS_UI) $('hostRankSecret').open = false;
}

function showScreen(id) {
  if (state.currentScreen !== id) window.scrollTo(0, 0); // 前の画面で下まで送っていても、新しい画面は先頭から見せる
  document.querySelectorAll('.mr-screen').forEach((node) => node.classList.remove('active'));
  $('screen-' + id).classList.add('active');
  state.currentScreen = id;
  $('roomBar').hidden = !state.roomRef;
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

function guestNames(room) {
  return Object.entries(room.players || {})
    .filter(([, player]) => !player.isHost)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0], 'ja'))
    .map(([name]) => name);
}

// ホストもランキングと予想に参加するか。初期値は進行だけ（キーがない旧ルームも進行だけ）
function hostPlaysOf(room) {
  return room?.settings?.hostPlays === true;
}

// 遊ぶ人（ランキングを作り、予想する人）。進行だけのホストは含めない
function playerNames(room) {
  const playsHost = hostPlaysOf(room);
  return Object.entries(room.players || {})
    .filter(([, player]) => !player.isHost || playsHost)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0], 'ja'))
    .map(([name]) => name);
}

// このお題の遊ぶ人（ホストの提出状況・予想状況に出す順）。始めたときの順（roundOrder）に、
// いま在室の遊ぶ人を足す。通信が切れて在室が消えた子も、黙って消さずに出す（「退出する」で抜けた子は roundOrder から外れる）
function roundNames(room) {
  const order = Array.isArray(room.roundOrder) ? room.roundOrder : [];
  return order.concat(playerNames(room).filter((name) => !order.includes(name)));
}

// 始めたときに控えた、このお題のゲストの名前と匿名ID（途中でタブを閉じた子の入りなおしに使う）
function roundMembersOf(room) {
  return Object.fromEntries(playerNames(room)
    .filter((name) => !room.players[name].isHost)
    .map((name) => [name, { uid: room.players[name].uid, joinedAt: room.players[name].joinedAt || 0 }]));
}

// 自分がこのルームで遊ぶ人か（ゲストは常に、ホストは参加を選んだときだけ）
function iPlay(room) {
  if (state.role === 'guest') return true;
  return state.role === 'host' && HOST_PLAYS_UI && hostPlaysOf(room);
}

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
    console.warn('[minna-ranking] expired room cleanup failed', error);
  }
}

// transaction の最初の計算が空のキャッシュで走らないよう、先に値を購読しておく。
// 購読している間は、transaction の中の null は「ルームがない」（閉じられた）を表す
function warmRoomCache(ref) {
  return new Promise((resolve, reject) => {
    const callback = (snap) => {
      resolve({ snap, release: () => ref.off('value', callback) });
    };
    ref.on('value', callback, reject);
  });
}

// 送信したあとに通信が切れると、transaction は Error('disconnect') で中止される（サーバーに届いたかは分からない）。
// ルームの作成と参加は、少しだけやり直す。update は、前の送信が届いていたら成功として扱うように書く
// （届いていたのに失敗として戻ると、切断時の予約がないルーム・在室が残る）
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

// 認証を待つ（ここだけを狭く囲む。transaction まで囲むと、送信が届いたか分からない失敗を認証の失敗と取り違える）。
// authReady は一度失敗すると失敗のまま変わらないので、もう一度押してもらう案内はせず、読み直してもらう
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
    role: state.role,
    nickname: state.nickname,
    roomCode: state.roomCode,
    uid: firebase.auth().currentUser?.uid,
  }));
}

function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); }
  catch { return null; }
}

function saveDraft() {
  if (!state.role || !state.roomCode || state.draftRound == null) return;
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
    roomCode: state.roomCode,
    round: state.draftRound,
    items: state.items,
    out: state.out,
  }));
}

function initDraft(room) {
  if (state.draftRound === room.round) return;
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY)); } catch { /* new draft */ }
  const base = Array.isArray(room.topic?.items) ? room.topic.items : [];
  const isValid = saved && saved.roomCode === state.roomCode && saved.round === room.round
    && Array.isArray(saved.items) && Array.isArray(saved.out)
    && saved.items.concat(saved.out).length === base.length
    && new Set(saved.items.map((item) => item.text).concat(saved.out)).size === base.length
    && saved.items.every((item) => base.includes(item.text))
    && saved.out.every((text) => base.includes(text));
  state.items = isValid ? saved.items.map((item) => ({ text: item.text, tied: !!item.tied })) : base.map((text) => ({ text, tied: false }));
  state.out = isValid ? saved.out.slice() : [];
  state.draftRound = room.round;
  saveDraft();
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
  state.role = null;
  state.nickname = null;
  state.roomCode = null;
  state.roomRef = null;
  state.room = null;
  state.draftRound = null;
  state.items = [];
  state.out = [];
  state.connectedRef = null;
  state.connectedCallback = null;
  state.roomCallback = null;
  state.presenceTimer = null;
  state.isConnected = false;
  state.presenceAt = 0;
  state.leaving = false;
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(DRAFT_KEY);
  $('hostOffOverlay').hidden = true;
  $('roomBar').hidden = true;
  closeHostSecret();
}

function connectToRoom(role, nickname, code, ref) {
  // 前のつなぎの購読が残っていたら外す（同じ画面で購読が二重にならないように）
  clearInterval(state.timerInterval);
  state.timerInterval = null;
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
  //（再読み込みで古いコードの参加画面に戻らず、保存した記録から同じルームへ戻れるように）
  if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);

  state.roomCallback = (snap) => {
    // 外したあとに遅れて届いた値・前のルームの値では、画面を動かさない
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
  state.timerInterval = setInterval(updateGuideTime, 1000);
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
      await ref.onDisconnect().update({
        hostConnected: false,
        hostDisconnectedAt: firebase.database.ServerValue.TIMESTAMP,
      });
      await transactRetry(ref, (room) => {
        if (!room || room.hostUid !== firebase.auth().currentUser?.uid) return;
        return { ...room, hostConnected: true, hostDisconnectedAt: null };
      });
    } else {
      const playerRef = ref.child('players/' + nickname);
      await playerRef.onDisconnect().remove();
      if (state.roomRef !== ref || state.leaving) return;
      await transactRetry(ref, (room) => {
        if (!room || isExpired(room)) return;
        const current = room.players?.[nickname];
        const uid = firebase.auth().currentUser?.uid;
        if (current && current.uid !== uid) return;
        if (current) return;
        // お題の途中なら、始めたときの参加順を保つ
        const member = room.roundMembers?.[nickname];
        const joinedAt = member?.uid === uid && member.joinedAt ? member.joinedAt : RoomkRTDB.now();
        const next = {
          ...room,
          players: { ...(room.players || {}), [nickname]: { isHost: false, uid, joinedAt } },
        };
        // 始める瞬間に通信が切れていた子は roundOrder に入っていない。戻ると提出も予想もできるので、このお題の遊ぶ人に足す
        // （足さないと、公開・予想の一覧・結果から抜け落ちる）
        const order = Array.isArray(room.roundOrder) ? room.roundOrder : [];
        if (room.status !== STATUS.WAITING && room.status !== STATUS.DONE && !order.includes(nickname)) {
          next.roundOrder = order.concat(nickname);
          next.roundMembers = { ...(room.roundMembers || {}), [nickname]: { uid, joinedAt } };
        }
        return next;
      });
    }
  } catch (error) {
    console.warn('[minna-ranking] presence recovery failed', error);
    if (notify && state.roomRef === ref) toast('再接続に失敗しました。ページを読み直してね');
  }
}

function handleRoom(room) {
  if (state.role === 'guest' && room.hostConnected === false) {
    $('hostOffOverlay').hidden = false;
    // 切れたままのあいだに切れた時刻だけが新しくなったら（ホストの通信が短く揺れたとき）、期限のタイマーを仕掛けなおす。
    // 古い時刻のまま動くと「まだ期限前」で消せず、待つ画面のまま残る（2026-11-13）
    if (state.orphanTimer && state.orphanAt !== RoomkRTDB.getHostDisconnectedAt(room)) { clearTimeout(state.orphanTimer); state.orphanTimer = null; }
    if (!state.orphanTimer) {
      state.orphanAt = RoomkRTDB.getHostDisconnectedAt(room);
      const at = RoomkRTDB.getHostDisconnectedAt(room);
      const delay = at == null ? ORPHAN_TTL_MS : Math.max(0, at + ORPHAN_TTL_MS - RoomkRTDB.now());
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
  // ホスト自身のランキングの折りたたみは、ランキングを作る段階を出たら閉じ直す（画面共有対策）
  if (room.status !== STATUS.RANKING) closeHostSecret();
  switch (room.status) {
    case STATUS.WAITING: renderWaiting(room); break;
    case STATUS.RANKING: renderRanking(room); break;
    case STATUS.GUESS: renderGuess(room); break;
    case STATUS.REVEAL: renderReveal(room); break;
    case STATUS.DONE: renderDone(room); break;
    default: showScreen('waiting');
  }
}

async function createRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('hostName').value.trim();
  const error = validNickname(nickname);
  if (error) { setError('createError', error); return; }
  setError('createError', '');
  // 認証待ちの間の二度押しでルームが2つできないよう、待つ前にロックする（作り終わるまで外さない）
  state.busy = true;
  $('btnCreateRoom').disabled = true;
  try {
    if (!await waitAuth()) return;
    const uid = firebase.auth().currentUser.uid;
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
          round: 0,
          settings: { hostPlays: false },
          players: {
            [nickname]: { isHost: true, uid, joinedAt },
          },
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
    console.warn('[minna-ranking] create failed', error);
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
  if (error) { setError('joinError', error); return; }
  const imeError = roomCodeImeError(code);
  if (imeError) {
    setError('joinError', imeError);
    return;
  }
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    setError('joinError', 'ルームコードは6文字で入れてね');
    return;
  }
  setError('joinError', '');
  // 認証待ちの間の二度押しで参加が2回走らないよう、待つ前にロックする（参加し終わるまで外さない）
  state.busy = true;
  $('btnJoinRoom').disabled = true;
  let release = null;
  try {
    if (!await waitAuth()) return;
    const ref = db.ref(DB_PREFIX + '/' + code);
    // 読み取った時点の値を transaction の代わりの値に使わない（やり直しの間にホストがルームを閉じたとき、
    // 古い値で閉じたルームを作り直してしまう）。参加が終わるまで購読して、手元の値を最新に保つ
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
    const joinedAt = RoomkRTDB.now();
    let reason = '';
    const result = await transactRetry(ref, (current) => {
      reason = '';
      if (!current) { reason = '見つからない'; return; }
      if (isExpired(current)) { reason = '終了'; return; }
      // 自分の在室がもう入っている（前の送信が届いていた・タブが落ちた直後に入りなおした）ときは、そのまま参加とする。
      // 届いたあとにお題が始まっていても入れるよう、始まっているかより先に確かめる
      const own = current.players?.[nickname];
      if (own && !own.isHost && own.uid === uid) return current;
      // お題の途中でタブを閉じた子（在室は消えている）: 始めたときに控えた名前と匿名IDが同じなら、同じお題に入りなおす。
      // 新しい名前・ほかの端末の途中参加は今までどおり受けない
      const member = current.roundMembers?.[nickname];
      if (!own && current.status !== STATUS.WAITING && member?.uid === uid) {
        return {
          ...current,
          players: {
            ...(current.players || {}),
            [nickname]: { isHost: false, uid, joinedAt: member.joinedAt || joinedAt },
          },
        };
      }
      if (current.status !== STATUS.WAITING) { reason = '開始済み'; return; }
      if (own) { reason = '名前'; return; }
      if (guestNames(current).length >= MAX_GUESTS) { reason = '満員'; return; }
      return {
        ...current,
        players: {
          ...(current.players || {}),
          [nickname]: { isHost: false, uid, joinedAt },
        },
      };
    });
    if (!result.committed) {
      const messages = {
        '見つからない': 'ルームが見つからないよ。コードを確かめてね',
        '終了': 'このルームは終わったみたい',
        '開始済み': '今は参加できないよ。次のお題まで待ってね',
        '名前': 'その名前は使われているよ。少し変えてみてね',
        '満員': 'このルームはいっぱいだよ',
      };
      setError('joinError', messages[reason] || '参加できませんでした。もう一度ためしてね');
      return;
    }
    connectToRoom('guest', nickname, code, ref);
  } catch (error) {
    console.warn('[minna-ranking] join failed', error);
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
    if (isExpired(room)) {
      await removeExpired(ref, room);
      return false;
    }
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
    console.warn('[minna-ranking] reconnect failed', error);
    return false;
  }
}

function removeGuest(room, nickname) {
  const next = { ...room, players: { ...(room.players || {}) } };
  delete next.players[nickname];
  next.submissions = { ...(room.submissions || {}) };
  delete next.submissions[nickname];
  next.guesses = { ...(room.guesses || {}) };
  Object.keys(next.guesses).forEach((target) => {
    if (target === nickname) {
      delete next.guesses[target];
    } else {
      next.guesses[target] = { ...next.guesses[target] };
      delete next.guesses[target][nickname];
    }
  });
  next.scores = { ...(room.scores || {}) };
  delete next.scores[nickname];
  // 「退出する」で抜けた子は、このお題の遊ぶ人から外す（公開の「パス」・結果の「0ポイント」に並べない。途中の入りなおしもしない）
  if (Array.isArray(room.roundOrder)) next.roundOrder = room.roundOrder.filter((name) => name !== nickname);
  if (room.roundMembers) {
    next.roundMembers = { ...room.roundMembers };
    delete next.roundMembers[nickname];
  }
  if (Array.isArray(room.targets)) {
    next.targets = room.targets.filter((name) => name !== nickname);
    const oldIndex = Number(room.targetIndex) || 0;
    const removedIndex = room.targets.indexOf(nickname);
    next.targetIndex = removedIndex >= 0 && removedIndex < oldIndex ? oldIndex - 1 : oldIndex;
    if (removedIndex === oldIndex && (room.status === STATUS.GUESS || room.status === STATUS.REVEAL)) {
      next.status = next.targets.length > next.targetIndex ? STATUS.GUESS : STATUS.DONE;
    }
  }
  return next;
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
      await ref.transaction((room) => room ? removeGuest(room, nickname) : undefined);
    }
  } catch (error) {
    console.warn('[minna-ranking] leave failed', error);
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

function circledNum(n) {
  if (n >= 1 && n <= 20) return String.fromCharCode(0x2460 + n - 1);
  if (n <= 35) return String.fromCharCode(0x3251 + n - 21);
  if (n <= 50) return String.fromCharCode(0x32b1 + n - 36);
  return String(n);
}

function makeElement(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = String(value);
  return node;
}

function renderNames(listId, names, labelFor) {
  const list = $(listId);
  list.replaceChildren();
  names.forEach((name) => {
    const row = makeElement('li', 'mr-people__item');
    row.append(makeElement('span', '', name), makeElement('span', 'mr-people__status', labelFor(name)));
    list.append(row);
  });
}

function selectTopic(topic) {
  state.selectedTopic = { title: topic.title, items: topic.items.slice() };
  $('selectedTopic').textContent = topic.title;
  $('selectedItems').textContent = topic.items.join('、');
  $('topicListPanel').hidden = true;
  $('customTopicPanel').hidden = true;
}

function renderTopicList() {
  const list = $('topicList');
  list.replaceChildren();
  TOPICS.forEach((topic, index) => {
    const button = makeElement('button', 'mr-topic');
    button.type = 'button';
    button.setAttribute('aria-label', String(index + 1) + '番のお題: ' + topic.title);
    button.append(
      makeElement('span', 'mr-topic__num', circledNum(index + 1)),
      makeElement('span', 'mr-topic__text', topic.title),
    );
    button.addEventListener('click', () => {
      state.lastTopicIndex = index;
      selectTopic(topic);
    });
    list.append(button);
  });
}

function renderCustomInputs() {
  const box = $('createItems');
  box.replaceChildren();
  for (let i = 0; i < 8; i++) {
    const input = makeElement('input', 'mr-form__input mr-form__input--item');
    input.type = 'text';
    input.maxLength = 15;
    input.placeholder = 'アイテム' + (i + 1);
    box.append(input);
  }
}

function useCustomTopic() {
  const title = $('createTopic').value.trim();
  const items = [...document.querySelectorAll('.mr-form__input--item')]
    .map((node) => node.value.trim()).filter(Boolean);
  if (!title || title.length > 30) { toast('お題を30文字以内で入れてね'); return; }
  if (items.length < 2 || items.length > 8) { toast('アイテムを2〜8個入れてね'); return; }
  if (items.some((item) => item.length > 15) || new Set(items).size !== items.length) {
    toast('アイテムは15文字以内で、違うものを入れてね');
    return;
  }
  selectTopic({ title, items });
}

function renderWaiting(room) {
  showScreen('waiting');
  const host = state.role === 'host';
  $('hostTopicTools').hidden = !host;
  $('waitingLead').textContent = host
    ? 'お題を選んで、参加者がそろったら始めてね。'
    : 'ホストがお題を選んでいます。始まるまで待ってね。';
  const playsHost = hostPlaysOf(room);
  const hostName = room.host && room.players?.[room.host] ? [room.host] : [];
  renderNames('waitingPlayers', hostName.concat(guestNames(room)),
    (name) => name === room.host ? (playsHost ? 'ホスト・参加中' : '進行役') : '参加中');
  if (HOST_PLAYS_UI) $('hostPlaysField').hidden = !host;
  if (host) {
    if (HOST_PLAYS_UI) $('set-host-plays').checked = playsHost;
    if (!state.selectedTopic) selectTopic(TOPICS[0]);
    $('selectedTopic').textContent = state.selectedTopic.title;
    $('selectedItems').textContent = state.selectedTopic.items.join('、');
    // 最少人数は遊ぶ人だけで数える（予想は自分以外の1位なので、遊ぶ人が2人いれば成り立つ）
    const count = playerNames(room).length;
    const need = Math.max(0, 2 - count);
    $('btnStartRound').disabled = need > 0;
    if (HOST_PLAYS_UI) $('startNote').textContent = need > 0
      ? 'あと' + need + '人で始められます。' + (playsHost ? '（自分を入れて2人から）' : '（ホストのほかに2人から）')
      : '遊ぶ人は' + count + '人。ランキングを始められます。';
  }
}

async function onHostPlaysChange(checked) {
  if (state.role !== 'host' || !state.roomRef) return;
  const input = $('set-host-plays');
  input.disabled = true;
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.WAITING || room.hostUid !== firebase.auth().currentUser?.uid) return;
      return { ...room, settings: { ...(room.settings || {}), hostPlays: !!checked } };
    });
    if (!result.committed) toast('今は変えられないよ');
  } catch (error) {
    console.warn('[minna-ranking] host plays setting failed', error);
    toast('設定を変えられませんでした。もう一度ためしてね');
  } finally {
    input.disabled = false;
    if (state.room) input.checked = hostPlaysOf(state.room);
  }
}

async function startRound() {
  if (state.role !== 'host' || state.busy || !state.roomRef) return;
  const topic = state.selectedTopic;
  if (!topic || !topic.title || topic.items.length < 2) return;
  state.busy = true;
  let playerCount = 0;
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.WAITING || room.hostUid !== firebase.auth().currentUser?.uid) return;
      if (playerNames(room).length < 2) return;
      playerCount = playerNames(room).length;
      return {
        ...room,
        status: STATUS.RANKING,
        round: (Number(room.round) || 0) + 1,
        roundOrder: playerNames(room),
        roundMembers: roundMembersOf(room),
        topic: { title: topic.title, items: topic.items.slice() },
        phaseStartedAt: firebase.database.ServerValue.TIMESTAMP,
        submissions: null,
        targets: null,
        targetIndex: 0,
        revealed: null,
        guesses: null,
        scores: null,
      };
    });
    if (result.committed) {
      // 利用回数（回数だけ。stats.js）: 1つのお題の始まりと、そのときの遊ぶ人の人数
      window.RoomkStats?.count('start');
      window.RoomkStats?.count('players-' + playerCount);
    }
    if (!result.committed) toast('始められませんでした。参加者を確かめてね');
  } catch (error) {
    console.warn('[minna-ranking] start failed', error);
    toast('始められませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

function updateGuideTime() {
  if (state.currentScreen !== 'ranking' || !state.room) return;
  const started = Number(state.room.phaseStartedAt);
  if (!Number.isFinite(started)) return;
  const left = GUIDE_MS - Math.max(0, RoomkRTDB.now() - started);
  $('rankTime').textContent = left > 0
    ? '目安まで ' + Math.ceil(left / 60_000) + '分'
    : '目安の3分を過ぎました。ホストが好きなときに進められます。';
}

function computeRanks(items) {
  const ranks = [];
  items.forEach((item, index) => {
    ranks.push(index > 0 && item.tied ? ranks[index - 1] : index + 1);
  });
  return ranks;
}

// カードを1枚抜く。tied は「すぐ上のカードと同じ順位」の印なので、タイの組の先頭を抜いたら、次のカードを新しい先頭にする
// （印を残すと、組とは関係のない、その上のカードとタイになる）
function takeItem(index) {
  const [item] = state.items.splice(index, 1);
  if (!item.tied && state.items[index]?.tied) state.items[index].tied = false;
  return item;
}

function moveItem(from, to) {
  if (to < 0 || to >= state.items.length || from === to) return;
  const step = to < from ? -1 : 1;
  const item = takeItem(from);
  item.tied = false;
  // タイの組の間には入れず、動かす向きに組ごととびこす（間に入れると、下のカードが動かしたカードとのタイに変わる）
  while (state.items[to]?.tied) to += step;
  state.items.splice(to, 0, item);
  saveDraft();
  renderRankEditor();
}

function rankAction(action, index) {
  if (action === 'up' || action === 'down') {
    moveItem(index, index + (action === 'up' ? -1 : 1));
  } else if (action === 'tie' && index > 0) {
    state.items[index].tied = !state.items[index].tied;
    saveDraft();
    renderRankEditor();
  } else if (action === 'out' && state.items.length > 1) {
    const item = takeItem(index);
    state.out.push(item.text);
    saveDraft();
    renderRankEditor();
  }
}

function rankButton(label, action, index, disabled, className) {
  const button = makeElement('button', className, label);
  button.type = 'button';
  button.disabled = !!disabled;
  button.setAttribute('aria-label', state.items[index].text + 'を' + label);
  button.addEventListener('click', () => rankAction(action, index));
  return button;
}

function renderRankEditor() {
  if (state.items.length && state.items[0].tied) state.items[0].tied = false;
  const ranks = computeRanks(state.items);
  const list = $('rankList');
  list.replaceChildren();
  state.items.forEach((item, index) => {
    const row = makeElement('li', 'mr-item' + (item.tied ? ' mr-item--tied' : ''));
    row.draggable = true;
    row.append(
      makeElement('span', 'mr-item__rank', ranks[index] + '位'),
      makeElement('span', 'mr-item__text', item.text),
    );
    const controls = makeElement('span', 'mr-item__ctrl');
    controls.append(
      rankButton('上へ', 'up', index, index === 0, 'mr-item__move'),
      rankButton('下へ', 'down', index, index === state.items.length - 1, 'mr-item__move'),
      rankButton(item.tied ? 'タイをやめる' : '上とタイ', 'tie', index, index === 0, 'mr-item__mini'),
      rankButton('ランク外へ', 'out', index, state.items.length === 1, 'mr-item__mini'),
    );
    row.append(controls);
    row.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('text/plain', String(index));
      event.dataTransfer.effectAllowed = 'move';
      row.classList.add('mr-item--dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('mr-item--dragging'));
    row.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      row.classList.add('mr-item--over');
    });
    row.addEventListener('dragleave', () => row.classList.remove('mr-item--over'));
    row.addEventListener('drop', (event) => {
      event.preventDefault();
      const from = Number(event.dataTransfer.getData('text/plain'));
      if (Number.isInteger(from)) moveItem(from, index);
    });
    list.append(row);
  });
  const outList = $('outList');
  outList.replaceChildren();
  state.out.forEach((text, index) => {
    const row = makeElement('li', 'mr-out__item');
    row.append(makeElement('span', 'mr-out__text', text));
    const button = makeElement('button', 'mr-item__mini', '戻す');
    button.type = 'button';
    button.setAttribute('aria-label', text + 'をランキングに戻す');
    button.addEventListener('click', () => {
      state.items.push({ text: state.out.splice(index, 1)[0], tied: false });
      saveDraft();
      renderRankEditor();
    });
    row.append(button);
    outList.append(row);
  });
  $('outEmpty').hidden = state.out.length > 0;
}

function renderRanking(room) {
  showScreen('ranking');
  $('rankTopic').textContent = room.topic?.title || '';
  updateGuideTime();
  const host = state.role === 'host';
  const plays = iPlay(room);
  const submitted = !!room.submissions?.[state.nickname];
  if (HOST_PLAYS_UI) {
    // 遊ぶホストの並べ替えは折りたたみの中に置く（ホストの画面は共有されることが多いため）
    placeRankEditor(host && plays);
    $('hostRankSecret').hidden = !(host && plays);
    $('hostRankSecretLabel').textContent = submitted
      ? '自分のランキング（提出しました）'
      : '自分のランキング（タップで開いて並べる）';
    $('rankSubmittedText').textContent = host
      ? '提出しました。みんなが作り終えたら予想へ進めてね。'
      : '提出しました。ほかの人が作り終えるまで待ってね。';
  }
  $('hostRankTools').hidden = !host;
  $('guestRankEditor').hidden = !plays || submitted;
  $('guestRankSubmitted').hidden = !plays || !submitted;
  if (host) {
    renderNames('rankProgress', roundNames(room), (name) => {
      const done = !!room.submissions?.[name];
      if (!room.players?.[name]) return done ? '提出済み・通信が切れています' : '通信が切れています';
      return done ? '提出済み' : '作成中';
    });
    $('btnGoGuess').textContent = Object.keys(room.submissions || {}).length
      ? '提出済みの人で予想へ進む'
      : 'このお題をスキップ';
  }
  if (plays && !submitted) {
    initDraft(room);
    renderRankEditor();
  }
}

// 並べ替え欄の置き場所: 遊ぶホストは折りたたみの中、ゲストは画面にそのまま
function placeRankEditor(inSecret) {
  const target = inSecret ? $('hostRankSecretBody') : $('rankEditorHome');
  const editor = $('guestRankEditor');
  if (editor.parentElement === target) return;
  target.append(editor, $('guestRankSubmitted'));
}

function isValidSubmission(room, items, out) {
  const base = room.topic?.items || [];
  return Array.isArray(items) && Array.isArray(out) && items.length >= 1
    && items.concat(out).length === base.length
    && new Set(items.map((item) => item.text).concat(out)).size === base.length
    && items.every((item) => base.includes(item.text) && typeof item.tied === 'boolean')
    && out.every((text) => base.includes(text));
}

async function submitRank() {
  if (!state.room || !iPlay(state.room) || state.busy || !state.roomRef) return;
  const asHost = state.role === 'host';
  const round = state.room?.round;
  const items = state.items.map((item) => ({ text: item.text, tied: !!item.tied }));
  const out = state.out.slice();
  state.busy = true;
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.RANKING || room.round !== round) return;
      if (asHost && !hostPlaysOf(room)) return;
      if (!room.players?.[state.nickname] || room.submissions?.[state.nickname]) return;
      if (!isValidSubmission(room, items, out)) return;
      return {
        ...room,
        submissions: {
          ...(room.submissions || {}),
          [state.nickname]: { items, out },
        },
      };
    });
    if (!result.committed) toast('提出できませんでした。画面を確かめてね');
    else if (asHost) closeHostSecret();
  } catch (error) {
    console.warn('[minna-ranking] submission failed', error);
    toast('提出できませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

async function goGuess() {
  if (state.role !== 'host' || state.busy || !state.roomRef) return;
  state.busy = true;
  try {
    await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.RANKING || room.hostUid !== firebase.auth().currentUser?.uid) return;
      const order = room.roundOrder || playerNames(room);
      const targets = order.filter((name) => room.submissions?.[name]);
      return {
        ...room,
        targets,
        targetIndex: 0,
        scores: Object.fromEntries(order.map((name) => [name, 0])),
        status: targets.length ? STATUS.GUESS : STATUS.DONE,
        phaseStartedAt: firebase.database.ServerValue.TIMESTAMP,
      };
    });
  } catch (error) {
    console.warn('[minna-ranking] advance failed', error);
    toast('進めませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

function currentTarget(room) {
  return room.targets?.[Number(room.targetIndex) || 0] || null;
}

function renderGuess(room) {
  showScreen('guess');
  const target = currentTarget(room);
  $('guessTopic').textContent = 'お題：' + (room.topic?.title || '');
  $('guessLead').textContent = target
    ? target + 'さんの1位はどれだと思う？'
    : 'ホストが進めるのを待ってね。';
  const host = state.role === 'host';
  const plays = iPlay(room);
  const isTarget = state.nickname === target;
  const guessed = room.guesses?.[target]?.[state.nickname];
  $('hostGuessTools').hidden = !host;
  $('guestGuessTools').hidden = !plays || isTarget || !!guessed || !target;
  $('guestGuessWait').hidden = !plays || (!isTarget && !guessed);
  if (plays) {
    $('guestGuessWait').textContent = isTarget
      ? (host ? 'みんながあなたの1位を予想しています。そろったら結果を公開してね。' : 'みんながあなたの1位を予想しています。公開まで待ってね。')
      : (host ? '予想を出しました。そろったら結果を公開してね。' : '予想を出しました。結果の公開を待ってね。');
    if (!isTarget && !guessed && target) {
      const list = $('guessChoices');
      list.replaceChildren();
      (room.topic?.items || []).forEach((item, index) => {
        const button = makeElement('button', 'mr-choice');
        button.type = 'button';
        button.setAttribute('aria-label', String(index + 1) + '番: ' + item);
        button.append(makeElement('span', 'mr-choice__num', circledNum(index + 1)), makeElement('span', 'mr-choice__text', item));
        button.addEventListener('click', () => submitGuess(target, item));
        list.append(button);
      });
      $('guessNote').textContent = '予想は1つ選べるよ。';
    }
  }
  if (host) {
    renderNames('guessProgress', roundNames(room).filter((name) => name !== target), (name) => {
      const done = !!room.guesses?.[target]?.[name];
      if (!room.players?.[name]) return done ? '予想済み・通信が切れています' : '通信が切れています';
      return done ? '予想済み' : '予想中';
    });
  }
}

async function submitGuess(target, item) {
  if (!state.room || !iPlay(state.room) || state.busy || !state.roomRef) return;
  const asHost = state.role === 'host';
  state.busy = true;
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.GUESS || currentTarget(room) !== target) return;
      if (asHost && !hostPlaysOf(room)) return;
      if (!room.players?.[state.nickname] || state.nickname === target) return;
      if (!room.topic?.items?.includes(item) || room.guesses?.[target]?.[state.nickname]) return;
      return {
        ...room,
        guesses: {
          ...(room.guesses || {}),
          [target]: {
            ...(room.guesses?.[target] || {}),
            [state.nickname]: item,
          },
        },
      };
    });
    if (!result.committed) toast('予想を出せませんでした。画面を確かめてね');
  } catch (error) {
    console.warn('[minna-ranking] guess failed', error);
    toast('予想を出せませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

function firstChoices(submission) {
  if (!submission?.items?.length) return [];
  const first = [submission.items[0].text];
  for (let i = 1; i < submission.items.length && submission.items[i].tied; i++) {
    first.push(submission.items[i].text);
  }
  return first;
}

async function reveal() {
  if (state.role !== 'host' || state.busy || !state.roomRef) return;
  state.busy = true;
  try {
    await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.GUESS || room.hostUid !== firebase.auth().currentUser?.uid) return;
      const target = currentTarget(room);
      if (!target || !room.submissions?.[target]) return;
      const firsts = firstChoices(room.submissions[target]);
      const scores = { ...(room.scores || {}) };
      Object.entries(room.guesses?.[target] || {}).forEach(([name, choice]) => {
        if (firsts.includes(choice)) scores[name] = (Number(scores[name]) || 0) + 1;
      });
      return { ...room, status: STATUS.REVEAL, revealed: true, scores };
    });
  } catch (error) {
    console.warn('[minna-ranking] reveal failed', error);
    toast('公開できませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

function renderReveal(room) {
  showScreen('reveal');
  const target = currentTarget(room);
  const submission = room.submissions?.[target];
  $('revealTitle').textContent = target ? target + 'さんのランキング' : 'ランキング';
  $('revealTopic').textContent = 'お題：' + (room.topic?.title || '');
  const list = $('revealRanking');
  list.replaceChildren();
  if (submission?.items) {
    const ranks = computeRanks(submission.items);
    submission.items.forEach((item, index) => {
      const row = makeElement('li', 'mr-result-list__item');
      row.append(makeElement('strong', 'mr-result-list__rank', ranks[index] + '位'), makeElement('span', '', item.text));
      list.append(row);
    });
  }
  $('revealOut').textContent = submission?.out?.length ? 'ランク外：' + submission.out.join('、') : '';
  const firsts = firstChoices(submission);
  const names = (room.roundOrder || playerNames(room)).filter((name) =>
    name !== target && (room.players?.[name] || room.guesses?.[target]?.[name] || room.scores?.[name] != null));
  renderNames('revealGuesses', names, (name) => {
    const choice = room.guesses?.[target]?.[name];
    if (!choice) return 'パス';
    return choice + (firsts.includes(choice) ? '　当たり！ +1' : '　おしい！');
  });
  $('hostRevealTools').hidden = state.role !== 'host';
  $('btnNextReveal').textContent = (Number(room.targetIndex) || 0) + 1 < (room.targets?.length || 0)
    ? '次の人へ'
    : 'このお題の結果へ';
}

async function nextReveal() {
  if (state.role !== 'host' || state.busy || !state.roomRef) return;
  state.busy = true;
  let toDone = false;
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.REVEAL || room.hostUid !== firebase.auth().currentUser?.uid) return;
      const nextIndex = (Number(room.targetIndex) || 0) + 1;
      toDone = nextIndex >= (room.targets?.length || 0);
      if (toDone) return { ...room, status: STATUS.DONE };
      return {
        ...room,
        status: STATUS.GUESS,
        targetIndex: nextIndex,
        phaseStartedAt: firebase.database.ServerValue.TIMESTAMP,
      };
    });
    // 利用回数: 全員の公開を終えて、このお題の結果まで進んだ
    if (result.committed && toDone) window.RoomkStats?.count('finish');
  } catch (error) {
    console.warn('[minna-ranking] next reveal failed', error);
    toast('進めませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

// このお題で、だれかのランキングを公開したか。公開した子が退出すると targets が空になるので、公開の印（revealed）でも見る
function hasResult(room) {
  return !!room.targets?.length || !!room.revealed;
}

function renderDone(room) {
  showScreen('done');
  const names = (room.roundOrder || playerNames(room)).filter((name) =>
    room.players?.[name] || room.submissions?.[name] || room.scores?.[name] != null);
  if (!hasResult(room)) {
    $('scoreList').replaceChildren(makeElement('li', 'mr-people__item', '提出済みのランキングはありませんでした。'));
  } else {
    renderNames('scoreList', names, (name) => String(Number(room.scores?.[name]) || 0) + 'ポイント');
  }
  $('btnNextTopic').hidden = state.role !== 'host';
}

async function nextTopic() {
  if (state.role !== 'host' || state.busy || !state.roomRef) return;
  state.busy = true;
  let hadResult = false;
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.status !== STATUS.DONE || room.hostUid !== firebase.auth().currentUser?.uid) return;
      hadResult = hasResult(room);
      return {
        ...room,
        status: STATUS.WAITING,
        roundOrder: null,
        roundMembers: null,
        topic: null,
        phaseStartedAt: null,
        submissions: null,
        targets: null,
        targetIndex: 0,
        revealed: null,
        guesses: null,
        scores: null,
      };
    });
    // 利用回数: 結果のあと、続けて次のお題へ進んだ（スキップしたお題のあとは数えない）
    if (result.committed && hadResult) window.RoomkStats?.count('again');
  } catch (error) {
    console.warn('[minna-ranking] next topic failed', error);
    toast('進めませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
  }
}

// 二度押しの守り: 1回目で画面が変わり、2回目が同じ場所に出た別の物に当たったときは捨てる（「このお題の結果へ」の2回目が「次のお題を選ぶ」に当たると、結果の画面が飛ぶ）。
// どちらかが印（data-step）の物のときだけ。同じボタンの続けての押しと、キーボードの操作（detail が 0）は止めない
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 12;
let lastTap = null;
document.addEventListener('click', (event) => {
  if (event.detail === 0) return;
  const button = event.target.closest?.('button');
  const prev = lastTap;
  const step = !!button?.closest('[data-step]');
  const slipped = !!prev && (step || prev.step) && button !== prev.button && event.timeStamp - prev.at < DOUBLE_TAP_MS
    && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) <= DOUBLE_TAP_PX;
  // 捨てたときは、はじめに押したボタンを覚えたままにする（3回目も捨てる）
  lastTap = { at: event.timeStamp, x: event.clientX, y: event.clientY, button: slipped ? prev.button : button, step: slipped ? prev.step : step };
  if (!slipped) return;
  event.preventDefault();
  event.stopPropagation();
}, true);

$('btnGoCreate').addEventListener('click', () => showScreen('create'));
$('btnGoJoin').addEventListener('click', () => {
  // 公開直後の古い index.html（キャッシュ）でも止まらないよう、参加用のリンクの部品がないときは何もしない（HOST_PLAYS_UI と同じ考え方）
  if ($('joinLinkHint')) $('joinLinkHint').hidden = true;
  showScreen('join');
});
$('btnCreateBack').addEventListener('click', () => showScreen('top'));
$('btnJoinBack').addEventListener('click', () => showScreen('top'));
$('btnCreateRoom').addEventListener('click', createRoom);
$('btnJoinRoom').addEventListener('click', joinRoom);
$('btnLeave').addEventListener('click', leaveRoom);
$('btnOverlayLeave').addEventListener('click', leaveRoom);
$('btnCopyCode').addEventListener('click', (event) => RoomkRTDB.copyRoomCode(state.roomCode, event.currentTarget));

// 参加用のリンク: このページのアドレスの末尾に ?room=ルームコード。チャットに貼ると、参加する人はリンクをひらいて名前を入れるだけで参加できる。
// 「コードをコピー」はコード単体のまま（口頭や画面共有で伝える用）。コピーは共通の RoomkRTDB.copyRoomLink（rtdb-utils.js）

$('btnCopyLink')?.addEventListener('click', (event) => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkRTDB.copyRoomLink(state.roomCode, event.currentTarget);
});

// 別の端末（スマホ・タブレット）で入る人向けに、参加用のリンクを QR コードで大きく出す（共通の RoomkQR、room-qr.js）
$('btnShowQr')?.addEventListener('click', () => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkQR.show(state.roomCode);
});

// 参加用のリンクでひらいたとき: コードを入れた状態で参加画面を開き、名前だけ入れてもらう（コード欄は直せるように残す）
function openJoinFromLink(code) {
  setError('joinError', '');
  $('joinCode').value = code;
  if ($('joinLinkHint')) $('joinLinkHint').hidden = false;
  showScreen('join');
  $('guestName').focus({ preventScroll: true });
}

// 保存した記録（再接続用と、作りかけの並び）を消す。戻れなかったときの起動時の処理と同じ
function clearSavedRoom() {
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(DRAFT_KEY);
}

// 再読み込みなどで、保存した記録から同じルームへ戻る。戻れなければ記録を消してトップへ
function resumeFromSession() {
  tryReconnect().then((reconnected) => {
    if (!reconnected) {
      clearSavedRoom();
      showScreen('top');
    }
  });
}
$('btnGacha').addEventListener('click', () => {
  let index = Math.floor(Math.random() * TOPICS.length);
  if (TOPICS.length > 1 && index === state.lastTopicIndex) index = (index + 1) % TOPICS.length;
  state.lastTopicIndex = index;
  selectTopic(TOPICS[index]);
});
$('btnTopicList').addEventListener('click', () => {
  $('topicListPanel').hidden = !$('topicListPanel').hidden;
  $('customTopicPanel').hidden = true;
});
$('btnCustomTopic').addEventListener('click', () => {
  $('customTopicPanel').hidden = !$('customTopicPanel').hidden;
  $('topicListPanel').hidden = true;
});
$('btnUseCustomTopic').addEventListener('click', useCustomTopic);
$('btnStartRound').addEventListener('click', startRound);
if (HOST_PLAYS_UI) $('set-host-plays').addEventListener('change', (event) => onHostPlaysChange(event.currentTarget.checked));
$('btnSubmitRank').addEventListener('click', submitRank);
$('btnGoGuess').addEventListener('click', goGuess);
$('btnReveal').addEventListener('click', reveal);
$('btnNextReveal').addEventListener('click', nextReveal);
$('btnNextTopic').addEventListener('click', nextTopic);

renderTopicList();
renderCustomInputs();
selectTopic(TOPICS[0]);
const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam !== null) {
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
      clearSavedRoom();
      openJoinFromLink(linkCode);
    });
  } else {
    // 別のルームの記録が残っていても、ひらいたリンクのルームを優先する
    if (saved) clearSavedRoom();
    openJoinFromLink(linkCode);
  }
} else {
  // ルームにいる途中で再読み込みしたときは、同じルームに戻る
  resumeFromSession();
}
