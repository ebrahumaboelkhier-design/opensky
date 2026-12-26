// Compare every rendered pixel, including a single changed glyph. Keep one
// enclosing rectangle so distant changes naturally promote to a full view.
function motionRect(a, b, width, height) {
  if (!a || a.length !== b.length || b.length !== width * height) return;
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let y = 0; y < height; y++) {
    const offset = y * width;
    let x = 0;
    while (x < width && a[offset + x] === b[offset + x]) x++;
    if (x === width) continue;
    if (y - top > height * 0.46) return;
    top = Math.min(y, top);
    bottom = y;
    left = Math.min(left, x);
    let end = width - 1;
    while (end > x && a[offset + end] === b[offset + end]) end--;
    right = Math.max(right, end);
    if (right - left > width * 0.46) return;
  }
  if (right < 0) return null;
  const x = Math.max(0, left - 64),
    y = Math.max(0, top - 48);
  const w = Math.min(width, right + 65) - x,
    h = Math.min(height, bottom + 49) - y;
  if (w > width * 0.5 || h > height * 0.5 || w * h > width * height * 0.2)
    return;
  return { x, y, width: w, height: h };
}
class MotionStream {
  constructor(video, omni, make = () => document.createElement("canvas")) {
    this.make = make;
    this.video = video;
    this.omni = omni;
    this.canvas = make();
    this.frames = [];
    this.sound = [];
  }
  sample(now) {
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w || !h) return;
    const scale = Math.min(1, 1440 / Math.max(w, h));
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    const c = this.canvas;
    if (
      c.width !== width ||
      c.height !== height ||
      this.w !== w ||
      this.h !== h
    ) {
      this.w = w;
      this.h = h;
      c.width = width;
      c.height = height;
      this.latest = this.sent = null;
      this.frames = [];
    }
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(this.video, 0, 0, width, height);
    const pixels = new Uint32Array(
      ctx.getImageData(0, 0, width, height).data.buffer,
    );
    const diff = motionRect(this.latest?.pixels, pixels, width, height);
    if (diff !== null && this.latest === this.sent) this.change = diff;
    else if (diff !== null) this.change = undefined;
    if (diff !== null) {
      this.latest = { pixels, image: c.toDataURL("image/jpeg", 0.78) };
      if (this.omni) {
        const thumb = this.make();
        const factor = Math.min(1, 512 / Math.max(width, height));
        thumb.width = Math.round(width * factor);
        thumb.height = Math.round(height * factor);
        thumb.getContext("2d").drawImage(c, 0, 0, thumb.width, thumb.height);
        this.frames.push({ at: now, url: thumb.toDataURL("image/jpeg", 0.68) });
        if (this.frames.length > 16) this.frames.shift();
      }
    }
    return this.latest;
  }
  start() {
    const tick = () => {
      if (this.closed) return;
      if (!this.at || performance.now() - this.at >= 240) {
        this.at = performance.now();
        try {
          this.sample(Date.now());
        } catch {
          this.latest = null;
        }
      }
      this.ticket = this.video.requestVideoFrameCallback(tick);
    };
    if (this.video.requestVideoFrameCallback) tick();
  }
  close() {
    this.closed = true;
    if (this.ticket != null) this.video.cancelVideoFrameCallback?.(this.ticket);
    this.latest = this.sent = null;
    this.frames = [];
    this.sound = [];
    this.canvas.width = 0;
  }
  push(data, at) {
    if (!this.closed && data.byteLength === 640) {
      this.sound.push({ data, at });
      if (this.sound.length > 200) this.sound.shift();
    }
  }
  peek(end) {
    if (this.closed || !this.latest) return null;
    const last = this.frames.at(-1);
    return {
      image: last?.url || this.latest.image,
      sound: this.sound
        .filter((p) => p.at >= end - 1000 && p.at <= end)
        .map((p) => p.data),
    };
  }
  read({ id, previous, clip }, now) {
    const frame = this.sample(now);
    if (!frame) throw Error("Waiting for a screen frame.");
    const { width, height } = this.canvas;
    const result = { image: frame.image, id };
    if (this.sent && this.sent !== frame && this.id === previous) {
      const rect =
        this.change ??
        motionRect(this.sent.pixels, frame.pixels, width, height);
      if (rect) {
        const crop = this.make();
        crop.width = rect.width;
        crop.height = rect.height;
        crop.getContext("2d").drawImage(this.canvas, -rect.x, -rect.y);
        result.detail = {
          image: crop.toDataURL("image/jpeg", 0.9),
          region: {
            x: (1000 * rect.x) / width,
            y: (1000 * rect.y) / height,
            w: (1000 * rect.width) / width,
            h: (1000 * rect.height) / height,
          },
        };
      }
    }
    this.sent = frame;
    this.id = id;
    if (this.omni && clip) {
      const since = clip.end - Math.min(4000, clip.ms);
      const during = (p) =>
        p.at >= since && p.at <= clip.end && now - p.at <= 4200;
      const frames = this.frames.filter(during);
      result.frames = frames
        .filter(
          (_, i) =>
            i === 0 ||
            i === Math.floor(frames.length / 2) ||
            i === frames.length - 1,
        )
        .map((p) => ({ url: p.url, ms: Math.round(clip.end - p.at) }));
      result.sound = this.sound.filter(during).map((p) => p.data);
      this.frames = [];
      this.sound = [];
    }
    return result;
  }
}
if (typeof module !== "undefined")
  module.exports = { motionRect, MotionStream };
