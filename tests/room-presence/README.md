# 在室のたしかめ（ルーム型に共通）

通信が切れて戻ったときの在室を、どのルーム型でも同じ手順で確かめる。各アプリの `tests/{アプリ}/lib.cjs` か、共通の土台（このフォルダの `lib.cjs`）を使う。
**本番の Firebase には接続しない**（エミュレーター向けの写しを使い、本番あての通信が出たら失敗にする）。

| 手順 | 内容 |
|---|---|
| `drop-host`・`drop-guest` | 画面を開いたまま通信が一度切れ、自動でつながり直す。自分で在室に戻る・本当に閉じたら切断になる |
| `expire-host` | `drop-host` のあと2分あまり待つ。ホストが画面を開いているルームは残る |
| `close-host`・`gone-host` | `drop-host` のあと、ホストが画面のボタンで閉じる・ルームが外から消える。そのあとホストの画面を閉じても、中身のないルームができない |
| `play-host` | ゲームをはじめてから、ホストの通信が一度切れて戻る。ルームの中身（お題・役・得点など）が変わらない |
| `play-guest` | ゲームをはじめてから、参加者の通信が一度切れて戻る。ルームの中身（得点・役・手札・順番など）が変わらない |
| `send-guest` | 切れているあいだに参加者が答え・票を送る。同じ回なら届き、次の回がはじまっていたら捨てる（送り方は `presence.cjs` の `SEND`。7本） |
| `leave-guest` | 一度切れて戻ったあと、自分で退出する。待っても、切れてつながっても、席は戻らない（tatoe-gp は対象外） |
| `kick-guest` | 切れているあいだにホストが「退出」にした人は、つながっても戻らず、トップに戻る（jinro だけ） |
| `late-host` | ホストの回線が何も言わずに切れたまま読み直し、戻ったあとに、前の接続の切断がサーバーに届く。ホストが自分で在室に戻る・切断の時刻が消える（2分後に期限切れにならない）・参加者の画面をふさがない・本当に閉じたら切断になる |
| `late-guest` | 同じことを参加者で |
| `same-name` | 参加者の通信が切れているあいだに、同じ名前で別の端末が入る。前の端末はトップにもどる・前の端末を閉じても新しい端末の在室は残る（名前のない eigo-iro-narabe は対象外） |

## 実行

そのアプリの README のとおりに、写しを作ってエミュレーターを起動しておく（作業フォルダの環境変数も同じ）。

```bash
node tests/room-presence/presence.cjs tenteko-tewake late-host
```

アプリごとの `lib.cjs` がないもの（または `RP_WORK` を指定したとき）は、共通の土台を使う。`RP_WORK`（リポジトリの外の作業フォルダ）を決め、`sync-site.sh` で写しを作り、
このフォルダの `firebase.json` のポートでエミュレーターを `--project demo-roomk-rp` で起動しておく。ルールは検査が `database.rules.json` から読み込ませる。

- 切断は、ブラウザーとエミュレーターの間に中継をはさみ、前の接続の通信だけを捨てて作る（`setOffline` では、サーバーがすぐ切断に気づくので作れない）
- 並べて流すときは `E2E_PORT` と `PROXY_PORT` を1本ずつ変える

### 進んだ場面で切る

```bash
node tests/room-presence/deep.cjs tatoe-gp 240      # 秒数の上限。画面を自動で操作して進め、場面ごとに切って戻す
node tests/room-presence/deep-bugs.cjs do-mannaka   # deep.cjs で見つかった不具合だけ（do-mannaka・tatoe-gp・tatoe-narabe）
```

- どちらも共通の土台（`RP_WORK`）を使う。`deep.cjs` は `PROXY_PORT` とその次の番号の2つを使う
- `○` 変化なし・`△` 戻ったが、変わった所がある（不具合とは限らないので、人が読んで分ける）・`×` 戻らない。操作はでたらめに選ぶので、`SEED` を変えると進み方が変わる
- `SKIP`（確かめた場面をカンマで並べる）・`BACK_MS`（戻るまで待つ時間）・`VERBOSE=1`（押したものを出す）

## 結果

2026-12-21: eigo-iro-narabe・tenteko-tewake・tsunagete-story・yonkoma-mawashi は、直す前は失敗し、直したあとは合格（`same-name` は eigo-iro-narabe をのぞく3本）。

2026-12-22: kotoba-dash・kotoba-hiroi・minna-ranking・suki-mono-map・yosa-map も同じ（3つの手順とも、直す前は失敗し、直したあとは合格）。

2026-12-22: 残りの23本を共通の土台で測った（修正はしていない）。21本で再現した。表は `docs/reports/room-presence-2026-12-22.md`。
同じ日に、ホスト側の13本を直した（ホスト側の手順はすべて合格）。
続けて参加者側の11本も直した（参加者側の手順はすべて合格）。
残りの6本も直した（blackjack・esadori の `drop-host` は、待合室でホストの席の順が変わるもとからの動きで、1項目だけ失敗する）。

2026-12-23: blackjack・esadori の `drop-host` も合格にした（待合室に戻るホストを、moji-soroe と同じく先頭の席に戻す）。

2026-12-23: `deep.cjs` を32本に流した。在室は戻る。`deep-bugs.cjs` の3本は、直す前は失敗し、直したあとは合格。くわしくは `docs/reports/room-presence-2026-12-22.md`。
