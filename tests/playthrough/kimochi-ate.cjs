// 気持ち当てゲームを、はじめから終わりまで遊ぶ（ホスト・参加者3人・端末のない子・みんなにみせる画面）
//  A. ホストも遊ぶ回: 主役の順番回し・ことばあり／パス／系だけ／端末のない子の主役・えらびなおし・途中参加・通信切れ・主役の退出 → 解散
//  B. ホストは進行だけの回（主役にも予想にも入らない）
// 期待する値の根拠は apps/kimochi-ate/AGENTS.md: 主役の既定は参加順の次の人、「同じ」は主役と同じ系を選んだ人だけ、
// 公開の一覧は予想した人を参加順、公開まではだれが何を選んだかをだれの画面にも出さない、前の場面の選択は残さない
const L = require('./lib.cjs')('kimochi-ate');
const { check, sees, hides, press, scene, room } = L;

const GROUP = ['①にこにこ系', '②ぽかぽか系', '③もやもや系', '④ざわざわ系', '⑤ぐったり系', '⑥すっきり系'];
const NUM = GROUP.map((g) => g[0]);
const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('うみ', { viewport: { width: 375, height: 667 } });
  const W = await L.newClient('見るだけ', { viewport: { width: 1280, height: 720 } });

  const group = (c, g) => press(c, new RegExp('^' + NUM[g]), { sel: '#screen-answering .ka-groupbtn' });
  const word = (c, w) => press(c, new RegExp(w + '$'), { sel: '#starWords button' });
  const guess = async (c, g) => { await group(c, g); await press(c, /^きめた$/); await sees(c, '予想したら、中身を出さずに「えらんだよ」', 'えらんだよ。'); };
  const cast = (label, name) => sees(H, label, new RegExp(name), { sel: '#castChoices .is-selected' });
  const sceneOf = async (label, clients) => {
    const texts = await Promise.all(clients.map((c) => L.seen(c, '.ka-screen.active .ka-scene__text')));
    check(label, texts[0] && texts.every((t) => t === texts[0]), texts);
    return texts[0];
  };
  // 公開の一覧: [名前, 系] を参加順に。主役と同じ系の人だけに「同じ」が付く
  const reveal = async (label, clients, { star, g, w, guesses, mine = {} }) => {
    await sees(clients.filter((c) => c !== mine.star), label + ': 主役', star + 'さんの気持ち');
    if (mine.star) await sees(mine.star, label + ': 主役の本人', 'あなたの気持ち');
    await sees(clients, label + ': 主役の気持ち', w ? w + GROUP[g] : GROUP[g], { sel: '#revealAnswer' });
    const line = guesses.map(([n, x]) => rx(n) + '(あなた)?(端末なし)?' + GROUP[x] + (x === g ? '同じ' : '')).join('');
    await sees(clients, label + ': 予想の一覧と「同じ」', new RegExp('^' + line + '$'), { sel: '#revealGuesses' });
  };

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, '1人のあいだは始められないとわかる', [code, host + 'あなたホスト（遊ぶ）', '参加する人が1人以上になったら始められます。']);
  check('1人では始められない', await H.page.isDisabled('#btnStartGame'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await H.page.fill('#proxyName', 'あお');
  await press(H, /^足す$/);
  await sees(H, '同じ名前では足せない', 'その名前は使われているよ');
  await H.page.fill('#proxyName', 'そら');
  await press(H, /^足す$/);
  await sees(H, '端末のない子を足す（印はホストだけ）', 'そら端末なし参加中', { sel: '#waitingPlayers' });
  await hides(H, '足せたら、前の注意は消える', 'その名前は使われているよ');
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#watchCode', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await sees([A, B, W], '待合室に4人が参加順に並ぶ', new RegExp(`^${host}ホスト（遊ぶ）あお(あなた)?参加中みみ(あなた)?参加中そら参加中$`), { sel: '#waitingPlayers' });
  await hides([A, B, W], '始める・足すはホストだけ', ['はじめる', '端末なし']);
  await scene('待合室', [H, A, B, W]);

  // ── A-1. 主役はホスト。系とことば ──
  await press(H, /^はじめる$/);
  await sees([A, B], '主役を決めている', ['主役を決める', '声かチャットで教えてね']);
  await sees(W, '主役を決めている（見るだけ）', '主役を決めています。');
  await cast('1場面目の主役の既定は、いちばん先に入った人', host);
  await hides([A, B, W], '主役の候補はホストだけ', ['この人で始める', '別の場面にする', '②あお']);
  const s1 = await sceneOf('場面は全員同じ', [H, A, B, W]);
  await press(H, /^別の場面にする$/);
  await sees([H, A, B, W], '別の場面にかわる', new RegExp('^(?!' + rx(s1) + '$).+'), { sel: '#castingScene' });
  const used = [s1, await sceneOf('かえた場面も全員同じ', [H, A, B, W])];
  await scene('主役えらび', [H, A, B, W]);
  await press(H, /^この人で始める$/);
  await sees(H, '1: 主役の画面', ['あなたが主役だよ', 'この場面なら、どんな気持ちになりそう？', 'この場面はパス', ...GROUP]);
  await sees([A, B], '1: 予想の画面', [host + 'さんが主役', host + 'さんは、どの系の気持ちになりそう？', ...GROUP]);
  await sees(W, '1: 見るだけの画面', [host + 'さんが主役', '主役が選んでいます。', `${host}主役まだあおまだみみまだそらまだ`, ...GROUP]);
  await guess(A, 0);
  await hides(A, '1: 選んだあとは、本人の画面にも系を出さない', GROUP);
  check('1: 主役が選ぶまで公開できない', await H.page.isDisabled('#btnReveal'));
  await group(H, 1);
  await sees(H, '1: 系をえらぶと、ことばが並ぶ', ['②ぽかぽか系', '④あんしん', '⑫くすぐったい']);
  await press(H, /^ほかの系を見る$/);
  await group(H, 2);
  await word(H, 'きまずい');
  await scene('主役がえらぶ', [H, A, B, W]);
  await press(H, /^きめた$/);
  await sees([H, W], '1: だれが選んだかだけわかる', new RegExp(`${host}主役(あなた)?えらんだよあおえらんだよみみまだそら(端末なし)?まだ`));
  await sees(W, '1: チャットで送ってよいとわかる', '主役が選び終わったよ');
  await press(H, /^代わりに選ぶ$/);
  await sees(H, '1: 代わりに選ぶ帯', ['そらさんの代わりに選んでいます', host + 'さんは、どの系の気持ちになりそう？']);
  await group(H, 2);
  await press(H, /^きめた$/);
  await sees(H, '1: 端末のない子も選んだ', 'そらえらんだよえらびなおす', { sel: '#proxyAnswerList' });
  await guess(B, 2);
  // 予想を変える（前の選択は残らない）
  await press(B, /^えらびなおす$/);
  await sees(B, '1: えらびなおすと、また選べる', GROUP);
  check('1: 前に選んだ系に印が残らない', await B.page.locator('#guessGroups .is-selected').count() === 0 && await B.page.isDisabled('#btnSubmitGuess'));
  await guess(B, 5);
  await sees(W, '1: 全員えらんだ', `${host}主役えらんだよあおえらんだよみみえらんだよそらえらんだよ`);
  for (const c of [H, A, B, W]) check(`1: 公開まで、主役のことばはどこにも書かれていない [${c.label}]`, !(await c.page.evaluate(() => [...document.querySelectorAll('.ka-screen.active, .ka-screen.active *')].some((n) => n.checkVisibility() && n.textContent.trim() === 'きまずい'))));
  await hides([A, B, W], '1: ホストの操作は出ない', ['公開する', '主役をえらびなおす', '代わりに選ぶ', '端末なし']);
  await hides([H, A, B], '1: 選んだ中身は出ない', GROUP);
  await scene('全員えらんだ', [H, A, B, W]);
  await press(H, /^公開する$/);
  await reveal('1: 公開', [H, A, B, W], { star: host, g: 2, w: 'きまずい', guesses: [['あお', 0], ['みみ', 5], ['そら', 2]], mine: { star: H } });
  await sees(W, '1: チャットの人への案内', '自分が送った番号と見くらべてね');
  await hides([A, B, W], '1: 端末なしの印と、次へはホストだけ', ['端末なし', /^.*つぎの場面へ/]);
  await scene('公開', [H, A, B, W]);

  // ── A-2. 主役はあお。パスして場面をかえる ──
  await press(H, /^つぎの場面へ$/);
  await cast('2: 主役の既定は、参加順の次の人', '②あお');
  await press(H, /^この人で始める$/);
  await sees(A, '2: 主役になった', ['あなたが主役だよ', ...GROUP]);
  await sees([H, B], '2: 前の場面の選択は残らない', ['あおさんは、どの系の気持ちになりそう？', ...GROUP]);
  check('2: 前に選んだ系に印が残らない', await H.page.locator('#guessGroups .is-selected').count() + await B.page.locator('#guessGroups .is-selected').count() === 0);
  used.push(await sceneOf('2: 場面は全員同じ', [H, A, B, W]));
  await press(H, /^代わりに選ぶ$/);
  await group(H, 0);
  await press(H, /^きめた$/);
  await press(A, /^この場面はパス$/);
  await sees([A, B], '2: パスになったとわかる', 'ホストが場面をかえるまで待ってね');
  await hides([H, B], '2: パスのあとは、「予想してね」と出ない', '予想してね');
  await sees(H, '2: ホストは場面をかえられる', ['「場面をかえる」を押してね。', '場面をかえる', 'あお主役パス']);
  await sees(W, '2: パスになったとわかる（見るだけ）', ['この場面はパスになったよ。つぎの場面を待ってね。', 'あお主役パス']);
  await hides(H, '2: パスのあとは、公開は出ない', '公開する');
  await hides(H, '2: パスのあとは、端末のない子の選びなおしは出ない', ['えらびなおす', '代わりに選ぶ'], { sel: '#proxyAnswerList' });
  await hides(W, '2: パスのあとは、系の一覧をかくす', GROUP);
  await scene('パス', [H, A, B, W]);
  await press(H, /^場面をかえる$/);

  // ── A-3. 主役はみみ。系だけ・予想しない人・通信が切れた人・途中から入る人 ──
  await cast('3: パスのあとも、次の人へ回る', '③みみ');
  await press(H, /^この人で始める$/);
  await sees(B, '3: 主役になった', 'あなたが主役だよ');
  used.push(await sceneOf('3: 場面は全員同じ', [H, A, B, W]));
  await L.joinRoom(C, 'うみ', code);
  await sees(C, '3: 途中からでも、いまの場面を予想できる', ['みみさんは、どの系の気持ちになりそう？', ...GROUP]);
  await group(B, 5);
  await word(B, 'まえむき'); // ことばに印を付けてから「選ばない」にしても、ことばは出ない
  await press(B, /^ことばは選ばない（系だけ）$/);
  await sees(B, '3: 主役がえらんだ', 'えらんだよ。公開を待ってね。');
  await guess(C, 5);
  await press(H, /^今回は予想しない$/);
  await guess(A, 3);
  await A.page.goto('about:blank');
  await room(code, '3: あおの通信が切れた', (r) => !r.players.あお);
  await sees(H, '3: 予想しない人も「えらんだよ」', new RegExp(`みみ主役えらんだよ${host}あなたえらんだよあおえらんだよそら端末なしまだうみえらんだよ`), { sel: '#answerProgress' });
  await press(H, /^公開する$/);
  await reveal('3: 系だけの公開（切れた人の予想も出る）', [H, B, C, W], { star: 'みみ', g: 5, guesses: [['あお', 3], ['うみ', 5]], mine: { star: B } });
  await hides([H, B, C, W], '3: 選ばなかったことばは出ない', 'まえむき');
  await hides([B, C, W], '3: 予想しなかった人は並ばない', [host, 'そら'], { sel: '#revealGuesses' });
  await L.open(A);
  await sees(A, '3: 戻ると、公開の画面に戻れる', ['みみさんの気持ち', 'あおあなた④ざわざわ系']);
  await scene('系だけの公開', [H, A, B, C, W]);

  // ── A-4. 主役は端末のない子。ホストは予想しない ──
  await press(H, /^つぎの場面へ$/);
  await cast('4: 端末のない子にも主役が回る', '④そら');
  await sees(H, '4: ホストは予想しないと先にわかる', 'ホストは予想しません');
  await press(H, /^この人で始める$/);
  await sees(H, '4: ホストの案内', 'この場面はホストは予想しません。「代わりに選ぶ」から入れてね。');
  used.push(await sceneOf('4: 場面は全員同じ', [H, A, B, C, W]));
  await press(H, /^代わりに選ぶ$/);
  await sees(H, '4: 代わりに主役を選ぶ', ['そらさんの代わりに選んでいます（主役）', 'この場面はパス']);
  await group(H, 3);
  await word(H, 'きんちょう');
  await press(H, /^きめた$/);
  for (const [c, sel] of [[H, '#answerProgress'], [W, '#watchProgress']]) await sees(c, '4: ホストは進み具合に並ばない', /^そら主役(端末なし)?えらんだよあおまだみみまだうみまだ$/, { sel });
  await hides(H, '4: 選んだあとは中身を出さない', ['きんちょう', ...GROUP]);
  await press(H, /^えらびなおす$/);
  await sees(H, '4: えらびなおすと、系から選べる', ['そらさんの代わりに選んでいます（主役）', ...GROUP]);
  await group(H, 0);
  await word(H, 'るんるん');
  await press(H, /^きめた$/);
  await guess(A, 3);
  await guess(B, 0);
  await scene('端末のない子が主役', [H, A, B, C, W]);
  await press(H, /^公開する$/);
  await reveal('4: 公開（あとから選んだほう）', [H, A, B, C, W], { star: 'そら', g: 0, w: 'るんるん', guesses: [['あお', 3], ['みみ', 0]] });

  // ── A-5. ホストが名前で選んだ主役が退出する → 主役をえらびなおす ──
  await press(H, /^つぎの場面へ$/);
  await cast('5: 主役は途中から入った人へ', '⑤うみ');
  await press(H, /あお$/, { sel: '#castChoices button' });
  await press(H, /^この人で始める$/);
  await sees(A, '5: 選ばれた人が主役', 'あなたが主役だよ');
  const s5 = await sceneOf('5: 場面は全員同じ', [H, A, B, C, W]);
  used.push(s5);
  check('場面は重ならない', new Set(used).size === used.length, used);
  await guess(B, 1);
  await press(A, /^退出する$/);
  await sees(A, '5: 参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await sees([B, C, W], '5: 主役が退出したとわかる', '主役のあおさんが退出しました。ホストが主役をえらびなおすまで待ってね。');
  await sees(H, '5: ホストがすることがわかる', '主役のあおさんが退出しました。「主役をえらびなおす」を押してね。');
  await press(H, /^主役をえらびなおす$/);
  await sees([H, B, C, W], '5: 同じ場面のまま選びなおす', s5, { sel: '#castingScene' });
  await cast('5: 退出した人の次の人へ', '②みみ');
  await press(H, /うみ$/, { sel: '#castChoices button' });
  await press(H, /^この人で始める$/);
  await sees(B, '5: 前の予想は残らない', ['うみさんは、どの系の気持ちになりそう？', ...GROUP]);
  await group(C, 4);
  await word(C, 'さみしい');
  await press(C, /^きめた$/);
  await sees(H, '5: 主役がえらんだ', 'うみ主役えらんだよ');
  await press(H, /^公開する$/);
  await sees([H, B, C, W], '5: 予想した人がいない公開', ['さみしい' + GROUP[4], /(今回は|ルームで)予想した人はいなかったよ。/]);

  // ── A. 解散 ──
  await hides([B, C, W], 'ルームを閉じるのはホストだけ', 'ルームを閉じる');
  await press(H, /^ルームを閉じる$/);
  await room(code, 'ホストが閉じると、ルームは消える', (r) => r === null);
  await sees([B, C], '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームを作る']);
  await sees(W, '見るだけの画面にも知らせる', 'このルームは閉じられました');
  await sees(H, 'ホストはトップへ戻る', ['ルームを作る', 'ルームに参加する']);

  // ── B. ホストは進行だけ ──
  await L.open(H);
  await press(H, /^ルームを作る$/);
  await H.page.fill('#hostName', 'しんこう');
  await H.page.uncheck('#hostPlays');
  await press(H, /^ルームを作る$/, { sel: '#btnCreateRoom' });
  await sees(H, 'B 進行だけのホスト', ['しんこうあなたホスト（進行）', '参加する人が2人以上になったら始められます。']);
  const code2 = await L.text(H, '#roomCodeLabel');
  await L.joinRoom(B, 'みみ', code2);
  check('B 遊ぶ人が1人では始められない', await H.page.isDisabled('#btnStartGame'));
  await L.joinRoom(C, 'うみ', code2);
  await press(H, /^はじめる$/);
  await cast('B 主役の候補にホストは入らない', '①みみ');
  await hides(H, 'B 候補にホストの名前がない', 'しんこう', { sel: '#castChoices' });
  await press(H, /^この人で始める$/);
  await sees(H, 'B ホストには選ぶ欄が出ない', ['主役とみんなが選んでいます。', 'みみ主役まだうみまだ']);
  await hides(H, 'B 予想のボタンが出ない', ['きめた', '予想しない', GROUP[0]]);
  await group(B, 1);
  await word(B, 'のんびり');
  await press(B, /^きめた$/);
  await guess(C, 1);
  await sees(H, 'B 2人とも選んだ', 'みみ主役えらんだようみえらんだよ');
  await press(H, /^公開する$/);
  await reveal('B 公開', [H, B, C], { star: 'みみ', g: 1, w: 'のんびり', guesses: [['うみ', 1]], mine: { star: B } });
  await scene('B 公開', [H, B, C]);
  await press(H, /^ルームを閉じる$/);
  await room(code2, 'B ルームは消える', (r) => r === null);
});
