// "Life": turns a still picture into a seamless looping animation by warping it with smooth fields.
// Every moving term is sin/cos of (h * 2*pi*t/T) with integer h, so frame T equals frame 0 and the clip loops forever.
// Idea from living-ascii (yusen-dev, MIT): make stills move, with the motion built to close its own loop.
export const LIFE_STYLES = { sway: 'Sway', ripple: 'Ripple', breathe: 'Breathe', drift: 'Drift' };
const TAU = Math.PI * 2, MAXW = 560;

const mk = (w, h) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });

/** Components: displacement = sum over k of  S_k * P[i] + C_k * Q[i]  with S,C = sin / cos of (h*phase). */
function field(style, w, h, amount) {
  const n = w * h, W = w;
  const A = amount * (style === 'breathe' ? 0.045 : style === 'drift' ? 0.05 : 0.03) * W;
  const mkc = hh => ({ h: hh, px: new Float32Array(n), qx: new Float32Array(n), py: new Float32Array(n), qy: new Float32Array(n) });
  const comps = [];
  const add = (hh, fx, fy) => {                           // fx/fy(u, v) -> [amplitude, phase] per axis
    const c = mkc(hh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, u = x / w, v = y / h;
      const a = fx(u, v), b = fy(u, v);
      c.px[i] = a[0] * Math.cos(a[1]); c.qx[i] = a[0] * Math.sin(a[1]);
      c.py[i] = b[0] * Math.cos(b[1]); c.qy[i] = b[0] * Math.sin(b[1]);
    }
    comps.push(c);
  };
  const none = () => [0, 0];
  if (style === 'sway') {
    add(1, (u, v) => [A, TAU * (1.3 * u + 2.1 * v)], (u, v) => [A * 0.45, TAU * (2.2 * u + 1.1 * v + 0.35)]);
    add(2, (u, v) => [A * 0.4, TAU * (3.7 * u - 1.9 * v + 0.4)], (u, v) => [A * 0.2, TAU * (-2.9 * u + 3.3 * v)]);
  } else if (style === 'ripple') {
    const asp = h / w;
    add(1, (u, v) => { const dx = u - 0.5, dy = (v - 0.5) * asp, r = Math.hypot(dx, dy) || 1e-3; return [A * dx / r * 0.8, -TAU * 6 * r]; },
           (u, v) => { const dx = u - 0.5, dy = (v - 0.5) * asp, r = Math.hypot(dx, dy) || 1e-3; return [A * dy / r * 0.8, -TAU * 6 * r]; });
    add(2, (u, v) => [A * 0.25, TAU * (4 * v + 1.5 * u)], none);
  } else if (style === 'breathe') {
    add(1, u => [A * (u - 0.5) * 2, 0], (u, v) => [A * (v - 0.5) * 2 * (h / w), 0]);
  } else {                                                // drift: a slow circular pan
    add(1, () => [A, Math.PI / 2], () => [A * 0.6, 0]);
  }
  return comps;
}

/** Wrap a still source. params: { style, amount (0.1..1), secs (loop length), fps }. */
export function lifeSource(base, params) {
  const { style = 'sway', amount = 0.5, secs = 3, fps = 30 } = params;
  const bw = base.info.width, bh = base.info.height, k = Math.min(1, MAXW / bw);
  const w = Math.max(8, Math.round(bw * k)), h = Math.max(8, Math.round(bh * k));
  let pix = null, comps = null;
  const ready = async () => {
    if (pix) return;
    const bmp = await base.frameAt(0), c = mk(w, h), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, w, h);
    pix = x.getImageData(0, 0, w, h).data;
    comps = field(style, w, h, amount);
  };
  const out = new Uint8ClampedArray(w * h * 4);
  async function frameAt(t) {
    await ready();
    const ph = TAU * (((t % secs) + secs) % secs) / secs;
    const cs = comps.map(c => [Math.sin(c.h * ph), Math.cos(c.h * ph), c]);
    const n = w * h, src = pix, W1 = w - 1, H1 = h - 1;
    for (let i = 0, y = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      let dx = 0, dy = 0;
      for (let j = 0; j < cs.length; j++) { const [S, C, c] = cs[j]; dx += S * c.px[i] + C * c.qx[i]; dy += S * c.py[i] + C * c.qy[i]; }
      let sx = x + dx, sy = y + dy;
      sx = sx < 0 ? 0 : sx > W1 ? W1 : sx; sy = sy < 0 ? 0 : sy > H1 ? H1 : sy;
      const x0 = sx | 0, y0 = sy | 0, x1 = x0 < W1 ? x0 + 1 : x0, y1 = y0 < H1 ? y0 + 1 : y0, fx = sx - x0, fy = sy - y0;
      const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c2 = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy, o = i * 4;
      out[o] = src[a] * w00 + src[b] * w10 + src[c2] * w01 + src[d] * w11;
      out[o + 1] = src[a + 1] * w00 + src[b + 1] * w10 + src[c2 + 1] * w01 + src[d + 1] * w11;
      out[o + 2] = src[a + 2] * w00 + src[b + 2] * w10 + src[c2 + 2] * w01 + src[d + 2] * w11;
      out[o + 3] = src[a + 3] * w00 + src[b + 3] * w10 + src[c2 + 3] * w01 + src[d + 3] * w11;
    }
    const cv = mk(w, h); cv.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
    return cv;
  }
  return {
    info: { kind: 'animated', width: w, height: h, fps, duration: secs, alpha: base.info.alpha, audio: false, life: true },
    life: { style, amount, secs },
    frameAt,
    async *frames(f, sec, start = 0) { const n = Math.max(1, Math.round(sec * f)); for (let i = 0; i < n; i++) yield await frameAt(start + i / f); },
    close() {},                                             // the still underneath is closed by its owner
  };
}
