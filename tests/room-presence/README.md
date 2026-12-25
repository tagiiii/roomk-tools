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
| `leave-again` | 退出を続けて2回押して、すぐ入り直す。1回目の残りの片付けが、あとから来て新しい席を消さない |
| `close-lost` | ホストが閉じるボタンを押し、切断の予約の取り消しの返事が来る前に切れる。すぐつながり直せばルームが消え、ホストはトップに戻る |
| `enter-host`・`enter-guest` | 「ルームを作る」「参加する」を押し、切断の予約の返事が来る前に切れる。すぐつながり直せば、押し直さなくても入れて、在室になる |
| `back-host`・`back-guest` | 同じ所で切れたあと、入口の画面の「もどる」を押す。つながっても待合室が勝手に開かず、ルームも席も残らない（「接続を待っています」が画面をふさぐアプリは、押せないので確かめない） |
| `reload-host`・`reload-guest` | 読み込み直した直後、切断の予約の返事が来る前に、もう一度切れる。つながれば、もとのルームに戻る |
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

### 役割を入れかえる・続けて2回押す

```bash
node tests/room-presence/swap.cjs jinro 40      # 遊ぶ → 閉じる → 参加していた人がホストになり、ホストだった人が参加する（読み込み直さない）
node tests/room-presence/double.cjs jinro 60    # でたらめに遊びながら、押すたびに150ミリ秒あとに同じ場所をもう一度押す
node tests/room-presence/top.cjs kanpe-housou 50 # 前の場面をいちばん下まで送っておき、場面が変わったあと、先頭から見えるか
node tests/room-presence/remove-twice.cjs hit-blow # 待合室の「外す」を続けて2回押しても、1人しか外れないか
node tests/room-presence/entry.cjs blackjack       # 作る・参加するの途中で切れて、戻る・作り直す・別のルームに入る
```

- どれも共通の土台（`RP_WORK`）を使う。画面を自動で操作する部品は `auto.cjs`（`deep.cjs` と同じもの）、ホストで部屋を作る・閉じる・トップに戻ったかは `steps.cjs`
- `swap.cjs`: 前のルームのホスト用のボタンや、前の役・手札が残っていないかを見る。「残り」は、その場面で1回目には出ていなかった物。`★` は押せるもの（手札・えらべる名前など、場面で変わる物も出るので、人が読んで分ける）
- `double.cjs`: 1回目で画面が変わり、2回目が同じ場所に出た別の物に当たったものを書き出す。`効` は2回目が効いた所、`守` は二度押しの守りで捨てた所。えらぶ・開く・かくすボタンに当たったものは、ふつう直さなくてよい。確かめの窓（`confirm`）が出たときは、2回目を押さない（人の手では、窓が2回目を受け止めるため）
  - `幅` は、いまの大きさでは当たらないが、ほかの画面の大きさやボタンの端では当たる組（押さずに、場所だけを調べる）。`遅` は、端末が重くて2回目が450ミリ秒より遅れて届いたもの（二度押しではなくなっているので、流し直して見る）
  - 押す大きさは `HOST_VP`・`GUEST_VP`（はじめは 1280x720・375x667）、間は `GAP_MS`。`SIZES=0` で、ほかの大きさを調べない
- `top.cjs`: `★` は、見出しが1つも見えないところから始まったもの、`△` は、見出しの一部がかくれて始まったもの、`外` は、新しく出た文が1つも画面の中にないもの。1つの画面の中で場面（段階・回）が変わる作りは、画面の切りかえ（`showScreen`）だけでは先頭へ戻らない。すごろくの「サイコロ → コマを進める」のように、同じ場面の続きで動かさないほうがよいものもあるので、人が読んで分ける
- `remove-twice.cjs`: 端末のない人（または参加者）を3人足し、いちばん上の「外す」を続けて2回押す。画面の大きさと、押す間を変えて8通り。大きさは `HOST_VP`、間は `GAP_MS`
- `entry.cjs`: 切れ方4つ（`lost` 予約の返事が失われる・`off` 押す前から切れている・`hold` まとめてあとで流れる・`slow` 返事がおそい）× ホスト／参加者 × 押し方（`b` 戻る・`r` 作り直す／同じルームに入り直す・`c` 作る・`j` 別のルームに入る・`o` 開き直す）。
  つながったあと、最後に押したとおりの画面にいるかを、6秒後と11秒後に見る。はじめから16通り。`node tests/room-presence/entry.cjs blackjack off-h-b lost-g-bo` のように、えらんで流せる。「戻る」がない・かくれている・押せないアプリは、入れれば合格にする
- 同じアプリの検査を2つ並べて流さない（ルームを消す検査があり、となりの検査のルームに当たることがある）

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
`remove-twice.cjs` は、「外す」がある21本に流した。17本は、直す前は2人外れ、直したあとは8通りとも合格（kimochi-ate は 1024x768 でだけ起きた）。
`entry.cjs` は、作る・参加するを直した7本（blackjack・esadori・moji-soroe・oshitsuke-zukan・kaburazu-hint・tatoe-gp・jinro）に流し、16通りとも、最後に押したとおりになった。ほかの多くのアプリは、切れているあいだの「戻る」のあと、つながると待合室が開く（直していない）。
oshitsuke-zukan の `stale-guest` は、2項目が落ちる。待合室でホストが切れているあいだに参加者が読み込み直すと、理由を出して「参加する」の画面を開く作りなので、この手順には合わない（不具合ではない）。
同じ日に、共通の土台で動く61本へ `close-lost`・`enter-host`・`enter-guest`・`leave-again`・`swap.cjs`・`double.cjs`・`top.cjs` も流した（`back-*`・`reload-*` は、直したアプリだけ）。結果と、共通部品（`apps/shared/js/rtdb-utils.js`）を直さないと残るものは `docs/reports/audit-2026-12-25.md` に書いてある。
