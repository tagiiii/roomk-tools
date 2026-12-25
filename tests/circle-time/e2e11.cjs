// サークルタイム E2E その11: 進行役の操作の行きちがいと、切断・入りなおし（2026-12-25）。
// 実行: README を参照（エミュレーター demo-roomk-ct。本番には接続しない）
const L = require('./lib.cjs');
const { check, sleep } = L;
const DAILY = {
  source: 'テスト',
  real: [{ name: '鍋の日', note: '語呂合わせ' }, { name: 'ココアの日', note: '会社が申しこんだ' }, { name: 'うどんの日', note: 'たらいの器' }],
  fake: [{ name: 'てぶくろの日' }, { name: 'ゆたんぽの日' }],
};

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { daily: DAILY });
  const W = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
  const code = await L.createRoom(H, 'みほ', { kind: 'am' });
  await L.openWatch(W, code);
  const ROOM = `circletime_rooms/${code}`;
  const { steps } = await L.roomOf(code);
  const id = (f) => steps.find(f).id;
  const kokoro = id((s) => s.key === 'kokoro'), karada = id((s) => s.key === 'karada'), day = id((s) => s.type === 'choice');

  // ── A. 「文を直す」を開いたまま、ほかの画面へ移る ──
  await L.goMain(H, code, kokoro);
  await H.page.click('#btn-edit');
  await L.rest('PUT', `${ROOM}/answers/${kokoro}/none`, 3);
  await sleep(400);
  check('A1 答えが届いても、直す欄は開いたまま', await L.visible(H, '#edit-box'));
  await L.goMain(H, code, karada);
  check('A2 ほかの画面へ移ると、直す欄が閉じる', !(await L.visible(H, '#edit-box')));
  await H.page.click('#btn-edit');
  await H.page.fill('#edit-text', (await H.page.inputValue('#edit-text')).replace('ジブンチェック　体', 'からだの調子'));
  await H.page.click('#edit-save');
  await L.waitRoom(code, (r) => r.steps.find((s) => s.id === karada).title === 'からだの調子');
  check('A3 開いた画面の文だけが変わる', (await L.roomOf(code)).steps.find((s) => s.id === kokoro).title === 'ジブンチェック　心');

  // ── B. 「せーので見せる」を続けて押す ──
  await L.goMain(H, code, day);
  const marks = async () => { const r = await L.roomOf(code); return [!!r.reveal?.[day], !!r.answerShown?.[day], r.cur === day]; };
  await H.page.dblclick('#btn-next');
  await sleep(700);
  check('B1 ダブルクリックしても、見せるだけ', JSON.stringify(await marks()) === '[true,false,true]', await marks());
  await L.rest('PUT', `${ROOM}/reveal`, null);
  await L.waitText(H, '#btn-next', 'せーので見せる');
  await H.page.click('#btn-next');
  await sleep(150);
  await H.page.click('#btn-next');
  await sleep(700);
  check('B2 少しあけて2回押しても、答えまでは出ない', JSON.stringify(await marks()) === '[true,false,true]', await marks());
  await H.page.click('#btn-next');
  await L.waitRoom(code, (r) => r.answerShown?.[day]);
  check('B3 間をおいて押せば、答えが出る', JSON.stringify(await marks()) === '[true,true,true]');
  await sleep(550);

  // ── C. いま出している画面を飛ばす ──
  await L.goMain(H, code, karada);
  const next = steps[steps.findIndex((s) => s.id === karada) + 1], last = steps.at(-1).id;
  const hide = (x) => H.page.evaluate((v) => document.querySelector(`[data-hide="${v}"]`).click(), x);
  await hide(karada);
  let r = await L.waitRoom(code, (x) => x.cur !== karada);
  check('C1 次の画面の表紙へ進む', r.cur === next.id && r.view === 'cover', [r.cur, r.view]);
  await H.page.click(`#steplist [data-go="${last}"]`);
  await L.waitRoom(code, (x) => x.cur === last);
  await hide(last);
  r = await L.waitRoom(code, (x) => x.cur !== last);
  check('C2 後ろに画面がなければ、1つ前の画面の中身へ', r.cur === steps.at(-2).id && !r.view, [r.cur, r.view]);

  // ── D. 準備の読み込みが終わる前に「はじめる」を押す ──
  const slow = async (c, ms) => {
    await c.context.route(/\/(bosai|circle-time\/daily)\//, async (route) => { await sleep(ms); return route.fallback().catch(() => {}); });
    await L.open(c);
    await c.page.click('#go-create');
    await L.waitScreen(c, 'setup');
    await c.page.fill('#host-name', 'はやおし');
    await c.page.click('#seg-session button[data-v="am"]');
    await c.page.click('#btn-create');
  };
  const S = await L.newClient('slow', { daily: DAILY, news: L.NEWS_FIX, program: [{ time: '9:30', name: 'おえかき' }] });
  await slow(S, 700);
  check('D1 待つあいだは「用意しています…」', (await L.text(S, '#btn-create')) === '用意しています…');
  await L.shot(S, '113-setup-wait', false);
  await L.waitScreen(S, 'host', 15000);
  const early = await L.roomOf((await L.text(S, '#host-code')).trim());
  check('D2 天気・今日は何の日・ニュースが入る', !!early.weather && early.steps.some((s) => s.type === 'choice') && (early.news || []).length > 0, [!!early.weather, early.steps.map((s) => s.type), (early.news || []).length]);

  // ニュースの返事が来ないままでも、6秒で作れる。待つあいだに「もどる」を押したら、あとで返事が来ても作らない
  const stuck = async (label) => {
    const c = await L.newClient(label, { daily: DAILY });
    let release; const gate = new Promise((res) => { release = res; });
    await c.context.route(/news\.json/, async (route) => { await gate; return route.fallback().catch(() => {}); });
    await L.open(c);
    await c.page.click('#go-create');
    await L.waitScreen(c, 'setup');
    await c.page.fill('#host-name', 'まちぼうけ');
    await c.page.click('#seg-session button[data-v="am"]');
    await c.page.click('#btn-create');
    return { c, release };
  };
  const [N, B] = await Promise.all([stuck('stuck'), stuck('stuck-back')]);
  await B.c.page.click('#screen-setup [data-back]');
  await L.waitScreen(N.c, 'host', 12000);
  const late = await L.roomOf((await L.text(N.c, '#host-code')).trim());
  check('D3 ニュースの返事が来なくても、ほかの用意で作れる', late.steps.some((s) => s.type === 'choice') && !late.news, late.news);
  N.release(); B.release();
  await sleep(1500);
  check('D4 「もどる」のあとに返事が来ても、ルームを作らない', (await L.screenActive(B.c)) === 'screen-top' && (await L.text(B.c, '#btn-create')) === 'はじめる', await L.screenActive(B.c));

  // ── E. 選択肢の文と名前がカードに収まる ──
  const NAMES = ['ゆうと', 'さくら', 'ペンギン', 'みかん', 'そらまめ', 'たいよう', 'ココア', 'りんごあめ', 'はると', 'ねこすけ', 'あおい', 'まめしば', 'ゆい', 'そうた', 'ひなの', 'たけし', 'りく', 'さくらこ', 'ゆうま', 'ことね', 'けんたろう', 'なおき', 'まゆ'];
  await L.rest('PATCH', `${ROOM}/players`, Object.fromEntries(NAMES.map((name, i) => ['many' + i, { name, proxy: true, isHost: false, adult: false }])));
  const over = () => W.page.evaluate(() => {
    const foot = document.querySelector('#watch-stage .foot').getBoundingClientRect().top, out = [];
    document.querySelectorAll('#watch-stage .choice').forEach((card) => {
      const b = card.getBoundingClientRect();
      card.querySelectorAll('.t, .chip').forEach((e) => { const q = e.getBoundingClientRect(); if (q.bottom > b.bottom + 1 || q.right > b.right + 1 || q.bottom > foot + 1) out.push(e.textContent); });
    });
    return { chips: document.querySelectorAll('#watch-stage .choice .chip').length, out };
  });
  const FOOD = ['カレーライス', 'ハンバーグ', 'おすし', 'オムライス', 'からあげ', 'ラーメン'], LONG = 'おうちで映画を見ながらおかしを食べる';
  for (const [tag, options, n, v] of [['4択に12人', FOOD.slice(0, 4), 12, (i) => i % 4], ['3択の1つに23人', FOOD.slice(0, 3), 23, () => 0], ['長い文の6択に23人', FOOD.map(() => LONG), 23, (i) => i % 6]]) {
    await L.rest('PATCH', ROOM, {
      steps: [...steps, { id: 'ask', type: 'choice', title: 'すきなのは？', sub: '', options, answer: null, note: '', mode: 'hide', adhoc: true }], cur: 'ask', view: null, reveal: { ask: true },
      answers: { ask: Object.fromEntries(NAMES.slice(0, n).map((_, i) => ['many' + i, v(i)])) },
    });
    await W.page.waitForFunction(([k, o]) => document.querySelectorAll('#watch-stage .choice .chip').length === k && document.querySelectorAll('#watch-stage .choice').length === o, [n, options.length]);
    await sleep(400);
    const m = await over();
    check(`E ${tag}: 文と名前がカードに収まる`, m.chips === n && m.out.length === 0, m);
  }
  await L.rest('PATCH', ROOM, { steps, cur: kokoro, answers: null, reveal: null });
  await L.rest('PATCH', `${ROOM}/players`, Object.fromEntries(NAMES.map((_, i) => ['many' + i, null])));

  // ── F. ふりかえりで、書いたことだけを送る ──
  const A = await L.newClient('yui', { viewport: { width: 375, height: 812 } });
  await L.joinRoom(A, 'ゆい', code);
  await L.rest('PATCH', ROOM, { steps: [...steps, { id: 'rev', type: 'review', title: 'ふりかえり', sub: 'きょうは、どうだった？', labels: ['とてもよかった', 'よかった', 'ふつう', 'いまいち', 'つかれた'], words: ['笑った'], mode: 'open' }], cur: 'rev', view: null });
  await L.waitVisible(A, '#p-note');
  await A.page.fill('#p-note', 'ゲームがおもしろかった');
  await A.page.click('#p-send');
  await L.waitText(A, '#p-send-status', '送ったよ');
  await L.waitText(H, '#ans-sum', '答えた 1／');
  check('F1 書いたことだけでも「送った」になり、数に入る', true);
  check('F2 押せる名前がないあいだは「名前を押すと」の案内を出さない', !(await L.text(W, '#watch-stage')).includes('の名前を押すと'));
  await A.page.click('#player-card [data-act="pick"][data-v="4"]');
  await A.page.click('#p-send');
  await L.waitStage(W, 'の名前を押すと');
  check('F3 番号も送ると、名前と案内が出る', (await L.whoIn(W, '#watch-stage .row')).includes('ゆい'));
  await L.shot(A, '111-note', false);
  await L.shot(W, '111-note-watch', false);

  // ── G. 別の端末が同じ名前で入りなおしたあと、前の端末が戻る ──
  const yui = Object.entries((await L.roomOf(code)).players).find(([, p]) => p.name === 'ゆい')[0];
  await A.context.setOffline(true);
  await sleep(500);
  await L.rest('PUT', `${ROOM}/players/${yui}/connections`, null);
  const A2 = await L.newClient('yui2', { viewport: { width: 375, height: 812 } });
  await L.joinRoom(A2, 'ゆい', code);
  await A.context.setOffline(false);
  await L.waitText(A, '#overlay-text', '別の端末から同じ名前で', 30000);
  check('G1 前の端末は外れる', (await L.screenActive(A)) === 'screen-top');
  await L.shot(A, '112-replaced', false);
  await sleep(500);
  const now = (await L.roomOf(code)).players[yui];
  check('G2 新しい端末はそのまま使える', (await L.screenActive(A2)) === 'screen-player' && Object.keys(now.connections || {}).length === 1);
  A.errors.length = 0; // 通信を切ったあいだのエラー

  // ── H. 進行役が2分戻らない（最後に置く。進行役のタブを閉じる） ──
  L.clients.splice(L.clients.indexOf(H), 1);
  await H.context.close();
  await L.waitRoom(code, (x) => x.hostConnected === false, 60000);
  await L.waitText(A2, '#overlay-title', '進行役の戻りを待っています');
  await L.rest('PUT', `${ROOM}/hostDisconnectedAt`, Date.now() - 115000);
  await sleep(1500);
  check('H1 期限の前は待っている', (await L.text(A2, '#overlay-title')).includes('待っています'));
  await L.waitText(A2, '#overlay-title', 'おしまい', 15000);
  await L.waitText(W, '#overlay-title', 'おしまい');
  check('H2 期限が来ると、だれも触らなくても終わる', (await L.screenActive(A)) === 'screen-top' && !(await L.roomOf(code)));
  check('H3 ボタンは「トップへ戻る」', (await L.text(A2, '#overlay-btn')) === 'トップへ戻る');

  await L.finishAll(server);
})().catch((e) => { console.error('例外', e); process.exit(1); });
