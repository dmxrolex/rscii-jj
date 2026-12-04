// Base64 without relying on atob/btoa/Buffer (not guaranteed in the isolate).
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const R = new Uint8Array(128);
for (let i = 0; i < A.length; i++) R[A.charCodeAt(i)] = i;
R['-'.charCodeAt(0)] = 62; R['_'.charCodeAt(0)] = 63;

export function encode(u) {
  let out = '';
  const parts = [];
  for (let i = 0; i < u.length; i += 3) {
    const a = u[i], b = u[i + 1], c = u[i + 2];
    out += A[a >> 2] + A[((a & 3) << 4) | ((b ?? 0) >> 4)] + (b === undefined ? '=' : A[((b & 15) << 2) | ((c ?? 0) >> 6)]) + (c === undefined ? '=' : A[c & 63]);
    if (out.length > 8192) { parts.push(out); out = ''; }
  }
  parts.push(out);
  return parts.join('');
}

export function decode(s) {
  s = String(s).replace(/[^A-Za-z0-9+/_-]/g, '');
  const n = Math.floor(s.length * 3 / 4), out = new Uint8Array(n);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const a = R[s.charCodeAt(i)], b = R[s.charCodeAt(i + 1)], c = R[s.charCodeAt(i + 2)], d = R[s.charCodeAt(i + 3)];
    const v = (a << 18) | (b << 12) | ((c || 0) << 6) | (d || 0);
    if (o < n) out[o++] = v >> 16 & 255;
    if (i + 2 < s.length && o < n) out[o++] = v >> 8 & 255;
    if (i + 3 < s.length && o < n) out[o++] = v & 255;
  }
  return out.subarray(0, o);
}
