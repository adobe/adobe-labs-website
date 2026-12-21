/**
 * @file Header block. Loads the nav fragment and paints Labs global navigation:
 * brand logo, primary links, optional mega panels, and a Subscribe CTA.
 * Content path: `nav` metadata, or `/fragments/nav` by default.
 *
 * Authored fragment shape: a list whose first item is the brand (nav nested
 * under it, optional mega under an item) and a sibling Subscribe link; or a
 * brand paragraph, sibling list, and `.button` CTA.
 *
 * When `labs-assistant-endpoint` metadata is set, the bar also gets an
 * "Ask Adobe Labs" button; the panel code loads on its first click.
 */
import { getMetadata } from '../../scripts/aem.js';
import {
  debounce,
  ensureSkipLink,
  escapeAttr,
  fromHTML,
  toSafeHttpUrl,
  trackInteraction,
} from '../../scripts/utils/utils.js';
import { loadFragment } from '../fragment/fragment.js';

/**
 * Viewport query for the desktop nav (`>= 48rem`).
 * @type {string}
 */
const DESKTOP_MQ = '(width >= 48rem)';

/**
 * Whether the viewport is the desktop nav breakpoint.
 *
 * @returns {boolean}
 */
function isDesktop() {
  return window.matchMedia(DESKTOP_MQ).matches;
}

/**
 * Default CTA label, and the text used to detect an unstyled Subscribe link.
 * @type {string}
 */
const CTA_LABEL = 'Subscribe';

/**
 * Ask Adobe Labs launcher icon (speech bubble, 20px).
 * @type {string}
 */
const ASSISTANT_ICON = '<svg class="header__assistant-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10 2.5c-4.416 0-8 2.95-8 6.75 0 1.98.98 3.75 2.55 4.98l-.52 2.37a.75.75 0 0 0 1.07.83l2.98-1.5c.62.12 1.27.18 1.92.18 4.416 0 8-2.95 8-6.75S14.416 2.5 10 2.5m0 12.12c-.6 0-1.2-.06-1.77-.18a.75.75 0 0 0-.49.07l-1.95.98.32-1.47a.75.75 0 0 0-.3-.77C4.37 12.25 3.5 10.8 3.5 9.25 3.5 6.43 6.36 4 10 4s6.5 2.43 6.5 5.25-2.86 5.37-6.5 5.37"/></svg>';

/**
 * Ask Adobe Labs panel module, loaded on the first click of the launcher.
 * @type {Promise<object>|undefined}
 */
let assistantModule;

/**
 * Explicit absolute endpoint prefixes that show the Ask Adobe Labs launcher:
 * `https://` followed by a host character, or http on localhost. Same rule as
 * the assistant service adapter, kept inline so the header never loads it.
 */
const ASSISTANT_ENDPOINT_PREFIX = /^(?:https:\/\/[^\s/?#\\@:]|http:\/\/(?:localhost|127\.0\.0\.1)(?:[:/]|$))/;

/** Reserved top-level labels, example domains and placeholder labels. */
const ASSISTANT_RESERVED_TLDS = ['example', 'test', 'invalid', 'localhost'];
const ASSISTANT_EXAMPLE_DOMAINS = ['example.com', 'example.net', 'example.org'];
const ASSISTANT_PLACEHOLDER_LABELS = ['tbd', 'todo', 'placeholder'];

/**
 * `labs-assistant-endpoint` metadata when it has an allowed literal prefix and
 * parses to a URL with a real hostname, else empty.
 *
 * @returns {string}
 */
function getAssistantEndpointMeta() {
  const value = (getMetadata('labs-assistant-endpoint') || '').trim();
  if (!ASSISTANT_ENDPOINT_PREFIX.test(value)) return '';
  try {
    const { hostname, username, password } = new URL(value);
    if (username || password) return '';
    const host = hostname.toLowerCase();
    if (['localhost', '127.0.0.1'].includes(host)) return value;
    const labels = host.split('.');
    if (labels.length < 2 || !labels.every(Boolean)) return '';
    if (ASSISTANT_RESERVED_TLDS.includes(labels.at(-1))) return '';
    const isExample = (domain) => host === domain || host.endsWith(`.${domain}`);
    if (ASSISTANT_EXAMPLE_DOMAINS.some(isExample)) return '';
    return labels.some((label) => ASSISTANT_PLACEHOLDER_LABELS.includes(label)) ? '' : value;
  } catch {
    return '';
  }
}

/**
 * Listener abort controller for the live header (one on the page).
 * @type {AbortController|undefined}
 */
let headerAbort;

/**
 * One mega-panel column parsed from a nested list.
 *
 * @typedef {object} HeaderNavColumn
 * @property {Element[]} links Safe column links
 */

/**
 * One primary nav item.
 *
 * @typedef {object} HeaderNavItem
 * @property {string} label Visible label
 * @property {string} href Primary href, or empty for menu-only items
 * @property {HeaderNavColumn[]} columns Mega-menu columns
 */

/**
 * Brand logo parsed from the nav fragment.
 *
 * @typedef {object} HeaderBrand
 * @property {string} href Brand home href
 * @property {Element|null} image Authored logo, if any
 * @property {string} label Accessible brand name
 */

/**
 * Subscribe / utility CTA parsed from the nav fragment.
 *
 * @typedef {object} HeaderCta
 * @property {string} href CTA href
 * @property {string} label CTA label
 */

/**
 * Parsed nav fragment used to decorate the header.
 *
 * @typedef {object} HeaderNavData
 * @property {HeaderBrand} brand Brand / home logo
 * @property {HeaderNavItem[]} items Primary nav items
 * @property {HeaderCta|null} cta Subscribe CTA, if authored
 * @property {string} [assistantEndpoint] Ask Adobe Labs endpoint; shows the launcher when set
 */

/**
 * Inlined header icons used to paint the bar.
 *
 * @typedef {object} HeaderIcons
 * @property {string} logoSvg Logo markup
 * @property {string} menuSvg Menu toggle markup
 * @property {string} chevronSvg Mega-menu chevron markup
 */

/**
 * ==================================================================
 * UTILS
 * ==================================================================
 */

/**
 * URL for an asset under this block.
 *
 * @param {string} path Path relative to `blocks/header/`
 * @returns {string} URL under this block, including `codeBasePath`
 */
function getHeaderAsset(path) {
  const base = window.hlx?.codeBasePath || '';
  return `${base}/blocks/header/${path}`;
}

/**
 * Turns fetched SVG markup into an inline decorative icon.
 *
 * @param {string} markup SVG document
 * @param {string} className Class to add
 * @returns {string} Inlined SVG markup, or empty if none was found
 */
function inlineHeaderSvg(markup, className) {
  const wrap = document.createElement('div');
  wrap.innerHTML = markup.trim();
  const svg = wrap.querySelector('svg');
  if (!svg) return '';
  svg.classList.add(className);
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('aria-hidden', 'true');
  return svg.outerHTML;
}

/**
 * Fetches a block SVG and inlines it as a decorative icon.
 *
 * @param {string} path Path relative to `blocks/header/`
 * @param {string} className Class to add
 * @returns {Promise<string>} Inlined SVG markup, or empty on failure
 */
async function loadHeaderIcon(path, className) {
  try {
    const resp = await fetch(getHeaderAsset(path));
    if (!resp.ok) return '';
    return inlineHeaderSvg(await resp.text(), className);
  } catch {
    return '';
  }
}

/**
 * Same-origin relative href, or an absolute http(s) URL. Rejects javascript:/data:.
 *
 * @param {string} value Candidate URL
 * @returns {string} Safe href, or empty if rejected
 */
function toNavHref(value) {
  const abs = toSafeHttpUrl(value);
  if (!abs) return '';
  try {
    const url = new URL(abs);
    if (url.origin === window.location.origin) {
      return `${url.pathname}${url.search}${url.hash}` || '/';
    }
    return abs;
  } catch {
    return '';
  }
}

/**
 * Whether the current page is the site home.
 * `/`, a trailing slash, and `index` / `index.html` count, including a
 * `codeBasePath` prefix.
 *
 * @returns {boolean}
 */
function isHomePage() {
  const base = (window.hlx?.codeBasePath || '').replace(/\/$/, '');
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === (base || '/')) return true;
  return path === `${base}/index` || path === `${base}/index.html`;
}

/**
 * Whether `href` is the current page (or an ancestor path).
 *
 * @param {string} href Link href
 * @returns {boolean}
 */
function pathMatches(href) {
  try {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return false;
    const target = url.pathname.replace(/\/$/, '') || '/';
    const current = window.location.pathname.replace(/\/$/, '') || '/';
    if (target === current) return true;
    return target !== '/' && current.startsWith(`${target}/`);
  } catch {
    return false;
  }
}

/**
 * Safe http(s) links inside `root`.
 *
 * @param {Element} root Tree to search
 * @returns {Element[]}
 */
function collectLinks(root) {
  return [...root.querySelectorAll('a[href]')].filter((link) => (
    Boolean(toSafeHttpUrl(link.getAttribute('href')))
  ));
}

/**
 * Fragment path from `nav` metadata, or the default nav fragment.
 *
 * @returns {string} Fragment pathname, default `/fragments/nav`
 */
function getNavPath() {
  const navMeta = getMetadata('nav');
  if (!navMeta) return '/fragments/nav';
  try {
    return new URL(navMeta, window.location.href).pathname;
  } catch {
    return navMeta;
  }
}

/**
 * Reserved header height in CSS pixels (`--nav-height`).
 *
 * @returns {number}
 */
function getNavHeightPx() {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--nav-height')
    .trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : 64;
}

/**
 * Full-screen hero in the first main section, if any.
 *
 * @returns {Element|null}
 */
function firstSectionFullScreenHero() {
  return document.querySelector('main > .section:first-of-type .hero-full-screen');
}

/**
 * Section that follows the full-screen hero — the first new content that can
 * pass under the nav.
 *
 * @param {Element} hero Full-screen hero block
 * @returns {Element|null}
 */
function sectionAfterHero(hero) {
  let node = hero.closest('.section')?.nextElementSibling;
  while (node && !node.classList.contains('section')) {
    node = node.nextElementSibling;
  }
  return node || null;
}

/**
 * Locks or unlocks document scroll while the mobile drawer is open.
 *
 * `header-scroll-lock` sets `overflow: hidden`. That does not stop Lenis,
 * which writes the scroll position itself. Section scroll watches this class
 * and pauses Lenis for as long as it is present. Pausing Lenis also swallows
 * wheel events inside the drawer, so the open nav is marked
 * `data-lenis-prevent` and keeps native scrolling.
 *
 * @param {boolean} lock Whether to lock
 * @param {Element} [block] Header block whose nav should scroll natively
 * @returns {void}
 */
function setScrollLock(lock, block) {
  const nav = block?.querySelector('.header__nav');
  if (lock) {
    document.documentElement.classList.add('header-scroll-lock');
    nav?.setAttribute('data-lenis-prevent', '');
    return;
  }
  nav?.removeAttribute('data-lenis-prevent');
  if (!document.querySelector('.header.header--nav-open')) {
    document.documentElement.classList.remove('header-scroll-lock');
  }
}

/**
 * Applies or removes knockout chrome on the header bar.
 *
 * @param {Element} block Header block
 * @param {boolean} inverse Whether the bar is inverse
 * @returns {void}
 */
function setHeaderInverse(block, inverse) {
  block.classList.toggle('header--inverse', inverse);
  block.querySelector('.header__cta')?.classList.toggle('button--static-white', inverse);
}

/**
 * ==================================================================
 * PARSE
 * ==================================================================
 */

/**
 * Whether a link is the Subscribe / utility CTA.
 * `.button` always counts. The "Subscribe" label only counts outside the
 * primary nav list, so a nav item with that name stays a nav item.
 *
 * @param {Element} link Anchor
 * @param {Element} [primaryList] Primary nav `ul`
 * @returns {boolean}
 */
function isCtaLink(link, primaryList) {
  if (link.classList.contains('button')) return true;
  if (primaryList?.contains(link)) return false;
  return link.textContent.trim().toLowerCase() === CTA_LABEL.toLowerCase();
}

/**
 * Whether a link is the brand / home logo.
 *
 * @param {Element} link Anchor
 * @returns {boolean}
 */
function isBrandLink(link) {
  if (link.querySelector('img, picture')) return true;
  try {
    if (new URL(link.getAttribute('href') || '', window.location.href).pathname === '/') {
      return true;
    }
  } catch { /* not a URL */ }
  const item = link.closest('li');
  const topList = item?.parentElement;
  if (topList?.tagName !== 'UL' || topList.parentElement?.closest('ul')) return false;
  return item === topList.children[0]
    && item.querySelector(':scope > a[href], :scope > p > a[href]') === link
    && Boolean(item.querySelector(':scope > ul'));
}

/**
 * Nested list under a list item, as one unlabeled mega column.
 *
 * @param {Element} itemEl `li` element
 * @returns {HeaderNavColumn[]}
 */
function nestedMegaColumn(itemEl) {
  const nested = itemEl.querySelector(':scope > ul');
  if (!nested) return [];
  const links = collectLinks(nested);
  return links.length ? [{ links }] : [];
}

/**
 * List of primary items: nested under the brand when DA nests the menu there,
 * otherwise the first top-level list.
 *
 * @param {Element} [list] First top-level `ul`
 * @param {Element} [brandLink] Brand anchor
 * @returns {Element|undefined} Primary nav list, or undefined if `list` is missing
 */
function primaryNavList(list, brandLink) {
  if (!list) return undefined;
  const brandItem = brandLink?.closest('li');
  if (brandItem && list.contains(brandItem)) {
    const nested = brandItem.querySelector(':scope > ul');
    if (nested) return nested;
  }
  return list;
}

/**
 * Primary nav items from a list of `li`s.
 *
 * @param {Element} [list] `ul` element
 * @param {Set<Element>} skip Brand and CTA links
 * @returns {HeaderNavItem[]}
 */
function itemsFromList(list, skip) {
  if (!list) return [];
  return [...list.children].flatMap((itemEl) => {
    const trigger = itemEl.querySelector(':scope > a[href], :scope > p > a[href]');
    if (!trigger || skip.has(trigger)) return [];
    const columns = nestedMegaColumn(itemEl);
    const href = toNavHref(trigger.getAttribute('href'));
    const label = trigger.textContent.trim();
    if (!label || (!href && !columns.length)) return [];
    return [{ label, href, columns }];
  });
}

/**
 * Parses the nav fragment into brand, items, and CTA.
 *
 * @param {Element} fragment Loaded fragment root
 * @returns {HeaderNavData}
 */
function parseNavFragment(fragment) {
  const allLinks = collectLinks(fragment);
  const brandLink = allLinks.find(isBrandLink);
  const list = [...fragment.querySelectorAll('ul')].find((ul) => !ul.parentElement?.closest('ul'));
  const primaryList = primaryNavList(list, brandLink);
  const ctaLink = [...allLinks].reverse().find((link) => (
    link !== brandLink && isCtaLink(link, primaryList)
  ));
  const skip = new Set([brandLink, ctaLink].filter(Boolean));
  const items = itemsFromList(primaryList, skip);

  const brandImage = brandLink?.querySelector('img, picture') || null;
  const brandLabel = brandLink?.textContent.trim()
    || brandImage?.querySelector?.('img')?.alt
    || brandImage?.alt
    || 'Adobe Labs';

  return {
    brand: brandLink ? {
      href: toNavHref(brandLink.getAttribute('href')) || '/',
      image: brandImage,
      label: brandLabel || 'Adobe Labs',
    } : {
      href: '/',
      image: null,
      label: 'Adobe Labs',
    },
    items: items.filter((item) => item.href || item.columns.length),
    cta: ctaLink ? {
      href: toNavHref(ctaLink.getAttribute('href')),
      label: ctaLink.textContent.trim() || CTA_LABEL,
    } : null,
  };
}

/**
 * ==================================================================
 * MARKUP
 * ==================================================================
 */

/**
 * Markup for a mega-panel column.
 *
 * @param {HeaderNavColumn} column Column data
 * @returns {string} Column HTML
 */
function columnMarkup(column) {
  const links = column.links.map((link) => {
    const href = escapeAttr(toNavHref(link.getAttribute('href')));
    const label = escapeAttr(link.textContent.trim());
    const current = pathMatches(link.getAttribute('href')) ? ' aria-current="page"' : '';
    return `<li><a class="header__panel-link" href="${href}"${current}>${label}</a></li>`;
  }).join('');
  return `
    <div class="header__column">
      <ul class="header__column-list">${links}</ul>
    </div>
  `;
}

/**
 * Markup for one primary nav item.
 *
 * @param {HeaderNavItem} item Item data
 * @param {number} index Item index
 * @param {string} chevronSvg Inlined decorative chevron, or empty
 * @returns {string} List-item HTML
 */
function itemMarkup(item, index, chevronSvg) {
  const label = escapeAttr(item.label);
  const hasMenu = item.columns.length > 0;
  const current = item.href && pathMatches(item.href) ? ' aria-current="page"' : '';
  if (!hasMenu) {
    const href = escapeAttr(item.href);
    return `
      <li class="header__item">
        <a class="header__link" href="${href}"${current}>${label}</a>
      </li>
    `;
  }
  const mobile = !isDesktop();
  const panelId = `header-panel-${index}`;
  const columns = item.columns.map((column) => columnMarkup(column)).join('');
  return `
    <li class="header__item header__item--has-menu">
      <button
        type="button"
        class="header__link header__trigger"
        aria-expanded="false"
        aria-controls="${panelId}"
        ${mobile ? 'hidden' : ''}
      >${label}${chevronSvg}</button>
      <span class="header__link header__menu-label" aria-hidden="true"${mobile ? '' : ' hidden'}>${label}</span>
      <div class="header__panel" id="${panelId}" role="group" aria-label="${label}"${mobile ? '' : ' hidden'}>
        ${columns}
      </div>
    </li>
  `;
}

/**
 * Brand logo markup: authored image when safe, otherwise the inlined SVG.
 *
 * @param {HeaderBrand} brand Parsed brand
 * @param {string} logoSvg Logo SVG
 * @returns {string} Authored image or inlined SVG markup
 */
function brandMediaMarkup(brand, logoSvg) {
  const authoredImage = brand.image;
  if (!authoredImage) return logoSvg;
  const img = authoredImage.tagName === 'PICTURE'
    ? authoredImage.querySelector('img')
    : authoredImage;
  const src = toSafeHttpUrl(img?.getAttribute('src'));
  if (!src) return logoSvg;
  return `<img class="header__logo" src="${escapeAttr(src)}" alt="">`;
}

/**
 * Builds the header bar from parsed nav data and inlined icons.
 * On the homepage the brand logo is the page `h1`. Other pages keep it a link.
 *
 * @param {HeaderNavData} data Parsed fragment
 * @param {HeaderIcons} icons Inlined SVGs
 * @returns {Element} `.header__bar` root
 */
function buildHeaderBar(data, icons) {
  const brandName = escapeAttr(data.brand.label || 'Adobe Labs');
  const brandHref = escapeAttr(data.brand.href || '/');
  const brandMedia = brandMediaMarkup(data.brand, icons.logoSvg);
  const home = isHomePage();
  const brand = home
    ? `<h1 class="header__site-title"><a class="header__brand" href="${brandHref}"><span class="visually-hidden">${brandName}</span>${brandMedia}</a></h1>`
    : `<a class="header__brand" href="${brandHref}" aria-label="${brandName}">${brandMedia}</a>`;
  const items = data.items.map((item, index) => itemMarkup(item, index, icons.chevronSvg)).join('');
  const cta = data.cta?.href
    ? `<a class="header__cta button" href="${escapeAttr(data.cta.href)}">${escapeAttr(data.cta.label)}</a>`
    : '';

  return fromHTML(`
    <div class="header__bar">
      ${brand}
      <button type="button" class="header__toggle" aria-expanded="false" aria-controls="header-nav">
        ${icons.menuSvg}
        <span class="visually-hidden">Menu</span>
      </button>
      <nav class="header__nav" id="header-nav" aria-label="Main">
        <ul class="header__list">${items}</ul>
      </nav>
      ${data.assistantEndpoint ? `<button type="button" class="header__assistant" aria-haspopup="dialog" aria-expanded="false" aria-controls="ask-labs">${ASSISTANT_ICON}<span class="header__assistant-label">Ask Adobe Labs</span></button>\n      ` : ''}${cta}
    </div>
  `);
}

/**
 * ==================================================================
 * BEHAVIOR
 * ==================================================================
 */

/**
 * Closes every open mega panel in the header.
 *
 * @param {Element} block Header block
 * @param {Element} [exceptTrigger] Trigger to leave open
 * @returns {void}
 */
function closePanels(block, exceptTrigger) {
  if (!isDesktop()) return;
  block.querySelectorAll('.header__item--has-menu').forEach((item) => {
    const trigger = item.querySelector(':scope > button.header__link');
    const panel = item.querySelector('.header__panel');
    if (!trigger || !panel || trigger === exceptTrigger) return;
    trigger.setAttribute('aria-expanded', 'false');
    panel.hidden = true;
    item.classList.remove('header__item--open');
  });
}

/**
 * Opens or closes one mega panel.
 *
 * @param {Element} block Header block
 * @param {Element} trigger Menu button
 * @param {boolean} [forceOpen] Explicit open/close
 * @returns {void}
 */
function setPanelOpen(block, trigger, forceOpen) {
  if (!isDesktop()) return;
  const item = trigger.closest('.header__item');
  const panel = item?.querySelector('.header__panel');
  if (!item || !panel) return;
  const open = forceOpen ?? trigger.getAttribute('aria-expanded') !== 'true';
  closePanels(block, open ? trigger : undefined);
  trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  panel.hidden = !open;
  item.classList.toggle('header__item--open', open);
}

/**
 * Sets the mobile menu button expanded state and accessible name.
 *
 * @param {Element} toggle Menu button
 * @param {boolean} open Whether the drawer is open
 * @returns {void}
 */
function setMenuToggle(toggle, open) {
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  const label = toggle.querySelector('.visually-hidden');
  if (label) label.textContent = open ? 'Close menu' : 'Menu';
}

/**
 * Inerts page content outside the live header while the mobile drawer is open.
 *
 * @param {boolean} lock Whether to inert
 * @param {Element} liveRoot Header element that stays interactive
 * @returns {void}
 */
function setPageInert(lock, liveRoot) {
  [...document.body.children].forEach((el) => {
    if (el === liveRoot || liveRoot.contains(el)) {
      el.inert = false;
      return;
    }
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'LINK') return;
    el.inert = lock;
  });
}

/**
 * Opens or closes the mobile drawer, scroll-lock, and page inert.
 *
 * @param {Element} block Header block
 * @param {boolean} open Whether the drawer is open
 * @param {Element} [restoreTo] Element to focus when closing
 * @returns {void}
 */
function setDrawerOpen(block, open, restoreTo) {
  const toggle = block.querySelector('.header__toggle');
  if (!toggle) return;
  const liveRoot = block.closest('header') || block;
  const lock = open && !isDesktop();
  setMenuToggle(toggle, open);
  block.classList.toggle('header--nav-open', open);

  // Open menu uses the default button regardless if closed menu is in the inverse state.
  if (block.classList.contains('header--inverse')) {
    block.querySelector('.header__cta')?.classList.toggle('button--static-white', !open);
  }

  setScrollLock(lock, block);
  setPageInert(lock, liveRoot);
  if (!open) restoreTo?.focus();
}

/**
 * Closes the mobile drawer.
 *
 * @param {Element} block Header block
 * @param {Element} [restoreTo] Element to focus
 * @returns {void}
 */
function closeDrawer(block, restoreTo) {
  setDrawerOpen(block, false, restoreTo);
}

/**
 * Desktop: disclosure button. Mobile: static label, panel always shown.
 *
 * @param {Element} item `.header__item--has-menu`
 * @param {boolean} mobile Whether the mobile breakpoint matches
 * @returns {void}
 */
function syncMenuItem(item, mobile) {
  const panel = item.querySelector('.header__panel');
  const trigger = item.querySelector(':scope > button.header__link');
  const label = item.querySelector(':scope > .header__menu-label');
  if (!panel || !trigger) return;

  trigger.hidden = mobile;
  if (label) label.hidden = !mobile;
  trigger.setAttribute('aria-expanded', 'false');
  panel.hidden = !mobile;
  item.classList.remove('header__item--open');
}

/**
 * Applies the breakpoint's nav styles without transitioning to them, so the
 * mobile overlay, with its transitions, doesn't cause a flash while resizing
 * the browser and crossing the mobile nav breakpoint.
 *
 * @param {Element} block Header block
 * @returns {void}
 */
function skipNavTransition(block) {
  const nav = block.querySelector('.header__nav');
  if (!nav) return;
  nav.style.transition = 'none';
  nav.getBoundingClientRect(); // Flush styles so the resize change is untransitioned.
  nav.style.removeProperty('transition');
}

/**
 * Aligns mega-menu triggers with the current viewport.
 *
 * @param {Element} block Header block
 * @returns {void}
 */
function syncViewport(block) {
  const mobile = !isDesktop();
  block.querySelectorAll('.header__item--has-menu').forEach((item) => {
    syncMenuItem(item, mobile);
  });
  if (!mobile) closeDrawer(block);
  skipNavTransition(block);
}

/**
 * Inverse knockout only while the hero is what sits under the nav. Following
 * content uses the default bar — a pinned hero stays intersecting, so inverse
 * cannot follow the hero observer alone.
 *
 * The frost root extends far above the viewport so content that has already
 * scrolled past the nav still counts as “under it”. Otherwise inverse returns
 * on long pages and knockout type vanishes on a light surface.
 *
 * Pages with no full-screen hero have no transparent overlay. The drop shadow
 * (`header--scrolled`) stays off while the page is still at the top, and turns
 * on once scroll leaves 0. A load that restores a scrolled position counts.
 *
 * @param {Element} block Header block
 * @param {AbortSignal} signal Listener abort signal
 * @returns {void}
 */
function bindOverlayChrome(block, signal) {
  const hero = firstSectionFullScreenHero();
  if (!hero) {
    const syncScrolled = () => {
      block.classList.toggle('header--scrolled', window.scrollY > 0);
    };
    syncScrolled();
    window.addEventListener('scroll', syncScrolled, { passive: true, signal });
    return;
  }
  if (typeof IntersectionObserver !== 'function') return;

  const next = sectionAfterHero(hero);
  let heroUnderNav = true;
  let contentUnderNav = false;

  /**
   * Inverse while the hero is under the nav and following content is not.
   * `header--scrolled` follows content that has reached the bar.
   *
   * @returns {void}
   */
  const sync = () => {
    setHeaderInverse(block, heroUnderNav && !contentUnderNav);
    block.classList.toggle('header--scrolled', contentUnderNav);
  };

  const heroObserver = new IntersectionObserver((entries) => {
    heroUnderNav = entries.some((entry) => entry.isIntersecting);
    sync();
  }, {
    root: null,
    rootMargin: `-${getNavHeightPx()}px 0px 0px 0px`,
    threshold: 0,
  });
  heroObserver.observe(hero);

  /** @type {IntersectionObserver | null} */
  let frostObserver = null;
  /**
   * Rebuilds the frost observer. `rootMargin` is fixed per observer and depends
   * on the viewport, so a resize has to recreate it. Debounced: a resize drag
   * fires per frame, and frost is cosmetic enough to settle late. The aborted
   * check keeps a queued rebuild from outliving the header and leaving an
   * observer nothing disconnects.
   *
   * @returns {void}
   */
  const connectFrost = () => {
    if (!next || signal.aborted) return;
    frostObserver?.disconnect();
    const belowNav = Math.max(window.innerHeight - getNavHeightPx(), 0);
    frostObserver = new IntersectionObserver((entries) => {
      contentUnderNav = entries.some((entry) => entry.isIntersecting);
      sync();
    }, {
      root: null,
      rootMargin: `100000px 0px -${belowNav}px 0px`,
      threshold: 0,
    });
    frostObserver.observe(next);
  };

  connectFrost();
  if (next) window.addEventListener('resize', debounce(connectFrost), { signal });
  signal.addEventListener('abort', () => {
    heroObserver.disconnect();
    frostObserver?.disconnect();
  }, { once: true });
}

/**
 * Wires mega-panel and mobile-drawer behavior.
 *
 * @param {Element} block Header block
 * @returns {void}
 */
function bindHeader(block) {
  const toggle = block.querySelector('.header__toggle');
  const nav = block.querySelector('.header__nav');

  headerAbort?.abort();
  headerAbort = new AbortController();
  const { signal } = headerAbort;
  const liveRoot = block.closest('header') || block;
  signal.addEventListener('abort', () => {
    setScrollLock(false, block);
    setPageInert(false, liveRoot);
  }, { once: true });

  block.addEventListener('click', (event) => {
    const trigger = event.target.closest('.header__item--has-menu > button.header__link');
    if (!trigger || !block.contains(trigger)) return;
    const open = trigger.getAttribute('aria-expanded') !== 'true';
    setPanelOpen(block, trigger, open);
  }, { signal });

  toggle?.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setDrawerOpen(block, open);
    closePanels(block);
  }, { signal });

  document.addEventListener('click', (event) => {
    if (!block.contains(event.target)) {
      closePanels(block);
      if (!isDesktop()) closeDrawer(block);
    }
  }, { signal });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openTrigger = block.querySelector('button.header__link[aria-expanded="true"]');
    const drawerOpen = toggle?.getAttribute('aria-expanded') === 'true';
    if (openTrigger) {
      setPanelOpen(block, openTrigger, false);
      openTrigger.focus();
      return;
    }
    if (drawerOpen) closeDrawer(block, toggle);
  }, { signal });

  nav?.addEventListener('click', (event) => {
    if (isDesktop()) return;
    if (event.target.closest('a')) closeDrawer(block);
  }, { signal });

  nav?.addEventListener('focusout', (event) => {
    if (!isDesktop()) return;
    const openItem = block.querySelector('.header__item--open');
    if (!openItem || openItem.contains(event.relatedTarget)) return;
    const trigger = openItem.querySelector(':scope > button.header__link');
    if (trigger) setPanelOpen(block, trigger, false);
  }, { signal });

  const assistant = block.querySelector('.header__assistant');
  let openRequest = 0;
  // A later click, or focus moving elsewhere, cancels a pending open.
  if (assistant) {
    document.addEventListener('focusin', (event) => {
      if (event.target !== assistant) openRequest += 1;
    }, { signal });
  }
  assistant?.addEventListener('click', async () => {
    closeDrawer(block);
    closePanels(block);
    openRequest += 1;
    const request = openRequest;
    // Keyboard or focusing clicks: leaving the launcher (even to body) cancels.
    // Pointer clicks that never focused it (Safari) skip this and stay open-able.
    if (document.activeElement === assistant) {
      assistant.addEventListener('focusout', (event) => {
        if (request === openRequest && event.relatedTarget !== assistant) openRequest += 1;
      }, { once: true, signal });
    }
    try {
      assistantModule ??= import('../../scripts/features/ask-labs/ask-labs.js');
      const { openAskLabs } = await assistantModule;
      // Don't open or steal focus if the header was replaced or the user moved on.
      if (request !== openRequest || signal.aborted || !assistant.isConnected) return;
      const active = document.activeElement;
      if (active && active !== assistant && active !== document.body) return;
      openAskLabs({ launcher: assistant, endpoint: getAssistantEndpointMeta() });
    } catch {
      // Panel code failed to load; let the next click try again.
      assistantModule = undefined;
    }
  }, { signal });

  // Track newsletter signup button click in analytics.
  const subscribe = block.querySelector('a.header__cta[href$="/modals/subscribe"]');
  subscribe?.addEventListener('click', () => {
    trackInteraction('subscribe-header', window.location.href);
  }, { signal });

  document.querySelector('a.header__skip')?.addEventListener('click', () => {
    closeDrawer(block);
  }, { signal });

  const mq = window.matchMedia(DESKTOP_MQ);
  mq.addEventListener('change', () => syncViewport(block), { signal });
  syncViewport(block);
  bindOverlayChrome(block, signal);
}

/**
 * ==================================================================
 * DECORATE
 * ==================================================================
 */

/**
 * Decorates the header from the nav fragment.
 *
 * @param {Element} block Header block
 * @returns {Promise<void>}
 */
export default async function decorate(block) {
  // The <header> landmark itself is page-shell markup, not authored content this block
  // owns, so label it here rather than in a template this repo doesn't control.
  block.closest('header')?.setAttribute('aria-label', 'Site header');

  ensureSkipLink(document);

  const overlayHero = Boolean(firstSectionFullScreenHero());
  if (overlayHero) block.classList.add('header--inverse');

  const iconsPromise = Promise.all([
    loadHeaderIcon('img/logo.svg', 'header__logo'),
    loadHeaderIcon('img/menu.svg', 'header__toggle-icon'),
    loadHeaderIcon('img/chevron-down.svg', 'header__chevron'),
  ]);

  const fragment = await loadFragment(getNavPath());
  if (!fragment) {
    block.classList.remove('header--inverse');
    return;
  }

  const [logoSvg, menuSvg, chevronSvg] = await iconsPromise;
  const navData = parseNavFragment(fragment);
  navData.assistantEndpoint = getAssistantEndpointMeta();
  block.replaceChildren(buildHeaderBar(navData, {
    logoSvg,
    menuSvg,
    chevronSvg,
  }));
  if (overlayHero) setHeaderInverse(block, true);
  bindHeader(block);
}
