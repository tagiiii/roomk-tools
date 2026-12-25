// いくつ言える？を、はじめから終わりまで遊ぶ（ホストと参加者3人。もう1つのルームで時間切れを待つ）
//  A. ホストも答える: 待合室 → 1問目（追加・×・打ちつづけ・読み込み直し）→ 時間前に終了 → みんなの答え（匿名・かぶり・名前の表示）
//     → 次のお題 → 切れた子を外す・入り直す → 2問目（ホストは進行だけ・ホストが切れて戻る）→ 退出 → ふりかえり → 30秒後に全員トップへ
//  B. 60秒の時間切れで、自動でみんなの答えへ進む（A を遊ぶあいだに待つ）→ ホストが退出するとルームが消える
// 見える答え・かぶり・個数は、入れた答えと apps/ikutsu-ieru/AGENTS.md（個数の見せ方・回答の扱い・ホストの参加）から計算してくらべる
const L = require('./lib.cjs')('ikutsu-ieru');
const { check, sleep, sees, hides, press, scene, room } = L;

// 1問の答え { 名前: [答え] } → 札 [{ text, nick, dup }]。かぶり = ほかの人にも同じ答えがある（大文字小文字・前後の空白は区別しない）
const key = (s) => s.trim().toLowerCase();
const tilesOf = (answers) => Object.entries(answers).flatMap(([nick, list]) => list.map((text) => ({
  text: text.replace(/\s+/g, ''), nick, dup: Object.entries(answers).some(([n, l]) => n !== nick && l.some((x) => key(x) === key(text))),
})));

L.main(async () => {
  // 画面の部品を読む関数 get の結果が、want と同じになるまで待つ
  async function same(clients, label, get, want, arg) {
    await Promise.all(clients.map(async (c) => {
      const w = JSON.stringify(typeof want === 'function' ? want(c) : want);
      const until = Date.now() + 8000;
      let got;
      do { got = JSON.stringify(await c.page.evaluate(get, arg).catch(() => null)); if (got === w) break; await sleep(60); } while (Date.now() < until);
      check(`${label} [${c.label}]`, got === w, { got, w });
    }));
  }
  const readMine = () => [document.querySelector('#i-count').textContent, ...[...document.querySelectorAll('#i-answer-list .ii-answer-item__text')].map((x) => x.textContent)];
  const mine = (c, label, list) => same([c], label, readMine, [String(list.length), ...list]);
  const readTiles = (box) => [...document.querySelectorAll(`${box} .ii-tile`)].filter((x) => x.checkVisibility())
    .map((x) => x.textContent.replace(/\s+/g, '') + (x.classList.contains('ii-tile--dup') ? '★' : '')).sort();
  const tiles = (clients, label, box, list, names = false) => same(clients, label, readTiles, list.map((t) => t.text + (names ? t.nick : '') + (t.dup ? '★' : '')).sort(), box);
  const add = async (c, text) => {
    const n = Number(await c.page.textContent('#i-count'));
    await c.page.fill('#i-answer', text);
    await press(c, null, { sel: '#i-add' });
    await L.waitText(c, '#i-count', String(n + 1));
  };
  const start = async (H, theme) => { await H.page.fill('#w-theme-input', theme); await press(H, /^このお題で始める$/); };

  // ── B. 時間切れのルームを、先に始めておく ──
  const T1 = await L.newClient('時間のホスト');
  const T2 = await L.newClient('時間の子', { viewport: { width: 375, height: 812 } });
  const codeT = await L.createRoom(T1, 'とけい');
  await L.joinRoom(T2, 'きいろ', codeT);
  await T1.page.selectOption('#w-duration', '60');
  await start(T1, 'すきなおと');
  const rt = await room(codeT, 'B はじまる', (r) => r?.status === 'input');
  check('B 制限時間は60秒', Math.abs(rt.endAt - Date.now() - 60000) < 5000, rt.endAt - Date.now());
  await add(T2, 'なみのおと');

  // ── A. 待合室 ──
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 812 } });
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, '<b>み&', code);
  await L.joinRoom(C, 'そら', code);
  const all = [H, A, B, C];
  await sees(all, '待合室に4人が並ぶ', ['答える人4人', host + 'ホスト', 'あお', '<b>み&', 'そら']);
  await hides([A, B, C], 'お題の設定と始めるボタンはホストだけ', ['このお題で始める', '制限時間', 'ルームコード', '外す']);
  await press(H, /^このお題で始める$/);
  await sees([H], 'お題がないと始められない', 'お題を入力してください');
  await press(H, /^ランダムに1つ$/);
  check('ランダムでお題が入る', (await H.page.inputValue('#w-theme-input')).length > 0);
  await scene('待合室', [H, B]);

  // ── A. 1問目: ホストも答える ──
  await start(H, 'すきな <b>どうぶつ</b>');
  await sees(all, '1問目: お題と時間', ['すきな<b>どうぶつ</b>', /1:(30|2\d)残り時間/, '0個']);
  await hides([A, B, C], '終わらせるのはホストだけ', '時間前に終了する');
  await add(A, 'ねこ');
  await add(A, 'Panda');
  await add(A, 'きりん');
  await A.page.fill('#i-answer', '   ');
  await press(A, null, { sel: '#i-add' });
  await mine(A, '空白だけの答えは入らない', ['ねこ', 'Panda', 'きりん']);
  await press(A, null, { sel: '.ii-answer-item__del', nth: 1 });
  await mine(A, '× を押した答えだけ消える', ['ねこ', 'きりん']);
  // Enter で追加して、すぐ次を打ちはじめる
  await B.page.fill('#i-answer', '');
  await B.page.focus('#i-answer');
  await B.page.keyboard.type('いぬ');
  await B.page.keyboard.press('Enter');
  await B.page.keyboard.type('panda ');
  await mine(B, 'Enter で追加できる', ['いぬ']);
  check('打ちはじめた次の答えは、前とくっつかない', await B.page.inputValue('#i-answer') === 'panda ', await B.page.inputValue('#i-answer'));
  await press(B, null, { sel: '#i-add' });
  await mine(B, '次の答えも入る', ['いぬ', 'panda']);
  await add(A, 'PANDA');
  const long = 'あいうえおかきくけこさしすせそたちつてとなにぬね';
  await add(B, long);
  await add(H, 'ねこ');
  await add(H, '<i>う&');
  await sees([C], 'まだ書いていない子は0個', ['0個', '思いついた答えを書いてみよう']);
  await hides([B, C], 'ほかの人の答えは、まだ見えない', ['ねこ', 'きりん', '<i>う&']);
  await hides([H, A, C], 'ほかの人の答えは、まだ見えない（2）', ['いぬ', long]);
  await C.page.fill('#i-answer', 'かきかけ'); // 書きかけのまま終わる
  await scene('答えを書く', all);
  // 読み込み直しても、答えは残る
  await A.page.reload();
  await L.gate(A);
  await mine(A, '読み込み直しても、答えは残る', ['ねこ', 'きりん', 'PANDA']);
  await sees([A], '読み込み直しても、つづけて書ける', /1:\d\d残り時間/);
  await room(code, 'あおは、いる', (r) => Object.keys(r.players['あお'].connections || {}).length > 0);

  // 二度押しで終わらせても、みんなの答えで止まる
  await H.page.dblclick('#i-host-panel button');
  const first = { [host]: ['ねこ', '<i>う&'], あお: ['ねこ', 'きりん', 'PANDA'], '<b>み&': ['いぬ', 'panda', long], そら: [] };
  await sees(all, 'みんなの答え', ['みんなの答え', 'すきな<b>どうぶつ</b>']);
  await tiles(all, '1問目: 答えの札とかぶり（名前なし）', '#r-tiles', tilesOf(first));
  await sleep(700);
  check('二度押しで、次の画面まで進まない', (await L.roomOf(code))?.status === 'review');
  for (const [c, n] of [[H, 2], [A, 3], [B, 3], [C, 0]]) await sees([c], '自分の個数', `${n}個答えられたよ`);
  await hides([A, B, C], '進める・名前を出すボタンはホストだけ', ['次のお題', '終了する', '名前を表示', 'あお', host]);
  await scene('みんなの答え', all);
  await press(H, /^名前を表示$/, { once: true });
  await tiles([H], '名前を表示', '#r-tiles', tilesOf(first), true);
  await tiles([A, B, C], '名前は、ホストの画面だけ', '#r-tiles', tilesOf(first));
  await scene('名前を表示', [H]);
  await press(H, /^名前を隠す$/, { once: true });
  await tiles([H], '名前を隠す', '#r-tiles', tilesOf(first));

  // ── A. 次のお題 → 切れた子を外す → 入り直す ──
  await press(H, /^次のお題$/);
  await sees(all, '待合室にもどる', '答える人4人');
  check('前のお題は残らない', await H.page.inputValue('#w-theme-input') === '');
  await C.page.goto('about:blank');
  await sees([H], '切れた子を待つ', ['そら再接続待ち', 'そらさんを待っています']);
  check('切れた子がいるあいだは始められない', await H.page.isDisabled('#w-start'));
  await hides([A, B], '外すのはホストだけ', '外す');
  await press(H, /^外す$/);
  await sees([H, A, B], '外すと3人', '答える人3人');
  await L.open(C);
  await sees([C], '外された子は、参加画面へ', 'ルームにもどれなかったよ');
  check('コードと名前は入っている', await C.page.inputValue('#guest-code') === code && await C.page.inputValue('#guest-nickname') === 'そら');
  await press(C, /^参加する$/);
  await sees(all, '入り直せる', ['答える人4人', 'そら']);

  // ── A. 2問目: ホストは進行だけ ──
  await H.page.click('label.ii-check');
  await sees(all, 'ホストは進行役', ['答える人3人', host + 'ホスト進行役']);
  await room(code, 'そらは、つながっている', (r) => Object.keys(r.players['そら']?.connections || {}).length > 0);
  await start(H, 'あめのひにしたいこと');
  await sees([A, B, C], '2問目: 前の答えは残らない', ['あめのひにしたいこと', '0個', '思いついた答えを書いてみよう']);
  await sees([H], '進行役の画面', ['みんなが答えを書いているよ', '時間前に終了する']);
  check('進行役に入力欄と個数は出ない', !(await L.visible(H, '#i-player-area')));
  check('前の書きかけは残らない', await C.page.inputValue('#i-answer') === '');
  await add(A, 'えをかく');
  await add(A, 'えをかく'); // 同じ人が同じ答えを2回。消さずに残す・かぶりには数えない
  await add(C, 'ひるね');
  await H.page.goto('about:blank');
  await sees([A, B, C], 'ホストが切れたと知らせる', ['ホストが一時的に切断されました', '退出する']);
  await L.open(H);
  await sees([H], 'ホストが戻る', ['あめのひにしたいこと', '時間前に終了する']);
  await sees([A, B, C], 'ホストが戻ると、続けられる', '残り時間');
  await hides([A, B, C], '覆いは残らない', 'ホストが一時的に', { within: 8000 });
  await add(B, 'ひるね');
  await press(H, /^時間前に終了する$/);
  const second = { あお: ['えをかく', 'えをかく'], '<b>み&': ['ひるね'], そら: ['ひるね'] };
  await sees(all, '2問目: みんなの答え', ['あめのひにしたいこと', 'みんなの答え']);
  await same(all, '2問目: 前の問題の札は残らない', () => [...document.querySelectorAll('#r-tiles .ii-tile')].map((x) => x.textContent.trim()).sort(), ['えをかく', 'えをかく', 'ひるね', 'ひるね']);
  await tiles(all, '同じ人が2回書いた答えは、かぶりにしない', '#r-tiles', tilesOf(second));
  await hides([H], '進行役に個数は出ない', '個答えられたよ');
  await scene('2問目の答え', [H, A]);
  // 退出した子の答えは、残った人の画面に残る
  await press(A, /^退出する$/);
  await sees([A], '参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await room(code, 'あおの席は消える', (r) => !r.players['あお']);
  await sees([H, B, C], '退出した子の答えは残る', 'えをかく', { sel: '#r-tiles' });

  // ── A. ふりかえり ──
  await press(H, /^終了する$/);
  const rest = [H, B, C];
  await sees(rest, 'ふりかえり: 2問ぶん', ['ふりかえり', '第1問：すきな<b>どうぶつ</b>', '第2問：あめのひにしたいこと']);
  await tiles(rest, 'ふりかえり: 1問目の札', '#f-rounds .history-round:nth-child(1)', tilesOf(first));
  await tiles(rest, 'ふりかえり: 同じ人が2回書いた答えは、かぶりにしない', '#f-rounds .history-round:nth-child(2)', tilesOf(second));
  await hides(rest, 'ふりかえりに名前は出ない', ['そら', 'あお', host]);
  await scene('ふりかえり', rest);
  // 30秒後の知らせはすぐ消えるので、B を待つあいだも見ておく
  const closed = sees(rest, '30秒後に、全員トップへもどる', ['ルームが閉じられたよ', 'ルームを作る', 'ルームに参加する'], { timeout: 45000 });

  // ── B. 時間切れ ──
  await sees([T1, T2], 'B 時間になると、みんなの答えへ進む', ['みんなの答え', 'なみのおと'], { timeout: Math.max(0, rt.endAt - Date.now()) + 8000 });
  await sees([T1], 'B 書かなかったホストは0個', '0個答えられたよ');
  await press(T1, /^退出する$/);
  await room(codeT, 'B ホストが退出すると、ルームは消える', (r) => r === null);
  await sees([T2], 'B 残った子に知らせる', ['ルームが閉じられたよ', 'ルームに参加する']);

  // ── A. 30秒後にルームが消えて、全員トップへ ──
  await closed;
  await room(code, '終わったルームは消える', (r) => r === null);
  await L.createRoom(H, 'つぎ');
  await sees([H], '次のルームは、はじめから', ['答える人1人', 'このお題で始める']);
  check('次のルームに、前のお題と設定は残らない', await H.page.inputValue('#w-theme-input') === '' && await H.page.isChecked('#w-host-plays'));
});
