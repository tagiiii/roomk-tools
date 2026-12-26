// 役割の入れかわりの検査。共通の土台（lib.cjs・RP_WORK）を使う。README.md を参照
//   node tests/room-presence/swap.cjs {アプリのフォルダ名} [1回目と2回目に遊ぶ秒数]
// 1回目のルームで遊んで閉じたあと、ページを読み込み直さずに、前の参加者がルームを作り、前のホストが参加者で入って、もう一度遊ぶ。
// 場面ごとに、押せるボタン・入力欄を、はじめてページを開いた人とくらべる。
//   残り: 前のホスト（いまは参加者）にだけ出ているもの。★ は、ホストのボタンと同じもの
//   不足: 前の参加者（いまはホスト）に出ていない、ホストのボタン
// 役や手札で出るものが変わるので、★ のない「残り」と「不足」は、不具合とは限らない。人が読んで分ける
const L = require('./lib.cjs');
const { sleep, roomOf } = L;
const app = process.argv[2];
const PLAY = Number(process.argv[3] || 45) * 1000;
const { rnd, sceneOf, flat, viewOf, act } = require('./auto.cjs')(app);
const NAMES = ['ほすと', 'あおい', 'みどり', 'きいろ', 'しんいり'];
// 名前・数はそろえてからくらべる
const plain = (x) => x.replace(new RegExp(`(${NAMES.join('|')})\\d*`, 'g'), '○').replace(/\d+/g, '#').replace(/\s+/g, '');
const rec = { 1: {}, 2: {} };
async function look(round, people, code) {
  const before = sceneOf(await roomOf(code));
  const views = await Promise.all(people.map(([, c]) => viewOf(c)));
  const room = await roomOf(code);
  if (!room || sceneOf(room) !== before) return; // 見ているあいだに場面が変わった
  const at = (rec[round][before] ||= {});
  people.forEach(([who], i) => { const m = (at[who] ||= { n: 0, seen: new Set() }); m.n += 1; views[i].forEach((x) => m.seen.add(plain(x))); });
}
async function play(round, people, code, host) {
  await L.beforeStart(host, app);
  await look(round, people, code);
  await L.clickText(host, L.startButton(app));
  const end = Date.now() + PLAY;
  let last = '', changed = Date.now();
  while (Date.now() < end) {
    await sleep(500);
    await look(round, people, code);
    const r = await roomOf(code);
    if (!r) return;
    const body = JSON.stringify(flat(r));
    if (body !== last) { last = body; changed = Date.now(); }
    for (const [, c] of people.slice().sort(() => rnd() - 0.5)) { await act(c, Date.now() - changed > 5000); await sleep(200); }
  }
}
const top = (c, ms) => c.page.waitForFunction(L.atTop, null, { timeout: ms }).then(() => true, () => false);

(async () => {
  await L.startServer(); await L.launch(); await L.loadRules();
  const [x, y, w, v] = await Promise.all(['host', '参加1', '参加2', '参加3'].map((n) => L.newClient(n)));
  let code = await L.createRoom(x, NAMES[0]);
  const first = [['ホスト', x]];
  for (const [i, c] of [y, w, v].entries()) { try { await L.joinRoom(c, NAMES[i + 1], code, 6000); first.push([`参加${i + 1}`, c]); } catch { /* 人数の決まったアプリ */ } }
  await play(1, first, code, x);

  // 閉じる。閉じるボタンが見つからない場面なら、ルームを外から消す
  if (await roomOf(code)) { await x.openAll(); await L.closeRoom(x).catch(() => {}); }
  if (!(await top(x, 5000))) await L.rest('DELETE', L.ROOMS + '/' + code);
  for (const [who, c] of first) if (!(await top(c, 4000))) { await L.clickText(c, /(トップ(へ|に)(戻る|もどる)|退出する|とじる|閉じる)$/).catch(() => L.clickText(c, /もう一度遊ぶ$/)).catch(() => {}); if (!(await top(c, 4000))) console.log(`  × ${who}: ルームがなくなったのに、トップにもどれない`); }

  // 前の参加者が作り、前のホストともう1人が入り、はじめて開いた人も入る
  y.label = 'host'; x.label = '前のホスト';
  code = await L.createRoom(y, NAMES[1], { stay: true });
  const second = [['ホスト', y]];
  const enter = async (who, c, go) => { await go(); const until = Date.now() + 6000; while (Date.now() < until && !(JSON.stringify(await roomOf(code)).includes(NAMES[who === '前のホスト' ? 0 : who === '新しい人' ? 4 : 2]))) await sleep(100); await sleep(500); second.push([who, c]); };
  const z = await L.newClient('新しい人');
  await enter('前のホスト', x, () => L.joinHere(x, NAMES[0], code));
  try { await enter('新しい人', z, () => L.joinRoom(z, NAMES[4], code, 6000)); await enter('前の参加者', w, () => L.joinHere(w, NAMES[2], code)); } catch { /* 人数の決まったアプリ */ }
  await play(2, second, code, y);

  // くらべる
  const get = (round, scene, who) => rec[round][scene]?.[who]?.seen || new Set();
  const join = (...sets) => new Set(sets.flatMap((s) => [...s]));
  let stars = 0;
  for (const s of Object.keys(rec[2])) {
    const guests1 = join(...['参加1', '参加2', '参加3'].map((k) => get(1, s, k))), hosts = join(get(1, s, 'ホスト'), get(2, s, 'ホスト')), fresh = get(2, s, '新しい人');
    const left = (who, other) => [...get(2, s, who)].filter((l) => !fresh.has(l) && !guests1.has(l) && !other.has(l));
    const a = left('前のホスト', get(2, s, '前の参加者')), b = left('前の参加者', get(2, s, '前のホスト'));
    const mark = (l) => (hosts.has(l) ? ((stars += 1), '★' + l) : l);
    if (a.length) console.log(`  残り（前のホスト） ${s || '-'}: ${a.map(mark).join(' ')}`);
    if (b.length) console.log(`  残り（前の参加者） ${s || '-'}: ${b.map((l) => (hosts.has(l) ? '★' + l : l)).join(' ')}`);
    const lack = rec[1][s] ? [...get(1, s, 'ホスト')].filter((l) => !get(2, s, 'ホスト').has(l) && !guests1.has(l)) : [];
    if (lack.length) console.log(`  不足（いまのホスト） ${s || '-'}: ${lack.join(' ')}`);
  }
  const errors = L.clients.flatMap((c) => c.errors.filter((e) => /pageerror/.test(e)).map((e) => c.label + ' ' + e.slice(0, 200)));
  if (errors.length) console.log('  × 画面のエラー: ' + [...new Set(errors)].slice(0, 5).join(' ｜ '));
  if (L.T.violations.length) console.log('  × 本番あての通信');
  const scenes = (r) => Object.keys(rec[r]).map((s) => `${s || '-'}×${Math.max(...Object.values(rec[r][s]).map((m) => m.n))}`).join('・');
  console.log(`${app} swap: ★ ${stars} / 1回目の場面 ${scenes(1)} / 2回目の場面 ${scenes(2)}`);
  process.exit(stars || errors.length ? 1 : 0);
})().catch((e) => { console.log(`${app} swap: 例外 ${e.stack.split('\n').slice(0, 5).join(' | ')}`); process.exit(1); });
