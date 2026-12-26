// 通しの検査をまとめて流す（README.md を参照）
//   node tests/playthrough/run.cjs             全部
//   node tests/playthrough/run.cjs jinro quiz  えらんで
// 同時に流す本数は JOBS（はじめは3）。ポートは E2E_PORT（はじめは 6551）から順に使う
const { spawn } = require('child_process');
const fs = require('fs');
const all = fs.readdirSync(__dirname).filter((f) => f.endsWith('.cjs') && !['lib.cjs', 'run.cjs'].includes(f)).map((f) => f.slice(0, -4));
const apps = process.argv.length > 2 ? process.argv.slice(2) : all;
const unknown = apps.filter((a) => !all.includes(a));
if (unknown.length) { console.log('検査がない: ' + unknown.join('・')); process.exit(1); }
const jobs = Math.min(Number(process.env.JOBS || 3), apps.length);
const base = Number(process.env.E2E_PORT || 6551);
const queue = [...apps];
const failed = [];
function next(slot) {
  const app = queue.shift();
  if (!app) return Promise.resolve();
  const from = Date.now();
  let out = '';
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [`${__dirname}/${app}.cjs`], { env: { ...process.env, E2E_PORT: String(base + slot) } });
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => {
      const last = out.trim().split('\n').pop() || '';
      console.log(`${code ? '×' : '○'} ${app}: ${last}（${Math.round((Date.now() - from) / 1000)}秒）`);
      if (code) { failed.push(app); console.log(out.split('\n').filter((x) => /NG|Error/.test(x)).slice(0, 8).map((x) => '    ' + x.trim().slice(0, 300)).join('\n')); }
      resolve(next(slot));
    });
  });
}
Promise.all(Array.from({ length: jobs }, (_, i) => next(i))).then(() => {
  console.log(failed.length ? `失敗 ${failed.length}本: ${failed.join('・')}` : `全部合格（${apps.length}本）`);
  process.exit(failed.length ? 1 : 0);
});
