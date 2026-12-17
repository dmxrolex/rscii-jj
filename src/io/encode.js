// Every export format, encoded in the browser.
//   video   mp4 / m4v / mov / mkv / webm  (WebCodecs via mediabunny; sound kept; WebM keeps alpha)
//   image   gif (gifenc) · animated webp · apng · png/jpg still · png frames .zip
//   telegram  .tgs animated sticker (auto-fit 64 KB) · video sticker .webm (VP9, 512 px, <=256 KB)
//   vector  lottie json · dotLottie
//   code    html player · txt
//   audio   m4a (the clip's soundtrack)
import {
  Output, BufferTarget, Mp4OutputFormat, MovOutputFormat, WebMOutputFormat, MkvOutputFormat,
  CanvasSource, AudioBufferSink, AudioBufferSource, QUALITY_HIGH, QUALITY_VERY_HIGH, QUALITY_MEDIUM,
  getFirstEncodableVideoCodec, getFirstEncodableAudioCodec,
} from 'mediabunny';
import { zipSync } from 'fflate';
import { Renderer, EDGE_CHARS } from '../engine/render.js';
import { hexRgb } from '../engine/settings.js';

export const GROUPS = [
  ['video', 'Video'], ['tg', 'Telegram'], ['image', 'Image'], ['vector', 'Vector'], ['code', 'Code'], ['audio', 'Audio'],
];

// key: [group, label, ext, mime, icon]
export const FORMATS = {
  mp4:      ['video', 'MP4', 'mp4', 'video/mp4', 'film'],
  webm:     ['video', 'WebM', 'webm', 'video/webm', 'film'],
  mov:      ['video', 'MOV', 'mov', 'video/quicktime', 'film'],
  mkv:      ['video', 'MKV', 'mkv', 'video/x-matroska', 'film'],
  m4v:      ['video', 'M4V', 'm4v', 'video/x-m4v', 'film'],
  tgs:      ['tg', 'TGS', 'tgs', 'application/x-tgsticker', 'sticker'],
  sticker:  ['tg', 'Video sticker', 'webm', 'video/webm', 'sticker'],
  gif:      ['image', 'GIF', 'gif', 'image/gif', 'image'],
  webp:     ['image', 'WebP', 'webp', 'image/webp', 'image'],
  apng:     ['image', 'APNG', 'png', 'image/apng', 'image'],
  png:      ['image', 'PNG', 'png', 'image/png', 'image'],
  jpg:      ['image', 'JPG', 'jpg', 'image/jpeg', 'image'],
  frames:   ['image', 'Frames', 'zip', 'application/zip', 'layers'],
  lottie:   ['vector', 'Lottie', 'json', 'application/json', 'pen-line'],
  dotlottie:['vector', 'dotLottie', 'lottie', 'application/zip', 'pen-line'],
  html:     ['code', 'HTML', 'html', 'text/html', 'code'],
  txt:      ['code', 'TXT', 'txt', 'text/plain', 'file-text'],
  m4a:      ['audio', 'M4A', 'm4a', 'audio/mp4', 'music'],
};
export const ALPHA = new Set(['webm', 'sticker', 'tgs', 'gif', 'webp', 'apng', 'png', 'frames', 'lottie', 'dotlottie', 'html']);
export const SOUND = new Set(['mp4', 'webm', 'mov', 'mkv', 'm4v']);

const VCODECS = {
  mp4: ['avc', 'hevc', 'av1', 'vp9'], m4v: ['avc', 'hevc'], mov: ['avc', 'hevc'],
  mkv: ['avc', 'vp9', 'av1', 'vp8'], webm: ['vp9', 'vp8', 'av1'], sticker: ['vp9'],
};
const ACODECS = { mp4: ['aac', 'opus'], m4v: ['aac'], mov: ['aac'], mkv: ['aac', 'opus'], webm: ['opus', 'vorbis'], m4a: ['aac', 'opus'] };
const CONTAINER = {
  mp4: () => new Mp4OutputFormat({ fastStart: 'in-memory' }), m4v: () => new Mp4OutputFormat({ fastStart: 'in-memory' }),
  m4a: () => new Mp4OutputFormat({ fastStart: 'in-memory' }),
  mov: () => new MovOutputFormat({ fastStart: 'in-memory' }), mkv: () => new MkvOutputFormat(), webm: () => new WebMOutputFormat(),
  sticker: () => new WebMOutputFormat(),
};

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const even = v => Math.max(2, Math.round(v / 2) * 2);
const blobOf = (c, type, q) => c.convertToBlob ? c.convertToBlob({ type, quality: q }) : new Promise(r => c.toBlob(r, type, q));
const tick = () => new Promise(r => setTimeout(r, 0));

let support = null;
/** Which formats this browser can make. Returns Set of keys. */
export async function available(info) {
  if (!support) {
    support = (async () => {
      const ok = new Set(['tgs', 'gif', 'apng', 'png', 'jpg', 'frames', 'lottie', 'dotlottie', 'html', 'txt']);
      const hasWC = typeof VideoEncoder !== 'undefined';
      if (hasWC) {
        for (const k of ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'sticker']) {
          try { if (await getFirstEncodableVideoCodec(VCODECS[k], { width: 512, height: 512 })) ok.add(k); } catch {}
        }
        try { if (await getFirstEncodableAudioCodec(ACODECS.m4a)) ok.add('m4a'); } catch {}
      }
      try { const b = await blobOf(mk(2, 2), 'image/webp', 0.8); if (b?.type === 'image/webp') ok.add('webp'); } catch {}
      return ok;
    })();
  }
  const s = new Set(await support);
  if (!info?.audio) s.delete('m4a');
  return s;
}

/* ------------------------------------------------------------------ frame pump */
function plan(source, s, { fps = s.fps, seconds = s.max_seconds, video = false, start = 0 } = {}) {
  const info = source.info, still = !info.duration;
  // a still picture stays one frame, unless it moves (rainbow) or the format is a video
  if (still && !video && s.color_mode !== 'rainbow') return { fps, sec: 1 / fps, n: 1, still, start: 0 };
  start = still ? 0 : Math.max(0, Math.min(start, info.duration - 0.05));
  const sec = still ? Math.min(3, seconds) : Math.min(info.duration - start, seconds);
  return { fps, sec, n: Math.max(1, Math.round(sec * fps)), still, start };
}

/** Telegram stickers last <= 3 s: a longer clip uses the 3 s starting at the playhead. */
export const STICKER_SEC = 3;
export function stickerWindow(info, time = 0) {
  const d = info.duration || 0;
  if (d <= STICKER_SEC + 0.05) return { start: 0, sec: Math.min(STICKER_SEC, d || STICKER_SEC), trimmed: false };
  const start = Math.max(0, Math.min(time, d - STICKER_SEC));
  return { start, sec: STICKER_SEC, trimmed: true };
}

/** Yields [rendererCanvasOrNull, i, t] for every output frame. */
async function* pump(source, r, p, raster = true, signal) {
  let i = 0;
  const gen = p.still ? (async function* () { const f = await source.frameAt(0); for (let k = 0; k < p.n; k++) yield f; })()
                      : source.frames(p.fps, p.sec, p.start || 0);
  for await (const f of gen) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const t = i / p.fps;
    yield [r.render(f, t * p.fps, raster), i, t];
    if (++i >= p.n) break;
    if (i % 4 === 0) await tick();
  }
}

/** Sticker fitters render the same 3 s window several times (one per resolution they try). Decode it once,
 *  at a reduced size (cells only need a few pixels each), and serve every later pass from memory: the
 *  decode was most of the time of a TGS export (30-45 ms a frame, again for every try). */
async function memoWindow(source, fps, sec, start, signal) {
  if (!source.info.duration) return { source, close() {} };
  const { width: W, height: H } = source.info, k = Math.min(1, 480 / Math.max(W, H));
  const w = Math.max(16, Math.round(W * k)), h = Math.max(16, Math.round(H * k));
  const cache = [];
  for await (const f of source.frames(fps, sec, start)) {
    if (signal?.aborted) { cache.forEach(b => b.close?.()); throw new DOMException('Cancelled', 'AbortError'); }
    cache.push(await createImageBitmap(f, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }));
    if (cache.length >= Math.round(sec * fps)) break;
  }
  if (!cache.length) return { source, close() {} };
  const at = t => cache[Math.max(0, Math.min(cache.length - 1, Math.round((t - start) * fps)))];
  const inWin = t => t >= start - 0.5 / fps && t <= start + sec;
  const memo = {
    ...source, info: source.info,
    frameAt: t => (inWin(t) ? Promise.resolve(at(t)) : source.frameAt(t)),
    async *frames(f2, s2, st2 = 0) {
      if (!inWin(st2)) { yield* source.frames(f2, s2, st2); return; }
      const n = Math.max(1, Math.round(Math.min(s2, start + sec - st2) * f2));
      for (let i = 0; i < n; i++) yield at(st2 + i / f2);
    },
  };
  return { source: memo, close() { cache.forEach(b => b.close?.()); } };
}

async function makeRenderer(source, s, override = {}, at = null) {
  const r = new Renderer({ ...s, ...override, src_palette: source.info.palette }, source.info.width, source.info.height);
  const info = source.info;
  r.calibrate(await source.frameAt(at ?? (info.duration ? Math.min(info.duration * 0.3, 2) : 0)));
  return r;
}

/** Copy renderer output into a fixed-size frame canvas (even dims, letterboxed, flattened if needed). */
function framer(w, h, { flatten, bg }) {
  const c = mk(w, h), ctx = c.getContext('2d', { alpha: !flatten });
  return src => {
    if (flatten) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); } else ctx.clearRect(0, 0, w, h);
    const k = Math.min(w / src.width, h / src.height), dw = src.width * k, dh = src.height * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return c;
  };
}
const flatBg = s => (s.bg === 'transparent' ? '#000000' : s.bg);

/* ------------------------------------------------------------------ main entry */
/**
 * @returns {Promise<{blob: Blob, name: string, note?: string}>}
 */
export async function exportAs(fmt, { source, settings: s, sound = true, onProgress = () => {}, signal, time = 0, baseName = 'ascii' }) {
  const [, , ext, mime] = FORMATS[fmt];
  const name = `${baseName}${fmt === 'sticker' ? '_sticker' : ''}.${ext}`;
  const done = (data, note, meta = {}) => ({ blob: data instanceof Blob ? data : new Blob([data], { type: mime }), name, note, meta });
  onProgress(0);
  // A glyph field re-rolls every letter each frame: fine for video, far too busy for Telegram's sticker limits.
  // So stickers keep the letters still.
  if (s.mode === 'field' && (fmt === 'tgs' || fmt === 'sticker')) s = { ...s, shimmer: 0 };
  switch (fmt) {
    case 'mp4': case 'webm': case 'mov': case 'mkv': case 'm4v': return done(...await video(fmt, source, s, sound, onProgress, signal));
    case 'sticker': return done(...await sticker(source, s, onProgress, signal, time));
    case 'm4a': return done(await audioOnly(source, s, onProgress));
    case 'gif': return done(await gif(source, s, onProgress, signal));
    case 'webp': return done(await animWebp(source, s, onProgress, signal));
    case 'apng': return done(await apng(source, s, onProgress, signal));
    case 'frames': return done(await framesZip(source, s, onProgress, signal));
    case 'png': case 'jpg': return done(await still(source, s, fmt, time));
    case 'tgs': return done(...await tgs(source, s, onProgress, signal, time));
    case 'lottie': case 'dotlottie': return done(await lottie(fmt, source, s, onProgress, signal));
    case 'html': return done(await html(source, s, onProgress, signal));
    case 'txt': return done(await txt(source, s, onProgress, signal));
  }
  throw new Error('Unknown format');
}

/* ------------------------------------------------------------------ video */
async function feedAudio(source, s, codecList, output, p) {
  const at = source.audioTrack;
  if (!at || !source.info.audio) return null;
  const codec = await getFirstEncodableAudioCodec(codecList, { numberOfChannels: at.numberOfChannels, sampleRate: at.sampleRate }).catch(() => null);
  if (!codec) return null;
  const asrc = new AudioBufferSource({ codec, bitrate: QUALITY_HIGH });
  output.addAudioTrack(asrc);
  return async () => {
    const sink = new AudioBufferSink(at);
    for await (const { buffer, timestamp } of sink.buffers(0, p.sec)) {
      if (timestamp >= p.sec) break;
      let b = buffer;
      const keep = Math.floor((p.sec - timestamp) * b.sampleRate);
      if (keep < b.length) {   // trim the tail to the clip length
        const nb = new AudioBuffer({ length: Math.max(1, keep), numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
        for (let c = 0; c < b.numberOfChannels; c++) nb.copyToChannel(b.getChannelData(c).subarray(0, keep), c);
        b = nb;
      }
      await asrc.add(b);
    }
    asrc.close();
  };
}

async function video(fmt, source, s, sound, onProgress, signal) {
  // no size limit here: render big (longest side ~1920) so glyphs and glow stay crisp
  const ar = source.info.width / source.info.height, hiW = Math.round(ar >= 1 ? 1920 : 1920 * ar);
  const r = await makeRenderer(source, s, { out_width: Math.max(s.out_width, hiW) }), p = plan(source, s, { video: true });
  const w = even(r.width), h = even(r.height);
  const alpha = fmt === 'webm' && r.transparent;
  const codec = await getFirstEncodableVideoCodec(VCODECS[fmt], { width: w, height: h, frameRate: p.fps });
  if (!codec) throw new Error(`This browser can't encode ${FORMATS[fmt][1]}`);
  const frame = framer(w, h, { flatten: !alpha, bg: flatBg(s) });
  const first = frame(r.out);
  const output = new Output({ format: CONTAINER[fmt](), target: new BufferTarget() });
  const vsrc = new CanvasSource(first, { codec, bitrate: QUALITY_VERY_HIGH, keyFrameInterval: 2, alpha: alpha ? 'keep' : 'discard', latencyMode: 'quality' });
  output.addVideoTrack(vsrc, { frameRate: p.fps });
  const audio = sound && !p.still ? await feedAudio(source, s, ACODECS[fmt], output, p) : null;
  await output.start();
  const vjob = (async () => {
    for await (const [cv, i] of pump(source, r, p, true, signal)) {
      frame(cv);
      await vsrc.add(i / p.fps, 1 / p.fps);
      onProgress((i + 1) / p.n * 0.97);
    }
    vsrc.close();
  })();
  await Promise.all([vjob, audio?.()]);
  await output.finalize();
  const note = alpha ? null : (r.transparent && fmt !== 'webm' ? `${FORMATS[fmt][1]} has no transparency · used black` : null);
  return [output.target.buffer, note];
}

async function audioOnly(source, s, onProgress) {
  const p = plan(source, s);
  const output = new Output({ format: CONTAINER.m4a(), target: new BufferTarget() });
  const job = await feedAudio(source, s, ACODECS.m4a, output, p);
  if (!job) throw new Error('No sound in this file');
  await output.start(); await job(); await output.finalize();
  onProgress(1);
  return output.target.buffer;
}

/* Telegram video sticker: VP9 WebM, one side 512 px, <= 3 s, <= 30 fps, <= 256 KB, no audio.
   Quality-first fit:
   - glyphs are rendered at their final size (crisp text compresses far better than a downscale)
   - opaque unless the background is transparent (alpha is a second stream, ~2x the size)
   - per pass, the bitrate is searched toward the limit (VP9 overshoots on busy text, so measure)
   - if a pass can't fit, the next one calms the animation (stability, frame rate, then detail)
     instead of smearing the picture with a starved bitrate. */
export const STICKER_MAX = 256 * 1024;
async function sticker(source, s, onProgress, signal, time = 0) {
  const win = stickerWindow(source.info, time);
  const memo = await memoWindow(source, Math.min(30, Math.max(15, s.fps)), win.sec, win.start, signal);
  try { return await stickerFit(memo.source, s, onProgress, signal, win); }
  finally { memo.close(); }
}

async function stickerFit(source, s, onProgress, signal, win) {
  const XO = globalThis.__stkOpt || {};   // experiments only (debug builds of the test harness)
  const transparent = s.bg === 'transparent';
  const top = Math.min(30, Math.max(15, s.fps));
  const base = Math.max(s.stable ?? 0.35, 0.45);
  const passes = [
    { fps: top, stable: base, k: 1 },
    { fps: Math.min(top, 24), stable: Math.max(base, 0.75), k: 1 },
    { fps: Math.min(top, 20), stable: 0.9, k: 0.85 },
    { fps: 15, stable: 0.95, k: 0.7 },
    { fps: 12, stable: 1, k: 0.55 },
  ].filter((p, i, a) => i === 0 || JSON.stringify(p) !== JSON.stringify(a[i - 1]));
  const LIMIT = STICKER_MAX - 6 * 1024;
  // Letters need ~6.4 px to stay letters at 512 px. Finer than that, VP9 smears them into noise and spends
  // its bits on that noise (measured: 120 columns look mushy where 72 are crisp, at the same 225 KB).
  const ar = source.info.width / source.info.height, legible = Math.round(512 * Math.min(1, ar) / 6.4);
  let best = null, step = 0;
  const total = passes.length * 4;
  for (const pass of passes) {
    const fps = pass.fps;
    const st = { ...s, stable: pass.stable, cols: Math.max(16, Math.round(Math.min(s.cols, legible) * pass.k)) };
    const probe = new Renderer(st, source.info.width, source.info.height);
    const ow = Math.round(st.out_width * 512 / Math.max(probe.width, probe.height));
    const r = await makeRenderer(source, st, { out_width: ow }, win.start);
    const p = plan(source, st, { fps, seconds: win.sec, video: true, start: win.start });
    const sc = 512 / Math.max(r.width, r.height);
    const w = even(r.width * sc), h = even(r.height * sc);
    const frame = framer(w, h, { flatten: !transparent, bg: flatBg(s) });
    const frames = [];
    for await (const [cv, i] of pump(source, r, p, true, signal)) {
      frames.push(await createImageBitmap(frame(cv)));
      onProgress(Math.min(0.95, (step + (i + 1) / p.n * 1.2) / total));
    }
    const encode = async bitrate => {
      const c = mk(w, h), ctx = c.getContext('2d');
      const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() });
      const vsrc = new CanvasSource(c, { codec: 'vp9', bitrate: Math.max(30000, Math.round(bitrate)), keyFrameInterval: XO.kfi ?? 10, latencyMode: 'quality', alpha: transparent ? 'keep' : 'discard' });
      output.addVideoTrack(vsrc, { frameRate: fps });
      await output.start();
      for (let i = 0; i < frames.length; i++) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        ctx.clearRect(0, 0, w, h); ctx.drawImage(frames[i], 0, 0);
        await vsrc.add(i / fps, 1 / fps);
      }
      vsrc.close(); await output.finalize();
      return output.target.buffer;
    };
    if (XO.fixed) { best = { buf: await encode(XO.fixed), fps, w, h, sec: p.sec, cols: st.cols, stable: pass.stable }; frames.forEach(f => f.close()); break; }
    let bitrate = LIMIT * 8 / p.sec * (transparent ? 0.5 : 0.9), fit = null, lastSize = Infinity;
    for (let tries = 0; tries < 4; tries++) {
      step++;
      const buf = await encode(bitrate);
      onProgress(Math.min(0.97, step / total));
      if (buf.byteLength <= LIMIT) {
        if (!fit || buf.byteLength > fit.byteLength) fit = buf;
        if (buf.byteLength > LIMIT * 0.85) break;
        bitrate *= Math.min(1.7, LIMIT / buf.byteLength * 0.95);
      } else {
        // encoder is at its floor: lowering the bitrate further won't help, calm the content instead
        if (buf.byteLength > lastSize * 0.93) break;
        bitrate *= LIMIT / buf.byteLength * 0.85;
      }
      lastSize = buf.byteLength;
    }
    frames.forEach(f => f.close());
    if (fit) { best = { buf: fit, fps, w, h, sec: p.sec, cols: st.cols, stable: pass.stable }; break; }
  }
  if (!best?.buf) throw new Error('Too busy for a 256 KB sticker · lower Detail or use a solid background');
  const kb = Math.round(best.buf.byteLength / 1024);
  const meta = { w: best.w, h: best.h, fps: best.fps, sec: +best.sec.toFixed(1), kb, limitKb: 256, start: win.start, trimmed: win.trimmed, cols: best.cols, stable: best.stable, encodes: step };
  return [best.buf, `${best.w}×${best.h} · ${best.fps} fps · ${meta.sec} s · ${kb} KB`, meta];
}

/* ------------------------------------------------------------------ images */
async function gif(source, s, onProgress, signal) {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const r = await makeRenderer(source, s), p = plan(source, s, { fps: Math.min(s.fps, 15) });
  const k = Math.min(1, 560 / r.width), w = Math.round(r.width * k), h = Math.round(r.height * k);
  const frame = framer(w, h, { flatten: !r.transparent, bg: flatBg(s) });
  const enc = GIFEncoder(), delay = Math.round(1000 / p.fps);
  for await (const [cv, i] of pump(source, r, p, true, signal)) {
    const data = frame(cv).getContext('2d').getImageData(0, 0, w, h).data;
    if (r.transparent) {
      for (let o = 3; o < data.length; o += 4) data[o] = data[o] > 96 ? 255 : 0;
      const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
      const index = applyPalette(data, palette, 'rgba4444');
      const ti = palette.findIndex(c => c[3] === 0);
      enc.writeFrame(index, w, h, { palette, delay, transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: 2 });
    } else {
      const palette = quantize(data, 256);
      enc.writeFrame(applyPalette(data, palette), w, h, { palette, delay });
    }
    onProgress((i + 1) / p.n);
  }
  enc.finish();
  return enc.bytes();
}

async function renderBlobs(source, s, type, q, onProgress, signal, maxW = 960) {
  const r = await makeRenderer(source, s), p = plan(source, s);
  const k = Math.min(1, maxW / r.width), w = Math.round(r.width * k), h = Math.round(r.height * k);
  const frame = framer(w, h, { flatten: type === 'image/jpeg', bg: flatBg(s) });
  const out = [];
  for await (const [cv, i] of pump(source, r, p, true, signal)) {
    out.push(new Uint8Array(await (await blobOf(frame(cv), type, q)).arrayBuffer()));
    onProgress((i + 1) / p.n * 0.95);
  }
  return { out, w, h, p };
}

function* riffChunks(b, start) {
  const dv = new DataView(b.buffer, b.byteOffset);
  for (let o = start; o + 8 <= b.length;) {
    const id = String.fromCharCode(...b.subarray(o, o + 4)), len = dv.getUint32(o + 4, true);
    yield [id, b.subarray(o, o + 8 + len + (len & 1))];
    o += 8 + len + (len & 1);
  }
}

class Bytes {
  constructor() { this.parts = []; this.len = 0; }
  push(u) { this.parts.push(u); this.len += u.length; return this; }
  u32le(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return this.push(b); }
  u32be(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v); return this.push(b); }
  u24(v) { return this.push(new Uint8Array([v & 255, v >> 8 & 255, v >> 16 & 255])); }
  u16le(v) { return this.push(new Uint8Array([v & 255, v >> 8 & 255])); }
  u16be(v) { return this.push(new Uint8Array([v >> 8 & 255, v & 255])); }
  str(s) { return this.push(new Uint8Array([...s].map(c => c.charCodeAt(0)))); }
  bytes() { const o = new Uint8Array(this.len); let p = 0; for (const u of this.parts) { o.set(u, p); p += u.length; } return o; }
}

async function animWebp(source, s, onProgress, signal) {
  const { out, w, h, p } = await renderBlobs(source, s, 'image/webp', 0.7, onProgress, signal, 640);
  const dur = Math.round(1000 / p.fps);
  const body = new Bytes().str('WEBP');
  body.str('VP8X').u32le(10).push(new Uint8Array([0x02 | 0x10, 0, 0, 0])).u24(w - 1).u24(h - 1);
  body.str('ANIM').u32le(6).u32le(0).u16le(0);
  for (const f of out) {
    const fr = new Bytes();
    for (const [id, ch] of riffChunks(f, 12)) if (id === 'ALPH' || id === 'VP8 ' || id === 'VP8L') fr.push(ch);
    const data = fr.bytes();
    body.str('ANMF').u32le(16 + data.length).u24(0).u24(0).u24(w - 1).u24(h - 1).u24(dur).push(new Uint8Array([0x02])).push(data);
  }
  const b = body.bytes();
  return new Bytes().str('RIFF').u32le(b.length).push(b).bytes();
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u, c = 0xffffffff) => { for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return c;};
function pngChunk(type, data) {
  const td = new Bytes().str(type).push(data).bytes();
  return new Bytes().u32be(data.length).push(td).u32be((crc32(td) ^ 0xffffffff) >>> 0).bytes();
}
function* pngChunks(b) {
  const dv = new DataView(b.buffer, b.byteOffset);
  for (let o = 8; o + 8 <= b.length;) {
    const len = dv.getUint32(o), type = String.fromCharCode(...b.subarray(o + 4, o + 8));
    yield [type, b.subarray(o + 8, o + 8 + len)];
    o += 12 + len;
  }
}

async function apng(source, s, onProgress, signal) {
  const { out, w, h, p } = await renderBlobs(source, s, 'image/png', 1, onProgress, signal, 560);
  const png = new Bytes().push(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  let seq = 0;
  out.forEach((f, i) => {
    const chunks = [...pngChunks(f)];
    if (i === 0) {
      png.push(pngChunk('IHDR', chunks.find(c => c[0] === 'IHDR')[1]));
      png.push(pngChunk('acTL', new Bytes().u32be(out.length).u32be(0).bytes()));
    }
    png.push(pngChunk('fcTL', new Bytes().u32be(seq++).u32be(w).u32be(h).u32be(0).u32be(0).u16be(1).u16be(p.fps).push(new Uint8Array([0, 0])).bytes()));
    for (const [type, data] of chunks) {
      if (type !== 'IDAT') continue;
      png.push(i === 0 ? pngChunk('IDAT', data) : pngChunk('fdAT', new Bytes().u32be(seq++).push(data).bytes()));
    }
  });
  png.push(pngChunk('IEND', new Uint8Array(0)));
  return png.bytes();
}

async function framesZip(source, s, onProgress, signal) {
  const { out } = await renderBlobs(source, s, 'image/png', 1, onProgress, signal);
  const files = {};
  out.forEach((f, i) => { files[`frame_${String(i + 1).padStart(4, '0')}.png`] = [f, { level: 0 }]; });
  return zipSync(files);
}

async function still(source, s, fmt, time) {
  const r = await makeRenderer(source, s);
  const cv = r.render(await source.frameAt(Math.min(time, Math.max(0, (source.info.duration || 0) - 0.01))), time * s.fps);
  const c = framer(r.width, r.height, { flatten: fmt === 'jpg', bg: flatBg(s) })(cv);
  return blobOf(c, fmt === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
}

/* ------------------------------------------------------------------ text-based */
async function collect(source, s, override, pOpts, onProgress, signal, withColors = true) {
  const r = await makeRenderer(source, s, override, pOpts?.start || null), p = plan(source, s, pOpts);
  const chars = [], colors = [], syms = [], symMode = r.s.mode === 'symbols';
  for await (const [, i] of pump(source, r, p, false, signal)) {
    if (symMode) syms.push(Int16Array.from(r.idx));
    chars.push(r.text());
    if (withColors) colors.push(Float32Array.from(r.col));
    onProgress?.((i + 1) / p.n);
  }
  return { r, p, chars, colors, syms };
}

const usesColor = s => s.color_mode !== 'solid';

/* .tgs: 512x512, 60 fps timeline, <= 3 s, <= 64 KB gzip, plus Telegram's object-count limits.
   Search for the most detailed result that fits: more characters first, then calmer flicker, then frame rate.
   Each render is measured; the next column count is predicted from the measured growth, so a fit is
   found in a few renders instead of walking a long ladder. */
async function tgs(source, s, onProgress, signal, time = 0) {
  const { loadVectorFont } = await import('./vector.js');
  const symMode = s.mode === 'symbols';
  const font = symMode ? null : await loadVectorFont(s.bold);
  const win = stickerWindow(source.info, time);
  const still = !source.info.duration;
  const color = usesColor(s);
  const maxCols = Math.max(16, Math.min(s.cols, 72));
  const memo = await memoWindow(source, still ? 10 : Math.min(30, Math.max(10, s.fps)), win.sec, win.start, signal);
  try { return await tgsFit(memo.source, s, onProgress, signal, { win, still, color, maxCols, symMode, font }); }
  finally { memo.close(); }
}

async function tgsFit(source, s, onProgress, signal, { win, still, color, maxCols, symMode, font }) {
  const { buildLottie, buildSymbolLottie, tgsPack, TGS_MAX, TGS_BUDGET } = await import('./vector.js');
  const fpsMax = still ? 10 : Math.min(60, Math.max(10, s.fps));
  const LIMIT = TGS_MAX - 1024, trail = [], RENDER_CAP = 6;
  /* What a .tgs pays for is change: every time a cell's letter or colour changes, a new shape group.
     Measured on real clips (load = share of the tightest Telegram limit):
       debounce 1 / 3 / 4 / 5 frames at 30 fps  ->  4.6 / 1.45 / 0.83 / 0.58   (48 columns)
       30 fps + 0.13 s debounce = 0.83   vs   15 fps + the same 0.13 s = 1.14
     So the first sacrifice is flicker (merge blinks shorter than ~0.1-0.2 s, which you barely see), keeping
     30 fps and the detail; frame rate only drops as a last resort. Debounce needs no re-render, so each
     resolution is rendered once and its debounce options are cheap to try. */
  const RUNS = [[0.1, 0], [0.14, 0.25], [0.2, 0.6]];          // [seconds, score penalty]
  const levels = [{ fps: Math.min(30, fpsMax), stable: 0.6, runs: RUNS }, { fps: Math.min(15, fpsMax), stable: 0.9, runs: [[0.27, 1]] }, { fps: Math.min(10, fpsMax), stable: 1, runs: [[0.4, 1.6]] }];
  const score = (cols, pen) => Math.log(cols) * 2.2 - pen - Math.max(0, 28 - cols) * 0.12;
  let renders = 0, best = null, closest = null;

  /** Render one resolution once; spend the cheap sacrifices (debounce, colours, layout) before giving up on it.
   *  Returns the load at the strongest allowed debounce (what the column search steers by). */
  async function attempt(cols, lv) {
    renders++;
    const { chars, colors, syms, r, p } = await collect(source, s, { cols, stable: lv.stable }, { fps: lv.fps, seconds: win.sec, start: win.start }, null, signal, color);
    if (color && !symMode && s.bg !== 'transparent') dropInvisible(chars, colors, hexRgb(s.bg));
    if (!symMode && !chars.some(f => f.some(row => row.trim()))) throw new Error('Nothing visible to put in a sticker');
    const build = v => symMode
      ? buildSymbolLottie({ syms, colors: color ? colors : null, solid: hexRgb(s.fg), symbols: [null, ...r.gs.syms], cols: r.cols, rows: r.rows, fps: lv.fps, width: 512, height: 512, bg: null, outFps: 60, maxColors: v.maxColors, stroke: s.sym_stroke, size: s.sym_size })
      : buildLottie(font, { chars, colors: color ? colors : null, solid: hexRgb(s.fg), fps: lv.fps, width: 512, height: 512, bg: null, outFps: 60, ...v });
    let last = null;
    for (const [sec, pen] of symMode ? [[0, 0]] : lv.runs) {
      let v = { minRun: symMode ? 1 : Math.max(2, Math.round(lv.fps * sec)), maxColors: color ? 14 : 1, bake: false };
      let anim = build(v), pk = tgsPack(anim, LIMIT, { skipOver: 2.2 });
      const tryV = nv => { const a2 = build(nv), p2 = tgsPack(a2, LIMIT); if (p2.load < pk.load) { v = nv; anim = a2; pk = p2; } };
      const objShare = Math.max(pk.c.items / TGS_BUDGET.items, pk.c.gr / TGS_BUDGET.gr, pk.c.obj / TGS_BUDGET.obj);
      // outlines drawn in place (no group per letter) roughly halve the objects but double the bytes:
      // only worth it when the object count, not the size, is what doesn't fit
      if (pk.load > 1 && pk.load < 2.2 && !pk.estimated && !symMode && objShare > 3 * pk.bytes.length / LIMIT) tryV({ ...v, bake: true });
      if (pk.load > 1 && pk.load < 1.12 && color) tryV({ ...v, maxColors: 8 });
      if (!symMode && !pk.c.sh) throw new Error('These characters cannot be drawn in a .tgs · pick another look');
      trail.push({ cols, fps: lv.fps, stable: lv.stable, debounce: sec, load: +pk.load.toFixed(2), kb: +(pk.bytes.length / LIMIT).toFixed(2), items: pk.c.items, gr: pk.c.gr, sh: pk.c.sh, obj: pk.c.obj, ...v });
      const res = { bytes: pk.bytes, anim, cols, lv, debounce: sec, rows: r.rows, sec: +(p.n / p.fps).toFixed(1), load: pk.load, score: score(cols, pen) };
      if (!closest || pk.load < closest.load) closest = res;
      last = pk.load;
      if (pk.load <= 1) { if (!best || res.score > best.score) best = res; break; }
      // a longer debounce cuts the load by ~0.5-0.8x per step (measured): when even an optimistic
      // 0.55x per remaining step can't reach the limit, skip the rest and change the resolution instead
      const left = lv.runs.length - 1 - lv.runs.findIndex(x => x[0] === sec);
      if (pk.load * 0.55 ** left > 1) break;
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    }
    onProgress(Math.min(0.95, renders / 5));
    await tick();
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    return last;
  }
  // load grows like cols^e (e ~2..4, fitted from the renders so far); aim for ~90% of the tightest limit
  let expo = 2.6;
  const predict = (cols, load) => Math.max(8, Math.min(maxCols, 2 * Math.round(cols * (0.9 / load) ** (1 / expo) / 2)));

  for (const lv of levels) {
    // a readable fit ends the search; a sub-28-column one may lose to a calmer level with more detail
    if (renders >= RENDER_CAP || best && (best.cols >= 28 || lv !== levels[1])) break;
    let cols = lv === levels[0] ? maxCols : Math.min(maxCols, closest ? closest.cols : maxCols), lo = 0, hi = Infinity, prev = null;
    while (renders < RENDER_CAP && cols > lo && cols < hi && cols >= 8) {
      const load = await attempt(cols, lv);
      if (prev && prev.cols !== cols) expo = Math.max(1.5, Math.min(5, Math.log(load / prev.load) / Math.log(cols / prev.cols))) || expo;
      prev = { cols, load };
      if (load <= 1) { lo = cols; if (cols >= maxCols || load > 0.8) break; } else hi = cols;
      let next = predict(cols, load);
      if (next >= hi) next = hi - 2;
      if (next <= lo) break;
      if (load <= 1 && next - cols < 4) break;      // a couple of columns more isn't worth another render
      cols = next;
    }
    if (!best && lv === levels[0] && lo === 0 && hi <= 12) continue;
  }
  if (!best && closest) {     // last resort: shrink at the calmest level until it fits
    const lv = levels[levels.length - 1];
    for (let cols = Math.min(closest.cols - 2, 24); cols >= 8 && !best; cols -= 4) await attempt(cols, lv);
  }
  if (!best) {
    const kb = Math.round((closest?.bytes.length || 0) / 1024);
    throw Object.assign(new Error(`Too busy for a 64 KB sticker (${kb} KB) · try Outline mode or fewer characters`), { trail });
  }
  const kb = Math.round(best.bytes.length / 1024);
  const meta = { cols: best.cols, rows: best.rows, fps: best.lv.fps, sec: best.sec, kb, limitKb: 64, start: win.start, trimmed: win.trimmed, lottie: best.anim, stable: best.lv.stable, debounce: best.debounce, builds: renders, load: +best.load.toFixed(2), why: trail };
  return [best.bytes, `${best.cols}×${best.rows} · ${best.lv.fps} fps · ${best.sec} s · ${kb} KB`, meta];
}

/** .tgs has no background behind the letters (it sits on the chat): a letter coloured almost exactly like the
 *  look's background was invisible in the design, so leave it out instead of paying for it. */
function dropInvisible(chars, colors, bg) {
  const lb = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];
  chars.forEach((rows, f) => {
    const col = colors[f], C = [...rows[0]].length;
    for (let r = 0; r < rows.length; r++) {
      const row = [...rows[r]];
      let changed = false;
      for (let c = 0; c < row.length; c++) {
        if (row[c] === ' ') continue;
        const i = (r * C + c) * 3, dr = col[i] - bg[0], dg = col[i + 1] - bg[1], db = col[i + 2] - bg[2];
        const dl = Math.abs(0.2126 * col[i] + 0.7152 * col[i + 1] + 0.0722 * col[i + 2] - lb);
        if (dl < 0.07 && dr * dr + dg * dg + db * db < 0.02) { row[c] = ' '; changed = true; }
      }
      if (changed) rows[r] = row.join('');
    }
  });
}

async function lottie(fmt, source, s, onProgress, signal) {
  const { buildLottie, buildSymbolLottie, loadVectorFont, lottieBytes, dotLottieBytes } = await import('./vector.js');
  const symMode = s.mode === 'symbols';
  const font = symMode ? null : await loadVectorFont(s.bold);
  const cols = Math.min(s.cols, 120);
  const { chars, colors, syms, r, p } = await collect(source, s, { cols }, { fps: Math.min(s.fps, symMode ? 60 : 30) }, v => onProgress(v * 0.8), signal, usesColor(s));
  const k = 512 / Math.max(r.width, r.height);
  const anim = symMode ? buildSymbolLottie({ syms, colors: usesColor(s) ? colors : null, solid: hexRgb(s.fg), symbols: [null, ...r.gs.syms], cols: r.cols, rows: r.rows, fps: p.fps,
    width: Math.round(r.width * k), height: Math.round(r.height * k), bg: r.transparent ? null : hexRgb(s.bg), outFps: 60, maxColors: 24, stroke: s.sym_stroke, size: s.sym_size }) : buildLottie(font, { chars, colors: usesColor(s) ? colors : null, solid: hexRgb(s.fg), fps: p.fps,
    width: Math.round(r.width * k), height: Math.round(r.height * k), bg: r.transparent ? null : hexRgb(s.bg), outFps: Math.min(60, p.fps * 2), maxColors: 24 });
  return fmt === 'lottie' ? lottieBytes(anim) : dotLottieBytes(anim);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
async function html(source, s, onProgress, signal) {
  const { chars, colors, r, p } = await collect(source, s, { cols: Math.min(s.cols, 160) }, {}, onProgress, signal, usesColor(s));
  let pal = [s.fg], cidx = null;
  if (usesColor(s)) {
    const map = new Map(); pal = [];
    cidx = colors.map(c => {
      let out = '';
      for (let i = 0; i < c.length; i += 3) {
        const key = '#' + [0, 1, 2].map(j => Math.round(Math.min(1, c[i + j]) * 15).toString(16).repeat(2)).join('');
        let k = map.get(key);
        if (k === undefined) {
          if (pal.length < 64) { k = pal.length; pal.push(key); map.set(key, k); }
          else k = 0;
        }
        out += B64[k];
      }
      return out;
    });
  }
  const data = { fps: p.fps, cols: r.cols, rows: r.rows, fg: s.fg, bg: s.bg, glow: s.glow, pal, frames: chars.map(f => f.join('\n')), colors: cidx };
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ASCII</title><style>html,body{margin:0;height:100%;background:${s.bg === 'transparent' ? '#000' : s.bg};display:grid;place-items:center}
canvas{max-width:100vw;max-height:100vh}</style></head><body><canvas id="c"></canvas><script>
const D=${JSON.stringify(data)};const B="${B64}";
const c=document.getElementById('c'),x=c.getContext('2d'),fs=16;x.font=fs+'px monospace';
const cw=x.measureText('M').width,ch=fs*1.2;c.width=Math.ceil(cw*D.cols);c.height=Math.ceil(ch*D.rows);
let f=0;function draw(){x.clearRect(0,0,c.width,c.height);x.font=fs+'px monospace';x.textBaseline='top';
x.shadowBlur=D.glow*8;const rows=D.frames[f].split('\\n'),col=D.colors&&D.colors[f];
for(let r=0;r<rows.length;r++){const row=[...rows[r]];for(let k=0;k<row.length;k++){const ch2=row[k];if(ch2===' '||ch2==='\\u2800')continue;
const cc=col?D.pal[B.indexOf(col[r*D.cols+k])]:D.fg;x.fillStyle=cc;x.shadowColor=cc;x.fillText(ch2,k*cw,r*ch);}}
f=(f+1)%D.frames.length;}draw();if(D.frames.length>1)setInterval(draw,1000/D.fps);
<\/script></body></html>`;
}

async function txt(source, s, onProgress, signal) {
  const { chars } = await collect(source, s, {}, {}, onProgress, signal, false);
  return chars.map(f => f.join('\n')).join('\n\f\n') + '\n';
}

export { EDGE_CHARS };
