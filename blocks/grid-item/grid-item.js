import { createOptimizedPicture } from '../../scripts/aem.js';
import initChromaticHover from '../../scripts/utils/chromatic-hover.js';
import {
  buildPlayIcon,
  createExternalArrow,
  getAuthoredCells,
  getCellLinkHref,
  getCellMedia,
  getCellText,
  getSection,
  isAuthoredVideo,
  setGhostText,
  toSafeHttpUrl,
} from '../../scripts/utils/utils.js';

/**
 * Cards top out near 462px CSS. One 2× source covers that at every viewport.
 *
 * @type {{ width: string }[]}
 */
export const GRID_ITEM_IMAGE_BREAKPOINTS = [{ width: '960' }];

/**
 * Data used to build a grid item. Parsed from a key/value block, a layout row,
 * or JSON (Content Grid).
 *
 * @typedef {object} GridItemData
 * @property {string} [title]
 * @property {string} [href] Item URL; omit for a non-linked card
 * @property {string} [subhead]
 * @property {string} [contentType] Authored section label; resolved to a known
 *   section inside buildGridItem and shown inside the card, not as its own link
 * @property {Element} [mediaElement] `<picture>` or `<img>` from AEM
 * @property {string} [imageUrl] Image URL from JSON (Content Grid)
 * @property {string} [imageAlt]
 * @property {boolean} [isVideo] True when authors set Is Video (Show Video Icon is an alias)
 * @property {string} [tryNowHref] Launch URL for a live experiment; adds Learn more
 *   and Try now actions to the card
 * @property {string} [status] Experiment status; Try now needs Live, Available,
 *   Launched, Released or Published
 * @property {boolean} [peek] Show card actions (Learn more, plus Try now when
 *   eligible) even without a Try now URL
 */

/**
 * Statuses that allow Try now. Anything else (blank, Draft, Upcoming, unknown)
 * shows Learn more only, so an unreleased project never gets a launch link.
 */
const LAUNCH_STATUS = /^(live|available|launched|released|published)$/i;

/**
 * Whether a card with this status may offer Try now. Requires an explicit,
 * recognized launchable status.
 *
 * @param {string} [status]
 * @returns {boolean}
 */
export function canLaunch(status) {
  return LAUNCH_STATUS.test(String(status || '').trim());
}

/**
 * Reads authored key/value rows from a grid-item block.
 *
 * @param {Element} block The grid-item block element
 * @returns {GridItemData}
 */
export function getGridItemData(block) {
  const cells = getAuthoredCells(block);
  return {
    title: getCellText(cells.title),
    href: getCellLinkHref(cells.title),
    subhead: getCellText(cells.subhead),
    // Prefer Content Type; fall back to legacy Category for existing draft tables.
    contentType: getCellText(cells['content-type'] || cells.category),
    mediaElement: getCellMedia(cells.image),
    isVideo: isAuthoredVideo(cells),
    tryNowHref: getCellLinkHref(cells['try-now']),
    status: getCellText(cells.status),
    peek: block.classList.contains('peek'),
  };
}

/**
 * Appends a visually hidden hint so each action has a unique accessible name.
 *
 * @param {Element} link
 * @param {string} text
 */
function appendHiddenText(link, text) {
  const hint = document.createElement('span');
  hint.className = 'visually-hidden';
  hint.textContent = text;
  link.append(hint);
}

/**
 * Builds the Learn more / Try now actions. Both are real, separate links;
 * neither is nested inside the card link.
 *
 * @param {{ title: string, learnMoreHref: string, tryNowHref: string }} options
 * @returns {HTMLDivElement|null} Null when there is nothing to link to
 */
function buildActions({ title, learnMoreHref, tryNowHref }) {
  if (!learnMoreHref && !tryNowHref) return null;
  const actions = document.createElement('div');
  actions.className = 'grid-item__actions';

  if (learnMoreHref) {
    const learnMore = document.createElement('a');
    learnMore.className = 'grid-item__action grid-item__action--learn-more button button--outline';
    learnMore.href = learnMoreHref;
    learnMore.textContent = 'Learn more';
    if (title) appendHiddenText(learnMore, `: ${title}`);
    actions.append(learnMore);
  }

  if (tryNowHref) {
    const tryNow = document.createElement('a');
    tryNow.className = 'grid-item__action grid-item__action--try-now button';
    tryNow.href = tryNowHref;
    tryNow.target = '_blank';
    tryNow.rel = 'noopener noreferrer';
    tryNow.textContent = 'Try now';
    if (title) appendHiddenText(tryNow, `: ${title}`);
    const arrow = createExternalArrow();
    arrow.classList.add('grid-item__action-arrow');
    tryNow.append(arrow);
    appendHiddenText(tryNow, ' (opens in a new tab)');
    actions.append(tryNow);
  }

  return actions;
}

/**
 * Keeps the Peek overlay aligned with the artwork. The image's offset depends
 * on the optional content-type label, so it is measured, not assumed.
 *
 * @param {Element} root The grid-item
 */
function trackArtwork(root) {
  const image = root.querySelector('.grid-item__image');
  if (!image || typeof ResizeObserver !== 'function') return;
  const observer = new ResizeObserver(() => {
    const top = image.getBoundingClientRect().top - root.getBoundingClientRect().top;
    root.style.setProperty('--grid-item-art-top', `${top}px`);
    root.style.setProperty('--grid-item-art-height', `${image.offsetHeight}px`);
  });
  observer.observe(image);
  observer.observe(root);
}

const PEEK_DISMISSED = 'grid-item--peek-dismissed';
const dismissibleCards = new WeakSet();

/**
 * Lets Escape hide the Peek overlay in place (WCAG 1.4.13) without moving
 * focus. It stays hidden until the pointer or focus next enters the card
 * from outside.
 *
 * @param {Element} root The grid-item
 */
function makePeekDismissible(root) {
  if (dismissibleCards.has(root)) return;
  dismissibleCards.add(root);
  const dismiss = (event) => {
    if (event.key === 'Escape') root.classList.add(PEEK_DISMISSED);
  };
  // Keyboard focus inside the card; the document listener covers hover-only.
  root.addEventListener('keydown', dismiss);
  root.addEventListener('pointerenter', () => {
    root.classList.remove(PEEK_DISMISSED);
    document.addEventListener('keydown', dismiss);
  });
  root.addEventListener('pointerleave', () => {
    document.removeEventListener('keydown', dismiss);
  });
  root.addEventListener('focusin', (event) => {
    if (!root.contains(event.relatedTarget)) root.classList.remove(PEEK_DISMISSED);
  });
}

/**
 * Builds grid-item markup from data and writes it into `root`.
 *
 * @param {GridItemData} [data]
 * @param {Element} [root] Element to fill; a new `div.grid-item` if omitted
 * @returns {Element} The filled root
 */
export function buildGridItem(data = {}, root = document.createElement('div')) {
  const title = data.title || '';
  const href = toSafeHttpUrl(data.href);
  const contentType = getSection(data.contentType);
  const subhead = data.subhead || '';
  const isVideo = Boolean(data.isVideo);
  let mediaElement = data.mediaElement || null;
  if (!mediaElement && data.imageUrl) {
    mediaElement = createOptimizedPicture(
      data.imageUrl,
      data.imageAlt || '',
      false,
      GRID_ITEM_IMAGE_BREAKPOINTS,
    );
  }
  // Link the card only when a safe http(s) URL was provided.
  const mainTag = href ? 'a' : 'div';

  const template = document.createElement('template');
  template.innerHTML = `
    <${mainTag} class="grid-item__main">
      ${contentType ? `<span class="grid-item__content-type label">
        <span class="grid-item__content-type-swatch" aria-hidden="true"></span>
        <span class="grid-item__content-type-name"></span>
      </span>` : ''}
      <div class="grid-item__image"></div>
      <div class="grid-item__body">
        ${title ? '<p class="grid-item__title heading-6"><span class="grid-item__title-stack"><span class="grid-item__title-text"></span><span class="grid-item__title-underline" aria-hidden="true"></span></span></p>' : ''}
        ${subhead ? '<p class="grid-item__subhead body-md"></p>' : ''}
      </div>
    </${mainTag}>
  `.trim();
  const fragment = template.content;

  const main = fragment.querySelector('.grid-item__main');
  if (href) main.href = href;

  const image = fragment.querySelector('.grid-item__image');
  let playIcon;
  if (isVideo) {
    const { label, icon } = buildPlayIcon();
    main.prepend(label);
    image.append(icon);
    playIcon = icon;
  }

  // Move authored media into the card; keep the image alt from AEM.
  if (mediaElement) {
    if (playIcon) playIcon.before(mediaElement);
    else image.append(mediaElement);
  }

  // Assign copy via textContent rather than interpolating into HTML.
  if (contentType) {
    fragment.querySelector('.grid-item__content-type-name').textContent = contentType.label;
    root.dataset.contentType = contentType.slug;
  }

  if (title) {
    const titleEl = fragment.querySelector('.grid-item__title');
    titleEl.querySelector('.grid-item__title-text').textContent = title;
    setGhostText(titleEl.querySelector('.grid-item__title-underline'), title);
  }
  if (subhead) fragment.querySelector('.grid-item__subhead').textContent = subhead;

  const tryNowHref = canLaunch(data.status) ? toSafeHttpUrl(data.tryNowHref) : '';
  const actions = (data.peek || data.tryNowHref)
    ? buildActions({ title, learnMoreHref: href, tryNowHref })
    : null;
  if (actions) fragment.append(actions);

  root.classList.add('grid-item');
  root.classList.toggle('grid-item--has-actions', Boolean(actions));
  root.classList.remove(PEEK_DISMISSED);
  root.replaceChildren(fragment);
  if (actions) {
    trackArtwork(root);
    makePeekDismissible(root);
  }

  if (mediaElement) {
    const img = root.querySelector('.grid-item__image img');
    const trigger = root.querySelector('.grid-item__main');
    if (img) initChromaticHover(trigger, img);
  }

  return root;
}

/**
 * Decorates a grid-item block: key/value rows become a card (content-type
 * label, image, title, optional subhead). The card links when the title is a
 * link. The content-type label sits inside that link and is not its own link.
 * A `Try now` link row (or the `peek` variant) adds separate Learn more and
 * Try now actions; on fine-pointer devices they peek over the artwork on
 * hover or focus, elsewhere they are always shown below the card copy.
 * Try now also needs `Status: Live` (or Available, Launched, Released, Published).
 * Already-built cards (`.grid-item__main` present) are left as-is so nested
 * `loadBlock` from content-grid does not wipe `buildGridItem` output.
 *
 * @param {Element} block The grid-item block element
 */
export default function decorate(block) {
  if (block.querySelector('.grid-item__main')) return;
  buildGridItem(getGridItemData(block), block);
}
