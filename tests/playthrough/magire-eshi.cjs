// まぎれ絵師を、はじめから終わりまで遊ぶ（ホスト・参加者3人・みんなにみせる画面）
//  A. ホストは進行役（参加者3人）
//    1回目: 1人2筆ずつ描く（描き直し・スキップ）→ 単独最多で見つかる → 逆転当て「当たり」→ まぎれ絵師の勝ち
//    2回目: 1人1分（時間切れ）→ 票が割れて、逃げ切り　3回目: 逆転当て「外れ」→ みんなの勝ち
//    4回目: 投票を締め切る → 答えなしで進む → 終わる
//  B. ホストも遊ぶ（ホストと参加者2人）: 逆転当ては6択。お題をえらべば勝ち、ちがう言葉なら負け → ホストが閉じる
// 勝敗は、apps/magire-eshi/AGENTS.md「勝敗ルール」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('magire-eshi');
const { check, sees, hides, press, scene, room } = L;

// 単独で最多の人がまぎれ絵師なら見つかる。同数・ほかの人・票なしなら逃げ切り
function caught(votes, fake) {
  const n = {};
  Object.values(votes).forEach((v) => { n[v] = (n[v] || 0) + 1; });
  const top = Math.max(0, ...Object.values(n));
  const tops = Object.keys(n).filter((k) => n[k] === top);
  return tops.length === 1 && tops[0] === fake;
}

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const D = await L.newClient('そら', { viewport: { width: 700, height: 800 } });
  const W = await L.newClient('見せる', { viewport: { width: 1280, height: 720 } });
  let code, who, all, g, facil; // who 遊ぶ人の名前→画面、g いまの回（お題・まぎれ絵師・順番・色）、facil ホストは進行役か
  const guests = () => all.filter((c) => c !== H);
  const others = (n) => Object.keys(who).filter((x) => x !== n);

  // お題の言葉が、見えている文字のまとまり（1つの札・「」の中・かっこの前）として出ていないか。
  // 短いお題（うみ・いす など）は、ほかの文の切れ目にたまたま並ぶことがあるので、hides では見ない
  async function secret(clients, label, words, sel = 'body') {
    for (const c of [].concat(clients)) {
      const out = await c.page.evaluate(([s, list]) => {
        const hit = [];
        const walk = document.createTreeWalker(document.querySelector(s), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const t = walk.currentNode.data.trim();
          const p = walk.currentNode.parentElement;
          if (t && !p.closest('script, style') && p.checkVisibility({ visibilityProperty: true })) list.forEach((w) => { if (t === w || t.includes(`「${w}」`) || t.startsWith(w + '（')) hit.push(t.slice(0, 60)); });
        }
        return hit;
      }, [sel, [].concat(words)]);
      check(`${label} [${c.label}]`, out.length === 0, out);
    }
  }
  // 役わりをくばって、全員が確認して、描き始める
  async function deal(name, start, minutes) {
    const before = (await L.roomOf(code)).round || 0;
    await press(H, start);
    g = (await room(code, `${name}: 役わりがくばられる`, (r) => r?.status === 'reveal_role' && r.round === before + 1)).game;
    check(`${name}: 描く順番に、遊ぶ人が1回ずつ入る`, [...g.drawOrder].sort().join() === Object.keys(who).sort().join(), g.drawOrder);
    check(`${name}: 色は人ごとにちがう`, new Set(Object.values(g.colors)).size === g.drawOrder.length);
    await sees(all, `${name}: 準備`, ['準備をしよう', new RegExp(`0/${g.drawOrder.length}人`)]);
    await sees(Object.values(who), `${name}: カードは、まだふせてある`, 'タップして自分のカードを見る');
    await secret(all, `${name}: 見る前に、お題は出ない`, g.topicWord);
    await hides(all, `${name}: 見る前に、まぎれ絵師もカテゴリも出ない`, ['君はまぎれ絵師', 'カテゴリ']);
    for (const [n, c] of Object.entries(who)) {
      await press(c, /タップして自分のカードを見る/, { sel: '#rv-card' });
      if (n === g.fakeArtist) {
        await sees(c, `${name}: まぎれ絵師のカード`, ['君はまぎれ絵師！', `カテゴリ:${g.topicCategory}`], { sel: '#rv-card' });
        await secret(c, `${name}: まぎれ絵師に、お題は出ない`, g.topicWord);
      } else await sees(c, `${name}: お題のカード`, ['あなたへのお題', g.topicWord, `カテゴリ:${g.topicCategory}`], { sel: '#rv-card' });
      check(`${name}: 全員が見るまで描き始められない`, await H.page.isDisabled('#btn-start-drawing'));
      await press(c, /^確認した$/);
    }
    await sees(all, `${name}: 全員が確認`, new RegExp(`${g.drawOrder.length}/${g.drawOrder.length}人`));
    await secret(W, `${name}: みせる画面に、お題は出ない`, g.topicWord);
    await hides(W, `${name}: みせる画面に、役わりもカテゴリも出ない`, ['カテゴリ', '君は']);
    if (facil) await sees(H, `${name}: 進行役のお題とまぎれ絵師は、たたんである`, 'タップで見る');
    else check(`${name}: 遊ぶホストに、お題の折りたたみは出ない`, !((await L.seen(H, '#rv-host-secrets')) || ''));
    if (minutes != null) await H.page.locator('#rv-draw-minutes').selectOption(String(minutes)); // page.selectOption は、折りたたみを全部ひらいてしまう
    if (name === 'A1') await scene('準備', all);
    await press(H, /^描き始める$/);
    await sees(all, `${name}: 描き始める`, `1/${g.drawOrder.length * 2}手番`);
  }
  // 1本の横線を、ほんとうの指の動きで描く。y は絵の中の高さ（600×450）
  async function line(c, y) {
    await c.page.locator('#cv-draw').scrollIntoViewIfNeeded();
    const b = await c.page.locator('#cv-draw').boundingBox();
    const at = (x) => [b.x + b.width * x / 600, b.y + b.height * y / 450];
    await c.page.mouse.move(...at(100));
    await c.page.mouse.down();
    for (const x of [200, 300, 400, 500]) await c.page.mouse.move(...at(x));
    await c.page.mouse.up();
  }
  // 絵の (300, y) あたりが、color の線になっているか（端末ごとの丸めで1〜2ずれる）
  const inked = (c, id, y, color) => c.page.waitForFunction(([i, yy, col]) => {
    const cv = document.getElementById(i);
    const k = cv.width / 600;
    const d = cv.getContext('2d').getImageData(Math.round(300 * k), Math.round((yy - 4) * k), 1, Math.round(9 * k)).data;
    const want = [1, 3, 5].map((s) => parseInt(col.slice(s, s + 2), 16));
    for (let p = 0; p < d.length; p += 4) if (want.every((v, j) => Math.abs(v - d[p + j]) < 6)) return true;
    return false;
  }, [id, y, color], { timeout: 4000 }).then(() => true, () => false);
  const blank = (c, id) => c.page.evaluate((i) => {
    const cv = document.getElementById(i);
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    for (let p = 4; p < d.length; p += 4) if (d[p] !== d[0] || d[p + 1] !== d[1] || d[p + 2] !== d[2] || d[p + 3] !== d[3]) return false;
    return true;
  }, id);
  const canvas = (c) => (c === W ? 'cv-spec' : 'cv-draw');
  // ホストの「そのほかの操作」。もう開いていれば、そのまま
  const menu = async (id) => { if (!(await H.page.evaluate((i) => document.getElementById(i).open, id))) await press(H, /^そのほかの操作$/, { sel: `#${id} summary` }); };
  const skip = async () => {
    await menu('dr-host-menu');
    await press(H, /スキップ/);
  };
  // 2周描く。how(手番) が 'skip' ならホストがとばす
  async function draw(name, how = () => 'skip') {
    const total = g.drawOrder.length * 2;
    for (let t = 0; t < total; t++) {
      const n = g.drawOrder[t % g.drawOrder.length];
      const c = who[n];
      await sees(all, `${name}: ${t + 1}番目に描く人`, [`いま描く人:${n}`, `${t + 1}/${total}手番`]);
      const step = how(t);
      if (step === 'skip') { await skip(); continue; }
      if (step === 'timeout') { await L.rest('PUT', `${L.ROOMS}/${code}/game/turnEndsAt`, Date.now() + 800); continue; }
      const y = 40 + t * 60;
      await sees(c, `${name}: 自分の番`, 'あなたの番！キャンバスに1筆だけ描こう');
      await sees(others(n).map((x) => who[x]), `${name}: ほかの人は待つ`, `${n}さんが描いています`);
      if (t === 0) {
        await line(who[others(n)[0]], 420); // 番でない人が描いても、何も起きない
        await line(c, 420);
        await sees(c, `${name}: 描いたら確かめる`, 'この1筆でいい？');
        await press(c, /^描き直す$/);
        await sees(c, `${name}: 描き直せる`, 'あなたの番！');
      }
      await line(c, y);
      await press(c, /^これでOK$/);
      const drawn = await Promise.all(all.map((x) => inked(x, canvas(x), y, g.colors[n])));
      check(`${name}: ${t + 1}本目が、全員の画面に同じ場所・同じ色で出る`, drawn.every(Boolean), drawn);
      if (t === 0) check(`${name}: 描き直した線と、番でない人の線は残らない`, !(await inked(H, 'cv-draw', 420, g.colors[n])));
      if (t === 2) await scene('お絵かき', all);
    }
    await sees(all, `${name}: 相談タイム`, '相談タイム');
    for (const [n, c] of Object.entries(who)) {
      await sees(c, `${name}: 相談のときの自分の札`, n === g.fakeArtist ? `まぎれ絵師（カテゴリ:${g.topicCategory}）` : `お題「${g.topicWord}」`);
      if (n === g.fakeArtist) await secret(c, `${name}: 相談でも、まぎれ絵師にお題は出ない`, g.topicWord);
    }
    await sees(W, `${name}: みせる画面はカテゴリだけ`, `カテゴリ:${g.topicCategory}`);
    await secret(facil ? [H, W] : [W], `${name}: 共有する画面に、お題は出ない`, g.topicWord);
    await hides(guests(), `${name}: 投票へ進めるのはホストだけ`, '投票へ');
    await press(H, /^投票へ/);
  }
  // votes = { 投票する人: 入れる人 }
  async function vote(name, votes) {
    const n = g.drawOrder.length;
    await sees(all, `${name}: 投票`, `0/${n}人が投票済み`);
    const list = Object.entries(votes);
    for (const [i, [from, to]] of list.entries()) {
      const shown = await who[from].page.$$eval('#vt-btns .mgr-vote-btn', (x) => x.map((b) => b.dataset.nick).sort().join());
      check(`${name}: 投票の候補は、自分のほか全員`, shown === others(from).sort().join(), shown);
      await press(who[from], new RegExp(`^${to}`), { sel: '#vt-btns button' });
      if (i < n - 1) await sees(all, `${name}: 投票した人数`, `${i + 1}/${n}人が投票済み`);
    }
    if (list.length < n) {
      await sees(H, `${name}: 締め切り`, `まだ${n - list.length}人が投票中です`);
      await hides(guests(), `${name}: 締め切れるのはホストだけ`, '投票を締め切って');
      await press(H, /^投票を締め切って結果へ$/);
    }
    await sees(all, `${name}: まぎれ絵師の発表`, [`まぎれ絵師は…${g.fakeArtist}`, '投票結果']);
    for (const m of g.drawOrder) {
      const num = Object.values(votes).filter((v) => v === m).length;
      await sees(all, `${name}: 票の数`, new RegExp(`${m}(まぎれ絵師)?(あなた)?${num}票`), { sel: '.screen.active' });
    }
  }
  async function chance(name) {
    await sees(all, `${name}: 見つかって、逆転当て`, 'まぎれ絵師見つかる！？');
    await hides([who[g.fakeArtist], W], `${name}: 逆転当てのあいだ、まぎれ絵師とみせる画面に、お題のカードは出ない`, `「${g.topicWord}」`);
    await hides(all, `${name}: 決まるまで、次へは進めない`, '次のラウンドへ');
  }
  async function verdict(name, title, sub, answer) {
    await sees(all, `${name}: 結果`, [title, sub, `お題「${g.topicWord}」`, ...(answer ? [`${g.fakeArtist}さんの答え「${answer}」`] : [])]);
    await hides(guests(), `${name}: 次へ進めるのはホストだけ`, ['次のラウンドへ', 'そのほかの操作']);
  }
  const toFake = () => { const [x, y] = others(g.fakeArtist); return { [x]: g.fakeArtist, [y]: g.fakeArtist, [g.fakeArtist]: x }; };

  // ── A. 待合室 ──
  code = await L.createRoom(H, 'ほすと');
  let h = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await sees(H, 'A: あと1人とわかる', ['ホストのほかに3人以上で始められます。あと1人必要です', code]);
  check('A: 人数が足りないと始められない', await H.page.isDisabled('#btn-start'));
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#spectate-code', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await L.joinRoom(D, 'そら', code);
  await press(D, /退出/);
  await sees([H, A, B, W], 'A: 退出した人は一覧から消える', '遊ぶ人2人');
  await L.joinRoom(D, 'そら', code);
  all = [H, A, B, D, W];
  who = { あお: A, みみ: B, そら: D };
  facil = true;
  await sees(all, 'A: 待合室に、進行役と遊ぶ人3人', ['遊ぶ人3人', h, '進行役', 'あお', 'みみ', 'そら']);
  await hides(guests(), 'A: 始めるのはホストだけ', 'ゲームを始める');
  await scene('待合室', all);

  // ── A1. 見つかる → 逆転当て「当たり」 ──
  await deal('A1', /^ゲームを始める$/);
  await draw('A1', (t) => (t === 4 ? 'skip' : 'draw'));
  await scene('相談', all.filter((c) => c !== W));
  let votes = toFake();
  check('A1: 期待は「見つかる」', caught(votes, g.fakeArtist));
  await vote('A1', votes);
  await chance('A1');
  await sees(H, 'A1: ホストのお題は、たたんである', 'お題（タップで見る）');
  await secret(H, 'A1: ホストの画面にも、お題は出ない', g.topicWord);
  let F = who[g.fakeArtist];
  await press(F, /^答える$/);
  await sees(F, 'A1: 空では答えられない', 'お題だと思う言葉を入力してください');
  await scene('逆転当て', all);
  await F.page.fill('#rs-guess-input', 'たぶんこれ');
  await press(F, /^答える$/);
  await sees(all, 'A1: 答えが全員に出る', `${g.fakeArtist}さんの答え「たぶんこれ」`);
  await sees(guests(), 'A1: 判定を待つ', 'ホストが判定しています');
  await hides(guests(), 'A1: 判定はホストだけ', '外れ');
  await press(H, /^当たり$/);
  await verdict('A1', 'まぎれ絵師の勝ち！', 'お題を当てた（逆転成功）', 'たぶんこれ');
  await scene('結果', all);

  // ── A2. 時間切れ → 票が割れる ──
  const used = [g.topicWord];
  await deal('A2', /^次のラウンドへ/, 1);
  check('A2: お題は前の回とちがう', !used.includes(g.topicWord), g.topicWord);
  used.push(g.topicWord);
  for (const c of all) check(`A2: 前の絵が残らない [${c.label}]`, await blank(c, canvas(c)));
  await sees(all, 'A2: 残り時間', /この人の残り時間0(1:00|0:5\d)/);
  await draw('A2', (t) => (t === 1 ? 'timeout' : t === 3 ? 'draw' : 'skip'));
  const [p, q, s] = g.drawOrder;
  votes = { [p]: q, [q]: s, [s]: p };
  check('A2: 期待は「逃げ切り」', !caught(votes, g.fakeArtist));
  await vote('A2', votes);
  await verdict('A2', 'まぎれ絵師の勝ち！', '投票では捕まらなかった（逃げ切り成功）');
  await hides(all, 'A2: 前の回の答えは残らない', ['たぶんこれ', '逆転のチャンス']);

  // ── A3. 逆転当て「外れ」 ──
  await deal('A3', /^次のラウンドへ/);
  check('A3: 前の回の時間が引き継がれる', (await room(code, 'A3: 1分のまま', (r) => r.game.turnMinutes === 1)).drawMinutes === 1);
  await draw('A3');
  await vote('A3', toFake());
  await chance('A3');
  F = who[g.fakeArtist];
  check('A3: 答えの欄は空から', (await F.page.inputValue('#rs-guess-input')) === '');
  await F.page.fill('#rs-guess-input', 'これかな');
  await press(F, /^答える$/);
  await press(H, /^外れ$/);
  await verdict('A3', 'みんなの勝ち！', 'お題も守りきった', 'これかな');

  // ── A4. 締め切り → 答えなしで進む → 終わる ──
  await deal('A4', /^次のラウンドへ/, 0);
  await hides(all, 'A4: 制限なしにもどせる', '残り時間');
  await draw('A4');
  await vote('A4', { [others(g.fakeArtist)[0]]: g.fakeArtist });
  await chance('A4');
  await press(H, /^答えなしで進む（みんなの勝ち）$/);
  await verdict('A4', 'みんなの勝ち！', '逆転当ての答えはなし');
  await menu('rs-host-menu');
  await press(H, /終わる/, { sel: '#btn-finish' });
  await sees(all, 'A4: おしまい', ['おしまい！', '遊んでくれてありがとう']);
  await press(A, /^退出する$/, { sel: '#screen-done button' });
  await sees(A, 'A4: 参加者がトップへもどる', ['ルームを作る', 'ルームに参加する']);
  await press(H, /^退出する$/, { sel: '#screen-done button' });
  await room(code, 'A4: ホストがもどると、ルームは消える', (r) => r === null);
  await sees(W, 'A4: みせる画面は「おしまい」のまま', 'おしまい！');

  // ── B. ホストも遊ぶ ──
  code = await L.createRoom(H, 'ほすと');
  h = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await L.open(W, '?watch=' + code);
  all = [H, A, B, W];
  who = { [h]: H, あお: A, みみ: B };
  facil = false;
  await H.page.click('label.mgr-check');
  await sees([H, A, B, W], 'B: ホストも入れて3人', '3人');
  await hides(all, 'B: 進行役の札は消える', '進行役');
  for (const [name, win] of [['B1', true], ['B2', false]]) {
    await deal(name, win ? /^ゲームを始める$/ : /^次のラウンドへ/);
    await draw(name, (t) => (win && t < 3 ? 'draw' : 'skip'));
    await vote(name, toFake());
    await chance(name);
    F = who[g.fakeArtist];
    const words = await F.page.$$eval('.mgr-choice-btn__num + span', (x) => x.map((e) => e.textContent));
    check(`${name}: 6択の中に、お題が1つだけ`, words.length === 6 && new Set(words).size === 6 && words.includes(g.topicWord), words);
    await secret(all.filter((c) => c !== F), `${name}: 選択肢は、まぎれ絵師だけ`, words.filter((w) => w !== g.topicWord));
    await hides(all.filter((c) => c !== F), `${name}: 6択の案内も、まぎれ絵師だけ`, 'お題はどれかな');
    await secret(W, `${name}: みせる画面に、お題は出ない`, g.topicWord);
    if (win) await scene('6択', all);
    const answer = win ? g.topicWord : words.find((w) => w !== g.topicWord);
    await press(F, new RegExp(`^.${answer}$`), { sel: '.mgr-choice-btn' });
    await verdict(name, win ? 'まぎれ絵師の勝ち！' : 'みんなの勝ち！', win ? '逆転成功' : 'お題も守りきった', answer);
    await hides(all, `${name}: ホストの判定は出ない`, 'ホストが判定しています');
  }
  await menu('rs-host-menu');
  await press(H, /終わる/, { sel: '#btn-finish' });
  await sees(all, 'B: おしまい', 'おしまい！');
  await press(H, /^退出する$/, { sel: '#screen-done button' });
  await room(code, 'B: ルームは消える', (r) => r === null);

  // ── C. 待合室でホストが閉じる ──
  code = await L.createRoom(H, 'ほすと');
  await L.joinRoom(A, 'あお', code);
  await L.open(W, '?watch=' + code);
  await sees([H, A, W], 'C: 次のルームは、進行役から', ['遊ぶ人1人', '進行役']);
  await press(H, /退出/);
  await room(code, 'C: ルームは消える', (r) => r === null);
  await sees(A, 'C: 残った人はトップへ', ['ルームを作る', 'ルームに参加する']);
  await sees(W, 'C: みせる画面にも知らせる', 'このルームは終了しました');
});
