import './ui/app.css';
import { ICONS } from './ui/icons.js';
import { CHARSETS, PALETTE, BACKGROUNDS, DEFAULTS, PRESETS, applyPreset, clean } from './engine/settings.js';
import { Renderer, loadFonts } from './engine/render.js';
import { openSource } from './io/decode.js';
import { FORMATS, GROUPS, ALPHA, SOUND, available, exportAs } from './io/encode.js';
import * as T from './tg.js';

const { haptic, inTG, tg } = T;
const root = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ============================================================ platform */
T.initTelegram();
function applyTheme() {
  root.classList.toggle('light', T.isLight());
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  $('meta[name=theme-color]').content = bg;
  T.themeColors(bg);
}
T.onTheme(applyTheme);
applyTheme();

function hydrate(el = document) {
  $$('i[data-i]', el).forEach(i => { if (!i.firstChild) i.innerHTML = ICONS[i.dataset.i] || ''; });
}
const ic = n => `<i data-i="${n}"></i>`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let toastT;
function toast(msg, icon = 'circle-check') {
  const t = $('#toast');
  t.innerHTML = `${ic(icon)}<span>${esc(msg)}</span>`; hydrate(t);
  t.hidden = false; requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove('show'); setTimeout(() => (t.hidden = true), 300); }, 2600);
}
function fail(e) {
  if (e?.name === 'AbortError') return;
  console.error(e);
  haptic.err(); toast(typeof e === 'string' ? e : (e?.message || 'Something went wrong'), 'triangle-alert');
}
document.addEventListener('pointerup', e => {
  const b = e.target.closest('.press');
  if (!b) return;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
});

/* ============================================================ state */
const LS = 'ascii.settings.v3';
const S = {
  scrubbing: false,
  src: null, name: '', settings: null, preset: localStorage.getItem('ascii.preset') || 'matrix',
  at: 0.5, tab: 'style', hist: [], fut: [], fmt: localStorage.getItem('ascii.fmt') || 'mp4', sound: true,
  job: null, result: null, playing: false, avail: new Set(), frame: null, r: null, rkey: '',
};

const MODE_UI = { shape: ['brain', 'Smart'], ramp: ['contrast', 'Tone'], edges: ['pencil-line', 'Outline'], braille: ['circle-dot', 'Braille'], blocks: ['grid-3x3', 'Blocks'] };
const CMODE_UI = { solid: ['droplet', 'One'], shaded: ['sun', 'Shade'], original: ['image', 'Real'], gradient: ['blend', 'Duo'], rainbow: ['rainbow', 'Rainbow'] };
const GROUP_IC = { video: 'film', tg: 'send', image: 'image', vector: 'braces', code: 'code', audio: 'music' };

let saveT;
function saveSettings() {
  localStorage.setItem(LS, JSON.stringify(S.settings)); localStorage.setItem('ascii.preset', S.preset || '');
  if (inTG) { clearTimeout(saveT); saveT = setTimeout(() => T.call('saveSettings', { settings: S.settings, preset: S.preset }).catch(() => {}), 1500); }
}

function set(patch, { hist = true, panel = true } = {}) {
  if (hist) { S.hist.push(JSON.stringify(S.settings)); if (S.hist.length > 60) S.hist.shift(); S.fut = []; }
  S.settings = clean({ ...S.settings, ...patch });
  saveSettings(); syncUndo(); syncStage();
  if (panel) renderPanel();
  requestPreview();
}
function undo() { if (!S.hist.length) return; S.fut.push(JSON.stringify(S.settings)); S.settings = JSON.parse(S.hist.pop()); after(); }
function redo() { if (!S.fut.length) return; S.hist.push(JSON.stringify(S.settings)); S.settings = JSON.parse(S.fut.pop()); after(); }
function after() { haptic.soft(); saveSettings(); syncUndo(); syncStage(); renderPanel(); requestPreview(); }
function syncUndo() { $('#undo').disabled = !S.hist.length; $('#redo').disabled = !S.fut.length; }

/* ============================================================ start screen */
function donut() {
  const pre = $('#donut');
  let A = 1, B = 1, raf;
  const W = 40, H = 22, ch = '.,-~:;=!*#$@';
  function frame() {
    if ($('#start').hidden) { raf = null; return; }
    const b = new Array(W * H).fill(' '), z = new Array(W * H).fill(0);
    const cA = Math.cos(A), sA = Math.sin(A), cB = Math.cos(B), sB = Math.sin(B);
    for (let j = 0; j < 6.28; j += 0.07) {
      const ct = Math.cos(j), st = Math.sin(j);
      for (let i = 0; i < 6.28; i += 0.02) {
        const sp = Math.sin(i), cp = Math.cos(i), h = ct + 2, D = 1 / (sp * h * sA + st * cA + 5), t = sp * h * cA - st * sA;
        const x = 0 | (W / 2 + 15 * D * (cp * h * cB - t * sB)), y = 0 | (H / 2 + 8 * D * (cp * h * sB + t * cB));
        const o = x + W * y, N = 0 | (8 * ((st * sA - sp * ct * cA) * cB - sp * ct * sA - st * cA - cp * ct * sB));
        if (y < H && y >= 0 && x >= 0 && x < W && D > z[o]) { z[o] = D; b[o] = ch[N > 0 ? N : 0]; }
      }
    }
    let s = ''; for (let k = 0; k < H; k++) s += b.slice(k * W, k * W + W).join('') + '\n';
    pre.textContent = s; A += 0.045; B += 0.022;
    raf = setTimeout(() => requestAnimationFrame(frame), 40);
  }
  return () => { if (!raf) frame(); };
}
const startDonut = donut();

function showStart() {
  stopPlay();
  $('#editor').hidden = true; $('#start').hidden = false; startDonut();
  T.back.show(false);
}
async function showEditor() {
  $('#start').hidden = true; $('#editor').hidden = false;
  $('#fname').textContent = S.name;
  const still = !S.src.info.duration;
  $('#scrubRow').hidden = still;
  S.at = still ? 0 : Math.min(0.5, 1 / Math.max(1, S.src.info.duration)); $('#scrub').value = S.at; paintRange($('#scrub'));
  S.thumbs = {}; S.frame = null; S.r = null; S.rkey = '';
  syncStage(); syncUndo(); selectTab(S.tab, true); requestPreview();
  buildFrameCache().then(() => { if (!S.playing) requestPreview(); });
  S.avail = await available(S.src.info);
  T.back.show(true);
}

async function openFile(file, label) {
  if (!file) return;
  const btn = $('#pick'), lbl = btn.querySelector('span');
  btn.disabled = true; lbl.textContent = '…';
  try {
    await loadFonts();
    const src = await openSource(file);
    if (!src.info.width || !src.info.height) throw new Error("Can't read this file");
    stopPlay(); S.src?.close?.();
    S.src = src; S.name = label || file.name || 'file'; S.result = null; S.job = null;
    haptic.ok(); await showEditor();
  } catch (e) { fail(e.message ? e : "Can't open this file"); }
  finally { btn.disabled = false; lbl.textContent = 'Upload'; }
}

/* ============================================================ stage & preview */
const dur = () => S.src?.info.duration || 0;
const clipSec = () => Math.min(dur(), S.settings.max_seconds) || 0;

/* Preview frame cache: the clip decoded once, in order, at a small size. Scrubbing and playback
   then read bitmaps instead of seeking the decoder (a seek decodes from the previous keyframe). */
const FC = { id: 0, fps: 24, frames: [], n: 0 };
async function buildFrameCache() {
  const id = ++FC.id, src = S.src, info = src.info;
  FC.frames.forEach(f => f?.close?.()); FC.frames = []; FC.n = 0;
  if (!info.duration) return;
  const fps = Math.min(24, Math.max(8, Math.round(info.fps || 24)));
  const sec = Math.min(info.duration, 30), n = Math.max(1, Math.round(sec * fps));
  // ~110 MB budget, never wider than 560 px
  const px = Math.min(560 * 560 * info.height / info.width, 110e6 / 4 / n);
  const k = Math.min(1, Math.sqrt(px / (info.width * info.height)), 560 / info.width);
  const w = Math.max(2, Math.round(info.width * k)), h = Math.max(2, Math.round(info.height * k));
  Object.assign(FC, { fps, n, w, h });
  let i = 0;
  try {
    for await (const f of src.frames(fps, sec)) {
      if (id !== FC.id) return;
      FC.frames[i++] = await createImageBitmap(f, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
      if (i % 6 === 0) await sleep(0);           // keep the UI responsive while filling
      if (i >= n) break;
    }
  } catch (e) { console.warn('frame cache stopped', e); }
}
const cachedAt = t => FC.frames[Math.min(FC.n - 1, Math.round(t * FC.fps))] || null;
async function frameFor(t) {
  const c = cachedAt(t);
  if (c) return { t, bmp: c, shared: true };
  const f = await S.src.frameAt(t);
  return { t, bmp: await createImageBitmap(f), shared: false };
}

let pvBusy = false, pvAgain = false, pvTimer;
function requestPreview() { cancelAnimationFrame(pvTimer); pvTimer = requestAnimationFrame(doPreview); }
async function doPreview() {
  if (!S.src || S.playing) return;
  if (pvBusy) { pvAgain = true; return; }
  pvBusy = true;
  const slow = setTimeout(() => { $('#busy').hidden = false; $('#pv').classList.add('dim'); }, 160);
  try {
    do {
      pvAgain = false;
      const t = S.at * dur();
      if (!S.frame || S.frame.t !== t || (!S.frame.shared && cachedAt(t))) {
        const next = await frameFor(t);
        if (S.frame && !S.frame.shared) S.frame.bmp.close?.();
        S.frame = next;
      }
      draw(renderer(S.frame.bmp).render(S.frame.bmp, t * S.settings.fps));
      if (S.tab === 'style' && !S.scrubbing) loadThumbs();
    } while (pvAgain);
  } catch (e) { fail(e); }
  finally { clearTimeout(slow); pvBusy = false; $('#busy').hidden = true; $('#pv').classList.remove('dim'); }
}
/* Preview at the size it is shown (sharp but cheap); exports use full size. */
function previewWidth() {
  const st = $('#stage'), dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.max(360, Math.min(960, (st.clientWidth || 360) * dpr));
  // while moving (play / scrub) render lighter so it keeps up on slower phones
  return Math.round(S.playing || S.scrubbing ? Math.max(300, w * 0.55) : w);
}
function renderer(frame) {
  const ow = previewWidth(), key = JSON.stringify(S.settings) + ow;
  if (!S.r || S.rkey !== key) {
    S.r = new Renderer({ ...S.settings, out_width: ow }, S.src.info.width, S.src.info.height);
    S.r.calibrate(frame); S.rkey = key;
  }
  return S.r;
}
function draw(out) {
  const c = $('#pv');
  if (c.width !== out.width || c.height !== out.height) { c.width = out.width; c.height = out.height; }
  const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(out, 0, 0);
}

/* Playback follows the clock (drops frames instead of slowing down). */
function playLoop() {
  const fps = () => S.settings.fps, sec = () => clipSec() || 3;
  let start = performance.now() - S.at * dur() * 1000, last = -1, busy = false;
  const tick = async now => {
    if (!S.playing) return;
    requestAnimationFrame(tick);
    if (busy) return;
    let t = (now - start) / 1000;
    if (t >= sec()) { start = now; t = 0; }
    const i = Math.floor(t * fps());
    if (i === last) return;
    last = i; busy = true;
    try {
      const ft = dur() ? i / fps() : 0;
      const bmp = cachedAt(ft) || await S.src.frameAt(ft);
      draw(renderer(bmp).render(bmp, i));
      if (dur()) { S.at = ft / dur(); $('#scrub').value = S.at; paintRange($('#scrub')); }
    } catch (e) { fail(e); S.playing = false; }
    busy = false;
  };
  requestAnimationFrame(tick);
}
function togglePlay() {
  S.playing = !S.playing; haptic.tap();
  const b = $('#play'); b.classList.toggle('on', S.playing);
  b.innerHTML = ic(S.playing ? 'pause' : 'play'); hydrate(b);
  if (S.playing) playLoop(); else requestPreview();
}
function stopPlay() { if (S.playing) togglePlay(); }

function syncStage() {
  const st = $('#stage'), i = S.src?.info;
  st.classList.toggle('checker', S.settings.bg === 'transparent');
  if (i && innerWidth < 900) st.style.aspectRatio = `${Math.max(.6, Math.min(1.9, i.width / i.height))}`;
  else st.style.aspectRatio = '';
}

function compare(on) {
  const o = $('#orig'), b = $('#compare');
  b.classList.toggle('on', on);
  if (!on || !S.frame) { o.hidden = true; $('#pv').hidden = false; return; }
  haptic.tap();
  const bmp = S.frame.bmp;
  o.width = bmp.width; o.height = bmp.height;
  o.getContext('2d').drawImage(bmp, 0, 0);
  o.hidden = false; $('#pv').hidden = true;
}

function paintRange(r) { r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%'); }

/* ============================================================ tabs */
function selectTab(tab, instant) {
  S.tab = tab;
  const btns = $$('.dock-btn'), b = btns.find(x => x.dataset.tab === tab);
  btns.forEach(x => x.classList.toggle('on', x === b));
  const th = $('#dockThumb');
  if (instant) th.style.transition = 'none';
  th.style.width = b.offsetWidth + 'px';
  th.style.transform = `translateX(${b.offsetLeft - 4}px)`;
  if (instant) requestAnimationFrame(() => (th.style.transition = ''));
  renderPanel(); $('#panel').scrollTop = 0;
}
addEventListener('resize', () => { if (!$('#editor').hidden) { selectTab(S.tab, true); syncStage(); } });

const sec = (icon, title, body) => `<div class="sec"><div class="sec-h">${ic(icon)}${title}</div>${body}</div>`;

function renderPanel() {
  const p = $('#panel'), s = S.settings;
  let h = '';
  if (S.tab === 'style') {
    h = `<div class="cards">${Object.entries(PRESETS).map(([k, [label, ps]]) => `
      <button class="card press ${S.preset === k ? 'on' : ''}" data-act="preset" data-v="${k}">
        <div class="thumb" style="background:${ps.bg === 'transparent' ? '#000' : (ps.bg || '#000')}"><img alt="" data-thumb="${k}"></div>
        <span class="lbl">${esc(label)}</span><span class="tick">${ic('check')}</span>
      </button>`).join('')}</div>`;
  } else if (S.tab === 'mode') {
    h = `<div class="tiles">${Object.keys(MODE_UI).map(k => `
      <button class="tile press ${s.mode === k ? 'on' : ''}" data-act="mode" data-v="${k}">${ic(MODE_UI[k][0])}${MODE_UI[k][1]}</button>`).join('')}</div>`;
  } else if (S.tab === 'chars') {
    const dots = s.mode === 'braille' || s.mode === 'blocks';
    const known = Object.values(CHARSETS).some(c => c[1] === s.charset);
    h = (dots ? `<div class="note">${ic('circle-dot')}<span>${MODE_UI[s.mode][1]} draws its own dots. Pick letters to switch.</span></div>` : '') +
      `<div class="chips">${Object.entries(CHARSETS).map(([k, [label, chars]]) => {
        const smp = chars.replace(/\s/g, '');
        const show = smp.length > 12 ? smp.slice(0, 11) + '…' : smp;
        return `<button class="chip press ${!dots && s.charset === chars ? 'on' : ''}" data-act="chars" data-v="${k}" title="${esc(label)}">${esc(show)}</button>`;
      }).join('')}</div>
      <div class="field"><input id="custom" maxlength="96" placeholder="Your letters" value="${!known ? esc(s.charset.trim()) : ''}" autocomplete="off" autocapitalize="off" spellcheck="false">
      <button class="icon-btn press" data-act="custom" aria-label="Apply">${ic('check')}</button></div>`;
  } else if (S.tab === 'color') {
    const keys = Object.keys(CMODE_UI), i = keys.indexOf(s.color_mode);
    h = `<div class="sec"><div class="seg" style="grid-template-columns:repeat(${keys.length},1fr)">
          <span class="seg-thumb" style="width:calc((100% - 8px)/${keys.length});transform:translateX(${i * 100}%)"></span>
          ${keys.map(k => `<button class="press ${k === s.color_mode ? 'on' : ''}" data-act="cmode" data-v="${k}">${ic(CMODE_UI[k][0])}${CMODE_UI[k][1]}</button>`).join('')}
        </div></div>` +
      sec('droplet', s.color_mode === 'gradient' ? 'Dark' : 'Color', swatches('fg', ['original', 'rainbow'].includes(s.color_mode) ? null : s.fg)) +
      (s.color_mode === 'gradient' ? sec('sun', 'Light', swatches('fg2', s.fg2)) : '');
  } else if (S.tab === 'bg') {
    h = `<div class="sec"><div class="swatches">${BACKGROUNDS.map(([name, hex]) => hex === 'transparent'
      ? `<button class="sw checker press ${s.bg === 'transparent' ? 'on' : ''}" data-act="bg" data-v="transparent" aria-label="Transparent"></button>`
      : `<button class="sw press ${s.bg.toLowerCase() === hex ? 'on' : ''}" style="background:${hex}" data-act="bg" data-v="${hex}" aria-label="${esc(name)}"></button>`).join('')}
      ${picker('bg', BACKGROUNDS.some(b => b[1] === s.bg.toLowerCase()) ? null : s.bg)}</div></div>` +
      `<div class="switch-row">${ic('moon')}<span>Hide dark</span><button class="switch ${s.remove_bg ? 'on' : ''}" data-act="toggle" data-v="remove_bg" aria-label="Hide dark areas"></button></div>`;
  } else if (S.tab === 'tune') {
    const still = !dur();
    h = slider('ruler', 'cols', 16, 200, 2, s.cols) +
      slider('sparkles', 'glow', 0, 1.5, 0.05, s.glow) +
      slider('contrast', 'contrast', 0.4, 2.5, 0.05, s.contrast) +
      slider('sun', 'brightness', -0.5, 0.5, 0.02, s.brightness) +
      (s.mode === 'edges' ? slider('pencil-line', 'edge_sensitivity', 0, 1, 0.05, s.edge_sensitivity) : '') +
      slider('gauge', 'fps', 4, 30, 1, s.fps) +
      (still ? '' : slider('timer', 'max_seconds', 1, 30, 1, s.max_seconds)) +
      `<div class="sec" style="margin-top:14px"><div class="toggles">
        ${tog('invert', 'contrast', 'Invert')}${tog('scanlines', 'scan-line', 'CRT')}${tog('bold', 'bold', 'Bold')}
        ${['braille', 'blocks'].includes(s.mode) ? tog('dither', 'grid-3x3', 'Dither') : ''}
      </div></div>
      <button class="btn tonal wide press" data-act="reset">${ic('rotate-ccw')}<span>Reset</span></button>`;
  }
  p.innerHTML = h; hydrate(p);
  $$('input[type=range]', p).forEach(paintRange);
  if (S.tab === 'style') loadThumbs();
}

function swatches(key, sel) {
  return `<div class="swatches">${PALETTE.map(([name, hex]) =>
    `<button class="sw press ${sel && sel.toLowerCase() === hex ? 'on' : ''}" style="background:${hex}" data-act="${key}" data-v="${hex}" aria-label="${esc(name)}"></button>`).join('')}
    ${picker(key, sel && !PALETTE.some(c => c[1] === sel.toLowerCase()) ? sel : null)}</div>`;
}
function picker(key, custom) {
  return `<label class="sw pick press ${custom ? 'on' : ''}" ${custom ? `style="background:${custom}"` : ''} aria-label="Custom">
    ${custom ? '' : ic('pipette')}<input type="color" data-pick="${key}" value="${custom && custom.length === 7 ? custom : '#30d158'}"></label>`;
}
const SLIDE_FMT = {
  cols: v => v, glow: v => Math.round(v * 100) + '%', contrast: v => (+v).toFixed(2), brightness: v => (v > 0 ? '+' : '') + (+v).toFixed(2),
  edge_sensitivity: v => Math.round(v * 100) + '%', fps: v => v + 'fps', max_seconds: v => v + 's',
};
function slider(icon, key, min, max, step, val) {
  return `<div class="slider">${ic(icon)}<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-slide="${key}" aria-label="${key}">
    <output>${SLIDE_FMT[key](val)}</output></div>`;
}
function tog(key, icon, label) {
  return `<button class="tog press ${S.settings[key] ? 'on' : ''}" data-act="toggle" data-v="${key}">${ic(icon)}${label}</button>`;
}

/* preset thumbnails, rendered locally from the current frame */
let thumbRun = 0;
async function loadThumbs() {
  if (!S.frame) return;
  const run = ++thumbRun, bmp = S.frame.bmp;
  for (const img of $$('img[data-thumb]')) {
    const k = img.dataset.thumb;
    if (!S.thumbs[k]) {
      await sleep(0);
      if (run !== thumbRun || S.tab !== 'style' || S.frame?.bmp !== bmp) return;
      const st = clean({ ...applyPreset(k, S.settings), cols: 44, out_width: 300 });
      const r = new Renderer(st, S.src.info.width, S.src.info.height);
      r.calibrate(bmp);
      const out = r.render(bmp, 0);
      const blob = out.convertToBlob ? await out.convertToBlob() : await new Promise(res => out.toBlob(res));
      S.thumbs[k] = URL.createObjectURL(blob);
    }
    if (!img.isConnected) continue;
    img.onload = () => img.classList.add('ok');
    img.src = S.thumbs[k];
  }
}

/* panel events */
$('#panel').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const a = b.dataset.act, v = b.dataset.v, s = S.settings;
  haptic.tap();
  if (a === 'preset') { S.preset = v; set(applyPreset(v, s)); }
  else if (a === 'mode') set({ mode: v });
  else if (a === 'chars') set({ charset: CHARSETS[v][1], mode: ['braille', 'blocks'].includes(s.mode) ? 'ramp' : s.mode });
  else if (a === 'custom') applyCustom();
  else if (a === 'cmode') set({ color_mode: v });
  else if (a === 'fg') set({ fg: v, color_mode: ['original', 'rainbow'].includes(s.color_mode) ? 'solid' : s.color_mode });
  else if (a === 'fg2') set({ fg2: v });
  else if (a === 'bg') set({ bg: v });
  else if (a === 'toggle') set({ [v]: !s[v] });
  else if (a === 'reset') { S.preset = 'matrix'; set({ ...DEFAULTS }); toast('Reset', 'rotate-ccw'); }
});
$('#panel').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'custom') applyCustom(); });
function applyCustom() {
  const uniq = [...new Set([...$('#custom').value.replace(/\s/g, '')])].join('');
  if (!uniq) return fail('Type some letters');
  $('#custom').blur();
  set({ charset: ' ' + uniq, mode: ['braille', 'blocks'].includes(S.settings.mode) ? 'ramp' : S.settings.mode });
}
$('#panel').addEventListener('input', e => {
  const r = e.target;
  if (r.dataset.slide) {
    paintRange(r);
    r.parentElement.querySelector('output').textContent = SLIDE_FMT[r.dataset.slide](r.value);
    if (!r._snap) r._snap = JSON.stringify(S.settings);
    S.settings = { ...S.settings, [r.dataset.slide]: +r.value };
    syncStage(); requestPreview();
    if (+r.value === +r.min || +r.value === +r.max) haptic.tap();
  } else if (r.dataset.pick) {
    const k = r.dataset.pick;
    if (!r._snap) r._snap = JSON.stringify(S.settings);
    S.settings = { ...S.settings, [k]: r.value, ...(k === 'fg' && ['original', 'rainbow'].includes(S.settings.color_mode) ? { color_mode: 'solid' } : {}) };
    const lab = r.parentElement; lab.style.background = r.value; lab.classList.add('on');
    syncStage(); requestPreview();
  }
});
$('#panel').addEventListener('change', e => {
  const r = e.target;
  if (r.dataset.slide || r.dataset.pick) {
    S.hist.push(r._snap || JSON.stringify(S.settings)); S.fut = []; r._snap = null;
    saveSettings(); syncUndo(); haptic.soft();
    if (r.dataset.pick) renderPanel();
  }
});

/* ============================================================ export sheet */
const sheet = $('#sheet'), scrim = $('#scrim');
function openSheet() {
  scrim.hidden = false; sheet.hidden = false;
  requestAnimationFrame(() => { scrim.classList.add('show'); sheet.classList.add('show'); });
  haptic.soft();
}
function closeSheet() {
  scrim.classList.remove('show'); sheet.classList.remove('show');
  setTimeout(() => { if (!sheet.classList.contains('show')) { scrim.hidden = true; sheet.hidden = true; } }, 380);
}
scrim.onclick = closeSheet;
(() => {   // drag to dismiss
  let y0 = null, dy = 0;
  const g = $('#grabber');
  g.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; sheet.classList.add('drag'); g.setPointerCapture(e.pointerId); });
  g.addEventListener('pointermove', e => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sheet.style.transform = `translateY(${dy}px)`; });
  g.addEventListener('pointerup', () => {
    if (y0 == null) return;
    sheet.classList.remove('drag'); sheet.style.transform = ''; y0 = null;
    if (dy > 110) closeSheet();
  });
})();

function sheetFormats() {
  const keys = Object.keys(FORMATS).filter(k => S.avail.has(k));
  if (!keys.includes(S.fmt)) S.fmt = keys.includes('mp4') ? 'mp4' : keys[0];
  const audio = S.src.info.audio, f = FORMATS[S.fmt], transp = S.settings.bg === 'transparent';
  const body = $('#sheetBody');
  body.innerHTML = `
    <div class="sheet-head"><h2>Export</h2><button class="icon-btn press" data-x="close" aria-label="Close">${ic('x')}</button></div>
    ${GROUPS.map(([g, title]) => {
      const list = keys.filter(k => FORMATS[k][0] === g);
      if (!list.length) return '';
      return sec(GROUP_IC[g], title, `<div class="tiles">${list.map(k => {
        const [, label, ext, , icon] = FORMATS[k];
        return `<button class="tile press ${k === S.fmt ? 'on' : ''}" data-fmt="${k}">
          <span class="badges">${ALPHA.has(k) && transp ? ic('square-dashed') : ''}${SOUND.has(k) && audio ? ic('volume-2') : ''}</span>
          ${ic(icon)}<span>${esc(label)}</span><span class="ext">${k === 'sticker' ? '512·webm' : ext}</span></button>`;
      }).join('')}</div>`);
    }).join('')}
    <div class="sheet-foot">
      ${SOUND.has(S.fmt) && audio ? `<div class="switch-row">${ic(S.sound ? 'volume-2' : 'volume-x')}<span>Sound</span>
        <button class="switch ${S.sound ? 'on' : ''}" data-x="sound" aria-label="Sound"></button></div>` : ''}
      <button class="btn primary big wide press" data-x="go">${ic('download')}<span>Export ${esc(f[1])}</span></button>
    </div>`;
  hydrate(body);
}
$('#sheetBody').addEventListener('click', e => {
  const t = e.target.closest('[data-fmt],[data-x]');
  if (!t) return;
  haptic.tap();
  if (t.dataset.fmt) { S.fmt = t.dataset.fmt; localStorage.setItem('ascii.fmt', S.fmt); sheetFormats(); return; }
  const x = t.dataset.x;
  if (x === 'close') closeSheet();
  else if (x === 'sound') { S.sound = !S.sound; sheetFormats(); }
  else if (x === 'go') startExport();
  else if (x === 'cancel') S.job?.abort();
  else if (x === 'again') sheetFormats();
  else if (x === 'dl') download();
  else if (x === 'share') share();
  else if (x === 'send') sendToChat(t);
  else if (x === 'gallery') { closeSheet(); pickFile('image/*,video/*'); }
  else if (x === 'files') { closeSheet(); pickFile(''); }
  else if (x === 'chat') fromChat();
});

$('#exportBtn').onclick = async () => {
  if (!S.src) return;
  if (S.job) { openSheet(); return; }
  if (!S.avail.size) S.avail = await available(S.src.info);
  sheetFormats(); openSheet();
};

async function startExport() {
  stopPlay();
  const ctl = new AbortController(); S.job = ctl;
  const fmt = S.fmt;
  T.guard(true);
  sheetProgress(0, fmt);
  let last = 0;
  try {
    const base = (S.name.replace(/\.[^.]+$/, '') || 'ascii').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) + '_ascii';
    const res = await exportAs(fmt, {
      source: S.src, settings: clean(S.settings), sound: S.sound, signal: ctl.signal, time: S.at * dur(), baseName: base,
      onProgress: p => { const n = performance.now(); if (n - last > 120 || p >= 1) { last = n; sheetProgress(p, fmt); } },
    });
    if (S.result?.url) URL.revokeObjectURL(S.result.url);
    S.result = { ...res, fmt, url: URL.createObjectURL(res.blob), sent: false };
    haptic.ok(); sheetResult();
    if (sheet.hidden) openSheet();
    if (inTG) T.call('saveSettings', { exported: fmt }).catch(() => {});
  } catch (e) {
    fail(e); sheetFormats();
  } finally { S.job = null; T.guard(false); }
}
function sheetProgress(p, fmt) {
  const C = 2 * Math.PI * 56;
  let ring = $('#sheetBody .ring');
  if (!ring) {
    const [, label, , , icon] = FORMATS[fmt];
    $('#sheetBody').innerHTML = `<div class="progress"><div class="ring"><svg width="132" height="132">
      <circle class="bgc" cx="66" cy="66" r="56"/><circle class="fgc" cx="66" cy="66" r="56" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><b>0%</b></div>
      <span class="pill">${ic(icon)}${esc(label)}</span>
      <button class="btn danger press" data-x="cancel">${ic('x')}<span>Stop</span></button></div>`;
    hydrate($('#sheetBody')); ring = $('#sheetBody .ring');
  }
  ring.querySelector('.fgc').style.strokeDashoffset = C * (1 - p);
  ring.querySelector('b').textContent = Math.round(p * 100) + '%';
}
const INLINE_VIDEO = ['mp4', 'm4v', 'webm', 'sticker', 'mov', 'mkv'];
const INLINE_IMG = ['gif', 'webp', 'apng', 'png', 'jpg'];
const sizeStr = b => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
function sheetResult() {
  const j = S.result, [, label, , , icon] = FORMATS[j.fmt];
  let media;
  if (INLINE_VIDEO.includes(j.fmt)) media = `<video src="${j.url}" autoplay loop muted playsinline></video>`;
  else if (INLINE_IMG.includes(j.fmt)) media = `<img src="${j.url}" alt="">`;
  else if (j.fmt === 'm4a') media = `<div class="file-ico">${ic(icon)}<audio src="${j.url}" controls></audio></div>`;
  else media = `<div class="file-ico">${ic(icon)}<span>${esc(j.name)}</span></div>`;
  const canSend = inTG && !!tg.Serverless;
  const canShare = false;
  const desktop = !inTG || !['ios', 'android', 'android_x'].includes(tg.platform);
  $('#sheetBody').innerHTML = `
    <div class="sheet-head"><h2>Ready</h2><button class="icon-btn press" data-x="close" aria-label="Close">${ic('x')}</button></div>
    <div class="result">
      <div class="result-media">${media}</div>
      <div class="result-meta"><span class="pill">${ic(icon)}${esc(label)}</span><span class="pill">${sizeStr(j.blob.size)}</span>
        ${j.note ? `<span class="pill ${/Over|too|no transp/i.test(j.note) ? 'warn' : ''}">${ic(/Over|too|no transp/i.test(j.note) ? 'triangle-alert' : 'check')}${esc(j.note)}</span>` : ''}</div>
      <div class="two">
        ${canSend ? `<button class="btn primary big wide press" data-x="send">${ic('send')}<span>${j.sent ? 'Sent' : 'Send to chat'}</span></button>` : ''}
        ${desktop ? `<button class="btn ${canSend ? 'tonal' : 'primary'} big wide press" data-x="dl">${ic('download')}<span>Save</span></button>` : ''}
        ${canShare ? `<button class="btn tonal big wide press" data-x="share">${ic('share')}<span>Share</span></button>` : ''}
      </div>
      <button class="btn ghost wide press" data-x="again">${ic('layers')}<span>Other format</span></button>
    </div>`;
  if ($('#sheetBody .two').children.length < 2) $('#sheetBody .two').style.gridTemplateColumns = '1fr';
  hydrate($('#sheetBody'));
}
function download() {
  const j = S.result; if (!j) return;
  const a = document.createElement('a'); a.href = j.url; a.download = j.name; document.body.appendChild(a); a.click(); a.remove();
  haptic.ok();
}
async function share() {
  const j = S.result;
  try { await navigator.share({ files: [new File([j.blob], j.name, { type: j.blob.type })] }); } catch (e) { if (e.name !== 'AbortError') fail(e); }
}

/* Chunked upload to the bot, which posts the file into this chat. */
const CHUNK = 384 * 1024;
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
async function sendToChat(btn) {
  const j = S.result;
  if (j.blob.size > 49 * 1024 * 1024) return fail('Over 50 MB · lower length or detail');
  const span = btn.querySelector('span');
  btn.disabled = true;
  try {
    const id = Math.random().toString(36).slice(2, 12), n = Math.max(1, Math.ceil(j.blob.size / CHUNK));
    for (let i = 0; i < n; i++) {
      span.textContent = Math.round(i / n * 100) + '%';
      const data = await b64(j.blob.slice(i * CHUNK, (i + 1) * CHUNK));
      for (let a = 0; ; a++) {
        try { await T.call('putChunk', { id, i, n, data }); break; }
        catch (e) { if (a >= 2) throw e; await sleep(600 * (a + 1)); }
      }
    }
    span.textContent = '…';
    await T.call('deliver', { id, n, name: j.name, fmt: j.fmt, mime: j.blob.type });
    j.sent = true; haptic.ok(); toast('Sent to chat', 'send');
    span.textContent = 'Sent';
  } catch (e) { span.textContent = 'Send to chat'; fail(e); }
  finally { btn.disabled = false; }
}

/* ============================================================ wiring */
const pickFile = accept => { const f = $('#file'); f.accept = accept; f.click(); };
$('#pick').onclick = () => { haptic.tap(); sheetPicker(); openSheet(); };
function sheetPicker() {
  const body = $('#sheetBody');
  body.innerHTML = `
    <div class="sheet-head"><h2>Open</h2><button class="icon-btn press" data-x="close" aria-label="Close">${ic('x')}</button></div>
    <div class="tiles picker">
      <button class="tile press" data-x="gallery">${ic('image-play')}<span>Gallery</span></button>
      <button class="tile press" data-x="chat">${ic('send')}<span>Telegram</span></button>
      <button class="tile press" data-x="files">${ic('package')}<span>Files</span></button>
    </div>
    <div class="chips-static" style="margin:16px auto 4px">${['MP4', 'GIF', 'WEBM', 'TGS', 'Lottie', 'MOV', 'WebP'].map(x => `<span>${x}</span>`).join('')}</div>`;
  hydrate(body);
}
async function fromChat() {
  try { await T.call('askFile'); haptic.ok(); tg.close(); }
  catch (e) { fail(e); }
}
$('#file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
$('#sample').onclick = async () => {
  haptic.tap();
  try { openFile(new File([await (await fetch('sample.json')).blob()], 'sample.json', { type: 'application/json' }), 'Sample'); } catch (e) { fail(e); }
};
const goHome = () => { haptic.tap(); if (S.job) return toast('Exporting…', 'loader-circle'); history.replaceState(null, '', location.pathname); showStart(); };
$('#close').onclick = goHome;
$('#undo').onclick = undo; $('#redo').onclick = redo;
$('#play').onclick = togglePlay;
$$('.dock-btn').forEach(b => b.addEventListener('click', () => { if (S.tab !== b.dataset.tab) { haptic.tap(); selectTab(b.dataset.tab); } }));
$('#scrub').addEventListener('input', e => { stopPlay(); S.scrubbing = true; S.at = +e.target.value; paintRange(e.target); requestPreview(); });
$('#scrub').addEventListener('change', () => { S.scrubbing = false; S.thumbs = {}; requestPreview(); });
const cmp = $('#compare');
cmp.addEventListener('pointerdown', e => { e.preventDefault(); compare(true); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, () => compare(false)));
cmp.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !$('#editor').hidden && e.target.tagName !== 'INPUT') {
    e.preventDefault(); e.shiftKey ? redo() : undo();
  }
  if (e.key === ' ' && !$('#editor').hidden && e.target.tagName !== 'INPUT' && sheet.hidden) { e.preventDefault(); togglePlay(); }
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
T.back.on(() => { if (!sheet.hidden) closeSheet(); else goHome(); });

let dragN = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragN++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragN = 0; $('#drop').hidden = true; const f = e.dataTransfer.files[0]; if (f) openFile(f); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])][0]; if (f) openFile(f); });

/* ============================================================ boot */
function showMe(u) {
  if (!u) return;
  const me = $('#me');
  const initial = esc((u.first_name || '?')[0]);
  me.innerHTML = `${u.photo_url ? `<img src="${esc(u.photo_url)}" alt="">` : `<span class="ava">${initial}</span>`}<span>${esc(u.first_name || '')}</span>`;
  me.hidden = false;
}

async function fetchSource(token) {
  const parts = []; let meta = null;
  for (let i = 0; ; i++) {
    const r = await T.call('getSource', { token, i });
    meta = r; parts.push(Uint8Array.from(atob(r.data), c => c.charCodeAt(0)));
    if (i + 1 >= r.n) break;
  }
  return new File(parts, meta.name || 'file', { type: meta.mime || '' });
}

(async function boot() {
  hydrate();
  if (!inTG && !new URLSearchParams(location.search).has('debug')) {
    $('.start-actions').innerHTML = `<a class="btn primary big press" href="https://t.me/ascii_tg_bot" style="text-decoration:none">${ic('send')}<span>Open in Telegram</span></a>`;
    hydrate($('.start-actions')); showStart(); return;
  }
  let saved = null; try { saved = JSON.parse(localStorage.getItem(LS)); } catch {}
  S.settings = clean(saved || DEFAULTS);
  loadFonts().catch(() => {});
  showStart();
  if (inTG) {
    showMe(T.user());
    T.call('me').then(r => {
      if (r?.user) showMe({ ...T.user(), ...r.user });
      if (!saved && r?.settings) { S.settings = clean(r.settings); if (r.preset) S.preset = r.preset; }
    }).catch(() => {});
  }
  const token = T.startParam();
  if (token && inTG) {
    const btn = $('#pick'), lbl = btn.querySelector('span');
    btn.disabled = true; lbl.textContent = '…';
    try { await openFile(await fetchSource(token)); }
    catch (e) { fail(e); btn.disabled = false; lbl.textContent = 'Upload'; }
  }
})();

if (new URLSearchParams(location.search).has('debug')) window.__ascii = { S, exportAs, available, openFile };
