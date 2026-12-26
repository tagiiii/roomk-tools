# ワードウルフの E2E

隔離した Firebase エミュレーターと Playwright で、ホストと参加者を別々のブラウザとして動かして確かめる。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。

| ファイル | 内容 |
|---|---|
| `e2e1.cjs` | 同じルームで使った組をくり返さない（2026-11-08）: 開始のたびに `usedPairs` が1件ずつ増えて重ならない・配られたお題はその位置の組・「もう一度」のあとも残る・残り1組はその組を選ぶ・全部使ったら空から数えなおす・おかしな値は捨てる・参加者の画面のお題・375px |
| `e2e2.cjs` | 通信の遅れ・切れ・二度押し・退出で画面が食い違わない（2026-12-24）: 作成・参加の二度押し、前のエラーの文、開始と結果の計算し直し、お題のカードのキーボード操作と320pxの表示、投票中に退出した人のボタン、「もう一度」のあいだ切れていた人の次の回の投票 |
| `e2e3.cjs` | ウルフが途中で「退出する」で抜けた回（2026-12-26）: 討論・お題確認・投票のどこでも、その回がおしまいになる（文・2つのお題・票とウルフの印を出さない・横のはみ出し）・最後の票や締め切りと重なったとき・ウルフが2人のとき・市民が抜けたとき・通信が切れただけのとき・ホストの通信が切れているあいだに抜けたとき・進行だけのホスト・投票を押そうとした指が、急に出た「退出する」「もう一度」に当たっても効かない・そのあとの「もう一度」とふつうの結果・だまって切れていた参加者が次の回に戻ると、新しいお題と結果に変わる・ホストの票が届いていないうちにウルフが抜けても・ホストの票の返事が失われて選び直しているうちに最後の票が入っても、「もう一度」がみんなに届く |
| `voting.cjs` | ワードウルフ・まぎれ絵師・人狼。配役後に投票へ進め、連打・再読込、人狼の退場・決選・投票の締切を確認 |
| `ranking.cjs` | ドまんなか・たとえグランプリ。4人で同点の途中順位・最終順位と優勝者、たとえグランプリの同じ回と次の回での復帰を確認 |
| `lib.cjs` | 共通の部品（配信用サーバー・本番あて通信の検出・画面の操作）。とおまわしクイズの lib を型にした |
| `sync-site.sh` | `apps/shared`・`apps/assets`・ワードウルフ・まぎれ絵師・人狼・ドまんなか・たとえグランプリを作業フォルダに写し、エミュレーター向けに差し替える |
| `firebase.json` | エミュレーターのポート（auth 9751・database 9752・hub 4751・logging 4851。配信は 6751） |

## 実行

```bash
export WW_WORK=/tmp/word-wolf-e2e
export PLAYWRIGHT=（playwright のフォルダ）

bash tests/word-wolf/sync-site.sh
cp tests/word-wolf/firebase.json database.rules.json "$WW_WORK"/
(cd "$WW_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-ww)

node tests/word-wolf/e2e1.cjs
node tests/word-wolf/e2e2.cjs
node tests/word-wolf/e2e3.cjs
node tests/word-wolf/voting.cjs
node tests/word-wolf/ranking.cjs
```
