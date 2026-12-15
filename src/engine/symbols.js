// Vector line symbols: each symbol is a few stroked polylines in a -1..1 box (y down) with a
// weight 0..1 (how much "ink" it reads as). A cell picks the symbol whose weight is closest to its
// brightness. Compatible with the Grider library.json format: { symbols: [{ id, name, weight,
// paths: [{ vertices: [[x, y], ...], closed }] }] }. Line symbols are tiny in Lottie (2-10 points
// per symbol instead of font outlines), which is what lets TGS stickers keep detail at 60 fps.

const L = (...v) => ({ vertices: v, closed: false });
const C = (...v) => ({ vertices: v, closed: true });
const ring = (r, n = 12, cx = 0, cy = 0) => C(...Array.from({ length: n }, (_, i) => [
  +(cx + r * Math.cos(i / n * Math.PI * 2 - Math.PI / 2)).toFixed(3), +(cy + r * Math.sin(i / n * Math.PI * 2 - Math.PI / 2)).toFixed(3)]));
const S = (name, ...paths) => ({ name, paths });

export const SYMBOL_SETS = {
  lines: ['Lines', [
    S('·', L([-0.05, 0], [0.05, 0])),
    S('-', L([-0.45, 0], [0.45, 0])),
    S('/', L([-0.4, 0.6], [0.4, -0.6])),
    S('=', L([-0.5, -0.22], [0.5, -0.22]), L([-0.5, 0.22], [0.5, 0.22])),
    S('+', L([0, -0.55], [0, 0.55]), L([-0.55, 0], [0.55, 0])),
    S('x', L([-0.5, -0.5], [0.5, 0.5]), L([-0.5, 0.5], [0.5, -0.5])),
    S('*', L([0, -0.65], [0, 0.65]), L([-0.56, -0.32], [0.56, 0.32]), L([-0.56, 0.32], [0.56, -0.32])),
    S('#', L([-0.22, -0.65], [-0.22, 0.65]), L([0.22, -0.65], [0.22, 0.65]), L([-0.65, -0.22], [0.65, -0.22]), L([-0.65, 0.22], [0.65, 0.22])),
    S('□', C([-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55])),
    S('⊠', C([-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]), L([-0.6, -0.6], [0.6, 0.6]), L([-0.6, 0.6], [0.6, -0.6])),
  ]],
  letters: ['Line letters', [
    S('I', L([0, -0.8], [0, 0.8])),
    S('L', L([-0.45, -0.8], [-0.45, 0.8], [0.5, 0.8])),
    S('T', L([-0.6, -0.8], [0.6, -0.8]), L([0, -0.8], [0, 0.8])),
    S('V', L([-0.6, -0.8], [0, 0.8], [0.6, -0.8])),
    S('Z', L([-0.55, -0.8], [0.55, -0.8], [-0.55, 0.8], [0.55, 0.8])),
    S('N', L([-0.55, 0.8], [-0.55, -0.8], [0.55, 0.8], [0.55, -0.8])),
    S('X', L([-0.6, -0.8], [0.6, 0.8]), L([-0.6, 0.8], [0.6, -0.8])),
    S('A', L([-0.62, 0.8], [0, -0.8], [0.62, 0.8]), L([-0.36, 0.18], [0.36, 0.18])),
    S('K', L([-0.5, -0.8], [-0.5, 0.8]), L([0.55, -0.8], [-0.5, 0.1]), L([-0.2, -0.2], [0.55, 0.8])),
    S('H', L([-0.55, -0.8], [-0.55, 0.8]), L([0.55, -0.8], [0.55, 0.8]), L([-0.55, 0], [0.55, 0])),
    S('E', L([0.5, -0.8], [-0.5, -0.8], [-0.5, 0.8], [0.5, 0.8]), L([-0.5, 0], [0.35, 0])),
    S('M', L([-0.65, 0.8], [-0.65, -0.8], [0, 0.3], [0.65, -0.8], [0.65, 0.8])),
    S('W', L([-0.7, -0.8], [-0.35, 0.8], [0, -0.1], [0.35, 0.8], [0.7, -0.8])),
    S('Ж', L([0, -0.8], [0, 0.8]), L([-0.7, -0.8], [0, 0], [0.7, -0.8]), L([-0.7, 0.8], [0, 0], [0.7, 0.8])),
    S('Ш', L([-0.65, -0.8], [-0.65, 0.8], [0.65, 0.8], [0.65, -0.8]), L([0, -0.8], [0, 0.8])),
    S('▦', C([-0.65, -0.8], [0.65, -0.8], [0.65, 0.8], [-0.65, 0.8]), L([0, -0.8], [0, 0.8]), L([-0.65, 0], [0.65, 0])),
  ]],
  geo: ['Shapes', [
    S('∘', ring(0.18, 8)),
    S('○', ring(0.45)),
    S('△', C([0, -0.6], [0.6, 0.45], [-0.6, 0.45])),
    S('◇', C([0, -0.65], [0.6, 0], [0, 0.65], [-0.6, 0])),
    S('□', C([-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5])),
    S('⬡', ring(0.62, 6)),
    S('◎', ring(0.6), ring(0.25, 8)),
    S('⊕', ring(0.62), L([0, -0.62], [0, 0.62]), L([-0.62, 0], [0.62, 0])),
    S('▣', C([-0.65, -0.65], [0.65, -0.65], [0.65, 0.65], [-0.65, 0.65]), C([-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3])),
  ]],
  arrows: ['Arrows', [
    S('›', L([-0.2, -0.4], [0.2, 0], [-0.2, 0.4])),
    S('→', L([-0.6, 0], [0.6, 0]), L([0.25, -0.35], [0.6, 0], [0.25, 0.35])),
    S('↗', L([-0.5, 0.5], [0.5, -0.5]), L([0, -0.5], [0.5, -0.5], [0.5, 0])),
    S('⇉', L([-0.6, -0.3], [0.6, -0.3]), L([-0.6, 0.3], [0.6, 0.3]), L([0.3, -0.6], [0.6, -0.3], [0.3, 0])),
    S('✳', L([0, -0.7], [0, 0.7]), L([-0.7, 0], [0.7, 0]), L([-0.5, -0.5], [0.5, 0.5]), L([-0.5, 0.5], [0.5, -0.5])),
  ]],
};

/* Flow strokes: a stroke turned to 8 angles x 4 weights, chosen by the image's own local direction
   (idea from living-ascii, MIT). Same stroke length at every angle, so every angle carries the same ink.
   Layout: 0..31 = band * 8 + angle bin, 32..35 = direction-less symbols for flat areas, light -> heavy. */
export const FLOW_BINS = 8;
export function flowSymbols() {
  const bands = [[0.24, [0]], [0.5, [0]], [0.72, [0]], [0.72, [-0.26, 0.26]]];
  const names = ['-', '\\', '\\', '|', '|', '/', '/', '/'];
  const r = v => +v.toFixed(3), out = [];
  bands.forEach(([half, offs]) => {
    for (let b = 0; b < FLOW_BINS; b++) {
      const th = b * Math.PI / FLOW_BINS, dx = Math.cos(th), dy = Math.sin(th);
      out.push({ name: names[b], paths: offs.map(o => ({ closed: false, vertices: [[r(-dx * half - dy * o), r(-dy * half + dx * o)], [r(dx * half - dy * o), r(dy * half + dx * o)]] })) });
    }
  });
  out.push(S('·', L([-0.04, 0], [0.04, 0])), S('+', L([0, -0.32], [0, 0.32]), L([-0.32, 0], [0.32, 0])),
    S('*', L([0, -0.45], [0, 0.45]), L([-0.4, -0.22], [0.4, 0.22]), L([-0.4, 0.22], [0.4, -0.22])),
    S('#', L([-0.2, -0.6], [-0.2, 0.6]), L([0.2, -0.6], [0.2, 0.6]), L([-0.6, -0.2], [0.6, -0.2]), L([-0.6, 0.2], [0.6, 0.2])));
  return out;
}
SYMBOL_SETS.flow = ['Flow strokes', flowSymbols(), [8 + 0, 8 + 1, 16 + 2, 16 + 3, 24 + 5]];

/* ------------------------------------------------------------------ normalise / validate */
const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : 0);

/** Clean any list of symbols (user / file input). Returns [] when nothing usable. */
export function cleanSymbols(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const s of list.slice(0, 96)) {
    if (!s || !Array.isArray(s.paths)) continue;
    const paths = s.paths.slice(0, 12).filter(p => p && Array.isArray(p.vertices) && p.vertices.length >= 2)
      .map(p => ({ vertices: p.vertices.slice(0, 96).map(v => [+num(v?.[0], -1.5, 1.5).toFixed(3), +num(v?.[1], -1.5, 1.5).toFixed(3)]), closed: !!p.closed }));
    if (!paths.length) continue;
    const w = parseFloat(s.weight);
    out.push({ name: String(s.name ?? s.id ?? '?').slice(0, 4) || '?', weight: Number.isFinite(w) ? num(w, 0, 1) : null, paths });
  }
  return out;
}

/** Symbols for the current settings. */
export function librarySymbols(s) {
  if (s.sym_set === 'custom' && s.custom_symbols?.length) return s.custom_symbols;
  return (SYMBOL_SETS[s.sym_set] || SYMBOL_SETS.lines)[1];
}

/** Polyline points ready to draw: closed paths repeat their first point. */
export const polys = sym => sym.paths.map(p => (p.closed ? [...p.vertices, p.vertices[0]] : p.vertices));

/* ------------------------------------------------------------------ weights */
const mkCanvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

export function drawSymbol(ctx, sym, cx, cy, half, lw) {
  ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const pl of polys(sym)) {
    pl.forEach(([x, y], j) => (j ? ctx.lineTo(cx + x * half, cy + y * half) : ctx.moveTo(cx + x * half, cy + y * half)));
  }
  ctx.stroke();
}

/** Ink coverage of each symbol at a given stroke, normalised so the heaviest reads as 1. */
export function inkWeights(syms, stroke = 0.1, size = 0.85) {
  const N = 48, cv = mkCanvas(N, N), ctx = cv.getContext('2d', { willReadFrequently: true });
  const cov = syms.map(sym => {
    ctx.clearRect(0, 0, N, N); ctx.strokeStyle = '#fff';
    drawSymbol(ctx, sym, N / 2, N / 2, N / 2 * size, Math.max(1, N * stroke));
    const d = ctx.getImageData(0, 0, N, N).data; let a = 0;
    for (let i = 3; i < d.length; i += 4) a += d[i];
    return a / (255 * N * N);
  });
  const mx = Math.max(1e-6, ...cov);
  return cov.map(c => +(0.06 + 0.94 * c / mx).toFixed(3));
}

/** Symbols sorted light → heavy, with weights filled in (file weights kept when given). */
export function weighted(syms, stroke, size) {
  const auto = inkWeights(syms, stroke, size);
  return syms.map((s, i) => ({ ...s, weight: s.weight ?? auto[i] })).sort((a, b) => a.weight - b.weight);
}

/* ------------------------------------------------------------------ import / export */
/** library.json (Grider format, or a bare array) → symbols. */
export function parseLibraryJson(text) {
  let d; try { d = JSON.parse(text); } catch { throw new Error("Can't read this symbol file"); }
  const list = Array.isArray(d) ? d : d?.symbols || d?.library?.symbols;
  const out = cleanSymbols(list);
  if (!out.length) throw new Error("No symbols in this file");
  return out;
}

export function libraryJson(syms, stroke = 0.1) {
  return JSON.stringify({ version: 1, stroke: { width: +stroke.toFixed(3), color: [1, 1, 1] },
    symbols: syms.map((s, i) => ({ id: 's' + i, name: s.name, weight: s.weight, paths: s.paths })) }, null, 1);
}

/** SVG file → symbols: one per top-level <g>, or one per shape when there are no groups. */
export function parseSvgSymbols(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg || doc.querySelector('parsererror')) throw new Error("Can't read this SVG");
  const SHAPES = 'path,line,polyline,polygon,rect,circle,ellipse';
  const groups = [...svg.children].filter(e => e.tagName.toLowerCase() === 'g' && e.querySelector(SHAPES));
  const units = (groups.length > 1 ? groups : [...svg.querySelectorAll(SHAPES)]).slice(0, 96);
  const out = [];
  for (const u of units) {
    const els = u.matches(SHAPES) ? [u] : [...u.querySelectorAll(SHAPES)];
    const paths = els.flatMap(shapeToPaths).filter(p => p.vertices.length >= 2);
    if (!paths.length) continue;
    out.push({ name: (u.getAttribute('id') || u.getAttribute('data-name') || String.fromCharCode(65 + out.length % 26)).slice(0, 4), weight: null, paths: normalise(paths) });
  }
  const res = cleanSymbols(out).map(s => ({ ...s, weight: null }));
  if (!res.length) throw new Error('No shapes in this SVG');
  return res;
}

function normalise(paths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const [x, y] of p.vertices) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 2 / Math.max(1e-6, x1 - x0, y1 - y0);
  return paths.map(p => ({ closed: p.closed, vertices: simplify(p.vertices.map(([x, y]) => [(x - cx) * k, (y - cy) * k]), 0.02) }));
}
// Drop points that add nothing (keeps Lottie tiny).
function simplify(v, eps) {
  if (v.length < 3) return v;
  const out = [v[0]];
  for (let i = 1; i < v.length - 1; i++) {
    const a = out[out.length - 1], b = v[i], c = v[i + 1];
    const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    if (cross / len > eps) out.push(b);
  }
  out.push(v[v.length - 1]);
  return out;
}

const attr = (e, k) => parseFloat(e.getAttribute(k)) || 0;
function shapeToPaths(e) {
  const t = e.tagName.toLowerCase();
  if (t === 'line') return [{ vertices: [[attr(e, 'x1'), attr(e, 'y1')], [attr(e, 'x2'), attr(e, 'y2')]], closed: false }];
  if (t === 'polyline' || t === 'polygon') {
    const n = (e.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
    const v = []; for (let i = 0; i + 1 < n.length; i += 2) v.push([n[i], n[i + 1]]);
    return [{ vertices: v, closed: t === 'polygon' }];
  }
  if (t === 'rect') {
    const x = attr(e, 'x'), y = attr(e, 'y'), w = attr(e, 'width'), h = attr(e, 'height');
    return [{ vertices: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }];
  }
  if (t === 'circle' || t === 'ellipse') {
    const cx = attr(e, 'cx'), cy = attr(e, 'cy'), rx = t === 'circle' ? attr(e, 'r') : attr(e, 'rx'), ry = t === 'circle' ? rx : attr(e, 'ry');
    return [{ vertices: Array.from({ length: 16 }, (_, i) => [cx + rx * Math.cos(i / 16 * Math.PI * 2), cy + ry * Math.sin(i / 16 * Math.PI * 2)]), closed: true }];
  }
  return pathD(e.getAttribute('d') || '');
}

/** SVG path data → polylines (curves flattened). */
export function pathD(d) {
  const tok = [...d.matchAll(/([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g)].map(m => m[1] || parseFloat(m[2]));
  const paths = []; let cur = null, x = 0, y = 0, sx = 0, sy = 0, i = 0, cmd = '', qx = 0, qy = 0, prev = '';
  const n = () => tok[i++];
  const begin = (px, py) => { cur = { vertices: [[px, py]], closed: false }; paths.push(cur); sx = px; sy = py; };
  const to = (px, py) => { if (!cur) begin(x, y); cur.vertices.push([px, py]); };
  const cubic = (x1, y1, x2, y2, ex, ey) => {
    for (let k = 1; k <= 6; k++) {
      const t = k / 6, u = 1 - t;
      to(u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey);
    }
  };
  while (i < tok.length) {
    if (typeof tok[i] === 'string') cmd = tok[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur) { cur.closed = true; } x = sx; y = sy; cur = null; prev = C; cmd = ''; continue; }
    if (C === 'M') { x = ox + n(); y = oy + n(); begin(x, y); cmd = rel ? 'l' : 'L'; prev = 'M'; continue; }
    if (C === 'L') { x = ox + n(); y = oy + n(); to(x, y); }
    else if (C === 'H') { x = ox + n(); to(x, y); }
    else if (C === 'V') { y = oy + n(); to(x, y); }
    else if (C === 'C') { const a = ox + n(), b = oy + n(), c = ox + n(), e = oy + n(), f = ox + n(), g = oy + n(); cubic(a, b, c, e, f, g); qx = c; qy = e; x = f; y = g; }
    else if (C === 'S') { const a = prev === 'C' || prev === 'S' ? 2 * x - qx : x, b = prev === 'C' || prev === 'S' ? 2 * y - qy : y; const c = ox + n(), e = oy + n(), f = ox + n(), g = oy + n(); cubic(a, b, c, e, f, g); qx = c; qy = e; x = f; y = g; }
    else if (C === 'Q' || C === 'T') {
      let a, b;
      if (C === 'Q') { a = ox + n(); b = oy + n(); } else { a = prev === 'Q' || prev === 'T' ? 2 * x - qx : x; b = prev === 'Q' || prev === 'T' ? 2 * y - qy : y; }
      const f = ox + n(), g = oy + n();
      cubic(x + 2 / 3 * (a - x), y + 2 / 3 * (b - y), f + 2 / 3 * (a - f), g + 2 / 3 * (b - g), f, g); qx = a; qy = b; x = f; y = g;
    } else if (C === 'A') { n(); n(); n(); n(); n(); x = ox + n(); y = oy + n(); to(x, y); }
    else { i++; }
    prev = C;
  }
  return paths;
}
