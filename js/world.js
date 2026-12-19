// 世界のデータ。1 マス = 1 バイト（下位 6 ビットがブロック id、上位 2 ビットが顔の向き）。
(() => {
  const C = KAZU.config, T = KAZU.terrain;
  const W = C.size, H = C.height, STRIDE_Y = W * W;
  const LIGHT_MAX = 13; // ほしランタンの最大光量（周囲の空気へ 12→11→…→1 と広がる）
  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  class World {
    constructor() {
      this.size = W; this.height = H;
      this.cells = new Uint8Array(W * W * H);
      this.light = new Uint8Array(W * W * H);
      this.generate();
    }
    index(x, y, z) { return x + W * (z + W * y); }
    inside(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < W; }
    get(x, y, z) { return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] & 63 : 0; }
    getLight(x, y, z) { return this.inside(x, y, z) ? this.light[this.index(x, y, z)] : 0; }
    dir(x, y, z) { return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] >> 6 : 0; }
    raw(x, y, z) { return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] : 0; }
    setRaw(x, y, z, v) { if (this.inside(x, y, z)) this.cells[this.index(x, y, z)] = v; }
    set(x, y, z, id, dir = 0) { this.setRaw(x, y, z, id | (dir << 6)); }

    // ---- ほしランタンのブロック光源（BFS による光伝播） ----
    rebuildLight() {
      const cells = this.cells, light = this.light, len = cells.length, lantern = T.LANTERN;
      light.fill(0);
      const q = [];
      for (let i = 0; i < len; i++) {
        if ((cells[i] & 63) === lantern) {
          light[i] = LIGHT_MAX;
          q.push(i);
        }
      }
      for (let head = 0; head < q.length; head++) {
        const idx = q[head], lv = light[idx];
        if (lv <= 1) continue;
        const y = (idx / STRIDE_Y) | 0, rem = idx - y * STRIDE_Y;
        const z = (rem / W) | 0, x = rem - z * W;
        const nextLv = lv - 1;
        for (let d = 0; d < 6; d++) {
          const nx = x + DIRS[d][0], ny = y + DIRS[d][1], nz = z + DIRS[d][2];
          if (nx < 0 || ny < 0 || nz < 0 || nx >= W || ny >= H || nz >= W) continue;
          const nIdx = nx + W * (nz + W * ny);
          if ((cells[nIdx] & 63) === 0 && light[nIdx] < nextLv) {
            light[nIdx] = nextLv;
            q.push(nIdx);
          }
        }
      }
    }

    // 1 マス変更時の増分ライト更新。光が変わった範囲ボックスを返す（チャンク再構築用）
    updateLightAt(x, y, z, oldId, newId) {
      let x0 = x, y0 = y, z0 = z, x1 = x, y1 = y, z1 = z;
      if (!this.inside(x, y, z)) return { x0, y0, z0, x1, y1, z1 };
      const cells = this.cells, light = this.light, lantern = T.LANTERN;
      const idx = this.index(x, y, z);
      const addQ = [], remQ = [];
      const mark = (px, py, pz) => {
        if (px < x0) x0 = px; if (px > x1) x1 = px;
        if (py < y0) y0 = py; if (py > y1) y1 = py;
        if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
      };

      if (newId === lantern) {
        light[idx] = LIGHT_MAX;
        addQ.push(idx);
      } else if (oldId === lantern) {
        const prev = light[idx];
        light[idx] = 0;
        if (prev > 0) remQ.push(idx, prev);
      } else if (oldId === 0 && newId !== 0) {
        // 光が通っていた空気に不透明ブロックを置いた場合、その光を遮断する
        const prev = light[idx];
        if (prev > 0) {
          light[idx] = 0;
          remQ.push(idx, prev);
        }
      } else if (oldId !== 0 && newId === 0) {
        // 壁を壊して空気にした場合、隣接セルから光を取り込む
        let best = 0;
        for (let d = 0; d < 6; d++) {
          const nx = x + DIRS[d][0], ny = y + DIRS[d][1], nz = z + DIRS[d][2];
          if (nx < 0 || ny < 0 || nz < 0 || nx >= W || ny >= H || nz >= W) continue;
          const nl = light[nx + W * (nz + W * ny)];
          if (nl > best) best = nl;
        }
        if (best > 1) {
          light[idx] = best - 1;
          addQ.push(idx);
        }
      }

      // 減光 BFS（消えた光源の範囲を 0 にしつつ、別の光源境界を addQ へ積む）
      for (let head = 0; head < remQ.length; head += 2) {
        const cIdx = remQ[head], oldVal = remQ[head + 1];
        const cy = (cIdx / STRIDE_Y) | 0, rem = cIdx - cy * STRIDE_Y;
        const cz = (rem / W) | 0, cx = rem - cz * W;
        mark(cx, cy, cz);
        for (let d = 0; d < 6; d++) {
          const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1], nz = cz + DIRS[d][2];
          if (nx < 0 || ny < 0 || nz < 0 || nx >= W || ny >= H || nz >= W) continue;
          const nIdx = nx + W * (nz + W * ny);
          const nVal = light[nIdx];
          if (nVal === 0) continue;
          if (nVal < oldVal && (cells[nIdx] & 63) !== lantern) {
            light[nIdx] = 0;
            remQ.push(nIdx, nVal);
          } else if (nVal >= oldVal) {
            addQ.push(nIdx);
          }
        }
      }

      // 増光 BFS（新しい光源や再流入境界から周囲の空気へ光を広げる）
      for (let head = 0; head < addQ.length; head++) {
        const cIdx = addQ[head], lv = light[cIdx];
        const cy = (cIdx / STRIDE_Y) | 0, rem = cIdx - cy * STRIDE_Y;
        const cz = (rem / W) | 0, cx = rem - cz * W;
        mark(cx, cy, cz);
        if (lv <= 1) continue;
        const nextLv = lv - 1;
        for (let d = 0; d < 6; d++) {
          const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1], nz = cz + DIRS[d][2];
          if (nx < 0 || ny < 0 || nz < 0 || nx >= W || ny >= H || nz >= W) continue;
          const nIdx = nx + W * (nz + W * ny);
          if ((cells[nIdx] & 63) === 0 && light[nIdx] < nextLv) {
            light[nIdx] = nextLv;
            addQ.push(nIdx);
          }
        }
      }
      return { x0, y0, z0, x1, y1, z1 };
    }
    // その列でいちばん上のブロックの、すぐ上の高さ
    top(x, z) {
      for (let y = H - 1; y >= 0; y--) if (this.get(x, y, z)) return y + 1;
      return 0;
    }
    // 置かれている動物ブロック（1〜9）の合計数を数える
    countAnimals() {
      let n = 0;
      const a = this.cells;
      for (let i = 0; i < a.length; i++) {
        const id = a[i] & 63;
        if (id >= 1 && id <= 9) n++;
      }
      return n;
    }

    // ---- 空にうかぶ島 ----
    generate() {
      this.cells.fill(0);
      const r = KAZU.art.random(C.seed);
      // 80×80 全体で模様が周期反復しないよう 16×16 格子でノイズを作る
      const grid = Array.from({ length: 256 }, r);
      const noise = (x, z) => {
        const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
        const s = (t) => t * t * (3 - 2 * t), at = (a, b) => grid[((a & 15) + (b & 15) * 16)];
        const a = at(xi, zi) + (at(xi + 1, zi) - at(xi, zi)) * s(fx);
        const b = at(xi, zi + 1) + (at(xi + 1, zi + 1) - at(xi, zi + 1)) * s(fx);
        return a + (b - a) * s(fz);
      };
      const G = C.ground, mid = (W - 1) / 2, k = W / 80;
      // 中央は広く平らに保ち（既存30×30セーブの引き継ぎとも段差が出ない）、外周になだらかな丘を配置
      const hills = [
        { x: 11 * k, z: 11 * k, r: 16 * k, h: 7.5 }, // 北西のおおきな丘
        { x: 40 * k, z:  8 * k, r: 15 * k, h: 5.5 }, // 北の丘
        { x: 68 * k, z: 12 * k, r: 16 * k, h: 6.2 }, // 北東のさくらの丘
        { x:  9 * k, z: 45 * k, r: 14 * k, h: 4.5 }, // 西の丘
        { x: 70 * k, z: 46 * k, r: 14 * k, h: 4.2 }, // 東の丘
        { x: 12 * k, z: 69 * k, r: 15 * k, h: 5.0 }, // 南西のみはらし丘
        { x: 69 * k, z: 69 * k, r: 13 * k, h: 3.2 }, // 南東のすなば丘
      ];
      const sandX = 68 * k, sandZ = 68 * k, sandR = 11 * k;
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
        let up = 0;
        for (const q of hills) {
          const t = Math.max(0, 1 - Math.hypot(x - q.x, z - q.z) / q.r);
          up = Math.max(up, q.h * t * t * (3 - 2 * t));
        }
        const top = G + Math.max(0, Math.round(up + (up > 0.45 ? (noise(x / 3.5, z / 3.5) - 0.5) * 1.4 : 0)));
        // 島の底はまんなかほど深い
        const edge = Math.max(Math.abs(x - mid), Math.abs(z - mid)) / (W / 2);
        const depth = 3 + (1 - edge * edge) * 7 + noise(x / 3.5 + 3, z / 3.5) * 3.4;
        const bottom = Math.max(0, Math.round(G - depth));
        const distCenter = Math.max(Math.abs(x - mid), Math.abs(z - mid));
        const isSand = Math.hypot(x - sandX, z - sandZ) < sandR + (noise(x / 4 + 9, z / 4 + 3) - 0.5) * 2.5;
        const isFlower = !isSand && distCenter > 16 * k && (
          noise(x / 5.2 + 11, z / 5.2 + 7) > 0.72 ||
          (x > W * 0.64 && noise(x / 4.2 + 5, z / 4.2 + 2) > 0.66)
        );
        const a = this.cells;
        for (let y = bottom; y < top; y++) {
          let id;
          if (isSand && y >= top - 2) id = T.SAND;
          else if (y === top - 1) id = isFlower ? T.FLOWER : T.GRASS;
          else id = y >= top - 3 ? T.SOIL : T.ROCK;
          a[x + W * (z + W * y)] = id;
        }
      }
      // 外周の各地に木とさくら林を配置（中央の建築広場と旧30×30領域にはかぶらない位置）
      const trees = [
        [10, 14, 5, T.LEAF], [18, 9, 4, T.LEAF], [33, 9, 5, T.LEAF], [48, 8, 4, T.LEAF],
        [8, 35, 5, T.LEAF], [14, 53, 4, T.LEAF], [10, 68, 5, T.LEAF], [22, 70, 4, T.LEAF],
        [38, 72, 4, T.LEAF], [51, 70, 4, T.LEAF], [20, 60, 5, T.LEAF], [60, 60, 4, T.LEAF],
        [65, 11, 5, T.SAKURA], [72, 18, 4, T.SAKURA], [64, 22, 4, T.SAKURA],
        [71, 38, 5, T.SAKURA], [66, 51, 4, T.SAKURA],
      ];
      for (const [tx, tz, h, leaf] of trees) {
        const x = Math.max(4, Math.min(W - 5, Math.round(tx * k)));
        const z = Math.max(4, Math.min(W - 5, Math.round(tz * k)));
        this.tree(x, z, h, leaf);
      }
      // 9 ひきがまんなかの広場でならんでおでむかえ
      const cMid = Math.floor(W / 2), left = cMid - 4, row = cMid - 5;
      KAZU.numbers.forEach((b, i) => this.set(left + i, this.top(left + i, row), row, b.id, 0));
      this.rebuildLight();
    }

    tree(x, z, h, leafId = T.LEAF) {
      const base = this.top(x, z);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (dx * dx + dy * dy * 1.3 + dz * dz <= 5.4) this.set(x + dx, base + h + dy, z + dz, leafId);
      }
      for (let y = 0; y < h; y++) this.set(x, base + y, z, T.TRUNK);
    }

    // ---- 保存 ----
    // 連続部分はラン、バラバラな部分はリテラルとして保存する PackBits 形式。
    // ブロックをたくさん置いてもデータサイズが 2 倍に膨らまない。
    encode() {
      const out = [], a = this.cells, len = a.length;
      for (let i = 0; i < len;) {
        let run = 1;
        const v = a[i];
        while (run < 129 && i + run < len && a[i + run] === v) run++;
        if (run >= 3 || (run === 2 && i + 2 >= len)) {
          out.push(128 | (run - 2), v);
          i += run;
        } else {
          const start = i;
          i += run;
          while (i - start < 128 && i < len) {
            if (i + 2 < len && a[i] === a[i + 1] && a[i] === a[i + 2]) break;
            i++;
          }
          out.push(i - start - 1);
          for (let k = start; k < i; k++) out.push(a[k]);
        }
      }
      // 大きな配列でも高速・安全に文字列化する
      let s = '';
      for (let i = 0; i < out.length; i += 8192) {
        s += String.fromCharCode(...out.slice(i, i + 8192));
      }
      return { size: W, height: H, codec: 'packbits', data: btoa(s) };
    }
    // 広さがちがう世界でも、まんなかを合わせて読みこむ（旧 RLE 形式にも完全対応）
    decode(saved) {
      if (!saved || typeof saved.data !== 'string') throw new Error('broken save');
      const s = atob(saved.data), w = saved.size, h = saved.height;
      if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w > 256 || h > 256) {
        throw new Error('broken save');
      }
      const old = new Uint8Array(w * w * h);
      let p = 0;
      if (saved.codec === 'packbits') {
        let i = 0;
        while (i < s.length) {
          const ctrl = s.charCodeAt(i++);
          if (ctrl & 128) {
            if (i >= s.length) throw new Error('broken save');
            const count = (ctrl & 127) + 2;
            const val = s.charCodeAt(i++);
            if (p + count > old.length) throw new Error('broken save');
            old.fill(val, p, p + count);
            p += count;
          } else {
            const count = ctrl + 1;
            if (i + count > s.length || p + count > old.length) throw new Error('broken save');
            for (let k = 0; k < count; k++) old[p++] = s.charCodeAt(i++);
          }
        }
      } else {
        if (s.length % 2 !== 0) throw new Error('broken save');
        for (let i = 0; i < s.length; i += 2) {
          const count = s.charCodeAt(i);
          if (p + count > old.length) throw new Error('broken save');
          old.fill(s.charCodeAt(i + 1), p, p + count);
          p += count;
        }
      }
      if (p !== old.length) throw new Error('broken save');
      // 広さや高さが異なるセーブを重ね読みしても外周に古いゴミが残らないよう初期化する
      if (w !== W || h !== H) this.generate();
      const off = Math.floor((W - w) / 2);
      for (let y = 0; y < H; y++) for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) {
        if (this.inside(x + off, y, z + off)) this.cells[this.index(x + off, y, z + off)] = y < h ? old[x + w * (z + w * y)] : 0;
      }
      this.rebuildLight();
      return off;
    }

    // ---- 見ている先のブロックをさがす ----
    cast(o, d, reach) {
      if (!o || !d || !Number.isFinite(reach) || reach <= 0) return null;
      if (!o.every(Number.isFinite) || !d.every(Number.isFinite)) return null;
      const p = o.map(Math.floor);
      const step = [0, 0, 0], delta = [Infinity, Infinity, Infinity], next = [Infinity, Infinity, Infinity];
      for (let i = 0; i < 3; i++) {
        const v = d[i];
        if (Math.abs(v) < 1e-12) continue;
        step[i] = v > 0 ? 1 : -1;
        delta[i] = Math.abs(1 / v);
        next[i] = (v > 0 ? p[i] + 1 - o[i] : o[i] - p[i]) * delta[i];
      }
      const n = [0, 0, 0];
      const maxSteps = Math.max(64, Math.ceil(reach * 4) + 16);
      for (let t = 0, guard = 0; t <= reach && guard < maxSteps; guard++) {
        const id = this.get(p[0], p[1], p[2]);
        if (id) return { cell: [...p], normal: [...n], id, t };
        const a = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);
        if (!Number.isFinite(next[a])) break;
        t = next[a]; next[a] += delta[a]; p[a] += step[a];
        n[0] = n[1] = n[2] = 0; n[a] = -step[a];
      }
      return null;
    }
  }
  KAZU.World = World;
})();
