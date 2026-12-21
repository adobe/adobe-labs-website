/**
 * Labs bottom bar: one responsive, scroll-aware action bar shared by every
 * Labs template (PRD `spec-dock`).
 *
 * Loaded from `scripts.js` only when page metadata `labs-bottom-bar` is `on`.
 * The bar renders only when at least one action applies to the page's
 * template; otherwise nothing is shown. The production Back to top control
 * stays outside the bar; the bar moves up when the two would overlap.
 *
 * Built-in actions (this module):
 * - `download`: Research template, only when `download-link` metadata
 *   resolves to a real file.
 * - `try-now`: Experiment and Sneak templates, only when `try-now-link`
 *   metadata is a safe http(s) URL. Omit it for unreleased work.
 *
 * Other actions (React, Comment, Share, Listen, …) plug in from their own
 * feature modules through the public API below. Import it from
 * `/scripts/features/bottom-bar/bottom-bar.js`; registration can happen
 * before or after the bar initializes.
 *
 * ## Public API
 *
 * `registerBottomBarAction(action)` → `unregister()`
 *   - `id` (string, required): stable id, also `data-bottom-bar-action`.
 *   - `label` (string, required): visible text and accessible name. Labels
 *     are visually hidden below 48rem, except `variant: 'primary'`.
 *   - `icon` (string SVG markup | Node): decorative, `aria-hidden`.
 *   - `order` (number, default 50): see `BOTTOM_BAR_ORDER`.
 *   - `templates` (string[], default all): template keys from
 *     `BOTTOM_BAR_TEMPLATES` where the action may appear.
 *   - `isAvailable({ template })` → boolean: hide the action when it has no
 *     real destination (no audio, no PDF, no service endpoint …). Never
 *     render a disabled action.
 *   - `href` (string) + `external` (boolean): render a link instead of a
 *     button. External links open in a new tab and say so.
 *   - `variant` ('default' | 'primary'): primary is the filled CTA.
 *   - `separatorAfter` (boolean): decorative divider after the action.
 *   - `render(ctx)` → Element: own the control markup (e.g. reaction
 *     launcher + fan). The bar wraps it in a positioned item element.
 *   - `onActivate(event, ctx)`: click handler for the default control.
 *   `ctx` = `{ template, item, bar, openPanel, expand, announce, hold }`.
 *
 * `openBottomBarPanel({ trigger, label, content, className, closeLabel,
 *   onClose })` → `{ element, body, close }`
 *   Non-modal panel anchored above the bar (a low sheet on narrow screens).
 *   Moves focus into the panel, sets `aria-expanded` on the trigger, closes
 *   on Escape, the visible × button, outside pointer down or focus leaving
 *   the bar, and returns focus to the trigger when focus was inside. Only one
 *   panel is open at a time. `content` is a Node or `(body, handle) => void`.
 *
 * `expandBottomBar({ trigger, label, content, onClose })`
 *   → `{ element, body, close }`
 *   Expands the bar itself with an inline region above the actions (e.g. the
 *   Listen player), so there is never a second floating bar. `close()`
 *   restores focus to the trigger.
 *
 * `closeBottomBarPanel()`, `holdBottomBarVisible(reason)` → `release()`,
 * `announceBottomBar(message)`, `refreshBottomBar()`,
 * `getBottomBarTemplate()`, `whenBottomBarReady()` → Promise of the ready
 * detail.
 *
 * Events, dispatched on `document`:
 * - `labs:bottom-bar-ready` once, detail `{ element, template }`.
 * - `labs:bottom-bar-visibility` on change, detail `{ visible, height }`.
 */
import { getMetadata, toClassName } from '../../aem.js';
import {
  getSectionFromPath,
  isArticleDetailPage,
  toSafeHttpUrl,
  toSiteFileUrl,
  trackInteraction,
} from '../../utils/utils.js';

export const BOTTOM_BAR_READY_EVENT = 'labs:bottom-bar-ready';
export const BOTTOM_BAR_VISIBILITY_EVENT = 'labs:bottom-bar-visibility';

/** Template keys. Unknown pages use `page` (home, indexes, Field Notes). */
export const BOTTOM_BAR_TEMPLATES = Object.freeze(['page', 'research', 'experiment', 'sneak']);

/** Reserved order slots, so stacked features land in the documented order. */
export const BOTTOM_BAR_ORDER = Object.freeze({
  react: 10,
  comment: 20,
  share: 30,
  download: 40,
  listen: 50,
  tryNow: 100,
});

/** Scroll rules from the PRD preview reference. */
export const REVEAL_SCROLL = 240;
export const DIRECTION_THRESHOLD = 4;
const END_ZONE = 0.25;
const HERO_CLEAR = 0.5;
const FOCUS_GAP = 16;
const TOAST_MS = 4000;

const SECTION_TEMPLATES = {
  research: 'research',
  workflows: 'research',
  playground: 'experiment',
  sneaks: 'sneak',
};

const registry = new Map();
const holds = new Set();
let registrations = 0;
let state = null;
let readyDetail = null;
let resolveReady;
const readyPromise = new Promise((resolve) => { resolveReady = resolve; });

/**
 * @param {string} path SVG path data, drawn with a 1.5px stroke on a 20px grid
 * @returns {string}
 */
function strokeIcon(path) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="${path}"/></svg>`;
}

const DOWNLOAD_ICON = strokeIcon('M10 2.5v10M6 8.5l4 4 4-4M3.5 14v3h13v-3');
const EXTERNAL_ICON = strokeIcon('M5 15 15 5M8 5h7v7');

/**
 * Template key for the current page. `labs-bottom-bar-template` metadata
 * overrides; article details map by `template` metadata, then by section.
 *
 * @param {Document} [doc]
 * @returns {'page'|'research'|'experiment'|'sneak'}
 */
export function getBottomBarTemplate(doc = document) {
  const override = toClassName(getMetadata('labs-bottom-bar-template', doc));
  if (BOTTOM_BAR_TEMPLATES.includes(override)) return override;
  if (!isArticleDetailPage(doc)) return 'page';
  const templates = getMetadata('template', doc)
    .split(',')
    .map((value) => toClassName(value.trim()));
  const named = ['experiment', 'sneak', 'research'].find((key) => templates.includes(key));
  if (named) return named;
  const section = getSectionFromPath(window.location.pathname);
  return SECTION_TEMPLATES[section?.slug] || 'page';
}

/**
 * @param {object} action
 * @returns {object} normalized action
 */
function normalizeAction(action) {
  if (!action || typeof action.id !== 'string' || !action.id.trim()) {
    throw new TypeError('Bottom bar actions need a non-empty string `id`.');
  }
  if (typeof action.label !== 'string' || !action.label.trim()) {
    throw new TypeError(`Bottom bar action "${action.id}" needs a visible \`label\`.`);
  }
  registrations += 1;
  return {
    ...action,
    id: action.id.trim(),
    label: action.label.trim(),
    order: Number.isFinite(action.order) ? action.order : 50,
    templates: Array.isArray(action.templates) ? action.templates : null,
    sequence: registrations,
  };
}

/**
 * @param {Element} element
 * @param {string|Node} [icon]
 */
function appendIcon(element, icon) {
  if (!icon) return;
  const wrap = document.createElement('span');
  wrap.className = 'bottom-bar__icon';
  wrap.setAttribute('aria-hidden', 'true');
  if (typeof icon === 'string') wrap.innerHTML = icon;
  else wrap.append(icon);
  element.append(wrap);
}

/**
 * Default control for an action: a link when it has an `href`, else a button.
 *
 * @param {object} action
 * @param {object} [ctx]
 * @returns {HTMLAnchorElement|HTMLButtonElement}
 */
function createControl(action, ctx) {
  const isLink = Boolean(action.href);
  const primary = action.variant === 'primary';
  const control = document.createElement(isLink ? 'a' : 'button');
  control.className = 'bottom-bar__action';
  if (primary) control.classList.add('bottom-bar__action--primary');
  if (isLink) {
    control.href = action.href;
    if (action.external) {
      control.target = '_blank';
      control.rel = 'noopener';
    }
    if (typeof action.download === 'string') control.setAttribute('download', action.download);
  } else {
    control.type = 'button';
  }

  if (!primary) appendIcon(control, action.icon);
  const label = document.createElement('span');
  label.className = 'bottom-bar__label';
  label.textContent = action.label;
  control.append(label);
  if (primary) appendIcon(control, action.icon);

  const hint = action.hint || (action.external ? '(opens in a new tab)' : '');
  if (hint) {
    const sr = document.createElement('span');
    sr.className = 'visually-hidden';
    sr.textContent = ` ${hint}`;
    control.append(sr);
  }

  if (typeof action.onActivate === 'function') {
    control.addEventListener('click', (event) => action.onActivate(event, ctx));
  }
  return control;
}

/**
 * @param {object} action normalized action
 * @param {string} template
 * @returns {boolean}
 */
function appliesTo(action, template) {
  if (action.templates && !action.templates.includes(template)) return false;
  if (typeof action.isAvailable !== 'function') return true;
  try {
    return Boolean(action.isAvailable({ template }));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Bottom bar action "${action.id}" availability check failed:`, error);
    return false;
  }
}

/* ---------- Visibility & scroll ---------- */

function setVisible(visible) {
  if (!state || state.visible === visible) return;
  state.visible = visible;
  state.root.classList.toggle('bottom-bar--visible', visible);
  const height = visible ? state.bar.getBoundingClientRect().height : 0;
  document.dispatchEvent(new CustomEvent(BOTTOM_BAR_VISIBILITY_EVENT, {
    detail: { visible, height },
  }));
}

function isInside() {
  if (!state) return false;
  return holds.size > 0
    || Boolean(state.panel)
    || Boolean(state.expansion)
    || state.root.contains(document.activeElement);
}

/** Moves the bar up when the production Back to top control would overlap it. */
function syncBackToTop() {
  const backToTop = document.querySelector('a.back-to-top');
  let clear = false;
  if (backToTop && state.visible) {
    const style = window.getComputedStyle(backToTop);
    const shown = style.visibility !== 'hidden'
      && style.display !== 'none'
      && Number(style.opacity || 1) > 0;
    if (shown) {
      const a = backToTop.getBoundingClientRect();
      const b = state.bar.getBoundingClientRect();
      clear = a.width > 0
        && a.left < b.right + FOCUS_GAP / 2
        && a.right > b.left - FOCUS_GAP / 2;
    }
  }
  state.root.classList.toggle('bottom-bar--clears-back-to-top', clear);
}

/**
 * Reads scroll position and updates progress, reveal and tuck state.
 * Progress follows `main` only and is clamped to 0–1.
 */
export function syncBottomBar() {
  if (!state || state.root.hidden) return;
  const y = window.scrollY;
  const vh = window.innerHeight;
  const rect = state.main.getBoundingClientRect();
  const end = Math.max(0, rect.bottom + y - vh);
  const progress = end > 0 ? Math.min(1, Math.max(0, y / end)) : 1;
  state.root.style.setProperty('--bottom-bar-progress', progress.toFixed(4));

  const hero = state.main.querySelector('.hero');
  const heroCleared = !hero || hero.getBoundingClientRect().bottom < vh * HERO_CLEAR;
  const shortPage = !hero && end <= REVEAL_SCROLL;
  const inside = isInside();
  const nearEnd = y > end - vh * END_ZONE;
  const delta = y - state.lastY;
  const moved = Math.abs(delta) > DIRECTION_THRESHOLD;
  if (moved) state.lastY = y;
  if (inside || nearEnd || shortPage) state.tucked = false;
  else if (moved) state.tucked = delta > 0;

  const revealed = inside || shortPage || (y > REVEAL_SCROLL && heroCleared);
  setVisible(revealed && !state.tucked);
  syncBackToTop();
}

function scheduleSync() {
  if (!state || state.frame) return;
  state.frame = window.requestAnimationFrame(() => {
    if (!state) return;
    state.frame = 0;
    syncBottomBar();
  });
}

/* ---------- Status ---------- */

/**
 * Announces a short outcome (e.g. "Link copied.") in a polite live region and
 * shows it briefly above the bar.
 *
 * @param {string} message
 */
export function announceBottomBar(message) {
  if (!state || !message) return;
  const { status, toast } = state;
  status.textContent = '';
  window.setTimeout(() => { status.textContent = message; }, 50);
  toast.textContent = message;
  toast.classList.add('bottom-bar__toast--visible');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    toast.classList.remove('bottom-bar__toast--visible');
  }, TOAST_MS);
}

/**
 * Keeps the bar revealed (e.g. while audio plays or a fan is open).
 *
 * @param {string} [reason]
 * @returns {function(): void} release
 */
export function holdBottomBarVisible(reason = 'hold') {
  const token = { reason };
  holds.add(token);
  if (state) state.tucked = false;
  scheduleSync();
  return () => {
    holds.delete(token);
    scheduleSync();
  };
}

/* ---------- Panels ---------- */

/**
 * @param {HTMLElement} body
 * @param {Node|function} content
 * @param {object} handle
 */
function fillContent(body, content, handle) {
  if (typeof content === 'function') content(body, handle);
  else if (content instanceof Node) body.append(content);
}

/**
 * Centers a desktop panel on its trigger, clamped to the viewport.
 *
 * @param {HTMLElement} panel
 * @param {HTMLElement} [trigger]
 */
function positionPanel(panel, trigger) {
  panel.style.removeProperty('--bottom-bar-panel-shift');
  if (!trigger || window.matchMedia?.('(width < 48rem)').matches) return;
  const p = panel.getBoundingClientRect();
  const t = trigger.getBoundingClientRect();
  if (!p.width) return;
  const desired = t.left + t.width / 2 - p.width / 2;
  const clamped = Math.min(
    Math.max(desired, FOCUS_GAP),
    window.innerWidth - p.width - FOCUS_GAP,
  );
  panel.style.setProperty('--bottom-bar-panel-shift', `${Math.round(clamped - p.left)}px`);
}

/**
 * Closes the open panel, if any.
 *
 * @param {{ restoreFocus?: boolean }} [options] Defaults to returning focus
 *   to the trigger when focus is inside the panel.
 */
export function closeBottomBarPanel({ restoreFocus } = {}) {
  const panel = state?.panel;
  if (!panel) return;
  state.panel = null;
  const focusWasInside = panel.element.contains(document.activeElement);
  panel.element.remove();
  panel.trigger?.setAttribute('aria-expanded', 'false');
  panel.trigger?.removeAttribute('aria-controls');
  document.removeEventListener('pointerdown', panel.onPointerDown, true);
  if (restoreFocus ?? focusWasInside) panel.trigger?.focus();
  try {
    panel.onClose?.();
  } finally {
    scheduleSync();
  }
}

/**
 * Opens a non-modal panel anchored above the bar.
 *
 * @param {{
 *   trigger?: HTMLElement,
 *   label: string,
 *   content?: Node|function(HTMLElement, object): void,
 *   className?: string,
 *   closeLabel?: string,
 *   onClose?: function(): void,
 * }} options
 * @returns {{ element: HTMLElement, body: HTMLElement, close: function(): void }|null}
 */
export function openBottomBarPanel(options = {}) {
  if (!state) return null;
  const {
    trigger, label, content, className, closeLabel = 'Close', onClose,
  } = options;
  closeBottomBarPanel({ restoreFocus: false });

  state.panelCount += 1;
  const element = document.createElement('div');
  element.className = 'bottom-bar__panel';
  if (className) element.classList.add(...className.split(/\s+/).filter(Boolean));
  element.id = `bottom-bar-panel-${state.panelCount}`;
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'false');
  element.setAttribute('aria-label', label || 'Panel');
  element.tabIndex = -1;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'bottom-bar__panel-close';
  close.setAttribute('aria-label', closeLabel);
  close.innerHTML = '<span aria-hidden="true">×</span>';

  const body = document.createElement('div');
  body.className = 'bottom-bar__panel-body';
  element.append(close, body);

  const handle = {
    element,
    body,
    close: (opts) => {
      if (state?.panel?.element === element) closeBottomBarPanel(opts);
    },
  };
  close.addEventListener('click', () => handle.close({ restoreFocus: true }));

  const onPointerDown = (event) => {
    if (element.contains(event.target) || trigger?.contains(event.target)) return;
    handle.close({ restoreFocus: false });
  };

  state.panel = {
    element, trigger, onClose, onPointerDown,
  };
  fillContent(body, content, handle);
  state.root.prepend(element);
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', element.id);
  }
  document.addEventListener('pointerdown', onPointerDown, true);
  state.tucked = false;
  syncBottomBar();
  positionPanel(element, trigger);
  element.focus();
  return handle;
}

/**
 * Expands the bar with an inline region above its actions.
 *
 * @param {{
 *   trigger?: HTMLElement,
 *   label: string,
 *   content?: Node|function(HTMLElement, object): void,
 *   onClose?: function(): void,
 * }} options
 * @returns {{ element: HTMLElement, body: HTMLElement, close: function(): void }|null}
 */
export function expandBottomBar(options = {}) {
  if (!state) return null;
  const {
    trigger, label, content, onClose,
  } = options;
  state.expansion?.close({ restoreFocus: false });

  const element = document.createElement('div');
  element.className = 'bottom-bar__expansion';
  element.setAttribute('role', 'region');
  element.setAttribute('aria-label', label || 'Expanded actions');
  const handle = {
    element,
    body: element,
    close: ({ restoreFocus = true } = {}) => {
      if (state?.expansion !== handle) return;
      state.expansion = null;
      element.remove();
      state.root.classList.remove('bottom-bar--expanded');
      trigger?.setAttribute('aria-expanded', 'false');
      if (restoreFocus) trigger?.focus();
      try {
        onClose?.();
      } finally {
        scheduleSync();
      }
    },
  };
  state.expansion = handle;
  fillContent(element, content, handle);
  state.bar.prepend(element);
  state.root.classList.add('bottom-bar--expanded');
  trigger?.setAttribute('aria-expanded', 'true');
  state.tucked = false;
  syncBottomBar();
  return handle;
}

/* ---------- Focus protection ---------- */

/**
 * Keyboard focus outside the bar must never land behind it: nudge the page
 * so the focused element clears the bar. Native focus scrolling also honors
 * the `scroll-padding-block-end` set in CSS.
 *
 * @param {FocusEvent} event
 */
function onFocusIn(event) {
  if (!state) return;
  const { target } = event;
  if (state.root.contains(target)) {
    state.tucked = false;
    scheduleSync();
    return;
  }
  if (state.panel) closeBottomBarPanel({ restoreFocus: false });
  if (!state.visible || typeof target?.getBoundingClientRect !== 'function') return;
  const bar = state.bar.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  const overlapsX = box.left < bar.right && box.right > bar.left;
  const overlapsY = box.bottom > bar.top - FOCUS_GAP && box.top < bar.bottom;
  if (!overlapsX || !overlapsY) return;
  window.scrollBy({ top: box.bottom - bar.top + FOCUS_GAP, behavior: 'instant' });
  state.lastY = window.scrollY;
}

/* ---------- Rendering ---------- */

function actionContext(item) {
  return {
    template: state.template,
    item,
    bar: state.bar,
    openPanel: openBottomBarPanel,
    expand: expandBottomBar,
    announce: announceBottomBar,
    hold: holdBottomBarVisible,
  };
}

/**
 * Re-renders the actions for the current template. Hides the bar entirely
 * when no action applies.
 */
export function refreshBottomBar() {
  if (!state) return;
  const { actions, template, root } = state;
  if (state.panel && !state.root.contains(state.panel.trigger)) closeBottomBarPanel();
  const list = [...registry.values()]
    .filter((action) => appliesTo(action, template))
    .sort((a, b) => a.order - b.order || a.sequence - b.sequence);

  const items = [];
  list.forEach((action) => {
    const item = document.createElement('div');
    item.className = 'bottom-bar__item';
    item.dataset.bottomBarAction = action.id;
    const ctx = actionContext(item);
    try {
      const control = typeof action.render === 'function'
        ? action.render(ctx)
        : createControl(action, ctx);
      if (!(control instanceof Node)) return;
      item.append(control);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`Bottom bar action "${action.id}" failed to render:`, error);
      return;
    }
    items.push({ action, item });
  });

  actions.replaceChildren();
  items.forEach(({ action, item }, index) => {
    actions.append(item);
    if (action.separatorAfter && index < items.length - 1) {
      const sep = document.createElement('span');
      sep.className = 'bottom-bar__separator';
      sep.setAttribute('aria-hidden', 'true');
      actions.append(sep);
    }
  });
  if (state.panel && !state.root.contains(state.panel.trigger)) closeBottomBarPanel();

  const empty = items.length === 0;
  root.hidden = empty;
  document.body.classList.toggle('has-bottom-bar', !empty);
  document.documentElement.classList.toggle('has-bottom-bar', !empty);
  if (empty) {
    delete document.body.dataset.bottomBarActions;
    setVisible(false);
  } else {
    document.body.dataset.bottomBarActions = items.map(({ action }) => action.id).join(' ');
    syncBottomBar();
  }
}

/**
 * Adds or replaces an action. Safe to call before the bar initializes.
 *
 * @param {object} action See the module header.
 * @returns {function(): void} unregister
 */
export function registerBottomBarAction(action) {
  const normalized = normalizeAction(action);
  registry.set(normalized.id, normalized);
  refreshBottomBar();
  return () => {
    if (registry.get(normalized.id) === normalized) {
      registry.delete(normalized.id);
      refreshBottomBar();
    }
  };
}

/** @param {string} id */
export function unregisterBottomBarAction(id) {
  if (registry.delete(id)) refreshBottomBar();
}

/**
 * Resolves once the bar has initialized.
 *
 * @returns {Promise<{ element: HTMLElement, template: string }>}
 */
export function whenBottomBarReady() {
  return readyPromise;
}

/** @returns {string} Download href from `download-link`, or empty */
function getDownloadHref() {
  return toSiteFileUrl(getMetadata('download-link').trim());
}

/** @returns {string} Safe Try now href from `try-now-link`, or empty */
function getTryNowHref() {
  return toSafeHttpUrl(getMetadata('try-now-link').trim());
}

function registerBuiltInActions() {
  registerBottomBarAction({
    id: 'download',
    label: 'Download',
    order: BOTTOM_BAR_ORDER.download,
    templates: ['research'],
    isAvailable: () => Boolean(getDownloadHref()),
    render: (ctx) => {
      const href = getDownloadHref();
      const { pathname } = new URL(href);
      const isPdf = pathname.toLowerCase().endsWith('.pdf');
      const filename = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
      return createControl({
        label: 'Download',
        icon: DOWNLOAD_ICON,
        href,
        external: isPdf,
        download: isPdf ? undefined : filename,
        hint: isPdf ? 'PDF (opens in a new tab)' : '',
      }, ctx);
    },
  });

  registerBottomBarAction({
    id: 'try-now',
    label: 'Try now',
    order: BOTTOM_BAR_ORDER.tryNow,
    templates: ['experiment', 'sneak'],
    isAvailable: () => Boolean(getTryNowHref()),
    render: (ctx) => createControl({
      label: 'Try now',
      icon: EXTERNAL_ICON,
      variant: 'primary',
      href: getTryNowHref(),
      external: true,
    }, ctx),
  });
}

/**
 * Builds the bar after `main` and starts listening for scroll. Idempotent.
 *
 * @param {{ doc?: Document }} [options]
 * @returns {{ element: HTMLElement, template: string }|null}
 */
export default function initBottomBar({ doc = document } = {}) {
  if (state) return readyDetail;
  const main = doc.querySelector('body > main') || doc.querySelector('main');
  if (!main) return null;

  const template = getBottomBarTemplate(doc);

  const root = doc.createElement('div');
  root.className = 'bottom-bar';
  root.dataset.template = template;
  root.hidden = true;

  const bar = doc.createElement('div');
  bar.className = 'bottom-bar__bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', template === 'page' ? 'Page actions' : 'Reading actions');

  const actions = doc.createElement('div');
  actions.className = 'bottom-bar__actions';

  const progress = doc.createElement('span');
  progress.className = 'bottom-bar__progress';
  progress.setAttribute('aria-hidden', 'true');

  const toast = doc.createElement('p');
  toast.className = 'bottom-bar__toast';
  toast.setAttribute('aria-hidden', 'true');

  const status = doc.createElement('p');
  status.className = 'visually-hidden';
  status.setAttribute('role', 'status');

  bar.append(actions, progress);
  root.append(toast, bar, status);
  main.after(root);

  state = {
    root,
    bar,
    actions,
    main,
    toast,
    status,
    template,
    visible: false,
    tucked: false,
    lastY: window.scrollY,
    frame: 0,
    panel: null,
    expansion: null,
    panelCount: 0,
    toastTimer: 0,
  };

  root.addEventListener('click', (event) => {
    const item = event.target.closest('[data-bottom-bar-action]');
    if (item && event.target.closest('a, button')) {
      trackInteraction(`bottom-bar-${item.dataset.bottomBarAction}`, window.location.href);
    }
  });
  root.addEventListener('focusout', () => window.setTimeout(scheduleSync, 0));
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !state?.panel) return;
    event.preventDefault();
    closeBottomBarPanel({ restoreFocus: true });
  });
  window.addEventListener('scroll', scheduleSync, { passive: true });
  window.addEventListener('resize', scheduleSync);
  window.addEventListener('load', scheduleSync);

  registerBuiltInActions();
  refreshBottomBar();

  readyDetail = { element: root, template };
  resolveReady(readyDetail);
  doc.dispatchEvent(new CustomEvent(BOTTOM_BAR_READY_EVENT, { detail: readyDetail }));
  return readyDetail;
}
