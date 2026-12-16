/* てんてこてわけ 題材のデータ
   themes[]: { id, name, icon, lead, order（注文の呼び名）, unit（できあがりの数え方）, perfect（まちがいのないときの名前）,
               tail（まちがいがあるときの名前のおわり）, good[]・odd[]（受けとった人のひとこと）,
               items[]: { k, n, i }（人から借りる道具・材料。i は Material Symbols Rounded）,
               cats[]: { name, dishes[]: { id, n, i, tip, steps[] } } }
   steps[] の形:
     { k: 'tap',  l, n?, hold? }                   … 押すだけ。n があれば n 回押す（とぐ・まぜる など）。hold があれば押しつづける（水を入れる・しぼる など。短く何回か押しても進む）
     { k: 'use',  l, item, miss }                  … item を使う。持っていなければ人にたのむ。なしで進むと miss の名前になる
     { k: 'time', l, stop, early, late }           … ゲージが進む。ちょうどいい所で stop を押す。早いと early、おそいと late
     { k: 'pick', l, opts: [正しいほう, ちがうほう], bad } … 2つから選ぶ（画面ではならびをまぜる）。ちがうほうは bad
   tip は、ほんとうの家事で役に立つコツ（1つ作るたびに札に出る）。家庭で流儀がちがう所は pick にしない。
   学校・勉強を思わせる言葉（当番・給食・上ばき など）は入れない。 */
(function () {
  const THEMES = [
    {
      id: 'gohan', name: 'ごはん', icon: 'restaurant',
      lead: '1食ぶんの献立を、手分けして作る',
      order: '献立', unit: '食', perfect: 'ばっちりの献立', tail: 'の献立',
      good: ['おいしい！おかわり！', 'ぜんぶきれいに食べたよ', 'いいにおい。いただきます'],
      odd: ['…これはこれで、あり', 'ふしぎな味がする', 'はじめて食べる味だ'],
      items: [
        { k: 'houchou', n: '包丁', i: 'restaurant' },
        { k: 'tamago', n: '卵', i: 'egg' },
        { k: 'miso', n: 'みそ', i: 'soup_kitchen' },
        { k: 'shoyu', n: 'しょうゆ', i: 'water_drop' },
        { k: 'abura', n: '油', i: 'opacity' },
        { k: 'nori', n: 'のり', i: 'crop_square' },
        { k: 'butter', n: 'バター', i: 'bakery_dining' },
        { k: 'dressing', n: 'ドレッシング', i: 'local_drink' },
      ],
      cats: [
        { name: '主食', dishes: [
          { id: 'gohan', n: 'ごはん', i: 'rice_bowl', tip: '炊けたら、しゃもじで底からまぜるとふっくらする', steps: [
            { k: 'tap', l: '米をとぐ', n: 3 },
            { k: 'tap', l: '水を目もりまで入れる', hold: true },
            { k: 'time', l: '炊く', stop: 'ふたをあける', early: 'しんの残ったごはん', late: 'おこげだらけのごはん' },
            { k: 'tap', l: 'しゃもじでまぜる', n: 3 },
          ] },
          { id: 'onigiri', n: 'おにぎり', i: 'rice_bowl', tip: '手をぬらして塩をつけると、ごはんがくっつきにくい', steps: [
            { k: 'tap', l: '手を水でぬらす' },
            { k: 'pick', l: '手につけるのは？', opts: ['塩', 'さとう'], bad: 'あまいおにぎり' },
            { k: 'tap', l: 'ごはんをにぎる', n: 3 },
            { k: 'use', l: 'のりをまく', item: 'nori', miss: 'のりなしおにぎり' },
          ] },
          { id: 'toast', n: 'トースト', i: 'breakfast_dining', tip: '焼きたてにぬると、バターがよくとける', steps: [
            { k: 'tap', l: 'パンをトースターに入れる' },
            { k: 'time', l: '焼く', stop: 'とり出す', early: '白いままのパン', late: 'まっくろトースト' },
            { k: 'use', l: 'バターをぬる', item: 'butter', miss: 'なにもぬらないトースト' },
          ] },
        ] },
        { name: '汁もの', dishes: [
          { id: 'misoshiru', n: 'みそ汁', i: 'soup_kitchen', tip: 'みそは火を止めてから入れると、かおりがとばない', steps: [
            { k: 'use', l: '具を切る', item: 'houchou', miss: '具がまるごとのみそ汁' },
            { k: 'time', l: '具を煮る', stop: '火を止める', early: '具がかたいみそ汁', late: 'につまったみそ汁' },
            { k: 'use', l: 'みそをとく', item: 'miso', miss: '具入りのお湯' },
          ] },
          { id: 'tamagosoup', n: 'たまごスープ', i: 'ramen_dining', tip: '卵は細く回し入れると、ふわっと広がる', steps: [
            { k: 'time', l: 'お湯をわかす', stop: '火を弱める', early: 'ぬるいスープ', late: 'ふきこぼれたスープ' },
            { k: 'use', l: 'とき卵を回し入れる', item: 'tamago', miss: '卵なしのスープ' },
            { k: 'use', l: 'しょうゆで味をつける', item: 'shoyu', miss: '味のないスープ' },
          ] },
          { id: 'yasaisoup', n: '野菜スープ', i: 'ramen_dining', tip: '塩は少しずつ入れて、味を見ながら足す', steps: [
            { k: 'use', l: '野菜を切る', item: 'houchou', miss: '野菜まるごとスープ' },
            { k: 'time', l: 'やわらかくなるまで煮る', stop: '火を止める', early: '野菜がかたいスープ', late: 'どろどろのスープ' },
            { k: 'pick', l: '塩はどれくらい？', opts: ['ひとつまみ', 'ひとふくろ'], bad: 'しょっぱすぎるスープ' },
          ] },
        ] },
        { name: 'おかず', dishes: [
          { id: 'tamagoyaki', n: '卵焼き', i: 'egg_alt', tip: '油をひいてから焼くと、フライパンにくっつかない', steps: [
            { k: 'use', l: '卵を割る', item: 'tamago', miss: '卵のない卵焼き' },
            { k: 'tap', l: 'よくまぜる', n: 3 },
            { k: 'use', l: 'フライパンに油をひく', item: 'abura', miss: 'こびりついた卵焼き' },
            { k: 'time', l: '焼いてまく', stop: '火を止める', early: 'とろとろ卵焼き', late: 'まっくろ卵焼き' },
          ] },
          { id: 'medamayaki', n: '目玉焼き', i: 'egg_alt', tip: '弱めの火でゆっくり焼くと、こげにくい', steps: [
            { k: 'use', l: '油をひく', item: 'abura', miss: 'はりついた目玉焼き' },
            { k: 'use', l: '卵を割り入れる', item: 'tamago', miss: '油だけ焼き' },
            { k: 'time', l: '焼く', stop: '火を止める', early: 'なまなま目玉焼き', late: 'カチカチ目玉焼き' },
          ] },
          { id: 'yakizake', n: '焼きざけ', i: 'set_meal', tip: '焼いているあいだは、火のそばをはなれない', steps: [
            { k: 'tap', l: 'グリルにならべる' },
            { k: 'time', l: '焼く', stop: 'とり出す', early: '半なまのさけ', late: 'まっくろのさけ' },
            { k: 'tap', l: '皿にもる' },
          ] },
          { id: 'wiener', n: 'ウインナー', i: 'kebab_dining', tip: '切りこみを入れると、焼いても皮がはじけない', steps: [
            { k: 'use', l: '切りこみを入れる', item: 'houchou', miss: 'はじけたウインナー' },
            { k: 'time', l: 'ころがしながら焼く', stop: '火を止める', early: 'つめたいウインナー', late: 'こげこげウインナー' },
          ] },
        ] },
        { name: '副菜', dishes: [
          { id: 'salad', n: 'サラダ', i: 'nutrition', tip: '洗ったあと水気を切ると、味がうすまらない', steps: [
            { k: 'tap', l: '野菜を洗う', n: 3 },
            { k: 'tap', l: '水気を切る', hold: true },
            { k: 'use', l: 'トマトを切る', item: 'houchou', miss: 'トマトまるごとサラダ' },
            { k: 'use', l: 'ドレッシングをかける', item: 'dressing', miss: 'そのままの野菜' },
          ] },
          { id: 'ohitashi', n: 'おひたし', i: 'grass', tip: 'ゆでたらすぐ水にとると、色がきれいにのこる', steps: [
            { k: 'time', l: 'ほうれん草をゆでる', stop: '水にとる', early: 'かたいほうれん草', late: 'くたくたほうれん草' },
            { k: 'tap', l: '水気をしぼる', hold: true },
            { k: 'use', l: '食べやすく切る', item: 'houchou', miss: '長いままのおひたし' },
            { k: 'use', l: 'しょうゆをかける', item: 'shoyu', miss: '味なしおひたし' },
          ] },
          { id: 'hiyayakko', n: '冷ややっこ', i: 'square', tip: 'とうふは水を切ってからもると、味がぼやけない', steps: [
            { k: 'tap', l: 'とうふの水を切る', hold: true },
            { k: 'use', l: 'ねぎを切ってのせる', item: 'houchou', miss: 'ねぎなしやっこ' },
            { k: 'use', l: 'しょうゆをかける', item: 'shoyu', miss: 'まっ白やっこ' },
          ] },
        ] },
      ],
    },
    {
      id: 'sentaku', name: 'せんたく', icon: 'local_laundry_service',
      lead: '洗濯かご1つぶんを、手分けして洗って干す',
      order: '洗濯かご', unit: 'かご', perfect: 'ばっちりの洗濯もの', tail: 'のかご',
      good: ['いいにおい！', 'ふかふかだ', 'きょうも気持ちよく着られる'],
      odd: ['…まあ、着られるかな', 'なんだか前とちがう', 'これ、だれの服だっけ'],
      items: [
        { k: 'senzai', n: '洗剤', i: 'soap' },
        { k: 'oshare', n: 'おしゃれ着用の洗剤', i: 'sanitizer' },
        { k: 'net', n: '洗濯ネット', i: 'grid_on' },
        { k: 'hanger', n: 'ハンガー', i: 'checkroom' },
        { k: 'pinch', n: '洗濯ばさみ', i: 'attach_file' },
        { k: 'shimi', n: 'しみぬき', i: 'colorize' },
        { k: 'brush', n: 'ブラシ', i: 'brush' },
      ],
      cats: [
        { name: 'シャツ', dishes: [
          { id: 'shiroshatsu', n: '白いシャツ', i: 'apparel', tip: '色のこい服と分けて洗うと、色がうつらない', steps: [
            { k: 'pick', l: 'いっしょに洗うのは？', opts: ['白っぽい服', '色のこい服'], bad: 'ピンクになったシャツ' },
            { k: 'use', l: '洗剤を入れる', item: 'senzai', miss: '水洗いだけのシャツ' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのシャツ', late: 'しわしわのシャツ' },
            { k: 'use', l: 'ハンガーにかけて干す', item: 'hanger', miss: 'だんごのまま乾いたシャツ' },
          ] },
          { id: 'tshirt', n: 'Tシャツ', i: 'apparel', tip: '裏返して洗うと、プリントや色が長もちする', steps: [
            { k: 'tap', l: '裏返す' },
            { k: 'use', l: '洗剤を入れる', item: 'senzai', miss: '水洗いだけのTシャツ' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのTシャツ', late: 'しわしわのTシャツ' },
            { k: 'use', l: 'ハンガーにかけて干す', item: 'hanger', miss: 'くしゃくしゃTシャツ' },
          ] },
          { id: 'shimishatsu', n: 'しみつきシャツ', i: 'apparel', tip: 'しみは、ついたらなるべく早く手当てする', steps: [
            { k: 'use', l: 'しみに、しみぬきをつける', item: 'shimi', miss: 'しみがのこったシャツ' },
            { k: 'time', l: '少しおく', stop: '洗濯機へ入れる', early: 'しみがうすくのこったシャツ', late: 'そこだけ色がぬけたシャツ' },
            { k: 'use', l: '洗剤を入れて洗う', item: 'senzai', miss: 'しみぬきのにおいのシャツ' },
            { k: 'tap', l: '干す' },
          ] },
        ] },
        { name: 'タオル・こもの', dishes: [
          { id: 'towel', n: 'タオル', i: 'dry_cleaning', tip: '干す前にパンパンとふると、ふんわり乾く', steps: [
            { k: 'use', l: '洗剤を入れる', item: 'senzai', miss: '水洗いだけのタオル' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのタオル', late: 'しわしわタオル' },
            { k: 'tap', l: 'パンパンとふる', n: 3 },
            { k: 'use', l: '洗濯ばさみでとめる', item: 'pinch', miss: '風でとんだタオル' },
          ] },
          { id: 'kutsushita', n: 'くつ下', i: 'steps', tip: '左右をそろえて干すと、しまうときにさがさない', steps: [
            { k: 'pick', l: 'どう洗う？', opts: ['左右いっしょに', 'かたほうだけ'], bad: 'かたっぽだけのくつ下' },
            { k: 'use', l: '洗剤を入れる', item: 'senzai', miss: '水洗いだけのくつ下' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのくつ下', late: 'のびのびくつ下' },
            { k: 'use', l: '洗濯ばさみで干す', item: 'pinch', miss: 'まるまったままのくつ下' },
          ] },
          { id: 'hankachi', n: 'ハンカチ', i: 'crop_square', tip: 'ぬれているうちにしわをのばすと、アイロンが楽になる', steps: [
            { k: 'use', l: '洗剤を入れる', item: 'senzai', miss: '水洗いだけのハンカチ' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのハンカチ', late: 'しわしわハンカチ' },
            { k: 'tap', l: 'しわをのばす', hold: true },
            { k: 'use', l: '洗濯ばさみで干す', item: 'pinch', miss: 'とんでいったハンカチ' },
          ] },
        ] },
        { name: 'おしゃれ着', dishes: [
          { id: 'sweater', n: 'セーター', i: 'styler', tip: 'ニットは平らに干すと、のびない', steps: [
            { k: 'tap', l: '洗濯表示を見る' },
            { k: 'use', l: '洗濯ネットに入れる', item: 'net', miss: 'のびのびセーター' },
            { k: 'use', l: 'おしゃれ着用の洗剤を入れる', item: 'oshare', miss: 'ごわごわセーター' },
            { k: 'pick', l: 'どう乾かす？', opts: ['平らにねかせて干す', 'かんそう機に入れる'], bad: 'ちぢんだセーター' },
          ] },
          { id: 'boushi', n: 'ぼうし', i: 'styler', tip: '色のこいものは日かげに干すと、色あせしにくい', steps: [
            { k: 'use', l: '洗濯ネットに入れる', item: 'net', miss: '形がくずれたぼうし' },
            { k: 'use', l: 'おしゃれ着用の洗剤を入れる', item: 'oshare', miss: 'ごわごわぼうし' },
            { k: 'pick', l: 'どこに干す？', opts: ['風の通る日かげ', '強い日ざしの下に何日も'], bad: '色あせたぼうし' },
          ] },
          { id: 'parka', n: 'パーカー', i: 'styler', tip: 'ファスナーをしめて洗うと、ほかの服をきずつけない', steps: [
            { k: 'tap', l: 'ファスナーをしめる' },
            { k: 'use', l: '洗濯ネットに入れる', item: 'net', miss: 'ひもがからまったパーカー' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのパーカー', late: 'しわしわパーカー' },
            { k: 'use', l: 'ハンガーにかけて干す', item: 'hanger', miss: 'フードが生がわきのパーカー' },
          ] },
        ] },
        { name: 'くつ・しあげ', dishes: [
          { id: 'sneaker', n: 'スニーカー', i: 'hiking', tip: 'くつは風通しのいい日かげで、立てかけて干す', steps: [
            { k: 'tap', l: 'ひもを外す' },
            { k: 'use', l: 'ブラシでこする', item: 'brush', miss: 'どろつきスニーカー' },
            { k: 'tap', l: 'よくすすぐ', n: 3 },
            { k: 'pick', l: 'どこで乾かす？', opts: ['風の通る日かげ', 'ストーブのすぐ前'], bad: '形がゆがんだスニーカー' },
          ] },
          { id: 'tatamu', n: 'かわいた服', i: 'dry_cleaning', tip: '乾いたらその日のうちにとりこむと、しめらない', steps: [
            { k: 'time', l: '乾くのを待つ', stop: 'とりこむ', early: '生がわきの服', late: '夜つゆでしめった服' },
            { k: 'tap', l: 'たたむ', n: 3 },
            { k: 'tap', l: '引き出しにしまう' },
          ] },
          { id: 'sheets', n: 'シーツ', i: 'bed', tip: '大きいものは、洗濯ばさみで何か所もとめる', steps: [
            { k: 'use', l: '洗剤を入れる', item: 'senzai', miss: '水洗いだけのシーツ' },
            { k: 'time', l: '洗濯機を回す', stop: 'とり出す', early: 'あわだらけのシーツ', late: 'しわしわシーツ' },
            { k: 'use', l: '洗濯ばさみで何か所もとめる', item: 'pinch', miss: 'ずり落ちたシーツ' },
          ] },
        ] },
      ],
    },
    {
      id: 'bento', name: 'おべんとう', icon: 'lunch_dining',
      lead: 'おべんとうを1こ、手分けしてつめる',
      order: 'おべんとう', unit: 'こ', perfect: 'ばっちりのおべんとう', tail: 'のおべんとう',
      good: ['ふたをあけたら、わあっとなった', 'ぜんぶ食べたよ', 'おでかけが楽しみになった'],
      odd: ['…あけてびっくり', 'これはこれで思い出になる', 'なかみが動いていた'],
      items: [
        { k: 'cup', n: 'おかずカップ', i: 'coffee' },
        { k: 'paper', n: 'キッチンペーパー', i: 'receipt_long' },
        { k: 'furikake', n: 'ふりかけ', i: 'grain' },
        { k: 'nori', n: 'のり', i: 'crop_square' },
        { k: 'pick', n: 'ピック', i: 'push_pin' },
        { k: 'shikiri', n: 'しきり', i: 'vertical_split' },
        { k: 'band', n: 'べんとうバンド', i: 'all_inclusive' },
        { k: 'horei', n: '保冷剤', i: 'ac_unit' },
      ],
      cats: [
        { name: '主食', dishes: [
          { id: 'bentogohan', n: 'ごはん', i: 'rice_bowl', tip: 'さましてからふたをすると、水てきがつかず、いたみにくい', steps: [
            { k: 'tap', l: 'ごはんをよそう' },
            { k: 'time', l: 'ゆげがなくなるまでさます', stop: 'つぎへ進む', early: 'ゆげでべちゃっとしたごはん', late: 'カチカチごはん' },
            { k: 'use', l: 'ふりかけをかける', item: 'furikake', miss: '白いだけのごはん' },
          ] },
          { id: 'bentoonigiri', n: 'おにぎり', i: 'rice_bowl', tip: 'のりは食べる直前にまくと、パリッとしたまま', steps: [
            { k: 'pick', l: '手につけるのは？', opts: ['塩', 'さとう'], bad: 'あまいおにぎり' },
            { k: 'tap', l: 'ごはんをにぎる', n: 3 },
            { k: 'use', l: 'のりを別にそえる', item: 'nori', miss: 'のりなしおにぎり' },
          ] },
          { id: 'noriben', n: 'のりべん', i: 'rice_bowl', tip: 'のりはちぎってのせると、かみ切りやすい', steps: [
            { k: 'tap', l: 'ごはんをよそう' },
            { k: 'time', l: 'ゆげがなくなるまでさます', stop: 'つぎへ進む', early: 'ゆげでべちゃっとしたのりべん', late: 'カチカチのりべん' },
            { k: 'use', l: 'のりをちぎってのせる', item: 'nori', miss: 'のりのないのりべん' },
          ] },
        ] },
        { name: 'おかず', dishes: [
          { id: 'karaage', n: 'からあげ', i: 'set_meal', tip: 'おかずはさましてからつめる', steps: [
            { k: 'time', l: 'レンジであたためる', stop: 'とり出す', early: 'つめたいままのからあげ', late: 'カチカチからあげ' },
            { k: 'tap', l: 'さます', hold: true },
            { k: 'use', l: 'おかずカップに入れる', item: 'cup', miss: '味がうつったからあげ' },
          ] },
          { id: 'bentotamago', n: '卵焼き', i: 'egg_alt', tip: 'しきりを入れると、となりのおかずに味がうつらない', steps: [
            { k: 'time', l: '焼く', stop: '火を止める', early: 'とろとろ卵焼き', late: 'まっくろ卵焼き' },
            { k: 'tap', l: '切ってさます', hold: true },
            { k: 'use', l: 'しきりを入れてつめる', item: 'shikiri', miss: 'となりとくっついた卵焼き' },
          ] },
          { id: 'bentowiener', n: 'ウインナー', i: 'kebab_dining', tip: 'ピックをさすと、はしがなくても食べやすい', steps: [
            { k: 'time', l: '焼く', stop: '火を止める', early: 'つめたいウインナー', late: 'こげこげウインナー' },
            { k: 'use', l: 'ピックをさす', item: 'pick', miss: 'ころがるウインナー' },
          ] },
          { id: 'meatball', n: 'ミートボール', i: 'set_meal', tip: 'たれのあるおかずは、カップに入れる', steps: [
            { k: 'time', l: 'あたためる', stop: 'とり出す', early: 'つめたいミートボール', late: 'はじけたミートボール' },
            { k: 'use', l: 'おかずカップに入れる', item: 'cup', miss: 'たれが流れたミートボール' },
          ] },
        ] },
        { name: '野菜・くだもの', dishes: [
          { id: 'minitomato', n: 'ミニトマト', i: 'nutrition', tip: 'へたを取って水気をふくと、いたみにくい', steps: [
            { k: 'tap', l: '洗う', n: 3 },
            { k: 'tap', l: 'へたを取る', n: 3 },
            { k: 'use', l: '水気をふく', item: 'paper', miss: 'びしょびしょトマト' },
          ] },
          { id: 'broccoli', n: 'ブロッコリー', i: 'park', tip: 'ゆでた野菜は、水気をしっかり切ってからつめる', steps: [
            { k: 'time', l: 'ゆでる', stop: 'ざるに上げる', early: 'かたいブロッコリー', late: 'くたくたブロッコリー' },
            { k: 'use', l: '水気をふく', item: 'paper', miss: '水びたしブロッコリー' },
            { k: 'use', l: 'おかずカップに入れる', item: 'cup', miss: 'ごはんにめりこんだブロッコリー' },
          ] },
          { id: 'ringo', n: 'りんご', i: 'nutrition', tip: '切ったりんごは塩水にくぐらせると、色が変わりにくい', steps: [
            { k: 'tap', l: '切る' },
            { k: 'pick', l: '切ったあとは？', opts: ['塩水にくぐらせる', 'そのまま長くおく'], bad: '茶色くなったりんご' },
            { k: 'use', l: 'ピックをさす', item: 'pick', miss: 'つかみにくいりんご' },
          ] },
        ] },
        { name: 'しあげ', dishes: [
          { id: 'tsutsumu', n: 'ふた', i: 'inventory_2', tip: '暑い日は保冷剤をのせて、すずしく持ち歩く', steps: [
            { k: 'tap', l: 'ふたをしめる' },
            { k: 'use', l: 'バンドをとめる', item: 'band', miss: 'ふたがあいたおべんとう' },
            { k: 'use', l: '保冷剤をのせる', item: 'horei', miss: 'あたたまったおべんとう' },
            { k: 'tap', l: '包む' },
          ] },
          { id: 'suitou', n: 'すいとう', i: 'water_bottle', tip: 'すいとうは、ふたをしめてから立てて入れる', steps: [
            { k: 'tap', l: 'お茶を入れる', hold: true },
            { k: 'pick', l: 'ふたは？', opts: ['しっかりしめる', 'のせるだけ'], bad: 'お茶がもれたすいとう' },
            { k: 'tap', l: 'かばんに立てて入れる' },
          ] },
          { id: 'sukima', n: 'つめ方', i: 'dashboard', tip: 'すきまをうめると、持ち歩いても片よらない', steps: [
            { k: 'use', l: 'しきりを入れる', item: 'shikiri', miss: 'まざったおかず' },
            { k: 'pick', l: 'すきまは？', opts: ['おかずでうめる', 'あけたままにする'], bad: '片よったおべんとう' },
          ] },
        ] },
      ],
    },
    {
      id: 'souji', name: 'そうじ', icon: 'cleaning_services',
      lead: '部屋1つを、手分けしてきれいにする',
      order: '部屋', unit: '部屋', perfect: 'ぴかぴかの部屋', tail: 'がある部屋',
      good: ['わあ、ぴかぴか！', '空気までおいしい', 'ごろんとねころびたくなる'],
      odd: ['…だいたい、きれい', 'あれ、ここだけちがう', 'おしいところがある'],
      items: [
        { k: 'soujiki', n: 'そうじ機', i: 'vacuum' },
        { k: 'zoukin', n: 'ぞうきん', i: 'dry_cleaning' },
        { k: 'sponge', n: 'スポンジ', i: 'cleaning_bucket' },
        { k: 'senzai', n: '洗剤', i: 'soap' },
        { k: 'houki', n: 'ほうき', i: 'mop' },
        { k: 'chiritori', n: 'ちりとり', i: 'delete_sweep' },
        { k: 'fukuro', n: 'ごみぶくろ', i: 'shopping_bag' },
        { k: 'hataki', n: 'はたき', i: 'air' },
      ],
      cats: [
        { name: 'ゆか', dishes: [
          { id: 'flooring', n: 'ゆか', i: 'grid_view', tip: '先に物をどかすと、すみまでそうじできる', steps: [
            { k: 'tap', l: '物をどかす' },
            { k: 'use', l: 'そうじ機をかける', item: 'soujiki', miss: 'ほこりがのこったゆか' },
            { k: 'use', l: '水ぶきする', item: 'zoukin', miss: 'ざらざらのゆか' },
          ] },
          { id: 'genkan', n: 'げんかん', i: 'door_front', tip: 'おくから手前へはくと、ごみをふまない', steps: [
            { k: 'use', l: 'ほうきではく', item: 'houki', miss: 'すなだらけのげんかん' },
            { k: 'use', l: 'ちりとりで集める', item: 'chiritori', miss: 'ごみの山がのこったげんかん' },
            { k: 'tap', l: 'くつをそろえる' },
          ] },
          { id: 'carpet', n: 'カーペット', i: 'texture', tip: 'そうじ機はゆっくり動かすと、よくすいこむ', steps: [
            { k: 'tap', l: '物をどかす' },
            { k: 'use', l: 'そうじ機を出す', item: 'soujiki', miss: 'けばけばカーペット' },
            { k: 'pick', l: 'どう動かす？', opts: ['ゆっくり動かす', 'すばやく1回だけ'], bad: 'ごみがのこったカーペット' },
          ] },
        ] },
        { name: 'たな・まど', dishes: [
          { id: 'tana', n: 'たな', i: 'shelves', tip: '上から下へ進むと、落ちたほこりをもう一度ふかずにすむ', steps: [
            { k: 'use', l: 'はたきでほこりを落とす', item: 'hataki', miss: 'ほこりのつもったたな' },
            { k: 'pick', l: 'どの順で進む？', opts: ['上から下へ', '下から上へ'], bad: '下の段にほこりが落ちたたな' },
            { k: 'use', l: 'ぞうきんでふく', item: 'zoukin', miss: 'うっすら白いたな' },
          ] },
          { id: 'mado', n: 'まど', i: 'window', tip: '水ぶきのあとにからぶきすると、すじがのこらない', steps: [
            { k: 'tap', l: '水をふきつける', hold: true },
            { k: 'use', l: 'ぞうきんでふく', item: 'zoukin', miss: '水てきだらけのまど' },
            { k: 'tap', l: 'からぶきする', n: 3 },
          ] },
          { id: 'tsukue', n: 'つくえ', i: 'table_restaurant', tip: '使ったものは、もとの場所にもどす', steps: [
            { k: 'tap', l: '物をどかす' },
            { k: 'use', l: 'ぞうきんでふく', item: 'zoukin', miss: 'べたべたのつくえ' },
            { k: 'tap', l: '物をもとの場所にもどす' },
          ] },
        ] },
        { name: '水まわり', dishes: [
          { id: 'nagashi', n: '流し', i: 'countertops', tip: '洗剤は少しなじませてからこすると、よごれが落ちやすい', steps: [
            { k: 'use', l: '洗剤をつける', item: 'senzai', miss: 'ぬめりののこった流し' },
            { k: 'time', l: 'なじませる', stop: 'こすりはじめる', early: 'よごれがのこった流し', late: 'あわがかわいた流し' },
            { k: 'use', l: 'スポンジでこする', item: 'sponge', miss: 'あわだけのった流し' },
            { k: 'tap', l: '水で流す', hold: true },
          ] },
          { id: 'ofuro', n: 'おふろ', i: 'bathtub', tip: 'そうじのあとにかんきすると、カビが生えにくい', steps: [
            { k: 'use', l: '洗剤をつける', item: 'senzai', miss: 'お湯で流しただけのおふろ' },
            { k: 'use', l: 'スポンジでこする', item: 'sponge', miss: 'ざらざらのおふろ' },
            { k: 'pick', l: 'さいごは？', opts: ['水で流してかんきする', 'あわをのこしたままにする'], bad: 'あわあわのおふろ' },
          ] },
          { id: 'shokki', n: '食器', i: 'local_cafe', tip: 'よごれの少ないものから洗うと、油がうつらない', steps: [
            { k: 'use', l: 'スポンジに洗剤をつける', item: 'senzai', miss: '水でぬらしただけの食器' },
            { k: 'pick', l: 'どれから洗う？', opts: ['よごれの少ないコップから', '油のついたフライパンから'], bad: '油がうつったコップ' },
            { k: 'time', l: 'すすぐ', stop: '水を止める', early: 'あわののこった食器', late: '水を出しっぱなしの流し' },
            { k: 'tap', l: 'ふせてかわかす' },
          ] },
        ] },
        { name: 'ごみ', dishes: [
          { id: 'moerugomi', n: 'もえるごみ', i: 'delete', tip: '口をしっかりしばると、においがもれない', steps: [
            { k: 'use', l: 'ごみぶくろを用意する', item: 'fukuro', miss: 'ちらばったごみ' },
            { k: 'tap', l: 'ごみを集める' },
            { k: 'tap', l: '口をしばる', hold: true },
          ] },
          { id: 'petbottle', n: 'ペットボトル', i: 'recycling', tip: 'キャップとラベルを外して、すすいでから出す', steps: [
            { k: 'tap', l: 'キャップとラベルを外す' },
            { k: 'tap', l: '中をすすぐ', n: 3 },
            { k: 'pick', l: 'どのふくろへ？', opts: ['ペットボトルのふくろ', 'もえるごみのふくろ'], bad: 'ペットボトルがまざったごみぶくろ' },
          ] },
          { id: 'akikan', n: '空きかん', i: 'recycling', tip: '空きかんは、中をすすいでから出す', steps: [
            { k: 'tap', l: '中をすすぐ', n: 3 },
            { k: 'pick', l: 'どのふくろへ？', opts: ['かんのふくろ', 'びんのふくろ'], bad: 'かんとびんがまざったふくろ' },
            { k: 'use', l: 'ふくろの口をしばる', item: 'fukuro', miss: 'ころがっていく空きかん' },
          ] },
          { id: 'kami', n: '古い雑誌', i: 'menu_book', tip: '紙は十字にしばると、持ってもくずれない', steps: [
            { k: 'tap', l: '大きさをそろえて重ねる' },
            { k: 'pick', l: 'どうまとめる？', opts: ['ひもで十字にしばる', '重ねただけにする'], bad: 'くずれた雑誌の山' },
          ] },
        ] },
      ],
    },
  ];

  const DATA = { themes: THEMES };
  if (typeof window !== 'undefined') window.TENTEKO_TEWAKE_DATA = DATA;
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
})();
