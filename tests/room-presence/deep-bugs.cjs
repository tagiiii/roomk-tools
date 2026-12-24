// deep.cjs で見つかった不具合だけを、決まった手順で確かめる（どれも、直す前は失敗する）。README.md を参照
//   node tests/room-presence/deep-bugs.cjs {do-mannaka | tatoe-gp | tatoe-narabe | oekaki-dengon}
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;
const app = process.argv[2];
const PORT = Number(new URL(L.DB).port);
const PROXY = Number(process.env.PROXY_PORT || 14552);
const net = require('net');
async function relay(c) {
  const conns = new Set(); let closed = false;
  await new Promise((ok) => net.createServer((b) => {
    b.on('error', () => {});
    if (closed) { b.destroy(); return; }
    const s = net.connect(PORT, '127.0.0.1'); s.on('error', () => {}); conns.add(s);
    b.pipe(s); s.pipe(b); b.on('close', () => s.destroy()); s.on('close', () => { b.destroy(); conns.delete(s); });
  }).listen(PROXY, '127.0.0.1', ok));
  await c.context.route('**/rtdb-utils.js*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(`useEmulator('127.0.0.1', ${PORT})`, `useEmulator('127.0.0.1', ${PROXY})`) });
  });
  return (on) => { closed = !on; if (closed) conns.forEach((s) => s.destroy()); };
}
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(150); } return null; };
const shown = (c, sel) => c.page.evaluate((s) => { const n = document.querySelector(s); return !!n && n.checkVisibility() && n.getClientRects().length > 0; }, sel);
// 画面に出た知らせの文を、出た順に __msgs へためる
const watchMsgs = () => {
  window.__msgs = [];
  new MutationObserver(() => {
    for (const t of document.body.innerText.match(/ゲームが始まっていたよ[^\n]*|ルームが閉じられたよ|このルームは終わったよ|ルームがいっぱいで[^\n]*|ほかの画面で同じ名前[^\n]*/g) || []) if (window.__msgs.at(-1) !== t) window.__msgs.push(t);
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
};
const rows = (c) => c.page.$$eval('#result-list .result-item', (ns) => ns.map((n) => [n.querySelector('.result-name').textContent.replace('（あなた）', '').trim(), n.querySelector('.result-delta').textContent.trim()].join(' ')));

(async () => {
  await L.startServer(); await L.launch(); await L.loadRules();
  const host = await L.newClient('host');
  const code = await L.createRoom(host, 'ほすと');
  const c = {}; let line;
  for (const name of ['あおい', 'みどり', 'きいろ', 'しろう']) {
    c[name] = await L.newClient(name);
    if (name === 'あおい') line = await relay(c[name]);
    await L.joinRoom(c[name], name, code);
  }
  await L.clickText(host, /(はじめる|始める|スタート|開始)(する)?(（.*）)?$/);
  const online = async () => { const p = (await roomOf(code))?.players?.['あおい']; return !!p && !(p.presenceVersion && !p.connections); };
  if (app === 'do-mannaka') {
    // 答え 10・20・30・40・50。まんなかは 30（きいろ）だけ。20（あおい）が抜けて計算し直すと、30 と 40 になる
    await until(async () => (await roomOf(code)).status === 'selecting');
    await sleep(800);
    await L.rest('PATCH', L.ROOMS + '/' + code, { status: 'answering', question: 'たしかめ' });
    const order = [[host, 10], [c['あおい'], 20], [c['きいろ'], 30], [c['しろう'], 40], [c['みどり'], 50]];
    for (const [who] of order) await who.page.waitForSelector('#answer-input', { state: 'visible' });
    for (const [who, n] of order) { await who.page.fill('#answer-input', String(n)); await who.page.evaluate(() => submitAnswer()); await sleep(200); }
    check('結果が出た', !!(await until(async () => (await roomOf(code)).status === 'result')));
    await sleep(800);
    const before = await rows(c['みどり']), score = (await roomOf(code)).players['しろう'].score;
    console.log('  はじめ: ' + before.join(' / ') + `（しろうの得点 ${score}）`);
    line(false); await until(async () => !(await online())); await sleep(800);
    const mid = await rows(c['みどり']);
    console.log('  切れているあいだ: ' + mid.join(' / '));
    check('あおいが切れても、ほかの子の判定は変わらない', before.filter((x) => !x.startsWith('あおい')).every((x) => mid.includes(x)), mid);
    line(true); await until(online, 40000); await sleep(1500);
    const after = await rows(c['みどり']);
    console.log('  戻ったあと: ' + after.join(' / ') + `（しろうの得点 ${(await roomOf(code)).players['しろう'].score}）`);
    check('戻ったら、結果の表が元どおり', JSON.stringify(after) === JSON.stringify(before), after);
    // 控えのないルーム（古い画面のホストが採点した）でも、結果が出る
    await L.rest('DELETE', `${L.ROOMS}/${code}/roundResult`); await sleep(800);
    check('控えのないルームでも、結果の表が出る', (await rows(c['みどり'])).length === 4);
    await host.page.evaluate(() => hostNextRound());
    await until(async () => (await roomOf(code)).status === 'selecting');
  } else if (app === 'tatoe-gp') {
    // みどりに2票（あおい・きいろ）、あおいに1票（みどり）。あおいが抜けて計算し直すと、同率になる
    await until(async () => (await roomOf(code)).status === 'selecting');
    await sleep(800);
    const room = await roomOf(code), players = {};
    const vote = { 'あおい': 'みどり', 'きいろ': 'みどり', 'みどり': 'あおい', 'しろう': 'きいろ' };
    for (const [name, p] of Object.entries(room.players)) players[name] = { ...p, answer: 'こたえ' + name, vote: vote[name] || null };
    await L.rest('PATCH', L.ROOMS + '/' + code, { status: 'voting', round: 1, currentTheme: 'たしかめ', answerOrder: Object.keys(players), players });
    await sleep(800);
    await host.page.evaluate(() => state.roomRef.child('players/' + state.nickname + '/vote').set('しろう'));
    check('結果が出た', !!(await until(async () => (await roomOf(code)).status === 'result')));
    await sleep(800);
    const seen = (who) => who.page.evaluate(() => [document.getElementById('result-summary').textContent, ...[...document.querySelectorAll('#result-list .tg-result-item')].map((n) => n.textContent.replace(/\s+/g, ' ').trim())]);
    const before = await seen(c['みどり']);
    console.log('  はじめ: ' + before.join(' / '));
    line(false); await until(async () => !(await online())); await sleep(800);
    const mid = await seen(c['みどり']);
    check('あおいが切れても、票数・順位・グランプリは変わらない', JSON.stringify(mid) === JSON.stringify(before), mid);
    line(true); await until(online, 40000); await sleep(1500);
    check('戻ったあとも同じ', JSON.stringify(await seen(c['みどり'])) === JSON.stringify(before));
    await L.rest('DELETE', `${L.ROOMS}/${code}/roundResult`); await sleep(800);
    check('控えのないルームでも、結果が出る', JSON.stringify(await seen(c['みどり'])) === JSON.stringify(before));
  } else if (app === 'oekaki-dengon') {
    // 切れているあいだに、あおいのいない次のゲームが始まる。戻ったら、そのことを知らせてトップへ戻る
    await until(async () => (await roomOf(code)).status === 'playing');
    await sleep(1500);
    const g = c['あおい'];
    await g.page.evaluate(watchMsgs);
    line(false); await until(async () => !(await online())); await sleep(800);
    line(true); check('同じゲームのあいだなら、席に戻る', !!(await until(online, 40000)));
    await sleep(1500);
    check('席に戻ったときは、知らせを出さない', (await g.page.evaluate(() => window.__msgs.length)) === 0);
    line(false); await until(async () => !(await online())); await sleep(800);
    const m = (await roomOf(code)).ctl.match;
    await L.rest('PATCH', `${L.ROOMS}/${code}/ctl/match`, { matchId: m.matchId + 1, order: Object.values(m.order).filter((x) => x !== 'あおい') });
    line(true);
    await g.page.waitForSelector('#screen-top.active, #top-guest-code', { state: 'visible', timeout: 40000 });
    await sleep(6500); // 遅れて届く判定（切断予約の取り消しは5秒まで待つ）が上書きしないことも見る
    const msgs = await g.page.evaluate(() => window.__msgs);
    check('「ゲームが始まっていたよ」と知らせる', msgs.length > 0 && msgs.every((x) => x.startsWith('ゲームが始まっていたよ')), msgs);
    check('ほかの子のルームは続いている', (await roomOf(code)).status === 'playing' && !(await online()));
    // ルームがなくなったときの知らせは、今までどおり
    const k = c['みどり'];
    await k.page.evaluate(watchMsgs);
    await L.rest('DELETE', `${L.ROOMS}/${code}`); await sleep(2500);
    const gone = await k.page.evaluate(() => window.__msgs);
    check('ルームがなくなったら「ルームが閉じられたよ」', gone.includes('ルームが閉じられたよ'), gone);
  } else {
    await until(async () => (await roomOf(code)).status === 'revealing');
    await L.rest('PATCH', L.ROOMS + '/' + code, { status: 'playing' });
    const g = c['あおい'];
    check('はじめは、チャットの欄が出ている', !!(await until(() => shown(g, '#chat-input'))));
    await sleep(800);
    line(false); await until(async () => !(await online())); await sleep(800);
    line(true); await until(online, 40000);
    await until(async () => !(await shown(g, '#guest-off-overlay')), 10000);
    await sleep(6000);
    check('接続待ちの表示は消えた', !(await shown(g, '#guest-off-overlay')));
    check('戻って6秒たったら、チャットの欄が出ている', await shown(g, '#chat-input'));
    await c['みどり'].page.evaluate(() => { document.getElementById('chat-input').value = 'やあ'; return sendChat(); });
    await sleep(1500);
    console.log('  （ほかの子がチャットを送ったあと: ' + ((await shown(g, '#chat-input')) ? '欄が出た' : '欄は出ないまま') + '）');
  }
  console.log(`${app} deep-bugs: pass ${L.T.pass} / fail ${L.T.failures.length}`);
  process.exit(L.T.failures.length ? 1 : 0);
})().catch((e) => { console.log(`${app} deep-bugs: 例外 ${e.stack}`); process.exit(1); });
