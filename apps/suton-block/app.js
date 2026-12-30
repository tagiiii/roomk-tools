/* すとんブロック
   ・ひとりであそぶ: このタブだけで遊ぶ（通信しない）
   ・ルーム: Realtime Database。みんな同じ種（seed）でブロックが出る。時間内に消した段の数をくらべるか、対戦する。
     対戦は、よく知られた対戦の表で送るじゃまを決める。いっぱいになったら「ここまで」か「からにしてつづける」を選ぶ。
     盤は置くたびに boards/{名前} へ送り、ほかの人の画面に小さく出す。じゃまブロックは jama/{名前} へ送る
   ・みんなにみせる画面（?watch=）: 見るだけ。ルームに書き込まない */
const E = window.SutonEngine;

const MAX_GUESTS = 8;
const SPEED = { slow: 1000, normal: 650, fast: 380 };
const SPEED_LABEL = { slow: 'ゆっくり', normal: 'ふつう', fast: 'はやい' };
// 対戦の「ここまで」で、のこった人が減ったときの落ちる間かくの倍率（0: そのまま・1: 半分いかに減った・2: のこり2人の1対1）
const SPEED_UP_RATE = [1, 0.7, 0.5];
const SPEED_UP_WORD = ['', 'のこりが半分！ 落ちるのが速くなったよ', '1対1！ もっと速くなったよ'];
const ROOM_TIMES = [120, 180, 300];
const NO_TIME_CAP_S = 30 * 60; // 対戦の「時間なし」も、ルームが残りつづけないよう30分で区切る（画面には時間を出さない）
const BATTLE_END_MS = 800;     // 対戦で1人になってから、最後の盤が届くのを待って結果を出す
// あそぶ盤の上に、盤のすぐ上の見えない段を2段だけ出す（ブロックが出る所。押し上げられたマスや、はみ出して置いたマスも見える）
const TOP_ROWS = 2;
// すとん・段を消したときの動き（drawFx。2026-11-11）
const FX_DROP_MS = 200;
const FX_CLEAR_MS = 320;
const FX_LOCK_MS = 140;   // 置いたブロックが光る
const FX_FALL_MS = 140;   // 消えた段の上が、すべり落ちる
const FX_SWEEP_MS = 600;  // 全部消えたときの光の帯
const FX_PART_MAX = 420;  // 破片がいちばん長く残る時間
const fx = { drops: [], clears: [], locks: [], parts: [], fall: null, sweepAt: 0 };
const fxBusy = () => fx.drops.length || fx.clears.length || fx.locks.length || fx.parts.length || fx.fall || fx.sweepAt;
const TOP_COLOR = '#4B5866';
const LOCK_MS = 500;        // 着地してから置かれるまで
const LOCK_RESETS = 15;     // 着地してから、動かして待ちを延ばせる回数（updateLock）
const COUNTDOWN_MS = 3500;  // 「はじめる」から落ちはじめるまで（3・2・1）
const FINISH_GRACE_MS = 1500;   // 時間のあと、最後の盤が届くのを待つ
const FINISH_BACKUP_MS = 4000;  // ホストのタブが裏に回っていても、あそぶ人の端末が結果を出す
// 「つぎ」に出す数の上限と、1つ目の高さ・2つ目からの高さと大きさ（ブロック1マスの4倍が箱の幅。高さはその何マスぶんか）
const NEXT_MAX = 5;
const NEXT_FIRST = 2.6;
const NEXT_SMALL = { slot: 1.6, k: 0.6 };
const NEXT_SMALL_NARROW = { slot: 1.35, k: 0.5 };
const NEXT_MIN = { first: 2.2, slot: 1.15 }; // 縦がせまいときに「つぎ」を縮める下限（1つ目の高さ・2つ目からの1つぶんの高さ）
// 形ごとの色は、着想元と同じ組み合わせ（I 水色・O 黄・T 紫・S 緑・Z 赤・L オレンジ・J 青）。2026-11-06 オーナー判断（仕様書の「色」）
const COLORS = {
  I: '#3EC1D3', O: '#E8C53A', T: '#9A68C9', S: '#5DB55A',
  Z: '#D9534F', L: '#E8893A', J: '#4A78D0',
  jama: '#7B8794',
};

const { authReady, db } = RoomkRTDB.initFirebase(firebase);
const DB_PREFIX = 'sutonblock_rooms';
const SESSION_KEY = 'sutonblock_session';
const ORPHAN_TTL_MS = 2 * 60 * 1000;
const PRESENCE_RETRY_MS = 3000;
const TX_RETRY_MAX = 3;
const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/;
const STATUS = { WAITING: 'waiting', PLAY: 'play', RESULT: 'result' };
const DEFAULT_TITLE = document.title;
// mode: 'lines' = 消した段の数をくらべる / 'battle' = 対戦。full（対戦だけ）: 'out' = その人はここまで / 'clear' = からにしてつづける
const DEFAULT_SETTINGS = { mode: 'lines', full: 'out', time: 180, speed: 'slow', jama: false, speedUp: true, pick: false };

const state = {
  role: null,          // 'host' | 'guest' | 'spectator'（みんなにみせる画面）| 'solo'（ひとり）
  nickname: null,
  roomCode: null,
  roomRef: null,
  room: null,
  joinedAt: null,
  currentScreen: null,
  timerInterval: null,
  orphanTimer: null,
  connectedRef: null,
  connectedCallback: null,
  roomCallback: null,
  isConnected: false,
  presenceDirty: false,
  presenceAt: 0,
  leaving: false,
  busy: false,
  watchTimer: null,
  // 端末の中だけで持つ状態
  solo: { mode: 'free', speed: 'slow', time: 0, onFull: 'clear' },
  game: null,          // いまの盤（engine）
  cpu: null,           // CPUと対戦のときの CPU（盤・来るじゃま・送った数・つぎに置く所）
  run: null,           // あそんでいる回（時計・着地の待ち・来るじゃま）
  playRound: null,     // ルームで、いまあそんでいる回の id
  playSeed: null,      // その回の種（変わったら作りなおす）
  jamaSeen: new Set(), // 受けとったじゃま（消す前に二重に数えない）
  jamaTo: null,        // じゃまを送る相手として自分で選んだ人（null はいつもの相手: 送ってきた人か、並びのつぎの人）
  backFrom: null,      // この回で最後に自分へじゃまを送ってきた人（いつもの送る相手。2026-11-13 フィードバック）
  spectating: false,   // 対戦の「ここまで」のあと、のこっている人の盤をならべて見ているか
  finishing: false,
};
const $ = (id) => document.getElementById(id);

/* ── 効果音（はじめは切。この端末だけで鳴る。2026-11-09 フィードバックボードの要望でオーナーが決めた） ──
   2026-11-11 フィードバックボードの「回したとき・ブロックが送られてきたときなどの音を」で、鳴る所を増やした:
   動かす・回す・とっておく・置く・すとん・段を消す（れんぞくで高くなる）・回し入れ・全部消えた・じゃまを送った・
   じゃまが来た・じゃまが盤に入った・カウントダウン・時間になった。
   いっぱい・ここまで・からにしたときは鳴らさない（失敗の音は作らない）。
   音は sfx/{名前}.mp3（SFX_FILES にある名前だけ読む。「入」にした端末だけ）。読めていない音は Web Audio の合成音（SYNTH） */
const SFX_KEY = 'sutonblock:sfx';
const sfx = { on: false, ac: null, out: null, noise: null, buf: {}, loading: false };
try { sfx.on = localStorage.getItem(SFX_KEY) === '1'; } catch (e) { /* 使えなければ切のまま */ }
const SFX_GAIN = 0.25;
// sfx/ に置いた音（ElevenLabs で作った。作り方は scripts/suton-block/sfx.py）と、それぞれの大きさ。ファイルを変えたら SFX_VER を上げる
// ding は段を消した音の素材（1音）。段の数だけ、高さを変えて重ねる
const SFX_FILES = {
  move: 0.35, rotate: 0.5, hold: 0.6, place: 0.6, drop: 0.8, ding: 0.8, allclear: 0.7,
  spin: 0.7, send: 0.5, jamain: 0.9, jamaup: 0.7, finish: 0.8, count: 0.7, go: 0.7,
};
const SFX_VER = '20261111f';
// 段を消した音で重ねる ding の数と、それぞれの高さ（ド・ミ・ソ・上のド）
const SFX_DINGS = { line1: 1, line2: 2, line3: 3, line4: 4, allclear: 4 };
const DING_RATES = [1, 1.26, 1.498, 2];

function syncSfxInputs() {
  ['soloSfx', 'roomSfx'].forEach((name) => {
    const el = document.querySelector('input[name="' + name + '"][value="' + (sfx.on ? 'on' : 'off') + '"]');
    if (el) el.checked = true;
  });
}

// 音のファイルは、入にした端末だけが読む（切の人は通信しない）
function loadSamples() {
  if (sfx.loading || !sfx.ac) return;
  sfx.loading = true;
  Object.keys(SFX_FILES).forEach((name) => {
    fetch('sfx/' + name + '.mp3?v=' + SFX_VER)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => sfx.ac.decodeAudioData(data))
      .then((buf) => { sfx.buf[name] = buf; })
      .catch(() => { /* 読めなければ合成音のまま */ });
  });
}

function ensureAudio() {
  if (!sfx.on) return;
  try {
    if (!sfx.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      sfx.ac = new AC({ latencyHint: 'interactive' });
      sfx.out = sfx.ac.createGain();
      sfx.out.gain.value = SFX_GAIN;
      sfx.out.connect(sfx.ac.destination);
      loadSamples();
    }
    if (sfx.ac.state !== 'running') sfx.ac.resume().catch(() => {});
  } catch (e) { /* 鳴らせなくても遊べる */ }
}

// 短くやわらかい音を1つ（when は今からの秒。to があれば、その高さへすべらせる）
function tone(freq, when, level, decay, type = 'sine', to = 0) {
  const ac = sfx.ac;
  const t = ac.currentTime + when;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.value = freq;
  if (to) {
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + decay);
  }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g).connect(sfx.out);
  o.start(t);
  o.stop(t + decay + 0.02);
}

// ざらっとした音を1つ（置いた手ざわり・送る風の音に使う。from から to へ、通す高さをすべらせる）
function hiss(when, level, decay, kind, from, to = 0) {
  const ac = sfx.ac;
  if (!sfx.noise) {
    sfx.noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = sfx.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + when;
  const src = ac.createBufferSource();
  const f = ac.createBiquadFilter();
  const g = ac.createGain();
  src.buffer = sfx.noise;
  f.type = kind;
  f.frequency.setValueAtTime(from, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + decay);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(f).connect(g).connect(sfx.out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + decay + 0.02);
}

// 段を消した音: 段の数だけ上がる音（1オクターブ上を薄く重ねる）。rate はれんぞくで上げる高さ
const SFX_NOTES = [523, 659, 784, 1047];
function chime(n, rate, sparkle = false) {
  for (let i = 0; i < n; i++) {
    tone(SFX_NOTES[i] * rate, i * 0.07, 0.5, 0.16);
    tone(SFX_NOTES[i] * 2 * rate, i * 0.07, 0.1, 0.1, 'triangle');
  }
  if (sparkle) {
    tone(1319 * rate, n * 0.07, 0.3, 0.3);
    tone(1568 * rate, n * 0.07 + 0.07, 0.3, 0.4);
  }
}

// 合成音（ファイルが読めていない音はこれで鳴る）。失敗の音は作らない
const SYNTH = {
  move: () => tone(660, 0, 0.1, 0.03, 'triangle'),
  rotate: () => tone(740, 0, 0.2, 0.06, 'triangle', 1100),
  hold: () => { tone(392, 0, 0.22, 0.07, 'triangle'); tone(587, 0.06, 0.22, 0.1, 'triangle'); },
  place: () => tone(196, 0, 0.35, 0.07),
  drop: () => { tone(196, 0, 0.5, 0.11, 'sine', 90); hiss(0, 0.25, 0.06, 'lowpass', 900, 200); },
  line1: (rate) => chime(1, rate),
  line2: (rate) => chime(2, rate),
  line3: (rate) => chime(3, rate),
  line4: (rate) => chime(4, rate),
  allclear: (rate) => chime(4, rate, true),
  spin: (rate) => { tone(988 * rate, 0, 0.3, 0.09, 'triangle', 1480 * rate); tone(1480 * rate, 0.08, 0.3, 0.2); },
  send: () => hiss(0, 0.3, 0.2, 'bandpass', 500, 2600),
  jamain: () => { tone(147, 0, 0.4, 0.12, 'triangle'); tone(110, 0.1, 0.4, 0.16, 'triangle'); },
  jamaup: () => { tone(82, 0, 0.5, 0.22, 'sine', 55); hiss(0, 0.3, 0.2, 'lowpass', 500, 120); },
  count: () => tone(440, 0, 0.35, 0.12),
  go: () => { tone(880, 0, 0.4, 0.3); tone(1760, 0, 0.08, 0.2, 'triangle'); },
  finish: () => { tone(784, 0, 0.35, 0.2); tone(659, 0.14, 0.35, 0.2); tone(1047, 0.28, 0.4, 0.45); },
};

// れんぞくで上げる高さ（1回ごとに半音。1オクターブまで）
const SFX_COMBO_MAX = 12;
const comboRate = (combo) => Math.pow(2, Math.min(SFX_COMBO_MAX, Math.max(0, combo || 0)) / 12);

// 読みこんだ音のファイルを1つ鳴らす
function playBuf(name, rate, when) {
  const src = sfx.ac.createBufferSource();
  const g = sfx.ac.createGain();
  src.buffer = sfx.buf[name];
  src.playbackRate.value = rate;
  g.gain.value = SFX_FILES[name] || 1;
  src.connect(g).connect(sfx.out);
  src.start(sfx.ac.currentTime + when);
}

// 音を1つ鳴らす（name は SYNTH の名前。when は今からの秒）。ファイルが読めていればファイルで、なければ合成音で
function playSfx(name, rate = 1, when = 0) {
  if (!sfx.on || !sfx.ac || sfx.ac.state !== 'running' || !SYNTH[name]) return;
  const dings = SFX_DINGS[name];
  if (dings && sfx.buf.ding) {
    for (let i = 0; i < dings; i++) playBuf('ding', rate * DING_RATES[i], when + i * 0.07);
    if (name === 'allclear' && sfx.buf.allclear) playBuf('allclear', 1, when + 0.2);
    return;
  }
  if (!dings && sfx.buf[name]) { playBuf(name, rate, when); return; }
  if (when) setTimeout(() => { if (sfx.on && sfx.ac.state === 'running') SYNTH[name](rate); }, when * 1000);
  else SYNTH[name](rate);
}

// 置いたとき: 段を消したら消した段の数の音（れんぞくで高く）、消さなければ置いた音（すとんは重い音）
function lockSfx(res) {
  if (!res.lines) { playSfx(res.dist !== undefined ? 'drop' : 'place'); return; }
  const rate = comboRate(res.combo);
  playSfx(res.allClear ? 'allclear' : 'line' + Math.min(4, res.lines), rate);
  if (res.spin === 'spin' && !res.allClear) playSfx('spin', rate, 0.05);
}

function setSfx(on) {
  sfx.on = on;
  try { localStorage.setItem(SFX_KEY, on ? '1' : '0'); } catch (e) { /* 残せなくてもよい */ }
  syncSfxInputs();
  if (on) {
    ensureAudio();
    // 入にしたら、どんな音か1回だけ聞かせる
    setTimeout(() => playSfx('line2'), 60);
  }
}

/* ── 音楽（はじめは切。この端末だけで鳴る。2026-11-12 「ゲーム中のプレイ音楽がほしい」の意見でオーナーが決めた） ──
   あそんでいる間（カウントダウンのあと〜おわるまで）だけ流す。とめている間・あそびかたを開いている間・画面が裏のときは止める。
   音は bgm/play.mp3（ElevenLabs で作った。作り方は scripts/suton-block/bgm.py）。「入」にした端末だけが読む。
   メモリを使いすぎないように、<audio> で流しながら鳴らす（Web Audio で全部を広げると 78秒で30MBほどになる）。
   「切」にしたら <audio> を手放す。大きさはファイルの中で小さくしてある（iOS は <audio> の音量を変えられない） */
const BGM_KEY = 'sutonblock:bgm';
const BGM_VER = '20261112b';
// want: いま流したいか（null はまだ決めていない）。unlocked: 押した操作の中で1回 play() できたか（Safari はこれがないと、あとから流せない）
const bgm = { on: false, el: null, want: null, unlocked: false, unlocking: false, blocked: false };
try { bgm.on = localStorage.getItem(BGM_KEY) === '1'; } catch (e) { /* 使えなければ切のまま */ }

function syncBgmInputs() {
  ['soloBgm', 'roomBgm'].forEach((name) => {
    const el = document.querySelector('input[name="' + name + '"][value="' + (bgm.on ? 'on' : 'off') + '"]');
    if (el) el.checked = true;
  });
}

function bgmWanted() {
  const R = state.run;
  return bgm.on && !!R && !R.done && !R.paused && state.currentScreen === 'play'
    && !$('screen-play').inert && !document.hidden && nowOf() >= R.startAt;
}

function bgmEl() {
  if (!bgm.el) {
    const el = new Audio();
    el.preload = 'none';
    el.loop = true;
    el.src = 'bgm/play.mp3?v=' + BGM_VER;
    bgm.el = el;
  }
  return bgm.el;
}

// 流したいかが変わったときだけ、流す・止める（tick から毎回よぶ）
function syncBgm() {
  if (!bgm.on) return;
  const want = bgmWanted();
  if (want === bgm.want || (want && bgm.blocked)) return;
  bgm.want = want;
  // 音を出さずに play() している間（unlockBgm）は、そちらが終わったときに止める
  if (!want) { if (bgm.el && !bgm.unlocking) bgm.el.pause(); return; }
  const el = bgmEl();
  el.muted = false;
  const p = el.play();
  if (p) p.then(() => { bgm.unlocked = true; }).catch((e) => {
    // まだ何も押していない端末では流せない。つぎに押したとき（unlockBgm）にやり直す
    if (e && e.name === 'NotAllowedError') { bgm.blocked = true; bgm.want = null; }
  });
}

// 押した操作の中で1回 play() しておく（ルームでは、回がはじまるのがホストの操作なので、自分が押していない時に流しはじめることになる）
function unlockBgm() {
  if (!bgm.on || bgm.unlocked) return;
  if (bgm.blocked) { bgm.blocked = false; syncBgm(); }
  if (bgm.unlocked || bgmWanted()) return;
  const el = bgmEl();
  bgm.unlocked = true;
  bgm.unlocking = true;
  el.muted = true;
  const p = el.play();
  const done = () => {
    if (bgm.el !== el) return;
    bgm.unlocking = false;
    if (!bgm.want) { el.pause(); try { el.currentTime = 0; } catch (e) { /* まだ読めていない */ } }
    el.muted = false;
  };
  if (p) p.then(done).catch(() => { if (bgm.el === el) { bgm.unlocking = false; el.muted = false; bgm.unlocked = false; } });
  else done();
}

// 回のはじめは、曲の頭から
function rewindBgm() {
  if (!bgm.el || !bgm.el.paused) return;
  try { bgm.el.currentTime = 0; } catch (e) { /* まだ読めていない */ }
}

function setBgm(on) {
  bgm.on = on;
  try { localStorage.setItem(BGM_KEY, on ? '1' : '0'); } catch (e) { /* 残せなくてもよい */ }
  syncBgmInputs();
  if (on) { unlockBgm(); return; }
  // 切にしたら、読んだ音を手放す
  const el = bgm.el;
  bgm.el = null; bgm.want = null; bgm.unlocked = false; bgm.unlocking = false; bgm.blocked = false;
  if (el) { el.pause(); el.removeAttribute('src'); el.load(); }
}

/* ── 共通 ── */
function showScreen(id) {
  // キーを変えている間に回がはじまったときなどは、ダイアログを閉じる
  const kd = $('keysDialog');
  if (kd && kd.open) kd.close();
  document.querySelectorAll('.sb-screen').forEach((node) => node.classList.remove('active'));
  $('screen-' + id).classList.add('active');
  state.currentScreen = id;
  // ルームのバーは待合室と結果だけ（あそんでいる間は、盤を大きく出すため）
  const inRoom = !!state.roomRef && (id === 'waiting' || id === 'result');
  $('appBar').hidden = !inRoom;
  $('roomBar').hidden = !inRoom;
  syncPlayingFabs();
  window.scrollTo(0, 0);
}

// あそんでいる間は、共通の「？」とフィードバックの丸ボタンを出さない（とめている間は出す）
function syncPlayingFabs() {
  const playing = state.currentScreen === 'play' && !(state.run && state.run.paused);
  document.documentElement.classList.toggle('sb-playing', playing);
}

function setError(id, message) {
  const node = $(id);
  node.textContent = message || '';
  node.hidden = !message;
}

function toast(message, error = true) {
  RoomkRTDB.showToast(message, error);
}

function validNickname(value) {
  if (!value) return '名前を入れてね';
  if (value.length > 8) return '名前は8文字までだよ';
  if (/[.#$/[\]\u0000-\u001f\u007f]/.test(value)) return '名前に使えない文字があるよ';
  return '';
}

function currentUid() {
  return firebase.auth().currentUser?.uid || null;
}

function serverTimestamp() {
  return firebase.database.ServerValue.TIMESTAMP;
}

function makeElement(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = String(value);
  return node;
}

function msIcon(name) {
  const node = makeElement('span', 'material-symbols-rounded', name);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

// 40段タイム（ひとりだけ）: 消す段の数と、はかった時間の出し方（0:12.3）
const SPRINT_LINES = 40;
// ひとりであそぶの「CPUと対戦」（2026-12-14 フィードバックボード）。ms は1つ置くまでの時間。
// miss（いちばんよい所をやめる割合）・spread（そのとき上から何番目までにするか）・hold（とっておくを使うか）は engine の cpuPlan へ。
// depth は、型を使う打ち方のとき何こ先まで読むか（型を使う打ち方は、どの強さも、とっておくを使う）
const CPU_LEVELS = {
  weak: { label: 'よわい', ms: 1500, miss: 0.3, spread: 3, hold: false, depth: 1 },
  normal: { label: 'ふつう', ms: 900, miss: 0.12, spread: 3, hold: false, depth: 2 },
  strong: { label: 'つよい', ms: 500, miss: 0, spread: 1, hold: true, depth: 2 },
};
// CPU の打ち方（2026-12-16 フィードバック「平積みで消すだけで面白みがない・型を使った攻撃も」）。engine の cpuPlan の style。
// wells は、あけておく列の候補（はじめるときに1つ選ぶ。れんぞくは 0 = 左の4列・9 = 右の4列）
const CPU_STYLES = {
  flat: { label: '平積み' },
  four: { label: '4段ねらい', wells: [0, 9] },
  tspin: { label: '回し入れ', wells: [2, 3, 6, 7] },
  ren: { label: 'れんぞく', wells: [0, 9] },
  auto: { label: 'おまかせ', wells: [0] }, // 置くたびに、盤のようすから打ち方と、あける列を決める（engine の autoPick）
};
const CPU_TECH_MS = 1400; // CPU の盤の下に、大技・れんぞくの一言を出しておく時間
const CPU_NAME = 'CPU'; // ほかの人の盤の欄で、じゃまが飛んでいく先の名前（data-name）
const CPU_COUNTDOWN_MS = 3000;
function sprintText(ms) {
  const t = Math.floor(Math.max(0, ms) / 100);
  const sec = Math.floor(t / 10);
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') + '.' + (t % 10);
}

function clockText(ms) {
  const sec = Math.ceil(Math.max(0, ms) / 1000);
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

// 時間「なし」（0）は、対戦で「ここまで」のときだけ選べる
function timeOf(value, mode, full) {
  const t = Number(value);
  return ROOM_TIMES.includes(t) || (t === 0 && mode === 'battle' && full === 'out') ? t : DEFAULT_SETTINGS.time;
}

function settingsOf(room) {
  const s = room?.settings || {};
  const mode = s.mode === 'battle' ? 'battle' : 'lines';
  const full = s.full === 'clear' ? 'clear' : 'out';
  return {
    mode,
    full,
    time: timeOf(s.time, mode, full),
    speed: SPEED[s.speed] ? s.speed : DEFAULT_SETTINGS.speed,
    jama: s.jama === true,
    speedUp: s.speedUp !== false, // のこりがへったら速くするか（持たないルームは速くする）
    pick: s.pick === true, // じゃまを送る相手を押して選べるか（2026-12-15。持たないルームは選べない）
  };
}

function settingsText(s) {
  const time = s.time ? Math.round(s.time / 60) + '分' : '時間なし';
  if (s.mode === 'battle') return '対戦・' + (s.full === 'out' ? 'いっぱいでここまで' : 'からにしてつづける') + '・' + time + '・' + SPEED_LABEL[s.speed] + (s.full === 'out' && !s.speedUp ? '・速さはそのまま' : '') + (s.pick ? '・送る相手を選べる' : '');
  return '段の数をくらべる・' + time + '・' + SPEED_LABEL[s.speed] + '・じゃま' + (s.jama ? 'あり' + (s.pick ? '・送る相手を選べる' : '') : 'なし');
}

function byJoined(entries) {
  return entries.sort((a, b) => (Number(a[1]?.joinedAt) || 0) - (Number(b[1]?.joinedAt) || 0));
}

function memberNames(room) {
  return byJoined(Object.entries(room?.players || {})).map(([name]) => name);
}

function guestNames(room) {
  return memberNames(room).filter((name) => name !== room.host);
}

// その回（あそんでいる途中・結果）の人か。「もう一回」で回の記録を消すまでは、その回の人として扱う
function inRoundOf(room, name) {
  const R = room.status === STATUS.PLAY || room.status === STATUS.RESULT ? roundOf(room) : null;
  return !!R && R.players.includes(name);
}

// ゲストの人数。その回の人は、切れて在室から消えていても戻ってくるので数に入れる
function guestCount(room) {
  const names = new Set(guestNames(room));
  const R = room.status === STATUS.PLAY || room.status === STATUS.RESULT ? roundOf(room) : null;
  if (R) R.players.forEach((name) => { if (name !== room.host) names.add(name); });
  return names.size;
}

// あそんでいる回。壊れた値は null
function roundOf(room) {
  const r = room?.round;
  if (!r || typeof r !== 'object' || !Number(r.id) || !Number(r.startedAt)) return null;
  const players = Array.isArray(r.players) ? r.players.filter((x) => typeof x === 'string') : [];
  const mode = r.mode === 'battle' ? 'battle' : 'lines';
  const full = r.full === 'clear' ? 'clear' : 'out';
  return {
    id: Number(r.id),
    seed: Number(r.seed) >>> 0,
    startedAt: Number(r.startedAt),
    mode,
    full,
    time: timeOf(r.time, mode, full),
    speed: SPEED[r.speed] ? r.speed : DEFAULT_SETTINGS.speed,
    jama: r.jama === true || mode === 'battle',
    speedUp: r.speedUp !== false,
    pick: r.pick === true,
    players,
    endedAt: Number(r.endedAt) || null,
  };
}

const isBattle = (R) => R?.mode === 'battle';
// 対戦で、いっぱいになったらその人はここまで（盤をからにしない）
const isOutMode = (R) => isBattle(R) && R.full === 'out';

function playStartOf(R) {
  return R.startedAt + COUNTDOWN_MS;
}

function endOf(R) {
  const end = playStartOf(R) + (R.time || NO_TIME_CAP_S) * 1000;
  return R.endedAt ? Math.min(end, R.endedAt) : end;
}

function boardOf(room, R, name) {
  const b = room?.boards?.[name];
  return b && Number(b.round) === R.id ? b : null;
}

function isOut(room, R, name) {
  return boardOf(room, R, name)?.out === true;
}

// いまいないか（退出した・通信が切れている。この2つは区別できない）。ホストは切れても在室に残るので、hostConnected で見る
function isAway(room, name) {
  return name === room?.host ? room.hostConnected === false : !room?.players?.[name];
}

// 対戦の「ここまで」で、のこりが1人（ひとりであそぶ回は0人）になった時刻。まだなら null
function battleOverAt(room, R) {
  if (!isOutMode(R)) return null;
  const alive = R.players.filter((name) => !isOut(room, R, name)).length;
  if (alive > (R.players.length >= 2 ? 1 : 0)) return null;
  return Math.max(0, ...R.players.map((name) => Number(boardOf(room, R, name)?.outAt) || 0));
}

// 対戦の「ここまで」で、のこった人の数から落ちる速さの段階を決める（3人いじょうではじめた回だけ）。
// のこりが2人なら2、はじめた人数の半分（はんぱは切り上げ）いかなら1、それ以外は0。盤の out から数えるので、どの端末も同じになる
function speedUpStage(room, R) {
  if (!isOutMode(R) || !R.speedUp || R.players.length < 3) return 0;
  const alive = R.players.filter((name) => !isOut(room, R, name)).length;
  if (alive === 2) return 2;
  if (alive > 2 && alive <= Math.ceil(R.players.length / 2)) return 1;
  return 0;
}

// ホストが切れたルームの期限。ふだんは切れてから2分。あそんでいる回は、時間で結果が出て2分たつまで、
// 結果は出てから2分たつまでのばす（ホストが切れていても、あそぶ人だけで回をおえて結果を見られるように）
function expiryAt(room) {
  const at = RoomkRTDB.getHostDisconnectedAt(room);
  if (room?.hostConnected !== false || at == null) return null;
  let until = at + ORPHAN_TTL_MS;
  const R = roundOf(room);
  if (room.status === STATUS.PLAY && R) until = Math.max(until, endOf(R) + FINISH_BACKUP_MS + ORPHAN_TTL_MS);
  if (room.status === STATUS.RESULT && Number(room.result?.at)) until = Math.max(until, Number(room.result.at) + ORPHAN_TTL_MS);
  return until;
}

function isExpired(room) {
  // status を持たない room は、削除後に onDisconnect が発火して再生成されたゴースト
  if (!!room && !room.status) return true;
  const until = expiryAt(room);
  return until != null && RoomkRTDB.now() >= until;
}

async function removeExpired(ref, fallback) {
  try {
    // 手元には反映しない（applyLocally:false）。消えたルームを古い値で表示し直さないため
    await ref.transaction((room) => {
      const current = room || fallback;
      return current && isExpired(current) ? null : undefined;
    }, undefined, false);
  } catch (error) {
    console.warn('[suton-block] expired room cleanup failed', error);
  }
}

// transaction の最初の計算が空のキャッシュで走らないよう、先に値を購読しておく
function warmRoomCache(ref) {
  return new Promise((resolve, reject) => {
    const callback = (snap) => {
      resolve({ snap, release: () => ref.off('value', callback) });
    };
    ref.on('value', callback, reject);
  });
}

// 送信後に通信が切れて中止された transaction は、やり直す（届いていたかは中で確かめる）
async function transactRetry(ref, update) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ref.transaction(update);
    } catch (error) {
      if (error?.message !== 'disconnect' || attempt >= TX_RETRY_MAX) throw error;
    }
  }
}

async function waitAuth() {
  try {
    await authReady;
    return true;
  } catch {
    toast('うまくつながらなかったよ。ページを読み直してね');
    return false;
  }
}

/* ── 再接続の記録 ── */
function saveSession() {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      role: state.role,
      nickname: state.nickname,
      roomCode: state.roomCode,
      uid: currentUid(),
      joinedAt: state.joinedAt,
    }));
  } catch {
    // 保存できないときは、再読み込みで戻れないだけ
  }
}

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // 何もしない
  }
}

/* ── ルームへの出入り ── */
function cleanupRoom() {
  clearInterval(state.timerInterval);
  clearTimeout(state.orphanTimer);
  stopRun();
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  if (state.connectedRef && state.connectedCallback) state.connectedRef.off('value', state.connectedCallback);
  if (state.roomRef && (state.role === 'host' || state.role === 'guest')) RoomkRTDB.cancelRoomOnDisconnect(state.roomRef);
  clearTimeout(state.watchTimer);
  Object.assign(state, {
    role: null,
    nickname: null,
    roomCode: null,
    roomRef: null,
    room: null,
    joinedAt: null,
    timerInterval: null,
    orphanTimer: null,
    connectedRef: null,
    connectedCallback: null,
    roomCallback: null,
    isConnected: false,
    presenceDirty: false,
    presenceAt: 0,
    leaving: false,
    watchTimer: null,
    playRound: null,
    playSeed: null,
    finishing: false,
    spectating: false,
  });
  state.jamaSeen.clear();
  clearSession();
  $('hostOffOverlay').hidden = true;
  $('playHostOff').hidden = true;
  $('watchHostOff').hidden = true;
  $('btnOpenWatch').hidden = true;
  $('barMe').hidden = true;
  $('barMe').textContent = '';
}

function leaveLocally(message, isError = true) {
  cleanupRoom();
  showScreen('top');
  if (message) toast(message, isError);
}

function connectToRoom(role, nickname, code, ref, joinedAt) {
  // 念のため、前のルームの購読・タイマーが残っていたら片付けてからつなぐ
  if (state.roomRef) cleanupRoom();
  state.role = role;
  state.nickname = nickname;
  state.roomCode = code;
  state.roomRef = ref;
  state.joinedAt = Number(joinedAt) || RoomkRTDB.now();
  $('roomCodeLabel').textContent = code;
  $('btnLeave').textContent = role === 'host' ? 'ルームを閉じる' : '退出する';
  $('btnOpenWatch').hidden = role !== 'host';
  $('hostOffText').textContent = 'しばらく待っても戻らないときは退出してね。';
  $('btnOverlayLeave').textContent = '退出する';
  saveSession();
  // 参加用のリンク（?room=コード）でひらいたときは、つないだあとにコードをアドレスから外す
  if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);

  state.roomCallback = (snap) => {
    // 自分で退出・ルームを閉じている途中の変化は、退出処理の側で片付ける
    if (state.roomRef !== ref || state.leaving) return;
    if (!snap.exists()) {
      leaveLocally('ルームが閉じられたよ', false);
      return;
    }
    const room = snap.val();
    if (isExpired(room)) {
      removeExpired(ref, room);
      leaveLocally('このルームは終わったみたい');
      return;
    }
    state.room = room;
    handleRoom(room);
  };
  ref.on('value', state.roomCallback, (error) => {
    console.warn('[suton-block] room listener failed', error);
    toast('ルームの読み込みに失敗しました');
  });

  state.connectedRef = db.ref('.info/connected');
  state.connectedCallback = (snap) => {
    state.isConnected = snap.val() === true;
    if (state.isConnected && state.roomRef === ref) {
      state.presenceDirty = true;
      ensurePresence(true);
    }
  };
  state.connectedRef.on('value', state.connectedCallback);
  state.timerInterval = setInterval(tickRoom, 500);
}

function tickRoom() {
  const room = state.room;
  if (!room) return;
  if (needsPresence(room)) ensurePresence();
  maybeFinishRound(room);
  if (state.currentScreen === 'watch') updateWatchTimer();
}

// 接続中なのに、ルームの上では切断・不在になっている
function needsPresence(room) {
  if (state.role === 'host') return room.hostConnected === false;
  if (state.role === 'guest') return !room.players?.[state.nickname];
  return false;
}

// 接続のたびに切断時の予約を張り直し、自分の在室を確かめる。
// 古い接続の切断予約が遅れて発火した場合も、ここで在室に戻す
async function ensurePresence(force = false) {
  const ref = state.roomRef;
  if (!ref || state.leaving || !state.isConnected || !state.room) return;
  if (!force && Date.now() - state.presenceAt < PRESENCE_RETRY_MS) return;
  state.presenceDirty = false;
  state.presenceAt = Date.now();
  const role = state.role;
  const nickname = state.nickname;
  const joinedAt = state.joinedAt;
  const uid = currentUid();
  try {
    if (role === 'host') {
      await ref.onDisconnect().update({
        hostConnected: false,
        hostDisconnectedAt: serverTimestamp(),
      });
      await ref.transaction((room) => {
        if (!room || room.hostUid !== uid || isExpired(room)) return;
        if (room.hostConnected === true && room.hostDisconnectedAt == null) return;
        return { ...room, hostConnected: true, hostDisconnectedAt: null };
      });
    } else if (role === 'guest') {
      await ref.child('players/' + nickname).onDisconnect().remove();
      let full = false;
      let taken = false;
      await ref.transaction((room) => {
        full = false;
        taken = false;
        if (!room || isExpired(room) || room.players?.[nickname]) return;
        if (nickname === room.host) {
          taken = true;
          return;
        }
        // 戻るときは参加したときの順番のまま。その回の人は人数の上限を見ない
        if (!inRoundOf(room, nickname) && guestCount(room) >= MAX_GUESTS) {
          full = true;
          return;
        }
        return {
          ...room,
          players: {
            ...(room.players || {}),
            [nickname]: { isHost: false, uid, joinedAt },
          },
        };
      });
      if ((full || taken) && state.roomRef === ref && !state.leaving) {
        await RoomkRTDB.cancelRoomOnDisconnect(ref);
        leaveLocally(full ? 'このルームはいっぱいだよ' : '同じ名前の人がいるので、ルームから外れました。名前を変えて入りなおしてね');
      }
    }
  } catch (error) {
    console.warn('[suton-block] presence recovery failed', error);
    // 定期的な確認の失敗は通知しない（接続し直したときだけ知らせる）
    if (force) toast('再接続に失敗しました。ページを読み直してね');
  }
}

async function createRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('hostName').value.trim();
  const error = validNickname(nickname);
  if (error) {
    setError('createError', error);
    return;
  }
  setError('createError', '');
  // 認証待ちの間の二度押しでルームが2つできないよう、待つ前にロックする
  state.busy = true;
  $('btnCreateRoom').disabled = true;
  try {
    if (!await waitAuth()) return;
    const uid = currentUid();
    const joinedAt = RoomkRTDB.now();
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = RoomkRTDB.generateRoomCode();
      const ref = db.ref(DB_PREFIX + '/' + code);
      const result = await transactRetry(ref, (room) => {
        // やり直しのとき、前の送信で自分が作ったルームが届いていたら、そのまま使う
        if (room) return room.hostUid === uid && room.players?.[nickname]?.joinedAt === joinedAt ? room : undefined;
        return {
          status: STATUS.WAITING,
          host: nickname,
          hostUid: uid,
          hostConnected: true,
          hostDisconnectedAt: null,
          createdAt: serverTimestamp(),
          lastRoundId: 0,
          hostPlays: true,
          settings: { ...DEFAULT_SETTINGS },
          players: {
            [nickname]: { isHost: true, uid, joinedAt },
          },
        };
      });
      if (result.committed) {
        window.RoomkStats?.count('room-create');
        connectToRoom('host', nickname, code, ref, joinedAt);
        return;
      }
    }
    setError('createError', 'ルームを作れませんでした。もう一度ためしてね');
  } catch (err) {
    console.warn('[suton-block] create failed', err);
    setError('createError', '接続できませんでした。もう一度ためしてね');
  } finally {
    state.busy = false;
    $('btnCreateRoom').disabled = false;
  }
}

// ルームコード: 日本語入力のまま打った全角の英数字は半角に、小文字は大文字にそろえて読む。
// 入力欄は打っている間に書き換えない（変換中に書き換えると文字が重なり、ローマ字が入らなくなる）
function normalizeRoomCode(raw) {
  return String(raw || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}
// ひらがななど半角にできない文字が残ったら、日本語入力の切り替え方を案内する
function roomCodeImeError(code) {
  return /[^\x00-\x7F]/.test(code)
    ? 'ルームコードはアルファベットと数字で入れてね。ひらがなになるときは、キーボードを英字に切り替えてね（「半角/全角」キー、Macは「英数」キー）'
    : '';
}

async function joinRoom() {
  if (state.busy || state.roomRef) return;
  const nickname = $('guestName').value.trim();
  const code = normalizeRoomCode($('joinCode').value);
  const error = validNickname(nickname);
  if (error) {
    setError('joinError', error);
    return;
  }
  const imeError = roomCodeImeError(code);
  if (imeError) {
    setError('joinError', imeError);
    return;
  }
  if (!ROOM_CODE_PATTERN.test(code)) {
    setError('joinError', 'ルームコードは6文字で入れてね');
    return;
  }
  setError('joinError', '');
  state.busy = true;
  $('btnJoinRoom').disabled = true;
  let release = null;
  try {
    if (!await waitAuth()) return;
    const ref = db.ref(DB_PREFIX + '/' + code);
    const warm = await warmRoomCache(ref);
    release = warm.release;
    const initial = warm.snap.val();
    if (!initial) {
      setError('joinError', 'ルームが見つからないよ。コードを確かめてね');
      return;
    }
    if (isExpired(initial)) {
      await removeExpired(ref, initial);
      setError('joinError', 'このルームは終わったみたい');
      return;
    }
    const uid = currentUid();
    const joinedAt = RoomkRTDB.now();
    let reason = '';
    let rejoinAt = null;
    const result = await transactRetry(ref, (room) => {
      reason = '';
      rejoinAt = null;
      if (!room) { reason = '見つからない'; return; }
      if (isExpired(room)) { reason = '終了'; return; }
      // 送信後の切断のやり直しで、この参加の書き込みがもう届いていたら、そのまま使う。
      // 同じ名前の在室が残っていれば、同じ匿名ID（同じブラウザの別のタブ）でも入れない（同じ盤を2つの画面で動かさない）
      const stale = room.players?.[nickname];
      const mine = !!stale && !stale.isHost && stale.uid === uid && Number(stale.joinedAt) === joinedAt;
      if (nickname === room.host || (stale && !mine)) {
        reason = '名前';
        return;
      }
      // その回（あそんでいる途中・結果）の人の名前は、その人（同じ匿名ID）が戻るときだけ使える
      const inRound = inRoundOf(room, nickname);
      if (inRound && !mine && room.roundUids?.[nickname] && room.roundUids[nickname] !== uid) {
        reason = '名前';
        return;
      }
      if (mine) rejoinAt = Number(stale.joinedAt) || joinedAt;
      else if (!inRound && guestCount(room) >= MAX_GUESTS) { reason = '満員'; return; }
      return {
        ...room,
        players: {
          ...(room.players || {}),
          [nickname]: { isHost: false, uid, joinedAt: rejoinAt || joinedAt },
        },
      };
    });
    if (!result.committed) {
      const messages = {
        '見つからない': 'ルームが見つからないよ。コードを確かめてね',
        '終了': 'このルームは終わったみたい',
        '名前': 'その名前は使われているよ。少し変えてみてね',
        '満員': 'このルームはいっぱいだよ',
      };
      setError('joinError', messages[reason] || '参加できませんでした。もう一度ためしてね');
      return;
    }
    connectToRoom('guest', nickname, code, ref, rejoinAt || joinedAt);
  } catch (err) {
    console.warn('[suton-block] join failed', err);
    setError('joinError', '接続できませんでした。もう一度ためしてね');
  } finally {
    release?.();
    state.busy = false;
    $('btnJoinRoom').disabled = false;
  }
}

async function tryReconnect() {
  const saved = loadSession();
  if (!saved || !saved.roomCode || !saved.nickname || !saved.role) return false;
  if (!ROOM_CODE_PATTERN.test(saved.roomCode) || validNickname(saved.nickname)) return false;
  if (state.busy || state.roomRef) return false;
  // 復帰の途中で「ルームを作る／参加する」が重ならないようにする
  state.busy = true;
  const tops = ['btnGoCreate', 'btnGoJoin', 'btnGoSolo', 'btnGoWatch'];
  tops.forEach((id) => { $(id).disabled = true; });
  let release = null;
  try {
    if (!await waitAuth()) return false;
    const uid = currentUid();
    if (!uid || uid !== saved.uid) return false;
    const ref = db.ref(DB_PREFIX + '/' + saved.roomCode);
    const warm = await warmRoomCache(ref);
    release = warm.release;
    const room = warm.snap.val();
    if (!room) return false;
    if (isExpired(room)) {
      await removeExpired(ref, room);
      return false;
    }
    let joinedAt = Number(saved.joinedAt) || null;
    if (saved.role === 'host') {
      if (room.host !== saved.nickname || room.hostUid !== uid) return false;
      joinedAt = Number(room.players?.[saved.nickname]?.joinedAt) || joinedAt;
    } else if (saved.role === 'guest') {
      if (saved.nickname === room.host) return false;
      const player = room.players?.[saved.nickname];
      if (player && (player.isHost || player.uid !== uid)) return false;
      if (room.roundUids?.[saved.nickname] && room.roundUids[saved.nickname] !== uid) return false;
      if (player) joinedAt = Number(player.joinedAt) || joinedAt;
    } else {
      return false;
    }
    if (state.roomRef) return false;
    connectToRoom(saved.role, saved.nickname, saved.roomCode, ref, joinedAt);
    return true;
  } catch (error) {
    console.warn('[suton-block] reconnect failed', error);
    return false;
  } finally {
    release?.();
    state.busy = false;
    tops.forEach((id) => { $(id).disabled = false; });
  }
}

async function leaveRoom() {
  if (state.role === 'spectator') {
    leaveWatch();
    return;
  }
  if (state.busy || !state.roomRef) return;
  const ref = state.roomRef;
  const role = state.role;
  const nickname = state.nickname;
  const uid = currentUid();
  const joinedAt = state.joinedAt;
  if (role === 'host' && !window.confirm('ルームを閉じると、参加している人の画面もトップに戻ります。閉じますか？')) return;
  if (role === 'guest' && state.run && !state.run.done && !window.confirm('ルームから出ますか？')) return;
  state.busy = true;
  state.leaving = true;
  // 退出の間に盤を送って、退出で書いた「ここまで」を上書きしないよう、先に止める（失敗したら handleRoom で続きから）
  if (role === 'guest') stopRun();
  try {
    await RoomkRTDB.cancelRoomOnDisconnect(ref);
    if (role === 'host') {
      await ref.remove();
    } else {
      // 自分の在室だけを消す。あそんでいる回の盤と段の数は残す（結果に出る）
      await ref.transaction((room) => {
        if (!room) return;
        const mine = room.players?.[nickname];
        // 手元に席がないだけのときも、サーバーの値で確かめて消す。同じ端末の別のタブで入り直した席は、参加の時刻がちがう
        if (mine && (mine.uid !== uid || (mine.joinedAt ?? joinedAt) !== joinedAt)) return;
        // 切れて在室から消えていても、その回の人なら「ここまで」は書く
        const inRound = !!mine || room.roundUids?.[nickname] === uid;
        const players = { ...(room.players || {}) };
        delete players[nickname];
        // 対戦の「ここまで」で回の途中に出たら、その人はここまでにする（のこりの人だけで決着がつくように）
        const R = room.status === STATUS.PLAY ? roundOf(room) : null;
        if (inRound && R && isOutMode(R) && R.players.includes(nickname) && !isOut(room, R, nickname)) {
          const b = boardOf(room, R, nickname) || { round: R.id, lines: 0 };
          return { ...room, players, boards: { ...(room.boards || {}), [nickname]: { ...b, out: true, outAt: RoomkRTDB.now() } } };
        }
        return { ...room, players };
      });
    }
  } catch (error) {
    console.warn('[suton-block] leave failed', error);
    toast('退出できませんでした。もう一度ためしてね');
    state.leaving = false;
    state.busy = false;
    // 退出の前に取り消した切断予約を張り直す
    ensurePresence(true);
    if (state.room) handleRoom(state.room);
    return;
  }
  state.busy = false;
  leaveLocally('');
}

/* ── みんなにみせる画面（見るだけ） ── */
async function enterWatch(code, fromForm = false) {
  // 再接続・ルーム作成・参加と同時に進めない（同じ busy で排他する）
  if (state.busy || state.roomRef) return false;
  const fail = (message) => (fromForm ? setError('watchError', message) : toast(message));
  state.busy = true;
  $('btnWatchOpen').disabled = true;
  try {
    if (!await waitAuth()) return false;
    const ref = db.ref(DB_PREFIX + '/' + code);
    const room = (await ref.get()).val();
    if (state.roomRef) return false;
    if (!room) {
      fail('ルームが見つからないよ。コードを確かめてね');
      return false;
    }
    if (isExpired(room)) {
      fail('このルームは終わったみたい');
      return false;
    }
    connectWatch(code, ref);
    // 読み直しても同じ画面に戻れるよう、アドレスに残す
    history.replaceState(null, '', location.pathname + '?watch=' + code);
    return true;
  } catch (error) {
    console.warn('[suton-block] watch failed', error);
    fail('接続できませんでした。もう一度ためしてね');
    return false;
  } finally {
    state.busy = false;
    $('btnWatchOpen').disabled = false;
  }
}

function connectWatch(code, ref) {
  state.role = 'spectator';
  // 共有するタブ・ウィンドウを選ぶときに見分けられるよう、題名と見出しを変える
  document.title = 'みんなにみせる画面 | すとんブロック | あそびのたな';
  document.body.classList.add('is-watch');
  $('watchBadge').hidden = false;
  state.roomCode = code;
  state.roomRef = ref;
  $('roomCodeLabel').textContent = code;
  $('btnLeave').textContent = 'トップへ戻る';
  $('btnOpenWatch').hidden = true;
  $('hostOffText').textContent = 'しばらく待っても戻らないときは、トップへ戻ってね。';
  $('btnOverlayLeave').textContent = 'トップへ戻る';
  state.roomCallback = (snap) => {
    if (state.roomRef !== ref) return;
    if (!snap.exists()) {
      endWatch('このルームは閉じられました');
      return;
    }
    const room = snap.val();
    if (isExpired(room)) {
      endWatch('このルームは終わりました');
      return;
    }
    state.room = room;
    updateWatchOverlay(room);
    renderRoom(room);
  };
  ref.on('value', state.roomCallback, (error) => {
    console.warn('[suton-block] watch listener failed', error);
    toast('ルームの読み込みに失敗しました');
  });
  state.timerInterval = setInterval(() => {
    if (state.currentScreen === 'watch') updateWatchTimer();
  }, 500);
}

// ホストが切断している間はオーバーレイを出し、期限切れになったら終わりの表示にする（ルームは消さない）
// あそんでいる間はオーバーレイで盤をかくさず、バーに出す（参加者の画面と同じ）
function updateWatchOverlay(room) {
  const off = room.hostConnected === false;
  const playing = room.status === STATUS.PLAY && !!roundOf(room);
  $('hostOffOverlay').hidden = !off || playing;
  $('watchHostOff').hidden = !off || !playing;
  clearTimeout(state.watchTimer);
  state.watchTimer = null;
  if (!off) return;
  const until = expiryAt(room);
  if (until == null) return;
  const ref = state.roomRef;
  const delay = Math.max(0, until - RoomkRTDB.now()) + 500;
  state.watchTimer = setTimeout(() => {
    state.watchTimer = null;
    if (state.roomRef === ref && state.room && isExpired(state.room)) endWatch('このルームは終わりました');
  }, delay);
}

// 購読とタイマーを止めて、アドレスから watch を外す（ルームには触らない）
function stopWatch() {
  clearTimeout(state.watchTimer);
  clearInterval(state.timerInterval);
  if (state.roomRef && state.roomCallback) state.roomRef.off('value', state.roomCallback);
  Object.assign(state, { role: null, roomCode: null, roomRef: null, room: null, roomCallback: null, watchTimer: null, timerInterval: null });
  $('hostOffOverlay').hidden = true;
  $('playHostOff').hidden = true;
  $('watchHostOff').hidden = true;
  document.title = DEFAULT_TITLE;
  document.body.classList.remove('is-watch');
  $('watchBadge').hidden = true;
  history.replaceState(null, '', location.pathname);
}

function endWatch(title) {
  stopWatch();
  $('watchEndTitle').textContent = title;
  showScreen('watch-end');
}

function leaveWatch() {
  stopWatch();
  showScreen('top');
}

/* ── ホストの操作 ── */
async function hostTransaction(update, failMessage, lock = true) {
  // 処理中の二度押しは何もしない（失敗の通知も出さない）
  if (state.role !== 'host' || !state.roomRef || (lock && state.busy)) return null;
  if (lock) state.busy = true;
  const uid = currentUid();
  try {
    const result = await state.roomRef.transaction((room) => {
      if (!room || room.hostUid !== uid || isExpired(room)) return;
      return update(room);
    });
    return result.committed;
  } catch (error) {
    console.warn('[suton-block] host action failed', error);
    toast(failMessage);
    return null;
  } finally {
    if (lock) state.busy = false;
  }
}

function readRoomSettings() {
  const mode = document.querySelector('input[name="roomMode"]:checked').value === 'battle' ? 'battle' : 'lines';
  const full = document.querySelector('input[name="roomFull"]:checked').value === 'clear' ? 'clear' : 'out';
  return {
    mode,
    full,
    time: timeOf(document.querySelector('input[name="roomTime"]:checked').value, mode, full),
    speed: document.querySelector('input[name="roomSpeed"]:checked').value,
    jama: document.querySelector('input[name="roomJama"]:checked').value === 'on',
    speedUp: document.querySelector('input[name="roomSpeedUp"]:checked').value !== 'off',
    pick: document.querySelector('input[name="roomPick"]:checked').value === 'on',
  };
}

// 対戦では「盤がいっぱいになったら」を出し、じゃまブロックの設定をかくす（いつもあり）。時間「なし」は「ここまで」のときだけ
function applyLobbyFields(s) {
  const battle = s.mode === 'battle';
  const noTime = battle && s.full === 'out';
  $('fsFull').hidden = !battle;
  $('fsJama').hidden = battle;
  $('fsSpeedUp').hidden = !noTime; // 「ここまで」の対戦だけ
  $('fsPick').hidden = !battle && !s.jama; // じゃまのあるときだけ
  $('modeNote').textContent = battle
    ? '2段いじょう消す・T を回し入れて消す・つづけて消すと、相手の盤の下にじゃまが入る。送る相手は、じゃまを送ってきた人（まだならつぎの人）。来るじゃまは、送るぶんで先にへらせる。'
    : '時間内に消した段の数をくらべる。';
  $('timeNone').hidden = !noTime;
  $('timeSeg').classList.toggle('sb-seg--4', noTime);
  $('timeSeg').classList.toggle('sb-seg--3', !noTime);
  document.querySelector('input[name="roomTime"][value="' + s.time + '"]').checked = true;
  // たたんだ「くわしい設定」の見出しの横に、いまの値を出す（開け閉めはそのまま）
  const time = s.time ? Math.round(s.time / 60) + '分' : '時間なし';
  $('moreSub').textContent = [battle ? (s.full === 'out' ? 'いっぱいでここまで' : 'からにしてつづける') : null,
    time, SPEED_LABEL[s.speed], noTime && !s.speedUp ? '速さはそのまま' : null, battle ? null : 'じゃま' + (s.jama ? 'あり' : 'なし'),
    (battle || s.jama) && s.pick ? '送る相手を選べる' : null].filter(Boolean).join('・');
}

// 設定は続けて変えても取りこぼさないよう、二度押しよけのロックを使わない（中で今の値から作りなおす）
function saveSettings() {
  const settings = readRoomSettings();
  applyLobbyFields(settings);
  const hostPlays = $('hostPlays').checked;
  hostTransaction((room) => {
    if (room.status !== STATUS.WAITING) return;
    return { ...room, settings, hostPlays };
  }, '設定を変えられませんでした', false);
}

function roundPlayers(room) {
  return memberNames(room).filter((name) => name !== room.host || room.hostPlays !== false);
}

async function startGame() {
  setError('startError', '');
  const room = state.room;
  if (!room || !roundPlayers(room).length) {
    setError('startError', 'あそぶ人がいないよ');
    return;
  }
  let players = [];
  // 種は transaction の外で1回だけ作る（やり直しのたびに変わると、先に始めた端末だけ別の順番になる）
  const seed = Math.floor(Math.random() * 2 ** 31);
  const ok = await hostTransaction((current) => {
    if (current.status !== STATUS.WAITING) return;
    players = roundPlayers(current);
    if (!players.length) return;
    const s = settingsOf(current);
    const id = (Number(current.lastRoundId) || 0) + 1;
    const uids = {};
    players.forEach((name) => { if (current.players?.[name]?.uid) uids[name] = current.players[name].uid; });
    return {
      ...current,
      status: STATUS.PLAY,
      lastRoundId: id,
      round: {
        id,
        seed,
        startedAt: serverTimestamp(),
        mode: s.mode,
        full: s.full,
        time: s.time,
        speed: s.speed,
        jama: s.mode === 'battle' || s.jama,
        speedUp: s.speedUp,
        pick: s.pick,
        players,
      },
      roundUids: uids,
      boards: null,
      jama: null,
      result: null,
    };
  }, 'はじめられませんでした。もう一度ためしてね');
  if (ok) {
    window.RoomkStats?.count('start');
    window.RoomkStats?.count('players-' + players.length);
  }
}

async function endEarly() {
  if (state.role !== 'host') return;
  if (!window.confirm('みんなの回をここでおしまいにしますか？')) return;
  const R = roundOf(state.room);
  if (!R) return;
  await hostTransaction((room) => {
    const cur = roundOf(room);
    if (room.status !== STATUS.PLAY || !cur || cur.id !== R.id || cur.endedAt) return;
    return { ...room, round: { ...room.round, endedAt: serverTimestamp() } };
  }, 'おわれませんでした。もう一度ためしてね');
}

// 時間のあと（対戦の「ここまで」は、のこりが1人になったあと）、結果を出す。
// ホストの端末が出し、ホストのタブが裏に回っていても、あそぶ人の端末が少しあとに出す
function maybeFinishRound(room) {
  if (room.status !== STATUS.PLAY || state.finishing) return;
  const R = roundOf(room);
  if (!R) return;
  const mayFinish = state.role === 'host' || (state.role === 'guest' && R.players.includes(state.nickname));
  if (!mayFinish) return;
  const host = state.role === 'host';
  const now = RoomkRTDB.now();
  const overAt = battleOverAt(room, R);
  const timeUp = now >= endOf(R) + (host ? FINISH_GRACE_MS : FINISH_BACKUP_MS);
  const settled = overAt != null && now >= overAt + (host ? BATTLE_END_MS : FINISH_BACKUP_MS);
  if (!timeUp && !settled) return;
  state.finishing = true;
  const ref = state.roomRef;
  let finished = false;
  ref.transaction((current) => {
    finished = false;
    if (!current || isExpired(current) || current.status !== STATUS.PLAY) return;
    const cur = roundOf(current);
    if (!cur || cur.id !== R.id) return;
    const rows = cur.players.map((name) => {
      const b = boardOf(current, cur, name);
      const num = (v) => Math.max(0, Number(v) || 0);
      return {
        name,
        lines: num(b?.lines),
        sent: num(b?.sent),
        resets: num(b?.resets),
        allClears: num(b?.allClears),
        out: b?.out === true,
        outAt: num(b?.outAt),
      };
    });
    finished = true;
    return { ...current, status: STATUS.RESULT, result: { id: cur.id, mode: cur.mode, full: cur.full, rows, at: serverTimestamp() }, jama: null };
  }).then(() => {
    if (finished) window.RoomkStats?.count('finish');
  }).catch((error) => {
    console.warn('[suton-block] finish failed', error);
  }).finally(() => {
    state.finishing = false;
  });
}

async function playAgain() {
  const ok = await hostTransaction((room) => {
    if (room.status !== STATUS.RESULT) return;
    return { ...room, status: STATUS.WAITING, round: null, roundUids: null, boards: null, jama: null, result: null };
  }, 'もどれませんでした。もう一度ためしてね');
  if (ok) window.RoomkStats?.count('again');
}

/* ── ルームの表示 ── */
function handleRoom(room) {
  if (state.role === 'guest') {
    const me = room.players?.[state.nickname];
    if (me && me.uid !== currentUid()) {
      leaveLocally('同じ名前の人が参加したので、ルームから外れました');
      return;
    }
  }
  if (state.presenceDirty) ensurePresence(true);
  else if (needsPresence(room)) ensurePresence();
  updateHostOverlay(room);
  renderRoom(room);
}

function updateHostOverlay(room) {
  const off = state.role === 'guest' && room.hostConnected === false;
  // あそんでいる間（時間のあと結果を待つ間も）はオーバーレイで盤をかくさない（時間で結果が出るので、ホストがいなくても続けられる）
  const playing = room.status === STATUS.PLAY && !!state.run;
  $('hostOffOverlay').hidden = !off || playing;
  $('playHostOff').hidden = !off || !playing;
  $('watchHostOff').hidden = !off || !playing; // 「みんなの盤を見る」で観戦している間のバー
  if (off) {
    // 回が進むと期限が変わるので、そのたびに張りなおす
    clearTimeout(state.orphanTimer);
    const ref = state.roomRef;
    const until = expiryAt(room);
    const delay = until == null ? ORPHAN_TTL_MS : Math.max(0, until - RoomkRTDB.now()) + 500;
    state.orphanTimer = setTimeout(() => {
      state.orphanTimer = null;
      if (state.roomRef === ref && state.room) removeExpired(ref, state.room);
    }, delay);
  } else {
    clearTimeout(state.orphanTimer);
    state.orphanTimer = null;
  }
}

function renderRoom(room) {
  const R = roundOf(room);
  const playing = room.status === STATUS.PLAY && !!R;
  const isPlayer = playing && (state.role === 'host' || state.role === 'guest') && R.players.includes(state.nickname);
  if (room.status === STATUS.RESULT && room.result) {
    if (state.run) stopRun();
    if (state.currentScreen !== 'result') showScreen('result');
    renderRoomResult(room);
  } else if (isPlayer) {
    syncRun(room, R);
    // 対戦の「ここまで」になった人は、のこっている人の盤をならべて見られる（2026-11-13 フィードバック）
    const out = isOutNow();
    $('btnSpectate').hidden = !out;
    if (!out) state.spectating = false;
    if (state.spectating) {
      if (state.currentScreen !== 'watch') showScreen('watch');
      $('btnWatchMine').hidden = false;
      $('btnWatchEnd').hidden = state.role !== 'host';
      $('btnWatchLeave').hidden = true;
      renderWatch();
    } else if (state.currentScreen === 'watch') showScreen('play');
  } else if (playing && (state.role === 'spectator' || state.role === 'host')) {
    if (state.run) stopRun();
    if (state.currentScreen !== 'watch') showScreen('watch');
    $('btnWatchMine').hidden = true;
    $('btnWatchEnd').hidden = state.role !== 'host';
    $('btnWatchLeave').hidden = state.role !== 'spectator';
    renderWatch();
  } else {
    if (state.run) stopRun();
    if (state.currentScreen !== 'waiting') showScreen('waiting');
    renderWaiting(room, playing);
  }
  renderBar();
}

// 自分の回が対戦の「ここまで」でおわったか（ほかの人はまだあそんでいる）
function isOutNow() {
  return !!(state.run && state.run.done && state.game && state.game.over && state.role !== 'solo');
}

// のこっている人の盤をならべて見る／自分の盤にもどる
function setSpectating(on) {
  state.spectating = on && isOutNow();
  if (state.room) renderRoom(state.room);
  if (!state.spectating && state.currentScreen === 'play') { layout(); draw(); }
}

function renderBar() {
  let me = '';
  if (state.role === 'host') me = 'ホスト（' + state.nickname + '）';
  else if (state.role === 'guest') me = state.nickname;
  $('barMe').hidden = !me;
  $('barMe').textContent = me;
}

function renderWaiting(room, playing) {
  const host = state.role === 'host';
  const spectator = state.role === 'spectator';
  const s = settingsOf(room);
  $('lobbyJoin').hidden = !spectator;
  $('lobbySfx').hidden = spectator;
  $('lobbyJoinCode').textContent = state.roomCode || '';
  const ul = $('lobbyPeople');
  ul.replaceChildren();
  memberNames(room).forEach((name) => {
    const li = document.createElement('li');
    li.append(msIcon(name === room.host ? 'star' : 'person'), makeElement('span', null, name + (name === state.nickname ? '（自分）' : '')));
    if (name === room.host && room.hostPlays === false) li.append(makeElement('span', 'sb-tag', 'あそぶ人の盤を見る'));
    ul.append(li);
  });
  $('lobbyLate').hidden = !playing;
  $('lobbyHost').hidden = !host || playing;
  $('startBar').hidden = !host || playing;
  $('btnStartGame').hidden = !host || playing;
  $('lobbyWait').hidden = host || spectator || playing;
  $('lobbySettings').hidden = host && !playing;
  $('lobbySettings').textContent = 'いまの設定: ' + settingsText(s);
  if (host && !playing) {
    // 自分で押しているときに上書きしない（値が同じなら触らない）
    document.querySelector('input[name="roomMode"][value="' + s.mode + '"]').checked = true;
    document.querySelector('input[name="roomFull"][value="' + s.full + '"]').checked = true;
    applyLobbyFields(s);
    document.querySelector('input[name="roomSpeed"][value="' + s.speed + '"]').checked = true;
    document.querySelector('input[name="roomJama"][value="' + (s.jama ? 'on' : 'off') + '"]').checked = true;
    document.querySelector('input[name="roomSpeedUp"][value="' + (s.speedUp ? 'on' : 'off') + '"]').checked = true;
    document.querySelector('input[name="roomPick"][value="' + (s.pick ? 'on' : 'off') + '"]').checked = true;
    $('hostPlays').checked = room.hostPlays !== false;
  }
}

function renderRoomResult(room) {
  const rows = Array.isArray(room.result?.rows) ? room.result.rows : [];
  const num = (v) => Math.max(0, Number(v) || 0);
  const mode = room.result?.mode === 'battle' ? 'battle' : 'lines';
  const full = room.result?.full === 'clear' ? 'clear' : 'out';
  showRanking(rows.map((r) => ({
    name: String(r?.name || ''),
    lines: num(r?.lines),
    sent: num(r?.sent),
    resets: num(r?.resets),
    allClears: num(r?.allClears),
    out: r?.out === true,
    outAt: num(r?.outAt),
  })), mode, full);
  const host = state.role === 'host';
  $('btnAgain').hidden = !host;
  $('btnResultTop').hidden = true;
  $('resultWait').hidden = host || state.role === 'spectator';
}

// 順位のくらべ方。段の数をくらべる: 消した段の数 / 対戦（からにしてつづける）: 送ったじゃまの数 /
// 対戦（ここまで）: のこった人が上（その中は送ったじゃまの数）、ここまでになった人は、あとまでのこった人が上
function rankKey(r, mode, full) {
  if (mode !== 'battle') return [r.lines];
  if (full === 'clear') return [r.sent];
  return r.out ? [0, r.outAt] : [1, r.sent];
}

function showRanking(rows, mode = 'lines', full = 'out') {
  const keyed = rows.map((r) => ({ r, k: rankKey(r, mode, full) }));
  const cmp = (a, b) => {
    for (let i = 0; i < Math.max(a.k.length, b.k.length); i++) if ((b.k[i] || 0) !== (a.k[i] || 0)) return (b.k[i] || 0) - (a.k[i] || 0);
    return 0;
  };
  keyed.sort(cmp);
  const ol = makeElement('ol', 'sb-rank');
  let rank = 0;
  keyed.forEach((x, i) => {
    const r = x.r;
    if (i === 0 || cmp(keyed[i - 1], x) !== 0) rank = i + 1;
    const li = document.createElement('li');
    if (r.name === state.nickname) li.classList.add('is-me');
    const who = makeElement('span', 'sb-rank__who');
    const sub = [];
    if (mode === 'battle') {
      if (full === 'out') sub.push(r.out ? 'ここまで' : 'のこった');
      sub.push('消した段 ' + r.lines);
    }
    if (!(mode === 'battle' && full === 'out')) sub.push('からにした ' + r.resets + '回');
    sub.push('全部消した ' + r.allClears + '回');
    who.append(makeElement('span', 'sb-rank__name', r.name), makeElement('span', 'sb-rank__sub', sub.join('・')));
    const main = mode === 'battle' ? '送った ' + r.sent + '段' : r.lines + '段';
    li.append(makeElement('span', 'sb-rank__no', rank + '位'), who, makeElement('span', 'sb-rank__lines', main));
    ol.append(li);
  });
  $('resultBody').replaceChildren(ol);
}

// 40段タイムの時間（とめていた間は入れない。つづけたら tick がはじめた時刻をずらす。とめたまま終えたら、とめた時刻まで）
function sprintElapsed(R) {
  if (!R || !R.sprint) return 0;
  return R.sprintMs || Math.max(0, (R.pausedAt || nowOf()) - R.sprintFrom);
}

function showSoloResult(g, sprintMs = null) {
  const p = makeElement('p', 'sb-solo-result');
  const c = state.cpu;
  if (c) {
    // CPUと対戦: どちらがここまでになったか（「おわる」でやめたときは出さない）・送りあったじゃま
    const who = 'CPU（' + c.lv.label + (c.style === 'flat' ? '' : '・' + CPU_STYLES[c.style].label) + '）';
    if (g.over) p.append(makeElement('strong', null, who + 'の勝ち'), document.createElement('br'));
    else if (c.over) p.append(makeElement('strong', null, 'あなたの勝ち！'), document.createElement('br'));
    p.append('送ったじゃま ' + (state.cpuSent || 0) + '段', document.createElement('br'), who + 'が送ったじゃま ' + c.sent + '段',
      document.createElement('br'), '消した段 ' + g.lines, document.createElement('br'), '置いたブロック ' + g.pieces + 'こ');
    p.dataset.cpu = g.over ? 'lose' : c.over ? 'win' : 'quit'; // E2E で見る
  } else if (sprintMs !== null && g.lines >= SPRINT_LINES) {
    p.append('40段 ', makeElement('strong', null, sprintText(sprintMs)), document.createElement('br'), '置いたブロック ' + g.pieces + 'こ');
  } else if (sprintMs !== null) {
    p.append('消した段 ', makeElement('strong', null, g.lines), document.createElement('br'), '時間 ' + sprintText(sprintMs), document.createElement('br'), '置いたブロック ' + g.pieces + 'こ');
  } else {
    p.append('消した段 ', makeElement('strong', null, g.lines), document.createElement('br'), '置いたブロック ' + g.pieces + 'こ');
  }
  if (!c && g.onFull === 'clear') p.append(document.createElement('br'), 'からにした ' + g.resets + '回');
  p.append(document.createElement('br'), '全部消した ' + g.allClears + '回');
  $('resultBody').replaceChildren(p);
  $('btnAgain').hidden = false;
  $('btnResultTop').hidden = false;
  $('resultWait').hidden = true;
  showScreen('result');
}

/* ── あそぶ（ひとり・ルーム共通） ── */
const nowOf = () => (state.role === 'solo' ? Date.now() : RoomkRTDB.now());

function startRun(o) {
  stopRun();
  state.spectating = false;
  $('btnSpectate').hidden = true;
  state.game = o.saved ? E.restoreGame({ seed: o.seed, onFull: o.onFull }, o.saved) : E.createGame({ seed: o.seed, onFull: o.onFull });
  const now = nowOf();
  state.run = {
    speedMs: SPEED[o.speed] || SPEED.slow,
    baseMs: SPEED[o.speed] || SPEED.slow, // 設定した速さ（対戦で人数が減ったら speedMs だけ速くする）
    speedStage: 0,
    lastFall: now, lockAt: null, resets: 0, lowest: -Infinity, // 着地の待ち（updateLock）
    startAt: o.startAt || 0, endAt: o.endAt || 0, showTimer: !!o.endAt && o.showTimer !== false,
    done: false, raf: 0, noteTimer: 0, paused: false,
    jama: !!o.jama, pending: Math.max(0, Math.min(E.H, Number(o.pending) || 0)),
    battle: !!o.battle,                    // 対戦（送るじゃまは表で決める）
    sent: Math.max(0, Number(o.sent) || 0), // 送ったじゃまの数
    outAt: Number(o.outAt) || null,         // 対戦の「ここまで」になった時刻
    sprint: !!o.sprint,                     // 40段タイム（ひとりだけ）
    sprintFrom: now, sprintMs: 0,           // はかりはじめた時刻・40段消したときの時間
  };
  const room = state.role !== 'solo';
  $('playTimer').hidden = !state.run.showTimer && !state.run.sprint;
  $('playLinesLabel').textContent = state.run.battle ? '送ったじゃま' : state.run.sprint ? 'のこりの段' : '消した段';
  $('playTimer').textContent = state.run.sprint ? sprintText(0) : '';
  $('playTimer').classList.remove('sb-timer--low');
  $('btnPlayEnd').textContent = state.role === 'host' ? '早めにおわる' : room ? '退出する' : 'おわる';
  $('btnPause').hidden = room;
  $('screen-play').dataset.speedUp = '0';
  $('pauseCover').hidden = true;
  $('playLines').textContent = String(state.run.battle ? state.run.sent : linesShown(state.game.lines));
  $('playNote').hidden = true;
  $('jamaBox').hidden = !state.run.jama;
  renderJama();
  showScreen('play');
  renderOthers(); // スマホのほかの人の一覧の高さを、layout で「つぎ」の数を決めるときに使う
  layout();
  rewindBgm();
  state.run.raf = requestAnimationFrame(tick);
}

function stopRun() {
  if (!state.run) return;
  state.cpuSent = state.run.sent; // CPUと対戦の結果に出す（stopRun のあとに結果を作るため）
  cancelAnimationFrame(state.run.raf);
  clearTimeout(state.run.noteTimer);
  state.run = null;
  fx.drops = []; fx.clears = [];
  stopRepeat();
  $('countdown').hidden = true;
  $('pauseCover').hidden = true;
  syncBgm();
}

// ひとりのときだけ、とめる・つづける（とめている間は落ちず、時間も進まない。ずらすのは tick）
function setPaused(on) {
  const R = state.run;
  if (state.role !== 'solo' || !R || R.done) return;
  R.paused = on;
  stopRepeat();
  $('pauseCover').hidden = !on;
  $('btnPause').hidden = on;
  syncPlayingFabs();
  syncBgm();
}

// ルームの値から、あそんでいる回を始める・時計を合わせる・じゃまを受けとる
function syncRun(room, R) {
  if (state.playRound !== R.id || state.playSeed !== R.seed || !state.run) {
    state.playRound = R.id;
    state.playSeed = R.seed;
    state.jamaSeen.clear();
    state.jamaTo = null; // じゃまを送る相手は、回ごとに「いつもの相手」からはじめる
    const mine = boardOf(room, R, state.nickname);
    state.backFrom = (mine && typeof mine.back === 'string' && mine.back) || null; // 読み込み直したときは、送ってきた人を盤から戻す
    startRun({
      seed: R.seed, speed: R.speed, jama: R.jama, onFull: isOutMode(R) ? 'end' : 'clear',
      startAt: playStartOf(R), endAt: endOf(R), showTimer: R.time > 0,
      battle: isBattle(R),
      saved: mine && (Number(mine.taken) || mine.out) ? mine : null,
      pending: mine ? Number(mine.pending) || 0 : 0,
      sent: mine ? Number(mine.sent) || 0 : 0,
      outAt: mine ? Number(mine.outAt) || null : null,
    });
    if (mine && (mine.done || mine.out)) finishRun();
  } else {
    // 手元で見積もった「はじめた時刻」は、サーバーの時刻が届いたら合わせる
    state.run.startAt = playStartOf(R);
    state.run.endAt = endOf(R);
  }
  applySpeedUp(room, R);
  receiveJama(room, R);
  renderOthers();
  updateHostOverlay(room);
}

function playing() {
  const R = state.run;
  return R && !R.done && !R.paused && nowOf() >= R.startAt;
}

function grounded() {
  const g = state.game, p = g.piece;
  return p && !E.fits(g.board, p, p.cells, p.x, p.y + 1, g.hidden);
}

// 着地の待ち。落ちた・下を押した・左右に動かした・回した あとに呼ぶ（moved は、左右に動かした・回した とき。この2つだけを数える）。
// 一度着地したら、回して少し浮いているあいだも数える。LOCK_RESETS 回を使いきったら、着きなおしても待ちを入れ直さず、すぐ置く。
// ただし、左右に動かして着いたとき（side）は、使いきったあとも0.5秒待つ（2026-12-29。マウスや長押しで左右に動かしつづけると、
// 高い列の上を通っただけで、そこに置かれていた）。
// 数を0に戻すのは、置いた・とっておいた（resetLock）ときと、いちばん低い段を更新したときだけ
// （2026-12-28。前は浮くたびに待ちを入れ直したので、左右交互に回しつづけると、いつまでも置かれなかった）
function updateLock(now, moved, side = false) {
  const R = state.run, p = state.game.piece;
  if (!p) return;
  const low = p.y + Math.max(...p.cells.map((c) => c[1])); // いちばん下のマスの段
  if (low > R.lowest) { R.lowest = low; R.resets = 0; R.lockAt = null; }
  const left = R.resets < LOCK_RESETS;
  if (moved && left && (R.lockAt !== null || R.resets)) R.resets++; // はじめて着地するまでは数えない
  if (!grounded()) R.lockAt = null;
  else if (R.lockAt === null || (moved && left)) R.lockAt = now + (left || side ? LOCK_MS : 0);
}

// つぎのブロックになった（置いた・とっておいた）
function resetLock() {
  const R = state.run;
  R.lockAt = null; R.resets = 0; R.lowest = -Infinity; R.lastFall = nowOf();
}

// 動かせたあと（side: 左右に動かした）
function afterMove(moved, side = false) {
  if (!moved) return;
  updateLock(nowOf(), true, side);
  draw();
}

function afterLock(res, placed = null) {
  const R = state.run, g = state.game;
  fx.fall = null;
  let outgoing = null;
  resetLock();
  const bump = (value) => {
    const el = $('playLines');
    el.textContent = String(value);
    el.classList.remove('sb-lines--up');
    void el.offsetWidth;
    el.classList.add('sb-lines--up');
  };
  lockSfx(res);
  if (res.lines && Array.isArray(res.rows)) fxClear(res.rows, placed, res);
  else if (placed && !res.cleared && !g.over) fxLock(placed, res.dist > 0);
  if (res.lines && !R.battle) bump(linesShown(g.lines));
  // 4段いっしょに消したら一言（対戦は attackNote・ひとりは techParts の中で出す）
  if (state.role === 'solo' && !R.battle) {
    const parts = techParts(res);
    if (parts.length) note(parts.join(' '), 1400);
  } else if (res.lines === 4 && !R.battle) note(FOUR_LINES_WORD, 1400);
  if (R.battle) {
    // 対戦: 送るじゃまは表で決める（attack）。来るじゃまがあれば先にへらし、のこりを送る
    let atk = res.attack || 0;
    // 2人いじょうにねらわれているときは、送るぶんがあれば足す（2人で＋1・3人で＋2・4人いじょうで＋3。2026-11-10 フィードバック）
    const aimed = atk > 0 ? aimBonus() : { people: 0, bonus: 0 };
    atk += aimed.bonus;
    const cancel = Math.min(R.pending, atk);
    R.pending -= cancel;
    atk -= cancel;
    // 送るじゃまは、盤（送った数・来るじゃま）と同じ1回の update で書く（片方だけ届くと、読み込み直したとき数がずれる）
    // 「ねらってきた人みんな」のときは、その全員に同じ段の数を送る（送ったじゃまの数は、送った全部を足す）
    const tos = atk > 0 ? (cpuOn() ? [CPU_NAME] : jamaTargets()) : [];
    if (tos.length) {
      R.sent += atk * tos.length;
      if (cpuOn()) state.cpu.pending = Math.min(E.H, state.cpu.pending + atk); // CPU へは、つぎに CPU が段を消さずに置いたときに入る
      else {
        outgoing = {};
        tos.forEach((to) => { outgoing['jama/' + to + '/' + state.roomRef.child('jama/' + to).push().key] = { round: state.playRound, rows: atk, from: state.nickname }; });
      }
      bump(R.sent);
      sendFx(tos, atk);
    }
    attackNote(res, tos.length ? atk : 0, cancel, tos.length, aimed);
    if (!res.lines && R.pending > 0 && !g.over) {
      const rows = R.pending;
      R.pending = 0;
      const gr = E.addGarbage(g, rows, E.garbageGaps(rows));
      if (gr.cleared) res = { ...res, cleared: true };
      else { playSfx('jamaup', 1, 0.06); fxBump(); }
    }
    renderJama();
  } else if (R.jama) {
    // 2段いじょういっしょに消したら、となりの人へ（消した段数−1）段。
    // 来るじゃまがあれば、消した段の数だけ先にへらし、へらしたぶん送る段も少なくなる
    let atk = Math.max(0, res.lines - 1);
    const cancel = Math.min(R.pending, res.lines);
    R.pending -= cancel;
    atk = Math.max(0, atk - cancel);
    if (atk > 0) sendJama(atk);
    if (!res.lines && R.pending > 0 && !g.over) {
      const rows = R.pending;
      R.pending = 0;
      const gr = E.addGarbage(g, rows, E.garbageGaps(rows));
      if (gr.cleared) res = { ...res, cleared: true };
      else { playSfx('jamaup', 1, 0.06); fxBump(); }
    }
    renderJama();
  }
  if (res.cleared) { fx.fall = null; fx.locks = []; note('盤がいっぱいになったので、からにしたよ。つづけよう', 1800); }
  sendBoard(false, outgoing);
  if (g.over) { finishRun(); return; }
  // 40段タイム: 40段消したら、そこで時間を止めて結果へ
  if (R.sprint && g.lines >= SPRINT_LINES) { R.sprintMs = Math.max(1, nowOf() - R.sprintFrom); finishRun(); return; }
  draw();
}

// 4段いっしょに消したときの一言（着想元の技の呼び名は使わない）
const FOUR_LINES_WORD = '4段すとん！';

// 対戦で、大技・れんぞくのときと、じゃまを送った・へらしたときに一言出す
// 大技・れんぞくの一言（対戦とひとりで使う）
function techParts(res) {
  const parts = [];
  if (res.lines === 4) parts.push(FOUR_LINES_WORD);
  if (res.allClear) parts.push('全部消えた！');
  else if (res.spin === 'spin') parts.push('回し入れ！');
  else if (res.spin === 'mini' && res.lines) parts.push('小さな回し入れ');
  if (res.b2b) parts.push('つづけて大技！');
  if (res.combo >= 1) parts.push((res.combo + 1) + 'れんぞく！');
  return parts;
}

function attackNote(res, sent, cancel, people = 1, aimed = null) {
  const parts = techParts(res);
  if (aimed?.bonus) parts.push(aimed.people + '人にねらわれて＋' + aimed.bonus);
  if (sent > 0) parts.push(people > 1 ? people + '人に' + sent + '段ずつおくったよ' : sent + '段おくったよ');
  else if (cancel > 0) parts.push('来るじゃまを' + cancel + '段へらしたよ');
  if (parts.length) note(parts.join(' '), 1400);
}

// 対戦の「ここまで」で人数が減ったら、落ちるのを速くする（もどさない）。上がったときだけ、のこっている人に一言
function applySpeedUp(room, R) {
  const run = state.run;
  if (!run) return;
  const stage = speedUpStage(room, R);
  const first = !run.speedSynced; // 回のはじめ・読み込み直した直後は一言を出さない
  run.speedSynced = true;
  if (stage <= run.speedStage) return;
  run.speedStage = stage;
  $('screen-play').dataset.speedUp = String(stage); // いまの段階（E2E で見る）
  run.speedMs = Math.round(run.baseMs * SPEED_UP_RATE[stage]);
  if (!first && !run.done && nowOf() >= run.startAt) note(SPEED_UP_WORD[stage], 1800);
}

function note(text, ms) {
  const el = $('playNote');
  el.textContent = text;
  el.hidden = false;
  popClass(el, 'is-pop');
  clearTimeout(state.run.noteTimer);
  if (ms) state.run.noteTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// 置くたびに、自分の盤と続きに要るもの（読み込み直し用）を送る。extra（対戦で送るじゃま）があれば同じ update に入れる
function sendBoard(done = false, extra = null) {
  if (state.role === 'solo' || !state.roomRef || !state.playRound || state.leaving) return;
  const g = state.game;
  const board = {
    round: state.playRound,
    b: E.packBoard(g.board),
    h: E.packHidden(g.hidden) || null, // 盤の上の見えない段（読み込み直し用。何もなければ書かない）
    lines: g.lines,
    to: state.jamaTo || null, // 選んだ送る相手（ほかの人の画面で「ねらっている人」を数える）
    back: state.backFrom || null, // 最後に送ってきた人（いつもの送る相手。ほかの人の画面でも同じに数える）
    pieces: g.pieces,
    resets: g.resets,
    allClears: g.allClears,
    taken: g.taken,
    hold: g.hold || null,
    holdUsed: !!g.holdUsed,
    b2b: !!g.b2b,
    combo: g.combo,
    sent: state.run ? state.run.sent : 0,
    pending: state.run ? state.run.pending : 0,
    done: done || !!(state.run && state.run.done),
    // 対戦の「ここまで」（いっぱいで止まった）。時刻は1回だけ決める（順位に使う）
    out: !!g.over,
    overBy: g.over ? g.overBy || null : null, // ここまでになったわけ（読み込み直したときも出すため）
    outAt: g.over && state.run ? (state.run.outAt = state.run.outAt || RoomkRTDB.now()) : null,
  };
  state.roomRef.update({ ['boards/' + state.nickname]: board, ...(extra || {}) })
    .catch((error) => console.warn('[suton-block] board send failed', error));
}

// 並びで name のつぎの、のこっている人（対戦で「ここまで」になった人はとばす）。いなければ null。
// 「ここまで」の人あてのじゃまを受けとる人（receiveJama）を決めるのに使う。送る相手は receiversOf で決める
function nextAlive(room, R, name) {
  const i = R.players.indexOf(name);
  if (i < 0) return null;
  for (let k = 1; k < R.players.length; k++) {
    const to = R.players[(i + k) % R.players.length];
    if (!isOut(room, R, to)) return to;
  }
  return null;
}

// 「ねらってきた人みんな」を選んだしるし（2026-11-10 フィードバック）。jamaTo と boards/{名前}/to に入る
const COUNTER = '*';

// name の人がじゃまを送れる人（あそぶ人の並びで、つぎの人から順に）。「ここまで」になった人と、いまいない人はとばす。
// いない人へ送ると、もどってくるまで、だれの盤にも入らないため（2026-12-28）。もどってきたら、また入る。
// ほかにだれもいないときだけは、いない人もとばさない
function receiversOf(room, R, name) {
  const i = R.players.indexOf(name);
  if (i < 0) return [];
  const rest = R.players.slice(i + 1).concat(R.players.slice(0, i)).filter((p) => !isOut(room, R, p));
  const here = rest.filter((p) => !isAway(room, p));
  return here.length ? here : rest;
}

// name の人のいつもの送る相手。この回で最後にじゃまを送ってきた人（送れるなら）。
// まだだれからも来ていなければ、あそぶ人の並びで、つぎの人（送れない人はとばす）
function defaultTarget(room, R, name) {
  if (!R) return null;
  const can = receiversOf(room, R, name);
  const back = name === state.nickname ? state.backFrom : boardOf(room, R, name)?.back || null;
  return can.includes(back) ? back : can[0] || null;
}

// name の人が選んだもの（自分は手元の値、ほかの人は盤に書いた to）。null は選んでいない
function choiceOf(room, R, name) {
  if (!R?.pick) return null; // 「送ってきた人に返す」の回は、選んだものを使わない
  return name === state.nickname ? state.jamaTo : boardOf(room, R, name)?.to || null;
}

// name の人が1人を選んでいればその人、でなければいつもの相手（選んだ人へ送れない・「ねらってきた人みんな」のときも、いつもの相手）
function singleTarget(room, R, name) {
  const c = choiceOf(room, R, name);
  if (c && c !== COUNTER && receiversOf(room, R, name).includes(c)) return c;
  return defaultTarget(room, R, name);
}

// name の人がいまじゃまを送る相手（何人でも）。「ねらってきた人みんな」は、name を1人として選んでいる人（いつもの相手が name の人も）。
// だれもねらっていなければ、いつもの相手
function targetsOf(room, R, name) {
  if (!R || R.players.length < 2 || isOut(room, R, name)) return [];
  if (choiceOf(room, R, name) === COUNTER) {
    const back = receiversOf(room, R, name).filter((p) => singleTarget(room, R, p) === name);
    if (back.length) return back;
  }
  const to = singleTarget(room, R, name);
  return to ? [to] : [];
}

// name の人をねらっている人（送れない人は入れない）
function attackersOf(room, R, name) {
  if (!R) return [];
  return receiversOf(room, R, name).filter((p) => targetsOf(room, R, p).includes(name));
}

// じゃまを送る相手を選べるか（ホストが「押して選べる」にした、じゃまのある回で、ほかに2人以上いるとき。1人なら選ぶまでもない）
function canChooseTarget(R) {
  return !!R && R.jama && R.pick && isRoomPlayer() && otherPlayers().length >= 2;
}

// 押した人（か「ねらってきた人みんな」）を送る相手にする。もう一度押すと、いつもの相手（送ってきた人か並びのつぎ）にもどす。
// ほかの人の画面で「ねらっている人」を数えられるよう、選んだものを自分の盤に書く
function chooseTarget(name) {
  const R = roundOf(state.room);
  if (!canChooseTarget(R) || (name !== COUNTER && !receiversOf(state.room, R, state.nickname).includes(name))) return;
  state.jamaTo = state.jamaTo === name ? null : name;
  if (state.roomRef && !state.leaving) {
    state.roomRef.update({ ['boards/' + state.nickname + '/to']: state.jamaTo || null, ['boards/' + state.nickname + '/round']: R.id })
      .catch((error) => console.warn('[suton-block] target send failed', error));
  }
  othersPressing = false; // 押し終わったので、すぐ印を付けかえる
  renderOthers();
}

// ねらわれている人数で足すじゃまの数（対戦で「押して選べる」のときだけ）。2人で＋1・3人で＋2・4人いじょうで＋3
const AIM_BONUS_MAX = 3;
function aimBonus() {
  const R = roundOf(state.room);
  if (!isBattle(R) || !R.pick || !isRoomPlayer()) return { people: 0, bonus: 0 };
  const people = attackersOf(state.room, R, state.nickname).length;
  return { people, bonus: people >= 2 ? Math.min(people - 1, AIM_BONUS_MAX) : 0 };
}

// いまじゃまを送る相手（何人でも。いなければ空）
function jamaTargets() {
  const R = roundOf(state.room);
  if (!R || !state.roomRef || R.players.indexOf(state.nickname) < 0 || R.players.length < 2) return [];
  return targetsOf(state.room, R, state.nickname);
}

// 段の数をくらべるときのじゃまブロック。送る相手は jamaTargets（「ねらってきた人みんな」なら、その全員に同じ段の数）
function sendJama(rows) {
  const R = roundOf(state.room);
  const tos = jamaTargets();
  if (!tos.length) return;
  const updates = {};
  tos.forEach((to) => { updates['jama/' + to + '/' + state.roomRef.child('jama/' + to).push().key] = { round: R.id, rows, from: state.nickname }; });
  state.roomRef.update(updates).catch((error) => console.warn('[suton-block] jama send failed', error));
  sendFx(tos, rows);
}

/* ── じゃまを送ったときの見せ方（2026-11-10 フィードバックボード「送るボタンはあるけど送った感がない」） ──
   自分の盤から送った相手の盤（スマホは一覧の名前）へ「＋◯段」が飛び、着いたら相手の盤が揺れて「＋◯段」が出る。
   ほかの人の欄は、ルームの更新のたびに作りなおすので、揺れている間かどうかは sendHits に持ち、作りなおしても続きから動かす */
const SEND_FLY_MS = 420;
const SEND_HIT_MS = 900;
const sendHits = {}; // 名前 → { at: 着いた時刻, rows }
const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function otherEl(name) {
  return [...document.querySelectorAll('#others [data-name], #othersList [data-name]')].find((el) => el.dataset.name === name && el.offsetParent !== null) || null;
}
function sendFx(tos, rows) {
  playSfx('send', 1, 0.08);
  const from = $('board').getBoundingClientRect();
  tos.forEach((name) => {
    const hit = () => {
      sendHits[name] = { at: Date.now(), rows };
      const el = otherEl(name);
      if (el) applyHit(el, name);
    };
    const el = otherEl(name);
    if (!el || reducedMotion() || !from.width) { hit(); return; }
    const to = el.getBoundingClientRect();
    const fly = makeElement('div', 'sb-sendfx', '＋' + rows + '段');
    document.body.append(fly);
    const x0 = from.left + from.width / 2;
    const y0 = from.top + from.height * 0.3;
    const x1 = to.left + to.width / 2;
    const y1 = to.top + to.height / 2;
    fly.style.left = x0 + 'px';
    fly.style.top = y0 + 'px';
    const anim = fly.animate([
      { transform: 'translate(-50%, -50%) scale(1.3)', opacity: 1 },
      { transform: 'translate(calc(-50% + ' + (x1 - x0) + 'px), calc(-50% + ' + (y1 - y0) + 'px)) scale(0.8)', opacity: 0.9 },
    ], { duration: SEND_FLY_MS, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)' });
    anim.onfinish = () => { fly.remove(); hit(); };
    anim.oncancel = () => fly.remove();
  });
}
// 揺れと「＋◯段」の印を付ける（作りなおした欄でも、着いてからの時間ぶん進めたところから）
function applyHit(el, name) {
  const h = sendHits[name];
  const past = h ? Date.now() - h.at : Infinity;
  if (past >= SEND_HIT_MS) { delete sendHits[name]; return; }
  el.querySelector('.sb-hit')?.remove();
  el.classList.remove('is-hit');
  void el.offsetWidth;
  el.style.setProperty('--sb-hit-delay', -past + 'ms');
  el.classList.add('is-hit');
  const tag = makeElement('span', 'sb-hit', '＋' + h.rows + '段');
  el.append(tag);
  setTimeout(() => {
    if (!el.isConnected) return;
    el.classList.remove('is-hit');
    tag.remove();
  }, SEND_HIT_MS - past);
}

function receiveJama(room, R) {
  const run = state.run;
  if (!run || !run.jama || run.done) return;
  // 自分あてのほか、対戦で「ここまで」になった人あてに届いたじゃまのうち、その人のつぎののこっている人が自分のものも受けとる
  // （ここまでになったのを相手が知る前に送ったじゃまが、なくならないように）
  const owners = [state.nickname];
  if (isOutMode(R)) R.players.forEach((name) => { if (name !== state.nickname && isOut(room, R, name) && nextAlive(room, R, name) === state.nickname) owners.push(name); });
  let added = 0;
  let from = null; // この中で最後に送ってきた人（いつもの送る相手になる）
  const done = {};
  owners.forEach((owner) => {
    const box = room.jama?.[owner];
    if (!box || typeof box !== 'object') return;
    Object.entries(box).forEach(([key, v]) => {
      if (state.jamaSeen.has(key)) return;
      state.jamaSeen.add(key);
      if (Number(v?.round) === R.id) {
        const rows = Math.max(0, Math.min(E.H, Number(v.rows) || 0));
        added += rows;
        if (rows > 0 && typeof v.from === 'string' && v.from !== state.nickname && R.players.includes(v.from)) from = v.from;
      }
      done['jama/' + owner + '/' + key] = null;
    });
  });
  if (!Object.keys(done).length) return;
  run.pending = Math.min(run.pending + added, E.H);
  // じゃまが来たら、来るじゃまの数をはずませる
  if (added > 0) {
    playSfx('jamain');
    const jel = $('playJama');
    jel.classList.remove('sb-lines--up');
    void jel.offsetWidth;
    jel.classList.add('sb-lines--up');
  }
  // 来るじゃまの数を自分の盤の記録に書くのと、受けとったじゃまを消すのを同じ1回の update にする
  // （先に消すと、つぎに置く前に読み込み直したとき、来るじゃまがなくなる）
  done['boards/' + state.nickname + '/pending'] = run.pending;
  done['boards/' + state.nickname + '/round'] = R.id;
  const prevFrom = state.backFrom;
  if (from) {
    state.backFrom = from;
    done['boards/' + state.nickname + '/back'] = from;
  }
  const keys = Object.keys(done).filter((k) => k.startsWith('jama/')).map((k) => k.split('/').pop());
  state.roomRef.update(done).catch((error) => {
    // 書けなかったら、数えたぶんをもどし、つぎのルームの更新でやりなおす
    console.warn('[suton-block] jama receive failed', error);
    keys.forEach((k) => state.jamaSeen.delete(k));
    if (state.run === run) {
      run.pending = Math.max(0, run.pending - added);
      state.backFrom = prevFrom;
      renderJama();
    }
  });
  renderJama();
  if (from && from !== prevFrom) renderOthers(); // 送る相手の印を付けかえる
}

function renderJama() {
  const R = state.run;
  if (!R || !R.jama) return;
  const el = $('playJama');
  el.textContent = R.pending + '段';
  el.classList.toggle('is-coming', R.pending > 0);
}

function tick() {
  const R = state.run;
  if (!R) return;
  const now = nowOf();
  syncBgm();
  // ひとりのときは「とめる」の間と「あそびかた」を開いている間（あそぶ画面が inert）は止め、つづけたら止めていたぶんだけずらす
  if (state.role === 'solo') {
    if (R.paused || $('screen-play').inert) {
      if (!R.pausedAt) R.pausedAt = now;
      R.raf = requestAnimationFrame(tick);
      return;
    }
    if (R.pausedAt) {
      const d = now - R.pausedAt;
      if (R.pausedAt < R.startAt) R.startAt += d; // カウントダウンの間にとめたときは、カウントダウンもずらす
      if (state.cpu) { state.cpu.stepAt += d; state.cpu.dropAt += d; }
      R.pausedAt = 0;
      R.lastFall += d;
      if (R.lockAt !== null) R.lockAt += d;
      if (R.endAt) R.endAt += d;
      R.sprintFrom += d;
    }
  }
  const cd = $('countdown');
  if (now < R.startAt) {
    cd.hidden = false;
    const count = Math.min(3, Math.ceil((R.startAt - now) / 1000));
    if (R.counted !== count) {
      R.counted = count;
      playSfx('count');
      // 数字が変わるたびに、大きく出て元の大きさにもどる
      cd.replaceChildren(makeElement('span', 'sb-countdown__num', String(count)));
    }
    R.lastFall = now;
    draw();
    R.raf = requestAnimationFrame(tick);
    return;
  }
  cd.hidden = true;
  // カウントダウンを見たあとだけ、はじまりの音（読み込み直して途中から続けるときは鳴らさない）
  if (R.counted) { R.counted = 0; playSfx('go'); }
  if (R.sprint && !R.done) $('playTimer').textContent = sprintText(now - R.sprintFrom);
  if (R.endAt) {
    if (R.showTimer) {
      const t = $('playTimer');
      t.textContent = clockText(R.endAt - now);
      t.classList.toggle('sb-timer--low', R.endAt - now <= 10000);
    }
    if (!R.done && now >= R.endAt) { finishRun(); if (!state.run) return; }
  }
  if (!R.done) {
    const g = state.game;
    if (now - R.lastFall >= R.speedMs) {
      R.lastFall = now;
      E.move(g, 0, 1);
      updateLock(now, false);
    }
    if (R.lockAt !== null && now >= R.lockAt) {
      if (grounded()) { const placed = placedOf(g.piece, 0); afterLock(E.lock(g), placed); if (!state.run) return; }
      else R.lockAt = null;
    }
    if (cpuOn() && !R.done) { cpuTick(now); if (!state.run) return; }
    draw();
  } else if (fxBusy()) draw(); // おわったあとも、動きは消えるまで描く
  R.raf = requestAnimationFrame(tick);
}

// ここまでになったわけ（盤といっしょに見て、なぜかわかるように）
const OVER_WHY = {
  spawn: 'つぎのブロックが入らなかったよ。',
  top: '上にはみ出して置いたよ。',
  jama: 'じゃまで上まで押し上げられたよ。',
};

function finishRun() {
  const R = state.run;
  if (!R || R.done) return;
  R.done = true;
  stopRepeat();
  draw();
  if (!state.game.over) playSfx('finish');
  if (state.role === 'solo') {
    const g = state.game;
    const sprintMs = R.sprint ? sprintElapsed(R) : null;
    stopRun();
    window.RoomkStats?.count('solo-finish');
    showSoloResult(g, sprintMs);
    return;
  }
  sendBoard(true);
  if (state.game.over) {
    note('ここまで！ ' + (OVER_WHY[state.game.overBy] || '') + 'ほかの人がおわるのを待ってね。「みんなの盤を見る」で、ほかの人の盤を大きく見られるよ', 0);
    $('btnSpectate').hidden = false;
    return;
  }
  if (R.showTimer) $('playTimer').textContent = '0:00';
  note('時間になったよ。結果を待ってね', 0);
}

// ── 操作 ──
// 動かせた・回せたときだけ鳴らす（かべで動かなかったときは鳴らさない）
function moveSfx(moved, name) {
  if (moved) playSfx(name);
  afterMove(moved, name === 'move');
}

function act(name) {
  if (!playing()) return;
  const g = state.game;
  switch (name) {
    case 'left': moveSfx(E.move(g, -1, 0), 'move'); break;
    case 'right': moveSfx(E.move(g, 1, 0), 'move'); break;
    case 'down':
      if (E.move(g, 0, 1)) { state.run.lastFall = nowOf(); draw(); }
      updateLock(nowOf(), false);
      break;
    case 'drop': {
      const p = g.piece;
      const from = p ? { kind: p.kind, x: p.x, y: p.y, cells: p.cells.map((c) => c.slice()) } : null;
      const res = E.hardDrop(g);
      if (from && res.dist > 0) fxDrop(from, res.dist);
      afterLock(res, from ? placedOf(from, res.dist || 0) : null);
      break;
    }
    case 'rotr': moveSfx(E.rotate(g, 1), 'rotate'); break;
    case 'rotl': moveSfx(E.rotate(g, -1), 'rotate'); break;
    case 'hold': {
      const res = E.hold(g);
      if (!res) break;
      playSfx('hold');
      popClass($('hold'), 'is-pop');
      resetLock();
      if (res.cleared) note('盤がいっぱいになったので、からにしたよ。つづけよう', 1800);
      if (g.over) { finishRun(); break; }
      draw();
      break;
    }
    default:
  }
}

/* ── キーボードのキー（2026-11-10 フィードバックボードの要望で、各自が変えられるようにした） ──
   はじめの割り当ては DEFAULT_KEYMAP。変えたものはこの端末に残す（localStorage `sutonblock:keys`。ルームには書かない）。
   文字のキーは小文字で引く（Caps Lock でも同じに動く）。WASD は矢印キーと同じ（W は ↑ と同じ右に回す） */
const KEYS_KEY = 'sutonblock:keys';
const KEY_ACTIONS = [
  { a: 'left', label: '左へ' },
  { a: 'right', label: '右へ' },
  { a: 'down', label: '下へ' },
  { a: 'drop', label: 'すとん' },
  { a: 'rotr', label: '右に回す' },
  { a: 'rotl', label: '左に回す' },
  { a: 'hold', label: 'とっておく' },
  { a: 'pause', label: 'とめる（ひとりのとき）' },
];
const DEFAULT_KEYMAP = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'rotr',
  a: 'left', d: 'right', s: 'down', w: 'rotr',
  ' ': 'drop', x: 'rotr', z: 'rotl',
  c: 'hold', Shift: 'hold',
  p: 'pause',
};
const KEYS_PER_ACTION = 3;
const keyOf = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
function loadKeymap() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS_KEY) || 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const map = {};
      Object.keys(raw).forEach((k) => {
        if (k.length <= 24 && KEY_ACTIONS.some((x) => x.a === raw[k])) map[k] = raw[k];
      });
      return map;
    }
  } catch (e) { /* 読めなければはじめの割り当て */ }
  return { ...DEFAULT_KEYMAP };
}
let KEYMAP = loadKeymap();
function saveKeymap() {
  try {
    if (sameKeymap(KEYMAP, DEFAULT_KEYMAP)) localStorage.removeItem(KEYS_KEY);
    else localStorage.setItem(KEYS_KEY, JSON.stringify(KEYMAP));
  } catch (e) { /* 残せなくても、開いている間は使える */ }
}
function sameKeymap(x, y) {
  const kx = Object.keys(x);
  return kx.length === Object.keys(y).length && kx.every((k) => x[k] === y[k]);
}
const KEY_NAMES = {
  ' ': 'スペース', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
};
const keyLabel = (k) => KEY_NAMES[k] || (k.length === 1 ? k.toUpperCase() : k);
const keysOfAction = (a) => Object.keys(KEYMAP).filter((k) => KEYMAP[k] === a);

// あそぶ画面の下の、キーの一覧（広い画面だけ出る）
function renderKeysHint() {
  const parts = KEY_ACTIONS.map(({ a, label }) => {
    const ks = keysOfAction(a);
    return ks.length ? ks.map(keyLabel).join(' か ') + ' ' + label : '';
  }).filter(Boolean);
  $('keysHintKeys').textContent = parts.length ? 'キーボード: ' + parts.join('／') : 'キーボード: キーなし';
}

// キーを変えるダイアログ。「＋」を押してから使いたいキーを押す
const keysDialog = $('keysDialog');
let keyCapture = null; // 押すのを待っている動き
const KEY_REJECT = { Tab: true, Escape: true, Control: true, Meta: true, Alt: true, AltGraph: true, CapsLock: true, Fn: true, OS: true };
function renderKeysDialog(focusAct) {
  const list = $('keysList');
  list.textContent = '';
  KEY_ACTIONS.forEach(({ a, label }) => {
    const li = document.createElement('li');
    li.className = 'sb-keyrow';
    const name = document.createElement('span');
    name.className = 'sb-keyrow__name';
    name.textContent = label;
    name.tabIndex = -1;
    name.dataset.act = a;
    li.appendChild(name);
    const keys = document.createElement('span');
    keys.className = 'sb-keyrow__keys';
    const ks = keysOfAction(a);
    ks.forEach((k) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'sb-keychip';
      chip.setAttribute('aria-label', label + 'から ' + keyLabel(k) + ' を外す');
      const t = document.createElement('span');
      t.textContent = keyLabel(k);
      const x = document.createElement('span');
      x.className = 'material-symbols-rounded';
      x.setAttribute('aria-hidden', 'true');
      x.textContent = 'close';
      chip.append(t, x);
      chip.addEventListener('click', () => {
        delete KEYMAP[k];
        afterKeymapChange(a, keyLabel(k) + ' を外したよ');
      });
      keys.appendChild(chip);
    });
    if (keyCapture === a) {
      const wait = document.createElement('span');
      wait.className = 'sb-keychip sb-keychip--wait';
      wait.textContent = 'キーを押してね（Esc でやめる）';
      keys.appendChild(wait);
    } else if (ks.length < KEYS_PER_ACTION) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'sb-keyadd';
      add.setAttribute('aria-label', label + 'にキーを足す');
      const icon = document.createElement('span');
      icon.className = 'material-symbols-rounded';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = 'add';
      add.appendChild(icon);
      add.addEventListener('click', () => { keyCapture = a; setKeysMsg(''); renderKeysDialog(); });
      keys.appendChild(add);
    }
    if (!ks.length && keyCapture !== a) {
      const none = document.createElement('span');
      none.className = 'sb-keyrow__none';
      none.textContent = 'なし';
      keys.insertBefore(none, keys.firstChild);
    }
    li.appendChild(keys);
    list.appendChild(li);
  });
  $('btnKeysReset').disabled = sameKeymap(KEYMAP, DEFAULT_KEYMAP);
  if (focusAct) {
    const target = list.querySelector('.sb-keyrow__name[data-act="' + focusAct + '"]');
    if (target) target.focus();
  }
}
function setKeysMsg(text) { $('keysMsg').textContent = text; }
function afterKeymapChange(focusAct, msg) {
  saveKeymap();
  renderKeysHint();
  renderKeysDialog(focusAct);
  setKeysMsg(msg || '');
}
function openKeys() {
  keyCapture = null;
  setKeysMsg('');
  renderKeysDialog();
  keysDialog.showModal();
}
function closeKeys() {
  keyCapture = null;
  if (keysDialog.open) keysDialog.close();
}
keysDialog.addEventListener('close', () => { keyCapture = null; });
// 待っている間は、押したキーをほかに使わせない（Esc でダイアログが閉じない・スペースでボタンが押されない）
window.addEventListener('keydown', (e) => {
  if (!keyCapture || !keysDialog.open) return;
  e.preventDefault();
  e.stopPropagation();
  const a = keyCapture;
  if (e.key === 'Escape') { keyCapture = null; renderKeysDialog(a); setKeysMsg(''); return; }
  if (e.isComposing || e.key === 'Process' || e.key === 'Dead' || e.key === 'Unidentified') {
    setKeysMsg('日本語入力を切ってから押してね');
    return;
  }
  if (KEY_REJECT[e.key] || e.ctrlKey || e.metaKey || e.altKey) {
    setKeysMsg(keyLabel(e.key) + ' は使えないよ。ほかのキーを押してね');
    return;
  }
  const k = keyOf(e);
  keyCapture = null;
  const before = KEYMAP[k];
  if (before === a) { afterKeymapChange(a, keyLabel(k) + ' はもう入っているよ'); return; }
  KEYMAP[k] = a;
  const from = before && KEY_ACTIONS.find((x) => x.a === before);
  afterKeymapChange(a, from ? keyLabel(k) + ' を「' + from.label + '」から移したよ' : '');
}, true);
document.querySelectorAll('[data-open-keys]').forEach((btn) => btn.addEventListener('click', openKeys));
$('btnKeysClose').addEventListener('click', closeKeys);
$('btnKeysReset').addEventListener('click', () => {
  keyCapture = null;
  KEYMAP = { ...DEFAULT_KEYMAP };
  afterKeymapChange(null, 'はじめのキーにもどしたよ');
});
renderKeysHint();
const REPEATABLE = { left: true, right: true, down: true };
// 左右を押しっぱなしにしたとき、はじめの1マスのあと SHIFT_DELAY_MS 待って、SHIFT_REPEAT_MS ごとに動く。
// キーボードは OS のくり返し（待ちが0.5秒ほどと長い）を使わず、この時間で動かす
const SHIFT_DELAY_MS = 130;
const SHIFT_REPEAT_MS = 30;
const SIDE = { left: true, right: true };
// 下を押しっぱなしにしたときは、押したときから同じ速さで落とす。押している間に速くならない。
// キーボードは OS のくり返しを使わない。画面のボタンも同じ（2026-11-11 フィードバックボード）
// 速さは、ゆっくりのとき SOFT_DROP_MS ごとに1マス。落ちる速さ（ふつう・はやい・対戦で速くなったとき）に合わせて、
// 同じ割合で速くする（2026-12-14 フィードバックボード）
const SOFT_DROP_MS = 80;
const SOFT_DROP_MIN_MS = 15;
function softDropMs() {
  const ms = state.run && state.run.speedMs ? state.run.speedMs : SPEED.slow;
  return Math.max(SOFT_DROP_MIN_MS, Math.round(SOFT_DROP_MS * ms / SPEED.slow));
}
// 押しているあいだ、softDropMs() ごとに fn を呼ぶ（落ちる速さが途中で変わっても合わせる）
function softDropLoop(r, fn) {
  r.i = setTimeout(function tick() { if (fn() !== false) r.i = setTimeout(tick, softDropMs()); }, softDropMs());
}
let downRep = null;  // { key, i }（キーボードの下）
function stopDownRepeat() {
  if (!downRep) return;
  clearTimeout(downRep.i);
  downRep = null;
}
function startDownRepeat(key) {
  stopDownRepeat();
  const r = { key, i: 0 };
  softDropLoop(r, () => {
    if (downRep !== r) return false;
    if (state.currentScreen !== 'play' || $('screen-play').inert) { stopDownRepeat(); return false; }
    act('down');
  });
  downRep = r;
}
let keyRep = null;   // { key, a, t, i }
const sideHeld = []; // 押している左右のキー（あとから押したものが後ろ）
function stopKeyRepeat() {
  if (!keyRep) return;
  clearTimeout(keyRep.t);
  clearInterval(keyRep.i);
  keyRep = null;
}
function startKeyRepeat(key, a) {
  stopKeyRepeat();
  const r = { key, a, t: 0, i: 0 };
  const step = () => {
    // 「あそびかた」を開いた・あそぶ画面を出たら止める
    if (state.currentScreen !== 'play' || $('screen-play').inert) { stopKeyRepeat(); return; }
    act(a);
  };
  r.t = setTimeout(() => { if (keyRep === r) r.i = setInterval(step, SHIFT_REPEAT_MS); }, SHIFT_DELAY_MS);
  keyRep = r;
}
document.addEventListener('keyup', (e) => {
  const k = keyOf(e);
  const a = KEYMAP[k];
  if (downRep && downRep.key === k) stopDownRepeat();
  if (!SIDE[a]) return;
  const at = sideHeld.indexOf(k);
  if (at >= 0) sideHeld.splice(at, 1);
  if (!keyRep || keyRep.key !== k) return;
  stopKeyRepeat();
  // 反対のキーをまだ押していれば、そちらのくり返しにもどる
  const back = sideHeld[sideHeld.length - 1];
  if (back) startKeyRepeat(back, KEYMAP[back]);
});
window.addEventListener('blur', () => { sideHeld.length = 0; stopKeyRepeat(); stopDownRepeat(); });
document.addEventListener('keydown', (e) => {
  // 「あそびかた」を開いている間は、あそぶ画面が inert になるので動かさない
  if (state.currentScreen !== 'play' || $('screen-play').inert || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = keyOf(e);
  const a = KEYMAP[k];
  if (!a) return;
  // ひとりのときは P（変えたときはそのキー）でとめる・つづける。ルームでは何もしない
  if (a === 'pause') {
    if (state.role !== 'solo' || !state.run) return;
    e.preventDefault();
    if (!e.repeat) setPaused(!state.run.paused);
    return;
  }
  e.preventDefault();
  if (SIDE[a]) {
    if (e.repeat) return;
    if (!sideHeld.includes(k)) sideHeld.push(k);
    act(a);
    startKeyRepeat(k, a);
    return;
  }
  if (a === 'down') {
    if (e.repeat) return;
    act(a);
    startDownRepeat(k);
    return;
  }
  if (e.repeat && !REPEATABLE[a]) return;
  act(a);
});

// マウス: 盤の上で左右に動かすと、ブロックがその列へ動く。左クリックですとん、右クリックで右に回す、
// ホイールで回す（上で左回り・下で右回り）。タッチ・ペンは画面のボタンを使う
function moveToColumn(col) {
  const g = state.game;
  for (let guard = 0; guard < E.W && g.piece; guard++) {
    const xs = g.piece.cells.map(([x]) => g.piece.x + x);
    const cur = Math.round((Math.min(...xs) + Math.max(...xs)) / 2);
    if (cur === col) return;
    const moved = E.move(g, cur < col ? 1 : -1, 0);
    afterMove(moved, true);
    if (!moved) return;
  }
}
const boardCanvas = $('board');
boardCanvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || !playing()) return;
  const rect = boardCanvas.getBoundingClientRect();
  const col = Math.max(0, Math.min(E.W - 1, Math.floor((e.clientX - rect.left) / (rect.width / E.W))));
  moveToColumn(col);
});
boardCanvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse') return;
  e.preventDefault();
  if (e.button === 0) act('drop');
  else if (e.button === 2) act('rotr');
});
boardCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
let wheelAt = 0;
boardCanvas.addEventListener('wheel', (e) => {
  if (state.currentScreen !== 'play') return;
  e.preventDefault();
  // トラックパッドの細かいスクロールで回りすぎないよう、0.15秒に1回まで
  const now = Date.now();
  if (!e.deltaY || now - wheelAt < 150) return;
  wheelAt = now;
  act(e.deltaY < 0 ? 'rotl' : 'rotr');
}, { passive: false });

// 画面のボタン。左右と下は押しっぱなしでくり返す
let rep = null;
function stopRepeat() {
  stopKeyRepeat();
  stopDownRepeat();
  if (!rep) return;
  clearTimeout(rep.t);
  clearInterval(rep.i);
  clearTimeout(rep.i); // 下の押しっぱなしは setTimeout でつなぐ
  rep = null;
}
document.querySelectorAll('.sb-padbtn').forEach((btn) => {
  const a = btn.dataset.act;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stopRepeat();
    act(a);
    if (REPEATABLE[a]) {
      const side = SIDE[a];
      const r = { t: 0, i: 0 };
      // 下は待たずに、押したときから同じ速さ（softDropMs() ごと）
      if (side) r.t = setTimeout(() => { if (rep === r) r.i = setInterval(() => act(a), SHIFT_REPEAT_MS); }, SHIFT_DELAY_MS);
      else softDropLoop(r, () => { if (rep !== r) return false; act(a); });
      rep = r;
    }
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stopRepeat));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});

/* ── 描く ── */
let CELL = 24;
let nextShow = { count: NEXT_MAX, first: NEXT_FIRST, firstK: 1, slot: NEXT_SMALL.slot, k: NEXT_SMALL.k };
function isRoomPlayer() {
  const R = roundOf(state.room);
  return !!R && (state.role === 'host' || state.role === 'guest') && R.players.includes(state.nickname);
}
function otherPlayers() {
  const R = roundOf(state.room);
  return R && isRoomPlayer() ? R.players.filter((name) => name !== state.nickname) : [];
}

function layout() {
  // スマホでは、はみ出しがあると innerWidth も広がるので clientWidth で測る
  const cw = document.documentElement.clientWidth || window.innerWidth;
  const vw = Math.min(cw, 960);
  const narrow = cw <= 480;
  const side = narrow ? 92 : 112;
  // ルームで広い画面なら、ほかの人の盤を右にもう1列ならべる
  const othersCol = !narrow && (otherPlayers().length || cpuOn()) ? 164 + 16 : 0;
  const byW = Math.floor((vw - 34 - 16 - side - othersCol) / E.W);
  const byH = Math.floor((window.innerHeight - 56 - 134 - (narrow ? 16 : 66)) / (E.H + TOP_ROWS)); // バー・ボタン2段・キーとマウスの説明
  CELL = Math.max(14, Math.min(30, byW, byH));
  sizeCanvas($('board'), CELL * E.W, CELL * (E.H + TOP_ROWS));
  const nc = Math.floor((side - 18) / 4);
  sizeCanvas($('hold'), nc * 4, Math.round(nc * 2.4));
  // 「つぎ」は5つ。横の列（とっておく・来るじゃま・ほかの人の一覧など）が盤より長くなるときは、まず2つ目から、つぎに1つ目を縮めて収める。
  // 縮めきっても入らないとき、広い画面では5つのまま（列が盤より少し長くなる。下の操作のボタンはキーで遊ぶので困らない）、
  // スマホでは入る数まで減らす（2つより減らさない。操作のボタンを下へ押し出さないため）
  const small = narrow ? NEXT_SMALL_NARROW : NEXT_SMALL;
  const nextBox = $('next').parentElement;
  const sideGap = parseFloat(getComputedStyle(nextBox.parentElement).rowGap) || 0;
  const rest = [...nextBox.parentElement.children]
    .filter((el) => el !== nextBox && el.offsetHeight > 0)
    .reduce((sum, el) => sum + el.offsetHeight + sideGap, 0);
  const space = CELL * (E.H + TOP_ROWS) - rest - (nextBox.offsetHeight - $('next').offsetHeight);
  const need = (first, slot, count) => nc * (first + (count - 1) * slot);
  let first = NEXT_FIRST, slot = small.slot;
  if (need(first, slot, NEXT_MAX) > space) {
    slot = Math.max(Math.min(NEXT_MIN.slot, small.slot), (space / nc - first) / (NEXT_MAX - 1));
    if (need(first, slot, NEXT_MAX) > space) first = Math.max(NEXT_MIN.first, space / nc - slot * (NEXT_MAX - 1));
  }
  let count = NEXT_MAX;
  if (narrow) while (count > 2 && need(first, slot, count) > space) count--;
  nextShow = { count, first, firstK: first / NEXT_FIRST, slot, k: small.k * slot / small.slot };
  sizeCanvas($('next'), nc * 4, Math.round(need(first, slot, count)));
  // 一言（送った段・4段すとん！など）は小さく左上に。盤の左に場所があれば盤の外の左に、なければ盤の上の淡い帯の左はしに出す（盤の20段にかぶせない）
  const noteRoom = Math.floor($('board').getBoundingClientRect().left) - 12 - 8;
  const wrap = $('board').parentElement;
  wrap.classList.toggle('is-noteleft', noteRoom >= NOTE_LEFT_MIN);
  wrap.style.setProperty('--sb-note-w', Math.min(NOTE_LEFT_MAX, noteRoom) + 'px');
  draw();
}

const NOTE_LEFT_MIN = 110; // 盤の左に一言を出すのに要る幅
const NOTE_LEFT_MAX = 220; // ふだんの一言が1行に収まる幅

function sizeCanvas(cv, w, h) {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.width = w + 'px';
  cv.style.height = h + 'px';
  cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener('resize', () => {
  if (state.currentScreen === 'play') { renderOthers(); layout(); }
  if (state.currentScreen === 'watch') renderWatch();
});

function cellRect(ctx, x, y, s, color, ghost) {
  if (ghost) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 2, y + 2, s - 4, s - 4);
    return;
  }
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
  if (s >= 12) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x + 1, y + 1, s - 2, Math.max(2, Math.floor(s / 6)));
  }
}

function drawWell(ctx, board, s, shiftOf = null) {
  const w = s * E.W, h = s * E.H;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#1F2A36';
  ctx.fillRect(0, 0, w, h);
  if (s >= 12) {
    ctx.strokeStyle = '#2C3A48';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < E.W; x++) { ctx.moveTo(x * s + 0.5, 0); ctx.lineTo(x * s + 0.5, h); }
    for (let y = 1; y < E.H; y++) { ctx.moveTo(0, y * s + 0.5); ctx.lineTo(w, y * s + 0.5); }
    ctx.stroke();
  }
  for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) {
    const c = board[y][x];
    if (c) cellRect(ctx, x * s, y * s + (shiftOf ? shiftOf(y) : 0), s, COLORS[c]);
  }
}

/* ── 動き（2026-11-11 フィードバックボード「すとん・段を消したときのアニメーションがほしい」「動きやアニメーションをもっとリッチに」）──
   自分のあそぶ盤だけ。しくみ（置く・消す・時間）は待たせず、描くときに上へ重ねるだけ。
   すとん: 落ちる前の所から置いた所まで、ブロックの色の残像がすっと消える（FX_DROP_MS）＋盤が少し沈む＋着いた所から小さなほこり。
   置く: 置いたブロックが一瞬白く光る（FX_LOCK_MS）。
   段を消す: 消えた段の所が白く光って、上下からしぼんで消える（FX_CLEAR_MS）＋破片が飛びちる＋上の段がすべり落ちる（FX_FALL_MS）。
   4段・回し入れ・つづけて大技・全部消えた: 盤のまわりが光る。全部消えた: 光の帯が下から上へ通る（FX_SWEEP_MS）。
   じゃまが入った: 盤が下から押されて少し浮く。とっておく・一言・カウントダウンの数字: ぽんと出る。
   動きを減らす設定では、消えた段と置いたブロックが薄く光って消えるだけにする（飛ぶ・すべる・ゆれる動きは出さない） */
function popClass(el, name) {
  if (!el) return;
  el.classList.remove(name);
  void el.offsetWidth;
  el.classList.add(name);
}
// 置いたブロックのマス（盤の列・段）と種類
function placedOf(p, dist) {
  if (!p) return null;
  return { kind: p.kind, cells: p.cells.map(([cx, cy]) => [p.x + cx, p.y + cy + dist]) };
}
function fxDrop(from, dist) {
  if (reducedMotion()) return;
  fx.drops.push({ ...from, dist, at: performance.now() });
  $('board').classList.remove('is-bump');
  popClass($('board'), 'is-thud');
}
// 破片を1つ（x・y は盤の中の px。速さは1秒あたりのマス数）
function addPart(x, y, vx, vy, color, size, life) {
  if (fx.parts.length >= 160) return;
  fx.parts.push({ x, y, vx: vx * CELL, vy: vy * CELL, color, size, life, at: performance.now() });
}
function fxLock(placed, dropped) {
  const now = performance.now();
  fx.locks.push({ cells: placed.cells, at: now });
  if (!dropped || reducedMotion()) return;
  // すとんで着いた所（列ごとのいちばん下）の左右へ、小さなほこり
  const low = {};
  placed.cells.forEach(([x, y]) => { low[x] = Math.max(low[x] ?? -Infinity, y); });
  Object.keys(low).forEach((key) => {
    const x = Number(key), y = (low[key] + 1) * CELL;
    [-1, 1].forEach((dir) => addPart((x + 0.5) * CELL, y - 2, dir * (2 + Math.random() * 3), -(1 + Math.random() * 2.5), 'rgba(255,255,255,0.75)', Math.max(2, CELL / 8), 220 + Math.random() * 60));
  });
}
function fxClear(rows, placed = null, res = null) {
  const now = performance.now();
  fx.clears.push({ rows: rows.slice(), at: now });
  const big = res && (res.lines === 4 || res.spin === 'spin' || res.b2b || res.allClear);
  if (big) {
    // 光り終わったら印を外す（残すと、つぎに盤が沈むときにもう一度光る）
    const wrap = $('board').parentElement;
    popClass(wrap, 'is-glow');
    clearTimeout(fx.glowTimer);
    fx.glowTimer = setTimeout(() => wrap.classList.remove('is-glow'), 600);
  }
  if (reducedMotion()) return;
  // 破片: 消えた段のマスごとに1つ。置いたブロックの色と白
  const color = placed ? COLORS[placed.kind] : '#FFFFFF';
  rows.forEach((y) => {
    if (y < -TOP_ROWS) return;
    for (let x = 0; x < E.W; x++) {
      addPart((x + 0.5) * CELL, (y + 0.5) * CELL, (Math.random() - 0.5) * 9, -(2 + Math.random() * 7),
        (x + y) % 2 ? color : '#FFFFFF', Math.max(3, CELL / 3.5), 300 + Math.random() * (FX_PART_MAX - 300));
    }
  });
  // 上の段がすべり落ちる: いまの段ごとに、何段ぶん落ちてきたか
  const gone = new Set(rows);
  const shift = {};
  let to = E.H - 1;
  for (let from = E.H - 1; from >= -E.HB; from--) {
    if (gone.has(from)) continue;
    shift[to] = to - from;
    to--;
  }
  fx.fall = { shift, at: now };
  if (res && res.allClear) fx.sweepAt = now;
}
// じゃまが入った: 盤が下から押されて少し浮く
function fxBump() {
  if (reducedMotion()) return;
  const cv = $('board');
  cv.classList.remove('is-thud');
  popClass(cv, 'is-bump');
}
// すべり落ちている間の、段ごとのずらし（px。上にずらしておいて、0 へもどす）
function fallShift() {
  const f = fx.fall;
  if (!f) return null;
  const t = (performance.now() - f.at) / FX_FALL_MS;
  if (t >= 1) { fx.fall = null; return null; }
  const k = 1 - t * t;
  return (y) => -(f.shift[y] || 0) * CELL * k;
}
function drawFx(ctx) {
  const now = performance.now();
  fx.drops = fx.drops.filter((d) => now - d.at < FX_DROP_MS);
  fx.clears = fx.clears.filter((c) => now - c.at < FX_CLEAR_MS);
  fx.locks = fx.locks.filter((l) => now - l.at < FX_LOCK_MS);
  fx.parts = fx.parts.filter((q) => now - q.at < q.life);
  const top = -TOP_ROWS * CELL;
  fx.drops.forEach((d) => {
    const k = 1 - (now - d.at) / FX_DROP_MS;
    // 列ごとに、落ちる前のいちばん上から、置いた所のいちばん上まで
    const cols = {};
    d.cells.forEach(([cx, cy]) => {
      const x = d.x + cx;
      cols[x] = Math.min(cols[x] ?? Infinity, d.y + cy);
    });
    Object.keys(cols).forEach((x) => {
      const y0 = Math.max(top, cols[x] * CELL);
      const y1 = (cols[x] + d.dist) * CELL;
      if (y1 <= y0) return;
      const grad = ctx.createLinearGradient(0, y0, 0, y1);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(1, COLORS[d.kind]);
      ctx.globalAlpha = 0.45 * k;
      ctx.fillStyle = grad;
      ctx.fillRect(Number(x) * CELL + 3, y0, CELL - 6, y1 - y0);
    });
  });
  ctx.globalAlpha = 1;
  // 置いたブロックが一瞬光る
  fx.locks.forEach((l) => {
    const k = 1 - (now - l.at) / FX_LOCK_MS;
    ctx.fillStyle = 'rgba(255,255,255,' + (0.45 * k).toFixed(3) + ')';
    l.cells.forEach(([x, y]) => { if (y >= -TOP_ROWS) ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2); });
  });
  const calm = reducedMotion();
  fx.clears.forEach((c) => {
    const t = (now - c.at) / FX_CLEAR_MS;
    c.rows.forEach((y) => {
      if (y < -TOP_ROWS) return;
      const h = calm ? CELL : CELL * (1 - t * t);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.9 * (1 - t)).toFixed(3) + ')';
      ctx.fillRect(0, y * CELL + (CELL - h) / 2, CELL * E.W, h);
    });
  });
  // 全部消えた: 光の帯が下から上へ通る
  if (fx.sweepAt) {
    const t = (now - fx.sweepAt) / FX_SWEEP_MS;
    if (t >= 1) fx.sweepAt = 0;
    else {
      const band = CELL * 6, h = CELL * E.H;
      const y = h + band - (h + band * 2) * t;
      const grad = ctx.createLinearGradient(0, y - band, 0, y);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.3)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y - band, CELL * E.W, band);
    }
  }
  // 破片: 飛びながら落ちて、小さく薄くなる
  fx.parts.forEach((q) => {
    const t = (now - q.at) / 1000, k = 1 - (now - q.at) / q.life;
    const x = q.x + q.vx * t, y = q.y + q.vy * t + 0.5 * 30 * CELL * t * t;
    const size = q.size * (0.4 + 0.6 * k);
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.fillStyle = q.color;
    ctx.fillRect(x - size / 2, y - size / 2, size, size);
  });
  ctx.globalAlpha = 1;
}

function draw() {
  const g = state.game;
  if (!g || state.currentScreen !== 'play') return;
  const ctx = $('board').getContext('2d');
  const off = TOP_ROWS * CELL;
  const w = CELL * E.W;
  ctx.clearRect(0, 0, w, off);
  ctx.fillStyle = TOP_COLOR; // 盤より淡くして、盤の外だとわかるように
  ctx.fillRect(0, 0, w, off);
  ctx.save();
  ctx.translate(0, off);
  const shiftOf = fallShift();
  drawWell(ctx, g.board, CELL, shiftOf);
  for (let y = -TOP_ROWS; y < 0; y++) for (let x = 0; x < E.W; x++) {
    const c = g.hidden[E.HB + y][x];
    if (c) cellRect(ctx, x * CELL, y * CELL + (shiftOf ? shiftOf(y) : 0), CELL, COLORS[c]);
  }
  const p = g.piece;
  const seen = (y) => y >= -TOP_ROWS;
  if (p && g.over) {
    // ここまでになったとき: 出せなかったブロックを、重なったところがわかるように枠つきで描く（落ちる先は出さない）
    const warn = getComputedStyle(document.documentElement).getPropertyValue('--color-warning').trim() || '#B45309';
    p.cells.forEach(([cx, cy]) => {
      if (!seen(p.y + cy)) return;
      cellRect(ctx, (p.x + cx) * CELL, (p.y + cy) * CELL, CELL, COLORS[p.kind]);
      ctx.strokeStyle = warn;
      ctx.lineWidth = 3;
      ctx.strokeRect((p.x + cx) * CELL + 1.5, (p.y + cy) * CELL + 1.5, CELL - 3, CELL - 3);
    });
  } else if (p) {
    const gy = E.dropY(g);
    p.cells.forEach(([cx, cy]) => { if (seen(gy + cy)) cellRect(ctx, (p.x + cx) * CELL, (gy + cy) * CELL, CELL, COLORS[p.kind], true); });
    p.cells.forEach(([cx, cy]) => { if (seen(p.y + cy)) cellRect(ctx, (p.x + cx) * CELL, (p.y + cy) * CELL, CELL, COLORS[p.kind]); });
  }
  drawFx(ctx);
  ctx.restore();
  drawNext();
  drawHold();
}

// 箱の中のまん中に、ブロックを1つ描く
function drawSpecIn(ctx, spec, w, top, height, ss) {
  const p = E.newPiece(spec);
  const xs = p.cells.map((c) => c[0]), ys = p.cells.map((c) => c[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const ox = (w - (maxX - minX + 1) * ss) / 2;
  const oy = top + (height - (maxY - minY + 1) * ss) / 2;
  p.cells.forEach(([cx, cy]) => cellRect(ctx, ox + (cx - minX) * ss, oy + (cy - minY) * ss, ss, COLORS[p.kind]));
}

function drawNext() {
  const cv = $('next');
  const ctx = cv.getContext('2d');
  const w = parseFloat(cv.style.width), h = parseFloat(cv.style.height);
  const s = w / 4;
  ctx.clearRect(0, 0, w, h);
  // 1つ目は大きく、2つ目からは小さく（スマホではもう少し小さく）
  const { count, first, firstK, slot, k } = nextShow;
  state.game.queue.slice(0, count).forEach((spec, i) => {
    const top = i ? first + (i - 1) * slot : 0;
    drawSpecIn(ctx, spec, w, top * s, (i ? slot : first) * s, s * (i ? k : firstK));
  });
}

function drawHold() {
  const cv = $('hold');
  const ctx = cv.getContext('2d');
  const w = parseFloat(cv.style.width), h = parseFloat(cv.style.height);
  ctx.clearRect(0, 0, w, h);
  const g = state.game;
  cv.classList.toggle('is-used', !!g.holdUsed);
  if (g.hold) drawSpecIn(ctx, g.hold, w, 0, h, w / 4.4);
}

function miniCard(name, s) {
  const room = state.room;
  const R = roundOf(room);
  const b = R ? boardOf(room, R, name) : null;
  const box = makeElement('div', 'sb-mini');
  const away = isAway(room, name);
  const out = b?.out === true;
  if (away || out) box.classList.add('is-off');
  const cv = document.createElement('canvas');
  sizeCanvas(cv, s * E.W, s * E.H);
  drawWell(cv.getContext('2d'), E.unpackBoard(b?.b), s);
  box.append(
    makeElement('div', 'sb-mini__name', name),
    // 小さな盤（右の列）はせまいので、数だけか「ここまで」だけ。ならべて見る画面の大きな盤はくわしく
    makeElement('div', 'sb-mini__lines', (s >= 12 ? statText(R, b) + (out ? '・ここまで' : '') : out ? 'ここまで' : statText(R, b, true)) + (away ? '・いまはいない' : '')),
    cv,
  );
  return box;
}

// ほかの人の盤に出す数。段の数をくらべるときは消した段、対戦は送ったじゃま（short はせまい欄むけに数だけ）
function statText(R, b, short = false) {
  if (!isBattle(R)) return (b ? Number(b.lines) || 0 : 0) + '段';
  return (short ? '' : '送った') + (b ? Number(b.sent) || 0 : 0) + '段';
}

// 送る相手のボタンを押している間は、ほかの人の欄を作りなおさない（離すまでにボタンが作りなおされると、押したことにならない）。
// 離したあとにまとめて作りなおす。離したのを取りこぼしても、2秒でもどす
let othersPressing = false, othersWaiting = false, othersPressTimer = null;
function endOthersPress() {
  if (!othersPressing) return;
  othersPressing = false;
  clearTimeout(othersPressTimer);
  if (othersWaiting) { othersWaiting = false; renderOthers(); }
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest?.('.sb-target, .sb-counter')) return;
  othersPressing = true;
  clearTimeout(othersPressTimer);
  othersPressTimer = setTimeout(endOthersPress, 2000);
}, true);
// click は pointerup のあとに来る。先に作りなおさないよう、少し待つ
['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => {
  if (!othersPressing) return;
  clearTimeout(othersPressTimer);
  othersPressTimer = setTimeout(endOthersPress, 50);
}, true));
window.addEventListener('blur', endOthersPress);

// ほかの人: 広い画面は小さな盤を右の列に、スマホは名前と段の数だけを横の欄に
function renderOthers() {
  if (state.currentScreen !== 'play') return;
  if (othersPressing) { othersWaiting = true; return; }
  const wrap = $('others');
  const list = $('othersList');
  wrap.replaceChildren();
  list.replaceChildren();
  $('counterBtn')?.remove();
  const names = otherPlayers();
  const narrow = (document.documentElement.clientWidth || window.innerWidth) <= 480;
  wrap.classList.toggle('sb-others--one', cpuOn());
  list.parentElement.classList.toggle('sb-side--choose', narrow && canChooseTarget(roundOf(state.room))); // スマホで選べるときは、一覧が高くなるぶん横の列の余白をつめる
  if (cpuOn()) { renderCpu(narrow); return; }
  wrap.hidden = narrow || !names.length;
  list.hidden = !narrow || !names.length;
  $('othersCol').hidden = wrap.hidden;
  $('othersHint').hidden = true;
  if (!names.length) return;
  const room = state.room;
  const R = roundOf(room);
  // じゃまのある回で、ほかに2人以上いるときは、押した人へじゃまを送る（送る相手に印。はじめは送ってきた人か、並びのつぎの人）
  const choose = canChooseTarget(R);
  const can = choose ? receiversOf(room, R, state.nickname) : []; // 押せる人
  const targets = choose ? targetsOf(room, R, state.nickname) : [];
  const aimers = choose ? attackersOf(room, R, state.nickname) : [];
  $('othersHint').hidden = !choose || narrow;
  if (choose) {
    // 「ねらってきた人みんな」（2026-11-10 フィードバック）。広い画面は盤の列の上、スマホは一覧の上
    const cb = counterButton(aimers.length, narrow);
    if (narrow) list.before(cb); else $('othersHint').after(cb);
  }
  if (narrow) {
    names.slice(0, 4).forEach((name) => {
      const b = boardOf(room, R, name);
      const li = document.createElement('li');
      li.dataset.name = name;
      const out = b?.out === true;
      if (choose ? !can.includes(name) : out || isAway(room, name)) li.classList.add('is-out');
      const parts = [makeElement('span', 'sb-otherlist__name', name), makeElement('span', 'sb-otherlist__lines', out ? 'ここまで' : isAway(room, name) ? 'いない' : statText(R, b, true))];
      if (choose) {
        const btn = targetButton(name, targets.includes(name), !can.includes(name), true, aimers.includes(name));
        btn.append(...parts);
        li.append(btn);
      } else li.append(...parts);
      list.append(li);
      if (sendHits[name]) applyHit(li, name);
    });
    return;
  }
  const s = names.length > 4 ? 5 : 6;
  names.slice(0, 6).forEach((name) => {
    const card = miniCard(name, s);
    let el = card;
    if (choose) {
      el = targetButton(name, targets.includes(name), !can.includes(name), false, aimers.includes(name));
      el.classList.add('sb-mini', ...[...card.classList].filter((c) => c !== 'sb-mini'));
      el.append(...card.childNodes);
    }
    el.dataset.name = name;
    wrap.append(el);
    if (sendHits[name]) applyHit(el, name);
  });
}

// ほかの人を押して、じゃまを送る相手にするボタン（送る相手は枠の色。広い画面の盤には「送る」の印も。スマホの一覧はせまいので枠の色だけ）
// off: 送れない人（「ここまで」・いまいない）は押せない
// aiming: その人が自分をねらっている（左上に「ねらってる」。スマホの一覧は名前の前に小さな印）
function targetButton(name, isTarget, off, compact = false, aiming = false) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sb-target' + (isTarget ? ' is-target' : '');
  btn.disabled = off;
  btn.setAttribute('aria-pressed', String(isTarget && state.jamaTo !== COUNTER));
  btn.setAttribute('aria-label', name + (aiming ? '（あなたをねらっている）' : '') + (isTarget ? '（じゃまを送る相手）' : '（押すと、じゃまを送る相手にする）'));
  if (isTarget && !compact) btn.append(makeElement('span', 'sb-target__tag', '送る'));
  if (aiming) btn.append(makeElement('span', 'sb-target__aim' + (compact ? ' is-compact' : ''), compact ? '' : 'ねらってる'));
  btn.addEventListener('click', () => {
    chooseTarget(name);
    btn.blur(); // スペース（すとん）でボタンが押されないように
  });
  return btn;
}

// 「ねらってきた人みんな」に送るかの切りかえ。いまねらっている人の数も出す
function counterButton(n, narrow) {
  const on = state.jamaTo === COUNTER;
  const bonus = isBattle(roundOf(state.room)) && n >= 2 ? Math.min(n - 1, AIM_BONUS_MAX) : 0; // 2人いじょうにねらわれているときに足す数（対戦）
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'counterBtn';
  btn.className = 'sb-counter' + (on ? ' is-on' : '');
  btn.setAttribute('aria-pressed', String(on));
  btn.append(makeElement('span', 'sb-counter__main', narrow ? 'みんなに返す' : 'ねらってきた人みんなに送る'), makeElement('span', 'sb-counter__sub', narrow ? 'ねらう人 ' + n + '人' : 'いま ' + n + '人にねらわれている' + (bonus ? '（送るじゃま＋' + bonus + '）' : '')));
  btn.setAttribute('aria-label', 'ねらってきた人みんなに送る（いま ' + n + '人にねらわれている）');
  btn.addEventListener('click', () => {
    chooseTarget(COUNTER);
    btn.blur(); // スペース（すとん）でボタンが押されないように
  });
  return btn;
}

// あそぶ人の盤をならべて見る画面
function renderWatch() {
  const R = roundOf(state.room);
  const grid = $('watchGrid');
  grid.replaceChildren();
  if (!R) return;
  const n = Math.max(1, R.players.length);
  const avail = Math.min((document.documentElement.clientWidth || window.innerWidth) - 32, 1100);
  const perRow = Math.min(n, avail < 600 ? 2 : 4);
  const byW = Math.floor((avail - 16 * perRow) / perRow / E.W) - 2;
  const byH = Math.floor((window.innerHeight - 160) / (E.H * Math.ceil(n / perRow)));
  const s = Math.max(6, Math.min(22, byW, byH));
  R.players.forEach((name) => grid.append(miniCard(name, s)));
  updateWatchTimer();
}

function updateWatchTimer() {
  const R = roundOf(state.room);
  if (!R) return;
  const now = RoomkRTDB.now();
  const t = $('watchTimer');
  if (now < playStartOf(R)) { t.textContent = 'まもなく'; return; }
  if (!R.time && !R.endedAt) { t.textContent = '時間なし'; return; }
  t.textContent = clockText(endOf(R) - now);
  t.classList.toggle('sb-timer--low', endOf(R) - now <= 10000);
}

/* ── ひとりであそぶ ── */
function startSolo() {
  state.role = 'solo';
  const s = state.solo;
  s.speed = document.querySelector('input[name="soloSpeed"]:checked').value;
  s.time = Number(document.querySelector('input[name="soloTime"]:checked').value);
  s.onFull = document.querySelector('input[name="soloFull"]:checked').value;
  const mode = document.querySelector('input[name="soloMode"]:checked').value;
  s.mode = mode === 'sprint' || mode === 'cpu' ? mode : 'free';
  const sprint = s.mode === 'sprint';
  window.RoomkStats?.count('solo-start');
  state.cpu = null;
  if (s.mode === 'cpu') {
    // CPUと対戦: 同じ種で同じ順番にブロックが出る。ルームの「対戦」と同じく、いっぱいでここまで・時間なし
    const seed = Math.floor(Math.random() * 2 ** 31);
    const key = document.querySelector('input[name="soloCpu"]:checked').value;
    // 打ち方: 「おまかせ」（auto）は、置くたびに盤のようすから選ぶ。ほかは、あけておく列を、はじめに決める
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const chosen = document.querySelector('input[name="soloCpuStyle"]:checked').value;
    const style = chosen === 'any' ? 'auto' : CPU_STYLES[chosen] && chosen !== 'auto' ? chosen : 'flat';
    state.cpu = { lv: CPU_LEVELS[key] || CPU_LEVELS.weak, style, well: style === 'flat' ? 0 : pick(CPU_STYLES[style].wells),
      g: E.createGame({ seed, onFull: 'end' }), pending: 0, sent: 0, over: false, plan: null, prev: null, el: null };
    startRun({ seed, speed: s.speed, onFull: 'end', battle: true, jama: true, startAt: Date.now() + CPU_COUNTDOWN_MS });
    return;
  }
  // 40段タイムは時間を選ばない（40段消すまで）
  startRun({ seed: Math.floor(Math.random() * 2 ** 31), speed: s.speed, onFull: s.onFull, endAt: !sprint && s.time ? Date.now() + s.time * 1000 : 0, sprint });
}

// 消した段の欄に出す数（40段タイムは、のこりの段）
function linesShown(lines) {
  return state.run && state.run.sprint ? Math.max(0, SPRINT_LINES - lines) : lines;
}

// 40段タイムを選んだら、時間の欄をかくして説明を出す
function syncSoloMode() {
  const mode = document.querySelector('input[name="soloMode"]:checked').value;
  $('soloTimeSet').hidden = mode !== 'free';
  $('soloFullSet').hidden = mode === 'cpu'; // CPUと対戦は、いっぱいでここまで
  $('soloSprintNote').hidden = mode !== 'sprint';
  $('soloCpuNote').hidden = mode !== 'cpu';
  $('soloCpuSet').hidden = mode !== 'cpu';
  $('soloCpuStyleSet').hidden = mode !== 'cpu';
}
document.querySelectorAll('input[name="soloMode"]').forEach((el) => el.addEventListener('change', syncSoloMode));
// CPU の打ち方の説明（選んだものだけ出す）
const CPU_STYLE_NOTES = {
  flat: '平らに積んで、少しずつ消す。',
  four: 'はしの1列をあけて積み、たて長のブロックで4段いっしょに消す。平積みより多くじゃまが来る。',
  tspin: 'T のブロックを回し入れて消す。4段もねらう。高く積まれても、掘りながら回し入れをねらう。平積みより多くじゃまが来る。',
  ren: '4列をあけて、そこに3マスだけ入れてから高く積み、つづけて何回も消す。平積みより多くじゃまが来る。',
  any: '盤のようすを見て、4段ねらい・回し入れ・れんぞくから、置くたびに選ぶ。高く積まれたら、消すほうを先にする。',
};
function syncCpuStyle() {
  $('soloCpuStyleNote').textContent = CPU_STYLE_NOTES[document.querySelector('input[name="soloCpuStyle"]:checked').value] || '';
}
document.querySelectorAll('input[name="soloCpuStyle"]').forEach((el) => el.addEventListener('change', syncCpuStyle));
syncCpuStyle();

function quitSolo() {
  stopRun();
  state.role = null;
  state.game = null;
  state.cpu = null;
  showScreen('top');
}

/* ── CPUと対戦（2026-12-14 フィードバックボード）──
   CPU の盤は端末の中だけで動かす（通信しない）。置く所は engine の cpuPlan で決め、
   とっておく・回す・ずらすを少しずつ見せてから、すとんと落とす。送るじゃまはルームの「対戦」と同じ表（engine の attackOf）で、
   来るじゃまは段を消さずに置いたときに入る */
const cpuOn = () => state.role === 'solo' && !!state.cpu;

function cpuTick(now) {
  const c = state.cpu, g = c.g;
  if (c.over || g.over) return;
  if (!c.plan) {
    const flat = c.style === 'flat';
    c.plan = E.cpuPlan(g, { hold: flat ? c.lv.hold : true, miss: c.lv.miss, spread: c.lv.spread, style: c.style, well: c.well, depth: c.lv.depth, pending: c.pending, prev: c.prev })
      || { hold: false, path: ['drop'] };
    c.prev = c.plan.style ? { style: c.plan.style, well: c.plan.well } : null; // おまかせ: 前に選んだ打ち方を続けやすくする
    // 動かし方（とっておく → 回す・ずらす・下まで落とす）。さいごの「置く」は dropAt で
    c.steps = (c.plan.hold ? ['hold'] : []).concat(c.plan.path.filter((a) => a !== 'drop'));
    c.ready = !c.steps.length;
    c.stepAt = now + c.lv.ms * 0.3;
    c.gap = Math.min(c.lv.ms * 0.08, (c.lv.ms * 0.6) / Math.max(1, c.steps.length)); // 手数が多くても、1つ置くまでの時間におさめる
    c.dropAt = now + c.lv.ms;
  }
  let changed = false;
  while (!c.ready && now >= c.stepAt) {
    c.stepAt += c.gap;
    changed = true;
    const step = c.steps.shift();
    if (step === 'hold') E.hold(g);
    else if (step === 'rotr') E.rotate(g, 1);
    else if (step === 'rotl') E.rotate(g, -1);
    else if (step === 'L') E.move(g, -1, 0);
    else if (step === 'R') E.move(g, 1, 0);
    else if (step === 'sd') while (E.move(g, 0, 1));
    if (!c.steps.length) c.ready = true;
    if (g.over) { cpuOut(); return; }
  }
  if (c.ready && now >= c.dropAt) { cpuAfterLock(E.hardDrop(g)); return; }
  if (changed) drawCpu();
}

function cpuAfterLock(res) {
  const c = state.cpu, R = state.run;
  c.plan = null;
  let atk = res.attack || 0;
  const cancel = Math.min(c.pending, atk);
  c.pending -= cancel;
  atk -= cancel;
  if (atk > 0 && R && !R.done) {
    c.sent += atk;
    R.pending = Math.min(E.H, R.pending + atk);
    playSfx('jamain');
    renderJama();
    popClass($('playJama'), 'sb-lines--up');
  }
  if (!res.lines && c.pending > 0 && !c.g.over) {
    const rows = c.pending;
    c.pending = 0;
    E.addGarbage(c.g, rows, E.garbageGaps(rows));
  }
  // 大技・れんぞくは、CPU の盤の下に一言出す（広い画面だけ）
  const tech = techParts(res);
  if (tech.length) { c.tech = tech.join(' '); c.techUntil = Date.now() + CPU_TECH_MS; }
  if (c.g.over) { cpuOut(); return; }
  drawCpu();
}

// CPU の盤がいっぱいになった（あなたの勝ち）
function cpuOut() {
  state.cpu.over = true;
  drawCpu();
  finishRun();
}

// ほかの人の盤の欄に、CPU の盤（広い画面）か名前と送った数（スマホ）を出す
function renderCpu(narrow) {
  const c = state.cpu;
  const wrap = $('others'), list = $('othersList');
  wrap.hidden = narrow;
  list.hidden = !narrow;
  $('othersCol').hidden = narrow;
  $('othersHint').hidden = true;
  const name = 'CPU（' + c.lv.label + '）';
  if (narrow) {
    const li = document.createElement('li');
    li.dataset.name = CPU_NAME;
    const lines = makeElement('span', 'sb-otherlist__lines', '');
    li.append(makeElement('span', 'sb-otherlist__name', 'CPU'), lines); // せまい欄なので強さは出さない
    list.append(li);
    c.el = { box: li, lines, cv: null };
  } else {
    const box = makeElement('div', 'sb-mini sb-mini--cpu');
    box.dataset.name = CPU_NAME;
    const cv = document.createElement('canvas');
    sizeCanvas(cv, CPU_CELL * E.W, CPU_CELL * E.H);
    const lines = makeElement('div', 'sb-mini__lines', '');
    const tech = makeElement('div', 'sb-mini__tech', '');
    box.append(makeElement('div', 'sb-mini__name', name), lines, cv, tech);
    wrap.append(box);
    c.el = { box, lines, cv, tech };
  }
  if (sendHits[CPU_NAME]) applyHit(c.el.box, CPU_NAME);
  drawCpu();
}
const CPU_CELL = 14;

function drawCpu() {
  const c = state.cpu;
  if (!c || !c.el || !c.el.box.isConnected) return;
  const g = c.g;
  c.el.lines.textContent = (c.el.cv ? '送った' : '') + c.sent + '段' + (c.over ? '・ここまで' : '');
  c.el.box.classList.toggle(c.el.cv ? 'is-off' : 'is-out', c.over);
  if (!c.el.cv) return;
  const tech = c.tech && Date.now() < c.techUntil ? c.tech : '';
  if (c.el.tech.textContent !== tech) c.el.tech.textContent = tech;
  const ctx = c.el.cv.getContext('2d');
  drawWell(ctx, g.board, CPU_CELL);
  const p = g.piece;
  if (p && !g.over) p.cells.forEach(([cx, cy]) => { if (p.y + cy >= 0) cellRect(ctx, (p.x + cx) * CPU_CELL, (p.y + cy) * CPU_CELL, CPU_CELL, COLORS[p.kind]); });
}

/* ── ボタン ── */
function submitOnEnter(input, handler) {
  input.addEventListener('keydown', (event) => {
    // 日本語入力の確定の Enter では送らない（Safari は確定の Enter を isComposing=false・keyCode 229 で届ける）
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) handler();
  });
}

$('btnGoCreate').addEventListener('click', () => {
  setError('createError', '');
  showScreen('create');
});
$('btnGoJoin').addEventListener('click', () => {
  setError('joinError', '');
  $('joinLinkHint').hidden = true;
  showScreen('join');
});
$('btnGoSolo').addEventListener('click', () => showScreen('solo'));
$('btnGoWatch').addEventListener('click', () => {
  setError('watchError', '');
  showScreen('watch-join');
});
['btnCreateBack', 'btnJoinBack', 'btnWatchBack', 'btnSoloBack', 'btnWatchEndTop'].forEach((id) => {
  $(id).addEventListener('click', () => showScreen('top'));
});
$('btnCreateRoom').addEventListener('click', createRoom);
$('btnJoinRoom').addEventListener('click', joinRoom);
submitOnEnter($('hostName'), createRoom);
submitOnEnter($('guestName'), joinRoom);
submitOnEnter($('joinCode'), joinRoom);
$('btnSoloStart').addEventListener('click', startSolo);
['soloSfx', 'roomSfx'].forEach((name) => {
  document.querySelectorAll('input[name="' + name + '"]').forEach((el) => {
    el.addEventListener('change', () => { if (el.checked) setSfx(el.value === 'on'); });
  });
});
['soloBgm', 'roomBgm'].forEach((name) => {
  document.querySelectorAll('input[name="' + name + '"]').forEach((el) => {
    el.addEventListener('change', () => { if (el.checked) setBgm(el.value === 'on'); });
  });
});
syncBgmInputs();
// 画面が裏に回ったら止める（tick は裏では回らないので、ここで見る）。もどったら tick が流しなおす
document.addEventListener('visibilitychange', syncBgm);
syncSfxInputs();
// 入のままで読み込み直したときは、音を鳴らせるのが押したあとからなので、押すたびに起こす
['pointerdown', 'keydown'].forEach((type) => document.addEventListener(type, ensureAudio, { capture: true, passive: true }));
// 音楽は、押した操作の中で1回 play() しておく（pointerdown は Safari では「押した操作」に数えないので、離したとき）
['pointerup', 'click', 'keydown'].forEach((type) => document.addEventListener(type, unlockBgm, { capture: true, passive: true }));

function openWatchFromForm() {
  const code = normalizeRoomCode($('watchCode').value);
  const imeError = roomCodeImeError(code);
  if (imeError) {
    setError('watchError', imeError);
    return;
  }
  if (!ROOM_CODE_PATTERN.test(code)) {
    setError('watchError', 'ルームコードは6文字で入れてね');
    return;
  }
  setError('watchError', '');
  enterWatch(code, true);
}
$('btnWatchOpen').addEventListener('click', openWatchFromForm);
submitOnEnter($('watchCode'), openWatchFromForm);

$('btnCopyCode').addEventListener('click', (event) => RoomkRTDB.copyRoomCode(state.roomCode, event.currentTarget));
$('btnCopyLink').addEventListener('click', (event) => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkRTDB.copyRoomLink(state.roomCode, event.currentTarget);
});
// 別の端末（スマホ・タブレット）で入る人向けに、参加用のリンクを QR コードで大きく出す（共通の RoomkQR、room-qr.js）
$('btnShowQr').addEventListener('click', () => {
  if (!state.roomCode || !ROOM_CODE_PATTERN.test(state.roomCode)) {
    toast('ルームコードがありません');
    return;
  }
  RoomkQR.show(state.roomCode);
});
$('btnOpenWatch').addEventListener('click', () => {
  if (state.role !== 'host' || !state.roomCode) return;
  // ポップアップブロックを避けるため、クリックの中で同期的に開く。noopener で元のタブと切り離す
  window.open(location.pathname + '?watch=' + state.roomCode, '_blank', 'noopener');
});
$('btnLeave').addEventListener('click', leaveRoom);
$('btnOverlayLeave').addEventListener('click', leaveRoom);

$('lobbyHost').addEventListener('change', saveSettings);
$('btnStartGame').addEventListener('click', startGame);
$('btnWatchEnd').addEventListener('click', endEarly);
$('btnSpectate').addEventListener('click', () => setSpectating(true));
$('btnWatchMine').addEventListener('click', () => setSpectating(false));
$('btnWatchLeave').addEventListener('click', leaveWatch);
$('btnPlayEnd').addEventListener('click', () => {
  if (state.role === 'host') endEarly();
  else if (state.role === 'guest') leaveRoom();
  else if (state.role === 'solo' && state.run && !state.run.done) {
    const g = state.game;
    const sprintMs = state.run.sprint ? sprintElapsed(state.run) : null;
    stopRun();
    window.RoomkStats?.count('solo-finish');
    showSoloResult(g, sprintMs);
  }
});
$('btnPause').addEventListener('click', () => setPaused(true));
$('btnResume').addEventListener('click', () => setPaused(false));
$('btnAgain').addEventListener('click', () => {
  if (state.role === 'solo') startSolo();
  else if (state.role === 'host') playAgain();
});
$('btnResultTop').addEventListener('click', quitSolo);

// 参加用のリンクでひらいたとき: コードを入れた状態で参加画面を開き、名前だけ入れてもらう（コード欄は直せるように残す）
function openJoinFromLink(code) {
  setError('joinError', '');
  $('joinCode').value = code;
  $('joinLinkHint').hidden = false;
  showScreen('join');
  $('guestName').focus({ preventScroll: true });
}

// 再読み込みなどで、保存した記録から同じルームへ戻る
function resumeFromSession() {
  if (!loadSession()) return;
  tryReconnect().then((reconnected) => {
    if (!reconnected && !state.roomRef) clearSession();
  });
}

showScreen('top');
const startParams = new URLSearchParams(location.search);
const watchParam = startParams.get('watch');
const roomParam = startParams.get('room');
if (watchParam !== null) {
  // みんなにみせる画面の入口。このタブでホスト・参加者として戻らないよう、再接続の記録は先に消す
  clearSession();
  const watchCode = normalizeRoomCode(watchParam);
  if (ROOM_CODE_PATTERN.test(watchCode)) {
    enterWatch(watchCode).then((ok) => {
      if (!ok) history.replaceState(null, '', location.pathname);
    });
  } else {
    toast('ルームコードが正しくないよ');
    history.replaceState(null, '', location.pathname);
  }
} else if (roomParam !== null) {
  // 参加用のリンク（?room=コード）の入口。コードを入れた状態で参加画面を開く。コードはつないだときにアドレスから外す（connectToRoom）
  const linkCode = normalizeRoomCode(roomParam);
  const saved = loadSession();
  if (!ROOM_CODE_PATTERN.test(linkCode)) {
    toast('ルームコードが正しくないよ');
    history.replaceState(null, '', location.pathname);
    resumeFromSession();
  } else if (saved && saved.roomCode === linkCode) {
    // 同じルームの記録が残っていれば、名前を入れなおさずに戻る。戻れなければ参加画面へ
    tryReconnect().then((reconnected) => {
      if (reconnected || state.roomRef) return;
      clearSession();
      openJoinFromLink(linkCode);
    });
  } else {
    // 別のルームの記録が残っていても、ひらいたリンクのルームを優先する
    if (saved) clearSession();
    openJoinFromLink(linkCode);
  }
} else {
  // ルームにいる途中で再読み込みしたときは、同じルームに戻る
  resumeFromSession();
}
