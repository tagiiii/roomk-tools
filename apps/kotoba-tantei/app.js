// ことば探偵
// 仕様: apps/kotoba-tantei/AGENTS.md を参照
// 移植元: https://github.com/tagiiii/codename_game （codename_game/src/）

import { copyToClipboard, escapeHtml, showToast } from "../shared/js/utils.js";
import {
  createRoom,
  deleteExpiredRoom,
  endTurn,
  finishGame,
  forceEndTurn,
  generatePlayerId,
  getStartConditions,
  hostPlaysOf,
  isPlayingPlayer,
  isRoomExpired,
  joinRoom,
  leaveRoom,
  normalizeRoomId,
  playingPlayers,
  removePlayerFromRoom,
  restartGame,
  resetHint,
  revealCard,
  setHostPlays,
  startGame,
  submitHint,
  subscribeToRoom,
  subscribeToRoomForSpectator,
  updatePlayerRole,
} from "./service.js?v=20261225";
import { wordSets } from "./words.js";

const appEl = document.querySelector("#app");
const SESSION_KEY = "kotobatantei_session";

const state = {
  roomId: "",
  playerId: "",
  room: null,
  unsubscribe: null,
  subscribedRoomId: "",
  loading: false,
  submitting: false,
  notification: null,
  error: "",
  lastTurnBannerKey: "",
  pendingCardIndex: null,
  // 参加用のリンク（?room=コード）でひらいた参加画面のコード（空ならリンクからではない）
  joinLinkCode: "",
  focusJoinName: false,
  // 参加用のリンクでひらき、同じルームの記録から戻ろうとしている間のコード（戻れなければ参加画面へ）
  linkResumeCode: "",
  // ゲーム中のホストの「そのほかの操作」を開いているか（描き直しても開いたまま保つ）
  hostMenuOpen: false,
};

const esc = escapeHtml;

function getRoute() {
  return (window.location.hash || "#home").replace("#", "");
}

function navigate(route) {
  window.location.hash = route;
}

// すでにその画面のハッシュなら hashchange が起きないので、そのまま描く
function showRoute(route) {
  if (getRoute() === route) {
    render();
  } else {
    navigate(route);
  }
}

// ルームの段階（gamePhase）に合う画面。トラップなどの通知を出している間は、結果が出てもゲーム画面のまま
function roomRoute(room) {
  if (room.gamePhase === "in_progress") return "game";
  if (room.gamePhase === "finished") return state.notification?.visible ? "game" : "finish";
  return "lobby";
}

function isRoomRoute(route) {
  return ["lobby", "game", "finish"].includes(route);
}

// 参加用のリンク（?room=コード）のコードをアドレスから外す。ハッシュ（画面）とほかのパラメータは残す
function dropRoomParam() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("room")) return;
  params.delete("room");
  const search = params.toString();
  history.replaceState(null, "", window.location.pathname + (search ? `?${search}` : "") + window.location.hash);
}

function saveSession() {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    roomId: state.roomId,
    playerId: state.playerId,
  }));
}

function restoreSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    if (!saved?.roomId || !saved?.playerId) return false;
    state.roomId = saved.roomId;
    state.playerId = saved.playerId;
    return true;
  } catch {
    return false;
  }
}

// 保存した記録を読むだけ（state には入れない）。参加用のリンクの入口で、同じルームの記録かを見る
function readSavedSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    return saved?.roomId && saved?.playerId ? saved : null;
  } catch {
    return null;
  }
}

function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  state.roomId = "";
  state.playerId = "";
  state.room = null;
  state.pendingCardIndex = null;
  state.linkResumeCode = "";
  stopRoomSubscription();
}

function stopRoomSubscription() {
  if (state.unsubscribe) state.unsubscribe();
  state.unsubscribe = null;
  state.subscribedRoomId = "";
}

async function handleLeaveRoom() {
  const roomId = state.roomId;
  const playerId = state.playerId;
  const currentPlayer = state.room?.players?.find((p) => p.id === playerId);

  if (state.room?.gamePhase === "in_progress" && currentPlayer) {
    state.error = "ゲーム中は退出できません。結果画面まで進めてから退出してください。";
    showToast("ゲーム中は退出できません", "error");
    renderGame();
    return;
  }

  try {
    if (roomId && playerId) {
      await leaveRoom(roomId, playerId);
    }
  } catch (error) {
    console.warn("[kotoba-tantei] leaveRoom failed", error);
  } finally {
    clearSession();
    showToast("ホームに戻りました", "info");
    navigate("home");
  }
}

function render() {
  let route = getRoute();
  // ブラウザーの「戻る」などで段階とちがう画面が開いたら、いまの段階の画面に置きかえる（履歴は増やさない）
  if (state.room && isRoomRoute(route) && route !== roomRoute(state.room)) {
    route = roomRoute(state.room);
    history.replaceState(null, "", `#${route}`);
  }
  if (route === "create") return renderCreate();
  if (route === "join") return renderJoin();
  if (route === "watch") return renderWatchJoin();
  if (route === "lobby") return renderLobby();
  if (route === "game") return renderGame();
  if (route === "finish") return renderFinish();
  return renderHome();
}

function renderHome() {
  stopRoomSubscription();
  appEl.innerHTML = `
    <section class="card cn-panel app-entry">
      <div class="app-hero"><img class="app-illust" src="../assets/illustrations/kotoba-tantei.webp" alt="" width="156" height="156" decoding="async" onerror="this.parentNode.remove()" /></div>
      <h1 class="cn-title app-title">ことば探偵</h1>
      <p class="app-catch">ヒントから言葉を見つける相談ゲーム</p>
      <p class="text-muted app-entry__lead">ヒント役の言葉をもとに、チームで相談しながら単語カードを見つけるゲームです。</p>
      ${state.error ? `<div class="alert alert-error mt-md">${esc(state.error)}</div>` : ""}
      <div class="cn-actions mt-lg app-entry__actions">
        <button class="btn btn-primary btn-full" data-route="create">
          <span class="material-symbols-rounded" aria-hidden="true">add_circle</span>ルームを作る
        </button>
        <button class="btn btn-secondary btn-full" data-route="join">
          <span class="material-symbols-rounded" aria-hidden="true">login</span>ルームに参加する
        </button>
        <button class="btn btn-ghost btn-full" data-route="watch">
          <span class="material-symbols-rounded" aria-hidden="true">visibility</span>みんなにみせる画面
        </button>
      </div>
    </section>
  `;
}

function renderCreate() {
  const wordOptions = wordSets.map((set) => (
    `<option value="${esc(set.id)}">${esc(set.label)}</option>`
  )).join("");

  appEl.innerHTML = `
    <section class="card cn-panel">
      <h1 class="cn-title">ルームを作る</h1>
      <form id="create-form" class="cn-form">
        <label class="form-group">
          <span class="form-label">あなたの名前</span>
          <input class="form-input" name="nickname" maxlength="8" autocomplete="nickname" placeholder="例: たろう" required />
        </label>
        <label class="form-group">
          <span class="form-label">単語セット</span>
          <select class="form-select" name="wordSetId">${wordOptions}</select>
        </label>
        <label class="form-group">
          <span class="form-label">先攻チーム</span>
          <select class="form-select" name="firstTeam">
            <option value="red">赤チーム</option>
            <option value="blue">青チーム</option>
          </select>
        </label>
        ${state.error ? `<div class="alert alert-error">${esc(state.error)}</div>` : ""}
        <div class="cn-actions">
          <button class="btn btn-primary btn-full" type="submit" ${state.loading ? "disabled" : ""}>
            ${state.loading ? "作成中..." : "ルームを作成"}
          </button>
          <button class="btn btn-ghost btn-full" type="button" data-route="home">戻る</button>
        </div>
      </form>
    </section>
  `;
}

function renderJoin() {
  appEl.innerHTML = `
    <section class="card cn-panel">
      <h1 class="cn-title">ルームに参加する</h1>
      <form id="join-form" class="cn-form" novalidate>
        <p class="text-muted cn-join-link-hint" id="joinLinkHint" ${state.joinLinkCode ? "" : "hidden"}>リンクから開いたので、ルームコードは入っているよ。名前を入れて「参加する」を押してね。</p>
        <label class="form-group">
          <span class="form-label">あなたの名前</span>
          <input class="form-input" name="nickname" maxlength="8" autocomplete="nickname" placeholder="例: はなこ" required />
        </label>
        <label class="form-group">
          <span class="form-label">ルームコード（6文字）</span>
          <input class="form-input cn-room-code-input" name="roomId" maxlength="6" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" style="text-transform:uppercase" placeholder="例: ABC234" required />
        </label>
        <div id="join-form-error" class="alert alert-error" role="alert" ${state.error ? "" : "hidden"}>${esc(state.error)}</div>
        <div class="cn-actions">
          <button class="btn btn-primary btn-full" type="submit" ${state.loading ? "disabled" : ""}>
            ${state.loading ? "参加中..." : "参加する"}
          </button>
          <button class="btn btn-ghost btn-full" type="button" data-route="home">戻る</button>
        </div>
      </form>
    </section>
  `;
  // 参加用のリンクから開いたときは、コードを入れておく（innerHTML に連結せず value に入れる）。コード欄は直せる
  if (state.joinLinkCode) {
    const form = appEl.querySelector("#join-form");
    form.elements.roomId.value = state.joinLinkCode;
    if (state.focusJoinName) {
      state.focusJoinName = false;
      form.elements.nickname.focus({ preventScroll: true });
    }
  }
}

// 参加用のリンクでひらいたとき: コードを入れた状態で参加画面を開き、名前だけ入れてもらう
function openJoinFromLink(code) {
  state.error = "";
  state.loading = false;
  state.joinLinkCode = code;
  state.focusJoinName = true;
  showRoute("join");
}

// 参加用のリンクでひらき、同じルームの記録から戻ろうとして戻れなかったとき（ルームがない・期限切れ・
// 自分が参加者にいない）: 記録を消して、コードを入れた参加画面へ
function fallbackFromLinkResume() {
  const code = state.linkResumeCode;
  if (!code) return false;
  state.linkResumeCode = "";
  clearSession();
  openJoinFromLink(code);
  return true;
}

// 再読み込みなどで、保存した記録から同じルームへ戻る（従来の起動時の処理）
function resumeFromSession() {
  if (getRoute() === "home" && restoreSession()) {
    navigate("lobby");
  } else {
    render();
  }
}

// 参加用のリンク（?room=コード）の入口
function startFromRoomLink(rawCode) {
  const linkCode = normalizeRoomId(rawCode);
  const saved = readSavedSession();
  if (!SPEC_CODE_PATTERN.test(linkCode)) {
    showToast("ルームコードが正しくないよ", "error");
    dropRoomParam();
    resumeFromSession();
  } else if (saved && saved.roomId === linkCode) {
    // 同じルームの記録が残っていれば、名前を入れなおさずに戻る。戻れなければ参加画面へ（ensureRoomSubscription）
    state.linkResumeCode = linkCode;
    restoreSession();
    if (["lobby", "game", "finish"].includes(getRoute())) {
      render();
    } else {
      navigate("lobby");
    }
  } else {
    // 別のルームの記録が残っていても、ひらいたリンクのルームを優先する
    if (saved) clearSession();
    openJoinFromLink(linkCode);
  }
}

function roomLink(code) {
  return window.location.origin + window.location.pathname + "?room=" + code;
}

function renderWatchJoin() {
  appEl.innerHTML = `
    <section class="card cn-panel">
      <h1 class="cn-title">みんなにみせる画面</h1>
      <p class="text-muted">ゲームに参加していない人にも見せられる画面をひらきます。まだ開いていないカードの正解の色は映りません。</p>
      <form id="watch-form" class="cn-form">
        <label class="form-group">
          <span class="form-label">ルームコード（6文字）</span>
          <input class="form-input cn-room-code-input" name="roomId" maxlength="6" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" style="text-transform:uppercase" placeholder="例: ABC234" required />
        </label>
        ${state.error ? `<div class="alert alert-error">${esc(state.error)}</div>` : ""}
        <div class="cn-actions">
          <button class="btn btn-primary btn-full" type="submit">画面をひらく</button>
          <button class="btn btn-ghost btn-full" type="button" data-route="home">戻る</button>
        </div>
      </form>
    </section>
  `;
}

// ルームコード欄は打っている間に書き換えない（日本語入力の変換中に書き換えると文字が重なり、
// ローマ字が入らなくなる）。全角→半角・大文字へのそろえは normalizeRoomId が送信時に行う。
// ひらがななど半角にできない文字が残ったら、日本語入力の切り替え方を案内する
function roomCodeImeError(code) {
  return /[^\x00-\x7F]/.test(code)
    ? "ルームコードはアルファベットと数字で入力してください。ひらがなになるときは、キーボードを英字に切り替えてください（「半角/全角」キー、Macは「英数」キー）"
    : "";
}

function handleWatchJoin(form) {
  const formData = new FormData(form);
  const code = normalizeRoomId(formData.get("roomId"));
  if (!code) {
    state.error = "ルームコードを入力してください";
    renderWatchJoin();
    return;
  }
  const imeError = roomCodeImeError(code);
  if (imeError || !/^[A-Z0-9]{6}$/.test(code)) {
    state.error = imeError || "ルームコードは6文字です";
    renderWatchJoin();
    return;
  }
  window.location.replace(buildSpectatorUrl(code));
}

function buildSpectatorUrl(code) {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("watch", code);
  url.hash = "";
  return url.toString();
}

// 自分が参加者一覧にいないとき（ホストが削除したあとなど）
function renderPlayerMissing() {
  appEl.innerHTML = `
    <section class="card cn-panel">
      <h1 class="cn-title">参加者が見つかりません</h1>
      <button class="btn btn-ghost btn-full mt-lg" id="leave-room" type="button">ホームへ戻る</button>
    </section>
  `;
}

function renderLobby() {
  state.hostMenuOpen = false;
  if (!state.roomId || !state.playerId) {
    if (!restoreSession()) {
      state.error = "参加情報が見つかりません。もう一度入室してください。";
      navigate("home");
      return;
    }
  }

  ensureRoomSubscription();

  if (!state.room) {
    appEl.innerHTML = `
      <div class="loading-overlay">
        <div class="spinner"></div>
        <p>ルームを読み込み中...</p>
      </div>
    `;
    return;
  }

  if (state.room.gamePhase === "finished" && !state.notification?.visible) {
    navigate("finish");
    return;
  }

  const currentPlayer = state.room.players?.find((p) => p.id === state.playerId);
  if (!currentPlayer) {
    renderPlayerMissing();
    return;
  }
  const players = state.room.players || [];
  // 開始条件・人数は遊ぶ人だけで数える（進行だけのホストはどのチームにも入らない）
  const playing = playingPlayers(state.room);
  const startable = canStart(playing);
  const canEditAssignments = Boolean(currentPlayer?.isHost);
  const playerList = players.map((player) => renderLobbyPlayer(state.room, player, canEditAssignments)).join("");

  appEl.innerHTML = `
    <section class="card cn-panel">
      <div class="cn-lobby-header">
        <div>
          <p class="text-muted">ルームコード</p>
          <h1 class="cn-room-code">${esc(state.roomId)}</h1>
        </div>
        <div class="cn-lobby-header__actions">
          <button class="btn btn-ghost btn-sm" id="copy-room-code" type="button">
            <span class="material-symbols-rounded" aria-hidden="true">content_copy</span>コードをコピー
          </button>
          <button class="btn btn-ghost btn-sm" id="btnCopyLink" type="button">
            <span class="material-symbols-rounded" aria-hidden="true">link</span>リンクをコピー
          </button>
          <button class="btn btn-ghost btn-sm" id="btnShowQr" type="button">
            <span class="material-symbols-rounded" aria-hidden="true">qr_code_2</span>QRコードを出す
          </button>
        </div>
      </div>
      <div class="cn-status-grid mt-lg">
        <div class="cn-status">
          <span class="text-muted">あなた</span>
          <strong>${esc(currentPlayer?.name || "不明")}</strong>
          <span class="text-muted">${esc(assignmentLabel(state.room, currentPlayer))}</span>
        </div>
        <div class="cn-status">
          <span class="text-muted">遊ぶ人数</span>
          <strong>${playing.length} / 8</strong>
        </div>
      </div>
      ${renderHostSettings(state.room, currentPlayer)}
      <h2 class="cn-section-title">開始条件</h2>
      <ul class="cn-condition-list">${renderStartConditions(playing)}</ul>
      <h2 class="cn-section-title">参加者</h2>
      <ul class="cn-player-list">${playerList}</ul>
      ${state.error ? `<div class="alert alert-error mt-md">${esc(state.error)}</div>` : ""}
      ${currentPlayer?.isHost ? `
        <button class="btn btn-primary btn-full mt-lg" id="start-game" type="button" ${!startable || state.loading ? "disabled" : ""}>
          ${state.loading ? "開始中..." : "ゲーム開始"}
        </button>
      ` : '<p class="text-muted mt-lg">ホストがゲームを開始するまで待ってください。</p>'}
      ${renderSpectatorShareControls(currentPlayer)}
      <button class="btn btn-ghost btn-full mt-lg" id="leave-room" type="button">ホームへ戻る</button>
    </section>
  `;
}

// 待合室のホスト専用の設定欄（ホストの参加）。初期値は参加、キーなしの旧ルームも参加扱い
function renderHostSettings(room, currentPlayer) {
  if (!currentPlayer?.isHost) return "";
  const hostPlays = hostPlaysOf(room);
  return `
    <h2 class="cn-section-title">設定</h2>
    <label class="cn-check">
      <input type="checkbox" id="set-host-plays" ${hostPlays ? "checked" : ""} ${state.loading ? "disabled" : ""} />
      <span>自分もプレイヤーとして参加する</span>
    </label>
    <p class="text-muted cn-check-note">外すと進行役になります。チームに入らず、まだ開いていないカードの正解の色も見えません。</p>
  `;
}

function renderSpectatorShareControls(currentPlayer) {
  if (!currentPlayer?.isHost) return "";
  return `
    <div class="cn-actions mt-md">
      <button class="btn btn-secondary btn-full" id="open-spectator" type="button">
        <span class="material-symbols-rounded" aria-hidden="true">visibility</span>みんなにみせる画面をひらく
      </button>
      <button class="btn btn-ghost btn-full" id="copy-spectator-url" type="button">みせる画面のURLをコピー</button>
    </div>
  `;
}

// 描き直す前に、打っている途中のヒント（言葉・枚数・カーソル）を控える。欄がなければ null
function readHintDraft() {
  const form = appEl.querySelector("#hint-form");
  if (!form) return null;
  const { hintWord, hintCount } = form.elements;
  const active = document.activeElement;
  return {
    word: hintWord.value,
    count: hintCount.value,
    focus: active === hintWord || active === hintCount ? active.name : "",
    selection: [hintWord.selectionStart, hintWord.selectionEnd],
  };
}

function restoreHintDraft(draft) {
  const form = appEl.querySelector("#hint-form");
  if (!draft || !form) return;
  const { hintWord, hintCount } = form.elements;
  hintWord.value = draft.word;
  hintCount.value = draft.count;
  if (draft.focus) form.elements[draft.focus].focus({ preventScroll: true });
  if (draft.focus === "hintWord") hintWord.setSelectionRange(...draft.selection);
}

function renderGame() {
  if (!state.roomId || !state.playerId) {
    if (!restoreSession()) {
      state.error = "参加情報が見つかりません。もう一度入室してください。";
      navigate("home");
      return;
    }
  }

  ensureRoomSubscription();

  if (!state.room) {
    appEl.innerHTML = `
      <div class="loading-overlay">
        <div class="spinner"></div>
        <p>ゲームを読み込み中...</p>
      </div>
    `;
    return;
  }

  const roomPlayer = state.room.players?.find((p) => p.id === state.playerId);
  if (!roomPlayer) {
    renderPlayerMissing();
    return;
  }
  // 進行だけのホストは team / role を持たない視点で描く（未公開カードの正解の色を出さない）
  const currentPlayer = viewerOf(state.room, roomPlayer);
  const hintDraft = readHintDraft();

  appEl.innerHTML = `
    <section class="card cn-panel cn-game-panel">
      <div class="cn-game-header">
        <div>
          <p class="text-muted">ルーム ${esc(state.roomId)}</p>
          <h1 class="cn-title">ことば探偵</h1>
        </div>
        <div class="cn-role-chip">${esc(assignmentLabel(state.room, roomPlayer))}</div>
      </div>
      ${renderTurnBanner(state.room, currentPlayer)}
      ${renderScoreBoard(state.room)}
      ${renderHintArea(state.room, currentPlayer)}
      ${state.error ? `<div class="alert alert-error">${esc(state.error)}</div>` : ""}
      <div class="cn-board" aria-label="単語カード">
        ${renderCards(state.room.cards || [], currentPlayer)}
      </div>
      ${renderTurnActions(state.room, currentPlayer)}
      ${renderHostGameControls(state.room, currentPlayer)}
    </section>
    ${renderNotification()}
    ${renderCardConfirmModal(currentPlayer)}
  `;
  restoreHintDraft(hintDraft);
  const hostMenu = appEl.querySelector("#host-menu");
  if (hostMenu) hostMenu.addEventListener("toggle", () => { state.hostMenuOpen = hostMenu.open; });
}

function renderFinish() {
  if (!state.roomId || !state.playerId) {
    if (!restoreSession()) {
      state.error = "参加情報が見つかりません。もう一度入室してください。";
      navigate("home");
      return;
    }
  }

  ensureRoomSubscription();

  if (!state.room) {
    appEl.innerHTML = `
      <div class="loading-overlay">
        <div class="spinner"></div>
        <p>結果を読み込み中...</p>
      </div>
    `;
    return;
  }

  const currentPlayer = state.room.players?.find((p) => p.id === state.playerId);
  const winner = state.room.winner;
  const isWinner = currentPlayer?.team === winner;
  // 進行だけのホストはどのチームにも入らないので、勝ち負けの一言を出さない
  const showMyResult = isPlayingPlayer(state.room, currentPlayer);
  const result = resultSummary(state.room);

  appEl.innerHTML = `
    <section class="card cn-panel cn-game-panel">
      <div class="cn-result cn-result--${esc(winner || "neutral")}">
        <p class="text-muted">結果</p>
        <h1 class="cn-title">${esc(result.title)}</h1>
        <p>${esc(result.detail)}</p>
        ${showMyResult ? `<p class="text-bold">${isWinner ? "あなたのチームの勝ち" : "あなたのチームの負け"}</p>` : ""}
      </div>
      ${state.error ? `<div class="alert alert-error">${esc(state.error)}</div>` : ""}
      <div class="cn-board" aria-label="公開された単語カード">
        ${renderCards(state.room.cards || [], { ...currentPlayer, role: "spymaster" }, { revealAll: true })}
      </div>
      ${currentPlayer?.isHost ? `
        <button class="btn btn-primary btn-full mt-lg" id="restart-game" type="button" ${state.loading ? "disabled" : ""}>
          ${state.loading ? "準備中..." : "もう一度"}
        </button>
      ` : ""}
      <button class="btn btn-ghost btn-full mt-md" id="leave-room" type="button">退出</button>
    </section>
  `;
}

function ensureRoomSubscription() {
  if (state.unsubscribe && state.subscribedRoomId === state.roomId) return;
  stopRoomSubscription();
  state.subscribedRoomId = state.roomId;
  state.unsubscribe = subscribeToRoom(state.roomId, (room) => {
    state.loading = false;
    state.submitting = false;
    state.room = room;
    clearInvalidPendingCard();
    if (!room) {
      if (fallbackFromLinkResume()) return;
      state.error = "ルームが見つかりません";
      clearSession();
      navigate("home");
      return;
    }
    if (isRoomExpired(room)) {
      const expiredRoomId = state.roomId;
      state.error = "このルームは期限切れです";
      void deleteExpiredRoom(expiredRoomId).catch((error) => {
        console.warn("[kotoba-tantei] deleteExpiredRoom failed", error);
      });
      if (fallbackFromLinkResume()) return;
      clearSession();
      navigate("home");
      return;
    }
    if (state.linkResumeCode) {
      if (!room.players?.some((p) => p.id === state.playerId)) {
        fallbackFromLinkResume();
        return;
      }
      state.linkResumeCode = "";
    }
    // ルームにつないだ（作成・参加・再接続）: 参加用のリンク（?room=コード）でひらいたときは、コードをアドレスから外す
    //（再読み込みで古いコードの参加画面に戻らず、保存した記録から同じルームへ戻れるように）
    dropRoomParam();
    state.joinLinkCode = "";
    // 通信が切れていた間に「もう一度」と「ゲーム開始」の両方が進んでいることもあるので、どの画面からでも段階に合う画面へ移す
    if (isRoomRoute(getRoute())) showRoute(roomRoute(room));
  }, (error) => {
    // Firebase の生メッセージ（英語）を子ども画面に出さない
    console.error("[kotoba-tantei] room subscription error", error);
    state.error = "ルームをよみこめませんでした";
    renderLobby();
  });
}

function clearInvalidPendingCard() {
  if (!Number.isInteger(state.pendingCardIndex) || !state.room) return;
  const currentPlayer = currentViewer();
  const card = state.room.cards?.[state.pendingCardIndex];
  if (!currentPlayer || !canRevealCard(card, currentPlayer)) {
    state.pendingCardIndex = null;
  }
}

function validateNickname(value) {
  const nickname = String(value || "").trim();
  if (!nickname) throw new Error("名前を入力してください");
  if (nickname.length > 8) throw new Error("名前は8文字以内にしてください");
  return nickname;
}

function teamLabel(team) {
  return team === "blue" ? "青チーム" : "赤チーム";
}

function roleLabel(role) {
  return role === "spymaster" ? "ヒント役" : "探す役";
}

// 「赤チーム / 探す役」など。進行だけのホストは「進行役」
function assignmentLabel(room, player) {
  if (player && !isPlayingPlayer(room, player)) return "進行役";
  return `${teamLabel(player?.team)} / ${roleLabel(player?.role)}`;
}

// 画面を描くときの視点。進行だけのホストは team / role を持たない
// （保存された team / role は残っているが、カードの正解・操作の判定には使わない）
function viewerOf(room, player) {
  if (!player) return null;
  if (isPlayingPlayer(room, player)) return player;
  return { ...player, team: null, role: null };
}

function currentViewer() {
  const player = state.room?.players?.find((p) => p.id === state.playerId);
  return viewerOf(state.room, player);
}

function resultSummary(room) {
  const winner = room.winner;
  if (!winner) {
    return {
      title: "ゲーム終了",
      detail: "結果を確認しています。",
    };
  }

  const reason = room.finishReason || inferFinishReason(room);
  if (reason === "manual") {
    return {
      title: `${teamLabel(winner)}の勝ちで終了しました`,
      detail: "ホストがゲームを終了しました。",
    };
  }

  if (reason === "trap") {
    const loser = winner === "red" ? "blue" : "red";
    return {
      title: `${teamLabel(loser)}がトラップカードを選びました`,
      detail: `${teamLabel(winner)}の勝ちです。`,
    };
  }

  return {
    title: `${teamLabel(winner)}のカードが全部見つかりました`,
    detail: `${teamLabel(winner)}の勝ちです。`,
  };
}

function inferFinishReason(room) {
  const revealedTrap = (room.cards || []).some((card) => card.role === "assassin" && card.revealed);
  return revealedTrap ? "trap" : "all_found";
}

// 参加者の名前とバッジ・割り当て（ロビー・参加者管理・観戦ロビーで共通）
function playerInfoHtml(room, player) {
  const playing = isPlayingPlayer(room, player);
  return `
      <div class="cn-player-info">
        <span>
          ${esc(player.name)}
          ${player.isHost ? '<span class="badge badge-primary">ホスト</span>' : ""}
          ${playing ? "" : '<span class="badge badge-accent">進行役</span>'}
        </span>
        <span class="text-muted">${playing ? esc(assignmentLabel(room, player)) : "チームに入らず進行します"}</span>
      </div>
  `;
}

function renderLobbyPlayer(room, player, canEditAssignments) {
  // 進行だけのホストはチームに入れない（チーム・役割のボタンを出さない）
  const editable = isPlayingPlayer(room, player);
  return `
    <li class="cn-player">
      ${playerInfoHtml(room, player)}
      ${canEditAssignments && (editable || !player.isHost) ? `
        <div class="cn-player-actions">
          ${editable ? renderPlayerControls(player) : ""}
          ${player.isHost ? "" : `
            <button
              class="btn btn-danger btn-sm"
              type="button"
              data-remove-player-id="${esc(player.id)}"
              ${state.loading ? "disabled" : ""}
            >削除</button>
          `}
        </div>
      ` : ""}
    </li>
  `;
}

// 選ばれている方は主ボタンにせず、選んだ印（淡いアクセント）で示す（主ボタンは1画面に1つ）
function renderPlayerControls(player) {
  const teamButtons = ["red", "blue"].map((team) => `
    <button
      class="btn btn-secondary btn-sm"
      type="button"
      aria-pressed="${player.team === team ? "true" : "false"}"
      data-player-id="${esc(player.id)}"
      data-team="${team}"
      ${state.loading ? "disabled" : ""}
    >${teamLabel(team)}</button>
  `).join("");

  const roleButtons = ["spymaster", "guesser"].map((role) => `
    <button
      class="btn btn-secondary btn-sm"
      type="button"
      aria-pressed="${player.role === role ? "true" : "false"}"
      data-player-id="${esc(player.id)}"
      data-role="${role}"
      ${state.loading ? "disabled" : ""}
    >${roleLabel(role)}</button>
  `).join("");

  return `
    <div class="cn-player-controls">
      <div>
        <p class="form-label">チーム</p>
        <div class="cn-toggle-row">${teamButtons}</div>
      </div>
      <div>
        <p class="form-label">役割</p>
        <div class="cn-toggle-row">${roleButtons}</div>
      </div>
    </div>
  `;
}

function renderStartConditions(players) {
  return getStartConditions(players).map((condition) => `
    <li class="${condition.ok ? "cn-condition-ok" : "cn-condition-ng"}">
      <span class="material-symbols-rounded" role="img" aria-label="${condition.ok ? "達成" : "未達成"}">${condition.ok ? "check_circle" : "radio_button_unchecked"}</span>
      ${esc(condition.label)}
    </li>
  `).join("");
}

function canStart(players) {
  return getStartConditions(players).every((condition) => condition.ok);
}

function turnTitle(room) {
  const team = teamLabel(room.turnTeam);
  if (room.turnPhase === "waiting_hint") return `${team}のヒント待ち`;
  return `${team}の推理中 残り${room.remainingGuesses || 0}`;
}

function renderTurnBanner(room, currentPlayer) {
  const turnKey = `${room.turnTeam}:${room.turnPhase}`;
  const shouldPulse = state.lastTurnBannerKey !== turnKey;
  state.lastTurnBannerKey = turnKey;
  const isMyTeam = room.turnTeam === currentPlayer.team;
  const phaseLabel = room.turnPhase === "waiting_hint" ? "ヒント待ち" : "カード選び";
  const actionText = room.turnPhase === "waiting_hint"
    ? "ヒント役がヒントを出します"
    : `探す役がカードを選びます（残り${Number(room.remainingGuesses || 0)}）`;
  // 進行だけのホスト（team なし）には「あなたのチーム」の一言を出さない
  const myTurnText = !currentPlayer.team
    ? ""
    : (isMyTeam ? "あなたのチームの番です" : "相手チームの番です");

  return `
    <div class="cn-turn-banner cn-turn-banner--${esc(room.turnTeam)} ${shouldPulse ? "cn-turn-banner--pulse" : ""}" aria-live="polite">
      <div>
        <span class="cn-turn-kicker">${esc(phaseLabel)}</span>
        <strong>${esc(turnTitle(room))}</strong>
        <span>${esc(actionText)}</span>
      </div>
      ${myTurnText ? `<span class="cn-turn-side">${esc(myTurnText)}</span>` : ""}
    </div>
  `;
}

// 観戦ビュー（renderSpecGame）からも再利用される。カード単位の情報は出力せず集計値のみを保つこと
function renderScoreBoard(room) {
  const scores = ["red", "blue"].map((team) => {
    const cards = (room.cards || []).filter((card) => card.role === team);
    const found = cards.filter((card) => card.revealed).length;
    return {
      team,
      found,
      total: cards.length,
      isTurn: room.turnTeam === team,
    };
  });

  return `
    <div class="cn-score-board" aria-label="見つけたカード">
      ${scores.map((score) => `
        <div class="cn-score cn-score--${esc(score.team)} ${score.isTurn ? "cn-score--active" : ""}">
          <span>${esc(teamLabel(score.team))}</span>
          <strong>${score.found}<small>/${score.total}</small></strong>
          <span class="cn-score-remaining">あと${Math.max(score.total - score.found, 0)}</span>
          ${score.isTurn ? '<span class="cn-score-turn">いまの番</span>' : ""}
        </div>
      `).join("")}
    </div>
  `;
}

function renderHintArea(room, currentPlayer) {
  const canSubmitHint =
    room.turnTeam === currentPlayer.team &&
    currentPlayer.role === "spymaster" &&
    room.turnPhase === "waiting_hint";

  if (canSubmitHint) {
    const options = Array.from({ length: 9 }, (_, index) => {
      const count = index + 1;
      return `<option value="${count}">${count}まい</option>`;
    }).join("");

    return `
      <form id="hint-form" class="cn-hint-form">
        <label class="form-group">
          <span class="form-label">ヒント</span>
          <input class="form-input" name="hintWord" maxlength="12" autocomplete="off" placeholder="例: どうぶつ" required />
        </label>
        <label class="form-group">
          <span class="form-label">枚数</span>
          <select class="form-select" name="hintCount">${options}</select>
        </label>
        <button class="btn btn-primary" type="submit" ${state.submitting ? "disabled" : ""}>
          ${state.submitting ? "送信中..." : "ヒント送信"}
        </button>
      </form>
    `;
  }

  if (room.currentHint && room.turnPhase === "guessing") {
    const canResetHint = !state.submitting &&
      Number(room.remainingGuesses || 0) === Number(room.currentHint.count || 0) && (
      currentPlayer.isHost ||
      (currentPlayer.team === room.turnTeam && currentPlayer.role === "spymaster")
    );

    return `
      <div class="cn-current-hint">
        <div>
          <span class="text-muted">現在のヒント</span>
          <strong>「${esc(room.currentHint.word)}」${Number(room.currentHint.count)}まい</strong>
          <span class="badge badge-accent">残り${Number(room.remainingGuesses || 0)}</span>
        </div>
        ${canResetHint ? `
          <button class="btn btn-secondary btn-sm" id="reset-hint" type="button">
            ヒントを出し直す
          </button>
        ` : ""}
      </div>
    `;
  }

  return `<div class="alert alert-info">ヒント役がヒントを考えています。</div>`;
}

function renderCards(cards, currentPlayer, options = {}) {
  return cards.map((card) => {
    const visibleRole = options.revealAll || card.revealed || currentPlayer.role === "spymaster";
    const roleClass = visibleRole ? `cn-card--${card.role}` : "cn-card--hidden";
    const revealedClass = card.revealed ? "cn-card--revealed" : "";
    const marker = visibleRole
      ? `<span class="cn-card-marker">${esc(cardRoleLabel(card.role))}</span>`
      : "";
    const canClick = canRevealCard(card, currentPlayer);

    return `
      <button
        class="cn-card ${roleClass} ${revealedClass} ${canClick ? "cn-card--clickable" : ""}"
        type="button"
        data-card-index="${card.index}"
        ${canClick ? "" : "disabled"}
      >
        ${marker}
        <span class="cn-card-word">${esc(card.word)}</span>
      </button>
    `;
  }).join("");
}

function cardRoleLabel(role) {
  if (role === "red") return "赤";
  if (role === "blue") return "青";
  if (role === "assassin") return "トラップ";
  return "中立";
}

function canRevealCard(card, currentPlayer) {
  return !!card &&
    !state.submitting &&
    !card.revealed &&
    state.room?.gamePhase === "in_progress" &&
    state.room?.turnPhase === "guessing" &&
    state.room?.turnTeam === currentPlayer.team &&
    currentPlayer.role === "guesser";
}

function renderTurnActions(room, currentPlayer) {
  const canPass = !state.submitting &&
    room.gamePhase === "in_progress" &&
    room.turnPhase === "guessing" &&
    room.turnTeam === currentPlayer.team &&
    currentPlayer.role === "guesser";

  const showPass = currentPlayer.role === "guesser";
  const showForceEnd = currentPlayer.isHost && room.gamePhase === "in_progress";
  if (!showPass && !showForceEnd) return "";

  return `
    <div class="cn-actions">
      ${showPass ? `
        <button class="btn btn-secondary btn-full" id="end-turn" type="button" ${canPass ? "" : "disabled"}>
          ${state.submitting ? "送信中..." : "ターンを終了（パス）"}
        </button>
      ` : ""}
      ${showForceEnd ? `
        <button class="btn btn-secondary btn-full" id="force-end-turn" type="button" ${state.submitting ? "disabled" : ""}>
          ホスト: ターンを進める
        </button>
      ` : ""}
    </div>
  `;
}

// ゲーム中のホスト: みせる画面は本文に、たまに使う操作は「そのほかの操作」にたたむ
function renderHostGameControls(room, currentPlayer) {
  if (!currentPlayer.isHost || room.gamePhase !== "in_progress") return "";

  return `
    <section class="cn-host-controls" aria-label="ホスト操作">
      ${renderSpectatorShareControls(currentPlayer)}
      <details id="host-menu" class="cn-hostmenu" ${state.hostMenuOpen ? "open" : ""}>
        <summary>そのほかの操作</summary>
        <div class="cn-hostmenu__row">
          <button class="btn btn-secondary btn-sm" id="abort-to-lobby" type="button" ${state.loading ? "disabled" : ""}>ロビーへ戻す</button>
          <span class="cn-hostmenu__note">ゲームを中止して、チーム分けからやり直す</span>
        </div>
        <div class="cn-hostmenu__row">
          <button class="btn btn-secondary btn-sm" data-finish-winner="red" type="button" ${state.loading ? "disabled" : ""}>赤勝ちで終了</button>
          <button class="btn btn-secondary btn-sm" data-finish-winner="blue" type="button" ${state.loading ? "disabled" : ""}>青勝ちで終了</button>
          <span class="cn-hostmenu__note">勝ちのチームを決めて結果を出す</span>
        </div>
        ${renderHostPlayerManagement(room, currentPlayer)}
      </details>
    </section>
  `;
}

function renderHostPlayerManagement(room, currentPlayer) {
  if (!currentPlayer.isHost) return "";

  const players = room.players || [];
  const playerItems = players.map((player) => `
    <li class="cn-player">
      ${playerInfoHtml(room, player)}
      <div class="cn-player-actions">
        ${isPlayingPlayer(room, player) ? renderPlayerControls(player) : ""}
        ${player.isHost ? "" : `
          <button
            class="btn btn-danger btn-sm"
            type="button"
            data-remove-player-id="${esc(player.id)}"
            ${state.loading ? "disabled" : ""}
          >削除</button>
        `}
      </div>
    </li>
  `).join("");

  return `
    <div class="cn-player-management cn-hostmenu__row" role="group" aria-label="参加者管理">
      <div>
        <h2 class="cn-section-title">参加者管理</h2>
        <p class="text-muted">途中で抜けた人が残った場合は削除し、必要に応じて役割を調整してください。</p>
      </div>
      <ul class="cn-player-list">${playerItems}</ul>
    </div>
  `;
}

function renderNotification() {
  if (!state.notification?.visible) return "";
  return `
    <button class="cn-notification cn-notification--${esc(state.notification.type)}" id="notification-close" type="button">
      <span>${esc(state.notification.message)}</span>
    </button>
  `;
}

function renderCardConfirmModal(currentPlayer) {
  if (!Number.isInteger(state.pendingCardIndex) || !state.room) return "";
  const card = state.room.cards?.[state.pendingCardIndex];
  if (!card || !canRevealCard(card, currentPlayer)) return "";

  const canSeeRole = currentPlayer.role === "spymaster";
  return `
    <div class="cn-modal" role="dialog" aria-modal="true" aria-labelledby="card-confirm-title">
      <button class="cn-modal-backdrop" type="button" data-card-confirm-close aria-label="確認を閉じる"></button>
      <div class="cn-card-confirm">
        <p class="text-muted" id="card-confirm-title">このカードを開きますか？</p>
        <strong>${esc(card.word)}</strong>
        ${canSeeRole ? `<span class="badge badge-primary">${esc(cardRoleLabel(card.role))}</span>` : ""}
        <p class="text-muted">開くと取り消せません。</p>
        <div class="cn-card-confirm-actions">
          <button class="btn btn-ghost" type="button" id="card-confirm-cancel">やめる</button>
          <button class="btn btn-primary" type="button" id="card-confirm-open" ${state.submitting ? "disabled" : ""}>
            ${state.submitting ? "公開中..." : "開く"}
          </button>
        </div>
      </div>
    </div>
  `;
}

// フォームを描き直したあとに、入れてあった値を戻す
function fillForm(selector, values) {
  const form = appEl.querySelector(selector);
  Object.entries(values).forEach(([name, value]) => { form.elements[name].value = value; });
}

async function handleCreate(form) {
  const formData = new FormData(form);
  const nickname = validateNickname(formData.get("nickname"));
  const wordSetId = String(formData.get("wordSetId") || "");
  const firstTeam = String(formData.get("firstTeam") || "red") === "blue" ? "blue" : "red";
  const wordSet = wordSets.find((set) => set.id === wordSetId) || wordSets[0];
  const playerId = generatePlayerId();

  state.loading = true;
  state.error = "";
  const entered = { nickname, wordSetId: wordSet.id, firstTeam };
  renderCreate();
  fillForm("#create-form", entered);

  try {
    const roomId = await createRoom({
      id: playerId,
      name: nickname,
      team: "red",
      role: "guesser",
    }, wordSet.words, firstTeam);
    window.RoomkStats?.count('room-create');
    state.roomId = roomId;
    state.playerId = playerId;
    state.room = null;
    saveSession();
    navigate("lobby");
  } catch (error) {
    state.error = error.message || "ルーム作成に失敗しました";
    state.loading = false;
    renderCreate();
    fillForm("#create-form", entered);
  }
}

async function handleJoin(form) {
  const formData = new FormData(form);
  const errorEl = form.querySelector('#join-form-error');
  errorEl.textContent = '';
  errorEl.hidden = true;
  let nickname, roomId;
  try {
    nickname = validateNickname(formData.get("nickname"));
    roomId = normalizeRoomId(formData.get("roomId"));
    if (!roomId) throw new Error("ルームコードを入力してください");
    const imeError = roomCodeImeError(roomId);
    if (imeError) throw new Error(imeError);
    if (!/^[A-Z0-9]{6}$/.test(roomId)) throw new Error("ルームコードは6文字です");
  } catch (error) {
    errorEl.textContent = error.message;
    errorEl.hidden = false;
    return;
  }

  const playerId = generatePlayerId();
  // 参加用のリンクから開いた参加画面は、描き直してもコード欄に今のコードが残るようにする
  if (state.joinLinkCode) state.joinLinkCode = roomId;
  state.loading = true;
  state.error = "";
  renderJoin();
  fillForm("#join-form", { nickname, roomId });

  try {
    await joinRoom(roomId, {
      id: playerId,
      name: nickname,
      team: "red",
      role: "guesser",
    });
    state.roomId = roomId;
    state.playerId = playerId;
    state.room = null;
    saveSession();
    navigate("lobby");
  } catch (error) {
    state.error = error.message || "ルーム参加に失敗しました";
    state.loading = false;
    renderJoin();
    fillForm("#join-form", { nickname, roomId });
  }
}

async function handlePlayerUpdate(targetPlayerId, updates) {
  if (!state.roomId || !state.playerId || !targetPlayerId || state.loading) return;
  state.loading = true;
  state.error = "";
  render();

  try {
    await updatePlayerRole(state.roomId, targetPlayerId, updates, state.playerId);
    // 選ばれているボタンを押したときなど、値が変わらないとスナップショットが来ないので、ここで戻す
    state.loading = false;
    render();
  } catch (error) {
    state.error = error.message || "変更に失敗しました";
    state.loading = false;
    render();
  }
}

async function handleRemovePlayer(targetPlayerId) {
  if (!state.roomId || !state.playerId || !targetPlayerId || state.loading) return;
  const targetPlayer = state.room?.players?.find((p) => p.id === targetPlayerId);
  const targetName = targetPlayer?.name || "この参加者";
  if (!window.confirm(`${targetName}さんを参加者一覧から削除しますか？`)) return;

  state.loading = true;
  state.error = "";
  render();

  try {
    await removePlayerFromRoom(state.roomId, targetPlayerId, state.playerId);
    showToast("参加者を削除しました", "success");
  } catch (error) {
    state.error = error.message || "参加者の削除に失敗しました";
    state.loading = false;
    render();
  }
}

async function handleHostPlaysChange(checked) {
  if (!state.roomId || !state.playerId || state.loading) return;
  state.loading = true;
  state.error = "";
  renderLobby();

  try {
    await setHostPlays(state.roomId, state.playerId, checked);
    // 値が変わらないときはスナップショットが来ないので、ここで戻す
    state.loading = false;
    renderLobby();
  } catch (error) {
    state.error = error.message || "設定を変えられませんでした";
    state.loading = false;
    renderLobby();
  }
}

async function handleStartGame() {
  if (!state.roomId || !state.playerId || state.loading) return;
  state.loading = true;
  state.error = "";
  renderLobby();

  try {
    const playerCount = await startGame(state.roomId, state.playerId);
    // 利用回数（回数だけ。stats.js）: ゲームの始まりと、そのときの遊ぶ人の人数
    window.RoomkStats?.count('start');
    window.RoomkStats?.count('players-' + playerCount);
  } catch (error) {
    state.error = error.message || "ゲーム開始に失敗しました";
    state.loading = false;
    renderLobby();
  }
}

async function handleHintSubmit(form) {
  if (!state.room || !state.playerId || state.submitting) return;
  const currentPlayer = currentViewer();
  if (!currentPlayer?.team) return;

  const formData = new FormData(form);
  const word = String(formData.get("hintWord") || "").trim();
  const count = Number(formData.get("hintCount"));
  if (!word) {
    state.error = "ヒントを入力してください";
    renderGame();
    return;
  }

  state.submitting = true;
  state.error = "";
  renderGame();

  try {
    await submitHint(state.roomId, {
      word,
      count,
      byPlayerId: state.playerId,
      team: currentPlayer.team,
    });
  } catch (error) {
    state.error = error.message || "ヒント送信に失敗しました";
    state.submitting = false;
    renderGame();
  }
}

async function handleRevealCard(cardIndex) {
  if (!state.room || state.submitting) return;
  const currentPlayer = currentViewer();
  const card = state.room.cards?.[cardIndex];
  if (!currentPlayer || !canRevealCard(card, currentPlayer)) return;

  state.submitting = true;
  state.error = "";
  state.pendingCardIndex = null;
  renderGame();

  try {
    const result = await revealCard(state.roomId, cardIndex, state.room.turnTeam, state.playerId);
    // 利用回数: このカードでゲームが終わり、結果へ進んだ（開いた人の端末で数える）
    if (result.finished) window.RoomkStats?.count('finish');
    if (result.endedByTrap) {
      showNotification("トラップカード\nチャレンジ終了", "danger");
    }
  } catch (error) {
    state.error = error.message || "カード公開に失敗しました";
    state.submitting = false;
    renderGame();
  }
}

function handleCardSelect(cardIndex) {
  if (!state.room || state.submitting) return;
  const currentPlayer = currentViewer();
  const card = state.room.cards?.[cardIndex];
  if (!currentPlayer || !canRevealCard(card, currentPlayer)) return;

  state.pendingCardIndex = cardIndex;
  state.error = "";
  renderGame();
}

function closeCardConfirm() {
  if (!Number.isInteger(state.pendingCardIndex)) return;
  state.pendingCardIndex = null;
  renderGame();
}

async function handleConfirmCardReveal() {
  if (!Number.isInteger(state.pendingCardIndex)) return;
  await handleRevealCard(state.pendingCardIndex);
}

async function handleResetHint() {
  if (!state.room || state.submitting) return;
  if (!window.confirm("いまのヒントを取り消して、ヒント待ちに戻しますか？")) return;

  state.submitting = true;
  state.error = "";
  renderGame();

  try {
    await resetHint(state.roomId, state.playerId);
    showToast("ヒントを取り消しました", "success");
  } catch (error) {
    state.error = error.message || "ヒントの取り消しに失敗しました";
    state.submitting = false;
    renderGame();
  }
}

async function handleEndTurn() {
  if (!state.room || state.submitting) return;
  const currentPlayer = currentViewer();
  if (!currentPlayer || currentPlayer.role !== "guesser" || currentPlayer.team !== state.room.turnTeam) return;

  state.submitting = true;
  state.error = "";
  renderGame();

  try {
    await endTurn(state.roomId, state.room.turnTeam, state.playerId);
  } catch (error) {
    state.error = error.message || "ターン終了に失敗しました";
    state.submitting = false;
    renderGame();
  }
}

async function handleForceEndTurn() {
  if (!state.room || state.submitting) return;
  const expectedTurnTeam = state.room.turnTeam;
  if (!window.confirm("ホスト操作で現在のターンを終了して、次のチームに進めますか？")) return;

  state.submitting = true;
  state.error = "";
  renderGame();

  try {
    await forceEndTurn(state.roomId, state.playerId, expectedTurnTeam);
  } catch (error) {
    state.error = error.message || "ターンを進められませんでした";
    state.submitting = false;
    renderGame();
  }
}

async function handleFinishGame(winner) {
  if (!state.roomId || !state.playerId || state.loading) return;
  if (!window.confirm(`${teamLabel(winner)}の勝ちとしてゲームを終了しますか？`)) return;

  state.loading = true;
  state.error = "";
  renderGame();

  try {
    await finishGame(state.roomId, state.playerId, winner);
    // 利用回数: ホストが勝ちを決めて、結果へ進んだ
    window.RoomkStats?.count('finish');
  } catch (error) {
    state.error = error.message || "ゲーム終了に失敗しました";
    state.loading = false;
    renderGame();
  }
}

async function handleAbortToLobby() {
  if (!state.roomId || !state.playerId || state.loading) return;
  if (!window.confirm("ゲームを中止してロビーに戻しますか？盤面は作り直されます。")) return;

  state.loading = true;
  state.error = "";
  renderGame();

  try {
    await restartGame(state.roomId, state.playerId);
  } catch (error) {
    state.error = error.message || "ロビーへ戻せませんでした";
    state.loading = false;
    renderGame();
  }
}

async function handleRestartGame() {
  if (!state.roomId || !state.playerId || state.loading) return;
  state.loading = true;
  state.error = "";
  renderFinish();

  try {
    const fromResult = await restartGame(state.roomId, state.playerId);
    // 利用回数: 結果のあと「もう一度」でロビーへ戻した
    if (fromResult) window.RoomkStats?.count('again');
  } catch (error) {
    state.error = error.message || "もう一度始める準備に失敗しました";
    state.loading = false;
    renderFinish();
  }
}

function showNotification(message, type = "info") {
  state.notification = { message, type, visible: true };
  render();
  setTimeout(() => {
    closeNotification();
  }, 2500);
}

function closeNotification() {
  if (!state.notification?.visible) return;
  state.notification = null;
  render();
}

async function handlePlayerClick(event) {
  const routeButton = event.target.closest("[data-route]");
  if (routeButton) {
    state.error = "";
    // トップの「ルームに参加する」から開くときは、参加用のリンクのヒントとコードを出さない
    if (routeButton.dataset.route === "join") state.joinLinkCode = "";
    navigate(routeButton.dataset.route);
    return;
  }

  const copyButton = event.target.closest("#copy-room-code");
  if (copyButton) {
    if (copyButton.dataset.copyBusy) return;
    let copied = false;
    try {
      copied = await copyToClipboard(state.roomId, copyButton, { successText: "コードをコピーしました" });
    } catch (_) {
      delete copyButton.dataset.copyBusy;
    }
    showToast(copied ? "コードをコピーしました" : "コピーできませんでした。コードをそのまま伝えてね", copied ? "success" : "error");
    return;
  }

  // 参加用のリンク（?room=コード）をコピーする。「コードをコピー」はコード単体のまま
  const copyLinkButton = event.target.closest("#btnCopyLink");
  if (copyLinkButton) {
    if (copyLinkButton.dataset.copyBusy) return;
    if (!state.roomId || !SPEC_CODE_PATTERN.test(state.roomId)) {
      showToast("ルームコードがありません", "error");
      return;
    }
    let copied = false;
    try {
      copied = await copyToClipboard(roomLink(state.roomId), copyLinkButton, { successText: "リンクをコピーしました" });
    } catch (_) {
      delete copyLinkButton.dataset.copyBusy;
    }
    showToast(copied ? "参加用のリンクをコピーしました" : "コピーできませんでした。コードをそのまま伝えてね", copied ? "success" : "error");
    return;
  }

  // 別の端末（スマホ・タブレット）で入る人向けに、参加用のリンクを QR コードで大きく出す（共通の RoomkQR、room-qr.js）
  if (event.target.closest("#btnShowQr")) {
    if (!state.roomId || !SPEC_CODE_PATTERN.test(state.roomId)) {
      showToast("ルームコードがありません", "error");
      return;
    }
    RoomkQR.show(state.roomId, roomLink(state.roomId));
    return;
  }

  if (event.target.closest("#open-spectator")) {
    // ポップアップブロック回避のため、クリックハンドラ内で同期的に window.open する
    window.open(buildSpectatorUrl(state.roomId), "_blank", "noopener,noreferrer");
    return;
  }

  const copySpectatorButton = event.target.closest("#copy-spectator-url");
  if (copySpectatorButton) {
    const copied = await copyToClipboard(buildSpectatorUrl(state.roomId), copySpectatorButton, { successText: "コピー済み" });
    if (copied) showToast("みせる画面のURLをコピーしました", "success");
    return;
  }

  if (event.target.closest("#leave-room")) {
    await handleLeaveRoom();
    return;
  }

  const teamButton = event.target.closest("[data-team]");
  if (teamButton) {
    await handlePlayerUpdate(teamButton.dataset.playerId, { team: teamButton.dataset.team });
    return;
  }

  const roleButton = event.target.closest("[data-role]");
  if (roleButton) {
    await handlePlayerUpdate(roleButton.dataset.playerId, { role: roleButton.dataset.role });
    return;
  }

  const removePlayerButton = event.target.closest("[data-remove-player-id]");
  if (removePlayerButton) {
    await handleRemovePlayer(removePlayerButton.dataset.removePlayerId);
    return;
  }

  if (event.target.closest("#start-game")) {
    await handleStartGame();
    return;
  }

  if (event.target.closest("#reset-hint")) {
    await handleResetHint();
    return;
  }

  const cardButton = event.target.closest("[data-card-index]");
  if (cardButton) {
    handleCardSelect(Number(cardButton.dataset.cardIndex));
    return;
  }

  if (event.target.closest("#card-confirm-open")) {
    await handleConfirmCardReveal();
    return;
  }

  if (
    event.target.closest("#card-confirm-cancel") ||
    event.target.closest("[data-card-confirm-close]")
  ) {
    closeCardConfirm();
    return;
  }

  if (event.target.closest("#end-turn")) {
    await handleEndTurn();
    return;
  }

  if (event.target.closest("#force-end-turn")) {
    await handleForceEndTurn();
    return;
  }

  const finishWinnerButton = event.target.closest("[data-finish-winner]");
  if (finishWinnerButton) {
    await handleFinishGame(finishWinnerButton.dataset.finishWinner);
    return;
  }

  if (event.target.closest("#abort-to-lobby")) {
    await handleAbortToLobby();
    return;
  }

  if (event.target.closest("#restart-game")) {
    await handleRestartGame();
    return;
  }

  if (event.target.closest("#notification-close")) {
    closeNotification();
  }
}

function handlePlayerChange(event) {
  if (event.target.id === "set-host-plays") {
    void handleHostPlaysChange(event.target.checked);
  }
}

function handlePlayerKeydown(event) {
  if (event.key === "Escape" && Number.isInteger(state.pendingCardIndex)) {
    closeCardConfirm();
  }
}

async function handlePlayerSubmit(event) {
  event.preventDefault();
  try {
    if (event.target.id === "create-form") await handleCreate(event.target);
    if (event.target.id === "join-form") await handleJoin(event.target);
    if (event.target.id === "watch-form") handleWatchJoin(event.target);
    if (event.target.id === "hint-form") await handleHintSubmit(event.target);
  } catch (error) {
    state.error = error.message;
    render();
  }
}

function initPlayerMode() {
  document.addEventListener("click", handlePlayerClick);
  document.addEventListener("keydown", handlePlayerKeydown);
  document.addEventListener("change", handlePlayerChange);
  document.addEventListener("submit", handlePlayerSubmit);
  window.addEventListener("hashchange", render);

  // 参加用のリンク（?room=コード）でひらいたときは、コードを入れた参加画面を開く（?watch= は観戦モードで先に分かれる）
  const roomParam = new URLSearchParams(window.location.search).get("room");
  if (roomParam !== null) {
    startFromRoomLink(roomParam);
    return;
  }
  // ルームにいる途中で再読み込みしたときは、同じルームに戻る
  resumeFromSession();
}

/* ════════════════════════════════════════════════
   観戦（みんなにみせる画面）
   - 探す役セーフ原則: 観戦DOMには探す役が見てよいものだけを出す。
     未公開カードの role を DOM に出してよいのは renderSpecFinish のみ
   - 完全分岐: プレイヤー用コード経路（restoreSession / ensureRoomSubscription /
     プレイヤー用 render() ルーター / プレイヤー用イベントリスナー）には一切入らない
   - 書き込みゼロ: subscribeToRoomForSpectator（onSnapshot のみ）で購読する。
     失効ルームの削除もしない。sessionStorage も読まない・書かない
   ════════════════════════════════════════════════ */

// generateSessionId の文字集合（0/1/I/O を除外）と揃える
const SPEC_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const SPEC_EXPIRY_CHECK_INTERVAL_MS = 60 * 1000;

const specState = {
  roomId: "",
  room: null,        // 最後に受け取ったルーム（一度でも見えたかの判定にも使う）
  unsubscribe: null,
  expiryTimer: null,
  phase: "",         // 最後に描画した観戦画面（'lobby' | 'game' | 'finish' | ...）
};

function initSpectatorMode(rawCode) {
  // 観戦専用リスナー（コード入力画面へ戻るボタンのみ）。プレイヤー用リスナーは登録しない
  document.addEventListener("click", (event) => {
    if (event.target.closest("#spec-back-to-top")) {
      stopSpectator();
      // TOP(#home)へ戻すと initPlayerMode の restoreSession が走り、共有中の画面に
      // プレイヤー画面（正解マップ）が復元されうるため、必ずコード入力画面（#watch）へ戻す
      const url = new URL(window.location.href);
      url.search = "";
      url.hash = "watch";
      window.location.replace(url);
    }
  });

  const code = normalizeRoomId(rawCode);
  if (!SPEC_CODE_PATTERN.test(code)) {
    renderSpecError("ルームコードをたしかめてね");
    return;
  }

  specState.roomId = code;
  renderSpecLoading();
  specState.expiryTimer = setInterval(() => {
    if (specState.room && isRoomExpired(specState.room)) {
      stopSpectator();
      renderSpecEnded();
    }
  }, SPEC_EXPIRY_CHECK_INTERVAL_MS);
  specState.unsubscribe = subscribeToRoomForSpectator(code, handleSpectatorSnapshot, () => {
    stopSpectator();
    renderSpecError("ルームをよみこめませんでした");
  });
}

function stopSpectator() {
  if (specState.unsubscribe) specState.unsubscribe();
  specState.unsubscribe = null;
  if (specState.expiryTimer) clearInterval(specState.expiryTimer);
  specState.expiryTimer = null;
}

function handleSpectatorSnapshot({ exists, room, hasPendingWrites }) {
  if (!exists) {
    stopSpectator();
    // 結果画面の表示中にルームが消えても、共有中の画面を突然閉じない
    if (specState.phase === "finish") return;
    if (specState.room) {
      renderSpecEnded();
    } else {
      renderSpecError("ルームが見つかりません。ルームコードをたしかめてね");
    }
    return;
  }

  if (isRoomExpired(room)) {
    // 失効: 表示を終えるだけで、削除は一切しない
    stopSpectator();
    renderSpecEnded();
    return;
  }

  specState.room = room;
  if (room.gamePhase === "lobby") return renderSpecLobby(room);
  if (room.gamePhase === "in_progress") return renderSpecGame(room);
  if (room.gamePhase === "finished") {
    // 全公開は書き込み確定後のみ。ローカル未確定中は安全盤面のまま
    // （includeMetadataChanges により確定後に再発火する）
    if (hasPendingWrites) return renderSpecGame(room);
    return renderSpecFinish(room);
  }
  renderSpecPending();
}

/* ── 観戦レンダラ（スナップショットごとに #app を丸ごと描き直す）── */

function specHeaderHtml() {
  return `
    <div class="cn-spec-header">
      <span class="material-symbols-rounded" aria-hidden="true">visibility</span>
      <span>みんなにみせる画面</span>
      ${specState.roomId ? `<span class="cn-spec-header__code">${esc(specState.roomId)}</span>` : ""}
    </div>
  `;
}

function specBackButtonHtml(label) {
  return `<button class="btn btn-ghost btn-full mt-lg" id="spec-back-to-top" type="button">${esc(label)}</button>`;
}

function renderSpecLoading() {
  specState.phase = "loading";
  appEl.innerHTML = `
    <section class="card cn-panel">
      ${specHeaderHtml()}
      <div class="cn-spec-wait">
        <div class="spinner"></div>
        <p class="cn-spec-wait__msg">ルームをよみこんでいます</p>
      </div>
    </section>
  `;
}

function renderSpecPending() {
  specState.phase = "pending";
  appEl.innerHTML = `
    <section class="card cn-panel">
      ${specHeaderHtml()}
      <div class="cn-spec-wait">
        <div class="spinner"></div>
        <p class="cn-spec-wait__msg">しんこうをまっています</p>
      </div>
    </section>
  `;
}

function renderSpecEnded() {
  specState.phase = "ended";
  appEl.innerHTML = `
    <section class="card cn-panel">
      ${specHeaderHtml()}
      <div class="cn-spec-wait">
        <span class="material-symbols-rounded cn-spec-wait__icon" aria-hidden="true">info</span>
        <p class="cn-spec-wait__msg">このルームはおわりました</p>
      </div>
      ${specBackButtonHtml("べつのルームをみる")}
    </section>
  `;
}

function renderSpecError(message) {
  specState.phase = "error";
  appEl.innerHTML = `
    <section class="card cn-panel">
      ${specHeaderHtml()}
      <div class="cn-spec-wait">
        <span class="material-symbols-rounded cn-spec-wait__icon" aria-hidden="true">error</span>
        <p class="cn-spec-wait__msg">${esc(message)}</p>
      </div>
      ${specBackButtonHtml("ルームコードをいれなおす")}
    </section>
  `;
}

function renderSpecLobby(room) {
  const players = Array.isArray(room.players) ? room.players : [];
  const playerList = players.map((player) => `
    <li class="cn-player">
      ${playerInfoHtml(room, player)}
    </li>
  `).join("");

  appEl.innerHTML = `
    <section class="card cn-panel">
      ${specHeaderHtml()}
      <div class="cn-spec-wait">
        <div class="spinner"></div>
        <p class="cn-spec-wait__msg">ホストがはじめるのをまっています</p>
      </div>
      <div class="cn-spec-code-box">
        <p class="text-muted">ルームコード</p>
        <p class="cn-room-code">${esc(specState.roomId)}</p>
      </div>
      <h2 class="cn-section-title">参加者</h2>
      <ul class="cn-player-list">${playerList}</ul>
    </section>
  `;
  specState.phase = "lobby";
}

function specTurnBannerHtml(room) {
  const phaseLabel = room.turnPhase === "waiting_hint" ? "ヒント待ち" : "カード選び";
  const actionText = room.turnPhase === "waiting_hint"
    ? "ヒント役がヒントを出します"
    : `探す役がカードを選びます（残り${Number(room.remainingGuesses || 0)}）`;

  return `
    <div class="cn-turn-banner cn-turn-banner--${esc(room.turnTeam)}" aria-live="polite">
      <div>
        <span class="cn-turn-kicker">${esc(phaseLabel)}</span>
        <strong>${esc(turnTitle(room))}</strong>
        <span>${esc(actionText)}</span>
      </div>
    </div>
  `;
}

function specHintHtml(room) {
  // currentHint が null なら必ず空にする（前のヒントを残さない）
  if (room.turnPhase === "guessing" && room.currentHint) {
    return `
      <div class="cn-current-hint">
        <div>
          <span class="text-muted">現在のヒント</span>
          <strong>「${esc(room.currentHint.word)}」${Number(room.currentHint.count)}まい</strong>
          <span class="badge badge-accent">残り${Number(room.remainingGuesses || 0)}</span>
        </div>
      </div>
    `;
  }
  return `<div class="alert alert-info">ヒント役がヒントを考えています。</div>`;
}

// 観戦用の安全なカードデータへ落とす。未公開カードには role を含めない。
// role を落とす最終境界なので、壊れたデータを公開扱いにしないよう revealed は === true で厳密判定する
function toSpecCard(card) {
  const word = card?.word ?? "";
  return card?.revealed === true
    ? { word, revealed: true, role: card.role }
    : { word, revealed: false };
}

function specCardHtml(card) {
  const roleClass = card.revealed === true
    ? `cn-spec-card--${esc(card.role)} cn-spec-card--revealed`
    : "cn-spec-card--hidden";
  const marker = card.revealed === true
    ? `<span class="cn-card-marker">${esc(cardRoleLabel(card.role))}</span>`
    : "";
  return `
    <div class="cn-spec-card ${roleClass}">
      ${marker}
      <span class="cn-card-word">${esc(card.word)}</span>
    </div>
  `;
}

function renderSpecGame(room) {
  const specCards = (Array.isArray(room.cards) ? room.cards : []).map(toSpecCard);
  appEl.innerHTML = `
    <section class="card cn-panel cn-game-panel">
      ${specHeaderHtml()}
      ${specTurnBannerHtml(room)}
      ${renderScoreBoard(room)}
      ${specHintHtml(room)}
      <div class="cn-spec-board" aria-label="単語カード">
        ${specCards.map(specCardHtml).join("")}
      </div>
    </section>
  `;
  specState.phase = "game";
}

// 観戦で未公開カードの role を DOM に出してよいのはこの関数のみ
function renderSpecFinish(room) {
  const result = resultSummary(room);
  const boardHtml = (Array.isArray(room.cards) ? room.cards : []).map((card) => `
    <div class="cn-spec-card cn-spec-card--${esc(card.role)} ${card.revealed === true ? "cn-spec-card--revealed" : ""}">
      <span class="cn-card-marker">${esc(cardRoleLabel(card.role))}</span>
      <span class="cn-card-word">${esc(card.word)}</span>
    </div>
  `).join("");

  appEl.innerHTML = `
    <section class="card cn-panel cn-game-panel">
      ${specHeaderHtml()}
      <div class="cn-result cn-result--${esc(room.winner || "neutral")}">
        <p class="text-muted">結果</p>
        <h1 class="cn-title">${esc(result.title)}</h1>
        <p>${esc(result.detail)}</p>
      </div>
      <div class="cn-spec-board" aria-label="公開された単語カード">
        ${boardHtml}
      </div>
    </section>
  `;
  specState.phase = "finish";
}

/* ════════════════════════════════════════════════
   初期化
   ?watch があった時点で観戦モード確定（値が不正でもプレイヤー画面へは戻さない）
   ════════════════════════════════════════════════ */

const initialParams = new URLSearchParams(window.location.search);
if (initialParams.has("watch")) {
  initSpectatorMode(initialParams.get("watch"));
} else {
  initPlayerMode();
}
