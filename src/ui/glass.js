// Liquid glass lensing for floating controls.
// Every browser gets the CSS material (light blur, saturation, bright rim). Chromium (Telegram on
// Android and desktop) can also run an SVG displacement filter inside backdrop-filter, which bends
// the picture behind a control near its rounded edge, like a real glass lens. WebKit (iPhone, Mac)
// can't use url() filters there yet, so it keeps the plain material.
const NS = 'http://www.w3.org/2000/svg';
export const canRefract = /Chrome\/\d/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent)
  && !matchMedia('(prefers-reduced-transparency: reduce)').matches;
let defs = null, n = 0;
const maps = new Map();

/** Displacement map for a rounded rectangle: neutral grey inside, pushing inward near the rim. */
function mapFor(w, h, r, bezel) {
  const key = `${w}x${h}r${r}b${bezel}`;
  if (maps.has(key)) return maps.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  // signed distance to the rounded rectangle (negative inside)
  const sd = (x, y) => {
    const qx = Math.abs(x - w / 2) - (w / 2 - r), qy = Math.abs(y - h / 2) - (h / 2 - r);
    return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5, py = y + 0.5, dist = -sd(px, py), o = (y * w + x) * 4;
    let dx = 0, dy = 0;
    if (dist > 0 && dist < bezel) {
      // outward normal from the distance gradient
      const nx = sd(px + 0.5, py) - sd(px - 0.5, py), ny = sd(px, py + 0.5) - sd(px, py - 0.5), l = Math.hypot(nx, ny) || 1;
      // convex glass: strongest bend right at the rim, easing to none at the inner edge of the bezel
      const t = 1 - dist / bezel, m = t * t * (3 - 2 * t);
      dx = (nx / l) * m; dy = (ny / l) * m;
    }
    d[o] = 128 + dx * 127; d[o + 1] = 128 + dy * 127; d[o + 2] = 128; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const url = c.toDataURL();
  maps.set(key, url);
  return url;
}

function filterFor(w, h, r, strength) {
  if (!defs) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    defs = document.createElementNS(NS, 'defs'); svg.appendChild(defs); document.body.appendChild(svg);
  }
  const bezel = Math.max(6, Math.min(16, Math.min(w, h) * 0.32)), id = `lg${w}x${h}r${r}s${strength}`;
  if (document.getElementById(id)) return id;
  const f = document.createElementNS(NS, 'filter');
  f.id = id; f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
  f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
  f.innerHTML = `<feImage href="${mapFor(w, h, r, bezel)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/>`
    + `<feDisplacementMap in="SourceGraphic" in2="m" scale="${strength}" xChannelSelector="R" yChannelSelector="G"/>`;
  defs.appendChild(f); n++;
  return id;
}

const ro = canRefract ? new ResizeObserver(es => es.forEach(e => apply(e.target))) : null;
function apply(el) {
  const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
  if (!w || !h || n > 60) return;
  const r = Math.min(h / 2, w / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  const id = filterFor(w, h, Math.round(r), +(el.dataset.lens || 18));
  // inline, so code that rewrites the element's class list can't drop it
  const f = `url(#${id}) blur(2.5px) saturate(190%) brightness(1.05)`;
  el.style.backdropFilter = f; el.style.webkitBackdropFilter = f;
}

/** Give these elements real lensing where the browser supports it. Safe to call repeatedly. */
export function lens(...els) {
  if (!ro) return;
  for (const el of els) if (el && !el.dataset.lensOn) { el.dataset.lensOn = '1'; ro.observe(el); }
}
