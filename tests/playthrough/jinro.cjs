// 人狼ゲームを、はじめから終わりまで遊ぶ（GM・参加者4人。1人はスマホ、1人は小さいスマホ）
//  A. GMも遊ぶ5人: 初日の夜 → 同票 → 決選投票で追放 → 騎士が守る → 同票で追放なし → 同じ人は続けて守れない → ハンターが一緒に退場させる → 人狼の勝ち
//  B. もう一度・GMは進行役（4人）: 霊媒師の結果 → 夜にハンターが人狼を一緒に退場させて、村人の勝ちに変わる
//  C. もう一度（5人）: 狂信者・退場した占い師の夜・猫又が人狼を一緒に退場させる
//  D. もう一度（5人）: 占いで妖狐と背徳者が退場 → 参加者の退出 → GMが閉じる
//  E. 別の人がGMのルーム（前のGMは参加者。4人と進行役）: てるてる坊主の勝ち。前のルームのGM用のボタンが残らない
//  F. もう一度（5人）: てるてる坊主は2日目より前だと勝てない → 妖狐の勝ち（横取り）
//  G. もう一度（5人）: 神様は全員の役を知っている・生き残ると勝ち。共有者は、もう1人がだれかを知っている
//  H. もう一度（5人）: 1日目の夜から切れていた人（できるだけ人狼）が、2日目の夜に戻る。前の日の画面のままにならず、ねらう人をえらべる
//  I. もう一度（5人）: 役職の確認で切れた人が、次のゲームの役職の確認に戻る。前のゲームの役のままにならない
//  J. もう一度（5人）: 追放されたハンターと一緒に退場した人を、選び終わってからみんなに知らせる。次の日には残らない
//  K. もう一度（5人）: 猫又の相手がハンターで、ハンターの相手が妖狐（背徳者もあとを追う）。3人の名前が出る
//  L. もう一度・GMは進行役（4人）: 猫又と一緒に退場した人を、すぐに知らせる
//  M. もう一度（4人）: 猫又の相手がハンターで、通信が切れたので待たずに進む。ハンターの名前だけが出る
//  N. もう一度・GMも遊ぶ5人: 夜にねらわれたハンターが、朝にパン屋をえらぶ。パンの行は、退場の行より前に出る
// 勝ち負けは、apps/jinro/AGENTS.md「勝敗判定」から、この検査の中で別に計算してくらべる
const L = require('./lib.cjs')('jinro');
const { check, sees, hides, press, scene, room } = L;

const TEAM = { 人狼: 'wolf', 狂人: 'wolf', 狂信者: 'wolf', てるてる坊主: 'third', 神様: 'third', 妖狐: 'third', 背徳者: 'third' };
const ROLES = ['村人', '占い師', '霊媒師', '騎士', 'パン屋', '共有者', '猫又', 'ハンター', '人狼', '狂人', '狂信者', 'てるてる坊主', '神様', '妖狐', '背徳者'];
// 生きている人の役から勝ちを決める。人狼が0人なら村人、人狼が村人チームの人数以上なら人狼。どちらでも妖狐がいれば妖狐
function judge(roles) {
  if (!roles.length) return '引き分け';
  const wolves = roles.filter((r) => r === '人狼').length;
  const village = roles.filter((r) => !TEAM[r]).length;
  if (wolves && wolves < village) return null;
  return (roles.includes('妖狐') ? '妖狐' : wolves ? '人狼チーム' : '村人チーム') + 'の勝利！';
}

L.main(async () => {
  const H = await L.newClient('GM');
  const A = await L.newClient('あお', { viewport: { width: 375, height: 812 } });
  const B = await L.newClient('みみ', { viewport: { width: 320, height: 640 } });
  const C = await L.newClient('そら', { viewport: { width: 700, height: 800 } });
  const D = await L.newClient('うみ', { viewport: { width: 700, height: 800 } });
  const all = [H, A, B, C, D];
  // いまの回: who 名前→画面、gm GMの画面、role 名前→役、alive 生きている人
  let code, who, gm, role, alive, day;
  const by = (r) => Object.keys(role).find((n) => role[n] === r);
  const others = (...n) => Object.keys(who).filter((x) => !n.includes(x)).map((x) => who[x]);
  const guests = () => all.filter((c) => c !== gm);
  const winner = () => judge(alive.map((n) => role[n]));
  const out = (n) => { alive = alive.filter((x) => x !== n); };

  async function setRoles(want) {
    for (const r of ROLES) {
      const now = Number(await L.text(gm, '#rc-' + r));
      const step = (want[r] || 0) - now;
      for (let i = 0; i < Math.abs(step); i++) await gm.page.locator(`.role-config-row:has(#rc-${r}) button`).nth(step > 0 ? 1 : 0).click();
      await L.waitText(gm, '#rc-' + r, String(want[r] || 0));
    }
  }
  // 役職を配って、全員がカードを見て、夜へ
  async function deal(name, want, extra = {}) {
    await setRoles(want);
    await press(gm, /^ゲームスタート$/);
    const r = await room(code, `${name}: 役職が配られる`, (x) => x.status === 'role');
    role = Object.fromEntries(Object.entries(r.players).filter(([, p]) => p.role).map(([n, p]) => [n, p.role]));
    alive = Object.keys(role);
    day = 1;
    const dealt = Object.values(role).sort().join();
    check(`${name}: 配られた役は設定のとおり`, dealt === Object.entries(want).flatMap(([k, n]) => Array(n).fill(k)).sort().join(), dealt);
    await Promise.all(alive.map(async (n) => {
      await sees(who[n], `${name}: 自分の役`, role[n], { sel: '#role-flip-card' });
      const info = extra[role[n]]?.(n);
      if (info) await sees(who[n], `${name}: ${role[n]}だけが知っていること`, info, { sel: '#role-extra-info' });
      else check(`${name}: ${role[n]}には、ほかの人の役は出ない`, !(await L.visible(who[n], '#role-extra-info')));
      await press(who[n], /./, { sel: '#role-flip-card' });
      await press(who[n], /^確認した！$/);
    }));
    await sees(gm, `${name}: 全員準備OK`, '夜フェーズへ');
    await hides(guests(), `${name}: 夜へ進むボタンはGMだけ`, '夜フェーズへ');
    if (name === 'A') await scene('役職確認', all);
    await press(gm, /^夜フェーズへ$/);
    await sees(all, `${name}: 1日目の夜`, '1日目の夜');
    await hides(guests(), `${name}: 夜の行動状況はGMだけ`, ['行動状況', '朝を迎える']);
  }
  const options = (c, id) => c.page.$$eval(`#${id} option`, (o) => o.map((x) => x.value).filter(Boolean).sort().join());
  const names = (list) => [...list].sort().join();
  const pick = async (n, id, target, btn) => { await L.waitVisible(who[n], '#' + id); await who[n].page.selectOption('#' + id, target); await press(who[n], btn); };
  const seer = (t) => pick(by('占い師'), 'seer-target', t, /^占う$/);
  const guard = (t) => pick(by('騎士'), 'knight-target', t, /^守る$/);
  const bite = (t) => pick(by('人狼'), 'wolf-vote-target', t, /^投票する$/);
  // 朝を迎える。lines は全員に出る文、seen は占い師だけに出る文
  async function morning(name, lines, seen) {
    await press(gm, /^朝を迎える$/);
    await sees(all, `${name}: ${day}日目の朝`, [`${day}日目の朝`, ...lines]);
    if (seen) {
      await sees(who[by('占い師')], `${name}: 占いの結果`, seen);
      await hides(others(by('占い師')), `${name}: 占いの結果は占い師だけ`, '昨夜占った');
    }
  }
  async function toVote(name) {
    await press(gm, /^昼の討論へ$/);
    await sees(all, `${name}: ${day}日目の昼`, [`${day}日目の昼`, /[45]:\d\d/]);
    for (const [n, c] of Object.entries(who)) {
      if (role[n]) await sees(c, `${name}: 昼は自分の役だけ`, `あなたの役職：${role[n]}`);
      else await sees(c, `${name}: 昼は進行役とわかる`, 'あなたは進行役です');
      await hides(c, `${name}: ほかの役は出ない`, ROLES.filter((r) => r !== role[n]), { sel: '#screen-day' });
    }
    const dead = await gm.page.$$eval('#day-player-list .player-item.dead .player-name', (x) => x.map((e) => e.firstChild.data.trim()));
    check(`${name}: 退場した人の印`, names(dead) === names(Object.keys(role).filter((n) => !alive.includes(n))), dead);
    await press(gm, /^投票フェーズへ|投票/);
    await sees(all, `${name}: 投票`, /誰を追放しますか？|投票しています/);
  }
  // votes = { 投票する人: 入れる人 }
  async function vote(name, votes) {
    const list = Object.entries(votes);
    for (const [i, [n, t]] of list.entries()) {
      await press(who[n], new RegExp(`^${t}$`), { sel: '#vote-btns button' });
      if (i < list.length - 1) await sees(who[n], `${name}: 投票した人数`, `${i + 1}/${alive.length}人が投票済み`);
    }
  }
  const everyone = (target, second) => Object.fromEntries(alive.map((n) => [n, n === target ? second : target]));
  async function expel(name, target) {
    await sees(all, `${name}: 追放`, `${target}さんを追放しました`);
    out(target);
  }
  async function finish(name, title, kami) {
    await sees(all, `${name}: 結果は「${title}」`, title, { sel: '#result-banner' });
    if (kami) await sees(all, `${name}: 神様も勝ち`, '神様も勝利です'); else await hides(all, `${name}: 神様の文は出ない`, '神様も勝利');
    await sees(all, `${name}: 全員の役`, Object.keys(role).map((n) => new RegExp(n + '(あなた)?(GM)?' + role[n])), { sel: '#result-role-list' });
    const dead = await A.page.$$eval('#result-role-list .dead .player-name', (x) => x.map((e) => e.firstChild.data.trim()));
    check(`${name}: 結果でも、退場した人がわかる`, names(dead) === names(Object.keys(role).filter((n) => !alive.includes(n))), dead);
    await hides(guests(), `${name}: もう一度はGMだけ`, 'もう一度');
  }
  async function again(name) {
    await press(gm, /^もう一度/);
    await sees(all, `${name}: 待合室に戻る`, '参加者5人');
    await hides(all, `${name}: 退場や準備の印が残らない`, ['退場', '準備OK', '切断中'], { sel: '#w-player-list' });
  }
  // 一緒に退場した人の知らせ（追放の画面・朝の画面で同じ文）
  const TOGETHER = 'も一緒に退場しました';
  const together = (...n) => n.map((x) => x + 'さん').join('と') + TOGETHER;
  // 猫又と一緒に退場する人は、GMの画面のくじ引きで決まる。くじの目を n に合わせる
  const takes = (cat, n) => gm.page.evaluate(async ([c, want]) => {
    const r = (await state.roomRef.get()).val();
    const list = alivePlaying(r, r.players).map(([x]) => x).filter((x) => x !== c);
    window.__random = window.__random || Math.random;
    Math.random = () => (list.indexOf(want) + 0.5) / list.length;
  }, [cat, n]);
  const fair = () => gm.page.evaluate(() => { if (window.__random) Math.random = window.__random; });
  const hostPlays = async (on) => { await gm.page.setChecked('#set-host-plays', on); await sees(gm, `進行役の切りかえ ${on}`, on ? /\/5人(?!（)/ : '/4人（GMは進行役）', { sel: '#role-total' }); };

  // ── A. 待合室 ──
  code = await L.createRoom(H, 'ほすと');
  const h = (await L.roomOf(code)).host;
  await sees(H, 'A: 1人のときの案内', ['4人以上でスタートできます（あと3人）', code]);
  for (const [c, n] of [[A, 'あお'], [B, 'みみ'], [C, 'そら'], [D, 'うみ']]) await L.joinRoom(c, n, code);
  who = { [h]: H, あお: A, みみ: B, そら: C, うみ: D };
  gm = H;
  await sees(all, 'A: 5人が並ぶ', ['参加者5人', ...Object.keys(who)]);
  await hides([A, B, C, D], 'A: 役職の設定とスタートはGMだけ', ['役職設定', 'ゲームスタート', code]);
  await sees(H, 'A: 人数が合わないと始められない', '役職の合計(4)と参加者数(5)を合わせてください');
  check('A: 人数が合わないと押せない', await H.page.isDisabled('#btn-start'));
  await setRoles({ 占い師: 1, 狂人: 1, 村人: 3 });
  await sees(H, 'A: 人狼がいないと始められない', '人狼を1人以上設定してください');
  await scene('待合室', all);

  // ── A. 1日目 ──
  await deal('A', { 占い師: 1, 騎士: 1, ハンター: 1, 人狼: 1, 狂人: 1 });
  let [se, kn, hu, wo, ma] = ['占い師', '騎士', 'ハンター', '人狼', '狂人'].map(by);
  await sees(who[wo], 'A: 初日の人狼はおそわない', ['初日の夜はおそいません', 'ほかに人狼はいません']);
  await sees(who[kn], 'A: 初日の騎士は守らない', '初日の夜は守らなくて大丈夫です');
  check('A: 占う相手は自分のほか全員', await options(who[se], 'seer-target') === names(alive.filter((n) => n !== se)));
  check('A: みんなの行動がすむまで、朝にできない', await H.page.isDisabled('#btn-resolve-night'));
  await scene('1日目の夜', all);
  await seer(ma);
  await morning('A', ['初日の夜はおだやかに明けました'], `昨夜占った${ma}は人狼ではありませんでした`);
  await toVote('A');
  await sees(H, 'A: 初日は投票なしにもできる', '初日の投票（GM）');
  await vote('A', { [se]: wo, [kn]: wo, [wo]: ma, [hu]: ma, [ma]: kn });
  await sees(H, 'A: 同票', ['同票です。どうしますか？（GM）', '決選投票をする', '今日は誰も追放しない']);
  await hides([A, B, C, D], 'A: 同票の選択はGMだけ', '同票です');
  await scene('同票', all);
  await press(H, /^決選投票をする$/);
  await sees(all, 'A: 決選投票', '決選投票');
  await Promise.all(alive.map(async (n) => {
    const shown = await who[n].page.$$eval('#vote-btns button span:first-child', (x) => x.map((e) => e.textContent));
    check(`A: 決選は同票の2人だけ [${n}]`, names(shown) === names([wo, ma].filter((x) => x !== n)), shown);
  }));
  await vote('A 決選', { [se]: wo, [kn]: ma, [wo]: ma, [hu]: ma, [ma]: wo });
  await expel('A', ma);
  check('A: まだ勝ち負けは決まらない', winner() === null);

  // ── A. 2日目 ──
  await press(H, /^続ける$/);
  day = 2;
  await sees(all, 'A: 2日目の夜', '2日目の夜');
  await sees(who[ma], 'A: 退場した人は眠る', '夜は静かに眠りましょう');
  check('A: ねらえるのは、生きているほかの3人', await options(who[wo], 'wolf-vote-target') === names([se, kn, hu]));
  await Promise.all([seer(wo), guard(hu), bite(hu)]);
  await morning('A', ['昨夜は誰も退場しませんでした'], `昨夜占った${wo}は人狼でした`);
  await hides(all, 'A: 守られたら、だれの名前も出ない', '退場しました');
  await toVote('A');
  await hides(H, 'A: 2日目は、投票なしのボタンは出ない', '初日の投票');
  await vote('A 2日目', { [se]: wo, [kn]: wo, [wo]: se, [hu]: se });
  await press(H, /^今日は誰も追放しない$/);
  await sees(all, 'A: 追放なし', '今日は誰も追放されませんでした');

  // ── A. 3日目 ──
  await press(H, /^続ける$/);
  day = 3;
  await sees(all, 'A: 3日目の夜', '3日目の夜');
  await L.waitVisible(who[kn], '#knight-target');
  check('A: 前の夜に守った人は、続けて守れない', await options(who[kn], 'knight-target') === names([se, kn, wo]), await options(who[kn], 'knight-target'));
  await Promise.all([seer(kn), guard(kn), bite(hu)]);
  await morning('A', [`${hu}さんが人狼に選ばれて退場しました`], `昨夜占った${kn}は人狼ではありませんでした`);
  out(hu);
  await sees(who[hu], 'A: ハンターが選ぶ', ['一緒に退場する相手を選んでください', se, kn, wo], { sel: '#morning-hunter-panel' });
  await hides(others(hu), 'A: 選ぶのはハンターだけ', '一緒に退場する相手を選んでください');
  await hides(all, 'A: 選び終わるまでは、だれの名前も出さない', TOGETHER);
  await scene('ハンターが選ぶ', all);
  await press(who[hu], new RegExp(`^${se}$`), { sel: '#morning-hunter-btns button' });
  out(se);
  await sees(all, 'A: 朝の画面で、一緒に退場した人をみんなに知らせる', [`${hu}さんが人狼に選ばれて退場しました`, together(se)]);
  await scene('朝に一緒に退場した人', all);
  await press(H, /^昼の討論へ$/);
  check('A: 期待は人狼の勝ち', winner() === '人狼チームの勝利！');
  await finish('A', winner());
  await scene('結果', all);

  // ── B. GMは進行役・4人 ──
  await again('B');
  // 共有者は2人1組（AGENTS.md「2人セット」）。待合室で足せるか
  await H.page.locator('.role-config-row:has(#rc-共有者) button').nth(1).click();
  await L.sleep(300);
  check('B: 「＋」で共有者を2人にできる', (await L.text(H, '#rc-共有者')) === '2', await L.text(H, '#rc-共有者'));
  await hostPlays(false);
  await deal('B', { 霊媒師: 1, ハンター: 1, 村人: 1, 人狼: 1 });
  let vi;
  [hu, wo, vi] = ['ハンター', '人狼', '村人'].map(by);
  const me = by('霊媒師');
  await sees(H, 'B: 進行役の夜', ['進行役', 'みんなの行動がそろったら「朝を迎える」を押してね']);
  await hides([A, B, C, D], 'B: 前の回で退場した人にも、眠る文は残らない', '眠りましょう');
  await morning('B', ['初日の夜はおだやかに明けました']);
  await hides(all, 'B: 前の回の占いの結果は残らない', '昨夜占った');
  await toVote('B');
  await sees(H, 'B: 進行役は投票しない', ['進行役は投票しません', '0/4人が投票済み']);
  await vote('B', everyone(vi, wo));
  await expel('B', vi);
  await press(H, /^続ける$/);
  day = 2;
  await sees(who[me], 'B: 霊媒師の結果', `昨日追放された${vi}は人狼ではなかった`);
  await hides(others(me), 'B: 霊媒の結果は霊媒師だけ', '昨日追放された');
  await scene('霊媒師の夜', all);
  await press(who[me], /^確認した$/);
  await bite(hu);
  await morning('B', [`${hu}さんが人狼に選ばれて退場しました`]);
  out(hu);
  check('B: ここでは人狼が勝つ人数', winner() === '人狼チームの勝利！');
  await press(who[hu], new RegExp(`^${wo}$`), { sel: '#morning-hunter-btns button' });
  out(wo);
  await sees(all, 'B: 朝の画面で、一緒に退場した人をみんなに知らせる', together(wo));
  await press(H, /^昼の討論へ$/);
  check('B: 一緒に退場した人を引くと村人の勝ち', winner() === '村人チームの勝利！');
  await finish('B', winner());

  // ── C. 狂信者・退場した占い師・猫又 ──
  await again('C');
  await hostPlays(true);
  await deal('C', { 占い師: 1, 猫又: 1, 村人: 1, 人狼: 1, 狂信者: 1 }, { 狂信者: () => ['人狼プレイヤー', by('人狼')] });
  [se, wo, vi] = ['占い師', '人狼', '村人'].map(by);
  const cat = by('猫又');
  const fan = by('狂信者');
  await seer(fan);
  await morning('C', ['初日の夜はおだやかに明けました'], `昨夜占った${fan}は人狼ではありませんでした`);
  await toVote('C');
  await vote('C', everyone(se, wo));
  await expel('C', se);
  await press(H, /^続ける$/);
  day = 2;
  await sees(who[se], 'C: 退場した占い師の夜', ['2日目の夜', '眠りましょう']);
  await hides(who[se], 'C: 退場した占い師に、占う案内は出ない', '誰を占いますか？');
  await sees(who[wo], 'C: 人狼の夜', '今夜、誰をねらいますか？');
  check('C: 人狼に、狂信者がだれかは伝わらない（ねらう相手に、生きているほかの全員が並ぶ）', await options(who[wo], 'wolf-vote-target') === names([cat, fan, vi]), await options(who[wo], 'wolf-vote-target'));
  await scene('退場した人の夜', all);
  await bite(cat);
  await morning('C', [`${cat}さんが人狼に選ばれて退場しました`, `${wo}さんが猫又と一緒に退場しました`]);
  out(cat); out(wo);
  await press(H, /^昼の討論へ$/);
  await finish('C', winner());

  // ── D. 占いで妖狐が退場 ──
  await again('D');
  await deal('D', { 占い師: 1, パン屋: 1, 人狼: 1, 妖狐: 1, 背徳者: 1 }, { 背徳者: () => ['妖狐プレイヤー', by('妖狐')] });
  let fox = by('妖狐');
  await seer(fox);
  await morning('D', [`${fox}さんが占われて退場しました`, `${by('背徳者')}さんが妖狐のあとを追って退場しました`, 'パン屋さんから焼きたてのパンが届きました'], `昨夜占った${fox}は妖狐でした（占いで退場）`);
  out(fox); out(by('背徳者'));
  await toVote('D');
  await vote('D', everyone(by('人狼'), by('パン屋')));
  await expel('D', by('人狼'));
  await press(H, /^続ける$/);
  await finish('D', winner());
  await press(A, /^退出する$/);
  await sees(A, 'D: 参加者は退出できる', ['ルームを作る', 'ルームに参加する']);
  await room(code, 'D: 退出した人は一覧から消える', (r) => r && !r.players.あお);
  await press(H, /^退出する$/);
  await room(code, 'D: GMが退出すると、ルームは消える', (r) => r === null);
  await sees([B, C, D], 'D: 残った人に知らせる', ['GMがルームを終了しました', 'ルームを作る']);

  // ── E. 前のGMが、ページを開いたまま、ほかの人のルームに入る ──
  await press(A, /^ルームを作る（GM）$/);
  await A.page.fill('#host-nickname', 'あお');
  await press(A, /^ルームを作成する$/);
  await L.waitVisible(A, '#screen-waiting');
  code = await L.text(A, '#w-room-code');
  gm = A;
  for (const [c, n] of [[H, 'ほしの'], [B, 'みみ'], [C, 'そら'], [D, 'うみ']]) {
    await press(c, /^ルームに参加する$/);
    await c.page.fill('#guest-nickname', n);
    await c.page.fill('#guest-code', code.toLowerCase());
    await press(c, /^参加する$/);
    await sees(c, 'E: 続けて別のルームに入れる', ['参加者', n, 'あお']);
  }
  who = { あお: A, ほしの: H, みみ: B, そら: C, うみ: D };
  await sees(all, 'E: 5人そろう', '参加者5人');
  await hostPlays(false);
  await deal('E', { 村人: 2, 人狼: 1, てるてる坊主: 1 });
  await morning('E', ['初日の夜はおだやかに明けました']);
  await toVote('E');
  await vote('E', everyone(by('てるてる坊主'), by('人狼')));
  await expel('E', by('てるてる坊主'));
  await press(A, /^続ける$/);
  await finish('E', 'てるてる坊主の勝利！'); // 4人なら1日目から勝てる

  // ── F. 5人だと、てるてる坊主は2日目から ──
  await again('F');
  await hostPlays(true);
  await deal('F', { 村人: 2, 人狼: 1, てるてる坊主: 1, 妖狐: 1 });
  await morning('F', ['初日の夜はおだやかに明けました']);
  await toVote('F');
  await vote('F', everyone(by('てるてる坊主'), by('人狼')));
  await expel('F', by('てるてる坊主'));
  await press(A, /^続ける$/);
  day = 2;
  await sees(all, 'F: 1日目に追放されても、まだ終わらない', '2日目の夜');
  fox = by('妖狐');
  await bite(fox);
  await morning('F', ['昨夜は誰も退場しませんでした']);
  await toVote('F');
  await vote('F', everyone(by('人狼'), fox));
  await expel('F', by('人狼'));
  await press(A, /^続ける$/);
  await finish('F', winner());

  // ── G. 神様と共有者 ──
  await again('G');
  await deal('G', { 共有者: 2, 占い師: 1, 人狼: 1, 神様: 1 }, {
    神様: () => ['全員の役職', ...Object.keys(role).map((n) => n + '：' + role[n])],
    共有者: (n) => ['あなたの共有者', Object.keys(role).find((x) => x !== n && role[x] === '共有者')],
  });
  await seer(by('神様'));
  await morning('G', ['初日の夜はおだやかに明けました'], `昨夜占った${by('神様')}は人狼ではありませんでした`);
  await toVote('G');
  await vote('G', everyone(by('人狼'), by('神様')));
  await expel('G', by('人狼'));
  await press(A, /^続ける$/);
  await finish('G', winner(), true);

  // ── H. 1日目の夜から切れていた人が、2日目の夜に戻る ──
  await again('H');
  await deal('H', { 村人: 3, 騎士: 1, 人狼: 1 });
  const wolf = by('人狼');
  const gmName = Object.keys(who).find((n) => who[n] === gm);
  const away = wolf !== gmName ? wolf : alive.find((n) => n !== gmName); // 切れるのは、GMではない人（役はくじ引き）。できるだけ人狼
  const [gone, other] = alive.filter((n) => ![wolf, gmName, away].includes(n));
  const online = (c, on) => c.page.evaluate((x) => { firebase.database()[x ? 'goOnline' : 'goOffline'](); }, on);
  await online(who[away], false);
  const here = all.filter((c) => c !== who[away]);
  await press(gm, /^朝を迎える$/);
  await sees(here, 'H: 1日目の朝', '1日目の朝');
  await press(gm, /^昼の討論へ$/);
  await sees(here, 'H: 1日目の昼', '1日目の昼');
  await press(gm, /^投票フェーズへ|投票/);
  for (const n of alive.filter((x) => x !== away)) await press(who[n], new RegExp(`^${n === gone ? other : gone}$`), { sel: '#vote-btns button' });
  await press(gm, /除いて決める/);
  await sees(here, 'H: 切れた人を待たずに決める', `${gone}さんを追放しました`);
  out(gone);
  await press(gm, /^続ける$/);
  day = 2;
  await sees(here, 'H: 2日目の夜', '2日目の夜');
  await sees(who[away], 'H: 切れている人は、前の日の画面のまま', '1日目の夜');
  await online(who[away], true);
  await sees(who[away], 'H: 戻った人に、2日目の夜の画面が出る', '2日目の夜');
  await hides(all, 'H: 初日の案内は残らない', '初日の夜は');
  await L.waitVisible(who[wolf], '#wolf-vote-target');
  check('H: 人狼がねらえるのは、生きているほかの人', await options(who[wolf], 'wolf-vote-target') === names(alive.filter((n) => n !== wolf)), await options(who[wolf], 'wolf-vote-target'));
  await bite(other);
  if (alive.includes(by('騎士'))) await guard(alive.find((n) => n !== other && n !== by('騎士')));
  await morning('H', [`${other}さんが人狼に選ばれて退場しました`]);
  out(other);
  await toVote('H');
  await vote('H', everyone(wolf, alive.find((n) => n !== wolf)));
  await expel('H', wolf);
  await press(gm, /^続ける$/);
  await finish('H', winner());

  // ── I. 役職の確認で切れた人が、次のゲームの役職の確認に戻る（前のゲームの役のままにならない） ──
  await again('I');
  await setRoles({ 村人: 4, 人狼: 1 });
  await press(gm, /^ゲームスタート$/);
  let r = await room(code, 'I: 役職が配られる', (x) => x.status === 'role');
  const was = Object.keys(r.players).find((n) => n !== gmName && r.players[n].role === '村人');
  await sees(who[was], 'I: 切れる前の役', '村人', { sel: '#role-flip-card' });
  await online(who[was], false);
  const end = () => L.rest('PATCH', `${L.ROOMS}/${code}`, { status: 'result', winner: 'village' }); // 終わったことにする（途中の遊びは、ほかの場面で見ている）
  await end();
  const rest = all.filter((c) => c !== who[was]);
  await press(gm, /^もう一度/);
  await sees(rest, 'I: 切れた人をのぞいて、待合室に戻る', '参加者5人');
  await setRoles({ 占い師: 1, 霊媒師: 1, 騎士: 1, ハンター: 1, 人狼: 1 }); // 村人がいないので、切れた人の役は、前とかならずちがう
  await press(gm, /^ゲームスタート$/);
  r = await room(code, 'I: 次のゲームの役が配られる', (x) => x.status === 'role');
  const now = r.players[was].role;
  check('I: 切れた人の役が変わる', now !== '村人', now);
  await sees(who[was], 'I: 切れている人は、前のゲームの役のまま', '村人', { sel: '#role-flip-card' });
  await online(who[was], true);
  await sees(who[was], 'I: 戻った人に、いまの役が出る', now, { sel: '#role-flip-card' });
  for (const n of Object.keys(r.players)) { await press(who[n], /./, { sel: '#role-flip-card' }); await press(who[n], /^確認した！$/); }
  await press(gm, /^夜フェーズへ$/);
  await sees(all, 'I: 次のゲームの1日目の夜', '1日目の夜');
  await sees(who[was], 'I: 夜の画面も、いまの役', now, { sel: '#screen-night' });

  // ── J. ハンターを追放。選び終わってから、一緒に退場した人をみんなに知らせる ──
  await end();
  await again('J');
  await deal('J', { ハンター: 1, 騎士: 1, 村人: 1, 人狼: 1, 狂人: 1 });
  [hu, kn, vi, wo, ma] = ['ハンター', '騎士', '村人', '人狼', '狂人'].map(by);
  await morning('J', ['初日の夜はおだやかに明けました']);
  await toVote('J');
  await vote('J', everyone(hu, wo));
  await expel('J', hu);
  await sees(who[hu], 'J: 追放されたハンターが選ぶ', ['一緒に退場する相手を選んでください', kn, vi, wo, ma], { sel: '#hunter-choice-panel' });
  await hides(all, 'J: 選び終わるまでは、だれの名前も出さない', TOGETHER);
  await press(who[hu], new RegExp(`^${ma}$`), { sel: '#hunter-btns button' });
  out(ma);
  await sees(all, 'J: 追放の画面で、一緒に退場した人をみんなに知らせる', [`${hu}さんを追放しました`, together(ma)]);
  await scene('一緒に退場した人', all);
  await press(gm, /^続ける$/);
  day = 2;
  await sees(all, 'J: 2日目の夜', '2日目の夜');
  await room(code, 'J: 次の夜には、ルームから消えている', (x) => !x.execTogether);
  await Promise.all([guard(vi), bite(vi)]);
  await morning('J', ['昨夜は誰も退場しませんでした']);
  await hides(all, 'J: 次の朝に、前の日の名前は残らない', TOGETHER);
  await toVote('J');
  await vote('J 2日目', { [kn]: wo, [vi]: kn, [wo]: vi });
  await press(gm, /^今日は誰も追放しない$/);
  await sees(all, 'J: 追放なし', '今日は誰も追放されませんでした');
  await hides(all, 'J: 追放なしの画面に、前の日の名前は残らない', ['を追放しました', TOGETHER]);

  // ── K. 猫又の相手がハンター、その相手が妖狐 ──
  await end();
  await again('K');
  await deal('K', { 猫又: 1, ハンター: 1, 妖狐: 1, 背徳者: 1, 人狼: 1 }, { 背徳者: () => ['妖狐プレイヤー', by('妖狐')] });
  let cat2 = by('猫又');
  [hu, fox, wo] = ['ハンター', '妖狐', '人狼'].map(by);
  const after = by('背徳者');
  await morning('K', ['初日の夜はおだやかに明けました']);
  await toVote('K');
  await takes(cat2, hu);
  await vote('K', everyone(cat2, wo));
  await expel('K', cat2);
  out(hu);
  await sees(who[hu], 'K: 猫又と一緒に退場したハンターが選ぶ', ['一緒に退場する相手を選んでください', fox, after, wo], { sel: '#hunter-choice-panel' });
  await fair();
  await hides(all, 'K: ハンターが選んでいるあいだは、猫又の相手の名前もまだ出さない', TOGETHER);
  await press(who[hu], new RegExp(`^${fox}$`), { sel: '#hunter-btns button' });
  out(fox); out(after);
  await sees(all, 'K: 一緒に退場した3人の名前が出る', [`${cat2}さんを追放しました`, together(hu, fox, after)]);
  await scene('一緒に退場した3人', all);
  await press(gm, /^続ける$/);
  await finish('K', winner());

  // ── L. 猫又と一緒に退場した人（ハンターでない人）は、すぐに知らせる ──
  await again('L');
  await hostPlays(false);
  await deal('L', { 猫又: 1, ハンター: 1, 村人: 1, 人狼: 1 });
  cat2 = by('猫又');
  [hu, vi, wo] = ['ハンター', '村人', '人狼'].map(by);
  await morning('L', ['初日の夜はおだやかに明けました']);
  await toVote('L');
  await takes(cat2, vi);
  await vote('L', everyone(cat2, wo));
  await expel('L', cat2);
  out(vi);
  await sees(all, 'L: 猫又と一緒に退場した人を知らせる', [`${cat2}さんを追放しました`, together(vi)]);
  await fair();
  await press(gm, /^続ける$/);
  await finish('L', winner());

  // ── M. 猫又の相手のハンターの通信が切れて、待たずに進む ──
  await again('M');
  await deal('M', { 猫又: 1, ハンター: 1, 村人: 1, 人狼: 1 });
  cat2 = by('猫又');
  [hu, vi, wo] = ['ハンター', '村人', '人狼'].map(by);
  await morning('M', ['初日の夜はおだやかに明けました']);
  await toVote('M');
  await takes(cat2, hu);
  await vote('M', everyone(cat2, wo));
  await expel('M', cat2);
  out(hu);
  await sees(gm, 'M: ハンターを待っている', `${hu}さんが、一緒に退場する相手を選んでいます`);
  await fair();
  await online(who[hu], false);
  await sees(gm, 'M: 通信が切れたら、待たずに進める', [`${hu}さんを待っています（通信が切れています）`, '待たずに進む']);
  await hides(all, 'M: 待っているあいだは、名前を出さない', TOGETHER);
  await press(gm, /^待たずに進む$/);
  await sees(all.filter((c) => c !== who[hu]), 'M: 待たずに進むと、それまでに退場した人の名前が出る', together(hu));
  await online(who[hu], true);
  await sees(who[hu], 'M: 戻った人にも、同じ文が出る', together(hu));
  await press(gm, /^続ける$/);
  await finish('M', winner());

  // ── N. 夜にねらわれたハンターが、朝にパン屋をえらぶ ──
  await again('N');
  await hostPlays(true);
  await deal('N', { ハンター: 1, パン屋: 1, 村人: 1, 人狼: 1, 狂人: 1 });
  const baker = by('パン屋');
  [hu, wo] = ['ハンター', '人狼'].map(by);
  await L.rest('PATCH', `${L.ROOMS}/${code}`, { day: 2 });
  day = 2;
  await sees(all, 'N: 2日目の夜', '2日目の夜');
  await bite(hu);
  const [bread, killed] = ['パンが届きました', `${hu}さんが人狼に選ばれて退場しました`];
  await morning('N', [bread, killed]);
  await press(who[hu], new RegExp(`^${baker}$`), { sel: '#morning-hunter-btns button' });
  out(hu);
  out(baker);
  await sees(all, 'N: 一緒に退場した人を知らせる', together(baker));
  // 「も一緒に」のあとにパンの行が来ると、一緒に退場した人はパン屋ではないように読める
  for (const c of all) {
    const log = await c.page.$$eval('#morning-log .morning-entry-text', (x) => x.map((e) => e.textContent.trim()));
    const [i, j, k] = [bread, killed, together(baker)].map((t) => log.findIndex((x) => x.includes(t)));
    check('N: パンの行は、退場の行より前に出る', i >= 0 && i < j && k === j + 1, log);
  }
  await press(gm, /^昼の討論へ$/);
  await finish('N', winner());

  // ── 閉じる ──
  await press(A, /^退出する$/);
  await sees([H, B, C, D], 'N: 残った人に知らせる', 'GMがルームを終了しました');
});
