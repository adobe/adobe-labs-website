/*
 * Labs social card (PRD spec-social-card). Loaded only when page metadata
 * `labs-social-card` is `on`.
 *
 * Consumer side of the share-card contract that the highlight feature (06)
 * produces. Entry points:
 * - Quote card: 06 dispatches a cancelable `labs:share-card` event on
 *   `document` with `{ text, url, title, restoreSelection }`. We cancel it
 *   (unless someone already did) and open the card ourselves, so 06 never
 *   calls `open()` a second time.
 * - Statement card: the Share panel (04) calls
 *   `window.labs.socialCard.open({ returnTo })` with no text.
 *
 * Every user-visible string reaches the DOM through `textContent` or the
 * canvas, never through HTML parsing.
 */

import { getMetadata } from '../../aem.js';

export const SHARE_CARD_EVENT = 'labs:share-card';
export const SHARE_CARD_READY_EVENT = 'labs:share-card-ready';
/**
 * Dispatched on `document` at init. `detail` is the `{ open, close }` API,
 * the same object as `window.labs.socialCard`.
 */
export const SOCIAL_CARD_READY_EVENT = 'labs:social-card-ready';

/** Upper bounds (ms) for slow assets; past these the card shows a retry instead of hanging. */
export const TIMEOUTS = { lockup: 8000, fonts: 6000 };

export const CARD = {
  width: 1080,
  height: 1350,
  x: 90,
  measure: 900,
  footerTop: 1227,
  contentBottom: 1163,
  lockupWidth: 208.8,
  lockupHeight: 30.6,
};

export const COLORS = [
  {
    id: 'black', label: 'Black', background: '#000000', ink: '#ffffff',
  },
  {
    id: 'white', label: 'White', background: '#ffffff', ink: '#000000',
  },
];

export const COPY = {
  quoteTitle: 'Quote card',
  statementTitle: 'Social card',
  closeQuote: 'Close quote card',
  closeStatement: 'Close social card',
  colorGroup: 'Color',
  save: 'Save PNG',
  share: 'Share with your device',
  copy: 'Copy caption',
  captionLabel: 'Caption to copy',
  preparing: 'Preparing the image…',
  renderError: 'Couldn’t prepare the image. Try again, or copy the caption.',
  retry: 'Try again',
  quoteTooLong: 'This passage is too long for the image. Select a shorter quote, or copy the full caption.',
  statementTooLong: 'This summary is too long for the image. Copy the caption instead.',
  altReminder: 'When you post, paste the alt text into the platform’s image description field.',
  copied: 'Caption copied. When you post, paste the alt text into the platform’s image description field.',
  copyManual: 'Copy the selected caption. When you post, paste the alt text into the platform’s image description field.',
  shareError: 'Couldn’t share the card. Save the PNG and copy the caption instead.',
  footerUrl: 'labs.adobe.com',
  brand: 'Adobe Labs',
};

const DISPLAY = 'adobe-clean-display, adobe-clean, sans-serif';
const UI = 'adobe-clean, sans-serif';
const FONT_LOADS = [
  `900 64px ${DISPLAY}`,
  `700 64px ${DISPLAY}`,
  `700 32px ${UI}`,
  `400 28px ${UI}`,
];

// Static markup only; no user content.
const CLOSE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M11.06 10l4.72-4.72a.75.75 0 1 0-1.06-1.06L10 8.94 5.28 4.22a.75.75 0 0 0-1.06 1.06L8.94 10l-4.72 4.72a.75.75 0 1 0 1.06 1.06L10 11.06l4.72 4.72a.75.75 0 1 0 1.06-1.06z"/></svg>';

const FOCUSABLE = 'a[href], button, textarea, input, select, [tabindex]:not([tabindex="-1"])';

/* ---------- Pure helpers ---------- */

/**
 * @param {string} value
 * @returns {string}
 */
export function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} value
 * @returns {string}
 */
export function slugify(value) {
  return normalizeText(value).toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '') || 'article';
}

/**
 * @param {{ title: string, mode: 'quote'|'statement', color: string }} options
 * @returns {string}
 */
export function fileName({ title, mode, color }) {
  return `adobe-labs-${slugify(title)}-${mode}-${color}.png`;
}

/**
 * Greedy word wrap. Words are never split or ellipsized.
 * @param {{ measureText: (t: string) => { width: number } }} ctx font already set
 * @param {string} text
 * @param {number} maxWidth
 * @returns {string[]|null} null when a single word is wider than maxWidth
 */
export function wrapLines(ctx, text, maxWidth) {
  const words = normalizeText(text).split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (ctx.measureText(word).width > maxWidth) return null;
    const candidate = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Shrinks the font until the wrapped text fits the box.
 * @returns {{ size: number, lineHeight: number, lines: string[] }|null}
 */
export function fitText(ctx, text, {
  font, maxWidth, maxHeight, start, min, step = 2, ratio = 80 / 68, maxLines = Infinity,
}) {
  for (let size = start; size >= min; size -= step) {
    ctx.font = font(size);
    const lines = wrapLines(ctx, text, maxWidth);
    const lineHeight = Math.round(size * ratio);
    if (lines && lines.length <= maxLines && lines.length * lineHeight <= maxHeight) {
      return { size, lineHeight, lines };
    }
  }
  return null;
}

function setSpacing(ctx, value) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = value;
}

/**
 * Lays out a pull-quote card: quote mark, quote, attribution, optional role.
 */
export function layoutPullQuote(ctx, { text, author, title }) {
  const name = normalizeText(author || title);
  const roleText = author ? normalizeText(title) : '';
  const quoteTop = 414;
  const gap = 48;

  ctx.font = `700 32px ${UI}`;
  setSpacing(ctx, '2.56px');
  const attributionLines = name ? wrapLines(ctx, `— ${name}`.toUpperCase(), CARD.measure) : [];
  ctx.font = `400 28px ${UI}`;
  setSpacing(ctx, '1.68px');
  const roleLines = roleText ? wrapLines(ctx, roleText, CARD.measure) : [];
  setSpacing(ctx, '0px');
  if (!attributionLines || !roleLines || attributionLines.length > 2 || roleLines.length > 2) {
    return { ok: false };
  }
  const attributionHeight = attributionLines.length * 40;
  const roleHeight = roleLines.length * 36;
  const reserved = (attributionHeight ? gap + attributionHeight : 0)
    + (roleHeight ? 8 + roleHeight : 0);

  const quote = fitText(ctx, text, {
    font: (size) => `700 ${size}px ${DISPLAY}`,
    maxWidth: CARD.measure,
    maxHeight: CARD.contentBottom - quoteTop - reserved,
    start: 68,
    min: 40,
  });
  if (!quote) return { ok: false };

  const attributionTop = quoteTop + (quote.lines.length * quote.lineHeight) + gap;
  return {
    ok: true,
    quote: { ...quote, top: quoteTop },
    attribution: { lines: attributionLines, top: attributionTop },
    role: roleLines.length
      ? { lines: roleLines, top: attributionTop + attributionHeight + 8 }
      : null,
  };
}

/**
 * Lays out a statement card: the page title as a tag, then the summary.
 */
export function layoutStatement(ctx, { text, title }) {
  const top = 90;
  const tag = fitText(ctx, title, {
    font: (size) => `700 ${size}px ${UI}`,
    maxWidth: CARD.measure,
    maxHeight: 200,
    start: 40,
    min: 28,
    ratio: 1.25,
    maxLines: 3,
  });
  if (!tag) return { ok: false };
  const statementTop = top + (tag.lines.length * tag.lineHeight) + 96;
  const statement = fitText(ctx, text, {
    font: (size) => `700 ${size}px ${DISPLAY}`,
    maxWidth: CARD.measure,
    maxHeight: CARD.contentBottom - statementTop,
    start: 80,
    min: 40,
  });
  if (!statement) return { ok: false };
  return {
    ok: true,
    tag: { ...tag, top },
    statement: { ...statement, top: statementTop },
  };
}

/**
 * @param {{ mode: 'quote'|'statement', text: string, title: string,
 *   author?: string, color: string }} options
 * @returns {string}
 */
export function buildAltText({
  mode, text, title, author, color,
}) {
  const footer = 'Footer: Adobe Labs wordmark and labs.adobe.com.';
  if (mode === 'statement') {
    return `Social card for ${title}. Large statement: ${text}. Background: ${color}. ${footer}`;
  }
  const byline = author ? `Byline: ${author}. ` : '';
  return `Pull-quote card. Large text reads: “${text}”. ${byline}Source: ${title}. `
    + `Background: ${color}. ${footer}`;
}

/**
 * @param {{ mode: 'quote'|'statement', text: string, title: string,
 *   url: string, alt: string }} options
 * @returns {string}
 */
export function buildCaption({
  mode, text, title, url, alt,
}) {
  const body = mode === 'quote' ? `“${text}”` : text;
  return `${body}\n\n${title} · ${COPY.brand}\n${url}\n\nAlt text: ${alt}`;
}

/* ---------- Canvas ---------- */

const lockupCache = new Map();

function withTimeout(promise, ms, label, onTimeout) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      onTimeout?.();
      reject(new Error(`${label} timed out`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Loads the Labs lockup SVG in the card's ink color. Never retyped as text.
 * @param {string} ink
 * @returns {Promise<HTMLImageElement>}
 */
export function loadLockup(ink) {
  if (lockupCache.has(ink)) return lockupCache.get(ink);
  const base = window.hlx?.codeBasePath ?? '';
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const load = (async () => {
    const response = await fetch(`${base}/blocks/header/img/logo.svg`, { signal: controller?.signal });
    if (!response.ok) throw new Error(`Lockup request failed: ${response.status}`);
    const svg = (await response.text()).replace(/currentColor/g, ink);
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    if (typeof img.decode === 'function') {
      await img.decode();
    } else {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
    }
    return img;
  })();
  const promise = withTimeout(load, TIMEOUTS.lockup, 'Lockup', () => controller?.abort());
  // A failed or timed-out load is evicted so the next render can retry.
  promise.catch(() => {
    if (lockupCache.get(ink) === promise) lockupCache.delete(ink);
  });
  lockupCache.set(ink, promise);
  return promise;
}

export function clearLockupCache() {
  lockupCache.clear();
}

async function ensureFonts(doc) {
  const { fonts } = doc;
  if (!fonts) return;
  const settle = (async () => {
    try {
      await Promise.all(FONT_LOADS.map((font) => fonts.load(font)));
      await fonts.ready;
    } catch { /* a missing face falls back down the stack, ending in sans-serif */ }
  })();
  // A stalled font load rejects so the card offers a retry rather than staying busy.
  await withTimeout(settle, TIMEOUTS.fonts, 'Fonts');
}

function drawLines(ctx, lines, x, top, lineHeight) {
  lines.forEach((line, i) => ctx.fillText(line, x, top + (i * lineHeight)));
}

function drawFooter(ctx, lockup) {
  ctx.font = `700 26px ${UI}`;
  setSpacing(ctx, '1px');
  ctx.fillText(COPY.footerUrl, CARD.x, CARD.footerTop);
  setSpacing(ctx, '0px');
  ctx.drawImage(
    lockup,
    CARD.x + CARD.measure - CARD.lockupWidth,
    CARD.footerTop + 1.2,
    CARD.lockupWidth,
    CARD.lockupHeight,
  );
}

/**
 * Draws the card. Returns false when the text cannot fit.
 */
export function drawCard(ctx, {
  mode, text, title, author, color, lockup,
}) {
  const layout = mode === 'quote'
    ? layoutPullQuote(ctx, { text, author, title })
    : layoutStatement(ctx, { text, title });
  if (!layout.ok) return false;

  ctx.clearRect(0, 0, CARD.width, CARD.height);
  ctx.fillStyle = color.background;
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  ctx.fillStyle = color.ink;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  if (mode === 'quote') {
    ctx.font = `900 360px ${DISPLAY}`;
    ctx.fillText('“', CARD.x - 8, 109);
    const { quote, attribution, role } = layout;
    ctx.font = `700 ${quote.size}px ${DISPLAY}`;
    drawLines(ctx, quote.lines, CARD.x, quote.top, quote.lineHeight);
    ctx.font = `700 32px ${UI}`;
    setSpacing(ctx, '2.56px');
    drawLines(ctx, attribution.lines, CARD.x, attribution.top, 40);
    if (role) {
      ctx.font = `400 28px ${UI}`;
      setSpacing(ctx, '1.68px');
      drawLines(ctx, role.lines, CARD.x, role.top, 36);
    }
    setSpacing(ctx, '0px');
  } else {
    const { tag, statement } = layout;
    ctx.font = `700 ${tag.size}px ${UI}`;
    drawLines(ctx, tag.lines, CARD.x, tag.top, tag.lineHeight);
    ctx.font = `700 ${statement.size}px ${DISPLAY}`;
    drawLines(ctx, statement.lines, CARD.x, statement.top, statement.lineHeight);
  }
  drawFooter(ctx, lockup);
  return true;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Empty canvas'))), 'image/png');
    } catch (error) {
      reject(error);
    }
  });
}

/* ---------- Page context ---------- */

function pageUrl(doc) {
  const canonical = doc.querySelector('link[rel="canonical"]')?.href;
  return (canonical || window.location.href).split('#')[0];
}

function readContext(doc, detail) {
  const title = normalizeText(detail.title || getMetadata('og:title', doc) || doc.title) || COPY.brand;
  const quoteText = normalizeText(detail.text);
  const mode = quoteText ? 'quote' : 'statement';
  const text = quoteText
    || normalizeText(getMetadata('og:description', doc) || getMetadata('description', doc))
    || title;
  return {
    mode,
    text,
    title,
    url: detail.url || pageUrl(doc),
    author: normalizeText(getMetadata('author', doc)),
  };
}

/* ---------- Dialog ---------- */

function el(doc, tag, className, attrs = {}) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
  return node;
}

let uid = 0;

function build(doc, context) {
  uid += 1;
  const titleId = `social-card-title-${uid}`;
  const isQuote = context.mode === 'quote';
  const dialog = el(doc, 'dialog', `social-card social-card--${context.mode}`, { 'aria-labelledby': titleId });

  const header = el(doc, 'div', 'social-card__header');
  const heading = el(doc, 'h2', 'social-card__title', { id: titleId });
  heading.textContent = isQuote ? COPY.quoteTitle : COPY.statementTitle;
  const closeButton = el(doc, 'button', 'social-card__close', {
    type: 'button',
    'aria-label': isQuote ? COPY.closeQuote : COPY.closeStatement,
  });
  closeButton.innerHTML = CLOSE_ICON;
  header.append(heading, closeButton);

  const preview = el(doc, 'figure', 'social-card__preview');
  const stage = el(doc, 'div', 'social-card__stage');
  const canvas = el(doc, 'canvas', 'social-card__canvas', {
    width: String(CARD.width),
    height: String(CARD.height),
  });
  canvas.hidden = true;
  const fallback = el(doc, 'blockquote', 'social-card__fallback');
  const fallbackText = el(doc, 'p');
  fallbackText.textContent = isQuote ? `“${context.text}”` : context.text;
  fallback.append(fallbackText);
  stage.append(canvas, fallback);

  const colors = el(doc, 'div', 'social-card__colors', { role: 'group', 'aria-label': COPY.colorGroup });
  const swatches = COLORS.map((color, i) => {
    const button = el(doc, 'button', 'social-card__swatch', {
      type: 'button',
      'aria-pressed': String(i === 0),
      'aria-label': color.label,
      'data-color': color.id,
    });
    button.style.setProperty('--social-card-swatch', color.background);
    colors.append(button);
    return button;
  });

  const source = el(doc, 'figcaption', 'social-card__source');
  const link = el(doc, 'a', null, { href: context.url });
  link.textContent = context.title;
  source.append(link);
  preview.append(stage, colors, source);

  const actions = el(doc, 'div', 'social-card__actions');
  const save = el(doc, 'a', 'social-card__button social-card__button--primary');
  save.textContent = COPY.save;
  save.hidden = true;
  const share = el(doc, 'button', 'social-card__button', { type: 'button' });
  share.textContent = COPY.share;
  share.hidden = true;
  const copy = el(doc, 'button', 'social-card__button', { type: 'button' });
  copy.textContent = COPY.copy;
  const retry = el(doc, 'button', 'social-card__button', { type: 'button' });
  retry.textContent = COPY.retry;
  retry.hidden = true;
  actions.append(save, share, retry, copy);

  const manual = el(doc, 'textarea', 'social-card__manual', { readonly: '', rows: '6', 'aria-label': COPY.captionLabel });
  manual.hidden = true;
  const status = el(doc, 'p', 'social-card__status', { role: 'status' });

  dialog.append(header, preview, actions, manual, status);
  return {
    dialog, closeButton, canvas, fallback, swatches, save, share, retry, copy, manual, status,
  };
}

/**
 * @param {Document} doc
 */
function createController(doc) {
  let session = null;

  const colorOf = (s) => COLORS.find((c) => c.id === s.color) || COLORS[0];

  function captionFor(s) {
    const alt = buildAltText({ ...s.context, color: colorOf(s).label.toLowerCase() });
    return { alt, caption: buildCaption({ ...s.context, alt }) };
  }

  function clearDownload(s) {
    if (s.objectUrl) URL.revokeObjectURL(s.objectUrl);
    s.objectUrl = null;
    s.file = null;
    s.save.hidden = true;
    s.save.removeAttribute('href');
    s.save.removeAttribute('download');
    s.share.hidden = true;
  }

  function showFallback(s) {
    s.canvas.hidden = true;
    s.canvas.removeAttribute('role');
    s.canvas.removeAttribute('aria-label');
    s.fallback.hidden = false;
    s.fallback.removeAttribute('aria-hidden');
  }

  function showCanvas(s, alt) {
    s.canvas.hidden = false;
    s.canvas.setAttribute('role', 'img');
    s.canvas.setAttribute('aria-label', alt);
    s.fallback.hidden = true;
    s.fallback.setAttribute('aria-hidden', 'true');
  }

  function canShareFile(s) {
    try {
      const data = { files: [s.file], title: s.context.title, text: captionFor(s).caption };
      return typeof navigator.share === 'function'
        && typeof navigator.canShare === 'function'
        && navigator.canShare(data);
    } catch {
      return false;
    }
  }

  async function render(s) {
    s.renderId += 1;
    const id = s.renderId;
    const stale = () => session !== s || id !== s.renderId;
    clearDownload(s);
    showFallback(s);
    if (doc.activeElement === s.retry) s.copy.focus();
    s.retry.hidden = true;
    s.status.textContent = COPY.preparing;
    s.dialog.setAttribute('aria-busy', 'true');

    const color = colorOf(s);
    let message = '';
    try {
      const lockupPromise = loadLockup(color.ink);
      await ensureFonts(doc);
      const lockup = await lockupPromise;
      if (stale()) return;
      const ctx = s.canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      if (!drawCard(ctx, { ...s.context, color, lockup })) {
        message = s.context.mode === 'quote' ? COPY.quoteTooLong : COPY.statementTooLong;
      } else {
        const blob = await canvasToBlob(s.canvas);
        if (stale()) return;
        s.objectUrl = URL.createObjectURL(blob);
        s.file = new File([blob], fileName({ ...s.context, color: color.id }), { type: 'image/png' });
        s.save.href = s.objectUrl;
        s.save.download = s.file.name;
        s.save.hidden = false;
        s.share.hidden = !canShareFile(s);
        showCanvas(s, captionFor(s).alt);
      }
    } catch {
      if (stale()) return;
      message = COPY.renderError;
    }
    if (stale()) return;
    s.dialog.removeAttribute('aria-busy');
    s.retry.hidden = message !== COPY.renderError;
    s.status.textContent = message;
  }

  async function copyCaption(s) {
    s.copyId += 1;
    const id = s.copyId;
    // A newer copy, color change or close makes this result stale.
    const stale = () => session !== s || id !== s.copyId;
    const { caption } = captionFor(s);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(caption);
      if (stale()) return;
      s.manual.hidden = true;
      s.status.textContent = COPY.copied;
    } catch {
      if (stale()) return;
      s.manual.value = caption;
      s.manual.hidden = false;
      s.status.textContent = COPY.copyManual;
      if (doc.activeElement === s.copy) {
        s.manual.focus();
        s.manual.select();
      }
    }
  }

  async function share(s) {
    if (!s.file) return;
    try {
      const data = { files: [s.file], title: s.context.title, text: captionFor(s).caption };
      await navigator.share(data);
      if (session === s) s.status.textContent = COPY.altReminder;
    } catch (error) {
      if (session !== s || error?.name === 'AbortError') return;
      s.status.textContent = COPY.shareError;
    }
  }

  function selectColor(s, id) {
    if (s.color === id) return;
    s.color = id;
    s.copyId += 1;
    s.swatches.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.color === id));
    });
    s.manual.hidden = true;
    render(s);
  }

  function close() {
    const s = session;
    if (!s) return;
    session = null;
    s.renderId += 1;
    clearDownload(s);
    doc.removeEventListener('keydown', s.onKeydown, true);
    if (s.dialog.open && typeof s.dialog.close === 'function') {
      try { s.dialog.close(); } catch { /* already closed */ }
    }
    s.dialog.removeAttribute('open');
    s.dialog.remove();
    doc.documentElement.classList.remove('social-card-open');
    if (s.returnTo?.isConnected && typeof s.returnTo.focus === 'function') {
      s.returnTo.focus({ preventScroll: true });
    }
    if (typeof s.restoreSelection === 'function') {
      try { s.restoreSelection(); } catch { /* the passage left the page */ }
    }
  }

  function trapFocus(s, event) {
    const items = [...s.dialog.querySelectorAll(FOCUSABLE)]
      .filter((node) => !node.disabled && !node.closest('[hidden]'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const inside = s.dialog.contains(doc.activeElement);
    if (event.shiftKey && (doc.activeElement === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (doc.activeElement === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  }

  function open(detail = {}) {
    const previous = session;
    const requested = detail.returnTo instanceof Element ? detail.returnTo : null;
    const returnTo = requested || previous?.returnTo || doc.activeElement;
    if (previous) {
      // Reopening replaces the card; only the newest caller's selection is restored.
      previous.returnTo = null;
      previous.restoreSelection = null;
      close();
    }

    const context = readContext(doc, detail);
    const s = {
      ...build(doc, context),
      context,
      color: COLORS[0].id,
      renderId: 0,
      copyId: 0,
      objectUrl: null,
      file: null,
      returnTo: returnTo && returnTo !== doc.body ? returnTo : null,
      restoreSelection: detail.restoreSelection,
    };

    s.closeButton.addEventListener('click', close);
    s.copy.addEventListener('click', () => copyCaption(s));
    s.share.addEventListener('click', () => share(s));
    s.retry.addEventListener('click', () => render(s));
    s.swatches.forEach((button) => button.addEventListener('click', () => selectColor(s, button.dataset.color)));
    s.dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close();
    });
    s.dialog.addEventListener('close', () => { if (session === s) close(); });
    s.dialog.addEventListener('click', (event) => {
      if (event.target !== s.dialog) return;
      // A click on the backdrop targets the dialog but lands outside its box.
      const r = s.dialog.getBoundingClientRect();
      const outside = event.clientX < r.left || event.clientX > r.right
        || event.clientY < r.top || event.clientY > r.bottom;
      if (outside) close();
    });
    s.onKeydown = (event) => {
      if (session !== s) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Tab') {
        trapFocus(s, event);
      }
    };
    doc.addEventListener('keydown', s.onKeydown, true);

    session = s;
    doc.body.append(s.dialog);
    doc.documentElement.classList.add('social-card-open');
    if (typeof s.dialog.showModal === 'function') {
      try { s.dialog.showModal(); } catch { s.dialog.setAttribute('open', ''); }
    } else {
      s.dialog.setAttribute('open', '');
    }
    s.closeButton.focus();
    render(s);
    return s.dialog;
  }

  return { open, close };
}

/* ---------- Entry ---------- */

let active = null;

/**
 * Exposes `window.labs.socialCard`, listens for `labs:share-card` and
 * announces `labs:share-card-ready` (for 06 Highlight) and
 * `labs:social-card-ready` with `{ open, close }` (for 04 Share).
 * Late listeners should check `window.labs.socialCard` first.
 * Idempotent; returns a teardown.
 * @param {{ doc?: Document }} [options]
 * @returns {() => void}
 */
export default function init({ doc = document } = {}) {
  if (active) return active.destroy;

  const controller = createController(doc);
  const api = {
    open: (detail) => controller.open(detail),
    close: () => controller.close(),
  };
  const onShareCard = (event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    controller.open(event.detail || {});
  };

  window.labs = window.labs || {};
  window.labs.socialCard = api;
  doc.addEventListener(SHARE_CARD_EVENT, onShareCard);

  const destroy = () => {
    controller.close();
    doc.removeEventListener(SHARE_CARD_EVENT, onShareCard);
    if (window.labs?.socialCard === api) delete window.labs.socialCard;
    active = null;
  };
  active = { destroy };
  doc.dispatchEvent(new CustomEvent(SHARE_CARD_READY_EVENT));
  doc.dispatchEvent(new CustomEvent(SOCIAL_CARD_READY_EVENT, { detail: api }));
  return destroy;
}
