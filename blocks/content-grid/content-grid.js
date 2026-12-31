import {
  decorateBlock,
  getMetadata,
  loadBlock,
  readBlockConfig,
  toClassName,
} from '../../scripts/aem.js';
import dataStore from '../../scripts/utils/dataStore.js';
import {
  formatCardDate,
  getSection,
  getSectionFromPath,
  parseCardDate,
} from '../../scripts/utils/utils.js';
import { buildGridItem } from '../grid-item/grid-item.js';

const DEFAULT_COUNT = 8;
const REDUCED_MOTION_MQ = '(prefers-reduced-motion: reduce)';
/** View timelines, including the `entry` range check for partial implementations. */
const VIEW_TIMELINE_SUPPORT = '(animation-timeline: view()) and (animation-range: entry)';
/** Cards in one wrapped line share a top within this slop. */
const ROW_TOP_TOLERANCE_PX = 8;
/**
 * Column travel steps from adobe.com `parallax-stagger-ltr`.
 * Left to right: 1.5, 3.25, 5.5, 7.75. Later columns continue in 2.25 steps.
 */
const STAGGER_COL_INDEX = [1.5, 3.25, 5.5, 7.75];
/** /content.json still includes `/`. */
const HOME_PATHS = new Set(['', '/', '/index']);
const DEFAULT_ASPECT_CLASS = 'aspect-1-1';
/** Block variant that shows only editor-listed related picks. */
const RELATED_READING_CLASS = 'related-reading';
const RELATED_READING_HEADING = 'Related reading';
/** PRD content-type names for related-reading labels and headings. */
const READING_TYPE_NAMES = {
  research: 'Articles',
  playground: 'Experiments',
  sneaks: 'Sneaks',
  workflows: 'Workflows',
};
const ASPECT_CLASSES = new Set(['aspect-1-1', 'aspect-4-5', 'aspect-3-2', 'aspect-2-3']);

/**
 * @typedef {object} ContentItem
 * @property {string} [path]
 * @property {string} [title]
 * @property {string|string[]} [category]
 * @property {string} [contentType]
 * @property {string} [description]
 * @property {string} [image]
 * @property {string} [publicationDate]
 * @property {string} [date]
 * @property {string} [robots]
 * @property {string|boolean} [isVideo]
 * @property {string} [imageAspect]
 */

/**
 * Config-table row whose label slugs to `name`, or null.
 * Removes the row so {@link readBlockConfig} does not treat it as a filter.
 * @param {Element} block
 * @param {string} name
 * @returns {Element|null}
 */
function takeConfigCell(block, name) {
  const row = [...block.children].find(
    (child) => toClassName(child.children[0]?.textContent) === name,
  );
  if (!row) return null;
  const cell = row.children[1];
  row.remove();
  return cell || null;
}

/**
 * An all-italic intro heading opts into the small (heading 6) style at any level.
 * Unwraps the `<em>` and adds `content-grid__intro-heading--small`.
 * @param {Element} copy
 */
function markSmallHeadings(copy) {
  copy.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const em = heading.querySelector(':scope > em');
    if (!em || em.textContent.trim() !== heading.textContent.trim()) return;
    em.replaceWith(...em.childNodes);
    heading.classList.add('content-grid__intro-heading--small');
  });
}

/**
 * Pull the Intro row out of the config table and return a decorated intro node.
 * @param {Element} block
 * @returns {HTMLDivElement|null}
 */
function takeIntro(block) {
  const cell = takeConfigCell(block, 'intro');
  if (!cell || !(cell.querySelector('img, picture, a') || cell.textContent.trim())) return null;

  const intro = document.createElement('div');
  intro.className = 'content-grid__intro';
  const copy = document.createElement('div');
  copy.className = 'content-grid__intro-copy';
  copy.append(...cell.childNodes);
  copy.querySelectorAll('p').forEach((p) => p.classList.add('body-lg'));
  markSmallHeadings(copy);
  intro.append(copy);
  return intro;
}

/**
 * Replace the intro's first heading text with the page's `Related Heading`
 * metadata, keeping the authored level, id, and small style.
 * @param {Element|null} intro
 */
function applyRelatedHeading(intro) {
  const text = getMetadata('related-heading').trim();
  const heading = intro?.querySelector('h1, h2, h3, h4, h5, h6');
  if (text && heading) heading.textContent = text;
}

/**
 * PRD content-type name for an index row in related reading, or ''.
 * @param {ContentItem} item
 * @returns {string}
 */
function readingTypeName(item) {
  const section = getSectionFromPath(item.path);
  return section ? (READING_TYPE_NAMES[section.slug] || section.label) : '';
}

/**
 * Related-reading heading: "Related {Type}" when every pick shares one
 * content type, otherwise "Related reading".
 * @param {string[]} names Content-type names of the shown picks
 * @returns {string}
 */
function readingHeadingText(names) {
  const unique = new Set(names);
  const [only] = unique;
  return unique.size === 1 && only ? `Related ${only}` : RELATED_READING_HEADING;
}

/**
 * Set the intro heading text, creating an h2 intro when none was authored.
 * Keeps an authored heading's level and id.
 * @param {Element|null} intro
 * @param {string} text
 * @returns {Element}
 */
function setIntroHeading(intro, text) {
  const heading = intro?.querySelector('h1, h2, h3, h4, h5, h6');
  if (heading) {
    heading.textContent = text;
    return intro;
  }
  const node = intro || document.createElement('div');
  node.className = 'content-grid__intro';
  let copy = node.querySelector('.content-grid__intro-copy');
  if (!copy) {
    copy = document.createElement('div');
    copy.className = 'content-grid__intro-copy';
    node.append(copy);
  }
  const h2 = document.createElement('h2');
  h2.textContent = text;
  copy.prepend(h2);
  return node;
}

/**
 * Consecutive sibling content-grid that can take a pager.
 * @typedef {object} StackedGrid
 * @property {Element} block
 * @property {Element} intro
 * @property {Element} heading
 * @property {Element} section
 */

/**
 * `preferred`, or `preferred-2`, `preferred-3`, … if that id is taken.
 * @param {string} preferred
 * @param {Element} [el] Node allowed to already own this id
 * @returns {string}
 */
function unusedId(preferred, el) {
  let id = preferred;
  for (let n = 2; document.getElementById(id) && document.getElementById(id) !== el; n += 1) {
    id = `${preferred}-${n}`;
  }
  return id;
}

/**
 * Section id for in-page jumps; slugs the intro heading text when none exists.
 * If the heading already owns that slug (AEM auto-ids), move it onto the section.
 * @param {Element} [section]
 * @param {Element} [heading]
 * @returns {string}
 */
function ensureSectionId(section, heading) {
  if (!section) return '';
  if (!section.id) {
    const id = toClassName(heading?.textContent || '');
    if (!id) return '';
    const occupied = document.getElementById(id);
    if (occupied && occupied === heading) {
      heading.id = unusedId(`${id}-title`, heading);
      section.querySelectorAll(`[aria-labelledby="${id}"]`)
        .forEach((el) => el.setAttribute('aria-labelledby', heading.id));
      section.id = id;
    } else if (occupied && occupied !== section) {
      section.id = unusedId(`${id}-section`, section);
    } else {
      section.id = id;
    }
  }
  return section.id;
}

/**
 * Previous or Next control that jumps to a destination section.
 * Accessible name includes the destination heading so links to different
 * sections are unique (WCAG 2.4.4).
 * @param {Element} section
 * @param {Element} heading
 * @param {string} direction "Previous" or "Next"
 * @param {string} directionClass
 * @returns {HTMLAnchorElement|null}
 */
function pagerLink(section, heading, direction, directionClass) {
  const id = ensureSectionId(section, heading);
  if (!id) return null;

  const destination = heading?.textContent?.trim() || '';
  const label = destination ? `${direction}: ${destination}` : direction;
  const a = document.createElement('a');
  a.href = `#${id}`;
  a.className = `content-grid__pager-link ${directionClass}`;
  const sr = document.createElement('span');
  sr.className = 'visually-hidden';
  sr.textContent = label;
  a.append(sr);
  const icon = document.createElement('span');
  icon.className = 'content-grid__pager-icon';
  icon.setAttribute('aria-hidden', 'true');
  a.append(icon);
  a.addEventListener('click', () => {
    if (!heading) return;
    heading.tabIndex = -1;
    queueMicrotask(() => heading.focus({ preventScroll: true }));
  });
  return a;
}

/**
 * Previous / Next nav, or null when neither neighbor has a section id.
 * Names the nav from the local intro heading when one exists.
 * @param {StackedGrid|null} prevEntry
 * @param {StackedGrid|null} nextEntry
 * @param {StackedGrid} entry
 * @returns {HTMLElement|null}
 */
function createPager(prevEntry, nextEntry, entry) {
  const prev = prevEntry
    ? pagerLink(prevEntry.section, prevEntry.heading, 'Previous', 'content-grid__pager-link--prev')
    : null;
  const next = nextEntry
    ? pagerLink(nextEntry.section, nextEntry.heading, 'Next', 'content-grid__pager-link--next')
    : null;
  if (!prev && !next) return null;

  const nav = document.createElement('nav');
  nav.className = 'content-grid__pager';
  const title = entry.heading?.textContent?.trim();
  nav.setAttribute('aria-label', title ? `${title} section` : 'Nearby sections');
  if (prev) nav.append(prev);
  if (next) nav.append(next);
  return nav;
}

/**
 * Eligible stacked-grid entry, `'skip'` (hidden / no heading), or `'break'`.
 * Extra siblings after a first-child content-grid wrapper still count.
 * @param {Element} section
 * @returns {'break'|'skip'|StackedGrid}
 */
function classifySection(section) {
  const wrapper = section.children[0];
  if (!section.classList?.contains('section')
    || !wrapper?.classList.contains('content-grid-wrapper')) {
    return 'break';
  }
  if (wrapper.hidden) return 'skip';
  const block = wrapper.querySelector(':scope > .content-grid');
  const intro = block?.querySelector(':scope > .content-grid__intro');
  const heading = intro?.querySelector('h1, h2, h3, h4, h5, h6');
  if (!block || !heading || !intro) return 'skip';
  return {
    block,
    intro,
    heading,
    section,
  };
}

/**
 * Consecutive runs of eligible content grids under the same parent.
 * Hidden grids and grids with no intro heading are skipped (not a break).
 * @param {Element} parent
 * @returns {StackedGrid[][]}
 */
function collectRuns(parent) {
  const runs = [];
  let current = [];
  [...parent.children].forEach((section) => {
    const result = classifySection(section);
    if (result === 'break') {
      if (current.length) runs.push(current);
      current = [];
      return;
    }
    if (result === 'skip') return;
    current.push(result);
  });
  if (current.length) runs.push(current);
  return runs;
}

/**
 * Wire previous/next jump links for consecutive sibling content grids.
 * Call after this block finishes rendering (including empty/hidden) so later
 * grids can update neighbors that decorated first.
 * @param {Element} block
 */
export function wireStackedGridPagers(block) {
  const section = block.closest('.section');
  const parent = section?.parentElement;
  if (!parent) return;

  const wired = new Set();
  collectRuns(parent).forEach((run) => {
    if (run.length < 2) return;
    run.forEach((entry) => ensureSectionId(entry.section, entry.heading));
    run.forEach((entry, i) => {
      wired.add(entry.block);
      entry.intro.querySelector('.content-grid__pager')?.remove();
      const pager = createPager(
        i > 0 ? run[i - 1] : null,
        i < run.length - 1 ? run[i + 1] : null,
        entry,
      );
      if (pager) entry.intro.append(pager);
    });
  });

  parent.querySelectorAll('.content-grid__pager').forEach((pager) => {
    const grid = pager.closest('.content-grid');
    if (grid && !wired.has(grid)) pager.remove();
  });
}

/**
 * First category as a class slug; "All" is a filter, not a category.
 * "&" reads as "and", so "Standards & Practices" and
 * "Standards and Practices" share a slug.
 * @param {string} [category]
 * @returns {string}
 */
function categorySlug(category) {
  const [first = ''] = String(category || '').split(',');
  const slug = toClassName(first.replace(/&/g, ' and '));
  return slug === 'all' ? '' : slug;
}

/**
 * Trim and lowercase category names from a string, comma list, or array.
 * @param {*} value
 * @returns {string[]}
 */
function normalizeCategories(value) {
  const list = Array.isArray(value) ? value : [value];
  return list
    .flatMap((item) => String(item || '').split(','))
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Whether an index row's category list includes an authored category.
 * @param {ContentItem} item
 * @param {string} [category]
 * @returns {boolean}
 */
function matchesCategory(item, category) {
  const authored = String(category || '').trim().toLowerCase();
  // Authored `All` is a sentinel (no filter), not a topic named "all".
  if (!authored || authored === 'all') return true;
  const wanted = normalizeCategories(category);
  if (!wanted.length) return true;
  const categories = normalizeCategories(item.category);
  return wanted.some((name) => categories.includes(name));
}

/**
 * Path with trailing slashes removed, or "/" for the root.
 * @param {string} [path]
 * @returns {string}
 */
function normalizePath(path) {
  return String(path || '').replace(/\/+$/, '') || '/';
}

/**
 * Whether a path should be omitted from the grid (home and section indexes).
 * @param {string} [path]
 * @returns {boolean}
 */
function isExcludedPath(path) {
  if (!path) return true;
  const clean = normalizePath(path);
  if (HOME_PATHS.has(clean)) return true;
  const segments = clean.split('/').filter(Boolean);
  const isSectionRoot = segments.length === 1
    || (segments.length === 2 && segments[1] === 'index');
  return isSectionRoot && Boolean(getSection(segments[0]));
}

/**
 * First non-empty field from an index item, trying each name in order.
 * @param {ContentItem} item
 * @param {...string} names
 * @returns {string}
 */
function itemField(item, ...names) {
  return names.reduce((found, name) => found || item[name] || '', '');
}

/**
 * Newest publication date first; undated items sort last.
 * @param {ContentItem} a
 * @param {ContentItem} b
 * @returns {number}
 */
function compareNewestFirst(a, b) {
  const aDate = parseCardDate(itemField(a, 'publicationDate', 'date'));
  const bDate = parseCardDate(itemField(b, 'publicationDate', 'date'));
  if (aDate && bDate) return bDate - aDate;
  if (aDate) return -1;
  if (bDate) return 1;
  return 0;
}

/**
 * Whether an index row can appear in a grid at all.
 * @param {ContentItem} item
 * @param {string} [excludePath] Extra path to omit (the current page, in related grids)
 * @returns {boolean}
 */
function isListable(item, excludePath) {
  return !/noindex/i.test(String(item.robots || ''))
    && !isExcludedPath(item.path)
    && (!excludePath || normalizePath(item.path) !== normalizePath(excludePath));
}

/**
 * Filter, sort, and slice index rows for the authored config.
 * @param {ContentItem[]} data
 * @param {object} options
 * @param {string} [options.category]
 * @param {number} options.count
 * @param {string} [options.excludePath] Extra path to omit (the current page, in auto modes)
 * @returns {ContentItem[]}
 */
function selectItems(data, {
  category, count, excludePath,
}) {
  return data
    .filter((item) => isListable(item, excludePath) && matchesCategory(item, category))
    .sort(compareNewestFirst)
    .slice(0, count);
}

const SITE_REPO = 'adobe-labs-website';
const SITE_OWNER = 'adobe';
const PRODUCTION_HOST = 'labs.adobe.com';
const AEM_HOST_PATTERN = new RegExp(`^[a-z0-9-]+--${SITE_REPO}--${SITE_OWNER}\\.aem\\.(page|live)$`);

/**
 * @param {string} hostname
 * @returns {boolean}
 */
function isDaHost(hostname) {
  return hostname === 'da.live' || hostname.endsWith('.da.live');
}

/**
 * Whether a related-reading link points at this site: same origin,
 * labs.adobe.com, this repo's aem.page/aem.live hosts, or this repo in DA.
 * @param {URL} url
 * @returns {boolean}
 */
function isApprovedOrigin(url) {
  if (url.origin === window.location.origin) return true;
  if (!['https:', 'http:'].includes(url.protocol)) return false;
  const host = url.hostname.toLowerCase();
  if (host === PRODUCTION_HOST || AEM_HOST_PATTERN.test(host)) return true;
  if (isDaHost(host)) {
    const [owner, repo] = url.hash.replace(/^#/, '').split('/').filter(Boolean);
    return owner === SITE_OWNER && repo === SITE_REPO;
  }
  return false;
}

/**
 * Site path from an authored link: a site URL, a bare or relative path,
 * or a DA editor URL (`https://da.live/edit#/{owner}/{repo}/path`).
 * @param {string} [value]
 * @returns {string} Normalized path, or '' when unparseable
 */
function toPagePath(value, { strict = false } = {}) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw, `${window.location.origin}/`);
  } catch {
    return '';
  }
  if (strict && !isApprovedOrigin(url)) return '';
  let path = url.pathname;
  if (isDaHost(url.hostname)) {
    // The DA path lives in the hash, prefixed with owner and repo.
    const segments = url.hash.replace(/^#/, '').split('/').filter(Boolean);
    path = `/${segments.slice(2).join('/')}`;
  }
  return normalizePath(path.replace(/\.(plain\.)?html$/, ''));
}

/**
 * Paths from comma- or whitespace-separated links, in authored order.
 * @param {string} text
 * @param {{ strict?: boolean }} [options] See {@link toPagePath}
 * @returns {string[]}
 */
function toPagePaths(text, options) {
  return text
    .split(/[\s,]+/)
    .map((token) => toPagePath(token, options))
    .filter((path) => path && path !== '/');
}

/**
 * Paths from the page's `Related Articles` metadata, in authored order.
 * @param {{ strict?: boolean }} [options] See {@link toPagePath}
 * @returns {string[]}
 */
function getRelatedArticlePaths(options) {
  return toPagePaths(getMetadata('related-articles'), options);
}

/**
 * Paths from the block's `Articles` row, in authored order.
 * A link counts by its href, not its text; plain-text paths work too.
 * @param {Element} block
 * @param {{ strict?: boolean }} [options] See {@link toPagePath}
 * @returns {string[]|null} null when the row is missing or blank; empty when
 *   it has content but nothing parses as an article path
 */
function takeArticlePaths(block, options) {
  const cell = takeConfigCell(block, 'articles');
  if (!cell) return null;
  const tokens = [];
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) tokens.push(node.textContent);
    else if (node.tagName === 'A') tokens.push(node.getAttribute('href') || '');
    else node.childNodes.forEach(walk);
  };
  walk(cell);
  // Joining with a space keeps list items and paragraphs apart.
  const text = tokens.join(' ');
  return text.trim() ? toPagePaths(text, options) : null;
}

/**
 * Index rows for the given paths, in that order. Skips duplicates, paths
 * missing from the index, and the same rows {@link selectItems} skips.
 * @param {ContentItem[]} data
 * @param {string[]} paths
 * @param {object} options
 * @param {number} options.count
 * @param {string} [options.excludePath]
 * @returns {ContentItem[]}
 */
function selectPinnedItems(data, paths, { count, excludePath }) {
  const byPath = new Map(data
    .filter((item) => isListable(item, excludePath))
    .map((item) => [normalizePath(item.path), item]));
  return [...new Set(paths)]
    .map((path) => byPath.get(path))
    .filter(Boolean)
    .slice(0, count);
}

/**
 * Where a grid's cards come from.
 * @typedef {object} GridSource
 * @property {boolean} isRelated Whether this is a related content grid
 * @property {object} [section] Content type the grid belongs to
 * @property {string} endpoint Index to fetch
 * @property {string} [category]
 * @property {string} excludePath Path to omit, or ''
 * @property {string[]|null} pinnedPaths Paths the author chose; null for automatic results
 * @property {boolean} [readingOnly] Related reading: only listed picks, no fallback
 */

/**
 * Read a grid's source from its config, or from the current page in related mode.
 * @param {object} config Block config from {@link readBlockConfig}
 * @param {string[]|null} articlePaths Paths from the block's `Articles` row
 * @param {boolean} [relatedReading] Whether the block has the `related-reading` variant
 * @returns {GridSource}
 */
function getGridSource(config, articlePaths, relatedReading = false) {
  const { allContent } = dataStore.commonEndpoints;
  const endpointFor = (section) => (section ? dataStore.commonEndpoints[section.slug] : allContent);

  if (relatedReading) {
    const currentPath = window.location.pathname;
    return {
      isRelated: true,
      section: getSectionFromPath(currentPath),
      endpoint: allContent,
      category: '',
      excludePath: currentPath,
      // Only editor-listed picks; never a category or content-type fallback.
      pinnedPaths: articlePaths || getRelatedArticlePaths({ strict: true }),
      readingOnly: true,
    };
  }

  if (!/^(true|yes|1)$/i.test(String(config['related-content'] || '').trim())) {
    const section = getSection(config['content-type']);
    return {
      isRelated: false,
      section,
      endpoint: articlePaths ? allContent : endpointFor(section),
      category: config.category,
      excludePath: '',
      pinnedPaths: articlePaths,
    };
  }

  const currentPath = window.location.pathname;
  const section = getSectionFromPath(currentPath);
  const relatedPaths = getRelatedArticlePaths();
  const pinnedPaths = relatedPaths.length ? relatedPaths : null;
  return {
    isRelated: true,
    section,
    // Picks can be any content type, so they resolve against the all-content index.
    endpoint: pinnedPaths ? allContent : endpointFor(section),
    category: getMetadata('category'),
    excludePath: currentPath,
    pinnedPaths,
  };
}

/**
 * Index rows a grid should show.
 * @param {ContentItem[]} data
 * @param {GridSource} source
 * @param {number} count
 * @returns {ContentItem[]}
 */
function selectGridItems(data, {
  isRelated, category, excludePath, pinnedPaths,
}, count) {
  if (pinnedPaths) return selectPinnedItems(data, pinnedPaths, { count, excludePath });

  const items = selectItems(data, { category, count, excludePath });
  if (items.length || !isRelated || !category) return items;
  // A related grid with no category match widens to its whole content type.
  return selectItems(data, { category: '', count, excludePath });
}

/**
 * Whether any related pick is from another content type than the current page,
 * in which case the cards need labels to tell them apart. Other grids leave
 * labels to `show-content-type`.
 * @param {ContentItem[]} items
 * @param {GridSource} source
 * @returns {boolean}
 */
function picksNeedContentType(items, { isRelated, section, pinnedPaths }) {
  return isRelated
    && pinnedPaths !== null
    && items.some((item) => getSectionFromPath(item.path)?.slug !== section?.slug);
}

/**
 * Whether an index row should render as a video card.
 * Prefers an explicit isVideo flag, then contentType, then the /sneaks/ folder.
 * @param {ContentItem} item
 * @returns {boolean}
 */
function isVideoItem(item) {
  const names = ['isVideo', 'isvideo', 'is-video'];
  // Missing isVideo falls through to contentType / Sneaks; an explicit empty or false must not.
  const name = names.find((key) => Object.prototype.hasOwnProperty.call(item, key) && item[key] !== '');
  if (name) {
    const value = item[name];
    return value === true || /^(true|yes|1)$/i.test(String(value || '').trim());
  }
  const contentType = String(itemField(item, 'contentType', 'content-type')).trim().toLowerCase();
  return contentType === 'video' || getSectionFromPath(item.path)?.slug === 'sneaks';
}

/**
 * Grid-item aspect class from the index `imageAspect` value.
 * Accepts `1:1`, `4:5`, `3:2`, `2:3` (separators `:`, `/`, or `-`, optional `aspect-` prefix).
 * Missing or unknown values default to 1:1.
 * @param {string} [value]
 * @returns {string}
 */
function toAspectClass(value) {
  const slug = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^aspect-/, '')
    .replace(/[^0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const className = `aspect-${slug}`;
  return ASPECT_CLASSES.has(className) ? className : DEFAULT_ASPECT_CLASS;
}

/**
 * Build a grid-item card from an index row.
 * @param {ContentItem} entry
 * @param {object} [options]
 * @param {boolean} [options.subheadDescription] Use description instead of the date subhead
 * @param {boolean} [options.showContentType] Include the content-type (section) label
 *   (off by default)
 * @param {string} [options.contentTypeLabel] Label to show instead of the section label
 * @returns {HTMLDivElement}
 */
function createGridItem(entry, { subheadDescription, showContentType, contentTypeLabel } = {}) {
  const section = getSectionFromPath(entry.path);
  const title = itemField(entry, 'title');
  const publicationDate = itemField(entry, 'publicationDate', 'date');
  const description = itemField(entry, 'description');
  const subhead = subheadDescription
    ? description
    : (formatCardDate(publicationDate) || description);

  const gridItem = buildGridItem({
    title,
    href: itemField(entry, 'path'),
    subhead,
    contentType: contentTypeLabel ?? (showContentType && section ? section.label : ''),
    imageUrl: itemField(entry, 'image'),
    imageAlt: title ? '' : (description || 'Article'),
    isVideo: isVideoItem(entry),
  });
  gridItem.classList.add(toAspectClass(itemField(entry, 'imageAspect', 'image-aspect', 'imageaspect')));
  return gridItem;
}

/**
 * Show or hide the block's section wrapper.
 * @param {Element} block
 * @param {boolean} hidden
 */
function setWrapperHidden(block, hidden) {
  if (block.parentElement) block.parentElement.hidden = hidden;
}

/**
 * Whether this browser can run the scroll-linked stagger.
 * A missing `entry` range means a partial implementation, so that stays off too.
 * @returns {boolean}
 */
function viewTimelineSupported() {
  return typeof CSS !== 'undefined'
    && typeof CSS.supports === 'function'
    && CSS.supports(VIEW_TIMELINE_SUPPORT);
}

/**
 * Travel step for a column, matching adobe.com left-to-right stagger.
 * @param {number} colIndex
 * @returns {number}
 */
function staggerColumnIndex(colIndex) {
  if (colIndex < STAGGER_COL_INDEX.length) return STAGGER_COL_INDEX[colIndex];
  const last = STAGGER_COL_INDEX[STAGGER_COL_INDEX.length - 1];
  return last + ((colIndex - (STAGGER_COL_INDEX.length - 1)) * 2.25);
}

/**
 * Visual rows from the current wrap. Column count comes from the container,
 * so a row is every card that shares a top. A list with no layout box yet
 * is one row in DOM order.
 * @param {Element[]} items
 * @returns {Element[][]}
 */
function cardRows(items) {
  const unlaid = items.every((item) => {
    const rect = item.getBoundingClientRect();
    return rect.width === 0 && rect.height === 0;
  });
  if (unlaid) return [items];

  /** @type {{ top: number, items: Element[] }[]} */
  const rows = [];
  items.forEach((item) => {
    // offsetTop ignores the stagger transform, so a card already moving
    // stays in the row it was laid out in.
    const { offsetTop: top } = item;
    const row = rows.find((entry) => Math.abs(entry.top - top) <= ROW_TOP_TOLERANCE_PX);
    if (row) row.items.push(item);
    else rows.push({ top, items: [item] });
  });
  return rows.map((row) => row.items);
}

/** Opt-in for the scroll-linked stagger. Only the first in-view row stays without it. */
const STAGGER_ITEM_CLASS = 'content-grid__item--stagger';

/**
 * Write each card's column step. The view timeline in CSS turns that step
 * into a scroll-linked translate across the card's entry.
 * @param {Element} list
 * @returns {Element[][]}
 */
function assignStagger(list) {
  const rows = cardRows([...list.children]);
  rows.forEach((row) => {
    row.forEach((item, colIndex) => {
      item.style.setProperty('--content-grid-stagger-index', String(staggerColumnIndex(colIndex)));
    });
  });
  return rows;
}

/**
 * Vertical shift already applied, so a row check uses the layout edge.
 * @param {Element} item
 * @returns {number}
 */
function translateY(item) {
  const { transform } = getComputedStyle(item);
  if (!transform || transform === 'none' || typeof DOMMatrix === 'undefined') return 0;
  return new DOMMatrix(transform).m42 || 0;
}

/**
 * The section after a full-screen hero is pushed down during the intro.
 * @returns {Element|null}
 */
function parkedSection() {
  const hero = document.querySelector('.hero-full-screen')?.closest('.hero-container');
  const next = hero?.nextElementSibling;
  if (!next?.classList.contains('section')) return null;
  return next;
}

/**
 * Resolve a CSS length against an element that inherits the section's variables.
 * @param {Element} el
 * @param {string} value
 * @returns {number}
 */
function cssPx(el, value) {
  const raw = value.trim();
  if (!raw) return 0;
  if (/^-?[\d.]+px$/.test(raw)) return parseFloat(raw);
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;margin-top:0';
  probe.style.marginTop = raw;
  el.append(probe);
  const px = parseFloat(getComputedStyle(probe).marginTop) || 0;
  probe.remove();
  return px;
}

/**
 * How far the intro still holds the page below its resting position.
 * `null` means the parked margin is not measurable yet.
 * @returns {number|null}
 */
function restingShift() {
  if (!document.documentElement.classList.contains('hero-intro')) return 0;
  const section = parkedSection();
  if (!section) return 0;
  const current = parseFloat(getComputedStyle(section).marginTop) || 0;
  const rest = cssPx(section, getComputedStyle(section).getPropertyValue('--hero-margin-negative-offset'));
  const shift = current - rest;
  if (shift === 0 && !document.documentElement.classList.contains('hero-intro--body')) return null;
  return shift;
}

/**
 * Arm the stagger on every row except the first one that rests in the viewport.
 * Later rows keep animating, even when a tall screen also shows the second row.
 * The hero intro's parked margin is removed so the check uses the resting layout.
 * @param {Element} list
 * @param {number} shift
 * @returns {boolean} Whether the list had a layout box to measure
 */
function armOffscreenRows(list, shift) {
  const hasBox = [...list.children].some((item) => {
    const rect = item.getBoundingClientRect();
    return rect.width !== 0 || rect.height !== 0;
  });
  if (!hasBox) return false;
  const vh = window.innerHeight || document.documentElement.clientHeight;
  let held = false;
  assignStagger(list).forEach((row) => {
    const sample = row[0];
    const rect = sample.getBoundingClientRect();
    const travel = translateY(sample);
    const top = rect.top - travel - shift;
    const bottom = rect.bottom - travel - shift;
    const onScreen = bottom > 0 && top < vh;
    const holdStill = onScreen && !held;
    if (holdStill) held = true;
    row.forEach((item) => item.classList.toggle(STAGGER_ITEM_CLASS, !holdStill));
  });
  return true;
}

/**
 * Drop the stagger steps so a reduced-motion change leaves every card still.
 * @param {Element} list
 */
function clearStagger(list) {
  [...list.children].forEach((item) => {
    item.classList.remove(STAGGER_ITEM_CLASS);
    item.style.removeProperty('--content-grid-stagger-index');
  });
}

/**
 * Measure which row is already in the viewport, and stagger every row below it.
 * Column steps update when the grid wraps. After the page scrolls, the choice
 * of which row stays still is left as it was.
 * Scroll progress stays in CSS. Reduced motion, or no view timeline, leaves
 * the cards in place.
 * @param {Element} block
 */
function stageGridStagger(block) {
  const list = block.querySelector('.content-grid__list');
  if (!list?.children.length) return;

  const motion = window.matchMedia?.(REDUCED_MOTION_MQ);
  if (!motion || motion.matches || !viewTimelineSupported()) return;

  const watch = {};
  let frozen = false;
  let measured = false;

  function freezeAfterScroll() {
    if ((window.scrollY || 0) <= 0) return;
    frozen = true;
    window.removeEventListener('scroll', freezeAfterScroll);
  }

  function armWhenReady() {
    if (frozen) return;
    const shift = restingShift();
    if (shift == null) return;
    if (!armOffscreenRows(list, shift)) return;
    measured = true;
    watch.intro?.disconnect();
    if ((window.scrollY || 0) > 0) freezeAfterScroll();
  }

  const apply = () => {
    if (frozen) {
      assignStagger(list);
      return;
    }
    armWhenReady();
  };

  function stopForReducedMotion() {
    if (!motion.matches) return;
    watch.resize?.disconnect();
    watch.intro?.disconnect();
    motion.removeEventListener('change', stopForReducedMotion);
    window.removeEventListener('scroll', freezeAfterScroll);
    clearStagger(list);
  }

  motion.addEventListener('change', stopForReducedMotion);
  window.addEventListener('scroll', freezeAfterScroll, { passive: true });
  apply();

  if (!measured) {
    watch.intro = new MutationObserver(armWhenReady);
    watch.intro.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    requestAnimationFrame(() => requestAnimationFrame(armWhenReady));
  }

  if (typeof ResizeObserver !== 'function') return;
  watch.resize = new ResizeObserver(apply);
  watch.resize.observe(list);
}

/**
 * Hide the block and its section wrapper when the query returns no cards.
 * @param {Element} block
 */
function hideEmptyBlock(block) {
  block.replaceChildren();
  block.classList.remove('content-grid--has-intro');
  setWrapperHidden(block, true);
}

/**
 * Related links as a navigation landmark, named by the intro heading.
 * @param {Element} list
 * @param {Element|null} header
 * @returns {HTMLElement}
 */
function wrapInNav(list, header) {
  const nav = document.createElement('nav');
  nav.className = 'content-grid__nav';
  const heading = header?.querySelector('h1, h2, h3, h4, h5, h6');
  if (heading) {
    heading.id ||= unusedId('related-content-heading');
    nav.setAttribute('aria-labelledby', heading.id);
  } else {
    nav.setAttribute('aria-label', 'Related content');
  }
  nav.append(list);
  return nav;
}

/**
 * Replace the block with an optional intro header and a list of cards.
 * @param {Element} block
 * @param {Element[]} gridItems
 * @param {Element|null} header
 * @returns {Promise<void>}
 */
async function renderGrid(block, gridItems, header) {
  if (!gridItems.length) {
    hideEmptyBlock(block);
    return;
  }

  setWrapperHidden(block, false);

  const nodes = [];
  if (header) {
    block.classList.add('content-grid--has-intro');
    nodes.push(header);
  }

  const list = document.createElement('ul');
  list.className = 'content-grid__list';
  list.setAttribute('role', 'list');
  gridItems.forEach((gridItem) => {
    const item = document.createElement('li');
    item.className = 'content-grid__item';
    item.append(gridItem);
    list.append(item);
    decorateBlock(gridItem);
  });
  nodes.push(block.classList.contains('content-grid--related') ? wrapInNav(list, header) : list);

  block.replaceChildren(...nodes);
  stageGridStagger(block);
  await Promise.all(
    [...block.querySelectorAll('.grid-item')].map((gridItem) => loadBlock(gridItem)),
  );
}

/**
 * Fetch the grid's index, select its cards and render them (or hide the block).
 * @param {Element} block
 * @param {object} options
 * @param {GridSource} options.source
 * @param {number} options.count
 * @param {Element|null} options.intro
 * @param {boolean} options.subheadDescription
 * @returns {Promise<void>}
 */
async function fillGrid(block, {
  source, count, intro: authoredIntro, subheadDescription,
}) {
  let intro = authoredIntro;
  const { endpoint } = source;
  const payload = await dataStore.getData(endpoint);
  if (!payload) {
    // eslint-disable-next-line no-console
    console.error(`content-grid: failed to load ${endpoint}`);
    hideEmptyBlock(block);
    wireStackedGridPagers(block);
    return;
  }

  const data = Array.isArray(payload.data) ? payload.data : [];
  const items = selectGridItems(data, source, count);
  const showContentType = block.classList.contains('show-content-type')
    || picksNeedContentType(items, source);
  const typeNames = source.readingOnly ? items.map(readingTypeName) : null;
  if (typeNames?.length) intro = setIntroHeading(intro, readingHeadingText(typeNames));
  await renderGrid(
    block,
    items.map((entry, i) => createGridItem(entry, {
      subheadDescription,
      showContentType,
      contentTypeLabel: typeNames ? typeNames[i] : undefined,
    })),
    intro,
  );
  wireStackedGridPagers(block);
}

/**
 * Replace the authored config table with a list of grid-item cards
 * from the content-type's dataStore endpoint.
 *
 * A `Related content: true` row turns this into a "related content" grid
 * instead of an explicitly authored one: the content type is derived from
 * the current page's own URL section and the category from the current
 * page's `category` metadata, ignoring any authored Content Type / Category
 * rows. It also excludes the current page from its own results, and falls
 * back to any item in the same content type when the category match is
 * empty instead of coming up empty. Meant for a single shared placement
 * (e.g. the article pre-footer fragment) that renders differently per page
 * without being re-authored per page.
 *
 * A page can choose its own cards with `Related Articles` metadata (links,
 * any content type). The grid then shows only those, in authored order, and
 * hides itself when none of them resolve. Cards get content-type labels when
 * a pick is from another content type than the current page.
 *
 * Any other grid can choose its cards with an `Articles` row (links, any
 * content type). It then shows only those, in authored order, ignoring
 * Content Type and Category, and hides itself when none of them resolve.
 * A page's `Related Heading` metadata (often set per folder in bulk metadata)
 * replaces the text of the related grid's intro heading.
 *
 * The `related-reading` variant is a strict related grid for article ends:
 * it shows only the editor-listed picks (`Articles` row, else `Related
 * Articles` metadata), never a category or content-type fallback, and hides
 * itself when none resolve. Every card is labelled by its content type
 * (Articles, Experiments, Sneaks, Workflows) and the heading reads
 * "Related {Type}", or "Related reading" when types are mixed. Picks must
 * link to this site (same origin, labs.adobe.com, this repo's aem.page /
 * aem.live hosts or DA); other links are dropped. The section stays hidden
 * while the index loads, and decorate returns without waiting for it.
 * @param {Element} block The content-grid block element
 * @returns {Promise<void>}
 */
export default async function decorate(block) {
  const intro = takeIntro(block);
  const relatedReading = block.classList.contains(RELATED_READING_CLASS);
  const articlePaths = takeArticlePaths(block, { strict: relatedReading });

  const config = readBlockConfig(block);
  const source = getGridSource(config, articlePaths, relatedReading);
  const { isRelated, section, category } = source;
  const parsedCount = Number.parseInt(String(config.count || '').trim(), 10);
  const count = Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : DEFAULT_COUNT;
  const subheadDescription = block.classList.contains('subhead-description');

  block.classList.toggle('content-grid--related', isRelated);
  if (isRelated && !relatedReading) applyRelatedHeading(intro);
  // The shared pre-footer is authored once. The page path picks the
  // section surface; a research page also uses its category
  // (see `.section-rounded-related` in styles.css).
  if (isRelated && section) block.dataset.contentType = section.slug;
  else delete block.dataset.contentType;
  const slug = categorySlug(category);
  if (slug) block.dataset.category = slug;
  else delete block.dataset.category;
  block.replaceChildren();

  if (source.readingOnly && !source.pinnedPaths.length) {
    hideEmptyBlock(block);
    wireStackedGridPagers(block);
    return;
  }

  if (source.readingOnly) {
    // Strict related reading stays hidden until its picks resolve, and does
    // not hold up the page's block loading while the index is fetched.
    setWrapperHidden(block, true);
    fillGrid(block, {
      source, count, intro, subheadDescription,
    }).catch((error) => {
      // eslint-disable-next-line no-console
      console.error('content-grid: related reading failed', error);
      hideEmptyBlock(block);
    });
    return;
  }

  await fillGrid(block, {
    source, count, intro, subheadDescription,
  });
}
