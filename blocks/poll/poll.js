/**
 * Authored single-question poll. Readers choose one option, then submit.
 * Authors use a two-column `poll` table:
 * - `Question`: the prompt (required)
 * - `Choices`: a list, one choice per item (required, at least two)
 * - `Legend`, `Submit`, `Success`, `Error`, `Unavailable`: optional copy
 * - `Endpoint`: optional absolute https URL. Only when this row is absent or
 *   empty does the poll use `poll-endpoint` page metadata; any other value
 *   that isn't a valid URL (`Off`, `TBD`, a relative path) turns it off.
 * - `ID`: optional poll id sent to the service; defaults to the question slug
 * - `Note`: optional text shown under the poll
 * A row with a single cell is read as the question, then as choices.
 */
import { trackInteraction } from '../../scripts/utils/utils.js';
import { getPollEndpoint, submitPollResponse } from '../../scripts/services/poll.js';

const COPY = {
  legend: 'Choose one',
  submit: 'Submit response',
  validation: 'Choose a response before submitting.',
  sending: 'Sending your response.',
  success: 'Thanks for sharing your response.',
  error: 'Your response wasn’t sent. Check your connection and try again.',
  unavailable: 'This poll isn’t accepting responses right now.',
  resultsSuffix: ' of responses',
};

const KEYS = {
  question: 'question',
  prompt: 'question',
  choices: 'choices',
  choice: 'choices',
  options: 'choices',
  option: 'choices',
  answers: 'choices',
  legend: 'legend',
  submit: 'submit',
  button: 'submit',
  success: 'success',
  confirmation: 'success',
  error: 'error',
  unavailable: 'unavailable',
  endpoint: 'endpoint',
  id: 'id',
  pollid: 'id',
  note: 'note',
};

let pollSeq = 0;

/**
 * @param {string} value
 * @returns {string}
 */
function toKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * @param {string} value
 * @returns {string}
 */
function slugify(value) {
  return String(value || '').toLowerCase().normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/**
 * @param {Element|undefined} cell
 * @returns {string[]} One entry per list item, paragraph or line
 */
function readChoices(cell) {
  if (!cell) return [];
  let items = [...cell.querySelectorAll('li')].map((li) => li.textContent);
  if (!items.length) items = [...cell.querySelectorAll('p')].map((p) => p.textContent);
  if (!items.length) {
    const copy = cell.cloneNode(true);
    copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    items = copy.textContent.split('\n');
  }
  return items.map((item) => item.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/**
 * @param {Element} block
 * @returns {{ question: string, questionNode: Element|null, choices: string[],
 *   copy: typeof COPY, endpoint: string, id: string, note: string }}
 */
function readConfig(block) {
  const config = {
    question: '',
    questionNode: null,
    choices: [],
    copy: { ...COPY },
    endpoint: '',
    id: '',
    note: '',
  };
  const setQuestion = (cell, text) => {
    config.question = text;
    config.questionNode = cell.querySelector('h1, h2, h3, h4, h5, h6');
  };

  [...block.children].forEach((row) => {
    const cells = [...row.children];
    if (!cells.length) return;
    const key = cells.length > 1 ? KEYS[toKey(cells[0].textContent)] : undefined;
    const cell = cells.length > 1 ? cells[1] : cells[0];
    const text = cell.textContent.replace(/\s+/g, ' ').trim();

    if (!key) {
      if (cells.length > 1) return;
      if (!config.question) setQuestion(cell, text);
      else config.choices.push(...readChoices(cell));
      return;
    }
    if (key === 'question') setQuestion(cell, text);
    else if (key === 'choices') config.choices.push(...readChoices(cell));
    else if (key === 'endpoint') config.endpoint = cell.querySelector('a[href]')?.getAttribute('href') || text;
    else if (key === 'id') config.id = slugify(text);
    else if (key === 'note') config.note = text;
    else if (text) config.copy[key] = text;
  });

  const seen = new Set();
  config.choices = config.choices.filter((choice) => {
    const lower = choice.toLowerCase();
    if (seen.has(lower)) return false;
    seen.add(lower);
    return true;
  });
  config.id = config.id || slugify(config.question);
  return config;
}

/**
 * @param {string} tag
 * @param {string} className
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Shows service results next to their choices. Choices the service did not
 * report get no value; nothing is estimated.
 * @param {HTMLLabelElement[]} labels
 * @param {import('../../scripts/services/poll.js').PollResult[]} results
 * @param {string} suffix Screen reader context after the percentage
 * @returns {boolean} True when at least one result matched an authored choice
 */
function renderResults(labels, results, suffix) {
  const byChoice = new Map(results.map((result) => [result.choice.toLowerCase(), result.percent]));
  let matched = false;
  labels.forEach((label) => {
    const percent = byChoice.get(label.dataset.choice.toLowerCase());
    if (percent === undefined) return;
    matched = true;
    label.style.setProperty('--poll-percent', String(percent));
    const value = el('span', 'poll__result', `${percent}%`);
    value.append(el('span', 'visually-hidden', suffix));
    label.append(value);
  });
  return matched;
}

/**
 * @param {Element} block
 * @returns {void}
 */
export default function decorate(block) {
  const config = readConfig(block);
  block.textContent = '';
  if (!config.question || config.choices.length < 2) {
    block.hidden = true;
    return;
  }

  pollSeq += 1;
  const uid = `poll-${pollSeq}`;
  const endpoint = getPollEndpoint(config.endpoint);
  const { copy } = config;

  const question = config.questionNode || el('p', 'poll__question', config.question);
  question.classList.add('poll__question');
  if (!question.id) question.id = `${uid}-question`;

  const form = el('form', 'poll__form');
  form.noValidate = true;
  form.setAttribute('aria-labelledby', question.id);

  const fieldset = el('fieldset', 'poll__choices');
  const legend = el('legend', 'poll__legend', copy.legend);
  legend.id = `${uid}-legend`;
  fieldset.setAttribute('aria-labelledby', `${question.id} ${legend.id}`);
  fieldset.append(legend);

  const labels = config.choices.map((choice, index) => {
    const label = el('label', 'poll__choice');
    label.dataset.choice = choice;
    const input = document.createElement('input');
    input.type = 'radio';
    input.className = 'poll__input';
    input.name = uid;
    input.value = choice;
    input.id = `${uid}-choice-${index + 1}`;
    label.htmlFor = input.id;
    label.append(input, el('span', 'poll__label', choice));
    fieldset.append(label);
    return label;
  });
  const inputs = labels.map((label) => label.querySelector('input'));

  const submit = el('button', 'button button--outline poll__submit', copy.submit);
  submit.type = 'submit';

  const message = el('p', 'poll__message');
  message.id = `${uid}-message`;
  message.setAttribute('role', 'status');

  const actions = el('div', 'poll__actions');
  actions.append(submit);
  form.append(fieldset, actions, message);
  block.append(question, form);
  if (config.note) block.append(el('p', 'poll__note', config.note));

  const setMessage = (text, state) => {
    message.textContent = text;
    if (state) message.dataset.state = state;
    else delete message.dataset.state;
  };
  const clearValidation = () => {
    fieldset.removeAttribute('aria-describedby');
    if (message.dataset.state === 'invalid') setMessage('');
  };

  if (!endpoint) {
    block.classList.add('poll--unavailable');
    fieldset.disabled = true;
    submit.disabled = true;
    message.removeAttribute('role');
    setMessage(copy.unavailable, 'unavailable');
    form.setAttribute('aria-describedby', message.id);
    return;
  }

  inputs.forEach((input) => input.addEventListener('change', clearValidation));

  let submitting = false;
  let requestId = 0;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting || block.classList.contains('poll--submitted')) return;
    const selected = inputs.find((input) => input.checked);
    if (!selected) {
      setMessage(copy.validation, 'invalid');
      fieldset.setAttribute('aria-describedby', message.id);
      inputs[0].focus();
      return;
    }

    // Lock the choice so the recorded answer is the one that was sent.
    const choice = selected.value;
    const startedInside = block.contains(document.activeElement);
    requestId += 1;
    const token = requestId;
    submitting = true;
    clearValidation();
    setMessage(copy.sending, 'sending');
    fieldset.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    submit.setAttribute('aria-disabled', 'true');

    const { ok, results } = await submitPollResponse({
      endpoint,
      pollId: config.id,
      choice,
      choices: config.choices,
    });
    if (token !== requestId || !block.isConnected) return;

    submitting = false;
    submit.removeAttribute('aria-busy');
    submit.removeAttribute('aria-disabled');
    // Disabling a focused radio drops focus to the body; that still counts as inside.
    const focusInside = block.contains(document.activeElement)
      || (startedInside && document.activeElement === document.body);

    if (!ok) {
      fieldset.disabled = false;
      setMessage(copy.error, 'error');
      if (focusInside && !block.contains(document.activeElement)) selected.focus();
      return;
    }

    trackInteraction('poll-response', window.location.href);
    block.classList.add('poll--submitted');
    selected.closest('.poll__choice').classList.add('poll__choice--selected');
    if (results && renderResults(labels, results, copy.resultsSuffix)) {
      block.classList.add('poll--has-results');
    }
    actions.hidden = true;
    setMessage(copy.success, 'success');
    if (focusInside) {
      message.tabIndex = -1;
      message.focus();
    }
  });
}
