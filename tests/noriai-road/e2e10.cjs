// のりあいロード E2E その10: 参加者の通信が、ステージの途中で切れて戻る（2026-12-18 フィードバック）
// ・少しのあいだ切れて戻る: 切れる前の位置から続けて、歩ける
// ・切れている間に、ほかの人が先の区間へ進んだ: 戻ると、いちばん後ろの人の区間のはじめへ出て、歩ける（ホストの画面でも）
// ・読み込み直したときも同じ
const L = require('./lib.cjs');
const { check, sleep, st } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  try {
    const host = await L.newClient('host');
    const guest = await L.newClient('guest');
    guest.offlineOk = true; // setOffline の間の WebSocket の失敗は想定どおり
    await L.open(host);
    await L.open(guest);
    const code = await L.createRoom(host, 'ホスト');
    await L.joinRoom(guest, 'ゲスト', code);
    await L.waitScreen(guest, 'waiting');
    await host.page.waitForFunction(() => !document.querySelector('#btnStartGame').disabled);
    await host.page.click('#btnStartGame');
    await L.waitScreen(guest, 'game');
    await sleep(800);
    const pos = (c, seat = 2) => st(c, (s, E, k) => { const p = s.world.players[k - 1]; return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, entered: p.entered, away: !!p.away, absent: !!p.absent }; }, seat);
    const walk = async (c, key, ms) => { await c.page.bringToFront(); await c.page.keyboard.down(key); await sleep(ms); await c.page.keyboard.up(key); await sleep(600); };
    const offline = async () => {
      await guest.context.setOffline(true);
      await L.roomWhen(code, (r) => !r.players['ゲスト'], 90000);
    };
    const online = async () => {
      await guest.context.setOffline(false);
      await L.roomWhen(code, (r) => !!r.players['ゲスト'], 30000);
      await sleep(1500);
    };

    // ── 少しのあいだ切れて戻る ──
    await walk(guest, 'ArrowRight', 1500);
    const walked = await pos(guest);
    await offline();
    check('切れている間、ホストの画面には出さない', (await pos(host)).absent);
    await online();
    const back = await pos(guest);
    check('戻ると、切れる前の位置から続く（ほかの人が先へ進んでいなければ動かさない）', Math.abs(back.x - walked.x) < 0.5, { walked, back });
    await walk(guest, 'ArrowLeft', 700);
    const left = await pos(guest);
    check('戻ったあと、歩ける', left.x < back.x - 1, { back, left });
    const hs = await pos(host);
    check('ホストの画面でも、同じ位置に出る', Math.abs(hs.x - left.x) < 0.5 && !hs.absent && !hs.entered, { hs, left });

    // ── 切れている間に、ホストが先の区間へ進む ──
    await offline();
    const cps = await st(host, (s) => s.world.checkpoints);
    const target = await st(host, (s, E, cx) => {
      const me = s.world.players[0];
      me.x = cx + 0.4; me.y = E.surfaceY(s.world, me.x) - E.PH - 0.05; me.vx = 0; me.vy = 0; me.ground = null;
      return me.x;
    }, cps[2]);
    await L.until(async () => Math.abs((await pos(host, 1)).x - target) < 0.5, 4000);
    await sleep(800);
    const hostAt = await pos(host, 1);
    check('ホストは3つめの区間にいる', hostAt.x >= cps[2] && hostAt.x < cps[3], { hostAt, cps });
    const before = await pos(guest);
    check('参加者は、うしろの区間に残っている', before.x < cps[2], before);
    await online();
    const caught = await pos(guest);
    check('戻ると、いちばん後ろの人（ホスト）の区間のはじめに出る', Math.abs(caught.x - cps[2]) < 0.3, { caught, cp: cps[2] });
    await sleep(1500);
    const landed = await pos(guest);
    await walk(guest, 'ArrowLeft', 500);
    const moved = await pos(guest);
    check('出たところから歩ける', moved.x < landed.x - 0.5, { landed, moved });
    const hs2 = await pos(host);
    check('ホストの画面でも、そこに出る', Math.abs(hs2.x - moved.x) < 0.5 && !hs2.absent, { hs2, moved });
    await L.shot(guest, 'reconnect-guest');
    await L.shot(host, 'reconnect-host');

    // ── 読み込み直したときも、ほかの人が先の区間なら追いつく ──
    await st(host, (s, E, cx) => {
      const me = s.world.players[0];
      me.x = cx + 0.4; me.y = E.surfaceY(s.world, me.x) - E.PH - 0.05; me.vx = 0; me.vy = 0; me.ground = null;
      return 1;
    }, cps[3]);
    await sleep(1200);
    await guest.page.reload();
    await L.waitScreen(guest, 'game');
    await L.until(async () => Math.abs((await pos(guest)).x - cps[3]) < 0.3, 8000).catch(() => {});
    const reloaded = await pos(guest);
    check('読み込み直すと、ホストの区間のはじめに出る', Math.abs(reloaded.x - cps[3]) < 0.3, { reloaded, cp: cps[3] });
  } catch (e) {
    check('例外なし', false, e && e.stack || e);
  } finally {
    L.finish();
    await L.browser.close();
    server.close();
  }
})();
