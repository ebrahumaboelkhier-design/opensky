// Corner shapes follow the system, as in Opensky's other windows.
if (!/Mac/.test(navigator.platform))
  document.documentElement.classList.add("win");
if (navigator.platform.startsWith("Win"))
  document.documentElement.classList.add("windows");
// The full-screen window can be a fraction of a DIP wider than the monitor.
// Position its marks from the native pixel offset when supplied.
function overlayPoint({ x, y }, pixel) {
  if (pixel)
    return { x: pixel.x / devicePixelRatio, y: pixel.y / devicePixelRatio };
  return { x: (x * innerWidth) / 1000, y: (y * innerHeight) / 1000 };
}
const place = (el, left, top, width, height) =>
  Object.assign(el.style, {
    left: left + "px",
    top: top + "px",
    width: width + "px",
    height: height + "px",
  });
function add(action) {
  const el = document.createElement("div");
  el.className = "mark " + action;
  document.body.append(el);
  return el;
}
// A box stands a little outside its target, but never off the screen.
function drawBox(el, x, y, w, h) {
  const edge = 4;
  const left = Math.max(edge, x - 10);
  const top = Math.max(edge, y - 10);
  const right = Math.min(innerWidth - edge, x + w + 10);
  const bottom = Math.min(innerHeight - edge, y + h + 10);
  place(el, left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}
function drawLine(el, x, y, w, h) {
  place(el, x, y, w, h);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.innerHTML = '<line x2="100%" y2="100%"/>';
  el.append(svg);
}
// Opensky's own pointer, the peak of its logo. The tip is the exact place. It
// glides there from where it last was, and dips as it presses.
let peak, flight, journey;
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function arc(from, to, steps = 32) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const bend = Math.min(0.14, 60 / (Math.hypot(dx, dy) || 1));
  const side = dx >= 0 ? 1 : -1;
  const mid = {
    x: from.x + dx / 2 + dy * bend * side,
    y: from.y + dy / 2 - dx * bend * side,
  };
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = smooth(i / steps),
      u = 1 - t;
    return {
      x: u * u * from.x + 2 * u * t * mid.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * mid.y + t * t * to.y,
    };
  });
}
function clearPointer() {
  journey = null;
  flight?.cancel();
  flight = null;
  peak = null;
}
function glide(step, to, fresh) {
  const view = peak;
  const matrix = new DOMMatrix(
    getComputedStyle(view).transform === "none"
      ? undefined
      : getComputedStyle(view).transform,
  );
  const from = fresh
    ? {
        x: Math.min(innerWidth - 1, to.x + 40),
        y: Math.min(innerHeight - 1, to.y + 60),
      }
    : { x: matrix.m41, y: matrix.m42 };
  journey = step.id;
  flight?.cancel();
  flight = null;
  view.className = "pointer smooth";
  const transform = ({ x, y }) => "translate(" + x + "px," + y + "px)";
  view.style.transform = transform(to);
  const size = [innerWidth, innerHeight, devicePixelRatio];
  const done = () =>
    requestAnimationFrame(() => {
      if (
        journey !== step.id ||
        !view.isConnected ||
        size[0] !== innerWidth ||
        size[1] !== innerHeight ||
        size[2] !== devicePixelRatio
      )
        return;
      const m = new DOMMatrix(getComputedStyle(view).transform);
      if (Math.hypot(m.m41 - to.x, m.m42 - to.y) < 0.1)
        sky.send("pointer-arrived", step.id);
    });
  if (!view.animate || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return done();
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 0.1) return done();
  const ms = fresh
    ? 260
    : Math.min(480, Math.round(160 + 60 * Math.log2(1 + distance / 40)));
  flight = view.animate(
    arc(from, to).map((p) => ({
      transform: transform({
        x: Math.max(0, Math.min(innerWidth, p.x)),
        y: Math.max(0, Math.min(innerHeight, p.y)),
      }),
    })),
    { duration: step.slow ? Math.max(720, ms * 2) : ms, easing: "linear" },
  );
  flight.finished.then(done, () => {});
}
function movePointer(step, pixel) {
  const { x, y } = overlayPoint(step, pixel);
  const at = `translate(${x}px, ${y}px)`;
  const fresh = !peak?.isConnected;
  if (fresh) {
    peak = document.createElement("div");
    peak.innerHTML =
      '<svg viewBox="12 20 102 80"><path d="M18 87 65 29q4-5 7 1l37 57-38-24z"/></svg>';
    peak.className = "pointer";
    document.body.append(peak);
    if (!step.id) {
      // The first time, it comes up from a little below.
      peak.style.transform = at + " translate(40px, 60px)";
      void peak.offsetWidth;
    }
  }
  if (step.id) return glide(step, { x, y }, fresh);
  peak.className = step.slow ? "pointer slow" : "pointer";
  peak.style.transform = at;
}
function tapPointer() {
  if (!peak) return;
  peak.classList.remove("tap");
  void peak.offsetWidth;
  peak.classList.add("tap");
}
sky.on("clear", () => {
  clearPointer();
  document.body.replaceChildren();
});
sky.on("mark", (s, pixel) => {
  if (s.action === "pointer") return movePointer(s, pixel);
  if (s.action === "tap") return tapPointer();
  if (s.action === "numbers") {
    clearPointer();
    document.body.replaceChildren();
    for (const [i, { x, y }] of s.points.entries()) {
      const badge = add("number");
      badge.style.left = x + "px";
      badge.style.top = y + "px";
      badge.textContent = String(i + 1);
    }
    return;
  }
  const el = add(s.action);
  const { x, y } = overlayPoint(s, pixel);
  if (s.action === "label") {
    place(el, x, y, 0, 0);
    return placeLabel(el, s, x, y);
  }
  const w = ((s.w || 0) * innerWidth) / 1000;
  const h = ((s.h || 0) * innerHeight) / 1000;
  if (s.action === "line") drawLine(el, x, y, w, h);
  else drawBox(el, x, y, w, h);
  if (s.text) placeCaption(el, s.text);
});
