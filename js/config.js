// ゲームの調整はだいたいこのファイルでできる。
window.KAZU = window.KAZU || {};

KAZU.config = {
  // 世界の広さ（マス）。広げても、保存ずみの世界はまんなかに引きつがれる。
  size: 80,
  height: 64,       // 島の底から空のてっぺんまで（地面から上に 52 マス積める）
  ground: 12,       // 平らな地面の高さ（既存セーブ互換のため 12 を維持）
  seed: 9,

  player: {
    width: 0.6,
    height: 1.75,
    eye: 1.6,
    eyeSneak: 1.4,
    walk: 4.4,
    sprint: 6.2,
    sneak: 1.6,
    fly: 10,
    flySprint: 18,
    jump: 8.6,      // 1.3 マスくらい跳べる
    gravity: 28,
    reach: 7,       // 手がとどく距離
  },

  // iPad のタッチ操作
  touch: {
    look: 0.0038,    // なぞったときに向きが変わる速さ
    slop: 10,        // これ以上ゆびが動いたら「なぞる」とみなす（ピクセル）
    hold: 0.36,      // ながおしと みなす秒数
    digRepeat: 0.3,  // おしたまま つぎを こわすまでの秒数
    reach: 10,       // さわって とどく距離
  },

  repeatDelay: 0.24, // ボタン押しっぱなしで次をおく・こわすまでの秒数
  fov: 72,
  sensitivity: 0.0022,
};

// 数字ブロック 1〜9。どの動物も「その数」だけ何かを持っている。
// id は保存データに入るので、あとから番号を変えないこと。
KAZU.numbers = [
  { id: 1, name: 'イッカク',     hint: 'つのが 1ぽん',   color: '#86c5e3', ink: '#1f4a66', light: '#e4f4fb' },
  { id: 2, name: 'ウサギ',       hint: 'みみが 2ほん',   color: '#f3b3c1', ink: '#7c3049', light: '#fff0f1' },
  { id: 3, name: 'トリケラ',     hint: 'つのが 3ぼん',   color: '#5ea562', ink: '#163f25', light: '#c5e3a8' },
  { id: 4, name: 'チョウチョ',   hint: 'はねが 4まい',   color: '#8a6cc8', ink: '#2e1c58', light: '#d9c8f5' },
  { id: 5, name: 'ヒトデ',       hint: 'うでが 5ほん',   color: '#f48a45', ink: '#6d2a0c', light: '#ffd2a3' },
  { id: 6, name: 'ハチ',         hint: 'あしが 6ぽん',   color: '#f5c531', ink: '#4d3708', light: '#fff0b0' },
  { id: 7, name: 'テントウムシ', hint: 'ほしが 7つ',     color: '#d63c37', ink: '#3a0f12', light: '#ffc9bd' },
  { id: 8, name: 'タコ',         hint: 'あしが 8ほん',   color: '#39509e', ink: '#101b45', light: '#a9b8ec' },
  { id: 9, name: 'キュウビ',     hint: 'しっぽが 9ほん', color: '#a8673a', ink: '#3b1c0a', light: '#f3d6b0' },
];

// 地形・しぜん・ひかりブロック。id 10〜63 があき番号。
KAZU.terrain = {
  GRASS: 10, SOIL: 11, ROCK: 12, TRUNK: 13, LEAF: 14,
  FLOWER: 15, SAKURA: 16, SAND: 17, LANTERN: 18,
};
KAZU.nature = [
  { id: 10, name: 'しばふ',       hint: 'みどりの じめん',   color: '#8fbf6a' },
  { id: 11, name: 'つち',         hint: 'やわらかい つち',   color: '#9a7050' },
  { id: 12, name: 'いわ',         hint: 'かたい いし',       color: '#8d8f9a' },
  { id: 13, name: 'みき',         hint: 'きの みき',         color: '#80583a' },
  { id: 14, name: 'はっぱ',       hint: 'みどりの はっぱ',   color: '#4f9466' },
  { id: 15, name: 'おはなばたけ', hint: 'はなが さくよ',     color: '#a8cf74' },
  { id: 16, name: 'さくら',       hint: 'ピンクの はなびら', color: '#f3adc2' },
  { id: 17, name: 'すな',         hint: 'さらさら すな',     color: '#e6d39c' },
  { id: 18, name: 'ほしランタン', hint: 'よるも ピカッと',   color: '#ffe57f', glow: true },
];
KAZU.terrainInfo = Object.fromEntries(KAZU.nature.map((b) => [b.id, b]));

// version.js から呼ばれる
KAZU.release = function (info) {
  if (!KAZU.current) KAZU.current = info;
  else if (info.version !== KAZU.current.version && KAZU.onUpdate) KAZU.onUpdate(info);
};
