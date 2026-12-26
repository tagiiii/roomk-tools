// 英語いろならべ — 2台をつなぐ（Realtime Database）
//
// 1台（画面共有）で使うときは Firebase につながない。ルームを作る・参加するときにはじめてつなぐ。
//
// eigoironarabe_rooms/{code}
//   status: 'playing'
//   hostUid / hostConnected / hostDisconnectedAt  … メンター。切れたら onDisconnect で false と時刻
//   guest: { uid }                                … こども（1対1なので1人だけ）。切れたら onDisconnect で消す
//   game: G                                       … 遊びの状態。2人とも transaction(G => reduce(G, action)) で変える
//   createdAt
//
// ルームを消すのは、メンターの「つなぐのをやめる」・メンターが切れて2分たったとき（こどもの画面・
// 戻ってきたメンターの画面・次に参加しようとした人が消す）・週1回の掃除（scripts/rooms-sweep.mjs）。
'use strict';

window.IroNet = (() => {
  const NS = 'eigoironarabe_rooms';
  const ORPHAN_TTL_MS = 2 * 60 * 1000;
  const CODE_RE = /^[A-Z0-9]{6}$/;
  const Game = window.IroGame;

  let fb = null; // { authReady, db }
  let uid = '';
  let role = 'solo'; // 'solo' | 'host' | 'guest'
  let code = '';
  let roomRef = null;
  let room = null; // 最後に届いたルーム（game 以外）
  let orphanTimer = null;
  let orphanAt = 0;
  let stopConnectionWatch = null;
  let checkSeat = null; // つながっているのに、ルームの上では切断・不在なら直す
  let hooks = { onState() {}, onStatus() {}, onEnd() {} };

  // ── つなぐ準備（はじめてルームを作る・参加するときだけ）──
  async function ready() {
    if (!fb) fb = window.RoomkRTDB.initFirebase(window.firebase);
    const cred = await fb.authReady;
    uid = (cred && cred.user && cred.user.uid) || (window.firebase.auth().currentUser || {}).uid || '';
    if (!uid) throw new Error('auth');
    return fb.db;
  }

  // 送ったあとで通信が切れたら、やりなおす（届いていたかは、transaction の中で自分の書き込みかを見て決める）
  async function transactRetry(ref, update) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await ref.transaction(update);
      } catch (error) {
        if (!error || error.message !== 'disconnect' || attempt >= 3) throw error;
      }
    }
  }

  // RTDB に書ける形にする（undefined を落とす）
  const plain = (G) => JSON.parse(JSON.stringify(G));

  // 全角英数字・空白・小文字を直してから形を見る
  function normalizeCode(raw) {
    return String(raw || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
  }
  function codeError(c) {
    if (CODE_RE.test(c)) return '';
    return /[^\x00-\x7F]/.test(c)
      ? 'ひらがなが入っているよ。キーボードを英字に切りかえてから打ってね（「英数」キーなど）'
      : 'ルームコードは6文字だよ';
  }

  const isExpired = (r) => window.RoomkRTDB.isRoomExpired(r, ORPHAN_TTL_MS) || (!!r && !r.status);

  function peerConnected() {
    if (!room) return false;
    return role === 'host' ? !!room.guest : room.hostConnected !== false;
  }
  function status() {
    // hostAway: こどもの画面で、メンターの画面が切れている（ルームが届いてから）
    return { role, code, connected: role !== 'solo' && peerConnected(), hostAway: role === 'guest' && !!room && room.hostConnected === false };
  }

  // ── ルームを見る ──
  function reserveDisconnect(ref, who) {
    if (who === 'guest') return ref.child('guest').onDisconnect().remove();
    return ref.onDisconnect().update({
      hostConnected: false,
      hostDisconnectedAt: window.firebase.database.ServerValue.TIMESTAMP,
    });
  }

  function watch() {
    const ref = roomRef;
    const who = role;
    const connected = fb.db.ref('.info/connected');
    let online = true;
    let interrupted = false;
    let generation = 0;
    let retryTimer = null;
    async function restore() {
      const turn = ++generation;
      clearTimeout(retryTimer);
      retryTimer = null;
      const current = () => roomRef === ref && generation === turn;
      try {
        // 切断予約は一度で消える。退室済み・期限切れ・別の人の席は復元しない。
        const result = await ref.transaction((cur) => {
          if (!current()) return undefined;
          if (cur === null) return null; // 手元に値がないだけなら、サーバーの値でもう一度呼ばれる（やめると、続いているルームから出てしまう）
          // 手元の値は、切れる前の古いままのことがある（メンターの切れた時刻も、サーバーは遅れて気づくので、手元のほうが早い）。
          // 期限切れに見えたら、消す形で送って、サーバーの値で確かめる（ちがっていれば呼び直される。本当に期限切れなら、ルームが消えて終わる）
          if (isExpired(cur)) return null;
          if (who === 'host') {
            if (cur.hostUid !== uid) return undefined;
            return { ...cur, hostConnected: true, hostDisconnectedAt: null };
          }
          if (cur.guest && cur.guest.uid !== uid) return undefined;
          return { ...cur, guest: { uid } };
        }, undefined, false);
        if (!current()) return;
        if (!result.committed || !result.snapshot.exists()) { end(true); return; }
        await reserveDisconnect(ref, who);
      } catch (error) {
        if (current() && error.message !== 'disconnect') hooks.onError?.();
      }
    }
    const onConnection = (snap) => {
      online = !!snap.val();
      if (!online) { generation++; interrupted = true; return; }
      if (!interrupted) return; // 初回は作成・参加時に登録済み
      interrupted = false;
      restore();
    };
    // 読み直したあとに、前の接続の切断がサーバーに遅れて届くと、つながったまま「切断」になる
    // （メンターなら、いるのに2分後にルームが消える）。少し待っても直っていなければ、席を戻す
    checkSeat = () => {
      const gone = () => !!room && (who === 'host' ? room.hostConnected === false : !room.guest);
      if (!online || retryTimer || !gone()) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (roomRef === ref && online && gone()) restore();
      }, 1000);
    };
    stopConnectionWatch = () => {
      generation++;
      clearTimeout(retryTimer);
      checkSeat = null;
      connected.off('value', onConnection);
    };
    connected.on('value', onConnection);
    roomRef.on('value', onRoom, () => end(true));
  }
  function onRoom(snap) {
    const r = snap.val();
    if (!r || !r.status) {
      // ルームが消えた（メンターがやめた・期限切れで消された）
      end(true);
      return;
    }
    if (role === 'guest' && r.guest && r.guest.uid !== uid) {
      // 1対1の席を、ほかの人が使っている（こちらが切れているあいだに入れかわった）
      end(true);
      return;
    }
    room = { hostConnected: r.hostConnected, hostDisconnectedAt: r.hostDisconnectedAt, guest: r.guest || null };
    if (checkSeat) checkSeat();
    if (role === 'guest') armOrphanTimer(r);
    if (r.game) hooks.onState(Game.normalize(r.game));
    hooks.onStatus(status());
  }

  // メンターが切れたら、2分たったところで消す。切れた時刻が変わったら仕掛けなおす
  function armOrphanTimer(r) {
    const at = r.hostConnected === false ? Number(r.hostDisconnectedAt) || 0 : 0;
    if (at === orphanAt) return;
    clearOrphanTimer();
    orphanAt = at;
    if (!at) return;
    const wait = Math.max(0, at + ORPHAN_TTL_MS - window.RoomkRTDB.now()) + 500;
    orphanTimer = setTimeout(async () => {
      orphanTimer = null;
      const ref = roomRef;
      if (!ref) return;
      try {
        // 期限をたしかめなおしてから消す（そのあいだにメンターが戻っていれば消さない）。
        // 手元には反映しない（圏外のあいだに手元の時計だけで期限が来たとき、続いているルームを「終わった」と見ないため）
        await ref.transaction((cur) => (cur && isExpired(cur) ? null : undefined), undefined, false);
      } catch (_) { /* 消せなくても、週1回の掃除で消える */ }
    }, wait);
  }
  function clearOrphanTimer() {
    if (orphanTimer) clearTimeout(orphanTimer);
    orphanTimer = null;
    orphanAt = 0;
  }

  // つなぐのをやめる（自分の側だけ片づける）。notify: 「つながりが終わった」と知らせるか
  function end(notify) {
    const was = role;
    if (stopConnectionWatch) stopConnectionWatch();
    stopConnectionWatch = null;
    if (roomRef) {
      roomRef.off('value', onRoom);
      window.RoomkRTDB.cancelRoomOnDisconnect(roomRef);
    }
    clearOrphanTimer();
    roomRef = null;
    room = null;
    role = 'solo';
    code = '';
    hooks.onStatus(status());
    if (was !== 'solo' && notify) hooks.onEnd(was);
  }

  // ── メンター: ルームを作る ──
  // current: いまの遊びの状態を返す関数。reuse: 再読み込みのあと、同じコードのルームに戻るとき
  async function host(current, reuse) {
    let sent = null; // ルームを作るときに書いた遊びの状態
    try {
      const db = await ready();
      const tries = reuse ? [reuse] : Array.from({ length: 5 }, () => window.RoomkRTDB.generateRoomCode(6));
      for (const c of tries) {
        const ref = db.ref(NS + '/' + c);
        let resumed = false;
        const { committed, snapshot } = await transactRetry(ref, (cur) => {
          if (cur && cur.hostUid === uid && !isExpired(cur)) {
            // 自分のルーム（作成の送信後に切れた・再読み込みで戻った）
            resumed = true;
            if (reuse) sent = null; // 戻ったときは、ルームにある状態が正しい
            return Object.assign({}, cur, { hostConnected: true, hostDisconnectedAt: null });
          }
          if (cur && !isExpired(cur)) return undefined; // ほかの人のルーム
          sent = current();
          return {
            status: 'playing',
            hostUid: uid,
            hostConnected: true,
            createdAt: window.firebase.database.ServerValue.TIMESTAMP,
            game: plain(sent),
          };
        });
        if (!committed) continue;
        reserveDisconnect(ref, 'host').catch(() => {}); // 返事は待たない（届く前に切れると、もう来ない。つながったとき watch が張り直す）
        role = 'host';
        code = c;
        roomRef = ref;
        const r = snapshot.val();
        room = { hostConnected: true, guest: (r && r.guest) || null };
        // つながるまでのあいだに段階や遊び方を選んでいたら、それをルームの状態にする
        if (sent && current() !== sent) ref.child('game').set(plain(current())).catch(() => hooks.onError());
        watch();
        return { ok: true, code: c, resumed };
      }
      return { ok: false, reason: reuse ? 'ルームにもどれなかった' : 'ルームを作れなかった。もう一度ためしてね' };
    } catch (_) {
      return { ok: false, reason: 'つなげなかった。通信をたしかめて、もう一度ためしてね' };
    }
  }

  // ── こども: ルームに参加する ──
  async function join(raw) {
    const c = normalizeCode(raw);
    const bad = codeError(c);
    if (bad) return { ok: false, reason: bad };
    try {
      const db = await ready();
      const ref = db.ref(NS + '/' + c);
      // 先に購読して、transaction の中の null を「ルームがない」として扱えるようにする
      let why = '';
      let warm = null;
      await new Promise((resolve, reject) => {
        warm = () => resolve();
        ref.on('value', warm, reject);
      });
      let result;
      try {
        result = await transactRetry(ref, (cur) => {
          why = '';
          if (!cur || !cur.status) { why = 'none'; return undefined; }
          if (isExpired(cur)) { why = 'expired'; return null; }
          if (cur.guest && cur.guest.uid !== uid) { why = 'full'; return undefined; }
          return Object.assign({}, cur, { guest: { uid } });
        });
      } finally {
        ref.off('value', warm);
      }
      if (!result.committed || why === 'expired') {
        return { ok: false, reason: why === 'full' ? 'このルームには、もうほかの人が入っている' : 'ルームが見つからない。コードをたしかめてね' };
      }
      reserveDisconnect(ref, 'guest').catch(() => {}); // ホストと同じ
      role = 'guest';
      code = c;
      roomRef = ref;
      room = null;
      watch();
      return { ok: true, code: c };
    } catch (_) {
      return { ok: false, reason: 'つなげなかった。通信をたしかめて、もう一度ためしてね' };
    }
  }

  // ── 操作: 2人とも、同じ状態に transaction で reduce をかける ──
  function act(a) {
    if (!roomRef) return;
    roomRef.child('game').transaction((cur) => {
      if (!cur) return undefined;
      return plain(Game.reduce(Game.normalize(cur), a));
    }).catch(() => hooks.onError && hooks.onError());
  }

  // 自分の席だけを消す（切れているあいだに、別の端末が席に着いていることがある）。
  // 送ったあとに切れると捨てられるので、もう一度だけ送る（同じルームに入り直していたら、その席を消さないように、送らない）
  async function leaveSeat(ref) {
    const drop = () => ref.child('guest').transaction((seat) => (seat && seat.uid !== uid ? undefined : null), undefined, false);
    await drop().catch(() => (roomRef && roomRef.key === ref.key ? null : drop()));
  }

  // メンターがやめるとルームを消す。こどもがやめるときは自分の席だけ空ける
  async function leave() {
    const ref = roomRef;
    const was = role;
    end(false);
    if (!ref) return;
    try {
      // 消す前に切断の予約を取り消す（残ると、消したあとに切れたとき部分だけのルームができる）
      const done = window.RoomkRTDB.cancelRoomOnDisconnect(ref);
      if (was === 'host') { await done; await ref.remove(); }
      else await leaveSeat(ref); // 待たずに、いま頼む。画面はもう1人の遊びにもどっていて、このあと入り直すと、あとから届いた分がその席を消す
    } catch (_) { /* 消せなくても、期限切れか週1回の掃除で消える */ }
  }

  return {
    CODE_RE,
    normalizeCode,
    setHooks: (h) => { hooks = Object.assign(hooks, h); },
    host,
    join,
    act,
    leave,
    status,
    get role() { return role; },
  };
})();
