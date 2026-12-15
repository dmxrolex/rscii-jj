// Crop any source to a square. A Telegram TGS sticker is a square canvas: a 16:9 clip letterboxed into it
// wastes almost half of it, so by default the picture fills the square and `focus` (0..1) picks which part stays.
const MAXSIDE = 720;
const mk = (w, h) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });

export const isSquare = info => Math.abs(info.width / info.height - 1) < 0.02;

export function cropSource(inner, { focus = 0.5 } = {}) {
  const iw = inner.info.width, ih = inner.info.height, side = Math.min(iw, ih), out = Math.min(side, MAXSIDE);
  const sx = iw > ih ? (iw - side) * focus : 0, sy = ih > iw ? (ih - side) * focus : 0;
  const cut = src => {
    // frames may be bitmaps or canvases of a different scale than info says: scale the crop to what we got
    const fw = src.width || iw, fh = src.height || ih, k = fw / iw, kh = fh / ih;
    const c = mk(out, out), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, sx * k, sy * kh, side * k, side * kh, 0, 0, out, out);
    return c;
  };
  const o = {
    info: { ...inner.info, width: out, height: out, cropped: true },
    async frameAt(t) { return cut(await inner.frameAt(t)); },
    async *frames(f, sec, start = 0) { for await (const fr of inner.frames(f, sec, start)) yield cut(fr); },
    close() {},
  };
  Object.defineProperty(o, 'audioTrack', { get: () => inner.audioTrack });
  return o;
}
