// Every export format, encoded in the browser.
//   video   mp4 / m4v / mov / mkv / webm  (WebCodecs via mediabunny; sound kept; WebM keeps alpha)
//   image   gif (gifenc) · animated webp · apng · png/jpg still · png frames .zip
//   telegram  .tgs animated sticker (auto-fit 64 KB) · video sticker .webm (VP9, 512 px, <=256 KB)
//   vector  lottie json · dotLottie
//   code    html player · txt
//   audio   m4a (the clip's soundtrack)
import {
  Output, BufferTarget, Mp4OutputFormat, MovOutputFormat, WebMOutputFormat, MkvOutputFormat,
  CanvasSource, AudioBufferSink, AudioBufferSource, QUALITY_HIGH, QUALITY_MEDIUM,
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
function plan(source, s, { fps = s.fps, seconds = s.max_seconds, video = false } = {}) {
  const info = source.info, still = !info.duration;
  // a still picture stays one frame, unless it moves (rainbow) or the format is a video
  if (still && !video && s.color_mode !== 'rainbow') return { fps, sec: 1 / fps, n: 1, still };
  const sec = still ? Math.min(3, seconds) : Math.min(info.duration, seconds);
  return { fps, sec, n: Math.max(1, Math.round(sec * fps)), still };
}

/** Yields [rendererCanvasOrNull, i, t] for every output frame. */
async function* pump(source, r, p, raster = true, signal) {
  let i = 0;
  const gen = p.still ? (async function* () { const f = await source.frameAt(0); for (let k = 0; k < p.n; k++) yield f; })()
                      : source.frames(p.fps, p.sec);
  for await (const f of gen) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const t = i / p.fps;
    yield [r.render(f, t * p.fps, raster), i, t];
    if (++i >= p.n) break;
    if (i % 4 === 0) await tick();
  }
}

async function makeRenderer(source, s, override = {}) {
  const r = new Renderer({ ...s, ...override }, source.info.width, source.info.height);
  const info = source.info;
  r.calibrate(await source.frameAt(info.duration ? Math.min(info.duration * 0.3, 2) : 0));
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
  const done = (data, note) => ({ blob: data instanceof Blob ? data : new Blob([data], { type: mime }), name, note });
  onProgress(0);
  switch (fmt) {
    case 'mp4': case 'webm': case 'mov': case 'mkv': case 'm4v': return done(...await video(fmt, source, s, sound, onProgress, signal));
    case 'sticker': return done(...await sticker(source, s, onProgress, signal));
    case 'm4a': return done(await audioOnly(source, s, onProgress));
    case 'gif': return done(await gif(source, s, onProgress, signal));
    case 'webp': return done(await animWebp(source, s, onProgress, signal));
    case 'apng': return done(await apng(source, s, onProgress, signal));
    case 'frames': return done(await framesZip(source, s, onProgress, signal));
    case 'png': case 'jpg': return done(await still(source, s, fmt, time));
    case 'tgs': return done(...await tgs(source, s, onProgress, signal));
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
  const r = await makeRenderer(source, s), p = plan(source, s, { video: true });
  const w = even(r.width), h = even(r.height);
  const alpha = fmt === 'webm' && r.transparent;
  const codec = await getFirstEncodableVideoCodec(VCODECS[fmt], { width: w, height: h, frameRate: p.fps });
  if (!codec) throw new Error(`This browser can't encode ${FORMATS[fmt][1]}`);
  const frame = framer(w, h, { flatten: !alpha, bg: flatBg(s) });
  const first = frame(r.out);
  const output = new Output({ format: CONTAINER[fmt](), target: new BufferTarget() });
  const vsrc = new CanvasSource(first, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2, alpha: alpha ? 'keep' : 'discard', latencyMode: 'quality' });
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

/* Telegram video sticker: VP9 WebM, one side 512 px, <= 3 s, <= 30 fps, <= 256 KB, no audio */
async function sticker(source, s, onProgress, signal) {
  const fps = Math.min(30, s.fps), sec = Math.min(3, s.max_seconds);
  const r = await makeRenderer(source, s), p = plan(source, s, { fps, seconds: sec, video: true });
  const k = 512 / Math.max(r.width, r.height);
  const w = even(r.width * k), h = even(r.height * k);
  const frame = framer(w, h, { flatten: false });
  const frames = [];
  for await (const [cv, i] of pump(source, r, p, true, signal)) {
    frames.push(await createImageBitmap(frame(cv)));
    onProgress((i + 1) / p.n * 0.5);
  }
  const c = mk(w, h), ctx = c.getContext('2d');
  let best = null;
  for (const [n, bitrate] of [600e3, 400e3, 260e3, 160e3, 100e3, 60e3].entries()) {
    const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() });
    const vsrc = new CanvasSource(c, { codec: 'vp9', bitrate, keyFrameInterval: 3, alpha: 'keep' });
    output.addVideoTrack(vsrc, { frameRate: fps });
    await output.start();
    for (let i = 0; i < frames.length; i++) {
      ctx.clearRect(0, 0, w, h); ctx.drawImage(frames[i], 0, 0);
      await vsrc.add(i / fps, 1 / fps);
    }
    vsrc.close(); await output.finalize();
    best = output.target.buffer;
    onProgress(0.5 + 0.5 * (n + 1) / 6);
    if (best.byteLength <= 256 * 1024) break;
  }
  frames.forEach(f => f.close());
  const note = best.byteLength > 256 * 1024 ? 'Over 256 KB · lower detail or length' : `${w}×${h} · ${p.sec.toFixed(1)} s · ${Math.round(best.byteLength / 1024)} KB`;
  return [best, note];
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
  const r = await makeRenderer(source, s, override), p = plan(source, s, pOpts);
  const chars = [], colors = [];
  for await (const [, i] of pump(source, r, p, false, signal)) {
    chars.push(r.text());
    if (withColors) colors.push(Float32Array.from(r.col));
    onProgress?.((i + 1) / p.n);
  }
  return { r, p, chars, colors };
}

const usesColor = s => s.color_mode !== 'solid';

/* .tgs: auto-fit until gzip <= 64 KB, 512x512, 60 fps, <= 3 s */
async function tgs(source, s, onProgress, signal) {
  const { buildLottie, loadVectorFont, tgsBytes, TGS_MAX } = await import('./vector.js');
  const font = await loadVectorFont(s.bold);
  const tries = [];
  for (const sec of [Math.min(3, s.max_seconds), 2]) for (const fps of [20, 15, 12, 10]) for (const cols of [48, 40, 32, 26, 22, 18]) {
    if (fps > Math.max(10, s.fps)) continue;
    tries.push({ cols: Math.min(cols, s.cols), fps, sec });
  }
  // dedupe, order by quality (cols first, then fps)
  const seen = new Set(), order = tries.filter(t => { const k = `${t.cols}|${t.fps}|${t.sec}`; return !seen.has(k) && seen.add(k); })
    .sort((a, b) => (b.sec - a.sec) || (b.cols * b.fps) - (a.cols * a.fps));
  let bytes = null, used = null, step = 0;
  // binary-ish search: walk down quality
  for (const t of order) {
    step++;
    const { chars, colors, r, p } = await collect(source, s, { cols: t.cols }, { fps: t.fps, seconds: t.sec }, null, signal, usesColor(s));
    const anim = buildLottie(font, { chars, colors: usesColor(s) ? colors : null, solid: hexRgb(s.fg), fps: t.fps,
      width: 512, height: 512, bg: null, outFps: 60, maxColors: 6 });
    bytes = tgsBytes(anim); used = { ...t, rows: r.rows, sec: +(p.n / p.fps).toFixed(1) };
    onProgress(Math.min(0.95, step / order.length * 3));
    if (bytes.length <= TGS_MAX) break;
    await tick();
  }
  const kb = Math.round(bytes.length / 1024);
  const note = bytes.length > TGS_MAX ? `${kb} KB · too busy for a sticker, try Outline or fewer characters`
    : `${used.cols}×${used.rows} · ${used.fps} fps · ${used.sec} s · ${kb} KB`;
  return [bytes, note];
}

async function lottie(fmt, source, s, onProgress, signal) {
  const { buildLottie, loadVectorFont, lottieBytes, dotLottieBytes } = await import('./vector.js');
  const font = await loadVectorFont(s.bold);
  const cols = Math.min(s.cols, 120);
  const { chars, colors, r, p } = await collect(source, s, { cols }, { fps: Math.min(s.fps, 30) }, v => onProgress(v * 0.8), signal, usesColor(s));
  const k = 512 / Math.max(r.width, r.height);
  const anim = buildLottie(font, { chars, colors: usesColor(s) ? colors : null, solid: hexRgb(s.fg), fps: p.fps,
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
