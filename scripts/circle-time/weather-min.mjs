// サークルタイム: 気象庁の府県予報から、日本時間のきょうの最低気温を都市ごとに読んで
// apps/circle-time/daily/YYYY-MM-DD.weather.json に書く。読むだけ（気象庁の公開 JSON）。
// 今日の最低気温は5時の発表（と前の日17時の発表の「あす」の欄）にだけあり、11時の発表からは消える。
// 毎朝のタスク（.claude/commands/circle-daily.md）が11時より前に動かして記録し、
// ページは11時より後に天気を取るとき、このファイルの最低気温を使う（apps/circle-time/AGENTS.md「天気の気温」）。
// 使い方: node scripts/circle-time/weather-min.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, '..', '..', 'apps', 'circle-time', 'daily');
const PAGE = path.join(HERE, '..', '..', 'apps', 'circle-time', 'index.html');

// 都市の一覧はページの CITIES から読む（二重に持たない）
const src = fs.readFileSync(PAGE, 'utf8');
const block = src.slice(src.indexOf('const CITIES = ['), src.indexOf('];', src.indexOf('const CITIES = [')));
const CITIES = [...block.matchAll(/n: '([^']+)', o: '(\d+)'/g)].map((m) => ({ n: m[1], o: m[2] }));
if (CITIES.length < 10) { console.error('CITIES を読めませんでした'); process.exit(1); }

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());

const min = {};
let reportAt = null;
for (const city of CITIES) {
  try {
    const res = await fetch(`https://www.jma.go.jp/bosai/forecast/data/forecast/${city.o}.json`, { headers: { 'User-Agent': 'roomk-tools-circle-weather/0.1' } });
    if (!res.ok) throw new Error(String(res.status));
    const d = await res.json();
    const rd = String(d[0].reportDatetime || '');
    // 使えるのは、きょうの5時の発表か、前の日の17時の発表（どちらも、きょうの T00:00 が朝の最低）
    const ok = (rd.startsWith(today) && Number(rd.slice(11, 13)) < 11) || (!rd.startsWith(today) && Number(rd.slice(11, 13)) >= 17);
    if (!ok) continue;
    reportAt = reportAt || rd;
    const t = d[0].timeSeries.find((x) => x.areas?.[0]?.temps);
    t?.timeDefines.forEach((td, i) => {
      const v = t.areas[0].temps[i];
      if (td.startsWith(today) && td.includes('T00:00') && v !== '' && v != null) min[city.n] = Number(v);
    });
  } catch (e) { console.error(`${city.n}: ${e.message}`); }
}

const got = Object.keys(min).length;
if (!got) { console.log(`${today}: 最低気温を取れませんでした（11時より後に動かすと、きょうの最低はもう発表にありません）`); process.exit(0); }
const out = path.join(OUT_DIR, `${today}.weather.json`);
fs.writeFileSync(out, JSON.stringify({ date: today, source: '気象庁', report: reportAt, min }, null, 2) + '\n');
console.log(`${today}: ${got}都市の最低気温を書きました → ${path.relative(process.cwd(), out)}`);
