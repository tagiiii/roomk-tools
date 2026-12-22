# 通信が切れて戻ったときの在室の再現確認（23本・2026-12-22）

対象: main `360affb`。エミュレーターだけを使い、本番の Firebase には接続していない。**アプリのコードは変えていない**。
手順と実行のしかたは `tests/room-presence/README.md`。測ったのは待合室の段階だけ。ゲームの途中の切断と、iPhone・iPad の実機 Safari は確かめていない。

## 結果

23本のうち、問題なしは kaburazu-hint と oekaki-dengon の2本。21本で1つ以上が再現した。

- **開いたまま**: 画面を開いたまま通信が一度切れ、自動でつながり直す（`drop-*`）
- **遅れた切断**: 回線が何も言わずに切れたまま読み直し、戻ったあとに前の接続の切断が届く（`late-*`）
- **同じ名前**: 参加者が切れているあいだに、別の端末が同じ名前で入る（`same-name`）

×＝再現した、○＝問題なし。

| アプリ | 開いたまま・ホスト | 開いたまま・参加者 | 遅れた切断・ホスト | 遅れた切断・参加者 | 同じ名前 |
|---|---|---|---|---|---|
| jinro | × | × | × | × | ○ |
| koedake-theater・uso-jisho・kakure-number・oshitsuke-zukan・tatoe-gp・pittari-meter・pita-hame | × | × | × | × | × |
| ikutsu-ieru・magire-eshi・word-wolf・tatoe-narabe | × | ○ | × | ○ | ○ |
| name-change | ×（画面はふさがらない） | ○ | ×（画面はふさがらない） | ○ | ○ |
| do-mannaka | ○ | × | × | × | × |
| toomawashi・kotoba-pair | ○ | × | ○ | × | × |
| moji-soroe・blackjack・esadori | ○ | ○ | × | × | ×（新しい端末の在室も消える） |
| kossori-word | ○ | ○ | × | ○ | ○ |
| career-sugoroku | ○ | ○ | ○ | × | ○ |
| kaburazu-hint・oekaki-dengon | ○ | ○ | ○ | ○ | ○ |

## 起きること

- **ホスト**: 切断のままになり、参加者の画面が「待っています」でふさがる。`expire-host`（つながり直してから2分あまり待つ）を word-wolf・jinro・pittari-meter で流すと、ホストが画面を開いているのにルームが消えた。比べるために流した kaburazu-hint では残った
- **参加者**: 参加者の一覧から消えたまま（jinro は切断中のまま）になる。読み直すまで戻らない
- **同じ名前**: 前の端末が、別の人の席のまま画面に残る。moji-soroe・blackjack・esadori では、前の端末を閉じると新しい端末も一覧から消える

## 直すときに決めること

- `docs/kaizen-backlog.md` の P-14（2026-09-06）は、自動復帰を do-mannaka のホストだけで承認し、ほかのアプリと参加者側の復帰は含めないとしている。直すには、この範囲を広げる承認がいる
- 切れ方が身近で被害が大きいのは「開いたまま・ホスト」の13本
- 参加者側を直すときは、得点・票・答えを戻す形をアプリごとに決める（`tryReconnect` が戻している値にそろえる）
