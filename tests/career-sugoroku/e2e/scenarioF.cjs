// シナリオF: イベントの「○マス進む・もどる」の OK を待っているあいだに、ホストがほかの操作をしても、画面が止まらない。
// OK 待ちのホストが「ここで終えて結果を見る」→ 全員が結果へ。OK 待ちのホストがステージの表示を切り替える → 新しい表示で続けられる。
// 参加者の駒が動いているあいだに「もう一度」まで進む → 参加者も新しいゲームのまま
'use strict';
const path = require('path');
const L = require('./lib.cjs');
const E = require(path.resolve(__dirname, '../../../apps/career-sugoroku/engine.js'));

const DB = 'http://127.0.0.1:9100';
const NS = 'demo-career-default-rtdb';
// エミュレーターのルームに直接書く（管理者として。本番には書かない）
async function putEmu(p, value, method = 'PUT') {
  const res = await fetch(`${DB}/${p}.json?ns=${NS}`, { method, headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(value) });
  if (!res.ok) throw new Error('emulator write failed: ' + res.status);
}
// cur の人がサイコロをふると、イベントで「○マス進む・もどる」が出る状態を作る
function beforeMoveEvent(names, cur) {
  for (let seed = 1; seed < 4000; seed++) {
    const g = E.newGame({ names, dice: 1, seed });
    g.cur = cur;
    const r = E.apply(g, { type: 'roll' });
    if (r.ok && r.state.last && r.state.last.card && r.state.last.moveFrom != null && r.state.last.path.length > r.state.last.moveFrom) return Object.assign(g, { rev: 50 });
  }
  throw new Error('no move event');
}
// 最初の人がサイコロをふっても、「○マス進む・もどる」が出ない新しいゲーム
function plainRoll(names) {
  for (let seed = 1; seed < 4000; seed++) {
    const g = E.newGame({ names, dice: 1, seed });
    const r = E.apply(g, { type: 'roll' });
    if (r.ok && r.state.last && r.state.last.moveFrom == null) return g;
  }
  throw new Error('no plain roll');
}
const roll = (c) => c.page.click('#cs-turn [data-primary]');
const waitOk = (c) => c.page.waitForFunction(() => window.CS_UI.state.busy && !document.getElementById('cs-card-layer').hidden && /OK/.test((document.querySelector('#cs-card [data-primary]') || {}).textContent || ''), null, { timeout: 15000 });
const waitScreen = (c, k) => c.page.waitForFunction((id) => !document.getElementById('cs-' + id).hidden && !window.CS_UI.state.busy, k, { timeout: 15000 });
const pressIn = (c, box, text) => c.page.locator(`${box} button`, { hasText: text }).last().click();
async function endByMenu(host) {
  await host.page.click('#cs-open-menu');
  await pressIn(host, '#cs-modal', 'ここで終えて結果を見る');
  await pressIn(host, '#cs-modal', /^結果を見る$/);
}

(async () => {
  const browser = await L.launch();
  const t0 = Date.now();
  const all = [];
  try {
    const host = await L.newClient(browser, 'host');
    const ao = await L.newClient(browser, 'ao', { reducedMotion: 'no-preference' });
    all.push(host, ao);
    const code = await L.createRoom(host, 'ほすと', true, { dice: 1 });
    L.assert((await L.join(ao, 'あお', code)) === '', 'ao joins');
    await host.page.waitForFunction(() => document.querySelectorAll('#cs-seats .cs-seat').length === 2);
    await host.page.click('#cs-room-start');
    for (const c of all) await waitScreen(c, 'play');
    const setGame = async (cur) => {
      await putEmu(`careersugoroku_rooms/${code}/game`, JSON.stringify(beforeMoveEvent(['ほすと', 'あお'], cur)));
      for (const c of all) await c.page.waitForFunction((n) => { const s = window.CS_UI.state; return s.S && s.S.rev === 50 && s.S.cur === n && s.S.step.kind === 'roll' && !s.busy; }, cur, { timeout: 15000 });
    };

    // ── OK 待ちのホストがステージの表示を切り替える → 新しい表示になり、カードの「つぎへ」で続けられる
    await setGame(0);
    await roll(host);
    await waitOk(host);
    await host.page.click('#cs-open-menu');
    await pressIn(host, '#cs-modal', '年齢だけ');
    for (const c of all) await c.page.waitForFunction(() => { const s = window.CS_UI.state; return s.S.settings.labels === 'age' && !s.busy; }, null, { timeout: 15000 });
    L.assert(await host.page.evaluate(() => { const b = document.querySelector('#cs-card [data-primary], #cs-card [data-num]'); return !!b && !b.disabled; }), 'host can go on after the labels change');
    await L.shot(host, 'F1-labels-while-waiting-ok');

    // ── OK 待ちのホストが「ここで終えて結果を見る」→ ホストも結果へ
    await setGame(0);
    await roll(host);
    await waitOk(host);
    await endByMenu(host);
    for (const c of all) await waitScreen(c, 'results');
    await L.shot(host, 'F2-end-while-waiting-ok');

    // ── 参加者の駒が動いているあいだに「終える」「もう一度」が続けて届く → 参加者も新しいゲームのまま進む
    await host.page.click('#cs-again');
    for (const c of all) await waitScreen(c, 'play');
    await setGame(1);
    await roll(ao);
    await ao.page.waitForFunction(() => window.CS_UI.state.busy);
    const ended = E.apply(beforeMoveEvent(['ほすと', 'あお'], 1), { type: 'end' }).state;
    const next = plainRoll(['ほすと', 'あお']);
    const no = await host.page.evaluate(() => window.CS_UI.state.room.meta.gameNo);
    await putEmu(`careersugoroku_rooms/${code}/game`, JSON.stringify(Object.assign(ended, { rev: 60 })));
    await putEmu(`careersugoroku_rooms/${code}`, { game: JSON.stringify(next), 'meta/gameNo': no + 1 }, 'PATCH');
    for (const c of all) await c.page.waitForFunction((n) => { const s = window.CS_UI.state; return s.room.meta.gameNo === n && s.S.phase === 'play' && s.S.turnNo === 1 && !s.busy; }, no + 1, { timeout: 15000 });
    await roll(host);
    await host.page.waitForFunction(() => { const s = window.CS_UI.state; return s.S.rev === 1 && !s.busy; }, null, { timeout: 15000 });
    await L.sleep(2500);
    const seen = await ao.page.evaluate(() => { const s = window.CS_UI.state; return [s.S.phase, s.S.rev, s.busy, document.getElementById('cs-play').hidden]; });
    L.assert(JSON.stringify(seen) === JSON.stringify(['play', 1, false, false]), 'ao stays in the new game: ' + JSON.stringify(seen));
    await L.shot(ao, 'F3-new-game');

    // ── 1台の画面: OK 待ちのあいだにステージの表示を切り替える → カードは残り、OK で続けられる
    for (const [name, viewport] of [['solo', { width: 1280, height: 720 }], ['soloSp', { width: 375, height: 812 }]]) {
      const solo = await L.newClient(browser, name, { viewport });
      all.push(solo);
      await solo.page.evaluate((s) => sessionStorage.setItem('careersugoroku_local', JSON.stringify({ state: s, meta: { names: ['A', 'B'], startedAt: Date.now() } })), beforeMoveEvent(['A', 'B'], 0));
      await solo.page.reload();
      await solo.page.click('#cs-go-local');
      await solo.page.click('#cs-resume');
      await roll(solo);
      await waitOk(solo);
      await solo.page.click('#cs-open-menu');
      await pressIn(solo, '#cs-modal', '年齢だけ');
      await waitOk(solo);
      L.assert(await solo.page.evaluate(() => window.CS_UI.state.S.settings.labels === 'age'), name + ': labels changed');
      await L.shot(solo, 'F4-' + name + '-labels-while-waiting-ok');
      await solo.page.click('#cs-card [data-primary]');
      await solo.page.waitForFunction(() => { const b = document.querySelector('#cs-card [data-primary], #cs-card [data-num]'); return !window.CS_UI.state.busy && !!b && !b.disabled; }, null, { timeout: 15000 });
      await L.shot(solo, 'F5-' + name + '-after-ok');
    }

    const errs = all.flatMap((c) => L.realErrors(c.logs));
    L.assert(!errs.length, 'console errors: ' + errs.join(' | '));
    L.assert(!all.some((c) => c.blocked.length), 'production requests');
    console.log(`scenario F: OK (${Math.round((Date.now() - t0) / 1000)}s)`);
  } catch (e) {
    console.error('scenario F: FAILED', e.message);
    for (const c of all) { console.error(c.logs.join('\n')); await L.shot(c, 'F-fail-' + c.name).catch(() => {}); }
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
