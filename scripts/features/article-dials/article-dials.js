/**
 * Article meta design dials: a floating panel for design exploration that
 * changes what the article meta rows (top and bottom) show, live, on any
 * article page. Nothing is saved to content.
 *
 * Turn on with `?dials` on an article URL. It stays on for the tab while you
 * browse other articles. Turn off with `?dials=off` or the panel's Close.
 *
 * Settings that are about design (what shows, byline label, order, button style)
 * persist across articles in localStorage. Settings that are content
 * (author names, download link) start from each page's metadata and are kept
 * per page path.
 */
import { buildAuthorByline, createMetaActionGroup } from '../../utils/utils.js';

export const ENABLED_KEY = 'article-dials-enabled';
const DESIGN_KEY = 'article-dials:design';
const PAGE_KEY_PREFIX = 'article-dials:page:';
const SAMPLE_DOWNLOAD = '/media/sample.pdf';

export const ACTIONS = [
  { id: 'copy-link', name: 'Copy URL' },
  { id: 'download', name: 'Download' },
  { id: 'feedback', name: 'Feedback' },
];

/** @returns {object} Default design settings, matching production. */
export function defaultDesign() {
  return {
    rows: { top: true, bottom: true },
    byline: { show: true, label: 'Words by:', photos: true },
    actions: Object.fromEntries(ACTIONS.map((action) => [
      action.id,
      // Download ships only when the page has `download-link` metadata.
      { show: action.id !== 'download' },
    ])),
    order: ACTIONS.map((action) => action.id),
    buttonStyle: 'icon-label',
    topActionsOnSmall: false,
  };
}

/**
 * Whether the dials should load on this visit. `?dials` turns them on for the
 * tab, `?dials=off` turns them off.
 *
 * @param {Location} [location]
 * @param {Storage} [storage]
 * @returns {boolean}
 */
export function isDialsEnabled(location = window.location, storage = window.sessionStorage) {
  try {
    const params = new URLSearchParams(location.search);
    if (params.has('dials')) {
      const value = (params.get('dials') || '').toLowerCase();
      if (['off', 'false', '0'].includes(value)) {
        storage.removeItem(ENABLED_KEY);
        return false;
      }
      storage.setItem(ENABLED_KEY, '1');
      return true;
    }
    return storage.getItem(ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function readJson(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function writeJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch { /* storage full or blocked: settings just won't persist */ }
}

/** Fills keys missing from a saved design (older saves) with defaults. */
function mergeDesign(saved) {
  const base = defaultDesign();
  if (!saved) return base;
  const order = Array.isArray(saved.order)
    ? saved.order.filter((id) => base.order.includes(id))
    : [];
  base.order.forEach((id) => { if (!order.includes(id)) order.push(id); });
  return {
    ...base,
    ...saved,
    rows: { ...base.rows, ...saved.rows },
    byline: { ...base.byline, ...saved.byline },
    actions: Object.fromEntries(ACTIONS.map(({ id }) => [
      id, { ...base.actions[id], ...saved.actions?.[id] },
    ])),
    order,
  };
}

function getMetaTag(name) {
  return document.head.querySelector(`meta[name="${name}"]`);
}

function readMeta(name) {
  return getMetaTag(name)?.content?.trim() || '';
}

/**
 * Sets (or removes, when empty) a page `<meta name>` so the existing meta
 * builders in utils.js read the dial value instead of the authored one.
 */
function writeMeta(name, value) {
  let tag = getMetaTag(name);
  if (!value) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement('meta');
    tag.name = name;
    document.head.append(tag);
  }
  tag.content = value;
}

function metaPosition(meta) {
  return meta.classList.contains('article-meta--bottom') ? 'bottom' : 'top';
}

/**
 * Rebuilds every `.article-meta` row in `main` from the dial settings.
 *
 * @param {Element} main
 * @param {object} design Design settings (see `defaultDesign`)
 * @param {{ authors: string, downloadHref: string }} page Content settings
 */
export function applyDials(main, design, page) {
  writeMeta('author', page.authors);
  const wantsDownload = design.actions.download.show;
  writeMeta('download-link', wantsDownload ? (page.downloadHref || SAMPLE_DOWNLOAD) : '');

  main.querySelectorAll('.article-meta').forEach((meta) => {
    const position = metaPosition(meta);
    const section = meta.closest('.article-meta-section') || meta.parentElement;
    section.hidden = !design.rows[position];
    meta.classList.toggle('article-meta--dials-top-actions', design.topActionsOnSmall);

    // Byline
    meta.querySelector('.article-meta__authors')?.remove();
    if (design.byline.show) {
      const byline = buildAuthorByline();
      if (byline) {
        const label = byline.querySelector('.article-meta__authors-label');
        label.textContent = design.byline.label;
        label.hidden = !design.byline.label.trim();
        if (!design.byline.photos) {
          byline.querySelectorAll('.article-meta__author-image').forEach((img) => img.remove());
        }
        meta.prepend(byline);
      }
    }

    // Actions
    meta.querySelector('.article-meta__actions')?.remove();
    const group = createMetaActionGroup(position);
    if (!group) return;
    group.dataset.buttonStyle = design.buttonStyle;
    group.querySelectorAll('[data-meta-action]').forEach((control) => {
      const id = control.dataset.metaAction;
      const settings = design.actions[id];
      if (!settings) return;
      if (!settings.show) {
        control.remove();
        return;
      }
      control.style.order = String(design.order.indexOf(id));
    });
    if (group.children.length) meta.append(group);
  });
}

/* ---------- Panel ---------- */

let uid = 0;
function nextId(prefix) {
  uid += 1;
  return `article-dials-${prefix}-${uid}`;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (key === 'text') node.textContent = value;
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value);
  });
  node.append(...children);
  return node;
}

function checkbox(labelText, checked, onChange) {
  const id = nextId('check');
  const input = el('input', { type: 'checkbox', id, checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el('div', { class: 'article-dials__field article-dials__field--check' }, [
    input,
    el('label', { for: id, text: labelText }),
  ]);
}

function textField(labelText, value, onInput, placeholder = '') {
  const id = nextId('text');
  const input = el('input', {
    type: 'text', id, value, placeholder, autocomplete: 'off', spellcheck: 'false',
  });
  input.addEventListener('input', () => onInput(input.value));
  return el('div', { class: 'article-dials__field' }, [
    el('label', { for: id, text: labelText }),
    input,
  ]);
}

function selectField(labelText, value, options, onChange) {
  const id = nextId('select');
  const select = el('select', { id }, options.map(([optionValue, text]) => el('option', {
    value: optionValue, text, selected: optionValue === value,
  })));
  select.addEventListener('change', () => onChange(select.value));
  return el('div', { class: 'article-dials__field' }, [
    el('label', { for: id, text: labelText }),
    select,
  ]);
}

function fieldGroup(title, children) {
  return el('fieldset', { class: 'article-dials__group' }, [
    el('legend', { text: title }),
    ...children,
  ]);
}

/**
 * Mounts the dials panel and applies the saved settings to the page.
 *
 * @param {Element} [main]
 */
export default function initArticleDials(main = document.querySelector('main')) {
  if (!main || document.querySelector('.article-dials')) return;

  const pageKey = `${PAGE_KEY_PREFIX}${window.location.pathname}`;
  const original = {
    authors: readMeta('author'),
    downloadHref: readMeta('download-link'),
  };
  const design = mergeDesign(readJson(window.localStorage, DESIGN_KEY));
  const savedPage = readJson(window.localStorage, pageKey);
  const page = { ...original, ...savedPage };
  // Download follows the page's own metadata until you set it on purpose.
  if (!readJson(window.localStorage, DESIGN_KEY)) {
    design.actions.download.show = Boolean(original.downloadHref);
  }

  const panel = el('aside', { class: 'article-dials', 'aria-label': 'Article meta dials' });
  const body = el('div', { class: 'article-dials__body', id: nextId('body') });

  const update = () => {
    writeJson(window.localStorage, DESIGN_KEY, design);
    writeJson(window.localStorage, pageKey, page);
    applyDials(main, design, page);
  };

  const render = () => {
    body.replaceChildren();

    body.append(fieldGroup('Rows', [
      checkbox('Top of article', design.rows.top, (v) => { design.rows.top = v; update(); }),
      checkbox('Bottom of article', design.rows.bottom, (v) => { design.rows.bottom = v; update(); }),
      checkbox('Top actions on small screens', design.topActionsOnSmall, (v) => {
        design.topActionsOnSmall = v; update();
      }),
    ]));

    body.append(fieldGroup('Byline', [
      checkbox('Show byline', design.byline.show, (v) => { design.byline.show = v; update(); }),
      textField('Label', design.byline.label, (v) => { design.byline.label = v; update(); }, 'No label'),
      textField('Authors (comma-separated)', page.authors, (v) => { page.authors = v; update(); }, 'No authors'),
      checkbox('Author photos', design.byline.photos, (v) => { design.byline.photos = v; update(); }),
    ]));

    const actionRows = design.order.map((id, index) => {
      const action = ACTIONS.find((a) => a.id === id);
      const settings = design.actions[id];
      const move = (delta) => {
        const target = index + delta;
        [design.order[index], design.order[target]] = [design.order[target], design.order[index]];
        update();
        render();
        body.querySelector(`[data-move="${id}:${delta}"]`)?.focus();
      };
      const up = el('button', {
        type: 'button', class: 'article-dials__move', 'data-move': `${id}:-1`, 'aria-label': `Move ${action.name} earlier`, text: '↑', disabled: index === 0,
      });
      const down = el('button', {
        type: 'button', class: 'article-dials__move', 'data-move': `${id}:1`, 'aria-label': `Move ${action.name} later`, text: '↓', disabled: index === design.order.length - 1,
      });
      up.addEventListener('click', () => move(-1));
      down.addEventListener('click', () => move(1));

      const fields = [
        el('div', { class: 'article-dials__action-head' }, [
          checkbox(action.name, settings.show, (v) => { settings.show = v; update(); }),
          el('span', { class: 'article-dials__moves' }, [up, down]),
        ]),
      ];
      if (id === 'download') {
        fields.push(textField('Download link', page.downloadHref, (v) => {
          page.downloadHref = v.trim(); update();
        }, `${SAMPLE_DOWNLOAD} (sample)`));
      }
      return el('div', { class: 'article-dials__action' }, fields);
    });

    body.append(fieldGroup('Actions', [
      selectField('Button style', design.buttonStyle, [
        ['icon-label', 'Icon and label'],
        ['icon', 'Icon only'],
        ['label', 'Label only'],
      ], (v) => { design.buttonStyle = v; update(); }),
      ...actionRows,
    ]));

    const status = el('p', { class: 'article-dials__status', role: 'status' });
    const copy = el('button', { type: 'button', text: 'Copy settings' });
    copy.addEventListener('click', async () => {
      const text = JSON.stringify({ path: window.location.pathname, design, page }, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = 'Settings copied as JSON';
      } catch {
        status.textContent = 'Unable to copy settings';
      }
    });
    const resetPage = el('button', { type: 'button', text: 'Reset page content' });
    resetPage.addEventListener('click', () => {
      Object.assign(page, original);
      window.localStorage.removeItem(pageKey);
      update();
      render();
      status.textContent = 'Authors and download link reset to this page’s metadata';
    });
    const resetAll = el('button', { type: 'button', text: 'Reset all' });
    resetAll.addEventListener('click', () => {
      Object.assign(design, defaultDesign());
      design.actions.download.show = Boolean(original.downloadHref);
      Object.assign(page, original);
      window.localStorage.removeItem(DESIGN_KEY);
      window.localStorage.removeItem(pageKey);
      applyDials(main, design, page);
      render();
      status.textContent = 'All dials reset';
    });
    body.append(el('div', { class: 'article-dials__footer' }, [copy, resetPage, resetAll]), status);
  };

  const toggle = el('button', {
    type: 'button',
    class: 'article-dials__toggle',
    'aria-expanded': 'true',
    'aria-controls': body.id,
    text: 'Meta dials',
  });
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
  });
  const close = el('button', {
    type: 'button', class: 'article-dials__close', 'aria-label': 'Close dials and restore the page', text: '×',
  });
  close.addEventListener('click', () => {
    window.sessionStorage.removeItem(ENABLED_KEY);
    applyDials(main, (() => {
      const d = defaultDesign();
      d.actions.download.show = Boolean(original.downloadHref);
      return d;
    })(), original);
    panel.remove();
  });

  const SIDE_KEY = 'article-dials:side';
  const dock = el('button', { type: 'button', class: 'article-dials__dock', text: '⇄' });
  const setSide = (side) => {
    panel.dataset.side = side;
    dock.setAttribute('aria-label', side === 'left' ? 'Move panel to the right' : 'Move panel to the left');
    try { window.localStorage.setItem(SIDE_KEY, side); } catch { /* not persisted */ }
  };
  dock.addEventListener('click', () => setSide(panel.dataset.side === 'left' ? 'right' : 'left'));
  let savedSide = 'right';
  try { savedSide = window.localStorage.getItem(SIDE_KEY) || 'right'; } catch { /* default */ }
  setSide(savedSide);

  panel.append(el('div', { class: 'article-dials__header' }, [toggle, dock, close]), body);
  render();
  document.body.append(panel);
  applyDials(main, design, page);
}
