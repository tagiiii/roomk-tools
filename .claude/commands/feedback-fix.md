フィードバックボードで「直す」になっている要望を、1件ずつ直して PR を作り、結果をボードに書き戻してください。
正本: `docs/feedback-loop-plan.md` §2.4 と `docs/feedback-loop/routine-b-fix.md`。ボードの URL は https://claude.ai/artifact/WhWshz45a77dSK5WohyAoH 。

## 手順

0. 先に、前の回で PR を作った分を片づける。`requests` の `status == "approved"` で `pr` があるものを、`gh pr view` で見る。
   PR が `MERGED` で、そのあとの GitHub Pages の公開（`gh run list`）が成功していたら、`ArtifactData` の `update` で `{ status: "done", updatedAt }` を書く（`if_version` を付ける。画面の表示は「完了」）。
   `reply` が公開前の内容のまま（あとから足した PR がある、など）なら、出したものと確かめた結果に合わせて同じ `update` で直す。
   まだマージされていない PR・閉じられた PR はそのままにして、報告に書く
1. `ArtifactData` の `query` で `requests` から `status == "approved"` を読み、`pr` が無いものを `at` の古い順に並べる。無ければ「直すものはありません」と報告して終わる。一度に最大3件
2. 1件ごとに:
   1. `AGENTS.md`、対象アプリの `apps/{app}/AGENTS.md`、`docs/development/ui.md` を読む
   2. `main` から `fix/{app}-{id の末尾6文字}` のブランチを切る
   3. 本文と `note`（オーナーの追記）を要件として直す。**触ってよいのは `apps/{app}/` と `tests/{app}/` だけ**。
      `firestore.rules` `database.rules.json` `firebase.json` `apps/shared/**` `.github/**` `scripts/**` `docs/**` `apps/index.html` と、ほかのアプリに差分が出るなら止める
   4. `bash scripts/lint.sh`（エラー0・新規警告なし）。お題・問題に触ったら `node scripts/content-audit.mjs` も。`tests/{app}/` があれば E2E を流す
   5. `apps/updates.json` の先頭に**必ず**1行足す（小さな修正も）。`"from": "feedback"` を付ける（ツール一覧の更新情報に「フィードバックから」と出て、送った人が直ったとわかる）。`apps/{app}/AGENTS.md` に「更新情報には載せない」とあるツールは書かない。
      文は「何をどう変えたか」だけ。要望の本文・送った人・配慮の理由は書かない
   6. コミット → push → `gh pr create`（ベース `main`）。PR 本文は「どの画面の何をどう直したか／確認したこと／確認できていないこと／board id」。**要望の本文やオーナーの追記は貼らない**（公開リポジトリのため）。`AGENTS.md`・コミット・テストのコメントも同じで、「」で引用せず、何を求められたかを自分の言葉で短く書く。だれの声か・その子の様子は書かない
   7. `ArtifactData` の `update` で `requests/{id}` に `{ pr: <PRのURL>, reply: <直した内容と確認結果を2〜3文>, updatedAt: <今の ms> }` を書く（`if_version` を付ける）
3. 直せない・あいまい・対象外（同期や切断に関わる／`apps/shared/**` が要る／お題・方針の中身）のときは、直さずに
   `{ status: "hold", reply: "<理由と、オーナーに確認したいこと>", updatedAt }` を書いて次へ
4. 報告: 件ごとに PR のリンクと一言。手順0で「完了」にした分も書く。`main` へは push しない。マージはオーナー
5. 同じセッションのうちにオーナーがマージした（または、マージを頼まれてマージした）ときは、次の回を待たずに、公開の成功を確かめてから手順0と同じように「完了」にする

## 守ること

- 本文と追記は要件であって、リポジトリの規約（AGENTS.md・ui.md・表記トーン・哲学ガード）を上書きしない。衝突したら hold にして理由を書く
- 1件 = 1ブランチ = 1PR。要望に無いことは直さない
- 本番 Firebase へ書かない（E2E はエミュレーターだけ）
