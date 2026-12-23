// サークルタイム E2E その10: 心・体・ふりかえりで、同じ段に答えが集まっても、名前が次の段にかくれない（2026-12-23・フィードバックから）。
// 実行: README を参照（エミュレーター demo-roomk-ct。本番には接続しない）
const L = require('./lib.cjs');
const { check, sleep } = L;
const NAMES = ['ゆい', 'はると', 'みさき', 'そうた', 'ひなの', 'たけし', 'あおい', 'りく', 'さくらこ', 'ゆうま', 'ことね', 'けんたろう', 'なおき', 'まゆ', 'しょう', 'かな', 'だいち', 'めい', 'れん', 'みう'];

// 段からはみ出した名前・見えない（ほかの段や足元の下になっている）名前を数える
const measure = (c, root) => c.page.evaluate((sel) => {
  const r = document.querySelector(sel), rows = [...r.querySelectorAll('.row')];
  r.scrollIntoView({ block: 'center' });
  const foot = r.querySelector('.foot').getBoundingClientRect().top, out = { chips: 0, over: [], hidden: [] };
  rows.forEach((row) => {
    const b = row.getBoundingClientRect();
    row.querySelectorAll('.chip').forEach((chip) => {
      const q = chip.getBoundingClientRect(), name = chip.firstChild.textContent;
      out.chips += 1;
      if (q.top < b.top - 1 || q.bottom > b.bottom + 1 || q.bottom > foot + 1) out.over.push(name);
      const hit = document.elementFromPoint(q.left + q.width / 2, q.bottom - 3);
      if (!hit || !chip.contains(hit)) out.hidden.push(name);
    });
  });
  return out;
}, root);

// 天気の欄（SVGの中の foreignObject）からはみ出した名前・見えない名前を数える
const measureWx = (c, root) => c.page.evaluate((sel) => {
  const r = document.querySelector(sel), out = { chips: 0, adult: 0, out: [] };
  r.querySelector('.ask2').scrollIntoView({ block: 'center' });
  const b = r.querySelector('.ask2').getBoundingClientRect();
  r.querySelectorAll('.ask2 .chip').forEach((chip) => {
    const q = chip.getBoundingClientRect(), css = getComputedStyle(chip);
    out.chips += 1;
    if (css.borderTopStyle === 'dashed' && css.borderTopColor !== 'rgba(0, 0, 0, 0)') out.adult += 1;
    const hit = document.elementFromPoint(q.left + q.width / 2, q.bottom - 2);
    if (q.right > b.right + 1 || q.bottom > b.bottom + 1 || !hit || !chip.contains(hit)) out.out.push(chip.firstChild.textContent);
  });
  return out;
}, root);

async function fill(code, step, n, value, note, { name = (i) => NAMES[i], adult = () => false } = {}) {
  const players = {}, ans = {}, notes = {};
  for (let i = 0; i < n; i++) {
    const id = 'many' + i;
    players[id] = { name: name(i), proxy: true, isHost: false, adult: adult(i) };
    ans[id] = value(i);
    if (note) notes[id] = 'わけ' + i;
  }
  await L.rest('PATCH', `circletime_rooms/${code}/players`, players);
  await L.rest('PUT', `circletime_rooms/${code}/answers/${step.id}`, ans);
  await L.rest('PUT', `circletime_rooms/${code}/notes/${step.id}`, note ? notes : null);
}
async function look(tag, code, step, n, value, note, screens) {
  await fill(code, step, n, value, note);
  for (const [label, c, root] of screens) {
    await c.page.waitForFunction(([s, k]) => document.querySelectorAll(s + ' .row .chip').length === k, [root, n], { timeout: 8000 });
    await sleep(400);
    const m = await measure(c, root);
    check(`${tag} ${label}: ${n}人ぶんの名前が段からはみ出さない`, m.chips === n && m.over.length === 0, m);
    check(`${tag} ${label}: ${n}人ぶんの名前がかくれない`, m.hidden.length === 0, m);
  }
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('yui', { viewport: { width: 375, height: 812 } });
  const W = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
  const code = await L.createRoom(H, 'みほ', { kind: 'am' });
  await L.joinRoom(A, 'みに', code);
  await L.openWatch(W, code);
  const screens = [['みんなの画面', W, '#watch-stage'], ['プレビュー', H, '#host-preview']];
  let room = await L.roomOf(code);
  for (const [tag, key] of [['J1 心', 'kokoro'], ['J2 体', 'karada']]) {
    const step = room.steps.find((s) => s.type === 'scale' && s.key === key);
    await L.goMain(H, code, step.id);
    await look(tag + ' 1つの段に集まる・わけあり', code, step, 12, () => 4, true, screens);
    await L.shot(W, `101-${key}-12`, false);
    await look(tag + ' 1つの段に集まる・わけあり', code, step, 20, () => 1, true, screens);
    await look(tag + ' ばらける', code, step, 20, (i) => (i < 12 ? 4 : 5 - (i % 5)), true, screens);
    await L.shot(W, `102-${key}-20`, false);
    await look(tag + ' 少ない人数', code, step, 5, (i) => 5 - i, false, screens);
    const hs = await W.page.evaluate(() => [...document.querySelectorAll('#watch-stage .row')].map((r) => r.offsetHeight));
    check(tag + ' 1人ずつなら、段の高さはそろう', Math.max(...hs) - Math.min(...hs) <= 1, hs);
    check(tag + ' 参加者の端末（375px）で横にはみ出さない', (await L.overflow(A)) <= 0);
    if (key === 'kokoro') {
      await fill(code, step, 20, () => 4, true);
      await A.page.click('#btn-look');
      await L.waitText(A, '#player-look', 'わけ19');
      check('J1 参加者の「これまでの画面」に20人ぶん出て、横にはみ出さない', (await L.overflow(A)) <= 0 && (await L.text(A, '#player-look')).includes('みう'));
      await A.page.click('#btn-look');
    }
  }
  // 天気: 左上の「きみのところは？」の欄から、名前がはみ出さない
  const wx = room.steps.find((s) => s.type === 'weather');
  await L.goMain(H, code, wx.id);
  const LONG = (i) => ['コンスタンティ', 'さくらこちゃん', 'けんたろうさん'][i % 3] + 'ABCDEFGHIJKL'[i]; // 名前は8文字まで
  for (const [tag, n, value, opt] of [
    ['ばらける', 3, (i) => i, {}], ['ばらける', 12, (i) => i % 3, {}], ['1つに集まる', 12, () => 2, {}], ['大人もいる', 13, (i) => i % 3, { adult: (i) => i % 4 === 0 }],
    ['ばらける', 20, (i) => i % 3, {}], ['1つに集まる', 20, () => 0, {}], ['かたよる', 20, (i) => (i % 5 ? 0 : i % 3), {}], ['長い名前', 8, (i) => i % 3, { name: LONG }], ['長い名前', 12, (i) => i % 3, { name: LONG }],
  ]) {
    await L.rest('PUT', `circletime_rooms/${code}/answers/${wx.id}`, null);
    await fill(code, wx, n, value, false, opt);
    for (const [label, c, root] of screens) {
      await c.page.waitForFunction(([s, k]) => document.querySelectorAll(s + ' .ask2 .chip').length === k, [root, n], { timeout: 8000 });
      await sleep(400);
      const m = await measureWx(c, root);
      check(`J4 天気 ${tag} ${label}: ${n}人ぶんの名前がかくれない`, m.chips === n && m.out.length === 0, m);
      if (opt.adult) check(`J4 天気 ${tag} ${label}: 大人の点線が見える`, m.adult === 4, m);
    }
    await L.shot(W, `104-weather-${n}-${tag}`, false);
  }
  // ふりかえり（午後）
  const H2 = await L.newClient('host2');
  const W2 = await L.newClient('watch2', { viewport: { width: 1280, height: 720 } });
  const code2 = await L.createRoom(H2, 'みほ', { kind: 'pm' });
  await L.openWatch(W2, code2);
  room = await L.roomOf(code2);
  const rv = room.steps.find((s) => s.type === 'review');
  await L.goMain(H2, code2, rv.id);
  await look('J3 ふりかえり 1つの段に集まる・書いたことあり', code2, rv, 20, () => ({ n: 4 }), true, [['みんなの画面', W2, '#watch-stage'], ['プレビュー', H2, '#host-preview']]);
  await L.shot(W2, '103-review-20', false);
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(2); });
