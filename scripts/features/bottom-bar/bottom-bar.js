/**
 * Labs bottom bar: one responsive, scroll-aware action bar shared by every
 * Labs template (PRD `spec-dock`).
 *
 * Loaded from `scripts.js` only when page metadata `labs-bottom-bar` is `on`.
 * The bar renders only when at least one action applies to the page's
 * template; otherwise nothing is shown. The production Back to top control
 * stays outside the bar; the bar moves up when the two would overlap.
 *
 * Built-in actions (this module; ids reserved in `BOTTOM_BAR_RESERVED_IDS`):
 * - `download`: Research template, only when `download-link` metadata
 *   resolves (after DA links are normalized) to a same-origin file with an
 *   extension, and only when the page has no in-flow download control
 *   (e.g. the article meta Download). The bar never hides page content, so
 *   it causes no layout shift.
 * - `try-now`: Experiment and Sneak templates, only when `try-now-link`
 *   metadata is a safe http(s) URL. Omit it for unreleased work.
 *
 * Below 22.5rem (360px) secondary actions stay icon-only at 44px and Try
 * now drops its icon but keeps its label, so React, Comment, Share, Listen
 * and Try now fit at 320px without overflow.
 *
 * Other actions (React, Comment, Share, Listen, …) plug in from their own
 * feature modules through the public API below. Import it from
 * `/scripts/features/bottom-bar/bottom-bar.js`; registration can happen
 * before or after the bar initializes.
 *
 * ## Public API
 *
 * `registerBottomBarAction(action)` → `unregister()` | `false`
 *   Ids are first come, first served. A reserved id or an id that is already
 *   registered is rejected the same way before and after ready:
 *   `console.warn` and return `false`. To replace an action, call its
 *   `unregister()` first. An invalid shape (no `id` or `label`) throws.
 *   - `id` (string, required): stable id, also `data-bottom-bar-action`.
 *   - `label` (string, required): visible text and accessible name. Labels
 *     are visually hidden below 48rem, except `variant: 'primary'`.
 *   - `icon` (string SVG markup | Node): decorative, `aria-hidden`.
 *   - `order` (number, default 50): see `BOTTOM_BAR_ORDER`.
 *   - `templates` (string[], default all): template keys from
 *     `BOTTOM_BAR_TEMPLATES` where the action may appear.
 *   - `isAvailable({ template })` → boolean: hide the action when it has no
 *     real destination (no audio, no PDF, no service endpoint …). Never
 *     render a disabled action. Re-evaluated on `refreshBottomBar()`.
 *   - `href` (string) + `external` (boolean): render a link instead of a
 *     button. External links open in a new tab and say so.
 *   - `variant` ('default' | 'primary'): primary is the filled CTA.
 *   - `separatorAfter` (boolean): decorative divider after the action.
 *   - `render(ctx)` → Element: own the control markup (e.g. reaction
 *     launcher + fan). The bar wraps it in a positioned item element.
 *   - `onActivate(event, ctx)`: click handler for the default control.
 *   `ctx` = `{ id, template, item, bar, openPanel, expand, announce, hold }`.
 *   `ctx.openPanel` / `ctx.expand` set `owner` to the action id.
 *
 * Reconciliation: `refreshBottomBar()` diffs the actions by id. Calls are
 * serialized: a refresh triggered during another (e.g. a teardown that
 * unregisters an action) marks it pending, and the outer call re-reconciles
 * from the current registry until it settles. Rendered
 * nodes for unchanged actions are kept (focus and local state survive);
 * only added, removed or now-unavailable actions change. If focus was on a
 * removed node, it moves to the first bar control, else `main`.
 *
 * Ownership: every panel and expansion has an `owner` action id (from
 * `ctx`, the `owner` option, or the bar item containing `trigger`). It
 * stays open across refreshes and closes only when its owner is
 * unregistered or becomes unavailable. Its `onClose` teardown runs exactly
 * once however it closes (×, Escape, outside, replacement, owner removal).
 *
 * Transactions: `openBottomBarPanel` and `expandBottomBar` reserve the slot
 *   for the incoming entry before the outgoing entry's `onClose` runs, then
 *   build `content`, then insert it and mount/focus only if the incoming
 *   entry still owns the slot (rechecked after insertion, since custom
 *   element callbacks can close it; listeners and `aria-expanded` are
 *   wired only after that check). If the outgoing teardown or the builder closes it or opens
 *   another entry of the same kind, that newer entry wins and the call
 *   returns `null` (its `onClose` runs once; nothing is orphaned). If the
 *   builder throws, the entry is rolled back (nothing mounted, launcher
 *   `aria-expanded="false"`), `onClose` runs once, focus returns to the
 *   launcher only if the open displaced it, and the error is
 *   rethrown.
 *
 * `openBottomBarPanel({ trigger, owner, label, content, className,
 *   closeLabel, focus, onClose })`
 *   → `{ element, body, close({ restoreFocus }) }` | `null`
 *   Non-modal panel anchored above the bar (a low sheet on narrow screens).
 *   Sets `aria-expanded` / `aria-controls` on its launcher. `focus`:
 *   `'auto'` (default) focuses the panel; `'first'` focuses its first
 *   control that can take focus (skipping hidden, disabled, inert,
 *   `display: none`, `visibility: hidden`, `tabindex="-1"`), else the
 *   panel; `'none'` never moves focus (use for hover-opened previews),
 *   unless the open detached the originally focused node (e.g. a handoff)
 *   and focus is now on `body`, in which case it goes to the launcher.
 *   `'first'` tries native targets too (summary, contenteditable, iframe,
 *   media with controls, area) and keeps the first one where focus
 *   actually lands. Only a mounted panel is dismissed when focus moves to
 *   the page; a reserved incoming panel is not.
 *   Closes on × or Escape (focus returns to the launcher, except a `'none'`
 *   panel, which restores focus only if focus was inside it), on outside
 *   pointer down or focus leaving the bar (focus stays put). Its height is
 *   capped by `--bottom-bar-top`, the live top edge of the bar stack
 *   (expansion, toast, safe area, Back to top offset), updated on window
 *   resize, scroll, expand and a `ResizeObserver` on the bar and toast
 *   (when available; works under reduced motion). Only one panel is open at a time.
 *   Handoff: opening a panel with a `trigger` inside the open panel (e.g.
 *   Share → Cite) replaces it; the launcher and owner are carried over, so
 *   closing the new panel returns focus to the original bar control. Any
 *   other open replaces the old panel without moving focus to it.
 *   `content` is a Node or `(body, handle) => void`.
 *
 * `expandBottomBar({ trigger, owner, label, content, focus, onClose })`
 *   → `{ element, body, close({ restoreFocus }) }` | `null`
 *   Expands the bar itself with an inline region above the actions (e.g. the
 *   Listen player), so there is never a second floating bar. One at a time.
 *   `focus`: `'auto'` (default) moves focus to the first control in the
 *   region (or the region) only after keyboard activation; `true` always;
 *   `false` never. `close()` returns focus to the trigger only when focus
 *   was inside the expansion, or when called with `{ restoreFocus: true }`.
 *
 * `closeBottomBarPanel({ restoreFocus })`, `holdBottomBarVisible(reason)`
 * → `release()`, `announceBottomBar(message)`, `refreshBottomBar()`,
 * `unregisterBottomBarAction(id)` (no-op for reserved ids),
 * `getBottomBarTemplate()`, `whenBottomBarReady()` → Promise of the ready
 * detail, `syncBottomBar()`.
 *
 * Constants: `BOTTOM_BAR_ORDER`, `BOTTOM_BAR_TEMPLATES`,
 * `BOTTOM_BAR_RESERVED_IDS`, `BOTTOM_BAR_READY_EVENT`,
 * `BOTTOM_BAR_VISIBILITY_EVENT`.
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

/** Ids owned by the built-in actions; registering them is rejected. */
export const BOTTOM_BAR_RESERVED_IDS = Object.freeze(['download', 'try-now']);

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

/**
 * Publishes the dock's real top edge (below any open panel) as
 * `--bottom-bar-top` so the panel's max height accounts for an expansion,
 * the safe area and the Back to top offset. The root is never transformed,
 * so the panel's bottom edge is the top of everything stacked under it.
 */
function syncPanelSpace() {
  const element = state.panel?.element;
  if (!element?.isConnected) {
    state.root.style.removeProperty('--bottom-bar-top');
    return;
  }
  const { bottom } = element.getBoundingClientRect();
  if (bottom > 0) state.root.style.setProperty('--bottom-bar-top', `${Math.round(bottom)}px`);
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
  syncPanelSpace();
}

function scheduleSync() {
  if (!state || state.frame) return;
  state.frame = window.requestAnimationFrame(() => {
    if (!state) return;
    state.frame = 0;
    syncBottomBar();
  });
}

/**
 * Size changes of the bar (expansion, wrapping) and toast move the dock's
 * top edge without a scroll, resize or transition (e.g. reduced motion), so
 * observe them directly. Disconnected on `pagehide`, re-observed when a page
 * is restored from the back/forward cache.
 */
function observeSize() {
  if (typeof window.ResizeObserver !== 'function') return;
  const observer = new window.ResizeObserver(scheduleSync);
  const observe = () => {
    observer.observe(state.bar);
    observer.observe(state.toast);
  };
  observe();
  state.resizeObserver = observer;
  window.addEventListener('pagehide', () => observer.disconnect());
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) observe();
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

/* ---------- Focus helpers ---------- */

const FOCUSABLE = [
  'a[href]', 'area[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  'summary', 'iframe', 'audio[controls]', 'video[controls]',
  '[contenteditable]:not([contenteditable="false"])', '[tabindex]',
].join(', ');

/**
 * True when `element` may take focus: not disabled, hidden, inert,
 * `display: none`, `visibility: hidden` or an explicit negative tabindex.
 * Native targets (summary, iframe, media controls …) are judged by the
 * attribute, not `tabIndex`, which some engines under-report; `focusFirst`
 * then verifies that focus actually landed.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
function isFocusable(element) {
  if (Number(element.getAttribute('tabindex')) < 0 || element.matches(':disabled')) return false;
  if (element.closest('[inert], [hidden]')) return false;
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ visibilityProperty: true });
  }
  if (window.getComputedStyle(element).visibility === 'hidden') return false;
  for (let node = element; node; node = node.parentElement) {
    if (window.getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/**
 * Focuses the first control inside `container` that actually takes focus:
 * each candidate is focused and kept only if it became `activeElement`.
 *
 * @param {HTMLElement} container
 * @returns {boolean} whether focus landed on a control
 */
function focusFirst(container) {
  return [...container.querySelectorAll(FOCUSABLE)].filter(isFocusable).some((candidate) => {
    candidate.focus();
    return document.activeElement === candidate;
  });
}

/**
 * Id of the bar action that contains `element`, if any.
 *
 * @param {Element} [element]
 * @returns {string}
 */
function ownerOf(element) {
  if (!state || !element || !state.actions.contains(element)) return '';
  return element.closest('[data-bottom-bar-action]')?.dataset.bottomBarAction || '';
}

/**
 * Moves focus somewhere connected when its target has gone: the preferred
 * element, else the first bar control, else `main`.
 *
 * @param {HTMLElement} [preferred]
 */
function focusFallback(preferred) {
  if (!state) return;
  if (preferred?.isConnected) {
    preferred.focus();
    return;
  }
  if (!state.root.hidden && focusFirst(state.actions)) return;
  if (!state.main.hasAttribute('tabindex')) state.main.setAttribute('tabindex', '-1');
  state.main.focus({ preventScroll: true });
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
 * Snapshot of focus at the start of an open. The returned function moves
 * focus to `preferred` (or a fallback) only if the originally focused node
 * has since been detached and focus is now lost (on `body` or nowhere).
 *
 * @param {HTMLElement} [preferred]
 * @returns {function(): void}
 */
function displacedFocusRestorer(preferred) {
  const original = document.activeElement;
  const real = Boolean(original) && original !== document.body;
  return () => {
    if (!real || original.isConnected) return;
    const active = document.activeElement;
    if (!active || active === document.body || active === original) focusFallback(preferred);
  };
}

/**
 * @param {function} [onClose]
 * @param {string} kind
 */
function runTeardown(onClose, kind) {
  try {
    onClose?.();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Bottom bar ${kind} onClose failed:`, error);
  } finally {
    scheduleSync();
  }
}

/**
 * Centers a desktop panel on its launcher, clamped to the viewport.
 *
 * @param {HTMLElement} panel
 * @param {HTMLElement} [launcher]
 */
function positionPanel(panel, launcher) {
  panel.style.removeProperty('--bottom-bar-panel-shift');
  if (!launcher || window.matchMedia?.('(width < 48rem)').matches) return;
  const p = panel.getBoundingClientRect();
  const t = launcher.getBoundingClientRect();
  if (!p.width) return;
  const desired = t.left + t.width / 2 - p.width / 2;
  const clamped = Math.min(
    Math.max(desired, FOCUS_GAP),
    window.innerWidth - p.width - FOCUS_GAP,
  );
  panel.style.setProperty('--bottom-bar-panel-shift', `${Math.round(clamped - p.left)}px`);
}

/**
 * Closes one panel entry. Teardown runs exactly once.
 *
 * @param {object} entry
 * @param {{ restoreFocus?: boolean }} [options]
 */
function closePanel(entry, { restoreFocus } = {}) {
  if (!entry || entry.closed) return;
  entry.closed = true;
  if (state?.panel === entry) {
    state.panel = null;
    state.root.style.removeProperty('--bottom-bar-top');
  }
  const focusWasInside = entry.element.contains(document.activeElement);
  entry.element.remove();
  entry.launcher?.setAttribute('aria-expanded', 'false');
  entry.launcher?.removeAttribute('aria-controls');
  document.removeEventListener('pointerdown', entry.onPointerDown, true);
  if (restoreFocus ?? focusWasInside) focusFallback(entry.launcher);
  runTeardown(entry.onClose, 'panel');
}

/**
 * Closes the open panel, if any.
 *
 * @param {{ restoreFocus?: boolean }} [options] Defaults to returning focus
 *   to the launcher only when focus is inside the panel.
 */
export function closeBottomBarPanel(options = {}) {
  closePanel(state?.panel, options);
}

/**
 * Opens a non-modal panel anchored above the bar. Opening from a control
 * inside the open panel hands off: the new panel replaces it and keeps the
 * original bar launcher (and owner) for focus return.
 *
 * @param {{
 *   trigger?: HTMLElement,
 *   owner?: string,
 *   label: string,
 *   content?: Node|function(HTMLElement, object): void,
 *   className?: string,
 *   closeLabel?: string,
 *   focus?: 'auto'|'first'|'none',
 *   onClose?: function(): void,
 * }} options `focus`: `'auto'` (default) focuses the panel, `'first'` its
 *   first control, `'none'` leaves focus where it is (hover-opened panels).
 * @returns {{ element: HTMLElement, body: HTMLElement, close: function(object=): void }|null}
 *   null when the bar is not ready or the panel was closed while rendering.
 * @throws whatever `content` throws, after rolling the panel back.
 */
export function openBottomBarPanel(options = {}) {
  if (!state) return null;
  const {
    trigger, owner, label, content, className, closeLabel = 'Close', onClose, focus = 'auto',
  } = options;
  const previous = state.panel;
  const handoff = Boolean(previous && trigger && previous.element.contains(trigger));
  const launcher = handoff ? previous.launcher : trigger;
  const ownerId = owner || (handoff ? previous.owner : ownerOf(trigger));
  const restore = displacedFocusRestorer(launcher);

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

  const entry = {
    element, launcher, owner: ownerId, onClose, focus, closed: false,
  };
  const handle = { element, body, close: (opts) => closePanel(entry, opts) };
  close.addEventListener('click', () => closePanel(entry, { restoreFocus: true }));
  entry.onPointerDown = (event) => {
    if (element.contains(event.target) || launcher?.contains(event.target)) return;
    closePanel(entry, { restoreFocus: false });
  };

  // Transactional: reserve the slot before the outgoing teardown runs, so a
  // teardown or builder that opens another panel supersedes this one. Mount
  // only if this entry still owns the slot; a throwing builder rolls back.
  state.panel = entry;
  closePanel(previous, { restoreFocus: false });
  const owns = () => !entry.closed && state.panel === entry;
  if (!owns()) {
    closePanel(entry, { restoreFocus: false });
    restore();
    return null;
  }
  try {
    fillContent(body, content, handle);
  } catch (error) {
    closePanel(entry, { restoreFocus: false });
    restore();
    throw error;
  }
  if (!owns()) {
    closePanel(entry, { restoreFocus: false });
    restore();
    return null;
  }
  // Inserting can run custom element callbacks that close or replace the
  // panel; recheck before wiring listeners or launcher state.
  state.root.prepend(element);
  if (!owns()) {
    closePanel(entry, { restoreFocus: false });
    restore();
    return null;
  }
  if (launcher) {
    launcher.setAttribute('aria-expanded', 'true');
    launcher.setAttribute('aria-controls', element.id);
  }
  document.addEventListener('pointerdown', entry.onPointerDown, true);
  state.tucked = false;
  syncBottomBar();
  positionPanel(element, launcher);
  if (focus === 'first') {
    if (!focusFirst(body)) element.focus();
  } else if (focus !== 'none') {
    element.focus();
  } else {
    restore();
  }
  return handle;
}

/* ---------- Expansion ---------- */

/**
 * Closes one expansion entry. Teardown runs exactly once.
 *
 * @param {object} entry
 * @param {{ restoreFocus?: boolean }} [options] Defaults to returning focus
 *   to the trigger only when focus is inside the expansion.
 */
function closeExpansion(entry, { restoreFocus } = {}) {
  if (!entry || entry.closed) return;
  entry.closed = true;
  if (state?.expansion === entry) {
    state.expansion = null;
    state.root.classList.remove('bottom-bar--expanded');
  }
  const focusWasInside = entry.element.contains(document.activeElement);
  entry.element.remove();
  entry.trigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus ?? focusWasInside) focusFallback(entry.trigger);
  runTeardown(entry.onClose, 'expansion');
}

/**
 * Expands the bar with an inline region above its actions. One at a time.
 *
 * @param {{
 *   trigger?: HTMLElement,
 *   owner?: string,
 *   label: string,
 *   content?: Node|function(HTMLElement, object): void,
 *   focus?: boolean|'auto',
 *   onClose?: function(): void,
 * }} options `focus: 'auto'` (default) moves focus in only after keyboard
 *   activation.
 * @returns {{ element: HTMLElement, body: HTMLElement, close: function(object=): void }|null}
 *   null when the bar is not ready or the expansion was closed while rendering.
 * @throws whatever `content` throws, after rolling the expansion back.
 */
export function expandBottomBar(options = {}) {
  if (!state) return null;
  const {
    trigger, owner, label, content, onClose, focus = 'auto',
  } = options;
  const previous = state.expansion;
  const restore = displacedFocusRestorer(trigger);

  const element = document.createElement('div');
  element.className = 'bottom-bar__expansion';
  element.setAttribute('role', 'region');
  element.setAttribute('aria-label', label || 'Expanded actions');
  const entry = {
    element, trigger, owner: owner || ownerOf(trigger), onClose, closed: false,
  };
  const handle = { element, body: element, close: (opts) => closeExpansion(entry, opts) };
  // Same transaction as panels: reserve, tear down the outgoing entry,
  // render, then mount only if this entry still owns the slot.
  state.expansion = entry;
  closeExpansion(previous, { restoreFocus: false });
  const owns = () => !entry.closed && state.expansion === entry;
  if (!owns()) {
    closeExpansion(entry, { restoreFocus: false });
    restore();
    return null;
  }
  try {
    fillContent(element, content, handle);
  } catch (error) {
    closeExpansion(entry, { restoreFocus: false });
    restore();
    throw error;
  }
  if (!owns()) {
    closeExpansion(entry, { restoreFocus: false });
    restore();
    return null;
  }
  state.bar.prepend(element);
  if (!owns()) {
    closeExpansion(entry, { restoreFocus: false });
    restore();
    return null;
  }
  state.root.classList.add('bottom-bar--expanded');
  trigger?.setAttribute('aria-expanded', 'true');
  state.tucked = false;
  syncBottomBar();

  if (focus === true || (focus === 'auto' && state.keyboard)) {
    if (!focusFirst(element)) {
      element.tabIndex = -1;
      element.focus();
    }
  } else {
    restore();
  }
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
  // Only a mounted panel is dismissed; a reserved incoming one is not.
  if (state.panel?.element.isConnected) closePanel(state.panel, { restoreFocus: false });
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

/**
 * @param {object} action normalized action
 * @param {HTMLElement} item
 * @returns {object}
 */
function actionContext(action, item) {
  return {
    id: action.id,
    template: state.template,
    item,
    bar: state.bar,
    openPanel: (opts = {}) => openBottomBarPanel({ owner: action.id, ...opts }),
    expand: (opts = {}) => expandBottomBar({ owner: action.id, ...opts }),
    announce: announceBottomBar,
    hold: holdBottomBarVisible,
  };
}

/**
 * @param {object} action normalized action
 * @returns {HTMLElement|null} item, or null when rendering failed
 */
function renderItem(action) {
  const item = document.createElement('div');
  item.className = 'bottom-bar__item';
  item.dataset.bottomBarAction = action.id;
  const ctx = actionContext(action, item);
  try {
    const control = typeof action.render === 'function'
      ? action.render(ctx)
      : createControl(action, ctx);
    if (!(control instanceof Node)) return null;
    item.append(control);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Bottom bar action "${action.id}" failed to render:`, error);
    return null;
  }
  return item;
}

/** One reconciliation pass of the rendered actions against the registry. */
function reconcile() {
  const { actions, template, root } = state;
  const list = [...registry.values()]
    .filter((action) => appliesTo(action, template))
    .sort((a, b) => a.order - b.order || a.sequence - b.sequence);

  const next = new Map();
  list.forEach((action) => {
    const current = state.items.get(action.id);
    if (current?.action === action) {
      next.set(action.id, current);
      return;
    }
    const item = renderItem(action);
    if (item) next.set(action.id, { action, item });
  });

  const removed = [...state.items.entries()]
    .filter(([id, entry]) => next.get(id) !== entry)
    .map(([id, entry]) => ({ id, item: entry.item }));
  const gone = new Set(removed.map(({ id }) => id));
  const active = document.activeElement;
  let lostFocus = removed.some(({ item }) => item.contains(active));
  const { panel, expansion } = state;
  if (panel?.owner && gone.has(panel.owner)) {
    lostFocus = lostFocus || panel.element.contains(active);
    closePanel(panel, { restoreFocus: false });
  }
  if (expansion?.owner && gone.has(expansion.owner)) {
    lostFocus = lostFocus || expansion.element.contains(active);
    closeExpansion(expansion, { restoreFocus: false });
  }
  removed.forEach(({ item }) => item.remove());

  let cursor = actions.firstElementChild;
  next.forEach(({ action, item }) => {
    item.classList.toggle('bottom-bar__item--separator-after', Boolean(action.separatorAfter));
    if (item === cursor) cursor = cursor.nextElementSibling;
    else actions.insertBefore(item, cursor);
  });
  state.items = next;

  const empty = next.size === 0;
  root.hidden = empty;
  document.body.classList.toggle('has-bottom-bar', !empty);
  document.documentElement.classList.toggle('has-bottom-bar', !empty);
  if (empty) {
    delete document.body.dataset.bottomBarActions;
    setVisible(false);
  } else {
    document.body.dataset.bottomBarActions = [...next.keys()].join(' ');
    syncBottomBar();
  }
  if (lostFocus) focusFallback();
}

let refreshing = false;
let refreshPending = false;
const MAX_REFRESH_PASSES = 10;

/**
 * Reconciles the rendered actions with the registry by id. Unchanged actions
 * keep their nodes (and focus). A panel or expansion closes, with its
 * teardown, only when its owner action is removed, replaced or unavailable.
 * Hides the bar entirely when no action applies.
 */
export function refreshBottomBar() {
  if (!state) return;
  // Serialized: a teardown that (un)registers during a pass marks the
  // refresh pending, and the outer loop re-reconciles from the registry.
  if (refreshing) {
    refreshPending = true;
    return;
  }
  refreshing = true;
  try {
    let passes = 0;
    do {
      refreshPending = false;
      reconcile();
      passes += 1;
    } while (refreshPending && passes < MAX_REFRESH_PASSES);
    if (refreshPending) {
      refreshPending = false;
      // eslint-disable-next-line no-console
      console.warn('Bottom bar refresh did not settle; actions keep changing during teardown.');
    }
  } finally {
    refreshing = false;
  }
}

/**
 * @param {object} normalized
 * @returns {function(): void} unregister
 */
function addAction(normalized) {
  registry.set(normalized.id, normalized);
  refreshBottomBar();
  return () => {
    if (registry.get(normalized.id) === normalized) {
      registry.delete(normalized.id);
      refreshBottomBar();
    }
  };
}

/**
 * Adds an action. Safe to call before or after the bar initializes. Ids are
 * first come, first served: a reserved built-in id or an id that is already
 * registered is rejected with a console warning, before and after ready.
 * Unregister first to replace an action.
 *
 * @param {object} action See the module header.
 * @returns {function(): void|false} unregister, or false when rejected
 */
export function registerBottomBarAction(action) {
  const normalized = normalizeAction(action);
  if (BOTTOM_BAR_RESERVED_IDS.includes(normalized.id) || registry.has(normalized.id)) {
    // eslint-disable-next-line no-console
    console.warn(`Bottom bar action "${normalized.id}" is reserved or already registered; ignored.`);
    return false;
  }
  return addAction(normalized);
}

/** @param {string} id */
export function unregisterBottomBarAction(id) {
  if (BOTTOM_BAR_RESERVED_IDS.includes(id)) return;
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

/**
 * Download href from `download-link`: a same-origin file (after DA links are
 * normalized to this site) with a file extension. Empty otherwise.
 *
 * @returns {string}
 */
function getDownloadHref() {
  const href = toSiteFileUrl(getMetadata('download-link').trim());
  if (!href) return '';
  try {
    const url = new URL(href);
    if (url.origin !== window.location.origin) return '';
    const last = url.pathname.split('/').filter(Boolean).pop() || '';
    return /\.[a-z0-9]{1,8}$/i.test(last) ? url.href : '';
  } catch {
    return '';
  }
}

/**
 * Whether the page already renders a download control in flow (the article
 * meta Download). The bar never duplicates or hides it, so there is no
 * layout shift.
 *
 * @returns {boolean}
 */
function hasInPageDownload() {
  return Boolean(document.querySelector('main [data-meta-action="download"], main a[download]'));
}

/** @returns {string} Safe Try now href from `try-now-link`, or empty */
function getTryNowHref() {
  return toSafeHttpUrl(getMetadata('try-now-link').trim());
}

function registerBuiltInActions() {
  if (registry.has('download')) return;
  addAction(normalizeAction({
    id: 'download',
    label: 'Download',
    order: BOTTOM_BAR_ORDER.download,
    templates: ['research'],
    isAvailable: () => Boolean(getDownloadHref()) && !hasInPageDownload(),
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
  }));

  addAction(normalizeAction({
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
  }));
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
    items: new Map(),
    keyboard: false,
    resizeObserver: null,
  };

  root.addEventListener('click', (event) => {
    const item = event.target.closest('[data-bottom-bar-action]');
    if (item && event.target.closest('a, button')) {
      trackInteraction(`bottom-bar-${item.dataset.bottomBarAction}`, window.location.href);
    }
  });
  root.addEventListener('focusout', () => window.setTimeout(scheduleSync, 0));
  root.addEventListener('transitionend', scheduleSync);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('pointerdown', () => { state.keyboard = false; }, true);
  doc.addEventListener('keydown', () => { state.keyboard = true; }, true);
  doc.addEventListener('keydown', (event) => {
    const { panel } = state;
    if (event.key !== 'Escape' || !panel || event.defaultPrevented) return;
    event.preventDefault();
    closePanel(panel, { restoreFocus: panel.focus === 'none' ? undefined : true });
  });
  window.addEventListener('scroll', scheduleSync, { passive: true });
  window.addEventListener('resize', scheduleSync);
  window.addEventListener('load', scheduleSync);
  observeSize();

  registerBuiltInActions();
  refreshBottomBar();

  readyDetail = { element: root, template };
  resolveReady(readyDetail);
  doc.dispatchEvent(new CustomEvent(BOTTOM_BAR_READY_EVENT, { detail: readyDetail }));
  return readyDetail;
}
