// こっそりワードを、はじめから終わりまで遊ぶ（ホスト・参加者3人・みんなにみせる画面）
//  1回目: ホストとあおが話し手。話し手をえらび直す・自分で決めたお題・時間切れ・別の書き方の当たり・「当たりにする」と取り消し
//  2回目: おまかせで、まだの2人が話し手。候補からえらぶ・だれも当てない・発表のあとに人が抜けても結果が変わらない
//  3回目: ホストは進行役。時間は決めない・進めるのはホスト・全員が見抜く
//  4回目: 1回目の聞き手が、また聞き手になる（前の答えが残らない）
//  5回目: 1人抜けて、聞き手がルームにいない → 解散
// 当たりと結果の文は、apps/kossori-word/AGENTS.md「当たりの判定」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('kossori-word');
const { check, sees, hides, press, scene, room } = L;

const resultLine = (listeners, hits) => (!listeners ? '当たっていたかな？'
  : !hits ? 'だれにも見抜かれなかった。話し手の2人、おみごと。'
    : hits === listeners ? '聞き手の全員が見抜いた。おみごと。'
      : `${listeners}人のうち${hits}人が見抜いた。`);
// ひらがなはカタカナに、カタカナはひらがなに（どちらで書いても当たり）
const swapKana = (s) => [...s].map((ch) => {
  const n = ch.charCodeAt(0);
  return n >= 0x3041 && n <= 0x3096 ? String.fromCharCode(n + 0x60) : n >= 0x30a1 && n <= 0x30f6 ? String.fromCharCode(n - 0x60) : ch;
}).join('');

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const D = await L.newClient('そら', { viewport: { width: 700, height: 800 } });
  const W = await L.newClient('見せる', { viewport: { width: 1280, height: 720 } });
  const all = [H, A, B, D, W];
  const options = (c) => c.page.$$eval('#c-options button', (x) => x.map((b) => b.textContent));
  const speaker = (n) => press(H, new RegExp(`^${n}$`), { sel: '#w-speaker-chips button' });
  const answer = async (c, text) => { await L.waitVisible(c, '#a-input'); await c.page.fill('#a-input', text); await press(c, /^これで答える$/); await sees(c, '答えた言葉が出る', `「${text}」で答えたよ。発表までは書き直せる`); };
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
  // 発表。全員の画面に、同じお題・話し手・結果の文・見抜いた人が出る
  async function result(name, { topic, who, listeners, hits, clients = all }) {
    const want = [topic, new RegExp(`話し手は、(${who[0]}さんと${who[1]}さん|${who[1]}さんと${who[0]}さん)。`), resultLine(listeners.length, hits.length)];
    await sees(clients, `${name}: お題・話し手・結果`, want, { sel: '.screen.active' });
    for (const c of clients) {
      const shown = ((await L.seen(c, c === W ? '#s-hits' : '#r-hits')) || '');
      check(`${name}: 見抜いた人は ${hits.join('・') || 'なし'} [${c.label}]`, hits.every((n) => shown.includes(n)) && shown.length === hits.join('').length, shown);
    }
  }

  // ── 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const h = (await L.roomOf(code)).host;
  await sees(H, '1人では始められない', ['あと1人で始められるよ', code]);
  check('1人では、くばれない', await H.page.isDisabled('#btn-deal'));
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await L.joinRoom(D, 'そら', code);
  await L.open(W);
  await press(W, /^みんなにみせる画面をひらく$/);
  await W.page.fill('#spectate-code', code.toLowerCase());
  await press(W, /^画面をひらく$/);
  await sees(W, 'みせる画面の待合室', ['話し手を決めているよ', code]);
  await sees([H, A, B, D], '待合室に4人', ['4人', h, 'あお', 'みみ', 'そら']);
  await hides([A, B, D], '話し手を決めるのはホストだけ', ['話し手を2人えらぶ', 'お題をくばる', code]);
  await scene('待合室', all);

  // ── 1回目: 話し手はホストとあお ──
  await speaker('みみ');
  await speaker('そら');
  await speaker(h);
  await sees(H, '1回目: 3人目はえらべない', '話し手は2人まで');
  await press(H, /^お題をくばる$/);
  await sees([B, D], '1回目: まちがえてえらんだ2人に候補が出る', 'お題を1つえらんでね');
  await B.page.fill('#c-own', '書きかけ');
  const first = await options(B);
  check('1回目: 候補は3つで、2人とも同じ', first.length === 3 && first.join() === (await options(D)).join(), first);
  await sees([H, A], '1回目: ほかの人は待つ', 'が、お題をえらんでいるよ');
  await secret([H, A, W], '1回目: 候補は話し手だけ', first);
  await press(H, /^話し手をえらび直す$/);
  await sees(H, '1回目: えらび直す', 'あと2人えらんでね');
  await speaker(h);
  await speaker('あお');
  await sees(H, '1回目: 話し手が決まる', `${h}さんとあおさんが話し手`);
  await press(H, /^お題をくばる$/);
  await sees(A, '1回目: 話し手のお題えらび', ['1回目・お題えらび', 'お題を1つえらんでね', `${h}さんと話すお題だよ`]);
  await sees([B, D, W], '1回目: 聞き手は待つ', ['1回目・お題えらび', 'が、お題をえらんでいるよ']);
  await sees(H, '1回目: ホストの候補はたたんである', 'タップでひらく');
  await secret([H, B, D, W], '1回目: 候補は、ほかの画面にもホストの画面にも出ない', await options(A));
  await press(H, /タップでひらく/, { sel: '#c-fold summary' });
  await sees(H, '1回目: ホストもひらけば、同じ候補が見える', await options(A));
  await scene('お題えらび', all);
  await press(A, /^この言葉にする$/);
  await sees(A, '1回目: 空のままでは決められない', '言葉を1つ書いてから押してね');
  const topic1 = 'ねこ';
  await A.page.fill('#c-own', topic1);
  await press(A, /^この言葉にする$/);
  await sees(A, '1回目: 準備', ['1回目・じゅんび', 'あなたのお題', topic1, '3分の時間がスタートするよ']);
  await sees([B, D, W], '1回目: 準備を待つ', ['じゅんび', 'が準備しているよ']);
  await sees(H, '1回目: ホストのお題もたたんである', 'タップで見る');
  await secret([H, B, D, W], '1回目: お題は出ない', topic1);
  await hides(all, '1回目: 準備の間は時間が動かない', 'のこり');
  await press(H, /タップで見る/, { sel: '#t-fold summary' });
  await sees(H, '1回目: ホストもひらけば、お題が見える', topic1, { sel: '#t-fold' });
  await press(H, /タップで見る/, { sel: '#t-fold summary' });
  await press(A, /^雑談をはじめる$/);
  await sees(all, '1回目: 雑談タイム', ['1回目・雑談タイム', /のこり(3:00|2:5\d)/]);
  await sees([B, D, W], '1回目: 聞き手の案内', ['の話をよく聞いてね', '3回以上出てくるよ']);
  await secret([B, D, W], '1回目: 雑談中もお題は出ない', topic1);
  await scene('雑談タイム', all);
  // 時間切れ。いちばん短い1分も待たずにすむよう、終わる時刻だけを近づける
  await L.rest('PUT', `${L.ROOMS}/${code}/talkEndsAt`, Date.now() + 1500);
  await sees([B, D], '1回目: 時間切れで、答える時間になる', ['1回目・答える時間', 'お題はなんだった？', 'なんとなくでOK']);
  await sees([H, A], '1回目: 話し手は、だれがまだかを見る', ['お題はまだ言わないでね', 'みみ（まだ）', 'そら（まだ）']);
  await sees(W, '1回目: みせる画面', 'ルームの聞き手2人のうち0人が答えたよ');
  await answer(B, 'いぬ');
  await answer(B, '猫');
  await answer(D, 'にゃんこ');
  await sees(W, '1回目: 答えた人数', '2人のうち2人が答えたよ');
  await hides([H, A, W], '1回目: 答えは、発表までだれにも出ない', ['猫', 'にゃんこ', '（まだ）']);
  await hides(D, '1回目: ほかの人の答えは出ない', '猫');
  await hides([A, B, D], '1回目: 発表できるのはホストだけ', 'お題を発表する');
  await scene('答える時間', all);
  await press(H, /^お題を発表する$/);
  const r1 = { topic: topic1, who: [h, 'あお'], listeners: ['みみ', 'そら'] };
  await result('1回目', { ...r1, hits: ['みみ'] });
  await sees(D, '1回目: 自分の答え', 'あなたの答えは「にゃんこ」');
  await hides([A, B, W], '1回目: 外れた答えは、ほかの人に出ない', 'にゃんこ');
  await hides(H, '1回目: ホストの画面でも、たたんである', 'にゃんこ');
  await press(H, /ほかの答え/);
  await sees(H, '1回目: ひらくと、外れた答えだけ', 'そら「にゃんこ」');
  await hides(H, '1回目: 当たった答えは、なおす一覧に出ない', '「猫」');
  await press(H, /^当たりにする$/);
  await result('1回目 当たりにする', { ...r1, hits: ['みみ', 'そら'] });
  await press(H, /^当たりを取り消す$/);
  await result('1回目 取り消す', { ...r1, hits: ['みみ'] });
  await scene('発表', all);
  await hides([A, B, D], '1回目: つぎへ進めるのはホストだけ', 'つぎのお題へ');
  await press(H, /^つぎのお題へ$/);

  // ── 2回目: おまかせ・だれも当てない ──
  await sees([H, A, B, D], '2回目: 待合室', '2回目の話し手を決めよう');
  await sees(W, '2回目: みせる画面も準備にもどる', ['2回目の準備', '話し手を決めているよ']);
  check('2回目: 前のお題が、みせる画面に残らない', !((await L.text(W, '#s-topic')) || '').trim());
  await press(H, /おまかせ/);
  await sees(H, '2回目: まだ話していない2人がえらばれる', /(みみさんとそらさん|そらさんとみみさん)が話し手/);
  await press(H, /^お題をくばる$/);
  await sees([B, D], '2回目: 候補', 'お題を1つえらんでね');
  check('2回目: 書きかけのお題は残らない', (await B.page.inputValue('#c-own')) === '');
  const topic2 = (await options(D))[1];
  await press(D, new RegExp(`^${topic2}$`), { sel: '#c-options button' });
  await sees([B, D], '2回目: 話し手2人にお題', [topic2, '2回目・じゅんび']);
  await sees(H, '2回目: ホストも聞き手', 'が準備しているよ');
  await secret([H, A, W], '2回目: お題は聞き手に出ない', topic2);
  await press(B, /^雑談をはじめる$/);
  await sees(D, '2回目: もう1人の話し手も始まる', '雑談タイム');
  await press(D, /^話しおわった$/);
  await sees([H, A], '2回目: 答える時間', '2回目・答える時間');
  check('2回目: 答えの欄は空から', (await A.page.inputValue('#a-input')) === '' && (await H.page.inputValue('#a-input')) === '');
  await answer(A, 'ぜんぜんちがう');
  await sees([B, D], '2回目: まだの人がわかる', `${h}（まだ）`);
  await press(H, /^お題を発表する$/);
  const r2 = { topic: topic2, who: ['みみ', 'そら'], listeners: [h, 'あお'], hits: [] };
  await result('2回目', r2);
  await sees(H, '2回目: 答えなかった人', 'あなたは答えなかった');
  await press(A, /^退出する$/);
  await sees(A, '2回目: 参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await room(code, '2回目: 退出した人は消える', (r) => r && !r.players.あお);
  await result('2回目 人が抜けたあと', { ...r2, clients: [H, B, D, W] });
  await press(H, /ほかの答え/);
  await press(H, /^当たりにする$/);
  await result('2回目 抜けた人も当たりにできる', { ...r2, hits: ['あお'], clients: [H, B, D, W] });
  await press(H, /^つぎのお題へ$/);

  // ── 3回目: ホストは進行役 ──
  await L.joinRoom(A, 'あお', code);
  await sees(A, '3回目: もう一度入れる', '3回目の話し手を決めよう');
  await H.page.click('label.ksw-check');
  await H.page.selectOption('#set-talk-secs', '0');
  await sees(H, '3回目: 進行役', ['遊ぶ人は3人（ホストは進行役）', '進行役']);
  await room(code, '3回目: 時間は決めない', (r) => r.settings.talkSecs === 0 && r.settings.hostPlays === false);
  check('3回目: 進行役は話し手にえらべない', !((await L.seen(H, '#w-speaker-chips')) || '').includes(h));
  await speaker('みみ');
  await speaker('そら');
  await press(H, /^お題をくばる$/);
  await sees(B, '3回目: 候補', 'お題を1つえらんでね');
  const opts3 = await options(B);
  check('3回目: 話したお題は、もう候補に出ない', !opts3.includes(topic2), opts3);
  const topic3 = opts3[0];
  await press(B, new RegExp(`^${topic3}$`), { sel: '#c-options button' });
  await press(H, /^雑談をはじめる（時間をスタートする）$/);
  await sees([H, A, B, D, W], '3回目: ホストが始められる', '3回目・雑談タイム');
  await hides(all, '3回目: 時間は出ない', 'のこり');
  await secret([H, A, W], '3回目: 進行役にもお題は出ない', topic3);
  await press(H, /^雑談を終わりにして、答える時間にすすむ$/);
  await sees(A, '3回目: 答える時間', 'お題はなんだった？');
  await sees(H, '3回目: 進行役は答えない', '聞き手のみんなが答えているよ');
  check('3回目: 進行役に答えの欄は出ない', !(await L.visible(H, '#a-form')));
  await answer(A, swapKana(topic3));
  await press(H, /^お題を発表する$/);
  await result('3回目', { topic: topic3, who: ['みみ', 'そら'], listeners: ['あお'], hits: ['あお'] });
  await hides(H, '3回目: 進行役に自分の答えは出ない', ['あなたの答え', 'あなたは答えなかった']);
  await press(H, /^つぎのお題へ$/);

  // ── 4回目: 1回目に答えた子が、同じ画面のまま、また聞き手になる ──
  await sees(D, '4回目: 待合室', '4回目の話し手を決めよう');
  await speaker('みみ');
  await speaker('あお');
  await press(H, /^お題をくばる$/);
  await sees(A, '4回目: 候補', 'お題を1つえらんでね');
  const topic4 = (await options(A))[2];
  await press(A, new RegExp(`^${topic4}$`), { sel: '#c-options button' });
  await press(A, /^雑談をはじめる$/);
  await press(B, /^話しおわった$/);
  await sees(D, '4回目: 答える時間', '4回目・答える時間');
  check('4回目: 答えの欄に、前の答えが残らない', (await D.page.inputValue('#a-input')) === '', await D.page.inputValue('#a-input'));
  await answer(D, topic4);
  await press(H, /^お題を発表する$/);
  await result('4回目', { topic: topic4, who: ['みみ', 'あお'], listeners: ['そら'], hits: ['そら'] });
  await press(H, /^つぎのお題へ$/);

  // ── 5回目: 1人抜けて、聞き手がいない ──
  await sees(D, '5回目: 待合室', '5回目の話し手を決めよう');
  await press(D, /^退出する$/);
  await sees(H, '5回目: 遊ぶ人は2人', '遊ぶ人は2人');
  await speaker('みみ');
  await speaker('あお');
  await press(H, /^お題をくばる$/);
  await sees(A, '5回目: 候補', 'お題を1つえらんでね');
  const topic5 = (await options(A))[2];
  await press(A, new RegExp(`^${topic5}$`), { sel: '#c-options button' });
  await press(A, /^雑談をはじめる$/);
  await press(B, /^話しおわった$/);
  await sees([H, A, B], '5回目: 聞き手はいない', 'ルームの中に聞き手はいないよ');
  await hides(W, '5回目: 聞き手がいないとき、人数は出ない', 'ルームの聞き手');
  await press(H, /^お題を発表する$/);
  await result('5回目', { topic: topic5, who: ['みみ', 'あお'], listeners: [], hits: [], clients: [H, A, B, W] });
  await press(H, /^退出する$/);
  await room(code, 'ホストが退出すると、ルームは消える', (r) => r === null);
  await sees([A, B], '残っていた人に知らせる', ['ホストがルームを', 'ルームを作る']);
  await sees(W, 'みせる画面にも知らせる', 'このルームは終わったよ');
});
