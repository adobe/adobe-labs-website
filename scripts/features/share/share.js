/**
 * Share and cite (PRD `spec-share`): the bottom bar Share action and its
 * panel.
 *
 * Loaded from `scripts.js` inside the `labs-bottom-bar` block when page
 * metadata `labs-share` is `on`; `default()` registers the action.
 *
 * - Share pane (every template): Copy link (canonical URL, Clipboard API,
 *   then a selection fallback, then a visible "Page link" recovery field),
 *   Social card (only when a handler is registered, see
 *   `registerShareSocialCard`), and More, which reveals LinkedIn, X and
 *   "Share with your device" (only when `navigator.share` exists).
 * - Cite pane (Research articles with a title): APA, Chicago or BibTeX built
 *   from page metadata, Copy citation, and RIS / BibTeX downloads. Missing
 *   authors fall back to "Adobe Labs" as the group author in APA and Chicago;
 *   a missing date prints "n.d." in APA and is omitted elsewhere.
 *
 * Everything runs in the browser; nothing is sent anywhere.
 */
import { getMetadata, toClassName } from '../../aem.js';
import {
  getShareUrl,
  isArticleDetailPage,
  parseCardDate,
  trackInteraction,
} from '../../utils/utils.js';
import {
  BOTTOM_BAR_ORDER,
  announceBottomBar,
  getBottomBarTemplate,
  registerBottomBarAction,
} from '../bottom-bar/bottom-bar.js';

export const SHARE_ACTION_ID = 'share';
export const CITATION_FORMATS = Object.freeze(['apa', 'chicago', 'bibtex']);

const PUBLISHER = 'Adobe Labs';
const COPIED_MS = 2000;
const FORMAT_LABELS = { apa: 'APA', chicago: 'Chicago', bibtex: 'BibTeX' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const BIBTEX_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const SHARE_MESSAGES = Object.freeze({
  linkCopied: 'Link copied.',
  linkFailed: 'Couldn’t copy automatically. Copy the selected link.',
  deviceFailed: 'Couldn’t open device sharing. Choose LinkedIn or X, or copy the link.',
  citationFailed: 'Couldn’t copy automatically. Copy the selected citation.',
});

function strokeIcon(path, size = 18) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="${path}"/></svg>`;
}

const ICONS = {
  share: strokeIcon('M10 12.5V3M6.5 6.5 10 3l3.5 3.5M5 9.5H4v7.5h12V9.5h-1'),
  copy: strokeIcon('M7 7V3.5h9.5V13H13M3.5 7H13v9.5H3.5z'),
  card: strokeIcon('M3 4.5h14v11H3zM6 12.5h8M6 9.5h5'),
  more: strokeIcon('M4.5 10h.01M10 10h.01M15.5 10h.01'),
  external: strokeIcon('M5 15 15 5M8 5h7v7', 16),
  download: strokeIcon('M10 2.5v10M6 8.5l4 4 4-4M3.5 14v3h13v-3', 16),
};

/* ---------- Social card hook (component 05) ---------- */

let socialCardHandler = null;

/**
 * Lets the Social card feature (PRD `spec-social-card`) plug into the Share
 * pane. Without a handler the Social card button is not rendered.
 *
 * @param {function({ trigger: HTMLElement, returnTo: HTMLElement, url: string,
 *   title: string }): void} handler Called on click. `trigger` is the Social
 *   card button; `returnTo` is the Share launcher, where focus should go when
 *   the card closes (the Share panel may be gone by then).
 * @returns {function(): void} unregister
 */
export function registerShareSocialCard(handler) {
  if (typeof handler !== 'function') return () => {};
  socialCardHandler = handler;
  return () => {
    if (socialCardHandler === handler) socialCardHandler = null;
  };
}

/** Opt-in handshake event from the Social card feature. */
export const SOCIAL_CARD_READY_EVENT = 'labs:social-card-ready';

/**
 * Finds a Social card API (`{ open, close }`) on a ready event or on
 * `window.labs.socialCard`. Accepts `detail.socialCard` or the API as detail.
 * @param {CustomEvent} [event]
 * @returns {{ open: Function } | null}
 */
function findSocialCardApi(event) {
  const detail = event?.detail;
  const api = detail?.socialCard || detail || window.labs?.socialCard;
  return typeof api?.open === 'function' ? api : null;
}

/**
 * Bridges `window.labs.socialCard` into `registerShareSocialCard`, whichever
 * loads first: checks for an existing API now and listens on `document` for
 * the (non-bubbling) ready event.
 * Repeated ready events with the same API are ignored.
 * @returns {function(): void} disconnect (removes listener and registration)
 */
function connectSocialCard() {
  let api = null;
  let unregister = () => {};
  const adopt = (event) => {
    const next = findSocialCardApi(event);
    if (!next || next === api) return;
    unregister();
    api = next;
    unregister = registerShareSocialCard(({ returnTo, url, title }) => {
      next.open({ returnTo, url, title });
    });
  };
  adopt();
  document.addEventListener(SOCIAL_CARD_READY_EVENT, adopt);
  return () => {
    document.removeEventListener(SOCIAL_CARD_READY_EVENT, adopt);
    unregister();
    api = null;
  };
}

/* ---------- Metadata and citation formats ---------- */

/**
 * Whether a name is an organization or single name (kept verbatim).
 * @param {string} name
 * @returns {boolean}
 */
function isGroupName(name) {
  return /\badobe\b/i.test(name) || !/\s/.test(name);
}

/**
 * @param {string} name e.g. "Maya Lee (Adobe Research)"
 * @returns {{ full: string, first: string[], last: string, group: boolean }}
 */
function parseName(name) {
  const full = name.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (isGroupName(full)) {
    return {
      full, first: [], last: full, group: true,
    };
  }
  const parts = full.split(' ');
  const last = parts.pop();
  return {
    full, first: parts, last, group: false,
  };
}

/**
 * Citation data from page metadata. Missing fields stay empty; nothing is
 * invented.
 *
 * @param {Document} [doc]
 * @returns {{ title: string, authors: object[], date: Date|null, url: string,
 *   slug: string, publisher: string }}
 */
export function getCitationData(doc = document) {
  const title = (getMetadata('og:title', doc) || doc.title || '').trim();
  const authors = getMetadata('author', doc)
    .split(',')
    .map(parseName)
    .filter((author) => author.full);
  const date = parseCardDate(getMetadata('publication-date', doc));
  const url = getShareUrl();
  let slug = '';
  try {
    slug = toClassName(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
  } catch {
    slug = '';
  }
  return {
    title, authors, date, url, slug: slug || 'article', publisher: PUBLISHER,
  };
}

/** @param {string} text */
const withoutEndPeriod = (text) => text.replace(/[.\s]+$/, '');

/** "Last, F. M." */
function apaName({ first, last, group }) {
  if (group) return last;
  const initials = first.map((part) => `${part[0].toUpperCase()}.`).join(' ');
  return initials ? `${last}, ${initials}` : last;
}

/** @param {string[]} names */
function joinApa(names) {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`;
}

/** "Last, First Middle" */
function invertedName({ first, last, group }) {
  if (group || !first.length) return last;
  return `${last}, ${first.join(' ')}`;
}

/** @param {object[]} authors */
function chicagoNames(authors) {
  const names = authors.map((author, index) => (index ? author.full : invertedName(author)));
  if (names.length < 2) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

/**
 * APA 7: `Lee, M., & Chen, R. (2026, January 15). Title. Adobe Labs. URL`
 * @param {ReturnType<typeof getCitationData>} data
 * @returns {string}
 */
export function formatApa(data) {
  const { authors, date, publisher } = data;
  const group = !authors.length;
  const who = group ? publisher : joinApa(authors.map(apaName));
  const when = date
    ? `(${date.getFullYear()}, ${MONTHS[date.getMonth()]} ${date.getDate()})`
    : '(n.d.)';
  const parts = [`${withoutEndPeriod(who)}. ${when}.`];
  if (data.title) parts.push(`${withoutEndPeriod(data.title)}.`);
  // APA drops the publisher when it is also the author.
  if (!group) parts.push(`${publisher}.`);
  if (data.url) parts.push(data.url);
  return parts.join(' ');
}

/**
 * Chicago (web page):
 * `Lee, Maya, and Ray Chen. “Title.” Adobe Labs, January 15, 2026. URL.`
 * @param {ReturnType<typeof getCitationData>} data
 * @returns {string}
 */
export function formatChicago(data) {
  const { authors, date, publisher } = data;
  const group = !authors.length;
  const who = group ? publisher : chicagoNames(authors);
  const parts = [`${withoutEndPeriod(who)}.`];
  if (data.title) parts.push(`“${withoutEndPeriod(data.title)}.”`);
  const when = date ? `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}` : '';
  const source = [group ? '' : publisher, when].filter(Boolean).join(', ');
  if (source) parts.push(`${source}.`);
  if (data.url) parts.push(`${data.url}.`);
  return parts.join(' ');
}

/** Escapes BibTeX special characters in a field value. */
function bibtexValue(value) {
  return value.replace(/[{}]/g, '').replace(/([&%$#_])/g, '\\$1');
}

/**
 * BibTeX `url` value. Literal braces would unbalance the field, so they are
 * percent-encoded; `%7B` / `%7D` decode to the same characters, so the query
 * means the same thing to the server.
 * @param {string} url
 */
function bibtexUrl(url) {
  return url.replace(/\{/g, '%7B').replace(/\}/g, '%7D');
}

/** @param {object} author */
function bibtexAuthor(author) {
  return author.group ? `{${bibtexValue(author.full)}}` : bibtexValue(invertedName(author));
}

/**
 * BibTeX `@misc` entry. Missing fields are omitted.
 * @param {ReturnType<typeof getCitationData>} data
 * @returns {string}
 */
export function formatBibtex(data) {
  const { authors, date } = data;
  const key = ['adobelabs', data.slug, date?.getFullYear()].filter(Boolean).join('-');
  const fields = [
    data.title && ['title', `{${bibtexValue(data.title)}}`],
    authors.length && ['author', `{${authors.map(bibtexAuthor).join(' and ')}}`],
    date && ['year', `{${date.getFullYear()}}`],
    date && ['month', BIBTEX_MONTHS[date.getMonth()]],
    ['publisher', `{${PUBLISHER}}`],
    data.url && ['url', `{${bibtexUrl(data.url)}}`],
  ].filter(Boolean);
  const width = Math.max(...fields.map(([name]) => name.length));
  const lines = fields.map(([name, value]) => `  ${name.padEnd(width)} = ${value}`);
  return `@misc{${key},\n${lines.join(',\n')}\n}`;
}

/**
 * RIS record (CRLF line endings), for Zotero, EndNote or Mendeley.
 * @param {ReturnType<typeof getCitationData>} data
 * @returns {string}
 */
export function formatRis(data) {
  const { authors, date } = data;
  const pad = (n) => String(n).padStart(2, '0');
  const lines = [
    'TY  - ELEC',
    ...authors.map((author) => `AU  - ${invertedName(author)}`),
    data.title && `TI  - ${data.title}`,
    date && `PY  - ${date.getFullYear()}`,
    date && `DA  - ${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`,
    `PB  - ${PUBLISHER}`,
    data.url && `UR  - ${data.url}`,
    'ER  - ',
  ].filter(Boolean);
  return `${lines.join('\r\n')}\r\n`;
}

const FORMATTERS = { apa: formatApa, chicago: formatChicago, bibtex: formatBibtex };

/**
 * @param {string} format One of `CITATION_FORMATS`
 * @param {ReturnType<typeof getCitationData>} data
 * @returns {string}
 */
export function formatCitation(format, data) {
  return (FORMATTERS[format] || formatApa)(data);
}

/**
 * LinkedIn and X share URLs (the only targets the PRD lists).
 * @param {{ url: string, title?: string }} page
 * @returns {{ id: string, label: string, href: string }[]}
 */
export function buildShareTargets({ url, title = '' }) {
  const enc = encodeURIComponent;
  const text = title ? `text=${enc(title)}&` : '';
  return [
    { id: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}` },
    { id: 'x', label: 'X', href: `https://x.com/intent/post?${text}url=${enc(url)}` },
  ];
}

/**
 * Whether the page gets the Cite tab: a Research article with a title.
 * @returns {boolean}
 */
export function isCitable() {
  return getBottomBarTemplate() === 'research'
    && isArticleDetailPage()
    && Boolean(getCitationData().title);
}

/* ---------- Clipboard ---------- */

/**
 * Copies through a selected, off-screen textarea inside `container` (the
 * panel, so focus never leaves the bar and the panel stays open). Restores
 * focus afterwards.
 *
 * @param {string} text
 * @param {HTMLElement} container
 * @returns {boolean}
 */
function copyWithSelection(text, container) {
  const active = document.activeElement;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.tabIndex = -1;
  area.className = 'share-panel__offscreen';
  container.append(area);
  let copied = false;
  try {
    area.focus({ preventScroll: true });
    area.select();
    copied = typeof document.execCommand === 'function' && document.execCommand('copy') === true;
  } catch {
    copied = false;
  }
  area.remove();
  if (active && active !== document.body && active.isConnected) {
    active.focus({ preventScroll: true });
  }
  return copied;
}

/**
 * Clipboard API, then a selection fallback.
 *
 * @param {string} text
 * @param {HTMLElement} container Where the fallback textarea may live
 * @param {() => boolean} [isCurrent] Checked before the fallback runs, so a
 *   late Clipboard API rejection never copies or moves focus for a stale request
 * @returns {Promise<boolean>}
 */
export async function copyText(text, container, isCurrent = () => true) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the selection fallback */
  }
  if (!container?.isConnected || !isCurrent()) return false;
  return copyWithSelection(text, container);
}

/* ---------- DOM helpers ---------- */

/**
 * @param {string} tag
 * @param {object} [attrs] `className`, `text`, `hidden`, or attributes
 * @param {...Node} children
 * @returns {HTMLElement}
 */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'hidden') node.hidden = true;
    else node.setAttribute(key, value === true ? '' : value);
  });
  node.append(...children);
  return node;
}

/** @param {string} markup Static markup from `ICONS` */
function icon(markup) {
  const wrap = el('span', { className: 'share-panel__icon', 'aria-hidden': 'true' });
  wrap.innerHTML = markup;
  return wrap;
}

const hiddenText = (text) => el('span', { className: 'visually-hidden', text });

/** Live region that stays mounted; empty means silent. */
const liveStatus = (modifier) => el('p', { className: `share-panel__status share-panel__status--${modifier}`, role: 'status' });

/* ---------- Panel ---------- */

let panelCount = 0;
let lastFormat = 'apa';
let current = null;

/**
 * @param {object} session Per-open state: `alive()`, timers, tokens
 * @param {HTMLElement} panelEl
 * @param {{ url: string, title: string }} page
 * @returns {HTMLElement}
 */
function buildSharePane(session, panelEl, page) {
  const n = session.id;
  const pane = el('div', { className: 'share-panel__pane share-panel__pane--share' });

  const copyLabel = el('span', { text: 'Copy link' });
  const copyButton = el('button', { type: 'button', className: 'share-panel__copy-link' }, icon(ICONS.copy), copyLabel);
  const recoveryId = `share-recovery-${n}`;
  const recoveryField = el('textarea', {
    id: recoveryId,
    className: 'share-panel__recovery-field',
    rows: '2',
    readonly: true,
    spellcheck: 'false',
  });
  recoveryField.value = page.url;
  const recovery = el(
    'div',
    { className: 'share-panel__recovery', hidden: true },
    el('label', { for: recoveryId, text: 'Page link' }),
    recoveryField,
  );
  const linkStatus = liveStatus('link');

  copyButton.addEventListener('click', async () => {
    session.copyToken += 1;
    const token = session.copyToken;
    const isCurrent = () => session.alive() && token === session.copyToken;
    const copied = await copyText(page.url, panelEl, isCurrent);
    if (!isCurrent()) return;
    window.clearTimeout(session.copiedTimer);
    if (copied) {
      const focusWasInRecovery = recovery.contains(document.activeElement);
      recovery.hidden = true;
      if (focusWasInRecovery) copyButton.focus();
      copyLabel.textContent = 'Copied';
      copyButton.classList.add('share-panel__copy-link--copied');
      linkStatus.textContent = SHARE_MESSAGES.linkCopied;
      announceBottomBar(SHARE_MESSAGES.linkCopied);
      session.copiedTimer = window.setTimeout(() => {
        copyLabel.textContent = 'Copy link';
        copyButton.classList.remove('share-panel__copy-link--copied');
        linkStatus.textContent = '';
      }, COPIED_MS);
      trackInteraction('share-copy-link', page.url);
      return;
    }
    copyLabel.textContent = 'Copy link';
    copyButton.classList.remove('share-panel__copy-link--copied');
    recovery.hidden = false;
    linkStatus.textContent = SHARE_MESSAGES.linkFailed;
    // Move focus only while the user is still in this panel.
    const active = document.activeElement;
    if (!active || active === document.body || panelEl.contains(active)) recoveryField.focus();
    recoveryField.select();
  });

  pane.append(copyButton, recovery, linkStatus);

  const row = el('div', { className: 'share-panel__row' });
  if (socialCardHandler) {
    const handler = socialCardHandler;
    const social = el('button', { type: 'button', className: 'share-panel__secondary', 'data-share-social-card': true }, icon(ICONS.card), el('span', { text: 'Social card' }));
    social.addEventListener('click', (event) => {
      trackInteraction('share-social-card', page.url);
      const trigger = event.currentTarget;
      const returnTo = page.launcher?.isConnected ? page.launcher : trigger;
      handler({
        trigger, returnTo, url: page.url, title: page.title,
      });
    });
    row.append(social);
  }

  const moreId = `share-more-${n}`;
  const more = el('button', {
    type: 'button',
    className: 'share-panel__secondary',
    'aria-expanded': 'false',
    'aria-controls': moreId,
  }, icon(ICONS.more), el('span', { text: 'More' }));
  row.append(more);
  pane.append(row);

  const list = el('ul', { className: 'share-panel__targets', 'aria-label': 'More places to share' });
  buildShareTargets(page).forEach((target) => {
    const link = el('a', {
      className: 'share-panel__target',
      href: target.href,
      target: '_blank',
      rel: 'noopener noreferrer',
      'data-share-target': target.id,
    }, el('span', { text: target.label }), icon(ICONS.external), hiddenText(' (opens in a new tab)'));
    link.addEventListener('click', () => trackInteraction(`share-${target.id}`, page.url));
    list.append(el('li', {}, link));
  });
  const moreSection = el(
    'div',
    { id: moreId, className: 'share-panel__more', hidden: true },
    el('p', { className: 'share-panel__eyebrow', text: 'Share on' }),
    list,
  );

  if (typeof navigator.share === 'function') {
    const device = el('button', { type: 'button', className: 'share-panel__device', text: 'Share with your device' });
    const deviceStatus = liveStatus('device');
    device.addEventListener('click', async () => {
      session.deviceToken += 1;
      const token = session.deviceToken;
      deviceStatus.textContent = '';
      try {
        await navigator.share({ title: page.title, url: page.url });
        if (session.alive() && token === session.deviceToken) trackInteraction('share-device', page.url);
      } catch (error) {
        if (!session.alive() || token !== session.deviceToken) return;
        if (error?.name === 'AbortError') return;
        deviceStatus.textContent = SHARE_MESSAGES.deviceFailed;
      }
    });
    moreSection.append(el('div', { className: 'share-panel__device-row' }, device, deviceStatus));
  }

  more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    more.setAttribute('aria-expanded', String(open));
    moreSection.hidden = !open;
  });
  pane.append(moreSection);
  return pane;
}

/**
 * Selects the contents of `node` so the reader can copy it by hand.
 * @param {Node} node
 */
function selectContents(node) {
  const selection = window.getSelection?.();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * @param {object} session
 * @param {ReturnType<typeof getCitationData>} data
 * @returns {HTMLElement}
 */
function buildCitePane(session, data) {
  const pane = el('div', { className: 'share-panel__pane share-panel__pane--cite' });
  const group = el('div', {
    className: 'share-panel__formats',
    role: 'group',
    'aria-label': 'Citation format',
  });
  const output = el('p', { className: 'share-panel__citation' });
  const citeStatus = liveStatus('cite');
  let format = CITATION_FORMATS.includes(lastFormat) ? lastFormat : 'apa';

  const render = () => {
    output.textContent = formatCitation(format, data);
    output.classList.toggle('share-panel__citation--code', format === 'bibtex');
    citeStatus.textContent = '';
  };
  const buttons = CITATION_FORMATS.map((key) => el('button', {
    type: 'button',
    className: 'share-panel__format',
    'data-format': key,
    'aria-pressed': String(key === format),
    text: FORMAT_LABELS[key],
  }));
  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      format = button.dataset.format;
      lastFormat = format;
      session.citeToken += 1;
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      render();
    });
  });
  group.append(...buttons);
  render();

  const copy = el('button', { type: 'button', className: 'share-panel__primary', text: 'Copy citation' });
  copy.addEventListener('click', async () => {
    session.citeToken += 1;
    const token = session.citeToken;
    const copiedFormat = format;
    const isCurrent = () => session.alive() && token === session.citeToken;
    const copied = await copyText(output.textContent, pane, isCurrent);
    if (!isCurrent()) return;
    if (copied) {
      citeStatus.textContent = `${FORMAT_LABELS[copiedFormat]} citation copied.`;
      trackInteraction(`share-cite-${copiedFormat}`, data.url);
      return;
    }
    selectContents(output);
    citeStatus.textContent = SHARE_MESSAGES.citationFailed;
  });

  const file = `adobe-labs-${data.slug}`;
  const ris = el('a', {
    className: 'share-panel__download',
    href: `data:application/x-research-info-systems;charset=utf-8,${encodeURIComponent(formatRis(data))}`,
    download: `${file}.ris`,
  }, icon(ICONS.download), el('span', { text: 'RIS' }), hiddenText(' file for Zotero, EndNote or Mendeley'));
  const bib = el('a', {
    className: 'share-panel__download',
    href: `data:application/x-bibtex;charset=utf-8,${encodeURIComponent(formatBibtex(data))}`,
    download: `${file}.bib`,
  }, icon(ICONS.download), el('span', { text: 'BibTeX' }), hiddenText(' file'));
  ris.addEventListener('click', () => trackInteraction('share-cite-ris', data.url));
  bib.addEventListener('click', () => trackInteraction('share-cite-bib', data.url));

  pane.append(
    el('p', { className: 'share-panel__eyebrow', text: 'Citation style' }),
    group,
    output,
    el('div', { className: 'share-panel__actions' }, copy, ris, bib),
    citeStatus,
  );
  return pane;
}

/**
 * Share / Cite tablist: automatic activation, roving tabindex, wrapping
 * arrows, Home and End.
 * @param {object} session
 * @param {HTMLElement[]} panes
 * @returns {HTMLElement}
 */
function buildTabs(session, panes) {
  const tablist = el('div', { className: 'share-panel__tabs', role: 'tablist', 'aria-label': 'Share or cite' });
  const tabs = ['Share', 'Cite'].map((label, index) => {
    const id = `share-tab-${session.id}-${index}`;
    const paneId = `share-pane-${session.id}-${index}`;
    panes[index].id = paneId;
    panes[index].setAttribute('role', 'tabpanel');
    panes[index].setAttribute('aria-labelledby', id);
    return el('button', {
      type: 'button',
      id,
      role: 'tab',
      className: 'share-panel__tab',
      'aria-controls': paneId,
      text: label,
    });
  });
  const select = (index, focus) => {
    // A pending copy belongs to the pane being left; drop its result.
    session.copyToken += 1;
    session.citeToken += 1;
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panes[i].hidden = !selected;
    });
    if (focus) tabs[index].focus();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index, false));
    tab.addEventListener('keydown', (event) => {
      const last = tabs.length - 1;
      const next = {
        ArrowRight: index === last ? 0 : index + 1,
        ArrowLeft: index === 0 ? last : index - 1,
        Home: 0,
        End: last,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(next, true);
    });
  });
  tablist.append(...tabs);
  select(0, false);
  return tablist;
}

/**
 * Opens the Share panel, or closes it when its launcher is already expanded.
 * @param {Event} event
 * @param {object} ctx Bottom bar action context
 */
function onActivate(event, ctx) {
  const trigger = event.currentTarget;
  if (current && trigger?.getAttribute('aria-expanded') === 'true') {
    current.close({ restoreFocus: true });
    return;
  }
  const data = getCitationData();
  const citable = isCitable();
  const page = { url: data.url, title: data.title, launcher: trigger };
  panelCount += 1;
  const session = {
    id: panelCount, open: true, copyToken: 0, deviceToken: 0, citeToken: 0, copiedTimer: 0,
  };
  let element = null;
  session.alive = () => session.open && Boolean(element?.isConnected);

  const handle = ctx.openPanel({
    trigger,
    label: citable ? 'Share and cite' : 'Share',
    className: `share-panel${citable ? ' share-panel--citable' : ''}`,
    // Keyboard opens land on the selected tab (or Copy link).
    focus: event.detail === 0 ? 'first' : 'auto',
    content: (body, panel) => {
      element = panel.element;
      const sharePane = buildSharePane(session, panel.element, page);
      if (!citable) {
        body.append(sharePane);
        return;
      }
      const citePane = buildCitePane(session, data);
      body.append(buildTabs(session, [sharePane, citePane]), sharePane, citePane);
    },
    onClose: () => {
      session.open = false;
      window.clearTimeout(session.copiedTimer);
      if (current?.session === session) current = null;
    },
  });
  if (handle) current = { ...handle, session };
}

/**
 * Registers the Share action on every template (Copy link always has a
 * destination).
 * @returns {function(): void|false} unregister, or false when already registered
 */
export default function init() {
  const unregisterAction = registerBottomBarAction({
    id: SHARE_ACTION_ID,
    label: 'Share',
    icon: ICONS.share,
    order: BOTTOM_BAR_ORDER.share,
    isAvailable: () => true,
    onActivate,
  });
  if (!unregisterAction) return false;
  const disconnect = connectSocialCard();
  return () => {
    disconnect();
    unregisterAction();
  };
}
