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

export const MODES = ['shape', 'ramp', 'edges', 'braille', 'blocks', 'symbols'];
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
  rain:    P('Digital rain', { mode: 'ramp', charset: CHARSETS.greek[1], color_mode: 'shaded', fg: '#00ff41', bg: '#000000', glow: 0.9 }),
};

/** Apply a preset over current settings, keeping detail / speed / length. */
export function applyPreset(key, cur) {
  const base = { invert: false, scanlines: false, contrast: 1, brightness: 0 };
  return { ...DEFAULTS, ...cur, ...base, ...PRESETS[key][1], cols: cur.cols, fps: cur.fps, max_seconds: cur.max_seconds };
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
