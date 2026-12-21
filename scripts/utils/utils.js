/**
 * Utilities / helpers used by blocks and custom scripts.
 *
 * Note: Because there is no bundler, avoid importing files here, so
 * there are not an excessive number of network requests on the page.
 * `toClassName` comes from aem.js, which is already loaded on every page.
 */
import {
  buildBlock, getMetadata, readBlockConfig, toCamelCase, toClassName,
} from '../aem.js';

/**
 * Site sections shared by content-grid and grid-item.
 * @type {Object<string, {label: string, path: string}>}
 */
export const SECTIONS = {
  research: { label: 'Research', path: '/research/' },
  workflows: { label: 'Workflows', path: '/workflows/' },
  sneaks: { label: 'Sneaks', path: '/sneaks/' },
  playground: { label: 'Playground', path: '/playground/' },
};

/**
 * Known section for a slug or authored name, or null if unknown.
 * @param {string} [name]
 * @returns {{ slug: string, label: string, path: string }|null}
 */
export function getSection(name) {
  const slug = toClassName(name);
  const section = SECTIONS[slug];
  if (!section) return null;
  return { slug, label: section.label, path: section.path };
}

/**
 * Known section for a page path's first segment, or null if unknown.
 * @param {string} [path]
 * @returns {{ slug: string, label: string, path: string }|null}
 */
export function getSectionFromPath(path) {
  return getSection(String(path || '').split('/').filter(Boolean)[0]);
}

/**
 * Returns an absolute http(s) URL, or an empty string if the value is missing
 * or uses a non-http protocol (javascript:, data:, etc.).
 *
 * @param {string} value Candidate URL, possibly relative
 * @returns {string}
 */
export function toSafeHttpUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch {
    /* ignore invalid URLs */
  }
  return '';
}

/**
 * Production hostname(s) for the live website.
 */
export const PRODUCTION_HOSTS = new Set(['adobelabs.com', 'www.adobelabs.com', 'labs.adobe.com']);

/**
 * This project's preview and live hosts:
 * `{ref}--adobe-labs-website--adobe.aem.page` and `.aem.live`.
 */
const AEM_HOST_SUFFIX = /--adobe-labs-website--adobe\.aem\.(?:page|live)$/;

/** Screen-reader text appended when a link opens in a new tab. */
const NEW_TAB_HINT = '(opens in a new tab)';

/**
 * Hostname without a trailing dot, lowercased.
 * @param {string} hostname Host to normalize
 * @returns {string}
 */
function normalizeHostname(hostname) {
  return String(hostname || '').toLowerCase().replace(/\.$/, '');
}

/**
 * Whether `hostname` is this site: the current host, labs.adobe.com, or an
 * AEM preview/live host for this project.
 * @param {string} hostname Hostname to test
 * @returns {boolean}
 */
function isInternalHostname(hostname) {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  if (host === normalizeHostname(window.location.hostname)) return true;
  if (PRODUCTION_HOSTS.has(host)) return true;
  return AEM_HOST_SUFFIX.test(host);
}

/**
 * Whether an anchor points at another website.
 * Root-relative links, labs.adobe.com, and this project's `.aem.page` /
 * `.aem.live` URLs are on-site. mailto, tel, and other non-http(s) links are not.
 *
 * @param {Element} link Anchor element
 * @returns {boolean}
 */
export function isExternalLink(link) {
  const href = link?.getAttribute?.('href');
  if (!href) return false;
  let url;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return !isInternalHostname(url.hostname);
}

/**
 * Keeps an existing `rel` and adds `noopener` and `noreferrer`.
 * @param {Element} link Anchor element
 * @returns {void}
 */
function setExternalRel(link) {
  const tokens = (link.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
  ['noopener', 'noreferrer'].forEach((token) => {
    if (!tokens.includes(token)) tokens.push(token);
  });
  link.setAttribute('rel', tokens.join(' '));
}

/**
 * Tells assistive tech the link opens a new tab, without replacing an
 * existing accessible name. Matches the footer social and menu links.
 * @param {Element} link Anchor element
 * @returns {void}
 */
function ensureNewTabHint(link) {
  const ariaLabel = link.getAttribute('aria-label');
  if (ariaLabel) {
    if (!ariaLabel.includes(NEW_TAB_HINT)) {
      link.setAttribute('aria-label', `${ariaLabel} ${NEW_TAB_HINT}`);
    }
    return;
  }
  const hinted = [...link.querySelectorAll('.visually-hidden')]
    .some((node) => node.textContent.includes(NEW_TAB_HINT));
  if (hinted) return;

  const hint = document.createElement('span');
  hint.className = 'visually-hidden';
  hint.textContent = ` ${NEW_TAB_HINT}`;
  link.append(hint);
}

/** Outlined ↗ from Figma (Adobe Clean Display Black). The webfont lacks this glyph. */
const EXTERNAL_ARROW_PATH = 'M3.072 13.704L0.552 11.184L8.592 3.144H0L3.144 0'
  + 'L14.208.024V11.16L11.112 14.232V5.664L3.072 13.704Z';

/**
 * Decorative external-link arrow. `currentColor` tracks the surrounding text.
 * Hidden from assistive tech; the link's own name carries the meaning.
 * @returns {SVGSVGElement}
 */
export function createExternalArrow() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 15 15');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', EXTERNAL_ARROW_PATH);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

/**
 * Gives a decorative underline copy its text through CSS (`[data-ghost-text]::before`),
 * so headings and crawlers see the real text only once.
 * @param {HTMLElement} el Copy to fill; existing children stay after the text
 * @param {string} text
 */
export function setGhostText(el, text) {
  el.dataset.ghostText = text;
}

/** Thin external-link arrow. The viewBox matches the ink so the arrow fills the icon box. */
const EXTERNAL_ICON_PATH = 'M1.056 8.016L0.272 7.216L6.48 1.008H0L0.992 0H8.256V7.296L7.28 8.288V1.792L1.056 8.016Z';

/**
 * Decorative thin external-link arrow for inline text links. `currentColor` tracks the text.
 * @param {string} className Class for the block's sizing rule
 * @returns {SVGSVGElement}
 */
export function createExternalIcon(className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 8.288 8.288');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', EXTERNAL_ICON_PATH);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

/**
 * Marks one external link so it opens in a new tab.
 * @param {Element} link Anchor element
 * @returns {void}
 */
export function markExternalLink(link) {
  if (!isExternalLink(link)) return;
  link.setAttribute('target', '_blank');
  setExternalRel(link);
  ensureNewTabHint(link);
}

/**
 * Marks every external link under `root`.
 * @param {ParentNode} [root=document] Tree to search
 * @returns {void}
 */
export function markExternalLinks(root = document) {
  root.querySelectorAll('a[href]').forEach(markExternalLink);
}

/** @type {MutationObserver|undefined} */
let externalLinksObserver;

/**
 * Marks external links already in the document, and links added later
 * (header, footer, fragments, blocks).
 * @param {Document} [doc=document] Document to watch
 * @returns {MutationObserver}
 */
export function watchExternalLinks(doc = document) {
  const root = doc.body || doc.documentElement;
  markExternalLinks(root);
  externalLinksObserver?.disconnect();
  externalLinksObserver = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.matches('a[href]')) markExternalLink(node);
        markExternalLinks(node);
      });
    });
  });
  externalLinksObserver.observe(root, { childList: true, subtree: true });
  return externalLinksObserver;
}

/**
 * Builds a lookup of authored field names to their value cells.
 * Key/value block content is a table: each row is [label, value].
 * Labels are slugified so "Is Video" and "is-video" resolve the same.
 *
 * @param {Element} block The block element
 * @returns {Object<string, Element>} Map of field name to value cell
 */
export function getAuthoredCells(block) {
  const cells = {};
  [...block.children].forEach((row) => {
    const [label, cell] = row.children;
    if (!label || !cell) return;
    cells[toClassName(label.textContent)] = cell;
  });
  return cells;
}

/**
 * Text of `node`, skipping `.visually-hidden` subtrees.
 * Those nodes are screen-reader hints. `textContent` would copy them into
 * visible block text (the hero headline stacks the string twice).
 *
 * @param {Node} node
 * @returns {string}
 */
function textExcludingVisuallyHidden(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  if (node.classList.contains('visually-hidden')) return '';
  return [...node.childNodes].map(textExcludingVisuallyHidden).join('');
}

/**
 * Returns trimmed text from an authored cell, or an empty string if missing.
 * Ignores `.visually-hidden` hints such as "(opens in a new tab)".
 *
 * @param {Element} [cell] The value cell
 * @returns {string}
 */
export function getCellText(cell) {
  if (!cell) return '';
  return textExcludingVisuallyHidden(cell).trim();
}

/**
 * Returns the href of the first link in an authored cell.
 *
 * @param {Element} [cell] The value cell
 * @returns {string}
 */
export function getCellLinkHref(cell) {
  return cell?.querySelector('a[href]')?.href || '';
}

/**
 * Returns the picture or img element from an authored media cell.
 *
 * @param {Element} [cell] The image field cell
 * @returns {Element|null}
 */
export function getCellMedia(cell) {
  if (!cell) return null;
  return cell.querySelector('picture') || cell.querySelector('img');
}

/**
 * Whether an authored flag cell is true (`true`, `yes`, or `1`, case-insensitive).
 *
 * @param {Element} [cell] The flag cell
 * @returns {boolean}
 */
export function isAuthoredTrue(cell) {
  return /^(true|yes|1)$/i.test(getCellText(cell));
}

/**
 * Parse a publication date without shifting ISO calendar days across timezones.
 * @param {string} [value] ISO (`YYYY-MM-DD`) or any string `Date` can parse
 * @returns {Date|null}
 */
export function parseCardDate(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Card subhead date: "Oct 2026" (month + year, no day).
 * @param {string} [value] Publication date string
 * @returns {string} Formatted label, or an empty string when unparseable
 */
export function formatCardDate(value) {
  const date = parseCardDate(value);
  if (!date) return '';

  return date.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

const DEFAULT_ARTICLE_PRE_FOOTER = '/fragments/article-pre-footer';

const COPY_LINK_LABEL = 'Copy URL';
const COPIED_LABEL = 'Copied';
const COPY_SUCCESS_STATUS = 'URL copied';
const COPY_FAILURE_STATUS = 'Unable to copy URL';
const COPY_LINK_REVERT_MS = 2000;

const LINK_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="M4.78213 16.8732C3.84521 16.8732 2.90919 16.5164 2.19639 15.8036C0.770805 14.378 0.770805 12.0577 2.19639 10.6313L5.71113 7.11651C7.13759 5.69093 9.45703 5.6918 10.8835 7.11651C11.0786 7.3125 11.25 7.52783 11.3933 7.75547C11.5919 8.071 11.497 8.4876 11.1814 8.68623C10.8642 8.88575 10.4493 8.78907 10.2507 8.47442C10.1602 8.33027 10.0512 8.19405 9.92724 8.07012C9.02812 7.171 7.56474 7.17188 6.66563 8.071L3.15088 11.5857C2.25176 12.4857 2.25176 13.95 3.15088 14.8491C4.05176 15.75 5.51514 15.7465 6.41426 14.8491L8.1712 13.0922C8.43487 12.8285 8.86202 12.8285 9.12569 13.0922C9.38937 13.3559 9.38937 13.783 9.12569 14.0467L7.36876 15.8036C6.65597 16.5164 5.71904 16.8724 4.78213 16.8732ZM12.2889 10.8835L15.8036 7.36876C17.2292 5.94229 17.2292 3.62198 15.8036 2.1964C14.378 0.770814 12.0568 0.770814 10.6312 2.1964L8.87431 3.95333C8.61064 4.217 8.61064 4.64415 8.87431 4.90783C9.13799 5.1715 9.56514 5.1715 9.82881 4.90783L11.5857 3.15089C12.4849 2.25265 13.9482 2.25089 14.8491 3.15089C15.7482 4.05001 15.7482 5.51427 14.8491 6.41427L11.3344 9.92902C10.4353 10.8281 8.97188 10.829 8.07277 9.9299C7.94884 9.80597 7.83986 9.66974 7.74932 9.5256C7.55069 9.21095 7.13585 9.11427 6.81856 9.31379C6.50303 9.51242 6.40812 9.92902 6.60675 10.2445C6.75001 10.4722 6.9214 10.6875 7.11652 10.8835C7.83019 11.5963 8.76622 11.9531 9.70313 11.9531C10.6392 11.9531 11.5761 11.5963 12.2889 10.8835Z"/>
</svg>
`.trim();

const CHECK_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="M16.2129 5.26855C16.4775 5.5332 16.4775 5.96094 16.2129 6.22559L8.15039 14.2881C8.02148 14.417 7.84961 14.4814 7.67773 14.4814C7.50586 14.4814 7.33398 14.417 7.20508 14.2881L2.78711 9.87012C2.52246 9.60547 2.52246 9.17773 2.78711 8.91309C3.05176 8.64844 3.47949 8.64844 3.74414 8.91309L7.67773 12.8467L15.2559 5.26855C15.5205 5.00391 15.9482 5.00391 16.2129 5.26855Z"/>
</svg>
`.trim();

const DOWNLOAD_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="m13.53027 9.42676c-.29199-.29199-.7666-.29395-1.06055 0l-1.7168 1.71411V2.75c0-.41406-.33594-.75-.75-.75s-.75.33594-.75.75v8.39941l-1.72266-1.72266c-.29297-.29297-.76758-.29297-1.06055 0s-.29297.76758 0 1.06055l2.99805 2.99805c.14648.14648.33789.21973.53027.21973.19141 0 .38379-.07324.53027-.21973l3.00195-2.99805c.29297-.29199.29297-.76758 0-1.06055Z"/>
  <path fill="currentColor" d="M15.75 18H4.25c-1.24023 0-2.25-1.00977-2.25-2.25v-2.02148c0-.41406.33594-.75.75-.75s.75.33594.75.75v2.02148c0 .41309.33691.75.75.75h11.5c.41309 0 .75-.33691.75-.75v-2.02148c0-.41406.33594-.75.75-.75s.75.33594.75.75v2.02148c0 1.24023-1.00977 2.25-2.25 2.25Z"/>
</svg>
`.trim();

/** Spectrum S2_Icon_Email_20_N, exported from the article action group. */
const FEEDBACK_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="M15.0749 2.69336H2.9249C1.8087 2.69336 0.899902 3.60215 0.899902 4.71836V13.2684C0.899902 14.3846 1.8087 15.2934 2.9249 15.2934H15.0749C16.1911 15.2934 17.0999 14.3846 17.0999 13.2684V4.71836C17.0999 3.60215 16.1911 2.69336 15.0749 2.69336ZM14.6963 4.04336L9.44287 8.61807C9.1915 8.83779 8.80918 8.83779 8.55606 8.61807L3.30349 4.04336H14.6963ZM15.0749 13.9434H2.9249C2.55312 13.9434 2.2499 13.6401 2.2499 13.2684V4.91523L7.66923 9.63584C8.04893 9.96631 8.52441 10.1315 8.9999 10.1315C9.47539 10.1315 9.95088 9.96631 10.3297 9.63584L15.7499 4.91523V13.2684C15.7499 13.6401 15.4467 13.9434 15.0749 13.9434Z"/>
</svg>
`.trim();

const DA_HOSTS = new Set(['da.live', 'www.da.live', 'content.da.live']);
const DA_SITE_PREFIX = '/adobe/adobe-labs-website';
const DOWNLOAD_LABEL = 'Download';
const FEEDBACK_LABEL = 'Feedback';
const FEEDBACK_HINT = '(opens email)';
const FEEDBACK_EMAIL = 'labs@adobe.com';

/**
 * Site path for a DA authoring or content URL on this project, or empty.
 * File path is in the hash on `da.live` (`/media` there is the app, not the
 * folder) and in the pathname on `content.da.live`.
 *
 * @param {URL} url Parsed DA URL
 * @returns {string}
 */
function getDaSiteFilePath(url) {
  const encoded = url.hostname === 'content.da.live'
    ? url.pathname
    : (url.hash.replace(/^#/, '') || url.pathname);
  let path = encoded;
  try {
    path = decodeURIComponent(encoded);
  } catch {
    return '';
  }
  if (!path.startsWith(`${DA_SITE_PREFIX}/`)) return '';
  const sitePath = path.slice(DA_SITE_PREFIX.length);
  const last = sitePath.split('/').pop();
  if (!last || !last.includes('.')) return '';
  return sitePath;
}

/**
 * Absolute http(s) URL for an authored file link.
 * DA media-browser URLs for this site become a same-origin file URL.
 *
 * @param {string} [value] Authored URL
 * @returns {string} Empty when the URL is unsafe or not a file on this site
 */
export function toSiteFileUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (DA_HOSTS.has(url.hostname)) {
      const sitePath = getDaSiteFilePath(url);
      if (!sitePath) return '';
      return new URL(sitePath, window.location.href).href;
    }
    return url.href;
  } catch {
    return '';
  }
}

/**
 * Public href for the article Download action from `download-link` metadata.
 *
 * @returns {string}
 */
function getDownloadHref() {
  return toSiteFileUrl(getMetadata('download-link').trim());
}

/**
 * Filename hint for the `download` attribute, from the URL pathname.
 *
 * @param {string} href Download href
 * @returns {string}
 */
function getDownloadFilename(href) {
  try {
    const last = new URL(href, window.location.href)
      .pathname
      .split('/')
      .filter(Boolean)
      .pop();
    return last ? decodeURIComponent(last) : '';
  } catch {
    return '';
  }
}

/**
 * Whether a download href points at a PDF, by its pathname extension.
 * PDFs get native in-tab preview instead of a forced download.
 *
 * @param {string} href Download href
 * @returns {boolean}
 */
function isPdfHref(href) {
  try {
    return new URL(href, window.location.href).pathname.toLowerCase().endsWith('.pdf');
  } catch {
    return false;
  }
}

/**
 * Mailto for the article Feedback action. The subject is "Feedback: " plus
 * the page metadata Title. AEM writes that row to `og:title`, not
 * `meta[name="title"]`. A missing title omits the query.
 *
 * @returns {string}
 */
function getFeedbackHref() {
  const title = getMetadata('og:title').trim();
  const base = `mailto:${FEEDBACK_EMAIL}`;
  if (!title) return base;
  return `${base}?subject=${encodeURIComponent(`Feedback: ${title}`)}`;
}

/**
 * Article meta action buttons. Copy URL and Feedback always ship. Download
 * is gated on `download-link` metadata.
 *
 * @type {Array<{
 *   id: string,
 *   label: string,
 *   render: 'button'|'a',
 *   icon: string,
 *   isEnabled?: function(): boolean,
 *   getHref?: function(): string,
 *   download?: boolean,
 *   hint?: string,
 * }>}
 */
const META_ACTIONS = [
  {
    id: 'copy-link',
    label: COPY_LINK_LABEL,
    render: 'button',
    icon: LINK_ICON_SVG,
    isEnabled: () => true,
  },
  {
    id: 'download',
    label: DOWNLOAD_LABEL,
    render: 'a',
    icon: DOWNLOAD_ICON_SVG,
    isEnabled: () => Boolean(getDownloadHref()),
    getHref: getDownloadHref,
    download: true,
  },
  {
    id: 'feedback',
    label: FEEDBACK_LABEL,
    render: 'a',
    icon: FEEDBACK_ICON_SVG,
    isEnabled: () => true,
    getHref: getFeedbackHref,
    hint: FEEDBACK_HINT,
  },
];

/** @type {WeakMap<Element, number>} */
const copyRevertTimers = new WeakMap();

/**
 * Whether a page is an article detail.
 * True when bulk or page-level `template` metadata includes `article`.
 *
 * @param {Document} [doc]
 * @returns {boolean}
 */
export function isArticleDetailPage(doc = document) {
  const templates = getMetadata('template', doc)
    .split(',')
    .map((value) => toClassName(value.trim()))
    .filter(Boolean);
  return templates.includes('article');
}

/**
 * Whether the visitor has not asked to reduce data.
 * False when the browser's Save-Data setting is on or the visitor prefers
 * reduced data (`prefers-reduced-data`, where supported).
 *
 * @returns {boolean}
 */
export function isReducedDataOff() {
  if (navigator.connection?.saveData) return false;
  return !window.matchMedia?.('(prefers-reduced-data: reduce)').matches;
}

/**
 * Appends a synthetic fragment block for the shared article pre-footer.
 * The block is wrapped in a `div` so `decorateSections` treats it as its own
 * section (a bare block as a `main` child would be misread as the section).
 * No-op when `main` is detached (`loadFragment` also runs `decorateMain`)
 * or the page is not an article detail.
 *
 * Inserted before the shared meta-action status output (if
 * `buildArticleMetaActions` already created one) rather than appended blindly,
 * so that non-`.section` element never lands between two `.section-rounded-*`
 * siblings — that adjacency is what lets consecutive default sections merge
 * into one seamless surface.
 *
 * @param {Element} main The page's main element
 */
export function buildArticlePreFooter(main) {
  if (!document.body.contains(main)) return;
  if (!isArticleDetailPage()) return;

  const preFooterMeta = getMetadata('article-pre-footer');
  const fragmentPath = preFooterMeta
    ? new URL(preFooterMeta, window.location).pathname
    : DEFAULT_ARTICLE_PRE_FOOTER;

  const link = document.createElement('a');
  link.setAttribute('href', fragmentPath);
  link.textContent = fragmentPath;
  // Keep href for fragment.js; hide until the fragment replaces this shell.
  link.hidden = true;
  const section = document.createElement('div');
  section.append(buildBlock('fragment', { elems: [link] }));

  const status = main.querySelector(':scope > [data-meta-action-status]');
  if (status) {
    status.before(section);
  } else {
    main.append(section);
  }
}

// DA-managed folder; photos uploaded there, not authored per-page.
const AUTHOR_IMAGE_DIR = '/media/authors';

/**
 * Rows named by page `hide-metadata`: `top`, `bottom`, or `both`.
 * Any other value leaves both rows in place.
 *
 * @returns {Set<'top'|'bottom'>}
 */
function hiddenArticleMetaPositions() {
  const value = getMetadata('hide-metadata').trim().toLowerCase();
  if (value === 'both') return new Set(['top', 'bottom']);
  if (value === 'top' || value === 'bottom') return new Set([value]);
  return new Set();
}

/**
 * Article credits shown in the byline: page `words-by` metadata, falling back
 * to legacy `author` (comma-separated for multiple authors). An empty field
 * yields no names, so the byline is omitted.
 *
 * @param {Document} [doc]
 * @returns {string[]}
 */
export function getAuthorNames(doc = document) {
  return (getMetadata('words-by', doc) || getMetadata('author', doc))
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
}

export const AUTHOR_CREDITS_BLOCK = 'about-the-authors';

// Section detail pages that never show an author credits block.
const NO_AUTHOR_CREDITS_SECTIONS = ['sneaks', 'playground'];

/**
 * Key that matches an author name to its About the authors row: NFC,
 * lower-cased, whitespace collapsed. Hyphens, accents and non-Latin letters
 * are kept, so distinct names ("Anne-Marie Lee", "Anne Marie Lee") never
 * share a key.
 *
 * @param {string} name
 * @returns {string}
 */
export function getAuthorKey(name) {
  return name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Fragment-safe slug that keeps letters and digits in any script.
 *
 * @param {string} name
 * @returns {string}
 */
function getAuthorSlug(name) {
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Names deduplicated by `getAuthorKey`, in order, each with a unique id
 * `<prefix>-<slug>`. Names that slugify alike get `-2`, `-3`, … so ids never
 * collide.
 *
 * @param {string[]} names
 * @param {string} prefix
 * @returns {{ name: string, key: string, id: string }[]}
 */
function getUniqueAuthorCredits(names, prefix) {
  const keys = new Set();
  const ids = new Set();
  const credits = [];
  names.forEach((name) => {
    const key = getAuthorKey(name);
    if (!key || keys.has(key)) return;
    keys.add(key);
    const slug = getAuthorSlug(name);
    const base = slug ? `${prefix}-${slug}` : prefix;
    let id = base;
    for (let n = 2; ids.has(id); n += 1) id = `${base}-${n}`;
    ids.add(id);
    credits.push({ name, key, id });
  });
  return credits;
}

/**
 * Whether this page may show the About the authors block: article detail
 * pages only, never Sneaks or Playground (experiment) detail pages.
 *
 * @returns {boolean}
 */
export function canShowAuthorCredits() {
  if (!isArticleDetailPage()) return false;
  const section = getSectionFromPath(window.location.pathname);
  return !NO_AUTHOR_CREDITS_SECTIONS.includes(section?.slug);
}

/**
 * Verified credits: names in page `words-by` metadata on pages that allow
 * author credits. Each links from the byline to its About the authors entry
 * by `id`. Legacy `author`-only pages have none.
 *
 * @returns {{ name: string, key: string, id: string }[]}
 */
export function getVerifiedAuthorCredits() {
  if (!canShowAuthorCredits()) return [];
  const names = getMetadata('words-by').split(',').map((name) => name.trim());
  return getUniqueAuthorCredits(names.filter(Boolean), 'author');
}

/**
 * Authored About the authors rows by `getAuthorKey` of their name cell; the
 * first row wins for a repeated name.
 *
 * @param {Element} [block] Raw `.about-the-authors` block
 * @returns {Map<string, Element[]>}
 */
function readAuthorCreditRows(block) {
  const rows = new Map();
  [...(block?.children || [])].forEach((row) => {
    const cells = [...row.children];
    const key = getAuthorKey(getCellText(cells[0]));
    if (key && !rows.has(key)) rows.set(key, cells);
  });
  return rows;
}

/**
 * Up to two initials, ignoring parenthetical suffixes such as "(PhD)".
 *
 * @param {string} name
 * @returns {string}
 */
export function getAuthorInitials(name) {
  return name
    .replace(/\s*\(.*?\)/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join('');
}

/**
 * About the authors entries, one per verified credit in credit order, with
 * the approved spelling. Each takes the authored row (`name | role,
 * affiliation | bio | photo | ID`) whose name matches by `getAuthorKey`, or no
 * cells for a name-only entry. Rows for names that are not credited are
 * dropped. Reads the raw authored table, so it works both before and at
 * block decoration.
 *
 * @param {Element} [block] Raw `.about-the-authors` block
 * @returns {{ name: string, key: string, id: string, cells: Element[] }[]}
 */
export function getAuthorCreditRows(block) {
  const rows = readAuthorCreditRows(block);
  return getVerifiedAuthorCredits().map((credit) => ({
    ...credit,
    cells: rows.get(credit.key) || [],
  }));
}

/**
 * Author photo, requested by convention from a slugified file name
 * (e.g. "Adobe Labs" → /media/authors/adobe-labs.png) rather than an
 * authored field or extra fetch. Hidden until it loads, and removed on
 * 404 so a missing photo leaves no broken-image icon or empty space.
 *
 * @param {string} name Author name
 * @returns {HTMLImageElement}
 */
function buildAuthorImage(name) {
  const img = document.createElement('img');
  img.className = 'article-meta__author-image';
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.hidden = true;
  img.addEventListener('load', () => { img.hidden = false; });
  img.addEventListener('error', () => img.remove());
  const slug = toClassName(name);
  if (slug) img.src = `${AUTHOR_IMAGE_DIR}/${slug}.png`;
  return img;
}

/**
 * Verified credit's byline avatar: the explicitly authored portrait, or the
 * author's initials. Never guesses a photo from the name.
 *
 * @param {string} name Author name
 * @param {Element} [photoCell] Authored About the authors photo cell
 * @returns {HTMLElement}
 */
function buildVerifiedAuthorAvatar(name, photoCell) {
  const media = getCellMedia(photoCell);
  const authored = media?.tagName === 'IMG' ? media : media?.querySelector('img');
  const src = authored?.getAttribute('src');
  if (src) {
    const img = document.createElement('img');
    img.className = 'article-meta__author-image';
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = src;
    return img;
  }
  const initials = document.createElement('span');
  initials.className = 'article-meta__author-initials';
  initials.setAttribute('aria-hidden', 'true');
  initials.textContent = getAuthorInitials(name);
  return initials;
}

/**
 * One author entry: a photo or initials followed by the author's name. A
 * verified credit's name links to its About the authors entry and shows only
 * an authored portrait; a legacy author name is plain text with the
 * conventional `/media/authors/` photo.
 *
 * @param {{ name: string, id?: string, cells?: Element[] }} credit
 * @param {string} tagName `li` inside a list, `div` for a lone author
 * @returns {HTMLElement}
 */
function buildAuthorItem({ name, id: creditId, cells }, tagName) {
  const item = document.createElement(tagName);
  item.className = 'article-meta__author';
  item.append(creditId ? buildVerifiedAuthorAvatar(name, cells?.[3]) : buildAuthorImage(name));

  const label = document.createElement('span');
  label.className = 'article-meta__author-name';
  if (creditId) {
    const link = document.createElement('a');
    link.className = 'article-meta__author-link';
    link.href = `#${creditId}`;
    link.dataset.authorCreditId = creditId;
    link.textContent = name;
    label.append(link);
  } else {
    label.textContent = name;
  }
  item.append(label);

  return item;
}

/**
 * Builds the "Words by: <author>, <author>" byline. Verified credits
 * (`words-by`) each link to their About the authors entry; legacy `author`
 * names stay plain text. Returns null when no author is authored, and a new
 * element on every other call.
 *
 * @param {Element} [creditsBlock] Raw About the authors block, for portraits
 * @returns {HTMLDivElement|null}
 */
export function buildAuthorByline(creditsBlock = null) {
  const verified = getAuthorCreditRows(creditsBlock);
  const credits = verified.length
    ? verified
    : getAuthorNames().map((name) => ({ name }));
  if (!credits.length) return null;

  const byline = document.createElement('div');
  byline.className = 'article-meta__authors';

  const label = document.createElement('span');
  label.className = 'article-meta__authors-label';
  label.textContent = 'Words by:';
  byline.append(label);

  // A one-item list makes screen readers announce "list, 1 item".
  const isList = credits.length > 1;
  const list = document.createElement(isList ? 'ul' : 'div');
  list.className = 'article-meta__author-list';
  credits.forEach((credit) => list.append(buildAuthorItem(credit, isList ? 'li' : 'div')));
  byline.append(list);

  return byline;
}

/**
 * `.article-meta` element: an `<aside>` at the top, and a `<footer>` at
 * the bottom, where it closes the article.
 *
 * @param {'top'|'bottom'} position Which meta instance this is
 * @returns {HTMLElement}
 */
function createArticleMetaElement(position) {
  const meta = document.createElement(position === 'bottom' ? 'footer' : 'aside');
  meta.className = `article-meta article-meta--${position}`;
  return meta;
}

/**
 * Meta section container shared by the top and bottom of an article. Holds
 * the author byline today; action buttons (copy/download/feedback) join it
 * in the same container later (ADBLABS-144/ADBLABS-155).
 *
 * Returns the `.article-meta` element (see `createArticleMetaElement`)
 * wrapped in a plain, classless `<div>`. Two reasons:
 *  - `<aside>`/`<footer>`, not `<div>`, for the meta element itself: once
 *    `decorateSections` wraps it, a `<div class="article-meta">` here would
 *    land at exactly `div.section > div > div` — the same generic depth
 *    `decorateBlocks` uses to detect a block and try to load
 *    `blocks/<name>/<name>.js` — and get silently (mis)treated as a
 *    nonexistent "article-meta" block. A non-`div` tag sidesteps that
 *    selector entirely.
 *  - The outer classless `<div>` forces `decorateSections` to give this its
 *    own section-level wrapper instead of merging it into the neighboring
 *    `.default-content-wrapper` (its algorithm only starts a new wrapper on
 *    a `<div>`; an `<aside>`/`<footer>` alone would be swept into whatever "default
 *    content" run it lands next to). Sitting inside `.default-content-wrapper`
 *    would cap the meta section to that wrapper's narrow, fixed
 *    `--article-content-inline-size-sm`, overriding the wider, breakpoint-
 *    matching width this needs to line up with the lead-in block. Being
 *    classless, the `<div>` itself has no `classList[0]`, so `decorateBlock`
 *    (which keys off exactly that) no-ops on it.
 *
 * @param {'top'|'bottom'} position Which meta instance this is. Adds
 * `article-meta--top`/`article-meta--bottom` so CSS can target just one
 * (e.g. the narrow-viewport two-line byline applies to the top instance
 * only).
 * @param {{ creditsBlock?: Element|null, withByline?: boolean }} [options]
 * `creditsBlock` supplies verified portraits; `withByline: false` keeps the
 * container (for actions) without a second byline.
 * @returns {HTMLDivElement}
 */
function buildArticleMeta(position, { creditsBlock = null, withByline = true } = {}) {
  const meta = createArticleMetaElement(position);
  const byline = withByline ? buildAuthorByline(creditsBlock) : null;
  if (byline) meta.append(byline);

  const wrapper = document.createElement('div');
  wrapper.append(meta);
  return wrapper;
}

/**
 * Inserts the top meta byline. When the hero has its own section (nothing
 * else authored alongside it), the byline goes at the top of the section
 * that follows, keeping it out of the hero's own (often full-bleed) section.
 * When authors skip that section break and the hero shares a section with
 * the rest of the content, the byline is inserted right after the hero
 * element instead, so it still renders rather than being silently dropped.
 *
 * @param {Element[]} sections `main`'s direct children
 * @param {Element|null} creditsBlock Raw About the authors block
 */
function insertTopArticleMeta(sections, creditsBlock) {
  const node = buildArticleMeta('top', { creditsBlock });
  const hero = sections.flatMap((section) => [...section.querySelectorAll('.hero')])[0];
  if (!hero) {
    sections[0]?.prepend(node);
    return;
  }

  const heroSection = sections.find((section) => section.contains(hero));
  if (heroSection.children.length === 1) {
    const nextSection = sections[sections.indexOf(heroSection) + 1] || heroSection;
    nextSection.prepend(node);
  } else {
    hero.after(node);
  }
}

/**
 * Adds the top and bottom meta containers with the author byline. Articles
 * with verified credits (`words-by`) show the byline once, in the top
 * container (or the bottom one when the top is hidden); both containers stay
 * for the meta actions. When no About the authors block is authored, one is
 * added at the end of the content, before the bottom container, so every
 * credit has an entry to link to. No-op when `main` is detached or the page
 * is not an article detail.
 *
 * @param {Element} main The page's main element
 */
export function buildArticleAuthorMeta(main) {
  if (!document.body.contains(main)) return;
  if (!isArticleDetailPage()) return;

  const sections = [...main.children];
  if (!sections.length) return;

  const verified = getVerifiedAuthorCredits().length > 0;
  const hidden = hiddenArticleMetaPositions();
  const showTop = !hidden.has('top');
  const showBottom = !hidden.has('bottom');
  const lastSection = sections[sections.length - 1];

  let creditsBlock = verified ? main.querySelector(`.${AUTHOR_CREDITS_BLOCK}`) : null;
  if (verified && !creditsBlock && (showTop || showBottom)) {
    creditsBlock = document.createElement('div');
    creditsBlock.className = AUTHOR_CREDITS_BLOCK;
    lastSection.append(creditsBlock);
  }

  if (showTop) insertTopArticleMeta(sections, creditsBlock);
  if (showBottom) {
    lastSection.append(buildArticleMeta('bottom', {
      creditsBlock,
      withByline: !(verified && showTop),
    }));
  }
}

const SECTION_HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

/**
 * First authored item in a section, skipping empty wrappers.
 *
 * @param {Element} section
 * @returns {Element|null}
 */
function firstSectionItem(section) {
  const wrapper = [...section.children].find((child) => child.firstElementChild);
  return wrapper?.firstElementChild || null;
}

/**
 * Text published on `data-visually-hidden-headline`. Empty values are ignored.
 *
 * @param {string} [value]
 * @returns {string|null}
 */
function visuallyHiddenHeadlineText(value) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim();
  return text || null;
}

/**
 * Visually hidden heading. The text is a DOM text node. The level is 2:
 * AEM publishes the Section Metadata cell as text and drops the heading tag.
 *
 * @param {string} text
 * @returns {HTMLHeadingElement}
 */
function createVisuallyHiddenHeadline(text) {
  const heading = document.createElement('h2');
  heading.className = 'visually-hidden';
  heading.textContent = text;
  return heading;
}

/**
 * Reads each section's authored `Section Metadata` table into `section.dataset`
 * and removes the table so it never reaches `decorateBlocks` as a block to load.
 * Runs after `decorateSections` (needs the `.section` wrapper) and before
 * `decorateBlocks` (the table would otherwise resolve to a nonexistent
 * `section-metadata` block folder).
 *
 * The `style` key is special-cased: it adds one or more (comma-separated)
 * classes to the section instead of a dataset entry. Every other key (including
 * `Table of Contents`, read by the Table of Contents block) becomes a plain
 * `section.dataset` entry.
 *
 * @param {Element} main The container element
 */
export function decorateSectionMetadata(main) {
  main.querySelectorAll(':scope > .section > div > .section-metadata').forEach((sectionMeta) => {
    const section = sectionMeta.closest('.section');
    const config = readBlockConfig(sectionMeta);
    Object.entries(config).forEach(([key, value]) => {
      if (key === 'style') {
        value.split(',').forEach((style) => {
          const className = toClassName(style.trim());
          if (className) section.classList.add(className);
        });
        return;
      }
      section.dataset[toCamelCase(key)] = value;
    });
    sectionMeta.remove();
  });
}

/**
 * Renders each section's published `data-visually-hidden-headline` as a
 * heading at the start of the section. The heading uses the `visually-hidden`
 * class and heading level 2. It is omitted when the section's first content
 * item is already a heading.
 *
 * The HTML pipeline stores the Section Metadata cell as text on the section
 * and removes the table before this runs.
 *
 * @param {Element} main The container element
 */
export function decorateVisuallyHiddenHeadings(main) {
  main.querySelectorAll(':scope > .section').forEach((section) => {
    const text = visuallyHiddenHeadlineText(section.dataset.visuallyHiddenHeadline);
    if (!text) return;
    if (firstSectionItem(section)?.matches(SECTION_HEADING_SELECTOR)) return;
    section.prepend(createVisuallyHiddenHeadline(text));
  });
}

/**
 * Share URL for the Copy URL action: canonical when present, otherwise the current
 * location, with the hash stripped so in-page jumps are not part of the link.
 *
 * @returns {string}
 */
export function getShareUrl() {
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  const raw = canonical || window.location.href;
  try {
    const url = new URL(raw, window.location.href);
    url.hash = '';
    return url.href;
  } catch {
    return raw;
  }
}

/**
 * Reports a user interaction to Adobe Launch as an `event` call. No-op until
 * marketingtech has loaded `_satellite` (or when consent blocks it), and never
 * throws, so tracking cannot break the control that was clicked.
 *
 * @param {string} name Interaction identifier
 * @param {string} [url] Href related to the interaction
 */
export function trackInteraction(name, url = '') {
  try {
    // eslint-disable-next-line no-underscore-dangle
    window._satellite?.track?.('event', {
      xdm: {},
      data: {
        web: {
          webInteraction: {
            name,
            URL: url,
          },
        },
        _adobe_corpnew: {
          digitalData: {},
        },
      },
    });
  } catch {
    /* analytics must not affect the page */
  }
}

/**
 * Copies text with a hidden textarea and `document.execCommand('copy')`.
 * Restores focus to `restoreFocusTo` (or the previously focused element)
 * so removing the textarea does not dump focus to `body`.
 *
 * @param {string} text Text to copy
 * @param {Element} [restoreFocusTo] Element to focus after copying
 * @returns {boolean}
 */
function copyTextFallback(text, restoreFocusTo) {
  const previouslyFocused = document.activeElement;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.tabIndex = -1;
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  document.body.append(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  textarea.remove();
  const target = restoreFocusTo || previouslyFocused;
  if (target && typeof target.focus === 'function' && document.contains(target)) {
    target.focus();
  }
  return ok;
}

/**
 * Copies text via the Clipboard API, falling back to `execCommand`.
 *
 * @param {string} text Text to copy
 * @param {Element} [restoreFocusTo] Element to focus after the fallback path
 * @returns {Promise<boolean>}
 */
async function copyText(text, restoreFocusTo) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  return copyTextFallback(text, restoreFocusTo);
}

/**
 * Shared polite live region for meta-action status (one per article `main`).
 * An `<output>` (not a `div`) so `decorateSections` does not treat it as a
 * section. Kept off the action group so stale status is not inside a
 * named control group.
 *
 * @param {Element} main The page's main element
 * @returns {Element}
 */
function ensureMetaActionStatus(main) {
  let status = main.querySelector(':scope > [data-meta-action-status]');
  if (status) return status;

  status = document.createElement('output');
  status.className = 'visually-hidden';
  status.dataset.metaActionStatus = '';
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  main.append(status);
  return status;
}

/**
 * Announces a status message to assistive tech.
 *
 * @param {Element} main The page's main element
 * @param {string} message Status text
 */
function announceMetaAction(main, message) {
  const status = ensureMetaActionStatus(main);
  status.textContent = message;
}

/**
 * Clears the copy-success status if it is still showing.
 *
 * @param {Element} main The page's main element
 */
function clearCopiedStatus(main) {
  const status = main.querySelector(':scope > [data-meta-action-status]');
  if (status?.textContent === COPY_SUCCESS_STATUS) status.textContent = '';
}

/**
 * Paints a decorative action icon. The glyph is hidden from assistive tech;
 * the visible label on the control is the accessible name (WCAG 1.1.1).
 *
 * @param {Element} iconEl `.action-button__icon` wrapper
 * @param {string} svgMarkup Inline SVG markup
 */
function setActionIcon(iconEl, svgMarkup) {
  iconEl.innerHTML = svgMarkup;
  const svg = iconEl.querySelector('svg');
  if (!svg) return;
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
}

/**
 * Sets or clears the Copy URL success state on one button.
 *
 * @param {Element} button Copy URL button
 * @param {boolean} copied Whether to show Copied
 */
function setCopiedState(button, copied) {
  const label = button.querySelector('.action-button__label');
  const icon = button.querySelector('.action-button__icon');
  if (label) label.textContent = copied ? COPIED_LABEL : COPY_LINK_LABEL;
  if (icon) setActionIcon(icon, copied ? CHECK_ICON_SVG : LINK_ICON_SVG);
}

/**
 * Reverts a Copy URL button to its default label and icon.
 *
 * @param {Element} button Copy URL button
 */
function revertCopied(button) {
  const timer = copyRevertTimers.get(button);
  if (timer) window.clearTimeout(timer);
  copyRevertTimers.delete(button);
  setCopiedState(button, false);
}

/**
 * Shows Copied on the clicked button and reverts after a short delay.
 *
 * @param {Element} button Copy URL button
 * @param {Element} main The page's main element
 */
function showCopied(button, main) {
  revertCopied(button);
  setCopiedState(button, true);
  const timer = window.setTimeout(() => {
    copyRevertTimers.delete(button);
    setCopiedState(button, false);
    clearCopiedStatus(main);
  }, COPY_LINK_REVERT_MS);
  copyRevertTimers.set(button, timer);
}

/**
 * Copies the article URL and updates the clicked button plus live region.
 *
 * @param {Element} main The page's main element
 * @param {Element} button Copy URL button
 * @returns {Promise<void>}
 */
async function handleCopyLink(main, button) {
  const ok = await copyText(getShareUrl(), button);
  if (ok) {
    showCopied(button, main);
    announceMetaAction(main, COPY_SUCCESS_STATUS);
    return;
  }
  announceMetaAction(main, COPY_FAILURE_STATUS);
}

/**
 * One control in a meta-action group (`button` or `a`).
 *
 * @param {{
 *   id: string,
 *   label: string,
 *   render: 'button'|'a',
 *   icon: string,
 *   getHref?: function(): string,
 *   download?: boolean,
 *   hint?: string,
 * }} action
 * @returns {HTMLButtonElement|HTMLAnchorElement}
 */
function createMetaActionControl(action) {
  const el = document.createElement(action.render === 'a' ? 'a' : 'button');
  el.className = 'action-button';
  el.dataset.metaAction = action.id;
  if (el.tagName === 'BUTTON') el.type = 'button';
  if (el.tagName === 'A' && typeof action.getHref === 'function') {
    const href = action.getHref();
    if (href) {
      el.href = href;
      if (action.download) {
        if (isPdfHref(href)) {
          el.target = '_blank';
          el.rel = 'noopener';
        } else {
          const filename = getDownloadFilename(href);
          if (filename) el.setAttribute('download', filename);
        }
      }
    }
  }

  const icon = document.createElement('span');
  icon.className = 'action-button__icon';
  icon.setAttribute('aria-hidden', 'true');
  setActionIcon(icon, action.icon);

  const label = document.createElement('span');
  label.className = 'action-button__label';
  label.textContent = action.label;

  el.append(icon, label);
  if (action.hint) {
    const hint = document.createElement('span');
    hint.className = 'visually-hidden';
    hint.textContent = ` ${action.hint}`;
    el.append(hint);
  }
  return el;
}

/**
 * Builds one article meta-action group from enabled `META_ACTIONS`.
 * A named `group`, not a `nav` landmark — these are actions, not navigation,
 * and the control appears twice on the page.
 *
 * @param {'top'|'bottom'} position Which instance this is
 * @returns {HTMLElement|null}
 */
function createMetaActionGroup(position) {
  const group = document.createElement('div');
  group.className = 'article-meta__actions';
  group.setAttribute('role', 'group');
  group.setAttribute(
    'aria-label',
    position === 'bottom' ? 'Article actions, bottom of article' : 'Article actions',
  );

  META_ACTIONS.forEach((action) => {
    if (action.isEnabled && !action.isEnabled()) return;
    group.append(createMetaActionControl(action));
  });

  return group.children.length ? group : null;
}

/**
 * Delegated click handling for meta actions. Idempotent per `main`.
 *
 * @param {Element} main The page's main element
 */
function bindArticleMetaActions(main) {
  if (main.dataset.metaActionsBound === 'true') return;
  main.dataset.metaActionsBound = 'true';
  main.addEventListener('click', (event) => {
    const control = event.target.closest('[data-meta-action]');
    if (!control || !main.contains(control)) return;

    // Track button clicks in analytics.
    trackInteraction(`article-${control.dataset.metaAction}`, window.location.href);

    // Action specific functionality.
    if (control.dataset.metaAction === 'copy-link') {
      handleCopyLink(main, control);
    }
  });
}

/**
 * Accessible name for the top aside's complementary landmark and the
 * bottom footer.
 *
 * @param {Element} meta `.article-meta` element
 */
function nameArticleMeta(meta) {
  if (!meta.hasAttribute('aria-label')) meta.setAttribute('aria-label', 'Article details');
}

/**
 * Top vs bottom from the byline modifier class, or from document order.
 *
 * @param {Element} meta `.article-meta` element
 * @param {number} index Index among `.article-meta` nodes
 * @param {number} total Number of `.article-meta` nodes
 * @returns {'top'|'bottom'}
 */
function articleMetaPosition(meta, index, total) {
  if (meta.classList.contains('article-meta--bottom')) return 'bottom';
  if (meta.classList.contains('article-meta--top')) return 'top';
  return index === total - 1 && total > 1 ? 'bottom' : 'top';
}

/**
 * Empty `.article-meta` shell matching ADBLABS-130: an `<aside>`/`<footer>` (so
 * `decorateBlocks` does not treat it as a block) inside a classless `<div>`
 * (so `decorateSections` gives it its own wrapper instead of folding it into
 * `.default-content-wrapper`). Width/centering of that wrapper is owned by
 * `.article-meta-section` on the byline PR — do not add a second centered
 * wrapper here.
 *
 * @param {'top'|'bottom'} position Which instance this is
 * @returns {{ wrapper: HTMLDivElement, meta: HTMLElement }}
 */
function createArticleMetaWrapper(position) {
  const meta = createArticleMetaElement(position);
  nameArticleMeta(meta);
  const wrapper = document.createElement('div');
  wrapper.append(meta);
  return { wrapper, meta };
}

/**
 * Places the top meta wrapper the same way ADBLABS-130 does: after a
 * standalone hero's section, or immediately after a hero that shares its
 * section with other content.
 *
 * @param {Element[]} sections `main`'s direct children
 * @param {Element} wrapper Classless wrapper around `.article-meta`
 */
function insertTopArticleMetaWrapper(sections, wrapper) {
  const hero = sections.flatMap((section) => [...section.querySelectorAll('.hero')])[0];
  if (!hero) {
    sections[0]?.prepend(wrapper);
    return;
  }

  const heroSection = sections.find((section) => section.contains(hero));
  if (heroSection.children.length === 1) {
    const nextSection = sections[sections.indexOf(heroSection) + 1] || heroSection;
    nextSection.prepend(wrapper);
  } else {
    hero.after(wrapper);
  }
}

/**
 * Existing `.article-meta` nodes (from the author byline), or a top/bottom
 * fallback pair so this ticket is not blocked on ADBLABS-130 merging.
 *
 * @param {Element} main The page's main element
 * @returns {Element[]}
 */
function ensureArticleMetaElements(main) {
  const hidden = hiddenArticleMetaPositions();
  const existing = [...main.querySelectorAll('.article-meta')].filter((meta) => {
    if (meta.classList.contains('article-meta--bottom')) return !hidden.has('bottom');
    if (meta.classList.contains('article-meta--top')) return !hidden.has('top');
    return true;
  });
  if (existing.length) return existing;

  const sections = [...main.children];
  if (!sections.length) return [];

  const created = [];
  if (!hidden.has('top')) {
    const top = createArticleMetaWrapper('top');
    insertTopArticleMetaWrapper(sections, top.wrapper);
    created.push(top.meta);
  }
  if (!hidden.has('bottom')) {
    const bottom = createArticleMetaWrapper('bottom');
    sections[sections.length - 1].append(bottom.wrapper);
    created.push(bottom.meta);
  }
  return created;
}

/**
 * Injects Copy URL, a metadata-gated Download, and Feedback into each `.article-meta`
 * on the article (top and bottom). If the byline has not created those
 * containers yet, builds the same meta+wrapper fallback. No-op on
 * non-article pages or fragment mains.
 *
 * @param {Element} main The page's main element
 */
export function buildArticleMetaActions(main) {
  if (main.parentElement !== document.body) return;
  if (!isArticleDetailPage()) return;

  const metas = ensureArticleMetaElements(main);
  if (!metas.length) return;

  metas.forEach((meta, index) => {
    const position = articleMetaPosition(meta, index, metas.length);
    nameArticleMeta(meta);
    if (meta.querySelector('.article-meta__actions')) return;
    const group = createMetaActionGroup(position);
    if (group) meta.append(group);
  });

  ensureMetaActionStatus(main);
  bindArticleMetaActions(main);
}

/**
 * Adds `section-rounded-default` to every article section that is not a hero.
 * No-op when the page is not an article detail. Runs after `decorateSections`
 * so each `main` child already has class `section`. Fragment mains also run
 * this (via `loadFragment` → `decorateMain`) so replaced pre-footer sections
 * keep the class.
 *
 * @param {Element} main The container element
 */
export function decorateArticleSections(main) {
  if (!isArticleDetailPage()) return;
  main.querySelectorAll(':scope > .section').forEach((section) => {
    if (section.querySelector('.hero')) return;
    section.classList.add('section-rounded-default');
  });
}

/**
 * Names the byline's section-level wrapper `article-meta-section`, matching
 * `.lead-in-wrapper`'s structural position. Must run after `decorateSections`.
 *
 * @param {Element} main The page's main element
 */
export function decorateArticleMetaSections(main) {
  main.querySelectorAll('.article-meta').forEach((meta) => {
    let wrapper = meta.parentElement;
    while (wrapper?.parentElement && !wrapper.parentElement.classList.contains('section')) {
      wrapper = wrapper.parentElement;
    }
    wrapper?.classList.add('article-meta-section');
  });
}

/** Em dash, en dash, or hyphen-minus. */
const AUTHOR_DASHES = '\u2014\u2013-';

/** Straight, curly, and guillemet quotation marks. */
const OPENING_QUOTES = '"\u201C\u201D\'\u2018\u2019\u00AB\u00BB\u2039\u203A';

/**
 * First text node that contains something other than whitespace.
 * @param {Element} element
 * @returns {Text|null}
 */
function firstBlockquoteTextNode(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent.trim()) return node;
    node = walker.nextNode();
  }
  return null;
}

/**
 * @param {string} [char]
 * @returns {boolean}
 */
function isBlockquoteWordChar(char) {
  return typeof char === 'string' && /[\p{L}\p{N}]/u.test(char);
}

/**
 * A straight quote here starts a quotation: the beginning of the text, or after
 * whitespace, an opening bracket, or a dash.
 * @param {string} [char]
 * @returns {boolean}
 */
function isBlockquoteQuoteBoundary(char) {
  return char === undefined || /[\s\u00A0([{\u2014\u2013-]/.test(char);
}

/**
 * Straight double and single quotes become curly quotes. Contractions and
 * possessives (`don't`, `authors'`) use ’, and a quotation that opens after a
 * space or dash uses ‘ or “.
 * @param {string} text
 * @returns {string}
 */
function curlBlockquoteQuotes(text) {
  let result = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const prev = i > 0 ? text[i - 1] : undefined;
    const next = i + 1 < text.length ? text[i + 1] : undefined;
    if (char === '"') {
      result += isBlockquoteQuoteBoundary(prev) ? '\u201C' : '\u201D';
    } else if (char === "'") {
      const apostrophe = isBlockquoteWordChar(prev) || (next !== undefined && /\p{N}/u.test(next));
      result += !apostrophe && isBlockquoteQuoteBoundary(prev) ? '\u2018' : '\u2019';
    } else {
      result += char;
    }
  }
  return result;
}

/**
 * @param {Element} element
 */
function replaceBlockquoteStraightQuotes(element) {
  const nodes = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    nodes.push(node);
    node = walker.nextNode();
  }
  if (!nodes.length) return;

  const original = nodes.map((textNode) => textNode.textContent);
  const converted = curlBlockquoteQuotes(original.join(''));
  let offset = 0;
  nodes.forEach((textNode, index) => {
    const { length } = original[index];
    textNode.textContent = converted.slice(offset, offset + length);
    offset += length;
  });
}

/**
 * @param {string} text
 * @param {string} chars
 * @returns {boolean}
 */
function blockquoteTextStartsWith(text, chars) {
  const trimmed = text.trim();
  return trimmed.length > 0 && chars.includes(trimmed[0]);
}

/**
 * @param {Node} node
 * @returns {boolean}
 */
function isBlockquoteAuthorParagraph(node) {
  return node?.nodeType === Node.ELEMENT_NODE
    && node.tagName === 'P'
    && blockquoteTextStartsWith(node.textContent, AUTHOR_DASHES);
}

/**
 * Rewrites a leading em dash, en dash, or hyphen as an em dash plus one space.
 * A doubled dash (`--`, `——`, `––`) is removed entirely and replaced by that
 * single em dash, so the second mark is not left behind.
 * @param {HTMLElement} element
 */
function normalizeBlockquoteAuthorDash(element) {
  const textNode = firstBlockquoteTextNode(element);
  if (!textNode) return;
  textNode.textContent = textNode.textContent.replace(
    /^\s*[\u2014\u2013-]{1,2}\s*/,
    '\u2014 ',
  );
}

/**
 * Marks an attribution and normalizes its dash and quotes.
 * @param {HTMLElement} element
 * @returns {HTMLElement}
 */
function markBlockquoteAuthor(element) {
  element.classList.add('blockquote-author');
  normalizeBlockquoteAuthorDash(element);
  replaceBlockquoteStraightQuotes(element);
  return element;
}

/**
 * The attribution becomes a figcaption so it is announced as the figure's caption.
 * @param {HTMLParagraphElement} paragraph
 * @returns {HTMLElement}
 */
function blockquoteAuthorCaption(paragraph) {
  const caption = document.createElement('figcaption');
  caption.append(...paragraph.childNodes);
  return markBlockquoteAuthor(caption);
}

/**
 * Groups a quote and its attribution. The attribution stays outside the
 * blockquote, and the figure connects the two for assistive technology.
 * @param {HTMLQuoteElement} quote
 * @param {HTMLParagraphElement} author
 * @returns {HTMLElement}
 */
function wrapBlockquoteFigure(quote, author) {
  const figure = document.createElement('figure');
  figure.className = 'blockquote-figure';
  figure.append(quote, blockquoteAuthorCaption(author));
  return figure;
}

/**
 * @param {Node[]} nodes
 * @returns {boolean}
 */
function blockquoteHasVisibleContent(nodes) {
  return nodes.some((node) => (
    node.nodeType === Node.ELEMENT_NODE
    || (node.nodeType === Node.TEXT_NODE && node.textContent.trim())
  ));
}

/**
 * Curls straight quotes, then hangs the first line when the text opens with a
 * quotation mark.
 * @param {HTMLQuoteElement} quote
 * @returns {HTMLQuoteElement}
 */
function finishBlockquote(quote) {
  replaceBlockquoteStraightQuotes(quote);
  if (blockquoteTextStartsWith(quote.textContent, OPENING_QUOTES)) {
    quote.classList.add('blockquote-hanging');
  }
  return quote;
}

/**
 * @param {Node[]} nodes
 * @returns {HTMLQuoteElement}
 */
function blockquoteFromNodes(nodes) {
  const block = document.createElement('blockquote');
  block.append(...nodes);
  return finishBlockquote(block);
}

/**
 * Styles authored blockquotes. An opening quotation mark hangs. A paragraph
 * inside the quote that starts with an em dash, en dash, or hyphen — where
 * Document Authoring puts the attribution — becomes the figcaption of a figure
 * that wraps that quote. A dash-led paragraph outside the quote is left alone.
 * A quote with no attribution stays a blockquote on its own.
 * The dash is always an em dash plus one space.
 * Several quote-and-author pairs in one blockquote split into one figure each.
 * Straight quotes in the quote and the author become curly quotes.
 * @param {Element} main The container element
 */
export function decorateBlockquotes(main) {
  [...main.querySelectorAll('blockquote')].forEach((quote) => {
    if (![...quote.children].some(isBlockquoteAuthorParagraph)) {
      finishBlockquote(quote);
      return;
    }

    const fragment = document.createDocumentFragment();
    let pending = [];
    [...quote.childNodes].forEach((node) => {
      if (!isBlockquoteAuthorParagraph(node)) {
        pending.push(node);
        return;
      }
      if (blockquoteHasVisibleContent(pending)) {
        fragment.append(wrapBlockquoteFigure(blockquoteFromNodes(pending), node));
      } else {
        fragment.append(markBlockquoteAuthor(node));
      }
      pending = [];
    });
    if (blockquoteHasVisibleContent(pending)) fragment.append(blockquoteFromNodes(pending));
    quote.replaceWith(fragment);
  });
}

/**
 * Name for a code sample from the closest heading or paragraph above it,
 * e.g. "BibTeX (scrollable code sample)". Long intros are cut at a word.
 * @param {Element} pre
 * @returns {string}
 */
function codeBlockLabel(pre) {
  let sibling = pre.previousElementSibling;
  while (sibling) {
    const text = sibling.matches('p, h2, h3, h4, h5, h6')
      ? sibling.textContent.replace(/\s+/g, ' ').trim().replace(/:$/, '')
      : '';
    if (text) {
      const name = text.length > 60 ? `${text.slice(0, 60).replace(/\s+\S*$/, '')}…` : text;
      return `${name} (scrollable code sample)`;
    }
    sibling = sibling.previousElementSibling;
  }
  return 'Scrollable code sample';
}

/**
 * Makes overflowing code samples Tab stops. Safari won't Tab into a scroll box
 * on its own.
 * @param {Element} main The container element
 */
export function decorateCodeBlocks(main) {
  const blocks = [...main.querySelectorAll('pre')];
  if (!blocks.length) return;

  const update = (pre) => {
    if (pre.scrollWidth > pre.clientWidth) {
      pre.tabIndex = 0;
      pre.setAttribute('role', 'region');
      pre.setAttribute('aria-label', codeBlockLabel(pre));
    } else {
      pre.removeAttribute('tabindex');
      pre.removeAttribute('role');
      pre.removeAttribute('aria-label');
    }
  };

  const resizeObserver = new ResizeObserver((entries) => {
    entries.forEach(({ target }) => update(target));
  });
  blocks.forEach((pre) => {
    update(pre);
    resizeObserver.observe(pre);
  });
}

/**
 * Authored cell that flags a video article.
 * Canonical authoring name is **Is Video**; **Show Video Icon** is an alias.
 *
 * @param {Object<string, Element>} cells Map from getAuthoredCells
 * @returns {Element|undefined}
 */
export function getAuthoredVideoCell(cells) {
  return cells['is-video']
    || cells.isvideo
    || cells['show-video-icon']
    || cells.showvideoicon;
}

/**
 * Whether authored cells mark this item as a video article (`true`, `yes`, or `1`).
 *
 * @param {Object<string, Element>} cells Map from getAuthoredCells
 * @returns {boolean}
 */
export function isAuthoredVideo(cells) {
  return isAuthoredTrue(getAuthoredVideoCell(cells));
}

const PLAY_ICON_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" width="12" height="12" focusable="false">
    <path fill="currentColor" d="M9.95 5.079c.467.269.467.943 0 1.212L3.05 10.275C2.583 10.544 2 10.207 2 9.668V1.701c0-.539.583-.876 1.05-.606z"/>
  </svg>
`.trim();

/**
 * Builds the decorative play icon used on video articles in Hero and Grid Item.
 * Returns two nodes so callers can place the accessible label and the visual
 * icon independently. Authors set **Is Video** to `true`, `yes`, or `1`;
 * **Show Video Icon** is an alias.
 *
 * @returns {{ label: HTMLSpanElement, icon: HTMLSpanElement }}
 */
export function buildPlayIcon() {
  const label = document.createElement('span');
  label.className = 'visually-hidden';
  label.textContent = 'Video article';

  const icon = document.createElement('span');
  icon.className = 'play-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = PLAY_ICON_SVG;

  return { label, icon };
}

/**
 * Creates a delay of the provided function, waiting for a delay
 * before calling the function again.
 * @function
 * @param {Function} trigger - The function to delay.
 * @param {Number} timeout - The number of milliseconds to wait prior to rerun.
 * @returns {Function}
 */
export const debounce = (trigger, timeout = 200) => {
  let timeoutId;

  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => {
      trigger(...args);
    }, timeout);
  };
};

/**
 * Escapes a value for safe use in an HTML attribute.
 * @param {*} value Value to escape
 * @returns {string}
 */
export function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Parses an HTML string and returns its first element child.
 * @param {string} markup HTML markup
 * @returns {Element|null}
 */
export function fromHTML(markup) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content.firstElementChild;
}

/**
 * First-tab-stop skip link targeting `body > main`. No-ops if one already exists.
 * @param {Document} [doc=document]
 */
export function ensureSkipLink(doc = document) {
  if (doc.querySelector('a.header__skip[href="#main"]')) return;

  const main = doc.querySelector('body > main');
  if (main) {
    if (!main.id) main.id = 'main';
    if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
    // Page-shell landmark, not authored content. A detached fragment <main>
    // never matches `body > main`, so only the document landmark is named.
    main.setAttribute('aria-label', 'Main content');
  }

  const skip = doc.createElement('a');
  skip.className = 'header__skip visually-hidden';
  skip.href = '#main';
  skip.textContent = 'Skip to main content';

  const header = doc.querySelector('body > header');
  (header || doc.body).prepend(skip);
}

const BACK_TO_TOP_LABEL = 'Back to top';

const ARROW_UP_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" width="12" height="12" fill="none" focusable="false">
  <path fill="currentColor" d="M5.39398 0.893948L1.79381 4.49412C1.45899 4.82894 1.45899 5.37135 1.79381 5.70617C2.12862 6.04099 2.67104 6.04099 3.00586 5.70617L5.14285 3.56918V10.5C5.14285 10.9737 5.52623 11.3571 6 11.3571C6.47376 11.3571 6.85714 10.9737 6.85714 10.5V3.56917L8.99413 5.70616C9.32895 6.04098 9.87137 6.04098 10.2062 5.70616C10.3736 5.53875 10.4573 5.31944 10.4573 5.10014C10.4573 4.88083 10.3736 4.66152 10.2062 4.49411L6.60601 0.89394C6.27119 0.559122 5.7288 0.559131 5.39398 0.893948Z"/>
</svg>
`.trim();

/**
 * Fixed back-to-top control on article detail pages. No-ops if the page is
 * not an article, the control already exists, or there is no `body > main`.
 *
 * @param {Document} [doc=document]
 */
export function ensureArticleBackToTop(doc = document) {
  if (!isArticleDetailPage()) return;
  if (doc.querySelector('a.back-to-top')) return;

  const main = doc.querySelector('body > main');
  if (!main) return;

  const link = doc.createElement('a');
  link.className = 'back-to-top';
  link.href = '#top';
  link.setAttribute('aria-label', BACK_TO_TOP_LABEL);

  const icon = doc.createElement('span');
  icon.className = 'back-to-top__icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = ARROW_UP_ICON_SVG;
  link.append(icon);

  main.after(link);
}

const SITE_ORIGIN = 'https://labs.adobe.com';
const ORG_ID = `${SITE_ORIGIN}/#organization`;
const ORG_NAME = 'Adobe Labs';

/**
 * Absolute http(s) image URL. A relative path on localhost or an AEM preview
 * host is resolved against https://labs.adobe.com. An authored absolute URL
 * stays as written.
 * @param {string} value
 * @param {string} baseHref
 * @returns {string}
 */
function toAbsoluteImage(value, baseHref) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw, baseHref);
  } catch {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  const authoredAbsolute = /^https?:\/\//i.test(raw) || raw.startsWith('//');
  if (!authoredAbsolute && !PRODUCTION_HOSTS.has(normalizeHostname(url.hostname))) {
    url.protocol = 'https:';
    url.hostname = 'labs.adobe.com';
    url.port = '';
  }
  return url.href;
}

/**
 * Publication date as YYYY-MM-DD in the local calendar.
 * ISO dates keep their calendar day.
 * @param {string} value
 * @returns {string}
 */
function toIsoDate(value) {
  const date = parseCardDate(value);
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * The response `Last-Modified` header, which the browser exposes in local
 * time as `MM/DD/YYYY hh:mm:ss`.
 *
 * @param {Document} doc
 * @returns {Date|null}
 */
function lastModifiedInstant(doc) {
  const raw = String(doc.lastModified || '').trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(raw);
  if (!match) return null;

  const date = new Date(
    Number(match[3]),
    Number(match[1]) - 1,
    Number(match[2]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Schema.org dateModified. Sitemap `lastmod` is the `Last-Modified` header's
 * UTC calendar day, so this returns `YYYY-MM-DD` in UTC.
 *
 * @param {Document} doc
 * @returns {string}
 */
function contentDateModified(doc) {
  const date = lastModifiedInstant(doc);
  if (!date) return '';

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Open Graph `article:modified_time` for the same instant, as a UTC datetime.
 *
 * @param {Document} doc
 * @returns {string}
 */
function contentModifiedTime(doc) {
  const date = lastModifiedInstant(doc);
  if (!date) return '';
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Adobe Labs on every indexable page.
 * @returns {object}
 */
function buildOrganization() {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: ORG_NAME,
    url: `${SITE_ORIGIN}/`,
    parentOrganization: {
      '@type': 'Organization',
      name: 'Adobe',
      url: 'https://www.adobe.com/',
    },
  };
}

/**
 * Person id slug for a verified credit: the authored ID cell (column 5 of
 * its About the authors row) when present, else the legacy `toClassName`
 * slug of the NFC name (so precomposed and combining accents agree), else a
 * Unicode slug for names with no ASCII letters. Page-independent,
 * so two names that share a slug share one Person id.
 *
 * @param {string} name
 * @param {Element[]} [cells] Authored About the authors row
 * @returns {string}
 */
function getPersonSlug(name, cells) {
  const authored = getAuthorSlug(getCellText(cells?.[4]));
  const nfc = name.normalize('NFC');
  return authored || toClassName(nfc) || getAuthorSlug(nfc);
}

/**
 * One Person per credited name, plus author ids in credit order. Verified
 * `words-by` credits use `getPersonSlug`; legacy `author` names keep the
 * original `toClassName` ids (names with no ASCII slug are skipped). An author
 * named "Adobe Labs" is the Organization, not a Person. No credits yield
 * empty lists.
 * @param {Document} doc
 * @returns {{ people: object[], refs: object[] }}
 */
function buildAuthors(doc) {
  const orgSlug = toClassName(ORG_NAME);
  const verified = Boolean(getMetadata('words-by', doc).trim());
  const rows = verified ? readAuthorCreditRows(doc.querySelector(`main .${AUTHOR_CREDITS_BLOCK}`)) : null;
  const seen = new Set();
  const people = [];
  const refs = [];
  getAuthorNames(doc).forEach((name) => {
    const slug = verified
      ? getPersonSlug(name, rows.get(getAuthorKey(name)))
      : toClassName(name);
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    if (toClassName(name) === orgSlug) {
      refs.push({ '@id': ORG_ID });
      return;
    }
    const person = {
      '@type': 'Person',
      '@id': `${SITE_ORIGIN}/#person-${slug}`,
      name,
    };
    people.push(person);
    refs.push({ '@id': person['@id'] });
  });
  return { people, refs };
}

/**
 * Article author: one id, a list of ids, or the Organization when no author
 * is authored.
 * @param {object[]} refs
 * @returns {object|object[]}
 */
function authorReference(refs) {
  if (!refs.length) return { '@id': ORG_ID };
  return refs.length === 1 ? refs[0] : refs;
}

/**
 * WebPage for this document. `dateModified` is the UTC day of `Last-Modified`.
 * @param {Document} doc
 * @returns {object}
 */
function buildWebPage(doc) {
  const url = getShareUrl();
  const page = {
    '@type': 'WebPage',
    '@id': url,
    url,
  };

  const name = getMetadata('og:title', doc).trim() || String(doc.title || '').trim();
  if (name) page.name = name;

  const dateModified = contentDateModified(doc);
  if (dateModified) page.dateModified = dateModified;

  return page;
}

/**
 * Article plus its Person nodes, or an empty list when this page is not an
 * article or has no headline.
 * @param {Document} doc
 * @returns {object[]}
 */
function buildArticleGraph(doc) {
  if (!isArticleDetailPage()) return [];
  const headline = getMetadata('og:title', doc).trim() || String(doc.title || '').trim();
  if (!headline) return [];

  const url = getShareUrl();
  const { people, refs } = buildAuthors(doc);
  const article = {
    '@type': 'Article',
    headline,
  };

  const description = getMetadata('description', doc).trim();
  if (description) article.description = description;

  const image = toAbsoluteImage(getMetadata('og:image', doc), url);
  if (image) article.image = image;

  const datePublished = toIsoDate(getMetadata('publication-date', doc));
  if (datePublished) article.datePublished = datePublished;

  const dateModified = contentDateModified(doc);
  if (dateModified) article.dateModified = dateModified;

  article.url = url;
  article.mainEntityOfPage = { '@type': 'WebPage', '@id': url };
  article.publisher = { '@id': ORG_ID };
  article.inLanguage = 'en';
  article.author = authorReference(refs);

  return [...people, article];
}

/**
 * Root-relative path of this page's markdown twin.
 * Directory URLs map to `index.md` (`/` → `/index.md`), which is how Edge
 * Delivery serves the markdown source. Extension URLs (`.plain.html` and
 * similar) are not public pages and return an empty string.
 *
 * @param {string} pathname
 * @returns {string}
 */
export function markdownAlternatePath(pathname) {
  if (!pathname || pathname.endsWith('.md')) return pathname || '';
  if (pathname.endsWith('/')) return `${pathname}index.md`;
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (last.includes('.')) return '';
  return `${pathname}.md`;
}

/**
 * Points article pages at their markdown twin with
 * `<link rel="alternate" type="text/markdown">`.
 *
 * Listing pages are skipped: their markdown omits query-index content such
 * as the article cards. An existing markdown alternate is left in place.
 * `rel="canonical"` is not touched; the HTML pipeline already emits a
 * self-reference, and this link uses a different relation.
 *
 * @param {Document} [doc]
 * @returns {void}
 */
export function addMarkdownAlternate(doc = document) {
  const { head } = doc;
  if (!head || !isArticleDetailPage(doc)) return;
  if (head.querySelector('link[rel="alternate"][type="text/markdown"]')) return;

  const pathname = doc.defaultView?.location?.pathname || '';
  const href = markdownAlternatePath(pathname);
  if (!href) return;

  const link = doc.createElement('link');
  link.rel = 'alternate';
  link.type = 'text/markdown';
  link.href = href;
  head.append(link);
}

/**
 * Open Graph modification time on article pages. The same `Last-Modified`
 * instant as schema.org `dateModified`, written as a UTC datetime. An existing
 * tag is left in place.
 *
 * @param {Document} doc
 * @returns {void}
 */
function addArticleModifiedTime(doc) {
  const { head } = doc;
  if (!head || !isArticleDetailPage(doc)) return;
  if (head.querySelector('meta[property="article:modified_time"]')) return;

  const content = contentModifiedTime(doc);
  if (!content) return;

  const meta = doc.createElement('meta');
  meta.setAttribute('property', 'article:modified_time');
  meta.content = content;
  head.append(meta);
}

/**
 * Appends one application/ld+json script from published meta tags, and
 * `article:modified_time` on article pages.
 * Does nothing when head already has JSON-LD, or when robots contains noindex.
 * @param {Document} [doc]
 * @returns {void}
 */
export function addStructuredData(doc = document) {
  const { head } = doc;
  if (!head) return;
  if (head.querySelector('script[type="application/ld+json"]')) return;
  if (getMetadata('robots', doc).toLowerCase().includes('noindex')) return;

  const script = doc.createElement('script');
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [buildOrganization(), buildWebPage(doc), ...buildArticleGraph(doc)],
  });
  head.append(script);
  addArticleModifiedTime(doc);
}
