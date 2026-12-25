// 待合室の「外す」を、続けて2回押す。行がつまって、2回目が次の人の「外す」に当たっても、次の人は外れないか
//   node tests/room-presence/remove-twice.cjs {アプリのフォルダ名}
// 端末のない人（または CPU）を3人足し、いちばん上の「外す」を、同じ場所で続けて2回押す。間をあけて押せば、次の人も外せる。
// 最後の1人でも2回押す。上がってきた「ホストも遊ぶ」「見るだけにする」などに当たっても、ホストの役目が変わらないか
//（当たるかどうかは画面の大きさによる。HOST_VP=1920x1080・1024x768・375x667 でも流す）
// 確かめの窓（confirm）を出すアプリは、窓が2回目を受け止めるので、見なくてよい
const L = require('./lib.cjs');
const { check, sleep } = L;
const GAP = Number(process.env.GAP_MS || 150);
const NODEV = ['#nodev-name', '#nodev-form button'], CPU = [null, '#btnAddCpu'];
const FORM = { 'kakure-kaito': NODEV, 'kanpe-housou': NODEV, 'career-sugoroku': ['#cs-proxy-name', '#cs-proxy-add'], babanuki: CPU, daifugo: CPU };
const [INPUT, ADD] = FORM[L.APP] || ['#proxyName', '#btnAddProxy'];

(async () => {
  const server = await L.startServer();
  await L.launch();
  await L.loadRules();
  const [width, height] = (process.env.HOST_VP || '1280x720').split('x').map(Number);
  const host = await L.newClient('ホスト', { viewport: { width, height } });
  const code = await L.createRoom(host, 'ほすと');
  // 「外す」の数と、いちばん上のもののまん中
  const list = () => host.page.evaluate(() => {
    const all = [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && /^外す$|を外す$/.test(b.getAttribute('aria-label') || [...b.childNodes].map((n) => (n.nodeType === 3 || !n.classList.contains('material-symbols-rounded') ? n.textContent : '')).join('').trim()));
    if (all[0]) all[0].scrollIntoView({ block: 'center' });
    const r = all[0]?.getBoundingClientRect();
    return { n: all.length, x: r ? r.x + r.width / 2 : 0, y: r ? r.y + r.height / 2 : 0 };
  });
  const settle = async (want) => { for (let i = 0; i < 30 && (await list()).n !== want; i++) await sleep(100); return (await list()).n; };
  // かくれ怪盗は、ホストが進行だけのときに足せる
  if (L.APP === 'kakure-kaito') { await host.page.uncheck('#host-plays'); await L.waitVisible(host, INPUT); }
  for (const [i, name] of ['はる', 'なつ', 'あき'].entries()) {
    // 足す欄は、たたんであることがある
    await host.page.evaluate((s) => { for (let d = document.querySelector(s)?.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; }, ADD);
    if (INPUT) await host.page.fill(INPUT, name);
    await host.page.click(ADD);
    check(`${i + 1}人めを足す`, await settle(i + 1) === i + 1, await list());
    await sleep(600);
  }
  const first = await list();
  await host.page.mouse.click(first.x, first.y);
  await sleep(GAP);
  await host.page.mouse.click(first.x, first.y);
  await sleep(900);
  check('続けて2回押しても、外れるのは1人', (await list()).n === 2, await list());
  const next = await list();
  await host.page.mouse.click(next.x, next.y);
  check('間をあけて押せば、次の人も外せる', await settle(next.n - 1) === next.n - 1, await list());
  await sleep(700);
  // ホストの役目: 「ホストも遊ぶ」の設定と、ホストの名前が入っている所
  const role = async () => {
    const out = [];
    (function walk(v, path) {
      if (v && typeof v === 'object') { Object.entries(v).forEach(([k, x]) => walk(x, [...path, k])); return; }
      if (/plays/i.test(path[path.length - 1])) out.push(`${path.join('/')}=${v}`);
      else if ([...path, String(v)].some((k) => k.startsWith('ほすと'))) out.push(path.join('/'));
    })((await L.roomOf(code)) || {}, []);
    return out.sort().join(' ');
  };
  const before = await role(), last = await list();
  await host.page.mouse.click(last.x, last.y);
  await sleep(GAP);
  await host.page.mouse.click(last.x, last.y);
  await sleep(900);
  const after = await role();
  check('最後の1人で続けて2回押しても、ホストの役目は変わらない', before && after === before && (await list()).n === last.n - 1, { before, after, n: (await list()).n });
  await L.finishAll(server);
})().catch((e) => { console.log('例外 ' + e.stack.split('\n').slice(0, 3).join(' | ')); process.exit(1); });
