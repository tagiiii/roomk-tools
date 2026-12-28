// ことばシャッフル: 同じ文字でできる別の言葉も正解にする・はじめから答えの並びにならない・点と結果
const L = require('./lib.cjs');
const { check } = L;
const { pathToFileURL } = require('url');

// 別の言葉も正解にする語（2026-12-28 オーナー判断）
const ALT = {
  さくら: ['くらさ', 'らくさ'], くるま: ['まくる', 'まるく'], りんご: ['ごりん'], とけい: ['けいと'], きつね: ['ねつき'], いるか: ['かるい', 'いかる'], さかな: ['さなか'], あひる: ['あるひ'],
  たいよう: ['ようたい'], しんぶん: ['ぶんしん'], すいとう: ['とうすい'], たいやき: ['やきたい'], くつした: ['つくした'], たまねぎ: ['ねぎたま'], はなびら: ['はならび'], からあげ: ['あかげら'],
};
const key = (s) => [...s].sort().join('');
const read = (page) => page.evaluate(() => ({
  tiles: [...document.querySelectorAll('.ks-tile')].map((t) => t.textContent).join(''),
  result: document.getElementById('feedbackResult').textContent, word: document.getElementById('feedbackWord').textContent,
  right: document.querySelectorAll('.ks-slot--correct').length, shown: !document.getElementById('feedbackArea').hidden,
}));
// 言葉のとおりに、文字を1つずつ押す
const arrange = (page, word) => page.evaluate((w) => {
  for (const ch of w) [...document.querySelectorAll('.ks-tile:not(.ks-tile--used)')].find((t) => t.textContent === ch).click();
}, word);

(async () => {
  const { WORDS } = await import(pathToFileURL(L.APPS + '/kotoba-shuffle/words.js').href);
  // ── データ ──
  for (const w of WORDS) {
    for (const a of w.alt || []) check(`データ: ${w.word} の別の言葉 ${a} は、同じ文字でできている`, key(a) === key(w.word) && a !== w.word);
    check(`データ: ${w.word} の文字数`, [...w.word].length === w.difficulty, w.difficulty);
  }
  for (const [w, list] of Object.entries(ALT)) check(`データ: ${w} に、別の言葉がある`, JSON.stringify(WORDS.find((x) => x.word === w)?.alt) === JSON.stringify(list));
  const all = WORDS.flatMap((w) => [w.word, ...(w.alt || [])]);
  check('データ: 同じ文字の問題どうしが、かち合わない', new Set(WORDS.map((w) => w.difficulty + key(w.word))).size === WORDS.length);
  check('データ: 同じ言葉が2回入っていない', new Set(all).size === all.length);

  // ── 遊ぶ: 3文字と4文字は、別の言葉を全部ためすまで。5文字と6文字は1回ずつ ──
  await L.start();
  const page = await L.open('kotoba-shuffle');
  const todo = new Map(Object.entries(ALT).map(([w, list]) => [w, [...list, w]]));
  let starts = 0; let sameStart = 0; let wrongTried = false;
  for (const [level, chars] of [['easy', 3], ['normal', 4], ['hard', 5], ['expert', 6]]) {
    const left = () => [...todo].some(([w, list]) => [...w].length === chars && list.length);
    for (let round = 0; round < 250 && (round === 0 || left()); round += 1) {
      await page.evaluate((id) => { document.querySelector(`[data-level="${id}"]`).click(); document.getElementById('btnStart').click(); }, level);
      for (let q = 0; q < 5; q += 1) {
        const { tiles } = await read(page);
        const item = WORDS.find((w) => w.difficulty === chars && key(w.word) === key(tiles));
        starts += 1;
        if ([item.word, ...(ALT[item.word] || [])].includes(tiles)) sameStart += 1;
        const list = todo.get(item.word);
        const target = list?.length ? list.shift() : item.word;
        await arrange(page, target);
        const got = await read(page);
        const text = target === item.word ? `答え: ${item.word}` : `「${target}」もことばだね！ もう1つの答え: ${item.word}`;
        if (list || got.result !== '正解！' || got.word !== text) {
          check(`${item.word} の文字で「${target}」と並べると正解`, got.shown && got.result === '正解！' && got.right === chars, got);
          check(`「${target}」のときの文`, got.word === text, got.word);
        }
        if (target === 'ぶんしん') await L.shot(page, 'shuffle-alt');
        await page.evaluate(() => document.getElementById('btnNext').click());
      }
      const score = await page.textContent('#endScore');
      if (score !== '5 / 5') check('別の言葉も1問ぶんの点になる', false, score);
      await page.evaluate(() => document.getElementById('btnBackTop').click());
    }
    check(`${chars}文字: 別の言葉を全部ためした`, !left(), [...todo].filter(([w, l]) => [...w].length === chars && l.length).map(([w]) => w));
  }
  check('はじめから答えの並びになっている問題はない', sameStart === 0, [sameStart, starts]);
  // ── まちがえたとき・せまい画面 ──
  const phone = await L.open('kotoba-shuffle', { width: 320, height: 568 });
  for (let i = 0; i < 40 && !wrongTried; i += 1) {
    await phone.click('[data-level="normal"]');
    await phone.click('#btnStart');
    const { tiles } = await read(phone);
    const item = WORDS.find((w) => w.difficulty === 4 && key(w.word) === key(tiles));
    const bad = [...item.word].reverse().join('');
    if (!item.alt?.includes(bad) && bad !== item.word) {
      for (const ch of bad) await phone.click(`.ks-tile:not(.ks-tile--used):text-is("${ch}")`);
      const got = await read(phone);
      check('言葉にならない並びは「おしい！」', got.result === 'おしい！' && got.word === `答え: ${item.word}`, [bad, got]);
      wrongTried = true;
    }
    await phone.goto(phone.url());
  }
  check('まちがいの並びをためした', wrongTried);
  // 別の言葉で正解したとき、2つの文が、せまい画面でもそれぞれ途中で折れない
  let parts = null;
  for (let i = 0; i < 80 && !parts; i += 1) {
    await phone.click('[data-level="normal"]');
    await phone.click('#btnStart');
    const { tiles } = await read(phone);
    const item = WORDS.find((w) => w.difficulty === 4 && w.alt?.length && key(w.word) === key(tiles));
    if (item) {
      for (const ch of item.alt[0]) await phone.click(`.ks-tile:not(.ks-tile--used):text-is("${ch}")`);
      parts = await phone.$$eval('#feedbackWord span', (els) => els.map((e) => [e.textContent, e.getBoundingClientRect().height < parseFloat(getComputedStyle(e).fontSize) * 2]));
      check('320px: 2つの文が、どちらも1行に収まる', JSON.stringify(parts) === JSON.stringify([[`「${item.alt[0]}」もことばだね！`, true], [`もう1つの答え: ${item.word}`, true]]), parts);
    } else await phone.goto(phone.url());
  }
  check('320px で、別の言葉の正解をためした', !!parts);
  check('320px の画面で、横にはみ出さない', (await L.overflow(phone)) <= 0, await L.overflow(phone));
  await L.shot(phone, 'shuffle-320');
  await L.finish();
})().catch((e) => { console.error(e); process.exit(1); });
