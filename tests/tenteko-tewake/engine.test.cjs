// てんてこてわけ: engine.js と data.js だけの確かめ（Node だけで動く）
const path = require('path');
const assert = require('assert');
const DATA = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'data.js'));
const E = require(path.join(__dirname, '..', '..', 'apps', 'tenteko-tewake', 'engine.js'));

let n = 0;
const ok = (name, cond, detail) => { n += 1; assert.ok(cond, `${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail)}`); };

// 題材の形
ok('four themes', DATA.themes.map((t) => t.id).join() === 'gohan,sentaku,bento,souji');
for (const theme of DATA.themes) {
  ok(`${theme.id} four cats`, theme.cats.length === 4);
  const keys = new Set(theme.items.map((it) => it.k));
  const used = new Set();
  for (const cat of theme.cats) for (const dish of cat.dishes) {
    ok(`${theme.id}/${dish.id} has tip and steps`, !!dish.tip && dish.steps.length >= 2 && dish.steps.length <= 5, dish.steps.length);
    dish.steps.forEach((s) => {
      if (s.k === 'use') { ok(`${dish.id} use item exists`, keys.has(s.item) && !!s.miss, s.item); used.add(s.item); }
      if (s.k === 'time') ok(`${dish.id} time names`, !!s.stop && !!s.early && !!s.late && s.early !== s.late);
      if (s.k === 'pick') ok(`${dish.id} pick`, Array.isArray(s.opts) && s.opts.length === 2 && !!s.bad);
    });
  }
  ok(`${theme.id} no unused item`, [...keys].every((k) => used.has(k)), [...keys].filter((k) => !used.has(k)));
  ok(`${theme.id} reactions`, theme.good.length >= 3 && theme.odd.length >= 3);
}

// 注文の品の数
ok('partsFor', [1, 2, 3, 4, 10].map(E.partsFor).join() === '2,3,4,4,4');

// 札から品を決める: 同じ seed なら同じ・1つの注文の中で分類がかぶらない
for (const theme of DATA.themes) for (const parts of [2, 3, 4]) for (const seed of [1, 777, 123456]) {
  for (let o = 0; o < 30; o += 1) {
    const infos = Array.from({ length: parts }, (_, p) => E.ticketInfo(theme, seed, parts, o * parts + p));
    ok('order index', infos.every((x) => x.order === o));
    ok('cats differ in an order', new Set(infos.map((x) => x.cat)).size === parts, infos.map((x) => x.cat));
    ok('deterministic', infos.every((x) => E.ticketInfo(theme, seed, parts, x.t).dish.id === x.dish.id));
  }
}
// どの品も、いつかは出る
for (const theme of DATA.themes) {
  const seen = new Set();
  for (let t = 0; t < 4 * 400; t += 1) seen.add(E.ticketInfo(theme, 4242, 4, t).dish.id);
  const all = theme.cats.flatMap((c) => c.dishes.map((d) => d.id));
  ok(`${theme.id} every dish appears`, all.every((id) => seen.has(id)), all.filter((id) => !seen.has(id)));
}

// 道具の持ち主: みんなにできるだけ均等
for (const theme of DATA.themes) for (const count of [1, 2, 3, 6, 10]) {
  const seats = Array.from({ length: count }, (_, i) => 'p' + i);
  const owners = E.itemOwners(theme, 99, seats);
  ok('every item owned', theme.items.every((it) => seats.includes(owners[it.k])));
  const counts = seats.map((s) => Object.values(owners).filter((o) => o === s).length);
  ok('even split', Math.max(...counts) - Math.min(...counts) <= 1, counts);
}
ok('no seats no owners', Object.keys(E.itemOwners(DATA.themes[0], 1, [])).length === 0);

// ゲージ
ok('judge early', E.judgeTime(0.3) === 'e' && E.judgeTime(E.ZONE_START - 0.001) === 'e');
ok('judge good', E.judgeTime(E.ZONE_START) === '' && E.judgeTime(1) === '');
ok('judge late', E.judgeTime(1.01) === 'l' && E.AUTO_LATE > 1);
ok('levels', E.LEVELS.slow.dur > E.LEVELS.normal.dur && E.LEVELS.normal.dur > E.LEVELS.fast.dur, E.LEVELS);

// 印とできあがりの名前
ok('makeCode drops junk', E.makeCode(['l1', 'x9', 'p22', 's0']) === 'l1.s0');
ok('parseCode', E.parseCode('l1.s0').join() === 'l1,s0' && E.parseCode('<b>').length === 0 && E.parseCode('-').length === 0);
const gohan = DATA.themes[0];
const tamago = gohan.cats.flatMap((c) => c.dishes).find((d) => d.steps.some((s) => s.k === 'time') && d.steps.some((s) => s.k === 'use'));
const ti = tamago.steps.findIndex((s) => s.k === 'time');
const ui = tamago.steps.findIndex((s) => s.k === 'use');
ok('clean keeps name', E.resultName(tamago, '-').name === tamago.n && !E.resultName(tamago, '-').odd);
ok('late name', E.resultName(tamago, 'l' + ti).name === tamago.steps[ti].late);
ok('early name', E.resultName(tamago, 'e' + ti).name === tamago.steps[ti].early);
ok('skip name', E.resultName(tamago, 's' + ui).name === tamago.steps[ui].miss);
ok('late wins over skip', E.resultName(tamago, `s${ui}.l${ti}`).name === tamago.steps[ti].late);
ok('wrong step index falls back', E.resultName(tamago, 'l9').name === tamago.n);
ok('kind must match the step', E.resultName(tamago, 'p' + ti).name === tamago.n);
for (const theme of DATA.themes) {
  const names = E.oddNames(theme);
  const dishNames = new Set(theme.cats.flatMap((c) => c.dishes.map((d) => d.n)));
  ok(`${theme.id} odd names differ from dish names`, names.every((x) => x && !dishNames.has(x)));
}

// そろった注文
{
  const done = { 0: '-', 1: '-', 2: '-', 3: '-', 4: '-', 5: 'l1', 7: '-', 8: '-' };
  const list = E.completedOrders(gohan, 5, 4, done);
  ok('only full orders', list.length === 1 && list[0].order === 0 && list[0].title === gohan.perfect && !list[0].odd, list.map((x) => x.order));
  ok('three parts', E.completedOrders(gohan, 5, 3, done).map((x) => x.order).join() === '0,1');
  ok('empty', E.completedOrders(gohan, 5, 4, null).length === 0);
  const info = E.ticketInfo(gohan, 5, 4, 1);
  const s = info.dish.steps.findIndex((x) => x.k !== 'tap');
  if (s >= 0) {
    const st = info.dish.steps[s];
    const code = (st.k === 'time' ? 'l' : st.k === 'pick' ? 'p' : 's') + s;
    const odd = E.completedOrders(gohan, 5, 4, { 0: '-', 1: code, 2: '-', 3: '-' })[0];
    ok('odd order title', odd.odd && odd.title.endsWith(gohan.tail) && odd.title !== gohan.perfect, odd.title);
  }
  ok('reaction', gohan.good.includes(E.reaction(gohan, 3, false)) && gohan.odd.includes(E.reaction(gohan, 3, true)));
}

console.log(`engine.test: ${n} checks passed`);
