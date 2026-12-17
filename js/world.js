// 世界のデータ。1 マス = 1 バイト（下位 6 ビットがブロック id、上位 2 ビットが顔の向き）。
(() => {
  const C = KAZU.config, T = KAZU.terrain;
  const W = C.size, H = C.height;

  class World {
    constructor() {
      this.size = W; this.height = H;
      this.cells = new Uint8Array(W * W * H);
      this.generate();
    }
    index(x, y, z) { return x + W * (z + W * y); }
    inside(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < W; }
    get(x, y, z) { return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] & 63 : 0; }
    dir(x, y, z) { return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] >> 6 : 0; }
    raw(x, y, z) { return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] : 0; }
    setRaw(x, y, z, v) { if (this.inside(x, y, z)) this.cells[this.index(x, y, z)] = v; }
    set(x, y, z, id, dir = 0) { this.setRaw(x, y, z, id | (dir << 6)); }
    // その列でいちばん上のブロックの、すぐ上の高さ
    top(x, z) {
      for (let y = H - 1; y >= 0; y--) if (this.get(x, y, z)) return y + 1;
      return 0;
    }

    // ---- 空にうかぶ島 ----
    generate() {
      this.cells.fill(0);
      const r = KAZU.art.random(C.seed);
      const grid = Array.from({ length: 64 }, r);
      const noise = (x, z) => {
        const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
        const s = (t) => t * t * (3 - 2 * t), at = (a, b) => grid[((a & 7) + (b & 7) * 8)];
        const a = at(xi, zi) + (at(xi + 1, zi) - at(xi, zi)) * s(fx);
        const b = at(xi, zi + 1) + (at(xi + 1, zi + 1) - at(xi, zi + 1)) * s(fx);
        return a + (b - a) * s(fz);
      };
      const G = C.ground, mid = (W - 1) / 2;
      // おく（北がわ）の左右だけ、なだらかな丘。まんなかと手前は平ら
      const hills = [{ x: 3, z: 4, r: 9, h: 4.6 }, { x: W - 4, z: 2, r: 7, h: 3.2 }];
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
        let up = 0;
        for (const q of hills) up = Math.max(up, q.h * (1 - Math.hypot(x - q.x, z - q.z) / q.r));
        const top = G + Math.max(0, Math.round(up + (up > 0.4 ? noise(x / 3, z / 3) - 0.5 : 0)));
        // 島の底はまんなかほど深い
        const edge = Math.max(Math.abs(x - mid), Math.abs(z - mid)) / (W / 2);
        const depth = 3 + (1 - edge * edge) * 6 + noise(x / 2.5 + 3, z / 2.5) * 3.4;
        const bottom = Math.max(0, Math.round(G - depth));
        for (let y = bottom; y < top; y++) {
          this.set(x, y, z, y === top - 1 ? T.GRASS : y >= top - 3 ? T.SOIL : T.ROCK);
        }
      }
      const k = W / 30;
      for (const [x, z, h] of [[4, 6, 4], [25, 5, 5], [26, 21, 4], [3, 23, 5]]) this.tree(Math.round(x * k), Math.round(z * k), h);
      // 9 ひきがならんでおでむかえ
      const left = Math.floor(W / 2) - 4, row = Math.floor(W * 0.3);
      KAZU.numbers.forEach((b, i) => this.set(left + i, this.top(left + i, row), row, b.id, 0));
    }

    tree(x, z, h) {
      const base = this.top(x, z);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (dx * dx + dy * dy * 1.3 + dz * dz <= 5.4) this.set(x + dx, base + h + dy, z + dz, T.LEAF);
      }
      for (let y = 0; y < h; y++) this.set(x, base + y, z, T.TRUNK);
    }

    // ---- 保存 ----
    encode() {
      const out = [], a = this.cells;
      for (let i = 0; i < a.length;) {
        let n = 1;
        while (n < 255 && a[i + n] === a[i]) n++;
        out.push(n, a[i]); i += n;
      }
      let s = '';
      for (const v of out) s += String.fromCharCode(v);
      return { size: W, height: H, data: btoa(s) };
    }
    // 広さがちがう世界でも、まんなかを合わせて読みこむ
    decode(saved) {
      const s = atob(saved.data), w = saved.size, h = saved.height;
      const old = new Uint8Array(w * w * h);
      let p = 0;
      for (let i = 0; i < s.length; i += 2) { old.fill(s.charCodeAt(i + 1), p, p + s.charCodeAt(i)); p += s.charCodeAt(i); }
      if (p !== old.length) throw new Error('broken save');
      const off = Math.floor((W - w) / 2);
      for (let y = 0; y < H; y++) for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) {
        if (this.inside(x + off, y, z + off)) this.cells[this.index(x + off, y, z + off)] = y < h ? old[x + w * (z + w * y)] : 0;
      }
      return off;
    }

    // ---- 見ている先のブロックをさがす ----
    cast(o, d, reach) {
      const p = o.map(Math.floor), step = d.map(Math.sign);
      const delta = d.map((v) => (v ? Math.abs(1 / v) : Infinity));
      const next = d.map((v, i) => (v ? (v > 0 ? p[i] + 1 - o[i] : o[i] - p[i]) * delta[i] : Infinity));
      const n = [0, 0, 0];
      for (let t = 0; t <= reach;) {
        if (this.get(...p)) return { cell: [...p], normal: [...n], id: this.get(...p), t };
        const a = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);
        t = next[a]; next[a] += delta[a]; p[a] += step[a];
        n[0] = n[1] = n[2] = 0; n[a] = -step[a];
      }
      return null;
    }
  }
  KAZU.World = World;
})();
