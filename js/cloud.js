// クラウド保存。claude.ai のページとして開いたときだけ動く（PC のファイルで開いたときは何もしない）。
// 世界は、開いた人だけが読める場所に 1 つ入る。端末がちがっても同じ世界のつづきで遊べる。
KAZU.cloud = (() => {
  const GAP = 4000;
  let doc = null, old = null, next = null, busy = false, last = 0, timer = null;
  const status = (t) => { KAZU.cloud.status = t; KAZU.cloud.onStatus?.(t); };

  async function flush() {
    clearTimeout(timer); timer = null;
    if (!doc || busy || !next) return;
    const data = next; next = null; busy = true; last = Date.now();
    try { await doc.set(data); status('クラウドに ほぞんずみ'); } catch (e) {
      console.warn('cloud save', e); next ??= data; status('クラウドに ほぞん できていないよ');
    }
    busy = false;
    if (next) timer = setTimeout(flush, GAP);
  }

  return {
    status: '',
    available: () => !!window.claude?.use,
    // クラウドにある世界を返す（なければ null）。つながらなければ例外
    async open() {
      const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
      const id = db && user && await user.id();
      if (!id) throw new Error('signed out');
      const d = db.doc(`data/users/${id}/world1`);
      const snap = await new Promise((done, fail) => {
        const t = setTimeout(() => fail(new Error('timeout')), 20000);
        let off; off = d.onSnapshot((s) => { if (s.metadata?.fromCache) return; clearTimeout(t); done(s); setTimeout(() => off?.()); }, fail);
      });
      old = db.doc(`data/users/${id}/world1-old`);
      return { data: snap.exists ? snap.data() : null, enable() { doc = d; status('クラウドに ほぞん するよ'); if (next) flush(); } };
    },
    keepOld: (data) => old?.set(data).catch((e) => console.warn('cloud backup', e)),
    push(data, now) {
      next = data;
      if (!doc) return;
      if (now) flush(); else timer ??= setTimeout(flush, Math.max(0, last + GAP - Date.now()));
    },
  };
})();
