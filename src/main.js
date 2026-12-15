import './ui/app.css';
import { ICONS } from './ui/icons.js';
import { CHARSETS, PALETTE, BACKGROUNDS, DEFAULTS, PRESETS, applyPreset, applyLook, lookOf, randomLook, clean } from './engine/settings.js';
import { Renderer, loadFonts } from './engine/render.js';
import { SYMBOL_SETS, librarySymbols, weighted, parseLibraryJson, parseSvgSymbols, libraryJson } from './engine/symbols.js';
import { openSource } from './io/decode.js';
import { lifeSource, LIFE_STYLES } from './io/life.js';
import { FORMATS, GROUPS, ALPHA, SOUND, available, exportAs, stickerWindow } from './io/encode.js';
import * as T from './tg.js';

const { haptic, inTG, tg } = T;
const DEBUG = new URLSearchParams(location.search).has('debug');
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
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const sizeStr = b => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

let toastT;
function toast(msg, icon = 'circle-check') {
  const t = $('#toast');
  t.innerHTML = `${ic(icon)}<span>${esc(msg)}</span>`; hydrate(t);
  t.hidden = false; requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove('show'); setTimeout(() => (t.hidden = true), 300); }, 2800);
}
document.addEventListener('pointerup', e => {
  const b = e.target.closest('.press');
  if (!b) return;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
});

/* ============================================================ errors */
// Every failure becomes: a short title, what to do about it, and technical details (copyable + logged).
function friendly(e) {
  const m = String(e?.message || e || '');
  const code = e?.parameters?.code || e?.code || e?.name || 'ERROR';
  const R = (title, hint) => ({ title, hint, code, detail: `${code}: ${m}`.slice(0, 400) });
  if (/Too many/i.test(m)) return R('Slow down a little', m);
  if (/Start the bot/i.test(m)) return R('Start the bot first', 'Open the bot chat, press Start, then try again.');
  if (/Open (from|in) Telegram|initData/i.test(m)) return R('Open from Telegram', 'This app works inside Telegram only.');
  if (/Too busy/i.test(m)) return R('Too detailed for a sticker', m.replace(/^.*?·\s*/, '') || 'Lower Detail, or use a solid background.');
  if (/can't encode|not supported|Unsupported|codec/i.test(m)) return R('Not supported on this device', 'Pick another format, like WebM or GIF.');
  if (/No sound/i.test(m)) return R('No sound in this file', 'M4A saves only the sound track.');
  if (/Network|Failed to fetch|timeout|ECONN|load failed/i.test(m)) return R('Connection problem', 'Check your internet and try again.');
  if (/expired|not found/i.test(m)) return R('File expired', 'Send it to the bot again.');
  if (/Can't (read|open)|isn't a Lottie|No video track|decod/i.test(m)) return R("Can't open this file", 'Try another file: MP4, WebM, GIF, TGS or Lottie.');
  if (/Over 50 MB|too large|TOO_LARGE/i.test(m)) return R('File too large', 'Telegram bots can send up to 50 MB. Shorten the clip or lower Detail.');
  if (/refused/i.test(m)) return R('Telegram refused the file', 'Try another format.');
  if (/memory|allocation/i.test(m)) return R('Out of memory', 'Shorten the clip or lower Detail.');
  return R('Something went wrong', m.length < 120 && m ? m : 'Please try again.');
}
let reported = 0;
function logError(e, where) {
  console.error(where, e);
  if (!inTG || reported > 8) return;
  reported++;
  const f = friendly(e);
  T.call('logError', { where, code: String(f.code).slice(0, 40), message: f.detail, ua: navigator.userAgent.slice(0, 160), platform: tg?.platform || '', version: tg?.version || '' }).catch(() => {});
}
function fail(e, where = 'ui') {
  if (e?.name === 'AbortError') return;
  logError(e, where);
  const f = friendly(e);
  haptic.err(); toast(f.title + (f.hint ? ' · ' + f.hint : ''), 'triangle-alert');
}

/* ============================================================ loader */
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let spinT = null;
function loader(text, p = null) {
  const L = $('#loader');
  if (text === false) { L.hidden = true; clearInterval(spinT); spinT = null; return; }
  L.hidden = false; $('#loaderText').textContent = text;
  const bar = $('.lbar'); bar.classList.toggle('indef', p == null);
  $('#loaderBar').style.width = p == null ? '' : Math.round(p * 100) + '%';
  if (!spinT) { let k = 0; spinT = setInterval(() => { $('#spin').textContent = SPIN.slice(k % 10, k % 10 + 3).join('') || SPIN[0]; k++; }, 80); }
}

/* ============================================================ state */
const LS = 'ascii.settings.v4';
const S = {
  src: null, base: null, lifeKey: '', name: '', settings: null, preset: localStorage.getItem('ascii.preset') || 'matrix',
  at: 0, tab: 'look', knob: 'cols', ctarget: 'fg', own: false, hist: [], fut: [], fmt: localStorage.getItem('ascii.fmt') || 'tgs', sound: true,
  job: null, result: null, playing: false, scrubbing: false, avail: new Set(), frame: null, r: null, rkey: '', thumbs: {}, looks: loadLooks(),
};
const TABS = ['look', 'draw', 'color', 'tune'];
const MODE_UI = { shape: ['brain', 'Smart'], ramp: ['contrast', 'Tone'], edges: ['pencil-line', 'Outline'], braille: ['circle-dot', 'Braille'], blocks: ['grid-3x3', 'Blocks'], symbols: ['spline', 'Lines'] };
const CMODE_UI = { solid: ['droplet', 'One'], shaded: ['sun', 'Shade'], original: ['image', 'Real'], gradient: ['blend', 'Duo'], rainbow: ['rainbow', 'Rainbow'] };
const GROUP_IC = { video: 'film', tg: 'tg', image: 'image', vector: 'braces', code: 'code', audio: 'music' };

let saveT;
function saveSettings() {
  localStorage.setItem(LS, JSON.stringify(S.settings)); localStorage.setItem('ascii.preset', S.preset || '');
  if (inTG) { clearTimeout(saveT); saveT = setTimeout(() => T.call('saveSettings', { settings: S.settings, preset: S.preset }).catch(() => {}), 1500); }
}
function set(patch, { hist = true, panel = true } = {}) {
  if (hist) { S.hist.push(JSON.stringify(S.settings)); if (S.hist.length > 60) S.hist.shift(); S.fut = []; }
  S.settings = clean({ ...S.settings, ...patch });
  saveSettings(); syncUndo(); syncStage(); renderQuick();
  if (panel) renderPanel(false);
  requestPreview(); syncLife();
}
function undo() { if (!S.hist.length) return; S.fut.push(JSON.stringify(S.settings)); S.settings = JSON.parse(S.hist.pop()); after(); }
function redo() { if (!S.fut.length) return; S.hist.push(JSON.stringify(S.settings)); S.settings = JSON.parse(S.fut.pop()); after(); }
function after() { haptic.soft(); saveSettings(); syncUndo(); syncStage(); renderQuick(); renderPanel(false); requestPreview(); syncLife(); }
function syncUndo() { $('#undo').disabled = !S.hist.length; $('#redo').disabled = !S.fut.length; }

/* ============================================================ start */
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
  $('#fname').innerHTML = `<span>${esc(S.name)}</span>${ic('repeat')}`; hydrate($('#fname'));
  const still = !S.src.info.duration;
  $('#scrubRow').hidden = still;
  S.at = 0; $('#scrub').value = 0; paintRange($('#scrub')); syncTC();
  S.thumbs = {}; S.frame = null; S.r = null; S.rkey = '';
  syncStage(); syncUndo(); renderQuick(); selectTab(S.tab, true); requestPreview(); showHint();
  buildFrameCache().then(() => { if (!S.playing) requestPreview(); });
  S.avail = await available(S.src.info);
  T.back.show(true);
}

async function openFile(file, label) {
  if (!file) return;
  loader('Opening…');
  try {
    await loadFonts();
    const src = await openSource(file);
    if (!src.info.width || !src.info.height) throw new Error("Can't read this file");
    stopPlay(); S.base?.close?.();
    S.base = src; S.src = src; S.lifeKey = '';
    const lk = lifeKey(); if (lk) { S.src = lifeSource(src, lifeParams()); S.lifeKey = lk; }
     S.name = label || file.name || 'file'; S.result = null; S.job = null;
    loader(false); haptic.ok(); await showEditor();
    if (!S.playing && S.src.info.duration) setTimeout(() => { if (!S.playing && !$('#editor').hidden) togglePlay(true); }, 350);
  } catch (e) { loader(false); fail(e, 'open'); }
}

/* ============================================================ frame cache */
// The clip decoded once, in order, at a small size: scrubbing and playback read bitmaps instead of seeking.
const FC = { id: 0, fps: 24, frames: [], n: 0 };
async function buildFrameCache() {
  const id = ++FC.id, src = S.src, info = src.info;
  FC.frames.forEach(f => f?.close?.()); FC.frames = []; FC.n = 0;
  const bar = $('#cachebar');
  if (!info.duration) { bar.hidden = true; return; }
  const sec = Math.min(info.duration, 30);
  const srcFps = Math.round(info.fps || 30);
  const fps = Math.max(8, Math.min(60, srcFps, sec <= 8 ? 60 : sec <= 15 ? 30 : 24));
  const n = Math.max(1, Math.round(sec * fps));
  const px = Math.min(560 * 560 * info.height / info.width, 120e6 / 4 / n);
  const k = Math.min(1, Math.sqrt(px / (info.width * info.height)), 560 / info.width);
  const w = Math.max(2, Math.round(info.width * k)), h = Math.max(2, Math.round(info.height * k));
  Object.assign(FC, { fps, n });
  bar.hidden = false; const fill = bar.firstElementChild; fill.style.width = '0%';
  let i = 0;
  try {
    for await (const f of src.frames(fps, sec)) {
      if (id !== FC.id) return;
      FC.frames[i++] = await createImageBitmap(f, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
      if (i % 6 === 0) { fill.style.width = (i / n * 100) + '%'; await sleep(0); }
      if (i >= n) break;
    }
  } catch (e) { console.warn('frame cache stopped', e); }
  if (id === FC.id) { fill.style.width = '100%'; setTimeout(() => { if (id === FC.id) bar.hidden = true; }, 400); }
}
const cachedAt = t => FC.frames[Math.min(FC.n - 1, Math.round(t * FC.fps))] || null;
async function frameFor(t) {
  const c = cachedAt(t);
  if (c) return { t, bmp: c, shared: true };
  const f = await S.src.frameAt(t);
  return { t, bmp: await createImageBitmap(f), shared: false };
}

/* ============================================================ preview */
const dur = () => S.src?.info.duration || 0;

/* ============================================================ life: a still that moves */
const baseStill = () => !!S.base && !S.base.info.duration;
const lifeParams = () => ({ style: S.settings.life, amount: S.settings.life_amount, secs: S.settings.life_secs });
const lifeKey = () => baseStill() && S.settings.life !== 'off' ? Object.values(lifeParams()).join() : '';
async function syncLife() {
  const key = lifeKey();
  if (!S.base || S.base.info.duration || key === S.lifeKey) return;
  S.lifeKey = key;
  S.src = key ? lifeSource(S.base, lifeParams()) : S.base;
  stopPlay();
  $('#scrubRow').hidden = !dur(); syncStage();
  S.at = 0; $('#scrub').value = 0; paintRange($('#scrub')); syncTC();
  S.thumbs = {}; S.frame = null; S.r = null; S.rkey = '';
  renderPanel(false); renderQuick(); requestPreview();
  buildFrameCache().then(() => { if (!S.playing) requestPreview(); });
  S.avail = await available(S.src.info);
  if (dur() && !S.playing) togglePlay(true);
}
const clipSec = () => Math.min(dur(), S.settings.max_seconds) || 0;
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
      const r = renderer(S.frame.bmp);
      r.resetStability();                     // a still preview shows the exact frame
      draw(r.render(S.frame.bmp, t * S.settings.fps));
      if (S.tab === 'look' && !S.scrubbing) loadThumbs();
    } while (pvAgain);
  } catch (e) { fail(e, 'preview'); }
  finally { clearTimeout(slow); pvBusy = false; $('#busy').hidden = true; $('#pv').classList.remove('dim'); }
}
function previewWidth() {
  const st = $('#stage'), dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.max(360, Math.min(960, (st.clientWidth || 360) * dpr));
  return Math.round(S.playing || S.scrubbing ? Math.max(300, w * 0.55) : w);
}
function renderer(frame) {
  const ow = previewWidth(), key = JSON.stringify(S.settings) + ow;
  if (!S.r || S.rkey !== key) {
    S.r = new Renderer({ ...S.settings, out_width: ow, src_palette: S.src.info.palette }, S.src.info.width, S.src.info.height);
    S.r.calibrate(frame); S.rkey = key;
  }
  return S.r;
}
function draw(out) {
  const c = $('#pv');
  if (c.width !== out.width || c.height !== out.height) { c.width = out.width; c.height = out.height; }
  const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(out, 0, 0);
}
function syncTC() { $('#tc').textContent = dur() ? `${mmss(S.at * dur())} / ${mmss(dur())}` : ''; }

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
      if (dur()) { S.at = ft / dur(); $('#scrub').value = S.at; paintRange($('#scrub')); syncTC(); }
    } catch (e) { fail(e, 'play'); S.playing = false; }
    busy = false;
  };
  requestAnimationFrame(tick);
}
function togglePlay(quiet) {
  S.playing = !S.playing; if (!quiet) haptic.tap();
  const b = $('#play'); b.classList.toggle('on', S.playing);
  b.innerHTML = ic(S.playing ? 'pause' : 'play'); hydrate(b);
  if (S.playing) playLoop(); else requestPreview();
}
function stopPlay() { if (S.playing) togglePlay(true); }

function syncStage() {
  const st = $('#stage'), box = $('#stageBox'), wrap = box.parentElement, tr = $('#scrubRow');
  st.classList.toggle('checker', S.settings.bg === 'transparent');
  if (!S.src) return;
  const cs = getComputedStyle(wrap), W = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const H = wrap.clientHeight - (tr.hidden ? 0 : tr.offsetHeight), ar = S.src.info.width / S.src.info.height;
  if (W <= 0 || H <= 0) return;
  const w = Math.min(W, H * ar), h = Math.round(w / ar);
  st.style.width = Math.round(w) + 'px'; st.style.height = h + 'px'; box.style.height = h + 'px';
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

/* ============================================================ stage: life chip, gestures */
function renderQuick() {                                  // the one control that lives on the picture itself
  const c = $('#lifeChip'), on = baseStill();
  c.hidden = !on; if (!on) return;
  c.classList.toggle('on', S.settings.life !== 'off');
  c.querySelector('span').textContent = S.settings.life === 'off' ? 'Make it move' : LIFE_STYLES[S.settings.life];
}
$('#lifeChip').addEventListener('click', () => { haptic.tap(); set({ life: S.settings.life === 'off' ? 'sway' : 'off' }); });

/* swipe the picture to flip through looks, hold it to see the original, double-tap to play / pause */
(() => {
  const st = $('#stage'); let d = null, holdT, lastTap = 0;
  st.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    d = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, held: false };
    holdT = setTimeout(() => { if (d && !d.moved) { d.held = true; compare(true); } }, 320);
  });
  st.addEventListener('pointermove', e => {
    if (!d || d.held) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) { d.moved = true; clearTimeout(holdT); }
  });
  const end = e => {
    if (!d) return; clearTimeout(holdT);
    const dx = e.clientX - d.x, dy = e.clientY - d.y, was = d; d = null;
    if (was.held) { compare(false); return; }
    if (e.type === 'pointercancel') return;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { flip(dx < 0 ? 1 : -1); localStorage.setItem('ascii.hint', '9'); $('#hint').hidden = true; }
    else if (!was.moved) { const now = Date.now(); if (now - lastTap < 320 && dur()) { togglePlay(); lastTap = 0; } else lastTap = now; }
  };
  st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  st.addEventListener('contextmenu', e => e.preventDefault());
})();
function showHint() {
  const n = +localStorage.getItem('ascii.hint') || 0; if (n >= 3) return;
  localStorage.setItem('ascii.hint', n + 1);
  const h = $('#hint'); h.hidden = false; h.classList.remove('out'); void h.offsetWidth;
  setTimeout(() => h.classList.add('out'), 3800); setTimeout(() => { h.hidden = true; }, 4300);
}

/* ============================================================ tabs */
function selectTab(tab, instant) {
  const dir = TABS.indexOf(tab) < TABS.indexOf(S.tab) ? 'left' : '';
  S.tab = tab;
  const btns = $$('.dock-btn'), b = btns.find(x => x.dataset.tab === tab);
  btns.forEach(x => x.classList.toggle('on', x === b));
  const th = $('#dockThumb');
  if (instant) th.style.transition = 'none';
  th.style.width = b.offsetWidth + 'px';
  th.style.transform = `translateX(${b.offsetLeft}px)`;
  if (instant) requestAnimationFrame(() => (th.style.transition = ''));
  renderPanel(!instant, dir); $('#panel').scrollTop = 0;
}
addEventListener('resize', () => { if (!$('#editor').hidden) { selectTab(S.tab, true); syncStage(); } });

const sec = (icon, title, body) => `<div class="sec"><div class="sec-h">${ic(icon)}${title}</div>${body}</div>`;
const lab = (t, right = '') => `<div class="lab"><span>${t}</span>${right}</div>`;

/* one control at a time: tap a tile, get one slider. Only the controls that make sense for this file are listed. */
const KNOBS = {
  cols: ['ruler', 'Detail', 16, 200, 2], contrast: ['contrast', 'Contrast', 0.4, 2.5, 0.05], brightness: ['sun', 'Light', -0.5, 0.5, 0.02],
  glow: ['sparkles', 'Glow', 0, 1.5, 0.05], stable: ['waves', 'Smooth', 0, 1, 0.05], fps: ['gauge', 'Speed', 4, 60, 1],
  max_seconds: ['timer', 'Length', 1, 30, 1], edge_sensitivity: ['pencil-line', 'Edges', 0, 1, 0.05],
  life_amount: ['wind', 'Move', 0.1, 1, 0.05], life_secs: ['repeat', 'Loop', 2, 6, 1],
};
function knobList() {
  const s = S.settings, still = baseStill(), k = ['cols', 'contrast', 'brightness', 'glow'];
  if (s.mode === 'edges') k.push('edge_sensitivity');
  if (still) { k.push('life'); if (s.life !== 'off') k.push('life_amount', 'life_secs'); }
  else if (dur()) k.push('stable', 'fps', 'max_seconds');
  return k;
}
const knobVal = (k, v) => k === 'life' ? (S.settings.life === 'off' ? 'Off' : LIFE_STYLES[S.settings.life]) : SLIDE_UI[k](v).replace(' cols', '');
const lookKeys = () => [...S.looks.map(l => 'look:' + l.id), ...Object.keys(PRESETS)];
function pickLook(k, dir = 0) {
  if (k.startsWith('look:')) { const l = S.looks.find(x => 'look:' + x.id === k); if (!l) return; S.preset = k; set(applyLook(l.s, S.settings)); flash(l.name, dir); }
  else { S.preset = k; set(applyPreset(k, S.settings)); flash(PRESETS[k][0], dir); }
}
function flip(dir) {
  const ks = lookKeys(), i = ks.indexOf(S.preset), n = i < 0 ? (dir > 0 ? 0 : ks.length - 1) : (i + dir + ks.length) % ks.length;
  haptic.soft(); pickLook(ks[n], dir);
}
let flashT;
function flash(text, dir = 0) {
  const f = $('#flash'); f.textContent = text; f.hidden = false; f.classList.remove('in'); void f.offsetWidth;
  f.style.setProperty('--dx', dir * 18 + 'px'); f.classList.add('in');
  clearTimeout(flashT); flashT = setTimeout(() => { f.hidden = true; }, 1100);
}

function renderPanel(animate = false, dir = '') {
  const p = $('#panel'), s = S.settings;
  const keep = {}; $$('[data-keep]', p).forEach(e => { keep[e.dataset.keep] = e.scrollLeft; });
  let h = '';
  if (S.tab === 'look') {
    const card = (k, label, bg, extra = '') => `
      <div class="card-wrap"><button class="card press ${S.preset === k ? 'on' : ''}" data-act="${k.startsWith('look:') ? 'look' : 'preset'}" data-v="${k}">
        <div class="thumb" style="background:${bg === 'transparent' ? '#000' : (bg || '#000')}"><img alt="" data-thumb="${k}"></div>
        <span class="lbl">${k.startsWith('look:') ? ic('bookmark') : ''}${esc(label)}</span>
      </button>${extra}</div>`;
    h = `<div class="look-bar">
        <button class="lbtn press" data-act="surprise">${ic('dice-5')}Surprise me</button>
        <button class="lbtn press" data-act="savelook">${ic('bookmark')}Save this look</button></div>
      <div class="strip2" data-keep="look">${S.looks.map(l => card('look:' + l.id, l.name, l.s.bg,
        `<button class="card-x press" data-act="dellook" data-v="${l.id}" aria-label="Delete look">${ic('x')}</button>`)).join('')}
        ${Object.entries(PRESETS).map(([k, [label, ps]]) => card(k, label, ps.bg)).join('')}</div>`;
  } else if (S.tab === 'draw') {
    const dots = s.mode === 'braille' || s.mode === 'blocks', sym = s.mode === 'symbols', txt = s.mode === 'shape' || s.mode === 'ramp';
    const known = Object.values(CHARSETS).some(c => c[1] === s.charset);
    h = lab('Drawn with') + `<div class="modes">${Object.keys(MODE_UI).map(k => `
      <button class="mode press ${s.mode === k ? 'on' : ''}" data-act="mode" data-v="${k}">${ic(MODE_UI[k][0])}<b>${MODE_UI[k][1]}</b></button>`).join('')}</div>`;
    if (txt && S.own) {
      h += lab('Your letters') + `<div class="field"><input id="custom" maxlength="96" placeholder="Type any letters" value="${!known ? esc(s.charset.trim()) : ''}" autocomplete="off" autocapitalize="off" spellcheck="false">
        <button class="icon-btn press" data-act="custom" aria-label="Apply">${ic('check')}</button></div>`;
    } else if (txt) {
      h += lab('Letters') + `<div class="strip" data-keep="chars">${Object.entries(CHARSETS).map(([k, [label, chars]]) => {
        const smp = chars.replace(/\s/g, ''), show = smp.length > 10 ? smp.slice(0, 9) + '…' : smp;
        return `<button class="chip press ${s.charset === chars ? 'on' : ''}" data-act="chars" data-v="${k}" title="${esc(label)}">${esc(show)}</button>`;
      }).join('')}<button class="chip press own ${!known ? 'on' : ''}" data-act="own">${ic('pen-line')}Own</button></div>`;
    } else if (sym) {
      const sets = Object.entries(SYMBOL_SETS).map(([k, [label, list, prev]]) => [k, label, list, prev]);
      if (s.custom_symbols) sets.push(['custom', 'Yours', s.custom_symbols]);
      h += lab('Symbols', s.custom_symbols ? `<button class="lab-btn press" data-act="symexport">${ic('download')}Save</button>` : '') +
        `<div class="strip" data-keep="sym">${sets.map(([k, label, list, prev]) => `<button class="symset press ${s.sym_set === k ? 'on' : ''}" data-act="symset" data-v="${k}">${symPreview(list, prev)}<span>${esc(label)}</span></button>`).join('')}
        <button class="symset add press" data-act="symimport">${ic('upload')}<span>Import</span></button></div>` +
        `<div class="pair">${slider('pen-line', 'sym_stroke', 0.03, 0.3, 0.01, s.sym_stroke)}${slider('maximize', 'sym_size', 0.4, 1.2, 0.05, s.sym_size)}</div>`;
    } else if (s.mode === 'edges') {
      h += lab('Outline') + slider('pencil-line', 'edge_sensitivity', 0, 1, 0.05, s.edge_sensitivity);
    } else if (dots) {
      h += lab(MODE_UI[s.mode][1]) + `<div class="strip"><button class="chip press ${s.dither ? 'on' : ''}" data-act="toggle" data-v="dither">${ic('grid-3x3')}Dither</button>
        <span class="hint-line">Draws its own dots, no letters needed</span></div>`;
    }
  } else if (S.tab === 'color') {
    const keys = Object.keys(CMODE_UI), i = keys.indexOf(s.color_mode), duo = s.color_mode === 'gradient';
    const tgt = duo && S.ctarget === 'fg2' ? 'fg2' : 'fg', cur = (s[tgt] || '').toLowerCase();
    const own = s.color_mode === 'original' || s.color_mode === 'rainbow';
    h = `<div class="seg" style="grid-template-columns:repeat(${keys.length},1fr)">
          <span class="seg-thumb" style="width:calc((100% - 8px)/${keys.length});transform:translateX(${i * 100}%)"></span>
          ${keys.map(k => `<button class="press ${k === s.color_mode ? 'on' : ''}" data-act="cmode" data-v="${k}">${ic(CMODE_UI[k][0])}${CMODE_UI[k][1]}</button>`).join('')}</div>` +
      lab('Ink', duo ? `<span class="mini-seg"><button class="press ${tgt === 'fg' ? 'on' : ''}" data-act="ctarget" data-v="fg">From</button><button class="press ${tgt === 'fg2' ? 'on' : ''}" data-act="ctarget" data-v="fg2">To</button></span>` : '') +
      (own ? `<div class="hint-row">${ic(s.color_mode === 'rainbow' ? 'rainbow' : 'image')}<span>${s.color_mode === 'rainbow' ? 'Colours cycle across the picture' : 'Uses the picture’s own colours'}</span></div>`
        : `<div class="strip swr" data-keep="ink">${PALETTE.map(([n, hex]) => `<button class="sw press ${cur === hex ? 'on' : ''}" style="background:${hex}" data-act="${tgt}" data-v="${hex}" aria-label="${esc(n)}"></button>`).join('')}${picker(tgt, PALETTE.some(x => x[1] === cur) ? null : s[tgt])}</div>`) +
      lab('Paper', `<button class="lab-btn press ${s.remove_bg ? 'on' : ''}" data-act="toggle" data-v="remove_bg">${ic('moon')}Hide dark</button>`) +
      `<div class="strip swr">${BACKGROUNDS.map(([name, hex]) => hex === 'transparent'
        ? `<button class="sw checker press ${s.bg === 'transparent' ? 'on' : ''}" data-act="bg" data-v="transparent" aria-label="Transparent"></button>`
        : `<button class="sw press ${s.bg.toLowerCase() === hex ? 'on' : ''}" style="background:${hex}" data-act="bg" data-v="${hex}" aria-label="${esc(name)}"></button>`).join('')}
        ${picker('bg', BACKGROUNDS.some(b => b[1] === s.bg.toLowerCase()) ? null : s.bg)}</div>`;
  } else if (S.tab === 'tune') {
    const ks = knobList(); if (!ks.includes(S.knob)) S.knob = ks[0];
    const k = S.knob, d = KNOBS[k];
    h = `<div class="knobs">${ks.map(x => `<button class="knob press ${x === k ? 'on' : ''}" data-act="knob" data-v="${x}" data-knob="${x}">
        ${ic(x === 'life' ? 'wind' : KNOBS[x][0])}<b>${x === 'life' ? 'Life' : KNOBS[x][1]}</b><em class="kv">${knobVal(x, s[x])}</em></button>`).join('')}</div>`;
    if (k === 'life') {
      h += `<div class="dial"><div class="strip" style="padding:0">${['off', ...Object.keys(LIFE_STYLES)].map(x =>
        `<button class="chip press ${s.life === x ? 'on' : ''}" data-act="life" data-v="${x}">${x === 'off' ? 'Still' : LIFE_STYLES[x]}</button>`).join('')}</div>
        <div class="hint-line">Turns the photo into a loop that repeats with no seam</div></div>`;
    } else {
      const val = s[k], def = DEFAULTS[k], dirty = def !== undefined && Math.abs(val - def) > 1e-6;
      h += `<div class="dial" data-dial><div class="dial-r"><button class="step press" data-act="nudge" data-v="-1" aria-label="Less">${ic('minus')}</button>
          <input type="range" min="${d[2]}" max="${d[3]}" step="${d[4]}" value="${val}" data-slide="${k}" aria-label="${d[1]}">
          <button class="step press" data-act="nudge" data-v="1" aria-label="More">${ic('plus')}</button><output>${SLIDE_UI[k](val)}</output>
          <button class="lab-btn press ${dirty ? '' : 'off'}" data-act="knobreset" aria-label="Reset">${ic('rotate-ccw')}</button></div></div>`;
    }
    h += `<div class="flags">${tog('invert', 'contrast', 'Invert')}${tog('scanlines', 'scan-line', 'CRT')}${tog('bold', 'bold', 'Bold')}
        <button class="tog press" data-act="reset" aria-label="Reset all">${ic('rotate-ccw')}Reset</button></div>`;
  }
  p.innerHTML = `<div class="pane ${animate ? dir : ''}" ${animate ? '' : 'style="animation:none"'}>${h}</div>`; hydrate(p);
  $$('input[type=range]', p).forEach(paintRange);
  $$('[data-keep]', p).forEach(e => { e.scrollLeft = keep[e.dataset.keep] ?? 0; });
  if (S.tab === 'look') { const on = $('.card.on', p), sc = $('.strip2', p); if (on && sc && !keep.look) sc.scrollLeft = Math.max(0, on.parentElement.offsetLeft - 12); loadThumbs(); }
}
function symPreview(list, idx) {
  const pick = idx ? idx.map(i => list[i]) : list.length <= 5 ? list : [0, 0.25, 0.5, 0.75, 1].map(f => list[Math.round(f * (list.length - 1))]);
  const body = pick.map((sym, i) => sym.paths.map(p => {
    const v = p.closed ? [...p.vertices, p.vertices[0]] : p.vertices;
    return `<polyline points="${v.map(([x, y]) => `${(i * 2.4 + 1.2 + x * 0.9).toFixed(2)},${(1.2 + y * 0.9).toFixed(2)}`).join(' ')}"/>`;
  }).join('')).join('');
  return `<svg viewBox="0 0 ${pick.length * 2.4} 2.4" fill="none" stroke="currentColor" stroke-width="0.17" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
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
const SLIDE_UI = {
  cols: v => v + ' cols', glow: v => Math.round(v * 100) + '%', contrast: v => (+v).toFixed(2), brightness: v => (v > 0 ? '+' : '') + (+v).toFixed(2),
  edge_sensitivity: v => Math.round(v * 100) + '%', fps: v => v + ' fps', max_seconds: v => v + ' s', stable: v => Math.round(v * 100) + '%', life_amount: v => Math.round(v * 100) + '%', life_secs: v => v + ' s',
  sym_stroke: v => Math.round(v * 100) + '%', sym_size: v => Math.round(v * 100) + '%',
};
function slider(icon, key, min, max, step, val) {
  return `<div class="slider">${ic(icon)}<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-slide="${key}" aria-label="${key}">
    <output>${SLIDE_UI[key](val)}</output></div>`;
}
function tog(key, icon, label) {
  return `<button class="tog press ${S.settings[key] ? 'on' : ''}" data-act="toggle" data-v="${key}">${ic(icon)}${label}</button>`;
}

function loadLooks() { try { const a = JSON.parse(localStorage.getItem('ascii.looks') || '[]'); return Array.isArray(a) ? a.filter(l => l && l.id && l.s).slice(0, 24) : []; } catch { return []; } }
function saveLooks() { try { localStorage.setItem('ascii.looks', JSON.stringify(S.looks)); } catch { toast('Could not save', 'triangle-alert'); } }

let thumbRun = 0;
async function loadThumbs() {
  if (!S.frame) return;
  const run = ++thumbRun, bmp = S.frame.bmp;
  for (const img of $$('img[data-thumb]')) {
    const k = img.dataset.thumb;
    if (!S.thumbs[k]) {
      await sleep(0);
      if (run !== thumbRun || S.tab !== 'look' || S.frame?.bmp !== bmp) return;
      const look = k.startsWith('look:') ? S.looks.find(l => 'look:' + l.id === k) : null;
      if (k.startsWith('look:') && !look) continue;
      const st = { ...clean({ ...(look ? applyLook(look.s, S.settings) : applyPreset(k, S.settings)), cols: 44, out_width: 300 }), src_palette: S.src.info.palette };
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

$('#panel').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const a = b.dataset.act, v = b.dataset.v, s = S.settings;
  haptic.tap();
  if (a === 'preset' || a === 'look') pickLook(v);
  else if (a === 'own') { S.own = true; renderPanel(false); $('#custom')?.focus(); }
  else if (a === 'ctarget') { S.ctarget = v; renderPanel(false); }
  else if (a === 'knob') { S.knob = v; renderPanel(false); }
  else if (a === 'knobreset') { const k = S.knob; if (DEFAULTS[k] !== undefined) set({ [k]: DEFAULTS[k] }); }
  else if (a === 'nudge') { const k = S.knob, d = KNOBS[k]; if (d) set({ [k]: Math.max(d[2], Math.min(d[3], +(s[k] + (+v) * d[4]).toFixed(3))) }); }
  else if (a === 'surprise') { S.preset = ''; set(randomLook(s)); }
  else if (a === 'savelook') {
    if (S.looks.length >= 24) return toast('Delete a look first', 'triangle-alert');
    const id = Date.now().toString(36); S.looks.unshift({ id, name: 'Look ' + (S.looks.length + 1), s: lookOf(s) });
    delete S.looks.at(0).s.src_palette; saveLooks(); S.preset = 'look:' + id; renderPanel(); toast('Look saved', 'bookmark');
  }
  else if (a === 'dellook') { S.looks = S.looks.filter(l => l.id !== v); delete S.thumbs['look:' + v]; saveLooks(); renderPanel(); toast('Look removed', 'x'); }
  else if (a === 'mode') { S.own = false; set({ mode: v }); }
  else if (a === 'chars') S.own = false, set({ charset: CHARSETS[v][1], mode: ['braille', 'blocks', 'symbols'].includes(s.mode) ? 'ramp' : s.mode });
  else if (a === 'symset') set({ sym_set: v, mode: 'symbols' });
  else if (a === 'symimport') $('#libfile').click();
  else if (a === 'symexport') exportLibrary();
  else if (a === 'custom') { applyCustom(); S.own = false; }
  else if (a === 'cmode') set({ color_mode: v });
  else if (a === 'fg') set({ fg: v, color_mode: ['original', 'rainbow'].includes(s.color_mode) ? 'solid' : s.color_mode });
  else if (a === 'fg2') set({ fg2: v });
  else if (a === 'bg') set({ bg: v });
  else if (a === 'toggle') set({ [v]: !s[v] });
  else if (a === 'life') set({ life: v });
  else if (a === 'reset') { S.preset = 'matrix'; set({ ...DEFAULTS }); toast('Reset', 'rotate-ccw'); }
});
$('#panel').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'custom') applyCustom(); });
function applyCustom() {
  const uniq = [...new Set([...$('#custom').value.replace(/\s/g, '')])].join('');
  if (!uniq) return toast('Type some letters', 'type');
  $('#custom').blur();
  set({ charset: ' ' + uniq, mode: ['braille', 'blocks', 'symbols'].includes(S.settings.mode) ? 'ramp' : S.settings.mode });
}
$('#panel').addEventListener('input', e => {
  const r = e.target;
  if (r.dataset.slide) {
    paintRange(r);
    const key = r.dataset.slide, txt = SLIDE_UI[key](r.value);
    r.closest('.dial, .slider').querySelector('output').textContent = txt;
    const kv = $(`.knob[data-knob="${key}"] .kv`); if (kv) kv.textContent = knobVal(key, +r.value);
    r.closest('.dial')?.querySelector('.lab-btn')?.classList.remove('off');
    if (!r._snap) r._snap = JSON.stringify(S.settings);
    S.settings = { ...S.settings, [r.dataset.slide]: +r.value };
    syncStage(); requestPreview();
    if (+r.value === +r.min || +r.value === +r.max) haptic.tap();
  } else if (r.dataset.pick) {
    const k = r.dataset.pick;
    if (!r._snap) r._snap = JSON.stringify(S.settings);
    S.settings = { ...S.settings, [k]: r.value };
    const lab = r.parentElement; lab.style.background = r.value; lab.classList.add('on');
    syncStage(); requestPreview();
  }
});
$('#panel').addEventListener('change', e => {
  const r = e.target;
  if (r.dataset.slide || r.dataset.pick) {
    S.hist.push(r._snap || JSON.stringify(S.settings)); S.fut = []; r._snap = null;
    saveSettings(); syncUndo(); haptic.soft(); renderQuick(); syncLife();
    if (r.dataset.pick || S.tab === 'tune') renderPanel(false);
  }
});

/* ============================================================ sheet */
const sheet = $('#sheet'), scrim = $('#scrim');
function openSheet() {
  scrim.hidden = false; sheet.hidden = false;
  requestAnimationFrame(() => { scrim.classList.add('show'); sheet.classList.add('show'); });
  haptic.soft();
}
function closeSheet() {
  scrim.classList.remove('show'); sheet.classList.remove('show');
  destroyPlayer();
  setTimeout(() => { if (!sheet.classList.contains('show')) { scrim.hidden = true; sheet.hidden = true; } }, 380);
}
scrim.onclick = () => { if (!S.job) closeSheet(); };
(() => {
  let y0 = null, dy = 0;
  const g = $('#grabber');
  g.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; sheet.classList.add('drag'); g.setPointerCapture(e.pointerId); });
  g.addEventListener('pointermove', e => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sheet.style.transform = `translateY(${dy}px)`; });
  g.addEventListener('pointerup', () => {
    if (y0 == null) return;
    sheet.classList.remove('drag'); sheet.style.transform = ''; y0 = null;
    if (dy > 110 && !S.job) closeSheet();
  });
})();

/* ---- open: a liquid-glass fan that blooms out of whatever you tapped */
const SOURCES = [
  ['gallery', 'images', 'Gallery', '#ff9f0a'],
  ['files', 'folder-open', 'Files', '#64d2ff'],
  ['sticker', 'sticker', 'Sticker', '#2aabee'],
];
const fan = $('#fan');
fan.innerHTML = `<div class="fan-scrim" data-src="close"></div>
  ${SOURCES.map(([k, icon, label, col], i) => `<button class="fan-item" data-src="${k}" style="--c:${col};--i:${i}" aria-label="${label}">
    <span class="bub">${ic(icon)}</span><b>${label}</b></button>`).join('')}
  <button class="fan-core" data-src="close" aria-label="Close">${ic('plus')}</button>
  <div class="fan-note" hidden><span class="bub big">${ic('tg')}</span><b>Send it to the bot</b><span class="arrow">↓</span></div>`;
hydrate(fan);
function openFan(from) {
  if (!fan.hidden) return closeFan();
  stopPlay();
  const r = from.getBoundingClientRect(), R = Math.min(118, innerWidth / 3.4);
  const x = Math.max(R + 34, Math.min(innerWidth - R - 34, r.left + r.width / 2)), y = Math.max(76, Math.min(innerHeight - 76, r.top + r.height / 2));
  const up = y > innerHeight / 2;
  fan.style.setProperty('--x', x + 'px'); fan.style.setProperty('--y', y + 'px');
  $$('.fan-item', fan).forEach((el, i) => {
    const deg = (up ? -150 : 150) + i * (up ? 60 : -60), rad = deg * Math.PI / 180;
    el.style.setProperty('--dx', Math.round(Math.cos(rad) * R) + 'px');
    el.style.setProperty('--dy', Math.round(Math.sin(rad) * R) + 'px');
  });
  fan.classList.toggle('down', !up);
  $('.fan-core', fan).style.setProperty('--s', (Math.min(r.width, r.height) / 64).toFixed(2));
  $('.fan-note', fan).hidden = true; fan.classList.remove('note');
  fan.hidden = false; void fan.offsetWidth; fan.classList.add('open');
  haptic.soft(); T.back.show(true);
}
function closeFan() {
  if (fan.hidden) return;
  fan.classList.remove('open');
  setTimeout(() => { if (!fan.classList.contains('open')) fan.hidden = true; }, 420);
  T.back.show(!$('#editor').hidden);
}
const pickFile = accept => { const f = $('#file'); f.accept = accept; f.click(); };
async function fromChat() {
  fan.classList.add('note'); $('.fan-note', fan).hidden = false;
  if (!inTG) { setTimeout(closeFan, 1600); return; }
  try { await T.call('askFile'); haptic.ok(); setTimeout(() => tg.close(), 1300); }
  catch (e) { closeFan(); fail(e, 'askFile'); }
}
fan.addEventListener('click', e => {
  const b = e.target.closest('[data-src]'); if (!b) return;
  const k = b.dataset.src;
  if (k === 'close') { haptic.tap(); return closeFan(); }
  haptic.tap();
  b.classList.add('chosen');
  setTimeout(() => b.classList.remove('chosen'), 500);
  if (k === 'gallery') { closeFan(); pickFile('image/*,video/*'); }
  else if (k === 'files') { closeFan(); pickFile(''); }
  else if (k === 'sticker') fromChat();
});

/* ---- export: format grid with what you'll get */
function exportFacts(fmt) {
  const s = S.settings, info = S.src.info, transp = s.bg === 'transparent';
  const facts = [];
  if (fmt === 'tgs' || fmt === 'sticker') {
    const w = stickerWindow(info, S.at * dur());
    facts.push(['maximize', '512 px'], ['timer', w.trimmed ? `3 s from ${mmss(w.start)}` : `${w.sec.toFixed(1)} s`],
      ['package', fmt === 'tgs' ? '≤ 64 KB · auto-fit' : '≤ 256 KB · auto-fit']);
    if (fmt === 'tgs') facts.push(['palette', s.color_mode === 'solid' ? 'One colour' : 'Up to 14 colours']);
    else facts.push([transp ? 'square-dashed' : 'square', transp ? 'Transparent' : 'Solid background']);
    if (w.trimmed) facts.push(['info', 'Move the timeline to pick the 3 s']);
  } else {
    let r; try { r = new Renderer(s, info.width, info.height); } catch {}
    const sec = info.duration ? Math.min(info.duration, s.max_seconds) : 0;
    if (r && !['txt', 'html', 'lottie', 'dotlottie', 'm4a'].includes(fmt)) {
      const k = fmt === 'gif' ? Math.min(1, 560 / r.width) : fmt === 'webp' ? Math.min(1, 640 / r.width) : fmt === 'apng' ? Math.min(1, 560 / r.width) : 1;
      facts.push(['maximize', `${Math.round(r.width * k)}×${Math.round(r.height * k)}`]);
    }
    if (sec && !['png', 'jpg'].includes(fmt)) facts.push(['gauge', `${fmt === 'gif' ? Math.min(15, s.fps) : s.fps} fps`], ['timer', `${sec.toFixed(1)} s`]);
    if (SOUND.has(fmt) && info.audio) facts.push([S.sound ? 'volume-2' : 'volume-x', S.sound ? 'Sound' : 'Muted']);
    if (ALPHA.has(fmt) && transp) facts.push(['square-dashed', 'Transparent']);
    if (!ALPHA.has(fmt) && transp) facts.push(['info', 'No transparency · black bg']);
  }
  return facts;
}
function sheetFormats() {
  destroyPlayer();
  const keys = Object.keys(FORMATS).filter(k => S.avail.has(k));
  if (!keys.includes(S.fmt)) S.fmt = keys.includes('tgs') ? 'tgs' : keys[0];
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
      <div class="fmt-info">${exportFacts(S.fmt).map(([i, t]) => `<span class="pill">${ic(i)}${esc(t)}</span>`).join('')}</div>
      ${SOUND.has(S.fmt) && audio ? `<div class="switch-row">${ic(S.sound ? 'volume-2' : 'volume-x')}<span>Sound</span>
        <button class="switch ${S.sound ? 'on' : ''}" data-x="sound" aria-label="Sound"></button></div>` : ''}
      <div class="two">
        <button class="btn tonal big wide press" data-x="preview">${ic('eye')}<span>Preview</span></button>
        <button class="btn primary big wide press" data-x="${inTG ? 'gosend' : 'go'}">${ic(inTG ? 'tg' : 'download')}<span>${inTG ? 'Send to chat' : 'Export'}</span></button>
      </div>
    </div>`;
  hydrate(body);
  body.querySelector('.tile.on')?.scrollIntoView({ block: 'nearest' });
}

$('#sheetBody').addEventListener('click', e => {
  const t = e.target.closest('[data-fmt],[data-x]');
  if (!t) return;
  haptic.tap();
  if (t.dataset.fmt) { S.fmt = t.dataset.fmt; localStorage.setItem('ascii.fmt', S.fmt); sheetFormats(); return; }
  const x = t.dataset.x;
  if (x === 'close') { if (!S.job) closeSheet(); }
  else if (x === 'sound') { S.sound = !S.sound; sheetFormats(); }
  else if (x === 'preview') runExport({ send: false });
  else if (x === 'gosend') runExport({ send: true });
  else if (x === 'go') runExport({ send: false });
  else if (x === 'cancel') S.job?.abort();
  else if (x === 'again') sheetFormats();
  else if (x === 'adjust') closeSheet();
  else if (x === 'dl') download();
  else if (x === 'send') sendResult();
  else if (x === 'copy') { navigator.clipboard?.writeText(t.dataset.detail || '').then(() => toast('Copied', 'check'), () => {}); }
  else if (x === 'retry') S.retry?.();
  else if (x === 'done') closeSheet();
});

$('#exportBtn').onclick = async () => {
  if (!S.src) return;
  haptic.tap();
  if (S.job) { openSheet(); return; }
  if (!S.avail.size) S.avail = await available(S.src.info);
  sheetFormats(); openSheet();
};

/* ---- progress with phases */
function sheetProgress(p, phase, sub = '') {
  const C = 2 * Math.PI * 56;
  let ring = $('#sheetBody .ring');
  if (!ring) {
    const [, label, , , icon] = FORMATS[S.jobFmt];
    $('#sheetBody').innerHTML = `<div class="progress"><div class="ring"><svg width="132" height="132">
      <circle class="bgc" cx="66" cy="66" r="56"/><circle class="fgc" cx="66" cy="66" r="56" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><b>0%</b></div>
      <div class="phase"></div>
      <span class="pill">${ic(icon)}${esc(label)}</span>
      <button class="btn danger press" data-x="cancel">${ic('x')}<span>Stop</span></button></div>`;
    hydrate($('#sheetBody')); ring = $('#sheetBody .ring');
  }
  ring.querySelector('.fgc').style.strokeDashoffset = C * (1 - p);
  ring.querySelector('b').textContent = Math.round(p * 100) + '%';
  $('#sheetBody .phase').innerHTML = `${esc(phase)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
}
function sheetError(e, retry) {
  const f = friendly(e);
  S.retry = retry;
  $('#sheetBody').innerHTML = `
    <div class="sheet-head"><h2></h2><button class="icon-btn press" data-x="close" aria-label="Close">${ic('x')}</button></div>
    <div class="err-card"><div class="ico">${ic('triangle-alert')}</div><h3>${esc(f.title)}</h3><p>${esc(f.hint)}</p><code>${esc(f.detail)}</code></div>
    <div class="sheet-foot"><div class="two">
      <button class="btn tonal big wide press" data-x="copy" data-detail="${esc(f.detail)}">${ic('layers')}<span>Copy details</span></button>
      <button class="btn primary big wide press" data-x="${retry ? 'retry' : 'again'}">${ic('rotate-ccw')}<span>${retry ? 'Try again' : 'Back'}</span></button>
    </div><button class="btn ghost wide press" data-x="again">${ic('layers')}<span>Other format</span></button></div>`;
  hydrate($('#sheetBody'));
}

async function runExport({ send }) {
  stopPlay();
  const ctl = new AbortController(); S.job = ctl;
  const fmt = S.fmt; S.jobFmt = fmt;
  T.guard(true);
  const phaseOf = p => (fmt === 'tgs' ? (p < 0.9 ? ['Fitting 64 KB', 'Finding the most detail that fits'] : ['Packing']) :
    fmt === 'sticker' ? ['Fitting 256 KB', 'Best quality under Telegram’s limit'] : ['Rendering', `${FORMATS[fmt][1]}`]);
  sheetProgress(0, ...phaseOf(0));
  let last = 0;
  const span = send ? 0.82 : 1;
  try {
    const base = (S.name.replace(/\.[^.]+$/, '') || 'ascii').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) + '_ascii';
    const res = await exportAs(fmt, {
      source: S.src, settings: clean(S.settings), sound: S.sound, signal: ctl.signal, time: S.at * dur(), baseName: base,
      onProgress: p => { const n = performance.now(); if (n - last > 100 || p >= 1) { last = n; sheetProgress(p * span, ...phaseOf(p)); } },
    });
    if (S.result?.url) URL.revokeObjectURL(S.result.url);
    S.result = { ...res, fmt, url: URL.createObjectURL(res.blob), sent: false };
    if (inTG) T.call('saveSettings', { exported: fmt }).catch(() => {});
    if (send) await sendResult(true);
    else { haptic.ok(); sheetResult(); }
  } catch (e) {
    if (e?.name === 'AbortError') { toast('Stopped', 'x'); sheetFormats(); }
    else { logError(e, 'export:' + fmt); haptic.err(); sheetError(e, () => runExport({ send })); }
  } finally { S.job = null; T.guard(false); }
}

/* ---- result: exactly what you'll get */
let player = null;
function destroyPlayer() { try { player?.destroy(); } catch {} player = null; }
const INLINE_VIDEO = ['mp4', 'm4v', 'webm', 'sticker', 'mov', 'mkv'];
const INLINE_IMG = ['gif', 'webp', 'apng', 'png', 'jpg'];
async function sheetResult() {
  destroyPlayer();
  const j = S.result, [, label, , , icon] = FORMATS[j.fmt], m = j.meta || {};
  const transp = S.settings.bg === 'transparent' || j.fmt === 'tgs';
  let media;
  if (INLINE_VIDEO.includes(j.fmt)) media = `<video src="${j.url}" autoplay loop muted playsinline></video>`;
  else if (INLINE_IMG.includes(j.fmt)) media = `<img src="${j.url}" alt="">`;
  else if (j.fmt === 'm4a') media = `<div class="file-ico">${ic(icon)}<audio src="${j.url}" controls></audio></div>`;
  else if (j.fmt === 'tgs' || j.fmt === 'lottie') media = `<div class="lottie-box" id="lbox"></div>`;
  else media = `<div class="file-ico">${ic(icon)}<span>${esc(j.name)}</span></div>`;
  const pills = [`<span class="pill">${ic(icon)}${esc(label)}</span>`];
  if (m.limitKb) pills.push(`<span class="pill ok">${ic('circle-check')}${sizeStr(j.blob.size)} / ${m.limitKb} KB</span>`);
  else pills.push(`<span class="pill">${sizeStr(j.blob.size)}</span>`);
  if (m.cols) pills.push(`<span class="pill">${ic('ruler')}${m.cols}×${m.rows}</span>`);
  if (m.fps) pills.push(`<span class="pill">${ic('gauge')}${m.fps} fps</span>`);
  if (m.sec) pills.push(`<span class="pill">${ic('timer')}${m.trimmed ? `${mmss(m.start)}+` : ''}${m.sec} s</span>`);
  if (!m.fps && j.note) pills.push(`<span class="pill">${esc(j.note)}</span>`);
  const desktop = !inTG || !['ios', 'android', 'android_x'].includes(tg.platform);
  $('#sheetBody').innerHTML = `
    <div class="sheet-head"><h2>${j.sent ? 'Sent ✓' : 'Preview'}</h2><button class="icon-btn press" data-x="close" aria-label="Close">${ic('x')}</button></div>
    <div class="result">
      <div class="result-media ${transp ? 'checker' : ''}">${media}</div>
      <div class="result-meta">${pills.join('')}</div>
      <div class="two">
        <button class="btn tonal big wide press" data-x="adjust">${ic('sliders-horizontal')}<span>Adjust</span></button>
        ${inTG ? `<button class="btn primary big wide press" data-x="send" ${j.sent ? 'disabled' : ''}>${ic('tg')}<span>${j.sent ? 'Sent' : 'Send to chat'}</span></button>`
               : `<button class="btn primary big wide press" data-x="dl">${ic('download')}<span>Save</span></button>`}
      </div>
      ${inTG && desktop ? `<button class="btn ghost wide press" data-x="dl">${ic('download')}<span>Save to computer</span></button>` : ''}
      <button class="btn ghost wide press" data-x="again">${ic('layers')}<span>Other format</span></button>
    </div>`;
  hydrate($('#sheetBody'));
  if (j.fmt === 'tgs' || j.fmt === 'lottie') {
    try {
      const data = m.lottie || JSON.parse(await j.blob.text());
      const { default: lottie } = await import('lottie-web/build/player/lottie_svg.js');
      const box = $('#lbox'); if (!box) return;
      const a = lottie.loadAnimation({ container: box, renderer: 'svg', loop: true, autoplay: false, animationData: JSON.parse(JSON.stringify(data)) });
      player = a;
      await new Promise(r => { if (a.isLoaded) r(); else { a.addEventListener('DOMLoaded', r); setTimeout(r, 1500); } });
      if (player !== a) return;
      a.resize(); a.goToAndPlay(0, true);
    } catch (e) { console.warn('player', e); }
  }
}
function download() {
  const j = S.result; if (!j) return;
  const a = document.createElement('a'); a.href = j.url; a.download = j.name; document.body.appendChild(a); a.click(); a.remove();
  haptic.ok();
}

/* ---- send to chat: chunked upload with live progress, then the bot posts it */
const CHUNK = 384 * 1024;
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
/** Chunked upload + bot delivery. step(fraction, phase, sub) reports progress. */
async function uploadAndDeliver(blob, name, fmt, signal, step = () => {}) {
  if (blob.size > 49 * 1024 * 1024) throw new Error('Over 50 MB');
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => (b % 36).toString(36)).join('');
  const n = Math.max(1, Math.ceil(blob.size / CHUNK));
  for (let i = 0; i < n; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    step(0.92 * i / n, 'Uploading', `${sizeStr(Math.min(blob.size, (i + 1) * CHUNK))} / ${sizeStr(blob.size)}`);
    const data = await b64(blob.slice(i * CHUNK, (i + 1) * CHUNK));
    for (let a = 0; ; a++) {
      try { await T.call('putChunk', { id, i, n, data }); break; }
      catch (e) { if (a >= 3 || e?.type === 'ENDPOINT_ERROR') throw e; await sleep(700 * (a + 1)); }
    }
  }
  step(0.96, 'Sending to chat', 'Telegram is delivering it');
  for (let a = 0; ; a++) {
    try { return await T.call('deliver', { id, n, name, fmt, mime: blob.type }); }
    catch (e) { if (a >= 6 || !/Still sending/i.test(e?.message || '')) throw e; await sleep(1500); }
  }
}
async function sendResult(inFlow = false) {
  const j = S.result;
  const own = !S.job;
  if (own) { S.job = new AbortController(); S.jobFmt = j.fmt; T.guard(true); }
  const ctl = S.job;
  try {
    const base = inFlow ? 0.82 : 0;
    const r = await uploadAndDeliver(j.blob, j.name, j.fmt, ctl.signal, (f, ph, sub) => sheetProgress(base + (1 - base) * f, ph, sub));
    sheetProgress(1, 'Sent');
    j.sent = true;
    if (r?.sticker === false) { logError(new Error('Sticker refused: ' + r.why), 'sticker'); haptic.err(); toast('Telegram refused it as a sticker · sent as a file', 'triangle-alert'); }
    else { haptic.ok(); toast('Sent to chat', 'tg'); }
    sheetResult();
  } catch (e) {
    if (e?.name === 'AbortError') { toast('Stopped', 'x'); sheetResult(); }
    else { logError(e, 'send:' + j.fmt); haptic.err(); sheetError(e, () => sendResult()); }
  } finally { if (own) { S.job = null; T.guard(false); } }
}

/* ---- line-symbol libraries: import (Grider library.json / SVG), export */
$('#libfile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const text = await f.text();
    const svg = /svg/i.test(f.type) || /\.svg$/i.test(f.name) || /^\s*(<\?xml|<svg)/i.test(text);
    const syms = svg ? parseSvgSymbols(text) : parseLibraryJson(text);
    set({ custom_symbols: syms, sym_set: 'custom', mode: 'symbols' });
    haptic.ok(); toast(`${syms.length} symbols`, 'spline');
  } catch (err) { fail(err, 'symbols'); }
};
async function exportLibrary() {
  const s = S.settings, syms = weighted(librarySymbols(s), s.sym_stroke, s.sym_size);
  const blob = new Blob([libraryJson(syms, s.sym_stroke)], { type: 'application/json' });
  if (!inTG) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'library.json'; a.click(); return; }
  try { loader('Sending…', 0); await uploadAndDeliver(blob, 'library.json', 'json', null, f => loader('Sending…', f)); loader(false); haptic.ok(); toast('Sent to chat', 'tg'); }
  catch (e) { loader(false); fail(e, 'symexport'); }
}

/* ============================================================ wiring */
$('#pick').onclick = e => openFan(e.currentTarget);
$('#fname').onclick = e => { if (S.job) return toast('Exporting…', 'loader-circle'); openFan(e.currentTarget); };
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; openFile(f); };
const goHome = () => { haptic.tap(); if (S.job) return toast('Exporting…', 'loader-circle'); showStart(); };
$('#close').onclick = goHome;
$('#undo').onclick = undo; $('#redo').onclick = redo;
$('#play').onclick = () => togglePlay();
$$('.dock-btn').forEach(b => b.addEventListener('click', () => { if (S.tab !== b.dataset.tab) { haptic.tap(); selectTab(b.dataset.tab); } }));
$('#scrub').addEventListener('input', e => { stopPlay(); S.scrubbing = true; S.at = +e.target.value; paintRange(e.target); syncTC(); requestPreview(); });
$('#scrub').addEventListener('change', () => { S.scrubbing = false; S.thumbs = {}; requestPreview(); });
const cmp = $('#compare');
cmp.addEventListener('pointerdown', e => { e.preventDefault(); compare(true); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, () => compare(false)));
cmp.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !$('#editor').hidden && e.target.tagName !== 'INPUT') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  if (e.key === ' ' && !$('#editor').hidden && e.target.tagName !== 'INPUT' && sheet.hidden) { e.preventDefault(); togglePlay(); }
  if (e.key === 'Escape') { if (!fan.hidden) closeFan(); else if (!sheet.hidden && !S.job) closeSheet(); }
});
T.back.on(() => { if (!fan.hidden) closeFan(); else if (!sheet.hidden) { if (!S.job) closeSheet(); } else goHome(); });

let dragN = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragN++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragN = 0; $('#drop').hidden = true; const f = e.dataTransfer.files[0]; if (f) openFile(f); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])][0]; if (f) openFile(f); });
addEventListener('unhandledrejection', e => logError(e.reason, 'unhandled'));
addEventListener('error', e => logError(e.error || e.message, 'window'));

/* ============================================================ boot */
function showMe(u) {
  if (!u) return;
  const me = $('#me');
  me.innerHTML = `${u.photo_url ? `<img src="${esc(u.photo_url)}" alt="">` : `<span class="ava">${esc((u.first_name || '?')[0])}</span>`}<span>${esc(u.first_name || '')}</span>`;
  me.hidden = false;
}
async function fetchSource(token) {
  const parts = []; let meta = null;
  for (let i = 0; ; i++) {
    const r = await T.call('getSource', { token, i });
    meta = r; parts.push(Uint8Array.from(atob(r.data), c => c.charCodeAt(0)));
    loader('Loading from Telegram…', (i + 1) / r.n);
    if (i + 1 >= r.n) break;
  }
  return new File(parts, meta.name || 'file', { type: meta.mime || '' });
}

(async function boot() {
  hydrate();
  if (!inTG && !DEBUG) {
    $('.start-actions').innerHTML = `<a class="btn primary big press" href="https://t.me/ascii_tg_bot" style="text-decoration:none">${ic('tg')}<span>Open in Telegram</span></a>`;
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
    loader('Loading from Telegram…', 0);
    try { await openFile(await fetchSource(token)); }
    catch (e) { loader(false); fail(e, 'getSource'); }
  }
})();

if (DEBUG) window.__ascii = { S, set, exportAs, available, openFile, Renderer, player: () => player, lottie: () => import('lottie-web/build/player/lottie_svg.js') };
