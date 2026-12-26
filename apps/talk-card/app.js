// トークテーマカード アプリロジック
// 共通モジュール: shuffle (M-3), copyToClipboard (M-2), popIn (M-5)
import { shuffle, copyToClipboard, popIn } from '../shared/js/utils.js';

// ── お題リスト（200枚）──
const topics = [
  // 好きなもの系（40）
  '最近ハマっていることは何？',
  '好きな食べ物ランキングTOP3は？',
  '今いちばん好きな動画・配信者は？',
  '好きなゲームを教えて！',
  '最近見たアニメや動画で面白かったものは？',
  '好きな音楽やアーティストは？',
  '好きな季節はどれ？その理由も教えて',
  '好きな動物は何？',
  '好きな色は何？どんなときに使いたくなる？',
  '好きなキャラクターは誰？',
  '最近買ったもので気に入っているものは？',
  '好きなスポーツや運動は何？',
  '好きなお菓子は何？',
  '好きな映画やドラマはある？',
  '好きなにおいは何？',
  '好きな言葉やフレーズはある？',
  '好きな天気は？その理由も教えて',
  '好きな乗り物は何？',
  '家の中でいちばん好きな場所はどこ？',
  '最近「これ最高！」と思ったものは何？',
  '好きなパンは何？',
  '好きなアイスの味は？',
  '好きなおにぎりの具は？',
  '好きな飲み物は？',
  '好きな花や植物はある？',
  '好きなカップ麺はある？',
  'よく使うスタンプや絵文字はある？',
  '好きな形（丸・三角・星など）は？',
  '聞くと気持ちいい音はある？',
  'よく行くお店で好きな売り場は？',
  '好きな丼ものは？',
  '好きな鍋の具は？',
  '好きなゲームの音楽はある？',
  '好きなトッピング（ピザ・ラーメンなど）は？',
  '好きな小さな生き物はいる？',
  '好きな絵や写真はある？',
  '好きな手ざわり（ふわふわ・つるつるなど）は？',
  '好きな国の料理は？',
  '好きな数字はある？',
  '好きなお祭りの食べ物は？',

  // 日常・生活系（40）
  '最近あったちょっといいことは？',
  '最近いちばんうれしかったことは？',
  '今日の朝ごはんは何だった？',
  '寝る前にしていることは何かある？',
  '今いちばん楽しみにしていることは？',
  '最近やってみた新しいことは？',
  '最近ちょっと笑ったことは？',
  '最近はまっているおやつは？',
  '休みの日はどうやって過ごすのが好き？',
  '最近見た夢で覚えているものはある？',
  '今日はどんな気分？一言で表すと？',
  '最近感動したことは？',
  '最近誰かに感謝したことはある？',
  '最近うれしかった言葉は？',
  '最近夢中になったことは？',
  '今いちばんほしいものは何？',
  '最近読んだ漫画や本はある？',
  '週末にやりたいことは何かある？',
  '最近お気に入りのYouTube動画や曲は？',
  '最近「あ、おいしい！」と思ったものは？',
  '最近よく使うアプリは？',
  '最近見つけた「これ便利！」なものは？',
  '最近外で見つけたおもしろいものは？',
  '最近つい口ずさむ曲は？',
  'コンビニに行ったらつい買うものは？',
  'お気に入りのパジャマや部屋着はある？',
  '最近見た空や景色で覚えているものは？',
  '雨の日のおすすめの過ごし方は？',
  '朝起きて最初にすることは？',
  '最近まねしてみたいと思ったものは？',
  '最近よく作ったり食べたりする料理は？',
  'なかなか捨てられないものはある？',
  '部屋に飾っているものはある？',
  '最近聞いたおもしろい話は？',
  '最近ちょっとおどろいたことは？',
  '最近気になっている新しいお菓子や商品は？',
  '最近「なるほど！」と思ったことは？',
  'お風呂でよくすることは？',
  '季節の行事で好きなものは？',
  '天気がいい日にしたいことは？',

  // もしも系（40）
  '魔法が1つ使えたら何をする？',
  '1日だけ動物になれるとしたら何になる？',
  '無人島に1つだけ持っていくなら何？',
  '空を飛べたら最初にどこへ行く？',
  'タイムマシンがあったら過去・未来どっちに行く？',
  '1億円もらったら最初に何をする？',
  '透明になれたら何をする？',
  'スーパーパワーが1つもらえるとしたら何がいい？',
  '好きな有名人と1日過ごせるとしたら誰を選ぶ？',
  '世界中どこでも瞬間移動できたらどこに行く？',
  '1週間なんでも食べ放題だったら何を食べる？',
  '宇宙人に会えたら何を話す？',
  '自分だけの秘密基地があったらどんな場所にする？',
  'どんな動物でも友達になれるとしたら何を選ぶ？',
  '3つ願い事が叶うとしたら何をお願いする？',
  '1か月間なんでも無料で使えるとしたら何をする？',
  '自分の分身（ロボット）がいたら何をさせる？',
  '自分のオリジナルゲームを作るとしたらどんなゲーム？',
  'もし世界に1人だけしかいなかったら何をする？',
  '夢の家があるとしたらどんな家にする？',
  '自分の名前がついたお菓子を作るなら、どんな味？',
  '1日だけ好きなゲームの世界に入れたら、何をする？',
  '動物と話せたら、最初に何を聞く？',
  '新しい記念日を作れるなら、何の日にする？',
  '雲の上に住めたら何をしたい？',
  '小さくなれたら、どこを探検する？',
  '自分の部屋に何でも1つ置けるなら何を置く？',
  '新しいスポーツを作るとしたら、どんなルール？',
  '自分のテーマソングを作るなら、どんな曲？',
  'お祭りで屋台を出すなら、何のお店にする？',
  '1日だけ入れかわれるなら、どのキャラクター？',
  '自分だけの遊園地を作るなら、どんな乗り物を置く？',
  '1日が30時間になったら、増えた時間で何をする？',
  '明日の天気を決められるなら何にする？',
  '何でも出てくる箱があったら、何を出す？',
  '動物園の飼育係になれたら、どの動物の担当がいい？',
  '夢の中で好きなことができるなら何をする？',
  '物と話せたら、何と話してみたい？',
  '好きな食べ物で家を作るなら、何で作る？',
  '新しい生き物を考えるなら、どんな生き物？',

  // 自分のこと系（40）
  '一人でいるのと誰かといるの、どっちが落ち着く？',
  '朝型？夜型？',
  '料理するのと食べるの、どっちが好き？',
  '一日の中でいちばん好きな時間帯はいつ？',
  '自分のここが好き！と思えることはある？',
  '今の自分にひとこと声をかけるとしたら？',
  'ゲームは一人プレイ派？マルチプレイ派？',
  '自分の特技は何だと思う？',
  '最近自分が成長したと思う瞬間はある？',
  '誰かを笑わせたことはある？どんなとき？',
  '自分ってどんな人間だと思う？一言で！',
  '自分が一番輝いていると感じる瞬間は？',
  '誰かに「ありがとう」と言いたいことはある？',
  '今いちばん大切にしているものは何？',
  '何かにこだわっていることはある？',
  '最近「あ、これ好きだな」と思ったものは？',
  '見るとなんだかほっとするものはある？どんなもの？',
  '落ち込んだときにどうやって元気を出す？',
  'のんびりするのと動き回るの、どっちが好き？',
  '自分をひとつの食べ物に例えるとしたら何？',
  '甘いものとしょっぱいもの、どっち派？',
  '犬派？猫派？それともほかの動物？',
  '集めているものや、とっておいているものはある？',
  'お気に入りの持ち物は何？',
  'つい時間を忘れてしまうことは何？',
  '小さいころ好きだったものは何？',
  '最近人に教えたくなったことは？',
  '自分を動物に例えるとしたら何？',
  '朝ごはんはパン派？ごはん派？',
  '気分を変えたいときにすることは？',
  '山派？海派？',
  '最近の自分のテーマを一言で言うと？',
  'うれしいとき、どんなふうに喜ぶ？',
  '作れる料理はある？',
  'ちょっと自慢したい持ち物や経験はある？',
  'よく言う口ぐせはある？',
  '好きな寝る姿勢は？',
  '映画やアニメは字幕派？吹き替え派？',
  'ラーメンは何味が好き？',
  '目玉焼きには何をかける？',

  // やってみたいこと系（40）
  '将来やってみたいことは何かある？',
  '行ってみたい場所はどこ？',
  '食べてみたい料理や食べ物は？',
  '習ってみたいことや身につけたい技術は？',
  '最近「いいな」と思った人は？（有名人でもOK）',
  'チャレンジしてみたいスポーツは？',
  '作ってみたいもの（料理・工作・ゲームなど）は？',
  'いつか行ってみたい国はある？',
  '体験してみたい職業は何？',
  '将来住んでみたい場所はある？',
  'マスターしてみたい趣味は何？',
  '誰かに教えてあげたいことは何かある？',
  '友達とやってみたいことは？',
  '一人でやってみたいことは？',
  '今年中にやりたいことは？',
  '見てみたい景色はある？',
  '挑戦してみたい料理はある？',
  '体験してみたいイベントやフェスは？',
  '作ってみたいゲームはどんなゲーム？',
  'もっとうまくなりたいことは何？',
  '一度はやってみたい遊びは？',
  '乗ってみたい乗り物はある？',
  '育ててみたい生き物や植物は？',
  '泊まってみたい場所（キャンプ・ホテルなど）は？',
  '弾いてみたい楽器はある？',
  '近くで見てみたい動物は？',
  '挑戦してみたいゲームのジャンルは？',
  '撮ってみたい写真は？',
  '「いつかやりたいことリスト」に入れたいことは？',
  '一度さわってみたいもの（動物・楽器など）は？',
  '一度は登ってみたい山や高い場所は？',
  '一度はしてみたいぜいたくは？',
  '出てみたい大会はある？（ゲーム・スポーツなど）',
  '挑戦してみたい記録はある？',
  'あいさつだけでも言ってみたい外国の言葉は？',
  '描いてみたい絵は？',
  '会ってみたい人は？（キャラクターでもOK）',
  '一度は見てみたいスポーツの試合は？',
  '部屋のもようがえをするなら、どんな部屋にする？',
  '作ってみたい動画はある？',
];

// 一覧（「お題の一覧から選ぶ」）で種類の見出しを出す位置。キーはその種類の最初のお題、値は見出し
const groupStarts = new Map([
  ['最近ハマっていることは何？', '好きなもの'],
  ['最近あったちょっといいことは？', '日常・生活'],
  ['魔法が1つ使えたら何をする？', 'もしも'],
  ['一人でいるのと誰かといるの、どっちが落ち着く？', '自分のこと'],
  ['将来やってみたいことは何かある？', 'やってみたいこと'],
]);

// ── 状態 ──
let pool   = [];
let hand   = [];
let chosen = null;
// 一覧でしぼったお題の残り（null のときはいつものカード）。しぼったお題から3枚を裏向きで出し、
// 参加者に番号で選んでもらう。開いたお題はここからも抜き、2つ未満になったらいつものカードにもどす
let narrowed = null;
// 一覧で選んでいるお題（「カードを作る」を押すまでの間）
const selected = new Set();

// ── M-3: プール管理 ──
function refill() {
  pool = shuffle(topics);
}

function drawHand() {
  if (narrowed) {
    hand = shuffle(narrowed).slice(0, 3);
    return;
  }
  if (pool.length < 3) refill();
  hand = pool.splice(0, 3);
}

// ── レンダリング ──
function render() {
  const grid = document.querySelector('#cardGrid');
  grid.innerHTML = '';
  // しぼったお題の残りが2つのときは2枚
  grid.style.setProperty('--cols', hand.length);

  hand.forEach((topic, i) => {
    // M-4: flip-card 構造を使用
    const card = document.createElement('div');
    card.className = 'flip-card';
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `${i + 1}番のカード`);

    card.innerHTML = `
      <div class="flip-card-inner">
        <div class="flip-card-face back card-face-back">
          <span class="card-number">${i + 1}</span>
          <span class="card-hint">タップして開く</span>
        </div>
        <div class="flip-card-face front card-face-front">
          <span class="card-topic">${topic}</span>
        </div>
      </div>
    `;

    const activate = () => {
      if (chosen !== null) return;
      pick(i, card, topic);
    };

    card.addEventListener('click', activate);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });

    grid.appendChild(card);
  });

  updateModeUi();
}

function pick(idx, card, topic) {
  chosen = idx;

  // M-4: フリップ
  card.classList.add('flipped');

  // ほかのカードをdimmed
  document.querySelectorAll('#cardGrid .flip-card').forEach((c, i) => {
    if (i !== idx) c.classList.add('dimmed');
  });

  if (narrowed) {
    narrowed = narrowed.filter((t) => t !== topic);
    pool = pool.filter((t) => t !== topic);
    updateModeUi();
  }
  showTopic(topic);
}

function showTopic(topic) {
  // お題表示（M-5: popIn）
  const area = document.querySelector('#topicArea');
  document.querySelector('#topicText').textContent = topic;
  renewCopyButton();
  area.classList.add('visible');
  popIn(area);

  // 引き直しボタン非表示
  document.querySelector('#redrawArea').style.visibility = 'hidden';
}

// 前のお題の「コピーしました！」と連打防止が残らないよう、お題を出すたびに新しいボタンにする
function renewCopyButton() {
  const btn = document.createElement('button');
  btn.className = 'btn btn-primary';
  btn.id = 'btnCopy';
  btn.textContent = 'コピーする';
  // M-2: ボタンフィードバック付きコピー
  btn.addEventListener('click', () => copyToClipboard(document.querySelector('#topicText').textContent, btn));
  document.querySelector('#btnCopy').replaceWith(btn);
}

// ── お題の一覧から選ぶ ──
// 1つだけ選んだら、そのお題をそのまま「今日のお題」に出す（カードはすべて薄くし、残りの山から抜く）。
// 2つ以上選んだら、選んだお題から3枚を裏向きで出す
// 一覧は種類ごとのタブで切り替える（200あると1列に並べると長すぎるため）。最後のタブ「選んだお題」で選んだものを見直せる
const SELECTED_TAB = 'selected';
let activeTab = 0;

function makeTopicButton(topic) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'topic-list__item';
  btn.textContent = topic;
  btn.dataset.topic = topic;
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => toggleSelect(topic));
  return btn;
}

function buildTopicList() {
  const tabs = document.querySelector('#topicListTabs');
  const body = document.querySelector('#topicListBody');
  const groups = [];
  topics.forEach((topic) => {
    if (groups.length === 0 || groupStarts.has(topic)) {
      groups.push({ name: groupStarts.get(topic) || 'お題', items: [] });
    }
    groups[groups.length - 1].items.push(topic);
  });

  const addTab = (key, name, panel) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'topic-list__tab';
    tab.id = `topicTab-${key}`;
    tab.dataset.key = String(key);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    tab.innerHTML = '<span class="topic-list__tab-name"></span><span class="topic-list__tab-count" hidden></span>';
    tab.querySelector('.topic-list__tab-name').textContent = name;
    tab.addEventListener('click', () => showTab(key));
    tab.addEventListener('keydown', onTabKey);
    tabs.appendChild(tab);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    body.appendChild(panel);
  };

  groups.forEach((g, i) => {
    const ul = document.createElement('ul');
    ul.className = 'topic-list__items';
    ul.id = `topicPanel-${i}`;
    g.items.forEach((topic) => {
      const li = document.createElement('li');
      li.appendChild(makeTopicButton(topic));
      ul.appendChild(li);
    });
    addTab(i, g.name, ul);
  });

  const sel = document.createElement('div');
  sel.id = `topicPanel-${SELECTED_TAB}`;
  addTab(SELECTED_TAB, '選んだお題', sel);
  showTab(0);
}

function onTabKey(e) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const all = [...document.querySelectorAll('#topicListTabs .topic-list__tab')];
  const i = all.indexOf(e.currentTarget);
  const next = all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
  e.preventDefault();
  next.focus();
  next.click();
}

function showTab(key) {
  activeTab = key;
  document.querySelectorAll('#topicListTabs .topic-list__tab').forEach((tab) => {
    const on = tab.dataset.key === String(key);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
    tab.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('#topicListBody [role="tabpanel"]').forEach((panel) => {
    panel.hidden = panel.id !== `topicPanel-${key}`;
  });
  if (key === SELECTED_TAB) renderSelectedPanel();
  document.querySelector('#topicListBody').scrollTop = 0;
}

function renderSelectedPanel() {
  const panel = document.querySelector(`#topicPanel-${SELECTED_TAB}`);
  panel.innerHTML = '';
  if (selected.size === 0) {
    const p = document.createElement('p');
    p.className = 'topic-list__empty';
    p.textContent = 'まだ選んでいません。ほかのタブでお題を押して選びます。';
    panel.appendChild(p);
    return;
  }
  const ul = document.createElement('ul');
  ul.className = 'topic-list__items';
  selected.forEach((topic) => {
    const li = document.createElement('li');
    const btn = makeTopicButton(topic);
    btn.setAttribute('aria-pressed', 'true');
    li.appendChild(btn);
    ul.appendChild(li);
  });
  panel.appendChild(ul);
}

function toggleSelect(topic) {
  if (selected.has(topic)) selected.delete(topic);
  else selected.add(topic);
  updateListUi();
}

function updateListUi() {
  document.querySelectorAll('#topicListBody .topic-list__item').forEach((btn) => {
    btn.setAttribute('aria-pressed', selected.has(btn.dataset.topic) ? 'true' : 'false');
  });
  // タブに、そのタブで選んでいる数を出す（「選んだお題」は全部の数）
  document.querySelectorAll('#topicListTabs .topic-list__tab').forEach((tab) => {
    const key = tab.dataset.key;
    const count = key === SELECTED_TAB
      ? selected.size
      : [...document.querySelectorAll(`#topicPanel-${key} .topic-list__item`)].filter((b) => selected.has(b.dataset.topic)).length;
    const badge = tab.querySelector('.topic-list__tab-count');
    badge.textContent = String(count);
    badge.hidden = count === 0;
  });
  const n = selected.size;
  document.querySelector('#listCount').textContent =
    n === 0 ? 'お題を選んでください' : `${n}つ選んでいます`;
  const go = document.querySelector('#btnListGo');
  go.disabled = n === 0;
  go.textContent = n >= 2 ? 'この中からカードを引く' : 'このお題を出す';
  document.querySelector('#btnListClear').hidden = n === 0;
}

function applyList() {
  const list = [...selected];
  if (list.length === 0) return;
  selected.clear();
  updateListUi();
  document.querySelector('#topicList').close();
  if (list.length === 1) {
    pickFromList(list[0]);
    return;
  }
  narrowed = list;
  chosen = null;
  document.querySelector('#topicArea').classList.remove('visible');
  document.querySelector('#redrawArea').style.visibility = 'visible';
  drawHand();
  render();
  document.querySelector('#cardGrid').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function pickFromList(topic) {
  chosen = -1;
  document.querySelectorAll('#cardGrid .flip-card').forEach((c) => c.classList.add('dimmed'));
  pool = pool.filter((t) => t !== topic);
  if (narrowed) narrowed = narrowed.filter((t) => t !== topic);
  updateModeUi();
  showTopic(topic);
  document.querySelector('#topicArea').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function startNew() {
  chosen = null;
  if (narrowed && narrowed.length < 2) narrowed = null;
  document.querySelector('#topicArea').classList.remove('visible');
  document.querySelector('#redrawArea').style.visibility = 'visible';
  drawHand();
  render();
}

function drawNew() {
  if (chosen !== null) return;
  drawHand();
  render();
}

function backToNormal() {
  narrowed = null;
  startNew();
}

// しぼったカードのときは「いつものカードにもどる」を出す
function updateModeUi() {
  const isNarrow = narrowed !== null;
  document.querySelector('#btnNormal').hidden = !isNarrow;
  document.querySelector('#poolInfo').textContent = isNarrow
    ? `残り ${narrowed.length} 枚`
    : `残り ${pool.length} / ${topics.length} 枚`;
}

// ── イベント ──
// 二度押しの守り: お題の欄が出たり消えたりしてカードの位置がずれ、2回目が別の物に当たる（開いたお題が閉じる・
// 新しいカードが開く）のを防ぐ。カード・「別のカードを引く」・「お題の一覧から選ぶ」だけ、
// 前のクリックからすぐ・同じ場所のものを捨てる。キーボードの操作は止めない
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 12;
let lastTap = null;
document.addEventListener('click', (e) => {
  if (e.detail === 0) return;
  if (lastTap && e.target.closest('.flip-card, #btnNext, #btnList') && e.timeStamp - lastTap.at < DOUBLE_TAP_MS
    && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) <= DOUBLE_TAP_PX) {
    e.preventDefault();
    e.stopPropagation();
    return; // 捨てたクリックは数えない
  }
  lastTap = { at: e.timeStamp, x: e.clientX, y: e.clientY };
}, true);

document.querySelector('#btnNext').addEventListener('click', startNew);
document.querySelector('#btnRedraw').addEventListener('click', drawNew);
document.querySelector('#btnNormal').addEventListener('click', backToNormal);

const topicList = document.querySelector('#topicList');
document.querySelector('#btnList').addEventListener('click', () => {
  updateListUi();
  topicList.showModal();
});
document.querySelector('#btnListClose').addEventListener('click', () => topicList.close());
document.querySelector('#btnListGo').addEventListener('click', applyList);
document.querySelector('#btnListClear').addEventListener('click', () => {
  selected.clear();
  updateListUi();
});
// 一覧の外側（背景）を押しても閉じる
topicList.addEventListener('click', (e) => {
  if (e.target === topicList) topicList.close();
});

// ── 初期化 ──
buildTopicList();
refill();
drawHand();
render();
