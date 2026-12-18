/**
 * Article meta design dials: a floating panel for design exploration that
 * changes what the article meta rows (top and bottom) show, live, on any
 * article page. Nothing is saved to content.
 *
 * Shows only when the article URL has `?dials`. Without it, the page is
 * exactly as published. The panel's Close hides it until the next load.
 *
 * Settings that are about design (what shows, labels, order, button style)
 * persist across articles in localStorage. Settings that are content (author
 * names, "Produced with" names) start from each page's
 * metadata and are kept per page path. They apply only while `?dials` is on.
 */
import { buildArticleCredits, buildLastModified, createMetaActionGroup } from '../../utils/utils.js';

const DESIGN_KEY = 'article-dials:design';
const PAGE_KEY_PREFIX = 'article-dials:page:';
const SAMPLE_DOWNLOAD = '/media/sample.pdf';
// `Name | URL` links a name, as in page `produced-with` metadata. Adobe.com
// stands in until the real collaborator URLs are known.
const SAMPLE_PRODUCED_WITH = 'Parsons | https://www.adobe.com/, Bond | https://www.adobe.com/';

/** Wordings offered for the "Produced with" label. Shown with a colon. */
export const PRODUCED_WITH_LABELS = ['Produced with', 'Made with', 'In collaboration with'];

/**
 * Images for names whose file isn't `/media/authors/<slug>.png`. Exploration
 * only: production finds images by that file-name convention.
 */
const CREDIT_IMAGES = {
  parsons: '/media/authors/richard-example.png',
  bond: 'https://pbs.twimg.com/profile_images/1948185413224632320/a59zt-dk.jpg',
  // LinkedIn signs this URL and it stops working after its `e` date (end of December 2026).
  'randy oest': 'https://media.licdn.com/dms/image/v2/D4E03AQGcA84b8BrbOw/profile-displayphoto-crop_800_800/B4EZqDGiyZGYAI-/0/1763136133376?e=1798675200&v=beta&t=FClw59Cw6zPodY_qhBsa0J7t7c4zTigwn_BGviqxUtM',
};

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
    producedWith: {
      show: true, label: 'Produced with:', photos: true, small: false,
    },
    // Bottom row only. Off by default, as in production.
    lastModified: { show: false },
    actions: Object.fromEntries(ACTIONS.map((action) => [
      action.id,
      // Download ships only when the page has `download-link` metadata.
      { show: action.id !== 'download' },
    ])),
    order: ACTIONS.map((action) => action.id),
    topActionsOnSmall: false,
  };
}

/**
 * Whether the URL asks for the dials: `?dials` (or `?dials=on`). Not
 * remembered between loads. `?dials=off`, `false` or `0` count as no.
 *
 * @param {Location} [location]
 * @returns {boolean}
 */
export function isDialsEnabled(location = window.location) {
  const params = new URLSearchParams(location.search);
  if (!params.has('dials')) return false;
  return !['off', 'false', '0'].includes((params.get('dials') || '').toLowerCase());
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
    lastModified: { ...base.lastModified, ...saved.lastModified },
    producedWith: (() => {
      const merged = { ...base.producedWith, ...saved.producedWith };
      // Older saves allowed any text; keep only the offered wordings.
      if (!PRODUCED_WITH_LABELS.some((text) => `${text}:` === merged.label)) {
        merged.label = base.producedWith.label;
      }
      return merged;
    })(),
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

/** Credit rows the dials control, by design key and row selector. */
const CREDIT_ROWS = [
  { key: 'byline', selector: '.article-meta__authors' },
  { key: 'producedWith', selector: '.article-meta__produced-with' },
];

function metaPosition(meta) {
  return meta.classList.contains('article-meta--bottom') ? 'bottom' : 'top';
}

/**
 * Rebuilds every `.article-meta` row in `main` from the dial settings.
 *
 * @param {Element} main
 * @param {object} design Design settings (see `defaultDesign`)
 * @param {{ authors: string, producedWith: string, downloadHref: string }} page
 *   Content settings
 */
export function applyDials(main, design, page) {
  writeMeta('author', page.authors);
  const wantsProducedWith = design.producedWith.show;
  writeMeta('produced-with', wantsProducedWith ? (page.producedWith || SAMPLE_PRODUCED_WITH) : '');
  const wantsDownload = design.actions.download.show;
  writeMeta('download-link', wantsDownload ? (page.downloadHref || SAMPLE_DOWNLOAD) : '');

  main.querySelectorAll('.article-meta').forEach((meta) => {
    const position = metaPosition(meta);
    const section = meta.closest('.article-meta-section') || meta.parentElement;
    section.hidden = !design.rows[position];
    meta.classList.toggle('article-meta--dials-top-actions', design.topActionsOnSmall);

    // Credit rows ("Words by", "Produced with"), then "Last modified" at the
    // bottom
    meta.querySelector('.article-meta__credits')?.remove();
    let credits = buildArticleCredits();
    const modified = position === 'bottom' && design.lastModified.show
      ? buildLastModified()
      : null;
    if (modified && !credits) {
      credits = document.createElement('div');
      credits.className = 'article-meta__credits';
    }
    if (credits) {
      CREDIT_ROWS.forEach(({ key, selector }) => {
        const row = credits.querySelector(selector);
        if (!row) return;
        const settings = design[key];
        if (!settings.show) {
          row.remove();
          return;
        }
        const label = row.querySelector('.article-meta__authors-label');
        label.textContent = settings.label;
        label.hidden = !settings.label.trim();
        row.classList.toggle('article-meta__credit--small', Boolean(settings.small));
        if (!settings.photos) {
          row.querySelectorAll('.article-meta__author-image').forEach((img) => img.remove());
        }
        row.querySelectorAll('.article-meta__author').forEach((item) => {
          const name = item.querySelector('.article-meta__author-name')?.textContent;
          const src = CREDIT_IMAGES[name?.trim().toLowerCase()];
          const img = item.querySelector('.article-meta__author-image');
          if (src && img?.tagName === 'IMG') img.src = src;
        });
      });
      if (modified) credits.append(modified);
      if (credits.children.length) meta.prepend(credits);
    }

    // Actions
    meta.querySelector('.article-meta__actions')?.remove();
    const group = createMetaActionGroup(position);
    if (!group) return;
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
    producedWith: readMeta('produced-with'),
    downloadHref: readMeta('download-link'),
  };
  const design = mergeDesign(readJson(window.localStorage, DESIGN_KEY));
  const savedPage = readJson(window.localStorage, pageKey);
  const page = { ...original, ...savedPage };
  // The download link isn't a dial: Download uses the page's own link, or a
  // sample when the page has none.
  page.downloadHref = original.downloadHref;
  // Rows with sample content follow the page's own metadata until you set
  // them on purpose.
  const matchPage = (target) => {
    target.actions.download.show = Boolean(original.downloadHref);
    target.producedWith.show = Boolean(original.producedWith);
    return target;
  };
  if (!readJson(window.localStorage, DESIGN_KEY)) matchPage(design);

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
      textField('Byline label', design.byline.label, (v) => { design.byline.label = v; update(); }, 'No label'),
      textField('Authors (comma-separated)', page.authors, (v) => { page.authors = v; update(); }, 'No authors'),
      checkbox('Author photos', design.byline.photos, (v) => { design.byline.photos = v; update(); }),
    ]));

    body.append(fieldGroup('Produced with', [
      checkbox('Show “Produced with”', design.producedWith.show, (v) => {
        design.producedWith.show = v; update();
      }),
      selectField('“Produced with” label', design.producedWith.label, PRODUCED_WITH_LABELS
        .map((text) => [`${text}:`, text]), (v) => {
        design.producedWith.label = v; update();
      }),
      textField('Names (comma-separated; “Name | URL” links a name)', page.producedWith, (v) => {
        page.producedWith = v; update();
      }, 'Parsons, Bond (sample)'),
      checkbox('Logos', design.producedWith.photos, (v) => {
        design.producedWith.photos = v; update();
      }),
      checkbox('Smaller line (text 3px smaller)', design.producedWith.small, (v) => {
        design.producedWith.small = v; update();
      }),
    ]));

    body.append(fieldGroup('Last modified', [
      checkbox('Show last modified (bottom)', design.lastModified.show, (v) => {
        design.lastModified.show = v; update();
      }),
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
      return el('div', { class: 'article-dials__action' }, fields);
    });

    body.append(fieldGroup('Actions', [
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
      status.textContent = 'Names reset to this page’s metadata';
    });
    const resetAll = el('button', { type: 'button', text: 'Reset all' });
    resetAll.addEventListener('click', () => {
      Object.assign(design, matchPage(defaultDesign()));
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
    applyDials(main, matchPage(defaultDesign()), original);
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
