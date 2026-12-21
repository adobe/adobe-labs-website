/**
 * Listen (PRD `spec-audio`) source adapter.
 *
 * Listen sends nothing: it only reads the authored narration file URL and,
 * optionally, a transcript link from page metadata. Following the shared
 * service contract, a value is used only when it is written as an explicit
 * `https://` URL (or `http://localhost` / `http://127.0.0.1` for local
 * testing) or as a same-origin root path (`/media/narration.mp3`). Anything
 * else (empty, `off`, `TBD`, relative strings, other schemes) means "no
 * audio", so the Listen action never appears without a real file.
 *
 * DA media-browser links for this site are rewritten to the same-origin file
 * path, as `download-link` is.
 */
import { getMetadata } from '../aem.js';
import { toSiteFileUrl } from '../utils/utils.js';

/** Metadata keys for the narration file, in priority order. */
export const LISTEN_AUDIO_KEYS = Object.freeze(['listen-audio', 'audio']);

/** Metadata key for an optional transcript link. */
export const LISTEN_TRANSCRIPT_KEY = 'listen-transcript';

const ABSOLUTE = /^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]|$))/i;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1)$/;

/**
 * True for a root path on this origin: `/x`, never `//host` or `/\host`.
 *
 * @param {string} value
 * @returns {boolean}
 */
function isRootPath(value) {
  return value.startsWith('/') && !/^\/[/\\]/.test(value);
}

/**
 * Resolves an authored URL under the contract above. The literal prefix is
 * checked before parsing, so nothing is resolved against the page.
 *
 * @param {string} value Authored metadata value
 * @param {Location|URL} [loc] Page location (for the same-origin check)
 * @returns {string} Absolute URL, or '' when unavailable
 */
export function resolveListenUrl(value, loc = window.location) {
  const raw = String(value ?? '').trim();
  if (!raw || /\s/.test(raw)) return '';
  let url;
  try {
    if (isRootPath(raw)) {
      url = new URL(raw, loc.origin);
      if (url.origin !== loc.origin) return '';
    } else if (ABSOLUTE.test(raw)) {
      // Validate the URL as authored, before any DA rewrite can hide parts of it.
      const authored = new URL(raw);
      if (authored.username || authored.password) return '';
      const local = authored.protocol === 'http:' && LOCAL_HOST.test(authored.hostname);
      if (authored.protocol !== 'https:' && !local) return '';
      const site = toSiteFileUrl(authored.href);
      if (!site) return '';
      url = new URL(site);
      if (url.href !== authored.href) {
        // DA link rewritten to a site path: it must stay a plain root path on
        // this origin (a decoded `//host` path would otherwise leave it).
        const here = window.location.origin;
        if (url.origin !== here || !isRootPath(url.pathname)) return '';
        url = new URL(`${url.pathname}${url.search}`, loc.origin);
        if (url.origin !== loc.origin) return '';
      }
    } else {
      return '';
    }
  } catch {
    return '';
  }
  if (url.username || url.password) return '';
  if (url.pathname === '/' && !url.search) return '';
  return url.href;
}

/**
 * Narration file URL from page metadata (`listen-audio`, then `audio`).
 *
 * @param {Document} [doc]
 * @returns {string} '' when the page has no usable audio
 */
export function getListenAudioUrl(doc = document) {
  const loc = doc.defaultView?.location || window.location;
  const key = LISTEN_AUDIO_KEYS.find((name) => getMetadata(name, doc).trim());
  return key ? resolveListenUrl(getMetadata(key, doc), loc) : '';
}

/**
 * Optional transcript link: an in-page `#id` that exists, or a URL that
 * passes the same rules as the audio file.
 *
 * @param {Document} [doc]
 * @returns {string} '' when absent or unusable
 */
export function getListenTranscriptUrl(doc = document) {
  const value = getMetadata(LISTEN_TRANSCRIPT_KEY, doc).trim();
  if (!value) return '';
  if (value.startsWith('#')) {
    let id = '';
    try {
      id = decodeURIComponent(value.slice(1));
    } catch {
      return '';
    }
    return id && doc.getElementById(id) ? value : '';
  }
  return resolveListenUrl(value, doc.defaultView?.location || window.location);
}
