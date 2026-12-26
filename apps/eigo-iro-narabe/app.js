// 英語いろならべ — 段階1〜6、画面共有モードと2台モード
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
  const englishSentence = (words, end = '.') => capitalize(words.join(' ')) + end;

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
  let activeDrag = null;

  // 操作を1つ行う。2台のときはルームの状態を変え、届いた状態で描き直す（自分の操作はすぐ届く）
  function dispatch(a) {
    if (Net.role !== 'solo') {
      Net.act(a);
      return;
    }
    apply(Game.reduce(G, a));
  }
  function apply(next) {
    const prev = G;
    G = next;
    save();
    render(prev);
  }

  // 再接続用の記録（sessionStorage）。メンターはルームのコードと遊びの状態、こどもはコードだけ。
  // メンターの遊びの状態は、ルームが消えていたときに同じところから作りなおすため
  const SAVE_KEY = 'eigo-iro-narabe_session';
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
    let last = null; // いまの指・マウスの位置
    let raf = 0;

    const clearOver = () => {
      if (over) over.classList.remove('is-target');
      over = null;
    };
    const dropAt = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      const d = hit ? hit.closest('[data-drop]') : null;
      return d && d !== target && accept(d) ? d : null;
    };
    const markOver = () => {
      const d = dropAt(last.x, last.y);
      if (d !== over) {
        clearOver();
        over = d;
        if (over) over.classList.add('is-target');
      }
    };
    // 運んでいるあいだ、画面の上下の端に近づいたらスクロールする（スマホでは箱や席が画面の外にあるため）
    const EDGE = 72;
    const edgeScroll = () => {
      raf = 0;
      if (!ghost || !last) return;
      const h = window.innerHeight;
      const dy = last.y < EDGE ? -Math.ceil((EDGE - last.y) / 5) - 3
        : last.y > h - EDGE ? Math.ceil((last.y - (h - EDGE)) / 5) + 3 : 0;
      if (dy) {
        const before = window.scrollY;
        window.scrollBy(0, dy);
        if (window.scrollY !== before) markOver();
      }
      raf = requestAnimationFrame(edgeScroll);
    };

    target.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      if (activeDrag) activeDrag();
      if (!target.isConnected) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, screen: G.screen, seq: G[G.screen].seq };
      activeDrag = cancel;
      // 捕捉できない端末でも、カードの外で離したことを検知する。
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', end, true);
      window.addEventListener('pointercancel', end, true);
      window.addEventListener('blur', cancel);
      document.addEventListener('visibilitychange', cancel);
      // 指がカードの外へ出ても、動きをこのカードで受けとる
      try { target.setPointerCapture(e.pointerId); } catch (_) { /* 取れなくても押すことはできる */ }
    });
    function move(e) {
      if (!start || e.pointerId !== start.id) return;
      if (!e.buttons) return cancel();
      if (!ghost) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
        const r = target.getBoundingClientRect();
        ghost = target.cloneNode(true);
        ghost.classList.add('is-ghost');
        ghost.inert = true;
        ghost.style.width = r.width + 'px';
        ghost.style.height = r.height + 'px';
        ghost.dataset.ox = String(start.x - r.left);
        ghost.dataset.oy = String(start.y - r.top);
        // 元の席・難易度の文字サイズ、色、日本語の表示設定を保つ。
        target.after(ghost);
        target.classList.add('is-dragging');
      }
      last = { x: e.clientX, y: e.clientY };
      ghost.style.left = e.clientX - Number(ghost.dataset.ox) + 'px';
      ghost.style.top = e.clientY - Number(ghost.dataset.oy) + 'px';
      markOver();
      if (!raf) raf = requestAnimationFrame(edgeScroll);
    }
    function cancel() { end(null); }
    function end(e) {
      if (!start || (e && e.pointerId !== start.id)) return;
      const drop = ghost && e && e.type === 'pointerup' && start.screen === G.screen && start.seq === G[G.screen].seq;
      const id = start.id;
      start = null;
      activeDrag = null;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      last = null;
      if (ghost) ghost.remove();
      ghost = null;
      target.classList.remove('is-dragging');
      const d = drop ? dropAt(e.clientX, e.clientY) : null;
      clearOver();
      if (d) onDrop(d);
      // 運んでいるあいだに相手の操作が届いていたら、ここで描き直す
      if (pendingRender) render(null);
    }
    target.addEventListener('lostpointercapture', end);
    target.addEventListener('click', (e) => {
      if (e.detail === 0) onTap(); // キーボードで押したときだけ
    });
  }

  // キーボード: カードを選んでから、箱・席・置き場で Enter
  let selected = null; // { scr, id, seq }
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
  const SCREENS = { top: 'screen-top', sort: 'screen-sort', order: 'screen-order', find: 'screen-find', henteko: 'screen-henteko', quiz: 'screen-quiz' };
  let shownScreen = '';
  const drawn = { sort: '', order: '', find: '', henteko: '', quiz: '' }; // 描いた状態。同じなら描き直さない（動きを止めないため）

  function render(prev) {
    if (activeDrag) {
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
    if (selected && selected.seq !== G[selected.scr].seq) selected = null; // 次の問題では、何も選んでいない
    $('optJa').checked = G.optJa;
    document.body.classList.toggle('is-hide-ja', !G.optJa);
    renderConnect();
    renderTop();
    if (G.screen === 'sort') renderSort();
    if (G.screen === 'order') renderOrder(prev);
    if (G.screen === 'find') renderFind(prev);
    if (G.screen === 'henteko') renderHenteko();
    if (G.screen === 'quiz') renderQuiz();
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
    // 段階で使えない遊び方は出さない（しわけ箱1〜4・見つける2〜5・へんてこ文1〜5・出題交代4〜6）
    document.querySelectorAll('.is-menu__item[data-go]').forEach((b) => { b.hidden = !Game.canPlay(b.dataset.go, G.stage); });
    const st = Game.stageOf(G.stage);
    if (st.boxes) $('sortDesc').textContent = 'ことばを「' + st.boxes.map((k) => boxKind(G.stage, k)).join('・') + '」の箱に分ける';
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
  const boxKind = (stage, seat) => (Game.stageOf(stage).boxKinds || {})[seat] || D.SEATS[seat].kind;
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
          selected = isSel ? null : { scr: 'sort', id: w, seq: s.seq };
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
      const kind = boxKind(s.stage, seat);
      box.setAttribute('aria-label', kind + 'の箱');
      const head = el('div', 'is-box__head');
      head.appendChild(icon(info.icon));
      head.appendChild(el('span', null, kind));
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
    normal: '色なし。まぎれカードが1枚まざる。',
    hard: '色なし・カードの日本語なし・席は番号だけ。まぎれカード2枚。制限時間60秒。',
  };
  // 日本語の色のふだ（chips）は、文を作るときに決めてある（game.js）。
  // be の ＝ と、たずねる「？」にあたる日本語のことばはないので、意味の文では ＝ を抜き、？ を前につめる
  const meaningOf = (chips) => chips.filter((c) => c.role !== 'be').map((c) => c.text).join(' ').replace(/ ？/g, '？');
  const paintChips = (box, chips) => {
    box.textContent = '';
    chips.forEach((c) => box.appendChild(el('span', 'is-jachip is-c-' + c.role, c.text)));
  };
  const BE_NOTE = 'am・are・is は「＝」。日本語にはないことば。I は am、1人・1つは is、ほかは are。';
  // できたときに添える、文の形ごとのひとこと
  const KIND_NOTES = {
    be: BE_NOTE,
    p1: '「なにを」の席に人が座ると、形が変わる。I→me、we→us、they→them（you はそのまま）。',
    p2: 'ものの前の「だれの」は my・our・their・your。',
    p3: '「だれのもの」は mine・ours・theirs・yours。',
    n1: "動きの文で「しない」は、動きの前に don't。",
    n2: '＝ の文で「ない」は、＝ のあとに not。',
    q1: '動きの文でたずねるときは、文のはじめに Do。おわりは「?」。',
    q2: '＝ の文でたずねるときは、＝ を文のはじめに出す。おわりは「?」。',
  };
  const sentenceOf = (o) => englishSentence(o.parts.map((p) => p.en), o.end);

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
    $('levelNote').textContent = NOTES[G.level] + (o.quizBy || G.level === 'easy' ? ''
      : G.level === 'normal' ? 'ときどき「いつ・どこ」つきの長い文。' : '長い文。');
    paintChips($('orderJa'), o.ja);

    // 出題交代の問題: だれが出したかと、出した人の画面にだけこたえ（2台のとき）
    const quizBar = $('orderQuiz');
    quizBar.hidden = !o.quizBy;
    if (o.quizBy) {
      const by = o.quizBy === 'host' ? 'メンター' : o.quizBy === 'guest' ? 'こども' : '';
      const mine = Net.role !== 'solo' && o.quizBy === Net.role;
      $('orderQuizText').textContent = (by ? by + 'が出した問題。' : '出された問題。')
        + (mine && !o.done ? 'こたえ（あなたの画面にだけ出ている）: ' + sentenceOf(o) : '');
    }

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
          selected = isSel ? null : { scr: 'order', id: n, seq: o.seq };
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
    row.dataset.n = String(o.roles.length);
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
    btn.textContent = o.quizBy ? (o.done ? 'もう一回出す' : '出す文を選びなおす') : o.done ? 'つぎの文' : 'ほかの文にする';
    btn.className = 'btn ' + (o.done ? 'btn-primary btn-lg' : 'btn-secondary');

    if (o.done) {
      const sentence = sentenceOf(o);
      $('orderSentence').textContent = sentence;
      $('orderMeaning').textContent = meaningOf(o.ja);
      $('orderNote').hidden = !KIND_NOTES[o.kind];
      $('orderNote').textContent = KIND_NOTES[o.kind] || '';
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
  document.querySelectorAll('.is-levelseg [data-level]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.level !== G.level) dispatch(Game.act.level(G, b.dataset.level));
  }));
  $('btnOrderNext').addEventListener('click', () => dispatch(G.order.quizBy && Game.canPlay('quiz', G.stage)
    ? Game.act.go(G, 'quiz', G.order.quizBy)
    : Game.act.orderNew(G)));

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
      const left = Math.max(0, o.deadline - Game.now());
      $(scr + 'TimerFill').style.width = (left / total) * 100 + '%';
      $(scr + 'TimerText').textContent = 'のこり ' + Math.ceil(left / 1000) + '秒';
      // 時間切れは、どちらの画面が送ってもよい（同じ問題に2回届いても、2回めは何もしない）
      if (canTimeUp && left <= 0 && !activeDrag) dispatch(Game.act[TIMED[scr].timeUp](G));
    });
  }
  const timerLoop = setInterval(() => { if (TIMED[G.screen]) paintTimer(true); }, 250);
  window.addEventListener('pagehide', (e) => { if (!e.persisted) clearInterval(timerLoop); });

  // ── 見つける（段階2から）──
  // 長い文のまとまり（chunks）に、色のふだ（だれが・どうする・なにを）を置く。かざりのことばには何も置かない
  const FIND_NOTES = {
    easy: '日本語の文に色がつく。青と赤のふだを置く。かざりのことばは文の後ろ。',
    normal: '色なし。緑の「なにを」のふだも置く。かざりのことばは文の前か後ろ。',
    hard: '日本語の文なし・ことばの日本語なし。かざりのことばが前と後ろに1つずつ。制限時間60秒。',
    hard5: '日本語の文なし・ことばの日本語なし。かざりのことばが前と後ろに1つずつ（たずねる文では後ろに1つ）。制限時間60秒。',
  };
  function findChunkText(f, k) {
    let t = f.chunks[k].en;
    if (k === 0) t = capitalize(t);
    if (k === 0 && f.front) t += ',';
    if (k === f.chunks.length - 1) t += f.end;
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
    $('findLevelNote').textContent = G.level === 'normal' && f.cards[2].role !== 'what'
      ? FIND_NOTES.normal.replace('緑の「なにを」', '「' + D.SEATS[f.cards[2].role].label + '」')
      : FIND_NOTES[G.level + G.stage] || FIND_NOTES[G.level];

    $('findJaBlock').hidden = !lv.jaLine;
    paintChips($('findJa'), f.ja);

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
          selected = isSel ? null : { scr: 'find', id: n, seq: f.seq };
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
      $('findMeaning').textContent = meaningOf(f.ja);
      $('findNote').textContent = (KIND_NOTES[f.kind] ? KIND_NOTES[f.kind] + ' ' : '')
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
  // 席の並び（英語の順）。be の文は だれが の後ろに ＝ の席が入る。段階5の「しない」の文は don't / not の席が入る
  // （＝ と しない は自動で決まるので選ばない）
  const hkOrder = (h) => {
    if (h.frame === 'be') return ['who', 'be'].concat(h.neg ? ['neg'] : [], h.seats.filter((s) => s !== 'who'));
    return h.neg ? ['who', 'neg'].concat(h.seats.filter((s) => s !== 'who')) : h.seats;
  };
  const hkNeg = (h) => (h.frame === 'be' ? D.NEG_BE : D.NEG_DO);
  let pickerSeat = null;
  let pickerSeq = null; // 一覧を開いたときの回
  let returnFocus = null;

  function renderHenteko() {
    const h = G.hk;
    const key = JSON.stringify([h, G.optJa]);
    if (key === drawn.henteko) return;
    drawn.henteko = key;
    // 一覧を開いているあいだに次の回になった・めくられたら閉じる（前の回の一覧で選んだカードを、新しい回に置かないため）
    if (pickerSeat && (h.seq !== pickerSeq || h.revealed)) closePicker();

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
      if (seat === 'be' || seat === 'neg') {
        // ＝ の席: だれがが決まるまでは空き。めくったら am / are / is が出る。しない の席ははじめから出しておく
        const slot = el('div', 'is-hk__slot');
        const w = seat === 'be' ? hkBe(h) : hkNeg(h);
        if (seat === 'neg') slot.appendChild(cardEl(w.en, w.ja, 'neg', 'div'));
        else if (h.revealed && w) slot.appendChild(cardEl(w.en, '', 'be', 'div'));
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
      const word = (s) => (s === 'be' ? hkBe(h) : s === 'neg' ? hkNeg(h) : w(s));
      $('hkSentence').textContent = englishSentence(order.map((s) => word(s).en));
      // 日本語: だれが（は）・いつどこ・なにを・どうする／どんな。しないの文は動き・どんなを「〜ない」の形に
      const chips = [{ role: 'who', text: w('who').ja + (h.frame === 'be' || h.neg ? 'は' : 'が') }];
      if (order.includes('when')) chips.push({ role: 'when', text: w('when').ja });
      if (h.frame === 'be') chips.push({ role: 'how', text: h.neg ? w('how').neg : w('how').ja });
      else chips.push({ role: 'what', text: w('what').ja + 'を' }, { role: 'do', text: h.neg ? w('do').neg : w('do').ja });
      $('hkMeaning').textContent = meaningOf(chips);
      const note = h.neg ? KIND_NOTES[h.frame === 'be' ? 'n2' : 'n1'] : h.frame === 'be' ? BE_NOTE : '';
      $('hkNote').hidden = !note;
      $('hkNote').textContent = note;
    }
  }

  function openPicker(seat, from) {
    pickerSeat = seat;
    pickerSeq = G.hk.seq;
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

  // ── 出題交代（段階4〜6）──
  // 出す人が4つの文から1つ選んでバラバラにし、相手がならべる。
  // 2台のときは、出す人を先に決め、選んでいる文は出す人の画面にだけ見せる
  const roleName = (r) => (r === 'host' ? 'メンター' : 'こども');
  function renderQuiz() {
    const q = G.quiz;
    const st = Net.status();
    const key = JSON.stringify([q, st.role, G.optJa]);
    if (key === drawn.quiz) return;
    drawn.quiz = key;
    const two = st.role !== 'solo';
    const by = q.by || (two ? '' : 'solo');
    const mine = !two || by === st.role;
    $('quizWho').hidden = !two || !!by;
    $('quizWait').hidden = !two || !by || mine;
    if (two && by && !mine) $('quizWaitText').textContent = roleName(by) + 'が出す文を選んでいる。少し待ってね。';
    $('quizPickBlock').hidden = two && !mine;
    const list = $('quizCands');
    list.textContent = '';
    if (mine) {
      q.cands.forEach((c, i) => {
        const b = el('button', 'is-cand' + (q.pick === i ? ' is-on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', String(q.pick === i));
        b.appendChild(el('span', 'is-cand__en', englishSentence(c.parts.map((p) => p.en), c.end)));
        b.appendChild(el('span', 'is-cand__ja', meaningOf(c.ja)));
        b.addEventListener('click', () => dispatch(Game.act.quizPick(G, i)));
        list.appendChild(b);
      });
    }
    $('btnQuizGo').disabled = q.pick < 0;
    $('btnQuizSwap').hidden = !two || !by;
  }
  $('btnQuizMe').addEventListener('click', () => dispatch(Game.act.quizBy(G, Net.role)));
  $('btnQuizGo').addEventListener('click', () => dispatch(Game.act.quizGo(G, Net.role)));
  $('btnQuizOther').addEventListener('click', () => dispatch(Game.act.quizNew(G)));
  $('btnQuizSwap').addEventListener('click', () => dispatch(Game.act.quizNew(G, '')));

  // ── 2台でつなぐ ──
  let joinOpen = false;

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
    if (st.hostAway) closePicker(); // カードの一覧がお知らせの上に重ならないように
    $('hostGone').hidden = !st.hostAway;
  }

  Net.setHooks({
    onState: (next) => {                        // ルームの状態が届いた（自分の操作も、相手の操作も）
      const prev = G;
      G = next;
      save();
      render(prev);
    },
    onStatus: () => {
      renderConnect();
      save();
    },
    onEnd: (was) => {                           // 自分でやめたのではなく、ルームが終わった
      if (was === 'host') {                     // メンター: 遊びはそのまま続けられる
        render(null);
        toast('ルームが終わった。つなぐときは、もう一度ルームを作ってね');
        return;
      }
      const prev = G;
      G = Game.initial();
      save();
      render(prev);
      toast('メンターとのつながりが終わったので、この画面だけで遊べるようにもどった');
    },
    onError: () => toast('うまく送れなかった。通信をたしかめてね'),
  });

  const clearRoomQuery = () => { if (location.search.includes('room=')) history.replaceState(null, '', location.pathname); };

  let busy = false;
  $('btnCreateRoom').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    $('btnCreateRoom').disabled = true;
    const r = await Net.host(() => G);
    busy = false;
    $('btnCreateRoom').disabled = false;
    if (!r.ok) {
      toast(r.reason);
      return;
    }
    clearRoomQuery(); // 残っていると、読み直したときに自分のルームへ戻れない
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
    if ($('btnJoin').disabled) return;
    $('joinError').textContent = '';
    $('btnJoin').disabled = true;
    const r = await Net.join($('joinCode').value);
    $('btnJoin').disabled = false;
    if (!r.ok) {
      $('joinError').textContent = r.reason;
      return;
    }
    joinOpen = false;
    clearRoomQuery();
    save();
    renderConnect();
  }
  $('btnJoin').addEventListener('click', doJoin);
  $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) doJoin(); });
  const leaveRoom = () => {
    const wasGuest = Net.role === 'guest';
    Net.leave();
    save();
    if (wasGuest) {
      const prev = G;
      G = Game.initial(); // こどもは自分の画面だけの遊びにもどる
      render(prev);
    } else render(null);
  };
  $('btnLeave').addEventListener('click', leaveRoom);
  $('btnHostGoneLeave').addEventListener('click', leaveRoom);

  $('btnCopyCode').addEventListener('click', (e) => RoomkRTDB.copyRoomCode(Net.status().code, e.currentTarget));
  $('btnCopyLink').addEventListener('click', (e) => RoomkRTDB.copyRoomLink(Net.status().code, e.currentTarget));
  $('btnShowQr').addEventListener('click', () => { if (Net.status().code) RoomkQR.show(Net.status().code); });

  // 起動: ?room= → 再接続の記録 の順に見る
  const qRoom = new URLSearchParams(location.search).get('room');
  const saved = loadSaved();
  if (qRoom === null && saved && saved.role === 'host' && saved.G) {
    // メンター: 同じコードのルームへ戻る（消えていたら、同じコード・記録した遊びの続きで作りなおす）
    try {
      G = Game.normalize(saved.G);
    } catch (_) {
      G = Game.initial(); // 記録が読めなければ、はじめから
    }
    Net.host(() => G, saved.code).then((r) => {
      if (!r.ok) {
        save();
        toast('ルームにもどれなかった。もう一度ルームを作ってね');
      }
      renderConnect();
    });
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
