/**
 * Highlight a passage (PRD `spec-highlight`).
 *
 * Readers select up to 280 characters of article body text and a small
 * toolbar offers: five reactions, Copy link and Quote card.
 *
 * - Article pages opt in with page metadata `labs-highlight: on`.
 * - Reactions are sent through `scripts/services/highlight.js` and are only
 *   shown when `labs-highlight-endpoint` is set.
 * - Quote card hands off to the social card feature with a cancelable
 *   `labs:share-card` event on `document` (detail `{ text, url, title,
 *   restoreSelection }`). It is only shown when `window.labs.socialCard`
 *   exists or a listener announced itself with `labs:share-card-ready`.
 *   A listener calls `event.preventDefault()` to claim the event; otherwise
 *   `window.labs.socialCard.open(detail)` is called when it is a function.
 * - Keyboard: Tab from a selection moves into the toolbar, arrow keys move
 *   between buttons, Escape closes it and restores the selection. A
 *   "React to or share a passage" button (visible on focus) lets keyboard
 *   users step through the article sentence by sentence without a mouse.
 * - The selected text is never sent to analytics.
 */
import { getMetadata } from '../../aem.js';
import { isArticleDetailPage } from '../../utils/utils.js';
import { getReactionEndpoint, submitReaction } from '../../services/highlight.js';

export const MAX_CHARS = 280;
export const SHARE_CARD_EVENT = 'labs:share-card';
export const SHARE_CARD_READY_EVENT = 'labs:share-card-ready';
export const PAINT_NAME = 'labs-highlight';

/** `[id, emoji, label]`, matching the bottom bar's reactions. */
export const REACTIONS = [
  ['thumbs-up', '👍', 'Thumbs up'],
  ['thumbs-down', '👎', 'Thumbs down'],
  ['love-it', '❤️', 'Love it'],
  ['made-me-think', '🤔', 'Made me think'],
  ['mind-blown', '🤯', 'Mind blown'],
];

export const COPY = {
  toolbar: 'React to this passage',
  entry: 'React to or share a passage',
  copyLink: 'Copy link',
  quoteCard: 'Quote card',
  tooLong: `Select up to ${MAX_CHARS} characters to react or share a passage.`,
  hint: 'Passage selected. Press Tab to react or share it.',
  stepHint: 'Use the arrow keys to move between passages, Enter to react or share, and Escape to stop.',
  reacted: (label) => `Your ${label.toLowerCase()} reaction on this passage has been recorded.`,
  reactError: 'Couldn’t send your reaction. Try again.',
  copied: 'Link copied.',
  copyError: 'Couldn’t copy the passage link. Try again.',
  cardError: 'Quote cards aren’t available right now. Try again later.',
};

/** Article body text that can be highlighted. */
const PASSAGE_SELECTOR = [
  '.default-content-wrapper > p:not(.button-wrapper)',
  '.default-content-wrapper > :is(ul, ol) > li',
  '.default-content-wrapper > blockquote',
  '.default-content-wrapper > .blockquote-figure > blockquote',
  '.lead-in__headline',
  '.abstract__body',
].join(', ');

/** Never part of a passage: controls, captions, code and generated interface copy. */
const EXCLUDED_SELECTOR = [
  'pre', 'code', 'kbd', 'samp', 'figcaption', 'button', 'input', 'textarea', 'select',
  'nav', '[contenteditable]', '[aria-hidden="true"]', '.highlight-toolbar',
  '.highlight-status', '.highlight-entry',
].join(', ');

/** Sections whose paragraphs are interface copy rather than article body. */
const EXCLUDED_CONTAINER = '.article-meta-section, header, footer, nav';

/**
 * @param {string} text
 * @returns {string} Trimmed, with whitespace runs collapsed
 */
export function normalizeText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} text
 * @returns {number} Length in code points, so an emoji counts once
 */
export function charCount(text) {
  return [...text].length;
}

/**
 * @param {Node} node
 * @returns {Element|null}
 */
function toElement(node) {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
}

/**
 * @param {Node} node
 * @param {Element} root `main`
 * @returns {Element|null} The article passage block holding `node`
 */
export function findPassageBlock(node, root) {
  const el = toElement(node);
  if (!el || !root.contains(el) || el.closest(EXCLUDED_SELECTOR)) return null;
  const block = el.closest(PASSAGE_SELECTOR);
  if (!block || !root.contains(block) || block.closest(EXCLUDED_CONTAINER)) return null;
  return block;
}

/**
 * @param {Element} root
 * @returns {Element[]}
 */
export function getPassageBlocks(root) {
  return [...root.querySelectorAll(PASSAGE_SELECTOR)]
    .filter((block) => !block.closest(EXCLUDED_CONTAINER) && block.textContent.trim());
}

/**
 * Text nodes inside `range` that contribute visible characters.
 * @param {Range} range
 * @returns {{ node: Text, text: string }[]}
 */
function selectedSegments(range) {
  const common = range.commonAncestorContainer;
  const nodes = [];
  if (common.nodeType === Node.TEXT_NODE) {
    nodes.push(common);
  } else {
    const walker = document.createTreeWalker(common, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (range.intersectsNode(n)) nodes.push(n);
    }
  }
  return nodes.map((node) => {
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    return { node, text: node.data.slice(start, end) };
  }).filter(({ text }) => text);
}

/**
 * Reads the passage a selection covers. The first and last selected
 * characters must be article body text; anything between them that is not
 * (images, captions, code, headings, controls) is left out of the passage.
 *
 * @param {Range} range
 * @param {Element} root `main`
 * @returns {{ text: string, parts: string[], block: Element, range: Range }|null}
 *   `parts` holds the selected text of each block, in order.
 */
export function readPassage(range, root) {
  // Whitespace-only nodes still join words ("Adobe <em>Labs</em> research"),
  // but the passage's boundaries are its first and last visible characters.
  const all = selectedSegments(range);
  const firstIndex = all.findIndex(({ text }) => text.trim());
  if (firstIndex < 0) return null;
  const lastIndex = all.findLastIndex(({ text }) => text.trim());
  const segments = all.slice(firstIndex, lastIndex + 1);
  const first = findPassageBlock(segments[0].node, root);
  const last = findPassageBlock(segments.at(-1).node, root);
  if (!first || !last) return null;
  const parts = [];
  let previous = null;
  segments.forEach(({ node, text: part }) => {
    const block = findPassageBlock(node, root);
    if (!block) return;
    if (block === previous) parts[parts.length - 1] += part;
    else parts.push(part);
    previous = block;
  });
  const normalized = parts.map(normalizeText).filter(Boolean);
  return {
    text: normalized.join(' '), parts: normalized, block: first, range: range.cloneRange(),
  };
}

/**
 * Sentence-sized passages for keyboard users, each no longer than MAX_CHARS.
 * @param {Element[]} blocks
 * @returns {{ block: Element, range: Range }[]}
 */
export function buildKeyboardPassages(blocks) {
  const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('en', { granularity: 'sentence' })
    : null;
  const passages = [];
  blocks.forEach((block) => {
    const map = [];
    let full = '';
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement.closest(EXCLUDED_SELECTOR)) {
        map.push({ node: n, start: full.length });
        full += n.data;
      }
    }
    if (!full.trim()) return;
    const point = (offset, isEnd) => {
      let entry = map[0];
      map.forEach((item) => {
        if (isEnd ? item.start < offset : item.start <= offset) entry = item;
      });
      return [entry.node, Math.min(offset - entry.start, entry.node.length)];
    };
    const sentences = segmenter
      ? [...segmenter.segment(full)].map(({ index, segment }) => [index, index + segment.length])
      : [...full.matchAll(/[^.!?]+(?:[.!?]+["'”’)]*)?\s*/g)].map((m) => [m.index, m.index + m[0].length]);
    sentences.forEach(([from, to]) => {
      let start = from;
      let end = to;
      while (start < end && /\s/.test(full[start])) start += 1;
      while (end > start && /\s/.test(full[end - 1])) end -= 1;
      if (end <= start) return;
      if (end - start > MAX_CHARS) {
        const cut = full.lastIndexOf(' ', start + MAX_CHARS);
        end = cut > start ? cut : start + MAX_CHARS;
        while (end > start && /\s/.test(full[end - 1])) end -= 1;
      }
      const range = document.createRange();
      range.setStart(...point(start, false));
      range.setEnd(...point(end, true));
      passages.push({ block, range });
    });
  });
  return passages;
}

/**
 * Text fragment link to the passage (`#:~:text=`), on the canonical URL.
 * A single term can't match across blocks, so a passage spanning blocks
 * always uses `start,end` terms taken from its first and last block.
 *
 * @param {string|{ text: string, parts?: string[] }} passage
 * @param {string} baseUrl
 * @returns {string}
 */
export function fragmentUrl(passage, baseUrl) {
  const enc = (s) => encodeURIComponent(s).replace(/-/g, '%2D');
  const words = (value) => normalizeText(value).split(' ');
  const parts = typeof passage === 'string' ? [passage] : (passage.parts || [passage.text]);
  let directive;
  if (parts.length > 1) {
    directive = `${enc(words(parts[0]).slice(0, 4).join(' '))},${enc(words(parts.at(-1)).slice(-4).join(' '))}`;
  } else {
    const all = words(parts[0]);
    directive = all.length > 8
      ? `${enc(all.slice(0, 4).join(' '))},${enc(all.slice(-4).join(' '))}`
      : enc(all.join(' '));
  }
  return `${baseUrl.split('#')[0]}#:~:text=${directive}`;
}

/**
 * @param {Document} doc
 * @returns {string} Canonical page URL without a hash
 */
function pageUrl(doc) {
  const canonical = doc.querySelector('link[rel="canonical"]')?.href;
  return (canonical || window.location.href).split('#')[0];
}

/**
 * @param {Range} a
 * @param {Range} b
 * @returns {boolean}
 */
function sameRange(a, b) {
  if (!a || !b) return false;
  try {
    return a.compareBoundaryPoints(Range.START_TO_START, b) === 0
      && a.compareBoundaryPoints(Range.END_TO_END, b) === 0;
  } catch {
    return false;
  }
}

/**
 * @param {string} cls
 * @param {string} label Accessible name
 * @param {string} [text] Visible text
 * @returns {HTMLButtonElement}
 */
function makeButton(cls, label, text = label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `highlight-toolbar__button ${cls}`;
  button.tabIndex = -1;
  if (text !== label) {
    button.setAttribute('aria-label', label);
    const span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = text;
    button.append(span);
  } else {
    button.textContent = text;
  }
  return button;
}

/**
 * Mounts the feature on the current page.
 *
 * @param {{ doc?: Document, force?: boolean, debounce?: number }} [options]
 *   `force` skips the metadata and template checks (tests).
 * @returns {null|{ toolbar: HTMLElement, status: HTMLElement, update: () => void,
 *   destroy: () => void }}
 */
export default function initHighlight({ doc = document, force = false, debounce = 120 } = {}) {
  if (!force && (getMetadata('labs-highlight', doc).trim().toLowerCase() !== 'on'
    || !isArticleDetailPage(doc))) return null;
  const main = doc.querySelector('main');
  if (!main || doc.querySelector('.highlight-toolbar')) return null;
  const blocks = getPassageBlocks(main);
  if (!blocks.length) return null;

  const endpoint = getReactionEndpoint(doc);
  let shareCardReady = false;
  let current = null;
  let dismissed = null;
  // Each toolbar opening is a session; async work from an older one is ignored.
  let session = 0;
  let pending = 0;
  let tooLongShown = false;
  let pointerInToolbar = false;
  let timer = 0;
  let statusTimer = 0;
  let keyboard = null;
  const listeners = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  };

  const status = doc.createElement('p');
  status.className = 'highlight-status';
  status.setAttribute('role', 'status');

  const toolbar = doc.createElement('div');
  toolbar.className = 'highlight-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', COPY.toolbar);
  toolbar.hidden = true;

  const reactionButtons = endpoint ? REACTIONS.map(([id, emoji, label]) => {
    const button = makeButton('highlight-toolbar__button--reaction', label, emoji);
    button.dataset.reaction = id;
    return button;
  }) : [];
  const separator = doc.createElement('span');
  separator.className = 'highlight-toolbar__separator';
  separator.setAttribute('aria-hidden', 'true');
  const linkButton = makeButton('highlight-toolbar__button--action', COPY.copyLink);
  linkButton.dataset.action = 'copy-link';
  const cardButton = makeButton('highlight-toolbar__button--action', COPY.quoteCard);
  cardButton.dataset.action = 'quote-card';
  toolbar.append(...reactionButtons);
  if (reactionButtons.length) toolbar.append(separator);
  toolbar.append(linkButton, cardButton);
  doc.body.append(status, toolbar);

  const entry = doc.createElement('button');
  entry.type = 'button';
  entry.className = 'highlight-entry visually-hidden';
  entry.textContent = COPY.entry;
  // Outside the article prose so it never shifts layout or `:first-child` rules.
  main.before(entry);

  const canShareCard = () => Boolean(window.labs?.socialCard) || shareCardReady;
  const visibleButtons = () => [...toolbar.querySelectorAll('button')].filter((b) => !b.hidden);
  const focusInToolbar = () => toolbar.contains(doc.activeElement);

  function announce(message, { visible = true } = {}) {
    window.clearTimeout(statusTimer);
    // A trailing no-break space makes a repeated message announce again.
    status.textContent = status.textContent === message ? `${message}\u00a0` : message;
    status.classList.toggle('highlight-status--visible', visible);
    if (visible) {
      statusTimer = window.setTimeout(() => status.classList.remove('highlight-status--visible'), 5000);
    }
  }

  function setRoving(target) {
    visibleButtons().forEach((b) => { b.tabIndex = b === target ? 0 : -1; });
  }

  function place() {
    if (!current || toolbar.hidden) return;
    let rect = current.range.getBoundingClientRect?.();
    if (!rect || (!rect.width && !rect.height)) rect = current.block.getBoundingClientRect();
    const edge = 8;
    const gap = 12;
    const width = toolbar.offsetWidth;
    const height = toolbar.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const center = rect.left + rect.width / 2;
    const left = Math.max(edge, Math.min(vw - width - edge, center - width / 2));
    const headerBottom = doc.querySelector('body > header')?.getBoundingClientRect().bottom || 0;
    const floor = Math.max(edge, headerBottom > 0 ? headerBottom + edge : edge);
    const fitsAbove = rect.top - height - gap >= floor;
    const fitsBelow = rect.bottom + gap + height <= vh - edge;
    // Touch: sit below the selection so the native selection menu stays clear.
    const preferBelow = window.matchMedia?.('(pointer: coarse)').matches;
    const below = preferBelow ? (fitsBelow || !fitsAbove) : !fitsAbove;
    const top = below ? Math.min(vh - height - edge, rect.bottom + gap) : rect.top - height - gap;
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${Math.max(edge, top)}px`;
    toolbar.style.setProperty('--highlight-arrow-x', `${Math.max(16, Math.min(width - 16, center - left))}px`);
    toolbar.classList.toggle('highlight-toolbar--below', below);
  }

  function setPending(token) {
    pending = token;
    if (token) {
      toolbar.setAttribute('aria-busy', 'true');
      reactionButtons.forEach((b) => b.setAttribute('aria-disabled', 'true'));
    } else {
      toolbar.removeAttribute('aria-busy');
      reactionButtons.forEach((b) => b.removeAttribute('aria-disabled'));
    }
  }

  function show(passage) {
    const wasHidden = toolbar.hidden;
    session += 1;
    if (pending) setPending(0);
    current = { ...passage, tabbed: false };
    cardButton.hidden = !canShareCard();
    toolbar.hidden = false;
    if (wasHidden) {
      setRoving(visibleButtons()[0]);
      toolbar.classList.remove('highlight-toolbar--in');
      // Restart the entrance animation.
      toolbar.getBoundingClientRect();
      toolbar.classList.add('highlight-toolbar--in');
      if (!keyboard?.active) announce(COPY.hint, { visible: false });
    }
    place();
  }

  function focusPassage(block) {
    if (!block?.isConnected) return;
    if (!block.hasAttribute('tabindex')) block.tabIndex = -1;
    block.focus({ preventScroll: true });
  }

  function restoreSelection(range) {
    const sel = window.getSelection();
    if (!sel || !range) return;
    dismissed = range;
    try {
      sel.removeAllRanges();
      sel.addRange(range);
    } catch { /* the passage left the page */ }
  }

  /**
   * @param {{ restore?: boolean, refocus?: boolean }} [options]
   */
  function hide({ restore = false, refocus = focusInToolbar() } = {}) {
    const closing = current;
    toolbar.hidden = true;
    current = null;
    if (closing) session += 1;
    pointerInToolbar = false;
    if (!closing) return;
    if (refocus) focusPassage(closing.block);
    if (restore) restoreSelection(closing.range);
  }

  function update() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      tooLongShown = false;
      dismissed = null;
      if (!focusInToolbar() && !pointerInToolbar) hide({ refocus: false });
      return;
    }
    const range = sel.getRangeAt(0);
    if (dismissed && sameRange(range, dismissed)) return;
    dismissed = null;
    if (current && sameRange(range, current.range)) {
      place();
      return;
    }
    const passage = readPassage(range, main);
    if (!passage || !passage.text) {
      if (!focusInToolbar()) hide({ refocus: false });
      return;
    }
    if (charCount(passage.text) > MAX_CHARS) {
      hide({ refocus: false });
      if (!tooLongShown) announce(COPY.tooLong);
      tooLongShown = true;
      return;
    }
    tooLongShown = false;
    show(passage);
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(update, debounce);
  }

  function paint(range) {
    if (!window.Highlight || !window.CSS?.highlights) return;
    const highlight = window.CSS.highlights.get(PAINT_NAME) || new window.Highlight();
    highlight.add(range.cloneRange());
    window.CSS.highlights.set(PAINT_NAME, highlight);
  }

  async function react(button) {
    if (!current || pending) return;
    const [, , label] = REACTIONS.find(([id]) => id === button.dataset.reaction);
    const passage = current;
    const token = session;
    setPending(token);
    let ok = false;
    try {
      await submitReaction(endpoint, {
        reaction: button.dataset.reaction,
        passage: passage.text,
        path: window.location.pathname,
        title: getMetadata('og:title', doc) || doc.title,
      });
      ok = true;
    } catch { /* reported below */ }
    // The reader moved on: leave the newer toolbar, focus and selection alone.
    if (token !== session) return;
    setPending(0);
    if (ok) {
      paint(passage.range);
      hide();
      window.getSelection()?.removeAllRanges();
      announce(COPY.reacted(label));
    } else {
      announce(COPY.reactError);
    }
  }

  async function copyLink() {
    if (!current) return;
    const passage = current;
    const token = session;
    let ok = false;
    try {
      await navigator.clipboard.writeText(fragmentUrl(passage, pageUrl(doc)));
      ok = true;
    } catch { /* reported below */ }
    if (token !== session) return;
    if (ok) {
      hide({ restore: true });
      announce(COPY.copied);
    } else {
      announce(COPY.copyError);
    }
  }

  function openQuoteCard() {
    if (!current) return;
    const passage = current;
    // Close first so the card's dialog returns focus to the passage.
    hide({ restore: true, refocus: true });
    const detail = {
      text: passage.text,
      url: pageUrl(doc),
      title: getMetadata('og:title', doc) || doc.title,
      restoreSelection: () => restoreSelection(passage.range),
    };
    const event = new CustomEvent(SHARE_CARD_EVENT, { detail, cancelable: true });
    if (!doc.dispatchEvent(event)) return;
    const open = window.labs?.socialCard?.open;
    if (typeof open === 'function') {
      open.call(window.labs.socialCard, detail);
      return;
    }
    announce(COPY.cardError);
  }

  /* Keyboard alternative: step through sentence-sized passages. */
  function selectKeyboardPassage(index) {
    const passage = keyboard.passages[index];
    keyboard.index = index;
    passage.block.dataset.highlightCursor = '';
    keyboard.passages.forEach(({ block }) => {
      if (block !== passage.block) delete block.dataset.highlightCursor;
    });
    focusPassage(passage.block);
    passage.block.scrollIntoView?.({ block: 'nearest' });
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(passage.range.cloneRange());
    window.clearTimeout(timer);
    // An explicit keyboard choice reopens a passage that Escape dismissed.
    dismissed = null;
    update();
    const text = normalizeText(passage.range.toString());
    announce(keyboard.announced ? text : `${text} ${COPY.stepHint}`, { visible: false });
    keyboard.announced = true;
  }

  function stopKeyboard({ refocus = true } = {}) {
    if (!keyboard?.active) return;
    keyboard.passages.forEach(({ block }) => { delete block.dataset.highlightCursor; });
    keyboard.active = false;
    hide({ refocus: false });
    window.getSelection()?.removeAllRanges();
    if (refocus) entry.focus();
  }

  function startKeyboard() {
    const passages = buildKeyboardPassages(getPassageBlocks(main));
    if (!passages.length) return;
    keyboard = {
      active: true, passages, index: 0, announced: false,
    };
    selectKeyboardPassage(0);
  }

  function focusToolbar() {
    if (!current) return false;
    current.tabbed = true;
    const target = visibleButtons().find((b) => b.tabIndex === 0) || visibleButtons()[0];
    target?.focus();
    return Boolean(target);
  }

  function onToolbarKeydown(event) {
    const buttons = visibleButtons();
    const index = buttons.indexOf(doc.activeElement);
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = buttons[(index + 1) % buttons.length];
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = buttons[(index - 1 + buttons.length) % buttons.length];
    else if (event.key === 'Home') [next] = buttons;
    else if (event.key === 'End') next = buttons.at(-1);
    if (next) {
      event.preventDefault();
      setRoving(next);
      next.focus();
      return;
    }
    if (event.key === 'Escape' || event.key === 'Tab') {
      // Leave the toolbar back at the passage, with the selection intact.
      event.preventDefault();
      event.stopPropagation();
      hide({ restore: true, refocus: true });
    }
  }

  function onDocumentKeydown(event) {
    if (event.defaultPrevented || toolbar.contains(event.target)) return;
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey;
    const inKeyboardMode = keyboard?.active
      && doc.activeElement === keyboard.passages[keyboard.index]?.block;
    if (inKeyboardMode && plain) {
      const { index, passages } = keyboard;
      if (['ArrowDown', 'ArrowRight'].includes(event.key) && !event.shiftKey) {
        event.preventDefault();
        if (index < passages.length - 1) selectKeyboardPassage(index + 1);
        return;
      }
      if (['ArrowUp', 'ArrowLeft'].includes(event.key) && !event.shiftKey) {
        event.preventDefault();
        if (index > 0) selectKeyboardPassage(index - 1);
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (!current) selectKeyboardPassage(index);
        focusToolbar();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        stopKeyboard();
        return;
      }
    }
    // Enter on a passage whose toolbar was dismissed with Escape reopens it.
    if (event.key === 'Enter' && plain && dismissed && !current
      && blocks.includes(doc.activeElement)) {
      dismissed = null;
      window.clearTimeout(timer);
      update();
      if (focusToolbar()) event.preventDefault();
      return;
    }
    if (toolbar.hidden || !current) return;
    if (event.key === 'Escape') {
      hide({ restore: true });
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && plain && !current.tabbed) {
      if (focusToolbar()) event.preventDefault();
    }
  }

  // A new selection retires pending work at once; the redraw can wait.
  on(doc, 'selectionchange', () => {
    const sel = window.getSelection();
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    if (current && !(range && sameRange(range, current.range))) {
      session += 1;
      if (pending) setPending(0);
    }
    schedule();
  });
  on(doc, SHARE_CARD_READY_EVENT, () => {
    shareCardReady = true;
    if (current) cardButton.hidden = false;
  });
  // Keep the selection when a mouse presses a toolbar button.
  on(toolbar, 'mousedown', (event) => event.preventDefault());
  on(toolbar, 'pointerdown', () => { pointerInToolbar = true; });
  on(toolbar, 'keydown', onToolbarKeydown);
  on(toolbar, 'focusin', (event) => { if (event.target.matches('button')) setRoving(event.target); });
  on(toolbar, 'click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    pointerInToolbar = false;
    if (button.dataset.reaction) react(button);
    else if (button.dataset.action === 'copy-link') copyLink();
    else if (button.dataset.action === 'quote-card') openQuoteCard();
  });
  on(doc, 'keydown', onDocumentKeydown);
  on(doc, 'click', (event) => {
    if (toolbar.hidden || toolbar.contains(event.target)) return;
    if (window.getSelection()?.isCollapsed) hide({ refocus: false });
  });
  on(doc, 'focusin', (event) => {
    if (!keyboard?.active) return;
    const inside = toolbar.contains(event.target)
      || keyboard.passages.some(({ block }) => block === event.target)
      || event.target === entry;
    if (!inside) stopKeyboard({ refocus: false });
  });
  on(entry, 'click', startKeyboard);
  let frame = 0;
  const reposition = () => {
    if (toolbar.hidden || frame) return;
    frame = window.requestAnimationFrame(() => { frame = 0; place(); });
  };
  on(window, 'scroll', reposition, { passive: true });
  on(window, 'resize', reposition);

  return {
    toolbar,
    status,
    entry,
    update,
    destroy() {
      window.clearTimeout(timer);
      window.clearTimeout(statusTimer);
      listeners.forEach(([target, type, fn, opts]) => target.removeEventListener(type, fn, opts));
      toolbar.remove();
      status.remove();
      entry.remove();
    },
  };
}
