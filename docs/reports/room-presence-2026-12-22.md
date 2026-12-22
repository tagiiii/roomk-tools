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

## 追記: ホスト側の13本を直した（2026-12-22）

オーナーの承認により、「開いたまま・ホスト」が×の13本に `startHostWatch()` を入れた。直したあと、ホスト側の手順はすべて合格した。

- `drop-host`・`late-host`・`expire-host`・`gone-host`・`play-host`（ゲームの途中。お題・役・得点などのルームの中身が変わらない）: 13本とも合格
- `close-host`: 11本が合格。kakure-number と tatoe-gp は待合室に閉じるボタンがないので対象外
- 参加者側の3手順は、直す前と同じ結果（この直しでは触っていない）
- もとからある E2E: word-wolf の `e2e1`・`voting`・`ranking`、tatoe-narabe の `e2e1`・`e2e2`、name-change の `e2e1`、pittari-meter の `e2e1` が合格

このときの残り: 参加者側、moji-soroe・blackjack・esadori・kossori-word・do-mannaka のホストの「遅れた切断」、「同じ名前」。

## 追記: 参加者側の11本を直した（2026-12-22）

オーナーの承認により、「開いたまま・参加者」が×の11本に `startGuestWatch()` を入れた。直したあとの結果は次のとおり。

- `drop-guest`・`late-guest`・`same-name`: 11本とも合格
- `play-guest`（ゲームの途中。得点・役・手札・順番などのルームの中身が変わらない）: 11本とも合格
- `send-guest`（切れているあいだに答え・票を送る。同じ回なら届き、次の回がはじまっていたら捨てる）: 送り方を変えた7本（do-mannaka・koedake-theater・uso-jisho・toomawashi・kakure-number・tatoe-gp・pittari-meter）が合格。uso-jisho は切れているあいだ投票のボタンが出ないので、戻ったあとに投票できることを見た
- `leave-guest`（自分で退出したら戻らない）: 10本が合格。tatoe-gp は、ふだんの画面に参加者の退出ボタンがないので対象外
- `kick-guest`（GMが退出にした人は戻らない）: jinro が合格
- ホスト側の `drop-host`・`late-host`・`gone-host`・`play-host`: 13本のうち今回も触った8本で、直したあとも合格
- もとからある E2E: toomawashi の `e2e1`、pittari-meter の `e2e1`、word-wolf の `voting`（jinro を含む）・`ranking`（do-mannaka・tatoe-gp を含む）が合格

このときの残り: moji-soroe・blackjack・esadori・kossori-word・do-mannaka のホストの「遅れた切断」、moji-soroe・blackjack・esadori・career-sugoroku の参加者の「遅れた切断」、moji-soroe・blackjack・esadori の「同じ名前」。iPhone・iPad の実機 Safari は未確認。

## 追記: 残りの6本を直した（2026-12-22）

オーナーの承認により、moji-soroe・blackjack・esadori・kossori-word・do-mannaka・career-sugoroku に残っていた「遅れた切断」と「同じ名前」を直した。これで、上の表の×はすべて直した。

- `late-host`・`late-guest`・`same-name`・`drop-guest`・`expire-host`・`gone-host`・`play-host`・`play-guest`・`leave-guest`: 6本とも合格
- `drop-host`: moji-soroe・kossori-word・do-mannaka・career-sugoroku が合格。blackjack・esadori は在室には戻るが、「ルームの中身は変わらない」だけ失敗する。待合室でホストが切れて戻ると、ホストの席の順が最後になるため。直す前からの動きなので、変えていない
- career-sugoroku のもとからあるテスト: `engine`・`text`・`room`・`net` と、E2E の A・B・D が合格。C・E は、通信を切ったあとにブラウザーが出す `unload` の警告をコンソールのエラーに数えて失敗する（直す前の版でも同じ）。この警告だけを除いた写しでは合格

まだ確かめていないこと: iPhone・iPad の実機 Safari。ゲームの途中は、始めた直後に一度切った場合だけ。
