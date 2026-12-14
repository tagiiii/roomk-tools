"""説明スライドの固定IDと、同じオリジンで共有される名前を検査する。"""
from collections import Counter
from pathlib import Path
import re
import sys


def check(paths):
    owners = {}
    saved_keys = {}
    total = decks = 0
    errors = []

    for path in paths:
        html = path.read_text(encoding="utf-8")
        if 'http-equiv="refresh"' in html and "const SLIDES" not in html:
            continue
        decks += 1
        block = re.search(r"const SLIDES\s*=\s*\[(.*?)^\];", html, re.S | re.M)
        if not block:
            errors.append(f"{path}: SLIDES を検査できません")
            continue
        slides = block[1]
        # テンプレートでは各スライドの先頭に noteId を置く。数値と同じ文字列も衝突する。
        ids = [a or b for a, b in re.findall(
            r"""\{\s*noteId:\s*(?:(\d+)|['"]([\w-]+)['"])\s*,""", slides)]
        total += len(ids)
        if not ids or len(ids) != len(re.findall(r"\bnote\s*:", slides)):
            errors.append(f"{path}: 各スライドの先頭に固定の noteId が必要です")
        for key, count in Counter(ids).items():
            if count > 1:
                errors.append(f"{path}: noteId {key} が重複しています")

        # 旧メモを候補として読む処理は除外し、実際に保存するキーを検査する。
        key = re.search(r"""const (?:NOTE_)?KEY\s*=\s*\(i\)\s*=>\s*'([^']+)'\s*\+\s*SLIDES\[i\]\.noteId\s*;""", html)
        if path.parent.name == "suton-block" and "const id=SLIDES[i].noteId;" in html:
            key = re.search(r"const key='([^']+)'\+id;", html)
            if "16" in ids:
                errors.append(f"{path}: 16 は旧版のけっか用に予約されています")
        if key:
            # 違う接頭辞でも連結後に同じ保存先になる場合や、旧メモを上書きする場合を防ぐ。
            prefix = key[1]
            for note_id in ids:
                storage_key = prefix + note_id
                owner = saved_keys.setdefault(storage_key, path)
                if owner != path:
                    errors.append(f"{path}: {storage_key} が {owner} と重複しています")
            legacy = re.findall(r"legacyNotes:\s*\[([0-9, ]+)\]", slides)
            if legacy and f"localStorage.getItem('{prefix}'+index)" in html:
                reserved = {i.strip() for group in legacy for i in group.split(",")}
                for reused in sorted(reserved.intersection(ids)):
                    errors.append(f"{path}: noteId {reused} は旧ノートの候補に使われています")
        names = {
            "ノート保存先": key,
            "同期キー": re.search(r"localStorage\.setItem\(\s*'([^']+_msg)'", html),
            "チャンネル": re.search(r"new BroadcastChannel\(\s*'([^']+)'", html),
            "発表者ウィンドウ": re.search(r"window\.open\(url\.toString\(\),\s*'([^']+)'", html),
        }
        for kind, match in names.items():
            if not match:
                errors.append(f"{path}: {kind} を検査できません。正本テンプレートを確認してください")
                continue
            name = match[1]
            owner = owners.setdefault((kind, name), path)
            if owner != path:
                errors.append(f"{path}: {kind} {name} が {owner} と重複しています")
            if kind == "同期キー" and not re.search(r"e\.key\s*===\s*'" + re.escape(name) + "'", html):
                errors.append(f"{path}: 同期キーの送受信が一致しません")
            if kind == "ノート保存先" and name == "khs_note_":
                errors.append(f"{path}: khs_note_ は旧版の読み取り専用です")

    if not decks:
        errors.append("説明スライドが見つかりません")
    print(f"  {decks} ツール・{total} 枚")
    for error in errors:
        print("  " + error, file=sys.stderr)
    return bool(errors)


if __name__ == "__main__":
    sys.exit(check(sorted(Path("apps").glob("*/slides.html"))))
