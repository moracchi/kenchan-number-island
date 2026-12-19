// 音。数字ブロックは 1=ド 2=レ … 8=たかいド 9=たかいレ の木琴。
(() => {
  const SCALE = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33];
  let ctx, out, muted = false;

  function wake() {
    if (!ctx) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      ctx = new A(); out = ctx.createGain(); out.gain.value = 0.32; out.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }
  function tone(freq, gain, length, type = 'sine', slide = 1) {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(out); o.start(t); o.stop(t + length + 0.02);
  }
  function noise(gain, length, cutoff) {
    const n = Math.floor(ctx.sampleRate * length), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = b; f.type = 'lowpass'; f.frequency.value = cutoff; g.gain.value = gain;
    s.connect(f).connect(g).connect(out); s.start();
  }
  const on = () => ctx && !muted;

  KAZU.audio = {
    wake,
    place(id) {
      if (!on()) return;
      const f = SCALE[id - 1];
      if (f) { tone(f, 0.8, 0.55); tone(f * 4, 0.16, 0.16); noise(0.25, 0.03, 2600); } else { tone(150, 0.6, 0.12, 'sine', 0.7); noise(0.5, 0.07, 900); }
    },
    break(id) {
      if (!on()) return;
      const f = SCALE[id - 1];
      if (f) tone(f / 2, 0.5, 0.2, 'triangle', 0.72);
      noise(0.7, 0.13, id > 9 ? 800 : 1700);
    },
    step() { if (on()) noise(0.13, 0.06, 520); },
    toggle() { muted = !muted; return muted; },
    setMuted(v) { muted = !!v; return muted; },
    isMuted() { return muted; },
  };
})();
