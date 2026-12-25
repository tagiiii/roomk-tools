// 作戦会議 E2E その3: 送ったリンクの取り消し・選びなおし・進行役が戻らないときの終わり・ツールの候補・コーナーの番号・矢印キー。
const L = require('./lib.cjs');
const { check, sleep } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  L.writeNotices([]);
  const H = await L.newClient('host');
  const A = await L.newClient('sota', { viewport: { width: 375, height: 812 } });
  const W = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
  const code = await L.createRoom(H);
  await L.joinByLink(A, code, 'そうた');
  await L.active(A, 'guest');
  await L.openWatch(W, code);
  const act = (sel) => H.page.click(sel);
  const until = async (fn, ms = 5000) => { for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await sleep(100); } return false; };
  const tool = async () => (await L.roomOf(code)).tool || {};

  // ── ツールのタブで作ったルームのリンク ──
  await L.goBody(H, 'menu');
  await act('#h-ops [data-act=decide][data-key=talk]');
  const pick = async () => { await act('#h-ops [data-act=tool][data-i="0"]'); await H.page.waitForSelector('#h-ops [data-act=open]'); };
  await pick();
  const [popup] = await Promise.all([H.context.waitForEvent('page'), act('#h-ops [data-act=open]')]);
  await popup.waitForLoadState();
  await sleep(1200);
  // ツールでルームを作ると残る記録と同じ形のものを入れる（本物のツールで作るのは、その1の D11）
  const made = (c) => popup.evaluate((x) => sessionStorage.setItem('test_session', JSON.stringify({ roomCode: x })), c);
  await made('ABCDEF');
  check('K1 ルームを作ると、リンクが届く', await until(async () => (await tool()).code === 'ABCDEF'), await tool());
  await H.page.waitForSelector('#h-ops [data-act=unjoin]');
  await act('#h-ops [data-act=unjoin]');
  await sleep(2600);
  check('K2 「取り消す」のあと、同じリンクが自動で送りなおされない', !(await tool()).join && !(await A.page.$('#guest a.btn')), await tool());
  await made('GHJKLM');
  check('K3 作りなおしたルームのリンクは届く', await until(async () => (await tool()).code === 'GHJKLM'), await tool());

  // 「候補にもどす」のあと、同じツールを選びなおす
  await act('#h-ops [data-act=untool]');
  await sleep(1500);
  await made('NPQRST');
  await sleep(1300);
  check('K4 「候補にもどす」のあいだは、リンクを送らない', !(await L.roomOf(code)).tool);
  await pick();
  check('K5 同じツールを選びなおすと、開いてあるタブで作ったルームのリンクが届く', await until(async () => (await tool()).code === 'NPQRST'), await tool());

  // ── 進行役が戻らないとき（切れた時刻を115秒前にして、期限をまたぐのを短く見る） ──
  const dead = async () => {
    await popup.close();
    await H.context.close();
    if (!(await until(async () => (await L.roomOf(code)).hostConnected === false))) throw new Error('進行役が切断にならない');
    const at = (await L.roomOf(code)).hostDisconnectedAt;
    await L.rest('PATCH', `${L.ROOMS}/${code}`, { hostDisconnectedAt: at - 115000 });
    await sleep(1000);
    check('M1 期限の前は「進行役の戻りを待っています」', (await L.stageText(A, '#overlay')).includes('待っています') && (await L.stageText(W, '#overlay')).includes('待っています'));
    const ended = (c) => c.page.waitForFunction(() => document.getElementById('overlay-title').textContent === 'おしまい' && !document.getElementById('overlay').hidden && document.getElementById('screen-top').classList.contains('active'), null, { timeout: 10000 }).then(() => true, () => false);
    check('M2 2分たつと、子どもの画面もみんなにみせる画面も「おしまい」になる', (await ended(A)) && (await ended(W)));
    await L.shot(A, 'orphan-guest');
    check('M3 ルームが消える', (await L.roomOf(code)) === null);
  };

  // ── したいことがある: 進行役が「ほかのツールも見せる」を押す ──
  await act('#h-ops [data-act=undecide]');
  await act('#h-ops [data-act=decide][data-key=want]');
  await L.waitText(A, '#guest', 'したいことを聞かせてね');
  await act('#h-ops [data-act=wide]');
  check('N1 みんなの画面に候補が出たら、子どもの端末にも出る', await until(async () => (await A.page.$$('#guest [data-act=g-tool]')).length >= 20));
  await L.shot(A, 'want-guest');
  await A.page.click('#guest [data-act=g-tool][data-i="1"]', { timeout: 3000 }).catch(() => {});
  const want = async () => Object.values((await L.roomOf(code)).twant || {})[0] || {};
  await until(async () => (await want()).name);
  check('N2 子どもが選んだものが、進行役に伝わる（みんなの画面の並びと同じもの）', !!(await want()).name && (await L.stageText(H, '#h-ops .tscroll--wish')).includes((await want()).name) && (await W.page.evaluate(() => document.querySelectorAll('#watch-wrap .trow .tn')[1].textContent)) === (await want()).name, await want());

  // ── コーナーを飛ばしたときの番号 ──
  await act('#h-steps [data-act=skip][data-id=heart]');
  await act('#h-steps [data-act=jump][data-id=menu]');
  await L.waitText(A, '#guest', 'つぎは');
  await L.waitText(W, '#watch-wrap', '6つの中から');
  check('O1 飛ばしたコーナーは数えない（子ども・みんなの画面・進行役の流れ）', (await L.stageText(A, '#guest .g-cover__no')).includes('1／3') && (await L.stageText(W, '#watch-wrap .of')).replace(/\s/g, '') === '1／3'
    && (await H.page.evaluate(() => [...document.querySelectorAll('#h-steps .no')].map((x) => x.textContent).join(','))) === ',,,,1,2,3');
  await L.shot(A, 'skip-guest');
  await L.shot(W, 'skip-watch');
  await act('#h-steps [data-act=skip][data-id=heart]');
  check('O2 飛ばすのをやめると、もとの番号にもどる', await until(async () => (await L.stageText(A, '#guest .g-cover__no')).includes('2／4')));

  // ── 矢印キー ──
  await act('#h-steps [data-act=jump][data-id=checkin]');
  await L.waitText(H, '#h-now', 'チェックイン');
  await act('#h-covers');
  await H.page.keyboard.press('ArrowRight');
  check('P1 チェックを押したあとも、矢印キーで進む', await until(async () => (await L.roomOf(code)).cur === 'agenda'));
  await H.page.focus('#h-add-name');
  await H.page.keyboard.press('ArrowRight');
  await sleep(500);
  check('P2 文字を入れる欄では、矢印キーで進まない', (await L.roomOf(code)).cur === 'agenda');
  await dead();
  await L.finish(server);
})().catch((e) => { console.error(e); process.exit(2); });
