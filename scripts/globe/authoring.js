/**
 * @file Authoring layer for the globe: parses authored rows into labels, hint
 * text and the pull quote, builds the block's markup skeleton, and hangs
 * opening quotation marks into the gutter.
 */

import {
  GLOBE_SEED, logGlobe, nextFrame, seededRandom,
} from './core.js';

export const LABEL_DIVIDER = '||';
export const DEFAULT_HINT = 'Click & Drag';
const DEFAULT_TOUCH_HINT = 'Click and drag to rotate. Tap to dive deep into the artwork.';
// Fallback only
const DEFAULT_GALLERY_INSTRUCTIONS = 'Press Enter to enter the gallery, then Tab through the images.';
const DEFAULT_CARD_LABEL = '{index} of {count}';
const A11Y_LABELS = [
  ['instructions', DEFAULT_GALLERY_INSTRUCTIONS],
  ['rotateLeft', 'Rotate left'],
  ['rotateRight', 'Rotate right'],
  ['pauseSpin', 'Pause spinning'],
  ['resumeSpin', 'Resume spinning'],
  ['prevCard', 'Previous card'],
  ['cardLabel', DEFAULT_CARD_LABEL],
  ['nextCard', 'Next card'],
  ['closeBtn', 'Close'],
];

const HTML_ESCAPES = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
const OPENING_MARK = /^[\p{Ps}\p{Pi}\p{Pf}"']/u;

const QUOTE_TEXT = new WeakMap();

/**
 * Waits for the block's own stylesheet. `loadBlock` adds it in parallel with `decorate`, and
 * the runtime measures CSS-driven sizes, so it must not start before the sheet applies.
 *
 * @param {string} name Block name
 * @returns {Promise<void>} Resolves once the sheet has loaded, failed, or isn't on the page
 */
export function blockStylesReady(name) {
  const href = `${window.hlx?.codeBasePath || ''}/blocks/${name}/${name}.css`;
  const link = document.head.querySelector(`link[href="${href}"]`);
  if (!link || link.sheet) return Promise.resolve();
  return new Promise((resolve) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  });
}

/**
 * Escapes a value for safe interpolation into HTML.
 *
 * @param {*} s Value to escape; null and undefined become ''
 * @returns {string}
 */
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/**
 * Sets or clears an element's `lang` attribute.
 *
 * @param {Element} el Target element
 * @param {string} [lang] Language tag; falsy removes the attribute
 */
export function setLang(el, lang) {
  if (lang) el.lang = lang;
  else el.removeAttribute('lang');
}

/**
 * Converts a block name to the underscore form used in `daa-ll` analytics labels.
 *
 * @param {string} name Block name, such as `globe-gallery`
 * @returns {string}
 */
export const daaBlockName = (name) => name.replaceAll('-', '_');

/**
 * Calls back once when an element leaves the document.
 *
 * @param {Element} el Element to watch
 * @param {() => void} callback Called after `el` is disconnected
 */
export function onRemoved(el, callback) {
  const observer = new MutationObserver(() => {
    if (el.isConnected) return;
    observer.disconnect();
    callback();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Builds the accessible label set, falling back to defaults for blank parts.
 *
 * @param {string[]} parts Authored labels, in `A11Y_LABELS` order
 * @returns {object} Labels keyed by name, with `cardLabel(index, count)` as a formatter
 */
function buildLabels(parts) {
  const labels = Object.fromEntries(
    A11Y_LABELS.map(([key, fallback], i) => [key, parts[i] || fallback]),
  );
  const tpl = labels.cardLabel.includes('{index}') && labels.cardLabel.includes('{count}')
    ? labels.cardLabel
    : DEFAULT_CARD_LABEL;
  const cardLabel = (index, count) => tpl.replace('{index}', index).replace('{count}', count);
  return { ...labels, cardLabel };
}

/**
 * Returns a cell's non-empty paragraphs.
 *
 * @param {Element} [cell] Authored cell
 * @returns {HTMLParagraphElement[]}
 */
function cellParas(cell) {
  return cell ? [...cell.querySelectorAll('p')].filter((x) => x.textContent.trim()) : [];
}

/**
 * Returns a cell's text, joining its paragraphs with spaces.
 *
 * @param {Element} [cell] Authored cell
 * @returns {string}
 */
export function cellText(cell) {
  const paras = cellParas(cell).map((p) => p.textContent.trim());
  return (paras.length ? paras.join(' ') : cell?.textContent ?? '').trim();
}

/**
 * Fetches and parses globe data, logging failures instead of throwing.
 *
 * @param {string} name Block name, for log messages
 * @param {string} url URL to fetch
 * @param {RequestInit} [init] Fetch options
 * @param {(resp: Response) => Promise<*>} parse Reads the successful response
 * @returns {Promise<*|null>} Parsed data, or null on any failure
 */
export async function fetchGlobeData(name, url, init, parse) {
  try {
    const resp = await fetch(url, init);
    if (resp.ok) return await parse(resp);
    logGlobe(name, `request failed (${resp.status}): ${url}`, 'error');
  } catch (e) {
    logGlobe(name, `fetch error (${e.message}): ${url}`, 'error');
  }
  return null;
}

/**
 * Returns an element's inline-start padding, the room an opening mark can hang into.
 *
 * @param {Element} [el] Container
 * @returns {number} Padding in CSS pixels
 */
function gutterOf(el) {
  return el ? parseFloat(getComputedStyle(el).paddingInlineStart) || 0 : 0;
}

/**
 * Shuffles cards with a fixed seed so every visit gets the same order.
 *
 * @param {object[]} cards Authored cards
 * @returns {object[]} Shuffled copies, each tagged with its `authoredIndex`
 */
export function scatterCards(cards) {
  const out = cards.map((card, i) => ({ ...card, authoredIndex: i }));
  const random = seededRandom(GLOBE_SEED);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Finds the first non-space character in an element's text.
 *
 * @param {Element} el Element to search
 * @returns {{ node: Text, at: number, ch: string }|null}
 */
function firstChar(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.data.search(/\S/);
    if (at >= 0) return { node, at, ch: String.fromCodePoint(node.data.codePointAt(at)) };
  }
  return null;
}

/**
 * Measures a character's laid-out width in the DOM.
 *
 * @param {{ node: Text, at: number, ch: string }} first Character from `firstChar`
 * @returns {number} Width in CSS pixels; 0 before layout
 */
function liveAdvance({ node, at, ch }) {
  const range = document.createRange();
  range.setStart(node, at);
  range.setEnd(node, at + ch.length);
  return range.getBoundingClientRect().width;
}

/**
 * Builds a canvas `font` string from computed style.
 *
 * @param {CSSStyleDeclaration} cs Computed style
 * @returns {string}
 */
export const cssFont = (cs) => `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

/**
 * Measures a character's width on a canvas, for when the DOM has not laid it out.
 *
 * @param {Element} el Element whose font to use
 * @param {string} ch Character to measure
 * @returns {number} Width in CSS pixels, or 0 if the font did not parse
 */
function canvasAdvance(el, ch) {
  const cs = getComputedStyle(el);
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = cssFont(cs);
  if (!ctx.font.includes(cs.fontSize)) return 0; // font didn't parse; canvas is on its 10px default
  return ctx.measureText(ch).width + (parseFloat(cs.letterSpacing) || 0);
}

/**
 * Whether an element's writing mode and alignment allow a hanging mark.
 *
 * @param {Element} el Element to check
 * @returns {boolean}
 */
function canHang(el) {
  const cs = getComputedStyle(el);
  return cs.writingMode.startsWith('horizontal') && cs.textAlign !== 'center';
}

const hangRoom = new WeakMap();
const hangPending = new WeakSet();

/**
 * Retries the hang once `when` settles, at most once per element at a time.
 *
 * @param {Element} el Element to re-hang
 * @param {Promise<*>} when Settles when a better measurement is possible
 */
function hangLater(el, when) {
  if (hangPending.has(el)) return;
  hangPending.add(el);
  when.then(() => {
    hangPending.delete(el);
    // eslint-disable-next-line no-use-before-define
    if (el.isConnected) hangOpeningMark(el, hangRoom.get(el), true);
  });
}

/**
 * Outdents an opening quotation mark into the gutter with a negative text indent.
 *
 * @param {Element} el Element whose first character may hang
 * @param {number} room Gutter width available, in CSS pixels
 * @param {boolean} [isRetry] True on the deferred re-measure
 */
function hangOpeningMark(el, room, isRetry = false) {
  hangRoom.set(el, room);
  el.style.textIndent = '';
  const first = firstChar(el);
  if (!room || !first || !OPENING_MARK.test(first.ch) || !canHang(el)) return;
  const fontSize = parseFloat(getComputedStyle(el).fontSize);
  const live = liveAdvance(first);
  const advance = live || canvasAdvance(el, first.ch);
  if (!isRetry) {
    if (!live) hangLater(el, nextFrame());
    else if (document.fonts?.status === 'loading') hangLater(el, document.fonts.ready);
  }
  // Too wide to hang — a CJK bracket, or just past the padding.
  if (advance >= fontSize * 0.8 || advance > room) return;
  if (advance > 0) el.style.textIndent = `${-advance / fontSize}em`;
}

/**
 * Hangs the opening mark of each child paragraph.
 *
 * @param {Element} [container] Parent of the paragraphs
 */
export function hangParagraphs(container) {
  if (!container) return;
  const room = gutterOf(container);
  [...container.children].forEach((p) => hangOpeningMark(p, room));
}

/**
 * Resets the quote to its original plain text and re-hangs its opening mark.
 *
 * @param {Element} [quoteEl] Pull-quote element
 * @returns {string} The trimmed quote text
 */
export function plainQuote(quoteEl) {
  if (!quoteEl) return '';
  if (!QUOTE_TEXT.has(quoteEl)) QUOTE_TEXT.set(quoteEl, quoteEl.textContent);
  const text = QUOTE_TEXT.get(quoteEl).trim();
  quoteEl.textContent = text;
  hangOpeningMark(quoteEl, gutterOf(quoteEl.closest('.globe__pullquote')));
  return text;
}

/**
 * Builds a 14px stroked SVG icon.
 *
 * @param {string} d Path data
 * @returns {string} SVG markup
 */
const strokeIcon = (d) => `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHEVRON_PREV = strokeIcon('M15 5l-7 7 7 7');
const CHEVRON_NEXT = strokeIcon('M9 5l7 7-7 7');
const CLOSE_ICON = strokeIcon('M6 6l12 12M18 6L6 18');

/**
 * Builds the globe's inner markup: world canvas, controls, pull quote and modal.
 *
 * @param {object} opts
 * @param {string} opts.name Block name
 * @param {object} opts.labels Accessible labels from `buildLabels`
 * @param {string} opts.arcCopyHtml Arc-copy markup, or ''
 * @param {string} opts.modalInfoHtml Modal info markup
 * @returns {string}
 */
const buildMarkup = ({
  name, labels, arcCopyHtml, modalInfoHtml,
}) => {
  const daaName = daaBlockName(name);
  return `
  <div class="globe__world">
    <canvas class="globe__canvas"></canvas>
    <div class="globe__controls" inert>
      <button class="globe__control globe__spin-toggle" type="button" daa-ll="pause_spin--${daaName}" aria-label="${escapeHtml(labels.pauseSpin)}">
        <svg class="globe__icon-pause" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="8" y="5" width="3" height="14" rx="1" fill="currentColor"/><rect x="13" y="5" width="3" height="14" rx="1" fill="currentColor"/></svg>
        <svg class="globe__icon-play" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>
      </button>
      <div class="globe__hint">
        <button class="globe__control globe__rotate" type="button" data-dir="-1" daa-ll="rotate_left--${daaName}" aria-label="${escapeHtml(labels.rotateLeft)}">
          ${CHEVRON_PREV}
        </button>
        <div class="globe__hint-text"></div>
        <button class="globe__control globe__rotate" type="button" data-dir="1" daa-ll="rotate_right--${daaName}" aria-label="${escapeHtml(labels.rotateRight)}">
          ${CHEVRON_NEXT}
        </button>
      </div>
    </div>
  </div>

${arcCopyHtml}
  <div class="globe__pullquote-pin">
    <div class="globe__pullquote-rail">
      <figure class="globe__pullquote">
        <blockquote class="globe__pullquote-quote heading-1"></blockquote>
        <figcaption class="globe__pullquote-attribution">
          <p class="globe__pullquote-name body-lg"></p>
          <p class="globe__pullquote-role body-lg"></p>
        </figcaption>
      </figure>
    </div>
  </div>

  <div class="globe__modal" aria-hidden="true">
    <div class="globe__modal-backdrop"></div>
  </div>

  <canvas class="globe__modal-canvas"></canvas>

  <dialog class="globe__modal-chrome">
    ${modalInfoHtml.trim()}
    <!-- sr-only alt for the WebGL photo; after the info so the heading is read first. -->
    <span class="globe__modal-image sr-only" role="img"></span>
    <!-- Controls after the info scrim so they paint on top of it. -->
    <button class="globe__modal-nav globe__modal-nav--prev" type="button" daa-ll="prev_card-1--globe_card_modal" aria-label="${escapeHtml(labels.prevCard)}">
      ${CHEVRON_PREV}
    </button>
    <div class="globe__modal-counter" aria-hidden="true"></div>
    <span class="globe__modal-position sr-only" role="note"></span>
    <button class="globe__modal-nav globe__modal-nav--next" type="button" daa-ll="next_card-2--globe_card_modal" aria-label="${escapeHtml(labels.nextCard)}">
      ${CHEVRON_NEXT}
    </button>
    <button class="globe__modal-close" type="button" daa-ll="close-3--globe_card_modal" aria-label="${escapeHtml(labels.closeBtn)}">
      ${CLOSE_ICON}
    </button>
    <span class="globe__modal-announce sr-only" aria-live="polite"></span>
  </dialog>
`;
};

let globeInstanceSeq = 0;

/**
 * Renders the globe skeleton into the block and fills the hint and pull quote.
 *
 * @param {Element} el Block element
 * @param {string} name Block name
 * @param {object} opts Parsed authoring options
 * @param {object} opts.labels Accessible labels
 * @param {{ paras: Element[], text: string }} opts.touchHint Touch hint content
 * @param {{ quote: string, name: string, role: string }|null} opts.pullQuote Pull quote,
 *   or null to drop it
 * @param {(gid: number) => string} opts.modalInfoHtml Builds the modal info markup
 * @param {string} [opts.arcCopyHtml] Arc-copy markup
 * @returns {number} Instance id, unique on the page
 */
export function buildGlobeSkeleton(el, name, opts) {
  const {
    labels, touchHint, pullQuote, modalInfoHtml, arcCopyHtml = '',
  } = opts;
  globeInstanceSeq += 1;
  const gid = globeInstanceSeq;
  el.classList.add('globe');
  el.innerHTML = buildMarkup({
    name, labels, arcCopyHtml, modalInfoHtml: modalInfoHtml(gid),
  });
  const hintEl = el.querySelector('.globe__hint-text');
  if (touchHint.paras.length) hintEl.replaceChildren(...touchHint.paras);
  else hintEl.textContent = touchHint.text;
  if (pullQuote) {
    ['quote', 'name', 'role'].forEach((part) => {
      el.querySelector(`.globe__pullquote-${part}`).textContent = pullQuote[part];
    });
  } else {
    el.querySelector('.globe__pullquote-pin').remove();
  }
  return gid;
}

/**
 * Reads the pull quote, name and role from an authored row.
 *
 * @param {Element} row Pull-quote row
 * @returns {{ quote: string, name: string, role: string }}
 */
function parsePullQuote(row) {
  const quoteEl = row.querySelector('blockquote') || row.querySelector('h1,h2,h3,h4,h5,h6');
  const paras = [...row.querySelectorAll('p')]
    .filter((p) => !quoteEl?.contains(p))
    .map((p) => p.textContent)
    .filter(Boolean);
  return {
    quote: quoteEl?.textContent ?? paras.shift() ?? '',
    name: paras[0] ?? '',
    role: paras[1] ?? '',
  };
}

/**
 * Parses the rows every globe variant shares.
 *
 * @param {Element} [hintTextRow] Touch hint and desktop hint cells
 * @param {Element} [a11yRow] Accessible labels, separated by `||`
 * @param {Element} [pullQuoteRow] Pull quote row
 * @returns {object} Touch hint, hint text, instructions, labels and pull quote
 */
export function parseCommonRows(hintTextRow, a11yRow, pullQuoteRow) {
  const cells = hintTextRow ? [...hintTextRow.querySelectorAll(':scope > div')] : [];
  const parts = (a11yRow?.textContent ?? '').split(LABEL_DIVIDER).map((s) => s.trim());
  const labels = buildLabels(parts);
  return {
    touchHint: { paras: cellParas(cells[0]), text: cellText(cells[0]) || DEFAULT_TOUCH_HINT },
    hintText: cellText(cells[1]) || DEFAULT_HINT,
    instructions: labels.instructions,
    labels,
    pullQuote: pullQuoteRow ? parsePullQuote(pullQuoteRow) : null,
  };
}
