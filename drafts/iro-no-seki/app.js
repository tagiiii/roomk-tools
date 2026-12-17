// いろの席（試作）— 段階1・画面共有モードと2台モード
// 遊びの状態 G は game.js の reduce でだけ変える。2台モードでは net.js が G をそろえる。
// DOM には textContent だけで文字を入れる（innerHTML を使わない）
'use strict';

(() => {
  const D = window.IroData;
  const Game = window.IroGame;
  const Net = window.IroNet;
  const $ = (id) => document.getElementById(id);
  const SEAT_ORDER = Game.SEAT_ORDER;

  // ── 小道具 ──
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function icon(name, cls) {
    const s = el('span', 'material-symbols-rounded' + (cls ? ' ' + cls : ''), name);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  // カード。seat を渡すと色と印がつく。seat なしは色のないカード
  function cardEl(main, sub, seat, tag = 'button') {
    const c = el(tag, 'is-card ' + (seat ? 'is-c-' + seat : 'is-card--plain'));
    if (tag === 'button') c.type = 'button';
    if (seat) c.appendChild(icon(D.SEATS[seat].icon, 'is-card__icon'));
    c.appendChild(el('span', 'is-card__en', main));
    if (sub) c.appendChild(el('span', 'is-card__ja', sub));
    return c;
  }
  const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const englishSentence = (words) => capitalize(words.join(' ')) + '.';

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  // ── 遊びの状態 ──
  let G = Game.initial();
  let pendingRender = false;
  let dragging = false;

  // 操作を1つ行う。こどもの画面ではメンターの画面へ送り、届いた状態で描き直す
  function dispatch(a) {
    if (Net.role === 'guest') {
      Net.sendAction(a);
      return;
    }
    apply(Game.reduce(G, a));
  }
  function apply(next) {
    const prev = G;
    G = next;
    if (Net.role === 'host') Net.publish(G);
    save();
    render(prev);
  }

  // 再接続用の記録（sessionStorage）。メンターはルームのコードと遊びの状態、こどもはコードだけ
  const SAVE_KEY = 'iro-no-seki:room';
  function save() {
    try {
      const st = Net.status();
      if (st.role === 'solo') sessionStorage.removeItem(SAVE_KEY);
      else sessionStorage.setItem(SAVE_KEY, JSON.stringify({ role: st.role, code: st.code, G: st.role === 'host' ? G : undefined }));
    } catch (_) { /* 記録できなくても遊べる */ }
  }
  function loadSaved() {
    try {
      return JSON.parse(sessionStorage.getItem(SAVE_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  // ── 押す・動かすの共通処理 ──
  // カードはドラッグして離すと onDrop(落とした先の [data-drop] 要素)。
  // マウス・指で押しただけでは何もしない。キーボード（Enter・Space）だけ onTap で選べる
  function attachPointer(target, { onTap, onDrop, accept = () => true }) {
    let start = null;
    let ghost = null;
    let over = null;
    let suppressClick = false;

    const clearOver = () => {
      if (over) over.classList.remove('is-target');
      over = null;
    };
    const dropAt = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      const d = hit ? hit.closest('[data-drop]') : null;
      return d && d !== target && accept(d) ? d : null;
    };

    target.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      // 指がカードの外へ出ても、動きをこのカードで受けとる
      try { target.setPointerCapture(e.pointerId); } catch (_) { /* 取れなくても押すことはできる */ }
    });
    target.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      if (!ghost) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
        const r = target.getBoundingClientRect();
        ghost = target.cloneNode(true);
        ghost.classList.add('is-ghost');
        ghost.style.width = r.width + 'px';
        ghost.dataset.ox = String(start.x - r.left);
        ghost.dataset.oy = String(start.y - r.top);
        document.body.appendChild(ghost);
        target.classList.add('is-dragging');
        dragging = true;
      }
      ghost.style.left = e.clientX - Number(ghost.dataset.ox) + 'px';
      ghost.style.top = e.clientY - Number(ghost.dataset.oy) + 'px';
      const d = dropAt(e.clientX, e.clientY);
      if (d !== over) {
        clearOver();
        over = d;
        if (over) over.classList.add('is-target');
      }
    });
    const end = (e, cancelled) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (!ghost) return;
      ghost.remove();
      ghost = null;
      target.classList.remove('is-dragging');
      suppressClick = true;
      const d = cancelled ? null : dropAt(e.clientX, e.clientY);
      clearOver();
      dragging = false;
      if (d) onDrop(d);
      // 運んでいるあいだに相手の操作が届いていたら、ここで描き直す
      if (pendingRender) render(null);
    };
    target.addEventListener('pointerup', (e) => end(e, false));
    target.addEventListener('pointercancel', (e) => end(e, true));
    target.addEventListener('click', (e) => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      if (e.detail === 0) onTap(); // キーボードで押したときだけ
    });
  }

  // キーボード: カードを選んでから、箱・席・置き場で Enter
  let selected = null; // { scr, id }
  function keyTarget(node, onEnter) {
    node.tabIndex = 0;
    node.addEventListener('keydown', (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== node || !selected) return;
      e.preventDefault();
      // 置いたあとは描き直しでこの要素が消えるので、先に画面と行き先を控える
      const id = selected.id;
      const scr = node.closest('.is-screen');
      const key = node.dataset.drop;
      selected = null;
      onEnter(id);
      const again = key && scr ? scr.querySelector('[data-drop="' + key + '"]') : null;
      if (again) again.focus();
    });
  }

  // ── 描く ──
  const SCREENS = { top: 'screen-top', sort: 'screen-sort', order: 'screen-order', henteko: 'screen-henteko' };
  let shownScreen = '';
  const drawn = { sort: '', order: '', henteko: '' }; // 描いた状態。同じなら描き直さない（動きを止めないため）

  function render(prev) {
    if (dragging) {
      pendingRender = true;
      return;
    }
    pendingRender = false;
    if (G.screen !== shownScreen) {
      Object.values(SCREENS).forEach((id) => $(id).classList.remove('active'));
      $(SCREENS[G.screen]).classList.add('active');
      if (shownScreen) window.scrollTo(0, 0);
      shownScreen = G.screen;
      selected = null;
      closePicker();
    }
    $('optJa').checked = G.optJa;
    document.body.classList.toggle('is-hide-ja', !G.optJa);
    renderConnect();
    if (G.screen === 'sort') renderSort();
    if (G.screen === 'order') renderOrder(prev);
    if (G.screen === 'henteko') renderHenteko();
  }

  // ── トップ ──
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.go(G, b.dataset.go))));
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.go(G, 'top'))));
  $('optJa').addEventListener('change', () => dispatch(Game.act.ja($('optJa').checked)));

  // ── しわけ箱 ──
  function renderSort() {
    const s = G.sort;
    const key = JSON.stringify([s, G.optJa, selected]);
    if (key === drawn.sort) return;
    drawn.sort = key;

    const makeCard = (w) => {
      const word = D.SORT_WORDS[w];
      const c = cardEl(word.en, word.ja, s.ok[w] ? word.seat : null);
      if (s.ok[w]) c.classList.add('is-ok');
      const isSel = selected && selected.scr === 'sort' && selected.id === w;
      if (isSel) c.classList.add('is-selected');
      c.setAttribute('aria-pressed', String(!!isSel));
      attachPointer(c, {
        onTap: () => {
          selected = isSel ? null : { scr: 'sort', id: w };
          renderSort();
        },
        onDrop: (d) => dispatch(Game.act.sortMove(G, w, d.dataset.drop === 'tray' ? '' : d.dataset.drop)),
      });
      return c;
    };

    const tray = $('sortTray');
    tray.textContent = '';
    s.words.forEach((w) => { if (!s.placed[w]) tray.appendChild(makeCard(w)); });
    if (!tray.children.length) tray.appendChild(el('p', 'is-note', 'ぜんぶ箱に入った。「たしかめる」を押してみよう。'));

    const boxes = $('sortBoxes');
    boxes.textContent = '';
    ['who', 'do', 'what', 'how'].forEach((seat) => {
      const info = D.SEATS[seat];
      const box = el('div', 'is-box is-c-' + seat);
      box.dataset.drop = seat;
      box.setAttribute('role', 'button');
      box.setAttribute('aria-label', info.kind + 'の箱');
      const head = el('div', 'is-box__head');
      head.appendChild(icon(info.icon));
      head.appendChild(el('span', null, info.kind));
      head.appendChild(el('small', null, '「' + info.label + '」の席'));
      box.appendChild(head);
      s.words.forEach((w) => { if (s.placed[w] === seat) box.appendChild(makeCard(w)); });
      keyTarget(box, (w) => dispatch(Game.act.sortMove(G, w, seat)));
      boxes.appendChild(box);
    });
    $('sortMsg').textContent = s.msg;
  }
  keyTarget($('sortTray'), (w) => dispatch(Game.act.sortMove(G, w, '')));
  $('btnSortCheck').addEventListener('click', () => dispatch(Game.act.sortCheck(G)));
  $('btnSortReset').addEventListener('click', () => dispatch(Game.act.sortNew()));

  // ── ならべる ──
  const NOTES = {
    easy: 'カードと席に色がつく。使うカードだけが出る。',
    normal: '色なし。まぎれカードが1枚まざる。ときどき「いつ・どこ」つきの長い文。',
    hard: '色なし・カードの日本語なし・席は番号だけ。まぎれカード2枚。長い文。制限時間60秒。',
  };
  const STAR_COLORS = ['var(--is-who)', 'var(--is-do)', 'var(--is-what)', 'var(--is-how)'];
  const jaWord = (o, r) => o.words[r].ja + (r === 'who' ? 'が' : r === 'what' ? 'を' : '');
  const jaRoles = (o) => (o.words.when ? ['who', 'when', 'what', 'do'] : ['who', 'what', 'do']);

  function renderOrder(prev) {
    const o = G.order;
    const lv = Game.LEVELS[G.level];
    paintTimer(false);
    const key = JSON.stringify([o, G.level, G.optJa, selected, Net.role]);
    if (key === drawn.order) return;
    drawn.order = key;

    const scr = $('screen-order');
    scr.classList.toggle('is-done', o.done);
    scr.classList.toggle('is-timeup', o.timedOut);
    scr.classList.toggle('is-nocolor', !lv.color);
    scr.classList.toggle('is-noja', !lv.ja);
    document.querySelectorAll('#levelSeg [data-level]').forEach((b) => {
      const on = b.dataset.level === G.level;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('levelNote').textContent = NOTES[G.level];

    const ja = $('orderJa');
    ja.textContent = '';
    jaRoles(o).forEach((r) => ja.appendChild(el('span', 'is-jachip is-c-' + r, jaWord(o, r))));

    const makeCard = (n, seatIdx) => {
      const c = o.cards[n];
      const node = cardEl(c.en, c.ja, c.colorRole);
      if (seatIdx !== undefined) node.style.setProperty('--i', String(seatIdx));
      if (o.done) {
        node.disabled = true;
        return node;
      }
      const isSel = selected && selected.scr === 'order' && selected.id === n;
      if (isSel) node.classList.add('is-selected');
      node.setAttribute('aria-pressed', String(!!isSel));
      attachPointer(node, {
        onTap: () => {
          selected = isSel ? null : { scr: 'order', id: n };
          drawn.order = '';
          renderOrder(null);
        },
        onDrop: (d) => dispatch(Game.act.orderMove(G, n, d.dataset.drop === 'tray' ? 'tray' : Number(d.dataset.drop.split(':')[1]))),
      });
      return node;
    };

    const row = $('orderSeats');
    row.textContent = '';
    row.style.setProperty('--n', String(o.roles.length));
    o.roles.forEach((r, k) => {
      const col = el('div', 'is-seatcol');
      col.appendChild(el('span', 'is-seat-tag is-c-' + r, lv.seatName ? (k + 1) + ' ' + D.SEATS[r].label : String(k + 1)));
      const seat = el('div', 'is-seat is-c-' + r);
      seat.dataset.drop = 'seat:' + k;
      seat.setAttribute('aria-label', (k + 1) + '番目の席');
      if (o.seats[k] >= 0) seat.appendChild(makeCard(o.seats[k], k));
      if (!o.done) keyTarget(seat, (n) => dispatch(Game.act.orderMove(G, n, k)));
      col.appendChild(seat);
      row.appendChild(col);
    });

    const tr = $('orderTray');
    tr.textContent = '';
    o.tray.forEach((n) => tr.appendChild(makeCard(n)));
    tr.hidden = o.done;

    $('orderClear').hidden = !o.done;
    const btn = $('btnOrderNext');
    btn.textContent = o.done ? 'つぎの文' : 'ほかの文にする';
    btn.className = 'btn ' + (o.done ? 'btn-primary btn-lg' : 'btn-secondary');

    if (o.done) {
      const sentence = englishSentence(o.roles.map((r) => o.words[r].en));
      $('orderSentence').textContent = sentence;
      $('orderMeaning').textContent = jaRoles(o).map((r) => jaWord(o, r)).join(' ');
      const title = $('orderClearTitle');
      title.textContent = '';
      title.appendChild(icon(o.timedOut ? 'hourglass_bottom' : 'celebration'));
      title.appendChild(document.createTextNode(o.timedOut ? '時間になった。こうならぶよ' : 'できた！'));
      // いまできたときだけ、星を出して読み上げる（2台とも同じときに動く）
      const justDone = !prev || !(prev.order.seq === o.seq && prev.order.done);
      const burst = $('orderBurst');
      burst.textContent = '';
      if (justDone) {
        $('orderLive').textContent = (o.timedOut ? '時間になった。' : 'できた！ ') + sentence;
        if (!o.timedOut) {
          for (let k = 0; k < 18; k++) {
            const ang = (Math.PI * 2 * k) / 18 + Math.random() * 0.3;
            const rad = 90 + Math.random() * 90;
            const star = icon(k % 3 === 0 ? 'favorite' : 'star', 'is-star');
            star.style.setProperty('--dx', Math.round(Math.cos(ang) * rad * 1.6) + 'px');
            star.style.setProperty('--dy', Math.round(Math.sin(ang) * rad) + 'px');
            star.style.setProperty('--d', Math.round(Math.random() * 120) + 'ms');
            star.style.color = STAR_COLORS[k % STAR_COLORS.length];
            burst.appendChild(star);
          }
        }
        if (prev) btn.focus({ preventScroll: true });
      }
    } else {
      $('orderLive').textContent = '';
    }
  }
  keyTarget($('orderTray'), (n) => dispatch(Game.act.orderMove(G, n, 'tray')));
  document.querySelectorAll('#levelSeg [data-level]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.level(G, b.dataset.level))));
  $('btnOrderNext').addEventListener('click', () => dispatch(Game.act.orderNew(G)));

  // 制限時間。残りは deadline から各画面で数える。0 になったらメンターの画面が「時間切れ」を送る
  // canTimeUp: 時間切れを送ってよいか（描いている途中では送らない。送ると描き直しが入れ子になる）
  function paintTimer(canTimeUp) {
    const o = G.order;
    const show = G.screen === 'order' && o.deadline > 0 && !o.done;
    $('orderTimer').hidden = !show;
    if (!show) return;
    const total = Game.LEVELS[o.level].time * 1000;
    const left = Math.max(0, o.deadline - Date.now());
    $('orderTimerFill').style.width = (left / total) * 100 + '%';
    $('orderTimerText').textContent = 'のこり ' + Math.ceil(left / 1000) + '秒';
    if (canTimeUp && left <= 0 && Net.role !== 'guest' && !dragging) dispatch(Game.act.orderTimeUp(G));
  }
  setInterval(() => { if (G.screen === 'order') paintTimer(true); }, 250);

  // ── へんてこ文 ──
  const HK_LISTS = { who: D.SUBJECTS, do: D.VERBS, what: D.OBJECTS };
  let pickerSeat = null;
  let returnFocus = null;

  function renderHenteko() {
    const h = G.hk;
    const key = JSON.stringify([h, G.optJa]);
    if (key === drawn.henteko) return;
    drawn.henteko = key;

    const wrap = $('hkSeats');
    wrap.textContent = '';
    SEAT_ORDER.forEach((seat) => {
      const info = D.SEATS[seat];
      const box = el('div', 'is-hk__seat is-c-' + seat);
      const label = el('div', 'is-hk__label');
      label.appendChild(icon(info.icon));
      label.appendChild(el('span', null, info.label));
      box.appendChild(label);

      const slot = el('div', 'is-hk__slot');
      const idx = h.picks[seat];
      if (idx < 0) slot.appendChild(el('div', 'is-empty'));
      else if (!h.revealed) {
        const f = el('div', 'is-facedown');
        f.appendChild(el('span', null, '伏せてある'));
        slot.appendChild(f);
      } else {
        const w = HK_LISTS[seat][idx];
        slot.appendChild(cardEl(w.en, w.ja, seat, 'div'));
      }
      box.appendChild(slot);

      if (!h.revealed) {
        const btns = el('div', 'is-hk__btns');
        const bPick = el('button', 'btn btn-secondary btn-sm', '選ぶ');
        bPick.type = 'button';
        bPick.addEventListener('click', () => openPicker(seat, bPick));
        const bAuto = el('button', 'btn btn-secondary btn-sm', 'おまかせ');
        bAuto.type = 'button';
        bAuto.addEventListener('click', () => dispatch(Game.act.hkSet(G, seat, Math.floor(Math.random() * HK_LISTS[seat].length))));
        btns.appendChild(bPick);
        btns.appendChild(bAuto);
        box.appendChild(btns);
      }
      wrap.appendChild(box);
    });

    const ready = SEAT_ORDER.every((s) => h.picks[s] >= 0);
    $('btnHkReveal').disabled = !ready || h.revealed;
    $('hkResult').hidden = !h.revealed;
    if (h.revealed) {
      const w = (s) => HK_LISTS[s][h.picks[s]];
      $('hkSentence').textContent = englishSentence(SEAT_ORDER.map((s) => w(s).en));
      $('hkMeaning').textContent = w('who').ja + 'が ' + w('what').ja + 'を ' + w('do').ja;
    }
  }

  function openPicker(seat, from) {
    pickerSeat = seat;
    returnFocus = from;
    $('hkPickerTitle').textContent = '「' + D.SEATS[seat].label + '」の席に置くカード';
    const grid = $('hkPickerGrid');
    grid.textContent = '';
    HK_LISTS[seat].forEach((w, idx) => {
      const c = cardEl(w.en, w.ja, seat);
      c.addEventListener('click', () => {
        closePicker();
        dispatch(Game.act.hkSet(G, seat, idx));
      });
      grid.appendChild(c);
    });
    $('hkPicker').hidden = false;
    const first = grid.querySelector('button');
    if (first) first.focus();
  }
  function closePicker() {
    if ($('hkPicker').hidden) return;
    $('hkPicker').hidden = true;
    pickerSeat = null;
    if (returnFocus && document.body.contains(returnFocus)) returnFocus.focus();
    returnFocus = null;
  }
  $('btnPickerClose').addEventListener('click', closePicker);
  $('hkPicker').addEventListener('click', (e) => { if (e.target === $('hkPicker')) closePicker(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pickerSeat) closePicker(); });
  $('btnHkReveal').addEventListener('click', () => dispatch(Game.act.hkReveal(G)));
  $('btnHkAgain').addEventListener('click', () => dispatch(Game.act.hkNew()));

  // ── 2台でつなぐ ──
  let joinOpen = false;
  const roomLink = (code) => location.origin + location.pathname + '?room=' + code;

  function renderConnect() {
    const st = Net.status();
    document.body.dataset.role = st.role;
    $('connectSolo').hidden = st.role !== 'solo' || joinOpen;
    $('connectJoin').hidden = st.role !== 'solo' || !joinOpen;
    $('connectHost').hidden = st.role !== 'host';
    if (st.role === 'host') {
      $('hostCode').textContent = st.code;
      $('hostWait').textContent = st.connected
        ? 'こどもの画面とつながっている。遊び方を選ぶと、こどもの画面も同じになる。'
        : 'こどもが参加するのを待っている。コードかリンクをチャットで送ってね。';
    }
    const bar = $('roomBar');
    bar.hidden = st.role === 'solo';
    if (st.role !== 'solo') {
      const who = st.role === 'host' ? 'メンター' : 'こども';
      const peer = st.role === 'host' ? 'こども' : 'メンター';
      $('roomBarText').textContent = 'ルーム ' + st.code + '　あなたは' + who + '　' + peer + 'の画面：' + (st.connected ? 'つながっている' : 'つながっていない');
      $('roomBarIcon').textContent = st.connected ? 'link' : 'link_off';
      bar.classList.toggle('is-lost', !st.connected);
    }
  }

  Net.setHooks({
    getState: () => G,
    onAction: (a) => apply(Game.reduce(G, a)), // メンター: こどもの操作を受けとる
    onState: (next) => {                        // こども: メンターの状態を受けとる
      const prev = G;
      G = Game.normalize(next);
      render(prev);
    },
    onStatus: () => renderConnect(),
    onEnd: () => {                              // こども: メンターがルームを閉じた
      const prev = G;
      G = Game.initial();
      save();
      render(prev);
      toast('メンターがつなぐのをやめたので、この画面だけで遊べるようにもどった');
    },
  });

  $('btnCreateRoom').addEventListener('click', () => {
    const r = Net.host();
    if (!r.ok) {
      toast(r.reason);
      return;
    }
    save();
    renderConnect();
  });
  $('btnOpenJoin').addEventListener('click', () => {
    joinOpen = true;
    $('joinLinkHint').hidden = true;
    $('joinError').textContent = '';
    renderConnect();
    $('joinCode').focus();
  });
  $('btnJoinCancel').addEventListener('click', () => {
    joinOpen = false;
    renderConnect();
  });
  async function doJoin() {
    $('joinError').textContent = '';
    $('btnJoin').disabled = true;
    const r = await Net.join($('joinCode').value);
    $('btnJoin').disabled = false;
    if (!r.ok) {
      $('joinError').textContent = r.reason;
      return;
    }
    joinOpen = false;
    if (location.search.includes('room=')) history.replaceState(null, '', location.pathname);
    save();
    renderConnect();
  }
  $('btnJoin').addEventListener('click', doJoin);
  $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) doJoin(); });
  $('btnLeave').addEventListener('click', () => {
    const wasGuest = Net.role === 'guest';
    Net.leave();
    save();
    if (wasGuest) {
      const prev = G;
      G = Game.initial(); // こどもは自分の画面だけの遊びにもどる
      render(prev);
    } else render(null);
  });

  async function copy(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch (_) {
      toast('コピーできませんでした。コードをそのまま伝えてね');
    }
  }
  $('btnCopyCode').addEventListener('click', () => copy(Net.status().code, 'ルームコードをコピーしました'));
  $('btnCopyLink').addEventListener('click', () => copy(roomLink(Net.status().code), '参加用のリンクをコピーしました'));

  // 起動: ?room= → 再接続の記録 の順に見る
  const qRoom = new URLSearchParams(location.search).get('room');
  const saved = loadSaved();
  if (qRoom === null && saved && saved.role === 'host' && saved.G) {
    // メンター: 同じコードでルームを開きなおし、遊びの続きから
    G = Game.normalize(saved.G);
    if (!Net.host(saved.code).ok) save();
  } else if (qRoom === null && saved && saved.role === 'guest') {
    // こども: 同じルームへ入りなおす。入れなければ記録を消してトップのまま
    Net.join(saved.code).then((r) => {
      if (!r.ok) {
        save();
        toast('ルームにもどれなかった。もう一度参加してね');
      }
      renderConnect();
    });
  }
  if (qRoom !== null) {
    const c = Net.normalizeCode(qRoom);
    if (Net.CODE_RE.test(c)) {
      joinOpen = true;
      $('joinCode').value = c;
      $('joinLinkHint').hidden = false;
      setTimeout(() => $('btnJoin').focus(), 0);
    } else {
      toast('ルームコードが正しくないよ');
      history.replaceState(null, '', location.pathname);
    }
  }

  render(null);
})();
