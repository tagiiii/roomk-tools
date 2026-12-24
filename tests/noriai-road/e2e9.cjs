// のりあいロード E2E その9（2026-12-16）: ステージ20〜22をルームの2人（ホスト・参加者）で。
// 風（ひとりだと押しもどされる・重なると進める）・光のセンサー（ふれると戻る・ブロックで止める）・玉入れ（時間・数・おしまい）
const L = require('./lib.cjs');
const { check, sleep, until, st } = L;

const put = (c, seat, x, y, face) => st(c, (s, E, a) => { const p = s.world.players[a[0] - 1]; p.x = a[1]; p.y = a[2]; p.vx = 0; p.vy = 0; p.ground = null; if (a[3]) p.face = a[3]; return 1; }, [seat, x, y, face || 0]);
const posOf = (c, seat) => st(c, (s, E, a) => { const p = s.world.players[a - 1]; return { x: p.x, y: p.y, ground: p.ground }; }, seat);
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
async function walk(c, key, ms) {
  await c.page.bringToFront();
  await c.page.keyboard.down(key);
  await sleep(ms);
  await c.page.keyboard.up(key);
}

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
    check('ステージは22こから選べる', (await host.page.$$('#lobbySet .nr-seg__btn')).length === 22);

    // ── 風の道（ステージ20） ──
    await toLobbyAndStart(host, guest, code, 20);
    check('ステージ名「20. 風の道」（両方の画面）', (await L.text(host, '#stageName')).includes('20. 風の道') && (await L.text(guest, '#stageName')).includes('20. 風の道'));
    const z = await st(host, (s) => s.world.winds[0]);
    check('風の区域が両方の画面にある', z && (await st(guest, (s) => s.world.winds.length)) === (await st(host, (s) => s.world.winds.length)), z);
    // ひとりで風の中に立つと、押しもどされる（参加者の画面で計算し、ホストの画面にもとどく）
    await put(host, 1, z.x0 - 2.5, 10 - 0.9);
    await put(guest, 2, z.x0 + 4, 10 - 0.9);
    await sleep(900);
    const g1 = await posOf(guest, 2);
    check('ひとりで風の中にいると、押しもどされる', g1.x < z.x0 + 2.5, g1);
    await until(async () => Math.abs((await posOf(host, 2)).x - (await posOf(guest, 2)).x) < 0.5, 4000);
    check('ホストの画面でも同じ所にいる', Math.abs((await posOf(host, 2)).x - (await posOf(guest, 2)).x) < 0.5);
    // 右へ歩いても、ひとりでは進めない
    await put(guest, 2, z.x0 + 3, 10 - 0.9);
    await walk(guest, 'ArrowRight', 1000);
    const g2 = await posOf(guest, 2);
    check('ひとりで右へ歩いても、風の中では進めない', g2.x < z.x0 + 3.2, g2);
    await L.shot(guest, '91-wind-alone');
    // 重なると、とばされない。下の人が歩くと、いっしょに進む
    await put(guest, 2, z.x0 - 2.5, 10 - 0.9 - 3);
    await put(host, 1, z.x0 + 6, 10 - 0.9);
    await put(guest, 2, z.x0 + 6, 10 - 0.9 - 0.9 - 1.2);
    await until(async () => (await posOf(guest, 2)).ground === 's1', 4000);
    check('参加者がホストの頭に乗る', (await posOf(guest, 2)).ground === 's1', await posOf(guest, 2));
    await until(async () => { const a = await posOf(host, 2); const b = await posOf(host, 1); return Math.abs(a.x - b.x) < 0.3 && a.y < b.y - 0.5; }, 4000);
    // 乗るまでの間は下の人がひとりなので少し流される。重なってからの位置とくらべる
    await sleep(400);
    const h3a = await posOf(host, 1); const g3a = await posOf(guest, 2);
    await sleep(1000);
    const h3 = await posOf(host, 1); const g3 = await posOf(guest, 2);
    check('重なっていれば、止まっていても流されない（下の人）', Math.abs(h3.x - h3a.x) < 0.05 && (await st(host, (s, E) => { const q = E.windOn(s.world, s.world.players[0], s.world); return q && q.f === 1 && q.shelter ? 1 : 0; })) === 1, [h3a, h3]);
    check('重なっていれば、止まっていても流されない（上の人）', Math.abs(g3.x - g3a.x) < 0.05 && g3.ground === 's1', [g3a, g3]);
    await walk(host, 'ArrowRight', 1500);
    await sleep(500);
    const h4 = await posOf(host, 1); const g4 = await posOf(guest, 2);
    check('下の人が歩くと、風の中を進める', h4.x > h3.x + 2.5, [h3, h4]);
    check('上の人も乗ったまま進む（参加者の画面）', g4.ground === 's1' && Math.abs(g4.x - h4.x) < 0.8, [g4, h4]);
    await L.shot(host, '92-wind-stack-host');
    await L.shot(guest, '92-wind-stack-guest');

    // ── 光のセンサー（ステージ21） ──
    await toLobbyAndStart(host, guest, code, 21);
    const bm = await st(host, (s) => s.world.beams[0]);
    const nb = await st(guest, (s) => s.world.beams.length);
    check('光は6本（1・2・3本の区間）。両方の画面に', nb === 6 && (await st(host, (s) => s.world.beams.length)) === 6, nb);
    const blk = await st(host, (s) => { const b = s.world.boxes.find((x) => x.carry); return { x: b.x, y: b.y }; });
    // ふれると、区間のはじめに戻る
    await put(guest, 2, blk.x - 3, 10 - 0.9);
    await put(host, 1, bm.x - 1.6, 10 - 0.9);
    await walk(host, 'ArrowRight', 900);
    const h5 = await posOf(host, 1);
    check('光にふれると、区間のはじめに戻る（先へは行けない）', h5.x < bm.x - 1, h5);
    await L.shot(host, '93-sensor-zap');
    // 参加者がブロックを持って、光の下に立つ
    await put(host, 1, blk.x - 2.5, 10 - 0.9);
    await put(guest, 2, blk.x - 0.75 - 0.1, 10 - 0.9, 1);
    await guest.page.waitForFunction(() => document.querySelector('.nr-pad[data-key="a"]').textContent === 'ひろう', null, { timeout: 5000 });
    await guest.page.bringToFront();
    await guest.page.keyboard.press('ArrowDown');
    await until(async () => (await st(host, (s) => s.world.boxes.find((x) => x.carry).holder)) === 2, 5000);
    check('参加者がブロックを持つ（ホストが決める）', (await st(host, (s) => s.world.boxes.find((x) => x.carry).holder)) === 2);
    await until(async () => (await st(guest, (s) => s.world.boxes.find((x) => x.carry).holder)) === 2, 5000);
    await put(guest, 2, bm.x - 0.75 / 2, 10 - 0.9);
    await sleep(700);
    const g6 = await posOf(guest, 2);
    check('ブロックを持って光の下に立っても、戻されない', Math.abs(g6.x - (bm.x - 0.375)) < 0.1, g6);
    await until(async () => (await st(host, (s, E) => E.beamEnd(s.world, s.world.beams[0], s.world.players))) < 9.2, 5000);
    const endH = await st(host, (s, E) => E.beamEnd(s.world, s.world.beams[0], s.world.players));
    const endG = await st(guest, (s, E) => E.beamEnd(s.world, s.world.beams[0], s.world.players));
    check('光がブロックで止まる（両方の画面）', endH < 9.2 && endG < 9.2, [endH, endG]);
    await put(host, 1, bm.x - 1.8, 10 - 0.9);
    await walk(host, 'ArrowRight', 700);
    const h7 = await posOf(host, 1);
    check('止めている間は、ホストが下を通れる', h7.x > bm.x + 0.5, h7);
    await L.shot(host, '94-sensor-block-host');
    await L.shot(guest, '94-sensor-block-guest');

    // ── 玉入れ（ステージ22）。タイムアタックをオンにしても、時計は出さない ──
    await host.page.evaluate(() => { document.getElementById('hostMenu').open = true; });
    await host.page.click('#btnLobby');
    await L.waitScreen(host, 'waiting');
    await L.waitScreen(guest, 'waiting');
    await host.page.check('#timerOn');
    await L.roomWhen(code, (r) => r.set.timer === true);
    await toLobbyAndStart(host, guest, code, 22);
    let room = await L.roomOf(code);
    check('玉入れはタイムアタックにしない（game.timer を書かない）', !room.game.timer, room.game);
    check('時計を出さない（両方の画面）', !(await L.visible(host, '#timeLine')) && !(await L.visible(guest, '#timeLine')));
    check('とびらがない', (await st(host, (s) => s.world.door)) === null && (await st(guest, (s) => s.world.door)) === null);
    const tm0 = await st(guest, (s) => s.world.tama);
    check('はじめは、時間が止まっている（60秒）', tm0 && tm0.state === 0 && Math.round(tm0.left) === 60 && tm0.count === 0, tm0);
    check('2人ならボールは1こ', (await st(host, (s) => s.world.items.filter((x) => x.kind === 'ball').length)) === 1);
    await L.shot(guest, '95-tama-before');
    const ball = await st(host, (s) => { const it = s.world.items.find((x) => x.kind === 'ball'); return { x: it.x, y: it.y }; });
    await put(guest, 2, ball.x - 0.2, 10 - 0.9);
    await until(async () => (await st(host, (s) => s.world.items.find((x) => x.kind === 'ball').holder)) === 2, 5000);
    await until(async () => (await st(host, (s) => s.world.tama.state)) === 1, 5000);
    check('参加者がボールを持つと、時間がはじまる（ホストが決める）', (await st(host, (s) => s.world.tama.state)) === 1);
    await until(async () => (await st(guest, (s) => s.world.tama.state)) === 1, 5000);
    await sleep(1500);
    const tmH = await st(host, (s) => s.world.tama); const tmG = await st(guest, (s) => s.world.tama);
    check('時間が進む（両方の画面で同じ秒）', tmH.left < 59.5 && Math.abs(Math.ceil(tmH.left) - Math.ceil(tmG.left)) <= 1, [tmH, tmG]);
    room = await L.roomOf(code);
    const wm = room.live[room.game.id].w.m;
    check('ワールドに m: [state, 秒, 数] を書く', Array.isArray(wm) && wm[0] === 1 && wm[2] === 0, wm);
    // かごに入れる（ホストがワールドを決める。ボールをかごの上に置く）
    await st(host, (s) => { const it = s.world.items.find((x) => x.kind === 'ball'); const h = s.world.hoops.find((x) => x.count); it.holder = 0; it.x = h.x + h.w / 2 - it.w / 2; it.y = h.y - 0.8; it.vx = 0; it.vy = 0; return 1; });
    await until(async () => (await st(host, (s) => s.world.tama.count)) === 1, 5000);
    check('かごに入ると数える', (await st(host, (s) => s.world.tama.count)) === 1);
    await until(async () => (await st(guest, (s) => s.world.tama.count)) === 1, 5000);
    check('参加者の画面でも1こ', (await st(guest, (s) => s.world.tama.count)) === 1);
    await sleep(1500);
    const back = await st(host, (s) => { const it = s.world.items.find((x) => x.kind === 'ball'); return { x: it.x, x0: it.x0, hooped: it.hooped, gone: it.gone }; });
    check('ボールは元の場所に戻る（消えない）', Math.abs(back.x - back.x0) < 0.3 && !back.hooped && !back.gone, back);
    await L.shot(guest, '96-tama-count');
    // 時間になったら、おしまい
    await host.page.bringToFront();
    await st(host, (s) => { s.world.tama.left = 0.6; return 1; });
    const gidEnd = (await L.roomOf(code)).game.id;
    for (let k = 0; k < 10; k++) { await host.page.keyboard.press('Space', { delay: 60 }); await sleep(200); }
    check('スペースでジャンプしていても、おしまいの札が残る', (await L.visible(host, '#clearBox')) && (await L.roomOf(code)).game.id === gidEnd);
    await host.page.keyboard.press('Tab');
    check('Tab を1回押すと「次のステージへ」', (await host.page.evaluate(() => document.activeElement.id)) === 'btnNext');
    await L.waitVisible(host, '#clearBox');
    await L.waitVisible(guest, '#clearBox');
    for (const c of [host, guest]) {
      check(c.label + ': 札は「おしまい！」', (await L.text(c, '#clearBig')) === 'おしまい！');
      check(c.label + ': 「みんなで 1 こ入れたよ。」', (await L.text(c, '#clearSub')) === 'みんなで 1 こ入れたよ。', await L.text(c, '#clearSub'));
      check(c.label + ': タイムを出さない', !(await L.visible(c, '#clearTime')));
    }
    check('ホストに「次のステージへ」、参加者には出さない', (await L.visible(host, '#btnNext')) && !(await L.visible(guest, '#btnNext')));
    await L.shot(guest, '97-tama-end');
    await sleep(800);
    room = await L.roomOf(code);
    check('いちばん速いタイムを書かない', !(room.best && room.best[21] != null), room.best);
    check('finish は1回', (await L.stats(host, 'finish')) === 1, await L.stats(host, 'finish'));
    const gid = room.game.id;
    await host.page.click('#btnNext');
    room = await L.roomWhen(code, (r) => r.game && r.game.id !== gid);
    check('「次のステージへ」で、ステージ1にもどる', room.game.stage === 0, room.game);
    await L.waitScreen(guest, 'game');
    await sleep(600);
    check('ステージ1の札は「クリア！」にもどる', (await L.text(host, '#clearBig')) === 'クリア！' || !(await L.visible(host, '#clearBox')));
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
