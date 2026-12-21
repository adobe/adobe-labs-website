/**
 * Private reactions for the Labs bottom bar (PRD `spec-reactions`).
 *
 * Loaded from `scripts.js` inside the `labs-bottom-bar` block, only when page
 * metadata `labs-reactions` is `on`. Registers the `react` action, which is
 * available only when `reactions-endpoint` metadata is a valid endpoint (see
 * `scripts/services/reactions.js`); otherwise no React control is shown.
 *
 * The launcher opens a five-option fan on fine-pointer hover, or on click,
 * tap or keyboard activation. Choosing an option closes the fan and saves it;
 * the launcher shows the choice only after the service confirms it. Choosing
 * the current reaction again removes it. Counts and usernames are never
 * shown, and the choice is not stored in the browser.
 */
import {
  BOTTOM_BAR_ORDER,
  registerBottomBarAction,
} from '../bottom-bar/bottom-bar.js';
import {
  REACTION_IDS,
  getReactionsEndpoint,
  submitReaction,
} from '../../services/reactions.js';

/** The shared reaction set, in display order. */
export const REACTIONS = Object.freeze([
  { id: REACTION_IDS[0], emoji: '👍', label: 'Thumbs up' },
  { id: REACTION_IDS[1], emoji: '👎', label: 'Thumbs down' },
  { id: REACTION_IDS[2], emoji: '❤️', label: 'Love it' },
  { id: REACTION_IDS[3], emoji: '🤔', label: 'Made me think' },
  { id: REACTION_IDS[4], emoji: '🤯', label: 'Mind blown' },
]);

const DEFAULT_EMOJI = '🙂';
const HOVER_CLOSE_MS = 200;
const HOVER_QUERY = '(hover: hover) and (pointer: fine)';

const SUBJECTS = {
  research: 'article',
  experiment: 'experiment',
  sneak: 'Sneak',
  page: 'page',
};

let fanCount = 0;

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * @param {{ reaction: string|null, previous: string|null, ok: boolean }} outcome
 * @returns {string} Status message for the bar's live region
 */
export function reactionMessage({ reaction, previous, ok }) {
  const chosen = REACTIONS.find(({ id }) => id === reaction);
  if (ok) {
    return chosen
      ? `Your ${chosen.label.toLowerCase()} reaction has been recorded.`
      : 'Reaction removed.';
  }
  if (!chosen) return 'Couldn’t remove your reaction. Try again.';
  return previous
    ? 'Couldn’t save your reaction, so your previous one is unchanged. Try again.'
    : 'Couldn’t save your reaction. Try again.';
}

/**
 * Builds the React launcher and its fan. Exported for tests; the bar calls
 * it through the action's `render(ctx)`.
 *
 * @param {object} ctx Bottom bar action context
 * @param {{ submit?: Function, getEndpoint?: Function }} [deps]
 * @returns {HTMLElement}
 */
export function createReactions(ctx, deps = {}) {
  const submit = deps.submit || submitReaction;
  const getEndpoint = deps.getEndpoint || getReactionsEndpoint;
  const announce = (message) => ctx?.announce?.(message);

  fanCount += 1;
  const fanId = `reactions-fan-${fanCount}`;
  const subject = SUBJECTS[ctx?.template] || 'page';

  const root = el('div', 'reactions');
  const launcher = el('button', 'bottom-bar__action reactions__launcher');
  launcher.type = 'button';
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', fanId);
  const icon = el('span', 'bottom-bar__icon reactions__launcher-icon', DEFAULT_EMOJI);
  icon.setAttribute('aria-hidden', 'true');
  const prefix = el('span', 'visually-hidden');
  const label = el('span', 'bottom-bar__label', 'React');
  launcher.append(icon, prefix, label);

  const fan = el('div', 'reactions__fan');
  fan.id = fanId;
  fan.hidden = true;
  fan.setAttribute('role', 'group');
  fan.setAttribute('aria-label', `React to this ${subject}`);

  const options = REACTIONS.map((reaction, index) => {
    const option = el('button', 'reactions__option');
    option.type = 'button';
    option.dataset.reaction = reaction.id;
    option.setAttribute('aria-pressed', 'false');
    option.style.setProperty('--reactions-index', String(index));
    const emoji = el('span', 'reactions__emoji', reaction.emoji);
    emoji.setAttribute('aria-hidden', 'true');
    option.append(emoji, el('span', 'reactions__option-label', reaction.label));
    fan.append(option);
    return option;
  });

  root.append(launcher, fan);

  let selected = null;
  let openedBy = null;
  let pending = false;
  let request = 0;
  let release = null;
  let hoverTimer = 0;
  let pressing = false;

  const isOpen = () => !fan.hidden;
  const focusInside = () => root.contains(document.activeElement);

  function setRoving(target) {
    options.forEach((option) => { option.tabIndex = option === target ? 0 : -1; });
  }

  function syncSelection() {
    const chosen = REACTIONS.find(({ id }) => id === selected);
    options.forEach((option) => {
      option.setAttribute('aria-pressed', String(option.dataset.reaction === selected));
    });
    icon.textContent = chosen ? chosen.emoji : DEFAULT_EMOJI;
    prefix.textContent = chosen ? 'React, current: ' : '';
    label.textContent = chosen ? chosen.label : 'React';
    root.classList.toggle('reactions--selected', Boolean(chosen));
    setRoving(options.find((option) => option.dataset.reaction === selected) || options[0]);
  }

  function setPending(value) {
    pending = value;
    root.classList.toggle('reactions--pending', value);
    if (value) launcher.setAttribute('aria-busy', 'true');
    else launcher.removeAttribute('aria-busy');
    options.forEach((option) => {
      if (value) option.setAttribute('aria-disabled', 'true');
      else option.removeAttribute('aria-disabled');
    });
  }

  /* eslint-disable no-use-before-define */
  function onDocumentPointerDown(event) {
    if (!root.isConnected || !root.contains(event.target)) close();
  }

  function onDocumentKeyDown(event) {
    if (event.key !== 'Escape' || !isOpen()) return;
    event.preventDefault();
    close({ focusLauncher: focusInside() });
  }
  /* eslint-enable no-use-before-define */

  function close({ focusLauncher = false } = {}) {
    window.clearTimeout(hoverTimer);
    if (!isOpen()) return;
    fan.hidden = true;
    openedBy = null;
    root.classList.remove('reactions--open');
    launcher.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    document.removeEventListener('keydown', onDocumentKeyDown);
    release?.();
    release = null;
    if (focusLauncher && root.isConnected) launcher.focus();
  }

  function open(via, { focusOption = false } = {}) {
    window.clearTimeout(hoverTimer);
    if (!isOpen()) {
      fan.hidden = false;
      root.classList.add('reactions--open');
      launcher.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', onDocumentPointerDown, true);
      document.addEventListener('keydown', onDocumentKeyDown);
      release = typeof ctx?.hold === 'function' ? ctx.hold('reactions') : null;
    }
    if (via !== 'hover' || !openedBy) openedBy = via;
    if (focusOption) {
      (options.find((option) => option.tabIndex === 0) || options[0]).focus();
    }
  }

  async function choose(option) {
    if (pending) return;
    const previous = selected;
    const reaction = previous === option.dataset.reaction ? null : option.dataset.reaction;
    close({ focusLauncher: focusInside() });
    setPending(true);
    request += 1;
    const token = request;
    let ok = false;
    try {
      ({ ok } = await submit({ endpoint: getEndpoint(), reaction, previous }));
    } catch {
      ok = false;
    }
    // Ignore a response for a control that was removed or superseded.
    if (token !== request || !root.isConnected) return;
    setPending(false);
    if (ok) {
      selected = reaction;
      syncSelection();
      if (reaction) {
        launcher.classList.remove('reactions__launcher--popped');
        // Restart the confirmation animation (reduced motion: none in CSS).
        launcher.getBoundingClientRect();
        launcher.classList.add('reactions__launcher--popped');
      }
    }
    announce(reactionMessage({ reaction, previous, ok }));
  }

  const canHover = () => Boolean(window.matchMedia?.(HOVER_QUERY)?.matches);

  root.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse' || !canHover()) return;
    open('hover');
  });

  root.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse' || openedBy !== 'hover') return;
    window.clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => {
      if (openedBy === 'hover' && !fan.contains(document.activeElement)) close();
    }, HOVER_CLOSE_MS);
  });

  root.addEventListener('pointerdown', () => {
    pressing = true;
    document.addEventListener('pointerup', () => {
      window.setTimeout(() => { pressing = false; }, 0);
    }, { once: true, capture: true });
  });

  root.addEventListener('focusout', (event) => {
    // Some browsers blur on pointer down without focusing the button; the
    // click that follows handles it, and outside presses close via pointerdown.
    if (pressing || !isOpen()) return;
    if (!event.relatedTarget || !root.contains(event.relatedTarget)) close();
  });

  launcher.addEventListener('animationend', () => {
    launcher.classList.remove('reactions__launcher--popped');
  });

  launcher.addEventListener('click', (event) => {
    const keyboard = event.detail === 0;
    if (isOpen() && openedBy === 'hover' && !keyboard) {
      openedBy = 'click';
      return;
    }
    if (isOpen()) close({ focusLauncher: true });
    else open(keyboard ? 'keyboard' : 'click', { focusOption: keyboard });
  });

  launcher.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp' || (event.key === 'ArrowDown' && isOpen())) {
      event.preventDefault();
      open('keyboard', { focusOption: true });
    }
  });

  fan.addEventListener('click', (event) => {
    const option = event.target.closest('.reactions__option');
    if (option && fan.contains(option)) choose(option);
  });

  fan.addEventListener('keydown', (event) => {
    const index = options.indexOf(document.activeElement);
    if (index < 0) return;
    const rtl = getComputedStyle(root).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next = null;
    if (event.key === forward || event.key === 'ArrowDown') next = (index + 1) % options.length;
    else if (event.key === backward || event.key === 'ArrowUp') next = (index - 1 + options.length) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    if (next === null) return;
    event.preventDefault();
    setRoving(options[next]);
    options[next].focus();
  });

  syncSelection();
  return root;
}

/**
 * Registers the React action. Safe to call before or after the bar is ready.
 *
 * @returns {function(): void|false} unregister, or false when rejected
 */
export default function initReactions() {
  return registerBottomBarAction({
    id: 'react',
    label: 'React',
    order: BOTTOM_BAR_ORDER.react,
    separatorAfter: true,
    isAvailable: () => Boolean(getReactionsEndpoint()),
    render: (ctx) => createReactions(ctx),
  });
}
