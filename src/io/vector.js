// ASCII frames -> Lottie JSON / dotLottie / Telegram .tgs
//
// .tgs = gzipped Lottie. Telegram rules (core.telegram.org/stickers): 512x512, 60 fps, <= 3 s, looped,
// <= 64 KB, and NO text layers, masks, solids, images, expressions, effects, 3D, merge paths, stars,
// gradient strokes, repeaters, time stretch/remap, auto-orient.
// So every character is drawn as its real glyph outline (paths from the bundled font), using only
// shape layers + groups + fills + transforms. Cells are run-length encoded over time; runs that share a
// time span share one layer, so anything that stays still is stored once.
import { parse } from 'opentype.js';
import { gzipSync, strToU8, zipSync } from 'fflate';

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
  if (ch !== ' ' && font.charToGlyphIndex(ch) > 0) {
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

const tr = (x, y) => ({ ty: 'tr', p: { a: 0, k: [r1(x), r1(y)] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } });
const layer = (ind, shapes, ip, op) => ({
  ddd: 0, ind, ty: 4, nm: 'L' + ind, sr: 1,
  ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [0, 0, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
  ao: 0, shapes, ip, op, st: 0, bm: 0,
});

/** Reduce per-cell colours to a small palette. colors: Float32Array[] (n*3 each). */
function quantize(colors, max) {
  const counts = new Map();
  for (const c of colors) for (let i = 0; i < c.length; i += 3) {
    const k = [0, 1, 2].map(j => Math.round(c[i + j] * 7)).join(',');
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const pal = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k]) => k.split(',').map(v => v / 7));
  const idx = colors.map(c => {
    const out = new Uint8Array(c.length / 3);
    for (let i = 0; i < out.length; i++) {
      let best = 0, bd = Infinity;
      for (let p = 0; p < pal.length; p++) {
        const d = (c[i * 3] - pal[p][0]) ** 2 + (c[i * 3 + 1] - pal[p][1]) ** 2 + (c[i * 3 + 2] - pal[p][2]) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
      out[i] = best;
    }
    return out;
  });
  return { idx, pal };
}

/**
 * chars: Array<string[]> (rows per frame), colors: Float32Array[] | null, solid: [r,g,b] 0..1
 */
export function buildLottie(font, { chars, colors, solid, fps, width, height, bg, outFps = 60, maxColors = 12 }) {
  const n = chars.length, R = chars[0].length, C = [...chars[0][0]].length;
  const cache = new Map();
  let cellW = width / C;
  let cellH = glyphShapes(font, 'M', cellW, cache).cellH;
  const scale = Math.min(1, height / (cellH * R));
  cellW *= scale; cellH = glyphShapes(font, 'M', cellW, cache).cellH;
  const ox = (width - cellW * C) / 2, oy = (height - cellH * R) / 2;

  const q = colors ? quantize(colors, maxColors) : { idx: chars.map(() => new Uint8Array(R * C)), pal: [solid] };
  const grid = chars.map(rows => rows.map(r => [...r]));
  const key = (f, r, c) => { const ch = grid[f][r][c]; return ch === ' ' || ch === '⠀' ? '' : ch + '|' + q.idx[f][r * C + c]; };

  const ticks = outFps / fps, total = Math.round(n * ticks);
  const buckets = new Map();
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    let f = 0;
    while (f < n) {
      const k = key(f, r, c);
      let e = f + 1;
      while (e < n && key(e, r, c) === k) e++;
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
      const occ = cells.map(([r, c]) => ({ ty: 'gr', it: [...shapes, tr(ox + c * cellW, oy + r * cellH)] }));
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
export const tgsBytes = a => gzipSync(lottieBytes(a), { level: 9, mtime: 0 });
export const dotLottieBytes = a => zipSync({
  'manifest.json': strToU8(JSON.stringify({ version: '1', generator: 'ASCII Studio', animations: [{ id: 'ascii' }] })),
  'animations/ascii.json': lottieBytes(a),
});
