/**
 * Listen (PRD `spec-audio`): article narration inside the bottom bar.
 *
 * Loaded from `scripts.js` inside the `labs-bottom-bar` guard, only when page
 * metadata `labs-listen` is `on`. The action appears on Research, Experiment
 * and Sneak pages only when `listen-audio` (or `audio`) metadata names a real
 * file (see `scripts/services/listen.js`); otherwise it never renders.
 *
 * Activating Listen expands the bar itself (`expandBottomBar`), never a second
 * player. The player has play/pause (accessible name swaps), elapsed and total
 * time, a seek range with an "m:ss of m:ss" value, a speed cycle from 0.75x to
 * 2x and Close. It never autoplays: nothing loads until Listen is pressed
 * (`preload="none"`, then metadata only), and playback starts only from Play.
 * While audio plays the bar is held visible; the hold is released on pause,
 * end, error and close. Close, Escape and leaving the page pause playback;
 * Close and Escape return focus to Listen. A failed load shows a visible,
 * recoverable message and never leaves a playing state behind.
 */
import {
  BOTTOM_BAR_ORDER,
  holdBottomBarVisible,
  registerBottomBarAction,
} from '../bottom-bar/bottom-bar.js';
import { getListenAudioUrl, getListenTranscriptUrl } from '../../services/listen.js';

export const LISTEN_ID = 'listen';
export const LISTEN_TEMPLATES = Object.freeze(['research', 'experiment', 'sneak']);
/** Speed cycle, as in the prototype: 1x first, 0.75x last. */
export const LISTEN_RATES = Object.freeze([1, 1.25, 1.5, 2, 0.75]);
export const SEEK_STEP = 5;
export const SEEK_PAGE = 15;

const PLAYER_ID = 'listen-player';
const COPY = Object.freeze({
  action: 'Listen',
  region: 'Article audio player',
  title: 'Listen',
  play: 'Play article audio',
  pause: 'Pause article audio',
  loading: 'Cancel loading article audio',
  seek: 'Seek article audio',
  close: 'Close audio player',
  transcript: 'Read the transcript',
  error: 'Audio isn’t available right now.',
  retry: 'Try again',
});

const svg = (body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"${extra}>${body}</svg>`;
const STROKE = ' fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
export const LISTEN_ICON = svg('<path d="M3.5 11v-1a6.5 6.5 0 0 1 13 0v1M3.5 11h2.75v5.5H3.5zM13.75 11h2.75v5.5h-2.75z"/>', STROKE);
const PLAY_ICON = svg('<path d="M6.5 4.2v11.6L15.8 10z" fill="currentColor"/>');
const PAUSE_ICON = svg('<path d="M5.8 4.5h2.8v11H5.8zM11.4 4.5h2.8v11h-2.8z" fill="currentColor"/>');
const STOP_ICON = svg('<path d="M6 6h8v8H6z" fill="currentColor"/>');
const CLOSE_ICON = svg('<path d="m5.5 5.5 9 9m0-9-9 9"/>', STROKE);

/**
 * `m:ss` (or `h:mm:ss`); `–:––` while unknown.
 *
 * @param {number} seconds
 * @returns {string}
 */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–:––';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * `1.0x`, `1.25x`, `2.0x`, `0.75x` (prototype and Figma format).
 *
 * @param {number} rate
 * @returns {string}
 */
export function formatRate(rate) {
  return Number.isInteger(rate) ? `${rate.toFixed(1)}x` : `${rate}x`;
}

/** Module state: one audio element per page, one open player at a time. */
const listen = {
  src: '',
  audio: null,
  handle: null,
  release: null,
};

function releaseHold() {
  listen.release?.();
  listen.release = null;
}

/** Lazily creates the audio element, so nothing loads before Listen. */
function getAudio() {
  if (!listen.audio) {
    const audio = document.createElement('audio');
    audio.preload = 'none';
    audio.className = 'listen__audio';
    audio.src = listen.src;
    listen.audio = audio;
  }
  return listen.audio;
}

/**
 * @param {string} tag
 * @param {string} className
 * @param {object} [attrs]
 * @returns {HTMLElement}
 */
function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  node.className = className;
  Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
  return node;
}

/**
 * Builds the player UI and wires it to the shared audio element.
 *
 * @param {HTMLElement} body expansion body
 * @param {{ close: function(object=): void }} handle expansion handle
 * @param {AbortSignal} signal removes every listener on close
 */
function buildPlayer(body, handle, signal) {
  const audio = getAudio();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal });

  const root = el('div', 'listen');
  const controls = el('div', 'listen__controls');
  const play = el('button', 'listen__button listen__play', { type: 'button' });
  const meta = el('div', 'listen__meta');
  const title = el('span', 'listen__title');
  title.textContent = COPY.title;
  const time = el('span', 'listen__time');
  meta.append(title, time);
  const rate = el('button', 'listen__button listen__rate', { type: 'button' });
  const close = el('button', 'listen__button listen__close', { type: 'button', 'aria-label': COPY.close });
  close.innerHTML = CLOSE_ICON;
  controls.append(play, meta, rate, close);

  const seek = el('input', 'listen__seek', {
    type: 'range', min: '0', max: '0', step: 'any', 'aria-label': COPY.seek,
  });
  seek.value = '0';

  const footer = el('div', 'listen__footer');
  // Live regions stay mounted (and empty) for the life of the player.
  const message = el('p', 'listen__message', { role: 'status' });
  const retry = el('button', 'listen__retry', { type: 'button' });
  retry.textContent = COPY.retry;
  retry.hidden = true;
  footer.append(message, retry);
  const transcriptUrl = getListenTranscriptUrl();
  if (transcriptUrl) {
    const link = el('a', 'listen__transcript', { href: transcriptUrl });
    link.textContent = COPY.transcript;
    footer.append(link);
  }
  const announcer = el('span', 'listen__announcer visually-hidden', { role: 'status' });

  root.append(controls, seek, footer, announcer, audio);
  body.append(root);

  let failed = false;
  let dragging = false;
  // `play()` only requests playback: Pause and the bar hold wait for the
  // `playing` event, so a slow or broken source never looks like it plays.
  let loading = false;
  let started = false;
  let lastState = null;

  const isPlaying = () => started && !audio.paused && !audio.ended && !failed;
  const isLoading = () => loading && !started && !audio.paused && !failed;
  const duration = () => {
    const d = audio.duration;
    return Number.isFinite(d) && d > 0 ? d : NaN;
  };

  function syncHold(playing) {
    if (playing && !listen.release) listen.release = holdBottomBarVisible('audio');
    if (!playing) releaseHold();
  }

  function syncRate() {
    const text = formatRate(audio.playbackRate || 1);
    if (rate.textContent !== text) {
      rate.textContent = text;
      rate.setAttribute('aria-label', `Speed ${text}`);
    }
  }

  function sync() {
    const playing = isPlaying();
    const waiting = !playing && isLoading();
    const state = (playing && 'playing') || (waiting && 'loading') || 'paused';
    if (state !== lastState) {
      lastState = state;
      play.innerHTML = { playing: PAUSE_ICON, loading: STOP_ICON, paused: PLAY_ICON }[state];
      play.setAttribute('aria-label', { playing: COPY.pause, loading: COPY.loading, paused: COPY.play }[state]);
      root.classList.toggle('listen--playing', playing);
      root.classList.toggle('listen--loading', waiting);
    }
    syncHold(playing);
    const d = duration();
    const current = audio.currentTime || 0;
    time.textContent = Number.isNaN(d)
      ? formatTime(current)
      : `${formatTime(current)} / ${formatTime(d)}`;
    seek.disabled = Number.isNaN(d) || failed;
    seek.max = Number.isNaN(d) ? '0' : String(d);
    if (!dragging) seek.value = String(Math.min(current, d || 0));
    seek.setAttribute('aria-valuetext', `${formatTime(current)} of ${formatTime(d)}`);
    const progress = Number.isNaN(d) ? 0 : Math.min(1, current / d);
    root.style.setProperty('--listen-progress', `${(progress * 100).toFixed(2)}%`);
    syncRate();
  }

  function stopped() {
    loading = false;
    started = false;
  }

  function showError() {
    if (failed) return;
    failed = true;
    stopped();
    root.classList.add('listen--error');
    message.textContent = COPY.error;
    retry.hidden = false;
    sync();
  }

  function clearError() {
    failed = false;
    root.classList.remove('listen--error');
    message.textContent = '';
    retry.hidden = true;
  }

  function start() {
    loading = true;
    started = false;
    let result;
    try {
      result = audio.play();
    } catch (error) {
      showError();
      return;
    }
    if (result && typeof result.catch === 'function') {
      result.catch((error) => {
        if (signal.aborted || error?.name === 'AbortError') return;
        // A blocked play() is not a broken file: stay paused, honestly.
        if (error?.name === 'NotAllowedError') {
          stopped();
          sync();
        } else showError();
      });
    }
  }

  function reload() {
    const focusWasOnRetry = document.activeElement === retry;
    clearError();
    if (focusWasOnRetry) play.focus();
    const speed = audio.playbackRate || 1;
    audio.load();
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
    start();
  }

  function seekTo(seconds) {
    const d = duration();
    if (Number.isNaN(d)) return;
    audio.currentTime = Math.max(0, Math.min(d, seconds));
    sync();
  }

  on(play, 'click', () => {
    if (failed) {
      reload();
      return;
    }
    if (isPlaying() || isLoading()) {
      stopped();
      audio.pause();
    } else start();
    sync();
  });
  on(rate, 'click', () => {
    const index = LISTEN_RATES.indexOf(audio.playbackRate);
    const next = LISTEN_RATES[(index + 1) % LISTEN_RATES.length];
    audio.defaultPlaybackRate = next;
    audio.playbackRate = next;
    syncRate();
    announcer.textContent = `Speed ${formatRate(next)}`;
  });
  on(close, 'click', () => handle.close({ restoreFocus: true }));
  on(retry, 'click', reload);
  // Release anywhere (or a cancelled gesture) ends the drag, not just on the thumb.
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    sync();
  };
  on(seek, 'pointerdown', () => { dragging = true; });
  ['pointerup', 'pointercancel'].forEach((type) => on(window, type, endDrag));
  on(seek, 'lostpointercapture', endDrag);
  on(seek, 'change', endDrag);
  on(seek, 'input', () => seekTo(Number(seek.value)));
  on(seek, 'keydown', (event) => {
    const d = duration();
    if (Number.isNaN(d)) return;
    const now = audio.currentTime || 0;
    const target = {
      ArrowLeft: now - SEEK_STEP,
      ArrowDown: now - SEEK_STEP,
      ArrowRight: now + SEEK_STEP,
      ArrowUp: now + SEEK_STEP,
      PageDown: now - SEEK_PAGE,
      PageUp: now + SEEK_PAGE,
      Home: 0,
      End: d,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    seekTo(target);
  });
  on(root, 'keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    handle.close({ restoreFocus: true });
  });

  on(audio, 'playing', () => {
    loading = false;
    started = true;
  });
  // Media events are queued: a stale `pause`/`ended` can arrive after a newer
  // play() request, so trust the element's current state, not the event.
  // Not `emptied`: `load()` on retry queues it after the new play() request.
  on(audio, 'pause', () => { if (audio.paused) stopped(); });
  on(audio, 'ended', () => { if (audio.ended) stopped(); });
  [
    'play', 'playing', 'pause', 'ended', 'timeupdate', 'durationchange',
    'loadedmetadata', 'ratechange', 'seeked', 'emptied',
  ].forEach((type) => on(audio, type, sync));
  on(audio, 'error', showError);

  // Pressing Listen is intent: fetch metadata (duration) only, never play.
  if (audio.preload === 'none') audio.preload = 'metadata';
  if (audio.error) showError();
  sync();
}

/**
 * Drops the cached element and its source, so a later init (for example with
 * changed metadata) starts from a fresh `<audio>`. Close/reopen keeps it.
 */
function resetAudio() {
  const { audio } = listen;
  listen.audio = null;
  listen.src = '';
  if (!audio) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  audio.remove();
}

/**
 * Closes the player (pausing playback). Used on `pagehide` and in tests.
 *
 * @param {{ restoreFocus?: boolean }} [options]
 */
export function closeListen(options = { restoreFocus: false }) {
  if (listen.handle) listen.handle.close(options);
  else {
    listen.audio?.pause();
    releaseHold();
  }
}

/**
 * @param {MouseEvent} event
 * @param {object} ctx bottom-bar action context
 */
function onActivate(event, ctx) {
  const trigger = event.currentTarget;
  if (listen.handle) {
    listen.handle.close({ restoreFocus: true });
    return;
  }
  const controller = new AbortController();
  let current = null;
  const handle = ctx.expand({
    trigger,
    label: COPY.region,
    // Listen hides while the player is open, so focus always moves in.
    focus: true,
    content: (body, entry) => buildPlayer(body, entry, controller.signal),
    onClose: () => {
      controller.abort();
      listen.audio?.pause();
      releaseHold();
      trigger?.removeAttribute('aria-controls');
      if (listen.handle === current) listen.handle = null;
    },
  });
  if (!handle) return;
  current = handle;
  listen.handle = handle;
  handle.element.id = PLAYER_ID;
  trigger?.setAttribute('aria-controls', PLAYER_ID);
}

let unregister = null;

/**
 * Registers the Listen action. Idempotent.
 *
 * @param {{ doc?: Document }} [options]
 * @returns {function(): void|false} unregister, or false when rejected
 */
export default function initListen({ doc = document } = {}) {
  if (unregister) return unregister;
  listen.src = getListenAudioUrl(doc);
  const result = registerBottomBarAction({
    id: LISTEN_ID,
    label: COPY.action,
    icon: LISTEN_ICON,
    order: BOTTOM_BAR_ORDER.listen,
    templates: [...LISTEN_TEMPLATES],
    isAvailable: () => Boolean(listen.src),
    onActivate,
  });
  if (!result) return false;
  const onPageHide = () => closeListen({ restoreFocus: false });
  window.addEventListener('pagehide', onPageHide);
  // Each cleanup tears down only its own registration, once: a stale
  // callback kept from before a re-init (or a reentrant call) is a no-op.
  const cleanup = () => {
    if (unregister !== cleanup) return;
    unregister = null;
    window.removeEventListener('pagehide', onPageHide);
    closeListen({ restoreFocus: false });
    resetAudio();
    result();
  };
  unregister = cleanup;
  return cleanup;
}
