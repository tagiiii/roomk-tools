#!/usr/bin/env python3
"""てんてこてわけの札の絵（品51・題材4）を fal（Recraft V3・手描き風）で作る。

使い方（リポジトリのルートで）:
    with-fal python3 scripts/tenteko-tewake/art.py {名前} [{名前} ...]   … 指定した絵を作る（上書き）
    with-fal python3 scripts/tenteko-tewake/art.py --missing            … まだ無い絵だけ作る

- 名前は art-prompts.json のキー（品は data.js の dish の id、題材は theme-{題材の id}）。
- 絵柄と決まり（人・顔・手・文字・数字を描かない）は、ツール一覧のカードの絵と同じ
  （scripts/illustrations/generate.py の STYLE_SUFFIX。docs/development/illustrations.md）。
  食べものや服の色が変わらないよう、種類の色は渡さない。
- できた絵は 240px の webp にして apps/tenteko-tewake/art/{名前}.webp に書く。
- 1枚ごとに fal の料金がかかる（約 0.04 ドル）。できた絵は必ず目で確かめる。
"""
import io
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'illustrations'))
from generate import ENDPOINT, STYLE_SUFFIX, rgb  # noqa: E402

OUT_DIR = os.path.join(ROOT, 'apps', 'tenteko-tewake', 'art')
SIZE = 240

# 色を渡さないと、緑の野菜が茶色やオレンジになった（2026-12-16）。その絵だけ色を渡す
COLORS = {
    'broccoli': ('#3E9B4F', '#9CCC65'),
    'ohitashi': ('#2E7D32', '#8BC34A'),
    'item-bento-shikiri': ('#2E7D32', '#8BC34A'),
}


def generate(name, prompt, key):
    body = {
        'prompt': prompt + '. ' + STYLE_SUFFIX,
        'image_size': 'square_hd',
        'style': 'digital_illustration/hand_drawn',
    }
    if name in COLORS:
        body['colors'] = [rgb(c) for c in COLORS[name]]
    req = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(body).encode(),
        headers={'Authorization': 'Key ' + key, 'Content-Type': 'application/json'},
    )
    result = json.load(urllib.request.urlopen(req, timeout=240))
    data = urllib.request.urlopen(result['images'][0]['url'], timeout=120).read()
    image = Image.open(io.BytesIO(data)).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    path = os.path.join(OUT_DIR, name + '.webp')
    tmp = path + '.tmp'
    image.save(tmp, 'WEBP', quality=80, method=6)
    Image.open(tmp).verify()
    os.replace(tmp, path)
    return '%s (%dKB)' % (name, os.path.getsize(path) // 1024)


def main():
    prompts = json.load(open(os.path.join(HERE, 'art-prompts.json'), encoding='utf-8'))
    names = list(dict.fromkeys(sys.argv[1:]))
    if names == ['--missing']:
        names = [n for n in prompts if not os.path.exists(os.path.join(OUT_DIR, n + '.webp'))]
    if not names:
        sys.exit(__doc__)
    key = os.environ.get('FAL_KEY')
    if not key:
        sys.exit('FAL_KEY が設定されていません。コマンドの前に with-fal を付けてください（キーは 1Password から読み込む）')
    for n in names:
        if n not in prompts:
            sys.exit('%s の文が art-prompts.json にありません' % n)
    os.makedirs(OUT_DIR, exist_ok=True)

    def run(name):
        try:
            return True, generate(name, prompts[name], key)
        except Exception as error:  # 1枚の失敗でほかを止めない
            return False, '%s: 失敗 %s' % (name, error)

    failed = 0
    with ThreadPoolExecutor(6) as pool:
        for ok, line in pool.map(run, names):
            print(line, flush=True)
            failed += 0 if ok else 1
    if failed:
        sys.exit('%d 枚が失敗しました' % failed)


if __name__ == '__main__':
    main()
