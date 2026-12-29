// もじそろえゲームを、はじめから終わりまで遊ぶ（ホスト・参加者2人・途中から来る1人）
//  A. 待合室 → 4ラウンド（引く・捨てる・捨て札から取る・並べかえ・あがりの差し戻しと確定・番の人の退出・回数切れ・山切れ）
//     → ここで終わる → もう一度（配られたままの札）→ 途中で終わる → 解散
//  B. ホストが進行だけの回（通信が切れた番の人・最後の番の人の退出・遊ぶ人がいなくなる）
//  C. 通信が切れた人を、ホストが外して続ける（番の途中・ラウンドの合間）。同じ名前で入り直すと、あがった回数はそのまま
// 手もと・番・残り・捨て札・回数は、apps/moji-soroe/AGENTS.md「ゲームルール」から、この検査の中で別に計算してくらべる。
// 起きてほしい場面を順に出すため、抽選で決まる札の並びだけを配りなおす。長い途中は、全員が「引いた札をそのまま捨てた」ものとして進める
const L = require('./lib.cjs')('moji-soroe');
const { check, sees, hides, press, scene, room } = L;

// 清音45を2まいずつ、濁音・半濁音25と小さい文字・のばし棒5を1まいずつ（「を」はない）
const SEION = [...'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん'];
const TILES = [...SEION, ...SEION, ...'がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ', ...'ゃゅょっー'];
const kana = (ids) => ids.map((i) => TILES[i]).join('');
// はじめの並びだけを決めた120まい
function stack(text) {
  const used = new Set();
  const top = [...text.replace(/\s/g, '')].map((ch) => { const i = TILES.findIndex((t, k) => t === ch && !used.has(k)); used.add(i); return i; });
  return [...top, ...TILES.map((_, i) => i).filter((i) => !used.has(i))];
}
const esc = (s) => String(s).replace(/\s+/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 1つのルームの進みぐあい。画面を操作しながら同じことをここで計算し、look() で全員の画面とくらべる
function table(code, who, watch = []) {
  const g = { names: Object.keys(who), wins: {}, history: [], round: 0, off: [] }; // off: 通信が切れていて、画面が進まない人
  const all = () => [...g.names.filter((n) => !g.off.includes(n)).map((n) => who[n]), ...watch];
  const next = (n) => g.names[(g.names.indexOf(n) + 1) % g.names.length];
  const tile = (n, i) => press(who[n], null, { sel: `#game-my .ms-hand .ms-tile[data-index="${i}"]` });
  // ラウンドの始まり: 席の順に7まいずつ。先手は、ラウンドごとに席の順で1人ずつずれる
  g.deal = async (text) => {
    g.round += 1;
    const m = (await room(code, `${g.round}回目: 配られる`, (r) => r.match?.round === g.round && r.match.phase === 'turn' && r.match.hands)).match;
    check(`${g.round}回目: 札は120まい`, [...m.deck].sort((a, b) => a - b).join() === TILES.map((_, i) => i).join());
    g.deck = text ? stack(text) : m.deck;
    g.hands = Object.fromEntries(g.names.map((n, i) => [n, g.deck.slice(i * 7, i * 7 + 7)]));
    Object.assign(g, { pos: g.names.length * 7, left: 120 - g.names.length * 7, discards: [], turn: g.names[(g.round - 1) % g.names.length], step: 'draw', end: null });
    if (text) await L.rest('PATCH', `${L.ROOMS}/${code}/match`, { deck: g.deck, hands: g.hands });
    await g.look(`${g.round}回目 配る`);
  };
  g.look = async (when) => {
    const row = (n) => new RegExp(esc(n) + '(ホスト)?(あなた)?あがり' + (g.wins[n] || 0) + '回' + (g.turn !== n ? `手もと${g.hands[n].length}枚` : g.step === 'draw' ? '引く番' : '捨てる番'));
    await sees(all(), `${when}: みんなの番と枚数`, g.names.map(row), { sel: '#game-members' });
    await Promise.all(all().map((c) => sees(c, `${when}: 番・残り・捨て札`, new RegExp('^' + esc(`ラウンド${g.round}${who[g.turn] === c ? 'あなた' : g.turn + 'さん'}の番だよ山の残り${120 - g.pos}枚${g.left ? `あと${g.left}回、文字を取れるよ` : 'これが最後の番だよ'}捨てられた文字${kana(g.discards) || 'まだないよ'}`) + '$'), { sel: '#game-board' })));
    for (const n of g.names.filter((x) => !g.off.includes(x))) {
      const h = kana(g.hands[n]);
      const cut = [[0, 2], [2, 5], [5, 8]].map(([a, b]) => `${b - a}文字` + h.slice(a, b).padEnd(b - a, '・')).join('');
      await sees(who[n], `${when}: 自分の手もと ${n}`, `あなたの手もと（${h.length}枚）${h}${cut}`, { sel: '#game-my' });
      const mine = g.turn === n;
      await hides(who[n], `${when}: 番でない操作は出ない ${n}`, [...(mine && g.step === 'draw' ? [] : ['山から1枚引く', '取れる文字']), ...(mine && g.step === 'discard' ? [] : ['あがる', '捨てる文字を選んでね', 'を捨てる'])], { sel: '#game-my' });
      if (mine && g.step === 'draw') await sees(who[n], `${when}: 取れるのは新しい順に3まいまで`, '取れる文字（新しい順に3枚まで）' + (g.discards.length ? g.discards.slice(-3).reverse().map((id, i) => '①②③'[i] + TILES[id]).join('') + 'タイルは' : '捨てられた文字はまだないよ'), { sel: '#game-my' });
    }
  };
  g.draw = async () => {
    const n = g.turn;
    await press(who[n], /^山から1枚引く$/);
    g.hands[n].push(g.deck[g.pos]); g.pos += 1; g.left -= 1; g.step = 'discard';
    await g.look(`${g.round}回目 ${n}が引く`);
  };
  // 新しい順で k まいめ（1〜3）の捨て札を取る
  g.take = async (k) => {
    const n = g.turn;
    const id = g.discards[g.discards.length - k];
    await press(who[n], null, { sel: '.ms-pick__tile', nth: k - 1 });
    await press(who[n], new RegExp(`^「${TILES[id]}」を取る$`));
    g.discards.splice(g.discards.length - k, 1);
    g.hands[n].push(id); g.left -= 1; g.step = 'discard';
    await g.look(`${g.round}回目 ${n}が捨て札を取る`);
  };
  g.discard = async (i, { doubt } = {}) => {
    const n = g.turn;
    const [ch, c] = [TILES[g.hands[n][i]], who[n]];
    await tile(n, i);
    await press(c, new RegExp(`^「${ch}」を捨てる$`));
    if (doubt) { await press(c, /^やめる（まだ考える）$/); await press(c, new RegExp(`^「${ch}」を捨てる$`)); }
    await sees(c, '捨てる前に確かめる', `「${ch}」を捨てて、次の人に回す？`, { sel: '#game-my' });
    await press(c, /^捨てて、次の人へ$/);
    g.discards.push(...g.hands[n].splice(i, 1));
    g.turn = next(n); g.step = 'draw';
    if (g.left && g.pos < 120) await g.look(`${g.round}回目 ${n}が捨てる`); else g.end = g.pos >= 120 ? '山がなくなったよ' : '決めた回数が終わったよ';
  };
  // 並べかえ（入れかえではなく、間がつまる）。finger なら引っぱる、そうでなければ2回タップ
  g.move = async (n, from, to, { finger } = {}) => {
    if (finger) {
      const at = async (i) => { const l = who[n].page.locator(`#game-my .ms-hand .ms-tile[data-index="${i}"]`); await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const [a, b] = [await at(from), await at(to)];
      await who[n].page.mouse.move(...a); await who[n].page.mouse.down(); await who[n].page.mouse.move(...b, { steps: 8 }); await who[n].page.mouse.up();
    } else { await tile(n, from); await tile(n, to); }
    const [t] = g.hands[n].splice(from, 1);
    g.hands[n].splice(to, 0, t);
    await room(code, `${n}の並べかえが届く`, (r) => r.match.hands[n].join() === g.hands[n].join());
    await g.look(`${g.round}回目 ${n}が並べかえる`);
  };
  g.words = (n) => [[0, 2], [2, 5], [5, 8]].map(([a, b]) => kana(g.hands[n].slice(a, b)));
  g.claim = async () => {
    const n = g.turn;
    await press(who[n], /^あがる$/);
    await sees(all(), `${n}のあがり宣言`, [`${n}さんの言葉${g.words(n).join('')}3つとも言葉になっているかな？`], { sel: '#game-my' });
    await sees(all(), `${n}があがり宣言中`, [`${n}さんが「あがり」！`, 'あがり宣言中'], { sel: '#screen-game' });
  };
  g.settled = async (what, ban) => {
    await sees(all(), `${g.round}回目: 結果`, what, { sel: '#game-my' });
    await sees(all(), `${g.round}回目: あがりの回数`, g.names.map((n) => new RegExp(esc(n) + '(ホスト)?(あなた)?あがり' + (g.wins[n] || 0) + '回')), { sel: '#game-members' });
    await hides(ban, `${g.round}回目: 進めるボタンはホストだけ`, [/次のラウンド(?!」|で)/, 'ここで終わる'], { sel: '#game-my' });
  };
  g.won = async (n, ban) => {
    const words = g.words(n);
    g.wins[n] = (g.wins[n] || 0) + 1;
    g.history.push(`ラウンド${g.round}${n}さん:${words.join('・')}`);
    await sees(who[n], `${g.round}回目: あがった人`, 'あがり！やったね' + words.join(''), { sel: '#game-my' });
    await sees(all().filter((c) => c !== who[n]), `${g.round}回目: ほかの人`, `${n}さんのあがり！` + words.join(''), { sel: '#game-my' });
    await g.settled('このラウンドは終わったよ', ban);
  };
  // 山がなくなるまで進めて、引き分けにする
  g.runOut = async (ban) => {
    await g.skip(g.left - 1);
    await g.draw();
    await g.discard(7);
    await g.settled(['山がなくなったよ', 'このラウンドは引き分け'], ban);
    await L.sleep(650); // 結果が出た直後の押しまちがいよけ（0.6秒）を待つ
  };
  // 全員が、引いた札をそのまま捨てたことにして、k 回ぶん進める
  g.skip = async (k) => {
    g.discards = g.deck.slice(g.pos, g.pos + k);
    g.pos += k; g.left -= k;
    g.turn = g.names[(g.names.indexOf(g.turn) + k) % g.names.length];
    await L.rest('PATCH', `${L.ROOMS}/${code}/match`, { pos: g.pos, discards: g.discards, turnsRemaining: g.left, turn: g.turn, turnSerial: k });
    await g.look(`${g.round}回目 終わりが近い`);
  };
  // 抜けた人の番なら、次の人へ
  g.drop = (n) => {
    if (g.turn === n) { g.turn = next(n); g.step = 'draw'; }
    g.names.splice(g.names.indexOf(n), 1);
    delete g.hands[n];
  };
  g.leave = async (n) => {
    g.drop(n); delete g.wins[n];
    await press(who[n], /^退出する$/);
    await sees(who[n], `${n}は退出できる`, 'ルームに参加する');
  };
  // まとめ。away は、ホストが外したままの人（残しておいた回数で並ぶ）
  g.final = (away = []) => {
    const names = [...g.names, ...away];
    const max = Math.max(...names.map((n) => g.wins[n] || 0));
    return [max ? 'いちばん多くあがったのは' + names.filter((n) => g.wins[n] === max).join('さん、') + 'さん！' : 'おつかれさま！',
      ...names.map((n) => new RegExp(esc(n) + `(あなた)?あがり${g.wins[n] || 0}回`)), ...(g.history.length ? ['できた言葉' + g.history.join('')] : [])];
  };
  return g;
}

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 812 } });
  const knock = async (c, name, code) => { // 入れないとわかっているときに、参加を押す
    await L.open(c, '?room=' + code);
    await c.page.fill('#top-guest-nickname', name);
    await press(c, /^参加する$/);
  };
  // 画面は開いたまま、通信だけが切れる・つながる
  const online = (c, on) => c.page.evaluate((x) => firebase.database()[x ? 'goOnline' : 'goOffline'](), on);
  // ホストへの確認の窓: 出た文をためて、answer の順に答える（なければ「はい」）。関数なら、窓を開いたままそれを待って「はい」
  const asked = []; const answer = [];
  H.page.removeAllListeners('dialog');
  H.page.on('dialog', async (d) => {
    H.askedAt = Date.now(); asked.push(d.message());
    const a = answer.length ? answer.shift() : true;
    if (typeof a === 'function') await a();
    await (a ? d.accept() : d.dismiss());
  });

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await sees(H, '1人のあいだは、あと1人とわかる', [code, 'あと1人くると始められるよ']);
  check('1人では始められない', await H.page.isDisabled('#btn-start'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await sees([H, A, B], '待合室に3人が並ぶ', [host + 'ホスト', 'あお', 'みみ'], { sel: '#lobby-list' });
  await hides([A, B], '始める・設定はホストだけ', [/始める(?!の)/, '自分もプレイヤーとして参加する']);
  await scene('待合室', [H, A, B]);

  // ── A-1. 引く・捨てる・取る・並べかえ・差し戻し・あがり ──
  await press(H, /^始める$/);
  const who = { [host]: H, あお: A, みみ: B, そら: C };
  const g = table(code, who);
  g.names = [host, 'あお', 'みみ'];
  await g.deal('そらりんごさく こたぬきすいか まみむめもやゆ ね む め');
  await g.draw();
  await scene('引いたところ', [H, A, B]);
  await g.discard(7, { doubt: true });
  await g.move('みみ', 0, 4, { finger: true }); // 番でない人も並べかえられる
  await g.draw();
  await g.discard(7);
  await g.take(2);
  await g.discard(7); // 取った札を、同じ番で捨てなおす
  await g.draw();
  await g.discard(0);
  await scene('捨て札を取るところ', [H, A, B]);
  await g.take(2);
  await g.claim();
  await hides([A, B], '確定と差し戻しは、ホストだけ', [/OK！あがり(?!」)/, 'ちがうみたい（つづける）']);
  await scene('あがり宣言', [H, A, B]);
  await press(H, /^ちがうみたい（つづける）$/);
  await g.look('差し戻し');
  await g.move('あお', 7, 0);
  await g.claim();
  check('並べかえた3つの言葉', g.words('あお').join() === 'ねこ,たぬき,すいか', g.words('あお'));
  // 「OK！あがり」を二重に押した2回目が、結果と入れかわりに出る「次のラウンド」に当たっても、先へは進まない
  await H.page.evaluate(() => {
    const t = setInterval(() => {
      const b = [...document.querySelectorAll('#game-my button')].find((x) => /次のラウンド/.test(x.textContent));
      if (b) { clearInterval(t); window.__again = true; b.click(); }
    }, 10);
  });
  await press(H, /^OK！あがり$/);
  await g.won('あお', [A, B]);
  check('二重に押しても、結果にとどまる', await H.page.evaluate(() => window.__again) && (await L.roomOf(code)).match.phase === 'settled');
  await scene('あがり', [H, A, B]);

  // ── A-2. 合間に画面を閉じた人が、同じ名前で自分の席に戻る（あがった回数はそのまま） ──
  await A.page.evaluate(() => sessionStorage.clear()); // 読み直しではなく、タブを閉じた人にする
  await A.page.goto('about:blank');
  await room(code, '画面を閉じても、席は残る', (r) => !r.players.あお && r.match.members.あお);
  await knock(A, 'あお', code);
  await sees(A, '合間に、同じ名前で戻れる', 'ホストが「次のラウンド」を押すのを待ってるよ');
  await room(code, '戻っても、席は増えない', (r) => r.players.あお && Object.keys(r.match.members).length === 3 && r.match.wins.あお === 1);

  // ── A-3. 合間に1人来る。番の人・あがり宣言中の人が抜けても進む ──
  await L.joinRoom(C, 'そら', code);
  await sees(C, '合間に来た人は、次から', 'ホストが「次のラウンド」を押すのを待ってるよ');
  g.names.push('そら');
  await press(H, /^次のラウンド$/);
  await g.deal('うみひつじさか かきくけこさし せそたちつてと なすとけいたま ぬ ね ご');
  await g.draw();
  await g.discard(7);
  await g.draw();
  await g.leave('みみ');
  await g.look('番の人が退出');
  await knock(B, 'みみ', code);
  await sees(B, 'ラウンドの途中は、終わったら入れるとわかる', 'いまのラウンドが終わったら入れるよ');
  await g.draw();
  await g.claim();
  await g.leave('そら');
  await g.look('宣言した人が退出');
  await g.draw();
  await g.move(host, 7, 5);
  await g.claim();
  await press(H, /^OK！あがり$/);
  await g.won(host, [A]);
  await L.sleep(650); // 結果が出た直後の押しまちがいよけ（0.6秒）を待つ

  // ── A-4. 取れる回数が終わる（捨て札を取ったぶん、山が残る）──
  await press(H, /^次のラウンド$/);
  await g.deal('あいうえおかき くけこさしすせ');
  await g.skip(104);
  await scene('捨て札がいっぱい', [H, A]);
  await g.draw();
  await g.discard(0);
  await g.take(3);
  await g.discard(2);
  await g.settled(['決めた回数が終わったよ', 'このラウンドは引き分け'], [A]);
  check('回数切れ', g.end === '決めた回数が終わったよ' && 120 - g.pos === 1);
  await L.sleep(650);

  // ── A-5. 山がなくなる。最後の番でも、あがりを宣言できる ──
  await press(H, /^次のラウンド$/);
  await g.deal('あいうえおかき くけこさしすせ');
  await g.skip(105);
  await g.draw();
  await g.claim();
  await press(H, /^ちがうみたい（つづける）$/);
  await g.look('最後の番の差し戻し');
  await g.discard(7);
  await g.settled(['山がなくなったよ', 'このラウンドは引き分け'], [A]);
  await L.sleep(650);

  // ── A. まとめ → もう一度 → 途中で終わる ──
  await press(H, /^ここで終わる$/);
  await sees([H, A], 'まとめ: 回数・できた言葉', g.final(), { sel: '#result-main' });
  await hides(A, 'まとめ: もう一度はホストだけ', ['もう一度', 'トップへ戻る']);
  await scene('まとめ', [H, A]);
  await press(B, /^参加する$/);
  await sees(B, 'まとめ中に来た人は、もう一度を待つ', ['ホストが「もう一度」を押すと、あなたも参加できるよ', ...g.final()]);
  await press(H, /^もう一度$/);
  const g2 = table(code, who);
  g2.names = [host, 'あお', 'みみ'];
  await g2.deal();
  await g2.draw();
  await g2.discard(3);
  await g2.take(1);
  await hides([A, B], '途中で終わるは、ホストだけ', ['途中で終わる', 'そのほかの操作']);
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await sees([H, A, B], '途中で終わる: あがりは0回', g2.final(), { sel: '#result-main' });
  await hides([H, A, B], 'もう一度のあとに、前の言葉は残らない', ['できた言葉', 'たぬき', 'いちばん多く']);
  await press(H, /^トップへ戻る$/);
  await room(code, 'ホストが戻ると、ルームは消える', (r) => r === null);
  await sees([A, B], '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームを作る']);

  // ── B. ホストは進行だけ ──
  const code2 = await L.createRoom(H, 'しんこ');
  const host2 = (await L.roomOf(code2)).host;
  await press(H, null, { sel: '.ms-check' });
  await L.joinRoom(A, 'あお', code2);
  await sees(H, 'B 進行役は人数に入らない', ['遊ぶ人1人', 'あと1人くると始められるよ', '進行役']);
  await L.joinRoom(B, 'みみ', code2);
  await press(H, /^始める$/);
  const b = table(code2, { あお: A, みみ: B, そら: C }, [H]);
  b.names = ['あお', 'みみ'];
  await b.deal('あかいりんごの しろいうさぎさ む ま');
  await sees(H, 'B 進行役の案内', /^あおさんの番だよ。あなたは進行役として見守ろう$/, { sel: '#game-my' });
  await sees([H, A, B], 'B 進行役の札', new RegExp(esc(host2) + 'ホスト進行役'), { sel: '#game-members' });
  await b.draw();
  await scene('B 進行だけ', [H, A, B]);
  await A.page.goto('about:blank'); // 番のあおのタブが閉じた
  await sees(H, 'B 切れた人を待っていることと、進め方がわかる', /あおさんを待ってるよ（通信が切れています）。戻ってこないときは、「待たずに進む」で、このラウンドを引き分けにできるよ待たずに進む$/, { sel: '#game-my' });
  await sees([H, B], 'B 切れた人がわかる', '捨てる番通信が切れています', { sel: '#game-members' });
  await hides(H, 'B 「途中で終わる」は、たたんだまま', 'いまのラウンドはなしになるよ');
  await hides(B, 'B 参加者には、案内もボタンも出ない', ['待ってるよ（通信が切れています）', '待たずに進む']);
  await knock(C, 'あお', code2);
  await sees(C, 'B 切れた人を待つあいだは、入れないとわかる', 'いまは入れないよ。ホストに伝えてね');
  // 外すと、遊ぶ人が1人だけになる。外さずに引き分けにして、戻ったら、そのまま次のラウンドを始められるようにする
  const draws = await L.stats(H, 'finish');
  await press(H, /^待たずに進む$/);
  check('B 1人だけになるときは、引き分けになると確かめる', asked.at(-1) === 'あおさんを待たずに進む？\n遊ぶ人が1人だけになるので、いまのラウンドは引き分けで終わるよ。あおさんが戻ったら、次のラウンドを始められるよ（あがった回数はそのまま）', asked.at(-1));
  await sees([H, B], 'B 引き分けになる', ['人が足りなくなったよ', 'このラウンドは引き分け'], { sel: '#game-my' });
  await room(code2, 'B 切れた人は、外れない', (r) => r.match.phase === 'settled' && r.match.members.あお && !r.match.awayWins);
  check('B 利用回数: 引き分けにしたホストが、1回だけ数える', await L.waitStats(H, 'finish', draws + 1));
  await L.sleep(650); // 結果が出た直後の押しまちがいよけ（0.6秒）を待つ
  await press(H, /^次のラウンド$/);
  await L.waitToast(H, '遊ぶ人が2人以上つながっていないと、次のラウンドは始められないよ').catch(() => check('B 足りないとわかる', false));
  await L.open(A); // 同じタブで開き直した
  await sees(A, 'B 戻ると、自分の席から続けられる', ['人が足りなくなったよ', 'ホストが「次のラウンド」を押すのを待ってるよ'], { sel: '#game-my' });
  const askedB = asked.length;
  await press(H, /^次のラウンド$/);
  await b.deal('あかいりんごの しろいうさぎさ');
  check('B 戻っていれば、たずねない', asked.length === askedB, asked.at(-1));
  // いる人がだれもいなくなったら、進めようがないので、終え方を案内する
  await A.page.goto('about:blank');
  await online(B, false);
  await sees(H, 'B だれもいないときは、終え方がわかる', ['みみさんを待ってるよ（通信が切れています）。戻ってこないときは、下の「そのほかの操作」の「途中で終わる」で終われるよ', 'いまのラウンドはなしになるよ']);
  await hides(H, 'B だれもいないときは、待たずに進めない', '待たずに進む');
  await online(B, true);
  await room(code2, 'B つながると、席に戻る', (r) => r.players.みみ && r.match.members.みみ);
  await press(H, /^途中で終わる$/);
  await press(H, /^もう一度$/);
  await sees(H, 'B 1人ではもう一度できない', '遊ぶ人が2人以上つながっていないと、もう一度はできないよ');
  await L.joinRoom(C, 'そら', code2);
  await press(H, /^もう一度$/);
  b.names = ['みみ', 'そら']; b.round = 0;
  await b.deal('あかいりんごの しろいうさぎさ');
  await b.skip(105);
  await b.draw();
  await b.leave('そら');
  await b.settled(['山がなくなったよ', 'このラウンドは引き分け'], [B]);
  await L.sleep(650);
  await press(H, /^次のラウンド$/);
  await sees(H, 'B 1人では次のラウンドに進めない', '遊ぶ人が2人以上つながっていないと、次のラウンドは始められないよ');
  await b.leave('みみ');
  await sees(H, 'B 遊ぶ人がいなくなったら、まとめへ', '結果がないよ', { sel: '#result-main' });
  await press(H, /^トップへ戻る$/);
  await room(code2, 'B ルームは消える', (r) => r === null);

  // ── C. 通信が切れた人を、ホストが外して続ける ──
  const code3 = await L.createRoom(H, 'ほすと');
  const host3 = (await L.roomOf(code3)).host;
  for (const [c, name] of [[A, 'あお'], [B, 'みみ'], [C, 'そら']]) await L.joinRoom(c, name, code3);
  await press(H, /^始める$/);
  const c = table(code3, { [host3]: H, あお: A, みみ: B, そら: C });
  const gone = (names) => room(code3, `C ${names.join('・')}の通信が切れる`, (r) => names.every((n) => !r.players[n] && r.match.members[n]));
  const kept = (n) => c.wins[n] || 0;
  let from = asked.length; // 確認の窓が出た数。見るたびに、ふえた分だけを見る
  const newAsks = () => { const x = asked.slice(from); from = asked.length; return x.join('／'); };
  const lost = '通信が切れているあいだに、ゲームが先に進んだよ。名前とコードは入っているので、ラウンドの合間に「参加する」を押してね。';
  // 外れた人が戻ると、名前とコードの入った参加画面が開く（stay: 知らせが、しばらくたっても残っているかも見る）
  const outed = async (c, name, code, why, { msg = lost, stay } = {}) => {
    await sees(c, why, [msg, '参加する'], { sel: '#screen-guest-join' });
    const [n, k] = await c.page.evaluate(() => ['top-guest-nickname', 'top-guest-code'].map((id) => document.getElementById(id).value));
    check(`${why}: 名前とコードが入っている`, n === name && k === code, [n, k]);
    if (stay) { await L.sleep(3300); await sees(c, `${why}: 知らせが残っている`, msg, { sel: '#screen-guest-join' }); }
  };
  const back = 'は、ラウンドの合間に、同じ名前で入り直せるよ（あがった回数はそのまま）';
  await c.deal('あいうえおかき くけこさしすせ そたちつてとな にぬねのはひふ');
  // 前のラウンドまでに、あがっていたことにする
  Object.assign(c.wins, { [host3]: 1, あお: 2, みみ: 3 });
  await L.rest('PUT', `${L.ROOMS}/${code3}/match/wins`, { ...c.wins, そら: 0 });
  // ホスト本人の通信が切れたときは、自分を外すボタンは出ない
  await online(H, false);
  await sees(H, 'C ホスト本人が切れたとき', `${host3}さんを待ってるよ（通信が切れています）。戻ってこないときは、下の「そのほかの操作」の「途中で終わる」で終われるよ`, { sel: '#game-my' });
  await hides(H, 'C ホスト本人は外せない', '待たずに進む');
  await online(H, true);
  await room(code3, 'C ホストが戻る', (r) => r.hostConnected === true && r.players[host3]);
  await c.draw();
  await c.discard(7);

  // C-1. 番の人の通信が切れて、ラウンドが止まる
  await online(A, false); c.off = ['あお'];
  await gone(['あお']);
  await sees(H, 'C 番の人が切れたら、待たずに進める', /あおさんを待ってるよ（通信が切れています）。戻ってこないときは、「待たずに進む」で、いる人だけで続けられるよ待たずに進む$/, { sel: '#game-my' });
  await hides([B, C], 'C 参加者には、案内もボタンも出ない', ['待ってるよ（通信が切れています）', '待たずに進む']);
  await scene('C 番の人が切れた', [H, B]);
  answer.push(false);
  await press(H, /^待たずに進む$/);
  let ask = newAsks();
  check('C 進める前に、確かめる', ask === `あおさんを待たずに進む？\nいまのラウンドは、いる人だけで続けるよ。あおさん${back}`, ask);
  await L.sleep(400);
  await room(code3, 'C 「いいえ」なら、そのまま待つ', (r) => r.match.turn === 'あお' && r.match.members.あお && r.match.hands.あお.length === 7);
  // 確かめているあいだに戻った人は、「はい」でも外さない
  answer.push(async () => { await online(A, true); await room(code3, 'C 確かめているあいだに、あおが戻る', (r) => !!r.players.あお); });
  await press(H, /^待たずに進む$/);
  await L.waitToast(H, 'あおさんが戻ってきたよ').catch(() => check('C 戻ってきたとわかる', false));
  c.off = [];
  await room(code3, 'C 戻った人は、外れない', (r) => r.match.turn === 'あお' && r.match.members.あお && r.match.wins.あお === 2 && !r.match.awayWins);
  await c.look('C 戻ってきた');
  await c.draw();
  await online(A, false); c.off = ['あお'];
  await gone(['あお']);
  // 切れているのに気づかずに、捨てるところまで押した
  await press(A, null, { sel: '#game-my .ms-hand .ms-tile[data-index="0"]' });
  await press(A, /^「.」を捨てる$/);
  await press(A, /^捨てて、次の人へ$/);
  await press(H, /^待たずに進む$/);
  c.drop('あお'); c.off = [];
  await c.look('C 待たずに進む');
  await room(code3, 'C 外した人の、あがった回数は残る', (r) => !r.match.members.あお && r.match.wins.あお === undefined && r.match.awayWins.あお === kept('あお') && r.match.phase === 'turn');
  // 切れていただけの人が、つながり直した
  await online(A, true);
  await sees(A, 'C 外れた人への文', lost, { sel: '#screen-guest-join' });
  await L.sleep(300);
  check('C 切れたまま押した操作の「選び直してね」は、参加画面に重ならない', await A.page.evaluate(() => !document.getElementById('roomk-toast')));
  await outed(A, 'あお', code3, 'C 外れた人への文', { stay: true });
  await scene('C 外れた人の画面', [A]);
  await A.page.reload(); // 合間を待つあいだに、画面が読み込み直された
  await sees(A, 'C 読み込み直しても、参加の画面のまま', 'ルームに参加する', { sel: '#screen-guest-join' });
  check('C 読み込み直しても、コードは残る', await A.page.inputValue('#top-guest-code') === code3);
  await A.page.fill('#top-guest-nickname', 'あお');
  await press(A, /^参加する$/);
  await sees(A, 'C ラウンドの途中は、終わったら入れるとわかる', 'いまのラウンドが終わったら入れるよ');
  await c.draw();
  await c.discard(7);
  await c.runOut([B, C]);
  await press(A, /^参加する$/);
  await sees(A, 'C 合間に、同じ名前で入れる', 'ホストが「次のラウンド」を押すのを待ってるよ');
  check('C 入れたら、アドレスからコードが外れる', await A.page.evaluate(() => location.search === ''));
  c.names.push('あお');
  await sees([H, A, B, C], 'C 入り直しても、あがった回数はそのまま', /あお(あなた)?あがり2回/, { sel: '#game-members' });
  await room(code3, 'C 残しておいた回数は、戻したら消える', (r) => r.match.wins.あお === 2 && !r.match.awayWins && Object.keys(r.match.members).length === 4);

  // C-2. 切れている人がいなければ、たずねずに次のラウンドへ
  newAsks();
  const fours = await L.stats(H, 'players-4');
  await press(H, /^次のラウンド$/);
  await c.deal();
  ask = newAsks();
  check('C 切れている人がいなければ、たずねない', ask === '', ask);
  check('C 利用回数: 4人', await L.waitStats(H, 'players-4', fours + 1));
  await c.runOut([A, B, C]);

  // C-3. 合間に切れている人がいたら、名前を出してたずねる。たずねているあいだに戻った人は外さない
  await B.page.goto('about:blank'); // 画面を閉じた（あとで、同じタブで開き直す）
  await online(C, false);
  await gone(['みみ', 'そら']);
  answer.push(false);
  await press(H, /^次のラウンド$/);
  ask = newAsks();
  check('C 切れている人がいたら、名前を出してたずねる', ask === `みみさん、そらさんの通信が切れているよ。いる人だけで、次のラウンドを始める？\nみみさん、そらさん${back}`, ask);
  await L.sleep(400);
  await room(code3, 'C 「いいえ」なら、始めない', (r) => r.match.phase === 'settled' && r.match.round === 2 && Object.keys(r.match.members).length === 4);
  answer.push(async () => { await online(C, true); await room(code3, 'C たずねているあいだに、そらが戻る', (r) => !!r.players.そら); });
  const threes = await L.stats(H, 'players-3');
  await press(H, /^次のラウンド$/);
  c.drop('みみ');
  await c.deal('あいうえおかき くけこさしすせ そたちつてとな');
  check('C 遊ぶ人は、戻った人と、いる人だけ', c.names.join() === [host3, 'そら', 'あお'].join(), c.names);
  await room(code3, 'C 合間に外した人の回数も残る', (r) => !r.match.members.みみ && JSON.stringify(r.match.awayWins) === JSON.stringify({ みみ: kept('みみ') }));
  check('C 利用回数: いる人の数', await L.waitStats(H, 'players-3', threes + 1));
  await L.open(B); // 同じタブで開き直した
  await outed(B, 'みみ', code3, 'C 開き直した人への文');
  await press(B, /^←戻る$/);
  await press(B, /^ルームに参加する$/);
  await hides(B, 'C トップから開き直すと、知らせは出ない', lost);
  // 最後の番の人が切れたら、待たずに進むと、引き分けの結果が出る
  await c.skip(c.left - 1);
  await c.draw();
  await online(C, false);
  await gone(['そら']);
  const ends = await L.stats(H, 'finish');
  await press(H, /^待たずに進む$/);
  c.drop('そら');
  await c.settled(['山がなくなったよ', 'このラウンドは引き分け'], [A]);
  check('C 利用回数: 結果まで進めたホストが、1回だけ数える', await L.waitStats(H, 'finish', ends + 1));
  await L.sleep(650); // 結果が出た直後の押しまちがいよけ（0.6秒）を待つ

  // C-4. いる人が足りなければ、たずねずに知らせる
  await online(A, false);
  await gone(['あお']);
  newAsks();
  await press(H, /^次のラウンド$/);
  await L.waitToast(H, '遊ぶ人が2人以上つながっていないと、次のラウンドは始められないよ').catch(() => check('C 足りないとわかる', false));
  ask = newAsks();
  check('C 足りないときは、たずねない', ask === '', ask);
  await room(code3, 'C 足りないときは、始めない', (r) => r.match.phase === 'settled' && r.match.round === 3 && Object.keys(r.match.members).length === 2);
  await online(A, true);
  await room(code3, 'C あおが戻る', (r) => !!r.players.あお);

  // C-5. まとめには、外れたままの人も、残しておいた回数で並ぶ（いちばん多いのは、外れたままのみみ）。もう一度で、その回数も消える
  await press(H, /^ここで終わる$/);
  const sum3 = c.final(['そら', 'みみ']);
  check('C いちばん多いのは、外れたままの人', sum3[0] === 'いちばん多くあがったのはみみさん！', sum3[0]);
  await sees([H, A], 'C まとめに、外れたままの人も並ぶ', sum3, { sel: '#result-main' });
  await online(C, true);
  await sees(C, 'C 外れた人も、まとめのあいだにつながれば、まとめに戻る', ['ホストが「もう一度」を押すと、あなたも参加できるよ', ...sum3]);
  await online(C, false);
  await room(code3, 'C まとめで、そらの通信がまた切れる', (r) => !r.players.そら);
  await press(H, /^もう一度$/);
  const d = table(code3, { [host3]: H, あお: A });
  await d.deal('あいうえおかき くけこさしすせ');
  await room(code3, 'C もう一度で、残しておいた回数も消える', (r) => !r.match.awayWins);
  await online(C, true);
  await outed(C, 'そら', code3, 'C 切れているあいだに、もう一度がはじまった人への文');
  await d.runOut([A]);
  await knock(B, 'みみ', code3);
  await sees([H, A, B], 'C もう一度のあとに入ると、0回から', /みみ(あなた)?あがり0回/, { sel: '#game-members' });

  // C-6. 外れているあいだに、部屋がいっぱいになった
  await press(H, /^次のラウンド$/);
  await room(code3, 'C もう一度の2回目がはじまる', (r) => r.match.round === 2 && r.match.turn === 'あお');
  await online(A, false);
  await gone(['あお']);
  await press(H, /^待たずに進む$/);
  await room(code3, 'C あおを待たずに進む', (r) => r.match.turn === 'みみ' && !r.match.members.あお);
  await L.rest('PATCH', `${L.ROOMS}/${code3}/players`, Object.fromEntries(['もも', 'りん', 'なつ'].map((n, i) => [n, { isHost: false, seat: 10 + i }]))); // ほかの3人が入って、5人になった
  await online(A, true);
  await outed(A, 'あお', code3, 'C いっぱいのときの文', { msg: 'ルームがいっぱいで戻れなかったよ' });
  await hides(A, 'C いっぱいのときは、「参加する」をすすめない', '「参加する」を押してね。');
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await press(H, /^トップへ戻る$/);
  await room(code3, 'C ルームは消える', (r) => r === null);
});
