// 英語いろならべ — 段階1〜6のことば
// 席: who=だれが（青）/ do=どうする（赤）/ what=なにを（緑）/ how=どんな（黄）
'use strict';

window.IroData = (() => {
  const SEATS = {
    who:  { label: 'だれが',   kind: '人',     icon: 'person' },
    do:   { label: 'どうする', kind: '動き',   icon: 'directions_run' },
    what: { label: 'なにを',   kind: 'もの',   icon: 'category' },
    be:   { label: '＝',       kind: '＝（つなぐ）', icon: 'link' },
    how:  { label: 'どんな',   kind: '気持ち・様子', icon: 'mood' },
    when: { label: 'いつ・どこ', kind: 'いつ・どこ', icon: 'schedule' },
    pos:  { label: 'だれの',   kind: '〜の',   icon: 'sell' },
    own:  { label: 'だれのもの', kind: '〜のもの', icon: 'inventory_2' },
    neg:  { label: 'しない',   kind: 'しない', icon: 'block' },
    q:    { label: 'たずねる', kind: 'たずねる', icon: 'help' },
  };

  // 長い文で4番目の席に入る「いつ・どこ」。日本語では「だれが」のすぐあとに置く
  // kind: time=いつ / place=どこ（段階2の「見つける」で、文の前と後ろに1つずつ置くときに使う）
  const EXTRAS = [
    { en: 'today', ja: '今日', kind: 'time' },
    { en: 'every day', ja: '毎日', kind: 'time' },
    { en: 'on Sunday', ja: '日曜日に', kind: 'time' },
    { en: 'after dinner', ja: '夕ごはんのあとで', kind: 'time' },
    { en: 'every morning', ja: '毎朝', kind: 'time' },
    { en: 'at home', ja: '家で', kind: 'place' },
    { en: 'in the park', ja: '公園で', kind: 'place' },
    { en: 'at the beach', ja: '海で', kind: 'place' },
    { en: 'in the kitchen', ja: '台所で', kind: 'place' },
  ];

  // 段階1の「だれが」は I / you / we / they だけ（3人称単数の s を出さないため）
  const SUBJECTS = [
    { en: 'I', ja: 'わたし' },
    { en: 'you', ja: 'あなた' },
    { en: 'we', ja: 'わたしたち' },
    { en: 'they', ja: 'かれら' },
  ];

  // 段階2から足す「だれが」。2語以上で、どれも複数（動きに s がつかない）。
  // 「だれが」が文の先頭の1語とはかぎらないことを見せる
  const SUBJECTS2 = [
    { en: 'the kids', ja: '子どもたち' },
    { en: 'the cats', ja: 'ねこたち' },
    { en: 'the dogs', ja: '犬たち' },
    { en: 'you and I', ja: 'あなたとわたし' },
  ];

  // すべて「〜を」をとる動き
  const VERBS = [
    { en: 'eat', ja: '食べる', neg: '食べない' },
    { en: 'drink', ja: '飲む', neg: '飲まない' },
    { en: 'make', ja: '作る', neg: '作らない' },
    { en: 'draw', ja: 'かく', neg: 'かかない' },
    { en: 'wash', ja: '洗う', neg: '洗わない' },
    { en: 'buy', ja: '買う', neg: '買わない' },
    { en: 'carry', ja: '運ぶ', neg: '運ばない' },
    { en: 'find', ja: '見つける', neg: '見つけない' },
    { en: 'catch', ja: 'つかまえる', neg: 'つかまえない' },
    { en: 'hold', ja: '持つ', neg: '持たない' },
    { en: 'cook', ja: '料理する', neg: '料理しない' },
    { en: 'watch', ja: '見る', neg: '見ない' },
  ];

  const OBJECTS = [
    { en: 'an apple', ja: 'りんご' },
    { en: 'a pizza', ja: 'ピザ' },
    { en: 'a cake', ja: 'ケーキ' },
    { en: 'milk', ja: '牛乳' },
    { en: 'juice', ja: 'ジュース' },
    { en: 'curry', ja: 'カレー' },
    { en: 'soup', ja: 'スープ' },
    { en: 'an egg', ja: 'たまご' },
    { en: 'a banana', ja: 'バナナ' },
    { en: 'a ball', ja: 'ボール' },
    { en: 'a hat', ja: 'ぼうし' },
    { en: 'a box', ja: '箱' },
    { en: 'a robot', ja: 'ロボット' },
    { en: 'a cloud', ja: '雲' },
    { en: 'a rainbow', ja: 'にじ' },
    { en: 'a snowman', ja: '雪だるま' },
  ];

  // 入れかえ実験のもとになる、ふつうの意味の文
  const BASE_SENTENCES = [
    ['I', 'eat', 'an apple'],
    ['we', 'drink', 'juice'],
    ['you', 'make', 'a cake'],
    ['they', 'buy', 'a ball'],
    ['I', 'draw', 'a rainbow'],
    ['we', 'cook', 'curry'],
    ['you', 'catch', 'a ball'],
    ['they', 'make', 'a snowman'],
    ['I', 'find', 'an egg'],
    ['we', 'carry', 'a box'],
    ['you', 'eat', 'a banana'],
    ['I', 'hold', 'a robot'],
  ];

  // しわけ箱のことば
  const SORT_WORDS = [
    { en: 'I', ja: 'わたし', seat: 'who' },
    { en: 'you', ja: 'あなた', seat: 'who' },
    { en: 'we', ja: 'わたしたち', seat: 'who' },
    { en: 'they', ja: 'かれら', seat: 'who' },
    { en: 'play', ja: '遊ぶ・する', seat: 'do' },
    { en: 'eat', ja: '食べる', seat: 'do' },
    { en: 'run', ja: '走る', seat: 'do' },
    { en: 'sing', ja: '歌う', seat: 'do' },
    { en: 'swim', ja: '泳ぐ', seat: 'do' },
    { en: 'draw', ja: 'かく', seat: 'do' },
    { en: 'music', ja: '音楽', seat: 'what' },
    { en: 'an apple', ja: 'りんご', seat: 'what' },
    { en: 'a ball', ja: 'ボール', seat: 'what' },
    { en: 'games', ja: 'ゲーム', seat: 'what' },
    { en: 'a pizza', ja: 'ピザ', seat: 'what' },
    { en: 'happy', ja: 'うれしい', seat: 'how' },
    { en: 'hungry', ja: 'おなかがすいた', seat: 'how' },
    { en: 'sleepy', ja: 'ねむい', seat: 'how' },
    { en: 'excited', ja: 'わくわくする', seat: 'how' },
  ];

  // ── 段階3: be 動詞（am / are / is）の文 ──
  // 赤の席に入るのは「動き」か「＝」か。I am happy は「わたし ＝ うれしい」。
  // 日本語では「わたしは うれしい」で、＝にあたることばがない
  const BE = [
    { en: 'am', ja: '＝' },
    { en: 'are', ja: '＝' },
    { en: 'is', ja: '＝' },
  ];
  // be の文の「だれが」。one: 1人・1つ（is になる）。is は be の文にだけ出す（動きの文に s は出さないまま）
  const BE_SUBJECTS = [
    { en: 'I', ja: 'わたし' },
    { en: 'you', ja: 'あなた' },
    { en: 'we', ja: 'わたしたち' },
    { en: 'they', ja: 'かれら' },
    { en: 'the kids', ja: '子どもたち' },
    { en: 'the cats', ja: 'ねこたち' },
    { en: 'the cat', ja: 'ねこ', one: true },
    { en: 'the dog', ja: '犬', one: true },
    { en: 'the robot', ja: 'ロボット', one: true },
    { en: 'the soup', ja: 'スープ', one: true },
    { en: 'the juice', ja: 'ジュース', one: true },
    { en: 'the cake', ja: 'ケーキ', one: true },
  ];
  // 「どんな」（気持ち・様子）
  const HOWS = [
    { en: 'happy', ja: 'うれしい', neg: 'うれしくない' },
    { en: 'hungry', ja: 'おなかがすいている', neg: 'おなかがすいていない' },
    { en: 'sleepy', ja: 'ねむい', neg: 'ねむくない' },
    { en: 'excited', ja: 'わくわくしている', neg: 'わくわくしていない' },
    { en: 'full', ja: 'おなかがいっぱい', neg: 'おなかがいっぱいではない' },
    { en: 'cute', ja: 'かわいい', neg: 'かわいくない' },
    { en: 'big', ja: '大きい', neg: '大きくない' },
    { en: 'small', ja: '小さい', neg: '小さくない' },
    { en: 'hot', ja: '熱い', neg: '熱くない' },
    { en: 'cold', ja: '冷たい', neg: '冷たくない' },
  ];
  // ならべる・見つけるで使う、ふつうの意味の be の文（だれが, どんな）
  const BE_SENTENCES = [
    ['I', 'hungry'],
    ['I', 'happy'],
    ['you', 'sleepy'],
    ['we', 'excited'],
    ['we', 'full'],
    ['they', 'happy'],
    ['the kids', 'hungry'],
    ['the cats', 'sleepy'],
    ['the cat', 'cute'],
    ['the dog', 'big'],
    ['the robot', 'small'],
    ['the soup', 'hot'],
    ['the juice', 'cold'],
    ['the cake', 'big'],
  ];
  // だれがに合う be: I は am、1人・1つは is、ほかは are
  const beFor = (subject) => (subject.en === 'I' ? 'am' : subject.one ? 'is' : 'are');

  // 段階2のしわけ箱。「どんな」の箱のかわりに「いつ・どこ」の箱
  const SORT_WORDS2 = [
    { en: 'we', ja: 'わたしたち', seat: 'who' },
    { en: 'they', ja: 'かれら', seat: 'who' },
    { en: 'the kids', ja: '子どもたち', seat: 'who' },
    { en: 'the cats', ja: 'ねこたち', seat: 'who' },
    { en: 'you and I', ja: 'あなたとわたし', seat: 'who' },
    { en: 'eat', ja: '食べる', seat: 'do' },
    { en: 'make', ja: '作る', seat: 'do' },
    { en: 'watch', ja: '見る', seat: 'do' },
    { en: 'carry', ja: '運ぶ', seat: 'do' },
    { en: 'find', ja: '見つける', seat: 'do' },
    { en: 'a cake', ja: 'ケーキ', seat: 'what' },
    { en: 'soup', ja: 'スープ', seat: 'what' },
    { en: 'a box', ja: '箱', seat: 'what' },
    { en: 'a snowman', ja: '雪だるま', seat: 'what' },
    { en: 'today', ja: '今日', seat: 'when' },
    { en: 'every day', ja: '毎日', seat: 'when' },
    { en: 'at home', ja: '家で', seat: 'when' },
    { en: 'in the park', ja: '公園で', seat: 'when' },
    { en: 'at the beach', ja: '海で', seat: 'when' },
  ];

  // 段階3のしわけ箱。am / are / is は「＝」の箱
  const SORT_WORDS3 = [
    { en: 'I', ja: 'わたし', seat: 'who' },
    { en: 'the kids', ja: '子どもたち', seat: 'who' },
    { en: 'the cat', ja: 'ねこ', seat: 'who' },
    { en: 'eat', ja: '食べる', seat: 'do' },
    { en: 'play', ja: '遊ぶ・する', seat: 'do' },
    { en: 'make', ja: '作る', seat: 'do' },
    { en: 'am', ja: '＝', seat: 'be' },
    { en: 'are', ja: '＝', seat: 'be' },
    { en: 'is', ja: '＝', seat: 'be' },
    { en: 'an apple', ja: 'りんご', seat: 'what' },
    { en: 'music', ja: '音楽', seat: 'what' },
    { en: 'a cake', ja: 'ケーキ', seat: 'what' },
    { en: 'happy', ja: 'うれしい', seat: 'how' },
    { en: 'hungry', ja: 'おなかがすいている', seat: 'how' },
    { en: 'sleepy', ja: 'ねむい', seat: 'how' },
    { en: 'cute', ja: 'かわいい', seat: 'how' },
    { en: 'big', ja: '大きい', seat: 'how' },
  ];

  // ── 段階4: I / my / me / mine ── 同じ人でも、座る席で形が変わる
  // sub=だれがの席 / obj=なにをの席 / pos=だれの（もののまえ）/ own=だれのもの
  const PRONOUNS = [
    { sub: 'I', obj: 'me', pos: 'my', own: 'mine', ja: 'わたし' },
    { sub: 'you', obj: 'you', pos: 'your', own: 'yours', ja: 'あなた' },
    { sub: 'we', obj: 'us', pos: 'our', own: 'ours', ja: 'わたしたち' },
    { sub: 'they', obj: 'them', pos: 'their', own: 'theirs', ja: 'かれら' },
  ];
  // 人をとる動き（「わたしを 見つける」など）
  const PERSON_VERBS = [
    { en: 'find', ja: '見つける', neg: '見つけない' },
    { en: 'catch', ja: 'つかまえる', neg: 'つかまえない' },
    { en: 'watch', ja: '見る', neg: '見ない' },
    { en: 'draw', ja: 'かく', neg: 'かかない' },
    { en: 'carry', ja: '運ぶ', neg: '運ばない' },
    { en: 'help', ja: '助ける', neg: '助けない' },
    { en: 'call', ja: 'よぶ', neg: 'よばない' },
  ];
  // 「〜のもの」の文の「だれが」（ものと動物。1つなので is）
  const OWN_SUBJECTS = [
    { en: 'the cake', ja: 'ケーキ', one: true },
    { en: 'the juice', ja: 'ジュース', one: true },
    { en: 'the soup', ja: 'スープ', one: true },
    { en: 'the robot', ja: 'ロボット', one: true },
    { en: 'the dog', ja: '犬', one: true },
    { en: 'the cat', ja: 'ねこ', one: true },
    { en: 'the ball', ja: 'ボール', one: true },
    { en: 'the hat', ja: 'ぼうし', one: true },
    { en: 'the cats', ja: 'ねこたち' },
    { en: 'the balls', ja: 'ボール' },
  ];
  // へんてこ文の「なにを」に足す人（段階4から）
  const PERSON_OBJECTS = PRONOUNS.map((p) => ({ en: p.obj, ja: p.ja }));

  // 段階4のしわけ箱。同じ人の4つの形を、席の箱に分ける（you は2つの席で同じ形なので出さない）
  const SORT_WORDS4 = [
    { en: 'I', ja: 'わたし', seat: 'who' },
    { en: 'we', ja: 'わたしたち', seat: 'who' },
    { en: 'they', ja: 'かれら', seat: 'who' },
    { en: 'me', ja: 'わたし', seat: 'what' },
    { en: 'us', ja: 'わたしたち', seat: 'what' },
    { en: 'them', ja: 'かれら', seat: 'what' },
    { en: 'my', ja: 'わたしの', seat: 'pos' },
    { en: 'our', ja: 'わたしたちの', seat: 'pos' },
    { en: 'their', ja: 'かれらの', seat: 'pos' },
    { en: 'your', ja: 'あなたの', seat: 'pos' },
    { en: 'mine', ja: 'わたしのもの', seat: 'own' },
    { en: 'ours', ja: 'わたしたちのもの', seat: 'own' },
    { en: 'theirs', ja: 'かれらのもの', seat: 'own' },
    { en: 'yours', ja: 'あなたのもの', seat: 'own' },
  ];

  // ── 段階5: not・don't と、たずねる文 ──
  const NEG_DO = { en: "don't", ja: 'しない' };
  const NEG_BE = { en: 'not', ja: 'ない' };
  const Q_DO = { en: 'do', ja: '？' };

  // 段階ごとの中身。boxes=しわけ箱の箱 / subjects=「だれが」に出る人 / hkSeats=へんてこ文の席
  // beRate=ならべる・見つける・へんてこ文で be の文が出る割合
  const STAGES = {
    1: { sortWords: SORT_WORDS, boxes: ['who', 'do', 'what', 'how'], subjects: SUBJECTS, hkSeats: ['who', 'do', 'what'] },
    2: { sortWords: SORT_WORDS2, boxes: ['who', 'do', 'what', 'when'], subjects: SUBJECTS.concat(SUBJECTS2), hkSeats: ['who', 'do', 'what', 'when'] },
    3: { sortWords: SORT_WORDS3, boxes: ['who', 'do', 'be', 'what', 'how'], subjects: SUBJECTS.concat(SUBJECTS2), hkSeats: ['who', 'do', 'what', 'when'], beRate: 0.5 },
    4: {
      sortWords: SORT_WORDS4, boxes: ['who', 'what', 'pos', 'own'], subjects: SUBJECTS.concat(SUBJECTS2), hkSeats: ['who', 'do', 'what', 'when'], beRate: 0.3,
      boxKinds: { who: 'だれが（I）', what: 'だれを（me）', pos: 'だれの（my）', own: 'だれのもの（mine）' },
    },
    5: { subjects: SUBJECTS.concat(SUBJECTS2), hkSeats: ['who', 'do', 'what', 'when'], beRate: 0.5, negRate: 0.5 },
    6: { subjects: SUBJECTS.concat(SUBJECTS2), hkSeats: ['who', 'do', 'what', 'when'], beRate: 0.5 },
  };
  // 文の形の出やすさ。do=だれが どうする なにを / be=だれが ＝ どんな / p1=なにをの席に人（me）/
  // p2=だれの（my）＋もの / p3=〜のもの（mine）/ n1=don't / n2=not / q1=Do 〜? / q2=＝ を前に出す 〜?
  STAGES[1].kinds = { do: 1 };
  STAGES[2].kinds = { do: 1 };
  STAGES[3].kinds = { do: 1, be: 1 };
  STAGES[4].kinds = { do: 0.15, be: 0.1, p1: 0.3, p2: 0.25, p3: 0.2 };
  STAGES[5].kinds = { do: 0.1, be: 0.1, n1: 0.2, n2: 0.2, q1: 0.2, q2: 0.2 };
  STAGES[6].kinds = { do: 1, be: 1, p1: 1, p2: 1, p3: 1, n1: 1.25, n2: 1.25, q1: 1.25, q2: 1.25 };
  // 遊び方ごとに使える段階
  const PLAYS = { sort: [1, 4], find: [2, 5], henteko: [1, 5], order: [1, 6], quiz: [4, 6] };

  const find = (list, en) => list.find((w) => w.en === en);

  return {
    SEATS, SUBJECTS, SUBJECTS2, VERBS, OBJECTS, EXTRAS, BASE_SENTENCES, SORT_WORDS, SORT_WORDS2, SORT_WORDS3, SORT_WORDS4, STAGES, PLAYS,
    BE, BE_SUBJECTS, HOWS, BE_SENTENCES, beFor, find,
    PRONOUNS, PERSON_VERBS, OWN_SUBJECTS, PERSON_OBJECTS, NEG_DO, NEG_BE, Q_DO,
  };
})();
