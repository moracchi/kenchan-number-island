// ブロックの絵。画像ファイルは使わず、ぜんぶ canvas に描く。
// 1 枚の面は 100×100 の座標で描き、TILE ピクセルに拡大する。
(() => {
  // 古い iPad の Safari には roundRect がない
  CanvasRenderingContext2D.prototype.roundRect ??= function (x, y, w, h, r) {
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
  };
  const TILE = 128;
  const layers = [];      // canvas の配列。番号がテクスチャ配列の層になる
  const faces = {};       // blockId -> { front, side, top, bottom, topAlt }

  // ---- 色の道具 ----
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, t) => {
    const A = rgb(a), B = rgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };
  const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  function tile(draw) {
    const c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d');
    g.scale(TILE / 100, TILE / 100);
    g.lineCap = g.lineJoin = 'round';
    draw(g);
    layers.push(c);
    return layers.length - 1;
  }

  // ---- 図形の道具 ----
  const fill = (g, color, d) => { g.fillStyle = color; g.fill(new Path2D(d)); };
  const line = (g, color, w, d) => { g.strokeStyle = color; g.lineWidth = w; g.stroke(new Path2D(d)); };
  const dot = (g, color, x, y, rx, ry = rx, rot = 0) => {
    g.fillStyle = color;
    g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill();
  };
  const eyes = (g, ink, x1, x2, y, r = 4.2) => {
    for (const x of [x1, x2]) { dot(g, ink, x, y, r, r * 1.15); dot(g, '#fff', x + r * 0.3, y - r * 0.4, r * 0.34); }
  };

  // つみきの地: ふちが少し明るく、かどに丸みがあるように見せる
  function wood(g, color, seed) {
    g.fillStyle = mix(color, '#000000', 0.2);
    g.fillRect(0, 0, 100, 100);
    g.fillStyle = mix(color, '#ffffff', 0.2);
    g.beginPath(); g.roundRect(1.6, 1.6, 96.8, 96.8, 8); g.fill();
    g.fillStyle = color;
    g.beginPath(); g.roundRect(4.2, 4.6, 91.6, 92, 6.5); g.fill();
    // うっすら木目
    const r = random(seed);
    g.save();
    g.beginPath(); g.roundRect(4.2, 4.6, 91.6, 92, 6.5); g.clip();
    g.globalAlpha = 0.07;
    for (let i = 0; i < 7; i++) {
      const y = 8 + i * 13 + r() * 6, b = (r() - 0.5) * 9;
      line(g, i % 2 ? '#000' : '#fff', 1 + r() * 1.6, `M0 ${y} C30 ${y + b} 65 ${y - b} 100 ${y + b * 0.4}`);
    }
    g.restore();
  }

  // ---- 数字（フォントにたよらず線で描く） ----
  const DIGITS = {
    1: 'M39 31 L53 21 L53 80',
    2: 'M32 37 C32 14 68 14 68 37 C68 53 35 62 32 80 L70 80',
    3: 'M33 29 C41 14 67 16 66 34 C65 47 52 49 47 49 C54 49 70 51 69 65 C68 84 38 86 31 71',
    4: 'M59 81 L59 20 L28 62 L74 62',
    5: 'M66 21 L38 21 L35 48 C45 40 70 42 69 62 C68 85 38 86 31 72',
    6: 'M62 20 C42 29 32 46 32 62 C32 86 69 86 69 62 C69 42 38 42 33 60',
    7: 'M31 21 L69 21 C58 40 49 58 46 81',
    8: 'M50 48 C28 42 32 19 50 19 C68 19 72 42 50 48 C26 54 26 82 50 82 C74 82 74 54 50 48 Z',
    9: 'M68 40 C68 15 32 15 32 40 C32 60 64 60 68 42 C68 60 58 74 43 82',
  };

  // ---- 上の面の点。その数だけならぶ ----
  const PIPS = {
    1: [[50, 50]],
    2: [[31, 50], [69, 50]],
    3: [[50, 29], [29, 67], [71, 67]],
    4: [[32, 32], [68, 32], [32, 68], [68, 68]],
    5: [0, 1, 2, 3, 4].map((i) => [50 + 25 * Math.sin(i * 1.2566), 50 - 25 * Math.cos(i * 1.2566)]),
    6: [[33, 25], [67, 25], [33, 50], [67, 50], [33, 75], [67, 75]],
    7: [[50, 50], ...[0, 1, 2, 3, 4, 5].map((i) => [50 + 27 * Math.cos(i * 1.0472), 50 + 27 * Math.sin(i * 1.0472)])],
    8: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [50 + 29 * Math.cos(i * 0.7854 + 0.3927), 50 + 29 * Math.sin(i * 0.7854 + 0.3927)]),
    9: [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [26 + x * 24, 26 + y * 24])),
  };

  // ---- 顔 ----
  const FACES = {
    // イッカク: つの 1 本
    1(g, b) {
      fill(g, b.light, 'M5 72 C22 56 78 56 95 72 L95 91 Q95 96 89 96 L11 96 Q5 96 5 91 Z');
      fill(g, '#fff6dc', 'M43 45 L51 7 L58 45 Z');
      line(g, '#d9b873', 2.4, 'M44.5 38 L56.5 34 M46 29 L55 25.5 M47.8 20 L53.5 17.5');
      eyes(g, b.ink, 25, 75, 56, 5);
      line(g, b.ink, 3.2, 'M42 70 Q50 78 58 70');
      dot(g, '#f3a7ad', 17, 69, 5, 3.4); dot(g, '#f3a7ad', 83, 69, 5, 3.4);
    },
    // ウサギ: みみ 2 本
    2(g, b) {
      dot(g, b.light, 34, 29, 10, 22, -0.14); dot(g, b.light, 66, 29, 10, 22, 0.14);
      dot(g, '#e88aa0', 34.5, 31, 4.6, 14, -0.14); dot(g, '#e88aa0', 65.5, 31, 4.6, 14, 0.14);
      dot(g, b.light, 50, 68, 34, 24);
      eyes(g, b.ink, 36, 64, 63, 4.6);
      fill(g, '#d9607d', 'M45.5 70 L54.5 70 L50 75.5 Z');
      line(g, b.ink, 2.6, 'M50 75.5 Q49 82 42.5 80.5 M50 75.5 Q51 82 57.5 80.5');
    },
    // トリケラ: つの 3 本
    3(g, b) {
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (1 + i / 6);
        dot(g, b.light, 50 + 37 * Math.cos(a), 55 + 37 * Math.sin(a), 8.5);
      }
      dot(g, '#3f8149', 50, 55, 37, 37);
      fill(g, b.color, 'M22 52 C22 36 78 36 78 52 C78 72 66 92 50 92 C34 92 22 72 22 52 Z');
      fill(g, '#fff3d2', 'M27 47 L21 17 L39 41 Z M73 47 L79 17 L61 41 Z');
      fill(g, '#fff3d2', 'M43 71 L50 51 L57 71 Z');
      eyes(g, b.ink, 34, 66, 60, 4.6);
      line(g, b.ink, 2.8, 'M41 82 Q50 87 59 82');
    },
    // チョウチョ: はね 4 枚
    4(g, b) {
      dot(g, b.light, 28, 33, 22, 18, 0.6); dot(g, b.light, 72, 33, 22, 18, -0.6);
      dot(g, '#f6b9d8', 30, 71, 17, 14, -0.6); dot(g, '#f6b9d8', 70, 71, 17, 14, 0.6);
      dot(g, b.color, 25, 31, 8); dot(g, b.color, 75, 31, 8);
      dot(g, b.color, 28, 73, 5.5); dot(g, b.color, 72, 73, 5.5);
      line(g, b.ink, 2.6, 'M46 30 Q43 17 34 13 M54 30 Q57 17 66 13');
      g.fillStyle = b.ink; g.beginPath(); g.roundRect(39, 28, 22, 57, 11); g.fill();
      dot(g, '#fff', 45.2, 42, 4); dot(g, '#fff', 54.8, 42, 4);
      dot(g, b.ink, 45.8, 42.6, 2.1); dot(g, b.ink, 54.2, 42.6, 2.1);
      line(g, '#fff', 2.2, 'M46 52 Q50 56 54 52');
    },
    // ヒトデ: うで 5 本
    5(g, b) {
      let d = '';
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 22 : 38;
        d += `${i ? 'L' : 'M'}${50 + r * Math.cos(a)} ${54 + r * Math.sin(a)} `;
      }
      g.strokeStyle = b.light; g.lineWidth = 13; const p = new Path2D(d + 'Z'); g.stroke(p); g.fillStyle = b.light; g.fill(p);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + i * Math.PI * 0.4;
        dot(g, b.color, 50 + 33 * Math.cos(a), 54 + 33 * Math.sin(a), 3.2);
      }
      eyes(g, b.ink, 41, 59, 50, 4.4);
      line(g, b.ink, 3, 'M42 61 Q50 70 58 61');
    },
    // ハチ: あし 6 本、かおは六角形
    6(g, b) {
      line(g, b.ink, 4.2, 'M27 40 L11 31 M25 54 L9 54 M27 68 L11 77 M73 40 L89 31 M75 54 L91 54 M73 68 L89 77');
      line(g, b.ink, 2.8, 'M42 25 Q39 14 31 11 M58 25 Q61 14 69 11');
      const hex = 'M50 20 L79 37 L79 71 L50 88 L21 71 L21 37 Z';
      fill(g, b.light, hex);
      g.save(); g.clip(new Path2D(hex));
      g.fillStyle = b.ink; g.fillRect(10, 66, 80, 6.5); g.fillRect(10, 78, 80, 12);
      g.restore();
      line(g, b.ink, 3.4, hex);
      eyes(g, b.ink, 39, 61, 46, 4.6);
      line(g, b.ink, 2.8, 'M43 56 Q50 62 57 56');
    },
    // テントウムシ: ほし 7 つ
    7(g, b) {
      fill(g, b.ink, 'M18 34 C18 0 82 0 82 34 Z');
      dot(g, '#fff', 37, 22, 6.4); dot(g, '#fff', 63, 22, 6.4);
      dot(g, b.ink, 38.5, 23, 3.2); dot(g, b.ink, 61.5, 23, 3.2);
      line(g, b.ink, 2.6, 'M50 34 L50 95');
      for (const [x, y, r] of [[50, 46, 8], [26, 49, 7], [74, 49, 7], [31, 68, 7], [69, 68, 7], [25, 86, 6], [75, 86, 6]]) dot(g, b.ink, x, y, r);
    },
    // タコ: あし 8 本
    8(g, b) {
      for (let i = 0; i < 8; i++) {
        const x = 12.5 + i * 10.7, s = i < 4 ? -1 : 1;
        line(g, '#6f87d8', 8, `M${50 + (x - 50) * 0.6} 58 Q${x} 68 ${x + s * 1.5} 87`);
        dot(g, b.light, x + s * 1.5, 87, 2.2);
      }
      fill(g, '#6f87d8', 'M20 41 C20 2 80 2 80 41 C80 60 70 67 50 67 C30 67 20 60 20 41 Z');
      dot(g, b.light, 36, 18, 6, 3.6, -0.6);
      eyes(g, b.ink, 37, 63, 41, 5.2);
      dot(g, b.ink, 50, 54, 4.6); dot(g, '#f0939f', 50, 54.6, 2.4);
    },
    // キュウビ: しっぽ 9 本
    9(g, b) {
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI / 2 + (i - 4) * 0.39;
        const x = 50 + 33 * Math.cos(a), y = 58 + 37 * Math.sin(a);
        dot(g, i % 2 ? '#e2a566' : '#efbd80', x, y, 14, 6.4, a);
        dot(g, '#fff6e6', 50 + 43 * Math.cos(a), 58 + 47 * Math.sin(a), 4.6, 4.2, a);
      }
      fill(g, '#c97b3c', 'M28 64 L27 35 L43 47 L57 47 L73 35 L72 64 C70 80 58 91 50 93 C42 91 30 80 28 64 Z');
      fill(g, b.light, 'M28 66 C38 64 46 72 50 84 C54 72 62 64 72 66 C69 81 58 91 50 93 C42 91 31 81 28 66 Z');
      eyes(g, b.ink, 39, 61, 61, 4);
      dot(g, b.ink, 50, 84, 4, 3.2);
    },
  };

  for (const b of KAZU.numbers) {
    const tint = mix(b.color, b.light, 0.62);
    faces[b.id] = {
      front: tile((g) => { wood(g, b.color, b.id); FACES[b.id](g, b); }),
      side: tile((g) => {
        wood(g, b.color, b.id + 20);
        line(g, mix(b.color, b.ink, 0.35), 13, DIGITS[b.id]);
        g.translate(-1, -1.6);
        line(g, tint, 11.5, DIGITS[b.id]);
      }),
      top: tile((g) => {
        wood(g, b.color, b.id + 40);
        const r = b.id > 6 ? 7.4 : 8.6;
        for (const [x, y] of PIPS[b.id]) {
          dot(g, mix(b.color, b.ink, 0.35), x + 0.8, y + 1.2, r);
          dot(g, tint, x - 0.4, y - 0.4, r * 0.9);
        }
      }),
      bottom: tile((g) => wood(g, b.color, b.id + 60)),
    };
  }

  // ---- 地形 ----
  const T = KAZU.terrain;
  const speckle = (g, seed, count, colors, min, max) => {
    const r = random(seed);
    for (let i = 0; i < count; i++) {
      g.globalAlpha = 0.25 + r() * 0.4;
      const s = min + r() * (max - min);
      dot(g, colors[(r() * colors.length) | 0], r() * 100, r() * 100, s, s * (0.6 + r() * 0.4), r() * 3);
    }
    g.globalAlpha = 1;
  };
  // 芝生は 2 色の市松もよう。マスを数えやすい
  const lawn = (color, seed) => tile((g) => {
    g.fillStyle = color; g.fillRect(0, 0, 100, 100);
    const r = random(seed);
    for (let i = 0; i < 46; i++) {
      const x = r() * 100, y = r() * 100;
      g.globalAlpha = 0.35;
      line(g, r() > 0.5 ? mix(color, '#ffffff', 0.35) : mix(color, '#2c5a30', 0.35), 1.5, `M${x} ${y} l${(r() - 0.5) * 5} ${-4 - r() * 4}`);
    }
    g.globalAlpha = 1;
  });
  const soilBase = (g, seed) => {
    g.fillStyle = '#9a7050'; g.fillRect(0, 0, 100, 100);
    speckle(g, seed, 26, ['#7f5a3f', '#b58a66', '#c9a27c'], 1.6, 5);
  };
  const soil = tile((g) => soilBase(g, 5));
  const grassSide = tile((g) => {
    soilBase(g, 6);
    let d = 'M0 0 L100 0 L100 26 ';
    for (let i = 4; i >= 0; i--) d += `Q${i * 20 + 10} ${i % 2 ? 44 : 37} ${i * 20} 26 `;
    g.save(); g.translate(0, 3); fill(g, '#7a5539', d + 'Z'); g.restore();
    fill(g, '#8fbf6a', d + 'Z');
    g.fillStyle = '#a6d07f'; g.fillRect(0, 0, 100, 5);
  });
  faces[T.GRASS] = { top: lawn('#94c56f', 1), topAlt: lawn('#86b863', 2), side: grassSide, bottom: soil };
  faces[T.SOIL] = { side: soil };
  faces[T.ROCK] = {
    side: tile((g) => {
      g.fillStyle = '#8d8f9a'; g.fillRect(0, 0, 100, 100);
      const shades = ['#979aa6', '#83858f', '#9fa1ab', '#8a8c99'];
      [[2, 2, 54, 44], [59, 2, 39, 30], [59, 35, 39, 40], [2, 49, 30, 49], [35, 49, 21, 49], [59, 78, 39, 20]].forEach(([x, y, w, h], i) => {
        g.fillStyle = shades[i % 4]; g.beginPath(); g.roundRect(x, y, w, h, 7); g.fill();
      });
      speckle(g, 9, 10, ['#b4b6c0', '#74767f'], 1, 2.6);
    }),
  };
  faces[T.TRUNK] = {
    side: tile((g) => {
      g.fillStyle = '#80583a'; g.fillRect(0, 0, 100, 100);
      const r = random(12);
      for (let i = 0; i < 9; i++) {
        const x = 5 + i * 11.2;
        line(g, i % 2 ? '#6a4529' : '#97704c', 2.5 + r() * 3, `M${x} 0 C${x + r() * 7 - 3} 35 ${x + r() * 7 - 3} 65 ${x} 100`);
      }
    }),
    top: tile((g) => {
      g.fillStyle = '#80583a'; g.fillRect(0, 0, 100, 100);
      [[42, '#d7b184'], [32, '#c69a6b'], [27, '#d7b184'], [17, '#c69a6b'], [12, '#d7b184']].forEach(([r, c]) => dot(g, c, 50, 50, r));
    }),
  };
  faces[T.LEAF] = {
    side: tile((g) => {
      g.fillStyle = '#4f9466'; g.fillRect(0, 0, 100, 100);
      const r = random(31);
      for (let i = 0; i < 34; i++) dot(g, ['#5fa674', '#437f58', '#6fb57f', '#4a8a60'][i % 4], r() * 100, r() * 100, 9, 5, r() * 3);
    }),
  };
  // お花畑の芝生（上面にカラフルな小花を散らす）
  const flowerLawn = (color, seed) => tile((g) => {
    g.fillStyle = color; g.fillRect(0, 0, 100, 100);
    const r = random(seed);
    for (let i = 0; i < 38; i++) {
      const x = r() * 100, y = r() * 100;
      g.globalAlpha = 0.32;
      line(g, r() > 0.5 ? mix(color, '#ffffff', 0.35) : mix(color, '#2c5a30', 0.35), 1.5, `M${x} ${y} l${(r() - 0.5) * 5} ${-4 - r() * 4}`);
    }
    g.globalAlpha = 1;
    const petals = ['#fff6f0', '#ffe36e', '#f8a5be', '#9fd7f9', '#f7b97e'];
    for (let i = 0; i < 6; i++) {
      const fx = 14 + r() * 72, fy = 14 + r() * 72, col = petals[(r() * petals.length) | 0];
      for (let k = 0; k < 5; k++) {
        const a = k * Math.PI * 0.4 + r() * 0.2;
        dot(g, col, fx + Math.cos(a) * 4.4, fy + Math.sin(a) * 4.4, 3.2, 3.2);
      }
      dot(g, '#f4ba30', fx, fy, 2.5);
    }
  });
  faces[T.FLOWER] = { top: flowerLawn('#94c56f', 41), topAlt: flowerLawn('#86b863', 42), side: grassSide, bottom: soil };
  // さくらの葉っぱ（ピンク系のやわらかな重なり）
  faces[T.SAKURA] = {
    side: tile((g) => {
      g.fillStyle = '#f3adc2'; g.fillRect(0, 0, 100, 100);
      const r = random(53);
      for (let i = 0; i < 38; i++) dot(g, ['#f9c9d8', '#e690ac', '#ffe3ed', '#eb9db7'][i % 4], r() * 100, r() * 100, 9.5, 5.5, r() * 3);
    }),
  };
  // あたたかな砂ブロック（南東の砂浜・砂場エリア用）
  faces[T.SAND] = {
    side: tile((g) => {
      g.fillStyle = '#e6d39c'; g.fillRect(0, 0, 100, 100);
      g.globalAlpha = 0.22;
      for (let y = 14; y < 100; y += 22) {
        line(g, '#cbb374', 3.2, `M0 ${y} Q25 ${y - 4} 50 ${y} T100 ${y}`);
      }
      g.globalAlpha = 1;
      speckle(g, 67, 28, ['#d4be82', '#f3e7c2', '#c8ae6e'], 1.3, 3.6);
    }),
  };
  // 夜でもあたたかく光る「ほしランタン」ブロック
  const lanternFrame = (g, drawStar) => {
    // 外枠の木フレーム
    g.fillStyle = '#5c3c24'; g.fillRect(0, 0, 100, 100);
    g.fillStyle = '#8b5e3c'; g.beginPath(); g.roundRect(3, 3, 94, 94, 8); g.fill();
    // 内側のあたたかい光のグラデーション
    const grad = g.createRadialGradient(50, 50, 6, 50, 50, 44);
    grad.addColorStop(0, '#fffef2');
    grad.addColorStop(0.55, '#ffea8a');
    grad.addColorStop(1, '#f4b942');
    g.fillStyle = grad;
    g.beginPath(); g.roundRect(12, 12, 76, 76, 9); g.fill();
    // 格子のかざり
    line(g, '#a97449', 3.2, 'M12 12 L88 12 L88 88 L12 88 Z');
    if (drawStar) {
      let d = '';
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 12 : 26;
        d += `${i ? 'L' : 'M'}${50 + r * Math.cos(a)} ${51 + r * Math.sin(a)} `;
      }
      fill(g, '#fff9d6', d + 'Z');
      line(g, '#e59c24', 3, d + 'Z');
      dot(g, '#ffffff', 25, 25, 3.2); dot(g, '#ffffff', 75, 27, 2.4); dot(g, '#ffffff', 73, 74, 3);
    } else {
      dot(g, '#fff9d6', 50, 50, 16);
      line(g, '#e59c24', 2.4, 'M50 24 L50 76 M24 50 L76 50');
    }
  };
  faces[T.LANTERN] = {
    side: tile((g) => lanternFrame(g, true)),
    top: tile((g) => lanternFrame(g, false)),
    bottom: tile((g) => lanternFrame(g, false)),
  };

  // ---- 画面下のアイコン（ななめから見たブロック） ----
  function icon(id, size) {
    const f = faces[id] || faces[T.ROCK], c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d'), s = size / 100, t = TILE;
    const face = (layer, a, b, cc, d, e, ff, shade) => {
      g.setTransform(a * s / t, b * s / t, cc * s / t, d * s / t, e * s, ff * s);
      g.drawImage(layers[layer], 0, 0);
      if (shade) { g.fillStyle = `rgba(20,16,40,${shade})`; g.fillRect(0, 0, t, t); }
    };
    face(f.top ?? f.side, 42, 21, -42, 21, 50, 5, 0);
    face(f.front ?? f.side, 42, 21, 0, 47, 8, 26, 0.06);
    face(f.side, 42, -21, 0, 47, 50, 47, 0.26);
    return c;
  }

  KAZU.art = { TILE, layers, faces, icon, rgb, random };
})();
