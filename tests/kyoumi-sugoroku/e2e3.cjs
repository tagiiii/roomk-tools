// 興味スゴロク E2E その3: 「道中すごろく」のルーム
// 待合室のあそびかた・長さ／盤（4段・マスの種類・場面の名前）／えらぶ・きく（相手を選ぶ）・できごと（みんな進む・もう一度）／
// ゴールした人をとばす・みんなゴールでおわり／もう一度あそぶ・今までの遊び方にもどす
const L = require('./lib.cjs');
const { check, sleep } = L;

(async () => {
  const server = await L.startServer();
  await L.launch();
  const H = await L.newClient('host');
  const A = await L.newClient('ao', { viewport: { width: 375, height: 760 } });
  const B = await L.newClient('midori');
  const code = await L.createRoom(H, 'ほすと');
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みどり', code);
  const gamePath = `${L.ROOMS}/${code}/game`;
  const set = (body) => L.rest('PATCH', gamePath, body);
  const gameWhen = (fn) => L.roomWhen(code, (r) => r && r.game && fn(r.game, r));
  const cardWhen = (c, part) => L.waitText(c, '#roomStage #modal-question', part);

  // 遊んでいる途中に、同じ名前で入りなおす（待合室ではなくゲームの画面にもどる）
  const rejoin = async (c, name) => {
    await L.open(c, '?room=' + code);
    await L.waitScreen(c, 'join');
    await c.page.fill('#guestName', name);
    await c.page.click('#btnJoinRoom');
    await L.waitScreen(c, 'game');
  };

  // ── A. 待合室: あそびかた・長さ ──
  check('A1 はじめは今までの遊び方（マス数とテーマの欄）', await L.visible(H, '#fieldRoomSquares') && await L.visible(H, '#fieldRoomThemes') && !(await L.visible(H, '#fieldRoomLength')));
  await H.page.click('#roomMode [data-value="life"]');
  let room = await L.roomWhen(code, (r) => r.mode === 'life');
  check('A2 「道中すごろく」にするとルームに入る', room.mode === 'life', room.mode);
  await L.waitVisible(H, '#fieldRoomLength');
  check('A3 マス数とテーマの欄をかくし、長さを出す', !(await L.visible(H, '#fieldRoomSquares')) && !(await L.visible(H, '#fieldRoomThemes')));
  check('A4 3人は24マス', (await L.text(H, '#roomLifeLenNote')) === '24マス', await L.text(H, '#roomLifeLenNote'));
  await L.waitText(A, '#waitingSettings', '道中すごろく');
  check('A5 参加者にも、あそびかたとマス数が出る', (await L.text(A, '#waitingSettings')).includes('24マス'), await L.text(A, '#waitingSettings'));
  await H.page.click('#roomLifeLen [data-value="1"]');
  await L.waitText(H, '#roomLifeLenNote', '28マス');
  room = await L.roomOf(code);
  check('A6 「ながい」で1段階ふえる', room.lifeLen === 1, room.lifeLen);
  await H.page.click('#roomLifeLen [data-value="0"]');
  await L.waitText(H, '#roomLifeLenNote', '24マス');

  // ── R. 版のちがい: 版を書く前の画面・前の版の画面の人がいると、道中すごろくをはじめられない ──
  room = await L.roomOf(code);
  check('R1 作成・参加で自分の版を書く', ['ほすと', 'あお', 'みどり'].every((n) => room.players[n].ver === 5), room.players);
  const pPath = (n) => `${L.ROOMS}/${code}/players/${n}`;
  await L.rest('DELETE', pPath('あお') + '/ver');
  await L.rest('PATCH', pPath('みどり'), { ver: 4 });
  await L.waitText(H, '#startNote', 'あおさん');
  check('R2 版のちがう人がいると、ホストの「はじめる」を押せない・名前を出す', await H.page.$eval('#btnStartGame', (b) => b.disabled) && (await L.text(H, '#startNote')).includes('あおさん、みどりさんに画面を読みこみなおしてもらって'), await L.text(H, '#startNote'));
  await H.page.click('#roomMode [data-value="theme"]');
  await L.roomWhen(code, (r) => r.mode === 'theme');
  await sleep(300);
  check('R3 今までの遊び方なら、はじめられる', !(await H.page.$eval('#btnStartGame', (b) => b.disabled)));
  await H.page.click('#roomMode [data-value="life"]');
  await L.roomWhen(code, (r) => r.mode === 'life');
  // 在室が残ったまま読みこみなおすと、版を書きなおす（あお）・切断で消えてから戻っても書く（みどり）
  await A.page.reload();
  await L.waitScreen(A, 'waiting');
  await L.roomWhen(code, (r) => r.players?.['あお']?.ver === 5);
  await L.rest('PATCH', pPath('みどり'), { ver: 5 });
  await H.page.waitForFunction(() => !document.getElementById('btnStartGame').disabled, null, { timeout: 8000 });
  check('R4 そろうと「はじめる」を押せる', !(await H.page.$eval('#btnStartGame', (b) => b.disabled)) && (await L.text(H, '#startNote')) === '', await L.text(H, '#startNote'));
  check('R5 参加者の画面には、版のちがいの知らせが出ない', !(await L.visible(A, '#verNote')));
  // ホストの画面が前の版のまま → 参加者に知らせる
  await L.rest('PATCH', pPath('ほすと'), { ver: 4 });
  await L.waitVisible(A, '#verNote');
  check('R6 ホストが前の版なら、参加者に「ホストに読みこみなおしてもらって」', (await L.text(A, '#verNote')).includes('ホストに画面を読みこみなおして'), await L.text(A, '#verNote'));
  await L.rest('PATCH', pPath('ほすと'), { ver: 6 });
  await L.waitText(A, '#verNote', 'この画面を読みこみなおして');
  check('R7 ホストが新しい版なら、参加者に「この画面を読みこみなおして」', true);
  // ホストが読みこみなおすと、ホストの版も書きなおす
  await L.rest('PATCH', pPath('ほすと'), { ver: 4 });
  await H.page.reload();
  await L.waitScreen(H, 'waiting');
  await L.roomWhen(code, (r) => r.players?.['ほすと']?.ver === 5);
  await L.waitHidden(A, '#verNote');
  check('R8 ホストが読みこみなおすと、参加者の知らせが消える', !(await L.visible(A, '#verNote')));

  // ── B. はじめる: 盤 ──
  await H.page.click('#btnStartGame');
  await L.waitScreen(A, 'game');
  await L.waitScreen(B, 'game');
  room = await L.roomOf(code);
  check('B1 ゲームは道中すごろく・24マス・だれもゴールしていない', room.game.mode === 'life' && room.game.squares === 24 && room.game.done.every((d) => d === false), room.game);
  for (const c of [H, A]) {
    check(`B2 盤は24マス（${c.label}）`, (await c.page.$$('#board .ks-square')).length === 24);
    check(`B3 マスの種類のアイコンと見本・場面の名前（${c.label}）`,
      (await c.page.$$('#board .ks-square__icon')).length === 22 && (await c.page.$$eval('#lifeLegend li', (els) => els.filter((e) => getComputedStyle(e).display !== 'none').length)) === 6 && await L.visible(c, '#lifeLegend') && (await c.page.$$('#board .ks-board__label')).length === 4);
  }
  check('B4 せまい画面でも横にはみ出さない', (await L.overflow(A)) <= 0, await L.overflow(A));
  check('B5 mode-life を数える', await L.waitStats(H, 'mode-life', 1));

  // ── C. えらぶ（ほすとの番） ──
  await set({ step: 'life5-talk', rollNo: 1, turn: 0, pos: { 0: 1 }, q: { kind: 'erabu', scene: 'chiisai', idx: 0, n: 1 } });
  await cardWhen(A, '小さいころ、よく遊んだのは？');
  let hc = await L.card(H);
  let ac = await L.card(A);
  check('C1 見出しは場面とマスの種類', hc.theme.includes('小さいころ・えらぶ'), hc.theme);
  check('C2 番の人は選べる・ほかの人は選べない', hc.choices.length === 4 && hc.choices.every((x) => !x.disabled) && ac.choices.every((x) => x.disabled), { hc, ac });
  check('C3 ほかの人には、選ぶと次の人の番になる案内', ac.wait.includes('ほすとさんが選ぶと'), ac.wait);
  await H.page.click('#modal-choices .ks-choice >> nth=1');
  room = await gameWhen((g) => g.turn === 1 && g.step === 'life5-roll');
  check('C4 選ぶと次の人の番・選んだものを置く', room.game.picked?.life === true && room.game.picked.choice === 1, room.game.picked);
  await L.waitVisible(A, '#lastPick');
  check('C5 選んだものがみんなの画面に出る', (await L.text(A, '#pickA')).includes('家の中でじっくり') && (await L.text(B, '#pickQ')).includes('よく遊んだのは'), await L.text(A, '#pickA'));

  // ── D. きく（あおの番）: 相手 → 3枚の質問から1枚 → 聞かれた人が答える ──
  await set({ step: 'life5-talk', turn: 1, pos: { 1: 8 }, q: { kind: 'kiku', scene: 'ima', n: 1 }, picked: null });
  await cardWhen(B, 'だれに聞く？');
  ac = await L.card(A);
  let bc = await L.card(B);
  check('D1 聞く相手は、自分以外の人と「みんなに聞く」', ac.choices.map((x) => x.text).join('|') === '①ほすと さんに聞く|②みどり さんに聞く|groupsみんなに聞く', ac.choices);
  check('D2 番の人だけが選べる・ほかの人には待つ案内', ac.choices.every((x) => !x.disabled) && bc.choices.every((x) => x.disabled) && bc.wait.includes('聞く相手を選んでいるよ'), bc);
  await A.page.click('#modal-choices .ks-choice >> nth=1');
  room = await gameWhen((g) => g.q && g.q.target === 2 && g.q.opts);
  check('D3 相手を選ぶと、質問が3枚出る（相手は順番の番号）', room.game.q.opts.length === 3 && room.game.turn === 1 && room.game.step === 'life5-talk', room.game.q);
  await cardWhen(B, 'どの質問にする？');
  // 押した人の画面は、書きこみが済むまでの一瞬は押せない
  await A.page.waitForFunction(() => [...document.querySelectorAll('#modal-choices .ks-choice')].some((b) => !b.disabled), null, { timeout: 8000 });
  ac = await L.card(A);
  bc = await L.card(B);
  check('D4 3枚は番の人だけが選べる（「自由に話す」はない）・「別の質問」で引きなおせる', ac.choices.length === 3 && ac.choices.every((x) => !x.disabled) && ac.skip && !ac.next && bc.choices.every((x) => x.disabled) && !bc.skip, { ac, bc });
  check('D5 だれからだれへ、がみんなに出る', bc.player.includes('あお さんから、みどり さんへ') && bc.wait.includes('質問を選んでいるよ'), bc);
  await A.page.click('#btn-skip');
  room = await gameWhen((g) => g.q && g.q.n === 3);
  check('D6 引きなおしても3枚・相手はそのまま', room.game.q.opts.length === 3 && room.game.q.target === 2, room.game.q);
  await sleep(300);
  const askText = (await L.card(A)).choices[0].text.replace(/^①/, '');
  await A.page.click('#modal-choices .ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.phase === 'answer');
  check('D7 選んだ1枚が質問になる', room.game.q.idx === room.game.q.opts[0] && room.game.turn === 1, room.game.q);
  await cardWhen(B, askText);
  ac = await L.card(A);
  bc = await L.card(B);
  check('D8 答えるのは聞かれた人（3択と「自由に話す」）。聞いた人は押せない', bc.choices.length === 4 && bc.choices.every((x) => !x.disabled) && ac.choices.every((x) => x.disabled), { ac, bc });
  check('D9 聞かれた人が「別の質問」に変えられる・聞いた人にはない', bc.skip && !ac.skip && !bc.next, { ac, bc });
  check('D10 ホストは代わりに押せる', (await L.card(H)).choices.every((x) => !x.disabled));
  check('D11 答える人を知らせる', (await L.text(B, '#turnNote')) === 'あなたが答える番だよ' && (await L.text(A, '#turnNote')) === 'みどりさんが答える番だよ', await L.text(A, '#turnNote'));
  await B.page.click('#btn-skip');
  room = await gameWhen((g) => g.q && g.q.n === 5);
  check('D12 聞かれた人が質問を変えても、答える段階のまま', room.game.q.phase === 'answer' && room.game.q.target === 2, room.game.q);
  await sleep(300);
  const answerText = (await L.card(B)).choices[1].text.replace(/^②/, '');
  await B.page.click('#modal-choices .ks-choice >> nth=1');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('D13 答えると次の人の番。答えは聞かれた人のものとして置く', room.game.turn === 2 && room.game.picked.kiku === true && room.game.picked.turn === 2 && room.game.picked.by === 1 && room.game.picked.choice === 1, room.game.picked);
  await L.waitVisible(H, '#lastPick');
  check('D14 答えがみんなの画面に出る（だれの答えか・だれの質問か）', (await L.text(H, '#pickWho')).includes('みどり さんの答え（あお さんの質問）') && (await L.text(H, '#pickA')).includes(answerText), await L.text(H, '#pickWho'));

  // ── E. できごと ──
  // みんな1マス進む（みどりの番）
  await set({ step: 'life5-talk', turn: 2, pos: { 0: 3, 1: 5, 2: 7 }, q: { kind: 'dekigoto', idx: 6, n: 1 } });
  await cardWhen(A, 'みんなでおやつタイム');
  bc = await L.card(B);
  ac = await L.card(A);
  check('E1 できごとの中身と「進む」・「別の質問」はない', (await L.text(B, '#modal-effect')) === 'みんな1マス進む' && bc.next && !bc.skip && (await L.text(B, '#btn-next')).includes('進む'), bc);
  check('E2 ほかの人にはボタンがなく、待つ案内', !ac.next && !ac.skip && ac.wait.includes('みどりさんが進めるのを待ってね'), ac);
  await B.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && g.turn === 0);
  check('E3 みんな1マス進んで、次の人の番', JSON.stringify(room.game.pos) === '[4,6,8]', room.game.pos);
  await sleep(400);
  check('E4 盤のコマも進む', JSON.stringify(await L.pawnsAt(A)) === JSON.stringify(await L.pawnsAt(H)) && (await L.pawnsAt(A)).length === 3, await L.pawnsAt(A));
  // もう一度サイコロ（ほすとの番）
  await set({ step: 'life5-talk', turn: 0, q: { kind: 'dekigoto', idx: 5, n: 1 } });
  await cardWhen(H, '四つ葉のクローバー');
  check('E5 「もう一度サイコロを振る」', (await L.text(H, '#btn-next')).includes('もう一度サイコロを振る'));
  await H.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('E6 同じ人がもう一度振る', room.game.turn === 0 && JSON.stringify(room.game.pos) === '[4,6,8]', room.game);
  await L.waitVisible(H, '#btn-roll');

  // ── F. 本物のサイコロ: 2つ振って進む目を選ぶ。止まったマスの種類のカードが、みんなに出る ──
  await H.page.click('#btn-roll');
  room = await gameWhen((g) => g.step === 'life5-pick' || g.rollNo === 2);
  if (room.game.step === 'life5-pick') {
    const dice = room.game.dice;
    check('F0a ちがう目なら、まだ進まずに目を選ぶ', dice.length === 2 && dice[0] !== dice[1] && room.game.rollNo === 1 && room.game.pos[0] === 4, room.game);
    await L.waitVisible(H, '#dicePick button:not([disabled])'); // 書きこみが済むまでの一瞬は押せない
    await L.waitVisible(A, '#dicePick');
    const hb = await H.page.$$eval('#dicePick button', (els) => els.map((b) => ({ disabled: b.disabled, text: b.textContent })));
    const ab = await A.page.$$eval('#dicePick button', (els) => els.map((b) => b.disabled));
    check('F0b 目は2つ。番の人だけが選べる・止まるマスの種類が出る', hb.length === 2 && hb.every((b) => !b.disabled && b.text.includes('マス進む')) && ab.every(Boolean), { hb, ab });
    check('F0c ほかの人には待つ案内・サイコロを振るボタンは出ない', (await L.text(A, '#turnNote')).includes('進む目を選んでいるよ') && !(await L.visible(H, '#btn-roll')), await L.text(A, '#turnNote'));
    await H.page.click('#dicePick button >> nth=1');
    room = await gameWhen((g) => g.rollNo === 2);
    check('F0d 選んだ目のぶん進む', room.game.pos[0] === 4 + dice[1] && room.game.last.dice === dice[1] && !room.game.dice, room.game);
  }
  room = await gameWhen((g) => g.rollNo === 2 && g.step === 'life5-talk');
  const landed = room.game.pos[0];
  const KINDS = ['erabu', 'kiku', 'issho', 'dekigoto', 'erabu', 'yosou', 'kiku', 'minna', 'dekigoto', 'issho'];
  check('F1 出目のぶん進み、そのマスの種類のカード', landed === 4 + room.game.last.dice && room.game.q.kind === KINDS[(landed - 1) % 10], room.game);
  await L.waitQuestion(A);
  const LABEL = { erabu: 'えらぶ', kiku: 'きく', dekigoto: 'できごと', issho: 'いっしょ', yosou: 'よそう', minna: 'みんなで' };
  check('F2 参加者の画面にも同じ種類のカード・出た目', (await L.card(A)).theme.includes(LABEL[room.game.q.kind]) && (await L.card(A)).dice === String(room.game.last.dice) && !(await L.visible(A, '#dicePick')), await L.card(A));

  // ── V. みんなが同時に選ぶマス ──
  // 選べるボタン（自分のぶん）と、選んだ印
  const voteButtons = (c) => c.page.$$eval('#modal-choices button.ks-choice', (els) => els.map((b) => ({ disabled: b.disabled, chosen: b.classList.contains('is-chosen') })));
  // いっしょ（あおの番）
  await set({ step: 'life5-talk', turn: 1, pos: { 0: 3, 1: 5, 2: 7 }, picked: null, q: { kind: 'issho', scene: 'chiisai', idx: 0, n: 1 } });
  await cardWhen(B, '小さいころ、よく遊んだのは？');
  check('V1 見出しは場面と「いっしょ」・みんなが自分の端末で選べる', (await L.card(B)).theme.includes('小さいころ・いっしょ')
    && (await voteButtons(H)).length === 3 && (await voteButtons(A)).every((x) => !x.disabled) && (await voteButtons(B)).every((x) => !x.disabled), await voteButtons(B));
  check('V2 「開く」「別の質問」は番の人とホストだけ・「進む」はまだない', await L.visible(A, '#btnOpenVotes') && await L.visible(H, '#btnOpenVotes') && !(await L.visible(B, '#btnOpenVotes')) && !(await L.card(A)).next && !(await L.card(B)).skip);
  check('V3 ホストは自分のぶんだけ（だれのぶんを選ぶかの欄は出ない）', !(await L.visible(H, '#modal-voters')));
  await A.page.click('#modal-choices button.ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.votes && g.q.votes[1] === 0);
  await L.waitText(B, '#modal-wait', '選んだ人 1／3人');
  check('V4 選んだ印は自分の画面にだけ出る・ほかの人には人数とまだの人', (await voteButtons(A))[0].chosen && (await voteButtons(B)).every((x) => !x.chosen) && (await voteButtons(H)).every((x) => !x.chosen)
    && (await L.text(B, '#modal-wait')).includes('まだ: ほすと・みどり'), await L.text(B, '#modal-wait'));
  await H.page.click('#modal-choices button.ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.votes && g.q.votes[0] === 0);
  check('V5 みんなが選ぶまでは開かない', !room.game.q.open, room.game.q);
  await B.page.click('#modal-choices button.ks-choice >> nth=1');
  room = await gameWhen((g) => g.q && g.q.open === true);
  check('V6 みんなが選んだら開く', JSON.stringify(room.game.q.votes) === JSON.stringify([0, 0, 1]) || (room.game.q.votes[0] === 0 && room.game.q.votes[1] === 0 && room.game.q.votes[2] === 1), room.game.q);
  await L.waitText(B, '#modal-effect', 'いっしょ');
  check('V7 結果: 番の人と同じだった人が進む', (await L.text(B, '#modal-effect')) === 'ほすとさんがいっしょ！ 1マス進む', await L.text(B, '#modal-effect'));
  const rows = await B.page.$$eval('#modal-choices .ks-result', (els) => els.map((e) => ({ answer: e.classList.contains('is-answer'), people: [...e.querySelectorAll('.ks-result__person')].map((p) => p.textContent.replace(/^\d+/, '')) })));
  check('V8 いっしょは、みんなの答えが選択肢ごとに出る・番の人の答えに印', rows.length === 3 && rows[0].answer && rows[0].people.join() === 'ほすと,あお' && rows[1].people.join() === 'みどり' && !rows[1].answer, rows);
  check('V8b 見出しは「みんなの答え」', (await L.text(B, '#modal-player')).includes('みんなの答え'), await L.text(B, '#modal-player'));
  check('V9 進めるのは番の人とホスト', (await L.card(A)).next && (await L.card(H)).next && !(await L.card(B)).next && (await L.text(A, '#btn-next')).includes('進む'));
  await A.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('V10 同じだった人が1マス進み、次の人の番', JSON.stringify(room.game.pos) === '[4,5,7]' && room.game.turn === 2, room.game);
  // よそう（みどりの番）: 先に開く
  await set({ step: 'life5-talk', turn: 2, q: { kind: 'yosou', scene: 'ima', idx: 2, n: 1 } });
  await cardWhen(A, '元気が出るのは？');
  check('V11 見出しは「よそう」・番の人は自分の答え、ほかの人は予想', (await L.card(A)).theme.includes('いま・よそう') && (await L.text(A, '#modal-choices .ks-vote__lead')).includes('予想') && (await L.text(B, '#modal-choices .ks-vote__lead')).includes('答え'), await L.text(A, '#modal-choices .ks-vote__lead'));
  await B.page.click('#modal-choices button.ks-choice >> nth=2');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[2] === 2);
  await H.page.click('#modal-choices button.ks-choice >> nth=2');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[0] === 2);
  await B.page.click('#btnOpenVotes');
  room = await gameWhen((g) => g.q && g.q.open === true);
  check('V12 番の人が先に開ける（選んでいない人は、選ばなかったまま）', room.game.q.votes[1] == null, room.game.q); // 配列で返ると null になる
  await L.waitText(A, '#modal-effect', '当たり');
  check('V13 当てた人と、当ててもらった番の人が進む', (await L.text(A, '#modal-effect')) === 'ほすとさんが当たり！ みどりさんもいっしょに1マス進む', await L.text(A, '#modal-effect'));
  await B.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('V14 当てた人と番の人が1マス進む', JSON.stringify(room.game.pos) === '[5,5,8]' && room.game.turn === 0, room.game);
  // 別の質問にすると、選んだものは消える
  await set({ step: 'life5-talk', turn: 0, q: { kind: 'issho', scene: 'chiisai', idx: 0, n: 1 } });
  await cardWhen(A, '小さいころ、よく遊んだのは？');
  await A.page.click('#modal-choices button.ks-choice >> nth=1');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[1] === 1);
  await H.page.click('#btn-skip');
  room = await gameWhen((g) => g.q && g.q.n === 2);
  check('V15 別の質問にすると、選んだものは消える', !room.game.q.votes && room.game.q.idx !== 0 && room.game.q.kind === 'issho', room.game.q);
  // 番の人がいなくなっても、ホストが開いて進められる
  await H.page.click('#btnOpenVotes');
  await gameWhen((g) => g.q && g.q.open === true);
  await L.waitText(H, '#modal-effect', '選ばなかった');
  await H.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('V16 番の人が選ばなかったら、だれも進まない', JSON.stringify(room.game.pos) === '[5,5,8]' && room.game.turn === 1, room.game);

  // よそう: 外れた人の予想は、だれのものかを出さない（当てた人と、番の人の答えだけ）
  await set({ step: 'life5-talk', turn: 2, q: { kind: 'yosou', scene: 'ima', idx: 2, n: 1 } });
  await cardWhen(A, '元気が出るのは？');
  await B.page.click('#modal-choices button.ks-choice >> nth=2');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[2] === 2);
  await H.page.click('#modal-choices button.ks-choice >> nth=2');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[0] === 2);
  await A.page.click('#modal-choices button.ks-choice >> nth=0'); // あおは外れ
  await gameWhen((g) => g.q && g.q.open === true);
  await L.waitText(A, '#modal-effect', '当たり');
  const yrows = await A.page.$$eval('#modal-choices .ks-result', (els) => els.map((e) => ({ answer: e.classList.contains('is-answer'), people: [...e.querySelectorAll('.ks-result__person')].map((p) => p.textContent.replace(/^\d+/, '')) })));
  check('V17 よそうの結果は、番の人の答えと当てた人だけ（外れた人の予想は出さない）', yrows[2].answer && yrows[2].people.join() === 'ほすと,みどり' && yrows[0].people.length === 0 && yrows[1].people.length === 0
    && !(await L.text(A, '#modal-choices')).includes('あお'), yrows);
  await B.page.click('#btn-next');
  await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  // いっしょ: 番の人（ほすと）と同じ人がいない（ほかの2人は同じ答え）→ 「同じ答えの人はいなかった」・みんなの答えは出る
  await set({ step: 'life5-talk', turn: 0, q: { kind: 'issho', scene: 'chiisai', idx: 0, n: 2 } });
  await cardWhen(A, '小さいころ、よく遊んだのは？');
  await H.page.click('#modal-choices button.ks-choice >> nth=0');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[0] === 0);
  await A.page.click('#modal-choices button.ks-choice >> nth=1');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[1] === 1);
  await B.page.click('#modal-choices button.ks-choice >> nth=1');
  await gameWhen((g) => g.q && g.q.open === true);
  await L.waitText(A, '#modal-effect', '同じ答えの人');
  const nrows = await A.page.$$eval('#modal-choices .ks-result', (els) => els.map((e) => [...e.querySelectorAll('.ks-result__person')].map((p) => p.textContent.replace(/^\d+/, '')).join()));
  check('V17b いっしょで番の人と同じ人がいない: 「ほすとさんと同じ答えの人はいなかったよ」・みんなの答えは出る', (await L.text(A, '#modal-effect')) === 'ほすとさんと同じ答えの人はいなかったよ' && nrows[0] === 'ほすと' && nrows[1] === 'あお,みどり', { e: await L.text(A, '#modal-effect'), nrows });
  await H.page.click('#btn-next');
  await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  // まだ選んでいない人がいなくなったら、ホストの画面が開く
  await set({ step: 'life5-talk', turn: 0, q: { kind: 'issho', scene: 'chiisai', idx: 0, n: 1 } });
  await cardWhen(A, '小さいころ、よく遊んだのは？');
  await H.page.click('#modal-choices button.ks-choice >> nth=0');
  await gameWhen((g) => g.q && g.q.votes && g.q.votes[0] === 0);
  await A.page.click('#modal-choices button.ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.votes && g.q.votes[1] === 0);
  check('V18a まだの人がいる間は開かない', !room.game.q.open, room.game.q);
  await B.page.click('#btnLeave');
  await L.waitScreen(B, 'top');
  room = await L.roomWhen(code, (r) => r.game && r.game.q && r.game.q.open === true, 12000);
  check('V18b まだの人がいなくなったら、いる人のぶんで開く', room.game.q && room.game.q.open === true, room.game.q);
  await L.waitText(A, '#modal-effect', 'みんないっしょ');
  await H.page.click('#btn-next');
  await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  await rejoin(B, 'みどり');

  // ── W. 書いて答える・おたすけカード・みんなで ──
  // 書いて答える（ほすとの番の「えらぶ」）
  await set({ step: 'life5-talk', turn: 0, picked: null, q: { kind: 'erabu', scene: 'chiisai', idx: 0, n: 1 } });
  await cardWhen(H, '小さいころ、よく遊んだのは？');
  await H.page.click('#modal-choices .ks-choice--free');
  await L.waitVisible(H, '#modal-write');
  check('W1 「自由に話す」で、ひとこと書く欄が出る（選択肢はかくす・まだ番は進まない）', !(await L.visible(H, '#modal-choices')) && (await L.roomOf(code)).game.q.kind === 'erabu');
  await H.page.click('#btnWriteBack');
  check('W2 「もどる」で選択肢にもどる', !(await L.visible(H, '#modal-write')) && await L.visible(H, '#modal-choices'));
  await H.page.click('#modal-choices .ks-choice--free');
  await L.waitVisible(H, '#modal-write');
  await H.page.fill('#writeText', '  ねこが好き  ');
  await H.page.click('#btnWriteSend');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('W3 書いた文を添えて、次の人の番', room.game.picked.choice === -1 && room.game.picked.text === 'ねこが好き' && room.game.turn === 1, room.game.picked);
  await L.waitVisible(A, '#lastPick');
  check('W4 書いた文がみんなの画面に出る', (await L.text(A, '#pickA')).includes('「ねこが好き」'), await L.text(A, '#pickA'));
  // 書かずに進める
  await set({ step: 'life5-talk', turn: 0, picked: null, q: { kind: 'erabu', scene: 'chiisai', idx: 0, n: 1 } });
  await cardWhen(H, '小さいころ、よく遊んだのは？');
  await H.page.click('#modal-choices .ks-choice--free');
  await L.waitVisible(H, '#modal-write');
  check('W5 前に書いた文は残っていない', (await H.page.inputValue('#writeText')) === '');
  await H.page.click('#btnWriteSend');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('W6 書かなければ、今までどおり「自由に話す」', room.game.picked.choice === -1 && room.game.picked.text === undefined, room.game.picked);
  await L.waitText(A, '#pickA', '自由に話す');

  // おたすけカード（あおの番。1枚持っている）
  await set({ step: 'life5-roll', turn: 1, q: null, picked: null, dice: null, pos: { 0: 3, 1: 5, 2: 7 }, cards: { 1: 1 } });
  await L.waitVisible(A, '#btnHelp');
  check('W7 持っている人の番にだけ「おたすけカードを使う」・人の一覧に枚数', (await L.text(A, '#btnHelp')).includes('（1枚）') && !(await L.visible(B, '#btnHelp'))
    && await A.page.$eval('#indicator .ks-player-label:nth-child(2)', (e) => !!e.querySelector('.ks-cardbadge')) && await L.visible(A, '#btn-roll'));
  check('W8 ホストは代わりに押せる', await L.visible(H, '#btnHelp'));
  await A.page.click('#btnHelp');
  await cardWhen(A, 'だれを2マス進める？');
  ac = await L.card(A);
  check('W9 相手は、自分以外のいまいる人（「自由に話す」はない）', ac.theme.includes('おたすけカード') && ac.choices.map((x) => x.text).join('|') === '①ほすと さん|②みどり さん', ac.choices);
  check('W10 相手を選ぶのは、押した人の画面だけ（ほかの人には出ない）', !(await L.visible(B, '#roomStage')));
  await A.page.click('#btn-skip');
  await L.waitHidden(A, '#roomStage');
  check('W11 「やめる」で、使わずにもどる', (await L.roomOf(code)).game.cards[1] === 1 && await L.visible(A, '#btn-roll'));
  await A.page.click('#btnHelp');
  await cardWhen(A, 'だれを2マス進める？');
  await A.page.click('#modal-choices .ks-choice >> nth=1');
  room = await gameWhen((g) => g.pos[2] === 9);
  check('W12 選んだ人が2マス進み、カードが1枚へる。番はそのまま', JSON.stringify(room.game.pos) === '[3,5,9]' && !room.game.cards && room.game.turn === 1 && room.game.step === 'life5-roll', room.game);
  await L.waitHidden(A, '#btnHelp');
  check('W13 使いきったら、ボタンは出ない・サイコロは振れる', await L.visible(A, '#btn-roll'));
  // きく で答えてもらうと、聞いた人が1枚もらう
  await set({ step: 'life5-talk', turn: 1, q: { kind: 'kiku', scene: 'ima', n: 3, target: 2, opts: { 0: 0, 1: 1, 2: 2 }, phase: 'answer', idx: 1 } });
  await cardWhen(B, '最近、おいしかったものは？');
  await B.page.click('#modal-choices .ks-choice >> nth=0');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('W14 きく で答えてもらうと、聞いた人におたすけカードが1枚', room.game.cards && room.game.cards[1] === 1 && !room.game.cards[2], room.game.cards);

  // みんなで（あおの番。順は あお → みどり → ほすと）
  const minna = (c) => c.page.$$eval('#modal-choices .ks-minna__item', (els) => els.map((b) => ({ text: b.querySelector('.ks-minna__text').textContent, disabled: b.disabled, taken: b.classList.contains('is-taken') })));
  await set({ step: 'life5-talk', turn: 1, picked: null, pos: { 0: 3, 1: 5, 2: 9 }, q: { kind: 'minna', scene: 'ima', idx: 3, n: 1 } });
  await cardWhen(B, '好きな色を、1つずつ選ぼう');
  let am = await minna(A);
  let bm = await minna(B);
  check('W15 見出しは「みんなで」・12個から、番の人だけが選べる', (await L.card(B)).theme.includes('いま・みんなで') && am.length === 12 && am.every((x) => !x.disabled) && bm.every((x) => x.disabled), bm);
  check('W16 いまだれが選ぶかを知らせる', (await L.text(A, '#turnNote')) === 'あなたが選ぶ番だよ' && (await L.text(B, '#turnNote')) === 'あおさんが選ぶ番だよ', await L.text(B, '#turnNote'));
  check('W17 お題は、だれかが選ぶ前なら変えられる（「別のお題」）', (await L.card(A)).skip && (await L.text(A, '#btn-skip')).includes('別のお題') && !(await L.card(A)).next);
  await A.page.click('#modal-choices .ks-minna__item >> nth=0'); // 赤
  room = await gameWhen((g) => g.q && g.q.picks && g.q.picks[1] === 0);
  await B.page.waitForFunction(() => [...document.querySelectorAll('#modal-choices .ks-minna__item')].some((b) => !b.disabled), null, { timeout: 8000 });
  am = await minna(A);
  bm = await minna(B);
  check('W18 次の人の番。選ばれたものは、だれが選んだかの印が付いて選べない', bm[0].taken && bm[0].disabled && bm.slice(1).every((x) => !x.disabled) && am.every((x) => x.disabled) && !(await L.card(A)).skip, bm.slice(0, 3));
  await B.page.click('#modal-choices .ks-minna__item >> nth=1'); // 青
  await gameWhen((g) => g.q && g.q.picks && g.q.picks[2] === 1);
  await H.page.waitForFunction(() => [...document.querySelectorAll('#modal-choices .ks-minna__item')].some((b) => !b.disabled), null, { timeout: 8000 });
  await H.page.click('#modal-choices .ks-minna__item >> nth=2'); // 黄色
  room = await gameWhen((g) => g.q && g.q.picks && g.q.picks[0] === 2);
  await L.waitText(B, '#modal-effect', 'みんな選べた');
  await L.waitVisible(A, '#btn-next');
  await L.waitVisible(H, '#btn-next'); // 書きこみが済むまでの一瞬は、押した人の画面に出ない
  check('W19 みんな選べたら、番の人とホストに「進む」', (await L.card(A)).next && (await L.card(H)).next && !(await L.card(B)).next && (await minna(A)).every((x) => x.disabled));
  await A.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('W20 みんな1マス進み、次の人の番', JSON.stringify(room.game.pos) === '[4,6,10]' && room.game.turn === 2, room.game);
  await set({ cards: null });
  // みんなで: みんな選んだ形のカードを開いても、番の人かホストが進められる
  await set({ step: 'life5-talk', turn: 2, pos: { 0: 4, 1: 6, 2: 10 }, q: { kind: 'minna', scene: 'ima', idx: 0, n: 9, picks: { 0: 2, 1: 0, 2: 1 } } });
  await cardWhen(A, '好きなくだものを、1つずつ選ぼう'); // 直前とちがうお題にして、画面が切りかわったのを待つ
  await L.waitVisible(B, '#btn-next');
  check('W21 みんな選んだ形で開いても、番の人に「進む」が出る', (await L.text(B, '#btn-next')).includes('進む') && !(await L.card(A)).next);
  await B.page.click('#btn-next');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('W22 選んだ人が1マス進む', JSON.stringify(room.game.pos) === '[5,7,11]', room.game.pos);

  // ── F2. レビューの指摘から: 退出・壊れた値・いない相手 ──
  // 読めないカードで止まったら、ホストの見はりが次の人へ進める
  await set({ step: 'life5-talk', turn: 0, q: { kind: 'map', idx: 0, n: 1 }, pos: { 0: 5, 1: 6, 2: 8 } });
  room = await L.roomWhen(code, (r) => r.game && r.game.step === 'life5-roll' && r.game.turn === 1, 12000);
  check('F3 読めないカードは、ホストの画面が次の人へ進めて立て直す', room.game.step === 'life5-roll' && room.game.turn === 1 && !room.game.q, room.game);
  // きく: 選んだ相手がいなくなったら、いまいる人から選びなおす
  await set({ step: 'life5-talk', turn: 0, q: { kind: 'kiku', scene: 'ima', n: 1 } });
  await cardWhen(H, 'だれに聞く？');
  await H.page.click('#modal-choices .ks-choice >> nth=1'); // みどり
  room = await gameWhen((g) => g.q && g.q.target === 2 && g.q.opts);
  await cardWhen(H, 'どの質問にする？');
  await H.page.click('#modal-choices .ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.phase === 'answer');
  await L.waitText(A, '#modal-player', 'みどり さんへ');
  await B.page.click('#btnLeave');
  await L.waitScreen(B, 'top');
  await cardWhen(H, 'だれに聞く？');
  hc = await L.card(H);
  check('F4 相手がいなくなったら、いまいる人から選びなおす', hc.choices.map((x) => x.text).join('|') === '①あお さんに聞く|groupsみんなに聞く', hc.choices);
  await H.page.click('#modal-choices .ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.target === 1);
  check('F5 選びなおすと、質問を選ぶところから', room.game.q.target === 1 && room.game.q.opts.length === 3 && !room.game.q.phase, room.game.q);
  await cardWhen(H, 'どの質問にする？');
  await sleep(600); // 同じ場所を続けて押すと、二度押しとして捨てられる
  await H.page.click('#modal-choices .ks-choice >> nth=0');
  room = await gameWhen((g) => g.q && g.q.phase === 'answer');
  await A.page.waitForFunction(() => [...document.querySelectorAll('#modal-choices .ks-choice')].some((b) => !b.disabled), null, { timeout: 8000 });
  await A.page.click('#modal-choices .ks-choice >> nth=0');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('F6 答えたら、次にいる人（あお）の番', room.game.turn === 1 && room.game.picked.turn === 1 && room.game.picked.by === 0, room.game);
  // できごとの途中で番の人が退出しても、できごとは確定しない
  await rejoin(B, 'みどり');
  await set({ step: 'life5-talk', turn: 2, q: { kind: 'dekigoto', idx: 6, n: 1 }, pos: { 0: 5, 1: 6, 2: 8 } });
  await cardWhen(B, 'みんなでおやつタイム');
  await B.page.click('#btnLeave');
  await L.waitScreen(B, 'top');
  room = await gameWhen((g) => g.step === 'life5-roll' && !g.q);
  check('F7 できごとの途中で退出しても、だれも進まない・次にいる人の番', JSON.stringify(room.game.pos) === '[5,6,8]' && room.game.turn === 0, room.game);
  await rejoin(B, 'みどり');

  // ── F8. 進む目が読めないとき（壊れた値）は、ホストの画面が振りなおすところにもどす ──
  await set({ step: 'life5-pick', turn: 0, q: null, picked: null, dice: { 0: 3 } });
  room = await L.roomWhen(code, (r) => r.game && r.game.step === 'life5-roll' && !r.game.dice, 12000);
  check('F8 読めない目は捨てて、同じ人が振りなおす', room.game.step === 'life5-roll' && room.game.turn === 0 && !room.game.dice, room.game);
  // 記録（last）が壊れていても、画面が長いアニメーションで止まらない
  const cur = (await L.roomOf(code)).game;
  await set({ rollNo: cur.rollNo + 1, last: { dice: 1, from: 0, to: 1000000000, turn: 0 } });
  await sleep(1500);
  check('F9 壊れた記録ではアニメーションせず、サイコロを振れるまま', await L.visible(H, '#btn-roll') && !(await H.page.isDisabled('#btn-roll')), await L.text(H, '#turnNote'));
  await set({ rollNo: cur.rollNo, last: null });
  await sleep(300);

  // ── G. ゴール: 着いた人の番は「おうえん」・みんな着いたらおわり ──
  // サイコロを振って、目を選ぶ欄が出たら1つ目を選ぶ
  const rollNow = async (c, rollNo) => {
    await L.waitVisible(c, '#btn-roll');
    await c.page.click('#btn-roll');
    const r = await L.roomWhen(code, (x) => x.status === 'goal' || (x.game && (x.game.step === 'life5-pick' || x.game.rollNo === rollNo + 1)));
    if (r.status !== 'goal' && r.game.step === 'life5-pick') {
      await L.waitVisible(c, '#dicePick button:not([disabled])');
      await c.page.click('#dicePick button >> nth=0');
    }
  };
  await set({ step: 'life5-roll', turn: 0, q: null, picked: null, dice: null, pos: { 0: 22, 1: 9, 2: 10 } });
  room = await L.roomOf(code);
  await rollNow(H, room.game.rollNo);
  room = await gameWhen((g) => g.done && g.done[0] === true);
  check('G1 ゴールでとまり、ゲームは続く・次の人の番', room.status === 'playing' && room.game.pos[0] === 23 && room.game.turn === 1 && room.game.step === 'life5-roll', room.game);
  await L.waitText(A, '#turnNote', 'ほすとさんがゴール！');
  check('G2 着いた人を知らせる・「ゴール」の印', (await L.indicator(A)).find((p) => p.name === 'ほすと').tags.includes('ゴール'), await L.indicator(A));
  // ゴールした人にも番が回り、サイコロのかわりに「おうえん」
  await set({ step: 'life5-roll', turn: 0, q: null, arrived: null });
  await cardWhen(A, 'だれを1マス進める？');
  hc = await L.card(H);
  ac = await L.card(A);
  check('G3 おうえんは、まだゴールしていない人から選ぶ（「自由に話す」はない）', hc.theme.includes('おうえん') && hc.choices.map((x) => x.text).join('|') === '①あお さん|②みどり さん' && hc.choices.every((x) => !x.disabled), hc);
  check('G4 ほかの人は押せず、待つ案内。サイコロを振るボタンは出ない', ac.choices.every((x) => x.disabled) && ac.wait.includes('おうえんする人を選んでいるよ') && !(await L.visible(H, '#btn-roll')), ac);
  // いない人は、おうえんの相手に出ない
  await B.page.click('#btnLeave');
  await L.waitScreen(B, 'top');
  await H.page.waitForFunction(() => document.querySelectorAll('#modal-choices .ks-choice').length === 1, null, { timeout: 8000 });
  check('G4b いない人は、おうえんの相手に出ない', (await L.card(H)).choices.map((x) => x.text).join('|') === '①あお さん', (await L.card(H)).choices);
  await rejoin(B, 'みどり');
  await H.page.waitForFunction(() => document.querySelectorAll('#modal-choices .ks-choice').length === 2, null, { timeout: 8000 });
  const before = (await L.roomOf(code)).game;
  await H.page.click('#modal-choices .ks-choice >> nth=1');
  room = await gameWhen((g) => g.rollNo === before.rollNo + 1);
  check('G5 選んだ人が1マス進み、次の人の番', room.game.pos[2] === before.pos[2] + 1 && room.game.pos[1] === before.pos[1] && room.game.turn === 1 && room.game.last.cheerBy === 0, room.game);
  // みんな着く
  await set({ step: 'life5-roll', turn: 1, q: null, dice: null, pos: { 0: 23, 1: 22, 2: 23 }, done: { 0: true, 1: false, 2: true } });
  room = await L.roomOf(code);
  await rollNow(A, room.game.rollNo);
  room = await L.roomWhen(code, (r) => r.status === 'goal');
  check('G6 みんな着いたらおわり・winner は持たない・着いた順は出さない設定でも記録する', room.status === 'goal' && room.game.winner === undefined && room.game.done.every(Boolean) && room.game.showRank === false && room.game.places[1] > 0, room.game);
  await L.waitVisible(B, '#roomStage #goalCard');
  await L.waitVisible(H, '#roomStage #goalCard');
  check('G7 「みんなゴール！」', (await L.text(B, '#goal-title')) === 'みんなゴール！' && (await L.text(H, '#goal-title')) === 'みんなゴール！', await L.text(B, '#goal-title'));
  check('G8 ホストに「もう一度あそぶ」・参加者には待つ案内', await L.visible(H, '#btn-restart') && !(await L.visible(B, '#btn-restart')) && await L.visible(B, '#goal-wait'));
  check('G9 finish を数える（ゴールを確定させた端末）', await L.waitStats(A, 'finish', 1));

  check('G10 順位を出さない設定では、ゴールのカードに順位は出ない', !(await L.visible(H, '#goal-ranks')) && !(await L.text(H, '#goalCard')).includes('1位'));

  // ── K. 順位を出す ──
  await H.page.click('#btn-restart');
  await L.waitScreen(A, 'waiting');
  check('K1 順位の欄は道中すごろくのときだけ・はじめは「出さない」', await L.visible(H, '#fieldRoomRank') && await H.page.$eval('#roomRank [data-value="false"]', (b) => b.classList.contains('is-selected')));
  await H.page.click('#roomRank [data-value="true"]');
  await L.roomWhen(code, (r) => r.rank === true);
  await L.waitText(A, '#waitingSettings', '順位を出す');
  check('K2 参加者の待合室にも「順位を出す」', (await L.text(A, '#waitingSettings')).includes('ゴールした順に順位を出す'), await L.text(A, '#waitingSettings'));
  await H.page.click('#btnStartGame');
  await L.waitScreen(A, 'game');
  room = await L.roomOf(code);
  check('K3 ゲームに順位を出す印', room.game.showRank === true && JSON.stringify(room.game.places) === '[0,0,0]', room.game);
  await set({ step: 'life5-roll', turn: 0, q: null, picked: null, dice: null, pos: { 0: 22, 1: 10, 2: 10 } });
  room = await L.roomOf(code);
  await rollNow(H, room.game.rollNo);
  room = await gameWhen((g) => g.done && g.done[0] === true);
  await L.waitText(A, '#turnNote', 'ほすとさんが1位でゴール！');
  check('K4 ゴールの知らせと名前の印に順位', room.game.places[0] === 1 && (await L.indicator(A)).find((p) => p.name === 'ほすと').tags.includes('1位でゴール'), await L.indicator(A));
  await set({ step: 'life5-roll', turn: 1, q: null, picked: null, dice: null, arrived: null, pos: { 0: 23, 1: 22, 2: 10 } });
  room = await L.roomOf(code);
  await rollNow(A, room.game.rollNo);
  room = await gameWhen((g) => g.done && g.done[1] === true);
  check('K5 2人目は2位', room.game.places[1] === 2, room.game.places);
  await set({ step: 'life5-roll', turn: 2, q: null, picked: null, dice: null, arrived: null, pos: { 0: 23, 1: 23, 2: 22 } });
  room = await L.roomOf(code);
  await rollNow(B, room.game.rollNo);
  room = await L.roomWhen(code, (r) => r.status === 'goal');
  await L.waitVisible(B, '#goal-ranks');
  const ranks = await B.page.$$eval('#goal-ranks .ks-goal__rank', (els) => els.map((e) => e.textContent));
  check('K6 ゴールのカードに、ゴールした順の順位', JSON.stringify(ranks) === JSON.stringify(['1位ほすと さん', '2位あお さん', '3位みどり さん']) && JSON.stringify(room.game.places) === '[1,2,3]', ranks);

  // ── H. もう一度あそぶ・今までの遊び方にもどす ──
  await H.page.click('#btn-restart');
  await L.waitScreen(A, 'waiting');
  room = await L.roomOf(code);
  check('H1 待合室にもどっても、あそびかたは道中すごろくのまま', room.status === 'waiting' && room.mode === 'life' && !room.game, room);
  await H.page.click('#roomMode [data-value="theme"]');
  await L.waitVisible(H, '#fieldRoomSquares');
  await H.page.click('#btnStartGame');
  await L.waitScreen(A, 'game');
  room = await L.roomOf(code);
  check('H2 今までの遊び方ではじまる', !room.game.mode && [10, 15, 20].includes(room.game.squares) && !room.game.done, room.game);
  check('H3 盤は番号のマスにもどる（見本・アイコン・場面の名前なし）',
    (await A.page.$$('#board .ks-square')).length === room.game.squares && !(await L.visible(A, '#lifeLegend'))
    && (await A.page.$$('#board .ks-square__icon')).length === 0 && (await A.page.$$('#board .ks-board__label')).length === 0);
  await H.page.click('#btn-roll');
  await L.waitQuestion(A);
  // テーマの名前に「・」が入るもの（得意・チャレンジ）があるので、道中すごろくのマスの名前で終わらないことを見る
  const themeNow = (await L.card(A)).theme;
  check('H4 今までの質問のカードが出る', Object.values(LABEL).every((l) => !themeNow.endsWith('・' + l)) && (await L.text(A, '#btn-next')).includes('話せた！次の人へ'), await L.card(A));
  // ── I. 前の版が作った道中すごろくのゲームは、この版では進めず、ホストの画面が待合室にもどす ──
  await H.page.click('#btnRoomBack');
  await L.waitScreen(A, 'waiting');
  await H.page.click('#roomMode [data-value="life"]');
  await L.roomWhen(code, (r) => r.mode === 'life');
  await H.page.click('#btnStartGame');
  await L.waitScreen(A, 'game');
  await set({ step: 'life-talk', rollNo: 1, turn: 0, q: { kind: 'hanasu', scene: 'ima', idx: 6, n: 1 } });
  room = await L.roomWhen(code, (r) => r.status === 'waiting', 8000);
  check('I1 前の版のゲームは待合室にもどす', room.status === 'waiting' && !room.game, room);
  await L.waitScreen(A, 'waiting');
  await L.waitToast(H, '続けられなくなった');
  check('I2 ホストに理由を知らせる', true);
  await H.page.click('#btnLeave');
  await L.waitScreen(A, 'top');
  check('H5 ルームを閉じる', (await L.roomOf(code)) === null);

  await L.finishAll(server);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
