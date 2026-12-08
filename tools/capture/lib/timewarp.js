// Runs in the page before its own code (yt capture replay). Scales the page clock by window.__setTs(k): performance.now,
// Date.now and animation frame times run k times real speed, in the page and in every worker it starts. A game that
// moves by its clock then plays slower or faster while each frame takes as long as it takes to film.
function __tw() {
  // Scales the page clock by window.__ts (1 = normal). Wraps performance.now, Date.now and rAF timestamps; also injects itself into workers.
  const src = __tw.toString() + "\n__tw();";
  const g = self; if (g.__twInstalled) return; g.__twInstalled = true;
  g.__ts = 1;
  const pn = performance.now.bind(performance), dn = Date.now;
  let baseReal = pn(), baseWarp = pn();
  const warp = () => baseWarp + (pn() - baseReal) * g.__ts;
  g.__setTs = (k) => { baseWarp = warp(); baseReal = pn(); g.__ts = k; };
  const d0 = dn() - pn();
  performance.now = warp; Date.now = () => Math.floor(d0 + warp());
  if (g.requestAnimationFrame) { const raf = g.requestAnimationFrame.bind(g); g.requestAnimationFrame = (cb) => raf(() => cb(warp())); }
  if (g.Worker) {
    const W = g.Worker; const workers = [];
    g.Worker = function (url, opts) {
      const abs = new URL(url, location.href).href;
      const boot = src + (opts && opts.type === "module" ? `\nimport ${JSON.stringify(abs)};` : `\nimportScripts(${JSON.stringify(abs)});`);
      const w = new W(URL.createObjectURL(new Blob([boot], { type: "text/javascript" })), opts); workers.push(w); return w;
    };
    g.Worker.prototype = W.prototype;
    g.__workers = workers;
  }
  if (!g.window) g.addEventListener("message", (e) => { if (e.data && e.data.__setTs) g.__setTs(e.data.__setTs); });
}
__tw();
