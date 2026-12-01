/**
 * Video provider helpers shared by blocks that embed a YouTube or Adobe Video
 * Publishing Cloud (video.tv.adobe.com) player.
 */
import { loadScript } from '../aem.js';
import {
  getAuthoredCells,
  getCellLinkHref,
  getCellMedia,
  getCellText,
  toSafeHttpUrl,
} from './utils.js';

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_POSTER_PLACEHOLDER_WIDTH = 120;
const YOUTUBE_API_URL = 'https://www.youtube.com/iframe_api';
const YOUTUBE_AUTOPLAY_CHECK_DELAY = 1000;
const ADOBE_VIDEO_ORIGIN = 'https://video.tv.adobe.com';
const ADOBE_VIDEO_HOST = 'video.tv.adobe.com';
const ADOBE_POSTER_HOST = 'images-tv.adobe.com';
/** Numeric ID with an optional registered tracking suffix, e.g. 3477418t1. */
const ADOBE_VIDEO_PATH_REGEX = /^\/v\/(\d+(?:t\d+)?)(?:\/|$)/;
const DEFAULT_PLAY_LABEL = 'Play video';

/**
 * Extracts an 11-character YouTube video ID from a URL.
 * Supports watch, youtu.be, embed, and shorts URLs.
 *
 * @param {string} href Candidate URL
 * @returns {string} Video ID, or an empty string
 */
export function getYoutubeId(href) {
  if (!href) return '';
  try {
    const url = new URL(href);
    const host = url.hostname.replace(/^www\./, '');
    let id = '';

    if (host === 'youtu.be') {
      [id] = url.pathname.split('/').filter(Boolean);
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      id = url.searchParams.get('v') || '';
      if (!id) {
        const parts = url.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
          [, id] = parts;
        }
      }
    }

    return YOUTUBE_ID_RE.test(id) ? id : '';
  } catch {
    return '';
  }
}

/**
 * Extracts an Adobe Video Publishing Cloud ID from a video.tv.adobe.com URL.
 * Supports /v/{id}, /v/{id}/, extra path segments, query strings, and the
 * t{n} tracking suffix, which is kept because it is part of a valid embed URL.
 *
 * @param {string} href Candidate URL
 * @returns {string} Video ID such as `3503885` or `3477418t1`, or an empty string
 */
export function getAdobeVideoId(href) {
  if (!href) return '';
  try {
    const url = new URL(href);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    if (url.hostname.toLowerCase() !== ADOBE_VIDEO_HOST) return '';
    return url.pathname.match(ADOBE_VIDEO_PATH_REGEX)?.[1] || '';
  } catch {
    return '';
  }
}

/**
 * Identifies the video provider and ID for an authored URL.
 *
 * @param {string} href Candidate URL
 * @returns {{ provider: 'youtube'|'adobe', id: string, params: URLSearchParams }|null}
 * Provider, video ID, and the author's query params; null when unsupported
 */
export function getVideoSource(href) {
  const youtubeId = getYoutubeId(href);
  if (youtubeId) return { provider: 'youtube', id: youtubeId, params: new URLSearchParams() };
  const adobeId = getAdobeVideoId(href);
  if (adobeId) return { provider: 'adobe', id: adobeId, params: new URL(href).searchParams };
  return null;
}

/**
 * Whether the URL cell has human link text rather than the raw URL.
 *
 * @param {Element} [urlCell] YouTube URL value cell
 * @returns {boolean}
 */
function hasCustomLinkText(urlCell) {
  const href = getCellLinkHref(urlCell);
  const text = getCellText(urlCell);
  return Boolean(text) && text !== href && !/^https?:\/\//i.test(text);
}

/**
 * Accessible play-control name from the authored URL cell.
 * Uses custom link text when it is not the raw URL; otherwise includes the
 * video ID until the oEmbed title is fetched.
 *
 * @param {Element} [urlCell] Video URL value cell
 * @param {string} videoId Video ID
 * @returns {string}
 */
function getPlayLabel(urlCell, videoId) {
  if (hasCustomLinkText(urlCell)) return `Play video: ${getCellText(urlCell)}`;
  return videoId ? `${DEFAULT_PLAY_LABEL} ${videoId}` : DEFAULT_PLAY_LABEL;
}

/**
 * Iframe title derived from the play control name.
 *
 * @param {string} playLabel Button accessible name
 * @returns {string}
 */
function getPlayerTitle(playLabel) {
  return playLabel.replace(/^Play\s+(?:video:\s+)?/i, '').trim() || 'video';
}

/**
 * YouTube thumbnail URL for a video ID.
 *
 * @param {string} id YouTube video ID
 * @param {'maxresdefault'|'hqdefault'} [quality='maxresdefault']
 * @returns {string}
 */
function youtubePosterUrl(id, quality = 'maxresdefault') {
  return `https://img.youtube.com/vi/${encodeURIComponent(id)}/${quality}.jpg`;
}

/**
 * First picture or img in the block that is not in the YouTube URL cell.
 *
 * @param {Element} block The video block
 * @param {Element} [urlCell] YouTube URL value cell to skip
 * @returns {Element|null}
 */
function getAuthoredPosterMedia(block, urlCell) {
  return [...block.children]
    .flatMap((row) => [...row.children])
    .filter((cell) => cell !== urlCell)
    .map(getCellMedia)
    .find(Boolean) || null;
}

/**
 * Reads authored key/value rows from a video block.
 *
 * @param {Element} block The block element
 * @returns {object} Authored href, video source and ID, play label,
 * custom-label flag, poster media, and transcript cell
 */
export function getVideoData(block) {
  const cells = getAuthoredCells(block);
  const urlCell = cells['video-url'] ?? cells['youtube-url'];
  const href = getCellLinkHref(urlCell) || toSafeHttpUrl(getCellText(urlCell));
  const source = getVideoSource(href);
  return {
    href,
    source,
    videoId: source?.id || '',
    playLabel: getPlayLabel(urlCell, source?.id),
    hasCustomPlayLabel: hasCustomLinkText(urlCell),
    posterMedia: getAuthoredPosterMedia(block, urlCell),
    transcriptCell: cells.transcript,
  };
}

/**
 * YouTube CDN poster that falls back to hqdefault when maxres is missing.
 *
 * @param {string} videoId YouTube video ID
 * @returns {HTMLImageElement}
 */
function buildYoutubePoster(videoId) {
  const img = document.createElement('img');
  img.src = youtubePosterUrl(videoId);
  img.alt = '';
  img.width = 1280;
  img.height = 720;
  img.decoding = 'async';
  img.loading = 'lazy';

  let fallbackApplied = false;
  const useHqDefault = () => {
    if (fallbackApplied) return;
    fallbackApplied = true;
    img.src = youtubePosterUrl(videoId, 'hqdefault');
  };

  img.addEventListener('error', useHqDefault);
  img.addEventListener('load', () => {
    if (img.naturalWidth <= YOUTUBE_POSTER_PLACEHOLDER_WIDTH) useHqDefault();
  });

  return img;
}

/**
 * Adobe Video Publishing Cloud poster. The `format=jpeg` frame is small, so it
 * is shown first and upgraded from oEmbed `thumbnail_url` when available.
 *
 * @param {string} videoId Adobe video ID
 * @returns {HTMLImageElement}
 */
function buildAdobePoster(videoId) {
  const img = document.createElement('img');
  img.src = `${ADOBE_VIDEO_ORIGIN}/v/${encodeURIComponent(videoId)}?format=jpeg`;
  img.alt = '';
  img.width = 1280;
  img.height = 720;
  img.decoding = 'async';
  img.loading = 'lazy';
  return img;
}

/**
 * Adobe oEmbed thumbnail URL, only when it is an https image on the Adobe
 * video image CDN.
 *
 * @param {unknown} value Candidate thumbnail URL from oEmbed
 * @returns {string}
 */
function getAdobeThumbnailUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === ADOBE_POSTER_HOST ? url.href : '';
  } catch {
    return '';
  }
}

let youtubeApi;

/**
 * Loads the YouTube IFrame Player API once per page.
 *
 * @returns {Promise<object>} Resolves with `window.YT` when the API is ready
 */
function loadYoutubeApi() {
  if (!youtubeApi) {
    youtubeApi = new Promise((resolve, reject) => {
      if (window.YT?.Player) {
        resolve(window.YT);
        return;
      }
      const previousReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previousReady?.();
        resolve(window.YT);
      };
      loadScript(YOUTUBE_API_URL).catch(reject);
    });
    // Allow a retry on the next interaction if the script fails to load.
    youtubeApi.catch(() => { youtubeApi = undefined; });
  }
  return youtubeApi;
}

/**
 * Per-provider poster, oEmbed endpoint, and iframe settings.
 */
const PROVIDERS = {
  youtube: {
    buildPoster: buildYoutubePoster,
    oembedUrl(id) {
      const url = new URL('https://www.youtube.com/oembed');
      url.searchParams.set('format', 'json');
      url.searchParams.set('url', `https://www.youtube.com/watch?v=${id}`);
      return url;
    },
    embedSrc(id) {
      const params = new URLSearchParams({
        rel: '0',
        cc_load_policy: '1',
        autoplay: '1',
        playsinline: '1',
        enablejsapi: '1',
        origin: window.location.origin,
      });
      return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params}`;
    },
    allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
    warmup() {
      loadYoutubeApi().catch(() => {});
    },
    onEmbed(iframe) {
      loadYoutubeApi()
        .then((YT) => new YT.Player(iframe, {
          events: {
            onReady: ({ target }) => {
              target.playVideo();
              // iOS blocks playback with sound here; retry muted so it still starts.
              setTimeout(() => {
                const state = target.getPlayerState();
                if (state === YT.PlayerState.PLAYING || state === YT.PlayerState.BUFFERING) return;
                target.mute();
                target.playVideo();
              }, YOUTUBE_AUTOPLAY_CHECK_DELAY);
            },
          },
        }))
        .catch(() => {});
    },
  },
  adobe: {
    buildPoster: buildAdobePoster,
    oembedUrl(id) {
      const url = new URL(`${ADOBE_VIDEO_ORIGIN}/oembed`);
      url.searchParams.set('format', 'json');
      url.searchParams.set('url', `${ADOBE_VIDEO_ORIGIN}/v/${id}/`);
      return url;
    },
    embedSrc(id, authorParams) {
      // Keep authored player options (e.g. t, learn); always autoplay after the poster click.
      const params = new URLSearchParams(authorParams);
      if (!params.has('hidetitle')) params.set('hidetitle', '1');
      if (!params.has('captions')) params.set('captions', '1');
      params.set('autoplay', '1');
      return `${ADOBE_VIDEO_ORIGIN}/v/${encodeURIComponent(id)}/?${params}`;
    },
    allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
  },
};

/**
 * Fetches public oEmbed metadata. Returns empty fields on network or payload
 * failure so the play control and poster keep their fallbacks.
 *
 * @param {URL} url oEmbed endpoint URL
 * @returns {Promise<{ title: string, thumbnailUrl: unknown }>}
 */
async function fetchOembed(url) {
  const empty = { title: '', thumbnailUrl: '' };
  try {
    const resp = await window.fetch(url);
    if (!resp.ok) return empty;
    const payload = await resp.json();
    return {
      title: typeof payload.title === 'string' ? payload.title.replace(/\s+/g, ' ').trim() : '',
      thumbnailUrl: payload.thumbnail_url,
    };
  } catch {
    return empty;
  }
}

/**
 * Visually hidden live region used to announce player load.
 *
 * @returns {HTMLParagraphElement}
 */
export function buildStatus() {
  const status = document.createElement('p');
  status.className = 'visually-hidden';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  return status;
}

/**
 * Provider poster for a video source.
 *
 * @param {{ provider: string, id: string }} source From `getVideoSource`
 * @returns {HTMLImageElement}
 */
export function buildPoster(source) {
  return PROVIDERS[source.provider].buildPoster(source.id);
}

/**
 * Starts loading the provider's player API before activation, so playback
 * starts within the tap. No-op for providers without an API.
 *
 * @param {Element} control Play control
 * @param {{ provider: string }} source From `getVideoSource`
 */
export function bindWarmUp(control, source) {
  const { warmup } = PROVIDERS[source.provider];
  if (!warmup) return;
  ['pointerenter', 'touchstart', 'focus'].forEach((type) => {
    control.addEventListener(type, warmup, { once: true, passive: true });
  });
}

/**
 * Public oEmbed title and, for Adobe videos, the hi-res thumbnail URL.
 *
 * @param {{ provider: string, id: string }} source From `getVideoSource`
 * @returns {Promise<{ title: string, thumbnailUrl: string }>}
 */
export async function fetchVideoInfo(source) {
  const { title, thumbnailUrl } = await fetchOembed(
    PROVIDERS[source.provider].oembedUrl(source.id),
  );
  return {
    title,
    thumbnailUrl: source.provider === 'adobe' ? getAdobeThumbnailUrl(thumbnailUrl) : '',
  };
}

/**
 * Provider iframe (privacy-enhanced for YouTube) that autoplays once added.
 *
 * @param {{ provider: string, id: string, params: URLSearchParams }} source
 * @param {string} playLabel Play control name, used for the iframe title
 * @returns {HTMLIFrameElement}
 */
export function buildPlayerIframe(source, playLabel) {
  const provider = PROVIDERS[source.provider];
  const iframe = document.createElement('iframe');
  iframe.src = provider.embedSrc(source.id, source.params);
  iframe.title = getPlayerTitle(playLabel);
  iframe.allow = provider.allow;
  return iframe;
}

/**
 * Runs provider setup on an iframe already in the document.
 *
 * @param {HTMLIFrameElement} iframe From `buildPlayerIframe`
 * @param {{ provider: string }} source From `getVideoSource`
 */
export function startPlayer(iframe, source) {
  PROVIDERS[source.provider].onEmbed?.(iframe);
}
