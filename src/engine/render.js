// ASCII renderer (browser). Port of the Python engine.
//
// ramp    luminance -> glyphs sorted by ink coverage
// shape   6-D shape-vector matching (after Alex Harri, "ASCII characters are not pixels", 2026)
// edges   Acerola-style Sobel outline: | / _ \ over a brightness fill, adaptive threshold
// braille 2x4 dots per cell, ordered dithering (stable in motion)
// blocks  2x2 quadrant blocks
import { hexRgb, FIELD_CHARS } from './settings.js';
import { librarySymbols, weighted, drawSymbol, FLOW_BINS } from './symbols.js';

export const FONT = 'AsciiMono';
export const EDGE_CHARS = '|/_\\';
const QUADRANTS = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';
export const DOT_CHARS = ' ·•●', STRIPE_CHARS = ' -=≡';
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);

let fontsReady = null;
export function loadFonts(base = '') {
  if (!fontsReady) {
    const reg = new FontFace(FONT, `url(${base}fonts/DejaVuSansMono.ttf)`, { weight: '400' });
    const bold = new FontFace(FONT, `url(${base}fonts/DejaVuSansMono-Bold.ttf)`, { weight: '700' });
    fontsReady = Promise.all([reg.load(), bold.load()]).then(fs => { fs.forEach(f => document.fonts.add(f)); });
  }
  return fontsReady;
}

const canvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
};

/* ------------------------------------------------------------------ glyphs */
export function cellMetrics(size, bold) {
  const c = canvas(8, 8).getContext('2d');
  c.font = `${bold ? 700 : 400} ${size}px ${FONT}`;
  const m = c.measureText('M');
  const cw = Math.max(2, Math.round(m.width));
  const asc = Math.ceil(m.fontBoundingBoxAscent ?? size * 0.93);
  const desc = Math.ceil(m.fontBoundingBoxDescent ?? size * 0.24);
  return { cw, ch: asc + desc, asc };
}

const cache = new Map();
function memo(key, fn) { if (!cache.has(key)) { if (cache.size > 40) cache.clear(); cache.set(key, fn()); } return cache.get(key); }

function shapeVectors(masks, n, cw, ch) {
  const out = new Float32Array(n * 6);
  const ys = [0, Math.round(ch / 3), Math.round(ch * 2 / 3), ch], xs = [0, Math.round(cw / 2), cw];
  for (let g = 0; g < n; g++) {
    const base = g * cw * ch;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      let s = 0, cnt = 0;
      for (let y = ys[r]; y < ys[r + 1]; y++) for (let x = xs[c]; x < xs[c + 1]; x++) { s += masks[base + y * cw + x]; cnt++; }
      out[g * 6 + r * 2 + c] = cnt ? s / cnt / 255 : 0;
    }
  }
  let mx = 1e-6; for (const v of out) mx = Math.max(mx, v);
  for (let i = 0; i < out.length; i++) out[i] /= mx;
  return out;
}

/** Text glyph set: unique printable chars, sorted by ink coverage. */
export function glyphSet(charset, size, bold) {
  return memo(`t|${charset}|${size}|${bold}`, () => {
    const { cw, ch, asc } = cellMetrics(size, bold);
    const cv = canvas(cw, ch), ctx = cv.getContext('2d', { willReadFrequently: true });
    const uniq = [...new Set([...charset])].filter(c => c === ' ' || /\S/u.test(c));
    if (!uniq.length) uniq.push(' ', '#');
    const list = [];
    for (const c of uniq) {
      ctx.clearRect(0, 0, cw, ch);
      ctx.font = `${bold ? 700 : 400} ${size}px ${FONT}`;
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(c, 0, asc);
      const d = ctx.getImageData(0, 0, cw, ch).data;
      const m = new Uint8Array(cw * ch); let cov = 0;
      for (let i = 0; i < m.length; i++) { m[i] = d[i * 4 + 3]; cov += m[i]; }
      list.push({ c, m, cov });
    }
    list.sort((a, b) => a.cov - b.cov);
    const masks = new Uint8Array(list.length * cw * ch);
    list.forEach((g, i) => masks.set(g.m, i * cw * ch));
    return { chars: list.map(g => g.c), masks, n: list.length, cw, ch, shapes: shapeVectors(masks, list.length, cw, ch) };
  });
}

export function brailleSet(size, bold) {
  return memo(`b|${size}|${bold}`, () => {
    const { cw, ch } = cellMetrics(size, bold);
    const S = 4, W = cw * S, H = ch * S, big = canvas(W, H), bctx = big.getContext('2d');
    const small = canvas(cw, ch), sctx = small.getContext('2d', { willReadFrequently: true });
    const rad = Math.max(1.2, Math.min(W / 4, H / 8) * 0.62);
    const pos = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]];
    const masks = new Uint8Array(256 * cw * ch);
    for (let code = 0; code < 256; code++) {
      bctx.clearRect(0, 0, W, H); bctx.fillStyle = '#fff';
      pos.forEach(([x, y], bit) => {
        if (code >> bit & 1) { bctx.beginPath(); bctx.arc((x + 0.5) * W / 2, (y + 0.5) * H / 4, rad, 0, 7); bctx.fill(); }
      });
      sctx.clearRect(0, 0, cw, ch); sctx.imageSmoothingQuality = 'high'; sctx.drawImage(big, 0, 0, cw, ch);
      const d = sctx.getImageData(0, 0, cw, ch).data;
      for (let i = 0; i < cw * ch; i++) masks[code * cw * ch + i] = d[i * 4 + 3];
    }
    return { chars: Array.from({ length: 256 }, (_, i) => String.fromCharCode(0x2800 + i)), masks, n: 256, cw, ch };
  });
}

export function blockSet(size, bold) {
  return memo(`q|${size}|${bold}`, () => {
    const { cw, ch } = cellMetrics(size, bold);
    const gap = cw >= 6 ? 1 : 0, hx = cw >> 1, hy = ch >> 1;
    const masks = new Uint8Array(16 * cw * ch);
    for (let code = 0; code < 16; code++) for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const top = y < hy - gap, bot = y >= hy && y < ch - gap, left = x < hx - gap, right = x >= hx && x < cw - gap;
      const on = (code & 1 && top && left) || (code & 2 && top && right) || (code & 4 && bot && left) || (code & 8 && bot && right);
      if (on) masks[code * cw * ch + y * cw + x] = 255;
    }
    return { chars: [...QUADRANTS], masks, n: 16, cw, ch };
  });
}

/** Rasterise symbols (in the given order) into one alpha mask per cell. Index 0 is empty. */
function rasterSymbols(list, cell, stroke, size) {
  const cw = cell, ch = cell, S = 3, big = canvas(cw * S, ch * S), b = big.getContext('2d');
  const small = canvas(cw, ch), sx = small.getContext('2d', { willReadFrequently: true });
  const masks = new Uint8Array((list.length + 1) * cw * ch);
  list.forEach((sym, i) => {
    b.clearRect(0, 0, cw * S, ch * S); b.strokeStyle = '#fff';
    drawSymbol(b, sym, cw * S / 2, ch * S / 2, cw * S / 2 * size, Math.max(1, cw * S * stroke));
    sx.clearRect(0, 0, cw, ch); sx.imageSmoothingEnabled = true; sx.imageSmoothingQuality = 'high'; sx.drawImage(big, 0, 0, cw, ch);
    const d = sx.getImageData(0, 0, cw, ch).data;
    for (let k = 0; k < cw * ch; k++) masks[(i + 1) * cw * ch + k] = d[k * 4 + 3];
  });
  return masks;
}

/** Line-symbol set: stroked vector symbols in square cells, sorted light -> heavy. */
export function symbolSet(syms, cell, stroke, size) {
  const key = `y|${cell}|${stroke}|${size}|` + JSON.stringify(syms);
  return memo(key, () => {
    const list = weighted(syms, stroke, size);
    const masks = rasterSymbols(list, cell, stroke, size);
    const weights = Float32Array.from([0, ...list.map(x => x.weight)]);
    const lut = new Uint16Array(1024);
    for (let i = 0; i < 1024; i++) {
      const v = i / 1023; let best = 1, bd = Infinity;
      for (let j = 1; j < weights.length; j++) { const d = Math.abs(v - weights[j]); if (d < bd) { bd = d; best = j; } }
      lut[i] = best;
    }
    return { chars: [' ', ...list.map(x => x.name)], syms: list, masks, n: list.length + 1, cw: cell, ch: cell, weights, lut };
  });
}

/** Flow strokes keep their fixed layout (band * 8 + angle), so they are not sorted by weight. */
export function flowSet(syms, cell, stroke, size) {
  return memo(`f|${cell}|${stroke}|${size}`, () => ({
    chars: [' ', ...syms.map(x => x.name)], syms, masks: rasterSymbols(syms, cell, stroke, size), n: syms.length + 1, cw: cell, ch: cell, flow: true,
  }));
}

/* ------------------------------------------------------------------ sampling */
// Draw a source into a (w, h) grid with good area averaging: draw at 2x, then box 2x2.
const scratch = new Map();
function sample(src, w, h) {
  const W = w * 2, H = h * 2, key = W + 'x' + H;
  let sc = scratch.get(key);
  if (!sc) {
    if (scratch.size > 8) scratch.clear();
    const c = canvas(W, H); sc = { c, ctx: c.getContext('2d', { willReadFrequently: true }) };
    scratch.set(key, sc);
  }
  const ctx = sc.ctx;
  ctx.clearRect(0, 0, W, H); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const r = new Float32Array(w * h), g = new Float32Array(w * h), b = new Float32Array(w * h), a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const o = ((y * 2 + dy) * W + x * 2 + dx) * 4, al = d[o + 3];
      // un-premultiplied canvas data: weight colour by alpha
      sr += d[o] * al; sg += d[o + 1] * al; sb += d[o + 2] * al; sa += al;
    }
    const i = y * w + x;
    a[i] = sa / 1020;
    if (sa > 0) { r[i] = sr / sa / 255; g[i] = sg / sa / 255; b[i] = sb / sa / 255; }
  }
  return { r, g, b, a, w, h };
}
const luma = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;

/* ------------------------------------------------------------------ renderer */
export class Renderer {
  constructor(s, srcW, srcH) {
    this.s = s;
    this.cols = Math.max(8, s.cols | 0);
    this.fontSize = Math.max(6, Math.min(s.out_width > 1200 ? 56 : 28, Math.round(s.out_width / (this.cols * 0.602))));
    if (s.mode === 'symbols') {
      const cell = Math.max(5, Math.min(40, Math.round(s.out_width / this.cols)));
      this.gs = s.sym_set === 'flow' ? flowSet(librarySymbols(s), cell, s.sym_stroke ?? 0.1, s.sym_size ?? 0.85)
        : symbolSet(librarySymbols(s), cell, s.sym_stroke ?? 0.1, s.sym_size ?? 0.85);
    } else if (s.mode === 'braille') this.gs = brailleSet(this.fontSize, s.bold);
    else if (s.mode === 'blocks') this.gs = blockSet(this.fontSize, s.bold);
    else if (s.mode === 'field') this.gs = glyphSet(FIELD_CHARS, this.fontSize, s.bold);
    else if (s.mode === 'dots') this.gs = glyphSet(DOT_CHARS, this.fontSize, true);
    else if (s.mode === 'stripes') this.gs = glyphSet(STRIPE_CHARS, this.fontSize, true);
    else this.gs = glyphSet(s.charset || ' #', this.fontSize, s.bold);
    if (s.mode === 'edges') this.egs = glyphSet(EDGE_CHARS, this.fontSize, s.bold);
    this.cw = this.gs.cw; this.ch = this.gs.ch;
    this.rows = Math.max(4, Math.round(this.cols * (srcH / srcW) * (this.cw / this.ch)));
    this.width = this.cols * this.cw; this.height = this.rows * this.ch;
    this.lo = 0; this.hi = 1; this.edgeThr = 0.05;
    this.fg = hexRgb(s.fg); this.fg2 = hexRgb(s.fg2);
    this.transparent = s.bg === 'transparent';
    this.bg = this.transparent ? [0, 0, 0] : hexRgb(s.bg);
    this.space = Math.max(0, this.gs.chars.indexOf(' '));
    // exact part colours (Lottie / TGS sources): snap sampled colours to the file's own fills
    this.pal = s.color_mode === 'original' && Array.isArray(s.src_palette) && s.src_palette.length ? s.src_palette : null;
    if (s.mode === 'edges') this.edgeIdx = [...EDGE_CHARS].map(c => this.egs.chars.indexOf(c));
    this.out = canvas(this.width, this.height);
    this.octx = this.out.getContext('2d');
    this.glyphs = canvas(this.width, this.height);          // coloured glyphs on transparent
    this.gctx = this.glyphs.getContext('2d');
    this.img = this.gctx.createImageData(this.width, this.height);
    const n = this.cols * this.rows;
    this.idx = new Int32Array(n); this.eidx = new Int8Array(n); this.empty = new Uint8Array(n);
    this.col = new Float32Array(n * 3);
    // temporal stability: keep a cell's glyph / colour unless the change is clearly visible.
    // Kills ASCII "boiling", looks calmer and makes stickers & videos far smaller.
    this.stable = Math.max(0, Math.min(1, s.stable ?? 0.35));
    this.pIdx = new Int32Array(n).fill(-1); this.pE = new Int8Array(n).fill(-1);
    this.pEmpty = new Uint8Array(n); this.pCol = new Float32Array(n * 3); this.hasPrev = false;
  }

  tone(l) {
    const s = this.s;
    l = (l - this.lo) / Math.max(this.hi - this.lo, 1e-3);
    l = (l - 0.5) * s.contrast + 0.5 + s.brightness;
    l = l < 0 ? 0 : l > 1 ? 1 : l;
    return s.invert ? 1 - l : l;
  }

  /** Auto-levels + edge threshold from one representative frame (no flicker). */
  resetStability() { this.hasPrev = false; }

  calibrate(src) {
    this.hasPrev = false;
    const sm = sample(src, Math.min(256, this.cols * 3), Math.min(256, this.rows * 3));
    const hist = new Uint32Array(256); let n = 0;
    for (let i = 0; i < sm.a.length; i++) if (sm.a[i] > 0.5) { hist[Math.min(255, luma(sm.r[i], sm.g[i], sm.b[i]) * 255 | 0)]++; n++; }
    if (n > 16) {
      const pct = p => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * p) return i / 255; } return 1; };
      const lo = pct(0.01), hi = pct(0.99);
      if (hi - lo > 0.08) { this.lo = lo; this.hi = hi; }
    }
    if (this.s.mode === 'edges') {
      const { mag } = this.edgeField(src);
      const sorted = Float32Array.from(mag).sort();
      const p = (96 - 26 * this.s.edge_sensitivity) / 100;
      this.edgeThr = Math.max(0.015, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
    }
  }

  /** Local texture direction per cell (structure tensor): angle in 1/8-turn bins (0..8) and how sure it is (0..1). */
  orient(src) {
    const C = this.cols, R = this.rows, K = 4, W = C * K, H = R * K;
    const sm = sample(src, W, H);
    const hasA = sm.a.some(v => v < 0.99);
    let L = new Float32Array(W * H);
    for (let i = 0; i < L.length; i++) L[i] = this.tone(luma(sm.r[i], sm.g[i], sm.b[i])) * (hasA ? (sm.a[i] > 0.4 ? 1 : 0) : 1);
    const k = [0.0545, 0.2442, 0.4026, 0.2442, 0.0545], T = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let a = 0; for (let j = -2; j <= 2; j++) a += k[j + 2] * L[y * W + Math.min(W - 1, Math.max(0, x + j))]; T[y * W + x] = a;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let a = 0; for (let j = -2; j <= 2; j++) a += k[j + 2] * T[Math.min(H - 1, Math.max(0, y + j)) * W + x]; L[y * W + x] = a;
    }
    const at = (x, y) => L[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
    const jxx = new Float32Array(C * R), jyy = new Float32Array(C * R), jxy = new Float32Array(C * R);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) / 8;
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) / 8;
      const c = ((y / K) | 0) * C + ((x / K) | 0);
      jxx[c] += gx * gx; jyy[c] += gy * gy; jxy[c] += gx * gy;
    }
    // pool the tensor over the neighbouring cells (1-2-1 both ways) so direction is read from a window, not 16 noisy pixels
    for (const J of [jxx, jyy, jxy]) {
      const T2 = new Float32Array(C * R);
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) T2[r * C + c] = J[r * C + Math.max(0, c - 1)] + 2 * J[r * C + c] + J[r * C + Math.min(C - 1, c + 1)];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) J[r * C + c] = (T2[Math.max(0, r - 1) * C + c] + 2 * T2[r * C + c] + T2[Math.min(R - 1, r + 1) * C + c]) / 16;
    }
    const ang = new Float32Array(C * R), coh = new Float32Array(C * R), nrm = 1 / (K * K);
    for (let i = 0; i < C * R; i++) {
      const tr = jxx[i] + jyy[i];
      if (tr * nrm < 0.00004) continue;                                    // flat: no direction
      coh[i] = Math.hypot(jxx[i] - jyy[i], 2 * jxy[i]) / tr;
      let th = 0.5 * Math.atan2(2 * jxy[i], jxx[i] - jyy[i]) + Math.PI / 2;  // strokes run along the texture, across the gradient
      th = ((th % Math.PI) + Math.PI) % Math.PI;
      ang[i] = th / (Math.PI / FLOW_BINS);
    }
    return { ang, coh };
  }

  edgeField(src) {
    const C = this.cols, R = this.rows, W = C * 4, H = R * 8, N = W * H;
    const sm = sample(src, W, H);
    const hasA = sm.a.some(v => v < 0.99);
    const mag = new Float32Array(N), bin = new Uint8Array(N);
    const L = (this._eL ||= new Float32Array(N)).length === N ? this._eL : (this._eL = new Float32Array(N));
    const T = (this._eT ||= new Float32Array(N)).length === N ? this._eT : (this._eT = new Float32Array(N));
    const weights = this.s.color_mode === 'original' ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [null];
    for (const w of weights) {
      for (let i = 0; i < N; i++) {
        const v = w ? sm.r[i] * w[0] + sm.g[i] * w[1] + sm.b[i] * w[2] : luma(sm.r[i], sm.g[i], sm.b[i]);
        L[i] = hasA && sm.a[i] <= 0.4 ? 0 : this.tone(v);
      }
      this.edgeChannel(L, T, W, H, mag, bin);
    }
    return { mag, bin, W, H };
  }

  /** Blur + Sobel one channel (in L, T is scratch); keep the strongest edge per pixel across channels.
   *  Hot path (3x per frame for colour edges): no per-pixel closures, clamping only at the borders,
   *  and the 4 direction bins come from slope comparisons instead of atan2. */
  edgeChannel(L, T, W, H, mag, bin) {
    const k0 = 0.0545, k1 = 0.2442, k2 = 0.4026;          // separable gaussian, sigma 1
    for (let y = 0; y < H; y++) {
      const o = y * W;
      for (let x = 0; x < W; x++) {
        const xm2 = x > 1 ? x - 2 : 0, xm1 = x > 0 ? x - 1 : 0, xp1 = x < W - 1 ? x + 1 : W - 1, xp2 = x < W - 2 ? x + 2 : W - 1;
        T[o + x] = k0 * (L[o + xm2] + L[o + xp2]) + k1 * (L[o + xm1] + L[o + xp1]) + k2 * L[o + x];
      }
    }
    for (let y = 0; y < H; y++) {
      const om2 = (y > 1 ? y - 2 : 0) * W, om1 = (y > 0 ? y - 1 : 0) * W, o = y * W, op1 = (y < H - 1 ? y + 1 : H - 1) * W, op2 = (y < H - 2 ? y + 2 : H - 1) * W;
      for (let x = 0; x < W; x++) L[o + x] = k0 * (T[om2 + x] + T[op2 + x]) + k1 * (T[om1 + x] + T[op1 + x]) + k2 * T[o + x];
    }
    const TAN = 0.41421356;                                // tan(22.5°)
    for (let y = 0; y < H; y++) {
      const a = (y > 0 ? y - 1 : 0) * W, m = y * W, c = (y < H - 1 ? y + 1 : H - 1) * W;
      for (let x = 0; x < W; x++) {
        const xl = x > 0 ? x - 1 : 0, xr = x < W - 1 ? x + 1 : W - 1;
        const gx = (L[a + xr] + 2 * L[m + xr] + L[c + xr] - L[a + xl] - 2 * L[m + xl] - L[c + xl]) / 8;
        const gy = (L[c + xl] + 2 * L[c + x] + L[c + xr] - L[a + xl] - 2 * L[a + x] - L[a + xr]) / 8;
        const mm = Math.sqrt(gx * gx + gy * gy), o = m + x;
        if (mm <= mag[o]) continue;
        mag[o] = mm;
        const ax = gx < 0 ? -gx : gx, ay = gy < 0 ? -gy : gy;
        // same bins as round(atan2 folded to [0, pi) / 45°) % 4
        bin[o] = ay <= TAN * ax ? 0 : ax <= TAN * ay ? 2 : (gx > 0) === (gy > 0) ? 1 : 3;
      }
    }
  }

  /** Render one frame. src = any CanvasImageSource. Returns the output canvas. */
  render(src, t = 0, raster = true) {
    const s = this.s, C = this.cols, R = this.rows, n = C * R, gs = this.gs;
    const cell = sample(src, C, R);
    let hasA = false; for (let i = 0; i < n; i++) if (cell.a[i] < 0.99) { hasA = true; break; }
    const cl = new Float32Array(n);
    for (let i = 0; i < n; i++) cl[i] = this.tone(luma(cell.r[i], cell.g[i], cell.b[i]));
    let ccl = cl;
    if (s.pop > 0) {
      const src = Float32Array.from(cl);
      localContrast(cl, C, R, s.pop);
      // colours keep the full brightness; only the glyph weight of flat highlights is thinned
      if (s.mode !== 'edges') { ccl = (this.ccl ||= new Float32Array(n)); ccl.set(cl); thinFlat(cl, src, C, R, s.pop); }
    }
    const idx = this.idx, empty = this.empty;
    empty.fill(0); this.eidx.fill(-1);

    if (s.mode === 'braille' || s.mode === 'blocks') {
      const sx = 2, sy = s.mode === 'braille' ? 4 : 2;
      const order = s.mode === 'braille' ? [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]] : [[0, 0], [1, 0], [0, 1], [1, 1]];
      const sub = sample(src, C * sx, R * sy), W = C * sx;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        let code = 0;
        order.forEach(([x, y], bit) => {
          const X = c * sx + x, Y = r * sy + y, i = Y * W + X;
          const l = this.tone(luma(sub.r[i], sub.g[i], sub.b[i])) * (sub.a[i] > 0.4 ? 1 : 0);
          let th = s.dither ? 0.15 + BAYER[(Y & 3) * 4 + (X & 3)] * 0.7 : 0.5;
          if (this.hasPrev) th += (this.pIdx[r * C + c] >> bit & 1 ? -1 : 1) * 0.07 * this.stable;
          if (l > th) code |= 1 << bit;
        });
        idx[r * C + c] = code;
      }
    } else {
      if (s.mode === 'shape') {
        const sub = sample(src, C * 2, R * 3), W = C * 2, G = gs.shapes, N = gs.n, v = new Float32Array(6);
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          let m = 0, lo = 1, sum = 0;
          for (let k = 0; k < 6; k++) {
            const i = (r * 3 + (k >> 1)) * W + c * 2 + (k & 1);
            v[k] = this.tone(luma(sub.r[i], sub.g[i], sub.b[i])) * (sub.a[i] > 0.4 ? 1 : 0);
            if (v[k] > m) m = v[k]; if (v[k] < lo) lo = v[k]; sum += v[k];
          }
          // a plain cell (sky, wall, white water) has no shape to match: follow the cell's graded tone
          // (local contrast + lighter flat highlights) and vary the letter per cell, so a plain area reads
          // as an even texture instead of one letter repeated
          const ci = r * C + c, plain = m - lo < 0.09 && m > 0.05;
          if (plain && s.pop > 0) { const f = cl[ci] / Math.max(1e-3, sum / 6); for (let k = 0; k < 6; k++) v[k] = Math.min(1, v[k] * f); m = Math.min(1, m * f); }
          if (m > 1e-4) for (let k = 0; k < 6; k++) v[k] = Math.pow(v[k] / m, 1.6) * m;
          let best = 0, bd = Infinity;
          for (let g = 0; g < N; g++) {
            let d = 0; for (let k = 0; k < 6; k++) { const e = v[k] - G[g * 6 + k]; d += e * e; }
            if (d < bd) { bd = d; best = g; }
          }
          if (plain) {
            const lim = bd + 0.012 + bd * 0.35, near = [];
            for (let g = 0; g < N && near.length < 8; g++) {
              let d = 0; for (let k = 0; k < 6; k++) { const e = v[k] - G[g * 6 + k]; d += e * e; }
              if (d <= lim) near.push(g);
            }
            if (near.length > 1) { best = near[(hash(ci, 7) * near.length) | 0]; bd = lim; }
          }
          const pg = this.hasPrev ? this.pIdx[r * C + c] : -1;
          if (pg >= 0 && pg !== best) {
            let d = 0; for (let k = 0; k < 6; k++) { const e = v[k] - G[pg * 6 + k]; d += e * e; }
            if (d <= bd + 0.06 * this.stable + bd * 0.5 * this.stable) best = pg;
          }
          idx[r * C + c] = best;
        }
      } else if (s.mode === 'symbols' && gs.flow) {
        const o = this.orient(src), st = this.stable, TH = [0.12, 0.35, 0.65], h = 0.06 * st, B = FLOW_BINS;
        for (let i = 0; i < n; i++) {
          const v = cl[i] * (hasA ? Math.min(1, cell.a[i] * 1.15) : 1);
          const pi = this.hasPrev ? this.pIdx[i] : 0;
          const pStroke = pi >= 1 && pi <= 4 * B, pb = pStroke ? (pi - 1) >> 3 : pi > 4 * B ? pi - 4 * B - 1 : -1;
          let band = 0; for (let k = 0; k < 3; k++) if (v > TH[k] + (pb > k ? -h : h)) band = k + 1;
          if (o.coh[i] > (pStroke ? 0.2 : 0.3)) {
            let bin = Math.round(o.ang[i]) % B;
            if (pStroke) { const pbin = (pi - 1) & 7, d = Math.abs(o.ang[i] - pbin), cd = Math.min(d, B - d); if (cd < 0.5 + 0.9 * st) bin = pbin; }
            idx[i] = 1 + band * B + bin;
          } else idx[i] = 4 * B + 1 + band;
        }
      } else if (s.mode === 'symbols') {
        const W = gs.weights, lut = gs.lut, keep = 0.1 * this.stable;
        for (let i = 0; i < n; i++) {
          const v = cl[i] * (hasA ? Math.min(1, cell.a[i] * 1.15) : 1);
          let best = lut[(Math.max(0, Math.min(1, v)) * 1023 + 0.5) | 0];
          const pg = this.hasPrev ? this.pIdx[i] : -1;
          if (pg > 0 && pg !== best && Math.abs(v - W[pg]) - Math.abs(v - W[best]) < keep) best = pg;
          idx[i] = best;
        }
      } else if (s.mode === 'field') {
        // every cell holds a random letter from the band that matches its brightness; it re-rolls over time
        const N = gs.n, band = Math.max(3, N * 0.14), rate = s.shimmer * s.shimmer;   // t is the frame number
        for (let i = 0; i < n; i++) {
          const phase = hash(i, 0x51), sp = rate * (0.5 + phase), epoch = rate > 0 ? Math.floor(t * sp + phase * 7) : 0;
          const v = Math.pow(cl[i], 0.9) * (N - 1) + (hash(i, epoch) - 0.5) * band;
          let g = Math.min(N - 1, Math.max(cl[i] > 0.04 ? 1 : 0, Math.round(v)));
          // no re-roll due this frame: keep the letter unless the brightness clearly moved
          const pg = this.hasPrev ? this.pIdx[i] : -1;
          if (pg >= 0 && (rate === 0 || Math.floor((t - 1) * sp + phase * 7) === epoch) && Math.abs(g - pg) < band * (0.4 + 0.8 * this.stable)) g = pg;
          idx[i] = g;
        }
      } else if (s.mode === 'dots' || s.mode === 'stripes') {
        // ordered dither across cells: each cell is empty, small, medium or full
        const L = gs.n - 1;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          const i = r * C + c, th = BAYER[(r & 3) * 4 + (c & 3)];
          idx[i] = Math.min(L, Math.max(0, Math.floor(Math.pow(cl[i], 0.75) * L + th)));
        }
      } else {
        const N = gs.n;
        const keep = 0.5 + 0.45 * this.stable;
        for (let i = 0; i < n; i++) {
          const lv = cl[i] * (N - 1), pg = this.hasPrev ? this.pIdx[i] : -1;
          idx[i] = pg >= 0 && Math.abs(lv - pg) < keep ? pg : Math.min(N - 1, Math.max(0, Math.round(lv)));
        }
      }
      for (let i = 0; i < n; i++) {
        const was = this.hasPrev && this.pEmpty[i], h = this.stable * (was ? 0.08 : -0.08);
        if (hasA ? cell.a[i] < 0.35 + h : (s.remove_bg && !s.invert && cl[i] < 0.06 + h * 0.4)) { empty[i] = 1; idx[i] = this.space; }
      }
      if (s.mode === 'edges') {
        const { mag, bin, W } = this.edgeField(src);
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if (empty[r * C + c]) continue;
          const votes = [0, 0, 0, 0];
          for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
            const i = (r * 8 + y) * W + c * 4 + x;
            if (mag[i] > this.edgeThr) votes[bin[i]]++;
          }
          let b = 0; for (let k = 1; k < 4; k++) if (votes[k] > votes[b]) b = k;
          const pe = this.hasPrev ? this.pE[r * C + c] : -1;
          if (pe >= 0 && votes[pe] >= 3 && votes[pe] >= votes[b] - Math.round(3 * this.stable)) b = pe;
          if (votes[b] >= (pe === b ? 3 : 4)) this.eidx[r * C + c] = b;
        }
      }
    }

    this.colors(cell, ccl, t);
    this.pIdx.set(idx); this.pE.set(this.eidx); this.pEmpty.set(empty); this.pCol.set(this.col); this.hasPrev = true;
    if (!raster) return null;
    this.raster();
    this.finish();
    return this.out;
  }

  colors(cell, cl, t) {
    const s = this.s, C = this.cols, R = this.rows, col = this.col;
    for (let i = 0; i < C * R; i++) {
      let r, g, b;
      const l = cl[i];
      switch (s.color_mode) {
        case 'original': {
          r = cell.r[i]; g = cell.g[i]; b = cell.b[i];
          if (this.pal) {
            let bd = Infinity, best = this.pal[0];
            for (const p of this.pal) { const dr = p[0] - r, dg = p[1] - g, db = p[2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3; if (d < bd) { bd = d; best = p; } }
            [r, g, b] = best;
            if (s.invert) { r = 1 - r; g = 1 - g; b = 1 - b; }
            break;
          }
          // grade: richer colour (saturation up), darks stay dark-ish so the subject glows instead of a grey wall
          const y0 = luma(r, g, b), sat = 1.45;
          r = y0 + (r - y0) * sat; g = y0 + (g - y0) * sat; b = y0 + (b - y0) * sat;
          r = r < 0 ? 0 : r; g = g < 0 ? 0 : g; b = b < 0 ? 0 : b;
          const v = Math.max(r, g, b, 1e-3), lv = Math.max(l, 0.0), k = (0.28 + 0.72 * Math.pow(lv, 0.8)) / v;
          r = Math.min(1, r * k); g = Math.min(1, g * k); b = Math.min(1, b * k);
          if (s.invert) { r = 1 - r; g = 1 - g; b = 1 - b; }
          break;
        }
        case 'shaded': { const k = 0.45 + 0.55 * l; [r, g, b] = this.fg.map(x => x * k); break; }
        case 'gradient': [r, g, b] = this.fg.map((x, j) => x * (1 - l) + this.fg2[j] * l); break;
        case 'rainbow': {
          const x = i % C, y = (i / C) | 0;
          [r, g, b] = hsv(((x / C) * 0.8 + (y / R) * 0.4 + t * 0.02) % 1, 0.85, 1); break;
        }
        default: [r, g, b] = this.fg;
      }
      if (this.hasPrev && this.stable > 0) {
        const pr = this.pCol[i * 3], pg = this.pCol[i * 3 + 1], pb = this.pCol[i * 3 + 2];
        if (Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb) < 0.16 * this.stable) { r = pr; g = pg; b = pb; }
      }
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
    }
  }

  /** Paint coloured glyph masks into the transparent glyph layer. */
  raster() {
    const C = this.cols, R = this.rows, cw = this.cw, ch = this.ch, W = this.width;
    const d = this.img.data, gs = this.gs, eg = this.egs, col = this.col, mode = this.s.mode;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const i = r * C + c, e = this.eidx[i];
      const set = e >= 0 ? eg : gs, gi = e >= 0 ? this.edgeIdx[e] : this.idx[i];
      const mk = gi * cw * ch, cr = col[i * 3] * 255, cg = col[i * 3 + 1] * 255, cb = col[i * 3 + 2] * 255;
      const masks = set.masks;
      for (let y = 0; y < ch; y++) {
        let o = ((r * ch + y) * W + c * cw) * 4, m = mk + y * cw;
        for (let x = 0; x < cw; x++, o += 4, m++) { d[o] = cr; d[o + 1] = cg; d[o + 2] = cb; d[o + 3] = masks[m]; }
      }
    }
    this.gctx.putImageData(this.img, 0, 0);
  }

  /** Background + glyphs + glow + CRT lines into the output canvas. */
  finish() {
    const s = this.s, ctx = this.octx, W = this.width, H = this.height;
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    if (!this.transparent) { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H); }
    ctx.drawImage(this.glyphs, 0, 0);
    if (s.glow > 0) {
      if (!this.glowS1) {
        this.glowS1 = canvas(Math.max(2, Math.round(W / 5)), Math.max(2, Math.round(H / 5)));
        this.glowS2 = canvas(Math.max(2, Math.round(W / 14)), Math.max(2, Math.round(H / 14)));
      }
      for (const [buf, k] of [[this.glowS1, 0.9], [this.glowS2, 0.6]]) {
        const b = buf.getContext('2d'); b.clearRect(0, 0, buf.width, buf.height);
        b.imageSmoothingEnabled = true; b.imageSmoothingQuality = 'medium';
        b.drawImage(this.glyphs, 0, 0, buf.width, buf.height);
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, s.glow * k);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(buf, 0, 0, W, H); ctx.restore();
      }
    }
    if (s.scanlines) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(0,0,0,.45)';
      for (let y = 1; y < H; y += 3) ctx.fillRect(0, y, W, 1);
      ctx.restore();
    }
  }

  /** Characters of the last frame as rows of strings. */
  text() {
    const C = this.cols, R = this.rows, out = [];
    for (let r = 0; r < R; r++) {
      let line = '';
      for (let c = 0; c < C; c++) {
        const i = r * C + c, e = this.eidx[i];
        line += e >= 0 ? EDGE_CHARS[e] : this.gs.chars[this.idx[i]];
      }
      out.push(line);
    }
    return out;
  }
}

/** Local contrast: push each cell away from its neighbourhood average (unsharp mask on the cell grid),
 *  so flat bright scenes show their structure instead of a wall of same-weight letters. */
function localContrast(v, C, R, k) {
  const rad = Math.max(2, Math.round(Math.max(C, R) / 14)), tmp = new Float32Array(C * R), bl = new Float32Array(C * R);
  for (let r = 0; r < R; r++) { let a = 0; const o = r * C;
    for (let c = -rad; c < C; c++) { if (c + rad < C) a += v[o + Math.min(C - 1, c + rad)]; else a += v[o + C - 1]; if (c - rad - 1 >= 0) a -= v[o + c - rad - 1]; else if (c >= 0) a -= v[o]; if (c >= 0) tmp[o + c] = a / (2 * rad + 1); } }
  for (let c = 0; c < C; c++) { let a = 0;
    for (let r = -rad; r < R; r++) { a += tmp[Math.min(R - 1, Math.max(0, r + rad)) * C + c]; if (r - rad - 1 >= 0) a -= tmp[(r - rad - 1) * C + c]; else if (r >= 0) a -= tmp[c]; if (r >= 0) bl[r * C + c] = a / (2 * rad + 1); } }
  for (let i = 0; i < v.length; i++) { const x = v[i] + (v[i] - bl[i]) * k * 1.6; v[i] = x < 0 ? 0 : x > 1 ? 1 : x; }
}

/** Flat highlights (sky, white water, walls) would be a solid wall of the heaviest letters. Where a bright cell
 *  has almost no fine detail around it, lighten its glyph towards the middle of the ramp: the colour still says
 *  "bright", and the lighter letters let the texture breathe. Detailed bright areas are left alone. */
function thinFlat(v, src, C, R, k) {
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const i = r * C + c, t = v[i];
    if (t < 0.45) continue;
    const x = src[i];
    let d = 0, m = 0;
    if (c > 0) { d += Math.abs(x - src[i - 1]); m++; } if (c < C - 1) { d += Math.abs(x - src[i + 1]); m++; }
    if (r > 0) { d += Math.abs(x - src[i - C]); m++; } if (r < R - 1) { d += Math.abs(x - src[i + C]); m++; }
    const flat = Math.max(0, 1 - (d / m) * 6), hi = Math.min(1, (t - 0.45) / 0.35), w = Math.min(0.9, k * 1.6) * flat * hi;
    v[i] = t - (t - 0.36) * w;
  }
}

/** Stable pseudo-random 0..1 for (cell, step): same input, same letter, so preview and export match. */
function hash(i, k) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function hsv(h, s, v) {
  const i = Math.floor(h * 6) % 6, f = h * 6 - Math.floor(h * 6);
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i];
}
