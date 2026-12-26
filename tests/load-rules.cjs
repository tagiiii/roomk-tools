// 隔離エミュレーターに、本番と同じ Realtime Database のルール（database.rules.json）を読み込ませる。
// 各アプリの lib.cjs の launch から呼ぶ。firebase.json のルールは ?ns= の名前空間に当たらないことがあり、
// 当たっていないと、ルールに名前空間を足し忘れたアプリでも検査が通ってしまう。
const fs = require('fs');
const path = require('path');

const RULES = path.join(__dirname, '..', 'database.rules.json');

async function loadRules(db, ns, file = RULES) {
  let res;
  try {
    res = await fetch(`${db}/.settings/rules.json?ns=${ns}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: fs.readFileSync(file, 'utf8') });
  } catch {
    // ひとりであそぶ側だけの検査は、エミュレーターなしで流せる
    console.log('  （エミュレーターが動いていないので、ルールは読み込まない）');
    return false;
  }
  if (!res.ok) throw new Error(`ルールを読み込めない（${res.status}）`);
  // 当たっていることを、ログインなしでは読めないことで確かめる
  const open = await fetch(`${db}/rules_check.json?ns=${ns}`);
  if (open.ok) throw new Error('ルールが当たっていない（ログインなしで読めてしまう）');
  return true;
}

module.exports = { loadRules };
