// ことばみっけ — 「◯からはじまる」お題に合うことばを、みんなでさがす
import { copyToClipboard } from '../shared/js/utils.js';

// ── 頭文字プール ─────────────────────────────────────
// 答えを出しにくい字（を・ん・ぬ・る・れ）と、小書き・濁点/半濁点始まり・
// 旧字・長音は入れない。迷う字はカタカナ語（同じ音）で拾える。
const INITIALS = [
  'あ', 'い', 'う', 'え', 'お',
  'か', 'き', 'く', 'け', 'こ',
  'さ', 'し', 'す', 'せ', 'そ',
  'た', 'ち', 'つ', 'て', 'と',
  'な', 'に', 'ね', 'の',
  'は', 'ひ', 'ふ', 'へ', 'ほ',
  'ま', 'み', 'む', 'め', 'も',
  'や', 'ゆ', 'よ',
  'ら', 'り', 'ろ', 'わ',
];

// ── お題（テーマ）プール ─────────────────────────────────────
// 小学館「コトバト」のお題に準拠した単一テーマ。「〜言葉」「〜もの」の2系統で、
// 感情の幅（ポジ〜ネガ）をあえて広く取る。こわい/わるい/あぶない 等も、
// 辞書や想像から言葉をさがす“言葉あそび”として扱う。
const THEMES = [
  // 〜言葉
  'やさしい言葉',
  'あたたかい言葉',
  'あかるい言葉',
  'うれしい言葉',
  'おもしろい言葉',
  'あまい言葉',
  'うつくしい言葉',
  'かなしい言葉',
  'くらい言葉',
  'わるい言葉',
  'えらそうな言葉',
  'きまずい言葉',
  // 〜もの
  'やわらかいもの',
  'かわいいもの',
  'きれいなもの',
  'おもいもの',
  'つよいもの',
  'はやいもの',
  'ながいもの',
  'ちいさなもの',
  'かたいもの',
  'こわいもの',
  'おおきなもの',
  'おいしいもの',
  'よわいもの',
  'あやしいもの',
  'あぶないもの',
  'へんなもの',
];

// ── 制限時間 ─────────────────────────────────────
// 選べる制限時間（秒。0 はなし）。はじめは「なし」で、急かさない使い方を標準にする
const LIMITS = [0, 60, 120, 180, 300];
const TIMER_TICK_MS = 250;
const TIMER_LOW_MS = 10000; // 残り10秒から帯の色を変える

// ── 状態 ─────────────────────────────────────
// 点数・勝敗・累計は持たない。保持するのは今のお題と制限時間だけ（保存もしない）。
const state = {
  initial: null,   // 現在の頭文字
  theme: null,     // 現在のお題（テーマ）
  limitSec: 0,     // 制限時間（秒。0 はなし）
  timer: null,     // 動いている残り時間の setInterval（止まっているときは null）
};

// ── DOM ─────────────────────────────────────
const $ = (id) => document.getElementById(id);
const elScreens = {
  top:  $('screen-top'),
  odai: $('screen-odai'),
};

// ── 画面切替 ─────────────────────────────────────
function showScreen(name) {
  if (name !== 'odai') stopTimer();
  Object.values(elScreens).forEach((s) => s.classList.remove('active'));
  elScreens[name].classList.add('active');
  window.scrollTo(0, 0); // 前の画面で下まで送っていても、お題が見えるところから始める
}

// ── 制限時間の選択 ─────────────────────────────────────
const elLimitOptions = document.querySelectorAll('.kmk-limit__option');

function selectLimit(sec) {
  state.limitSec = LIMITS.includes(sec) ? sec : 0;
  elLimitOptions.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sec) === state.limitSec)));
}

// ── 残り時間 ─────────────────────────────────────
// お題を出しただけでは動かさず、「スタート」を押してから減らす（急に始まらないように）。
// 時間になったら「時間です」と出して止まるだけ。音は鳴らさず、お題も自動では変えない
function formatRest(ms) {
  const sec = Math.ceil(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function stopTimer() {
  clearInterval(state.timer);
  state.timer = null;
}

function drawTimer(rest) {
  const root = $('odaiTimer');
  $('odaiTimerFill').style.width = `${(rest / (state.limitSec * 1000)) * 100}%`;
  $('odaiTimerLeft').textContent = rest > 0 ? formatRest(rest) : '時間です';
  root.classList.toggle('is-low', rest > 0 && rest <= TIMER_LOW_MS);
  root.classList.toggle('is-done', rest <= 0);
}

// 時間をもとにもどして「スタート」を待つ（お題を出したとき・お題をかえたとき・「リセット」）
function resetTimer() {
  stopTimer();
  const root = $('odaiTimer');
  root.hidden = state.limitSec === 0;
  if (state.limitSec === 0) return;
  root.setAttribute('aria-label', `制限時間 ${state.limitSec / 60}分`);
  drawTimer(state.limitSec * 1000);
  setTimerButton('play_arrow', 'スタート');
}

function setTimerButton(icon, label) {
  $('btnTimerIcon').textContent = icon;
  $('btnTimerLabel').textContent = label;
}

function startTimer() {
  stopTimer();
  const endsAt = Date.now() + state.limitSec * 1000;
  const tick = () => {
    const rest = Math.max(0, endsAt - Date.now());
    drawTimer(rest);
    if (rest <= 0) stopTimer();
  };
  setTimerButton('restart_alt', 'リセット');
  tick();
  state.timer = setInterval(tick, TIMER_TICK_MS);
}

// 止まっていればスタート、動いている・時間になったあとはリセット。続けて2回押したときの2回目では、動かしたばかりの時間を戻さない
let timerPressedAt = -Infinity;
function toggleTimer() {
  if (performance.now() - timerPressedAt < DOUBLE_TAP_MS) return;
  timerPressedAt = performance.now();
  const idle = !state.timer && !$('odaiTimer').classList.contains('is-done');
  if (idle) startTimer();
  else resetTimer();
}

// ── お題を引く ─────────────────────────────────────
function pickDifferent(arr, prev) {
  if (arr.length <= 1) return arr[0];
  let v;
  do { v = arr[Math.floor(Math.random() * arr.length)]; } while (v === prev);
  return v;
}

// mode: 'both'（両方引き直し） / 'initial'（文字だけ） / 'theme'（テーマだけ）
function rollOdai(mode = 'both') {
  if (mode === 'both' || mode === 'initial') {
    state.initial = pickDifferent(INITIALS, state.initial);
  }
  if (mode === 'both' || mode === 'theme') {
    state.theme = pickDifferent(THEMES, state.theme);
  }
  renderOdai();
  resetCopyButton();
  resetTimer(); // お題が変わったら、時間はもとにもどして「スタート」を待つ
}

function renderOdai() {
  $('odaiInitial').textContent = state.initial;
  $('odaiTheme').textContent = state.theme;
}

// ── お題をチャット用テキストにする ─────────────────────────────────────
function buildCopyText() {
  return [
    `「${state.initial}」からはじまる、${state.theme}`,
    '思いついたら、チャットで送ってね',
  ].join('\n');
}

// 「コピーしました!」の表示はここで持つ（共通の copyToClipboard にボタンを渡すと 2.5 秒は押し直せず、
// その間にお題を変えたとき、前のお題のまま貼ってしまうため）
const COPIED_MS = 2500;
const elCopy = $('btnCopy');
const COPY_LABEL = elCopy.innerHTML;
let copiedTimer = null;

function resetCopyButton() {
  clearTimeout(copiedTimer);
  elCopy.innerHTML = COPY_LABEL;
  elCopy.classList.remove('done');
}

async function copyOdai() {
  const text = buildCopyText();
  const ok = await copyToClipboard(text);
  if (!ok || text !== buildCopyText()) return; // コピーが終わる前にお題が変わったら、できたとは出さない
  resetCopyButton();
  elCopy.textContent = 'コピーしました!';
  elCopy.classList.add('done');
  copiedTimer = setTimeout(resetCopyButton, COPIED_MS);
}

// ── 開始 ─────────────────────────────────────
function startGame() {
  rollOdai('both');
  showScreen('odai');
}

// 二度押しの守り: 1回目で画面が変わり、2回目が同じ場所に出た別のボタンに当たったときは捨てる（「はじめる」の2回目で、トップへ戻らないように）。
// 見るのは、進行・退出のボタン（data-step の印か、その中）だけ。同じボタンの続けての押しと、キーボードの操作（detail が 0）は止めない
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 12;
let lastTap = null;
document.addEventListener('click', (event) => {
  if (event.detail === 0) return;
  const button = event.target.closest?.('button');
  const prev = lastTap;
  const step = !!button?.closest('[data-step]');
  const slipped = !!prev && (step || prev.step) && button !== prev.button && event.timeStamp - prev.at < DOUBLE_TAP_MS
    && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) <= DOUBLE_TAP_PX;
  // 捨てたときは、はじめに押したボタンを覚えたままにする（3回目も捨てる）
  lastTap = { at: event.timeStamp, x: event.clientX, y: event.clientY, button: slipped ? prev.button : button, step: slipped ? prev.step : step };
  if (!slipped) return;
  event.preventDefault();
  event.stopPropagation();
}, true);

// ── イベント ─────────────────────────────────────
elLimitOptions.forEach((b) => b.addEventListener('click', () => selectLimit(Number(b.dataset.sec))));
$('btnTimer').addEventListener('click', toggleTimer);
$('btnStart').addEventListener('click', startGame);
$('btnReroll').addEventListener('click', () => rollOdai('both'));
$('btnRerollInitial').addEventListener('click', () => rollOdai('initial'));
$('btnRerollTheme').addEventListener('click', () => rollOdai('theme'));
$('btnBackTop').addEventListener('click', () => showScreen('top'));
elCopy.addEventListener('click', copyOdai);
