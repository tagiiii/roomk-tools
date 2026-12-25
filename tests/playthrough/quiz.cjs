// クイズパックを、はじめから終わりまで遊ぶ（ホスト・参加者4人・みんなにみせる画面。ひとつの画面の遊び方は、別の端末で並べて流す）
//  A. ルーム・20秒: 5問（全員正解・ホストが締め切る・答えたあとの通信切れ・途中参加・時間切れ・全員不正解）→ 結果発表 → もう一度 → 途中で結果発表へ
//  B. パックをえらび直す・時間制限なし・ホストも答える: 同点の順位 → 結果発表中の退出（順位は変わらない）→ 解散
//  C. ひとつの画面: 数字を数えてから問題 → 途中で結果を見る（分母は答えた数）→ もう一度（点は0から・同じ問題が出ない）
// 期待する値の根拠は apps/quiz/AGENTS.md「点数」「進行」: 正解だけに round(1000×(1−経過÷制限÷2)) 点、制限なしは一律1000点、
// 同点は同じ順位、0点の人は順位に出さない。答えの届いた時刻と問題の出た時刻は、ルームから読んで、この検査で計算する
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs')('quiz');
const { check, sees, hides, press, scene, room } = L;

// 問題の元の文。並べかえたあとも、正解が元の正解のままかを見る
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'quiz', 'questions.js'), 'utf8');
const PACKS = Function(src.replace(/export const QUIZ_PACKS =/, 'return '))();
const NUM = '①②③④';
const tight = (s) => String(s).replace(/\s+/g, '');
const rx = (s) => tight(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const yen = (n) => n.toLocaleString('ja-JP') + '点';
const sourceOf = (q) => PACKS.flatMap((p) => p.questions).find((x) => x.question === q.question && [...x.choices].sort().join() === [...q.choices].sort().join());
const rightOf = (q) => { const s = sourceOf(q); return s && s.choices[s.answerIndex]; };
const rankOf = (points, n) => 1 + Object.values(points).filter((p) => p > points[n]).length;

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 375, height: 667 } });
  const D = await L.newClient('うみ', { viewport: { width: 667, height: 375 } });
  const W = await L.newClient('見るだけ', { viewport: { width: 1280, height: 720 } });
  const S = await L.newClient('ひとつの画面', { viewport: { width: 320, height: 640 } });
  const who = { あお: A, みみ: B, そら: C, うみ: D };
  const pick = (c, i, sel = '#playChoices button') => press(c, new RegExp('^' + NUM[i]), { sel });

  // 「3・2・1」の画面に、label が出ていて、問題文がまだ出ていないこと（同じ瞬間の画面で見る）
  async function counting(tag, clients, label, question) {
    await Promise.all(clients.map(async (c) => {
      const until = Date.now() + 5000;
      let txt = '';
      while (Date.now() < until && !new RegExp(label + '[321]').test(txt)) { txt = (await L.seen(c)) || ''; await L.sleep(40); }
      check(`${tag}: 数えている間は、問題も答えも見えない [${c.label}]`, new RegExp(label + '[321]').test(txt) && !txt.includes(tight(question)) && !txt.includes('正解:'), txt.slice(0, 300));
    }));
  }

  async function playRoom() {
    // ── A. 待合室 ──
    const code = await L.createRoom(H, 'ほすと');
    const host = (await L.roomOf(code)).host;
    who[host] = H;
    await sees(H, 'A 待合室', [code, host + '進行役', 'まだ参加している人はいません', '0人']);
    await L.joinRoom(A, 'あお', code);
    await L.joinRoom(B, 'みみ', code);
    await L.joinRoom(C, 'そら', code);
    await L.open(W);
    await press(W, /^みんなにみせる画面をひらく$/);
    await W.page.fill('#watchCode', code.toLowerCase());
    await press(W, /^画面をひらく$/);
    await sees([H, A, B, C, W], 'A 待合室に3人が並ぶ', ['3人', host + '進行役あおみみそら']);
    await hides([A, B, C, W], 'A 設定とスタートはホストだけ', ['スタート', '自分も答える側で参加する', 'パックをえらぶ']);
    await press(H, /雑学3択クイズ/, { sel: '#screen-lobby .qz-pack-card' });
    await press(H, /^5問$/);
    await press(H, /^20秒$/);
    await sees(H, 'A 設定の説明', '5問・ふつう・20秒');
    await scene('待合室', [H, A, B, C, W]);
    let points = {};
    let correct = {};

    // 1問ぶん: plan は [名前, 正解か（true / false）] を答える順に。close はホストが締め切る、timeout は時間切れを待つ、gone は答えたあとに通信が切れる人
    async function ask(tag, i, total, clients, plan, { label, count, close, gone = [], timeout }) {
      const data = await room(code, `${tag}: 問題が出る`, (r) => r.status === 'question' && r.game.index === i, 9000);
      const { game } = data;
      const q = game.questions[i];
      const right = q.answerIndex;
      const wrong = (right + 1) % q.choices.length;
      const key = `g${game.id}q${i}`;
      await counting(tag, clients, label, q.question);
      check(`${tag}: 並べかえても、正解は元の正解のまま`, q.choices[right] === rightOf(q), { 正解: q.choices[right], 元: rightOf(q) });
      const choices = q.choices.map((c, n) => NUM[n] + tight(c)).join('');
      await sees(clients, `${tag}: 全員に同じ問題と選択肢`, [`Q${i + 1}/${total}`, q.question, choices]);
      await sees([H, W], `${tag}: 答えた人の数`, `回答0/${count}人`);
      if (game.limitSec) await sees(clients, `${tag}: 残り時間`, /のこり\d+秒/);
      else await sees(clients, `${tag}: 時間制限なし`, '時間制限なし');
      for (const c of clients) {
        const leak = await c.page.evaluate((ex) => document.body.textContent.includes(ex), q.explanation);
        check(`${tag}: 正解発表まで、解説も正解もない [${c.label}]`, !leak && !((await L.seen(c)) || '').includes('正解:'));
      }
      await hides(clients.filter((c) => c !== H), `${tag}: 締め切りはホストだけ`, ['締め切って正解を見る', '問題をコピー']);
      for (const [n, [name, ok]] of plan.entries()) {
        await pick(who[name], ok ? right : wrong);
        // 最後の1人のあとは、すぐ正解発表になる
        if (n < plan.length - 1 || close || timeout) {
          await sees(who[name], `${tag}: 答えたとわかる`, '回答しました。みんなを待っています');
          const off = plan.slice(0, n).filter(([x]) => gone.includes(x)).length; // 通信の切れた人は数えない
          await sees([H, W], `${tag}: 答えた人の数がふえる`, `回答${n + 1 - off}/${count - off}人`);
        }
        if (n === 0) check(`${tag}: 押し直しはできない`, await who[name].page.locator('#playChoices button:enabled').count() === 0);
        if (gone.includes(name)) { await who[name].page.goto('about:blank'); await room(code, `${tag}: ${name}の通信が切れた`, (r) => !r.players[name]); }
      }
      if (i === 0 && total === 5) await scene(tag, clients.filter((c) => c.page.url() !== 'about:blank'));
      if (close) await press(H, /^締め切って正解を見る$/);
      const r = await room(code, `${tag}: 正解発表`, (x) => x.status === 'reveal' && x.game.index === i, timeout ? 26000 : 8000);
      const gains = {};
      plan.forEach(([name, ok]) => {
        if (!ok) return;
        const spent = Math.min(Math.max(r.answers[key][name].at - game.startedAt, 0), game.limitSec * 1000);
        gains[name] = game.limitSec ? Math.round(1000 * (1 - spent / (game.limitSec * 1000) / 2)) : 1000;
        points[name] = (points[name] || 0) + gains[name];
        correct[name] = (correct[name] || 0) + 1;
      });
      const on = clients.filter((c) => c.page.url() !== 'about:blank');
      const numbers = q.choices.map((c, n) => (n === right ? plan.filter(([, ok]) => ok).length : n === wrong ? plan.filter(([, ok]) => !ok).length : 0));
      const rows = new RegExp('^' + q.choices.map((c, n) => NUM[n] + rx(c) + '(あなた)?' + numbers[n] + '人').join('') + '$');
      await sees(on.filter((c) => c !== W), `${tag}: 選んだ人の数`, rows, { sel: '#revealChoices' });
      await sees(W, `${tag}: 選んだ人の数`, rows, { sel: '#watchRevealChoices' });
      await sees(on, `${tag}: 正解と解説`, [`正解:${NUM[right]}${tight(q.choices[right])}`, q.explanation]);
      const ranking = Object.keys(points).filter((n) => points[n] > 0).sort((a, b) => points[b] - points[a] || a.localeCompare(b, 'ja'))
        .map((n) => `${rankOf(points, n)}位${n}${yen(points[n])}${gains[n] ? '+' + gains[n] : ''}`).join('') || 'まだ点が入った人はいません';
      await sees(H, `${tag}: ランキング（0点の人は出ない）`, new RegExp('^' + rx(ranking) + '$'), { sel: '#revealRanking' });
      await sees(W, `${tag}: ランキング（見るだけ）`, new RegExp('^' + rx(ranking) + '$'), { sel: '#watchRanking' });
      for (const [name, ok] of plan) {
        if (gone.includes(name)) continue;
        await sees(who[name], `${tag}: 自分の結果`, [ok ? `せいかい！+${yen(gains[name])}` : 'おしい！', `${NUM[ok ? right : wrong]}${tight(q.choices[ok ? right : wrong])}あなた`]);
        if (points[name]) await sees(who[name], `${tag}: いまの順位`, `いま${rankOf(points, name)}位（${yen(points[name])}）`);
        else await hides(who[name], `${tag}: 0点の人に順位は出ない`, /いま\d+位/);
      }
      await hides(on.filter((c) => c !== H), `${tag}: 進めるボタンはホストだけ`, ['次の問題へ', '結果発表へ']);
      return r;
    }
    // 結果発表: 点の入った人の3位まで。自分の順位と正解数
    async function final(tag, clients, players) {
      const podium = Object.keys(points).filter((n) => points[n] > 0 && rankOf(points, n) <= 3).sort((a, b) => points[b] - points[a] || a.localeCompare(b, 'ja')).map((n) => `${rankOf(points, n)}位${n}${yen(points[n])}`).join('');
      const want = podium ? new RegExp('^' + rx(podium) + '$') : /^$/;
      await sees(clients.filter((c) => c !== W), `${tag}: 上位3人`, want, { sel: '#finalPodium' });
      await sees(W, `${tag}: 上位3人（見るだけ）`, want, { sel: '#watchPodium' });
      for (const n of players) {
        await sees(who[n], `${tag}: あなたの結果`, points[n] ? new RegExp(`^あなたの結果${rankOf(points, n)}位${yen(points[n])}・正解${correct[n]}問$`) : /^あなたの結果0点$/, { sel: '#finalMe' });
      }
      await hides(clients.filter((c) => c !== H), `${tag}: 次を決めるのはホストだけ`, ['もう一度あそぶ', 'パックをえらび直す']);
    }

    // ── A. 5問 ──
    await press(H, /^スタート$/, { sel: '#btnRoomStart' });
    const five = [H, A, B, C, W];
    await ask('A1', 0, 5, five, [['あお', true], ['みみ', false], ['そら', true]], { label: '最初の問題', count: 3 });
    await scene('A1 正解発表', five);
    await press(H, /^次の問題へ$/);
    await ask('A2', 1, 5, five, [['みみ', true], ['あお', true]], { label: '次の問題', count: 3, close: true });
    await sees(C, 'A2: 答えなかった人', '今回は答えなし');
    await press(H, /^次の問題へ$/);
    // 答えたあとに通信が切れても、答えは数える。正解発表の間に入った人は、次の問題から
    await ask('A3', 2, 5, five, [['そら', true], ['みみ', true], ['あお', false]], { label: '次の問題', count: 3, gone: ['そら'] });
    await L.open(C);
    await sees(C, 'A3: 戻ると、自分の結果が見られる', [/せいかい！\+/, `いま${rankOf(points, 'そら')}位（${yen(points.そら)}）`]);
    await L.joinRoom(D, 'うみ', code);
    await sees(D, 'A3: 途中から入った人は次の問題から', '次の問題から参加できるよ');
    await press(H, /^次の問題へ$/);
    const six = [...five, D];
    await ask('A4', 3, 5, six, [['うみ', true], ['あお', true]], { label: '次の問題', count: 4, timeout: true });
    await sees([B, C], 'A4: 時間切れの人', '時間切れ！');
    await scene('A4 正解発表', six);
    await press(H, /^次の問題へ$/);
    const last = await ask('A5', 4, 5, six, [['あお', false], ['みみ', false], ['そら', false], ['うみ', false]], { label: '最後の問題', count: 4 });
    await hides(H, 'A5: 最後の問題では、途中で終えるボタンは出ない', ['次の問題へ', 'ここで結果発表へ']);
    await press(H, /^結果発表へ$/);
    await final('A 結果発表', six, ['あお', 'みみ', 'そら', 'うみ']);
    await scene('A 結果発表', six);

    // ── A. もう一度（同じ設定・点は0から・同じ問題は出ない）→ 途中で結果発表へ ──
    points = {};
    correct = {};
    await press(H, /^もう一度あそぶ$/);
    const again = await ask('A もう一度', 0, 5, six, [['そら', true], ['あお', false], ['みみ', false], ['うみ', false]], { label: '最初の問題', count: 4 });
    const old = last.game.questions.map((q) => q.question);
    check('A もう一度: 前の回の問題は出ない', again.game.questions.every((q) => !old.includes(q.question)), again.game.questions.map((q) => q.question));
    await press(H, /^そのほかの操作$/);
    await press(H, /^ここで結果発表へ$/);
    await final('A 途中で結果発表', six, ['あお', 'みみ', 'そら', 'うみ']);

    // ── B. パックをえらび直す・時間制限なし・ホストも答える ──
    points = {};
    correct = {};
    await press(H, /^パックをえらび直す$/);
    await sees(six, 'B 待合室に戻る', '4人');
    await press(H, /連続2択クイズ/, { sel: '#screen-lobby .qz-pack-card' });
    await press(H, /^なし$/);
    await H.page.check('#set-host-plays');
    await sees(six, 'B ホストも答える', ['5人', host + 'ホスト']);
    await press(H, /^スタート$/, { sel: '#btnRoomStart' });
    await ask('B1', 0, 5, six, [[host, true], ['みみ', true], ['あお', true], ['そら', false], ['うみ', false]], { label: '最初の問題', count: 5 });
    await scene('B1 正解発表', six);
    await press(H, /^次の問題へ$/);
    await ask('B2', 1, 5, six, [['あお', true], [host, true], ['そら', false], ['みみ', false], ['うみ', false]], { label: '次の問題', count: 5 });
    await press(H, /^そのほかの操作$/);
    await press(H, /^ここで結果発表へ$/);
    await final('B 同点の結果発表', six, ['あお', 'みみ', 'そら', 'うみ', host]);
    await scene('B 同点の結果発表', six);
    await press(A, /^退出する$/);
    await sees(A, 'B 参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
    await room(code, 'B あおが抜けた', (r) => !r.players.あお);
    await final('B 1位の人が抜けたあと', [H, B, C, D, W], ['みみ', 'そら', 'うみ', host]);

    // ── 解散 ──
    await hides([B, C, D, W], 'ルームを閉じるのはホストだけ', 'ルームを閉じる');
    await press(H, /^ルームを閉じる$/);
    await room(code, 'ホストが閉じると、ルームは消える', (r) => r === null);
    await sees([B, C, D], '残っていた人に知らせる', ['ルームが閉じられたよ', 'ルームに参加する']);
    await sees(W, '見るだけの画面は、結果を残す', new RegExp('^1位'), { sel: '#watchPodium' });
    await sees(H, 'ホストはトップへ戻る', ['ルームを作る', 'スタート']);
  }

  // ── C. ひとつの画面であそぶ ──
  async function playAlone() {
    const asked = [];
    const one = async (tag, i, ok) => {
      await counting(tag, [S], i ? '次の問題' : '最初の問題', '（問題文は、出たあとに確かめる）');
      await sees(S, `${tag}: 問題が出る`, `Q${i + 1}/5`);
      await S.page.waitForSelector('#choicesArea button:enabled', { state: 'visible' });
      const text = await S.page.textContent('#questionText');
      const shown = await S.page.locator('#choicesArea .qz-choice__text').allTextContents();
      const q = { question: text, choices: shown };
      const right = shown.indexOf(rightOf(q));
      check(`${tag}: 前に出た問題ではない`, right >= 0 && !asked.includes(text), text);
      asked.push(text);
      await hides(S, `${tag}: 答えるまで、正解は見えない`, ['正解:', sourceOf(q).explanation]);
      await pick(S, ok ? right : (right + 1) % shown.length, '#choicesArea button');
      await sees(S, `${tag}: 正解と解説`, [ok ? 'せいかい！' : 'おしい！', `正解:${NUM[right]}${tight(shown[right])}`, sourceOf(q).explanation]);
    };
    const end = async (tag, score) => {
      await press(S, /^そのほかの操作$/);
      await press(S, /^ここで結果を見る$/);
      await sees(S, `${tag}: 分母は答えた数`, ['クイズ終了', score]);
    };
    await L.open(S);
    await press(S, /雑学3択クイズ/, { sel: '.qz-pack-card' });
    await press(S, /^5問$/);
    await press(S, /^スタート$/);
    await one('C1', 0, true);
    await scene('C ひとつの画面', S);
    await press(S, /^次の問題へ$/);
    await one('C2', 1, false);
    await press(S, /^次の問題へ$/);
    await one('C3', 2, true);
    await end('C 途中で終わる', '2/3');
    await press(S, /^もう一度あそぶ$/);
    await one('C もう一度', 0, false);
    await end('C もう一度は点が0から', '0/1');
    await press(S, /^トップへ戻る$/);
    await sees(S, 'C トップへ戻る', ['ルームを作る', 'スタート']);
  }

  await Promise.all([playRoom(), playAlone()]);
});
