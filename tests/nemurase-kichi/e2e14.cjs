// その14: 「退出する」「ルームを閉じる」を押した直後に通信が切れても、つながったら出られて、席やルームが残らない（2026-12-26。共通の部品の直し）
const L = require('./lib.cjs');
const { check, sleep } = L;

// 通信の途中に立つ。arm() のあと、切断の予約の取り消し（oc）がサーバーに届いたら、返事を返さずに1回だけ切る。held のあいだは、つなぎ直しを受けつけない
async function wire(c) {
  const line = { armed: false, lost: 0, held: false };
  await c.page.routeWebSocket(/:9882\//, (ws) => {
    if (line.held) { ws.close(); return; }
    const server = ws.connectToServer();
    let dead = false, mute = false;
    ws.onMessage((m) => {
      if (dead) return;
      server.send(m);
      if (!line.armed || !/"a":"oc"/.test(String(m))) return;
      line.armed = false; line.lost += 1; mute = true;
      setTimeout(() => { dead = true; server.close(); ws.close(); }, 30);
    });
    server.onMessage((m) => { if (!dead && !mute) ws.send(m); });
  });
  return line;
}

// lost: 返事が失われて、すぐつなぎ直す ／ gone: そのあと5秒つながらない ／ down: 圏外のまま押す
async function leaveCut(role, kind) {
  const label = (role === 'host' ? 'ルームを閉じる' : '退出する') + '・' + kind;
  const host = await L.newClient('host-' + kind);
  const guest = await L.newClient('guest-' + kind);
  const who = role === 'host' ? host : guest;
  const line = await wire(who);
  const code = await L.createRoom(host, 'ホスト');
  await L.joinRoom(guest, 'ゲスト', code);
  await sleep(1500);
  check(label + ': はじめは2人いる', !!(await L.roomOf(code))?.players?.['ゲスト']);
  const net = (on) => who.page.evaluate((x) => { const d = firebase.database(); if (x) d.goOnline(); else d.goOffline(); }, on);
  if (kind !== 'lost') line.held = true;
  if (kind === 'down') { await net(false); await sleep(1500); } else line.armed = true;
  await who.page.click('#btnLeave');
  if (kind !== 'down') check(label + ': 取り消しの返事が失われた', await L.waitFor(() => line.lost === 1, 4000), line.lost);
  if (kind !== 'lost') { await net(false); await sleep(5000); line.held = false; await net(true); }
  const top = await L.waitScreen(who, 'top', 15000).then(() => true, () => false);
  check(label + ': トップにもどる', top, await L.screen(who));
  const end = async (when) => {
    const root = await L.rootOf(code);
    if (role === 'host') { check(label + when + ': ルームがない', !root, root && JSON.stringify(root).slice(0, 200)); return; }
    check(label + when + ': ルームは残り、席は残らない', !!root?.r?.status && !root.r.players?.['ゲスト'] && !root.p?.['ゲスト'] && !root.g?.['ゲスト'], root?.r?.players);
  };
  await sleep(1500);
  await end('');
  await who.context.close();
  await sleep(2500);
  await end('（画面を閉じたあと）');
  await (who === host ? guest : host).context.close();
}

(async () => {
  const server = await L.startServer();
  const browser = await L.launch();
  for (const kind of ['lost', 'gone', 'down']) {
    await Promise.all(['host', 'guest'].map((role) => leaveCut(role, kind).catch((e) => check(role + '・' + kind + ': 途中で止まった', false, String(e.message).split('\n')[0]))));
  }
  L.T.failures.push(...L.T.violations);
  await browser.close();
  server.close();
  console.log(`e2e14: pass ${L.T.pass} / fail ${L.T.failures.length}`);
  process.exit(L.T.failures.length ? 1 : 0);
})().catch((e) => { console.error('例外', e); process.exit(1); });
