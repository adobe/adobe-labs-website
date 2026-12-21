const MAX_NOTES = 3;
const FETCH_TIMEOUT_MS = 8000;
const CONTENT_TYPES = ['research', 'workflows', 'sneaks', 'playground'];
const APPROVED_STATUSES = ['approved', 'published', 'live'];
const LIST_LABELS = ['', 'Latest note', 'Two latest notes', 'Three latest notes'];

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Parses an authored or indexed date. Accepts ISO strings, readable dates with a
 * year, Unix seconds/milliseconds and spreadsheet serial days (EDS sheets).
 * @param {string|number} value
 * @returns {Date|null}
 */
export function parseNoteDate(value) {
  const text = clean(value);
  if (!text) return null;
  let date;
  if (/^\d+(\.\d+)?$/.test(text)) {
    const num = Number(text);
    if (num < 100000) date = new Date(Math.round((num - 25569) * 86400000));
    else if (num < 100000000000) date = new Date(num * 1000);
    else date = new Date(num);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    date = new Date(`${text}T00:00:00Z`);
  } else if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    // Keep the exact instant for sorting; offset-less timestamps are read as UTC
    // so neither sort nor display depends on the visitor's timezone.
    const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/i.test(text);
    date = new Date(hasOffset ? text : `${text}Z`);
  } else if (/\b\d{4}\b/.test(text)) {
    const local = new Date(text);
    date = Number.isNaN(local.getTime())
      ? local
      : new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
  } else {
    return null;
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatNoteDate(date) {
  const sameYear = date.getUTCFullYear() === new Date().getUTCFullYear();
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}

function contentTypeOf(meta) {
  const first = clean(meta.split('·')[0]).toLowerCase();
  return CONTENT_TYPES.find((type) => first === type) || '';
}

function isSafeHref(href) {
  if (!href) return false;
  try {
    const url = new URL(href, window.location.href);
    return ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
}

const isValidNote = (note) => Boolean(note?.title) && isSafeHref(note.href);

/**
 * Reads an authored note row: a metadata cell ("Playground · Community research"),
 * a date cell and a cell holding the linked title. Cells may be omitted or reordered.
 */
function readAuthoredNote(cells) {
  const linkCell = cells.find((cell) => cell.querySelector('a[href]'));
  const link = linkCell?.querySelector('a[href]');
  if (!link) return null;
  const rest = cells.filter((cell) => cell !== linkCell);
  const dateCell = rest.find((cell) => parseNoteDate(cell.textContent));
  const metaCell = rest.find((cell) => cell !== dateCell);
  return {
    title: clean(link.textContent),
    href: link.getAttribute('href'),
    meta: clean(metaCell?.textContent),
    date: dateCell ? parseNoteDate(dateCell.textContent) : null,
  };
}

function readConfig(block) {
  const config = {
    heading: null,
    source: '',
    seeAll: null,
    notes: [],
  };

  [...block.children].forEach((row) => {
    const cells = [...row.children].filter((cell) => clean(cell.textContent));
    if (!cells.length) return;

    const key = clean(cells[0].textContent).toLowerCase();
    if (cells.length > 1 && /^(source|index|feed)( url)?$/.test(key)) {
      const sourceLink = cells[1].querySelector('a[href]');
      config.source = clean(sourceLink?.getAttribute('href') || cells[1].textContent);
      return;
    }
    if (cells.length > 1 && /^see all( notes)?$/.test(key)) {
      const link = cells[1].querySelector('a[href]');
      if (link) config.seeAll = { href: link.getAttribute('href'), text: clean(link.textContent) };
      return;
    }

    if (!config.heading && row.querySelector('h1, h2, h3, h4, h5, h6')) {
      [config.heading] = cells;
      return;
    }

    const links = row.querySelectorAll('a[href]');
    if (cells.length === 1 && links.length === 1 && /\bsee all\b/i.test(links[0].textContent)) {
      config.seeAll = { href: links[0].getAttribute('href'), text: clean(links[0].textContent) };
      return;
    }

    const note = readAuthoredNote(cells);
    if (note) config.notes.push(note);
  });

  return config;
}

/** Same rule as content-grid's isListable: robots noindex rows never list. */
const isIndexable = (entry) => !/noindex/i.test(String(entry.robots || ''));

function noteFromIndex(entry) {
  if (!entry || typeof entry !== 'object' || !isIndexable(entry)) return null;
  const href = clean(entry.path || entry.url || entry.href);
  const title = clean(entry.title);
  if (!href || !title) return null;
  const status = clean(entry.status).toLowerCase();
  if (status && !APPROVED_STATUSES.includes(status)) return null;
  const date = parseNoteDate(entry.date ?? entry.publishedDate ?? entry.published);
  const type = clean(entry.contentType || entry.type);
  const topic = clean(entry.topic || entry.category);
  return {
    title,
    href,
    meta: [type, topic].filter(Boolean).join(' · '),
    date,
  };
}

/**
 * Fetches an EDS index ({ data: [...] }) or a plain array and returns the newest
 * approved, dated notes, newest first. Resolves to [] on any failure.
 * @param {string} source
 * @returns {Promise<Array>}
 */
export async function fetchNotes(source) {
  if (!source || typeof window.fetch !== 'function') return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await window.fetch(source, { signal: controller.signal });
    if (!resp?.ok) return [];
    const json = await resp.json();
    const rows = Array.isArray(json) ? json : json?.data;
    if (!Array.isArray(rows)) return [];
    return rows
      .map(noteFromIndex)
      .filter((note) => note?.date && isValidNote(note))
      .sort((a, b) => b.date - a.date)
      .slice(0, MAX_NOTES);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Newest first when every row is dated; otherwise keep authored order. */
function sortAuthored(notes) {
  const valid = notes.filter(isValidNote);
  const allDated = valid.every((note) => note.date);
  const sorted = allDated ? [...valid].sort((a, b) => b.date - a.date) : valid;
  return sorted.slice(0, MAX_NOTES);
}

function buildMeta(note) {
  const meta = document.createElement('div');
  meta.className = 'field-notes-digest__meta label';

  if (note.meta) {
    const kind = document.createElement('p');
    kind.className = 'field-notes-digest__kind';
    const type = contentTypeOf(note.meta);
    if (type) kind.classList.add(`field-notes-digest__kind--${type}`);
    kind.textContent = note.meta;
    meta.append(kind);
  }

  if (note.date) {
    const when = document.createElement('p');
    when.className = 'field-notes-digest__date';
    const time = document.createElement('time');
    time.dateTime = note.date.toISOString().slice(0, 10);
    time.textContent = formatNoteDate(note.date);
    when.append(time);
    meta.append(when);
  }

  return meta.childElementCount ? meta : null;
}

function buildItem(note, headingLevel) {
  const li = document.createElement('li');
  li.className = 'field-notes-digest__item';

  const meta = buildMeta(note);
  if (meta) li.append(meta);

  const heading = document.createElement(`h${headingLevel}`);
  heading.className = 'field-notes-digest__title heading-5';
  const link = document.createElement('a');
  link.className = 'field-notes-digest__link';
  link.href = note.href;
  link.textContent = note.title;
  heading.append(link);
  li.append(heading);

  return li;
}

function buildSeeAll(seeAll) {
  const link = document.createElement('a');
  link.className = 'field-notes-digest__all heading-6';
  link.href = seeAll.href;
  const text = document.createElement('span');
  text.className = 'field-notes-digest__all-text';
  text.textContent = seeAll.text || 'See all notes';
  const arrow = document.createElement('span');
  arrow.className = 'field-notes-digest__all-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '→';
  link.append(text, arrow);
  return link;
}

function setHidden(block, hidden) {
  const wrapper = block.parentElement?.classList.contains('field-notes-digest-wrapper')
    ? block.parentElement
    : block;
  wrapper.hidden = hidden;
}

function sameNote(item, note) {
  return item.dataset.title === note.title
    && item.dataset.meta === note.meta
    && item.dataset.date === (note.date ? note.date.toISOString() : '');
}

function createItem(note, headingLevel) {
  const item = buildItem(note, headingLevel);
  item.dataset.href = note.href;
  item.dataset.title = note.title;
  item.dataset.meta = note.meta;
  item.dataset.date = note.date ? note.date.toISOString() : '';
  return item;
}

/**
 * Reconciles list rows by URL so unchanged rows (and any focus inside them)
 * stay mounted. If the update would remove or move the focused row, it waits
 * until focus leaves the block.
 */
function render(block, state, notes) {
  const { list } = state;
  const current = [...list.children];
  const focusedItem = current.find((item) => item.contains(document.activeElement));

  if (focusedItem) {
    const nextIndex = notes.findIndex((note) => note.href === focusedItem.dataset.href);
    const nextNote = notes[nextIndex];
    const disturbs = nextIndex === -1
      || nextIndex !== current.indexOf(focusedItem)
      || !sameNote(focusedItem, nextNote);
    if (disturbs) {
      state.pending = notes;
      if (!state.onFocusOut) {
        state.onFocusOut = (event) => {
          if (block.contains(event.relatedTarget)) return;
          block.removeEventListener('focusout', state.onFocusOut);
          state.onFocusOut = null;
          const { pending } = state;
          state.pending = null;
          if (pending) render(block, state, pending);
        };
        block.addEventListener('focusout', state.onFocusOut);
      }
      return;
    }
  }

  const byHref = new Map(current.map((item) => [item.dataset.href, item]));
  const next = notes.map((note) => {
    const existing = byHref.get(note.href);
    if (existing && sameNote(existing, note)) {
      byHref.delete(note.href);
      return existing;
    }
    return createItem(note, state.itemLevel);
  });

  byHref.forEach((item) => item.remove());
  next.forEach((item, index) => {
    if (list.children[index] !== item) list.insertBefore(item, list.children[index] || null);
  });
  [...list.children].slice(next.length).forEach((item) => item.remove());

  list.setAttribute('aria-label', LIST_LABELS[notes.length] || '');
  setHidden(block, !notes.length);
}

/**
 * Renders authored rows immediately so section loading isn't blocked, then
 * reconciles in the index's newest notes when an optional Source resolves.
 */
function refreshFromSource(block, state, source) {
  if (!isSafeHref(source)) return;
  fetchNotes(source).then((indexed) => {
    if (indexed.length) render(block, state, indexed);
  });
}

export default function decorate(block) {
  const config = readConfig(block);
  const children = [];
  let itemLevel = 3;

  if (config.heading) {
    config.heading.className = 'field-notes-digest__heading';
    config.heading.querySelectorAll(':scope > p').forEach((p) => {
      p.classList.add('field-notes-digest__intro', 'body-md');
    });
    const authoredHeading = config.heading.querySelector('h1, h2, h3, h4, h5, h6');
    if (authoredHeading) itemLevel = Math.min(Number(authoredHeading.tagName.slice(1)) + 1, 6);
    children.push(config.heading);
  }

  const entries = document.createElement('div');
  entries.className = 'field-notes-digest__entries';
  const list = document.createElement('ol');
  list.className = 'field-notes-digest__items';
  // Safari drops list semantics when list-style is none.
  list.setAttribute('role', 'list');
  entries.append(list);
  // Built once; refreshes only touch list rows.
  if (config.seeAll && isSafeHref(config.seeAll.href)) entries.append(buildSeeAll(config.seeAll));
  children.push(entries);
  block.replaceChildren(...children);

  const state = {
    list, itemLevel, pending: null, onFocusOut: null,
  };
  render(block, state, sortAuthored(config.notes));
  refreshFromSource(block, state, config.source);
}
