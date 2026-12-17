// いろの席（試作）— 段階1・2、画面共有モードと2台モード
// 遊びの状態 G は game.js の reduce でだけ変える。2台モードでは net.js が G をそろえる。
// DOM には textContent だけで文字を入れる（innerHTML を使わない）
'use strict';

(() => {
  const D = window.IroData;
  const Game = window.IroGame;
  const Net = window.IroNet;
  const $ = (id) => document.getElementById(id);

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
  const SCREENS = { top: 'screen-top', sort: 'screen-sort', order: 'screen-order', find: 'screen-find', henteko: 'screen-henteko' };
  let shownScreen = '';
  const drawn = { sort: '', order: '', find: '', henteko: '' }; // 描いた状態。同じなら描き直さない（動きを止めないため）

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
    renderTop();
    if (G.screen === 'sort') renderSort();
    if (G.screen === 'order') renderOrder(prev);
    if (G.screen === 'find') renderFind(prev);
    if (G.screen === 'henteko') renderHenteko();
  }

  // ── トップ ──
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.go(G, b.dataset.go))));
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.go(G, 'top'))));
  $('optJa').addEventListener('change', () => dispatch(Game.act.ja($('optJa').checked)));
  document.querySelectorAll('#stageSeg [data-stage]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.stage(Number(b.dataset.stage)))));

  // 段階のボタン・段階で変わる入口（見つけるは段階2から・しわけ箱の箱の名前）
  function renderTop() {
    document.querySelectorAll('#stageSeg [data-stage]').forEach((b) => {
      const on = Number(b.dataset.stage) === G.stage;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('menuFind').hidden = G.stage < 2;
    const kinds = Game.stageOf(G.stage).boxes.map((k) => D.SEATS[k].kind);
    $('sortDesc').textContent = 'ことばを「' + kinds.join('・') + '」の箱に分ける';
  }

  // 星をはじけさせる（正解したとき。ならべる・見つける）
  const STAR_COLORS = ['var(--is-who)', 'var(--is-do)', 'var(--is-what)', 'var(--is-how)'];
  function burstStars(box) {
    for (let k = 0; k < 18; k++) {
      const ang = (Math.PI * 2 * k) / 18 + Math.random() * 0.3;
      const rad = 90 + Math.random() * 90;
      const star = icon(k % 3 === 0 ? 'favorite' : 'star', 'is-star');
      star.style.setProperty('--dx', Math.round(Math.cos(ang) * rad * 1.6) + 'px');
      star.style.setProperty('--dy', Math.round(Math.sin(ang) * rad) + 'px');
      star.style.setProperty('--d', Math.round(Math.random() * 120) + 'ms');
      star.style.color = STAR_COLORS[k % STAR_COLORS.length];
      box.appendChild(star);
    }
  }

  // むずかしさのボタン（ならべる・見つける）
  function paintLevel() {
    document.querySelectorAll('.is-levelseg [data-level]').forEach((b) => {
      const on = b.dataset.level === G.level;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  // ── しわけ箱 ──
  function renderSort() {
    const s = G.sort;
    const key = JSON.stringify([s, G.optJa, selected]);
    if (key === drawn.sort) return;
    drawn.sort = key;
    const list = Game.stageOf(s.stage).sortWords;
    $('sortBoxes').style.setProperty('--n', String(Game.stageOf(s.stage).boxes.length));

    const makeCard = (w) => {
      const word = list[w];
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
    Game.stageOf(s.stage).boxes.forEach((seat) => {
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
  $('btnSortReset').addEventListener('click', () => dispatch(Game.act.sortNew(G)));

  // ── ならべる ──
  const NOTES = {
    easy: 'カードと席に色がつく。使うカードだけが出る。',
    normal: '色なし。まぎれカードが1枚まざる。ときどき「いつ・どこ」つきの長い文。',
    hard: '色なし・カードの日本語なし・席は番号だけ。まぎれカード2枚。長い文。制限時間60秒。',
  };
  // 日本語。動きの文は「だれが（いつ・どこ）なにを どうする」、be の文は「だれは（いつ・どこ）どんな」。
  // be の ＝ にあたる日本語はないので、色のふだだけ「＝」で出し、意味の文には入れない
  const particle = (r, kind) => (r === 'who' ? (kind === 'be' ? 'は' : 'が') : r === 'what' ? 'を' : '');
  const jaOf = (w, r, kind) => (r === 'be' ? '＝' : w.ja + particle(r, kind));
  const jaRoleOrder = (kind, hasWhen) => (kind === 'be' ? ['who'].concat(hasWhen ? ['when'] : [], ['be', 'how'])
    : ['who'].concat(hasWhen ? ['when'] : [], ['what', 'do']));
  const meaningOf = (pairs) => pairs.filter(([, r]) => r !== 'be').map(([w, r, kind]) => jaOf(w, r, kind)).join(' ');
  const BE_NOTE = 'am・are・is は「＝」。日本語にはないことば。I は am、1人・1つは is、ほかは are。';
  const jaWord = (o, r) => jaOf(o.words[r], r, o.kind);
  const jaRoles = (o) => jaRoleOrder(o.kind, !!o.words.when);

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
    paintLevel();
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
      $('orderMeaning').textContent = meaningOf(jaRoles(o).map((r) => [o.words[r], r, o.kind]));
      $('orderNote').hidden = o.kind !== 'be';
      $('orderNote').textContent = o.kind === 'be' ? BE_NOTE : '';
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
        if (!o.timedOut) burstStars(burst);
        if (prev) btn.focus({ preventScroll: true });
      }
    } else {
      $('orderLive').textContent = '';
    }
  }
  keyTarget($('orderTray'), (n) => dispatch(Game.act.orderMove(G, n, 'tray')));
  document.querySelectorAll('.is-levelseg [data-level]').forEach((b) => b.addEventListener('click', () => dispatch(Game.act.level(G, b.dataset.level))));
  $('btnOrderNext').addEventListener('click', () => dispatch(Game.act.orderNew(G)));

  // 制限時間。残りは deadline から各画面で数える。0 になったらメンターの画面が「時間切れ」を送る
  // canTimeUp: 時間切れを送ってよいか（描いている途中では送らない。送ると描き直しが入れ子になる）
  const TIMED = { order: { timeUp: 'orderTimeUp' }, find: { timeUp: 'findTimeUp' } };
  function paintTimer(canTimeUp) {
    Object.keys(TIMED).forEach((scr) => {
      const o = G[scr];
      const show = G.screen === scr && o.deadline > 0 && !o.done;
      $(scr + 'Timer').hidden = !show;
      if (!show) return;
      const total = Game.LEVELS[o.level].time * 1000;
      const left = Math.max(0, o.deadline - Date.now());
      $(scr + 'TimerFill').style.width = (left / total) * 100 + '%';
      $(scr + 'TimerText').textContent = 'のこり ' + Math.ceil(left / 1000) + '秒';
      if (canTimeUp && left <= 0 && Net.role !== 'guest' && !dragging) dispatch(Game.act[TIMED[scr].timeUp](G));
    });
  }
  setInterval(() => { if (TIMED[G.screen]) paintTimer(true); }, 250);

  // ── 見つける（段階2から）──
  // 長い文のまとまり（chunks）に、色のふだ（だれが・どうする・なにを）を置く。かざりのことばには何も置かない
  const FIND_NOTES = {
    easy: '日本語の文に色がつく。青と赤のふだを置く。かざりのことばは文の後ろ。',
    normal: '色なし。緑の「なにを」のふだも置く。かざりのことばは文の前か後ろ。',
    normal3: '色なし。3つめのふだ（緑の「なにを」か黄の「どんな」）も置く。かざりのことばは文の前か後ろ。',
    hard: '日本語の文なし・ことばの日本語なし。かざりのことばが前と後ろに1つずつ。制限時間60秒。',
  };
  const findJaOrder = (f) => {
    const decos = f.chunks.filter((c) => c.role === 'deco');
    const front = f.front ? [decos[0]] : [];
    const back = f.front ? decos.slice(1) : decos;
    const core = (r) => f.chunks.find((c) => c.role === r);
    return [].concat(front, [core('who')], back, (f.kind === 'be' ? ['be', 'how'] : ['what', 'do']).map(core));
  };
  const findJaWord = (c, f) => jaOf(c, c.role, f.kind);
  function findChunkText(f, k) {
    let t = f.chunks[k].en;
    if (k === 0) t = capitalize(t);
    if (k === 0 && f.front) t += ',';
    if (k === f.chunks.length - 1) t += '.';
    return t;
  }

  function renderFind(prev) {
    const f = G.find;
    const lv = Game.LEVELS[G.level];
    paintTimer(false);
    const key = JSON.stringify([f, G.level, G.optJa, selected, Net.role]);
    if (key === drawn.find) return;
    drawn.find = key;

    const scr = $('screen-find');
    scr.classList.toggle('is-done', f.done);
    scr.classList.toggle('is-timeup', f.timedOut);
    scr.classList.toggle('is-nocolor', !lv.color);
    scr.classList.toggle('is-noja', !lv.ja);
    paintLevel();
    $('findLevelNote').textContent = (G.stage >= 3 && FIND_NOTES[G.level + '3']) || FIND_NOTES[G.level];

    $('findJaBlock').hidden = !lv.jaLine;
    const ja = $('findJa');
    ja.textContent = '';
    findJaOrder(f).forEach((c) => ja.appendChild(el('span', 'is-jachip is-c-' + c.role, findJaWord(c, f))));

    const names = f.cards.map((c) => '「' + D.SEATS[c.role].label + '」');
    $('findAsk').textContent = names.join('と') + 'のふだを、英語の文に置こう';

    const makeToken = (n) => {
      const c = f.cards[n];
      const t = el('button', 'is-token is-c-' + c.role);
      t.type = 'button';
      t.appendChild(icon(D.SEATS[c.role].icon));
      t.appendChild(el('span', null, D.SEATS[c.role].label));
      if (f.done) {
        t.disabled = true;
        return t;
      }
      const isSel = selected && selected.scr === 'find' && selected.id === n;
      if (isSel) t.classList.add('is-selected');
      t.setAttribute('aria-pressed', String(!!isSel));
      attachPointer(t, {
        onTap: () => {
          selected = isSel ? null : { scr: 'find', id: n };
          drawn.find = '';
          renderFind(null);
        },
        onDrop: (d) => dispatch(Game.act.findMove(G, n, d.dataset.drop === 'tray' ? 'tray' : Number(d.dataset.drop.split(':')[1]))),
        accept: (d) => !!d.closest('#screen-find'),
      });
      return t;
    };

    const row = $('findChunks');
    row.textContent = '';
    f.chunks.forEach((c, k) => {
      const n = f.seats[k];
      // 置いたふだの色で囲む。できたら、ふだのないまとまりも役の色にする（かざりは灰色の点線）
      const colorRole = n >= 0 ? f.cards[n].role : f.done && c.role !== 'deco' ? c.role : '';
      const chunk = el('div', 'is-chunk' + (colorRole ? ' is-c-' + colorRole + ' is-chunk--on' : '') + (f.done && c.role === 'deco' ? ' is-chunk--deco' : ''));
      chunk.style.setProperty('--i', String(k));
      chunk.dataset.drop = 'seat:' + k;
      chunk.setAttribute('aria-label', (k + 1) + '番目のまとまり ' + findChunkText(f, k));
      const slot = el('div', 'is-chunk__slot');
      if (n >= 0) slot.appendChild(makeToken(n));
      else if (f.done && c.role === 'deco') slot.appendChild(el('span', 'is-chunk__deco', 'かざり'));
      else if (f.done) slot.appendChild(el('span', 'is-chunk__role is-c-' + c.role, D.SEATS[c.role].label));
      chunk.appendChild(slot);
      chunk.appendChild(el('span', 'is-chunk__en', findChunkText(f, k)));
      chunk.appendChild(el('span', 'is-card__ja is-chunk__ja', c.ja));
      if (!f.done) keyTarget(chunk, (t) => dispatch(Game.act.findMove(G, t, k)));
      row.appendChild(chunk);
    });

    const tr = $('findTray');
    tr.textContent = '';
    f.tray.forEach((n) => tr.appendChild(makeToken(n)));
    if (!f.tray.length && !f.done) tr.appendChild(el('p', 'is-note', 'ふだを全部置いた。ちがうところがあれば、ふだを動かしてみよう。'));
    tr.hidden = f.done;

    $('findClear').hidden = !f.done;
    const btn = $('btnFindNext');
    btn.textContent = f.done ? 'つぎの文' : 'ほかの文にする';
    btn.className = 'btn ' + (f.done ? 'btn-primary btn-lg' : 'btn-secondary');

    if (f.done) {
      const sentence = f.chunks.map((_, k) => findChunkText(f, k)).join(' ');
      $('findMeaning').textContent = meaningOf(findJaOrder(f).map((c) => [c, c.role, f.kind]));
      $('findNote').textContent = (f.kind === 'be' ? BE_NOTE + ' ' : '')
        + 'かざりのことば（' + f.chunks.filter((c) => c.role === 'deco').map((c) => c.en).join('・') + '）は席の外。文の前にも後ろにも来る。';
      const title = $('findClearTitle');
      title.textContent = '';
      title.appendChild(icon(f.timedOut ? 'hourglass_bottom' : 'celebration'));
      title.appendChild(document.createTextNode(f.timedOut ? '時間になった。ここだよ' : 'できた！'));
      const justDone = !prev || !(prev.find.seq === f.seq && prev.find.done);
      const burst = $('findBurst');
      burst.textContent = '';
      if (justDone) {
        $('findLive').textContent = (f.timedOut ? '時間になった。' : 'できた！ ') + sentence;
        if (!f.timedOut) burstStars(burst);
        if (prev) btn.focus({ preventScroll: true });
      }
    } else {
      $('findLive').textContent = '';
    }
  }
  keyTarget($('findTray'), (n) => dispatch(Game.act.findMove(G, n, 'tray')));
  $('btnFindNext').addEventListener('click', () => dispatch(Game.act.findNew(G)));

  // ── へんてこ文 ──
  const hkLists = (h) => Game.hkLists(h);
  // be の文の ＝ は、だれがの席に置いたカードで決まる（I→am、1人・1つ→is、ほか→are）
  const hkBe = (h) => (h.picks.who >= 0 ? { en: D.beFor(hkLists(h).who[h.picks.who]), ja: '＝' } : null);
  // 席の並び（英語の順）。be の文は だれが の後ろに ＝ の席が入る（自動で決まるので選ばない）
  const hkOrder = (h) => (h.frame === 'be' ? ['who', 'be'].concat(h.seats.filter((s) => s !== 'who')) : h.seats);
  let pickerSeat = null;
  let returnFocus = null;

  function renderHenteko() {
    const h = G.hk;
    const key = JSON.stringify([h, G.optJa]);
    if (key === drawn.henteko) return;
    drawn.henteko = key;

    const lists = hkLists(h);
    $('hkHowto').textContent = '席ごとに「選ぶ」か「おまかせ」でカードを伏せて置く。' + h.seats.length + 'つそろったら「めくる」。';
    const wrap = $('hkSeats');
    wrap.textContent = '';
    const order = hkOrder(h);
    wrap.style.setProperty('--n', String(order.length));
    order.forEach((seat) => {
      const info = D.SEATS[seat];
      const box = el('div', 'is-hk__seat is-c-' + seat);
      const label = el('div', 'is-hk__label');
      label.appendChild(icon(info.icon));
      label.appendChild(el('span', null, info.label));
      box.appendChild(label);
      if (seat === 'be') {
        // ＝ の席: だれがが決まるまでは空き。めくったら am / are / is が出る
        const slot = el('div', 'is-hk__slot');
        const be = hkBe(h);
        if (h.revealed && be) slot.appendChild(cardEl(be.en, '', 'be', 'div'));
        else slot.appendChild(el('div', 'is-hk__auto', 'だれがで決まる'));
        box.appendChild(slot);
        wrap.appendChild(box);
        return;
      }

      const slot = el('div', 'is-hk__slot');
      const idx = h.picks[seat];
      if (idx < 0) slot.appendChild(el('div', 'is-empty'));
      else if (!h.revealed) {
        const f = el('div', 'is-facedown');
        f.appendChild(el('span', null, '伏せてある'));
        slot.appendChild(f);
      } else {
        const w = lists[seat][idx];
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
        bAuto.addEventListener('click', () => dispatch(Game.act.hkSet(G, seat, Math.floor(Math.random() * lists[seat].length))));
        btns.appendChild(bPick);
        btns.appendChild(bAuto);
        box.appendChild(btns);
      }
      wrap.appendChild(box);
    });

    const ready = h.seats.every((s) => h.picks[s] >= 0);
    $('btnHkReveal').disabled = !ready || h.revealed;
    $('hkResult').hidden = !h.revealed;
    if (h.revealed) {
      const w = (s) => lists[s][h.picks[s]];
      const word = (s) => (s === 'be' ? hkBe(h) : w(s));
      const kind = h.frame === 'be' ? 'be' : 'do';
      $('hkSentence').textContent = englishSentence(order.map((s) => word(s).en));
      $('hkMeaning').textContent = meaningOf(jaRoleOrder(kind, h.seats.includes('when')).filter((s) => order.includes(s))
        .map((s) => [word(s), s, kind]));
      $('hkNote').hidden = kind !== 'be';
      $('hkNote').textContent = kind === 'be' ? BE_NOTE : '';
    }
  }

  function openPicker(seat, from) {
    pickerSeat = seat;
    returnFocus = from;
    $('hkPickerTitle').textContent = '「' + D.SEATS[seat].label + '」の席に置くカード';
    const grid = $('hkPickerGrid');
    grid.textContent = '';
    hkLists(G.hk)[seat].forEach((w, idx) => {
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
  $('btnHkAgain').addEventListener('click', () => dispatch(Game.act.hkNew(G)));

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
    try {
      G = Game.normalize(saved.G);
      if (!Net.host(saved.code).ok) save();
    } catch (_) {
      G = Game.initial(); // 記録が読めなければ、はじめから
      save();
    }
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
