// コトバのテーマクイズ: 正解の番号のちらばり・136問ぜんぶを画面で出して、強調・答え・解説・コピーが合っているか
const L = require('./lib.cjs');
const { check } = L;
const fs = require('fs');
const vm = require('vm');

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(L.APPS + '/kotoba-theme/waza.js', 'utf8'), ctx);
const { wazas } = ctx.window.KotobaWaza;
const SPREAD = ['goi', 'youyaku', 'riyuu', 'iken', 'junjo', 'hikaku', 'chushou', 'tasha']; // 2026-12-28 に並べかえた8テーマ
const NUM = ['①', '②', '③'];

(async () => {
  // ── データ ──
  const total = [0, 0, 0];
  for (const w of wazas) {
    const at = [0, 0, 0];
    const by = { 1: [], 2: [], 3: [] };
    for (const q of w.questions) { at[q.answerIndex] += 1; total[q.answerIndex] += 1; by[q.level].push(q.answerIndex); }
    check(`${w.id}: 8問・やさしい2・ふつう4・むずかしい2`, by[1].length === 2 && by[2].length === 4 && by[3].length === 2, by);
    check(`${w.id}: 選択肢は3つで、同じものがない`, w.questions.every((q) => q.choices.length === 3 && new Set(q.choices).size === 3));
    check(`${w.id}: 同じ番号の答えは6問まで`, Math.max(...at) <= 6, at);
    if (!SPREAD.includes(w.id)) continue;
    check(`${w.id}: ①②③がどれも2問か3問`, Math.min(...at) >= 2, at);
    check(`${w.id}: やさしい2問・むずかしい2問は、番号がちがう。ふつうの4問には①②③が全部ある`, by[1][0] !== by[1][1] && by[3][0] !== by[3][1] && new Set(by[2]).size === 3, by);
  }
  check('全体で、同じ番号が半分より多くない', Math.max(...total) <= 68, total);

  // ── 画面: 17テーマを、8問ぜんぶ出るまでくり返す ──
  await L.start();
  const page = await L.open('kotoba-theme');
  let runs = 0; let same = 0; const left = [];
  for (const w of wazas) {
    const todo = new Set(w.questions.map((q) => q.q));
    for (let round = 0; round < 60 && todo.size; round += 1) {
      const seen = await page.evaluate((name) => {
        const $ = (id) => document.getElementById(id);
        const fold = $('wazaFold'); fold.open = true;
        [...document.querySelectorAll('#wazaGroups button')].find((b) => b.textContent.includes(name)).click();
        const list = [];
        for (let i = 0; i < 4; i += 1) {
          const q = $('questionText').textContent;
          const items = [...document.querySelectorAll('.kw-choice')].map((c) => c.textContent);
          $('btnReveal').click();
          list.push({ q, items, right: [...document.querySelectorAll('.kw-choice')].findIndex((c) => c.classList.contains('kw-choice--correct')), marks: document.querySelectorAll('.kw-choice--correct').length, answer: $('answerText').textContent, why: $('answerExplanation').textContent });
          $('btnNext').click();
        }
        const summary = !document.getElementById('screen-summary').hidden;
        $('btnBackTop').click();
        return { list, summary };
      }, w.name);
      runs += 1;
      if (!seen.summary) check(`${w.id}: 4問でまとめへ進む`, false);
      if (SPREAD.includes(w.id) && new Set(seen.list.map((x) => x.right)).size === 1) same += 1;
      for (const x of seen.list) {
        if (!todo.delete(x.q)) continue;
        const d = w.questions.find((q) => q.q === x.q);
        check(`${w.id}「${x.q.slice(0, 18)}…」の画面が、データと同じ`, x.items.join('|') === d.choices.map((c, i) => NUM[i] + c).join('|') && x.marks === 1 && x.right === d.answerIndex && x.answer === `${NUM[d.answerIndex]} ${d.choices[d.answerIndex]}` && x.why === d.explanation, x);
      }
    }
    if (todo.size) left.push(w.id, ...todo);
  }
  check('136問ぜんぶ、画面に出た', left.length === 0, left);
  check('並べかえた8テーマで、4問とも同じ番号になる回はない', same === 0, [same, runs]);

  // ── 直した3つの文・せまい画面 ──
  const all = wazas.flatMap((w) => w.questions);
  const ball = all.find((q) => q.q.includes('サッカーボール'));
  check('ボールの問題: 答えは「スポーツで使う大きなボール」', ball.choices[ball.answerIndex] === 'スポーツで使う大きなボール' && ball.explanation.includes('することの名前'), ball);
  check('驚きを先に言う話し方: 例文は、驚きが先', all.some((q) => /「なんと、つかまらずに最後まで逃げ切れたんだ！ 公園で/.test(q.q)));
  check('うさぎの問題: 解説は「前に」', all.some((q) => q.explanation.includes('前に「大きな声で鳴いていた」という説明が付いていても')));
  check('言葉づかい: 温度は「測る」・「実際」は漢字', !/温度計で計っ|実さい/.test(JSON.stringify(wazas)) && all.some((q) => q.choices.includes('温度計で測った方')) && all.some((q) => q.q.includes('実際はどれくらい')));
  check('かさの問題: 解説が、選択肢の「出かけた」にもふれている', all.some((q) => q.choices.includes('かさを持って出かけた') && q.explanation.includes('「出かけた」だけだと、かさを持っていったことが伝わりません。')));
  for (const [name, width, height] of [['320', 320, 568], ['pc', 1280, 720]]) {
    const p = await L.open('kotoba-theme', { width, height });
    for (const text of ['サッカーボール', 'なんと、つかまらずに', '耳の長いうさぎ', '温度計で測った', '実際はどれくらい', 'かさを持って出かけた']) {
      const w = wazas.find((x) => x.questions.some((q) => q.q.includes(text)));
      if (!w) { check(`「${text}」の問題がある`, false); continue; }
      for (let i = 0; i < 60; i += 1) {
        await p.evaluate((n) => { document.getElementById('wazaFold').open = true; [...document.querySelectorAll('#wazaGroups button')].find((b) => b.textContent.includes(n)).click(); }, w.name);
        let hit = false;
        for (let k = 0; k < 4 && !hit; k += 1) {
          // 続けて押すと受けつけない間があるので、画面の中から直接押す
          hit = await p.evaluate((t) => {
            const found = document.getElementById('questionText').textContent.includes(t);
            document.getElementById('btnReveal').click();
            if (!found) document.getElementById('btnNext').click();
            return found;
          }, text);
        }
        if (hit) break;
        await p.evaluate(() => document.getElementById('btnBackTop').click());
      }
      check(`${name}: 「${text}」の画面で、横にはみ出さない`, (await L.overflow(p)) <= 0);
      await L.sleep(400);
      await L.shot(p, `theme-${name}-${text.slice(0, 4)}`);
      await p.evaluate(() => document.getElementById('btnQuizBack').click());
    }
  }
  await L.finish();
})().catch((e) => { console.error(e); process.exit(1); });
