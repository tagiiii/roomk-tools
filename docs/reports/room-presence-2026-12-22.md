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

## 追記: ゲームの進んだ場面で切る（2026-12-23）

オーナーの依頼により、始めた直後だけでなく、投票・答え合わせ・結果などの場面でも切って戻した。確かめただけで、アプリは直していない。
`tests/room-presence/deep.cjs` が画面を自動で操作してゲームを進め、場面ごとに参加者・ホストの順に数秒切って戻し、ルームの中身・本人の画面・切れていないほかの子の画面をくらべる。隔離エミュレーターで32本、合わせて711回切った。

- **在室**: 711回のうち709回は40秒以内に席に戻った。残りの2回は eigo-iro-narabe のホストで、同じ画面で20回近く切ったあとに40秒をこえた（そのあとの場面では在室だった）。新しい画面で流し直すと戻った。続けて切ると SDK がつなぎ直しの間隔を延ばすためと見ている（推測）
- **画面のエラー**: なし

### 見つかった不具合（どちらも、今回の在室の直しより前からの作り。`deep-bugs.cjs` で決まった手順で再現する）

| アプリ | 起きること | 原因 |
|---|---|---|
| do-mannaka | 結果の画面で参加者が切れると、その子の答えが表から消え、戻っても出ない。残りの答えで「まんなか」を計算し直すので、ほかの子の判定も変わる（10・20・30・40・50 で 20 の子が切れると、±0pt だった 40 の子が「いいセン！ +50pt」になる）。**得点そのものは変わらない** | `handleResult()` が、採点したときの記録でなく、いまの `players` の `answer` から計算する。席を戻すとき `answer` は戻さない |
| tatoe-narabe | 発言の場面で参加者が切れて戻ると、たとえのチャットの欄（入力と「送る」）が消えたままになる。だれかが書きこむなど、ルームが次に変わると出る | `presence.ready` が true になる前に描いた画面を、true になったあとに描き直さない（`showGuestConnection()` がチャットの欄を見ていない） |

tatoe-gp も結果をいまの `players` から計算するので、だれかが切れているあいだだけ、票数・順位・グランプリの表示が変わる。戻ると元どおりになる（戻らずに閉じたときは、変わったまま）。得点は変わらない。

### 不具合ではないもの

- pittari-meter の回答中に切れると、決めた予想が消えて選び直しになる（決まりどおり。AGENTS.md）
- 回答・投票の人数は、切れている子をのぞいて数えるアプリがある（もとからの作り）
- `joinedAt`・oekaki-dengon の `seat` が新しくなり、一覧の並びが後ろになる。お絵かきの順番には使っていない

### 通っていない場面

blackjack・moji-soroe・esadori・career-sugoroku の最後の結果。切ったのは数秒で、2分に近い切断は進んだ場面では試していない。iPhone・iPad の実機 Safari は未確認。

## 追記: 進んだ場面の不具合3本を直した（2026-12-23）

オーナーの承認により直した。

- do-mannaka・tatoe-gp: 採点と同じ transaction で、使った答え（tatoe-gp は票も）を `roundResult` に控え、結果の表・判定・票数・順位をそこから出す。控えのないルーム（古い画面のホストが採点した）は、今までどおり `players` から出す。得点の計算と、`players` から出す得点の一覧は変えていない（切れている子は、そのあいだ得点の一覧からは消える）
- tatoe-narabe: つながりの状態が変わったら、チャットの送る欄も描き直す
- `deep-bugs.cjs`: 3本とも、直す前は失敗し、直したあとは合格
- `play-host`・`play-guest`・`drop-guest`・`late-guest`: 3本とも合格。`send-guest`: do-mannaka・tatoe-gp が合格
- `deep.cjs`: 3本とも、結果の表・チャットの欄は変わらなくなった。もとからある E2E は word-wolf の `ranking`（do-mannaka・tatoe-gp を含む）、tatoe-narabe の `e2e1`・`e2e2` が合格

## 追記: 最後の結果画面と、長い切断（2026-12-24）

オーナーの依頼により、上の「通っていない場面」を確かめた。確かめただけで、アプリは直していない。

### 最後の結果画面で切る（数秒）

blackjack・moji-soroe・career-sugoroku は、参加者・ホストとも席に戻り、ルームの中身も画面も変わらなかった。
esadori の結果（`result/reveal`）は 2026-12-23 に通っていて、変化なしだった。上の「通っていない場面」に入れたのは書き間違い。

### 進んだ場面で105秒切る

`deep.cjs` の `LONG_MS=105000`。ブラウザーも圏外にし、参加者が切れているあいだは、ほかの人が遊び続けるようにした。32本を合わせて110回（参加者55・ホスト55）。1本につき参加者・ホスト1〜3回ずつで、すべての場面は通していない。

- **在室**: 107回は、つながるとすぐ（1秒以内に）席に戻った。ホストの場合もルームは残った
- **戻らなかった3回は決まりどおり**: oekaki-dengon・pita-hame・tatoe-narabe の参加者。切れているあいだに、残った人が次のゲームや「待たずにもう一度プレイ」へ進んだため。進まなければ、3本とも戻った
- **得点**: 切れたことで減ったものはなし（変わったのは、切れているあいだに次の回・新しいゲームへ進んだときだけ）

### 見つかった不具合（1つ・軽い）

oekaki-dengon: 切れているあいだに次のゲームが始まると、戻った参加者に「ルームが閉じられたよ」と出る。ルームは続いていて、正しくは「ゲームが始まっていたよ。終わったら入りなおしてね」。
在室の書き戻し（`writeBackPresence()`）がほぼ同時に2回走り、1回目が正しい文を出した直後に、2回目が `gone` と判定して上書きする。

### 不具合ではないもの

- magire-eshi で、ホストがつながっているのに在室が戻らず、2分でルームが消えることがあった。検査の自動操作が「みんなにみせる画面をひらく」を押し続け、窓を何十枚も開いていたため。開かないようにすると2回とも、1枚だけ開いた場合も、ふつうに戻った
- ホストが読み直すと「終わる」などのボタンが見えなくなるのは、たたむメニューが閉じるだけ
- お絵かきや話し合いの時間切れは、だれかが切れていても進む（もとからの作り）

まだ確かめていないこと: iPhone・iPad の実機 Safari。

## 追記: oekaki-dengon のお知らせを直した（2026-12-24）

オーナーの承認により直した。トップへ戻る処理が重なったら、先に始めたほうの知らせだけを出す（`state.leavingEpoch`）。

- `deep-bugs.cjs oekaki-dengon`: 直す前は3回とも「ルームが閉じられたよ」に変わって失敗し、直したあとは3回とも合格。ルームが本当になくなったときの「ルームが閉じられたよ」は今までどおり
- 在室の検査: `drop-*`・`late-*`・`same-name`・`gone-host`・`play-host`・`leave-guest` が合格。`play-guest` は「ルームの中身は変わらない」だけ失敗する。戻った人の `seat`（一覧の並び）が新しくなるためで、直す前の版でも同じ（もとからの動き。お絵かきの順番には使っていない）
- もとからある `tests/oekaki-dengon/shapes.test.cjs`: 34項目とも合格
