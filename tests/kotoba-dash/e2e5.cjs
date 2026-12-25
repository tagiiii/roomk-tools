// ことばダッシュ！ E2E その5（2026-12-25）: こたえが出たあとに届いた正解・画面に残るもの
// 問題は決まった言葉に差しかえて、毎回同じ流れで確かめる
const L = require('./lib.cjs');
const { check, sleep, roomOf, rest } = L;

const word = (w, path = 'rtl') => ({ kind: path === 'rtl' ? 'plain' : 'dir', input: true, answer: w, reveal: w, hint: '', prompt: 'なんて書いてあった？', sprites: [{ text: w, path, lane: 0.5, t0: 0, dur: 1 }] });

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const host = await L.newClient('host');
  const guest = await L.newClient('guest', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(host, 'ほすと');
  await L.joinRoom(guest, 'あおい', code);
  await L.waitText(host, '#lobbyPlayers', 'あおい');
  await rest('PATCH', `${L.ROOMS}/${code}/settings`, { limit: 0, auto: 'off' });
  await host.page.click('#btnStart');
  await L.waitVisible(guest, '#screen-q');
  await rest('PUT', `${L.ROOMS}/${code}/qs`, [word('にんじん'), word('たんぽぽ')]);

  // 1問め: 切れているあいだに正しくこたえる → こたえが出てから届く → 数にも入る
  await L.waitAnswerable(guest);
  await guest.context.setOffline(true);
  await sleep(300);
  await L.answerNow(guest, code, 'right');
  await host.page.click('#btnReveal');
  await L.waitVisible(host, '#btnNext');
  await guest.context.setOffline(false);
  let arrived = false;
  for (let i = 0; i < 60 && !arrived; i++) { await sleep(500); arrived = (await roomOf(code)).answers?.[0]?.['あおい']?.ok === true; }
  check('A1 こたえが出たあとに届いている', arrived && (await roomOf(code)).q.revealed === true);
  await L.waitText(guest, '#qMine', 'あたり！', 20000);
  await sleep(500);
  check('A2 「あたり！」なら、当たりの数にも入る', (await L.text(guest, '#qMe')) === '1', await L.text(guest, '#qMe'));

  // 2問め
  await host.page.click('#btnNext');
  await L.waitText(guest, '#qNo', '2 / 2');
  await L.waitAnswerable(guest);
  await L.answerNow(guest, code, 'right');
  await L.waitText(guest, '#qSent', 'こたえたよ');
  check('A3 こたえが出るまでは、数をふやさない', (await L.text(guest, '#qMe')) === '1', await L.text(guest, '#qMe'));
  await host.page.click('#btnReveal');
  await L.waitText(guest, '#qMe', '2');
  await host.page.click('#btnNext');
  await L.waitVisible(guest, '#screen-result');
  check('A4 結果の数と、色のついた言葉がそろう', (await L.text(guest, '#resMe')).includes('2 こ')
    && await guest.page.evaluate(() => document.querySelectorAll('#resWords li.is-hit').length === 2), await L.text(guest, '#resMe'));
  check('A5 ホストの結果にも出る', (await L.text(host, '#resPeople')).includes('あおい2 こ'), await L.text(host, '#resPeople'));

  // もう一度はじめて、決まった問題を入れる
  const again = async (qs) => {
    await rest('PATCH', `${L.ROOMS}/${code}`, { status: 'waiting', qs: null, q: null, inRound: null, answers: null });
    await L.waitVisible(host, '#screen-lobby');
    await host.page.click('#btnStart');
    await L.waitVisible(guest, '#screen-q');
    await rest('PUT', `${L.ROOMS}/${code}/qs`, qs);
    await L.waitAnswerable(guest);
  };
  const typed = () => guest.page.inputValue('#qInput');

  // 書きかけの文字: もう一回流しても残る。つぎの問題には残らない
  await again([word('ひまわり'), word('たんぽぽ')]);
  await guest.page.fill('#qInput', 'ひまわ');
  await host.page.click('#btnReplay');
  await guest.page.waitForFunction(() => document.querySelector('#qForm').hidden);
  await L.waitAnswerable(guest);
  check('B1 もう一回流しても、書きかけは残る', (await typed()) === 'ひまわ', await typed());
  await host.page.click('#btnReveal');
  await host.page.click('#btnNext');
  await L.waitText(guest, '#qNo', '2 / 2');
  await L.waitAnswerable(guest);
  check('B2 つぎの問題の欄は空', (await typed()) === '', await typed());
  await L.shot(guest, '20-next-empty-375');

  // 下から上へ流れる長い言葉（ゆっくりもう一度のときに測る。流し方は問題のときと同じ）
  for (const width of [375, 320]) {
    await guest.page.setViewportSize({ width, height: 812 });
    await again([word('ジェットコースター', 'up'), word('たんぽぽ')]);
    await host.page.click('#btnReveal');
    const box = await guest.page.waitForFunction(() => {
      const n = document.querySelector('.kd-word');
      const s = document.querySelector('#qField').getBoundingClientRect();
      if (!n || n.style.visibility !== 'visible' || n.getBoundingClientRect().top > s.top + s.height * 0.6) return null;
      const r = n.getBoundingClientRect();
      return { text: n.textContent, left: Math.round(r.left - s.left), right: Math.round(s.right - r.right), font: getComputedStyle(n).fontSize };
    }, null, { polling: 'raf' }).then((h) => h.jsonValue());
    await L.shot(guest, `21-up-${width}`);
    check(`C 下から上の9文字が切れない ${width}`, box.text === 'ジェットコースター' && box.left >= 0 && box.right >= 0, box);
  }

  // 長い英語の選択肢（幅320px）
  const en = ['strawberry', 'watermelon', 'marshmallow'];
  await again([word('ひまわり'), { kind: 'fake', input: false, answer: en[0], reveal: en[0], options: en, hint: '', prompt: '★のついた言葉はどれ？', sprites: en.map((t, i) => ({ text: t, path: 'rtl', lane: 0.2 + 0.3 * i, t0: 0, dur: 1, small: true, real: i === 0 })) }]);
  await host.page.click('#btnReveal');
  await host.page.click('#btnNext');
  await L.waitVisible(guest, '.kd-choice');
  const out = await guest.page.evaluate(() => [...document.querySelectorAll('.kd-choice')].filter((b) => {
    const r = document.createRange(); r.selectNodeContents(b);
    const t = r.getBoundingClientRect(); const q = b.getBoundingClientRect();
    return t.left < q.left || t.right > q.right || q.right > document.documentElement.clientWidth;
  }).map((b) => b.textContent));
  check('D 英語の選択肢がはみ出さない 320', out.length === 0 && (await L.overflow(guest)) <= 0, { out, over: await L.overflow(guest) });
  await L.shot(guest, '22-choices-320');

  // 途中参加の案内（最後の問題のときは、つぎの回から）
  const late = await L.newClient('late', { viewport: { width: 375, height: 812 } });
  await L.joinRoom(late, 'あとから', code);
  await L.waitVisible(late, '#qWait');
  check('E 最後の問題で入った人への案内', (await L.text(late, '#qWait')) === 'つぎの回から参加できるよ', await L.text(late, '#qWait'));
  await L.shot(late, '23-late-last-375');

  // 通信を切っているあいだの接続の失敗は、ブラウザーが出す（想定どおり）
  guest.errors = guest.errors.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x));
  await L.finishAll(server);
})().catch((e) => { console.log(e.stack); process.exit(1); });
