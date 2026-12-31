/**
 * @file Ask Adobe Labs panel. Loaded by the header on the first click of its
 * "Ask Adobe Labs" button, never on page load.
 *
 * A modal `<dialog>`: focus moves to the question field on open, Tab stays in
 * the panel, Escape stops a running request (or closes when idle), and focus
 * returns to the launcher on close. Every answer comes from the assistant
 * service with named, approved Labs sources; the panel never invents one.
 * Service text is only ever written with `textContent`.
 *
 * Page metadata:
 * - `labs-assistant-questions`: suggested questions, separated by `|`
 * - `labs-assistant-scope`: name of "this page" in the scope switch
 */
import { getMetadata, loadCSS } from '../../aem.js';
import { askAssistant, AssistantError, MAX_QUESTION_LENGTH } from '../../services/assistant.js';
import { fromHTML } from '../../utils/utils.js';

/** Default suggested questions when the page doesn't set its own. */
export const DEFAULT_QUESTIONS = [
  'What is a Sneak?',
  'What can I try in the Playground?',
  'How do I give feedback on an experiment?',
];

/** Most suggested questions shown. */
const MAX_QUESTIONS = 4;

/** Class added to a page element after "Show on page". */
export const MARK_CLASS = 'ask-labs-marked';

/** Elements "Show on page" can match a cited passage against. */
const PASSAGE_SELECTOR = 'p, li, h2, h3, h4, h5, h6, blockquote, figcaption, td, dd';

/** Spectrum 2 style icons, 20px. */
const ICONS = {
  add: '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10 3.25a.75.75 0 0 1 .75.75v5.25H16a.75.75 0 0 1 0 1.5h-5.25V16a.75.75 0 0 1-1.5 0v-5.25H4a.75.75 0 0 1 0-1.5h5.25V4a.75.75 0 0 1 .75-.75"/></svg>',
  close: '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M11.06 10.002 16.267 4.796a.75.75 0 1 0-1.06-1.061L10 8.941 4.793 3.735a.75.75 0 1 0-1.06 1.06l5.206 5.207-5.206 5.206a.75.75 0 1 0 1.06 1.06L10 11.063l5.207 5.206a.75.75 0 1 0 1.06-1.06z"/></svg>',
};

/** Messages for each failure kind. */
const ERROR_COPY = {
  timeout: 'That took too long to answer. Try again in a moment.',
  network: 'Ask Adobe Labs isn’t available right now. Check your connection and try again.',
  default: 'Ask Adobe Labs isn’t available right now. Try again in a moment.',
};

/** The one panel on the page. */
let panel;

/**
 * Short one-line text, or empty.
 *
 * @param {string} value Raw text
 * @param {number} max Longest length
 * @returns {string}
 */
function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Suggested questions from page metadata, else the defaults.
 *
 * @returns {string[]}
 */
export function getSuggestedQuestions() {
  const authored = (getMetadata('labs-assistant-questions') || '')
    .split('|')
    .map((question) => clip(question, MAX_QUESTION_LENGTH))
    .filter(Boolean);
  return (authored.length ? authored : DEFAULT_QUESTIONS).slice(0, MAX_QUESTIONS);
}

/**
 * Name of the current page for the scope switch.
 *
 * @returns {string}
 */
function getPageScopeLabel() {
  return clip(getMetadata('labs-assistant-scope') || getMetadata('og:title') || document.title, 40)
    || 'This page';
}

/**
 * Whether the user asked for reduced motion.
 *
 * @returns {boolean}
 */
function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Keyboard-reachable elements in `root`, in order.
 *
 * @param {Element} root Container
 * @returns {HTMLElement[]}
 */
function focusables(root) {
  return [...root.querySelectorAll('a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && !el.closest('[hidden]'));
}

/**
 * Element on this page a source points at: its `#id`, or the first block of
 * page text that contains its cited passage. Null when it isn't on this page.
 *
 * @param {{ url: string, passage: string }} source Normalized source
 * @returns {HTMLElement|null}
 */
export function findSourceTarget(source) {
  let url;
  try {
    url = new URL(source.url, window.location.href);
  } catch {
    return null;
  }
  const strip = (path) => path.replace(/\/$/, '') || '/';
  if (strip(url.pathname) !== strip(window.location.pathname)) return null;
  const main = document.querySelector('main');
  if (!main) return null;

  let id = '';
  try {
    id = decodeURIComponent(url.hash.slice(1).split(':~:')[0]);
  } catch { /* undecodable fragment (e.g. `#100%`): fall back to the passage */ }
  if (id) {
    const byId = document.getElementById(id);
    if (byId && main.contains(byId)) return byId;
  }
  const passage = clip(source.passage, 120).replace(/…$/, '').toLowerCase();
  if (!passage) return null;
  return [...main.querySelectorAll(PASSAGE_SELECTOR)]
    .find((el) => el.textContent.replace(/\s+/g, ' ').toLowerCase().includes(passage)) || null;
}

/**
 * Text fragment directive for a cited passage: the whole passage when short,
 * else `start,end` from its first and last words. Empty without a passage.
 *
 * @param {string} passage Cited passage
 * @returns {string} e.g. `:~:text=start,end`
 */
export function textFragment(passage) {
  const words = String(passage || '').replace(/…$/, '').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const encode = (text) => encodeURIComponent(text).replace(/[-,&]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const parts = words.length <= 8
    ? [words.join(' ')]
    : [words.slice(0, 4).join(' '), words.slice(-4).join(' ')];
  return `:~:text=${parts.map(encode).join(',')}`;
}

/**
 * Link to a source, with a text fragment so the browser highlights the cited
 * passage on arrival. A section hash is kept: `#id:~:text=…`.
 *
 * @param {{ url: string, passage: string }} source Normalized source
 * @returns {string}
 */
export function sourceHref(source) {
  const url = new URL(source.url);
  const id = url.hash.slice(1).split(':~:')[0];
  const fragment = textFragment(source.passage);
  url.hash = '';
  return id || fragment ? `${url.href}#${id}${fragment}` : url.href;
}

/**
 * Builds the dialog.
 *
 * @returns {HTMLDialogElement}
 */
function buildDialog() {
  const pageLabel = getPageScopeLabel();
  const dialog = fromHTML(`
    <dialog class="ask-labs" id="ask-labs" aria-labelledby="ask-labs-title" aria-describedby="ask-labs-note">
      <div class="ask-labs__surface">
        <div class="ask-labs__head">
          <h2 class="ask-labs__title" id="ask-labs-title">Ask Adobe Labs</h2>
          <button type="button" class="ask-labs__icon-button ask-labs__new" aria-label="New conversation">${ICONS.add}</button>
          <button type="button" class="ask-labs__icon-button ask-labs__close" aria-label="Close Ask Adobe Labs">${ICONS.close}</button>
        </div>
        <div class="ask-labs__scope" role="group" aria-labelledby="ask-labs-scope-label">
          <span class="ask-labs__scope-label" id="ask-labs-scope-label">Look in</span>
          <button type="button" class="ask-labs__scope-option" data-scope="page" aria-pressed="true"></button>
          <button type="button" class="ask-labs__scope-option" data-scope="all" aria-pressed="false">All of Labs</button>
        </div>
        <div class="ask-labs__thread">
          <div class="ask-labs__empty">
            <h3 class="ask-labs__empty-title">What do you want to know?</h3>
            <p class="ask-labs__empty-text">Choose a question to see an answer and its source.</p>
            <ul class="ask-labs__suggestions" aria-label="Suggested questions"></ul>
          </div>
          <div class="ask-labs__turns"></div>
        </div>
        <p class="visually-hidden ask-labs__status" role="status" aria-live="polite"></p>
        <form class="ask-labs__form" novalidate>
          <label class="ask-labs__label" for="ask-labs-input">Ask a question</label>
          <div class="ask-labs__field">
            <input class="ask-labs__input" id="ask-labs-input" name="question" type="text"
              autocomplete="off" enterkeyhint="send" maxlength="${MAX_QUESTION_LENGTH}">
            <button type="submit" class="button ask-labs__send">Ask</button>
          </div>
          <p class="ask-labs__note" id="ask-labs-note">Answers cite Adobe Labs pages and link to their sources.</p>
        </form>
      </div>
    </dialog>
  `);
  dialog.querySelector('[data-scope="page"]').textContent = pageLabel;
  dialog.querySelector('[data-scope="page"]').dataset.label = pageLabel;
  return dialog;
}

/**
 * List of suggested-question buttons.
 *
 * @param {string[]} questions Questions
 * @param {HTMLUListElement} [list] List to fill
 * @returns {HTMLUListElement}
 */
function buildSuggestions(questions, list = document.createElement('ul')) {
  list.classList.add('ask-labs__suggestions');
  list.replaceChildren(...questions.map((question) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ask-labs__suggestion';
    button.dataset.question = question;
    button.textContent = question;
    item.append(button);
    return item;
  }));
  return list;
}

/**
 * Creates the panel controller.
 *
 * @returns {object} Panel API
 */
function createPanel() {
  loadCSS(`${window.hlx?.codeBasePath ?? ''}/styles/features/ask-labs.css`);
  const dialog = buildDialog();
  document.body.append(dialog);

  const input = dialog.querySelector('.ask-labs__input');
  const send = dialog.querySelector('.ask-labs__send');
  const status = dialog.querySelector('.ask-labs__status');
  const empty = dialog.querySelector('.ask-labs__empty');
  const turns = dialog.querySelector('.ask-labs__turns');
  const thread = dialog.querySelector('.ask-labs__thread');
  const scopeButtons = [...dialog.querySelectorAll('.ask-labs__scope-option')];
  const questions = getSuggestedQuestions();
  buildSuggestions(questions, dialog.querySelector('.ask-labs__suggestions'));

  const state = {
    launcher: null,
    endpoint: '',
    scope: 'page',
    controller: null,
    turn: null,
    turnCount: 0,
    escapeHandled: false,
  };

  const announce = (message) => {
    status.textContent = message;
  };

  const isBusy = () => Boolean(state.controller);

  /** Controls that change the question or its scope; locked while pending. */
  const payloadControls = () => [
    input,
    ...scopeButtons,
    ...dialog.querySelectorAll('.ask-labs__suggestion, .ask-labs__retry'),
  ];

  const setBusy = (busy) => {
    const controls = payloadControls();
    if (busy && controls.includes(document.activeElement)) send.focus();
    controls.forEach((control) => { control.disabled = busy; });
    dialog.classList.toggle('ask-labs--busy', busy);
    send.textContent = busy ? 'Stop' : 'Ask';
    send.classList.toggle('ask-labs__send--stop', busy);
    thread.setAttribute('aria-busy', String(busy));
  };

  const setScope = (scope) => {
    state.scope = scope === 'all' ? 'all' : 'page';
    scopeButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.scope === state.scope));
    });
    const { label } = scopeButtons[0].dataset;
    input.placeholder = state.scope === 'all' ? 'Ask about anything on Labs' : `Ask about ${label}`;
  };

  /**
   * Stops the pending request and invalidates its token, so a late response
   * is ignored. The turn shows "Stopped" and the question returns to the field.
   */
  const stop = () => {
    const { controller, turn } = state;
    if (!controller) return;
    state.controller = null;
    state.turn = null;
    controller.abort();
    setBusy(false);
    if (turn?.isConnected) {
      // eslint-disable-next-line no-use-before-define
      renderResponse(turn, 'stopped');
      if (!input.value) input.value = turn.dataset.question || '';
      announce('Stopped.');
    }
  };

  /**
   * Marks a page element, scrolls it below the sticky header, and focuses it.
   *
   * @param {HTMLElement} target Page element
   */
  const showOnPage = (target) => {
    document.querySelectorAll(`.${MARK_CLASS}`).forEach((el) => el.classList.remove(MARK_CLASS));
    // eslint-disable-next-line no-use-before-define
    close({ returnFocus: false });
    target.classList.add(MARK_CLASS);
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
      target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
    }
    target.scrollIntoView?.({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  };

  /**
   * Cited answer: text paragraphs and a numbered source list.
   *
   * @param {HTMLElement} body Response body
   * @param {{ answer: string, sources: object[] }} result Normalized answer
   */
  const renderAnswer = (body, result) => {
    const answer = document.createElement('div');
    answer.className = 'ask-labs__answer';
    result.answer.split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean).forEach((text) => {
      const p = document.createElement('p');
      p.textContent = text;
      answer.append(p);
    });

    const heading = document.createElement('h4');
    heading.className = 'ask-labs__sources-title';
    heading.textContent = result.sources.length === 1 ? 'Source' : 'Sources';
    const list = document.createElement('ol');
    list.className = 'ask-labs__sources';
    result.sources.forEach((source) => {
      try {
        // eslint-disable-next-line no-use-before-define
        list.append(renderSource(source, list.children.length + 1));
      } catch { /* skip a source that can't be shown; keep the rest */ }
    });
    if (!list.children.length) throw new Error('No source could be shown');
    body.append(answer, heading, list);
  };

  /**
   * One numbered source.
   *
   * @param {{ title: string, url: string, section: string, passage: string }} source
   * @param {number} position Position in the list
   * @returns {HTMLLIElement}
   */
  const renderSource = (source, position) => {
    const item = document.createElement('li');
    item.className = 'ask-labs__source';
    const number = document.createElement('span');
    number.className = 'ask-labs__source-number';
    number.setAttribute('aria-hidden', 'true');
    number.textContent = String(position);
    const link = document.createElement('a');
    link.className = 'ask-labs__source-link';
    link.href = sourceHref(source);
    link.textContent = source.title;
    const target = findSourceTarget(source);
    const detail = [source.section, target ? 'this page' : ''].filter(Boolean).join(' · ');
    item.append(number, link);
    if (detail) {
      const meta = document.createElement('span');
      meta.className = 'ask-labs__source-meta';
      meta.textContent = detail;
      item.append(meta);
    }
    if (source.passage) {
      const quote = document.createElement('q');
      quote.className = 'ask-labs__source-passage';
      quote.textContent = clip(source.passage, 160);
      item.append(quote);
    }
    if (target) {
      const show = document.createElement('button');
      show.type = 'button';
      show.className = 'ask-labs__show';
      show.textContent = 'Show on page';
      show.setAttribute('aria-label', `Show on page: ${source.title}`);
      show.addEventListener('click', () => showOnPage(target));
      item.append(show);
    }
    return item;
  };

  /**
   * Fills a turn's response for one outcome.
   *
   * @param {HTMLElement} turn Turn element
   * @param {string} kind `loading`, `answered`, `no-answer`, `error`, or `stopped`
   * @param {object} [detail] Answer or error
   */
  const renderResponse = (turn, kind, detail = {}) => {
    const response = turn.querySelector('.ask-labs__response');
    response.className = `ask-labs__response ask-labs__response--${kind}`;
    const meta = document.createElement('p');
    meta.className = 'ask-labs__meta';
    const body = document.createElement('div');
    body.className = 'ask-labs__body';
    const text = (value) => {
      const p = document.createElement('p');
      p.className = 'ask-labs__message';
      p.textContent = value;
      body.append(p);
    };

    if (kind === 'loading') {
      meta.textContent = 'Finding an answer…';
    } else if (kind === 'answered') {
      const count = detail.sources.length;
      meta.textContent = `Answer · ${count} ${count === 1 ? 'source' : 'sources'}`;
      renderAnswer(body, detail);
    } else if (kind === 'no-answer') {
      meta.textContent = 'No matching answer';
      text('I couldn’t find an answer to that question. Try one of the suggested questions or ask about a named project.');
      const list = buildSuggestions(questions);
      list.setAttribute('aria-label', 'Suggested questions');
      body.append(list);
    } else if (kind === 'stopped') {
      meta.textContent = 'Stopped';
      text('You stopped this answer. Your question is back in the field.');
    } else {
      meta.textContent = 'Couldn’t get an answer';
      text(ERROR_COPY[detail.kind] || ERROR_COPY.default);
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'ask-labs__retry';
      retry.textContent = 'Try again';
      // eslint-disable-next-line no-use-before-define
      retry.addEventListener('click', () => {
        // eslint-disable-next-line no-use-before-define
        if (!isBusy()) ask(turn.dataset.question, turn);
      });
      body.append(retry);
    }
    response.replaceChildren(meta, body);
  };

  /**
   * Asks one question and renders the outcome in its turn.
   *
   * @param {string} raw Question text
   * @param {HTMLElement} [existing] Turn to reuse (retry)
   * @returns {Promise<void>}
   */
  const ask = async (raw, existing) => {
    const question = clip(raw, MAX_QUESTION_LENGTH);
    if (isBusy()) return;
    if (!question) {
      input.focus();
      return;
    }
    empty.hidden = true;

    let turn = existing;
    if (!turn) {
      state.turnCount += 1;
      const id = `ask-labs-q-${state.turnCount}`;
      turn = fromHTML(`
        <article class="ask-labs__turn" aria-labelledby="${id}">
          <p class="ask-labs__question" id="${id}"></p>
          <div class="ask-labs__response"></div>
        </article>
      `);
      turn.querySelector('.ask-labs__question').textContent = question;
      turn.dataset.question = question;
      turns.append(turn);
      input.value = '';
    }
    renderResponse(turn, 'loading');
    turn.scrollIntoView?.({ block: 'end', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    announce('Finding an answer…');

    const controller = new AbortController();
    state.controller = controller;
    state.turn = turn;
    setBusy(true);
    let kind;
    let detail;
    try {
      detail = await askAssistant(
        { question, scope: state.scope, page: window.location.pathname },
        { endpoint: state.endpoint, signal: controller.signal },
      );
      kind = detail.status;
    } catch (error) {
      detail = error instanceof AssistantError ? error : new AssistantError('network', error?.message);
      kind = detail.kind === 'aborted' ? 'stopped' : 'error';
    }
    // Stopped, closed, or reset: this response is stale.
    if (state.controller !== controller) return;
    state.controller = null;
    state.turn = null;
    setBusy(false);
    try {
      renderResponse(turn, kind, detail);
    } catch {
      kind = 'error';
      detail = new AssistantError('invalid', 'Answer could not be shown');
      renderResponse(turn, kind, detail);
    }
    // Move focus only if it is still where `setBusy` put it, inside the panel.
    if (document.activeElement === send) input.focus();
    if (kind === 'answered') {
      const count = detail.sources.length;
      announce(`Answer ready with ${count} ${count === 1 ? 'source' : 'sources'}.`);
    } else if (kind === 'no-answer') {
      announce('No matching answer.');
    } else if (kind === 'stopped') {
      announce('Stopped.');
      if (!input.value) input.value = question;
    } else {
      announce(ERROR_COPY[detail.kind] || ERROR_COPY.default);
      if (!input.value) input.value = question;
    }
  };

  /** Clears the thread back to the suggested questions. */
  const reset = () => {
    stop();
    turns.replaceChildren();
    empty.hidden = false;
    input.value = '';
    announce('New conversation.');
    input.focus();
  };

  /**
   * Closes the panel.
   *
   * @param {{ returnFocus?: boolean }} [options]
   */
  const close = ({ returnFocus = true } = {}) => {
    if (!dialog.open && !dialog.hasAttribute('open')) return;
    stop();
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    state.launcher?.setAttribute('aria-expanded', 'false');
    if (returnFocus) state.launcher?.focus();
  };

  /** Escape: stop a running answer, otherwise close. */
  const onEscape = () => {
    if (isBusy()) stop();
    else close();
  };

  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      state.escapeHandled = true;
      setTimeout(() => { state.escapeHandled = false; });
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusables(dialog);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialog.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // Other close requests (e.g. Android back) arrive as `cancel` without a keydown.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!state.escapeHandled) onEscape();
  });

  // Clicking the backdrop (the dialog box outside its surface) closes.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  dialog.addEventListener('click', (event) => {
    const suggestion = event.target.closest('.ask-labs__suggestion');
    if (suggestion && !suggestion.disabled && !isBusy()) ask(suggestion.dataset.question);
  });

  dialog.querySelector('.ask-labs__close').addEventListener('click', () => close());
  dialog.querySelector('.ask-labs__new').addEventListener('click', reset);
  scopeButtons.forEach((button) => {
    button.addEventListener('click', () => setScope(button.dataset.scope));
  });

  dialog.querySelector('.ask-labs__form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (isBusy()) {
      stop();
      return;
    }
    ask(input.value);
  });

  setScope('page');

  return {
    dialog,
    close,
    /**
     * @param {{ launcher?: HTMLElement, endpoint: string }} options
     */
    open({ launcher, endpoint }) {
      state.launcher = launcher || null;
      state.endpoint = endpoint;
      document.querySelectorAll(`.${MARK_CLASS}`).forEach((el) => el.classList.remove(MARK_CLASS));
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      }
      launcher?.setAttribute('aria-expanded', 'true');
      input.focus();
    },
  };
}

/**
 * Opens the Ask Adobe Labs panel, building it on first use.
 *
 * @param {{ launcher?: HTMLElement, endpoint: string }} options
 * @returns {object} Panel API (`open`, `close`, `dialog`)
 */
export function openAskLabs(options) {
  if (!panel || !panel.dialog.isConnected) panel = createPanel();
  panel.open(options);
  return panel;
}
