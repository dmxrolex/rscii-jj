// Telegram Mini App glue: fullscreen, safe areas, theme, haptics, back button, auth, endpoints.
import { sound } from './ui/sound.js';
export const tg = window.Telegram?.WebApp;
export const inTG = !!(tg && tg.initData);
const root = document.documentElement;
const atLeast = v => !!tg?.isVersionAtLeast?.(v);

export function initTelegram() {
  if (!tg) return;
  tg.ready();
  tg.expand?.();
  if (!inTG) return;
  root.classList.add('tg');
  // Full screen on phones: hides Telegram's header, the app draws under the status bar.
  const mobile = ['ios', 'android'].includes(tg.platform);
  if (mobile && atLeast('8.0') && !tg.isFullscreen) { try { tg.requestFullscreen(); } catch {} }
  try { tg.disableVerticalSwipes?.(); } catch {}
  try { atLeast('8.0') && tg.lockOrientation?.(); } catch {}
  const insets = () => {
    const s = tg.safeAreaInset || {}, c = tg.contentSafeAreaInset || {};
    root.style.setProperty('--tg-top', `${(s.top || 0) + (c.top || 0)}px`);
    root.style.setProperty('--tg-bottom', `${(s.bottom || 0) + (c.bottom || 0)}px`);
    root.classList.toggle('fs', !!tg.isFullscreen);
  };
  insets();
  for (const ev of ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'viewportChanged']) tg.onEvent?.(ev, insets);
}

export function themeColors(bg) {
  if (!inTG) return;
  try { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); tg.setBottomBarColor?.(bg); } catch {}
}
export const isLight = () => (inTG ? tg.colorScheme === 'light' : matchMedia('(prefers-color-scheme: light)').matches);
export const onTheme = fn => { tg?.onEvent?.('themeChanged', fn); matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', fn); };

// every haptic also plays its matching (quiet, optional) UI sound
export const haptic = {
  tap() { sound.tick(); inTG ? tg.HapticFeedback.selectionChanged() : navigator.vibrate?.(5); },
  soft() { sound.soft(); inTG ? tg.HapticFeedback.impactOccurred('soft') : navigator.vibrate?.(8); },
  pop() { sound.pop(); inTG ? tg.HapticFeedback.impactOccurred('light') : navigator.vibrate?.(8); },
  ok() { sound.ok(); inTG ? tg.HapticFeedback.notificationOccurred('success') : navigator.vibrate?.([10, 40, 10]); },
  err() { sound.err(); inTG ? tg.HapticFeedback.notificationOccurred('error') : navigator.vibrate?.(30); },
};

export const back = {
  on(fn) { tg?.BackButton?.onClick(fn); },
  show(v) { if (!inTG) return; v ? tg.BackButton.show() : tg.BackButton.hide(); },
};
export const guard = on => { if (inTG) on ? tg.enableClosingConfirmation?.() : tg.disableClosingConfirmation?.(); };

/** Call a tgcloud endpoint (init data is attached and verified server-side). */
export function call(name, input = {}) {
  return new Promise((res, rej) => {
    if (!inTG || !tg.Serverless) return rej(new Error('Open in Telegram'));
    tg.Serverless.call(name, input, (err, result) => (err ? rej(Object.assign(new Error(err.message || 'Server error'), err)) : res(result)));
  });
}

export const startParam = () => tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get('src');
export const user = () => tg?.initDataUnsafe?.user || null;

/** Open a link: t.me links inside Telegram, anything else in the browser. */
export function openLink(url) {
  try {
    if (inTG && /^https:\/\/t\.me\//.test(url)) return tg.openTelegramLink(url);
    if (inTG) return tg.openLink(url);
  } catch {}
  window.open(url, '_blank', 'noopener');
}
export const confirmAsk = (text) => new Promise(res => { if (inTG && tg.showConfirm) tg.showConfirm(text, ok => res(!!ok)); else res(confirm(text)); });
