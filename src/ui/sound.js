// Tiny UI sounds, synthesised with Web Audio: no audio files to load or license.
// Glassy and very quiet, in the spirit of iOS system clicks. On iPhone, Web Audio follows the
// silent switch, so a muted phone stays silent. Users can turn sounds off; the choice is remembered.
let ctx = null, master = null, last = 0;
const KEY = 'ascii.sounds';
export const sounds = {
  get on() { return localStorage.getItem(KEY) !== '0'; },
  set on(v) { localStorage.setItem(KEY, v ? '1' : '0'); },
};

function ac() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.9;
  // a soft high cut keeps everything round rather than sharp
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
  master.connect(lp).connect(ctx.destination);
  return ctx;
}

/** One sine "ping": frequency glide f0→f1, exponential decay. */
function ping(f0, f1, dur, vol, at = 0, type = 'sine') {
  const c = ac(); if (!c) return;
  const t = c.currentTime + 0.005 + at, o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.6);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}

function play(kind) {
  if (!sounds.on) return;
  const now = performance.now();
  if ((kind === 'tick' || kind === 'soft') && now - last < 55) return;   // sliders: at most ~18 ticks a second
  last = now;
  switch (kind) {
    case 'tick': ping(2400, 1900, 0.035, 0.035); break;                  // selection: a glass tick
    case 'soft': ping(1300, 950, 0.05, 0.03); break;                     // light tap
    case 'pop':  ping(520, 980, 0.11, 0.06); ping(1960, 1960, 0.06, 0.012, 0.01); break;  // something opens
    case 'ok':   ping(1046.5, 1046.5, 0.45, 0.05); ping(2093, 2093, 0.25, 0.012);           // done: a two-note chime
                 ping(1568, 1568, 0.6, 0.05, 0.09); ping(3136, 3136, 0.3, 0.01, 0.09); break;
    case 'err':  ping(260, 170, 0.18, 0.07, 0, 'triangle'); break;
  }
}
export const sound = { tick: () => play('tick'), soft: () => play('soft'), pop: () => play('pop'), ok: () => play('ok'), err: () => play('err') };
