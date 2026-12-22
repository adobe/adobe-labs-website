/**
 * Searchable FAQ. Authors add an `faq` table: one row per question with the
 * question in the first cell and the answer in the second. An optional first
 * row holding only a heading titles the block. Reader question submission
 * remains disabled pending destination and privacy approval, even if an
 * endpoint is authored.
 */
import { toClassName } from '../../scripts/aem.js';
import { getCellText } from '../../scripts/utils/utils.js';
import { getFaqQuestionEndpoint, sendFaqQuestion } from '../../scripts/services/faq-question.js';

const COPY = {
  searchLabel: 'Search the FAQ',
  placeholder: 'Search questions',
  noMatch: 'No answer matches your search.',
  ask: 'Ask the Labs team',
  dialogNote: 'Ask the Labs team a question about this page.',
  field: 'Your question',
  send: 'Send question',
  sending: 'Sending your question.',
  close: 'Close ask the Labs team',
  thanks: 'Thanks for your question.',
  empty: 'Enter a question.',
  failed: 'Your question wasn’t sent. Try again.',
  retry: 'Try again',
};

const FAQ_QUESTION_SUBMISSION_ENABLED = false;
const STOP_WORDS = new Set('the and can how what where who does this for you are not with from its your'.split(' '));

const PLUS_ICON = '<svg class="faq__icon" aria-hidden="true" focusable="false" viewBox="0 0 20 20"><path d="M10 3.5v13M3.5 10h13" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';
const SEARCH_ICON = '<svg class="faq__search-icon" aria-hidden="true" focusable="false" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5" stroke="currentColor" stroke-width="2" fill="none"/><path d="m13 13 4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const CLOSE_ICON = '<svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" width="18" height="18"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

let faqCount = 0;

/**
 * Search words worth matching: lowercase, longer than two letters, no stop words.
 *
 * @param {string} value Raw search text
 * @returns {string[]}
 */
export function searchWords(value) {
  return value.toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

/**
 * Terms to match. Falls back to the whole trimmed query when every word is
 * short or a stop word (for example "AI"), so a nonempty search always filters.
 *
 * @param {string} value Raw search text
 * @returns {string[]} Empty only when the field is empty
 */
export function searchTerms(value) {
  const words = searchWords(value);
  if (words.length) return words;
  const query = value.trim().toLowerCase();
  return query ? [query] : [];
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Wraps each search word in `root`'s text nodes with `<mark>`.
 *
 * @param {Element} root
 * @param {string[]} words
 */
function highlight(root, words) {
  if (!words.length) return;
  const pattern = new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'gi');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    const parts = node.textContent.split(pattern);
    if (parts.length < 2) return;
    const fragment = document.createDocumentFragment();
    parts.forEach((part, i) => {
      if (!part) return;
      if (i % 2) {
        const mark = document.createElement('mark');
        mark.textContent = part;
        fragment.append(mark);
      } else {
        fragment.append(document.createTextNode(part));
      }
    });
    node.replaceWith(fragment);
  });
}

/**
 * Splits authored rows into an optional heading, Q/A pairs, and config.
 *
 * @param {Element} block
 */
function readRows(block) {
  const items = [];
  let heading = null;
  let endpoint = '';
  [...block.children].forEach((row, index) => {
    const [first, second] = row.children;
    if (!first) return;
    if (index === 0 && !second && first.querySelector('h1, h2, h3, h4, h5, h6')) {
      heading = first;
      return;
    }
    if (toClassName(getCellText(first)) === 'question-endpoint') {
      endpoint = getCellText(second);
      return;
    }
    const question = getCellText(first);
    if (!question || !second || !getCellText(second)) return;
    items.push({ question, answer: second });
  });
  return { heading, items, endpoint };
}

function buildItem({ question, answer }) {
  const details = document.createElement('details');
  details.className = 'faq__item';

  const summary = document.createElement('summary');
  summary.className = 'faq__question';
  const text = document.createElement('span');
  text.className = 'faq__question-text';
  text.textContent = question;
  summary.append(text);
  summary.insertAdjacentHTML('beforeend', PLUS_ICON);

  const body = document.createElement('div');
  body.className = 'faq__answer';
  body.append(...[...answer.childNodes].map((node) => node.cloneNode(true)));
  if (!body.firstElementChild && body.textContent.trim()) {
    const p = document.createElement('p');
    p.append(...body.childNodes);
    body.append(p);
  }

  details.append(summary, body);
  return {
    details,
    text,
    body,
    question,
    original: body.cloneNode(true),
    haystack: `${question} ${body.textContent}`.toLowerCase(),
  };
}

function buildDialog(id) {
  const dialog = document.createElement('dialog');
  dialog.className = 'faq__dialog';
  dialog.setAttribute('aria-labelledby', `${id}-dialog-title`);
  dialog.setAttribute('aria-describedby', `${id}-dialog-note`);
  dialog.innerHTML = `
    <div class="faq__dialog-heading">
      <h2 class="faq__dialog-title" id="${id}-dialog-title">${COPY.ask}</h2>
      <button type="button" class="faq__dialog-close" aria-label="${COPY.close}">${CLOSE_ICON}</button>
    </div>
    <p class="faq__dialog-note" id="${id}-dialog-note">${COPY.dialogNote}</p>
    <form class="faq__form" novalidate>
      <label class="faq__field-label" for="${id}-question">${COPY.field}</label>
      <textarea class="faq__field" id="${id}-question" name="question" rows="3" required aria-describedby="${id}-error"></textarea>
      <p class="faq__error" id="${id}-error" role="alert"></p>
      <div class="faq__form-actions">
        <button type="submit" class="button faq__send">${COPY.send}</button>
      </div>
      <p class="faq__form-status visually-hidden" role="status"></p>
    </form>`;
  return dialog;
}

function addStructuredData(id, items) {
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.dataset.faqSchema = '';
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: answer.textContent.replace(/\s+/g, ' ').trim(),
      },
    })),
  }).replace(/</g, '\\u003c');
  script.id = `${id}-structured-data`;
  document.head.append(script);
}

/**
 * Wires Ask the Labs team: the dialog, submission and confirmation.
 *
 * @returns {{ reset: () => void }}
 */
function setupAsk({
  id, endpoint, askButton, confirmation, input, block,
}) {
  const dialog = buildDialog(id);
  block.append(dialog);
  const form = dialog.querySelector('form');
  const field = dialog.querySelector('textarea');
  const error = dialog.querySelector('.faq__error');
  const formStatus = dialog.querySelector('.faq__form-status');
  const send = dialog.querySelector('.faq__send');
  // Each open or search change starts a new session; responses from an
  // older session are ignored so they cannot clobber the current draft.
  let session = 0;
  let pendingSession = -1;
  // In-flight sends for this block, keyed by trimmed question. They outlive
  // dialog sessions, so close/reopen cannot POST the same question twice;
  // a later session waits on the existing request instead.
  const inFlight = new Map();
  let failedDraft = '';

  const focusInside = () => {
    const active = document.activeElement;
    return !active || active === document.body || block.contains(active);
  };
  const setPending = (pending) => {
    field.readOnly = pending;
    if (pending) {
      field.setAttribute('aria-disabled', 'true');
      send.setAttribute('aria-busy', 'true');
      send.setAttribute('aria-disabled', 'true');
    } else {
      field.removeAttribute('aria-disabled');
      send.removeAttribute('aria-busy');
      send.removeAttribute('aria-disabled');
    }
  };
  const clearError = () => {
    error.textContent = '';
    field.removeAttribute('aria-invalid');
  };
  const showError = (message, moveFocus = true) => {
    error.textContent = message;
    field.setAttribute('aria-invalid', 'true');
    if (moveFocus) field.focus();
  };
  const newSession = () => {
    session += 1;
    pendingSession = -1;
    setPending(false);
    formStatus.textContent = '';
  };

  askButton.addEventListener('click', () => {
    newSession();
    confirmation.textContent = '';
    clearError();
    field.value = failedDraft || input.value.trim();
    send.textContent = failedDraft ? COPY.retry : COPY.send;
    dialog.showModal();
    field.focus();
  });

  dialog.querySelector('.faq__dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (!askButton.hidden && focusInside()) askButton.focus();
  });
  field.addEventListener('input', () => {
    if (field.value.trim()) clearError();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (pendingSession === session) return;
    const question = field.value.trim();
    if (!question) {
      showError(COPY.empty);
      return;
    }
    const token = session;
    pendingSession = token;
    clearError();
    setPending(true);
    formStatus.textContent = COPY.sending;
    let request = inFlight.get(question);
    if (!request) {
      request = sendFaqQuestion(endpoint, question)
        .finally(() => inFlight.delete(question));
      inFlight.set(question, request);
    }
    const ok = await request;
    if (token !== session) return;
    pendingSession = -1;
    setPending(false);
    formStatus.textContent = '';
    if (!ok) {
      failedDraft = question;
      send.textContent = COPY.retry;
      if (dialog.open) showError(COPY.failed, focusInside());
      else confirmation.textContent = COPY.failed;
      return;
    }
    failedDraft = '';
    send.textContent = COPY.send;
    field.value = '';
    if (dialog.open) dialog.close();
    confirmation.textContent = COPY.thanks;
  });

  return {
    reset: () => {
      newSession();
      confirmation.textContent = '';
      failedDraft = '';
      send.textContent = COPY.send;
    },
  };
}

/**
 * @param {Element} block
 */
export default function decorate(block) {
  const { heading, items: authored, endpoint: blockEndpoint } = readRows(block);
  if (!authored.length) {
    // No authored Q&A: no FAQ module at all.
    (block.closest('.faq-wrapper') || block).remove();
    return;
  }

  faqCount += 1;
  const id = `faq-${faqCount}`;
  const endpoint = getFaqQuestionEndpoint(blockEndpoint);

  const search = document.createElement('div');
  search.className = 'faq__search';
  search.innerHTML = `${SEARCH_ICON}<label class="visually-hidden" for="${id}-search">${COPY.searchLabel}</label><input class="faq__input" id="${id}-search" type="search" placeholder="${COPY.placeholder}" autocomplete="off" aria-describedby="${id}-status">`;
  const input = search.querySelector('input');

  const result = document.createElement('div');
  result.className = 'faq__result';
  const status = document.createElement('p');
  status.className = 'faq__status';
  status.id = `${id}-status`;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  result.append(status);

  let askButton = null;
  let confirmation = null;
  let ask = null;
  if (FAQ_QUESTION_SUBMISSION_ENABLED && endpoint) {
    askButton = document.createElement('button');
    askButton.type = 'button';
    askButton.className = 'button faq__ask';
    askButton.textContent = COPY.ask;
    askButton.setAttribute('aria-haspopup', 'dialog');
    askButton.hidden = true;
    confirmation = document.createElement('p');
    confirmation.className = 'faq__confirmation';
    confirmation.setAttribute('role', 'status');
    confirmation.setAttribute('aria-live', 'polite');
    result.append(askButton, confirmation);
  }

  const list = document.createElement('div');
  list.className = 'faq__list';
  const items = authored.map(buildItem);
  list.append(...items.map((item) => item.details));

  const children = [search, result, list];
  if (heading) {
    heading.className = 'faq__heading';
    children.unshift(heading);
  }
  block.replaceChildren(...children);
  addStructuredData(id, authored);

  if (askButton) {
    ask = setupAsk({
      id, endpoint, askButton, confirmation, input, block,
    });
  }

  let lastKey = '';
  input.addEventListener('input', () => {
    const words = searchTerms(input.value);
    const key = words.join(' ');
    ask?.reset();
    if (key === lastKey) return;
    lastKey = key;

    let matches = 0;
    let first = null;
    items.forEach((item) => {
      const hit = words.every((word) => item.haystack.includes(word));
      item.details.hidden = !hit;
      item.text.textContent = item.question;
      item.body.replaceChildren(...item.original.cloneNode(true).childNodes);
      if (!hit) return;
      highlight(item.text, words);
      highlight(item.body, words);
      matches += 1;
      first ??= item.details;
    });
    if (words.length && first && !items.some((item) => !item.details.hidden && item.details.open)) {
      first.open = true;
    }

    const noMatch = words.length > 0 && matches === 0;
    list.hidden = noMatch;
    result.classList.toggle('faq__result--empty', noMatch);
    if (askButton) askButton.hidden = !noMatch;
    if (!words.length) status.textContent = '';
    else if (noMatch) status.textContent = COPY.noMatch;
    else status.textContent = `${matches} of ${items.length} questions match.`;
  });
}
