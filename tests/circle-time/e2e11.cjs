// サークルタイム E2E その11: 進行役の操作の行きちがいと、切断・入りなおし（2026-12-25）。
// 実行: README を参照（エミュレーター demo-roomk-ct。本番には接続しない）
const L = require('./lib.cjs');
const { check, sleep } = L;
const DAILY = {
  source: 'テスト',
  real: [{ name: '鍋の日', note: '語呂合わせ' }, { name: 'ココアの日', note: '会社が申しこんだ' }, { name: 'うどんの日', note: 'たらいの器' }],
  fake: [{ name: 'てぶくろの日' }, { name: 'ゆたんぽの日' }],
};

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host', { daily: DAILY });
  const W = await L.newClient('watch', { viewport: { width: 1280, height: 720 } });
  const code = await L.createRoom(H, 'みほ', { kind: 'am' });
  await L.openWatch(W, code);
  const ROOM = `circletime_rooms/${code}`;
  const { steps } = await L.roomOf(code);
  const id = (f) => steps.find(f).id;
  const kokoro = id((s) => s.key === 'kokoro'), karada = id((s) => s.key === 'karada'), day = id((s) => s.type === 'choice');

  // ── A. 「文を直す」を開いたまま、ほかの画面へ移る ──
  await L.goMain(H, code, kokoro);
  await H.page.click('#btn-edit');
  await L.rest('PUT', `${ROOM}/answers/${kokoro}/none`, 3);
  await sleep(400);
  check('A1 答えが届いても、直す欄は開いたまま', await L.visible(H, '#edit-box'));
  await L.goMain(H, code, karada);
  check('A2 ほかの画面へ移ると、直す欄が閉じる', !(await L.visible(H, '#edit-box')));
  await H.page.click('#btn-edit');
  await H.page.fill('#edit-text', (await H.page.inputValue('#edit-text')).replace('ジブンチェック　体', 'からだの調子'));
  await H.page.click('#edit-save');
  await L.waitRoom(code, (r) => r.steps.find((s) => s.id === karada).title === 'からだの調子');
  check('A3 開いた画面の文だけが変わる', (await L.roomOf(code)).steps.find((s) => s.id === kokoro).title === 'ジブンチェック　心');

  await L.finishAll(server);
})().catch((e) => { console.error('例外', e); process.exit(1); });
