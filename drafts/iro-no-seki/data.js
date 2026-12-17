// いろの席（試作）— 段階1のことば
// 席: who=だれが（青）/ do=どうする（赤）/ what=なにを（緑）/ how=どんな（黄）
'use strict';

window.IroData = (() => {
  const SEATS = {
    who:  { label: 'だれが',   kind: '人',     icon: 'person' },
    do:   { label: 'どうする', kind: '動き',   icon: 'directions_run' },
    what: { label: 'なにを',   kind: 'もの',   icon: 'category' },
    how:  { label: 'どんな',   kind: '気持ち', icon: 'mood' },
    when: { label: 'いつ・どこ', kind: 'いつ・どこ', icon: 'schedule' },
  };

  // 長い文で4番目の席に入る「いつ・どこ」。日本語では「だれが」のすぐあとに置く
  const EXTRAS = [
    { en: 'today', ja: '今日' },
    { en: 'every day', ja: '毎日' },
    { en: 'at home', ja: '家で' },
    { en: 'in the park', ja: '公園で' },
    { en: 'on Sunday', ja: '日曜日に' },
    { en: 'after dinner', ja: '夕ごはんのあとで' },
  ];

  // 段階1の「だれが」は I / you / we / they だけ（3人称単数の s を出さないため）
  const SUBJECTS = [
    { en: 'I', ja: 'わたし' },
    { en: 'you', ja: 'あなた' },
    { en: 'we', ja: 'わたしたち' },
    { en: 'they', ja: 'かれら' },
  ];

  // すべて「〜を」をとる動き
  const VERBS = [
    { en: 'eat', ja: '食べる' },
    { en: 'drink', ja: '飲む' },
    { en: 'make', ja: '作る' },
    { en: 'draw', ja: 'かく' },
    { en: 'wash', ja: '洗う' },
    { en: 'buy', ja: '買う' },
    { en: 'carry', ja: '運ぶ' },
    { en: 'find', ja: '見つける' },
    { en: 'catch', ja: 'つかまえる' },
    { en: 'hold', ja: '持つ' },
    { en: 'cook', ja: '料理する' },
    { en: 'watch', ja: '見る' },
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

  const find = (list, en) => list.find((w) => w.en === en);

  return { SEATS, SUBJECTS, VERBS, OBJECTS, EXTRAS, BASE_SENTENCES, SORT_WORDS, find };
})();
