// すとんブロック E2E その21: いない人をとばして、じゃまを送る（2026-12-28）
// 前は、退出した人・通信が切れた人へも送り、その人がもどるまで、だれの盤にも入らなかった。
// 4人（並びは メンター・あおい・はる・そら）。ブロックがひとりでに落ちないように止め、置いた結果を差しかえて送る。
// 通信が切れた人は、同じタブで別のページへ移って作る（もどると、続きから入る）
const L = require('./lib.cjs');
const { check, sleep, roomOf, roomWhen, text, visible, waitText, waitScreen, waitFor, key, shot, overflow } = L;

const NAMES = ['メンター', 'あおい', 'はる', 'そら'];
const waitFalling = (c, timeout = 9000) => c.page.waitForFunction(() => document.querySelector('#screen-play.active') && document.querySelector('#countdown').hidden, null, { timeout });
// 落ちないようにする（読み込み直しても効くように、しくみが読まれたときに差しかえる）
const freeze = (c) => c.page.addInitScript(() => {
  let v;
  Object.defineProperty(window, 'SutonEngine', { configurable: true, get: () => v, set: (x) => { x.move = () => false; v = x; } });
});
// つぎに置いた結果を差しかえて、すとん
async function drop(c, fake) {
  await c.page.evaluate((f) => {
    const E = window.SutonEngine, real = E.hardDrop;
    E.hardDrop = (g) => { E.hardDrop = real; return Object.assign(real(g), f); };
  }, fake);
  await key(c, 'Space');
}
// 送る相手・ねらっている人・押せない人・人数の文
const look = (c, sel = '#others') => c.page.evaluate((s) => {
  const names = (q) => [...document.querySelectorAll(s + ' [data-name]')].filter((el) => el.matches(q) || el.querySelector(q)).map((el) => el.dataset.name).join('・');
  return { to: names('.is-target'), aim: names('.sb-target__aim'), off: names('button:disabled'), n: document.querySelector('.sb-counter__sub')?.textContent || '' };
}, sel);
const seen = (c, want, sel) => waitFor(async () => { const v = await look(c, sel); return Object.keys(want).every((k) => v[k] === want[k]); }, 6000);

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 900 } });
  const A = await L.newClient('aoi', { viewport: { width: 1280, height: 900 } });
  const B = await L.newClient('haru');
  const C = await L.newClient('sora');
  const all = { 'メンター': H, 'あおい': A, 'はる': B, 'そら': C };
  for (const c of [H, A, B, C]) await freeze(c);
  const code = await L.createRoom(H, 'メンター');
  for (const name of NAMES.slice(1)) { await L.joinRoom(all[name], name, code); await waitText(H, '#lobbyPeople', name); }

  // いなくなる・もどる
  const here = (r, name) => (name === 'メンター' ? r.hostConnected === true : !!r.players?.[name]);
  async function cut(name) {
    await all[name].page.goto('about:blank');
    await roomWhen(code, (r) => !here(r, name));
  }
  async function back(name) {
    await L.open(all[name]);
    await waitFalling(all[name]);
    await roomWhen(code, (r) => here(r, name));
  }
  // name の人が送ると、to の人だけに届いて、ほかの人には来ない・だれにも届かないじゃまがのこらない
  const pending = (r, name) => Number(r.boards?.[name]?.pending) || 0;
  async function sends(label, name, fake, to) {
    const before = await roomOf(code);
    await drop(all[name], fake);
    const r = await roomWhen(code, (x) => to.every((t) => pending(x, t) > pending(before, t)) && !x.jama, 4000);
    const got = NAMES.filter((x) => x !== name && pending(r, x) > pending(before, x));
    check(label, got.join() === to.join() && !r.jama, { got, left: r.jama || null });
  }

  await H.page.click('label:has(input[name="roomMode"][value="battle"])');
  await H.page.click('label:has(input[name="roomFull"][value="clear"])');
  await H.page.click('label:has(input[name="roomTime"][value="300"])');
  await H.page.click('label:has(input[name="roomPick"][value="on"])');
  await roomWhen(code, (r) => r.settings.mode === 'battle' && r.settings.full === 'clear' && r.settings.time === 300 && r.settings.pick === true);
  await H.page.click('#btnStartGame');
  await Promise.all(NAMES.map((n) => waitFalling(all[n])));
  check('A1 はじめは並びのつぎの人', (await roomOf(code)).round.players.join() === NAMES.join() && await seen(A, { to: 'はる', off: '' }), await look(A));

  // ── 退出した人（からにしてつづける対戦では「ここまで」にならない）──
  await B.page.click('#btnPlayEnd');
  await waitScreen(B, 'top');
  check('A2 つぎの人が退出したら、そのつぎの人へ「送る」が移り、退出した人は押せない', await seen(A, { to: 'そら', off: 'はる' }) && (await text(A, '#others [data-name="はる"]')).includes('いまはいない'), await look(A));
  await sends('A3 そのつぎの人に届く', 'あおい', { attack: 3 }, ['そら']);
  await L.open(B, '?room=' + code);
  await waitScreen(B, 'join');
  await B.page.fill('#guestName', 'はる');
  await B.page.click('#btnJoinRoom');
  await waitFalling(B);
  check('A4 入り直したら、また送る相手になる', await seen(A, { to: 'はる', off: '' }), await look(A));

  // ── 送ってきた人の通信が切れた ──
  await key(C, 'Space'); // 来るじゃまを盤に入れて、0段にもどす
  await waitText(C, '#playJama', '0段');
  await sends('B1 そらは、送ってきた あおい に返す', 'そら', { attack: 2 }, ['あおい']);
  await key(A, 'Space');
  await waitText(A, '#playJama', '0段');
  check('B2 あおいの送る相手は、送ってきた そら', await seen(A, { to: 'そら' }), await look(A));
  await cut('そら');
  check('B3 送ってきた人の通信が切れたら、並びのつぎの人', await seen(A, { to: 'はる', off: 'そら' }), await look(A));
  await sends('B4 つぎの人に届く', 'あおい', { attack: 2 }, ['はる']);
  await back('そら');
  check('B5 もどってきたら、また送ってきた人', await seen(A, { to: 'そら', off: '' }), await look(A));
  check('B6 いない間のじゃまは、もどってきた人には来ない', (await text(C, '#playJama')) === '0段', await text(C, '#playJama'));

  // ── 選んだ人（ホスト）の通信が切れた ──
  await A.page.click('#others [data-name="メンター"]');
  check('C1 ホストを選ぶ', await seen(A, { to: 'メンター' }), await look(A));
  await cut('メンター');
  check('C2 選んだ人の通信が切れたら、いつもの相手', await seen(A, { to: 'そら', off: 'メンター' }), await look(A));
  await sends('C3 いつもの相手に届く', 'あおい', { attack: 1 }, ['そら']);
  await back('メンター');
  check('C4 もどってきたら、また選んだ人', await seen(A, { to: 'メンター', off: '' }), await look(A));
  await sends('C5 選んだ人に届く', 'あおい', { attack: 1 }, ['メンター']);

  // ── ねらってきた人みんなに送る（3人とも、送ってきた あおい をねらっている）──
  check('D1 ねらっている人は3人', await seen(A, { aim: 'メンター・はる・そら', n: 'いま 3人にねらわれている（送るじゃま＋2）' }), await look(A));
  await cut('そら');
  check('D2 いない人は、人数にも印にも入れない', await seen(A, { aim: 'メンター・はる', n: 'いま 2人にねらわれている（送るじゃま＋1）' }), await look(A));
  await A.page.click('#counterBtn');
  check('D3 「ねらってきた人みんなに送る」の印も、いる人だけ', await seen(A, { to: 'メンター・はる', off: 'そら' }), await look(A));
  await sends('D4 いる人だけに届く', 'あおい', { attack: 1 }, ['メンター', 'はる']);
  await shot(A, 'e2e21-wide');

  // ── 375px（名前の一覧）──
  await A.page.setViewportSize({ width: 375, height: 812 });
  await A.page.click('#counterBtn');
  check('E1 スマホの一覧でも、いない人をとばして印を付け、いない人は押せない', await seen(A, { to: 'はる', off: 'そら' }, '#othersList'), await look(A, '#othersList'));
  check('E2 いない人の行は、うすくする', await A.page.$eval('#othersList [data-name="そら"]', (el) => Number(getComputedStyle(el).opacity) < 0.7) && await A.page.$eval('#othersList [data-name="はる"]', (el) => getComputedStyle(el).opacity === '1'));
  check('E2b いない人の行には「いない」と出る。いる人は、いままでどおり段の数', (await L.text(A, '#othersList [data-name="そら"] .sb-otherlist__lines')) === 'いない' && /^\d+段/.test(await L.text(A, '#othersList [data-name="はる"] .sb-otherlist__lines')), await L.text(A, '#othersList'));
  check('E3 横にはみ出さない', (await overflow(A)) <= 0);
  await shot(A, 'e2e21-375');
  await A.page.setViewportSize({ width: 1280, height: 900 });

  // ── ほかにだれもいないときは、いままでどおり（送ってきた人あてに置いておき、もどったら受けとる）──
  await cut('メンター');
  await cut('はる');
  check('F1 ほかにだれもいなければ、とばさない', await seen(A, { to: 'そら', off: '' }), await look(A));
  await drop(A, { attack: 1 });
  check('F2 もどるまで、その人あてにのこる', Object.keys((await roomWhen(code, (r) => !!r.jama, 4000)).jama || {}).join() === 'そら');
  await back('そら');
  check('F3 もどったら受けとる', await waitFor(async () => /^[1-9]\d*段$/.test(await text(C, '#playJama'))) && !(await roomWhen(code, (r) => !r.jama, 4000)).jama, await text(C, '#playJama'));
  await back('メンター');
  await back('はる');

  // ── 段の数をくらべる＋じゃまあり（送る相手は選ばない）──
  await H.page.click('#btnPlayEnd');
  await waitScreen(H, 'result');
  await H.page.click('#btnAgain');
  await Promise.all(NAMES.map((n) => waitScreen(all[n], 'waiting')));
  await H.page.click('label:has(input[name="roomMode"][value="lines"])');
  await H.page.click('label:has(input[name="roomJama"][value="on"])');
  await H.page.click('label:has(input[name="roomPick"][value="off"])');
  await roomWhen(code, (r) => r.settings.mode === 'lines' && r.settings.jama === true && r.settings.pick === false);
  await H.page.click('#btnStartGame');
  await Promise.all(NAMES.map((n) => waitFalling(all[n])));
  // もどってきた人は並びが後ろになっているので、この回の並びで、あおいのつぎの人が退出する
  const order = (await roomOf(code)).round.players;
  const [gone, next] = order.slice(order.indexOf('あおい') + 1);
  await all[gone].page.click('#btnPlayEnd');
  await waitScreen(all[gone], 'top');
  await waitFor(async () => (await text(A, `#others [data-name="${gone}"]`)).includes('いまはいない'));
  check('G1 選べない回では、ほかの人の盤を押せない', !(await visible(A, '#counterBtn')) && !(await A.page.$('#others button')));
  await sends('G2 退出した人をとばして、そのつぎの人に届く', 'あおい', { lines: 2, rows: [] }, [next]);

  await sleep(300);
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
