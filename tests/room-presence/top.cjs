// 場面が変わったとき、新しい場面が先頭から見えるかの検査。共通の土台（lib.cjs・RP_WORK）を使う。README.md を参照
//   node tests/room-presence/top.cjs {アプリのフォルダ名} [秒数]
// 画面を自動で操作してゲームを進める。押す人のほかは、押す前にいちばん下まで送っておく（前の場面を下まで読んだ人）。
// 場面が変わったのに、途中から始まった画面を書き出す
//   「★」 見出しがどれも画面の上にかくれた ／ 「△」 見出しの一部がかくれた ／ 「外」 新しく出た文が、1つも画面の中にない
//   HOST_VP / GUEST_VP: 画面の大きさ（はじめは 375x667） / SHOTS={フォルダ}: 見つかった組の写真を1枚ずつ残す
const path = require('path');
const L = require('./lib.cjs');
const { sleep, roomOf } = L;
const app = process.argv[2];
const LIMIT = Number(process.argv[3] || 50) * 1000;
const { rnd, sceneOf, act } = require('./auto.cjs')(app);
const wh = (v) => { const [width, height] = v.split('x').map(Number); return { viewport: { width, height } }; };
const HOST_VP = wh(process.env.HOST_VP || '375x667'), GUEST_VP = wh(process.env.GUEST_VP || '375x667');
const NAMES = ['あおい', 'みどり', 'きいろ'];
const run = (c, fn, arg) => c.page.evaluate(fn, arg).catch(() => null);
const bottom = () => window.scrollTo({ top: 1e6, behavior: 'instant' });
// いまの位置と、画面の上にかくれた見出し
const look = () => {
  const max = Math.round(document.documentElement.scrollHeight - innerHeight);
  const shown = [...document.querySelectorAll('h1, h2, h3, [class*="title"], [class*="heading"], [class*="lead"]')]
    .filter((n) => n.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && n.textContent.trim() && !n.closest('dialog, [role="dialog"], details:not([open])'));
  const box = shown.map((n) => ({ t: n.textContent.replace(/\s+/g, '').slice(0, 24), b: n.getBoundingClientRect() })).filter((x) => x.b.height > 0);
  const over = box.filter((x) => x.b.bottom < 8), within = box.filter((x) => x.b.bottom >= 8 && x.b.top < innerHeight - 8);
  // 画面に出ている文と、その場所
  const texts = {}, w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement, s = n.data.replace(/\s+/g, '').replace(/[0-9０-９]+(秒|:[0-9]+)/g, '');
    if (s.length < 2 || !p || p.closest('script, style, dialog, [role="dialog"], .material-symbols-rounded, [class*="timer"], [class*="toast"]') || !p.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = p.getBoundingClientRect();
    if (r.width && !(s in texts && texts[s])) texts[s] = r.bottom > 10 && r.top < innerHeight - 10;
  }
  return { y: Math.round(scrollY), max, over: over.slice(0, 3).map((x) => x.t), within: within.length, texts };
};

(async () => {
  await L.startServer(); await L.launch(); await L.loadRules();
  const host = await L.newClient('host', HOST_VP);
  const begin = Date.now(), found = new Map(), scenes = new Set();
  let changes = 0, rounds = 0;
  while (Date.now() - begin < LIMIT && rounds < 6) { // ルームが閉じたら、作り直して続ける
    rounds += 1;
    const code = await L.createRoom(host, 'ほすと');
    const all = [host];
    for (const [i, name] of NAMES.entries()) {
      const c = L.clients.find((x) => x.label === name) || await L.newClient(name, GUEST_VP);
      try { await L.joinRoom(c, name, code, 6000); all.push(c); } catch { if (i === 0) throw new Error('参加できない'); break; } // 人数の決まったアプリ
    }
    await L.beforeStart(host, app).catch(() => {});
    let scene = sceneOf(await roomOf(code)), body = '', changed = Date.now(), first = true;
    while (Date.now() - begin < LIMIT) {
      const r0 = await roomOf(code);
      if (!r0) break;
      if (JSON.stringify(r0) !== body) { body = JSON.stringify(r0); changed = Date.now(); }
      const stuck = Date.now() - changed > 6000;
      if (Date.now() - changed > 30000) break;
      for (const c of [host, ...all.slice().sort(() => rnd() - 0.5)]) {
        for (const o of all) if (o !== c) await run(o, bottom);
        const before = new Map(); for (const o of all) before.set(o, await run(o, look));
        if (first) { first = false; await L.pressStart(host, app).catch(() => {}); } else await act(c, stuck);
        await sleep(650);
        const now = await roomOf(code);
        if (!now) break;
        const next = sceneOf(now);
        if (next === scene) continue;
        changes += 1; scenes.add(next);
        for (const o of all) {
          const s = await run(o, look);
          if (!s || s.max <= 30) continue; // 1画面に入る
          const was = before.get(o), fresh = Object.keys(s.texts).filter((x) => !(x in (was?.texts || {})));
          const unseen = fresh.length > 0 && !fresh.some((x) => s.texts[x]);
          if (!unseen && (s.y <= 30 || !s.over.length)) continue; // 先頭から始まった
          if (unseen) s.over = fresh.slice(0, 3).map((x) => x.slice(0, 24));
          const key = `${unseen ? '外' : s.within ? '△' : '★'} ${o === host ? 'ホスト' : '参加者'} ${scene} → ${next}`;
          if (process.env.SHOTS && !found.has(key)) await o.page.screenshot({ path: path.join(process.env.SHOTS, `${app}-${found.size + 1}.png`) }).catch(() => {});
          const p = found.get(key) || { n: 0, y: 0, over: s.over, from: 0 };
          p.n += 1; if (s.y >= p.y) { p.y = s.y; p.over = s.over; p.from = was?.y || 0; } found.set(key, p);
        }
        scene = next;
      }
    }
    await L.rest('DELETE', L.ROOMS + '/' + code); await sleep(1500);
  }
  for (const [k, p] of [...found].sort()) console.log(`  ${k} ×${p.n} いちばん下で ${p.y}px（前は ${p.from}px） 見えないもの: ${p.over.join('・')}`);
  console.log(`${app} top: 場面の変化 ${changes} / 途中から始まった組 ${found.size}（★ ${[...found.keys()].filter((k) => k[0] === '★').length}・外 ${[...found.keys()].filter((k) => k[0] === '外').length}） / 場面 ${[...scenes].slice(0, 12).join('・')}`);
  process.exit(0);
})().catch((e) => { console.log(`${app} top: 例外 ${String(e.stack).split('\n').slice(0, 4).join(' | ')}`); process.exit(1); });
