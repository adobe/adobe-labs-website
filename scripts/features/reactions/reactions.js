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
  createRequestId,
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

/** Live instances, so unregistering the action can tear them down. */
const instances = new Set();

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
 * @param {{ reaction: string|null, previous: string|null, ok: boolean,
 *   uncertain?: boolean }} outcome
 * @returns {string} Status message for the bar's live region
 */
export function reactionMessage({
  reaction, previous, ok, uncertain = false,
}) {
  const chosen = REACTIONS.find(({ id }) => id === reaction);
  if (ok) {
    return chosen
      ? `Your ${chosen.label.toLowerCase()} reaction has been recorded.`
      : 'Reaction removed.';
  }
  // The change may have reached the service; don't claim it was not saved.
  if (uncertain) {
    return chosen
      ? 'We couldn’t confirm your reaction was saved. Try again.'
      : 'We couldn’t confirm your reaction was removed. Try again.';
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
  let pressTimer = 0;
  let endPress = null;
  // Idempotency key for an unconfirmed change, reused if it is retried.
  let unconfirmed = null;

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
    if (!root.isConnected) {
      close();
      return;
    }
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
    const retry = unconfirmed
      && unconfirmed.reaction === reaction
      && unconfirmed.previous === previous;
    const requestId = retry ? unconfirmed.requestId : createRequestId();
    close({ focusLauncher: focusInside() });
    setPending(true);
    request += 1;
    const token = request;
    let ok = false;
    let uncertain = true;
    try {
      ({ ok, uncertain = false } = await submit({
        endpoint: getEndpoint(), reaction, previous, requestId,
      }));
    } catch {
      ok = false;
      uncertain = true;
    }
    // Ignore a response for a control that was removed or superseded.
    if (token !== request || !root.isConnected) return;
    setPending(false);
    // A refusal of a retry (e.g. 429) says nothing about whether the earlier
    // attempt with this key was applied, so the change stays unconfirmed and
    // keeps its key until the service confirms it.
    if (!ok && retry) uncertain = true;
    unconfirmed = !ok && uncertain ? { reaction, previous, requestId } : null;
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
    announce(reactionMessage({
      reaction, previous, ok, uncertain,
    }));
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

  function stopPressing() {
    if (endPress) {
      document.removeEventListener('pointerup', endPress, true);
      document.removeEventListener('pointercancel', endPress, true);
      endPress = null;
    }
    window.clearTimeout(pressTimer);
  }

  root.addEventListener('pointerdown', () => {
    stopPressing();
    pressing = true;
    endPress = () => {
      stopPressing();
      pressTimer = window.setTimeout(() => { pressing = false; }, 0);
    };
    document.addEventListener('pointerup', endPress, true);
    document.addEventListener('pointercancel', endPress, true);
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
    if (isOpen() && openedBy === 'hover') {
      // Pin a hover-opened fan; from the keyboard, also move focus into it.
      openedBy = keyboard ? 'keyboard' : 'click';
      if (keyboard) open('keyboard', { focusOption: true });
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

  const instance = {
    root,
    destroy() {
      instances.delete(instance);
      close();
      stopPressing();
      pressing = false;
      request += 1;
    },
  };
  instances.add(instance);
  return root;
}

/** Closes every live fan and releases its listeners and bar hold. */
function destroyInstances() {
  [...instances].forEach((instance) => instance.destroy());
}

/**
 * Registers the React action. Safe to call before or after the bar is ready.
 *
 * @returns {function(): void|false} unregister, or false when rejected
 */
export default function initReactions() {
  const unregister = registerBottomBarAction({
    id: 'react',
    label: 'React',
    order: BOTTOM_BAR_ORDER.react,
    separatorAfter: true,
    isAvailable: () => {
      const available = Boolean(getReactionsEndpoint());
      // The bar removes an unavailable item without a teardown hook, so close
      // any open fan here (releases its bar hold and document listeners).
      if (!available) destroyInstances();
      return available;
    },
    render: (ctx) => {
      // A re-render replaces the previous control; don't leave it holding the bar.
      destroyInstances();
      return createReactions(ctx);
    },
  });
  if (typeof unregister !== 'function') return unregister;
  return () => {
    destroyInstances();
    return unregister();
  };
}
