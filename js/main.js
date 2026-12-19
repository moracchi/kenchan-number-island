// 入力・画面・保存をつないで、ゲームをまわす。
(() => {
  const C = KAZU.config, $ = (id) => document.getElementById(id);
  const canvas = $('view'), SAVE = 'kenchan-number-craft.v1', PREFS = 'kenchan-number-craft.prefs.v1';
  const IDB_NAME = 'kenchan-number-craft-db', IDB_STORE = 'worlds', IDB_KEY = 'main';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let world, player, renderer;
  let playing = false, started = false, slot = 0, palette = 0, pendingUpdate = null, skyIndex = 0;
  let showCoords = true, stepMusic = true;
  let wanted = false, everLocked = false, dragMode = false, drag = null;
  let touch, touchMode = matchMedia('(pointer: coarse)').matches, flyShown = false, lost = false;
  let swing = 1, raise = 1, fovNow = C.fov, stepped = 0, target = null, orbit = 0.5;
  let lastStepKey = '', lastCoordKey = '', ceilingToastAt = -10000, frameErrors = 0;
  const keys = new Set(), tapped = { Space: -1000, KeyW: -1000 }, buttons = { 0: 0, 2: 0 }, undo = [];
  const iconCache = {};

  const activeItems = () => (palette === 0 ? KAZU.numbers : KAZU.nature);
  const selectedItem = () => activeItems()[slot] || activeItems()[0];

  // ---- 設定（おと・そら・ざひょう・おんがくステップ）の保存 ----
  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS) || '{}'); } catch (_) { return {}; }
  }
  function savePrefs() {
    try {
      localStorage.setItem(PREFS, JSON.stringify({
        muted: KAZU.audio.isMuted(), sky: skyIndex, coords: showCoords, stepMusic,
      }));
    } catch (_) {}
  }

  // ---- お知らせ ----
  let toastTimer;
  function toast(text, seconds = 2.4) {
    $('toast').textContent = text; $('toast').classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), seconds * 1000);
  }

  // ---- IndexedDB フォールバック（大量ブロック配置で localStorage が満杯でも保存を守る） ----
  let idbPromise = null;
  function openIdb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) return resolve(null);
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
    return idbPromise;
  }
  async function idbSave(data) {
    try {
      const db = await openIdb();
      if (!db) return false;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(data, IDB_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = tx.onabort = () => resolve(false);
      });
    } catch (_) { return false; }
  }
  async function idbLoad() {
    try {
      const db = await openIdb();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) { return null; }
  }

  // ---- 座標表示（マイクラ風 X / Y / Z + 方角） ----
  const elCx = $('cx'), elCy = $('cy'), elCz = $('cz'), elCdir = $('cdir');
  function updateCoords() {
    if (!showCoords || !player) return;
    const x = Math.floor(player.pos[0]);
    const y = Math.floor(player.pos[1]);
    const z = Math.floor(player.pos[2]);
    const dir = player.compass();
    const key = `${x}|${y}|${z}|${dir}`;
    if (key === lastCoordKey) return;
    lastCoordKey = key;
    elCx.textContent = String(x);
    elCy.textContent = String(y);
    elCz.textContent = String(z);
    elCdir.textContent = dir;
    elCy.classList.toggle('high', y >= world.height - 4);
  }

  // ---- ミニマップ（広い島で迷わないための上空マップ） ----
  const mapCanvas = $('minimap'), mapCtx = mapCanvas.getContext('2d');
  const mapBase = document.createElement('canvas');
  mapBase.width = mapBase.height = C.size;
  const mapBaseCtx = mapBase.getContext('2d');
  const mapImg = mapBaseCtx.createImageData(C.size, C.size);
  const colorCache = {};
  function colorOf(id) {
    if (!colorCache[id]) {
      const info = KAZU.numbers[id - 1] || KAZU.terrainInfo[id];
      colorCache[id] = info ? KAZU.art.rgb(info.color) : [185, 214, 226];
    }
    return colorCache[id];
  }
  function updateMapCell(x, z, flush = true) {
    if (x < 0 || z < 0 || x >= world.size || z >= world.size) return;
    const d = mapImg.data, idx = (z * world.size + x) * 4;
    const cells = world.cells, W = world.size, strideY = W * W, col = z * W + x;
    let id = 0, topY = -1;
    for (let y = world.height - 1; y >= 0; y--) {
      id = cells[y * strideY + col] & 63;
      if (id) { topY = y; break; }
    }
    if (!id) {
      d[idx] = 185; d[idx + 1] = 214; d[idx + 2] = 226; d[idx + 3] = 255;
    } else {
      const [r, g, b] = colorOf(id);
      // 丘の高さや市松模様がひと目で分かるように少しだけ明暗をつける
      const elev = Math.max(-18, Math.min(26, (topY - (C.ground - 1)) * 4.5));
      const check = id === KAZU.terrain.GRASS && ((x + z) & 1) ? -8 : 0;
      const shift = id <= 9 || id === KAZU.terrain.LANTERN ? 10 : elev + check;
      d[idx] = Math.max(0, Math.min(255, r + shift));
      d[idx + 1] = Math.max(0, Math.min(255, g + shift));
      d[idx + 2] = Math.max(0, Math.min(255, b + shift));
      d[idx + 3] = 255;
    }
    if (flush) mapBaseCtx.putImageData(mapImg, 0, 0, x, z, 1, 1);
  }
  function rebuildMap() {
    for (let z = 0; z < world.size; z++) for (let x = 0; x < world.size; x++) updateMapCell(x, z, false);
    mapBaseCtx.putImageData(mapImg, 0, 0);
  }
  function drawMinimap() {
    const w = mapCanvas.width, h = mapCanvas.height, s = w / world.size;
    mapCtx.imageSmoothingEnabled = false;
    mapCtx.drawImage(mapBase, 0, 0, w, h);
    // まんなかの目印（ホーム広場）
    const cx = (Math.floor(world.size / 2) + 0.5) * s, cz = (Math.floor(world.size / 2) + 0.5) * s;
    mapCtx.strokeStyle = 'rgba(255, 248, 234, 0.9)';
    mapCtx.lineWidth = 2;
    mapCtx.beginPath();
    mapCtx.moveTo(cx - 5, cz); mapCtx.lineTo(cx + 5, cz);
    mapCtx.moveTo(cx, cz - 5); mapCtx.lineTo(cx, cz + 5);
    mapCtx.stroke();
    // プレイヤーの位置と向き（島の外を飛んでいても端に表示して方角が分かるようにする）
    const px = Math.max(6, Math.min(w - 6, player.pos[0] * s));
    const pz = Math.max(6, Math.min(h - 6, player.pos[2] * s));
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const rx = -fz, rz = fx;
    mapCtx.beginPath();
    mapCtx.moveTo(px + fx * 8.5, pz + fz * 8.5);
    mapCtx.lineTo(px - fx * 5.5 + rx * 5.2, pz - fz * 5.5 + rz * 5.2);
    mapCtx.lineTo(px - fx * 2.5, pz - fz * 2.5);
    mapCtx.lineTo(px - fx * 5.5 - rx * 5.2, pz - fz * 5.5 - rz * 5.2);
    mapCtx.closePath();
    mapCtx.fillStyle = '#d63c37';
    mapCtx.fill();
    mapCtx.lineWidth = 2;
    mapCtx.strokeStyle = '#fff8ea';
    mapCtx.stroke();
  }

  // ---- 保存 ----
  // 端末（localStorage + 大容量時の IndexedDB）とクラウドに保存。savedAt が新しいほうを「つづき」として使う
  let saveTimer, saveWarned = false, savedAt = 0, latest = null;
  let worldDirty = true, encodedWorld = null, lastPoseKey = '';
  const poseKey = () => `${palette}:${slot}|${player.pos.map((v) => v.toFixed(2)).join(',')}|${player.yaw.toFixed(2)}|${player.pitch.toFixed(2)}|${player.flying ? 1 : 0}`;
  function store(data, mirrorIdb = false) {
    let json = '';
    try { json = JSON.stringify(data); } catch (_) { return; }
    let ok = false;
    try {
      localStorage.setItem(SAVE, json);
      ok = true;
    } catch (_) {
      // 容量不足時は古い壊れバックアップを削除して一度だけ再試行
      try {
        localStorage.removeItem(SAVE + '.broken');
        localStorage.setItem(SAVE, json);
        ok = true;
      } catch (__) { ok = false; }
    }
    if (ok) {
      saveWarned = false;
      // 大きなワールドや明示保存時は IndexedDB にもミラー保存しておく
      if (mirrorIdb || json.length > 90000) idbSave(data);
      return;
    }
    // localStorage が満杯のときは IndexedDB へフォールバック保存
    idbSave(data).then((idbOk) => {
      if (idbOk) {
        saveWarned = false;
      } else if (!saveWarned && !KAZU.cloud.available()) {
        saveWarned = true;
        toast('ほぞん できないみたい（あきようりょうを かくにんしてね）', 5);
      }
    });
  }
  function save(now) {
    clearTimeout(saveTimer); saveTimer = null;
    if (!started) return; // タイトルを見ただけでは、保存を新しくしない
    player.sanitize();
    const key = poseKey();
    if (!now && !worldDirty && key === lastPoseKey) return;
    if (worldDirty || !encodedWorld) {
      encodedWorld = world.encode();
      worldDirty = false;
    }
    const p = player;
    savedAt = Date.now();
    lastPoseKey = key;
    latest = { v: 1, savedAt, world: encodedWorld, slot, palette, player: { pos: [...p.pos], yaw: p.yaw, pitch: p.pitch, flying: p.flying } };
    store(latest, now === true); KAZU.cloud.push(latest, now === true);
  }
  const saveSoon = () => { saveTimer ??= setTimeout(save, 800); };
  function load() {
    let text = null;
    try { text = localStorage.getItem(SAVE); } catch (e) { return false; }
    return text ? adopt(text) : false;
  }
  function adoptObject(s, rawText) {
    try {
      if (!s || typeof s !== 'object') throw new Error('broken save');
      const off = world.decode(s.world);
      palette = s.palette === 1 ? 1 : 0;
      slot = Number.isInteger(s.slot) && s.slot >= 0 && s.slot < 9 ? s.slot : 0;
      savedAt = Number.isFinite(s.savedAt) ? s.savedAt : 1;
      latest = s;
      // サイズ拡張や旧 RLE から引き継いだ場合は次回保存時に新形式で書き直せるよう dirty にする
      worldDirty = s.world.size !== world.size || s.world.height !== world.height || s.world.codec !== 'packbits';
      encodedWorld = worldDirty ? null : s.world;
      // プレイヤー座標だけ壊れていてもワールド自体は消さずに安全に復帰する
      const sp = s.player;
      if (sp && Array.isArray(sp.pos) && sp.pos.length === 3 && sp.pos.every(Number.isFinite)) {
        Object.assign(player, {
          pos: [sp.pos[0] + off, sp.pos[1], sp.pos[2] + off],
          yaw: Number.isFinite(sp.yaw) ? sp.yaw : 0,
          pitch: Number.isFinite(sp.pitch) ? sp.pitch : -0.08,
          flying: !!sp.flying,
        });
        player.sanitize();
        player.unstick();
      } else {
        player.spawn();
      }
      stepped = player.walked;
      lastStepKey = '';
      lastCoordKey = '';
      lastPoseKey = poseKey();
      return true;
    } catch (e) {
      // 読めないデータは消さずに別の名前でとっておく
      if (rawText) try { localStorage.setItem(SAVE + '.broken', rawText); } catch (_) {}
      world.generate(); player.spawn(); stepped = 0; lastStepKey = ''; lastCoordKey = '';
      worldDirty = true; encodedWorld = null;
      return false;
    }
  }
  function adopt(text) {
    try { return adoptObject(JSON.parse(text), text); } catch (_) {
      try { localStorage.setItem(SAVE + '.broken', text); } catch (__) {}
      world.generate(); player.spawn(); stepped = 0; lastStepKey = ''; lastCoordKey = '';
      worldDirty = true; encodedWorld = null;
      return false;
    }
  }

  function updateBlockCount() {
    const el = $('blocks');
    if (el) el.textContent = `かずブロック ${world.countAnimals()}こ`;
  }

  // ---- 画面下のたな・パレット切替・なかまのカード ----
  function getIconCanvas(id, size) {
    const k = `${id}_${size}`;
    if (!iconCache[k]) iconCache[k] = KAZU.art.icon(id, size);
    return iconCache[k];
  }
  function renderBar() {
    const bar = $('bar');
    bar.innerHTML = '';
    activeItems().forEach((b, i) => {
      const s = document.createElement('div');
      s.className = 'slot' + (i === slot ? ' on' : '');
      s.title = b.name;
      s.append(getIconCanvas(b.id, 112));
      s.insertAdjacentHTML('beforeend', `<b>${i + 1}</b>`);
      s.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); select(i); });
      bar.append(s);
    });
  }
  function syncPaletteTabs() {
    for (const p of [0, 1]) {
      const on = palette === p;
      $('pal-' + p).classList.toggle('on', on);
      $('pal-' + p).setAttribute('aria-selected', String(on));
      $('menu-pal-' + p).classList.toggle('on', on);
      $('menu-pal-' + p).setAttribute('aria-selected', String(on));
    }
    $('friends').hidden = palette !== 0;
    $('nature-friends').hidden = palette !== 1;
  }
  function switchPalette(p, announce = false) {
    const next = p ? 1 : 0;
    palette = next;
    syncPaletteTabs();
    renderBar();
    select(slot, !announce);
    if (announce) toast(palette === 0 ? '「1〜9 かず」ブロックに きりかえたよ' : '「しぜん・ひかり」ブロックに きりかえたよ', 1.8);
  }
  function buildUi() {
    const friends = $('friends'), natureFriends = $('nature-friends');
    KAZU.numbers.forEach((b, i) => {
      const f = document.createElement('button');
      f.type = 'button'; f.className = 'friend';
      f.append(KAZU.art.icon(b.id, 128));
      f.insertAdjacentHTML('beforeend', `<strong>${b.id} ${b.name}</strong><span>${b.hint}</span>`);
      f.onclick = () => { KAZU.audio.wake(); KAZU.audio.place(b.id); if (palette !== 0) switchPalette(0, false); select(i); };
      friends.append(f);
    });
    KAZU.nature.forEach((b, i) => {
      const f = document.createElement('button');
      f.type = 'button'; f.className = 'friend';
      f.append(KAZU.art.icon(b.id, 128));
      f.insertAdjacentHTML('beforeend', `<strong>${b.name}</strong><span>${b.hint}</span>`);
      f.onclick = () => { KAZU.audio.wake(); KAZU.audio.place(b.id); if (palette !== 1) switchPalette(1, false); select(i); };
      natureFriends.append(f);
    });
    [...'ナンバークラフト'].forEach((ch, i) => {
      const t = document.createElement('span'), b = KAZU.numbers[i];
      t.textContent = ch; t.style.setProperty('--c', b.color); t.style.setProperty('--t', b.light); t.style.setProperty('--d', b.ink);
      $('tiles').append(t);
    });
    $('version').textContent = `バージョン ${KAZU.current.version}（${C.size}×${C.size}）`;
    for (const p of [0, 1]) {
      $('pal-' + p).addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (palette !== p) switchPalette(p, true);
      });
      $('menu-pal-' + p).onclick = () => switchPalette(p, false);
    }
    syncPaletteTabs();
    renderBar();
  }
  let nameTimer;
  function select(i, quiet) {
    slot = (i + 9) % 9; raise = 1;
    [...$('bar').children].forEach((e, k) => e.classList.toggle('on', k === slot));
    [...$('friends').children].forEach((e, k) => e.setAttribute('aria-pressed', String(palette === 0 && k === slot)));
    [...$('nature-friends').children].forEach((e, k) => e.setAttribute('aria-pressed', String(palette === 1 && k === slot)));
    if (quiet) return;
    const b = selectedItem();
    $('name').innerHTML = palette === 0 ? `<b>${b.id} ${b.name}</b> ${b.hint}` : `<b>${b.name}</b> ${b.hint}`;
    $('name').classList.add('on');
    clearTimeout(nameTimer); nameTimer = setTimeout(() => $('name').classList.remove('on'), 1800);
  }

  // ---- おく・こわす ----
  // ray がなければ画面のまんなか、あれば さわった場所の先
  const cast = (ray) => world.cast(player.eyePos(), ray ?? player.dir(), ray ? C.touch.reach : C.player.reach);
  const rayAt = (x, y) => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return player.dir();
    return player.rayDir(x / w * 2 - 1, 1 - y / h * 2, fovNow, w / h);
  };
  function change([x, y, z], value) {
    if (!world.inside(x, y, z)) return;
    const before = world.raw(x, y, z);
    if (before === value) return;
    undo.push({ cell: [x, y, z], before });
    if (undo.length > 300) undo.shift();
    world.setRaw(x, y, z, value);
    const box = world.updateLightAt(x, y, z, before & 63, value & 63);
    worldDirty = true;
    renderer.dirtyBox(box.x0, box.y0, box.z0, box.x1, box.y1, box.z1);
    updateMapCell(x, z);
    saveSoon();
  }
  function breakBlock(ray) {
    swing = 0;
    const h = cast(ray);
    if (!h) return;
    change(h.cell, 0); renderer.burst(h.cell, h.id); KAZU.audio.break(h.id);
  }
  function placeBlock(ray) {
    const h = cast(ray);
    if (!h) return;
    const c = h.cell.map((v, i) => v + h.normal[i]);
    if (h.normal.every((v) => !v)) return;
    if (c[1] >= world.height) return toast(`これより たかくは つめないよ（Y=${world.height - 1} まで）`);
    if (!world.inside(...c)) return toast('ここから さきには おけないよ');
    if (player.touches(c)) return;
    swing = 0;
    const item = selectedItem();
    const dir = item.id <= 9 ? player.faceDir() : 0;
    change(c, item.id | (dir << 6)); KAZU.audio.place(item.id);
  }
  function pickBlock() {
    const h = cast();
    if (!h) return;
    if (h.id >= 1 && h.id <= 9) {
      if (palette !== 0) switchPalette(0, false);
      select(h.id - 1);
      return;
    }
    const idx = KAZU.nature.findIndex((b) => b.id === h.id);
    if (idx >= 0) {
      if (palette !== 1) switchPalette(1, false);
      select(idx);
    } else if (KAZU.terrainInfo[h.id]) {
      toast(KAZU.terrainInfo[h.id].name);
    }
  }
  function undoLast() {
    const u = undo.pop();
    if (!u) return toast('もどせる ものが ないよ');
    const now = world.get(...u.cell);
    world.setRaw(...u.cell, u.before);
    const box = world.updateLightAt(u.cell[0], u.cell[1], u.cell[2], now, u.before & 63);
    worldDirty = true;
    renderer.dirtyBox(box.x0, box.y0, box.z0, box.x1, box.y1, box.z1);
    updateMapCell(u.cell[0], u.cell[2]);
    if (now && !u.before) renderer.burst(u.cell, now, 10);
    // 置いたのを取り消したときは壊す音、壊したのを戻したときは置く音を鳴らす
    if (u.before) KAZU.audio.place(u.before & 63);
    else if (now) KAZU.audio.break(now);
    player.unstick(); saveSoon();
  }
  const act = (button) => (button === 0 ? breakBlock() : placeBlock());

  function goHome(showToast = true) {
    player.spawn(); stepped = 0; lastStepKey = ''; lastCoordKey = ''; refresh(); saveSoon();
    if (showToast) toast('しまの まんなかに もどったよ');
  }
  function applySky(index, announce) {
    const n = Number.isInteger(index) ? index : 0;
    skyIndex = ((n % KAZU.skies.length) + KAZU.skies.length) % KAZU.skies.length;
    renderer.setSky(skyIndex);
    const label = KAZU.skies[skyIndex].name;
    $('sky').textContent = 'そら: ' + label;
    const skyBtn = $('sky-btn');
    if (skyBtn) {
      skyBtn.setAttribute('data-sky', String(skyIndex));
      $('sky-btn-label').textContent = label;
    }
    savePrefs();
    if (announce) toast(`そらを「${label}」に かえたよ`);
  }
  function applyCoords(on, announce) {
    showCoords = !!on;
    $('coords-btn').textContent = showCoords ? 'ざひょう: あり' : 'ざひょう: なし';
    lastCoordKey = '';
    refresh();
    updateCoords();
    savePrefs();
    if (announce) toast(showCoords ? 'ざひょうを だしたよ' : 'ざひょうを かくしたよ');
  }
  function applyStepMusic(on, announce) {
    stepMusic = !!on;
    $('stepmusic-btn').textContent = stepMusic ? 'おんがくステップ: あり' : 'おんがくステップ: なし';
    savePrefs();
    if (announce) toast(stepMusic ? 'おんがくステップ あり' : 'おんがくステップ なし');
  }

  // ---- はじめる・とめる ----
  function refresh() {
    flyShown = player.flying;
    document.body.className = [
      playing ? 'playing' : started ? 'paused' : '',
      dragMode && 'drag',
      touchMode && 'touch',
      flyShown && 'flying',
      !showCoords && 'hide-coords',
    ].filter(Boolean).join(' ');
  }
  function setTouch(on) {
    if (on === touchMode || (on && document.pointerLockElement)) return;
    touchMode = on;
    if (playing) { dragMode = !on; touch.clear(); }
    refresh();
  }
  // さいごに さわったものに合わせて、タッチ用とマウス用を切りかえる
  addEventListener('pointerdown', (e) => setTouch(e.pointerType !== 'mouse'), true);
  function play() {
    wanted = false; playing = true; started = true;
    lastCoordKey = '';
    refresh(); updateCoords();
    document.activeElement?.blur(); $('confirm').hidden = true; $('reset').hidden = false;
    select(slot);
  }
  function pause() {
    if (!playing) return;
    playing = false; keys.clear(); buttons[0] = buttons[2] = 0; drag = null; lastStepKey = ''; touch.clear();
    updateBlockCount();
    refresh(); $('start').textContent = 'つづける';
    save(true);
  }
  function lock() {
    try { canvas.requestPointerLock()?.catch?.(lockFailed); } catch (e) { lockFailed(); }
  }
  function lockFailed() {
    if (!wanted || document.pointerLockElement) return;
    if (everLocked) {
      // Esc の直後はブラウザが少しのあいだロックをことわるので、待ってもう一度
      if (wanted === 'retry') { wanted = false; $('start').textContent = 'つづける'; return; }
      wanted = 'retry'; $('start').textContent = 'ちょっと まってね'; setTimeout(lock, 1300);
    } else {
      dragMode = true; play();
      toast('ドラッグで まわりを みる・クリックで こわす・みぎクリックで おく', 6);
    }
  }
  function start() {
    if (playing || wanted) return;
    KAZU.audio.wake();
    if (touchMode) { dragMode = false; return play(); }
    // ドラッグ操作のときも、マウス固定が使えるようになっていれば切りかえる
    if (dragMode) { play(); return lock(); }
    wanted = true; lock();
    setTimeout(() => { if (wanted === true) lockFailed(); }, 900);
  }
  document.addEventListener('pointerlockchange', () => {
    buttons[0] = buttons[2] = 0;
    if (document.pointerLockElement === canvas) { everLocked = true; touchMode = false; dragMode = false; play(); } else if (!dragMode && !touchMode) pause();
  });
  const stop = () => { if (document.pointerLockElement) document.exitPointerLock(); else pause(); };

  // ---- マウス ----
  const turn = (dx, dy, k = 1) => {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    player.yaw -= dx * C.sensitivity * k;
    player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - dy * C.sensitivity * k));
  };
  addEventListener('mousemove', (e) => {
    if (!playing || touchMode) return;
    if (!dragMode) {
      // ときどき飛んでくる、ありえない大きさの値はすてる
      if (Math.abs(e.movementX) < 300 && Math.abs(e.movementY) < 300) turn(e.movementX, e.movementY);
    } else if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.far += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY;
      if (drag.far > 5) turn(dx, dy, 1.8);
    }
  });
  canvas.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (!playing || touchMode) return;
    if (e.button === 1) return pickBlock();
    if (dragMode) { drag = { x: e.clientX, y: e.clientY, far: 0, button: e.button }; return; }
    if (e.button === 0 || e.button === 2) { act(e.button); buttons[e.button] = C.repeatDelay * 1.5; }
  });
  addEventListener('mouseup', (e) => {
    if (dragMode && drag && playing) {
      if (drag.far <= 5 && (drag.button === 0 || drag.button === 2)) act(drag.button);
      drag = null;
    }
    if (e.button in buttons) buttons[e.button] = 0;
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  let wheelAt = 0;
  addEventListener('wheel', (e) => {
    if (!playing) return;
    const now = performance.now();
    if (now - wheelAt < 55 || !e.deltaY) return;
    wheelAt = now; select(slot + Math.sign(e.deltaY));
  }, { passive: true });

  // ---- キーボード ----
  function jumpPress(now) {
    if (now - tapped.Space > (touchMode ? 420 : 320)) { tapped.Space = now; return; }
    player.flying = !player.flying; player.vel[1] = 0; tapped.Space = -1000;
    toast(!player.flying ? 'とぶの おしまい' : touchMode ? 'とんでるよ　うえ・した ボタンで うごこう' : 'とんでるよ　Space うえ・Shift した');
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' && pendingUpdate && !e.ctrlKey && !e.metaKey) { save(true); location.reload(); return; }
    if (!playing) {
      if (e.code === 'KeyE' && started && !e.repeat) start();
      return;
    }
    if (['Space', 'Tab', 'F3', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Quote'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    const now = performance.now();
    if (e.code === 'Space') jumpPress(e.timeStamp);
    if (e.code === 'KeyW' || e.code === 'ArrowUp') { if (now - tapped.KeyW < 300) player.sprint = true; tapped.KeyW = now; }
    keys.add(e.code);
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (n) select(n[1] - 1);
    else if (e.code === 'Tab' || e.code === 'KeyQ') switchPalette(1 - palette, true);
    else if (e.code === 'F3' || e.code === 'KeyC') applyCoords(!showCoords, true);
    else if (e.code === 'KeyN') applyStepMusic(!stepMusic, true);
    else if (e.code === 'KeyE' || e.code === 'Escape') stop();
    else if (e.code === 'KeyZ') undoLast();
    else if (e.code === 'KeyM') { mute(); toast($('sound').textContent); }
    else if (e.code === 'KeyH') goHome();
    else if (e.code === 'KeyT') applySky(skyIndex + 1, true);
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if ((e.code === 'KeyW' || e.code === 'ArrowUp') && !keys.has('KeyW') && !keys.has('ArrowUp')) player.sprint = false;
  });
  addEventListener('blur', () => { keys.clear(); buttons[0] = buttons[2] = 0; });
  // あるきながら Ctrl をおすと Ctrl+W で閉じてしまうので、たしかめる
  addEventListener('beforeunload', (e) => {
    save(true);
    if (playing && (keys.has('ControlLeft') || keys.has('ControlRight'))) e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    buttons[0] = buttons[2] = 0;
    if (touchMode) pause();
    save(true);
  });
  addEventListener('pagehide', () => save(true));

  // ---- メニュー・ミニマップボタン ----
  const mute = () => { $('sound').textContent = KAZU.audio.toggle() ? 'おと なし' : 'おと あり'; savePrefs(); };
  $('sound').onclick = mute;
  $('sky').onclick = () => applySky(skyIndex + 1, true);
  $('sky-btn').addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    applySky(skyIndex + 1, true);
    e.currentTarget.blur();
  });
  $('coords-btn').onclick = () => applyCoords(!showCoords, true);
  $('stepmusic-btn').onclick = () => applyStepMusic(!stepMusic, true);
  $('home').onclick = () => { goHome(); start(); };
  $('map-btn').onclick = () => { $('map-btn').classList.toggle('big'); $('map-btn').blur(); };
  $('start').onclick = start;
  $('reset').onclick = () => { $('reset').hidden = true; $('confirm').hidden = false; $('no').focus(); };
  $('no').onclick = () => { $('confirm').hidden = true; $('reset').hidden = false; };
  $('yes').onclick = () => {
    world.generate(); player.spawn(); stepped = 0; lastStepKey = ''; lastCoordKey = ''; undo.length = 0;
    worldDirty = true; encodedWorld = null;
    renderer.dirtyAll(); rebuildMap(); updateBlockCount(); updateCoords();
    started = true; save(true); started = false;
    $('no').onclick(); refresh(); $('start').textContent = 'はじめる';
  };

  // ---- アップデートのおしらせ ----
  KAZU.onUpdate = (info) => {
    pendingUpdate = info;
    $('update').hidden = false; $('update').querySelector('b').textContent = touchMode ? 'ここを さわると よみこむ' : 'R キーで よみこむ';
    $('update').querySelector('span').textContent = info.note;
  };
  $('update').onclick = () => { save(true); location.reload(); };
  setInterval(() => {
    if (pendingUpdate || document.hidden || window.claude) return; // claude.ai のページは自動で新しくなる
    const s = document.createElement('script');
    s.src = 'js/version.js?t=' + Date.now();
    s.onload = s.onerror = () => s.remove();
    document.head.append(s);
  }, /^(localhost|127\..*)?$/.test(location.hostname) ? 15000 : 60000);

  // ---- 毎フレーム ----
  // 重い iPad では、絵の細かさを少しずつ下げて なめらかさを守る
  const pace = { n: 0, sum: 0, first: 0, steps: [1.5, 1.15], done: false };
  function watchPace(raw) {
    if (pace.done || raw > 0.2) return;
    pace.sum += raw;
    if (++pace.n < 100) return;
    const avg = pace.sum / pace.n; pace.n = pace.sum = 0;
    if (avg < 0.024) { pace.done = !pace.first; return; }
    pace.first ||= avg;
    if (pace.steps.length) renderer.maxScale = pace.steps.shift();
    else { if (avg > pace.first * 0.85) renderer.maxScale = 2; pace.done = true; } // 効かないなら（省電力モードなど）元にもどす
  }

  let last = 0, saveClock = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (lost) return;
    try {
      if (!last) last = now;
      const rawDt = Math.max(0, (now - last) / 1000);
      if (playing) watchPace(rawDt);
      const dt = Math.min(0.05, rawDt); last = now;
      if (playing) {
        const has = (...c) => c.some((k) => keys.has(k));
        touch.tick(dt);
        const t = touch.state;
        const input = {
          x: has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft') + t.x,
          z: has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp') + t.z,
          jump: has('Space') || t.up, sneak: has('ShiftLeft', 'ShiftRight') || t.sneak || t.down,
          sprint: (player.sprint && !has('ShiftLeft', 'ShiftRight')) || t.sprint, autoJump: touchMode,
        };
        player.update(dt, input);
        if (player.hitCeiling && now - ceilingToastAt > 3000) {
          ceilingToastAt = now;
          toast('これより うえには とべないよ', 2.2);
        }
        if (player.pos[1] < -14) { player.spawn(); stepped = 0; lastStepKey = ''; toast('おっと！ しまに もどってきたよ'); }
        // おんがくステップ（数字ブロックの上を歩くと木琴が鳴る）
        if (player.ground) {
          const st = player.standingCell();
          if (st) {
            const key = `${st.cell[0]},${st.cell[1]},${st.cell[2]}`;
            if (key !== lastStepKey) {
              lastStepKey = key;
              if (stepMusic && st.id >= 1 && st.id <= 9) {
                KAZU.audio.stepNote(st.id);
                stepped = player.walked;
              }
            }
          }
        } else {
          lastStepKey = '';
        }
        if (player.walked - stepped > 1.9) { stepped = player.walked; KAZU.audio.step(); }
        for (const b of [0, 2]) if (buttons[b] > 0 && (buttons[b] -= dt) <= 0) { act(b); buttons[b] = C.repeatDelay; }
        if ((saveClock += dt) > 5) { saveClock = 0; save(); }
        const h = touchMode ? null : cast(); target = touchMode ? t.target : h && h.cell;
        if (player.flying !== flyShown) refresh();
        updateCoords();
        drawMinimap();
      }
      renderer.step(dt);
      swing = Math.min(1, swing + dt * 4.2); raise = Math.max(0, raise - dt * 6);
      const running = playing && (player.sprint || touch.state.sprint) && Math.hypot(player.vel[0], player.vel[2]) > 5;
      fovNow += ((running && !calm ? C.fov + 7 : C.fov) - fovNow) * (1 - Math.exp(-dt * 9));

      if (started) {
        renderer.draw({ eye: player.eyePos(), dir: player.dir(), fov: fovNow, target: playing ? target : null,
          held: playing && !touchMode ? { id: selectedItem().id, swing, raise, bob: calm ? 0 : player.walked * 2.2 } : null });
      } else {
        // タイトル画面: 広くなった島のまわりをゆっくり回る
        if (!calm) orbit += dt * 0.045;
        const m = C.size / 2, r = C.size * 1.12, eye = [m + Math.sin(orbit) * r, C.ground + C.size * 0.44, m + Math.cos(orbit) * r];
        renderer.draw({ eye, dir: [m - eye[0], C.ground - 2 - eye[1], m - eye[2]], fov: 50, fogStart: r * 1.35, fogDensity: 0.003 });
      }
      frameErrors = 0;
    } catch (e) {
      console.error('frame error', e);
      frameErrors++;
      // 万一の座標異常や一時エラー時は自動で安全復帰を試みる
      if (player) player.sanitize();
      if (frameErrors >= 5) {
        lost = true;
        save(true);
        $('fatal').hidden = false; $('fatal').querySelector('code').textContent = e?.message || String(e);
      }
    }
  }

  try {
    world = new KAZU.World(); player = new KAZU.Player(world);
    const label = () => { $('start').textContent = latest ? 'つづきから あそぶ' : 'はじめる'; };
    load();
    renderer = new KAZU.Renderer(canvas, world);
    const prefs = loadPrefs();
    if (prefs.muted) { KAZU.audio.setMuted(true); $('sound').textContent = 'おと なし'; }
    showCoords = prefs.coords !== false;
    stepMusic = prefs.stepMusic !== false;
    applySky(prefs.sky ?? 0, false);
    applyCoords(showCoords, false);
    applyStepMusic(stepMusic, false);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      lost = true;
      save(true);
      toast('がめんを さいきどう しているよ…', 5);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        // 復旧時は影の解像度を軽量化して再発を防ぐ
        renderer = new KAZU.Renderer(canvas, world, { shadowSize: 1024, maxScale: Math.min(renderer?.maxScale || 1.5, 1.5) });
        if (KAZU.game) KAZU.game.renderer = renderer;
        renderer.setSky(skyIndex);
        lost = false;
        toast('がめんが もどったよ！', 2.2);
      } catch (e) {
        console.error('webgl restore failed', e);
        $('fatal').hidden = false; $('fatal').querySelector('code').textContent = e?.message || 'WebGL restore failed';
      }
    });
    buildUi(); select(slot, true); label(); rebuildMap(); updateBlockCount(); updateCoords();
    touch = KAZU.setupTouch({
      playing: () => playing, flying: () => player.flying, jumpPress, undo: undoLast, rest: () => stop(),
      turn: (dx, dy) => turn(dx, dy, C.touch.look / C.sensitivity),
      place: (x, y) => placeBlock(rayAt(x, y)), dig: (x, y) => breakBlock(rayAt(x, y)),
      look: (x, y) => cast(rayAt(x, y))?.cell ?? null,
    });
    refresh();

    const take = (data) => {
      if (!adoptObject(data, null)) return;
      store(data, true); renderer.dirtyAll(); rebuildMap(); updateBlockCount();
      syncPaletteTabs(); renderBar(); select(slot, true); updateCoords(); label();
    };
    // IndexedDB に新しいセーブデータ（localStorage 容量超過時の保存など）があれば引き継ぐ
    idbLoad().then((idbData) => {
      if (idbData && idbData.savedAt > savedAt && !started) take(idbData);
    });
    if (!KAZU.cloud.available()) $('saved').textContent = 'この たんまつに ほぞん';
    else {
      KAZU.cloud.onStatus = (t) => { $('saved').textContent = t; };
      const atBoot = savedAt;
      const ready = () => { if ($('start').disabled) { $('start').disabled = false; label(); } };
      $('start').disabled = true; $('start').textContent = 'よみこみちゅう';
      setTimeout(ready, 5000);
      KAZU.cloud.open().then(({ data, enable }) => {
        if (data && data.savedAt > atBoot) {
          // まだ始めていなければクラウドのつづきを使う。もう始めていたら、クラウドの世界は別にとっておく
          if (started) KAZU.cloud.keepOld(data); else take(data);
        }
        enable();
        if (latest && latest.savedAt !== data?.savedAt) KAZU.cloud.push(latest, true);
      }).catch((e) => { console.warn('cloud', e); $('saved').textContent = 'この たんまつだけに ほぞん'; }).then(ready);
      // ページが新しい版に入れかわるときも、つづきから
      const hot = window.claude.hot;
      hot?.snapshot?.(() => { save(true); return { resume: playing, save: latest }; });
      hot?.ready?.((d) => {
        if (d?.save?.savedAt >= savedAt) take(d.save);
        if (d?.resume && touchMode) play();
      });
    }
    KAZU.game = {
      world, player, renderer, touch, save, start, stop, select, switchPalette,
      placeBlock, breakBlock, undoLast, goHome, applySky, applyCoords, applyStepMusic, keys,
      state: () => ({ playing, dragMode, touchMode, everLocked, palette, slot, target, skyIndex, showCoords, stepMusic, scale: renderer.maxScale }),
    };
    requestAnimationFrame(frame);
  } catch (e) {
    console.error(e);
    $('fatal').hidden = false; $('fatal').querySelector('code').textContent = e.message;
  }
})();
