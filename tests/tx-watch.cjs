// 書き込みの順番の見張り（2026-12-28）。検査は、PLAYWRIGHT にこのファイルを渡すと、中身を変えずに見張り付きで流れる。
//
//   export PLAYWRIGHT_BASE=（playwright のフォルダ。いつも PLAYWRIGHT に入れているもの）
//   PLAYWRIGHT=$PWD/tests/tx-watch.cjs node tests/kotoba-dash/e2e1.cjs
//
// 1本ずつ流す（まとめて流す tests/playthrough/run.cjs は、最後の1行しか出さない）。tests/career-sugoroku は PW_PATH のほうに渡す。
//
// 見つけるもの: 自分の「ルームの一部だけ」の transaction（子）の返事を待っているあいだに、同じ端末が「ルーム全体」の transaction（親）を、
//   決まる前に自分の画面へ出す形（3つめの引数が false でない）で始めた所。そのあいだに届いた、ほかの人の書き込みが消える
//   （しくみと直し方は docs/development/rtdb.md「Realtime Database 実装ルール」）。
// 終わりに、呼び出し口ごとの回数と、見張った画面・transaction の数を出す。本当に重なっていたら、終了コードを1にする。
//   - 重なった: 直すか、読んで分ける（親か子が何も書かずにやめたときは、消えない）
//   - 遅い回線なら重なる: 返事が来てから TX_WINDOW ミリ秒（はじめは 400）のあいだに始めた。手元のエミュレーターは返事が速く、返事待ちに重なりにくいので、
//     近いものも出す。もう直した所（重なるときだけ false にする所）と、子の返事を待ってから進む作りの所も、ここに出つづける
//   - 出さずに待っている親のあとに始めた子: 子a → 親（false）→ 子b の順。子b の場所をほかの人も書きかえるなら、その書き込みが消えるので、
//     子b も false にする（torisetsu-kaijo の quietWaiting）。自分しか書かない場所なら、そのままでよい
//   - 見張った画面か transaction が 0: 見張れていない（SDK のないページ・chromium.launch で開いていない画面）。「ない」とは言えない
// 見つけないもの: 検査で押していない順番。子 →（update などで画面が変わる）→ 親 のように離れた組もあるので、コードも読む
const pw = require(process.env.PLAYWRIGHT_BASE || 'playwright');
const WINDOW = Number(process.env.TX_WINDOW || 400);
const MARK = '[[tx-watch]] ';

// ページの中で動く。SDK を読み込んだあとに、transaction の入口だけを包む（中身は変えない）
function hook({ WINDOW, MARK }) {
  const timer = setInterval(() => {
    const P = window.firebase?.database?.Reference?.prototype;
    if (!P) return;
    clearInterval(timer);
    const original = P.transaction;
    const live = new Set();
    console.debug(MARK + JSON.stringify({ page: 1 }));
    const pathOf = (ref) => decodeURIComponent(new URL(ref.toString()).pathname);
    const callers = () => (new Error().stack || '').split('\n').slice(3)
      .map((l) => l.match(/^\s*at (?:async )?(?:([^\s(]+) )?\(?(?:https?:\/\/[^/]+)?(\/[^?:)]*)?[^:)]*:(\d+):\d+\)?$/))
      .filter((m) => m && !/firebase|playwright/.test(m[2] || ''))
      .slice(0, 4).map((m) => `${m[1] || ''}@${(m[2] || '').split('/').filter(Boolean).pop() || ''}:${m[3]}`).join(' < ');
    P.transaction = function transaction(update, onComplete, applyLocally) {
      const path = pathOf(this);
      const now = performance.now();
      live.forEach((t) => { if (t.end !== null && now - t.end > WINDOW) live.delete(t); });
      const own = { path, starting: true, end: null };
      own.quiet = applyLocally === false && [...live].some((t) => !t.starting && t.end === null && t.path.startsWith(path + '/')); // 子の返事を、出さずに待っている親
      console.debug(MARK + JSON.stringify({ tx: 1 }));
      if (applyLocally !== false) {
        // 子を始めた時の知らせの中から始めた親（starting）は、子といっしょに送られるので消えない
        const waiting = [...live].filter((t) => !t.starting && t.path.startsWith(path + '/'));
        const from = waiting.length ? callers() : '';
        waiting.forEach((t) => console.debug(MARK + JSON.stringify({ child: t.path.slice(path.length), gap: t.end === null ? -1 : Math.round(now - t.end), from })));
        const quiet = [...live].filter((t) => t.quiet && t.end === null && path.startsWith(t.path + '/'));
        const after = quiet.length ? callers() : '';
        quiet.forEach((t) => console.debug(MARK + JSON.stringify({ after: path.slice(t.path.length), from: after })));
      }
      live.add(own);
      let result;
      try { result = original.call(this, update, onComplete, applyLocally); }
      catch (error) { own.end = performance.now(); throw error; }   // はじめの計算で止まったもの。始まっていないので、返事は待っていない
      finally { own.starting = false; }
      // 受け取りのない失敗が、見張り付きのときも画面のエラーに出るよう、終わりを見た Promise のほうを返す
      return new Promise((resolve, reject) => {
        result.then((value) => { own.end = performance.now(); resolve(value); }, (error) => { own.end = performance.now(); reject(error); });
      });
    };
  }, 0);
}

const found = new Map();
const later = new Map();
const seen = { page: 0, tx: 0 };
function listen(page) {
  if (page.__txWatch) return;
  page.__txWatch = true;
  page.on('console', (message) => {
    const text = message.text();
    if (!text.startsWith(MARK)) return;
    const one = JSON.parse(text.slice(MARK.length));
    if (one.page) { seen.page += 1; return; }
    if (one.tx) { seen.tx += 1; return; }
    // 名前や番号のちがいをまとめる（最後の1つを * にする）
    if (one.after) {
      const key = `子 ${one.after.replace(/\/[^/]+$/, '/*')} ← ${one.from}`;
      later.set(key, (later.get(key) || 0) + 1);
      return;
    }
    const key = `子 ${one.child.replace(/\/[^/]+$/, '/*')} ← 親 ${one.from}`;
    const row = found.get(key) || { real: 0, near: [] };
    if (one.gap < 0) row.real += 1; else row.near.push(one.gap);
    found.set(key, row);
  });
}

const launch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (options) => {
  const browser = await launch(options);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    await context.addInitScript(hook, { WINDOW, MARK });
    context.on('page', listen);
    return context;
  };
  return browser;
};

process.on('exit', () => {
  const size = `（見張った画面 ${seen.page}・transaction ${seen.tx}）`;
  if (!seen.tx) { console.log('見張り: 見張れていない' + size); return; }
  console.log((found.size || later.size ? '見張り: 下の組がある' : '見張り: 重なる組はない') + size);
  let real = 0;
  for (const [key, row] of found) {
    real += row.real;
    const near = row.near.sort((a, b) => a - b);
    console.log(`見張り: 重なった ${row.real}回・遅い回線なら重なる ${near.length}回${near.length ? `（返事の ${near.slice(0, 5).join('・')} ミリ秒あと）` : ''} :: ${key}`);
  }
  for (const [key, count] of later) console.log(`見張り: 出さずに待っている親のあとに始めた子 ${count}回（ほかの人も書きかえる場所なら、その子も false にする） :: ${key}`);
  if (real && !process.exitCode) process.exitCode = 1;
});

module.exports = pw;
