// ことばひろい E2E その3（2026-12-25）: 画面の切りかわりと押しまちがい
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'kotoba-hiroi', 'data.js'), 'utf8'), ctx);
const PUZ = Object.fromEntries(ctx.window.KOTOBA_HIROI_PUZZLES.map((p) => [p.id, p]));

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host', { viewport: { width: 375, height: 812 } });
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'あおい', code);
  await L.waitText(host, '#lobbyPlayers', 'あおい');
  const PLAY_NONE = { status: 'waiting', order: null, q: null, found: null, pending: null, extra: null, hints: null };
  const toLobby = async () => { await rest('PATCH', `${L.ROOMS}/${code}`, PLAY_NONE); await L.waitVisible(host, '#screen-lobby'); };
  const start = async () => { await host.page.click('#btnStart'); await L.waitVisible(guest, '#screen-play'); await L.waitVisible(host, '#screen-play'); };

  // ── 二度押しで、同じ場所に出た次のボタンまで押さない ──
  const twice = async (sel) => {
    await host.page.locator(sel).scrollIntoViewIfNeeded();
    const b = await host.page.locator(sel).boundingBox();
    const at = [b.x + b.width / 2, b.y + b.height / 2];
    await host.page.mouse.click(...at, { delay: 50 });
    await sleep(200);
    const over = await host.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.id || '', at);
    await host.page.mouse.click(...at, { delay: 50 });
    await sleep(500);
    return over;
  };
  await start();
  await sleep(600);
  const over = await twice('#btnOpen');
  check('A1 2回目の場所に「つぎの問題へ」が出ている（守りが要る形）', over === 'btnNext', over);
  let room = await roomOf(code);
  check('A2 「のこりのこたえを出す」の二度押しで、次の問題へ進まない', room.q.idx === 0 && room.q.ended === true, room.q);
  await twice('#btnNext');
  room = await roomOf(code);
  check('A3 「つぎの問題へ」の二度押しで、2問めがはじまったまま', room.q.idx === 1 && !room.q.ended && !room.hints, [room.q, room.hints]);

  // ── 画面が変わったら、いちばん上から ──
  await toLobby();
  await host.page.locator('#btnStart').scrollIntoViewIfNeeded();
  await sleep(600);
  check('B1 「はじめる」は下にある', (await host.page.evaluate(() => scrollY)) > 100);
  await start();
  await sleep(300);
  const top = await host.page.evaluate(() => [scrollY, document.querySelector('#pBoardHead').getBoundingClientRect().top]);
  check('B2 はじまったら、ボードが見える', top[0] === 0 && top[1] > 0 && top[1] < 812, top);

  // ── 見つかった言葉は、ほかの操作のたびに出なおさない ──
  const p = PUZ[(await roomOf(code)).order[0]];
  const found = (w) => rest('PUT', `${L.ROOMS}/${code}/found/0/${encodeURIComponent(w)}`, { by: 'ほすと', at: 1 });
  await guest.page.evaluate(() => {
    window.__pop = [];
    document.addEventListener('animationstart', (e) => { if (e.target.matches('.khi-slot')) window.__pop.push(e.target.textContent); });
  });
  await found(p.answers[0]);
  await L.waitText(guest, '#pSlots', p.answers[0]);
  // 1つめが動き出してから、2つめを入れる（動き出す前にボードが作りなおされると、1つめが数に入らない。2026-12-28）
  await guest.page.waitForFunction(() => window.__pop.length > 0, null, { timeout: 5000 }).catch(() => {});
  await found(p.answers[1]);
  await L.waitText(guest, '#pSlots', p.answers[1]);
  await sleep(500);
  await guest.page.locator('#pTiles button').first().click();
  await host.page.click('#btnHint');
  await guest.page.waitForFunction(() => document.querySelectorAll('#pSlots .khi-cell.is-hint').length === 1);
  await sleep(300);
  const pop = await guest.page.evaluate(() => window.__pop);
  check('C1 出てくる動きは、見つかったときの1回だけ', pop.join() === [p.answers[0], p.answers[1]].join(), pop);
  await guest.page.click('#btnClear');

  // ── 文字を押しているあいだにほかの人の言葉が届いても、その文字が入る ──
  await sleep(300);
  const tile = guest.page.locator('#pTiles button').first();
  await tile.scrollIntoViewIfNeeded();
  const tb = await tile.boundingBox();
  await guest.page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await guest.page.mouse.down();
  await found(p.answers[2]);
  await L.waitText(host, '#pSlots', p.answers[2]);
  await sleep(200);
  await guest.page.mouse.up();
  await L.waitText(guest, '#pSlots', p.answers[2]);
  check('D1 押した文字が入る', (await guest.page.locator('#pTiles button.is-used').count()) === 1);
  await guest.page.click('#btnClear');

  // ── 切れた人と同じ名前を「端末なし」で足しても、戻ったら1人 ──
  await toLobby();
  await guest.context.setOffline(true);
  await host.page.waitForFunction(() => !document.querySelector('#lobbyPlayers').textContent.includes('あおい'));
  await host.page.fill('#proxyName', 'あおい');
  await host.page.click('#btnAddProxy');
  await L.waitText(host, '#lobbyPlayers', '端末なし');
  await guest.context.setOffline(false);
  await guest.page.waitForFunction(() => document.querySelectorAll('#lobbyPlayers li').length === 2);
  for (let i = 0; i < 40 && !(await roomOf(code)).players['あおい']; i += 1) await sleep(250);
  await sleep(300);
  room = await roomOf(code);
  check('E1 本人が在室に戻り、端末なしのほうは外れる', !!room.players['あおい'] && !room.proxies, [room.players, room.proxies]);
  check('E2 一覧に同じ名前が2つ並ばない', (await host.page.locator('#lobbyPlayers li', { hasText: 'あおい' }).count()) === 1);
  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x));

  // ── 端末なしの参加者の欄に、前のルームの名前とエラーを残さない ──
  await host.page.fill('#proxyName', 'あおい');
  await host.page.click('#btnAddProxy');
  await L.waitText(host, '#proxyError', '使われている');
  await host.page.click('#btnLeave');
  await L.waitVisible(host, '#screen-top');
  await host.page.click('#btnGoCreate');
  await host.page.click('#btnCreateRoom');
  await L.waitVisible(host, '#screen-lobby');
  check('F1 新しいルームでは、エラーも名前も空', !(await L.visible(host, '#proxyError')) && (await host.page.inputValue('#proxyName')) === '', await L.text(host, '#proxyError'));

  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
