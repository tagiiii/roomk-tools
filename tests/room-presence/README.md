# 在室のたしかめ（ルーム型に共通）

通信が切れて戻ったときの在室を、どのルーム型でも同じ手順で確かめる。各アプリの `tests/{アプリ}/lib.cjs` か、共通の土台（このフォルダの `lib.cjs`）を使う。
**本番の Firebase には接続しない**（エミュレーター向けの写しを使い、本番あての通信が出たら失敗にする）。

| 手順 | 内容 |
|---|---|
| `drop-host`・`drop-guest` | 画面を開いたまま通信が一度切れ、自動でつながり直す。自分で在室に戻る・本当に閉じたら切断になる |
| `twice-host`・`twice-guest` | つながり直した直後、切断の予約の返事が届く前に、もう一度切れる。画面を開いていれば、つながったあと在室に戻る・本当に閉じたら切断になる |
| `expire-host` | `drop-host` のあと2分あまり待つ。ホストが画面を開いているルームは残る |
| `stale-guest` | 参加者の通信が切れているあいだに期限が来る。そのあいだにホストが戻って続けていたら、参加者がつながってもルームは残る。切れた時刻が新しくなったら古い時刻では消えない・本当に期限が来たら消える（時刻はデータで動かすので、2分は待たない） |
| `stale-watch` | みんなにみせる画面（`?watch=`）。切れた時刻が新しくなったら、古い時刻で「終了しました」にならない・本当に期限が来たら終わりの表示になる（共通の土台だけ。`RP_WORK` を付ける。見るだけの画面があるツールで） |
| `close-host`・`gone-host` | `drop-host` のあと、ホストが画面のボタンで閉じる・ルームが外から消える。そのあとホストの画面を閉じても、中身のないルームができない |
| `play-host` | ゲームをはじめてから、ホストの通信が一度切れて戻る。ルームの中身（お題・役・得点など）が変わらない |
| `play-guest` | ゲームをはじめてから、参加者の通信が一度切れて戻る。ルームの中身（得点・役・手札・順番など）が変わらない |
| `send-guest` | 切れているあいだに参加者が答え・票を送る。同じ回なら届き、次の回がはじまっていたら捨てる（送り方は `presence.cjs` の `SEND`。7本） |
| `leave-guest` | 一度切れて戻ったあと、自分で退出する。待っても、切れてつながっても、席は戻らない（tatoe-gp は対象外） |
| `leave-lost` | 退出を押し、切断の予約の取り消しがサーバーに届いて、返事が来る前に切れる。すぐつながり直せば退出でき、「いる」のまま残らない |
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
node tests/room-presence/deep-bugs.cjs do-mannaka   # deep.cjs で見つかった不具合だけ（do-mannaka・tatoe-gp・tatoe-narabe・oekaki-dengon）
```

- どちらも共通の土台（`RP_WORK`）を使う。`deep.cjs` は `PROXY_PORT` とその次の番号の2つを使う
- `○` 変化なし・`△` 戻ったが、変わった所がある（不具合とは限らないので、人が読んで分ける）・`×` 戻らない。操作はでたらめに選ぶので、`SEED` を変えると進み方が変わる
- `SKIP`（確かめた場面をカンマで並べる）・`BACK_MS`（戻るまで待つ時間）・`VERBOSE=1`（押したものを出す）
- `ONLY`（正規表現に合う場面だけ切る。最後の結果だけを見るときなど）
- `LONG_MS=105000`（長い切断。ブラウザーも圏外にして、参加者が切れているあいだは、ほかの人が遊び続ける）。`KEEP_NEVER='もう一度|待たずに'` のように書くと、そのあいだ押さないボタンを足せる（次のゲームが始まると、切れていた人は戻れない決まりのアプリがあるため）
- 「みんなにみせる画面」の窓は開かない（`WINDOWS=1` で1枚まで開く）。押すたびに窓が増えると端末が重くなり、通信も詰まって、アプリの不具合のように見える
- 長い切断は1本4〜8分かかる。同時に流すのは4〜6本まで

## 結果

2026-12-21: eigo-iro-narabe・tenteko-tewake・tsunagete-story・yonkoma-mawashi は、直す前は失敗し、直したあとは合格（`same-name` は eigo-iro-narabe をのぞく3本）。

2026-12-22: kotoba-dash・kotoba-hiroi・minna-ranking・suki-mono-map・yosa-map も同じ（3つの手順とも、直す前は失敗し、直したあとは合格）。

2026-12-22: 残りの23本を共通の土台で測った（修正はしていない）。21本で再現した。表は `docs/reports/room-presence-2026-12-22.md`。
同じ日に、ホスト側の13本を直した（ホスト側の手順はすべて合格）。
続けて参加者側の11本も直した（参加者側の手順はすべて合格）。
残りの6本も直した（blackjack・esadori の `drop-host` は、待合室でホストの席の順が変わるもとからの動きで、1項目だけ失敗する）。

2026-12-23: blackjack・esadori の `drop-host` も合格にした（待合室に戻るホストを、moji-soroe と同じく先頭の席に戻す）。

2026-12-23: `deep.cjs` を32本に流した。在室は戻る。`deep-bugs.cjs` の3本は、直す前は失敗し、直したあとは合格。くわしくは `docs/reports/room-presence-2026-12-22.md`。

2026-12-24: 最後の結果画面（4本）と、進んだ場面での105秒の切断（32本・110回）を確かめた。在室の不具合はなし。 見つかった oekaki-dengon のお知らせの違いは直し、`deep-bugs.cjs` に足した。

2026-12-25: `twice-host`・`twice-guest` を足し、ルーム型に流した。切断の予約の返事を待ちつづける作りの22本で、つながり直しても在室に戻らない（toomawashi は、あとで本当に閉じても切断にならない）ので直し、直したあとは合格: koedake-theater・uso-jisho・kakure-number・oshitsuke-zukan・tatoe-gp・name-change・ikutsu-ieru・do-mannaka・magire-eshi・word-wolf・pittari-meter・pita-hame・tatoe-narabe・kossori-word・jinro・toomawashi・kaburazu-hint・kotoba-pair・kotoba-meter・career-sugoroku・circle-time・sakusen-kaigi。
直す前の失敗を見たのは tatoe-narabe・kakure-number・word-wolf・jinro・kossori-word・toomawashi・kaburazu-hint・kotoba-pair・kotoba-meter・career-sugoroku・circle-time・sakusen-kaigi（残りは同じ作り）。circle-time と sakusen-kaigi は、それぞれの土台で同じ手順を流した。
共通の土台でルームを作れない eigo-iro-narabe・hiroba-roulette・pittari-beat は、つながるたびにやり直す作りであることを、コードで確かめた。do-mannaka の `close-host` は、閉じるボタンの名前が合わず、直す前から流せない。

2026-12-25: `leave-lost` を足した。word-wolf・name-change・ikutsu-ieru・magire-eshi・tatoe-narabe・kossori-word は、直す前は退出できない（kossori-word はトップに戻るが席が残る）。直したあとは6本とも合格。
koedake-theater は、1回目の退出が効かず、もう一度押すと退出できる（まだ直していない）。uso-jisho・kakure-number・oshitsuke-zukan・tatoe-gp・pita-hame・kotoba-pair にも、予約の取り消しを上限なしで待つ所がある（コードで見ただけ）。
