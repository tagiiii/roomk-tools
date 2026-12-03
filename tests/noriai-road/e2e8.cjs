// のりあいロード E2E その8（2026-12-03）: ステージ15〜19をルームの2人（ホスト・参加者）で。
// おまかせの道（長さ・同じ道が両方の画面に・もう一回は同じ道・べつの道へは新しい道）・切りかえブロック・運べるブロック（参加者の「ひろう」「置く」）・つるべの床・あかりの道
const L = require('./lib.cjs');
const { check, sleep, until, st } = L;

// 自分のキャラを置く（その画面の自分の番号）
const put = (c, seat, x, y, face) => st(c, (s, E, a) => { const p = s.world.players[a[0] - 1]; p.x = a[1]; p.y = a[2]; p.vx = 0; p.vy = 0; p.ground = null; if (a[3]) p.face = a[3]; return 1; }, [seat, x, y, face || 0]);
async function allIn(host, guest) {
  const inDoor = (s, E, seat) => { const me = s.world.players[seat - 1]; const d = s.world.door; me.x = d.x + 0.2; me.y = 10 - 0.9; me.vy = 0; me.ground = null; return 1; };
  // カギのある道でも、とびらを開けておく（ホストがワールドを決める）
  await st(host, (s) => { if (s.world.door) s.world.door.locked = false; return 1; });
  await sleep(300);
  await st(host, inDoor, 1);
  await st(guest, inDoor, 2);
}
const closeHint = (c) => c.page.evaluate(() => { const b = document.getElementById('btnHint'); const t = document.getElementById('hintText'); if (t && !t.closest('[hidden]') && t.getClientRects().length && b) b.click(); });
async function toLobbyAndStart(host, guest, code, nth) {
  if ((await L.screen(host)) === 'game') {
    await host.page.evaluate(() => { document.getElementById('hostMenu').open = true; });
    await host.page.click('#btnLobby');
    await L.waitScreen(host, 'waiting');
    await L.waitScreen(guest, 'waiting');
  }
  await host.page.click(`#lobbySet .nr-seg__btn:nth-child(${nth})`);
  await L.roomWhen(code, (r) => r.set.stage === nth - 1);
  await host.page.waitForFunction(() => !document.querySelector('#btnStartGame').disabled);
  await host.page.click('#btnStartGame');
  await L.waitScreen(host, 'game');
  await L.waitScreen(guest, 'game');
  await L.roomWhen(code, (r) => r.status === 'play' && r.game && r.game.stage === nth - 1 && r.live && r.live[r.game.id] && r.live[r.game.id].w);
  await sleep(600);
  for (const c of [host, guest]) await closeHint(c);
}
const parts = (c) => st(c, (s) => JSON.stringify(s.world.parts));

(async () => {
  const server = await L.startServer();
  await L.launch();
  try {
    const host = await L.newClient('host');
    const guest = await L.newClient('guest');
    await L.open(host);
    await L.open(guest);
    const code = await L.createRoom(host, 'ホスト');
    await L.joinRoom(guest, 'ゲスト', code);
    await L.waitScreen(guest, 'waiting');
    await host.page.waitForFunction(() => document.querySelectorAll('#lobbyPeople li').length === 2);

    // ── おまかせの道 ──
    check('はじめは長さを出さない', !(await L.visible(host, '#lobbyLenBox')));
    await host.page.click('#lobbySet .nr-seg__btn:nth-child(19)');
    await L.roomWhen(code, (r) => r.set.stage === 18);
    await L.waitVisible(host, '#lobbyLenBox');
    check('おまかせの道を選ぶと、ホストに長さ（3つ）', (await host.page.$$('#lobbyLen .nr-seg__btn')).length === 3);
    check('参加者には長さのボタンを出さない', !(await L.visible(guest, '#lobbyLenBox')));
    await guest.page.waitForFunction(() => document.querySelector('#lobbySetNote').textContent.includes('19. おまかせの道'));
    check('参加者にも「19. おまかせの道」', true);
    await host.page.click('#lobbyLen .nr-seg__btn:nth-child(1)');
    const r0 = await L.roomWhen(code, (r) => r.set.rlen === 0);
    check('「短い」を set.rlen に書く', r0.set.rlen === 0, r0.set);
    await L.shot(host, '81-lobby-random');
    await host.page.click('#btnStartGame');
    await L.waitScreen(host, 'game');
    await L.waitScreen(guest, 'game');
    let room = await L.roomWhen(code, (r) => r.status === 'play' && r.game && typeof r.game.seed === 'number');
    check('ホストが種と長さを書く', typeof room.game.seed === 'number' && room.game.rlen === 0, room.game);
    await sleep(800);
    for (const c of [host, guest]) await closeHint(c);
    const pA = await parts(host);
    check('「短い」は区間4つ（はじめ・とびら・平らな床をのぞく）', JSON.parse(pA).filter((p) => !['start', 'door', 'flat'].includes(p[0])).length === 4, pA);
    check('両方の画面で同じ道', pA === (await parts(guest)), [pA, await parts(guest)]);
    check('ボタンは「べつの道にする」', (await L.text(host, '#btnSkip')) === 'べつの道にする');
    await L.shot(host, '82-random-host');
    await L.shot(guest, '82-random-guest');
    await allIn(host, guest);
    await L.waitVisible(host, '#clearBox');
    check('クリアのボタンは「べつの道へ」', (await L.text(host, '#btnNext')) === 'べつの道へ');
    const seedA = room.game.seed;
    await host.page.click('#btnAgain');
    room = await L.roomWhen(code, (r) => r.game && r.game.id !== room.game.id);
    await sleep(800);
    check('「もう一回」は同じ道（同じ種）', room.game.seed === seedA && room.game.stage === 18, room.game);
    check('「もう一回」: 両方の画面で同じ道のまま', (await parts(host)) === pA && (await parts(guest)) === pA);
    await allIn(host, guest);
    await L.waitVisible(host, '#clearBox');
    const gid = room.game.id;
    await host.page.click('#btnNext');
    room = await L.roomWhen(code, (r) => r.game && r.game.id !== gid);
    await sleep(800);
    check('「べつの道へ」は、おまかせの道のまま新しい種', room.game.stage === 18 && room.game.seed !== seedA && room.game.rlen === 0, room.game);
    const pB = await parts(host);
    check('「べつの道へ」: 両方の画面で同じ新しい道', pB === (await parts(guest)), [pB, await parts(guest)]);
    check('おまかせの道のいちばん速いタイムは書かない', !(room.best && room.best[18] != null));

    // ── 切りかえブロック（ステージ16） ──
    await toLobbyAndStart(host, guest, code, 16);
    const sw = await st(host, (s) => { const k = s.world.switches.find((x) => x.toggle); return { x: k.x, y: k.y }; });
    check('はじめは赤が出ている（両方の画面）', (await st(host, (s) => s.world.tog)) === 0 && (await st(guest, (s) => s.world.tog)) === 0);
    await put(guest, 2, sw.x + 0.05, 10 - 0.9);
    await until(async () => (await st(guest, (s) => s.world.tog)) === 1, 5000);
    check('参加者がふむと入れかわる（ホストの画面）', (await st(host, (s) => s.world.tog)) === 1);
    check('参加者の画面でも青が出る', (await st(guest, (s) => s.world.tog)) === 1);
    await L.shot(guest, '83-toggle-blue');
    await sleep(1200);
    check('乗ったままでは入れかわらない', (await st(host, (s) => s.world.tog)) === 1);
    await put(guest, 2, sw.x - 2, 10 - 0.9);
    await sleep(700);
    await put(guest, 2, sw.x + 0.05, 10 - 0.9);
    await until(async () => (await st(guest, (s) => s.world.tog)) === 0, 5000);
    check('もう一度ふむと赤にもどる', (await st(host, (s) => s.world.tog)) === 0);

    // ── 運べるブロック（ステージ17） ──
    await toLobbyAndStart(host, guest, code, 17);
    const bi = await st(host, (s) => { const b = s.world.boxes.filter((x) => x.carry).slice(0, 3); return b.map((x) => ({ x: x.x, y: x.y })); });
    check('運べるブロックは3つずつ（区間が2つで6つ）', (await st(host, (s) => s.world.boxes.filter((x) => x.carry).length)) === 6);
    const right = bi[2];
    await put(host, 1, right.x - 6, 10 - 0.9);
    await put(guest, 2, right.x + 1.15, 8 - 0.9, -1);
    await guest.page.waitForFunction(() => document.querySelector('.nr-pad[data-key="a"]').textContent === 'ひろう', null, { timeout: 5000 });
    check('台の上でブロックの近くなら「ひろう」（読み上げは「ブロックをひろう」）', (await guest.page.getAttribute('.nr-pad[data-key="a"]', 'aria-label')) === 'ブロックをひろう');
    await guest.page.bringToFront();
    await guest.page.keyboard.press('ArrowDown');
    await until(async () => (await st(host, (s) => s.world.boxes.filter((x) => x.carry).some((x) => x.holder === 2))), 5000);
    check('ホストが参加者にひろわせた', await st(host, (s) => s.world.boxes.filter((x) => x.carry).some((x) => x.holder === 2)));
    await guest.page.waitForFunction(() => document.querySelector('.nr-pad[data-key="a"]').textContent === '置く', null, { timeout: 5000 });
    check('持っていると「置く」（読み上げも）', (await guest.page.getAttribute('.nr-pad[data-key="a"]', 'aria-label')) === 'ブロックを目の前に置く');
    check('キーの案内に「ジャンプはできない」', (await L.text(guest, '#keyHint')).includes('ジャンプはできない'));
    await until(async () => (await st(guest, (s) => s.world.boxes.filter((x) => x.carry).some((x) => x.holder === 2))), 5000);
    check('参加者の画面でも持っている', true);
    await L.shot(guest, '84-carry-hold');
    // 床におりて、置く
    const wallX = await st(host, (s, E) => { const w = s.world; let x = Math.floor(s.world.boxes.find((b) => b.carry).x0) + 9; while (!E.solidTile(w, x, 9, 99)) x++; return x; });
    await put(guest, 2, wallX - 2.2, 10 - 0.9, 1);
    await sleep(500);
    await guest.page.keyboard.press('ArrowDown');
    await until(async () => (await st(host, (s) => s.world.boxes.filter((x) => x.carry).every((x) => x.holder === 0))), 5000);
    const placed = await st(host, (s, E, a) => s.world.boxes.filter((x) => x.carry).find((x) => Math.abs(x.x - (a - 1)) < 0.6) || null, wallX);
    check('かべの手前の床に置いた（ホストの画面）', placed && Math.abs(placed.y + 1 - 10) < 0.08, placed);
    await until(async () => (await st(guest, (s, E, a) => !!s.world.boxes.find((x) => x.carry && !x.holder && Math.abs(x.x - (a - 1)) < 0.6 && Math.abs(x.y + 1 - 10) < 0.1), wallX)), 5000);
    check('参加者の画面でも置いてある', true);
    await L.shot(guest, '85-carry-placed');

    // ── つるべの床（ステージ15） ──
    await toLobbyAndStart(host, guest, code, 15);
    const pl = await st(host, (s) => { const p = s.world.plats.find((x) => x.sw); const k = s.world.switches.find((x) => x.pedal && x.letter === p.sw && x.y > 8); return { y: p.y, by: p.by, kx: k.x }; });
    check('床ははじめ下にある', Math.abs(pl.y - 10) < 0.05, pl);
    await put(guest, 2, pl.kx + 0.05, 10 - 0.9);
    await until(async () => (await st(host, (s) => s.world.plats.find((x) => x.sw).y)) < pl.by + 0.1, 8000);
    check('参加者が板をおさえると、床が上がる（ホストの画面）', (await st(host, (s) => s.world.plats.find((x) => x.sw).y)) < pl.by + 0.1);
    await until(async () => (await st(guest, (s) => s.world.plats.find((x) => x.sw).y)) < pl.by + 0.3, 5000);
    check('参加者の画面でも上がっている', (await st(guest, (s) => s.world.plats.find((x) => x.sw).y)) < pl.by + 0.3);
    await L.shot(guest, '86-pulley-up');
    await put(guest, 2, pl.kx - 2, 10 - 0.9);
    await until(async () => Math.abs((await st(host, (s) => s.world.plats.find((x) => x.sw).y)) - 10) < 0.05, 8000);
    check('はなれると下へもどる', Math.abs((await st(host, (s) => s.world.plats.find((x) => x.sw).y)) - 10) < 0.05);

    // ── あかりの道（ステージ18） ──
    await toLobbyAndStart(host, guest, code, 18);
    check('夜の道（両方の画面）', (await st(host, (s) => s.world.dark)) === true && (await st(guest, (s) => s.world.dark)) === true);
    const lamp = await st(host, (s) => { const it = s.world.items.find((x) => x.kind === 'lamp'); return { x: it.x, y: it.y, n: s.world.items.filter((x) => x.kind === 'lamp').length }; });
    check('2人ならランプは1つ', lamp.n === 1, lamp);
    await L.shot(host, '87-dark-start');
    await put(guest, 2, lamp.x - 0.2, 10 - 0.9);
    await until(async () => (await st(host, (s) => s.world.items.find((x) => x.kind === 'lamp').holder)) === 2, 5000);
    check('参加者がランプを持つ（ホストが決める）', (await st(host, (s) => s.world.items.find((x) => x.kind === 'lamp').holder)) === 2);
    await until(async () => (await st(guest, (s) => s.world.items.find((x) => x.kind === 'lamp').holder)) === 2, 5000);
    check('参加者の画面でも持っている', true);
    await sleep(500);
    await L.shot(guest, '88-dark-lamp');
    check('画面のはみ出しなし', (await L.overflow(guest)) <= 0 && (await L.overflow(host)) <= 0);
  } catch (e) {
    console.log(e && e.stack || e);
    check('例外なし', false, String(e));
  } finally {
    L.finish();
    await L.browser.close();
    server.close();
  }
})();
