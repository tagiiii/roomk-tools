// どのルーム型でも使う操作（画面の文字を手がかりにする）。アプリごとの lib.cjs を使う検査からも読み込める
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 見えているボタンを、文字で押す（アイコンの文字は数えない）
async function clickText(c, re) {
  await c.page.waitForFunction((src) => {
    const labelOf = (b) => { const n = b.cloneNode(true); n.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove()); return n.textContent.replace(/\s+/g, ''); };
    const b = [...document.querySelectorAll('button')].find((x) => !x.disabled && x.getClientRects().length && new RegExp(src).test(labelOf(x)));
    if (b) b.click();
    return !!b;
  }, re.source, { timeout: 10000 });
}

// 読み込み直さずに、トップの画面から同じルームへ入る（前のルームの片付けが残っていないかを見る）
async function joinHere(c, name, code) {
  const input = (src) => c.page.waitForFunction((s) => [...document.querySelectorAll('input')].find((x) => x.getClientRects().length && new RegExp(s, 'i').test(x.id))?.id, src, { timeout: 10000 }).then((h) => h.jsonValue());
  await clickText(c, /^ルームに(参加する|入る)/);
  await c.page.fill('#' + (await input('code')), code);
  await c.page.fill('#' + (await input('nick|name')), name);
  await clickText(c, /^参加する$/);
}
// トップの画面にいるか（アプリごとに画面の名前がちがうので、「ルームを作る」のボタンで見る）
const atTop = () => (document.querySelector('.active')?.id === 'screen-top')
  || [...document.querySelectorAll('button')].some((b) => /ルームを(つくる|作る)/.test(b.textContent) && b.getClientRects().length > 0);
// 入口の欄（作る・参加する）が、まだ見えているか。席だけができていて、本人は「使われています」で止まっていることがある
const onForm = () => [...document.querySelectorAll('button')].some((b) => {
  const n = b.cloneNode(true);
  n.querySelectorAll('.material-symbols-rounded').forEach((x) => x.remove());
  return b.getClientRects().length > 0 && /^ルームを(つくる|作る|作成)|^参加する$/.test(n.textContent.replace(/\s+/g, ''));
});
// ルームの中の画面にいるか
const inRoom = async (c) => !(await c.page.evaluate(atTop)) && !(await c.page.evaluate(onForm));
// ホストのボタンでルームを閉じる。確かめの画面を出すアプリでは、その中のボタンも押す（「やめる」は、閉じるのをやめるボタンのことがあるので押さない）
async function closeRoom(c) {
  await clickText(c, /(ルームを閉じる|ルームをとじる|解散する|退出する|トップ(へ|に)(戻る|もどる)|やめる)$/);
  await sleep(400);
  await c.page.evaluate((src) => {
    const box = [...document.querySelectorAll('[role=dialog], [role=alertdialog], dialog')].filter((d) => d.getClientRects().length).pop();
    const b = box && [...box.querySelectorAll('button')].filter((x) => !x.disabled && x.getClientRects().length && new RegExp(src).test(x.textContent.replace(/\s+/g, ''))).pop();
    if (b) b.click();
  }, '(閉じる|とじる|解散する|退出する)$');
}

// 待合室から、ゲームをはじめる。先に決めておくことがあるアプリは、それも済ませる
const startButton = (app) => (app === 'kossori-word' ? /お題をくばる/ : /(はじめる|始める|スタート|開始)(する)?(（.*）)?$/);
async function beforeStart(c, app) {
  if (app === 'ikutsu-ieru') await c.page.fill('#w-theme-input', '丸いもの');
  if (app === 'kossori-word') await clickText(c, /おまかせでえらぶ$/);
  if (app === 'quiz') await clickText(c, /雑学3択クイズ/);
}
async function pressStart(c, app) {
  await beforeStart(c, app);
  await clickText(c, startButton(app));
}

module.exports = { clickText, joinHere, closeRoom, atTop, inRoom, startButton, beforeStart, pressStart };
