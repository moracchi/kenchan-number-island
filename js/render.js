// WebGL2 の描画。ブロックは 16×16 マスの柱ごとにまとめて、変わったところだけ作り直す。
(() => {
  const W = KAZU.config.size, H = KAZU.config.height, CH = 16, N = Math.ceil(W / CH);
  const SHADOW = 2048;

  // ---- 行列 ----
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  };
  const perspective = (fov, aspect, n, f) => {
    const t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  };
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const look = (eye, dir) => {
    const z = norm(dir.map((v) => -v)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return { view: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, eye), -dot3(y, eye), -dot3(z, eye), 1]), right: x, up: y, forward: z.map((v) => -v) };
  };
  const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  // 視錐台カリング用の6平面を VP 行列から取り出す
  const extractFrustum = (m) => {
    const r = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]];
    const r0 = r(0), r1 = r(1), r2 = r(2), r3 = r(3);
    const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
    return [add(r3, r0), sub(r3, r0), add(r3, r1), sub(r3, r1), add(r3, r2), sub(r3, r2)];
  };
  const boxVisible = (planes, x0, y0, z0, x1, y1, z1) => {
    for (const [a, b, c, d] of planes) {
      if (a * (a >= 0 ? x1 : x0) + b * (b >= 0 ? y1 : y0) + c * (c >= 0 ? z1 : z0) + d < 0) return false;
    }
    return true;
  };

  // ---- 空と光のプリセット（おひる / ゆうがた / ほしぞら） ----
  const SKIES = [
    {
      name: 'おひる',
      sun: norm([0.46, 0.78, 0.42]),
      skyAmb: [0.42, 0.53, 0.66], bounce: [0.40, 0.34, 0.31], sunCol: [0.98, 0.84, 0.64],
      fogCol: [0.72, 0.80, 0.86],
      skyLow: [0.97, 0.90, 0.80], skyHigh: [0.36, 0.63, 0.80],
      cloudCol: [1.0, 0.985, 0.96], seaLow: [0.66, 0.77, 0.86],
      sunGlow: [1.0, 0.86, 0.62], stars: 0.0,
    },
    {
      name: 'ゆうがた',
      sun: norm([0.78, 0.34, 0.52]),
      skyAmb: [0.46, 0.38, 0.54], bounce: [0.44, 0.31, 0.27], sunCol: [1.05, 0.64, 0.36],
      fogCol: [0.84, 0.63, 0.54],
      skyLow: [0.98, 0.63, 0.42], skyHigh: [0.24, 0.34, 0.60],
      cloudCol: [1.0, 0.81, 0.67], seaLow: [0.56, 0.48, 0.60],
      sunGlow: [1.0, 0.62, 0.32], stars: 0.25,
    },
    {
      name: 'ほしぞら',
      sun: norm([-0.42, 0.74, 0.52]),
      skyAmb: [0.29, 0.38, 0.58], bounce: [0.24, 0.27, 0.38], sunCol: [0.58, 0.70, 0.92],
      fogCol: [0.19, 0.25, 0.40],
      skyLow: [0.26, 0.33, 0.50], skyHigh: [0.06, 0.09, 0.23],
      cloudCol: [0.44, 0.50, 0.67], seaLow: [0.14, 0.19, 0.32],
      sunGlow: [0.90, 0.95, 1.0], stars: 1.0,
    },
  ];
  KAZU.skies = SKIES;

  // ---- ブロックの 6 面（左下・右下・右上・左上の順） ----
  const FACE = [
    { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], dir: 1 },
    { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], dir: 3 },
    { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
    { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], dir: 0 },
    { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], dir: 2 },
  ];
  const UV = [[0, 1], [1, 1], [1, 0], [0, 0]];
  const AO = [0.46, 0.66, 0.84, 1];
  const STRIDE = 8; // x y z u v 層 面 かげ

  function layerOf(id, face, dir, x, z) {
    const f = KAZU.art.faces[id];
    if (face === 2) return f.topAlt !== undefined && (x + z) & 1 ? f.topAlt : f.top ?? f.side;
    if (face === 3) return f.bottom ?? f.top ?? f.side;
    return f.front !== undefined && FACE[face].dir === dir ? f.front : f.side;
  }

  function build(world, x0, x1, z0, z1) {
    const v = [], ix = [];
    const cells = world.cells;
    const strideY = W * W;
    // 空の上層をスキップして高速化するため、このチャンクの最高ブロック高さを先に求める
    let maxY = 0;
    if (cells) {
      findTop:
      for (let y = H - 1; y >= 0; y--) {
        const yOff = y * strideY;
        for (let z = z0; z < z1; z++) {
          const zOff = yOff + z * W;
          for (let x = x0; x < x1; x++) {
            if (cells[zOff + x]) { maxY = y + 1; break findTop; }
          }
        }
      }
      if (!maxY) return { v: new Float32Array(0), ix: new Uint32Array(0), maxY: 0 };
    } else {
      maxY = 1;
    }
    const getCell = cells
      ? (x, y, z) => (x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < W ? cells[x + W * (z + W * y)] & 63 : 0)
      : (x, y, z) => world.get(x, y, z);

    for (let y = 0; y < maxY; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      const raw = cells ? cells[x + W * (z + W * y)] : world.get(x, y, z);
      const id = raw & 63;
      if (!id) continue;
      const dir = cells ? raw >> 6 : world.dir(x, y, z);
      for (let f = 0; f < 6; f++) {
        const { n, c } = FACE[f], bx = x + n[0], by = y + n[1], bz = z + n[2];
        if (getCell(bx, by, bz)) continue;
        const layer = layerOf(id, f, dir, x, z), base = v.length / STRIDE, ao = [];
        const a = n[0] ? 1 : 0, b = n[2] ? 1 : 2; // 面にそった 2 つの軸
        for (let i = 0; i < 4; i++) {
          const s = [0, 0, 0], t = [0, 0, 0];
          s[a] = c[i][a] ? 1 : -1; t[b] = c[i][b] ? 1 : -1;
          const p = getCell(bx + s[0], by + s[1], bz + s[2]) ? 1 : 0;
          const q = getCell(bx + t[0], by + t[1], bz + t[2]) ? 1 : 0;
          const r = getCell(bx + s[0] + t[0], by + s[1] + t[1], bz + s[2] + t[2]) ? 1 : 0;
          ao[i] = p && q ? 0 : 3 - p - q - r;
          v.push(x + c[i][0], y + c[i][1], z + c[i][2], UV[i][0], UV[i][1], layer, f, AO[ao[i]]);
        }
        if (ao[0] + ao[2] < ao[1] + ao[3]) ix.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
        else ix.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    return { v: new Float32Array(v), ix: new Uint32Array(ix), maxY };
  }

  // ---- シェーダー ----
  const V = '#version 300 es\nprecision highp float;\n';
  const NORMALS = `const vec3 NORMALS[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));`;
  const SRC = {
    block: [`${V}
      layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUv; layout(location=2) in vec3 aInfo;
      uniform mat4 uVP, uModel, uShadowVP;
      out vec3 vUv; out vec3 vPos; out vec4 vShadow; out float vAo; flat out int vFace;
      ${NORMALS}
      void main() {
        vec4 p = uModel * vec4(aPos, 1.0);
        vUv = vec3(aUv, aInfo.x); vFace = int(aInfo.y); vAo = aInfo.z; vPos = p.xyz;
        vShadow = uShadowVP * vec4(p.xyz + NORMALS[vFace] * 0.05, 1.0);
        gl_Position = uVP * p;
      }`, `${V}
      precision highp sampler2DArray; precision highp sampler2DShadow;
      in vec3 vUv; in vec3 vPos; in vec4 vShadow; in float vAo; flat in int vFace;
      uniform sampler2DArray uTiles; uniform sampler2DShadow uShadow;
      uniform mat4 uModel; uniform vec3 uSun, uEye; uniform float uUseShadow;
      uniform vec3 uSkyAmb, uBounce, uSunCol, uFogCol; uniform vec2 uFog;
      out vec4 o;
      ${NORMALS}
      void main() {
        vec3 base = texture(uTiles, vUv).rgb;
        vec3 n = normalize(mat3(uModel) * NORMALS[vFace]);
        float d = max(dot(n, uSun), 0.0), s = 1.0;
        if (uUseShadow > 0.5 && d > 0.0) {
          vec3 q = vShadow.xyz * 0.5 + 0.5;
          if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0 && q.z <= 1.0) {
            s = 0.0;
            for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
              s += texture(uShadow, vec3(q.xy + vec2(i, j) * 1.1 / ${SHADOW}.0, q.z - 0.00075));
            s /= 9.0;
          }
        }
        vec3 amb = mix(uBounce, uSkyAmb, n.y * 0.5 + 0.5);
        vec3 c = base * (amb * vAo + uSunCol * d * s * mix(0.75, 1.0, vAo));
        float fog = uUseShadow * (1.0 - exp(-max(distance(vPos, uEye) - uFog.x, 0.0) * uFog.y));
        c = mix(c, uFogCol, fog);
        o = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), 1.0);
      }`],
    depth: [`${V}
      layout(location=0) in vec3 aPos; uniform mat4 uVP;
      void main() { gl_Position = uVP * vec4(aPos, 1.0); }`, `${V} void main() {}`],
    sky: [`${V}
      out vec2 vP;
      void main() { vP = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; gl_Position = vec4(vP, 1.0, 1.0); }`, `${V}
      in vec2 vP; uniform vec3 uF, uR, uU, uSun; uniform vec2 uTan; uniform float uTime;
      uniform vec3 uSkyLow, uSkyHigh, uCloudCol, uSeaLow, uSunGlow; uniform float uStars;
      out vec4 o;
      float h(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(uF + uR * vP.x * uTan.x + uU * vP.y * uTan.y);
        vec3 c = mix(uSkyLow, uSkyHigh, smoothstep(-0.02, 0.62, d.y));
        if (uStars > 0.01 && d.y > 0.04) {
          vec2 sp = d.xz / (d.y + 0.35) * 90.0;
          vec2 cell = floor(sp);
          float r1 = h(cell);
          if (r1 > 0.965) {
            vec2 ctr = vec2(h(cell + 13.7), h(cell + 41.3)) * 0.6 + 0.2;
            float tw = 0.65 + 0.35 * sin(uTime * (2.0 + r1 * 4.0) + r1 * 62.8);
            float star = smoothstep(0.18, 0.02, length(fract(sp) - ctr)) * tw * smoothstep(0.04, 0.24, d.y) * uStars;
            c += vec3(0.95, 0.97, 1.0) * star;
          }
        }
        float s = max(dot(d, uSun), 0.0);
        c += uSunGlow * (pow(s, 24.0) * 0.16 + smoothstep(0.9986, 0.9991, s) * 0.8);
        if (d.y > 0.02) {
          float k = fbm(d.xz / (d.y + 0.12) * 1.5 + uTime * 0.006);
          c = mix(c, uCloudCol, smoothstep(0.52, 0.72, k) * smoothstep(0.02, 0.25, d.y) * 0.85);
        } else {
          vec2 q = d.xz / (0.06 - d.y) * 1.2 + uTime * 0.01;
          float k = fbm(q + fbm(q * 0.7) * 0.9);
          vec3 sea = mix(uSeaLow, uCloudCol, smoothstep(0.28, 0.66, k));
          c = mix(c, sea, smoothstep(0.02, -0.16, d.y));
        }
        o = vec4(c, 1.0);
      }`],
    flat: [`${V}
      layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform vec3 uAt;
      void main() { gl_Position = uVP * vec4(aPos + uAt, 1.0); }`, `${V}
      uniform vec4 uColor; out vec4 o; void main() { o = uColor; }`],
    bits: [`${V}
      layout(location=0) in vec4 aPos; layout(location=1) in vec3 aColor; uniform mat4 uVP; uniform float uScale; out vec3 vC;
      void main() { vC = aColor; gl_Position = uVP * vec4(aPos.xyz, 1.0); gl_PointSize = aPos.w * uScale / gl_Position.w; }`, `${V}
      in vec3 vC; out vec4 o; void main() { o = vec4(vC, 1.0); }`],
  };

  class Renderer {
    constructor(canvas, world) {
      const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 が つかえません');
      Object.assign(this, { gl, canvas, world, time: 0, bits: [], maxScale: 2, skyIndex: 0, shadowDirty: true });
      this.sky = SKIES[0];
      this.sun = this.sky.sun;
      this.programs = {};
      for (const k in SRC) this.programs[k] = this.program(...SRC[k]);
      this.tiles = this.makeTiles();
      this.makeShadow();
      this.chunks = Array.from({ length: N * N }, (_, i) => {
        const x0 = (i % N) * CH, z0 = Math.floor(i / N) * CH;
        return Object.assign(this.mesh(), { x0, x1: Math.min(W, x0 + CH), z0, z1: Math.min(W, z0 + CH), maxY: 0 });
      });
      this.heldMeshes = {};
      this.outline = this.makeOutline();
      this.bitVao = gl.createVertexArray(); this.bitBuf = gl.createBuffer();
      gl.bindVertexArray(this.bitVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.bitBuf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
      this.empty = gl.createVertexArray();
      this.dirtyAll();
    }

    setSky(index) {
      this.skyIndex = ((index % SKIES.length) + SKIES.length) % SKIES.length;
      this.sky = SKIES[this.skyIndex];
      this.sun = this.sky.sun;
      this.updateShadowMatrix();
      this.shadowDirty = true;
    }

    program(vs, fs) {
      const gl = this.gl, p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src.trim()); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    }

    makeTiles() {
      const gl = this.gl, { layers, TILE } = KAZU.art, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(TILE) + 1, gl.SRGB8_ALPHA8, TILE, TILE, layers.length);
      layers.forEach((c, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, TILE, TILE, 1, gl.RGBA, gl.UNSIGNED_BYTE, c));
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (ext) gl.texParameterf(gl.TEXTURE_2D_ARRAY, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return t;
    }

    // 島全体の8頂点がぴったり収まる平行投影を作り、広い島でも影の解像度を保つ
    updateShadowMatrix() {
      const mid = [W / 2, H / 2, W / 2];
      const { view } = look(mid, this.sun.map((v) => -v));
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const cx of [0, W]) for (const cy of [0, H]) for (const cz of [0, W]) {
        const vx = view[0] * cx + view[4] * cy + view[8] * cz + view[12];
        const vy = view[1] * cx + view[5] * cy + view[9] * cz + view[13];
        const vz = view[2] * cx + view[6] * cy + view[10] * cz + view[14];
        if (vx < minX) minX = vx; if (vx > maxX) maxX = vx;
        if (vy < minY) minY = vy; if (vy > maxY) maxY = vy;
        if (vz < minZ) minZ = vz; if (vz > maxZ) maxZ = vz;
      }
      const pad = 2;
      minX -= pad; maxX += pad; minY -= pad; maxY += pad; minZ -= pad; maxZ += pad;
      const sx = 2 / (maxX - minX), tx = -(maxX + minX) / (maxX - minX);
      const sy = 2 / (maxY - minY), ty = -(maxY + minY) / (maxY - minY);
      const sz = -2 / (maxZ - minZ), tz = (maxZ + minZ) / (maxZ - minZ);
      const ortho = new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, tx, ty, tz, 1]);
      this.shadowVP = mul(ortho, view);
    }

    makeShadow() {
      const gl = this.gl;
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.updateShadowMatrix();
    }

    mesh() {
      const gl = this.gl, vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(), s = STRIDE * 4;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, s, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, s, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, s, 20);
      gl.bindVertexArray(null);
      return { vao, vb, ib, count: 0, dirty: true };
    }
    upload(m, { v, ix, maxY }) {
      const gl = this.gl;
      gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(null);
      m.count = ix.length; m.maxY = maxY ?? H; m.dirty = false;
    }

    makeOutline() {
      const gl = this.gl, v = [], t = 0.011, e = 0.004;
      const box = (a, b) => {
        for (const { c } of FACE) for (const i of [0, 1, 2, 0, 2, 3]) v.push(...c[i].map((k, j) => (k ? b[j] : a[j])));
      };
      for (let ax = 0; ax < 3; ax++) for (const p of [0, 1]) for (const q of [0, 1]) {
        const a = [], b = [], o = [0, 1, 2].filter((i) => i !== ax);
        a[ax] = -e - t; b[ax] = 1 + e + t;
        [p, q].forEach((k, i) => { const m = k ? 1 + e : -e; a[o[i]] = m - t; b[o[i]] = m + t; });
        box(a, b);
      }
      const vao = gl.createVertexArray(), vb = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      gl.bindVertexArray(null);
      return { vao, count: v.length / 3 };
    }

    dirtyAll() { for (const c of this.chunks) c.dirty = true; this.shadowDirty = true; }
    // かげりは となりのマスにもひびくので、1 マスまわりまで作り直す
    dirtyAt(x, z) {
      for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
        const cx = Math.floor((x + dx) / CH), cz = Math.floor((z + dz) / CH);
        if (cx >= 0 && cz >= 0 && cx < N && cz < N) this.chunks[cx + cz * N].dirty = true;
      }
    }

    // ---- こわしたときのかけら ----
    burst([x, y, z], id, count = 22) {
      const info = KAZU.numbers[id - 1] || KAZU.terrainInfo[id], c = KAZU.art.rgb(info.color).map((v) => v / 255);
      for (let i = 0; i < count; i++) {
        const k = 0.82 + Math.random() * 0.36;
        this.bits.push({
          p: [x + 0.15 + Math.random() * 0.7, y + 0.15 + Math.random() * 0.7, z + 0.15 + Math.random() * 0.7],
          v: [(Math.random() - 0.5) * 4, 1.4 + Math.random() * 3, (Math.random() - 0.5) * 4],
          s: 0.06 + Math.random() * 0.09, life: 0.5 + Math.random() * 0.45, c: c.map((v) => Math.min(1, v * k)),
        });
      }
      if (this.bits.length > 400) this.bits.splice(0, this.bits.length - 400);
    }
    step(dt) {
      this.time += dt;
      for (const b of this.bits) {
        b.life -= dt; b.v[1] -= 14 * dt;
        for (let i = 0; i < 3; i++) {
          const n = b.p[i] + b.v[i] * dt, q = [...b.p]; q[i] = n;
          if (this.world.get(...q.map(Math.floor))) { b.v[i] *= -0.25; b.v[0] *= 0.8; b.v[2] *= 0.8; } else b.p[i] = n;
        }
      }
      this.bits = this.bits.filter((b) => b.life > 0);
    }

    heldMesh(id) {
      if (!this.heldMeshes[id]) {
        const one = { get: (x, y, z) => (x || y || z ? 0 : id), dir: () => 0 }, m = this.mesh();
        this.upload(m, build(one, 0, 1, 0, 1));
        this.heldMeshes[id] = m;
      }
      return this.heldMeshes[id];
    }

    resize() {
      const k = Math.min(devicePixelRatio || 1, this.maxScale);
      const w = Math.max(1, Math.round(this.canvas.clientWidth * k)), h = Math.max(1, Math.round(this.canvas.clientHeight * k));
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      return w / h;
    }

    draw(cam) {
      const gl = this.gl, aspect = this.resize(), P = this.programs, sky = this.sky;
      let rebuilt = false;
      for (const m of this.chunks) {
        if (!m.dirty) continue;
        this.upload(m, build(this.world, m.x0, m.x1, m.z0, m.z1));
        rebuilt = true;
      }
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.depthFunc(gl.LESS);

      if (rebuilt || this.shadowDirty) {
        this.shadowDirty = false;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
        gl.viewport(0, 0, SHADOW, SHADOW); gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 2.2);
        gl.useProgram(P.depth.p); gl.uniformMatrix4fv(P.depth.u.uVP, false, this.shadowVP);
        for (const m of this.chunks) {
          if (!m.count) continue;
          gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const fov = cam.fov * Math.PI / 180, far = Math.max(400, W * 6);
      const proj = perspective(fov, aspect, 0.05, far);
      const { view, right, up, forward } = look(cam.eye, cam.dir), vp = mul(proj, view);
      const planes = extractFrustum(vp);

      // ブロック
      const b = P.block;
      gl.useProgram(b.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tiles); gl.uniform1i(b.u.uTiles, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex); gl.uniform1i(b.u.uShadow, 1);
      gl.uniformMatrix4fv(b.u.uVP, false, vp); gl.uniformMatrix4fv(b.u.uModel, false, identity);
      gl.uniformMatrix4fv(b.u.uShadowVP, false, this.shadowVP);
      gl.uniform3fv(b.u.uSun, this.sun); gl.uniform3fv(b.u.uEye, cam.eye); gl.uniform1f(b.u.uUseShadow, 1);
      gl.uniform3fv(b.u.uSkyAmb, sky.skyAmb); gl.uniform3fv(b.u.uBounce, sky.bounce);
      gl.uniform3fv(b.u.uSunCol, sky.sunCol); gl.uniform3fv(b.u.uFogCol, sky.fogCol);
      const fogStart = cam.fogStart ?? Math.max(48, W * 0.85);
      const fogDensity = cam.fogDensity ?? 0.0042;
      gl.uniform2f(b.u.uFog, fogStart, fogDensity);
      for (const m of this.chunks) {
        if (!m.count || !boxVisible(planes, m.x0, 0, m.z0, m.x1, m.maxY, m.z1)) continue;
        gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
      }

      // 空（ブロックのないところだけ）
      const s = P.sky, tan = Math.tan(fov / 2);
      gl.depthFunc(gl.LEQUAL); gl.useProgram(s.p);
      gl.uniform3fv(s.u.uF, forward); gl.uniform3fv(s.u.uR, right); gl.uniform3fv(s.u.uU, up);
      gl.uniform3fv(s.u.uSun, this.sun); gl.uniform2f(s.u.uTan, tan * aspect, tan); gl.uniform1f(s.u.uTime, this.time);
      gl.uniform3fv(s.u.uSkyLow, sky.skyLow); gl.uniform3fv(s.u.uSkyHigh, sky.skyHigh);
      gl.uniform3fv(s.u.uCloudCol, sky.cloudCol); gl.uniform3fv(s.u.uSeaLow, sky.seaLow);
      gl.uniform3fv(s.u.uSunGlow, sky.sunGlow); gl.uniform1f(s.u.uStars, sky.stars);
      gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);

      // えらんでいるブロックのわく
      if (cam.target) {
        gl.useProgram(P.flat.p); gl.uniformMatrix4fv(P.flat.u.uVP, false, vp);
        gl.uniform3fv(P.flat.u.uAt, cam.target);
        if (this.skyIndex === 2) gl.uniform4f(P.flat.u.uColor, 0.96, 0.94, 0.86, 1);
        else gl.uniform4f(P.flat.u.uColor, 0.13, 0.11, 0.2, 1);
        gl.bindVertexArray(this.outline.vao); gl.drawArrays(gl.TRIANGLES, 0, this.outline.count);
      }

      if (this.bits.length) {
        const d = new Float32Array(this.bits.length * 7);
        this.bits.forEach((q, i) => d.set([...q.p, q.s * Math.min(1, q.life * 4), ...q.c], i * 7));
        gl.useProgram(P.bits.p); gl.uniformMatrix4fv(P.bits.u.uVP, false, vp);
        gl.uniform1f(P.bits.u.uScale, this.canvas.height / (2 * tan));
        gl.bindVertexArray(this.bitVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.bitBuf);
        gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); gl.drawArrays(gl.POINTS, 0, this.bits.length);
      }

      // 手にもっているブロック（夜でも見やすい明るさで描画）
      if (cam.held) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        const { id, swing, bob, raise } = cam.held, k = Math.sin(Math.min(1, swing) * Math.PI);
        const a = -0.62 - k * 0.5, tx = -0.12 + k * 0.5, S = 0.36;
        const ca = Math.cos(a), sa = Math.sin(a), cx = Math.cos(tx), sx = Math.sin(tx);
        const rot = mul(new Float32Array([1, 0, 0, 0, 0, cx, -sx, 0, 0, sx, cx, 0, 0, 0, 0, 1]), new Float32Array([ca, 0, -sa, 0, 0, 1, 0, 0, sa, 0, ca, 0, 0, 0, 0, 1]));
        const place = new Float32Array([S, 0, 0, 0, 0, S, 0, 0, 0, 0, S, 0,
          Math.min(0.94, 0.46 * aspect) - k * 0.22 + Math.cos(bob) * 0.012, -0.47 - raise * 0.5 + k * 0.1 + Math.abs(Math.sin(bob)) * 0.02, -1.45 - k * 0.25, 1]);
        const center = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -0.5, -0.5, -0.5, 1]);
        const day = SKIES[0];
        gl.useProgram(b.p);
        gl.uniformMatrix4fv(b.u.uVP, false, perspective(60 * Math.PI / 180, aspect, 0.05, 10));
        gl.uniformMatrix4fv(b.u.uModel, false, mul(mul(place, rot), center));
        gl.uniform3fv(b.u.uSun, norm([-0.35, 0.75, 0.6])); gl.uniform1f(b.u.uUseShadow, 0);
        gl.uniform3fv(b.u.uSkyAmb, day.skyAmb); gl.uniform3fv(b.u.uBounce, day.bounce); gl.uniform3fv(b.u.uSunCol, day.sunCol);
        const m = this.heldMesh(id);
        gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
      }
      gl.bindVertexArray(null);
    }
  }
  KAZU.Renderer = Renderer;
})();
