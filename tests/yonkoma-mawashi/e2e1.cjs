// 4コマまわし E2E その1: ホスト・参加者2人（＋途中参加1人）で、待合室 → 4コマ書く → 読む → 2回め → おしまい → もう一回 まで通す
const L = require('./lib.cjs');
const { check, sleep, roomOf } = L;

const arr = (v) => (Array.isArray(v) ? v : (v ? Object.values(v) : []));
const count = (c, sel) => c.page.evaluate((s) => document.querySelectorAll(s).length, sel);
const disabled = (c, sel) => c.page.evaluate((s) => document.querySelector(s).disabled, sel);
const waitStep = (c, n) => L.waitText(c, '#wRound', `${n + 1}コマ目`);
// 1コマ書いて送る。さいごの人が送るとすぐ次へ進むので、「送ったよ」か、画面が次へ進んだかのどちらかを待つ
async function writeKoma(c, text, pic) {
  await L.waitVisible(c, '#wFormBox');
  const before = await L.text(c, '#wRound');
  await c.page.fill('#wText', text);
  if (pic) await c.page.click(`#wIcons .ym-icon[aria-label="${pic}"]`);
  await c.page.click('#wSend');
  await c.page.waitForFunction((b) => {
    const sent = document.querySelector('#wSent');
    return (!sent.hidden && sent.getClientRects().length > 0) || document.querySelector('#wRound').textContent !== b || !document.querySelector('#screen-write').classList.contains('active');
  }, before, { timeout: 8000 });
}

// 続けてめくるときは、二度押しの守り（500ミリ秒）より間をあける
async function turnKoma(c) { await sleep(550); await c.page.click('#btnKoma'); }

(async () => {
  await L.loadRules();
  const server = await L.startServer();
  await L.launch();
  const host = await L.newClient('host');
  const yu = await L.newClient('yu');
  const mio = await L.newClient('mio', { viewport: { width: 375, height: 812 } });
  // 375px の参加者だけアイコンフォントを取得できない状態にする。
  await mio.page.route('https://fonts.googleapis.com/**', (route) => {
    if (route.request().url().includes('Material+Symbols')) {
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    return route.fallback();
  });
  const late = await L.newClient('late');

  // はじめの画面（入口の型・絵）
  await L.open(host);
  check('top: entry visible', await L.visible(host, '#screen-top .app-entry'));
  await sleep(400);
  check('top: illustration', await host.page.evaluate(() => { const i = document.querySelector('#screen-top .app-illust'); return !!i && i.naturalWidth > 0; }));
  await L.shot(host, '01-top');

  const code = await L.createRoom(host, 'ホスト');
  const r0 = await roomOf(code);
  check('create: room waiting', r0?.status === 'waiting');
  check('create: defaults', r0.settings.hostPlays === true && r0.settings.see === 'prev', r0.settings);
  check('stats: room-create', await L.waitStats(host, 'room-create', 1));
  check('lobby: start disabled alone', await disabled(host, '#btnStart'));
  check('lobby: host has no toy', !(await L.visible(host, '#toyCard')));
  await L.joinRoom(yu, 'ゆう', code);
  await L.joinRoom(mio, 'みお', code);
  await L.waitText(host, '#lobbyPlayers', 'みお');
  check('link: ?room removed after join', !(await yu.page.evaluate(() => location.search.includes('room'))));
  check('lobby: guest sees summary only', (await L.visible(yu, '#lobbyInfo')) && !(await L.visible(yu, '#lobbyHost')));
  check('lobby: flow has 3 steps', (await count(yu, '.ym-flow li')) === 3);
  check('lobby: count', (await L.text(host, '#lobbyCount')) === '3人');

  // 待っているあいだのおまかせ4コマ（参加する人の待合室）
  check('toy: guest sees it in lobby', await L.visible(yu, '#toyCard'));
  check('toy: 1 open 3 blank', (await count(yu, '#toyKomas .ym-koma')) === 4 && (await count(yu, '#toyKomas .ym-koma--blank')) === 3);
  for (let i = 0; i < 3; i += 1) await yu.page.click('#toyNext');
  check('toy: all open', (await count(yu, '#toyKomas .ym-koma--blank')) === 0 && (await L.visible(yu, '#toyNew')) && !(await L.visible(yu, '#toyNext')));
  const toy1 = await L.text(yu, '#toyKomas');
  await yu.page.click('#toyNew');
  check('toy: new story', (await L.text(yu, '#toyKomas')) !== toy1 && (await count(yu, '#toyKomas .ym-koma--blank')) === 3);
  check('toy: nothing written to room', !JSON.stringify(await roomOf(code)).includes('toy'));
  await L.shot(host, '02-lobby-host');
  await L.shot(mio, '03-lobby-guest-375');
  check('lobby 375: no overflow', (await L.overflow(mio)) <= 0);

  // はじめる → 1コマ目
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#screen-write');
  check('stats: start/players-3/see-prev', (await L.waitStats(host, 'start', 1)) && (await L.waitStats(host, 'players-3', 1)) && (await L.waitStats(host, 'see-prev', 1)));
  let room = await roomOf(code);
  check('write: order has 3', arr(room.order).length === 3 && room.step === 0, room.order);
  check('write: step bar', (await L.text(yu, '#wSteps .is-now b')) === '起');
  check('write: no previous koma at step 0', (await count(yu, '#wPrev .ym-koma')) === 0 && !(await L.visible(yu, '#wFrom')));
  check('write: send disabled when empty', await disabled(yu, '#wSend'));
  check('write: 72 icons', (await count(yu, '#wIcons .ym-icon')) === 72);
  check('write: placeholder example', (await yu.page.evaluate(() => document.querySelector('#wText').placeholder)).startsWith('例: '));

  // 書き出しのボタン・絵・下見
  await yu.page.click('#wStarters .ym-chip');
  check('write: starter inserted', (await yu.page.inputValue('#wText')) === 'ある日、');
  await yu.page.fill('#wText', 'ある日、ゆうの起<b>x</b>');
  await yu.page.click('#wIcons .ym-icon[aria-label="ロケット"]');
  check('write: preview shows text and pic', (await L.text(yu, '#wMine .ym-koma__text')) === 'ある日、ゆうの起<b>x</b>' && (await L.text(yu, '#wMine .ym-koma__pic')) === 'rocket_launch');
  check('write: no html injected', (await count(yu, '#wMine b')) === 0);
  await L.shot(yu, '04-write-step0');
  await yu.page.click('#wSend');
  await L.waitVisible(yu, '#wSent');
  check('write: sent koma shown', (await L.text(yu, '#wSentKoma .ym-koma__text')).includes('ゆうの起'));
  check('write: toy while waiting', await L.visible(yu, '#toyCard'));
  check('write: sub stored', (await roomOf(code)).sub['ゆう'].p === 'rocket_launch');
  await L.waitText(host, '#wProgress', '1 / 3');

  // 読み直しても送ったまま。書きなおす
  await yu.page.reload();
  await L.gate(yu);
  await L.waitVisible(yu, '#wSent');
  check('reload: still sent', (await L.text(yu, '#wSentKoma .ym-koma__text')).includes('ゆうの起'));
  await yu.page.click('#wRedo');
  await L.waitVisible(yu, '#wFormBox');
  check('redo: text kept', (await yu.page.inputValue('#wText')).includes('ゆうの起'));
  await yu.page.fill('#wText', 'ゆうの起なおし');
  await yu.page.click('#wSend');
  await L.waitVisible(yu, '#wSent');

  // 候補から選ぶ（375px）
  await mio.page.click('#wCandOpen');
  check('cand: 3 shown', (await count(mio, '#wCands .ym-cand')) === 3);
  const cand1 = await L.text(mio, '#wCands');
  await mio.page.click('#wMore');
  check('cand: more gives new', (await L.text(mio, '#wCands')) !== cand1);
  await mio.page.click('#wCands .ym-cand');
  const mioText = await mio.page.inputValue('#wText');
  check('cand: fills text within 40', mioText.length > 5 && mioText.length <= 40, mioText);
  check('write 375: フォントなしでも全ての絵の名前が見える', await mio.page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#wIcons .ym-icon')];
    return buttons.length > 0 && buttons.every((button) => {
      const label = button.querySelector('[data-label]');
      return label && label.offsetWidth > 0 &&
        getComputedStyle(label, '::before').content === JSON.stringify(button.getAttribute('aria-label'));
    });
  }));
  check('write 375: no overflow', (await L.overflow(mio)) <= 0);
  await L.shot(mio, '05-write-cands-375');
  await mio.page.click('#wSend');
  await L.waitVisible(mio, '#wSent');

  // Enter で送る（ホスト）→ みんな送ったので自動で2コマ目へ
  await host.page.fill('#wText', 'ホストの起');
  await host.page.press('#wText', 'Enter');
  await waitStep(yu, 1);
  await waitStep(host, 1);
  await waitStep(mio, 1);
  room = await roomOf(code);
  check('advance: step 1, 3 stories of 1', room.step === 1 && arr(room.stories).length === 3 && arr(room.stories).every((s) => arr(s).length === 1) && !room.sub, room.stories);
  const firsts = arr(room.stories).map((s) => arr(s)[0].t);
  check('advance: all texts kept', ['ゆうの起なおし', 'ホストの起', mioText].every((t) => firsts.includes(t)), firsts);
  // 回ってきたのは、ほかの人の1コマ目
  const yuPrev = await L.text(yu, '#wPrev .ym-koma__text');
  check('rotate: yu sees another story', firsts.includes(yuPrev) && yuPrev !== 'ゆうの起なおし', yuPrev);
  check('rotate: from note', await L.visible(yu, '#wFrom'));
  check('write: draft cleared', (await yu.page.inputValue('#wText')) === '');

  // 途中参加: この回は見るだけ（おまかせ4コマ）
  await L.joinRoom(late, 'おそ', code);
  await L.waitVisible(late, '#wWatch');
  check('late: watches with toy', (await L.visible(late, '#toyCard')) && !(await L.visible(late, '#wFormBox')));

  // 2コマ目
  await writeKoma(yu, 'ゆうの承', 'ピザ');
  await writeKoma(mio, 'みおの承');
  await writeKoma(host, 'ホストの承');
  await waitStep(yu, 2);
  // 直前の1コマだけ見える（1コマ目はひみつ）
  check('see prev: 1 secret + 1 open', (await count(yu, '#wPrev .ym-koma--secret')) === 1 && (await count(yu, '#wPrev .ym-koma')) === 2);
  check('see prev: secret hides text', (await L.text(yu, '#wPrev .ym-koma--secret .ym-koma__text')) === 'ひみつ（あとのお楽しみ）' && (await L.text(yu, '#wPrev .ym-koma--secret .ym-koma__pic')) === 'lock');
  await L.shot(yu, '06-write-step2');

  // 3コマ目: みおを待たずに進む（おまかせで入る）
  await writeKoma(yu, 'ゆうの転');
  await writeKoma(host, 'ホストの転');
  await L.waitText(host, '#wProgress', '2 / 3');
  await host.page.click('#btnAdvance');
  await waitStep(mio, 3);
  room = await roomOf(code);
  const thirds = arr(room.stories).map((s) => arr(s)[2]);
  check('skip wait: filled automatically', thirds.every((k) => k && k.t) && thirds.filter((k) => !['ゆうの転', 'ホストの転'].includes(k.t)).length === 1, thirds);

  // 4コマ目 → 読む画面
  await writeKoma(yu, 'ゆうの結');
  await writeKoma(mio, 'みおの結');
  await writeKoma(host, 'ホストの結');
  await L.waitVisible(yu, '#screen-show');
  await L.waitVisible(late, '#screen-show');
  room = await roomOf(code);
  check('show: 3 stories of 4', room.status === 'show' && arr(room.stories).every((s) => arr(s).length === 4) && arr(room.show.order).length === 3);
  check('show: toy hidden', !(await L.visible(yu, '#toyCard')));
  check('show: 1 open 3 blank', (await count(yu, '#sKomas .ym-koma--blank')) === 3);
  check('show: guest has no host box', !(await L.visible(yu, '#sHost')) && (await L.text(yu, '#sWait')).includes('めくる'));
  check('show: round label', (await L.text(yu, '#sRound')) === '1本目（3本のうち）');
  check('names: no button while turning', !(await L.visible(host, '#btnNames')));
  check('copy: no button while turning', !(await L.visible(yu, '#btnCopyStory')) && !(await L.visible(host, '#btnCopyStory')));
  // 二度押ししても1コマだけめくれる
  await host.page.dblclick('#btnKoma', { delay: 30 });
  await yu.page.waitForFunction(() => document.querySelectorAll('#sKomas .ym-koma--blank').length === 2);
  await sleep(400);
  check('double click turns only one koma', (await roomOf(code)).show.shown === 2);
  await turnKoma(host);
  await turnKoma(host);
  await yu.page.waitForFunction(() => document.querySelectorAll('#sKomas .ym-koma--blank').length === 0);
  const s0 = arr(room.stories)[arr(room.show.order)[0]].map((k) => k.t);
  check('show: story text matches', (await yu.page.$$eval('#sKomas .ym-koma__text', (ns) => ns.map((n) => n.textContent))).join('|') === s0.join('|'));
  check('show: next story button', (await L.visible(host, '#btnNextStory')) && !(await L.visible(host, '#btnKoma')) && !(await L.visible(host, '#btnRound')));
  await L.shot(host, '07-show-host');
  await L.shot(mio, '08-show-375');
  check('show 375: no overflow', (await L.overflow(mio)) <= 0);

  // この4コマをコピー: ぜんぶめくったあと、だれの画面からでも文をコピーできる
  const clip = async (c) => { await c.page.bringToFront(); return c.page.evaluate(() => navigator.clipboard.readText()); };
  const copy0 = '【4コマまわし】\n' + ['起', '承', '転', '結'].map((m, k) => `${m}：${s0[k]}`).join('\n');
  check('copy: button after 4 komas (host and guests)', (await L.visible(host, '#btnCopyStory')) && (await L.visible(yu, '#btnCopyStory')) && (await L.visible(mio, '#btnCopyStory')));
  const beforeCopy = JSON.stringify(await roomOf(code));
  await yu.page.click('#btnCopyStory');
  await L.waitToast(yu, '4コマをコピーしました');
  check('copy: guest gets the story text', (await clip(yu)) === copy0, await clip(yu));
  check('copy: nothing written to room', JSON.stringify(await roomOf(code)) === beforeCopy);

  // 書いた人を見る: 4コマぜんぶめくったあとにホストが押すと、コマごとに名前が出る
  check('names: button after 4 komas, nothing shown yet', (await L.visible(host, '#btnNames')) && (await count(yu, '#sKomas .ym-koma__by')) === 0 && !(await L.visible(yu, '#btnNames')));
  await host.page.click('#btnNames');
  await yu.page.waitForFunction(() => document.querySelectorAll('#sKomas .ym-koma__by').length === 4);
  await late.page.waitForFunction(() => document.querySelectorAll('#sKomas .ym-koma__by').length === 4);
  const by0 = arr(room.stories)[arr(room.show.order)[0]].map((k) => (k.a ? `${k.a} が書いた` : 'おまかせ'));
  const byShown = await yu.page.$$eval('#sKomas .ym-koma__by span:last-child', (ns) => ns.map((n) => n.textContent));
  check('names: each koma shows its writer', byShown.join('|') === by0.join('|'), byShown.join('|') + ' / ' + by0.join('|'));
  const allA = arr(room.stories).flatMap((st) => arr(st).map((k) => k.a || ''));
  check('names: 11 written + 1 omakase (mio skipped koma 3)', allA.filter(Boolean).length === 11 && allA.filter((a) => a === 'みお').length === 3, allA.join(','));
  check('names: text unchanged', (await yu.page.$$eval('#sKomas .ym-koma__text', (ns) => ns.map((n) => n.textContent))).join('|') === s0.join('|'));
  await host.page.waitForFunction(() => document.getElementById('btnNames').hidden);
  check('names: next story button stays', await L.visible(host, '#btnNextStory'));
  await host.page.click('#btnCopyStory');
  await L.waitToast(host, '4コマをコピーしました');
  check('copy: no writer names even after names shown', (await clip(host)) === copy0, await clip(host));
  await L.shot(host, '08b-names-host');
  await L.shot(mio, '08c-names-375');
  check('names 375: no overflow', (await L.overflow(mio)) <= 0);
  await yu.page.reload();
  await L.waitVisible(yu, '#screen-show');
  await yu.page.waitForFunction(() => document.querySelectorAll('#sKomas .ym-koma__by').length === 4);
  check('names: still shown after reload', true);

  // 2本目をとばす
  await host.page.click('#btnNextStory');
  await L.waitText(yu, '#sRound', '2本目');
  check('names: cleared on next story', (await count(yu, '#sKomas .ym-koma__by')) === 0 && !(await roomOf(code)).show.names);
  for (let i = 0; i < 3; i += 1) await turnKoma(host);
  await L.waitVisible(host, '#btnNames');
  await host.page.click('#btnHide');
  await L.waitVisible(yu, '#sHidden');
  check('hide: komas hidden', !(await L.visible(yu, '#sKomas')));
  check('names: no button on hidden story', !(await L.visible(host, '#btnNames')));
  check('copy: no button on hidden story', !(await L.visible(host, '#btnCopyStory')) && !(await L.visible(yu, '#btnCopyStory')));
  await host.page.click('#btnNextStory');
  await L.waitText(yu, '#sRound', '3本目');
  check('show last: round only after reading', (await L.visible(host, '#btnEnd')) && !(await L.visible(host, '#btnRound')));
  for (let i = 0; i < 3; i += 1) await turnKoma(host);
  await L.waitVisible(host, '#btnRound');

  // もう1回書く: 途中参加の人も書く（4人）。ホストが4回「待たずに進む」
  await host.page.click('#btnRound');
  await L.waitVisible(late, '#wFormBox');
  check('stats: round', await L.waitStats(host, 'round', 1));
  room = await roomOf(code);
  check('book: no writer names kept', arr(room.book).every((st) => arr(st).every((k) => !('a' in k))));
  check('round 2: 4 writers, book has 2', room.round === 1 && arr(room.order).length === 4 && arr(room.book).length === 2, [room.order, arr(room.book).length]);
  await writeKoma(late, 'おその起', '星');
  for (let k = 0; k < 4; k += 1) {
    await host.page.waitForFunction((n) => document.querySelector('#wRound').textContent.includes(`${n + 1}コマ目`), k);
    await sleep(550);
    await host.page.click('#btnAdvance');
  }
  await L.waitVisible(yu, '#screen-show');
  room = await roomOf(code);
  check('round 2: 4 stories, one has late text', arr(room.stories).length === 4 && arr(room.stories).some((s) => arr(s)[0].t === 'おその起' && arr(s)[0].p === 'star'));
  check('auto fill: every koma has text and valid pic', arr(room.stories).every((s) => arr(s).every((k) => k.t && k.t.length <= 40 && typeof k.p === 'string')));
  await host.page.click('#btnEnd');
  await L.waitVisible(yu, '#screen-result');
  check('result: no writer names', (await count(yu, '#endBook .ym-koma__by')) === 0);
  check('result: 6 stories (hidden one excluded)', (await count(yu, '#endBook .ym-book__item')) === 6 && (await count(yu, '#endBook .ym-koma')) === 24);
  room = await roomOf(code);
  const lines = (st) => arr(st).map((k, i) => `${['起', '承', '転', '結'][i]}：${k.t}`).join('\n');
  check('copy: result has all + one per story', (await L.visible(yu, '#btnCopyAll')) && (await count(yu, '#endBook button[data-copy]')) === 6);
  await yu.page.click('#endBook button[data-copy="2"]');
  await L.waitToast(yu, '4コマをコピーしました');
  check('copy: third story text', (await clip(yu)) === '【4コマまわし】\n' + lines(arr(room.book)[2]), await clip(yu));
  await mio.page.click('#btnCopyAll');
  await L.waitToast(mio, '4コマを6本コピーしました');
  const allText = '【4コマまわし】きょうできた4コマ\n\n' + arr(room.book).map((st, i) => `${i + 1}本目\n${lines(st)}`).join('\n\n');
  check('copy: all stories text', (await clip(mio)) === allText, await clip(mio));
  check('copy: no names in copied text', !/が書いた|おまかせ$/m.test(await clip(mio)));
  check('result: guest waits', (await L.visible(yu, '#endWait')) && !(await L.visible(yu, '#btnAgain')));
  await L.shot(yu, '09-result');
  check('result 375: no overflow', (await L.overflow(mio)) <= 0);

  // もう一回（待合室へ）→「それまでのぜんぶ」→ 進行だけのホスト
  await host.page.click('#btnAgain');
  await L.waitVisible(yu, '#screen-lobby');
  check('stats: again', await L.waitStats(host, 'again', 1));
  await L.seg(host, 'seeOpts', 'それまでのぜんぶ');
  await L.waitText(yu, '#lobbyRule', 'それまでのぜんぶ');
  await host.page.uncheck('#setHostPlays');
  await L.waitText(yu, '#lobbyPlayers', '進行役');
  await host.page.click('#btnStart');
  await L.waitVisible(yu, '#wFormBox');
  room = await roomOf(code);
  check('host only: not in order', arr(room.order).length === 3 && !arr(room.order).includes('ホスト') && !room.book, room.order);
  check('host only: no form, has host box', !(await L.visible(host, '#wFormBox')) && (await L.visible(host, '#wHost')) && !(await L.visible(host, '#wWatch')));
  await host.page.click('#btnAdvance');
  await waitStep(yu, 1);
  await sleep(550);
  await host.page.click('#btnAdvance');
  await waitStep(yu, 2);
  check('see all: no secret', (await count(yu, '#wPrev .ym-koma--secret')) === 0 && (await count(yu, '#wPrev .ym-koma')) === 2);

  // ホストが読み直しても、同じルームにホストとして戻る
  await host.page.reload();
  await L.gate(host);
  await L.waitVisible(host, '#wHost');
  check('host reload: back as host', (await L.text(host, '#btnLeave')) === 'ルームを閉じる' && (await roomOf(code)).hostConnected === true);
  await L.waitHidden(mio, '#hostOffOverlay');

  // 退出・ルームを閉じる
  await yu.page.click('#btnLeave');
  await L.waitVisible(yu, '#screen-top');
  await host.page.waitForFunction(() => document.querySelector('#wProgress').textContent.includes('/ 3'));
  check('leave: guest removed', !(await roomOf(code)).players['ゆう']);
  await host.page.click('#btnLeave');
  await L.waitVisible(mio, '#screen-top');
  check('close: room removed', (await roomOf(code)) === null);

  await L.finishAll(server);
})().catch((e) => { console.error(e); process.exit(1); });
