// 通しの検査の土台。ホスト・参加者・見る画面を別々のブラウザーで動かし、はじめから終わりまで遊ぶ。README.md を参照
//   const L = require('./lib.cjs')('esadori');  L.main(async () => { … });
// 共通の土台（tests/room-presence/lib.cjs。隔離エミュレーターだけと話す）に、通しで使う部品を足したもの
module.exports = (app) => {
  process.argv[2] = app; // 共通の土台は、アプリのフォルダ名を引数から読む
  const L = require('../room-presence/lib.cjs');
  const { check, sleep } = L;
  const LIMIT = Number(process.env.LIMIT || 170) * 1000;
  const list = (x) => (Array.isArray(x) ? x : [x]);
  const tight = (s) => String(s).replace(/\s+/g, '');
  let shots = 0;

  // 見えている文字（空白・アイコンの名前・たたんだ欄の中は除く）。sel を渡すと、その中だけ
  const seen = (c, sel = 'body') => c.page.evaluate((s) => {
    const root = document.querySelector(s);
    if (!root) return null;
    const out = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const p = walk.currentNode.parentElement;
      if (p && !p.closest('.material-symbols-rounded, script, style') && p.checkVisibility({ visibilityProperty: true })) out.push(walk.currentNode.data);
    }
    return out.join('').replace(/\s+/g, '');
  }, sel).catch(() => null); // 画面が切りかわる途中
  const has = (txt, want) => (want instanceof RegExp ? want.test(txt) : txt.includes(tight(want)));

  // want（文字か正規表現。並べれば全部）が見えるまで待つ。見えなければ失敗にして、その画面の写真を残す
  async function sees(clients, label, want, { sel, timeout = 8000 } = {}) {
    await Promise.all(list(clients).map(async (c) => {
      const until = Date.now() + timeout;
      let txt;
      do {
        txt = (await seen(c, sel)) || '';
        if (list(want).every((w) => has(txt, w))) { check(label, true); return; }
        await sleep(60);
      } while (Date.now() < until);
      check(`${label} [${c.label}]`, false, { 見えない: list(want).filter((w) => !has(txt, w)).map(String), 画面: txt.slice(0, 400) });
      await L.shot(c, `${app}-NG-${++shots}-${c.label}`).catch(() => {});
    }));
  }
  // ban が、いま見えていない（秘密の情報が、見てはいけない人に出ていないか）。先に sees で画面がそろうのを待ってから使う。
  // within を渡すと、その時間のあいだに消えればよい（ホストの切断を知らせる覆いなど、あとから消えるもの）
  async function hides(clients, label, ban, { sel, within = 0 } = {}) {
    for (const c of list(clients)) {
      const until = Date.now() + within;
      let txt = (await seen(c, sel)) || '';
      while (Date.now() < until && list(ban).some((w) => has(txt, w))) { await sleep(60); txt = (await seen(c, sel)) || ''; }
      check(`${label} [${c.label}]`, list(ban).every((w) => !has(txt, w)), { 見えている: list(ban).filter((w) => has(txt, w)).map(String), 画面: txt.slice(0, 400) });
    }
  }

  // 見えているボタンを、文字（正規表現）で押す。ほんとうの指の動きで押すので、何かにかくれていると押せない。
  // 二度押しよけ（500ミリ秒・12px）に当たらないよう、同じ場所を続けて押すときだけ間をあける
  const last = new Map();
  async function press(c, want, { sel = 'button, summary, a[href], [role="button"]', nth = 0, timeout = 10000, once = false } = {}) {
    const until = Date.now() + timeout;
    let why = '見つからない';
    while (Date.now() < until) {
      const h = await c.page.evaluateHandle(([src, s, n]) => {
        const labelOf = (b) => { const x = b.cloneNode(true); x.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove()); return x.textContent.replace(/\s+/g, ''); };
        return [...document.querySelectorAll(s)].filter((b) => !b.disabled && b.checkVisibility({ visibilityProperty: true }) && (!src || new RegExp(src).test(labelOf(b))))[n] || null;
      }, [want ? want.source : '', sel, nth]).catch(() => null);
      const el = h && h.asElement();
      if (el) {
        try {
          await el.scrollIntoViewIfNeeded({ timeout: 2000 });
          const box = await el.boundingBox();
          const p = last.get(c);
          if (box && p && Math.hypot(box.x + box.width / 2 - p.x, box.y + box.height / 2 - p.y) < 14) await sleep(Math.max(0, p.t + 560 - Date.now()));
          const from = Date.now();
          await el.click({ timeout: 2000 });
          last.set(c, { t: Date.now(), x: box ? box.x + box.width / 2 : -99, y: box ? box.y + box.height / 2 : -99 });
          if (process.env.DOUBLE && box && !once) await again(c, box, want, from);
          return;
        } catch (e) { why = e.message.split('\n').slice(0, 12).join(' ').slice(0, 500); }
      }
      await sleep(80);
    }
    await L.shot(c, `${app}-NG-${++shots}-${c.label}`).catch(() => {});
    throw new Error(`押せない ${want || sel} [${c.label}]: ${why}`);
  }

  // DOUBLE=1: 押したあと、画面が変わって同じ場所に別のボタンが来ていたら、もう一度押す（あわてて2回押した人）。
  // 二度押しよけがなければ、次の画面のボタンまで押されて、このあとの確かめが合わなくなる。
  // 確認の窓が出たときは押さない（2回目は窓に当たって、画面のボタンには届かない）。
  // 表示／隠すのように、押すたびに入れかわるボタンは、{ once: true } を付けて1回だけ押す
  async function again(c, box, want, from) {
    await sleep(Number(process.env.DOUBLE) > 1 ? Number(process.env.DOUBLE) : 150);
    if (c.askedAt >= from) return;
    const at = [box.x + box.width / 2, box.y + box.height / 2];
    const other = await c.page.evaluate(([x, y, src]) => {
      const b = document.elementFromPoint(x, y)?.closest('button, a[href], [role="button"]');
      if (!b || b.disabled) return null;
      const n = b.cloneNode(true); n.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove());
      const text = n.textContent.replace(/\s+/g, '');
      return src && new RegExp(src).test(text) ? null : text || b.id;
    }, [...at, want ? want.source : '.']).catch(() => null);
    if (other === null) return;
    doubled.push(`${c.label}: ${want} → ${other}`);
    await c.page.mouse.click(...at);
    last.set(c, { t: Date.now(), x: at[0], y: at[1] });
  }
  const doubled = [];

  // 場面の区切り。横にはみ出していないかを見る。SHOTS=1 なら写真も残す（RP_WORK/out）
  async function scene(name, clients) {
    for (const c of list(clients)) {
      const over = await L.overflow(c);
      check(`${name}: 横にはみ出さない [${c.label}]`, over <= 0, over);
      if (process.env.SHOTS) await L.shot(c, `${app}-${String(++shots).padStart(2, '0')}-${name}-${c.label}`);
    }
  }

  // cond（ルームの中身を受けとる関数）が真になるまで待ち、そのときの中身を返す
  async function room(code, label, cond, timeout = 8000) {
    const until = Date.now() + timeout;
    let r;
    do { r = await L.roomOf(code); if (cond(r)) { check(label, true); return r; } await sleep(80); } while (Date.now() < until);
    check(label, false, r === null ? 'ルームがない' : JSON.stringify(r).slice(0, 400));
    return r;
  }

  async function main(play) {
    const server = await L.startServer();
    setTimeout(() => { console.log(`  NG 時間切れ（${LIMIT / 1000}秒）`); process.exit(1); }, LIMIT).unref();
    await L.loadRules();
    await L.launch();
    try { await play(); } catch (e) {
      check('最後まで進む', false, e.stack.split('\n').filter((x) => !/node_modules|node:internal/.test(x)).slice(0, 6).join(' / '));
      for (const c of L.clients) if (!c.page.isClosed()) await L.shot(c, `${app}-NG-止まった所-${c.label}`).catch(() => {});
    }
    if (process.env.DOUBLE) console.log(`2回目が別のボタンに当たった所 ${doubled.length}: ${[...new Set(doubled)].join(' ／ ')}`);
    await L.finishAll(server);
  }

  return { ...L, seen, sees, hides, press, scene, room, main };
};
