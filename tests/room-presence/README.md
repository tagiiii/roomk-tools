# 在室のたしかめ（ルーム型に共通）

通信が切れて戻ったときの在室を、どのルーム型でも同じ手順で確かめる。各アプリの `tests/{アプリ}/lib.cjs` を使う。
**本番の Firebase には接続しない**（エミュレーター向けの写しを使い、本番あての通信が出たら失敗にする）。

| 手順 | 内容 |
|---|---|
| `late-host` | ホストの回線が何も言わずに切れたまま読み直し、戻ったあとに、前の接続の切断がサーバーに届く。ホストが自分で在室に戻る・切断の時刻が消える（2分後に期限切れにならない）・参加者の画面をふさがない・本当に閉じたら切断になる |
| `late-guest` | 同じことを参加者で |
| `same-name` | 参加者の通信が切れているあいだに、同じ名前で別の端末が入る。前の端末はトップにもどる・前の端末を閉じても新しい端末の在室は残る（名前のない eigo-iro-narabe は対象外） |

## 実行

そのアプリの README のとおりに、写しを作ってエミュレーターを起動しておく（作業フォルダの環境変数も同じ）。

```bash
node tests/room-presence/presence.cjs tenteko-tewake late-host
```

- 切断は、ブラウザーとエミュレーターの間に中継をはさみ、前の接続の通信だけを捨てて作る（`setOffline` では、サーバーがすぐ切断に気づくので作れない）
- 並べて流すときは `E2E_PORT` と `PROXY_PORT` を1本ずつ変える

## 結果

2026-12-21: eigo-iro-narabe・tenteko-tewake・tsunagete-story・yonkoma-mawashi は、直す前は失敗し、直したあとは合格（`same-name` は eigo-iro-narabe をのぞく3本）。

2026-12-22: kotoba-dash・kotoba-hiroi・minna-ranking・suki-mono-map・yosa-map も同じ（3つの手順とも、直す前は失敗し、直したあとは合格）。
