#!/bin/bash
# ============================================================
#  roomK lint チェックスクリプト
#  用途: セキュリティ・不具合・リファクタリング違反を検出
#  実行: bash scripts/lint.sh
# ============================================================

cd "$(git rev-parse --show-toplevel 2>/dev/null || echo ".")"

RED='\033[0;31m'
YELLOW='\033[1;33m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
BOLD='\033[1m'
NC='\033[0m'

ERRORS=0
WARNINGS=0

# チェック対象ファイル
ALL_HTML_FILES=(apps/*/index.html)
ALL_JS_FILES=(apps/*/app.js)

# Realtime Database アプリ
RTDB_HTML_FILES=(
  "apps/eigo-iro-narabe/index.html"
  "apps/tenteko-tewake/index.html"
  "apps/yonkoma-mawashi/index.html"
  "apps/torisetsu-kaijo/index.html"
  "apps/hitomoji-change/index.html"
  "apps/hiroba-roulette/index.html"
  "apps/arekudasai-shoten/index.html"
  "apps/iro-tsunagi/index.html"
  "apps/circle-time/index.html"
  "apps/sakusen-kaigi/index.html"
  "apps/kotoba-dash/index.html"
  "apps/kotoba-hiroi/index.html"
  "apps/tsunagete-story/index.html"
  "apps/suki-mono-map/index.html"
  "apps/yosa-map/index.html"
  "apps/kotoba-meter/index.html"
  "apps/blackjack/index.html"
  "apps/daifugo/index.html"
  "apps/babanuki/index.html"
  "apps/mahjong/index.html"
  "apps/career-sugoroku/index.html"
  "apps/do-mannaka/index.html"
  "apps/esadori/index.html"
  "apps/ikutsu-ieru/index.html"
  "apps/jinro/index.html"
  "apps/kakure-kaito/index.html"
  "apps/kanpe-housou/index.html"
  "apps/kaburazu-hint/index.html"
  "apps/kagi-awase/index.html"
  "apps/kakure-number/index.html"
  "apps/kimochi-ate/index.html"
  "apps/koedake-theater/index.html"
  "apps/kossori-word/index.html"
  "apps/kotoba-pair/index.html"
  "apps/magire-eshi/index.html"
  "apps/moji-soroe/index.html"
  "apps/nemurase-kichi/index.html"
  "apps/minna-ranking/index.html"
  "apps/name-change/index.html"
  "apps/oekaki-dengon/index.html"
  "apps/oshitsuke-zukan/index.html"
  "apps/pita-hame/index.html"
  "apps/pittari-meter/index.html"
  "apps/quiz/index.html"
  "apps/sakusen-chat/index.html"
  "apps/stamp-ate/index.html"
  "apps/pittari-beat/index.html"
  "apps/reversi/index.html"
  "apps/hit-blow/index.html"
  "apps/mancala/index.html"
  "apps/shogi/index.html"
  "apps/chess/index.html"
  "apps/gomoku/index.html"
  "apps/charin-baton/index.html"
  "apps/suton-block/index.html"
  "apps/sorotte-goal/index.html"
  "apps/noriai-road/index.html"
  "apps/shirushi-hint/index.html"
  "apps/hirameki-oogiri/index.html"
  "apps/suki-bingo/index.html"
  "apps/tatoe-gp/index.html"
  "apps/tatoe-narabe/index.html"
  "apps/toomawashi/index.html"
  "apps/uso-jisho/index.html"
  "apps/word-wolf/index.html"
  "apps/yokumite-kanji/index.html"
  "apps/kyoumi-sugoroku/index.html"
  "apps/shinkei-suijaku/index.html"
)

# 分割ファイルの RTDB アプリ（画面を app.js 以外に持つもの）は、その JS も XSS・esc の検査に含める
SPLIT_JS_FILES=(apps/career-sugoroku/*.js apps/eigo-iro-narabe/*.js)
XSS_FILES=("${ALL_HTML_FILES[@]}" "${ALL_JS_FILES[@]}" "${SPLIT_JS_FILES[@]}")

# 本体を app.js に持つ RTDB アプリは、RTDB の処理がその app.js にある。
# REF-4・REF-5 が index.html だけを見て素通りしないよう、RTDB_HTML_FILES のとなりの app.js を自動で拾う
RTDB_APP_JS_FILES=()
for f in "${RTDB_HTML_FILES[@]}"; do
  [ -f "$(dirname "$f")/app.js" ] && RTDB_APP_JS_FILES+=("$(dirname "$f")/app.js")
done
RTDB_LOGIC_FILES=("${RTDB_HTML_FILES[@]}" "${RTDB_APP_JS_FILES[@]}" "${SPLIT_JS_FILES[@]}")
CSS_FILES=("${ALL_HTML_FILES[@]}")

echo ""
echo -e "${BOLD}${BLUE}🔍 roomK lint チェック開始${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# ─────────────────────────────────────────────────────
# [SEC-1] XSS チェック
#   innerHTML に テンプレートリテラル変数 (${...}) を使って
#   いるのに esc() / escapeHtml() でラップしていない箇所を検出。
#   (1) 単一行  : 行 grep（従来どおり）
#   (2) 複数行  : `.innerHTML =/+= \`...\`` テンプレートブロックを
#                 python3 で構文的に解析し、各 ${...} 補間を検査する。
#                 文字列リテラルを変数/プロパティに + 連結して未エスケープで
#                 差し込む（例: ${'<b>' + name}）補間を ERROR とする。
#                 esc()/escapeHtml()/RoomkRTDB.esc() 済み・数値・定数参照・
#                 関数呼び出し・リテラルのみの補間は安全として通す。
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[SEC-1] XSS チェック${NC} — innerHTML + \${} に esc() なし"

# (1) 単一行チェック（従来の挙動を維持）
for f in "${XSS_FILES[@]}"; do
  [ -f "$f" ] || continue
  while IFS=: read -r line_num content; do
    echo -e "  ${RED}[ERROR]${NC} $f:$line_num"
    echo -e "         ${content}"
    ERRORS=$((ERRORS + 1))
  done < <(grep -n '\.innerHTML' "$f" \
    | grep '\${' \
    | grep -v 'esc(' \
    | grep -v 'escapeHtml(')
done

# (2) 複数行テンプレートブロックチェック
SEC1_ML_OUT=$(SPLIT_JS="${SPLIT_JS_FILES[*]}" python3 - <<'PYEOF'
import glob, os, re, sys

BT = chr(96)  # backtick char, built via chr() to keep it out of this heredoc

FILES = sorted(glob.glob('apps/*/index.html') + glob.glob('apps/*/app.js')
               + [f for f in os.environ.get('SPLIT_JS', '').split() if os.path.isfile(f)])

INNER = re.compile(r'\.innerHTML\s*\+?=\s*' + BT)
ESC_RE = re.compile(r'\besc[A-Za-z]*\(|escapeHtml\(')

def parse_template(s, i):
    """s[i] is the opening backtick. Return (close_index, [(start, expr), ...])."""
    interps = []
    j, n = i + 1, len(s)
    while j < n:
        c = s[j]
        if c == '\\':
            j += 2; continue
        if c == BT:
            return j, interps
        if c == '$' and j + 1 < n and s[j+1] == '{':
            start = j + 2
            expr, j = parse_interp(s, start)
            interps.append((start, expr)); continue
        j += 1
    return n, interps

def parse_interp(s, i):
    """s[i] = first char after '${'. Return (expr_text, index_after_'}')."""
    depth, start, j, n = 1, i, i, len(s)
    while j < n:
        c = s[j]
        if c == '\\':
            j += 2; continue
        if c in ('"', "'"):
            q = c; j += 1
            while j < n:
                if s[j] == '\\': j += 2; continue
                if s[j] == q: j += 1; break
                j += 1
            continue
        if c == BT:
            end, _ = parse_template(s, j); j = end + 1; continue
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                return s[start:j], j + 1
        j += 1
    return s[start:j], j

def strip_literals(e):
    out = []; j, n = 0, len(e)
    while j < n:
        c = e[j]
        if c in ('"', "'", BT):
            q = c; j += 1
            while j < n:
                if e[j] == '\\': j += 2; continue
                if e[j] == q: j += 1; break
                j += 1
            out.append('""'); continue
        out.append(c); j += 1
    return ''.join(out)

def is_unsafe(expr):
    e = expr.strip()
    if ESC_RE.search(e):
        return False
    st = strip_literals(e)
    # 文字列リテラルを 変数/プロパティ/添字 に + 連結（未エスケープの HTML 組み立て）
    return bool(
        re.search(r'""\s*\+\s*[A-Za-z_$]', st)
        or re.search(r'[A-Za-z_$][\w$.]*(?:\[[^\]]*\])?\s*\+\s*""', st)
    )

for f in FILES:
    try:
        with open(f, encoding='utf-8') as fh:
            s = fh.read()
    except OSError:
        continue
    for m in INNER.finditer(s):
        bt = m.end() - 1
        end, interps = parse_template(s, bt)
        block = s[bt:end + 1]
        if '\n' not in block:
            continue  # 単一行テンプレートは (1) の行 grep が担当
        for pos, expr in interps:
            if is_unsafe(expr):
                ln = s.count('\n', 0, pos) + 1
                snippet = re.sub(r'\s+', ' ', expr.strip())[:100]
                print(f'{f}:{ln}\t${{{snippet}}}')
PYEOF
)

if [ -n "$SEC1_ML_OUT" ]; then
  while IFS=$'\t' read -r loc snippet; do
    [ -n "$loc" ] || continue
    echo -e "  ${RED}[ERROR]${NC} $loc"
    echo -e "         ${snippet}"
    ERRORS=$((ERRORS + 1))
  done <<< "$SEC1_ML_OUT"
fi

# (3) A-11: limited straight-line dataflow for bare references. Pre-existing
# unknown coverage is explicit INFO, not safe or a new warning-policy exception.
# Legacy (1)/(2) stay unchanged; raw evidence/scanner failure are ERROR.
SEC1_DF_STATUS=0
SEC1_DF_OUT=$(python3 scripts/sec1-dataflow.py "${XSS_FILES[@]}" 2>&1) || SEC1_DF_STATUS=$?
if [ "$SEC1_DF_STATUS" -gt 1 ]; then
  echo -e "  ${RED}[ERROR]${NC} A-11 scanner failed (exit $SEC1_DF_STATUS)"
  echo "$SEC1_DF_OUT"
  ERRORS=$((ERRORS + 1))
else
  SEC1_DF_ERRORS=0
  while IFS=$'\t' read -r level detail snippet; do
    case "$level" in
      ERROR)
        echo -e "  ${RED}[ERROR]${NC} $detail $snippet"
        ERRORS=$((ERRORS + 1))
        SEC1_DF_ERRORS=$((SEC1_DF_ERRORS + 1)) ;;
      WARN)
        echo -e "  ${YELLOW}[WARN]${NC} $detail"
        WARNINGS=$((WARNINGS + 1)) ;;
      INFO) echo "  $detail" ;;
    esac
  done <<< "$SEC1_DF_OUT"
  if [ "$SEC1_DF_STATUS" -eq 1 ] && [ "$SEC1_DF_ERRORS" -eq 0 ]; then
    echo -e "  ${RED}[ERROR]${NC} A-11 scanner returned failure without diagnostics"
    ERRORS=$((ERRORS + 1))
  fi
fi

[ $ERRORS -eq 0 ] && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [SEC-2] esc() シングルクォート未対応チェック
#   esc() / escapeHtml() が ' → &#39; をエスケープしているか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[SEC-2] esc() シングルクォートエスケープチェック${NC}"

SEC2_OK=true
for f in "${XSS_FILES[@]}"; do
  [ -f "$f" ] || continue

  # esc() チェック
  if grep -q "function esc(" "$f"; then
    if ! grep -A8 "function esc(" "$f" | grep -q "&#39;"; then
      line_num=$(grep -n "function esc(" "$f" | head -1 | cut -d: -f1)
      echo -e "  ${RED}[ERROR]${NC} $f:$line_num — esc() に .replace(/'/g,'&#39;') がありません"
      ERRORS=$((ERRORS + 1))
      SEC2_OK=false
    fi
  fi

  # escapeHtml() チェック
  if grep -q "function escapeHtml(" "$f"; then
    if ! grep -A8 "function escapeHtml(" "$f" | grep -q "&#39;"; then
      line_num=$(grep -n "function escapeHtml(" "$f" | head -1 | cut -d: -f1)
      echo -e "  ${RED}[ERROR]${NC} $f:$line_num — escapeHtml() に .replace(/'/g,'&#39;') がありません"
      ERRORS=$((ERRORS + 1))
      SEC2_OK=false
    fi
  fi
done
$SEC2_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [CSS-1] design-system.css リンクチェック
#   各アプリが design-system.css を読み込んでいるか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[CSS-1] design-system.css リンクチェック${NC}"

CSS1_OK=true
for f in "${CSS_FILES[@]}"; do
  [ -f "$f" ] || continue
  if ! grep -q "design-system.css" "$f"; then
    echo -e "  ${RED}[ERROR]${NC} $f — design-system.css がリンクされていません"
    ERRORS=$((ERRORS + 1))
    CSS1_OK=false
  fi
done
$CSS1_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [CSS-2] :root 重複定義チェック
#   design-system.css を読み込んでいるのに :root を再定義していないか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[CSS-2] :root 重複定義チェック${NC}"

CSS2_OK=true
for f in "${CSS_FILES[@]}"; do
  [ -f "$f" ] || continue
  if grep -q "design-system.css" "$f" && grep -qE "^\s*:root\s*\{" "$f"; then
    line_num=$(grep -nE "^\s*:root\s*\{" "$f" | head -1 | cut -d: -f1)
    echo -e "  ${RED}[ERROR]${NC} $f:$line_num — design-system.css 読み込み済みなのに :root を再定義しています"
    ERRORS=$((ERRORS + 1))
    CSS2_OK=false
  fi
done
$CSS2_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [VIEWPORT-1] Realtime Database アプリ viewport チェック
#   ゲーム中の誤ズーム防止のため maximum-scale=1 を指定しているか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[VIEWPORT-1] Realtime Database viewport チェック${NC}"

VIEWPORT1_OK=true
for f in "${RTDB_HTML_FILES[@]}"; do
  [ -f "$f" ] || continue
  if ! grep -qE '<meta[^>]+name=["'\'']viewport["'\''][^>]+maximum-scale=1' "$f"; then
    line_num=$(grep -nE '<meta[^>]+name=["'\'']viewport["'\'']' "$f" | head -1 | cut -d: -f1)
    [ -n "$line_num" ] || line_num=1
    echo -e "  ${RED}[ERROR]${NC} $f:$line_num — Realtime Database アプリは viewport に maximum-scale=1 を指定してください"
    ERRORS=$((ERRORS + 1))
    VIEWPORT1_OK=false
  fi
done
$VIEWPORT1_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [REF-1] .app-header 誤使用チェック (name-change)
#   .nc-header にリネーム済みのため app-header が残っていないか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[REF-1] .app-header 誤使用チェック (name-change)${NC}"

if grep -q 'class="app-header"' "apps/name-change/index.html" 2>/dev/null; then
  line_num=$(grep -n 'class="app-header"' "apps/name-change/index.html" | head -1 | cut -d: -f1)
  echo -e "  ${RED}[ERROR]${NC} apps/name-change/index.html:$line_num — class=\"app-header\" が残っています（.nc-header に変更）"
  ERRORS=$((ERRORS + 1))
else
  echo -e "  ${GREEN}OK${NC}"
fi

# ─────────────────────────────────────────────────────
# [REF-2] Firebase パス命名規則チェック
#   do-mannaka が rooms/ ではなく domannaka_rooms/ を使っているか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[REF-2] Firebase パス命名規則チェック${NC}"

REF2_OK=true
if grep -qE '"rooms/' "apps/do-mannaka/index.html" 2>/dev/null; then
  line_num=$(grep -nE '"rooms/' "apps/do-mannaka/index.html" | head -1 | cut -d: -f1)
  echo -e "  ${YELLOW}[WARN]${NC} apps/do-mannaka/index.html:$line_num — \"rooms/\" が使われています（domannaka_rooms/ を使用）"
  WARNINGS=$((WARNINGS + 1))
  REF2_OK=false
fi
$REF2_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [REF-3] 重複ユーティリティ関数チェック
#   utils.js にある関数がアプリ内で再定義されていないか
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[REF-3] 重複ユーティリティ関数チェック${NC}"

REF3_OK=true
UTILS_FUNCS=("function shuffle(" "function escapeHtml(")
for f in "${XSS_FILES[@]}"; do
  [ -f "$f" ] || continue
  for func in "${UTILS_FUNCS[@]}"; do
    if grep -q "$func" "$f"; then
      line_num=$(grep -n "$func" "$f" | head -1 | cut -d: -f1)
      func_name=$(echo "$func" | sed 's/function //' | sed 's/($//')
      echo -e "  ${YELLOW}[WARN]${NC} $f:$line_num — ${func_name}() は utils.js と重複しています（type=\"module\" 化で import 可能）"
      WARNINGS=$((WARNINGS + 1))
      REF3_OK=false
    fi
  done
done
$REF3_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [REF-4] ホスト切断 TTL チェック
#   RTDB アプリの ORPHAN_TTL(_MS) は AGENTS.md 推奨の 2分（2 * 60 * 1000）に揃える
#   ※ ゲーム中フェーズ用の延長 TTL（例: ORPHAN_TTL_INGAME_MS）は対象外
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[REF-4] ホスト切断 TTL チェック${NC}"

REF4_OK=true
for f in "${RTDB_LOGIC_FILES[@]}"; do
  [ -f "$f" ] || continue
  while IFS=: read -r line_num content; do
    # ORPHAN_TTL_INGAME_MS など派生定数は対象外
    echo "$content" | grep -qE 'ORPHAN_TTL(_MS)?\s*=' || continue
    if ! echo "$content" | grep -qE '=\s*2\s*\*\s*60\s*\*\s*1000'; then
      echo -e "  ${YELLOW}[WARN]${NC} $f:$line_num — ORPHAN_TTL は 2 * 60 * 1000（2分）推奨です"
      echo -e "         ${content}"
      WARNINGS=$((WARNINGS + 1))
      REF4_OK=false
    fi
  done < <(grep -nE 'ORPHAN_TTL(_MS)?\s*=' "$f")
done
$REF4_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [PORTAL-1] updates.json 整合チェック
#   JSON として妥当か・必須フィールド・date 形式・
#   type の値・app がポータル上の実在アプリかを検証
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[PORTAL-1] updates.json 整合チェック${NC}"

PORTAL1_OUT=$(python3 - <<'PYEOF'
import json, os, re

try:
    with open('apps/updates.json', encoding='utf-8') as f:
        entries = json.load(f)
except FileNotFoundError:
    print('apps/updates.json がありません')
    raise SystemExit
except Exception as e:
    print(f'apps/updates.json を JSON として読み込めません: {e}')
    raise SystemExit

if not isinstance(entries, list):
    print('apps/updates.json のトップレベルは配列にしてください')
    raise SystemExit

for i, e in enumerate(entries, 1):
    where = f'エントリ {i}'
    if not isinstance(e, dict):
        print(f'{where}: オブジェクトではありません')
        continue
    for key in ('date', 'app', 'type', 'text'):
        if key not in e:
            print(f'{where}: "{key}" がありません')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(e.get('date', ''))):
        print(f'{where}: date は YYYY-MM-DD 形式にしてください → {e.get("date")!r}')
    if e.get('type') not in ('new', 'update'):
        print(f'{where}: type は "new" か "update" にしてください → {e.get("type")!r}')
    if 'from' in e and e.get('from') != 'feedback':
        print(f'{where}: from は "feedback"（フィードバックボードの声から直したもの）だけにしてください → {e.get("from")!r}')
    app = e.get('app')
    if app is not None and not os.path.isdir(os.path.join('apps', str(app))):
        print(f'{where}: apps/{app}/ が存在しません')
PYEOF
)

if [ -n "$PORTAL1_OUT" ]; then
  while IFS= read -r line; do
    echo -e "  ${RED}[ERROR]${NC} $line"
    ERRORS=$((ERRORS + 1))
  done <<< "$PORTAL1_OUT"
else
  echo -e "  ${GREEN}OK${NC}"
fi

# ─────────────────────────────────────────────────────
# [PORTAL-2] data-scenes・data-added・data-genre チェック（作戦会議の札のカードは data-speech・data-self も）
#   ポータルの表示中カード全てに data-scenes があり、
#   シーンキーが有効値のみかを検証（AGENTS.md「利用シーンタグ」）。
#   並び順に使う data-added（公開日 YYYY-MM-DD）と data-genre（種類）も必須
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[PORTAL-2] ポータルカード data-scenes・data-added・data-genre チェック${NC}"

PORTAL2_OUT=$(python3 - <<'PYEOF'
import re

with open('apps/index.html', encoding='utf-8') as f:
    html = f.read()

# コメントアウトされた非表示カードは対象外
html = re.sub(r'<!--.*?-->', '', html, flags=re.S)

VALID = {'kotoba', 'bodoge', 'hiroba', 'circle', 'sakusen'}
GENRES = {'kotoba', 'puzzle', 'suiri', 'atekko', 'board', 'talk'}

for m in re.finditer(r'<a class="app-card"([^>]*)>', html):
    attrs = m.group(1)
    href = re.search(r'href="([^"]+)"', attrs)
    name = href.group(1) if href else '(href 不明)'
    if not re.search(r'data-added="\d{4}-\d{2}-\d{2}"', attrs):
        print(f'{name}: data-added（公開日 YYYY-MM-DD）がありません')
    dg = re.search(r'data-genre="([^"]*)"', attrs)
    if not dg or dg.group(1) not in GENRES:
        print(f'{name}: data-genre がないか不明です（有効: {"/".join(sorted(GENRES))}）')
    ds = re.search(r'data-scenes="([^"]*)"', attrs)
    if not ds:
        print(f'{name}: data-scenes がありません（キー: kotoba/bodoge/hiroba/circle/sakusen）')
        continue
    scenes = ds.group(1).split()
    if not scenes:
        print(f'{name}: data-scenes が空です')
        continue
    bad = [s for s in scenes if s not in VALID]
    if bad:
        print(f'{name}: 不明なシーンキー {", ".join(bad)}（有効: kotoba/bodoge/hiroba/circle/sakusen）')
    # 作戦会議の札のカードは「話す量」「自分の話」を持つ（2026-11-08 P-33・P-34。値は docs/reports/sakusen-conditions-draft-2026-11-08.md）
    SPEECH = {'pick', 'short', 'talk', 'silent'}
    SELF = {'outside', 'little', 'center'}
    for attr, valid, label in (('data-speech', SPEECH, '話す量'), ('data-self', SELF, '自分の話')):
        m = re.search(attr + r'="([^"]*)"', attrs)
        if 'sakusen' in scenes and not m:
            print(f'{name}: 作戦会議の札があるのに {attr}（{label}）がありません（有効: {"/".join(sorted(valid))}）')
        elif m and (not m.group(1).split() or set(m.group(1).split()) - valid):
            print(f'{name}: {attr} の値が空か不明です（有効: {"/".join(sorted(valid))}）')
PYEOF
)

if [ -n "$PORTAL2_OUT" ]; then
  while IFS= read -r line; do
    echo -e "  ${RED}[ERROR]${NC} $line"
    ERRORS=$((ERRORS + 1))
  done <<< "$PORTAL2_OUT"
else
  echo -e "  ${GREEN}OK${NC}"
fi

# ─────────────────────────────────────────────────────
# [CONTENT-1] 絵文字チェック
#   絵文字は使わず Material Symbols を使う（AGENTS.md）。
#   ピクトグラム絵文字はエラー、⭕❌等の記号絵文字は警告
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[CONTENT-1] 絵文字チェック${NC} — 絵文字ではなく Material Symbols を使う"

CONTENT1_OUT=$(python3 - <<'PYEOF'
import glob, html, re

ERROR_PAT = re.compile('[\U0001F000-\U0001FAFF️]')
WARN_PAT = re.compile('[✅❌❤⭐⭕]')

files = sorted(
    glob.glob('apps/**/*.html', recursive=True)
    + glob.glob('apps/**/*.js', recursive=True)
    + glob.glob('apps/**/*.json', recursive=True)
)
for f in files:
    with open(f, encoding='utf-8') as fh:
        for i, line in enumerate(fh, 1):
            decoded = html.unescape(line)
            if ERROR_PAT.search(decoded):
                print(f'ERROR\t{f}:{i}\t絵文字が含まれています')
            elif WARN_PAT.search(decoded):
                print(f'WARN\t{f}:{i}\t記号絵文字（⭕❌など）は Material Symbols への置換を推奨')
PYEOF
)

CONTENT1_OK=true
if [ -n "$CONTENT1_OUT" ]; then
  while IFS=$'\t' read -r level loc msg; do
    [ -n "$level" ] || continue
    if [ "$level" = "ERROR" ]; then
      echo -e "  ${RED}[ERROR]${NC} $loc — $msg"
      ERRORS=$((ERRORS + 1))
    else
      echo -e "  ${YELLOW}[WARN]${NC} $loc — $msg"
      WARNINGS=$((WARNINGS + 1))
    fi
    CONTENT1_OK=false
  done <<< "$CONTENT1_OUT"
fi
$CONTENT1_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [CONTENT-2] ふりがな記法チェック
#   {漢字|かな} は第1期 kotoba-asobo（2026-08-07 公開終了）の表示側だけが
#   <ruby> に変換していた記法。現行アプリは変換しないため、括弧と縦棒が
#   そのまま画面に出る（2026-09-25 quiz sk07・sk09 で発覚）。表記方針は
#   「ふりがなは付けない」（AGENTS.md 表記トーン）なので apps/ 配下では常にエラー。
#   読みがかなだけの {…|かな} に限って拾い、JSDoc の型（{string | null}・
#   {'a'|'b'}）やコードの ||・join('|')・${a}|${b} は拾わない。
#   コメントも対象。記法を例に書くときは {|} と書く（kotoba-theme/waza.js と同じ）
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[CONTENT-2] ふりがな記法チェック${NC} — {漢字|かな} を残さない（ふりがなは付けない）"

CONTENT2_OUT=$(python3 - <<'PYEOF'
import glob, html, re, unicodedata

KANA = 'ぁ-ゖゝゞァ-ヺーヽヾ'  # ひらがな・カタカナ・長音符・踊り字
RUBY_PAT = re.compile(r'\{[^{}|\n]+\|\s*[' + KANA + r']+\s*\}')

files = sorted(
    glob.glob('apps/**/*.html', recursive=True)
    + glob.glob('apps/**/*.js', recursive=True)
    + glob.glob('apps/**/*.json', recursive=True)
)
for f in files:
    with open(f, encoding='utf-8') as fh:
        for i, line in enumerate(fh, 1):
            # 実体参照と全角の ｛｜｝ もそろえてから照合する
            decoded = unicodedata.normalize('NFKC', html.unescape(line))
            found = [re.sub(r'\s+', ' ', m.group(0)) for m in RUBY_PAT.finditer(decoded)]
            if found:
                print(f'{f}:{i}\t{" ".join(found)}')
PYEOF
)

CONTENT2_OK=true
if [ -n "$CONTENT2_OUT" ]; then
  while IFS=$'\t' read -r loc found; do
    [ -n "$loc" ] || continue
    echo -e "  ${RED}[ERROR]${NC} $loc — ふりがな記法 ${found} が残っています（読みがなを外して通常表記にする）"
    ERRORS=$((ERRORS + 1))
    CONTENT2_OK=false
  done <<< "$CONTENT2_OUT"
fi
$CONTENT2_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [HOWTO-1] あそびかたモーダル (howto.js) チェック
#   全アプリ必須（AGENTS.md）。リダイレクト・案内ページ等は下記で除外
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[HOWTO-1] あそびかたモーダル (howto.js) チェック${NC}"

HOWTO1_OK=true
# apps/ito, apps/iisen-show, apps/hint-de-pinto, apps/codenames, apps/sukina-map,
# apps/kotoba-waza, apps/kimochi-map は
# 旧URLからの自動移動スタブ（location.replace のみ・howto.js 不要）。
# apps/guide/index.html はスタッフ向け説明ページ自体のため howto.js 対象外。
# apps/third-party-notices.html は第三者ライセンスの表示ページのため howto.js 対象外。
# apps/stats-view/index.html は開発者専用の利用状況ダッシュボード
# （ポータル未登録・URL 直打ち前提）のため howto.js 対象外。
HOWTO_EXEMPT=" apps/ito/index.html apps/iisen-show/index.html apps/hint-de-pinto/index.html apps/codenames/index.html apps/sukina-map/index.html apps/kotoba-waza/index.html apps/kimochi-map/index.html apps/guide/index.html apps/stats-view/index.html apps/third-party-notices.html "
for f in "${ALL_HTML_FILES[@]}"; do
  [ -f "$f" ] || continue
  case "$HOWTO_EXEMPT" in *" $f "*) continue ;; esac
  if ! grep -q "howto.js" "$f"; then
    echo -e "  ${YELLOW}[WARN]${NC} $f — howto.js（あそびかたモーダル）が組み込まれていません"
    WARNINGS=$((WARNINGS + 1))
    HOWTO1_OK=false
  fi
done
$HOWTO1_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [HOWTO-2] 説明スライドの入口チェック
#   slides.html があるアプリは、ポータルのカードに data-slides、
#   index.html の RoomkHowto.init に slides: 'slides.html' を付ける
#   （ツール一覧のバッジと「？」の中のボタンの両方から開けるようにする）。
#   旧URLからの自動移動スタブ（refresh / location.replace）は対象外
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[HOWTO-2] 説明スライドの入口チェック${NC}"

HOWTO2_OUT=$(python3 - <<'PYEOF'
import glob, os, re

portal = open('apps/index.html', encoding='utf-8').read()
for sl in sorted(glob.glob('apps/*/slides.html')):
    t = open(sl, encoding='utf-8').read()
    if 'http-equiv="refresh"' in t or 'location.replace' in t:
        continue
    app = os.path.basename(os.path.dirname(sl))
    card = re.search(r'<a class="app-card" href="' + re.escape(app) + r'/"[^>]*>', portal)
    if card and 'data-slides' not in card.group(0):
        print(f'apps/index.html — {app} のカードに data-slides がありません（ツール一覧にスライドのバッジが出ない）')
    idx = f'apps/{app}/index.html'
    if os.path.isfile(idx) and not re.search(r"RoomkHowto\.init\(\{[\s\S]*?\bslides:\s*'slides\.html'", open(idx, encoding='utf-8').read()):
        print(f"{idx} — RoomkHowto.init に slides: 'slides.html' がありません（「？」からスライドを開けない）")
PYEOF
)
if [ -n "$HOWTO2_OUT" ]; then
  while IFS= read -r line; do
    echo -e "  ${YELLOW}[WARN]${NC} $line"
    WARNINGS=$((WARNINGS + 1))
  done <<< "$HOWTO2_OUT"
else
  echo -e "  ${GREEN}OK${NC}"
fi

echo ""
echo -e "${BOLD}[HOWTO-3] 発表者ノートの固定ID・保存先・同期先チェック${NC}"
if python3 scripts/check-slide-notes.py; then
  echo -e "  ${GREEN}OK${NC}"
else
  ERRORS=$((ERRORS + 1))
fi

# ─────────────────────────────────────────────────────
# [DEP-1] CDN バージョン固定チェック
#   @latest は上流改竄がそのまま利用者に届くため禁止。
#   バージョンを固定し、可能なら integrity (SRI) も付ける
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[DEP-1] CDN バージョン固定チェック${NC} — @latest 禁止"

DEP1_OK=true
for f in apps/*/*.html; do
  [ -f "$f" ] || continue
  while IFS=: read -r line_num content; do
    echo -e "  ${RED}[ERROR]${NC} $f:$line_num — CDN はバージョンを固定してください（@latest 禁止）"
    ERRORS=$((ERRORS + 1))
    DEP1_OK=false
  done < <(grep -n '@latest' "$f")
done
$DEP1_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [VIEWPORT-2] 非 RTDB アプリの maximum-scale チェック
#   ズーム抑止は誤ズーム防止が必要な RTDB アプリのみ。
#   それ以外への付与はピンチズームを封じるだけで a11y 上不利
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[VIEWPORT-2] 非 RTDB アプリの maximum-scale チェック${NC}"

VIEWPORT2_OK=true
RTDB_LIST=" ${RTDB_HTML_FILES[*]} "
for f in "${ALL_HTML_FILES[@]}"; do
  [ -f "$f" ] || continue
  case "$RTDB_LIST" in *" $f "*) continue ;; esac
  if grep -qE '<meta[^>]+name=["'\'']viewport["'\''][^>]+maximum-scale=1' "$f"; then
    line_num=$(grep -nE '<meta[^>]+name=["'\'']viewport["'\'']' "$f" | head -1 | cut -d: -f1)
    echo -e "  ${YELLOW}[WARN]${NC} $f:$line_num — 非 RTDB アプリに maximum-scale=1 は不要です（ズーム抑止は RTDB アプリのみ）"
    WARNINGS=$((WARNINGS + 1))
    VIEWPORT2_OK=false
  fi
done
$VIEWPORT2_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [REF-5] タイマー解放バランスチェック
#   RTDB アプリで setInterval の数が clearInterval より多い場合、
#   leaveGame()/goToTop() での解放漏れの可能性（AGENTS.md）
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[REF-5] タイマー解放バランスチェック${NC}"

REF5_OK=true
for f in "${RTDB_LOGIC_FILES[@]}"; do
  [ -f "$f" ] || continue
  si=$(grep -c 'setInterval(' "$f")
  ci=$(grep -c 'clearInterval(' "$f")
  if [ "$si" -gt "$ci" ]; then
    echo -e "  ${YELLOW}[WARN]${NC} $f — setInterval ${si} 件に対し clearInterval ${ci} 件（解放漏れの可能性）"
    WARNINGS=$((WARNINGS + 1))
    REF5_OK=false
  fi
done
$REF5_OK && echo -e "  ${GREEN}OK${NC}"

# ─────────────────────────────────────────────────────
# [RULES-1] RTDB ルールの名前空間チェック
#   database.rules.json が最上位の名前空間を列挙しているとき、コードが ref() に渡す
#   最上位の名前（〜_rooms）と stats がルールにあるかを確かめる。
#   足りないまま公開すると、そのアプリだけルームを作れない（ルールの編集はオーナー作業）。
#   最上位がワイルドカード（$〜）の間は、どの名前でも通るので検査しない。
# ─────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}[RULES-1] RTDB ルールの名前空間チェック${NC}"

RULES1_OUT=$(python3 - <<'PYEOF'
import glob, json, os, re, sys

try:
    rules = json.load(open('database.rules.json', encoding='utf-8'))['rules']
except Exception as e:
    print(f'database.rules.json を読み込めません: {e}')
    sys.exit(0)
if any(k.startswith('$') for k in rules):
    sys.exit(0)

used = {'stats': ['apps/shared/js/stats.js']}
# 2段より深いページ（apps/guide/feedback/ など）も見る。共通モジュールと vendor は除く。
# 自前の firebase-config.js を持つアプリ（nemurase-kichi は別の Firebase プロジェクト）は、このルールの対象外
own_project = {os.path.dirname(c) for c in glob.glob('apps/*/firebase-config.js')}
files = glob.glob('apps/**/index.html', recursive=True) + glob.glob('apps/**/*.js', recursive=True)
for f in sorted(set(files)):
    if f.startswith('apps/shared/') or '/vendor/' in f or any(f.startswith(d + '/') for d in own_project):
        continue
    t = open(f, encoding='utf-8').read()
    if 'firebase-firestore' in t:
        continue  # Firestore のコレクション名は RTDB のルールの対象外
    consts = dict(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*['\"`]([A-Za-z0-9_-]+)['\"`]\s*;", t))
    for m in re.finditer(r"\bref\(\s*(?:db\s*,\s*)?(.{0,60})", t):
        arg = m.group(1)
        lit = re.match(r"['\"`]([A-Za-z0-9_.-]+)", arg)
        var = re.match(r"`\$\{([A-Za-z_$][\w$]*)\}|([A-Za-z_$][\w$]*)\s*(?:\+|,|\))", arg)
        name = lit.group(1) if lit else consts.get(var.group(1) or var.group(2)) if var else None
        if name and not name.startswith('.info'):
            used.setdefault(name, []).append(f)

for name in sorted(used):
    if name not in rules:
        print(f'{used[name][0]} — 名前空間 "{name}" が database.rules.json にありません（公開前にルールへ足す。オーナー作業）')
PYEOF
)
if [ -n "$RULES1_OUT" ]; then
  while IFS= read -r line; do
    echo -e "  ${RED}[ERROR]${NC} $line"
    ERRORS=$((ERRORS + 1))
  done <<< "$RULES1_OUT"
else
  echo -e "  ${GREEN}OK${NC}"
fi

# ─────────────────────────────────────────────────────
# 結果サマリ
# ─────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  echo -e "${GREEN}${BOLD}✅ 問題なし — すべてのチェックをパスしました${NC}"
elif [ $ERRORS -eq 0 ]; then
  echo -e "${YELLOW}${BOLD}⚠️  警告 ${WARNINGS} 件 （エラーなし）${NC}"
  echo -e "   警告は推奨事項です。コミットは可能です。"
else
  echo -e "${RED}${BOLD}❌ エラー ${ERRORS} 件、警告 ${WARNINGS} 件${NC}"
  echo -e "   エラーを修正してからコミットしてください。"
fi
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

exit $ERRORS
