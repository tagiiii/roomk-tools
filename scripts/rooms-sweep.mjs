// 本番の Realtime Database に残ったルームを掃除する（週1回の定期タスクが動かす）。
// ルーム型は「期限切れ扱い＋次にそのルームを開いたときに消す」作りで、サーバー側で消す処理がない。
// 進行役がタブを閉じただけで、そのあとだれも開かないルームは残り続けるため、ここでまとめて消す
// （docs/development/rtdb.md「セッションデータの自動削除」）。
//
// 消すのは、次のどちらかに当たるルームだけ（*_rooms の名前空間。database.rules.json から読む）:
//   A. 進行役が切れたまま（hostConnected: false）、切れた時刻（hostDisconnectedAt）から24時間より前
//   B. 前の回の掃除から中身が1文字も変わらないまま、6日より前から残っている
//      （時刻を持たないルーム・hostConnected が true のまま止まったルームを拾う。使っているルームは中身が変わる）
// 消すときは読んだときの ETag を付けて、そのあいだに変わったルームは消さない。
//
// 使い方:
//   node scripts/rooms-sweep.mjs            読むだけ（消す候補を数えて出す）
//   node scripts/rooms-sweep.mjs --delete   消す
// サービスアカウント鍵: 環境変数 FEEDBACK_SA_JSON、なければ ~/.config/roomk/feedback-sa.json
// B のための記録: ~/.config/roomk/rooms-sweep-state.json（ルームごとの中身の要約と、はじめて見た時刻）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createSign, createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DB = 'https://roomk-tools-default-rtdb.asia-southeast1.firebasedatabase.app';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const RULES = path.join(HERE, '..', 'database.rules.json');
const SA_PATH = process.env.FEEDBACK_SA_JSON || path.join(os.homedir(), '.config/roomk/feedback-sa.json');
const STATE_PATH = path.join(os.homedir(), '.config/roomk/rooms-sweep-state.json');
const HOST_GONE_MS = 24 * 60 * 60 * 1000;
const UNCHANGED_MS = 6 * 24 * 60 * 60 * 1000;
const DELETE = process.argv.includes('--delete');

async function accessToken() {
  const sa = JSON.parse(readFileSync(SA_PATH, 'utf-8'));
  const t = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: sa.client_email, sub: sa.client_email, aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
  });
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }),
  });
  if (!res.ok) throw new Error('トークンを取れなかった: ' + res.status);
  return (await res.json()).access_token;
}

// hostConnected・hostDisconnectedAt は、ルームの一番上か1段下（meta など）にある
function hostState(room) {
  const spots = [room, ...Object.values(room).filter((v) => v && typeof v === 'object' && !Array.isArray(v))];
  for (const s of spots) if ('hostConnected' in s || 'hostDisconnectedAt' in s) return { connected: s.hostConnected, at: s.hostDisconnectedAt };
  return null;
}

const namespaces = Object.keys(JSON.parse(readFileSync(RULES, 'utf8')).rules).filter((k) => /_rooms$/.test(k));
const token = await accessToken();
const H = { Authorization: 'Bearer ' + token };
const get = async (p, q = '') => {
  // ETag は shallow といっしょには頼めない（400 になる）
  const res = await fetch(`${DB}/${p}.json${q}`, { headers: q ? H : { ...H, 'X-Firebase-ETag': 'true' } });
  if (!res.ok) throw new Error(`${p}: ${res.status}`);
  return { etag: res.headers.get('etag'), data: await res.json() };
};

const now = Date.now();
const prev = existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, 'utf8')) : {};
const next = {};
const summary = [];
let total = 0, deleted = 0, kept = 0, changed = 0, failed = 0;

for (const ns of namespaces) {
  const codes = Object.keys((await get(ns, '?shallow=true')).data || {});
  const row = { ns, rooms: codes.length, a: 0, b: 0, deleted: 0 };
  for (const code of codes) {
    total++;
    const key = `${ns}/${code}`;
    let etag, data;
    try { ({ etag, data } = await get(key)); } catch (e) { failed++; console.error(e.message); continue; }
    if (data == null) continue;
    const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
    const firstSeen = prev[key]?.hash === hash ? prev[key].firstSeen : now;
    const hs = data && typeof data === 'object' ? hostState(data) : null;
    const reasonA = hs?.connected === false && typeof hs.at === 'number' && now - hs.at > HOST_GONE_MS;
    const reasonB = !reasonA && now - firstSeen > UNCHANGED_MS;
    if (!reasonA && !reasonB) { next[key] = { hash, firstSeen }; kept++; continue; }
    if (reasonA) row.a++; else row.b++;
    if (!DELETE) { next[key] = { hash, firstSeen }; continue; }
    const res = await fetch(`${DB}/${key}.json`, { method: 'DELETE', headers: { ...H, 'if-match': etag } });
    if (res.ok) { deleted++; row.deleted++; }
    else if (res.status === 412) { changed++; next[key] = { hash: null, firstSeen: now }; }
    else { failed++; next[key] = { hash, firstSeen }; console.error(`${key}: DELETE ${res.status}`); }
  }
  if (row.a || row.b) summary.push(row);
}

writeFileSync(STATE_PATH, JSON.stringify(next) + '\n');
for (const r of summary) console.log(`${r.ns.padEnd(24)} ルーム ${r.rooms}　A（進行役が24時間より前に切れた） ${r.a}　B（6日変わらない） ${r.b}${DELETE ? `　消した ${r.deleted}` : ''}`);
console.log(`${DELETE ? '掃除' : '読むだけ'}: 名前空間 ${namespaces.length}・ルーム ${total}・残した ${kept}・${DELETE ? `消した ${deleted}・読んだあとに変わったので残した ${changed}・` : `消す候補 ${summary.reduce((s, r) => s + r.a + r.b, 0)}・`}失敗 ${failed}`);
if (failed) process.exitCode = 1;
