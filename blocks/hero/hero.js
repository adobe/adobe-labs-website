import { getMetadata } from '../../scripts/aem.js';
import {
  buildPlayIcon,
  createExternalArrow,
  getAuthoredCells,
  getAuthoredVideoCell,
  getCellLinkHref,
  getCellMedia,
  getCellText,
  isArticleDetailPage,
  isAuthoredTrue,
  isExternalLink,
  setGhostText,
  toSafeHttpUrl,
  trackInteraction,
} from '../../scripts/utils/utils.js';
import {
  bindWarmUp,
  buildPlayerIframe,
  buildStatus,
  fetchVideoInfo,
  getVideoData,
  startPlayer,
} from '../../scripts/utils/video.js';
import { RECLASSIFY_EVENT } from '../../scripts/section-scroll/config-and-utils.js';

const REDUCED_MOTION_MQ = '(prefers-reduced-motion: reduce)';
const SVG_NS = 'http://www.w3.org/2000/svg';
const HEADLINE_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p']);
const HEADLINE_RICH_SELECTOR = 'a[href], h1, h2, h3, h4, h5, h6';

export const HERO_INTRO_FROST_ID = 'hero-intro-frost';

const BLACK_HOLD_MS = 150; // same as CSS media delay
export const HERO_INTRO_NAV_DELAY_MS = 375;
const BLUR_DURATION_MS = 750;
const FROST_DURATION_MS = 2100;
export const HERO_INTRO_DURATION_MS = 2475;
export const HERO_INTRO_FAST_MS = 400;
const SECTION_RISE_ANIMATION = 'hero-intro-section-rise';
const STACK_SECTION = '.hero-container:has(.hero-full-screen) + .section';
const BLUR_START_PX = 18;
const FROST_DISPLACE = 18;
const FROST_GRAIN_SIZE = 160; // higher = larger crystals
const FROST_FREQ = 10 / FROST_GRAIN_SIZE;
const FILTER_EPS = 0.01;

const VIDEO_PLAYER_CLASS = 'hero-video-player';
const PLAYING_CLASS = 'hero--playing';
const PROMOTED_VIDEO_CLASS = 'video--in-hero';
const CLOSE_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>';

let heroTranscriptCount = 0;

/** @type {number[]} */
let introTimers = [];
/** @type {number|undefined} */
let frostRaf;
/** @type {number|undefined} */
let paintRaf;
/** @type {number|undefined} */
let frostStartTs;
/** @type {SVGSVGElement|undefined} */
let frostSvg;
/** @type {SVGElement|undefined} */
let frostDisplace;
/** @type {HTMLElement|undefined} */
let mediaEl;
/** @type {((event: Event) => void)|undefined} */
let skipIntroHandler;
/** @type {((event: Event) => void)|undefined} */
let introScrollHandler;
/** @type {number|undefined} */
let fastTrackRaf;
/** True after the section-rise playback rate is scheduled. */
let sectionRiseFastTracked = false;

/**
 * Whether this hero sits in the first section of `main`.
 *
 * @param {Element} block Hero block
 * @returns {Element|null} That section, or null
 */
function firstSection(block) {
  const section = block.closest('main > .section');
  if (!section || section.parentElement.querySelector(':scope > .section') !== section) {
    return null;
  }
  return section;
}

/**
 * Data used to decorate a hero. Parsed from the positional AEM table:
 * row 1 is category, date, headline (link, heading, or paragraph), link label; row 2 is the image.
 * An optional key/value row (`Is Video` | `true`) adds a play icon.
 * `Show Video Icon` is an alias for that flag.
 *
 * @typedef {object} HeroData
 * @property {Element|null} image `<picture>` or `<img>` from AEM (source + alt)
 * @property {string} [category]
 * @property {string} [pageCategory] Category metadata string (article detail only)
 * @property {string} date
 * @property {string} headline
 * @property {string} headlineTag `h1`–`h6`, or `p` for default text
 * @property {string} href Article URL from the headline link
 * @property {string} linkLabel
 * @property {boolean} [isVideo]
 * @property {boolean} [videoPlayer] Hero plays the page's video block in place
 */

/**
 * Headline cell. A heading or link wins.
 * `wrapTextNodes` turns category, date, and the link label into paragraphs
 * before decorate, so a paragraph is the headline only when no heading or
 * link is present. Several paragraphs means the positional headline: the
 * third cell (category, date, headline, link label).
 *
 * @param {Element[]} cells Authored cells, video row removed
 * @returns {Element|undefined}
 */
function findHeadlineCell(cells) {
  const rich = cells.find((cell) => cell.querySelector(HEADLINE_RICH_SELECTOR));
  if (rich) return rich;

  const paragraphs = cells.filter((cell) => cell.querySelector('p'));
  if (paragraphs.length === 1) return paragraphs[0];

  const positional = cells[2];
  if (positional?.querySelector('p')) return positional;
  return undefined;
}

/**
 * Heading level from the headline cell.
 * An authored heading keeps its level. Default text (a paragraph or a bare link) is `p`.
 *
 * @param {Element} [cell] Headline cell
 * @returns {string}
 */
function getHeadlineTag(cell) {
  const tag = cell?.querySelector('h1, h2, h3, h4, h5, h6')?.tagName.toLowerCase();
  if (tag && HEADLINE_TAGS.has(tag)) return tag;
  return 'p';
}

/**
 * Fills one copy of the stack. The external arrow is kept with the last
 * word so it cannot wrap onto its own line.
 *
 * @param {HTMLElement} el Copy to fill
 * @param {string} text
 * @param {boolean} external Append the external-link arrow
 * @param {boolean} [ghost] Decorative copy; text is drawn by CSS
 */
function fillStackCopy(el, text, external, ghost = false) {
  const fill = (target, value) => {
    if (ghost) setGhostText(target, value);
    else target.prepend(value);
  };
  if (!external) {
    fill(el, text);
    return;
  }
  const trimmed = text.trim();
  const i = trimmed.lastIndexOf(' ');
  const end = document.createElement('span');
  end.className = 'hero__headline-end';
  const arrow = createExternalArrow();
  arrow.classList.add('hero__external-icon');
  end.append(arrow);
  fill(end, trimmed.slice(i + 1));
  el.append(end);
  fill(el, trimmed.slice(0, i + 1));
}

/**
 * Visible text stacked with an aria-hidden underline copy so both wrap
 * the same way. The copy's text and underline reveal live in CSS.
 *
 * @param {string} text
 * @param {{ stack: string, text: string, underline: string }} classNames
 * @param {boolean} [external] Append the external-link arrow to both copies
 * @returns {HTMLSpanElement}
 */
function createUnderlineStack(text, classNames, external = false) {
  const stack = document.createElement('span');
  stack.className = classNames.stack;
  const textEl = document.createElement('span');
  textEl.className = classNames.text;
  fillStackCopy(textEl, text, external);
  const underline = document.createElement('span');
  underline.className = classNames.underline;
  underline.setAttribute('aria-hidden', 'true');
  fillStackCopy(underline, text, external, true);
  stack.append(textEl, underline);
  return stack;
}

/**
 * Headline at the authored level. The card link wraps the hero; this
 * element only carries the title and its hover underline.
 *
 * @param {string} tag `h1`–`h6` or `p`
 * @param {string} text Headline text
 * @param {boolean} [external] Headline links off-site
 * @returns {HTMLElement}
 */
function createHeadline(tag, text, external = false) {
  const el = document.createElement(HEADLINE_TAGS.has(tag) ? tag : 'p');
  el.className = 'hero__headline';
  el.append(createUnderlineStack(text, {
    stack: 'hero__headline-stack',
    text: 'hero__headline-text',
    underline: 'hero__headline-underline',
  }, external));
  return el;
}

/**
 * Reads authored cells from a hero block.
 *
 * @param {Element} block The hero block element
 * @returns {HeroData}
 */
export function getHeroData(block) {
  const authored = getAuthoredCells(block);
  const videoCell = getAuthoredVideoCell(authored);
  const isVideo = isAuthoredTrue(videoCell);

  const skip = new Set();
  if (videoCell) {
    skip.add(videoCell);
    const labelCell = videoCell.previousElementSibling;
    if (labelCell) skip.add(labelCell);
  }

  const cells = [...block.querySelectorAll(':scope > div > div')]
    .filter((cell) => !skip.has(cell));
  const imageCell = cells.find((cell) => getCellMedia(cell));
  const headlineCell = findHeadlineCell(cells);
  const textCells = cells.filter((cell) => cell !== imageCell && cell !== headlineCell);
  const image = getCellMedia(imageCell);
  const category = getCellText(textCells[0]) || undefined;
  const date = getCellText(textCells[1]);
  const headline = getCellText(headlineCell);
  const headlineTag = getHeadlineTag(headlineCell);
  const href = getCellLinkHref(headlineCell);
  const linkLabel = getCellText(textCells[2]) || 'Read';

  return {
    image,
    category,
    date,
    headline,
    headlineTag,
    href,
    linkLabel,
    isVideo,
  };
}

/**
 * Builds hero markup from data and writes it into `root`.
 *
 * @param {HeroData} [data]
 * @param {Element} [root] Element to fill; a new `div` if omitted
 * @returns {Element} The filled root
 */
export function buildHero(data = {}, root = document.createElement('div')) {
  const href = toSafeHttpUrl(data.href);
  const category = data.category || '';
  const pageCategory = data.pageCategory || '';
  const date = data.date || '';
  const headline = data.headline || '';
  const headlineTag = data.headlineTag || 'p';
  const linkLabel = data.linkLabel || '';
  const videoPlayer = Boolean(data.videoPlayer);
  const isVideo = Boolean(data.isVideo) && !videoPlayer;
  const showCategory = Boolean(category) && Boolean(firstSection(root));

  const template = document.createElement('template');
  template.innerHTML = `
    <div class="hero__media"></div>
    <div class="hero__content">
      <div class="hero__top-row">
        <div class="hero__eyebrow">
          <svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 38 38" fill="none" aria-hidden="true" focusable="false">
            <circle cx="19" cy="19" r="19" fill="white"/>
          </svg>
        </div>
        <div class="hero__date"></div>
      </div>
      <div class="hero__copy">
        <p class="hero__category"></p>
      </div>
      <p class="hero__cta-text"></p>
    </div>
  `.trim();

  const fragment = template.content;

  const media = fragment.querySelector('.hero__media');
  if (data.image) media.append(data.image);
  else media.remove();

  const eyebrow = fragment.querySelector('.hero__eyebrow');

  if (!showCategory) {
    eyebrow.remove();
  } else {
    const contentType = document.createElement('span');
    contentType.className = 'hero__content-type';
    contentType.textContent = category;
    eyebrow.append(contentType);
  }

  if (isVideo) {
    const { label, icon } = buildPlayIcon();
    const content = fragment.querySelector('.hero__content');
    const insertBefore = content.querySelector('.hero__top-row, .hero__copy, .hero__cta-text');
    content.insertBefore(label, insertBefore);
    content.insertBefore(icon, insertBefore);
  }

  const dateEl = fragment.querySelector('.hero__date');
  if (date) dateEl.textContent = date;
  else dateEl.remove();

  const topRow = fragment.querySelector('.hero__top-row');
  if (!topRow.querySelector('.hero__eyebrow, .hero__date')) topRow.remove();

  const pageCategoryEl = fragment.querySelector('.hero__category');
  if (pageCategory) pageCategoryEl.textContent = pageCategory;
  else pageCategoryEl.remove();

  // A play button can't sit inside a link, so the video player keeps the
  // headline as a text link instead of wrapping the whole hero.
  const wrapperLink = href && !videoPlayer ? document.createElement('a') : null;
  if (wrapperLink) wrapperLink.href = href;
  const external = isExternalLink(wrapperLink);

  const copy = fragment.querySelector('.hero__copy');
  if (headline) {
    const headlineEl = createHeadline(headlineTag, headline, external);
    if (videoPlayer && href) {
      const link = document.createElement('a');
      link.className = 'hero__headline-link';
      link.href = href;
      link.append(...headlineEl.childNodes);
      headlineEl.append(link);
    }
    copy.append(headlineEl);
  }
  if (!copy.querySelector('.hero__category, .hero__headline')) copy.remove();

  const ctaText = fragment.querySelector('.hero__cta-text');
  if (wrapperLink && linkLabel) ctaText.textContent = linkLabel;
  else ctaText.remove();

  const blockChildren = [...fragment.children];

  let wrappedContent;
  if (wrapperLink) {
    wrapperLink.classList.add('hero__link-wrap');
    blockChildren.forEach((child) => wrapperLink.appendChild(child));
    // The link is named by its text, so the image inside it is decorative.
    // Avoids overly verbose and confusing link text for screen reader users.
    wrapperLink.querySelectorAll('.hero__media img').forEach((img) => { img.alt = ''; });
    // A visually-hidden hint inside this card is clipped out of the
    // accessibility tree. The name is the visible text, once, so the
    // external-link pass can append "(opens in a new tab)" to it.
    if (external) {
      const name = [
        isVideo ? 'Video article' : '',
        pageCategory,
        headline,
        linkLabel,
      ].filter(Boolean).join(', ');
      if (name) wrapperLink.setAttribute('aria-label', name);
    }
    wrappedContent = wrapperLink;
  } else {
    wrappedContent = document.createDocumentFragment();
    blockChildren.forEach((child) => wrappedContent.appendChild(child));
  }

  root.replaceChildren(wrappedContent);

  return root;
}

/**
 * The page's first video block, when the hero can play it. The hero decorates
 * first, so an already decorated block (no raw rows left) is skipped.
 *
 * @param {Element} block Hero block
 * @returns {{ video: Element, data: object }|null}
 */
function findHeroVideo(block) {
  const video = [...document.querySelectorAll('main .video')]
    .find((el) => !block.contains(el));
  if (!video || video.querySelector('.video__poster, .video__player')) return null;
  const data = getVideoData(video);
  return data.source ? { video, data } : null;
}

/**
 * Tells section scroll to reclassify, since the hero's height and its
 * cover pair change when the player opens or closes.
 */
function notifyLayoutChange() {
  document.dispatchEvent(new CustomEvent(RECLASSIFY_EVENT));
}

/**
 * Adds a play button that swaps the hero for the page video's player.
 * The video block keeps only its transcript, which names the button.
 *
 * @param {Element} block Hero block
 * @param {{ video: Element, data: object }} heroVideo From `findHeroVideo`
 */
function buildVideoPlayer(block, { video, data }) {
  const { source, hasCustomPlayLabel, transcriptCell } = data;
  let { playLabel } = data;

  heroTranscriptCount += 1;
  const transcriptId = `hero-video-transcript-${heroTranscriptCount}`;
  video.classList.add(PROMOTED_VIDEO_CLASS);
  video.dataset.transcriptId = transcriptId;
  const hasTranscript = Boolean(getCellText(transcriptCell));

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'hero__play';
  play.setAttribute('aria-label', playLabel);
  if (hasTranscript) play.setAttribute('aria-describedby', transcriptId);
  play.append(buildPlayIcon().icon);
  bindWarmUp(play, source);

  const content = block.querySelector('.hero__content');
  content.insertBefore(play, content.querySelector('.hero__top-row, .hero__copy'));

  const status = buildStatus();
  block.append(status);

  const close = () => {
    block.querySelector('.hero__stage')?.remove();
    block.classList.remove(PLAYING_CLASS);
    status.textContent = '';
    play.hidden = false;
    play.focus();
    notifyLayoutChange();
  };

  const open = () => {
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'hero__close';
    closeButton.setAttribute('aria-label', 'Close video');
    closeButton.innerHTML = CLOSE_ICON_SVG;
    closeButton.addEventListener('click', close);

    const bar = document.createElement('div');
    bar.className = 'hero__stage-bar';
    bar.append(closeButton);

    const iframe = buildPlayerIframe(source, playLabel);
    if (hasTranscript) iframe.setAttribute('aria-describedby', transcriptId);
    const player = document.createElement('div');
    player.className = 'hero__player';
    player.append(iframe);

    const stage = document.createElement('div');
    stage.className = 'hero__stage';
    stage.append(bar, player);

    play.hidden = true;
    block.classList.add(PLAYING_CLASS);
    block.append(stage);
    status.textContent = 'Video player loaded';
    iframe.focus();
    startPlayer(iframe, source);
    notifyLayoutChange();
  };

  play.addEventListener('click', () => {
    trackInteraction('video-play', window.location.href);
    open();
  });

  if (hasCustomPlayLabel) return;
  fetchVideoInfo(source).then(({ title }) => {
    if (!title) return;
    playLabel = `Play video: ${title}`;
    play.setAttribute('aria-label', playLabel);
  });
}

function svgEl(name, attrs) {
  const el = document.createElementNS(SVG_NS, name);
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  return el;
}

function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function applyMediaFilter(blurPx, displace) {
  frostDisplace?.setAttribute('scale', String(displace));
  if (!mediaEl) return;
  const parts = [];
  if (blurPx > FILTER_EPS) parts.push(`blur(${blurPx}px)`);
  if (displace > FILTER_EPS) parts.push(`url("#${HERO_INTRO_FROST_ID}")`);
  mediaEl.style.filter = parts.length ? parts.join(' ') : 'none';
}

function revealSecondSection() {
  const second = document.querySelector('main > .section:nth-of-type(2)');
  if (second instanceof HTMLElement && second.style.display === 'none') {
    second.style.display = '';
  }
}

function sectionIsHidden(section) {
  return section instanceof HTMLElement && section.style.display === 'none';
}

function unbindSkipClear() {
  if (!skipIntroHandler) return;
  document.querySelector('a.header__skip')?.removeEventListener('click', skipIntroHandler);
  skipIntroHandler = undefined;
}

/** Page load and scroll restoration are at the top when scrollY is 0. */
function isPageAtTop() {
  return window.scrollY <= 0;
}

function unbindIntroScroll() {
  if (!introScrollHandler) return;
  window.removeEventListener('scroll', introScrollHandler);
  introScrollHandler = undefined;
}

/**
 * Playback rate that finishes the remaining section rise in HERO_INTRO_FAST_MS.
 * A rate of 1 keeps the original timing when little time remains.
 *
 * @param {Animation} anim Section rise animation
 * @returns {number}
 */
function sectionRiseRate(anim) {
  const timing = anim.effect?.getComputedTiming();
  const end = Number(timing?.endTime) || 0;
  const current = typeof anim.currentTime === 'number' ? anim.currentTime : 0;
  const remaining = end - current;
  if (remaining <= HERO_INTRO_FAST_MS) return 1;
  return remaining / HERO_INTRO_FAST_MS;
}

/** Speeds the one section rise. Hero animations stay unchanged. */
function fastForwardSectionRise() {
  const stack = document.querySelector(STACK_SECTION);
  if (!stack || typeof stack.getAnimations !== 'function') return;
  const rise = stack.getAnimations()
    .find((anim) => anim.animationName === SECTION_RISE_ANIMATION);
  if (!rise) return;
  rise.playbackRate = sectionRiseRate(rise);
}

/**
 * Schedules one fast-track after the body step and the scroll latch are both set.
 * A second call does not write a new rate.
 */
function requestSectionFastTrack() {
  const root = document.documentElement;
  if (sectionRiseFastTracked) return;
  if (!root.classList.contains('hero-intro--body')) return;
  if (!root.classList.contains('hero-intro--scrolled')) return;
  sectionRiseFastTracked = true;
  fastTrackRaf = window.requestAnimationFrame(() => {
    fastTrackRaf = undefined;
    fastForwardSectionRise();
  });
}

/**
 * Latches scroll during the intro.
 * The section after the hero finishes its rise on a short timer.
 * The hero media animation keeps its original duration.
 */
function latchScrolledIntro() {
  document.documentElement.classList.add('hero-intro--scrolled');
  unbindIntroScroll();
  requestSectionFastTrack();
}

function onIntroScroll() {
  if (isPageAtTop()) return;
  latchScrolledIntro();
}

function bindIntroScroll() {
  unbindIntroScroll();
  introScrollHandler = onIntroScroll;
  window.addEventListener('scroll', introScrollHandler, { passive: true });
}

/**
 * On Safari and on all browsers on iPhones, the frost SVG filter
 * uses a lot of processing power (it runs on the CPU).
 * To avoid slowing down these devices, we don't use the filter
 * on them. The filter is only used on desktop Chrome and Firefox.
 *
 * @returns {boolean}
 */
function noFrostSVG() {
  return navigator.vendor === 'Apple Computer, Inc.';
}

/** Eases blur and displacement after the black hold. */
function tickFrost(now) {
  if (!frostDisplace && !mediaEl) return;
  if (!document.body.classList.contains('appear')) {
    frostRaf = window.requestAnimationFrame(tickFrost);
    return;
  }
  if (frostStartTs === undefined) frostStartTs = now;
  const elapsed = now - frostStartTs - BLACK_HOLD_MS;
  if (elapsed <= 0) {
    applyMediaFilter(BLUR_START_PX, FROST_DISPLACE);
    frostRaf = window.requestAnimationFrame(tickFrost);
    return;
  }
  const blurT = Math.min(1, elapsed / BLUR_DURATION_MS);
  const frostT = Math.min(1, elapsed / FROST_DURATION_MS);
  const blurPx = BLUR_START_PX * (1 - easeOutCubic(blurT));
  const displace = FROST_DISPLACE * (frostT >= 1 ? 0 : 1 - easeInOutCubic(frostT));
  applyMediaFilter(blurPx, displace);
  if (blurT < 1 || frostT < 1) {
    frostRaf = window.requestAnimationFrame(tickFrost);
    return;
  }
  applyMediaFilter(0, 0);
  frostRaf = undefined;
}

function injectFrost() {
  if (document.getElementById(HERO_INTRO_FROST_ID)) return;
  frostSvg = svgEl('svg', {
    class: 'hero-intro-frost',
    'aria-hidden': 'true',
    focusable: 'false',
    width: '0',
    height: '0',
  });
  // Filter region is 20% larger than the image so displacement is not clipped
  // at the edge. Ancestor overflow:hidden does not replace this bleed.
  const filter = svgEl('filter', {
    id: HERO_INTRO_FROST_ID,
    'color-interpolation-filters': 'sRGB',
    filterUnits: 'objectBoundingBox',
    primitiveUnits: 'userSpaceOnUse',
    x: '-0.2',
    y: '-0.2',
    width: '1.4',
    height: '1.4',
  });
  frostDisplace = svgEl('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'noise',
    scale: String(FROST_DISPLACE),
    xChannelSelector: 'R',
    yChannelSelector: 'G',
  });
  filter.append(
    svgEl('feTurbulence', {
      type: 'fractalNoise',
      baseFrequency: String(FROST_FREQ),
      numOctaves: '2',
      result: 'noise',
      seed: '1',
    }),
    frostDisplace,
  );
  frostSvg.append(filter);
  document.body.append(frostSvg);
  frostStartTs = undefined;
  frostRaf = window.requestAnimationFrame(tickFrost);
}

/** Removes intro classes, the frost SVG, rAF, and timers. Safe if no intro is running. */
export function clearHeroIntro() {
  introTimers.forEach((id) => window.clearTimeout(id));
  introTimers = [];
  if (frostRaf !== undefined) {
    window.cancelAnimationFrame(frostRaf);
    frostRaf = undefined;
  }
  if (paintRaf !== undefined) {
    window.cancelAnimationFrame(paintRaf);
    paintRaf = undefined;
  }
  if (fastTrackRaf !== undefined) {
    window.cancelAnimationFrame(fastTrackRaf);
    fastTrackRaf = undefined;
  }
  sectionRiseFastTracked = false;
  frostStartTs = undefined;
  frostDisplace = undefined;
  mediaEl?.style.removeProperty('filter');
  mediaEl = undefined;
  unbindSkipClear();
  unbindIntroScroll();
  document.documentElement.classList.remove(
    'hero-intro',
    'hero-intro--nav',
    'hero-intro--body',
    'hero-intro--scrolled',
    'hero-intro--no-frost',
  );
  frostSvg?.remove();
  frostSvg = undefined;
}

function bindSkipClear() {
  unbindSkipClear();
  const skip = document.querySelector('a.header__skip');
  if (!skip) return;
  skipIntroHandler = () => clearHeroIntro();
  skip.addEventListener('click', skipIntroHandler);
}

function beginBodyIntro(root) {
  if (!root.classList.contains('hero-intro')) return;
  if (!isPageAtTop()) latchScrolledIntro();
  root.classList.add('hero-intro--body');
  introTimers.forEach((id) => window.clearTimeout(id));
  introTimers = [
    window.setTimeout(() => root.classList.add('hero-intro--nav'), HERO_INTRO_NAV_DELAY_MS),
    window.setTimeout(clearHeroIntro, HERO_INTRO_DURATION_MS),
  ];
  requestSectionFastTrack();
}

/**
 * Waits for `body.appear` and a visible first section, then two frames so
 * parked styles paint. Do not show the second section while the hero is
 * still `display: none` (`waitForFirstImage`): the parked offset is only
 * enough after the hero is in the layout.
 */
function waitForBodyIntro(root, section) {
  if (!root.classList.contains('hero-intro')) return;
  if (!document.body.classList.contains('appear') || sectionIsHidden(section)) {
    paintRaf = window.requestAnimationFrame(() => waitForBodyIntro(root, section));
    return;
  }
  revealSecondSection();
  paintRaf = window.requestAnimationFrame(() => {
    if (!root.classList.contains('hero-intro')) return;
    paintRaf = window.requestAnimationFrame(() => {
      paintRaf = undefined;
      beginBodyIntro(root);
    });
  });
}

function startHeroIntro(block, section) {
  const root = document.documentElement;
  root.classList.add('hero-intro');
  mediaEl = block.querySelector('.hero__media img') || undefined;
  if (noFrostSVG()) {
    root.classList.add('hero-intro--no-frost');
  } else {
    injectFrost();
    if (mediaEl) applyMediaFilter(BLUR_START_PX, FROST_DISPLACE);
  }
  bindSkipClear();
  bindIntroScroll();
  waitForBodyIntro(root, section);
}

/**
 * loads and decorates the hero
 * @param {Element} block The hero block element
 */
export default async function decorate(block) {
  const data = getHeroData(block);
  if (isArticleDetailPage()) {
    data.pageCategory = getMetadata('category');
  }
  const isVideoPlayer = block.classList.contains(VIDEO_PLAYER_CLASS);
  // The video player is always full-screen, so authors set one variant.
  if (isVideoPlayer) block.classList.add('hero-full-screen');
  const heroVideo = isVideoPlayer ? findHeroVideo(block) : null;
  data.videoPlayer = Boolean(heroVideo);
  buildHero(data, block);
  if (heroVideo) buildVideoPlayer(block, heroVideo);
  const section = firstSection(block);
  if (!section || !block.classList.contains('hero-full-screen')) return;
  section.classList.add('hero-container--overlay');
  const reduce = typeof window.matchMedia === 'function'
    && window.matchMedia(REDUCED_MOTION_MQ).matches;
  if (
    reduce
    || document.documentElement.classList.contains('hero-intro')
    || !isPageAtTop()
  ) return;
  startHeroIntro(block, section);
}
