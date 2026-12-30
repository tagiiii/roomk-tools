// たとえならべ E2E その3: 結果のお祝いの言葉（2026-12-28 オーナー判断）
//  全員が宣言して全部合っていたら「パーフェクト！全員正解！」、まだの人がいて、宣言した2人以上が全部合っていたら「ぴったりそろった！」
//  言葉は答え合わせの瞬間に決めて、結果を見ているあいだに人が抜けても変えない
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
    let clients = [host, sora, midori, watcher];

    // 1回ぶん: numbers の数字にして、order の順に宣言し、答え合わせまで進める
    const round = async (start, numbers, order, finish = () => host.page.click('#btn-finish-game')) => {
      await sleep(600);
      await host.page.click(start);
      for (const c of Object.values(who)) await waitScreen(c, 'revealing');
      for (const [n, v] of Object.entries(numbers)) await rest('PUT', `${L.ROOMS}/${code}/players/${n}/number`, v);
      for (const [n, v] of Object.entries(numbers)) await roomWhen(code, (r) => r.players[n].number === v);
      await sleep(600);
      for (const c of Object.values(who)) { await c.page.click('#flip-card'); await c.page.click('#btn-confirm-number'); }
      for (const n of Object.keys(numbers)) if (!who[n]) await rest('PUT', `${L.ROOMS}/${code}/players/${n}/ready`, true); // 画面を開いていない、データだけの人（つばさ）
      await host.page.click('#revealing-theme-options button >> nth=1');
      await host.page.waitForSelector('#btn-start-playing', { state: 'visible' });
      await host.page.click('#btn-start-playing');
      for (const c of Object.values(who)) await waitScreen(c, 'playing');
      await sleep(600);
      for (const n of order) {
        if (!who[n]) await rest('PUT', `${L.ROOMS}/${code}/players/${n}/declaredAt`, Date.now());
        else {
          await who[n].page.click('#btn-declare');
          await who[n].page.click('#declare-confirm button:has-text("宣言する")');
        }
        await roomWhen(code, (r) => r.players[n].declaredAt != null);
        await sleep(150); // 宣言の時刻の見積もりのずれで、順番が入れかわらないように
      }
      await finish();
      for (const c of Object.values(who)) await waitScreen(c, 'result');
      await waitText(watcher, '#watch-body', '人正解！');
    };
    // お祝いの言葉（出ていなければ空）
    const cheer = (c) => c.page.evaluate(() => [...document.querySelectorAll('.ito-perfect-msg')].filter((e) => e.getClientRects().length)
      .map((e) => { const x = e.cloneNode(true); x.querySelectorAll('.material-symbols-rounded').forEach((i) => i.remove()); return x.textContent.trim(); }).join('/'));
    const same = async (label, want, score) => {
      for (const c of clients) check(`${label} [${c.label}]`, (await cheer(c)) === want, await cheer(c));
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

    // 「答え合わせ」が届いたあと、返事の前に通信が切れた（続けて2回押している）
    const finishes = await L.stats(host, 'finish');
    await round('#btn-play-again', { メンター: 10, そら: 40, みどり: 70 }, ['メンター', 'そら'], () => host.page.evaluate(() => {
      window.__msgs = [];
      new MutationObserver(() => { const t = document.getElementById('app-toast'); if (t?.textContent) window.__msgs.push(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      const b = document.getElementById('btn-finish-game');
      b.click(); b.click();
      firebase.database().goOffline();
      setTimeout(() => firebase.database().goOnline(), 400);
    }));
    await sleep(1500);
    await same('J 返事の前に切れても、つながれば結果へ進む', 'ぴったりそろった！', '2/2');
    const said = await host.page.evaluate(() => window.__msgs.filter((t) => t.includes('進めませんでした')));
    check('J 進んだのに「進めませんでした」とは出ない', !said.length, said);
    check('J 利用回数は1回だけ', (await L.stats(host, 'finish')) === finishes + 1, await L.stats(host, 'finish') - finishes);
    // 結果を見ているあいだに人が抜けても、言葉は変わらない
    await round('#btn-play-again', { メンター: 10, そら: 40, みどり: 70 }, ['メンター', 'そら']);
    await same('G まだの人がいる', 'ぴったりそろった！', '2/2');
    await sleep(600);
    await midori.page.locator('#screen-result button:visible', { hasText: '退出する' }).click();
    await roomWhen(code, (r) => !r.players.みどり);
    await sleep(400);
    delete who.みどり;
    clients = [host, sora, watcher];
    await same('G まだの人が抜けても、「全員正解」に変わらない', 'ぴったりそろった！', '2/2');
    for (const [tag, order, before, score, after] of [
      ['H 全員正解のあと', ['メンター', 'そら', 'つばさ'], 'パーフェクト！全員正解！', '3/3', '2/2'],
      ['I 順がちがう人がいたあと', ['つばさ', 'メンター', 'そら'], '', '0/3', '2/2'],
    ]) {
      await rest('PUT', `${L.ROOMS}/${code}/players/つばさ`, { isHost: false, number: 0, ready: false, presenceVersion: 1, connections: { test: true } });
      await roomWhen(code, (r) => !!r.players.つばさ);
      await round('#btn-play-again', { メンター: 10, そら: 40, つばさ: 70 }, order);
      await same(tag, before, score);
      await rest('DELETE', `${L.ROOMS}/${code}/players/つばさ`);
      await waitText(sora, '#result-score', after);
      await sleep(300);
      await same(`${tag}に、その人が外れても変わらない`, before, after);
    }
    check('通し: ルームが残っている', !!(await roomOf(code)));
  } catch (e) {
    console.error(e);
    L.T.failures.push('exception: ' + e.message);
  }
  await finishAll(server);
})();
