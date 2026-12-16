// すとんブロック E2E その17: じゃまを送る相手の設定（2026-12-15 フィードバック）
// はじめは「送ってきた人に返す」: ほかの人の盤は押せない・「ねらってきた人みんなに送る」も出ない・ねらわれた人数で足さない。
// 待合室の「くわしい設定」で「押して選べる」にすると、ルームと回に入り、いまの設定にも出る（押して選ぶ動きは その5・7・11）
const L = require('./lib.cjs');
const { E, check, sleep, rest, roomOf, roomWhen, text, visible, waitText, waitFor, key, shot } = L;
const { ROOMS } = L;

const waitFalling = (c, timeout = 9000) => c.page.waitForFunction(() => document.querySelector('#screen-play.active') && document.querySelector('#countdown').hidden, null, { timeout });

// name の盤を「左はしだけあいた4段」にして読み込み直す（つぎに I が来る所から）。extra は盤に足すもの（back など）
async function setFourWell(c, code, R, name, extra = {}) {
  const well = E.emptyBoard();
  for (let y = E.H - 4; y < E.H; y++) for (let x = 1; x < E.W; x++) well[y][x] = 'jama';
  well[E.H - 5][8] = 'jama';
  const b = E.packBoard(well);
  let taken = 1;
  for (; taken < 40; taken++) if (E.restoreGame({ seed: R.seed, onFull: 'end' }, { b, taken }).piece.kind === 'I') break;
  await rest('PUT', `${ROOMS}/${code}/boards/${name}`, { round: R.id, b, lines: 0, pieces: 0, resets: 0, taken, hold: null, holdUsed: false, b2b: false, combo: -1, sent: 0, pending: 0, done: false, out: false, ...extra });
  await c.page.reload();
  await waitFalling(c);
}
async function dropFour(c) {
  await key(c, 'ArrowUp');
  await key(c, 'ArrowLeft', 5);
  await key(c, 'Space');
}

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { viewport: { width: 1280, height: 900 } });
  const A = await L.newClient('aoi', { viewport: { width: 1280, height: 900 } });
  const B = await L.newClient('haru', { viewport: { width: 1280, height: 900 } });
  const N = await L.newClient('narrow', { viewport: { width: 375, height: 760 } });
  const code = await L.createRoom(H, 'メンター');
  await L.joinRoom(A, 'あおい', code);
  await L.joinRoom(B, 'はる', code);
  await L.joinRoom(N, 'そら', code);
  await waitText(H, '#lobbyPeople', 'そら');
  await H.page.evaluate(() => { document.getElementById('moreSettings').open = true; });

  // 待合室: 段の数をくらべる・じゃまなしでは出さない → じゃまありで出る → 対戦でも出る。はじめは「送ってきた人に返す」
  check('P1 じゃまなしでは「じゃまを送る相手」を出さない', !(await visible(H, '#fsPick')));
  await H.page.click('label:has(input[name="roomJama"][value="on"])');
  await roomWhen(code, (r) => r.settings.jama === true);
  check('P2 じゃまありで出る', await visible(H, '#fsPick'));
  check('P3 はじめは「送ってきた人に返す」', await H.page.$eval('input[name="roomPick"][value="off"]', (el) => el.checked));
  await H.page.click('label:has(input[name="roomMode"][value="battle"])');
  await H.page.click('label:has(input[name="roomTime"][value="0"])');
  let room = await roomWhen(code, (r) => r.settings.mode === 'battle' && r.settings.time === 0);
  check('P4 対戦でも出て、ルームの設定は選べない（pick: false）', (await visible(H, '#fsPick')) && room.settings.pick === false, room.settings);

  // 「押して選べる」にすると、ルームに入り、見出しの横と参加者のいまの設定に出る。もどすと消える
  await H.page.click('label:has(input[name="roomPick"][value="on"])');
  room = await roomWhen(code, (r) => r.settings.pick === true);
  check('P5 「押して選べる」がルームに入る', room.settings.pick === true);
  check('P6 くわしい設定の見出しの横に出る', (await text(H, '#moreSub')).includes('送る相手を選べる'), await text(H, '#moreSub'));
  check('P7 参加者のいまの設定に出る', await waitFor(async () => (await text(A, '#lobbySettings')).includes('送る相手を選べる')), await text(A, '#lobbySettings'));
  await H.page.click('label:has(input[name="roomPick"][value="off"])');
  room = await roomWhen(code, (r) => r.settings.pick === false);
  check('P8 もどすと、いまの設定から消える', await waitFor(async () => !(await text(A, '#lobbySettings')).includes('送る相手を選べる')));
  await shot(H, 'e2e17-lobby');

  // はじめる: 回に pick: false。ほかの人の盤はボタンでなく、ねらってきた人みんなに送るも出ない（広い画面・375px）
  await H.page.click('#btnStartGame');
  await Promise.all([H, A, B, N].map((c) => waitFalling(c)));
  const R = (await roomOf(code)).round;
  check('P9 回に pick: false が入る', R.pick === false, R);
  check('P10 並びは メンター・あおい・はる・そら', JSON.stringify(R.players) === JSON.stringify(['メンター', 'あおい', 'はる', 'そら']), R.players);
  await waitFor(async () => (await A.page.$$('#others .sb-mini')).length === 3);
  check('P11 ほかの人の盤は押せない（ボタンにならない）', (await A.page.$$('#others button, #others .sb-target')).length === 0);
  check('P12 「押した人にじゃまを送る」「ねらってきた人みんなに送る」を出さない', !(await visible(A, '#othersHint')) && (await A.page.$('#counterBtn')) === null);
  check('P13 375px でも名前の一覧は押せず、「みんなに返す」も出ない', (await N.page.$$('#othersList button')).length === 0 && (await N.page.$('#counterBtn')) === null && (await N.page.$$('#othersList li')).length === 3);
  await shot(A, 'e2e17-play');
  await shot(N, 'e2e17-play-375');

  // メンター（あおいがつぎ）と、はる（送ってきた人をあおいにしておく）の2人があおいをねらう。
  // あおいが4段消すと、送ってきたメンターへ4段（ねらわれた人数で足さない。選べるときなら＋1で5段）
  await setFourWell(H, code, R, 'メンター');
  await dropFour(H);
  check('P14 あおいに4段届き、送ってきた人を盤に書く', (await roomWhen(code, (r) => r.boards?.['あおい']?.back === 'メンター')).boards['あおい'].back === 'メンター');
  await setFourWell(B, code, R, 'はる', { back: 'あおい' });
  await setFourWell(A, code, R, 'あおい', { back: 'メンター', pending: 0 });
  await dropFour(A);
  room = await roomWhen(code, (r) => Number(r.boards?.['あおい']?.sent) > 0);
  check('P15 2人にねらわれていても、送るのは4段（足さない）', Number(room.boards['あおい'].sent) === 4, room.boards['あおい'].sent);
  // 届いたじゃまは、受けとった人の画面がすぐ jama/ から消して自分の盤の「来るじゃま」に移す（receiveJama）。
  // jama/ に残っているかは間に合わないことがあるので、受けとったあとの盤（pending・back）で見る
  const got = await roomWhen(code, (r) => r.boards?.['メンター']?.back === 'あおい' && Number(r.boards['メンター'].pending) === 4);
  const jam = Object.entries(got.jama || {}).flatMap(([to, v]) => Object.values(v || {}).map((x) => ({ to, ...x }))).filter((x) => x.from === 'あおい');
  check('P16 送ってきた人（メンター）にだけ届く', got.boards['メンター'].back === 'あおい' && Number(got.boards['メンター'].pending) === 4
    && ['はる', 'そら'].every((n) => !Number(got.boards?.[n]?.pending)) && jam.every((x) => x.to === 'メンター'),
    { boards: Object.fromEntries(['メンター', 'はる', 'そら'].map((n) => [n, { pending: got.boards?.[n]?.pending, back: got.boards?.[n]?.back }])), jam });
  check('P17 盤に選んだ相手（to）を書かない', !room.boards['あおい'].to, room.boards['あおい']);
  check('P18 「人にねらわれて」の一言を出さない', !(await text(A, '#playNote').catch(() => '')).includes('ねらわれ'));
  check('P19 エラーなし', [H, A, B, N].every((c) => c.errors.length === 0), [H, A, B, N].flatMap((c) => c.errors));
  await sleep(300);
  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
