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
  await L.finish(server);
})().catch((e) => { console.error(e); process.exit(2); });
