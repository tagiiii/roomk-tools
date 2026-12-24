# ことば探偵の E2E

隔離した Firebase エミュレーターと Playwright で確かめる。**本番の Firebase には接続しない**（`firebase-config.js` は配信のときにエミュレーター向けへ差し替え、本番あての通信が出たら失敗にする）。

- `e2e.cjs`: Firestore のルール（未ログインは読めない・一覧は取れない・ログインした人はコードを指定した1ルームだけ読める）と、ルームを作る・参加する・再読み込みで戻る・みんなにみせる画面・ないルーム・ゲームの進行と画面の移り変わり

```bash
export KT_WORK=/tmp/kotoba-tantei-e2e
export PLAYWRIGHT=（playwright のフォルダ）

mkdir -p "$KT_WORK"
cp tests/kotoba-tantei/firebase.json firestore.rules "$KT_WORK"/
(cd "$KT_WORK" && npx --yes firebase-tools@15.29.0 emulators:start --only auth,firestore --project demo-roomk-kt)

node tests/kotoba-tantei/e2e.cjs
```

ポートは auth 9391・firestore 9392・hub 4391・logging 4392・配信 6391。Java が要る。
