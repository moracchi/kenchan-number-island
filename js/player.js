// プレイヤーの動き。あるく・はしる・ジャンプ・とぶ・しゃがむ と、ブロックとの当たり判定。
(() => {
  const P = KAZU.config.player, HALF = P.width / 2, EPS = 1e-4;

  class Player {
    constructor(world) { this.world = world; this.flying = false; this.spawn(); }

    spawn() {
      const mid = Math.floor(this.world.size / 2);
      const tx = mid, tz = Math.min(this.world.size - 1, mid + 4);
      // 初期地点が穴あきでも無限落下しないよう、近くの地面をらせん状に探す
      let sx = tx, sz = tz, sy = this.world.top(tx, tz);
      if (sy === 0) {
        search:
        for (let r = 1; r < this.world.size; r++) {
          for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const nx = tx + dx, nz = tz + dz;
            if (nx < 0 || nz < 0 || nx >= this.world.size || nz >= this.world.size) continue;
            const h = this.world.top(nx, nz);
            if (h > 0) { sx = nx; sz = nz; sy = h; break search; }
          }
        }
      }
      const noGround = sy === 0;
      this.pos = [sx + 0.5, noGround ? KAZU.config.ground + 2 : sy, sz + 0.5];
      this.vel = [0, 0, 0];
      this.yaw = 0; this.pitch = -0.08;
      this.ground = !noGround; this.flying = noGround; this.sprint = false; this.eye = P.eye; this.walked = 0;
    }

    // 目の向き。yaw 0 で北（-z）を見る
    dir() {
      const c = Math.cos(this.pitch);
      return [-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c];
    }
    eyePos() { return [this.pos[0], this.pos[1] + this.eye, this.pos[2]]; }
    // ブロックの顔をプレイヤーに向けるための向き
    faceDir() {
      const x = Math.sin(this.yaw), z = Math.cos(this.yaw);
      return Math.abs(z) >= Math.abs(x) ? (z > 0 ? 0 : 2) : (x > 0 ? 1 : 3);
    }
    // 座標表示用の方角（yaw 0 が北 -Z）
    compass() {
      const dx = -Math.sin(this.yaw), dz = -Math.cos(this.yaw);
      if (Math.abs(dz) >= Math.abs(dx)) return dz <= 0 ? 'きた' : 'みなみ';
      return dx >= 0 ? 'ひがし' : 'にし';
    }
    // 足元のブロック座標と id を返す（おんがくステップ用）
    standingCell() {
      if (!this.ground) return null;
      const by = Math.floor(this.pos[1] - 0.05);
      const cx = Math.floor(this.pos[0]), cz = Math.floor(this.pos[2]);
      const cid = this.world.get(cx, by, cz);
      if (cid) return { cell: [cx, by, cz], id: cid };
      // ブロックの端に立っているときも拾えるよう足元の四隅も確認
      const r = HALF - 0.02;
      for (const [ox, oz] of [[-r, -r], [r, -r], [-r, r], [r, r]]) {
        const x = Math.floor(this.pos[0] + ox), z = Math.floor(this.pos[2] + oz);
        const id = this.world.get(x, by, z);
        if (id) return { cell: [x, by, z], id };
      }
      return null;
    }
    // 異常値（NaN や範囲外の極端な値）が混入しても壊れないよう安全に直す
    sanitize() {
      if (!this.pos || this.pos.length !== 3 || !this.pos.every(Number.isFinite)) {
        this.spawn();
        return false;
      }
      if (!this.vel || this.vel.length !== 3 || !this.vel.every(Number.isFinite)) this.vel = [0, 0, 0];
      if (!Number.isFinite(this.yaw)) this.yaw = 0;
      if (!Number.isFinite(this.pitch)) this.pitch = -0.08;
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));
      if (!Number.isFinite(this.eye)) this.eye = P.eye;
      if (!Number.isFinite(this.walked)) this.walked = 0;
      const margin = 12, maxX = this.world.size + margin, maxY = this.world.height + 24;
      for (const a of [0, 2]) {
        if (this.pos[a] < -margin) { this.pos[a] = -margin; if (this.vel[a] < 0) this.vel[a] = 0; }
        else if (this.pos[a] > maxX) { this.pos[a] = maxX; if (this.vel[a] > 0) this.vel[a] = 0; }
      }
      if (this.pos[1] > maxY) { this.pos[1] = maxY; if (this.vel[1] > 0) this.vel[1] = 0; this.hitCeiling = true; }
      return true;
    }

    each(pos, test) {
      const [x, y, z] = pos;
      for (let j = Math.floor(y + EPS); j < Math.ceil(y + P.height - EPS); j++)
        for (let k = Math.floor(z - HALF); k < Math.ceil(z + HALF); k++)
          for (let i = Math.floor(x - HALF); i < Math.ceil(x + HALF); i++) if (test(i, j, k)) return true;
      return false;
    }
    hits(pos) { return this.each(pos, (x, y, z) => this.world.get(x, y, z) !== 0); }
    touches(cell) { return this.each(this.pos, (x, y, z) => x === cell[0] && y === cell[1] && z === cell[2]); }
    unstick() {
      if (!this.sanitize()) return;
      for (let i = 0; i < this.world.height + 2 && this.hits(this.pos); i++) this.pos[1] = Math.floor(this.pos[1]) + 1;
      this.sanitize();
    }

    move(a, d) {
      if (!d || !Number.isFinite(d)) return;
      const next = [...this.pos]; next[a] += d;
      if (this.hits(next)) {
        if (a === 1) next[1] = d > 0 ? Math.floor(next[1] + P.height) - P.height - EPS : Math.floor(next[1]) + 1;
        else next[a] = d > 0 ? Math.floor(next[a] + HALF) - HALF - EPS : Math.floor(next[a] - HALF) + 1 + HALF + EPS;
        if (a === 1) { if (d < 0) this.ground = true; this.vel[1] = 0; } else { this.vel[a] = 0; this.bumped = true; }
        if (this.hits(next)) return;
      }
      this.pos = next;
    }

    // 画面のピクセル位置（-1〜1）から、その先への向きを出す
    rayDir(nx, ny, fov, aspect) {
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(fov) || !Number.isFinite(aspect) || aspect <= 0) {
        return this.dir();
      }
      const t = Math.tan(fov * Math.PI / 360), f = this.dir();
      const r = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
      const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      const d = f.map((v, i) => v + r[i] * nx * t * aspect + u[i] * ny * t), l = Math.hypot(...d);
      if (!Number.isFinite(l) || l < 1e-8) return f;
      return d.map((v) => v / l);
    }

    // input: { x, z, jump, sneak, sprint, autoJump }
    update(dt, input) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      this.hitCeiling = false;
      if (!this.sanitize()) return;
      const steps = Math.max(1, Math.min(8, Math.ceil(dt * 60)));
      for (let i = 0; i < steps; i++) this.step(dt / steps, input);
    }
    step(dt, input) {
      const len = Math.max(1, Math.hypot(input.x, input.z)), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const sneak = input.sneak && !this.flying;
      const speed = this.flying ? (input.sprint ? P.flySprint : P.fly) : sneak ? P.sneak : input.sprint ? P.sprint : P.walk;
      const ix = input.x / len, iz = input.z / len;
      const want = [(ix * c + iz * s) * speed, (iz * c - ix * s) * speed];
      const grip = 1 - Math.exp(-dt * (this.flying ? 7 : this.ground ? 16 : 5));
      this.vel[0] += (want[0] - this.vel[0]) * grip;
      this.vel[2] += (want[1] - this.vel[2]) * grip;

      if (this.flying) {
        const up = ((input.jump ? 1 : 0) - (input.sneak ? 1 : 0)) * P.fly * 0.85;
        this.vel[1] += (up - this.vel[1]) * (1 - Math.exp(-dt * 10));
      } else {
        if (input.jump && this.ground) this.vel[1] = P.jump;
        this.vel[1] = Math.max(-40, this.vel[1] - P.gravity * dt);
      }

      const wasGround = this.ground, before = [...this.pos];
      this.ground = false; this.bumped = false;
      this.move(1, this.vel[1] * dt);
      for (const a of [0, 2]) {
        const keep = [...this.pos];
        this.move(a, this.vel[a] * dt);
        // しゃがんでいる間は、はしから落ちない
        if (sneak && wasGround && this.vel[1] <= 0 && !this.hits([this.pos[0], this.pos[1] - 0.1, this.pos[2]])) { this.pos = keep; this.vel[a] = 0; }
      }
      // タッチ操作のとき: 1 だんの段差は、歩くだけで とびのる
      const go = Math.hypot(...want);
      if (input.autoJump && this.bumped && this.ground && !sneak && go > 1) {
        const [x, y, z] = this.pos;
        if (!this.hits([x, y + 1.02, z]) && !this.hits([x + want[0] / go * 0.35, y + 1.02, z + want[1] / go * 0.35])) this.vel[1] = P.jump;
      }
      if (this.flying && this.ground) this.flying = false;
      // 飛行中に島のずっと外や上空の果てへ出て迷子にならないよう、境界内に収める
      this.sanitize();
      if (this.ground) this.walked += Math.hypot(this.pos[0] - before[0], this.pos[2] - before[2]);
      this.eye += ((sneak ? P.eyeSneak : P.eye) - this.eye) * (1 - Math.exp(-dt * 18));
    }
  }
  KAZU.Player = Player;
})();
