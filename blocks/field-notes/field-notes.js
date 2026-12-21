import { getCellText, parseCardDate } from '../../scripts/utils/utils.js';

const DEFAULT_CATEGORIES = [
  { kind: 'research', label: 'Research' },
  { kind: 'playground', label: 'Playground' },
];

const ICON_PATH = 'M10 3.5v13M3.5 10h13';

function slugify(value) {
  return String(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function getLang() {
  return document.documentElement.lang || 'en-US';
}

/** The same plus icon as the FAQ; CSS rotates it 45° into an × when open. */
function createIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'field-notes__icon');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATH);
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('fill', 'none');
  svg.append(path);
  return svg;
}

/**
 * "Playground · Community research" → { kind: 'playground', category: 'Playground' }
 * @param {string} text
 */
function parseKind(text) {
  const [category] = text.split(/\s*[\u00b7|\u2022]\s*|\s+[-\u2013\u2014]\s+/);
  const label = category.trim();
  return { kind: slugify(label), category: label };
}

/**
 * Reads one authored row: Date | Kind | Title + summary | Full note | Link.
 * @param {Element} row
 * @param {number} index Authored order, used to keep the sort stable
 */
function readNote(row, index) {
  const [dateCell, kindCell, copyCell, bodyCell, linkCell] = row.children;
  if (!getCellText(copyCell)) return null;

  const heading = copyCell.querySelector('h1, h2, h3, h4, h5, h6');
  const titleSource = heading ?? copyCell.querySelector('p');
  const title = titleSource?.textContent.trim();
  if (!title) return null;

  const dateText = getCellText(dateCell);
  const kindText = getCellText(kindCell);
  const hasBody = getCellText(bodyCell) || bodyCell?.querySelector('picture, img, video, table');

  return {
    index,
    authoredId: heading?.id?.trim() || '',
    id: heading?.id?.trim() || slugify(title) || `note-${index + 1}`,
    title,
    titleSource,
    date: parseCardDate(dateText),
    dateText,
    kindText,
    ...(kindText ? parseKind(kindText) : { kind: '', category: '' }),
    copyCell,
    bodyCell: hasBody ? bodyCell : null,
    link: linkCell?.querySelector('a[href]') ?? null,
  };
}

/** Newest first; undated notes and ties keep their authored order. */
function sortNotes(notes) {
  const dated = notes
    .filter((n) => n.date)
    .sort((a, b) => (b.date - a.date) || (a.index - b.index));
  return [...dated, ...notes.filter((n) => !n.date)];
}

function monthKey(note) {
  return note.date ? `${note.date.getFullYear()}-${note.date.getMonth()}` : 'undated';
}

function uniqueId(base, usedIds) {
  let id = base;
  let n = 2;
  while (usedIds.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  usedIds.add(id);
  return id;
}

function buildMonth(note, usedIds) {
  const section = el('section', 'field-notes__month');
  const heading = el('h3', 'field-notes__month-title');
  if (note.date) {
    const month = note.date.toLocaleString(getLang(), { month: 'long' });
    const year = note.date.getFullYear();
    heading.append(month, ' ', el('span', 'field-notes__month-year', String(year)));
    heading.id = uniqueId(`field-notes-${slugify(month)}-${year}`, usedIds);
  } else {
    heading.textContent = 'Earlier';
    heading.id = uniqueId('field-notes-earlier', usedIds);
  }
  section.setAttribute('aria-labelledby', heading.id);

  const list = el('ol', 'field-notes__notes');
  list.setAttribute('role', 'list');
  section.append(heading, list);
  return { section, list };
}

function buildToggle(note) {
  const details = el('details', 'field-notes__more');
  const summary = el('summary', 'field-notes__toggle');
  summary.append(
    el('span', 'field-notes__toggle-closed', 'Read full note'),
    el('span', 'field-notes__toggle-open', 'Hide full note'),
    el('span', 'visually-hidden', `: ${note.title}`),
    createIcon(),
  );

  const body = el('div', 'field-notes__body');
  body.append(...note.bodyCell.childNodes);
  // Note titles are h4, so authored subheads become h5 to keep the outline intact.
  body.querySelectorAll('h1, h2, h3, h4').forEach((h) => {
    const h5 = el('h5');
    if (h.id) h5.id = h.id;
    h5.append(...h.childNodes);
    h.replaceWith(h5);
  });

  details.append(summary, body);
  return details;
}

function buildNote(note, usedIds) {
  const { id } = note;

  const item = el('li', 'field-notes__item');
  item.dataset.kind = note.kind;

  const article = el('article', 'field-notes__note');
  article.id = id;

  const when = el('div', 'field-notes__when');
  if (note.date) {
    const time = el('time');
    const y = note.date.getFullYear();
    const m = String(note.date.getMonth() + 1).padStart(2, '0');
    const d = String(note.date.getDate()).padStart(2, '0');
    time.dateTime = `${y}-${m}-${d}`;
    time.textContent = note.date.toLocaleString(getLang(), { month: 'short', day: 'numeric' });
    when.append(time);
  } else if (note.dateText) {
    when.textContent = note.dateText;
  }

  const copy = el('div', 'field-notes__copy');

  if (note.kindText) {
    const kind = el('p', 'field-notes__kind', note.kindText);
    if (note.kind) kind.classList.add(`field-notes__kind--${note.kind}`);
    copy.append(kind);
  }

  const title = el('h4', 'field-notes__title');
  title.id = uniqueId(`${id}-title`, usedIds);
  title.tabIndex = -1;
  title.append(...note.titleSource.childNodes);
  article.setAttribute('aria-labelledby', title.id);
  copy.append(title);

  [...note.copyCell.children].forEach((child) => {
    if (child === note.titleSource) return;
    if (child.matches('p') && !child.querySelector('picture, img, video')) {
      child.classList.add('field-notes__summary');
    } else {
      child.classList.add('field-notes__media');
    }
    copy.append(child);
  });

  if (note.bodyCell) copy.append(buildToggle(note));

  if (note.link) {
    note.link.className = 'field-notes__link';
    copy.append(note.link);
  }

  article.append(when, copy);
  item.append(article);
  return item;
}

function buildFilters(categories, blockId) {
  const nav = el('div', 'page-header__jump field-notes__filters');
  nav.setAttribute('role', 'group');
  const label = el('p', 'page-header__jump-label field-notes__filter-label heading-6', 'Filter by:');
  label.id = `${blockId}-filter-label`;
  nav.setAttribute('aria-labelledby', label.id);

  const list = el('ul', 'page-header__jump-list field-notes__filter-list heading-6');
  list.setAttribute('role', 'list');
  const buttons = [{ kind: 'all', label: 'All' }, ...categories].map(({ kind, label: text }) => {
    const li = el('li', 'field-notes__filter-item');
    const button = el('button', 'field-notes__filter', text);
    button.type = 'button';
    button.dataset.kind = kind;
    button.setAttribute('aria-pressed', String(kind === 'all'));
    li.append(button);
    list.append(li);
    return button;
  });
  nav.append(label, list);
  return { nav, buttons };
}

/**
 * Places the filters in the right gutter of the nearest preceding page-header,
 * but only when that slot is empty (no jump links or caption authored).
 * Otherwise the header is left untouched and the filters sit at the top of
 * the feed, beside "Latest notes".
 */
function mountFilters(block, nav, headingRow) {
  const root = block.closest('main') ?? block.ownerDocument;
  const header = [...root.querySelectorAll('.page-header')]
    // eslint-disable-next-line no-bitwise
    .filter((h) => h.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING)
    .at(-1);
  const row = header?.querySelector(':scope > .page-header__row');
  const occupied = row?.querySelector(':scope > .page-header__aside, :scope > .page-header__jump');
  if (!header || occupied) {
    headingRow.append(nav);
    return;
  }
  header.classList.add('page-header--field-notes');
  if (row) {
    row.append(nav);
  } else {
    const newRow = el('div', 'page-header__row');
    newRow.append(nav);
    header.append(newRow);
  }
}

function revealNote(block, showNotes, hash) {
  let id = '';
  try {
    id = decodeURIComponent(hash.slice(1));
  } catch {
    return;
  }
  if (!id || !block.isConnected) return;
  const article = [...block.querySelectorAll('.field-notes__note')].find((a) => a.id === id);
  if (!article) return;
  if (article.closest('.field-notes__item').hidden) showNotes('all', false);
  const details = article.querySelector('.field-notes__more');
  if (details) details.open = true;
  requestAnimationFrame(() => {
    article.scrollIntoView({ block: 'start' });
    article.querySelector('.field-notes__title')?.focus({ preventScroll: true });
  });
}

// A link to the fragment already in the URL fires no hashchange, so a note hidden
// by a filter would stay hidden; reveal it on click instead.
function isSameFragmentClick(event) {
  if (event.defaultPrevented || event.button !== 0
    || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const link = event.target.closest?.('a[href*="#"]');
  if (!link || (link.target && link.target !== '_self')) return false;
  const { location } = window;
  return link.hash.length > 1 && link.hash === location.hash
    && link.origin === location.origin && link.pathname === location.pathname;
}

/**
 * Decorates the Field Notes feed. Each authored row is one note:
 * Date | Kind ("Research · Roundtable notes") | Title + summary (+ media) | Full note | Link.
 *
 * @param {Element} block
 */
export default function decorate(block) {
  const notes = sortNotes([...block.children].map(readNote).filter(Boolean));

  const blockId = `field-notes-${document.querySelectorAll('.field-notes__feed').length + 1}`;
  const usedIds = new Set([...document.querySelectorAll('[id]')]
    .filter((n) => !block.contains(n))
    .map((n) => n.id));

  const categories = [...DEFAULT_CATEGORIES];
  notes.forEach(({ kind, category }) => {
    if (kind && !categories.some((c) => c.kind === kind)) {
      categories.push({ kind, label: category });
    }
  });

  const feed = el('section', 'field-notes__feed');
  const headingRow = el('div', 'field-notes__heading');
  const latest = el('h2', 'field-notes__latest visually-hidden', 'Latest notes');
  latest.id = `${blockId}-latest`;
  feed.setAttribute('aria-labelledby', latest.id);
  headingRow.append(latest);

  const status = el('p', 'field-notes__status visually-hidden');
  status.setAttribute('role', 'status');
  const empty = el('p', 'field-notes__empty');
  empty.hidden = true;
  feed.append(headingRow, status, empty);

  // Authored ids are deep links that may already be shared, so reserve them all
  // before any generated slug can claim one.
  notes.filter((n) => n.authoredId).forEach((n) => { n.id = uniqueId(n.authoredId, usedIds); });
  notes.filter((n) => !n.authoredId).forEach((n) => { n.id = uniqueId(n.id, usedIds); });

  const months = [];
  notes.forEach((note) => {
    const key = monthKey(note);
    let month = months.at(-1);
    if (month?.key !== key) {
      month = { key, ...buildMonth(note, usedIds) };
      months.push(month);
      feed.append(month.section);
    }
    month.list.append(buildNote(note, usedIds));
  });

  const { nav, buttons } = buildFilters(categories, blockId);
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function showNotes(kind, animate) {
    let count = 0;
    months.forEach(({ section }) => {
      let first = true;
      section.querySelectorAll('.field-notes__item').forEach((item) => {
        item.hidden = kind !== 'all' && item.dataset.kind !== kind;
        item.classList.toggle('field-notes__item--first', first && !item.hidden);
        item.classList.remove('field-notes__item--entering');
        if (item.hidden) return;
        if (animate && !reduceMotion()) {
          // Force a reflow so the entry animation restarts on every filter change.
          item.getBoundingClientRect();
          item.style.setProperty('--field-notes-index', Math.min(count, 6));
          item.classList.add('field-notes__item--entering');
        }
        count += 1;
        first = false;
      });
      section.hidden = first;
    });

    buttons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
    });
    const active = buttons.find((button) => button.dataset.kind === kind);
    const label = kind === 'all' ? '' : `${active.textContent} `;
    latest.textContent = `Latest ${label}notes`;
    status.textContent = `${count} ${label}${count === 1 ? 'note' : 'notes'} shown.`;
    empty.hidden = count > 0;
    empty.textContent = count ? '' : `No ${label}notes yet. Check back soon.`;
  }

  buttons.forEach((button) => {
    button.addEventListener('click', () => showNotes(button.dataset.kind, true));
  });

  block.replaceChildren(feed);
  mountFilters(block, nav, headingRow);
  showNotes('all', false);
  // Only announce counts after a visitor filters, not on page load.
  status.textContent = '';

  revealNote(block, showNotes, window.location.hash);
  window.addEventListener('hashchange', () => revealNote(block, showNotes, window.location.hash));
  document.addEventListener('click', (event) => {
    if (isSameFragmentClick(event)) revealNote(block, showNotes, window.location.hash);
  });
}
