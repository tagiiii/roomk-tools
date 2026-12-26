// Run: node --test scripts/tests/test-cancel-room.mjs
// 切断の予約の取り消し（RoomkRTDB.cancelRoomOnDisconnect）を、にせものの接続で確かめる。
// 本物の SDK と同じ決まりだけをまねる: 返事が届く前に切れた取り消しは、送り直されず、約束も終わらない。
// 切れているあいだに頼んだものは、つながったときに送られる。.info/connected は、そのあとで変わる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../apps/shared/js/rtdb-utils.js', import.meta.url), 'utf8');

function setup({ online = true } = {}) {
  const warnings = [];
  const line = { online, sent: [], queue: [], watchers: new Set() };
  const send = (request) => line.sent.push(request);
  const info = {
    on(type, cb) { line.watchers.add(cb); cb({ val: () => line.online }); return cb; },
    off(type, cb) { assert.equal(typeof cb, 'function', '自分の購読だけを外す'); line.watchers.delete(cb); },
  };
  const root = { child(path) { assert.equal(path, '.info/connected'); return info; } };
  const refOf = (path) => ({
    root,
    toString: () => 'https://example.invalid/' + path,
    onDisconnect: () => ({
      cancel: () => new Promise((resolve, reject) => {
        const request = { path, resolve, reject };
        if (line.online) send(request); else line.queue.push(request);
      }),
    }),
  });
  line.reply = (n = 1) => { for (let i = 0; i < n; i++) line.sent.shift().resolve(); };
  line.refuse = () => line.sent.shift().reject(new Error('permission_denied'));
  line.drop = () => { line.online = false; line.sent.length = 0; [...line.watchers].forEach((cb) => cb({ val: () => false })); };
  line.connect = () => { line.online = true; line.queue.splice(0).forEach(send); [...line.watchers].forEach((cb) => cb({ val: () => true })); };
  const context = { window: {}, document: {}, navigator: {}, setTimeout() {}, console: { ...console, warn: (...a) => warnings.push(a) } };
  vm.runInNewContext(source, context);
  return { cancel: context.window.RoomkRTDB.cancelRoomOnDisconnect, refOf, line, warnings };
}
const tick = () => new Promise((r) => setImmediate(r));
function watch(promise) { const seen = { done: false }; promise.then(() => { seen.done = true; }); return seen; }

test('返事が来たら先へ進み、購読を残さない', async () => {
  const { cancel, refOf, line } = setup();
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  await tick();
  assert.equal(a.done, false);
  assert.equal(line.sent.length, 1);
  line.reply();
  await tick();
  assert.equal(a.done, true);
  assert.equal(line.watchers.size, 0);
});

test('返事の前に切れたら、つながり直したときにもう一度頼む', async () => {
  const { cancel, refOf, line } = setup();
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  line.drop();
  await tick();
  assert.equal(a.done, false, '切れているあいだは進まない');
  line.connect();
  assert.equal(line.sent.length, 1, 'もう一度頼んでいる');
  line.reply();
  await tick();
  assert.equal(a.done, true);
  assert.equal(line.watchers.size, 0);
});

test('何度切れても、最後につながれば先へ進む', async () => {
  const { cancel, refOf, line } = setup();
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  for (let i = 0; i < 4; i++) { line.drop(); line.connect(); }
  await tick();
  assert.equal(a.done, false);
  line.reply();
  await tick();
  assert.equal(a.done, true);
  assert.equal(line.watchers.size, 0);
});

test('切れているあいだに頼んでも、つながれば先へ進む', async () => {
  const { cancel, refOf, line } = setup({ online: false });
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  await tick();
  assert.equal(a.done, false);
  line.connect();
  line.reply();
  await tick();
  assert.equal(a.done, true);
  assert.equal(line.watchers.size, 0);
});

test('続けて2回押したものは、いっしょに先へ進む（1回目だけがあとから動かない）', async () => {
  const { cancel, refOf, line } = setup();
  const first = watch(cancel(refOf('x_rooms/ABC234')));
  line.drop();
  line.connect();
  const second = watch(cancel(refOf('x_rooms/ABC234')));
  line.reply();
  await tick();
  assert.deepEqual([first.done, second.done], [true, true]);
  assert.equal(line.watchers.size, 0);
  // 残っていた返事があとから来ても、次に頼んだものを早く進めない
  const next = watch(cancel(refOf('x_rooms/ABC234')));
  line.reply(1);
  await tick();
  assert.equal(next.done, false);
  line.reply();
  await tick();
  assert.equal(next.done, true);
});

test('つながったとき、在室の見はりより先に送る（見はりが張り直した予約を、あとから消さない）', async () => {
  const { cancel, refOf, line } = setup();
  let sentBefore = null;
  line.watchers.add((snap) => { if (snap.val()) sentBefore = line.sent.length; });
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  line.drop();
  line.connect();
  assert.equal(sentBefore, 1);
  assert.equal(line.sent.length, 1, '2回は送らない');
  line.reply();
  await tick();
  assert.equal(a.done, true);
});

test('別のルームの取り消しは、別々に待つ', async () => {
  const { cancel, refOf, line } = setup();
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  const b = watch(cancel(refOf('x_rooms/DEF567')));
  line.reply();
  await tick();
  assert.deepEqual([a.done, b.done], [true, false]);
  line.reply();
  await tick();
  assert.equal(b.done, true);
});

test('取り消しが断られても、失敗にせず先へ進む', async () => {
  const { cancel, refOf, line, warnings } = setup();
  const a = watch(cancel(refOf('x_rooms/ABC234')));
  line.refuse();
  await tick();
  assert.equal(a.done, true);
  assert.equal(warnings.length, 1);
  assert.equal(line.watchers.size, 0);
});

test('ref がないときは、すぐ先へ進む', async () => {
  const { cancel } = setup();
  assert.equal(await cancel(null), undefined);
});
