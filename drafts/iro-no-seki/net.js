// いろの席（試作）— 2台をつなぐ
//
// 試作では外へ通信しない（drafts の決まり）。同じパソコンの中の BroadcastChannel だけでつなぐ。
// ウィンドウを2つ開いて、片方でルームを作り、もう片方で参加すると2台モードをためせる。
//
// 本体化では、この部分だけを Realtime Database にかえる想定:
//   iroseki_rooms/{code}/game   … 状態 G。操作は transaction(G => reduce(G, action)) で書く
//   iroseki_rooms/{code}/guest  … こどもがつながっているか（onDisconnect で消す）
// 試作では、メンターの画面が状態の持ち主になり、こどもの操作を受けて配る。
'use strict';

window.IroNet = (() => {
  const CODE_RE = /^[A-Z0-9]{6}$/;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 見まちがえやすい 0 O 1 I は使わない
  const PING_MS = 2000;
  const LOST_MS = 6500;
  const JOIN_WAIT_MS = 1500;

  // 再読み込みしても同じ人として戻れるよう、タブごとの名札を sessionStorage に置く
  const me = (() => {
    try {
      const k = 'iro-no-seki:me';
      const v = sessionStorage.getItem(k) || Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem(k, v);
      return v;
    } catch (_) {
      return Math.random().toString(36).slice(2, 10);
    }
  })();
  let role = 'solo'; // 'solo' | 'host' | 'guest'
  let code = '';
  let bc = null;
  let guestId = '';
  let peerAt = 0;
  let pingTimer = null;
  let hooks = { onState() {}, onAction() {}, onStatus() {}, onEnd() {}, getState: () => null };

  function generateCode() {
    let s = '';
    for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return s;
  }

  // 全角英数字・空白・小文字を直してから形を見る
  function normalizeCode(raw) {
    return String(raw || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
  }

  function send(msg) {
    if (bc) bc.postMessage(Object.assign({ from: me }, msg));
  }

  function connected() {
    return role !== 'solo' && Date.now() - peerAt < LOST_MS;
  }

  function status() {
    return { role, code, connected: connected() };
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      // こどもは、メンターの画面が途切れているあいだ名のりなおす（メンターが再読み込みしたときに戻れるように）
      send({ t: role === 'guest' && !connected() ? 'hello' : 'ping', role });
      hooks.onStatus(status());
    }, PING_MS);
  }
  function stopPing() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
  }

  function close() {
    stopPing();
    if (bc) bc.close();
    bc = null;
    role = 'solo';
    code = '';
    guestId = '';
    peerAt = 0;
  }

  // ── メンター: ルームを作る ──
  // reuse: 再読み込みのあと、同じコードでルームを開きなおすとき
  function host(reuse) {
    close();
    if (typeof BroadcastChannel === 'undefined') return { ok: false, reason: 'この試作は、このブラウザでは2台モードを使えない' };
    code = reuse && CODE_RE.test(reuse) ? reuse : generateCode();
    role = 'host';
    bc = new BroadcastChannel('iro-no-seki:' + code);
    bc.onmessage = (e) => {
      const m = e.data || {};
      if (m.from === me) return;
      if (m.t === 'hello') {
        // 1対1なので、ほかの子がつながっているあいだは入れない
        if (guestId && guestId !== m.from && connected()) {
          send({ t: 'full', to: m.from });
          return;
        }
        guestId = m.from;
        peerAt = Date.now();
        send({ t: 'state', to: guestId, G: hooks.getState() });
        hooks.onStatus(status());
        return;
      }
      if (m.from !== guestId) return;
      peerAt = Date.now();
      if (m.t === 'act') hooks.onAction(m.a);
      if (m.t === 'bye') {
        peerAt = 0;
        guestId = '';
      }
      hooks.onStatus(status());
    };
    startPing();
    hooks.onStatus(status());
    return { ok: true, code };
  }

  // メンターの状態が変わったら、こどもへ配る
  function publish(G) {
    if (role === 'host' && guestId) send({ t: 'state', to: guestId, G });
  }

  // ── こども: ルームに参加する ──
  function join(raw) {
    return new Promise((resolve) => {
      const c = normalizeCode(raw);
      if (!CODE_RE.test(c)) {
        resolve({ ok: false, reason: /[^\x00-\x7F]/.test(c)
          ? 'ひらがなが入っているよ。キーボードを英字に切りかえてから打ってね（「英数」キーなど）'
          : 'ルームコードは6文字だよ' });
        return;
      }
      close();
      if (typeof BroadcastChannel === 'undefined') {
        resolve({ ok: false, reason: 'この試作は、このブラウザでは2台モードを使えない' });
        return;
      }
      bc = new BroadcastChannel('iro-no-seki:' + c);
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        close();
        resolve({ ok: false, reason: 'ルームが見つからない。コードをたしかめてね' });
      }, JOIN_WAIT_MS);
      bc.onmessage = (e) => {
        const m = e.data || {};
        if (m.from === me || (m.to && m.to !== me)) return;
        if (m.t === 'full' && !settled) {
          settled = true;
          clearTimeout(timer);
          close();
          resolve({ ok: false, reason: 'このルームには、もうほかの人が入っている' });
          return;
        }
        if (m.t === 'state') {
          peerAt = Date.now();
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            role = 'guest';
            code = c;
            startPing();
            resolve({ ok: true, code: c });
          }
          hooks.onState(m.G);
          hooks.onStatus(status());
          return;
        }
        if (role !== 'guest') return;
        if (m.t === 'end') {
          // メンターがルームを閉じた
          close();
          hooks.onEnd();
          return;
        }
        peerAt = Date.now();
        if (m.t === 'bye') peerAt = 0;
        hooks.onStatus(status());
      };
      send({ t: 'hello' });
    });
  }

  // こどもの操作は、メンターの画面へ送る
  function sendAction(a) {
    if (role === 'guest') send({ t: 'act', a });
  }

  // メンターがやめるとルームを閉じる（end）。こどもがやめるときは bye
  function leave() {
    if (role !== 'solo') send({ t: role === 'host' ? 'end' : 'bye' });
    close();
    hooks.onStatus(status());
  }

  window.addEventListener('pagehide', () => {
    if (role !== 'solo') send({ t: 'bye' });
  });

  return {
    CODE_RE,
    normalizeCode,
    setHooks: (h) => { hooks = Object.assign(hooks, h); },
    host,
    join,
    publish,
    sendAction,
    leave,
    status,
    get role() { return role; },
  };
})();
