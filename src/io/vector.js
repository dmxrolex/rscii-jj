// ASCII frames -> Lottie JSON / dotLottie / Telegram .tgs
//
// .tgs = gzipped Lottie. Telegram rules (core.telegram.org/stickers): 512x512, 60 fps, <= 3 s, looped,
// <= 64 KB, and NO text layers, masks, solids, images, expressions, effects, 3D, merge paths, stars,
// gradient strokes, repeaters, time stretch/remap, auto-orient.
// So every character is drawn as its real glyph outline (paths from the bundled font), using only
// shape layers + groups + fills + transforms. Cells are run-length encoded over time; runs that share a
// time span share one layer, so anything that stays still is stored once.
import { parse } from 'opentype.js';
import { strToU8, zipSync } from 'fflate';
import { gzip } from 'pako';
// pako = real zlib level 9: ~8% smaller stickers than fflate's level 9 (which packs like zlib 6)
const gz9 = raw => gzip(raw, { level: 9, memLevel: 9 });

export const TGS_MAX = 64 * 1024;

let fontP = {};
export function loadVectorFont(bold) {
  const url = `fonts/DejaVuSansMono${bold ? '-Bold' : ''}.ttf`;
  return (fontP[url] ||= fetch(url).then(r => r.arrayBuffer()).then(b => parse(b)));
}

const r1 = v => Math.round(v * 10) / 10;

function glyphShapes(font, ch, cellW, cache) {
  const key = ch + '|' + cellW;
  if (cache.has(key)) return cache.get(key);
  const hhea = font.tables.hhea, adv = font.charToGlyph('M').advanceWidth;
  const s = cellW / adv, asc = hhea.ascender * s;
  let shapes = [];
  const cp = ch.codePointAt(0);
  if (cp > 0x2800 && cp <= 0x28ff) shapes = brailleDots(cp - 0x2800, cellW, (hhea.ascender - hhea.descender) * s);
  else if (ch !== ' ' && font.charToGlyphIndex(ch) > 0) {
    const path = font.charToGlyph(ch).getPath(0, asc, font.unitsPerEm * s);
    let cur = null;
    const close = () => {
      if (cur && cur.v.length > 1) {
        const a = cur.v[0], b = cur.v[cur.v.length - 1];
        if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) { cur.i[0] = cur.i.pop(); cur.v.pop(); cur.o.pop(); }
        shapes.push({ ty: 'sh', ks: { a: 0, k: { c: true, v: cur.v.map(p => p.map(r1)), i: cur.i.map(p => p.map(r1)), o: cur.o.map(p => p.map(r1)) } } });
      }
      cur = null;
    };
    for (const c of path.commands) {
      if (c.type === 'M') { close(); cur = { v: [[c.x, c.y]], i: [[0, 0]], o: [[0, 0]] }; }
      else if (c.type === 'L') { cur.v.push([c.x, c.y]); cur.i.push([0, 0]); cur.o.push([0, 0]); }
      else if (c.type === 'Q' || c.type === 'C') {
        const p0 = cur.v[cur.v.length - 1];
        let c1, c2;
        if (c.type === 'Q') {   // quadratic -> cubic
          c1 = [p0[0] + 2 / 3 * (c.x1 - p0[0]), p0[1] + 2 / 3 * (c.y1 - p0[1])];
          c2 = [c.x + 2 / 3 * (c.x1 - c.x), c.y + 2 / 3 * (c.y1 - c.y)];
        } else { c1 = [c.x1, c.y1]; c2 = [c.x2, c.y2]; }
        cur.o[cur.o.length - 1] = [c1[0] - p0[0], c1[1] - p0[1]];
        cur.v.push([c.x, c.y]); cur.i.push([c2[0] - c.x, c2[1] - c.y]); cur.o.push([0, 0]);
      } else if (c.type === 'Z') close();
    }
    close();
  }
  const out = { json: JSON.stringify(shapes), cellH: (hhea.ascender - hhea.descender) * s };
  cache.set(key, out);
  return out;
}

/* Braille patterns are not in the bundled font: draw each raised dot as a small circle (4 bezier points).
   Dot bits: 1-3 left column top to bottom, 4-6 right column, 7 left bottom, 8 right bottom. */
const BRAILLE_POS = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]];
function brailleDots(bits, cellW, cellH) {
  const rad = Math.min(cellW / 4, cellH / 8) * 0.78, K = 0.5523 * rad, out = [];
  BRAILLE_POS.forEach(([x, y], b) => {
    if (!(bits >> b & 1)) return;
    const cx = cellW * (x + 0.5) / 2, cy = cellH * (y + 0.5) / 4;
    out.push({ ty: 'sh', ks: { a: 0, k: { c: true,
      v: [[cx, cy - rad], [cx + rad, cy], [cx, cy + rad], [cx - rad, cy]].map(p => p.map(r1)),
      i: [[-K, 0], [0, -K], [K, 0], [0, K]].map(p => p.map(r1)),
      o: [[K, 0], [0, K], [-K, 0], [0, -K]].map(p => p.map(r1)) } } });
  });
  return out;
}

/** Merge glyph runs shorter than minRun frames into the run before them: brief flicker (A B A, a letter
 *  blinking off for a frame) costs a whole new shape group in a .tgs but is barely visible. */
function debounce(keys, minRun) {
  if (minRun <= 1 || keys.length < 3) return keys;
  const out = keys.slice();
  let i = 0;
  while (i < out.length) {
    let e = i + 1; while (e < out.length && out[e] === out[i]) e++;
    if (i > 0 && e - i < minRun && (e < out.length || e - i < minRun - 1)) for (let k = i; k < e; k++) out[k] = out[i - 1];
    i = e;
  }
  return out;
}

const tr = (x, y) => ({ ty: 'tr', p: { a: 0, k: [r1(x), r1(y)] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } });
const layer = (ind, shapes, ip, op) => ({
  ddd: 0, ind, ty: 4, nm: 'L' + ind, sr: 1,
  ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [0, 0, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
  ao: 0, shapes, ip, op, st: 0, bm: 0,
});

/** Reduce per-cell colours to a small palette that represents the *visible* characters.
 *  k-means (farthest-point seeded) over glyph cells only, so each part of the sticker keeps
 *  its own colour; mapping is sticky over time so colours don't flicker (fewer runs, smaller file). */
function quantize(colors, visible, max) {
  const pts = [];
  colors.forEach((c, f) => {
    const vis = visible[f];
    for (let i = 0; i < vis.length; i++) if (vis[i]) pts.push(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
  });
  const N = pts.length / 3;
  if (!N) return { idx: colors.map(c => new Uint8Array(c.length / 3)), pal: [[1, 1, 1]] };
  const stride = Math.max(1, Math.floor(N / 24000));
  const S = []; for (let i = 0; i < N; i += stride) S.push([pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]);
  const d2 = (a, b) => { const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2]; return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 + (dr - dg) ** 2 * 0.15 + (dg - db) ** 2 * 0.15; };
  // seed: mean, then farthest points
  const mean = [0, 1, 2].map(j => S.reduce((a, p) => a + p[j], 0) / S.length);
  let pal = [mean];
  const dist = S.map(p => d2(p, mean));
  while (pal.length < max) {
    let bi = -1, bd = 0.0016;
    for (let i = 0; i < S.length; i++) if (dist[i] > bd) { bd = dist[i]; bi = i; }
    if (bi < 0) break;
    pal.push(S[bi].slice());
    for (let i = 0; i < S.length; i++) dist[i] = Math.min(dist[i], d2(S[i], S[bi]));
  }
  const assign = new Int32Array(S.length);
  for (let it = 0; it < 10; it++) {
    const sum = pal.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < S.length; i++) {
      let b = 0, bd = Infinity;
      for (let k = 0; k < pal.length; k++) { const d = d2(S[i], pal[k]); if (d < bd) { bd = d; b = k; } }
      assign[i] = b; const sm = sum[b]; sm[0] += S[i][0]; sm[1] += S[i][1]; sm[2] += S[i][2]; sm[3]++;
    }
    pal = pal.map((p, k) => (sum[k][3] ? [sum[k][0] / sum[k][3], sum[k][1] / sum[k][3], sum[k][2] / sum[k][3]] : p));
  }
  const n = colors[0].length / 3, prev = new Int16Array(n).fill(-1);
  const idx = colors.map(c => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const px = [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];
      let best = 0, bd = Infinity;
      for (let k = 0; k < pal.length; k++) { const d = d2(px, pal[k]); if (d < bd) { bd = d; best = k; } }
      const pv = prev[i];
      if (pv >= 0 && pv !== best && d2(px, pal[pv]) < bd * 1.6 + 0.002) best = pv;
      out[i] = best; prev[i] = best;
    }
    return out;
  });
  return { idx, pal };
}

/**
 * chars: Array<string[]> (rows per frame), colors: Float32Array[] | null, solid: [r,g,b] 0..1
 */
export function buildLottie(font, { chars, colors, solid, fps, width, height, bg, outFps = 60, maxColors = 12, minRun = 1, bake = false }) {
  const n = chars.length, R = chars[0].length, C = [...chars[0][0]].length;
  const cache = new Map();
  let cellW = width / C;
  let cellH = glyphShapes(font, 'M', cellW, cache).cellH;
  const scale = Math.min(1, height / (cellH * R));
  cellW *= scale; cellH = glyphShapes(font, 'M', cellW, cache).cellH;
  const ox = (width - cellW * C) / 2, oy = (height - cellH * R) / 2;

  const grid = chars.map(rows => rows.map(r => [...r]));
  const visible = grid.map(rows => { const v = new Uint8Array(R * C); rows.forEach((row, r) => row.forEach((ch, c) => { v[r * C + c] = ch !== ' ' && ch !== '⠀' ? 1 : 0; })); return v; });
  const q = colors ? quantize(colors, visible, maxColors) : { idx: chars.map(() => new Uint8Array(R * C)), pal: [solid] };
  const key = (f, r, c) => { const ch = grid[f][r][c]; return ch === ' ' || ch === '⠀' ? '' : ch + '|' + q.idx[f][r * C + c]; };

  const ticks = outFps / fps, total = Math.round(n * ticks);
  const buckets = new Map();
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const ks = debounce(Array.from({ length: n }, (_, f) => key(f, r, c)), minRun);
    let f = 0;
    while (f < n) {
      const k = ks[f];
      let e = f + 1;
      while (e < n && ks[e] === k) e++;
      if (k) {
        const span = Math.round(f * ticks) + ':' + (e < n ? Math.round(e * ticks) : total);
        if (!buckets.has(span)) buckets.set(span, new Map());
        const g = buckets.get(span);
        if (!g.has(k)) g.set(k, []);
        g.get(k).push([r, c]);
      }
      f = e;
    }
  }
  const spans = [...buckets.entries()].map(([s, g]) => [s.split(':').map(Number), g]).sort((a, b) => (b[0][1] - b[0][0]) - (a[0][1] - a[0][0]));
  const layers = [];
  let ind = 1;
  for (const [[ip, op], groups] of spans) {
    const items = [];
    for (const [k, cells] of groups) {
      const sep = k.lastIndexOf('|'), ch = k.slice(0, sep), ci = +k.slice(sep + 1);
      const shapes = JSON.parse(glyphShapes(font, ch, cellW, cache).json);
      if (!shapes.length) continue;
      // grouped: one group + transform per letter (repeats compress well under gzip)
      // baked: the outline moved to its cell, no group or transform (far fewer objects, bigger numbers)
      const occ = bake
        ? cells.flatMap(([r, c]) => { const dx = ox + c * cellW, dy = oy + r * cellH;
            return shapes.map(sh => ({ ty: 'sh', ks: { a: 0, k: { ...sh.ks.k, v: sh.ks.k.v.map(([x, y]) => [r1(x + dx), r1(y + dy)]) } } })); })
        : cells.map(([r, c]) => ({ ty: 'gr', it: [...shapes, tr(ox + c * cellW, oy + r * cellH)] }));
      const col = q.pal[ci].map(v => Math.round(v * 1000) / 1000);
      items.push({ ty: 'gr', it: [...occ, { ty: 'fl', c: { a: 0, k: [...col, 1] }, o: { a: 0, k: 100 }, r: 1 }, tr(0, 0)] });
    }
    if (items.length) layers.push(layer(ind++, items, ip, op));
  }
  if (bg) {
    layers.push(layer(ind, [{ ty: 'gr', it: [
      { ty: 'rc', p: { a: 0, k: [width / 2, height / 2] }, s: { a: 0, k: [width, height] }, r: { a: 0, k: 0 } },
      { ty: 'fl', c: { a: 0, k: [...bg, 1] }, o: { a: 0, k: 100 }, r: 1 }, tr(0, 0)] }], 0, total));
  }
  return { v: '5.5.2', fr: outFps, ip: 0, op: total, w: width, h: height, nm: 'ASCII', ddd: 0, assets: [], layers };
}

export const lottieBytes = a => strToU8(JSON.stringify(a));
export const tgsBytes = a => gz9(lottieBytes(a));
/* Telegram's sticker validator also rejects files with too many shape objects, even under 64 KB
   ("wrong file type"). Measured on real uploads: accepted up to ~8.9k shape items (2000 groups +
   2887 paths + strokes + transforms); rejected at 14k and at 4000 groups with no animation at all.
   Keyframes and raw JSON size are not it (9k path keyframes and 2.6 MB passed). Stay below. */
// Best predictor across all uploads: number of JSON objects (accepted ≤ 38.9k, rejected ≥ 39.8k).
export const TGS_BUDGET = { items: 8400, gr: 2200, sh: 2850, obj: 34000 };
export function tgsComplexity(a) {
  const c = { items: 0, gr: 0, sh: 0 };
  const walk = list => {
    for (const o of list || []) {
      c.items++;
      if (o.ty === 'gr') { c.gr++; walk(o.it); } else if (o.ty === 'sh') c.sh++;
    }
  };
  for (const l of a.layers) walk(l.shapes);
  return c;
}
/** gzip bytes + how full the sticker is against both limits (1 = at the limit). */
export function tgsPack(a, limit, { skipOver = Infinity } = {}) {
  const raw = lottieBytes(a), c = tgsComplexity(a), B = TGS_BUDGET;
  let obj = 0; for (let i = 0; i < raw.length; i++) if (raw[i] === 123) obj++;      // '{' (no strings contain one)
  c.obj = obj;
  const counts = Math.max(c.items / B.items, c.gr / B.gr, c.sh / B.sh, obj / B.obj);
  // far over on object counts alone: skip the (slow, multi-MB) gzip, the answer is "no" either way
  if (counts > skipOver) return { bytes: new Uint8Array(0), raw: raw.length, c, load: counts, estimated: true };
  const bytes = gz9(raw);
  return { bytes, raw: raw.length, c, load: Math.max(bytes.length / limit, counts) };
}
export const dotLottieBytes = a => zipSync({
  'manifest.json': strToU8(JSON.stringify({ version: '1', generator: 'ASCII Studio', animations: [{ id: 'ascii' }] })),
  'animations/ascii.json': lottieBytes(a),
});

/* ------------------------------------------------------------------ line symbols */
/** Line-symbol animation: each grid cell is ONE group for the whole clip. Its path(s) switch
 *  symbol with hold keyframes, its stroke colour / opacity only change when they really change.
 *  Paths in a slot share a vertex count across keyframes (Lottie needs that), padded by repeating
 *  the last point. syms[f][k] = symbol index (0 = empty), symbols = renderer's sorted list (1-based). */
export function buildSymbolLottie({ syms, colors, solid, symbols, cols, rows, fps, width, height, bg, outFps = 60, maxColors = 14, stroke = 0.1, size = 0.85 }) {
  const F = syms.length, n = cols * rows;
  const visible = syms.map(f => { const v = new Uint8Array(n); for (let k = 0; k < n; k++) v[k] = f[k] > 0 ? 1 : 0; return v; });
  const q = colors ? quantize(colors, visible, maxColors) : { idx: syms.map(() => new Uint8Array(n)), pal: [solid] };
  const ticks = outFps / fps, total = Math.max(1, Math.round(F * ticks)), T = f => Math.round(f * ticks);
  const cell = Math.min(width / cols, height / rows), ox = (width - cols * cell) / 2, oy = (height - rows * cell) / 2;
  const half = cell / 2 * size, sw = Math.max(0.3, r1(cell * stroke));
  const P = symbols.map(s => (s ? s.paths.map(p => (p.closed ? [...p.vertices, p.vertices[0]] : p.vertices)) : []));
  const zeros = new Map(), Z = len => zeros.get(len) || (zeros.set(len, Array.from({ length: len }, () => [0, 0])), zeros.get(len));
  const col = ci => [...q.pal[ci].map(v => Math.round(v * 100) / 100), 1];
  const groups = [];
  for (let k = 0; k < n; k++) {
    let first = -1;
    for (let f = 0; f < F; f++) if (syms[f][k] > 0) { first = f; break; }
    if (first < 0) continue;
    const symK = [], opK = [], colK = [];
    let curS = syms[first][k], lastS = -1, lastO = -1, lastC = -1;
    for (let f = 0; f < F; f++) {
      const s = syms[f][k], on = s > 0, t = T(f);
      if (on) curS = s;
      if (curS !== lastS) { symK.push([t, curS]); lastS = curS; }
      const o = on ? 100 : 0;
      if (o !== lastO) { opK.push([t, o]); lastO = o; }
      if (on && q.idx[f][k] !== lastC) { lastC = q.idx[f][k]; colK.push([t, lastC]); }
    }
    const used = [...new Set(symK.map(x => x[1]))];
    const slots = Math.max(...used.map(s => P[s].length));
    const items = [];
    for (let p = 0; p < slots; p++) {
      let vc = 2; used.forEach(s => { vc = Math.max(vc, (P[s][p] || P[s][0]).length); });
      const shape = s => {
        const poly = P[s][p] || P[s][0], v = [];
        for (let j = 0; j < vc; j++) { const pt = poly[Math.min(j, poly.length - 1)]; v.push([r1(pt[0] * half), r1(pt[1] * half)]); }
        return { i: Z(vc), o: Z(vc), v, c: false };
      };
      items.push({ ty: 'sh', ks: symK.length === 1 ? { a: 0, k: shape(symK[0][1]) } : { a: 1, k: symK.map(([t, s]) => ({ t, s: [shape(s)], h: 1 })) } });
    }
    items.push({ ty: 'st',
      c: colK.length <= 1 ? { a: 0, k: col(colK[0]?.[1] ?? 0) } : { a: 1, k: colK.map(([t, c]) => ({ t, s: col(c), h: 1 })) },
      o: opK.length === 1 ? { a: 0, k: opK[0][1] } : { a: 1, k: opK.map(([t, o]) => ({ t, s: [o], h: 1 })) },
      w: { a: 0, k: sw }, lc: 2, lj: 2, ml: 4 });
    const cx = k % cols, ry = (k / cols) | 0;
    groups.push({ ty: 'gr', it: [...items, tr(ox + (cx + 0.5) * cell, oy + (ry + 0.5) * cell)] });
  }
  const layers = [layer(1, groups, 0, total)];
  if (bg) layers.push(layer(2, [{ ty: 'gr', it: [
    { ty: 'rc', p: { a: 0, k: [width / 2, height / 2] }, s: { a: 0, k: [width, height] }, r: { a: 0, k: 0 } },
    { ty: 'fl', c: { a: 0, k: [...bg, 1] }, o: { a: 0, k: 100 }, r: 1 }, tr(0, 0)] }], 0, total));
  return { v: '5.5.2', fr: outFps, ip: 0, op: total, w: width, h: height, nm: 'ASCII', ddd: 0, assets: [], layers };
}
