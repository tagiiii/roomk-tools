/* てんてこてわけ しくみ（画面を持たない計算だけ。ブラウザと Node の両方で読む）
   札（ticket）は 0 から順の番号。order = floor(t / parts)、その注文の何番めか = t % parts。
   どの札がどの品かは seed から決まるので、ルームには番号と結果の印だけを書けばよい。 */
(function () {
  const LEVELS = {
    slow: { name: 'ゆっくり', dur: 9500 },
    normal: { name: 'ふつう', dur: 7000 },
    fast: { name: 'いそがしい', dur: 5200 },
  };
  const ZONE_START = 0.62;   // ここから 1.0 までが「ちょうどいい」
  const AUTO_LATE = 1.4;     // ここまで放っておくと、おそい側でひとりでに終わる
  const ASK_AUTO_MS = 12000; // たのんでからこの時間がたつと、ひとりでに届く
  const FLAW_ORDER = ['l', 'p', 's', 'e'];   // 名前に使う印の順（おそい・選びちがい・なし・早い）
  const CODE_RE = /^[lpse]\d(\.[lpse]\d)*$/;

  function mulberry32(a) {
    let s = a >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffled(list, rand) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // 遊ぶ人数から、1つの注文の品数を決める（少人数でも注文がそろうように）
  function partsFor(n) {
    if (n <= 1) return 2;
    if (n === 2) return 3;
    return 4;
  }
  function levelOf(key) { return LEVELS[key] || LEVELS.normal; }

  // 品のならび。種類ごとに seed でまぜた順をくり返すので、同じ品がつづかない
  function makeDeck(theme, seed) {
    const perms = theme.cats.map((cat, c) => shuffled(cat.dishes.map((_, i) => i), mulberry32(seed * 31 + c * 7919 + 1)));
    return perms;
  }
  function ticketInfo(theme, seed, parts, t) {
    const order = Math.floor(t / parts);
    const part = t % parts;
    const nc = theme.cats.length;
    const cat = (order + part) % nc;
    // その種類が何回めに出たか（parts が種類より少ないと、出ない注文がある）
    let seen = 0;
    for (let o = 0; o < order; o += 1) {
      for (let p = 0; p < parts; p += 1) if ((o + p) % nc === cat) seen += 1;
    }
    const perm = makeDeck(theme, seed)[cat];
    const dish = theme.cats[cat].dishes[perm[seen % perm.length]];
    return { t, order, part, cat, dish };
  }
  // 道具・材料の持ち主。はじめに遊ぶ人へ順に配る
  function itemOwners(theme, seed, seats) {
    const owners = {};
    if (!seats.length) return owners;
    const items = shuffled(theme.items.map((it) => it.k), mulberry32(seed * 17 + 3));
    items.forEach((k, i) => { owners[k] = seats[i % seats.length]; });
    return owners;
  }
  function itemOf(theme, key) { return theme.items.find((it) => it.k === key) || null; }

  // ゲージの判定。p は 進んだ割合（1.0 でちょうどの終わり）
  function judgeTime(p) {
    if (p < ZONE_START) return 'e';
    if (p <= 1) return '';
    return 'l';
  }
  // 選ぶ手順のならび（0 が正しいほう）。札と手順の番号でまぜる
  function pickOrder(seed, t, s) {
    return mulberry32(seed * 13 + t * 101 + s * 7 + 5)() < 0.5 ? [0, 1] : [1, 0];
  }

  function makeCode(flaws) {
    return flaws.filter((f) => /^[lpse]\d$/.test(f)).join('.');
  }
  function parseCode(code) {
    if (typeof code !== 'string' || !code) return [];
    if (!CODE_RE.test(code)) return [];
    return code.split('.');
  }
  // できあがりの名前。印がなければ品の名前のまま
  function resultName(dish, code) {
    const flaws = parseCode(code);
    for (const kind of FLAW_ORDER) {
      const f = flaws.find((x) => x[0] === kind);
      if (!f) continue;
      const step = dish.steps[Number(f.slice(1))];
      if (!step) continue;
      if (kind === 'l' && step.k === 'time') return { name: step.late, odd: true };
      if (kind === 'e' && step.k === 'time') return { name: step.early, odd: true };
      if (kind === 'p' && step.k === 'pick') return { name: step.bad, odd: true };
      if (kind === 's' && step.k === 'use') return { name: step.miss, odd: true };
    }
    return { name: dish.n, odd: false };
  }
  // 品ごとの、ありうる変なできあがりの名前（図鑑の全体）
  function oddNames(theme) {
    const out = [];
    theme.cats.forEach((cat) => cat.dishes.forEach((dish) => dish.steps.forEach((s) => {
      if (s.k === 'time') out.push(s.early, s.late);
      if (s.k === 'pick') out.push(s.bad);
      if (s.k === 'use') out.push(s.miss);
    })));
    return Array.from(new Set(out));
  }

  // そろった注文（番号の小さい順）。done は { 札の番号: 印 }
  function completedOrders(theme, seed, parts, done) {
    const d = done || {};
    const keys = Object.keys(d).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
    if (!keys.length) return [];
    const maxOrder = Math.floor(Math.max(...keys) / parts);
    const out = [];
    for (let o = 0; o <= maxOrder; o += 1) {
      let all = true;
      const items = [];
      for (let p = 0; p < parts; p += 1) {
        const t = o * parts + p;
        if (typeof d[t] !== 'string') { all = false; break; }
        const info = ticketInfo(theme, seed, parts, t);
        items.push({ t, dish: info.dish, code: d[t], ...resultName(info.dish, d[t]) });
      }
      if (all) out.push({ order: o, items, title: orderTitle(theme, items), odd: items.some((x) => x.odd) });
    }
    return out;
  }
  function orderTitle(theme, items) {
    const odd = items.filter((x) => x.odd).map((x) => x.name);
    if (!odd.length) return theme.perfect;
    const head = odd.slice(0, 2).join('と');
    return head + (odd.length > 2 ? 'ほか' : '') + theme.tail;
  }
  // 受けとった人のひとこと（注文の番号で決まる）
  function reaction(theme, order, odd) {
    const list = odd ? theme.odd : theme.good;
    return list[order % list.length];
  }

  const Engine = {
    LEVELS, ZONE_START, AUTO_LATE, ASK_AUTO_MS, CODE_RE,
    mulberry32, shuffled, partsFor, levelOf, ticketInfo, itemOwners, itemOf,
    judgeTime, pickOrder, makeCode, parseCode, resultName, oddNames, completedOrders, orderTitle, reaction,
  };
  if (typeof window !== 'undefined') window.TentekoEngine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})();
