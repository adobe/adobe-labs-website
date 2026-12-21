import { createOptimizedPicture } from '../../scripts/aem.js';
import { getCellMedia, getCellText } from '../../scripts/utils/utils.js';

const BREAKPOINTS = [
  { media: '(min-width: 600px)', width: '2000' },
  { width: '750' },
];

const DEFAULT_POSITION = 50;

/**
 * Data read from the authored before-after block. Authors place the before
 * image first and the after image second (same row or separate rows); any
 * cell without an image is used as the caption.
 *
 * @typedef {object} BeforeAfterData
 * @property {{ src: string, alt: string, media: Element }[]} images Up to two
 *   images, in order; `media` is the authored picture/img
 * @property {string} caption Optional caption text
 */

/**
 * Reads authored images (with their alt text) and an optional caption.
 * @param {Element} block The before-after block element
 * @returns {BeforeAfterData}
 */
export function getBeforeAfterData(block) {
  const images = [];
  const captions = [];

  [...block.children].forEach((row) => {
    [...row.children].forEach((cell) => {
      const media = getCellMedia(cell);
      const img = media?.tagName === 'IMG' ? media : media?.querySelector('img');
      if (img?.getAttribute('src')) {
        images.push({ src: img.getAttribute('src'), alt: img.getAttribute('alt') || '', media });
        return;
      }
      const text = getCellText(cell);
      if (text) captions.push(text);
    });
  });

  return { images: images.slice(0, 2), caption: captions.join(' ') };
}

/**
 * Clamps a value to a whole percentage between 0 and 100.
 * @param {number} value
 * @returns {number}
 */
export function clampPercent(value) {
  if (Number.isNaN(value)) return DEFAULT_POSITION;
  return Math.round(Math.min(100, Math.max(0, value)));
}

function isSameOrigin(src) {
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function buildPicture({ src, alt, media }) {
  // createOptimizedPicture keeps only the path, so cross-origin images stay as authored.
  const picture = isSameOrigin(src) || !media
    ? createOptimizedPicture(src, alt, false, BREAKPOINTS)
    : media;
  const img = picture.tagName === 'IMG' ? picture : picture.querySelector('img');
  // Keep the alt text readable on screen when an image fails to load.
  img?.addEventListener('error', () => {
    const layer = picture.parentElement;
    if (!layer || !alt) return;
    const fallback = document.createElement('p');
    fallback.className = 'before-after__fallback';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = alt;
    layer.classList.add('before-after__layer--broken');
    layer.append(fallback);
  }, { once: true });
  return picture;
}

function buildCaption(text) {
  if (!text) return null;
  const caption = document.createElement('figcaption');
  caption.className = 'before-after__caption';
  caption.textContent = text;
  return caption;
}

function buildSingle(block, image, caption) {
  const figure = document.createElement('figure');
  figure.className = 'before-after__figure';
  const media = document.createElement('div');
  media.className = 'before-after__media';
  media.append(buildPicture(image));
  figure.append(media);
  const captionEl = buildCaption(caption);
  if (captionEl) figure.append(captionEl);
  block.classList.add('before-after--single');
  block.replaceChildren(figure);
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Plays a short, one-time hint that the divider moves when the block first
 * scrolls into view. Skipped when the reader prefers reduced motion or has
 * already interacted.
 * @param {Element} block
 */
function setupIntro(block) {
  if (prefersReducedMotion() || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    if (block.dataset.interacted) return;
    block.classList.add('before-after--intro');
    block.addEventListener('animationend', () => block.classList.remove('before-after--intro'), { once: true });
  }, { threshold: 0.5 });
  observer.observe(block);
}

/**
 * Decorates the before-after block: the "before" image is layered over the
 * "after" image and clipped to the reveal percentage, with a visible divider.
 * A native range input drives it (arrows, Page Up/Down, Home/End, touch),
 * and the images can also be dragged with a pointer. One image renders on
 * its own with no control; no images hides the block.
 * @param {Element} block The before-after block element
 */
export default function decorate(block) {
  const { images, caption } = getBeforeAfterData(block);

  if (!images.length) {
    block.replaceChildren();
    block.hidden = true;
    return;
  }

  if (images.length === 1) {
    buildSingle(block, images[0], caption);
    return;
  }

  const [before, after] = images;

  const figure = document.createElement('figure');
  figure.className = 'before-after__figure';
  figure.innerHTML = `
    <div class="before-after__stage">
      <div class="before-after__layer before-after__layer--after">
        <span class="before-after__label before-after__label--after" aria-hidden="true">After</span>
      </div>
      <div class="before-after__layer before-after__layer--before">
        <span class="before-after__label before-after__label--before" aria-hidden="true">Before</span>
      </div>
      <div class="before-after__divider" aria-hidden="true"><span class="before-after__handle"></span></div>
    </div>
    <div class="before-after__controls">
      <input class="before-after__range" type="range" min="0" max="100" step="1" value="${DEFAULT_POSITION}" aria-label="Before and after divider">
      <p class="before-after__status" aria-hidden="true"></p>
    </div>`;

  const stage = figure.querySelector('.before-after__stage');
  figure.querySelector('.before-after__layer--after').prepend(buildPicture(after));
  figure.querySelector('.before-after__layer--before').prepend(buildPicture(before));
  const range = figure.querySelector('.before-after__range');
  const status = figure.querySelector('.before-after__status');

  const captionEl = buildCaption(caption);
  if (captionEl) figure.append(captionEl);

  const markInteracted = () => {
    block.dataset.interacted = 'true';
    block.classList.remove('before-after--intro');
  };

  const setPosition = (value) => {
    const percent = clampPercent(value);
    range.value = String(percent);
    range.setAttribute('aria-valuetext', `${percent}% before`);
    status.textContent = `${percent}% before · ${100 - percent}% after`;
    block.style.setProperty('--before-after-position', `${percent}%`);
  };

  range.addEventListener('input', () => {
    markInteracted();
    setPosition(Number(range.value));
  });

  const isDragging = () => stage.classList.contains('before-after__stage--dragging');

  const positionFromPointer = (event) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    setPosition(((event.clientX - rect.left) / rect.width) * 100);
  };

  stage.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    markInteracted();
    stage.setPointerCapture?.(event.pointerId);
    stage.classList.add('before-after__stage--dragging');
    positionFromPointer(event);
  });
  stage.addEventListener('pointermove', (event) => {
    if (isDragging()) positionFromPointer(event);
  });
  const endDrag = (event) => {
    if (!isDragging()) return;
    stage.classList.remove('before-after__stage--dragging');
    stage.releasePointerCapture?.(event.pointerId);
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  setPosition(DEFAULT_POSITION);
  block.replaceChildren(figure);
  setupIntro(block);
}
