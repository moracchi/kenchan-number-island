// iPad のタッチ操作。
//   ひだりのスティック … あるく（いっぱいに たおすと はしる）
//   画面をなぞる       … まわりを見る
//   トンとタッチ       … さわった場所に おく
//   ながおし           … さわったブロックを こわす（おしたまま つづけて こわせる）
KAZU.setupTouch = (game) => {
  const C = KAZU.config.touch, $ = (id) => document.getElementById(id);
  const canvas = $('view'), stick = $('stick'), knob = $('knob'), ring = $('ring');
  const state = { x: 0, z: 0, sprint: false, up: false, down: false, sneak: false, target: null };
  const fingers = new Map();
  const isTouch = (e) => e.pointerType !== 'mouse';

  // 長押しの虫めがね・拡大・スクロールを止める
  for (const el of [canvas, $('pad')]) for (const t of ['touchstart', 'touchmove']) el.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  for (const t of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault());

  // ---- 画面をさわる指 ----
  canvas.addEventListener('pointerdown', (e) => {
    if (!isTouch(e) || !game.playing()) return;
    e.preventDefault();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, time: 0, mode: 'wait', steady: true });
  });
  canvas.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const far = Math.hypot(e.clientX - f.sx, e.clientY - f.sy);
    if (f.mode === 'wait' && far > C.slop) { f.mode = 'look'; f.steady = false; f.x = e.clientX; f.y = e.clientY; }
    // こわしている間の小さな手ぶれでは、向きを変えない
    if (f.mode === 'dig' && f.steady && far > C.slop * 1.6) { f.steady = false; f.x = e.clientX; f.y = e.clientY; }
    if (!f.steady) game.turn(e.clientX - f.x, e.clientY - f.y);
    f.x = e.clientX; f.y = e.clientY;
  });
  const lift = (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    if (e.type === 'pointerup' && f.mode === 'wait' && game.playing()) game.place(f.x, f.y);
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);

  // ---- スティック ----
  let stickId = null;
  const moveStick = (e) => {
    const b = stick.getBoundingClientRect(), r = b.width / 2;
    let x = (e.clientX - b.left - r) / r, y = (e.clientY - b.top - r) / r;
    const len = Math.hypot(x, y), k = len > 1 ? 1 / len : 1;
    x *= k; y *= k;
    knob.style.transform = `translate(${x * r * 0.62}px, ${y * r * 0.62}px)`;
    const push = Math.min(1, Math.max(0, (Math.min(len, 1) - 0.16) / 0.5)); // 少したおすだけで ふつうに歩く
    const n = Math.min(len, 1) || 1;
    state.x = x / n * push; state.z = y / n * push;
    state.sprint = len > 0.94 && y < -0.5;
    stick.classList.toggle('run', state.sprint);
  };
  const dropStick = () => {
    stickId = null; state.x = state.z = 0; state.sprint = false;
    knob.style.transform = ''; stick.classList.remove('run', 'on');
  };
  stick.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return;
    e.preventDefault(); stickId = e.pointerId; stick.setPointerCapture(e.pointerId); stick.classList.add('on'); moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  for (const t of ['pointerup', 'pointercancel']) stick.addEventListener(t, (e) => { if (e.pointerId === stickId) dropStick(); });

  // ---- ボタン ----
  const button = (id, down, up) => {
    const el = $(id), held = new Set();
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); held.add(e.pointerId); el.classList.add('on'); down(e); });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, (e) => {
      if (!held.delete(e.pointerId) || held.size) return;
      el.classList.remove('on'); up?.();
    });
  };
  const setSneak = (on) => { state.sneak = on; $('sneak').classList.toggle('lit', on); };
  button('jump', (e) => { state.up = true; setSneak(false); game.jumpPress(e.timeStamp); }, () => { state.up = false; });
  button('sneak', () => { if (game.flying()) state.down = true; else setSneak(!state.sneak); }, () => { state.down = false; });
  button('undo', () => game.undo());
  button('rest', () => {}, game.rest);

  return {
    state,
    clear() { fingers.clear(); dropStick(); state.up = state.down = false; ring.hidden = true; state.target = null; },
    // 毎フレーム: 長押しの進みぐあい
    tick(dt) {
      if (game.flying() && state.sneak) setSneak(false);
      let shown = null;
      for (const f of fingers.values()) {
        if (f.mode === 'look') continue;
        f.time += dt;
        if (f.mode === 'wait' && f.time >= C.hold) { f.mode = 'dig'; f.time = 0; f.first = true; }
        if (f.mode === 'dig' && (f.first || f.time >= C.digRepeat)) { f.first = false; f.time = 0; game.dig(f.x, f.y); }
        if (f.mode === 'dig' || f.time > C.hold * 0.35) shown = f;
      }
      state.target = shown ? game.look(shown.x, shown.y) : null;
      ring.hidden = !shown || !state.target;
      if (!ring.hidden) {
        ring.style.transform = `translate(${shown.x}px, ${shown.y}px)`;
        ring.style.setProperty('--p', Math.min(1, shown.time / (shown.mode === 'dig' ? C.digRepeat : C.hold)));
      }
    },
  };
};
