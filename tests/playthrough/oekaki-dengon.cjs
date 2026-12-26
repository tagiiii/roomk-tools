// お絵描き伝言ゲームを、はじめから終わりまで遊ぶ（ホスト・参加者4人）
//  A. 進行役のホストと3人（奇数。3回）: 時間切れ（書きかけ・おまかせ）→ 描く（形・1つ戻す・全部消す・なおす・白紙のまましめきる）→ 絵を文に → 見せあいを1枚ずつ → おしまい
//  B. もう一回あそぶ → 参加者の入れかわり。ホストも描く4人（偶数。1回減って3回）: 全員おまかせ → 途中で抜けて入りなおす → 抜けたままの人 → まとめて見せる・終える
//  C. もう一回 → 書きかけのまま、途中で終わる → 参加者の退出 → ルームを閉じる
// どの列をだれが担当するか・回数は、apps/oekaki-dengon/AGENTS.md「回し方」から、この検査の中で別に計算してくらべる
// 絵は、描いた画面・回ってきた画面・見せあい・おしまいのキャンバスの点が、ぜんぶ同じかを見る
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs')('oekaki-dengon');
const { check, sees, hides, press, scene, room } = L;

const source = fs.readFileSync(path.join(__dirname, '../../apps/oekaki-dengon/index.html'), 'utf8');
const esc = (s) => s.replace(/\s+/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = (s) => new RegExp(`^${esc(s)}$`);
// 列 c の k 回目の担当は、c 番目の人から k 人うしろ
const authorOf = (order, c, k) => order[(c + k) % order.length];
const chainOf = (order, name, k) => (order.indexOf(name) - k + order.length) % order.length;

// キャンバスの中身のしるし（同じ点なら同じ）。何も描いていなければ '白紙'
const inks = (c, sel) => c.page.evaluate((s) => [...document.querySelectorAll(s)].filter((cv) => cv.checkVisibility()).map((cv) => {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let h = 7; let ink = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] && (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250)) ink += 1;
    h = (Math.imul(h, 31) + d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) | 0;
  }
  return ink ? `${ink}:${h}` : '白紙';
}), sel);
async function sameInk(clients, label, sel, want) {
  for (const c of clients) {
    const until = Date.now() + 6000;
    let got;
    do { got = await inks(c, sel); if (got.join() === want.join()) break; await L.sleep(80); } while (Date.now() < until);
    check(`${label} [${c.label}]`, got.join() === want.join(), { got, want });
  }
}
// キャンバスの上を、指のように引く（場所は、はばと高さの割合）
async function draw(c, points) {
  const cv = c.page.locator('#draw-canvas');
  await cv.scrollIntoViewIfNeeded();
  const b = await cv.boundingBox();
  const at = ([x, y]) => [b.x + b.width * x, b.y + b.height * y];
  await c.page.mouse.move(...at(points[0]));
  await c.page.mouse.down();
  for (const p of points.slice(1)) await c.page.mouse.move(...at(p), { steps: 4 });
  await c.page.mouse.up();
}
const write = (c, t) => c.page.locator('#play-text').fill(t);

L.main(async () => {
  const H = await L.newClient('ホスト');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 1280, height: 720 } });
  const D = await L.newClient('りく', { viewport: { width: 375, height: 667 } });
  const asked = []; // 確かめの文（土台が「はい」と答える）
  for (const c of [H, A, B, C, D]) c.page.on('dialog', (d) => asked.push(c.label + d.message()));

  // 1列ぶんのアルバムの文字（upto 枚めくったところ）
  const albumText = (g, c, upto) => Array.from({ length: upto }, (_, k) => {
    const e = g.art[c][k];
    const head = authorOf(g.order, c, k) + 'さん' + (k === 0 ? 'のお題' : k % 2 ? 'が描いた' : 'が書いた') + (e.auto ? 'おまかせ' : '');
    if (k % 2) return head + (e.ink === '白紙' ? '（白紙）' : '');
    return head + (k === 0 ? 'お題' : '') + (e.t || '（何も書かれなかったよ）');
  }).join('');
  const albumInk = (g, c, upto) => g.art[c].slice(0, upto).filter((_, k) => k % 2).map((e) => e.ink);
  const album = async (clients, label, sel, g, c, upto) => {
    await sees(clients, label, exact(albumText(g, c, upto)), { sel });
    await sameInk(clients, label + '（絵）', sel + ' canvas', albumInk(g, c, upto));
  };
  const begin = async (code, g, members, rounds) => {
    await press(H, /^始める$/);
    const r = await room(code, `${g.name} はじまる`, (x) => x.status === 'playing' && x.match?.order);
    g.order = r.match.order;
    g.art = g.order.map(() => []);
    check(`${g.name} 描く人がそろう`, [...g.order].sort().join() === [...members].sort().join(), g.order);
    check(`${g.name} 回数`, r.match.rounds === rounds, r.match.rounds);
    return r.match;
  };

  // ── A. 待合室 ──
  const code = await L.createRoom(H, 'ほすと');
  const host = (await L.roomOf(code)).host;
  await L.joinRoom(A, 'あお', code);
  await L.joinRoom(B, 'みみ', code);
  await sees(H, 'A 2人では、あと1人とわかる', ['描く人2人', '描く人が3人そろうと始められるよ（いま2人）', code]);
  check('A 2人では始められない', await H.page.isDisabled('#btn-start'));
  await L.open(D, '?room=' + code);
  await D.page.fill('#top-guest-nickname', 'あお');
  await press(D, /^参加する$/);
  await sees(D, 'A 同じ名前では入れない', 'その名前は使われているよ');
  await L.joinRoom(C, 'そら', code);
  await H.page.selectOption('#set-draw-sec', '0');
  await sees([A, B, C], 'A 参加者にも設定が見える', ['書く時間は1分、描く時間は制限なし', 'ホストが始めるのを待っているよ', '描く人3人', host + 'ホスト進行役']);
  await sees(H, 'A 3人で3回', ['3人で3回まわすよ', '制限なしの回は、みんなが完了するまで待つよ']);
  await hides([A, B, C], 'A 始めるボタンはホストだけ', /始める(?!のを)/);
  await scene('待合室', [H, A, B, C]);

  // ── A. 1回目: 書く（時間切れ） ──
  const g = { name: 'A' };
  await begin(code, g, ['あお', 'みみ', 'そら'], 3);
  const who = { あお: A, みみ: B, そら: C, りく: D, [host]: H };
  const kids = () => g.order.map((n) => who[n]);
  await sees(kids(), 'A 1回目: お題を書く', ['1回目/全3回', '残り', 'お題を書こう', '完了0/3人']);
  await sees(H, 'A 1回目: 進行役は様子だけ', ['みんながお題を書いているよ', ...g.order.map((n) => n + '書いてる…')]);
  check('A 進行役に書く欄は出ない', !(await L.visible(H, '#play-text')));
  await press(D, /^参加する$/);
  await D.page.fill('#top-guest-nickname', 'りく');
  await press(D, /^参加する$/);
  await sees(D, 'A 途中からは入れない', 'もう始まっているよ。終わったら入れるよ');
  const [p0, p1, p2] = kids();
  await press(p0, /^完了$/);
  await sees(p0, 'A 空欄では完了できない', 'お題を書いてね');
  await write(p0, 'ぼうしをかぶったサメ');
  await press(p0, /^完了$/);
  await sees(p0, 'A 完了したら待つ', ['完了！ほかの人を待っているよ', '完了1/3人']);
  await write(p1, 'そらとぶ <b>くじら</b>'); // 完了は押さない。3人目は何も書かない
  await sees(H, 'A 完了した人がわかる', g.order.map((n, i) => n + (i === 0 ? '完了' : '書いてる…')).join(''), { sel: '#play-host-list' });
  await hides([H, p1, p2], 'A ほかの人のお題は見えない', ['ぼうし', 'くじら']);
  await scene('お題を書く', [H, A, B, C]);
  await L.sleep(500); // 書きかけが送られるのを待ってから、残り時間を短くする（1分待たないため）
  await L.rest('PATCH', `${L.ROOMS}/${code}/ctl/match`, { deadline: Date.now() + 1500 });
  await sees([p1, p2], 'A 時間切れを知らせる', '時間になったよ');
  await sees(kids(), 'A 時間切れで2回目へ', ['2回目/全3回', '制限時間なし', 'この文を絵にしよう', '完了0/3人']);
  const auto = (await room(code, 'A 何も書かなかった人は、おまかせが入る', (r) => r.art?.m1?.c2?.s0?.t)).art.m1.c2.s0.t;
  check('A おまかせは、用意したお題', source.includes(`'${auto}'`), auto);
  g.art[0][0] = { t: 'ぼうしをかぶったサメ' };
  g.art[1][0] = { t: 'そらとぶ <b>くじら</b>' };
  g.art[2][0] = { t: auto, auto: true };

  // ── A. 2回目: 描く ──
  for (const n of g.order) {
    const c = chainOf(g.order, n, 1);
    await sees(who[n], 'A 2回目: 1つ前の人のお題が回ってくる', exact('お題' + g.art[c][0].t), { sel: '#material-text-wrap' });
    await hides(who[n], 'A 2回目: ほかの列は見えない', g.art.filter((_, i) => i !== c).map((e) => e[0].t));
  }
  await hides(H, 'A 2回目: 進行役にお題は見えない', g.art.map((e) => e[0].t));
  await draw(p0, [[0.2, 0.3], [0.5, 0.7], [0.8, 0.3]]);
  const one = (await inks(p0, '#draw-canvas'))[0];
  await press(p0, null, { sel: '#tool-colors button', nth: 3 });
  await press(p0, /^丸$/);
  await draw(p0, [[0.3, 0.2], [0.7, 0.8]]);
  const two = (await inks(p0, '#draw-canvas'))[0];
  check('A 線と丸が描ける', one !== '白紙' && two !== '白紙' && one !== two, { one, two });
  await press(p0, /^1つ戻す$/);
  await sameInk([p0], 'A 1つ戻すと、丸だけ消える', '#draw-canvas', [one]);
  await press(p0, /^塗りつぶし$/);
  await draw(p0, [[0.1, 0.9]]);
  await press(p0, /^完了$/);
  await draw(p1, [[0.1, 0.1], [0.9, 0.9]]);
  await p1.page.locator('#tool-clear').dblclick();
  check('A 全部消すは、すばやく2回押しただけでは消えない', (await inks(p1, '#draw-canvas'))[0] !== '白紙');
  await L.sleep(600);
  await press(p1, /^もう一度押すと消える$/);
  await sameInk([p1], 'A 全部消すと、白紙', '#draw-canvas', ['白紙']);
  await draw(p1, [[0.2, 0.8], [0.5, 0.2], [0.8, 0.8]]);
  await press(p1, /^完了$/);
  await sees(p1, 'A 2人が完了', '完了2/3人');
  const before = (await inks(p1, '#draw-canvas'))[0];
  await draw(p1, [[0.1, 0.5], [0.9, 0.5]]);
  await sameInk([p1], 'A 完了のあとは、描いても足されない', '#draw-canvas', [before]);
  await press(p1, /^なおす$/);
  await sees(p1, 'A なおすと、完了が1人にもどる', '完了1/3人');
  await draw(p1, [[0.1, 0.5], [0.9, 0.5]]);
  await press(p1, /^完了$/);
  await scene('絵を描く', [H, A, B, C]);
  await sees(H, 'A ホストに2人の完了が届く', new RegExp('完了.*完了'), { sel: '#play-host-list' });
  for (const [i, c] of [[0, p0], [1, p1], [2, p2]]) g.art[chainOf(g.order, g.order[i], 1)][1] = { ink: (await inks(c, '#draw-canvas'))[0] };
  check('A 描いた2枚はちがう絵で、3枚目は白紙', new Set(g.art.map((e) => e[1].ink)).size === 3 && g.art[1][1].ink === '白紙', g.art);
  await press(H, /^しめきって次へ$/);
  check('A しめきる前に確かめる', asked.some((t) => t.startsWith('ホスト') && t.includes('まだ完了していない人がいるよ')), asked);

  // ── A. 3回目: 絵を文に ──
  for (const n of g.order) {
    const c = chainOf(g.order, n, 2);
    const e = g.art[c][1];
    await sees(who[n], 'A 3回目: 絵が回ってくる', ['3回目/全3回', 'この絵を文にしよう', ...(e.ink === '白紙' ? ['白紙だったよ'] : [])]);
    await sameInk([who[n]], 'A 3回目: 1つ前の人の絵', '#material-canvas', [e.ink]);
    check('A 3回目: 書く欄は空', (await who[n].page.inputValue('#play-text')) === '');
    await hides(who[n], 'A 3回目: もとのお題は見えない', [...g.art.map((x) => x[0].t), 'おまかせ']);
    g.art[c][2] = { t: `${n}が見た絵` };
  }
  await sees(H, 'A 最後の回のボタン', 'しめきって見せあいへ');
  await scene('絵を文に', [H, A, B, C]);
  for (const n of g.order) { await write(who[n], `${n}が見た絵`); await press(who[n], /^完了$/); }

  // ── A. 見せあい（1枚ずつ） ──
  const four = [H, A, B, C];
  for (let c = 0; c < 3; c++) {
    await sees(four, `A 見せあい ${c + 1}列目`, [`${c + 1}/3列目`, `${g.order[c]}さんのお題から`]);
    for (let u = 1; u <= 3; u++) {
      await album(four, `A 見せあい ${c + 1}列目の${u}枚`, '#show-album', g, c, u);
      if (c === 0 && u === 3) await scene('見せあい', four);
      await press(H, u < 3 ? /^つぎへ$/ : c < 2 ? /^つぎの人のお題へ$/ : /^おしまいにする$/);
    }
  }
  await sees(four, 'A おしまい', ['おしまい！', '列を選んで見返せるよ']);
  await hides([A, B, C], 'A もう一回・閉じるはホストだけ', ['もう一回あそぶ', 'ルームを閉じる']);
  for (const [i, c] of [[1, A], [2, B], [0, C], [2, H]]) {
    await press(c, new RegExp(g.order[i] + '$'), { sel: '#end-chips button' });
    await album([c], `A おしまい: ${i + 1}列目を見返す`, '#end-album', g, i, 3);
  }
  await scene('おしまい', four);

  // ── B. もう一回（みみが抜けて、りくが入る。ホストも描く） ──
  await press(H, /^もう一回あそぶ$/);
  await sees([A, B, C], 'B 待合室にもどる', 'ホストが始めるのを待っているよ');
  await press(B, /^退出する$/);
  await sees(B, 'B 退出したらトップ', 'ルームに参加する');
  await L.joinRoom(D, 'りく', code);
  await H.page.click('label.oek-check');
  await H.page.selectOption('#set-text-sec', '0');
  await sees(H, 'B 4人なら、1回減らして3回', ['描く人4人', '4人で3回まわすよ']);
  await hides([H, A], 'B 抜けた人は並ばない', 'みみ');
  await room(code, 'B 前の回の文と絵は消える', (r) => !r.art);
  const g2 = { name: 'B' };
  await begin(code, g2, [host, 'あお', 'そら', 'りく'], 3);
  for (const [c, n] of g2.order.entries()) {
    await sees(who[n], 'B 1回目から', ['1回目/全3回', '制限時間なし', 'お題を書こう']);
    check('B 前の回の文は残らない', (await who[n].page.inputValue('#play-text')) === '');
    await press(who[n], /^おまかせ$/);
    g2.art[c][0] = { t: await who[n].page.inputValue('#play-text') };
  }
  check('B おまかせのお題は、重ならない', new Set(g2.art.map((e) => e[0].t)).size === 4 && g2.art.every((e) => source.includes(`'${e[0].t}'`)), g2.art);
  await hides(H, 'B ホストの様子の欄に、お題は出ない', g2.art.map((e) => e[0].t), { sel: '#play-host' });
  for (const n of g2.order) await press(who[n], /^完了$/);
  for (const n of g2.order) await sees(who[n], 'B 2回目: 1つ前の人のお題', ['2回目/全3回', 'お題' + g2.art[chainOf(g2.order, n, 1)][0].t]);
  for (const n of g2.order) await sameInk([who[n]], 'B 描く紙は白紙から', '#draw-canvas', ['白紙']);
  // そらが途中で抜けて、同じ名前で入りなおす
  await draw(C, [[0.2, 0.2], [0.8, 0.6]]);
  await draw(C, [[0.8, 0.2], [0.2, 0.6]]);
  const half = await inks(C, '#draw-canvas');
  await press(C, /^退出する$/);
  await sees(H, 'B 抜けた人がわかる', 'そら描いてる…通信が切れています');
  await L.joinRoom(C, 'そら', code);
  await sees(C, 'B 入りなおすと、つづきから', ['2回目/全3回', g2.art[chainOf(g2.order, 'そら', 1)][0].t]);
  await sameInk([C], 'B 描きかけも残る', '#draw-canvas', half);
  for (const [i, n] of g2.order.entries()) {
    await draw(who[n], [[0.1 + i * 0.2, 0.1], [0.1 + i * 0.2, 0.9]]);
    g2.art[chainOf(g2.order, n, 1)][1] = { ink: (await inks(who[n], '#draw-canvas'))[0] };
    await press(who[n], /^完了$/);
  }
  // りくが最後の回で抜けたまま
  for (const n of g2.order) await sameInk([who[n]], 'B 3回目: 1つ前の人の絵', '#material-canvas', [g2.art[chainOf(g2.order, n, 2)][1].ink]);
  await scene('ホストも描く回', [H, A, C, D]);
  await press(D, /^退出する$/);
  await sees(D, 'B 途中の退出でもトップへ', 'ルームに参加する');
  for (const n of g2.order) {
    g2.art[chainOf(g2.order, n, 2)][2] = { t: n === 'りく' ? '' : `${n}の答え` };
    if (n !== 'りく') { await write(who[n], `${n}の答え`); await press(who[n], /^完了$/); }
  }
  await sees(H, 'B 3人が完了', '完了3/4人');
  await press(H, /^しめきって見せあいへ$/);
  const three = [H, A, C];
  await album(three, 'B 見せあいは1枚目から', '#show-album', g2, 0, 1);
  await press(H, /^この列をまとめて見せる$/);
  await album(three, 'B まとめて見せる', '#show-album', g2, 0, 3);
  await press(H, /^つぎの人のお題へ$/);
  await album(three, 'B 2列目', '#show-album', g2, 1, 1);
  await A.page.reload();
  await album([A], 'B 読みこみなおしても、つづきから', '#show-album', g2, 1, 1);
  await press(H, /^そのほかの操作/);
  await press(H, /^見せあいを終える$/);
  await sees(three, 'B おしまい', 'おしまい！');
  for (const c of three) for (let i = 0; i < 4; i++) {
    await press(c, null, { sel: '#end-chips button', nth: i });
    await album([c], `B おしまい: まだ見せていない列も見返せる ${i + 1}`, '#end-album', g2, i, 3);
  }

  // ── C. もう一回 → 途中で終わる → 解散 ──
  await press(H, /^もう一回あそぶ$/);
  await sees([A, C], 'C 待合室', '描く人3人');
  const g3 = { name: 'C' };
  await begin(code, g3, [host, 'あお', 'そら'], 3);
  await sees(three, 'C 1回目から', ['1回目/全3回', 'お題を書こう']);
  await write(A, 'かきかけのお題');
  await L.sleep(500);
  await press(H, /^そのほかの操作/);
  await press(H, /^途中で終わる$/);
  await sees(three, 'C 途中で終わると、見せあい', ['見せあい', '1/3列目']);
  const r3 = await room(code, 'C 書いていない人は、おまかせ', (r) => [0, 1, 2].every((c) => r.art?.m3?.['c' + c]?.s0?.t));
  g3.order.forEach((n, c) => { g3.art[c][0] = n === 'あお' ? { t: 'かきかけのお題' } : { t: r3.art.m3['c' + c].s0.t, auto: true }; });
  for (let c = 0; c < 3; c++) {
    await album(three, `C ここまでの分だけ ${c + 1}列目`, '#show-album', g3, c, 1);
    await press(H, c < 2 ? /^つぎの人のお題へ$/ : /^おしまいにする$/);
  }
  await sees(three, 'C おしまい', 'おしまい！');
  await album(three, 'C おしまいに前の回の絵は出ない', '#end-album', g3, 0, 1);
  await press(A, /^退出する$/);
  await sees(A, 'C 参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await press(H, /^ルームを閉じる$/);
  await sees(H, 'C ホストもトップへ', 'ルームに参加する');
  await sees(C, 'C 残っていた人に知らせる', ['閉じ', 'ルームに参加する']);
  await room(code, 'C ルームは消える', (r) => r === null);
});
