import { toClassName } from '../../scripts/aem.js';

const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

/**
 * Which filters an author turned on with the `Filters` row.
 * @typedef {object} FilterOptions
 * @property {boolean} topic
 * @property {boolean} year
 * @property {string[]|null} topics Governed topic list from the `Topics` row, in order
 * @property {string} id URL namespace from the `Filter Id` row, or ''
 */

/**
 * One rendered card and the values it can be filtered by.
 * @typedef {object} FilterEntry
 * @property {HTMLElement} item The card's list item
 * @property {string[]} topics Topic keys (lowercase)
 * @property {string} year Four-digit year, or ''
 */

/**
 * Split a string, comma list, or array into trimmed, non-empty names.
 * @param {*} value
 * @returns {string[]}
 */
function splitNames(value) {
  let list = Array.isArray(value) ? value : [value];
  // Query indexes often serialise multi-value fields as a JSON array string.
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      // Not JSON; treat as a comma list.
    }
  }
  return list
    .flatMap((item) => String(item ?? '').split(','))
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Lowercase match key; "&" reads as "and", like category slugs.
 * @param {string} name
 * @returns {string}
 */
function topicKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s*&\s*/g, ' and ');
}

/**
 * URL-safe slug for a topic.
 * @param {string} name
 * @returns {string}
 */
export function topicSlug(name) {
  return toClassName(topicKey(name));
}

/**
 * Read the `Filters` and `Topics` row values. Filters stay off unless the
 * author names at least one of `Topic` or `Year`.
 * @param {string} filtersText
 * @param {string} [topicsText]
 * @param {string} [idText] Optional `Filter Id` row value
 * @returns {FilterOptions|null}
 */
export function parseFilterOptions(filtersText, topicsText = '', idText = '') {
  const wanted = splitNames(String(filtersText || '').replace(/\band\b|[\s/&+]+/gi, ','))
    .map((name) => name.toLowerCase().replace(/s$/, ''));
  const topic = wanted.includes('topic');
  const year = wanted.includes('year');
  if (!topic && !year) return null;
  const topics = splitNames(String(topicsText || '').split(/\n/));
  return {
    topic, year, topics: topics.length ? topics : null, id: toClassName(String(idText || '')),
  };
}

/**
 * Governed topic names for an index row, read only from its `topics` field.
 * Rows without topics create no options and match only All.
 * `All` is a sentinel, not a topic.
 * @param {object} item
 * @returns {string[]}
 */
function itemTopicNames(item) {
  return splitNames(item.topics).filter((name) => topicKey(name) !== 'all');
}

/**
 * Event year for an index row, read only from its `eventYear` field.
 * Rows without one match only All years.
 * @param {object} item
 * @returns {string}
 */
function itemYear(item) {
  const year = String(item.eventYear ?? '').trim();
  return /^\d{4}$/.test(year) ? year : '';
}

/**
 * Pair rendered cards with their topics and years, and list the topics and
 * years present in this grid.
 * @param {HTMLElement[]} listItems Card list items, in index-row order
 * @param {object[]} rows Index rows that produced the cards
 * @param {FilterOptions} options
 * @returns {{ entries: FilterEntry[], topics: {key: string, label: string}[], years: string[] }}
 */
export function buildFilterModel(listItems, rows, options) {
  const labels = new Map();
  const entries = listItems.map((item, i) => {
    const row = rows[i] || {};
    const names = itemTopicNames(row);
    names.forEach((name) => {
      if (!labels.has(topicKey(name))) labels.set(topicKey(name), name);
    });
    return { item, topics: names.map(topicKey), year: itemYear(row) };
  });

  let topics;
  if (options.topics) {
    // The authored list narrows and orders the governed index topics; only
    // topics present in this grid are offered.
    topics = options.topics
      .map((name) => ({ key: topicKey(name), label: name }))
      .filter(({ key }, i, all) => key !== 'all' && labels.has(key)
        && all.findIndex((other) => other.key === key) === i);
  } else {
    topics = [...labels].map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  const years = [...new Set(entries.map(({ year }) => year).filter(Boolean))]
    .sort((a, b) => b.localeCompare(a));

  return {
    entries,
    topics: options.topic ? topics : [],
    years: options.year ? years : [],
  };
}

/**
 * Whether a content grid shares the default `topic` / `year` parameters:
 * it uses filters without a `Filter Id`. Works before and after decoration.
 * @param {Element} grid
 * @returns {boolean}
 */
function usesDefaultParams(grid) {
  if (grid.dataset.filters !== undefined) return !grid.dataset.filterId;
  const labels = [...grid.children].map((row) => toClassName(row.children[0]?.textContent || ''));
  return labels.includes('filters') && !labels.includes('filter-id');
}

/**
 * Query parameter names for a grid's filter state. The `Filter Id` row sets
 * `<id>-topic` / `<id>-year`; otherwise the first filtered grid on the page
 * uses `topic` / `year` and later ones `topic-2` / `year-2`, and so on.
 * @param {Element} block
 * @param {string} id
 * @returns {{ topic: string, year: string }}
 */
export function filterParamNames(block, id) {
  if (id) return { topic: `${id}-topic`, year: `${id}-year` };
  const grids = [...document.querySelectorAll('.content-grid')]
    .filter((grid) => grid === block || usesDefaultParams(grid));
  const n = grids.indexOf(block) + 1;
  const suffix = n > 1 ? `-${n}` : '';
  return { topic: `topic${suffix}`, year: `year${suffix}` };
}

/**
 * A row of toggle buttons; exactly one is pressed.
 * @param {string} label Accessible group name
 * @param {string} kind `topic` or `year`
 * @param {{ value: string, label: string }[]} choices
 * @param {string} controls Id of the list the buttons filter
 * @returns {HTMLDivElement}
 */
function buildGroup(label, kind, choices, controls) {
  const group = document.createElement('div');
  group.className = `content-grid__filter-group content-grid__filter-group--${kind}`;
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  choices.forEach((choice) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'content-grid__filter-button';
    button.dataset.filter = kind;
    button.dataset.value = choice.value;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-controls', controls);
    button.textContent = choice.label;
    group.append(button);
  });
  return group;
}

/**
 * Add topic and year filters to a rendered grid.
 *
 * Topic and year combine with AND. Only values present in the grid are offered,
 * so a URL cannot reveal cards the grid did not already render. Each grid keeps
 * its selection in its own query parameters (see {@link filterParamNames}) with
 * `pushState`, so direct links, reloads, and Back/Forward restore it.
 * @param {object} params
 * @param {Element} params.block
 * @param {HTMLElement} params.list The card list
 * @param {HTMLElement[]} params.listItems
 * @param {object[]} params.rows Index rows for `listItems`, in the same order
 * @param {FilterOptions} params.options
 * @param {Element|null} params.intro Intro to place the controls in, when present
 * @returns {{ filters: HTMLElement, empty: HTMLElement }|null} null when there is
 *   nothing to filter by
 */
export function attachFilters({
  block, list, listItems, rows, options, intro,
}) {
  const { entries, topics, years } = buildFilterModel(listItems, rows, options);
  if (!topics.length && !years.length) return null;

  list.id ||= (() => {
    let id = 'content-grid-results';
    for (let n = 2; document.getElementById(id); n += 1) id = `content-grid-results-${n}`;
    return id;
  })();

  const filters = document.createElement('div');
  filters.className = 'content-grid__filters';
  const groups = [];
  if (topics.length) {
    groups.push(buildGroup('Filter by topic', 'topic', [
      { value: '', label: 'All' },
      ...topics.map(({ key, label }) => ({ value: key, label })),
    ], list.id));
  }
  if (years.length) {
    groups.push(buildGroup('Filter by year', 'year', [
      { value: '', label: 'All years' },
      ...years.map((year) => ({ value: year, label: year })),
    ], list.id));
  }
  filters.append(...groups);

  const status = document.createElement('p');
  status.className = 'content-grid__filter-status visually-hidden';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  filters.append(status);

  const empty = document.createElement('div');
  empty.className = 'content-grid__empty';
  empty.hidden = true;
  const message = document.createElement('p');
  message.className = 'content-grid__empty-message';
  message.textContent = 'No results match these filters.';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'content-grid__filter-reset button button--outline';
  reset.textContent = 'Show all';
  empty.append(message, reset);

  const params = filterParamNames(block, options.id);

  const topicKeys = new Set(topics.map(({ key }) => key));
  // Topics whose names slug alike (`AI / Design`, `AI + Design`) get
  // `-2`, `-3`… in display order, so each URL value restores one topic.
  const keyToSlug = new Map();
  const slugToKey = new Map();
  topics.forEach(({ key }) => {
    const base = topicSlug(key) || 'topic';
    let slug = base;
    for (let n = 2; slugToKey.has(slug); n += 1) slug = `${base}-${n}`;
    keyToSlug.set(key, slug);
    slugToKey.set(slug, key);
  });
  const yearSet = new Set(years);
  const state = { topic: '', year: '' };

  const readUrl = () => {
    const search = new URLSearchParams(window.location.search);
    const topic = slugToKey.get(String(search.get(params.topic) || '').toLowerCase()) || '';
    const year = String(search.get(params.year) || '');
    return { topic, year: yearSet.has(year) ? year : '' };
  };

  const writeUrl = () => {
    const url = new URL(window.location.href);
    if (state.topic) url.searchParams.set(params.topic, keyToSlug.get(state.topic));
    else url.searchParams.delete(params.topic);
    if (state.year) url.searchParams.set(params.year, state.year);
    else url.searchParams.delete(params.year);
    if (url.href === window.location.href) return;
    try {
      window.history.pushState({ contentGridFilters: { ...state } }, '', url);
    } catch {
      // History can be unavailable (sandboxed frames); filtering still works.
    }
  };

  const labelFor = (key) => topics.find((topic) => topic.key === key)?.label || key;

  const announce = (shown) => {
    if (!shown) {
      status.textContent = 'No results match these filters. Change your filters or choose Show all.';
      return;
    }
    const noun = shown === 1 ? 'result' : 'results';
    const parts = [state.topic && labelFor(state.topic), state.year].filter(Boolean);
    status.textContent = parts.length
      ? `Showing ${shown} ${noun} for ${parts.join(', ')}.`
      : `Showing all ${shown} ${noun}.`;
  };

  const apply = ({ speak = false } = {}) => {
    let shown = 0;
    entries.forEach(({ item, topics: itemTopics, year }) => {
      const match = (!state.topic || itemTopics.includes(state.topic))
        && (!state.year || year === state.year);
      item.hidden = !match;
      if (match) shown += 1;
    });
    filters.querySelectorAll('.content-grid__filter-button').forEach((button) => {
      const current = state[button.dataset.filter];
      button.setAttribute('aria-pressed', String(button.dataset.value === current));
    });
    list.hidden = shown === 0;
    empty.hidden = shown > 0;
    block.classList.toggle('content-grid--filtered-empty', shown === 0);
    if (speak) announce(shown);
  };

  const select = (kind, value) => {
    state[kind] = value;
    writeUrl();
    apply({ speak: true });
  };

  filters.addEventListener('click', (event) => {
    const button = event.target.closest('.content-grid__filter-button');
    if (!button || !filters.contains(button)) return;
    select(button.dataset.filter, button.dataset.value);
  });

  // Arrow keys move focus within a row; Enter or Space selects (native button).
  filters.addEventListener('keydown', (event) => {
    if (!NAV_KEYS.includes(event.key)) return;
    const button = event.target.closest('.content-grid__filter-button');
    if (!button) return;
    const buttons = [...button.parentElement.querySelectorAll('.content-grid__filter-button')];
    const index = buttons.indexOf(button);
    const [first] = buttons;
    const last = buttons[buttons.length - 1];
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    let next = buttons[(index + step + buttons.length) % buttons.length];
    if (event.key === 'Home') next = first;
    if (event.key === 'End') next = last;
    event.preventDefault();
    next.focus();
  });

  reset.addEventListener('click', () => {
    state.topic = '';
    state.year = '';
    writeUrl();
    apply({ speak: true });
    filters.querySelector('.content-grid__filter-button')?.focus();
  });

  window.addEventListener('popstate', () => {
    if (!block.isConnected) return;
    const next = readUrl();
    if (next.topic === state.topic && next.year === state.year) return;
    Object.assign(state, next);
    apply({ speak: true });
  });
  Object.assign(state, readUrl());
  // Unknown or unpublished values in the URL fall back to All.
  if (!topicKeys.has(state.topic)) state.topic = '';

  if (intro) intro.append(filters);
  else block.prepend(filters);
  list.after(empty);
  block.classList.add('content-grid--filterable');
  apply();
  return { filters, empty };
}
