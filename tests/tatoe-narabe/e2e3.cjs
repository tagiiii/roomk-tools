// たとえならべ E2E その3: 結果のお祝いの言葉（2026-12-28 オーナー判断）
//  全員が宣言して全部合っていたら「パーフェクト！全員正解！」、まだの人がいて、宣言した2人以上が全部合っていたら「ぴったりそろった！」
//  数字は配られたあとに決まった値へ書きかえて、順番をはっきりさせる
const L = require('./lib.cjs');
const { check, sleep, rest, roomOf, roomWhen, text, waitText, visible, waitScreen, createRoom, joinRoom, finishAll } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  try {
    const host = await L.newClient('host', { viewport: { width: 1280, height: 720 } });
    const sora = await L.newClient('sora', { viewport: { width: 375, height: 812 } });
    const midori = await L.newClient('midori', { viewport: { width: 320, height: 568 } });
    const watcher = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
    const code = await createRoom(host, 'メンター');
    await joinRoom(sora, 'そら', code);
    await joinRoom(midori, 'みどり', code);
    await L.open(watcher, '?watch=' + code);
    await waitScreen(watcher, 'watch');
    const who = { メンター: host, そら: sora, みどり: midori };

    // 1回ぶん: numbers の数字にして、order の順に宣言し、答え合わせまで進める
    const round = async (start, numbers, order) => {
      await sleep(600);
      await host.page.click(start);
      for (const c of Object.values(who)) await waitScreen(c, 'revealing');
      for (const [n, v] of Object.entries(numbers)) await rest('PUT', `${L.ROOMS}/${code}/players/${n}/number`, v);
      for (const [n, v] of Object.entries(numbers)) await roomWhen(code, (r) => r.players[n].number === v);
      await sleep(600);
      for (const c of Object.values(who)) { await c.page.click('#flip-card'); await c.page.click('#btn-confirm-number'); }
      await host.page.click('#revealing-theme-options button >> nth=1');
      await host.page.waitForSelector('#btn-start-playing', { state: 'visible' });
      await host.page.click('#btn-start-playing');
      for (const c of Object.values(who)) await waitScreen(c, 'playing');
      await sleep(600);
      for (const n of order) {
        await who[n].page.click('#btn-declare');
        await who[n].page.click('#declare-confirm button:has-text("宣言する")');
        await roomWhen(code, (r) => r.players[n].declaredAt != null);
        await sleep(150); // 宣言の時刻の見積もりのずれで、順番が入れかわらないように
      }
      await host.page.click('#btn-finish-game');
      for (const c of Object.values(who)) await waitScreen(c, 'result');
      await waitText(watcher, '#watch-body', '人正解！');
    };
    // お祝いの言葉（出ていなければ空）
    const cheer = (c) => c.page.evaluate(() => [...document.querySelectorAll('.ito-perfect-msg')].filter((e) => e.getClientRects().length)
      .map((e) => { const x = e.cloneNode(true); x.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove()); return x.textContent.trim(); }).join('/'));
    const same = async (label, want, score) => {
      for (const c of [host, sora, midori, watcher]) check(`${label} [${c.label}]`, (await cheer(c)) === want, await cheer(c));
      check(`${label} 点`, (await text(sora, '#result-score')) === score, await text(sora, '#result-score'));
    };

    await round('#btn-start-game', { メンター: 10, そら: 40, みどり: 70 }, ['メンター', 'そら']);
    await same('A まだの人がいて、2人とも合っている', 'ぴったりそろった！', '2/2');
    for (const c of [sora, midori, watcher]) await c.page.screenshot({ path: `${L.OUT}/cheer-a-${c.label}.png` });
    check('A 320px ではみ出さない', (await L.overflow(midori)) <= 0);

    await round('#btn-play-again', { メンター: 10, そら: 40, みどり: 70 }, ['メンター', 'そら', 'みどり']);
    await same('B 全員が宣言して、全部合っている', 'パーフェクト！全員正解！', '3/3');

    await round('#btn-play-again', { メンター: 10, そら: 40, みどり: 70 }, ['そら']);
    await same('C 宣言したのが1人だけ', '', '1/1');

    await round('#btn-play-again', { メンター: 10, そら: 40, みどり: 70 }, ['そら', 'メンター']);
    await same('D 2人の順がちがう', '', '0/2');

    await round('#btn-play-again', { メンター: 10, そら: 40, みどり: 70 }, []);
    await same('E だれも宣言していない', '', '0/0');

    await round('#btn-play-again', { メンター: 30, そら: 30, みどり: 70 }, ['そら', 'メンター', 'みどり']);
    await same('F 同じ数字の人は、どちらが先でも全員正解', 'パーフェクト！全員正解！', '3/3');
    check('通し: ルームが残っている', !!(await roomOf(code)));
  } catch (e) {
    console.error(e);
    L.T.failures.push('exception: ' + e.message);
  }
  await finishAll(server);
})();
