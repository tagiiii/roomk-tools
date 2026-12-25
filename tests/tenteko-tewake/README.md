# てんてこてわけの E2E

隔離した Firebase エミュレーターと Playwright で、ホストと参加者を別々のブラウザとして動かして確かめる。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。
ルール（`database.rules.json`）はエミュレーターに明示的に読み込ませるので、`tentekotewake_rooms` の名前空間がルールにあることも確かめられる。

| ファイル | 内容 |
|---|---|
| `e2e1.cjs` | ホスト・参加者2人（1人は375px）・途中参加1人: はじめの画面・作成・参加・待合室の設定（題材・時間・ゲージの速さ）・はじめる（3・2・1）・札を2まいずつ取る・手で進める（ゲージを放っておく・たのむ・なしで進む・えらびまちがい → めずらしいできあがり）・代役でみんな進める（わたす・そろった知らせ・注文の一覧）・だれの札かは出ない・読み直しても自分の札にもどる・退出した人の札を引きつぐ・途中参加はすぐ遊べる・時間切れでおしまい・できた数とできあがり・ずかん（はじめての印）・もう一回・進行だけのホスト・おべんとう・ここでおしまい・ルームを閉じる・375px |
| `e2e2.cjs` | 8人（ホストも遊ぶ＋参加7人。1人は375px）・そうじ・2分: 4まいで1つ・3回押す／押しつづける（ほんとうのマウスで）・ゲージのあいだの絵・「ありがとう」が届く・品と道具の絵が読める・だれの札かは出ない・全員の結果がそろう。動きのコマ（`out/f-*.png`）も撮る |
| `e2e3.cjs` | 通信が切れたまま仕上げた札（2026-12-21）: 同じ回のあいだに戻ると届く・切れているあいだに次の回がはじまっていたら書かない |
| `e2e4.cjs` | 遊ぶ画面の細かい食い違い（2026-12-25）: 「そろった！」の知らせに前の回の名前を残さない・番号の順にそろわなくても、そろった注文を知らせる・切れているあいだに引きつがれた札を、作業台に残さない・「たのむ」の二度押しで「なしで進む」まで進まない・0まいで終わったときの文 |
| `engine.test.cjs` | `engine.js` と `data.js` だけの確かめ（Node だけで動く。エミュレーターは要らない）: 題材の形・札から品を決める・道具の持ち主・ゲージの判定・印とできあがりの名前・そろった注文 |
| `lib.cjs` | 共通の部品（配信用サーバー・本番あて通信の検出・ルールの読み込み・画面の操作） |
| `sync-site.sh` | `apps/shared`・`apps/assets`・`apps/tenteko-tewake` を作業フォルダに写し、エミュレーター向けに差し替える |
| `firebase.json` | エミュレーターのポート（auth 9521・database 9522・hub 4521・logging 4621。配信は 6521） |

## 実行

```bash
node tests/tenteko-tewake/engine.test.cjs

export TW_WORK=/tmp/tenteko-tewake-e2e
export PLAYWRIGHT=（playwright のフォルダ）

# 1. 写しを作る（アプリを直すたびにやり直す）
bash tests/tenteko-tewake/sync-site.sh

# 2. エミュレーターを起動する（別の端末で。Java が要る）
cp tests/tenteko-tewake/firebase.json database.rules.json "$TW_WORK"/
(cd "$TW_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-tw)

# 3. 流す（1回およそ2〜3分）
node tests/tenteko-tewake/e2e1.cjs
node tests/tenteko-tewake/e2e2.cjs
node tests/tenteko-tewake/e2e3.cjs
node tests/tenteko-tewake/e2e4.cjs
```

ルールを写しに差し替えて流すときは `TW_RULES=（その写し）` を付ける（ふだんは要らない）。

## 結果

| 日付 | 対象 | 結果 |
|---|---|---|
| 2026-12-16 | 本体の初版（ルールは名前空間を足した写し） | `e2e1` 63/63・`engine.test` 合格 |
| 2026-12-16 | `database.rules.json` に `tentekotewake_rooms` を足したあと（リポジトリのルール）。読み直しの検査（F1）を、全員の作業台がうまってから測る形に直した | `e2e1` 失敗0（2回。通る数は回によって63〜65）・`engine.test` 合格 |
| 2026-12-16 | 品と題材の絵・動きを足したあと | `e2e1` 64/64・`engine.test` 合格 |
| 2026-12-16 | 道具の絵・押し方（3回・押しつづける）・「ありがとう」・進みの輪・見せる画面を足したあと | `e2e1` 62/62・`e2e2` 35/35・`engine.test` 合格 |
