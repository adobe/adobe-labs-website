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

/** Pixels a touch must travel horizontally before it counts as a drag. */
const DRAG_THRESHOLD = 8;

let rangeCount = 0;

/**
 * Decorates the before-after block: the "after" image is layered over the
 * "before" image and clipped to the reveal percentage, with a visible
 * divider, so moving right reveals more of the after image. A labelled
 * native range input drives it (arrows, Page Up/Down, Home/End, touch), and
 * the images can also be dragged or tapped. One image renders on its own
 * with no control; no images hides the block. There is no autoplay.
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
  rangeCount += 1;
  const rangeId = `before-after-range-${rangeCount}`;

  const figure = document.createElement('figure');
  figure.className = 'before-after__figure';
  figure.innerHTML = `
    <div class="before-after__stage">
      <div class="before-after__layer before-after__layer--before">
        <span class="before-after__label before-after__label--before" aria-hidden="true">Before</span>
      </div>
      <div class="before-after__layer before-after__layer--after">
        <span class="before-after__label before-after__label--after" aria-hidden="true">After</span>
      </div>
      <div class="before-after__divider" aria-hidden="true"><span class="before-after__handle"></span></div>
    </div>
    <div class="before-after__controls">
      <label class="before-after__range-label" for="${rangeId}">Reveal the after image</label>
      <input class="before-after__range" id="${rangeId}" type="range" min="0" max="100" step="1" value="${DEFAULT_POSITION}">
      <p class="before-after__status" aria-hidden="true"></p>
    </div>`;

  const stage = figure.querySelector('.before-after__stage');
  figure.querySelector('.before-after__layer--before').prepend(buildPicture(before));
  figure.querySelector('.before-after__layer--after').prepend(buildPicture(after));
  const range = figure.querySelector('.before-after__range');
  const status = figure.querySelector('.before-after__status');

  const captionEl = buildCaption(caption);
  if (captionEl) figure.append(captionEl);

  const setPosition = (value) => {
    const percent = clampPercent(value);
    range.value = String(percent);
    range.setAttribute('aria-valuetext', `${percent}% revealed`);
    status.textContent = `${percent}% revealed`;
    block.style.setProperty('--before-after-position', `${percent}%`);
  };

  range.addEventListener('input', () => setPosition(Number(range.value)));

  const positionFromPointer = (event) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    setPosition(((event.clientX - rect.left) / rect.width) * 100);
  };

  /**
   * Active pointer gesture. Mouse and pen drag immediately. Touch waits until
   * a horizontal drag is recognized (or a tap completes) so a vertical swipe
   * scrolls the page without moving the divider. A second pointer (pinch)
   * abandons the gesture, and nothing moves until every pointer is lifted.
   * @type {{ id: number, x: number, y: number, start: string, dragging: boolean }|null}
   */
  let gesture = null;
  const activePointers = new Set();
  let multiTouch = false;

  const endGesture = (event) => {
    if (stage.hasPointerCapture?.(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    stage.classList.remove('before-after__stage--dragging');
    gesture = null;
  };

  const startDrag = (event) => {
    gesture.dragging = true;
    stage.setPointerCapture?.(event.pointerId);
    stage.classList.add('before-after__stage--dragging');
    positionFromPointer(event);
  };

  const releasePointer = (event) => {
    activePointers.delete(event.pointerId);
    if (!activePointers.size) multiTouch = false;
  };

  stage.addEventListener('pointerdown', (event) => {
    activePointers.add(event.pointerId);
    if (activePointers.size > 1) {
      multiTouch = true;
      if (gesture) {
        setPosition(Number(gesture.start));
        endGesture(event);
      }
      return;
    }
    if (multiTouch || event.button > 0) return;
    gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY, start: range.value, dragging: false,
    };
    if (event.pointerType !== 'touch') startDrag(event);
  });

  stage.addEventListener('pointermove', (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (gesture.dragging) {
      positionFromPointer(event);
      return;
    }
    const dx = Math.abs(event.clientX - gesture.x);
    const dy = Math.abs(event.clientY - gesture.y);
    if (dx >= DRAG_THRESHOLD && dx > dy) startDrag(event);
    else if (dy >= DRAG_THRESHOLD) endGesture(event);
  });

  stage.addEventListener('pointerup', (event) => {
    releasePointer(event);
    if (!gesture || event.pointerId !== gesture.id) return;
    // A touch that never became a drag or a vertical pan is a tap.
    if (!gesture.dragging) positionFromPointer(event);
    endGesture(event);
  });

  stage.addEventListener('pointercancel', (event) => {
    releasePointer(event);
    if (!gesture || event.pointerId !== gesture.id) return;
    // The browser took over (e.g. a vertical pan): put the split back.
    setPosition(Number(gesture.start));
    endGesture(event);
  });

  setPosition(DEFAULT_POSITION);
  block.replaceChildren(figure);
}
