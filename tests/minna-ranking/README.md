# みんなでランキング — E2E

隔離したエミュレーターで、作成・参加・ランキング・予想・公開・退出を通す。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。

| ファイル | 内容 |
|---|---|
| `e2e1.cjs` | 1つのお題をひととおり（ホスト・参加者2人〈1人は375px〉）: 途中の読み込み直しでホスト・参加者とも戻る・横にはみ出さない・退出した人が在室に戻らない・ホストが閉じるとルームが消える |
| `e2e2.cjs` | 始める瞬間に通信が切れていた子が戻ると、提出・予想・公開・結果に入る。タイの組の先頭をランク外にしても、組の間を通っても、選んでいないカードとタイにならない。1人だけ提出した子が結果のあとに退出しても、残った子のポイントが出る |
| `lib.cjs` | 共通の部品（配信用サーバー・本番あて通信の検出・ルールの読み込み・画面の操作） |

通信が切れて戻ったときの在室は `tests/room-presence/`（`node tests/room-presence/presence.cjs minna-ranking late-host` など）。

## 実行

```bash
export MR_WORK=/tmp/minna-ranking-e2e
export PLAYWRIGHT=（playwright のフォルダ）

# 1. 写しを作る（アプリを直すたびにやり直す）
bash tests/minna-ranking/sync-site.sh

# 2. エミュレーターを起動する（別の端末で。Java が要る）
cp tests/minna-ranking/firebase.json database.rules.json "$MR_WORK"/
(cd "$MR_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-mr)

# 3. 流す
node tests/minna-ranking/e2e1.cjs
node tests/minna-ranking/e2e2.cjs
```
