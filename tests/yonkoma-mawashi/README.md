# 4コマまわしの E2E

隔離した Firebase エミュレーターと Playwright で、ホストと参加者を別々のブラウザとして動かして確かめる。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。
ルール（`database.rules.json`）はエミュレーターに明示的に読み込ませるので、`yonkomamawashi_rooms` の名前空間がルールにあることも確かめられる。

| ファイル | 内容 |
|---|---|
| `e2e1.cjs` | ホスト・参加者2人（1人は375px）・途中参加1人: はじめの画面・作成・リンクで参加・待合室（あそびの流れ・おまかせ4コマ）・1コマ目（書き出し・絵・下見・送る・読み直しても送ったまま・書きなおす・候補から選ぶ・Enter で送る）・みんな送ったら自動で進む・となりの話が回ってくる・途中参加は見るだけ・直前の1コマだけ見える・待たずに進む（おまかせ）・読む（1コマずつめくる・書いた人を見る（おまかせのコマ・読み直し・つぎの4コマで消える・一覧に残らない）・この4コマをコピー・つぎの4コマへ・この4コマをとばす）・もう1回書く（途中参加の人も書く）・おしまい（とばした4コマは入らない・「コピー」「ぜんぶコピー」）・もう一回・「それまでのぜんぶ」・進行だけのホスト・退出・ルームを閉じる・375px |
| `e2e2.cjs` | 「書きなおす」で直しているあいだは進まない: ほかの人がそろっても待つ・送り直すと直した文で進む・「待たずに進む」や退出では前に送った文で進み、本人に「前に送った文で進んだよ」と出す・直している途中で読み直しても書く画面から続ける・ホストが直しているとき・最後のコマ・「書きなおす」とさいごの「送る」が重なったとき |
| `lib.cjs` | 共通の部品（配信用サーバー・本番あて通信の検出・ルールの読み込み・画面の操作） |
| `sync-site.sh` | `apps/shared`・`apps/assets`・`apps/yonkoma-mawashi` を作業フォルダに写し、エミュレーター向けに差し替える |
| `firebase.json` | エミュレーターのポート（auth 9481・database 9482・hub 4481・logging 4581。配信は 6481） |

## 実行

```bash
export YM_WORK=/tmp/yonkoma-mawashi-e2e
export PLAYWRIGHT=（playwright のフォルダ）

# 1. 写しを作る（アプリを直すたびにやり直す）
bash tests/yonkoma-mawashi/sync-site.sh

# 2. エミュレーターを起動する（別の端末で。Java が要る）
cp tests/yonkoma-mawashi/firebase.json database.rules.json "$YM_WORK"/
(cd "$YM_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-ym)

# 3. 流す（1回およそ1〜2分）
node tests/yonkoma-mawashi/e2e1.cjs
node tests/yonkoma-mawashi/e2e2.cjs
```
