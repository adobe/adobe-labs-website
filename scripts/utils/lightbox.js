/**
 * @file Image lightbox. A block calls `attachLightbox()` on an image's media
 * container to make the image open full-viewport in a modal `<dialog>`.
 * Shared from `/scripts/` so any block can opt in without a cross-block import.
 */
import { loadCSS } from '../aem.js';
import { fromHTML } from './utils.js';

const OPEN_CLASS = 'lightbox-open';

/** Spectrum 2 close icon (20px), exported from the design. */
const CLOSE_ICON = `
  <svg class="lightbox__close-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M11.06 10.002 16.267 4.796a.75.75 0 1 0-1.06-1.061L10 8.941 4.793 3.735a.75.75 0 1 0-1.06 1.06l5.206 5.207-5.206 5.206a.75.75 0 1 0 1.06 1.06L10 11.063l5.207 5.206a.75.75 0 1 0 1.06-1.06z"/>
  </svg>`;

/**
 * Loads the lightbox stylesheet. `loadCSS` dedupes, so repeat calls are cheap.
 *
 * @returns {Promise<void>}
 */
function loadLightboxCSS() {
  return loadCSS(`${window.hlx?.codeBasePath ?? ''}/styles/lightbox.css`);
}

/**
 * The original-size file for an EDS media image. The page keeps its width-limited
 * renditions; leaving `width` off makes the media bus serve the source dimensions,
 * still compressed (WebP, with the original format as the fallback).
 *
 * @param {URL} url Media URL of the page image
 * @param {string} alt
 * @returns {HTMLPictureElement}
 */
function buildOriginalPicture(url, alt) {
  const { origin, pathname } = url;
  const ext = pathname.split('.').pop();
  const picture = document.createElement('picture');
  const webp = document.createElement('source');
  webp.type = 'image/webp';
  webp.srcset = `${origin}${pathname}?format=webply&optimize=medium`;
  const img = document.createElement('img');
  img.src = `${origin}${pathname}?format=${ext}&optimize=medium`;
  img.alt = alt;
  img.loading = 'eager';
  picture.append(webp, img);
  return picture;
}

/**
 * Shows the page's already-loaded rendition at the enlarged size while the
 * original-size file downloads, then fades the original in over it. The
 * placeholder is hidden once the original loads, so it never shows through
 * transparent pixels; if the original fails, the placeholder stays.
 *
 * @param {HTMLImageElement} img Image shown on the page
 * @param {HTMLPictureElement} picture Original-size picture
 * @param {HTMLImageElement} enlarged The `<img>` inside `picture`
 * @returns {HTMLDivElement}
 */
function buildPreviewFrame(img, picture, enlarged) {
  const frame = document.createElement('div');
  frame.className = 'lightbox__frame';

  const placeholder = document.createElement('img');
  placeholder.className = 'lightbox__image lightbox__placeholder';
  placeholder.src = img.currentSrc || img.src;
  placeholder.alt = '';
  placeholder.setAttribute('aria-hidden', 'true');
  placeholder.setAttribute('width', enlarged.getAttribute('width'));
  placeholder.setAttribute('height', enlarged.getAttribute('height'));

  picture.classList.add('lightbox__original');
  enlarged.addEventListener('load', () => frame.classList.add('is-loaded'), { once: true });

  frame.append(placeholder, picture);
  return frame;
}

/**
 * The enlarged image at its original size. Images not served from the media bus
 * (no `media_` path) are cloned as-is, since the query params would not apply.
 *
 * @param {HTMLImageElement} img Image shown on the page
 * @returns {Element} Preview frame, `<picture>` or `<img>` for the dialog
 */
function buildEnlargedImage(img) {
  const url = new URL(img.currentSrc || img.src, window.location.href);
  const media = url.pathname.includes('/media_')
    ? buildOriginalPicture(url, img.alt)
    : Object.assign(img.cloneNode(), { loading: 'eager' });

  // EDS writes the source asset's dimensions to `width`/`height`. They reserve
  // space while the file loads; without them the loaded file sets the size.
  const enlarged = media.querySelector('img') || media;
  const width = img.getAttribute('width');
  const height = img.getAttribute('height');
  if (width && height) {
    enlarged.setAttribute('width', width);
    enlarged.setAttribute('height', height);
  } else {
    enlarged.removeAttribute('width');
    enlarged.removeAttribute('height');
  }
  enlarged.className = 'lightbox__image';

  // Only a media-bus image downloads a new file, and the placeholder needs the
  // dimensions to take the enlarged image's size rather than its own.
  if (!media.matches('picture') || !width || !height) return media;
  return buildPreviewFrame(img, media, enlarged);
}

/**
 * Gives the enlarged image the same CR pin as the page image, when the page image
 * has one. Content Credentials is a large, conditionally-loaded feature (the c2pa
 * WASM bundle); importing it here only happens for an image that is already
 * pinned, so opening a lightbox elsewhere on the page never pulls it in.
 *
 * @param {HTMLImageElement} img The on-page image the lightbox was opened for.
 * @param {Element} enlarged The node `buildEnlargedImage` built for it.
 * @returns {Promise<void>}
 */
async function attachCrPin(img, enlarged) {
  if (!img.closest('.cr-pin-image')) return;

  // The frame (a placeholder plus the fading-in original) or a bare `<picture>` —
  // never the plain `<img>` clone used for an image that is not from the media bus.
  const wrapper = enlarged.matches('.lightbox__frame, picture') ? enlarged : null;
  if (!wrapper) return;

  try {
    const { attachLightboxCrPin } = await import('../features/content-credentials/content-credentials.js');
    attachLightboxCrPin(img, wrapper);
  } catch {
    // The CR pin is an enhancement; the lightbox still works without it.
  }
}

/**
 * Removes the dialog once its exit transition (if any) has finished.
 *
 * @param {HTMLDialogElement} dialog
 * @returns {Promise<void>}
 */
async function removeAfterTransition(dialog) {
  const animations = dialog.getAnimations?.({ subtree: true }) ?? [];
  await Promise.allSettled(animations.map((animation) => animation.finished));
  dialog.remove();
}

/**
 * Opens `img` enlarged in a modal dialog. Esc, the close button, or a click
 * outside the image closes it.
 *
 * @param {HTMLImageElement} img Image shown on the page
 * @param {object} [options]
 * @param {string} [options.description] Names the image in the dialog label;
 *   defaults to the image's alt text
 * @returns {Promise<HTMLDialogElement>} The open dialog
 */
export async function openLightbox(img, { description = img.alt } = {}) {
  await loadLightboxCSS();

  const label = description ? `Enlarged image: ${description}` : 'Enlarged image';
  const dialog = fromHTML(`
    <dialog class="lightbox">
      <button type="button" class="lightbox__close" aria-label="Close">${CLOSE_ICON}</button>
      <div class="lightbox__scroll">
        <div class="lightbox__media"></div>
      </div>
    </dialog>
  `);
  dialog.setAttribute('aria-label', label);

  const mediaSlot = dialog.querySelector('.lightbox__media');
  const enlarged = buildEnlargedImage(img);
  mediaSlot.append(enlarged);
  await attachCrPin(img, enlarged);

  dialog.querySelector('.lightbox__close').addEventListener('click', () => dialog.close());
  // The dialog fills the viewport, so anything that is not the image (or the CR pin,
  // when there is one) is "backdrop".
  dialog.addEventListener('click', (event) => {
    if (!event.target.closest('.lightbox__image, .lightbox__close, .cr-pin-image')) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove(OPEN_CLASS);
    removeAfterTransition(dialog);
  }, { once: true });

  document.body.append(dialog);
  dialog.showModal();
  document.documentElement.classList.add(OPEN_CLASS);
  return dialog;
}

/**
 * Makes the image inside `media` open in the lightbox. Adds a full-cover
 * button over the image (rather than wrapping it) so features that wrap the
 * `<picture>` themselves — such as the content credentials pin — keep working.
 * The button is added once the stylesheet has loaded, so it never shows unstyled.
 *
 * @param {Element} media Container holding the image; becomes the positioning context
 * @returns {Promise<HTMLButtonElement|null>} The trigger, or null when there is no image
 */
export async function attachLightbox(media) {
  const img = media?.querySelector('img');
  if (!img) return null;

  await loadLightboxCSS();

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'lightbox-trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  // An image with empty alt is named from its figure caption, so each trigger stays distinct.
  const description = img.alt
    || media.closest('figure')?.querySelector('figcaption')?.textContent.trim()
    || '';
  trigger.setAttribute('aria-label', description ? `Enlarge image: ${description}` : 'Enlarge image');
  trigger.addEventListener('click', async () => {
    const dialog = await openLightbox(img, { description });
    // Safari does not focus a clicked button, so the browser would otherwise
    // return focus to <body> on close.
    dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }), { once: true });
  });

  media.classList.add('lightbox-media');
  media.append(trigger);
  return trigger;
}
