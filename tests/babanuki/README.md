# ババ抜きの E2E

隔離した Firebase エミュレーターと Playwright で、ホスト・参加者・みんなにみせる画面を別々のブラウザとして動かして確かめる。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。
作りは `tests/daifugo/` と同じ。

| ファイル | 内容 |
|---|---|
| `engine.test.cjs` | ルール（`apps/babanuki/engine.js`）のテスト。2〜8人で各3000回のでたらめ対局（まぜるをはさむ）。全員の順位がつく・最後はジョーカー1枚だけ・あがった人に番が回らない・古い並びで引けない・番でない人は引けない・引いたカードがでたらめな位置に入る・CPU の引き方（まぜた回数を見ない）で引ける。`node tests/babanuki/engine.test.cjs`（エミュレーター不要） |
| `e2e1.cjs` | 作成・参加・同じ名前・CPU ではじまる名前・2人からはじめられる・CPU を足す・みんなにみせる画面・配る（53枚・ペアなし・手札は人ごと）・選ぶとみんなの画面と引かれる人の画面に出る・選びなおし・まぜると選びかけが消える・引く（何を引いたかは2人だけ）・読み込み直し・退出した人の番は CPU・入りなおし・最後まで・結果・もう一回（席をまぜて、時計回りのまわり順がかわる・はじめに引く人は前の回の次の人・できごとに出る）・時間切れ2回で CPU にまかせる・自分でやる・375px・ルームを閉じる（約2分） |
| `e2e2.cjs` | ホストは遊ばない＋8人（CPU 6）: CPU は8人までしか足せない・ホストの画面に手札がない・CPU の番が進む・1280px と 375px の見た目とはみ出し（約1分） |
| `e2e3.cjs` | 番になったら引くカードが見える所に来る・ホストの通信が切れてもどると考える時間がはじめから・まかせている間は自分の番の合図を出さない・選んで読み込み直すと続きから・「自分でやる」は選び直し・まぜても引いたカードが光る（1分以内。手札と番は `game` を REST で直接入れる） |
| `lib.cjs` | 共通の部品（配信用サーバー・本番あて通信の検出・画面の操作） |
| `sync-site.sh` | `apps/shared` と `apps/babanuki` を作業フォルダに写し、エミュレーター向けに差し替える |
| `firebase.json` | エミュレーターのポート（auth 9521・database 9522・hub 4521・logging 4621。配信 6521） |

## 実行

```bash
export BB_WORK=/tmp/babanuki-e2e
export PLAYWRIGHT=（playwright のフォルダ）

# 1. 写しを作る（アプリを直すたびにやり直す）
bash tests/babanuki/sync-site.sh

# 2. エミュレーターを起動する（別の端末で。設定とルールは作業フォルダに置く）
cp tests/babanuki/firebase.json database.rules.json "$BB_WORK"/
(cd "$BB_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-bb)
# ルールを明示的に読み込ませる（エミュレーターが firebase.json のルールを当てないことがある）
curl -X PUT -H "Authorization: Bearer owner" --data-binary @database.rules.json "http://127.0.0.1:9522/.settings/rules.json?ns=demo-roomk-bb"

# 3. 流す
node tests/babanuki/e2e1.cjs
node tests/babanuki/e2e2.cjs
node tests/babanuki/e2e3.cjs
```

- ポートを別のセッションが使っていたら、相手は止めずに、`firebase.json`・`sync-site.sh`・`lib.cjs` のポートをそろえて変える
- カードは毎回くじで配られる。人の番はでたらめに1枚引く。時間切れは `game` の `deadline` を REST で過去にして早送りする
- 終わったらエミュレーターを止め、ポートが空いたことを確かめる
