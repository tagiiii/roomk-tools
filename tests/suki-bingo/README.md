# 好きなものビンゴの E2E

隔離した Firebase エミュレーターと Playwright で、ホスト・参加者2人（1人は幅 375px）・みんなにみせる画面を別々のブラウザとして動かして確かめる。
**本番の Firebase には接続しない**（共通の `rtdb-utils.js` をエミュレーター向けに差し替えた写しを使い、本番あての通信が出たら失敗にする）。

| ファイル | 内容 |
|---|---|
| `e2e1.cjs` | 候補の数（16・20・24個とひく回数・ルームの items と themeId／wideThemeId）・おまかせに入れないもの（上限・✕ をつけたものを自分で選ぶ・作りなおしで残る・つぎのゲームで消える・代わりのカード・ルームに書かない）・24個で最後までひいて結果・知らない wideThemeId で「画面が古い」 |
| `lib.cjs` | 共通の部品（配信用サーバー・本番あて通信の検出・画面の操作。tests/mancala/lib.cjs を元にした） |
| `sync-site.sh` | `apps/shared` と `apps/suki-bingo` を作業フォルダに写し、エミュレーター向けに差し替える |
| `firebase.json` | エミュレーターのポート（auth 9421・database 9422・hub 4421・logging 4521）。配信は 6421 |

## 実行

```bash
export SB_WORK=/tmp/suki-bingo-e2e
export PLAYWRIGHT=（playwright のフォルダ）
bash tests/suki-bingo/sync-site.sh
cp tests/suki-bingo/firebase.json database.rules.json "$SB_WORK"/
(cd "$SB_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,database --project demo-roomk-sbx)
node tests/suki-bingo/e2e1.cjs
```

- 終わったらエミュレーターを止め、ポートが空いたことを確かめる
