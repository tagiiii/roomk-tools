// ピタハメを、はじめから終わりまで遊ぶ（ホスト・参加者2人・途中から来る1人）
//  A. ひとりで練習: 回す・置く・全部戻す・答えを見る → 完成 → 次の問題
//  B. みんなで3ラウンド: 全員完成（同着・読みこみなおし）→ 1人だけ完成してホストが終わらせる → 途中の退出と時間切れ → ふりかえり
//  C. もう一度（むずかしい・ホストは進行だけ）: 進行だけの人は順に入らない → 人が足りなくなって終わる → ルームを閉じる
// ピースの回しかたと置く場所は、問題の置きかた（sol）と apps/pita-hame/AGENTS.md の回転の決まりから、この検査の中で別に計算する。
// 順は「完成した時刻の早い順。先頭との差が1秒以内は同着で、次の順は詰める（①①②）」から、別に計算してくらべる
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs')('pita-hame');
const { check, sees, hides, press, scene, room } = L;

const source = fs.readFileSync(path.join(__dirname, '../../apps/pita-hame/index.html'), 'utf8');
const catalog = JSON.parse(source.match(/const PITAHAME_PUZZLES = (\{[\s\S]*?\n\s*\});/)[1]);
const shapes = Object.fromEntries([...source.matchAll(/^\s+([A-Z]\d): (\[\[.*\]\]),$/gm)].map((m) => [m[1], JSON.parse(m[2])]));

// 時計まわりに90°回す: (x,y) → (-y,x) として、左上をそろえる
const tidy = (cells) => {
  const mx = Math.min(...cells.map((c) => c[0])); const my = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - mx, y - my]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
};
const turn = (cells) => tidy(cells.map(([x, y]) => [-y, x]));
// 問題 → ピースごとの「何回回すか・どのマスに置くか」
function answer(puzzle) {
  return puzzle.sol.map((s) => {
    const base = tidy(puzzle.pieces[s.p].cells || shapes[puzzle.pieces[s.p]]);
    let want = base; for (let i = 0; i < s.r; i++) want = turn(want);
    let turns = 0; for (let c = base; c.join() !== want.join(); c = turn(c)) turns += 1;
    return { p: s.p, turns, cells: want, x: s.x, y: s.y };
  });
}
// 型のマスが、答えの置きかたでちょうど1回ずつ埋まるか（計算のたしかめ）
const fits = (puzzle) => answer(puzzle).flatMap((a) => a.cells.map(([x, y]) => [x + a.x, y + a.y].join())).sort().join(';') === puzzle.cells.map(String).sort().join(';');
// 完成した時刻 → 順
function ranking(finishes) {
  const rows = Object.entries(finishes || {}).map(([n, f]) => [n, f.completedAt]).sort((a, b) => a[1] - b[1]);
  let rank = 0; let head = -Infinity;
  return rows.map(([n, t]) => { if (t - head > 1000) { rank += 1; head = t; } return '①②③④'[rank - 1] + n; });
}

const pieceAt = (c, p) => c.page.evaluate((i) => {
  const pe = document.querySelector(`.ph-piece[data-idx="${i}"]`);
  const b = document.querySelector('#board').getBoundingClientRect();
  const cells = [...pe.querySelectorAll('.ph-cell')].map((x) => x.getBoundingClientRect());
  return { size: cells[0].width, board: [b.x, b.y], cells: cells.map((r) => [r.x + r.width / 2, r.y + r.height / 2]) };
}, p);
const still = (c) => c.page.waitForFunction(() => !document.querySelector('.is-wiggle'), null, { timeout: 3000 });
// ピースをえらんで、回して、答えの場所へ引いて置く
async function put(c, a) {
  await c.page.locator('#stage').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  let at = await pieceAt(c, a.p);
  await c.page.mouse.click(...at.cells[0]);
  for (let i = 0; i < a.turns; i++) await c.page.locator('#btnRotate').click();
  await still(c);
  await c.page.locator('#stage').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  at = await pieceAt(c, a.p);
  await c.page.mouse.move(...at.cells[0]);
  await c.page.mouse.down();
  await c.page.mouse.move(at.board[0] + (a.x + a.cells[0][0] + 0.6) * at.size, at.board[1] + (a.y + a.cells[0][1] + 0.4) * at.size, { steps: 6 });
  await c.page.mouse.up();
}
// 盤の上で埋まっている型のマスの数（ピースのまんなかが、盤の中にあるか）
const filled = (c) => c.page.evaluate(() => {
  const b = document.querySelector('#board').getBoundingClientRect();
  return [...document.querySelectorAll('.ph-piece .ph-cell')].map((x) => x.getBoundingClientRect())
    .filter((r) => r.x + r.width / 2 > b.x && r.x + r.width / 2 < b.right && r.y + r.height / 2 > b.y && r.y + r.height / 2 < b.bottom).length;
});
// 盤のまんなかを押したとき、何が出てくるか（カバーで隠れているか）
const covered = (c) => c.page.evaluate(() => {
  const r = document.querySelector('#stage').getBoundingClientRect();
  const s = getComputedStyle(document.querySelector('#roomCover'));
  const top = document.elementFromPoint(r.x + r.width / 2, Math.min(r.y + r.height / 2, innerHeight - 2));
  return !!top?.closest('#roomCover') && s.opacity === '1' && !/, 0(\.\d+)?\)$/.test(s.backgroundColor);
});

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 667, height: 375 } });
  const all = [H, A, B];
  check('問題の置きかたは、どれも型にぴったり', [...catalog.easy, ...catalog.hard].every(fits));

  // ── A. ひとりで練習 ──
  await L.open(C);
  await press(C, /^ひとりで練習$/);
  await press(C, /^やさしいピース3個$/);
  const first = catalog.easy[0];
  await sees(C, 'A 1問目', `${first.id}（1 / ${catalog.easy.length}）`);
  const [a0, ...rest] = answer(first);
  await put(C, a0);
  check('A 置いた分だけ埋まる', (await filled(C)) === a0.cells.length, await filled(C));
  await press(C, /^全部戻す$/);
  check('A 全部戻すと、盤は空', (await filled(C)) === 0);
  await press(C, /^答えを見る$/);
  await sees(C, 'A 答えが見られる', 'こんな置きかたもあるよ', { sel: '#overlayAnswer' });
  check('A 答えのマスの数', await C.page.locator('#solBoard .ph-sol__cell').count() === first.cells.length);
  await press(C, /^閉じる$/);
  // 全部戻しても向きはそのまま。もう回さなくてよい
  await put(C, { ...a0, turns: 0 });
  for (const a of rest) { await hides(C, 'A 埋まるまでは完成にならない', '型をぴったり埋められたね'); await put(C, a); }
  await sees(C, 'A 完成', ['ピタハメ！', /タイム\d\d:\d\d/, '型をぴったり埋められたね']);
  await press(C, /^次の問題$/);
  await sees(C, 'A 2問目', `${catalog.easy[1].id}（2 / ${catalog.easy.length}）`);
  check('A 2問目の盤は空', (await filled(C)) === 0);
  await press(C, /^トップへ戻る$/);

  // ── B. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = Object.keys((await L.roomOf(code)).players)[0];
  await sees(H, 'B 1人では、あと1人とわかる', [code, '遊ぶ人があと1人必要']);
  check('B 1人では始められない', await H.page.isDisabled('#btnStartRound'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await press(H, /^2分$/);
  await sees(all, 'B 3人が並ぶ', [host + 'ホスト', 'あお', 'みみ']);
  await hides([A, B], 'B 始めるボタンと設定はホストだけ', ['ゲームスタート', '難易度']);
  await scene('待合室', all);
  const who = { [host]: H, あお: A, みみ: B };
  await room(code, 'B 設定が届く', (r) => r.settings.roundTimeMs === 120000 && r.settings.totalRounds === 3);

  // ラウンドの始まり: カバーで隠れて、開いたら空の盤
  const used = [];
  const review = [];
  const start = async (name, n, total, button, pieces) => {
    await press(H, button);
    const r = await room(code, `${name} 始まる`, (x) => x.status === 'round' && x.currentRound === n && x.rounds?.[n]?.puzzle);
    const q = r.rounds[n];
    await sees(all, `${name} カウントダウン`, [`ラウンド${n}/${total}`, /よーい[1-5]/], { sel: '#screen-puzzle' });
    for (const c of all) check(`${name} 始まるまで盤は見えない [${c.label}]`, await covered(c));
    await hides(all, `${name} 前のラウンドの知らせは残らない`, ['ピタハメ！', '答えを見る']);
    await hides([A, B], `${name} 終わらせる操作はホストだけ`, 'そのほかの操作');
    check(`${name} ピースの数`, q.puzzle.pieces.length === pieces);
    check(`${name} 同じ問題は出ない`, !used.includes(q.puzzle.id), used);
    used.push(q.puzzle.id);
    for (const c of all) await L.waitHidden(c, '#roomCover');
    check(`${name} 始まるのは5秒後`, Math.abs(Date.now() - q.startAt) < 2500, Date.now() - q.startAt);
    for (const c of all) check(`${name} 盤は空 [${c.label}]`, (await filled(c)) === 0);
    // 残り時間のバーは、だれの画面でも残り時間の割合（0.5秒ごとに動く）
    await L.sleep(700);
    for (const c of all) {
      const bar = await c.page.evaluate(() => document.querySelector('#roomTimebarFill').getBoundingClientRect().width / document.querySelector('#roomTimebar').getBoundingClientRect().width);
      const left = (q.endsAt - Date.now()) / 120000;
      check(`${name} 残り時間のバー [${c.label}]`, Math.abs(bar - left) < 0.05, { bar, left });
    }
    return answer(q.puzzle);
  };
  const results = async (name, n, clients, want) => {
    const r = await room(code, `${name} 結果へ`, (x) => x.status === 'results');
    const order = ranking(r.rounds[n].finishes);
    check(`${name} 完成した人`, order.map((x) => x.slice(1)).sort().join() === [...want].sort().join(), order);
    const line = (c) => order.map((x) => x + (who[x.slice(1)] === c ? 'あなた' : '')).join('') || '誰も完成しなかったよ';
    for (const c of clients) await sees(c, `${name} 順`, new RegExp('^' + line(c) + '$'), { sel: '#resultsRank' });
    for (const c of clients) check(`${name} 置きかたの例 [${c.label}]`, await c.page.locator('#resultsSol .ph-sol__cell').count() === r.rounds[n].puzzle.cells.length);
    await hides(clients.filter((c) => c !== H), `${name} 進めるボタンはホストだけ`, ['次のラウンドへ', '結果を見る', 'そのほかの操作']);
    review.push(`ラウンド${n}` + (order.join('') || '完成なし'));
    return order;
  };

  // ── B. 1ラウンド目: 全員完成。みみは途中で読みこみなおす。ホストとあおが同着、みみはあと（①①②）──
  let ans = await start('B1', 1, 3, /^ゲームスタート$/, 3);
  await L.open(C, '?room=' + code);
  await C.page.fill('#joinNick', 'そら');
  await press(C, /^参加する$/);
  await sees(C, 'B1 途中からは入れない', 'いまは入れないよ');
  await put(B, ans[0]);
  await B.page.reload();
  await sees(B, 'B1 読みこみなおしても、つづきから', 'ラウンド1/3');
  await L.waitHidden(B, '#roomCover');
  check('B1 置いたピースも残る', (await filled(B)) === ans[0].cells.length, await filled(B));
  for (const a of ans.slice(0, -1)) { await put(A, a); await put(H, a); if (a !== ans[0]) await put(B, a); }
  await hides(all, 'B1 埋まるまでは完成にならない', 'ピタハメ！');
  const lastOne = ans[ans.length - 1];
  await put(H, lastOne);
  await put(A, lastOne); // 1秒以内なら同着（おくれたら②。順は時刻から計算する）
  await sees([H, A], 'B1 完成したら待つ', 'ピタハメ！みんなを待ってるよ');
  await sees(all, 'B1 だれが完成したかわかる', ['あおさんピタハメ！', host + 'さんピタハメ！'], { sel: '#roomFeed' });
  await hides(B, 'B1 まだの人には、待つ文は出ない', 'みんなを待ってるよ');
  await scene('2人が完成', all);
  await L.sleep(1200);
  await put(B, lastOne);
  const o1 = await results('B1', 1, all, [host, 'あお', 'みみ']);
  check('B1 みみがいちばんあと', o1[2].slice(1) === 'みみ', o1);
  await scene('結果', all);

  // ── B. 2ラウンド目: みみだけ完成。ホストが終わらせる ──
  ans = await start('B2', 2, 3, /^次のラウンドへ$/, 3);
  await put(A, ans[0]);
  for (const a of ans) await put(B, a);
  await sees(all, 'B2 みみの完成が届く', 'みみさんピタハメ！', { sel: '#roomFeed' });
  if (!(await H.page.locator('#roomHostMenu').evaluate((n) => n.open))) await press(H, /^そのほかの操作/);
  await press(H, /^ラウンドを終わる$/);
  await results('B2', 2, all, ['みみ']);
  await sees(H, 'B2 途中でやめる操作もある', ['次のラウンドへ', 'そのほかの操作']);

  // ── B. 3ラウンド目: あおが抜けて、だれも完成しないまま時間切れ ──
  await start('B3', 3, 3, /^次のラウンドへ$/, 3);
  await press(A, /^退出する$/);
  await sees(A, 'B3 退出したらトップ', 'ルームに参加する');
  await L.rest('PATCH', `${L.ROOMS}/${code}/rounds/3`, { endsAt: Date.now() + 1000 }); // 2分待たないよう、残り時間を短くする
  await results('B3', 3, [H, B], []);
  await sees(H, 'B3 最後のラウンドのボタン', '結果を見る');
  await press(H, /^結果を見る$/);
  await sees([H, B], 'B ふりかえりに3ラウンド分', review.join(''), { sel: '#finishedRounds' });
  await hides(B, 'B もう一度・閉じるはホストだけ', ['もう一度遊ぶ', 'ルームを閉じる']);
  await scene('ふりかえり', [H, B]);

  // ── C. もう一度（むずかしい・ホストは進行だけ） ──
  await press(H, /^もう一度遊ぶ$/);
  await sees([H, B], 'C 待合室にもどる', [host + 'ホスト', 'みみ']);
  await hides([H, B], 'C 抜けた人は並ばない', 'あお');
  await L.joinRoom(A, 'あお', code);
  await press(H, /^むずかしい$/);
  await press(H, /^進行だけ$/);
  await sees([A, B], 'C 進行だけの札', host + 'ホスト進行だけ');
  await room(code, 'C 設定が届く。前の記録は消える', (r) => r.settings.difficulty === 'hard' && r.players[host].isPlaying === false && !r.rounds);
  review.length = 0;
  ans = await start('C1', 1, 3, /^ゲームスタート$/, 4);
  for (const a of ans) await put(A, a);
  await sees(all, 'C1 あおの完成が届く', 'あおさんピタハメ！', { sel: '#roomFeed' });
  await scene('むずかしい', all);
  for (const a of ans) await put(B, a);
  // 進行だけのホストを待たずに、2人の完成で結果へ
  await results('C1', 1, all, ['あお', 'みみ']);
  await B.page.close();
  await sees(H, 'C 遊ぶ人が足りないとわかる', ['遊ぶ人が足りないので、ここで終わりにできるよ', '結果を見る'], { timeout: 15000 });
  await press(H, /^結果を見る$/);
  await sees([H, A], 'C ふりかえりは、この回の分だけ', new RegExp('^' + review.join('') + '$'), { sel: '#finishedRounds' });
  await press(H, /^ルームを閉じる$/);
  await sees([H, A], 'C みんなトップへ', ['ルームを作る', 'ルームに参加する']);
  await sees(A, 'C 残っていた人に、閉じたことを知らせる', /ルームが?.{0,4}(閉じ|終わ|なくな)/, { timeout: 3000 });
  await room(code, 'C ルームは消える', (r) => r === null);
});
