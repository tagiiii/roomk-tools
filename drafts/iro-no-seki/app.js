// いろの席（試作）— 段階1・画面共有モード
// DOM には textContent だけで文字を入れる（innerHTML を使わない）
'use strict';

(() => {
  const D = window.IroData;
  const $ = (id) => document.getElementById(id);
  const SEAT_ORDER = ['who', 'do', 'what'];

  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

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

  function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function englishSentence(words) {
    return capitalize(words.join(' ')) + '.';
  }

  // ── 押す・動かすの共通処理 ──
  // カードはドラッグして離すと onDrop(落とした先の [data-drop] 要素)。
  // マウス・指で押しただけでは何もしない。キーボード（Enter・Space）だけ onTap で選んで入れかえられる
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
      if (ghost) {
        ghost.remove();
        ghost = null;
        target.classList.remove('is-dragging');
        suppressClick = true;
        const d = cancelled ? null : dropAt(e.clientX, e.clientY);
        clearOver();
        if (d) onDrop(d);
      }
      start = null;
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

  // ── 画面の切りかえ ──
  const screens = { top: 'screen-top', sort: 'screen-sort', order: 'screen-order', henteko: 'screen-henteko' };
  function show(name) {
    Object.values(screens).forEach((id) => $(id).classList.remove('active'));
    $(screens[name]).classList.add('active');
    window.scrollTo(0, 0);
    if (name === 'sort') Sort.reset();
    if (name === 'order') Order.next();
    else Order.stop();
    if (name === 'henteko') Henteko.reset();
  }
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => show('top')));

  const optJa = $('optJa');
  const applyJa = () => document.body.classList.toggle('is-hide-ja', !optJa.checked);
  optJa.addEventListener('change', applyJa);
  applyJa();

  // ── しわけ箱 ──
  const Sort = (() => {
    const BOX_ORDER = ['who', 'do', 'what', 'how'];
    let words = [];
    let placed = {}; // index -> seat | null
    let ok = new Set();
    let selected = null;

    function reset() {
      words = shuffle(D.SORT_WORDS);
      placed = {};
      words.forEach((_, i) => { placed[i] = null; });
      ok = new Set();
      selected = null;
      $('sortMsg').textContent = '';
      render();
    }

    function moveTo(i, seat) {
      placed[i] = seat;
      ok.delete(i);
      selected = null;
      $('sortMsg').textContent = '';
      render();
    }

    function makeCard(i) {
      const w = words[i];
      const seat = ok.has(i) ? w.seat : null;
      const c = cardEl(w.en, w.ja, seat);
      if (ok.has(i)) c.classList.add('is-ok');
      if (selected === i) c.classList.add('is-selected');
      c.setAttribute('aria-pressed', String(selected === i));
      attachPointer(c, {
        onTap: () => {
          selected = selected === i ? null : i;
          render();
        },
        onDrop: (d) => moveTo(i, d.dataset.drop === 'tray' ? null : d.dataset.drop),
      });
      return c;
    }

    function render() {
      const tray = $('sortTray');
      tray.textContent = '';
      words.forEach((_, i) => { if (placed[i] === null) tray.appendChild(makeCard(i)); });
      if (!tray.children.length) tray.appendChild(el('p', 'is-note', 'ぜんぶ箱に入った。「たしかめる」を押してみよう。'));

      const boxes = $('sortBoxes');
      boxes.textContent = '';
      BOX_ORDER.forEach((seat) => {
        const s = D.SEATS[seat];
        const box = el('div', 'is-box is-c-' + seat);
        box.dataset.drop = seat;
        const head = el('div', 'is-box__head');
        head.appendChild(icon(s.icon));
        head.appendChild(el('span', null, s.kind));
        head.appendChild(el('small', null, '「' + s.label + '」の席'));
        box.appendChild(head);
        words.forEach((_, i) => { if (placed[i] === seat) box.appendChild(makeCard(i)); });
        // キーボードでは、カードを選んでから箱で Enter を押して入れる
        box.tabIndex = 0;
        box.setAttribute('role', 'button');
        box.setAttribute('aria-label', s.kind + 'の箱');
        box.addEventListener('keydown', (e) => {
          if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== box || selected === null) return;
          e.preventDefault();
          moveTo(selected, seat);
          $('sortBoxes').querySelector('[data-drop="' + seat + '"]').focus(); // 描き直した箱に戻す
        });
        boxes.appendChild(box);
      });
    }

    $('sortTray').tabIndex = 0;
    $('sortTray').addEventListener('keydown', (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== $('sortTray') || selected === null) return;
      e.preventDefault();
      moveTo(selected, null);
      $('sortTray').focus();
    });

    $('btnSortCheck').addEventListener('click', () => {
      let back = 0;
      let good = 0;
      words.forEach((w, i) => {
        if (placed[i] === null) return;
        if (placed[i] === w.seat) {
          ok.add(i);
          good++;
        } else {
          placed[i] = null;
          back++;
        }
      });
      selected = null;
      render();
      const msg = [];
      if (good) msg.push(good + '枚が箱の色になった。');
      if (back) msg.push(back + '枚がもどってきた。ほかの箱かもしれない。');
      $('sortMsg').textContent = msg.join(' ') || 'まだ箱にカードがない。';
    });
    $('btnSortReset').addEventListener('click', reset);

    return { reset };
  })();

  // ── ならべる（正解あり・むずかしさ3段階）──
  const Order = (() => {
    // むずかしさごとの中身。color=カードの色 / ja=カードの小さい日本語 / seatName=席の名前
    // decoys=まぎれカードの枚数 / longRate=長い文（いつ・どこ つき）が出る割合 / time=制限時間（秒・0はなし）
    const LEVELS = {
      easy:   { color: true,  ja: true,  seatName: true,  decoys: 0, longRate: 0,   time: 0 },
      normal: { color: false, ja: true,  seatName: true,  decoys: 1, longRate: 0.5, time: 0 },
      hard:   { color: false, ja: false, seatName: false, decoys: 2, longRate: 1,   time: 60 },
    };
    const NOTES = {
      easy: 'カードと席に色がつく。使うカードだけが出る。',
      normal: '色なし。まぎれカードが1枚まざる。ときどき「いつ・どこ」つきの長い文。',
      hard: '色なし・カードの日本語なし・席は番号だけ。まぎれカード2枚。長い文。制限時間60秒。',
    };
    const STAR_COLORS = ['var(--is-who)', 'var(--is-do)', 'var(--is-what)', 'var(--is-how)'];
    const LIST_OF = { who: D.SUBJECTS, do: D.VERBS, what: D.OBJECTS, when: D.EXTRAS };

    let levelKey = 'easy';
    let baseIndex = -1;
    let roles = [];   // 席の役割の並び（正解の順）
    let words = {};   // 役割 → 単語
    let cards = [];   // { en, ja, role, colorRole }
    let seats = [];   // 席ごとのカード番号 or null
    let tray = [];    // 置き場のカード番号
    let done = false;
    let timedOut = false;
    let selected = null; // キーボードで選んだカード番号
    let timer = null;
    let timeLeft = 0;

    const level = () => LEVELS[levelKey];

    function next() {
      stop();
      const lv = level();
      let i;
      do { i = Math.floor(Math.random() * D.BASE_SENTENCES.length); } while (i === baseIndex && D.BASE_SENTENCES.length > 1);
      baseIndex = i;
      const [s, v, o] = D.BASE_SENTENCES[i];
      words = { who: D.find(D.SUBJECTS, s), do: D.find(D.VERBS, v), what: D.find(D.OBJECTS, o) };
      roles = ['who', 'do', 'what'];
      if (Math.random() < lv.longRate) {
        words.when = pick(D.EXTRAS);
        roles.push('when');
      }

      cards = roles.map((r) => ({ en: words[r].en, ja: words[r].ja, role: r, colorRole: r }));
      // まぎれカード: 文に使わない単語を、ちがう種類からなるべく選ぶ
      const used = new Set(cards.map((c) => c.en));
      const kinds = shuffle(['who', 'do', 'what', 'when']);
      for (let k = 0; k < lv.decoys; k++) {
        const kind = kinds[k % kinds.length];
        const cands = LIST_OF[kind].filter((w) => !used.has(w.en));
        const w = pick(cands);
        used.add(w.en);
        cards.push({ en: w.en, ja: w.ja, role: 'decoy', colorRole: kind });
      }

      seats = roles.map(() => null);
      tray = shuffle(cards.map((_, n) => n));
      done = false;
      timedOut = false;
      selected = null;
      $('orderLive').textContent = '';
      render();
      if (lv.time) startTimer(lv.time);
    }

    // ── 制限時間 ──
    function startTimer(sec) {
      timeLeft = sec;
      const total = sec;
      $('orderTimer').hidden = false;
      const paint = () => {
        $('orderTimerFill').style.width = (timeLeft / total) * 100 + '%';
        $('orderTimerText').textContent = 'のこり ' + Math.ceil(timeLeft) + '秒';
      };
      paint();
      timer = setInterval(() => {
        timeLeft = Math.max(0, timeLeft - 0.25);
        paint();
        if (timeLeft <= 0) timeUp();
      }, 250);
    }
    function stop() {
      if (timer) clearInterval(timer);
      timer = null;
      $('orderTimer').hidden = true;
    }
    function timeUp() {
      stop();
      // ×は出さない。正しい順に置いて見せる
      seats = roles.map((r) => cards.findIndex((c) => c.role === r));
      tray = cards.map((_, n) => n).filter((n) => !seats.includes(n));
      timedOut = true;
      finish();
    }

    // ── カードを動かす ──
    function locate(n) {
      const si = seats.indexOf(n);
      return si >= 0 ? { seat: si } : { tray: tray.indexOf(n) };
    }
    function moveTo(n, target) {
      if (done) return;
      const from = locate(n);
      if (target === 'tray') {
        if (from.seat === undefined) return;
        seats[from.seat] = null;
        tray.push(n);
      } else {
        const j = target;
        const other = seats[j];
        if (from.seat === j) return;
        seats[j] = n;
        if (from.seat !== undefined) {
          seats[from.seat] = other; // 席どうしは入れかえ
        } else {
          tray.splice(from.tray, 1, ...(other !== null ? [other] : [])); // 席にいたカードは置き場へ
        }
      }
      selected = null;
      const correct = roles.every((r, k) => seats[k] !== null && cards[seats[k]].role === r);
      if (correct) {
        stop();
        finish();
      } else render();
    }

    function makeCard(n, inSeat) {
      const c = cards[n];
      const el2 = cardEl(c.en, c.ja, c.colorRole);
      if (inSeat !== undefined) el2.style.setProperty('--i', String(inSeat));
      if (done) {
        el2.disabled = true;
        return el2;
      }
      const isSel = selected === n;
      if (isSel) el2.classList.add('is-selected');
      el2.setAttribute('aria-pressed', String(isSel));
      attachPointer(el2, {
        onTap: () => {
          selected = isSel ? null : n;
          render();
        },
        onDrop: (d) => moveTo(n, d.dataset.drop === 'tray' ? 'tray' : Number(d.dataset.drop.split(':')[1])),
      });
      return el2;
    }

    // キーボード: カードを選んでから、席・置き場で Enter
    function keyTarget(node, target, focusSel) {
      node.tabIndex = 0;
      node.addEventListener('keydown', (e) => {
        if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== node || selected === null || done) return;
        e.preventDefault();
        moveTo(selected, target);
        const again = document.querySelector(focusSel);
        if (again) again.focus();
      });
    }

    function render() {
      const lv = level();
      const scr = $('screen-order');
      scr.classList.toggle('is-done', done);
      scr.classList.toggle('is-nocolor', !lv.color);
      scr.classList.toggle('is-noja', !lv.ja);
      keyTarget($('orderTray'), 'tray', '#orderTray'); // 置き場は描き直さないので一度だけ

    document.querySelectorAll('#levelSeg [data-level]').forEach((b) => {
        const on = b.dataset.level === levelKey;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      $('levelNote').textContent = NOTES[levelKey];

      // 日本語の文: だれが（いつ・どこ）なにを どうする
      const ja = $('orderJa');
      ja.textContent = '';
      const jaRoles = words.when ? ['who', 'when', 'what', 'do'] : ['who', 'what', 'do'];
      jaRoles.forEach((r) => {
        const t = words[r].ja + (r === 'who' ? 'が' : r === 'what' ? 'を' : '');
        ja.appendChild(el('span', 'is-jachip is-c-' + r, t));
      });

      // 席
      const row = $('orderSeats');
      row.textContent = '';
      row.style.setProperty('--n', String(roles.length));
      roles.forEach((r, k) => {
        const col = el('div', 'is-seatcol');
        const tag = el('span', 'is-seat-tag is-c-' + r, lv.seatName ? (k + 1) + ' ' + D.SEATS[r].label : String(k + 1));
        col.appendChild(tag);
        const seat = el('div', 'is-seat is-c-' + r);
        seat.dataset.drop = 'seat:' + k;
        seat.setAttribute('aria-label', (k + 1) + '番目の席');
        if (seats[k] !== null) seat.appendChild(makeCard(seats[k], k));
        if (!done) keyTarget(seat, k, '#orderSeats [data-drop="seat:' + k + '"]');
        col.appendChild(seat);
        row.appendChild(col);
      });

      // 置き場
      const tr = $('orderTray');
      tr.textContent = '';
      tray.forEach((n) => tr.appendChild(makeCard(n)));
      tr.hidden = done;

      $('orderClear').hidden = !done;
      const btn = $('btnOrderNext');
      btn.textContent = done ? 'つぎの文' : 'ほかの文にする';
      btn.className = 'btn ' + (done ? 'btn-primary btn-lg' : 'btn-secondary');
    }

    function finish() {
      done = true;
      render();
      const scr = $('screen-order');
      scr.classList.toggle('is-timeup', timedOut);
      const sentence = englishSentence(roles.map((r) => words[r].en));
      $('orderSentence').textContent = sentence;
      const jaRoles = words.when ? ['who', 'when', 'what', 'do'] : ['who', 'what', 'do'];
      $('orderMeaning').textContent = jaRoles.map((r) => words[r].ja + (r === 'who' ? 'が' : r === 'what' ? 'を' : '')).join(' ');
      const title = $('orderClearTitle');
      title.textContent = '';
      title.appendChild(icon(timedOut ? 'hourglass_bottom' : 'celebration'));
      title.appendChild(document.createTextNode(timedOut ? '時間になった。こうならぶよ' : 'できた！'));
      $('orderLive').textContent = (timedOut ? '時間になった。' : 'できた！ ') + sentence;

      const burst = $('orderBurst');
      burst.textContent = '';
      if (!timedOut) {
        for (let k = 0; k < 18; k++) {
          const a = (Math.PI * 2 * k) / 18 + Math.random() * 0.3;
          const r = 90 + Math.random() * 90;
          const star = icon(k % 3 === 0 ? 'favorite' : 'star', 'is-star');
          star.style.setProperty('--dx', Math.round(Math.cos(a) * r * 1.6) + 'px');
          star.style.setProperty('--dy', Math.round(Math.sin(a) * r) + 'px');
          star.style.setProperty('--d', Math.round(Math.random() * 120) + 'ms');
          star.style.color = STAR_COLORS[k % STAR_COLORS.length];
          burst.appendChild(star);
        }
      }
      $('btnOrderNext').focus({ preventScroll: true });
    }

    document.querySelectorAll('#levelSeg [data-level]').forEach((b) => b.addEventListener('click', () => {
      levelKey = b.dataset.level;
      next();
    }));
    $('btnOrderNext').addEventListener('click', next);

    return { next, stop };
  })();

  // ── へんてこ文 ──
  const Henteko = (() => {
    const LISTS = { who: D.SUBJECTS, do: D.VERBS, what: D.OBJECTS };
    let picks = {};
    let revealed = false;
    let pickerSeat = null;
    let returnFocus = null;

    function reset() {
      picks = { who: null, do: null, what: null };
      revealed = false;
      closePicker();
      render();
    }

    function render() {
      const wrap = $('hkSeats');
      wrap.textContent = '';
      SEAT_ORDER.forEach((seat) => {
        const s = D.SEATS[seat];
        const box = el('div', 'is-hk__seat is-c-' + seat);
        const label = el('div', 'is-hk__label');
        label.appendChild(icon(s.icon));
        label.appendChild(el('span', null, s.label));
        box.appendChild(label);

        const slot = el('div', 'is-hk__slot');
        const w = picks[seat];
        if (!w) slot.appendChild(el('div', 'is-empty'));
        else if (!revealed) {
          const f = el('div', 'is-facedown');
          f.appendChild(el('span', null, '伏せてある'));
          slot.appendChild(f);
        } else slot.appendChild(cardEl(w.en, w.ja, seat, 'div'));
        box.appendChild(slot);

        if (!revealed) {
          const btns = el('div', 'is-hk__btns');
          const bPick = el('button', 'btn btn-secondary btn-sm', '選ぶ');
          bPick.type = 'button';
          bPick.addEventListener('click', () => openPicker(seat, bPick));
          const bAuto = el('button', 'btn btn-secondary btn-sm', 'おまかせ');
          bAuto.type = 'button';
          bAuto.addEventListener('click', () => {
            picks[seat] = pick(LISTS[seat]);
            render();
          });
          btns.appendChild(bPick);
          btns.appendChild(bAuto);
          box.appendChild(btns);
        }
        wrap.appendChild(box);
      });

      const ready = SEAT_ORDER.every((s) => picks[s]);
      $('btnHkReveal').disabled = !ready || revealed;
      $('hkResult').hidden = !revealed;
      if (revealed) {
        $('hkSentence').textContent = englishSentence(SEAT_ORDER.map((s) => picks[s].en));
        $('hkMeaning').textContent = picks.who.ja + 'が ' + picks.what.ja + 'を ' + picks.do.ja;
      }
    }

    function openPicker(seat, from) {
      pickerSeat = seat;
      returnFocus = from;
      $('hkPickerTitle').textContent = '「' + D.SEATS[seat].label + '」の席に置くカード';
      const grid = $('hkPickerGrid');
      grid.textContent = '';
      LISTS[seat].forEach((w) => {
        const c = cardEl(w.en, w.ja, seat);
        c.addEventListener('click', () => {
          picks[seat] = w;
          closePicker();
          render();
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
    $('btnHkReveal').addEventListener('click', () => {
      revealed = true;
      render();
      $('btnHkAgain').focus();
    });
    $('btnHkAgain').addEventListener('click', reset);

    return { reset };
  })();
})();
