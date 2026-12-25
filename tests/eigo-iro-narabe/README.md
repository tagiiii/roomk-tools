# 英語いろならべのテスト

遊びの状態（`apps/eigo-iro-narabe/data.js`・`game.js`）の単体テストと、隔離した Firebase エミュレーターと Playwright の E2E。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。

| ファイル | 内容 |
|---|---|
| `logic.test.cjs` | 段階1〜6 × むずかしさ3つで、各300問がならべられる・見つけられる・カードの数・重複なし・文の形の出方・三単現の s を出さない・まぎれカード（人の形）・遊べる組み合わせ・しわけ箱（段階4）・へんてこ文の「しない」・出題交代（4つの文・出す人・選んだ文でならべる・出す人を引きつぐ）・RTDB の形からもどす |
| `e2e1.cjs` | 1台（Firebase につながない）・作成・参加（ひらがな／ないコード／リンク）・こどもの画面の出し分け・2台で同じ盤面（段階4・2人でドラッグ）・出題交代（出す人・こたえは出す人だけ・もう一回出す・出す人を交代）・時間切れ（サーバー時刻）・3台めは入れない・再読み込み（こども／メンター）・こどもがやめる／入りなおす・メンターがやめる（ルームを消す）・ルール（ログインなしは断る）・375px |
| `e2e2.cjs` | 見つける・しわけ箱（スマホ幅で画面の端までドラッグしてスクロール）・へんてこ文を2台で・メンターの切断（待つお知らせ）→2分で期限切れ→ルームを消して1台へ・期限切れのルームへの参加 |
| `e2e3.cjs` | へんてこ文の一覧（相手の「もう一回」・メンターの切断）・作っている途中の操作・ルームが消えたときの知らせ・参加用リンクから作って読み直し・キーボードの選択 |
| `lib.cjs` | 共通の部品（配信用サーバー・ルールの読み込み・本番あて通信の検出・ドラッグ） |
| `sync-site.sh` | `apps/shared` と `apps/eigo-iro-narabe` を作業フォルダに写し、エミュレーター向けに差し替える |
| `firebase.json` | エミュレーターのポート（auth 9521・database 9522・hub 4521・logging 4621。配信は 6521、その2を並べるときは `E2E_PORT=6522`） |

## 実行

```bash
node tests/eigo-iro-narabe/logic.test.cjs
```

E2E は、作業フォルダ（リポジトリの外）を決めて、次の順に行う。Java（エミュレーターに必要）・Playwright の場所は環境に合わせる。

```bash
export EIN_WORK=/tmp/eigo-iro-narabe-e2e
export PLAYWRIGHT=（playwright のフォルダ）

# 1. 写しを作る（アプリを直すたびにやり直す）
bash tests/eigo-iro-narabe/sync-site.sh

# 2. エミュレーターを起動する（別の端末で。設定とルールは作業フォルダに置く）
cp tests/eigo-iro-narabe/firebase.json database.rules.json "$EIN_WORK"/
(cd "$EIN_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-ein)

# 3. 流す（その2は、切断の検知を待つので1〜2分かかる）
node tests/eigo-iro-narabe/e2e1.cjs
E2E_PORT=6522 node tests/eigo-iro-narabe/e2e2.cjs
```

- 問題はくじで出る。テストはエミュレーターの `game` を読み、正しいカード・ふだ・箱を選んでドラッグする
- 時間切れは、エミュレーターの `game/order/deadline` を過去に書きかえて早送りする。メンターの期限切れは、本物の切断の検知（`hostConnected: false`）を待ってから `hostDisconnectedAt` を3分前にずらす
