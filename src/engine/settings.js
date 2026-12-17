// Presets, charsets, palettes, defaults. Characters are auto-sorted by ink
// coverage, so any user-typed set shades correctly.
import { cleanSymbols, SYMBOL_SETS } from './symbols.js';

export const CHARSETS = {
  classic:  ['Classic', ' .:-=+*#%@'],
  detailed: ['Detailed', " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$"],
  all:      ['All ASCII', Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')],
  letters:  ['Letters', ' ABDGKPRFHE'],
  cyrillic: ['Cyrillic', ' ЖШЮФХБДЭУКП'],
  symbols:  ['Symbols', ' <>|F+*KX#'],
  binary:   ['Binary', ' 01'],
  dots:     ['Dots', ' .:oO@'],
  shades:   ['Shades', ' ░▒▓█'],
  greek:    ['Greek', ' :+=<>ΞλΣπΔΩΘΦΨ01'],
  box:      ['Box', ' ─│┐└┴┬├┤┼╗╝║╣═╬▒▓'],
};

export const MODES = ['shape', 'ramp', 'edges', 'field', 'dots', 'stripes', 'braille', 'blocks', 'symbols'];
/** Glyph field: random letters, heavier ones where it's bright. */
export const FIELD_CHARS = ' .,:;\'"`-~^!ilIjrtfxvczsunoeaJLCYUQOXZ0123456789kbdpqhwmgyKHRBDPAEFGSTVNWM#%&@$';
export const COLOR_MODES = ['solid', 'shaded', 'original', 'gradient', 'rainbow'];

export const PALETTE = [
  ['Matrix', '#00ff41'], ['Amber', '#ffb000'], ['White', '#e8e8e8'], ['Cyan', '#00e5ff'], ['Pink', '#ff2e88'],
  ['Purple', '#b26bff'], ['Red', '#ff3b3b'], ['Blue', '#3d7bff'], ['Gold', '#ffd700'], ['Black', '#000000'],
];

export const BACKGROUNDS = [
  ['Black', '#000000'], ['Telegram', '#17212b'], ['Night', '#0b1020'], ['White', '#ffffff'], ['Paper', '#f4ecd8'],
  ['Transparent', 'transparent'],
];

export const DEFAULTS = {
  mode: 'shape', charset: CHARSETS.all[1], cols: 72, color_mode: 'solid',
  fg: '#00ff41', fg2: '#00e5ff', bg: '#000000', invert: false, glow: 0.6, scanlines: false,
  contrast: 1.0, brightness: 0.0, edge_sensitivity: 0.5, remove_bg: true, fps: 24, max_seconds: 12,
  dither: true, bold: false, out_width: 960, stable: 0.35,
  sym_set: 'lines', sym_stroke: 0.1, sym_size: 0.85, custom_symbols: null,
  life: 'off', life_amount: 0.35, life_secs: 3,
  frame: 'fill', focus: 0.5, shimmer: 0.5, pop: 0.5,
};

const P = (label, s) => [label, s];
export const PRESETS = {
  matrix:  P('Matrix', { mode: 'shape', charset: CHARSETS.all[1], color_mode: 'solid', fg: '#00ff41', bg: '#000000', glow: 0.7 }),
  sketch:  P('Sketch', { mode: 'edges', charset: ' .:;=*#', color_mode: 'solid', fg: '#3dff6e', bg: '#17212b', glow: 0.4, edge_sensitivity: 0.55 }),
  letters: P('Letters', { mode: 'ramp', charset: CHARSETS.letters[1], color_mode: 'solid', fg: '#33ff66', bg: '#17212b', glow: 0.3 }),
  cyril:   P('Кириллица', { mode: 'ramp', charset: CHARSETS.cyrillic[1], color_mode: 'solid', fg: '#2bff5a', bg: '#17212b', glow: 0.3 }),
  color:   P('True color', { mode: 'shape', charset: CHARSETS.all[1], color_mode: 'original', bg: '#000000', glow: 0.5 }),
  neon:    P('Neon', { mode: 'ramp', charset: CHARSETS.symbols[1], color_mode: 'gradient', fg: '#ff2e88', fg2: '#3dc8ff', bg: '#0b1020', glow: 0.8 }),
  amber:   P('Retro CRT', { mode: 'shape', charset: CHARSETS.all[1], color_mode: 'shaded', fg: '#ffb000', bg: '#120a00', glow: 0.8, scanlines: true }),
  braille: P('Braille', { mode: 'braille', color_mode: 'original', bg: '#000000', glow: 0.3, dither: true }),
  blocks:  P('Pixels', { mode: 'blocks', color_mode: 'original', bg: '#000000', glow: 0.2 }),
  paper:   P('Newspaper', { mode: 'shape', charset: CHARSETS.all[1], color_mode: 'solid', fg: '#111111', bg: '#f4ecd8', glow: 0, invert: true }),
  rainbow: P('Rainbow', { mode: 'ramp', charset: CHARSETS.classic[1], color_mode: 'rainbow', bg: '#000000', glow: 0.6 }),
  lines:   P('Linework', { mode: 'symbols', sym_set: 'lines', color_mode: 'original', bg: '#000000', glow: 0.35 }),
  inked:   P('Line letters', { mode: 'symbols', sym_set: 'letters', color_mode: 'solid', fg: '#e8e8e8', bg: '#17212b', glow: 0.2 }),
  engrave: P('Engraving', { mode: 'symbols', sym_set: 'flow', sym_stroke: 0.15, sym_size: 0.96, color_mode: 'solid', fg: '#16110a', bg: '#f1e8d2', invert: true, glow: 0, stable: 0.5 }),
  flowc:   P('Flow colour', { mode: 'symbols', sym_set: 'flow', sym_stroke: 0.15, sym_size: 0.96, color_mode: 'original', bg: '#000000', glow: 0.35, stable: 0.5 }),
  inkcol:  P('Inked colour', { mode: 'edges', charset: ':=+oahkxs0O#&@', color_mode: 'original', bg: '#04070b', glow: 0.45, edge_sensitivity: 0.1, stable: 0.6, bold: true, remove_bg: false, min_cols: 120 }),
  field:   P('Glyph field', { mode: 'field', color_mode: 'original', bg: '#000000', glow: 0.9, bold: true, shimmer: 0.55, contrast: 1.15, min_cols: 110 }),
  halftone:P('Halftone', { mode: 'dots', color_mode: 'original', bg: '#07060b', glow: 0.25, contrast: 1.2, min_cols: 110 }),
  stripes: P('Stripes', { mode: 'stripes', color_mode: 'shaded', fg: '#b9dcff', bg: '#0a0b14', glow: 0.2, contrast: 1.2, min_cols: 100 }),
  rain:    P('Digital rain', { mode: 'ramp', charset: CHARSETS.greek[1], color_mode: 'shaded', fg: '#00ff41', bg: '#000000', glow: 0.9 }),
};

/** Apply a preset over current settings, keeping detail / speed / length. */
export function applyPreset(key, cur) {
  const base = { invert: false, scanlines: false, contrast: 1, brightness: 0 };
  const { min_cols, ...ps } = PRESETS[key][1];
  return { ...DEFAULTS, ...cur, ...base, ...ps, cols: Math.max(cur.cols, min_cols || 0), fps: cur.fps, max_seconds: cur.max_seconds };
}

/** The parts of a look worth keeping: everything about the style, nothing about size or timing. */
const LOOK_DROP = ['cols', 'fps', 'max_seconds', 'out_width', 'src_palette', 'life', 'life_amount', 'life_secs', 'frame', 'focus'];
export function lookOf(s) { const o = {}; for (const k in s) if (!LOOK_DROP.includes(k)) o[k] = s[k]; return o; }
export function applyLook(look, cur) { return { ...cur, ...lookOf(clean({ ...DEFAULTS, ...look })), cols: cur.cols, fps: cur.fps, max_seconds: cur.max_seconds, life: cur.life, life_amount: cur.life_amount, life_secs: cur.life_secs, frame: cur.frame, focus: cur.focus }; }

/** "Surprise me": a random but good-looking combination (dark ink on light paper, contrasting neon on dark, true colour...). */
export function randomLook(cur) {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const mode = pick(['shape', 'ramp', 'ramp', 'edges', 'field', 'dots', 'stripes', 'braille', 'blocks', 'symbols', 'symbols']);
  const set = pick(Object.keys(SYMBOL_SETS));
  const charset = pick(Object.values(CHARSETS))[1];
  const light = Math.random() < 0.22;
  const hue = Math.floor(Math.random() * 360), hex = (h, s, l) => { s /= 100; l /= 100; const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
  const cm = pick(light ? ['solid', 'solid', 'original'] : ['solid', 'original', 'original', 'gradient', 'rainbow', 'shaded']);
  return {
    ...cur, mode, charset, sym_set: set, color_mode: cm,
    sym_stroke: set === 'flow' ? 0.15 : 0.1, sym_size: set === 'flow' ? 0.96 : 0.85,
    invert: light, scanlines: !light && Math.random() < 0.12, remove_bg: false,
    fg: light ? hex(hue, 35, 14) : hex(hue, 100, 60), fg2: hex((hue + 140) % 360, 100, 62),
    bg: light ? pick(['#f4ecd8', '#f1e8d2', '#ffffff', '#e8e4da']) : pick(['#000000', '#0b1020', '#120a00', '#17212b']),
    glow: light ? 0 : pick([0, 0.3, 0.6, 0.9]), stable: 0.4,
    contrast: 1, brightness: 0,
  };
}

export function clean(s) {
  const o = { ...DEFAULTS, ...(s || {}) };
  const c = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
  o.cols = Math.round(c(o.cols, 12, 240, 72));
  o.fps = Math.round(c(o.fps, 1, 60, 15));
  o.glow = c(o.glow, 0, 2, 0.6);
  o.contrast = c(o.contrast, 0.2, 3, 1);
  o.brightness = c(o.brightness, -0.8, 0.8, 0);
  o.edge_sensitivity = c(o.edge_sensitivity, 0, 1, 0.5);
  o.max_seconds = c(o.max_seconds, 1, 60, 12);
  o.stable = c(o.stable, 0, 1, 0.35);
  if (!MODES.includes(o.mode)) o.mode = 'shape';
  if (!COLOR_MODES.includes(o.color_mode)) o.color_mode = 'solid';
  for (const k of ['fg', 'fg2', 'bg']) if (!(k === 'bg' && o[k] === 'transparent') && !/^#[0-9a-f]{6}$/i.test(o[k])) o[k] = DEFAULTS[k];
  o.charset = String(o.charset || ' #').slice(0, 128);
  if (!['off', 'sway', 'ripple', 'breathe', 'drift'].includes(o.life)) o.life = 'off';
  o.frame = o.frame === 'fit' ? 'fit' : 'fill';
  o.focus = c(o.focus, 0, 1, 0.5);
  o.shimmer = c(o.shimmer, 0, 1, 0.5);
  o.pop = c(o.pop, 0, 1, 0.5);
  o.life_amount = c(o.life_amount, 0.1, 1, 0.35);
  o.life_secs = Math.round(c(o.life_secs, 2, 6, 3));
  o.sym_stroke = c(o.sym_stroke, 0.03, 0.3, 0.1);
  o.sym_size = c(o.sym_size, 0.4, 1.2, 0.85);
  o.custom_symbols = o.custom_symbols ? cleanSymbols(o.custom_symbols) : null;
  if (!o.custom_symbols?.length) o.custom_symbols = null;
  if (!(o.sym_set in SYMBOL_SETS) && !(o.sym_set === 'custom' && o.custom_symbols)) o.sym_set = 'lines';
  return o;
}

export function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}
