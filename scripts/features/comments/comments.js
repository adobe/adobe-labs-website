/**
 * Labs comments (PRD `spec-comments`): a Comment action in the bottom bar
 * that opens a labeled feedback form and sends it privately to the Labs team.
 *
 * Loaded from `scripts.js` only when `labs-bottom-bar` and `labs-comments`
 * are both `on`. The action appears only when `comments-endpoint` metadata
 * is a valid absolute https URL; otherwise nothing is rendered.
 *
 * - Blank or whitespace-only comments and comments over the character limit
 *   (`comments-max-length`, default 2000) are not sent.
 * - Success is shown only after a confirmed service response. A failure
 *   keeps the text for retry; a second send is ignored while one is pending.
 * - The draft lives in memory for this page view only. Nothing is stored on
 *   the device, and other readers' comments are never shown.
 *
 * `openCommentPanel({ trigger, passage })` lets a passage action (e.g. the
 * highlight toolbar) open the same form with the selected text as context.
 */
import { getMetadata } from '../../aem.js';
import {
  BOTTOM_BAR_ORDER,
  announceBottomBar,
  openBottomBarPanel,
  registerBottomBarAction,
} from '../bottom-bar/bottom-bar.js';
import { getCommentsEndpoint, submitComment } from '../../services/comments.js';

export const COMMENT_ACTION_ID = 'comment';
export const DEFAULT_MAX_LENGTH = 2000;
const MAX_LENGTH_CEILING = 10000;
const PASSAGE_MAX_LENGTH = 1000;

// Contexts are keyed by the full passage; only the shown/sent excerpt is cut.
const excerpt = (key) => key.slice(0, PASSAGE_MAX_LENGTH);
const NEAR_LIMIT = 100;

export const COPY = Object.freeze({
  action: 'Comment',
  title: 'Leave a comment',
  purpose: 'Your feedback helps us improve Adobe Labs.',
  privacy: 'Comments go privately to the Adobe Labs team and aren’t posted on this page.',
  field: 'Your comment',
  passage: 'About this passage',
  send: 'Send feedback',
  sending: 'Sending…',
  close: 'Close comment form',
  empty: 'Enter a comment before sending.',
  failure: 'We couldn’t send your feedback. Please try again.',
  success: 'Thanks for sharing your feedback.',
  passageSuccess: 'Thanks for sharing your feedback on this passage.',
});

const ICON = '<svg viewBox="0 0 20 20" width="20" height="20" focusable="false"><path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h11A1.5 1.5 0 0 1 17 4.5v8a1.5 1.5 0 0 1-1.5 1.5H8l-4 3v-3h.5A1.5 1.5 0 0 1 3 12.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';

/**
 * In-memory session for this page view. `passage` is the current context
 * (`''` for a general comment); `ui` is the mounted form, if any.
 * @type {{ passage: string, ui: object|null, handle: object|null }}
 */
const session = { passage: '', ui: null, handle: null };

/**
 * Draft and in-flight send per context, keyed by the full, untruncated
 * passage text (`''` for a
 * general comment), so switching passages never reuses or drops another
 * passage's draft or pending send. Memory only; nothing is stored.
 * @type {Map<string, { draft: string, pending: object|null }>}
 */
const contexts = new Map();

function contextFor(key) {
  if (!contexts.has(key)) contexts.set(key, { draft: '', pending: null });
  return contexts.get(key);
}

/**
 * @returns {boolean} True only when the page opts in (`labs-comments: on`)
 *   and `comments-endpoint` is valid.
 */
export function isCommentsEnabled() {
  if (getMetadata('labs-comments').trim().toLowerCase() !== 'on') return false;
  return Boolean(getCommentsEndpoint());
}

let unregister = null;
let uid = 0;

/** @returns {number} Character limit from `comments-max-length`, else the default. */
export function getMaxLength() {
  const value = Number.parseInt(getMetadata('comments-max-length'), 10);
  if (!Number.isFinite(value) || value < 1) return DEFAULT_MAX_LENGTH;
  return Math.min(value, MAX_LENGTH_CEILING);
}

const format = (n) => n.toLocaleString('en-US');

/**
 * @param {number} length
 * @param {number} max
 * @returns {string}
 */
export function countText(length, max) {
  const left = max - length;
  if (left < 0) {
    const over = -left;
    return `${format(over)} character${over === 1 ? '' : 's'} over the limit`;
  }
  return `${format(left)} character${left === 1 ? '' : 's'} left`;
}

const tooLongText = (max) => `Shorten your comment to ${format(max)} characters or fewer.`;

function setError(ui, message) {
  ui.error.textContent = message;
  if (message) ui.textarea.setAttribute('aria-invalid', 'true');
  else ui.textarea.removeAttribute('aria-invalid');
}

function updateCount(ui, { announce = false } = {}) {
  const { length } = ui.textarea.value;
  const text = countText(length, ui.max);
  const band = (() => {
    if (length > ui.max) return 'over';
    if (ui.max - length <= NEAR_LIMIT) return 'near';
    return 'ok';
  })();
  ui.counter.textContent = text;
  ui.counter.classList.toggle('comments__count--over', band === 'over');
  // Announce only when crossing into a new band, not on every keystroke.
  if (announce && band !== ui.band && band !== 'ok') ui.countStatus.textContent = text;
  if (band === 'ok') ui.countStatus.textContent = '';
  ui.band = band;
}

function setBusy(ui, busy) {
  ui.textarea.readOnly = busy;
  ui.form.setAttribute('aria-busy', String(busy));
  // aria-disabled (not disabled) keeps focus on the button while sending.
  if (busy) ui.submit.setAttribute('aria-disabled', 'true');
  else ui.submit.removeAttribute('aria-disabled');
  ui.submitLabel.textContent = busy ? COPY.sending : COPY.send;
}

function renderPassage(ui) {
  ui.passage.replaceChildren();
  ui.passage.hidden = !ui.key;
  if (!ui.key) return;
  const label = document.createElement('p');
  label.className = 'comments__passage-label';
  label.textContent = COPY.passage;
  const quote = document.createElement('blockquote');
  quote.className = 'comments__passage-text';
  quote.textContent = excerpt(ui.key);
  ui.passage.append(label, quote);
}

function showContext(ui, key) {
  const context = contextFor(key);
  ui.key = key;
  ui.textarea.value = context.draft;
  renderPassage(ui);
  updateCount(ui);
  setBusy(ui, Boolean(context.pending));
}

async function send(ui) {
  const { key } = ui;
  const context = contextFor(key);
  if (context.pending) return;
  const text = ui.textarea.value;
  if (!text.trim()) {
    setError(ui, COPY.empty);
    ui.textarea.focus();
    return;
  }
  if (text.length > ui.max) {
    setError(ui, tooLongText(ui.max));
    ui.textarea.focus();
    return;
  }

  const token = {};
  context.pending = token;
  context.draft = text;
  setError(ui, '');
  ui.status.textContent = '';
  setBusy(ui, true);

  const result = await submitComment({
    endpoint: getCommentsEndpoint(),
    comment: text,
    passage: excerpt(key),
  });
  if (context.pending !== token) return;
  context.pending = null;

  if (result.ok) {
    if (key) contexts.delete(key);
    else context.draft = '';
    if (session.passage === key) session.passage = '';
  }
  const message = (() => {
    if (!result.ok) return COPY.failure;
    return key ? COPY.passageSuccess : COPY.success;
  })();

  // The form may now show another passage; then announce through the bar.
  const current = session.ui && session.ui.key === key ? session.ui : null;
  if (!current) {
    announceBottomBar(message);
    return;
  }
  setBusy(current, false);
  if (result.ok) {
    showContext(current, session.passage);
    current.status.textContent = message;
  } else {
    // role="alert" announces it; focus stays where the reader left it.
    current.error.textContent = message;
  }
}

/**
 * Builds the form into a panel body.
 * @param {HTMLElement} body
 * @returns {object} ui references
 */
function buildForm(body) {
  uid += 1;
  const id = `comments-${uid}`;
  const max = getMaxLength();

  const root = document.createElement('div');
  root.className = 'comments';

  const title = document.createElement('h2');
  title.className = 'comments__title';
  title.id = `${id}-title`;
  title.textContent = COPY.title;

  const purpose = document.createElement('p');
  purpose.className = 'comments__purpose';
  purpose.id = `${id}-purpose`;
  purpose.textContent = COPY.purpose;

  const privacy = document.createElement('p');
  privacy.className = 'comments__privacy';
  privacy.textContent = COPY.privacy;

  const passage = document.createElement('div');
  passage.className = 'comments__passage';

  const form = document.createElement('form');
  form.className = 'comments__form';
  form.noValidate = true;
  form.setAttribute('aria-labelledby', title.id);

  const label = document.createElement('label');
  label.className = 'comments__label';
  label.htmlFor = `${id}-input`;
  label.textContent = COPY.field;

  const textarea = document.createElement('textarea');
  textarea.className = 'comments__input';
  textarea.id = `${id}-input`;
  textarea.name = 'comment';
  textarea.rows = 4;
  textarea.required = true;
  textarea.autocomplete = 'off';
  textarea.setAttribute('aria-describedby', `${id}-error ${id}-count`);

  const counter = document.createElement('p');
  counter.className = 'comments__count';
  counter.id = `${id}-count`;

  const countStatus = document.createElement('p');
  countStatus.className = 'comments__count-status visually-hidden';
  countStatus.setAttribute('role', 'status');

  const error = document.createElement('p');
  error.className = 'comments__error';
  error.id = `${id}-error`;
  error.setAttribute('role', 'alert');

  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'button comments__submit';
  const submitLabel = document.createElement('span');
  submitLabel.textContent = COPY.send;
  submit.append(submitLabel);

  const status = document.createElement('p');
  status.className = 'comments__status';
  status.setAttribute('role', 'status');

  const actions = document.createElement('div');
  actions.className = 'comments__actions';
  actions.append(submit);

  form.append(label, textarea, counter, countStatus, error, actions, status);
  root.append(title, purpose, privacy, passage, form);
  body.append(root);

  const ui = {
    root, form, textarea, counter, countStatus, error, status, submit, submitLabel, passage, max, band: 'ok', key: '',
  };
  showContext(ui, session.passage);

  textarea.addEventListener('input', () => {
    const context = contextFor(ui.key);
    if (context.pending) return;
    context.draft = textarea.value;
    updateCount(ui, { announce: true });
    if (ui.error.textContent && textarea.value.trim() && textarea.value.length <= ui.max) setError(ui, '');
    if (ui.status.textContent) ui.status.textContent = '';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send(ui);
  });
  return ui;
}

/**
 * Opens the comment form.
 * @param {{ trigger?: HTMLElement, passage?: string, focus?: string,
 *   open?: function }} [options] `open` defaults to `openBottomBarPanel`
 *   (the bar action passes `ctx.openPanel`).
 * @returns {object|null} Panel handle, or null when comments are unavailable
 *   (`labs-comments` not `on` or no valid endpoint), so external callers
 *   such as the highlight toolbar can't bypass the page opt-in.
 */
export function openCommentPanel({
  trigger, passage, focus, open = openBottomBarPanel,
} = {}) {
  if (!isCommentsEnabled()) return null;
  const launcher = trigger
    || document.querySelector(`[data-bottom-bar-action="${COMMENT_ACTION_ID}"] .bottom-bar__action`);
  if (!launcher) return null;
  if (typeof passage === 'string') {
    session.passage = passage.trim();
  }

  let ui = null;
  const handle = open({
    trigger: launcher,
    owner: COMMENT_ACTION_ID,
    label: COPY.title,
    closeLabel: COPY.close,
    className: 'comments-panel',
    ...(focus ? { focus } : {}),
    content: (body) => { ui = buildForm(body); },
    onClose: () => {
      if (session.ui === ui) {
        session.ui = null;
        session.handle = null;
      }
    },
  });
  if (handle && ui) {
    session.ui = ui;
    session.handle = handle;
  }
  return handle;
}

/**
 * Registers the Comment action. Safe to call more than once.
 * @returns {function|false} unregister, or false when rejected
 */
export default function initComments() {
  if (unregister) return unregister;
  const result = registerBottomBarAction({
    id: COMMENT_ACTION_ID,
    label: COPY.action,
    icon: ICON,
    order: BOTTOM_BAR_ORDER.comment,
    isAvailable: isCommentsEnabled,
    onActivate: (event, ctx) => {
      const trigger = event.currentTarget;
      if (trigger.getAttribute('aria-expanded') === 'true' && session.handle) {
        session.handle.close({ restoreFocus: true });
        return;
      }
      openCommentPanel({ trigger, open: ctx.openPanel });
    },
  });
  if (result) {
    unregister = () => {
      result();
      unregister = null;
    };
  }
  return unregister || false;
}
