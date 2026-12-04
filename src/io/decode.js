// Open (almost) anything that moves, in the browser.
//   video  (mp4 mov mkv webm incl. VP9 alpha, Telegram video stickers)  -> mediabunny/WebCodecs, <video> fallback
//   gif / webp / apng                                                  -> ImageDecoder, gifuct-js fallback
//   tgs / lottie json / dotLottie                                      -> lottie-web (canvas)
//   still images                                                       -> createImageBitmap
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { gunzipSync, unzipSync, strFromU8 } from 'fflate';

const MAX_W = 960;

const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const fit = (w, h, max = MAX_W) => (w <= max ? [w, h] : [max, Math.max(2, Math.round(h * max / w))]);

/** Common interface:
 *  info: { kind, width, height, fps, duration, alpha, audio }
 *  frameAt(t) -> Promise<CanvasImageSource>
 *  frames(fps, maxSec) -> AsyncGenerator<CanvasImageSource>
 */
export async function openSource(file) {
  const buf = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const name = (file.name || '').toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const ascii = String.fromCharCode(...buf);

  if ((buf[0] === 0x1f && buf[1] === 0x8b) || ext === '.tgs') {
    return lottieSource(strFromU8(gunzipSync(new Uint8Array(await file.arrayBuffer()))));
  }
  if ((buf[0] === 0x50 && buf[1] === 0x4b) || ext === '.lottie') {
    const z = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const names = Object.keys(z).filter(n => n.endsWith('.json') && !/manifest/i.test(n))
      .sort((a, b) => (b.startsWith('animations/') - a.startsWith('animations/')) || a.localeCompare(b));
    if (!names.length) throw new Error('No animation inside this .lottie');
    return lottieSource(strFromU8(z[names[0]]));
  }
  if (ext === '.json' || ascii.trimStart().startsWith('{')) return lottieSource(await file.text());

  const isGif = ascii.startsWith('GIF8'), isPng = buf[0] === 0x89 && ascii.slice(1, 4) === 'PNG';
  const isWebp = ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
  const isImage = isGif || isPng || isWebp || isJpg || /^image\//.test(file.type) || ['.bmp', '.avif', '.apng'].includes(ext);
  if (isImage) {
    if (isGif || isPng || isWebp || ext === '.apng') {
      const anim = await animatedImageSource(file, isGif ? 'image/gif' : isPng ? 'image/png' : 'image/webp');
      if (anim) return anim;
    }
    return stillSource(file);
  }
  try { return await mediabunnySource(file); }
  catch (e) { console.warn('mediabunny failed, falling back to <video>', e); return videoElementSource(file); }
}

/* -------------------------------------------------------------- lottie */
/** Every solid fill / stroke colour in the file, so cells can take a part's exact colour.
    null when the file paints with gradients or images (no fixed set of colours). */
export function lottiePalette(data) {
  const seen = new Map(); let ok = true;
  const add = c => {
    if (!Array.isArray(c) || c.length < 3 || !c.slice(0, 3).every(Number.isFinite)) return;
    const k = c.slice(0, 3).map(v => Math.max(0, Math.min(1, v > 1 ? v / 255 : v)));
    seen.set(k.map(v => Math.round(v * 255)).join(','), k);
  };
  const colorProp = p => {
    if (!p) return;
    if (p.a && Array.isArray(p.k)) p.k.forEach(kf => { add(kf.s); add(kf.e); });
    else add(p.k);
  };
  const walk = o => {
    if (!o || typeof o !== 'object' || !ok) return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o.ty === 'gf' || o.ty === 'gs' || o.ty === 2) { ok = false; return; }
    if ((o.ty === 'fl' || o.ty === 'st') && o.c) colorProp(o.c);
    if (o.ty === 1 && typeof o.sc === 'string' && /^#[0-9a-f]{6}$/i.test(o.sc)) { const n = parseInt(o.sc.slice(1), 16); add([n >> 16 & 255, n >> 8 & 255, n & 255].map(v => v / 255)); }
    for (const k in o) if (k !== 'c' && o[k] && typeof o[k] === 'object') walk(o[k]);
  };
  walk(data.layers); walk(data.assets);
  return ok && seen.size >= 1 && seen.size <= 48 ? [...seen.values()] : null;
}

async function lottieSource(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("This JSON isn't a Lottie animation"); }
  if (!data || !Array.isArray(data.layers) || !data.w) throw new Error("This JSON isn't a Lottie animation");
  const { default: lottie } = await import('lottie-web/build/player/lottie_canvas.js');
  const fr = data.fr || 30, total = Math.max(1, (data.op || 1) - (data.ip || 0));
  const scale = Math.min(2, 720 / Math.max(data.w, data.h));
  const W = Math.round(data.w * scale), H = Math.round(data.h * scale);
  // lottie-web's canvas renderer only paints reliably into its own canvas inside a (hidden) container
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:-100000px;top:0;width:${W}px;height:${H}px;pointer-events:none;opacity:0`;
  document.body.appendChild(box);
  const anim = lottie.loadAnimation({
    container: box, renderer: 'canvas', loop: false, autoplay: false, animationData: data,
    rendererSettings: { clearCanvas: true, preserveAspectRatio: 'xMidYMid meet', dpr: 1 },
  });
  await new Promise(r => { if (anim.isLoaded) r(); else { anim.addEventListener('DOMLoaded', r); setTimeout(r, 1500); } });
  anim.resize?.();
  const cv = box.querySelector('canvas');
  let cur = -1;
  const draw = f => { f = Math.max(0, Math.min(total - 1, f)); if (f !== cur) { anim.goToAndStop(f, true); cur = f; } return cv; };
  return {
    info: { kind: 'lottie', width: data.w, height: data.h, fps: fr, duration: total / fr, alpha: true, audio: false, palette: lottiePalette(data) },
    async frameAt(t) { return draw(Math.round(t * fr)); },
    async *frames(fps, maxSec, start = 0) {
      const n = Math.max(1, Math.round(Math.min(total / fr - start, maxSec) * fps));
      for (let i = 0; i < n; i++) yield draw(Math.round((start + i / fps) * fr));
    },
    close() { anim.destroy(); box.remove(); },
  };
}

/* -------------------------------------------------------------- animated images */
async function animatedImageSource(file, type) {
  if (typeof ImageDecoder !== 'undefined') {
    try {
      if (!(await ImageDecoder.isTypeSupported(type))) throw 0;
      const dec = new ImageDecoder({ data: await file.arrayBuffer(), type });
      await dec.tracks.ready; await dec.completed;
      const tr = dec.tracks.selectedTrack, count = tr.frameCount;
      if (count <= 1) { dec.close(); return null; }
      const starts = [], durs = []; let t = 0;
      for (let i = 0; i < count; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        const d = Math.max(0.02, (image.duration || 100000) / 1e6);
        starts.push(t); durs.push(d); t += d; image.close();
      }
      const first = (await dec.decode({ frameIndex: 0 })).image;
      const [w, h] = [first.displayWidth, first.displayHeight]; first.close();
      const [cw, chh] = fit(w, h), cv = mkCanvas(cw, chh), ctx = cv.getContext('2d');
      const idxAt = s => { let lo = 0; for (let i = 0; i < starts.length; i++) if (starts[i] <= s) lo = i; return lo; };
      const draw = async i => { const { image } = await dec.decode({ frameIndex: i }); ctx.clearRect(0, 0, cw, chh); ctx.drawImage(image, 0, 0, cw, chh); image.close(); return cv; };
      return {
        info: { kind: 'animated', width: w, height: h, fps: count / t, duration: t, alpha: true, audio: false },
        frameAt: s => draw(idxAt(s)),
        async *frames(fps, maxSec, start = 0) { const n = Math.max(1, Math.round(Math.min(t - start, maxSec) * fps)); for (let i = 0; i < n; i++) yield await draw(idxAt(start + i / fps)); },
        close() { dec.close(); },
      };
    } catch (e) { if (e) console.warn('ImageDecoder failed', e); }
  }
  if (type === 'image/gif') return gifSource(file);
  return null;      // still fallback
}

async function gifSource(file) {
  const { parseGIF, decompressFrames } = await import('gifuct-js');
  const gif = parseGIF(await file.arrayBuffer());
  const frames = decompressFrames(gif, true);
  if (frames.length <= 1) return null;
  const w = gif.lsd.width, h = gif.lsd.height;
  // composite all frames up-front (honours disposal)
  const full = mkCanvas(w, h), fctx = full.getContext('2d'), patch = mkCanvas(1, 1), pctx = patch.getContext('2d');
  const bitmaps = [], starts = []; let t = 0;
  for (const f of frames) {
    const { width, height, left, top } = f.dims;
    patch.width = width; patch.height = height;
    pctx.putImageData(new ImageData(f.patch, width, height), 0, 0);
    fctx.drawImage(patch, left, top);
    bitmaps.push(await createImageBitmap(full));
    if (f.disposalType === 2) fctx.clearRect(left, top, width, height);
    starts.push(t); t += Math.max(0.02, (f.delay || 100) / 1000);
  }
  const idxAt = s => { let lo = 0; for (let i = 0; i < starts.length; i++) if (starts[i] <= s) lo = i; return lo; };
  return {
    info: { kind: 'animated', width: w, height: h, fps: frames.length / t, duration: t, alpha: true, audio: false },
    async frameAt(s) { return bitmaps[idxAt(s)]; },
    async *frames(fps, maxSec, start = 0) { const n = Math.max(1, Math.round(Math.min(t - start, maxSec) * fps)); for (let i = 0; i < n; i++) yield bitmaps[idxAt(start + i / fps)]; },
    close() { bitmaps.forEach(b => b.close()); },
  };
}

async function stillSource(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("Can't read this image"); }
  return {
    info: { kind: 'image', width: bmp.width, height: bmp.height, fps: 1, duration: 0, alpha: true, audio: false },
    async frameAt() { return bmp; },
    async *frames() { yield bmp; },
    close() { bmp.close(); },
  };
}

/* -------------------------------------------------------------- video */
async function mediabunnySource(file) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const vt = await input.getPrimaryVideoTrack();
  if (!vt) throw new Error('No video track');
  if (!(await vt.canDecode())) throw new Error('Codec not decodable here');
  const at = await input.getPrimaryAudioTrack();
  const duration = await input.computeDuration();
  let fps = 25;
  try { fps = (await vt.computePacketStats(60)).averagePacketRate || 25; } catch {}
  const alpha = await vt.canBeTransparent().catch(() => false);
  const [w, h] = fit(vt.displayWidth, vt.displayHeight);
  const sink = new CanvasSink(vt, { width: w, height: h, fit: 'fill', alpha, poolSize: 2 });
  const last = Math.max(0, duration - 0.001);
  return {
    info: { kind: 'video', width: vt.displayWidth, height: vt.displayHeight, fps, duration, alpha,
            audio: !!at && (await at.canDecode().catch(() => false)) },
    audioTrack: at, input,
    async frameAt(t) { const c = await sink.getCanvas(Math.min(t, last)); if (!c) throw new Error('No frame'); return c.canvas; },
    async *frames(f, maxSec, start = 0) {
      const n = Math.max(1, Math.round(Math.min(duration - start, maxSec) * f));
      const ts = Array.from({ length: n }, (_, i) => Math.min(start + i / f, last));
      for await (const c of sink.canvasesAtTimestamps(ts)) if (c) yield c.canvas;
    },
    close() { input.dispose?.(); },
  };
}

async function videoElementSource(file) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.src = URL.createObjectURL(file);
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("Can't read this video")); });
  const seek = t => new Promise(r => { if (Math.abs(v.currentTime - t) < 1e-3) return r(); v.onseeked = () => r(); v.currentTime = t; });
  const [w, h] = fit(v.videoWidth, v.videoHeight), cv = mkCanvas(w, h), ctx = cv.getContext('2d');
  const grab = async t => { await seek(Math.min(t, Math.max(0, v.duration - 0.05))); ctx.clearRect(0, 0, w, h); ctx.drawImage(v, 0, 0, w, h); return cv; };
  return {
    info: { kind: 'video', width: v.videoWidth, height: v.videoHeight, fps: 25, duration: v.duration || 0, alpha: false, audio: false },
    frameAt: grab,
    async *frames(f, maxSec, start = 0) { const n = Math.max(1, Math.round(Math.min(v.duration - start, maxSec) * f)); for (let i = 0; i < n; i++) yield await grab(start + i / f); },
    close() { URL.revokeObjectURL(v.src); },
  };
}
