/**
 * Topic suggestion form. Authors use a `topic-suggest` table of key/value rows
 * (Label, Placeholder, Button, Endpoint, and message overrides). Single-cell
 * rows are kept as intro content. Without an endpoint (block row or
 * `topic-suggest-endpoint` metadata) the form renders disabled with a note.
 */
import { getMetadata } from '../../scripts/aem.js';
import {
  TOPIC_MAX_LENGTH,
  normalizeTopic,
  resolveEndpoint,
  submitTopic,
} from '../../scripts/services/topic-suggest.js';

const DEFAULT_COPY = {
  label: 'Suggest a topic',
  placeholder: 'e.g. How sound designers use AI',
  button: 'Add',
  required: 'Enter a topic before adding.',
  'too-long': `Keep your topic to ${TOPIC_MAX_LENGTH} characters or fewer.`,
  sending: 'Sending your suggestion.',
  success: 'Thanks for suggesting a research topic.',
  error: 'We couldn’t send your suggestion. Your topic is still here, so you can try again.',
  unavailable: 'Topic suggestions aren’t available right now.',
};

const CONFIG_KEYS = new Set([...Object.keys(DEFAULT_COPY), 'endpoint']);

let fieldSeq = 0;

/**
 * @param {string} value
 * @returns {string} Lowercase, hyphenated key
 */
function toKey(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Splits authored rows into config values and intro content.
 * @param {Element} block
 * @returns {{ config: Record<string, string>, intro: Element[] }}
 */
function readBlock(block) {
  const config = {};
  const intro = [];
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    const key = cells.length > 1 ? toKey(cells[0].textContent) : '';
    if (key && CONFIG_KEYS.has(key)) {
      const link = cells[1].querySelector('a[href]');
      const value = key === 'endpoint' && link
        ? link.getAttribute('href')
        : cells[1].textContent.trim();
      if (value) config[key] = value;
    } else if (cells.length === 1 && cells[0].textContent.trim()) {
      intro.push(...cells[0].childNodes);
    }
  });
  return { config, intro };
}

/**
 * @param {string} topic
 * @param {Record<string, string>} copy
 * @returns {string} Validation message, or `''` when valid
 */
function validate(topic, copy) {
  if (!topic) return copy.required;
  if (topic.length > TOPIC_MAX_LENGTH) return copy['too-long'];
  return '';
}

/**
 * @param {Element} block
 * @returns {void}
 */
export default function decorate(block) {
  const { config, intro } = readBlock(block);
  const copy = { ...DEFAULT_COPY, ...config };
  const endpoint = resolveEndpoint(config.endpoint || getMetadata('topic-suggest-endpoint'));

  fieldSeq += 1;
  const id = `topic-suggest-${fieldSeq}`;

  const form = document.createElement('form');
  form.className = 'topic-suggest__form';
  form.noValidate = true;

  const label = document.createElement('label');
  label.className = 'topic-suggest__label';
  label.htmlFor = id;
  label.textContent = copy.label;

  const row = document.createElement('div');
  row.className = 'topic-suggest__row';

  const input = document.createElement('input');
  input.className = 'topic-suggest__input';
  input.id = id;
  input.name = 'topic';
  input.type = 'text';
  input.autocomplete = 'off';
  input.required = true;
  input.maxLength = TOPIC_MAX_LENGTH;
  input.placeholder = copy.placeholder;

  const button = document.createElement('button');
  button.type = 'submit';
  button.className = 'button button--outline topic-suggest__submit';
  button.textContent = copy.button;
  row.append(input, button);

  const message = document.createElement('p');
  message.className = 'topic-suggest__message';
  message.id = `${id}-message`;
  message.setAttribute('role', 'alert');

  const note = document.createElement('p');
  note.className = 'topic-suggest__note';
  note.hidden = true;

  const status = document.createElement('p');
  status.className = 'topic-suggest__status visually-hidden';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');

  form.append(label, row, message, note, status);

  const children = [];
  if (intro.length) {
    const introWrap = document.createElement('div');
    introWrap.className = 'topic-suggest__intro';
    introWrap.append(...intro);
    children.push(introWrap);
  }
  children.push(form);
  block.replaceChildren(...children);

  if (!endpoint) {
    block.dataset.state = 'unavailable';
    input.disabled = true;
    button.disabled = true;
    note.id = `${id}-note`;
    note.textContent = copy.unavailable;
    note.hidden = false;
    input.setAttribute('aria-describedby', note.id);
    return;
  }

  /**
   * @param {string} text
   * @param {{ invalid?: boolean }} [options]
   */
  const showMessage = (text, { invalid = false } = {}) => {
    message.textContent = text;
    message.classList.toggle('topic-suggest__message--error', Boolean(text));
    if (text) input.setAttribute('aria-describedby', message.id);
    else input.removeAttribute('aria-describedby');
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  const sent = [];
  const renderNote = () => {
    note.textContent = `Your suggestion${sent.length > 1 ? 's' : ''}: ${sent.map((t) => `“${t}”`).join(', ')}`;
    note.hidden = false;
  };

  input.addEventListener('input', () => {
    if (input.getAttribute('aria-invalid') === 'true' && !validate(normalizeTopic(input.value), copy)) {
      showMessage('');
    }
  });

  let submitting = false;
  let requestToken = 0;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;

    const topic = normalizeTopic(input.value);
    const problem = validate(topic, copy);
    if (problem) {
      showMessage(problem, { invalid: true });
      input.focus();
      return;
    }

    submitting = true;
    requestToken += 1;
    const token = requestToken;
    const focusWasInside = block.contains(document.activeElement);
    showMessage('');
    status.textContent = copy.sending;
    input.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-disabled', 'true');

    const ok = await submitTopic(endpoint, topic);
    if (token !== requestToken || !block.isConnected) return;

    submitting = false;
    input.disabled = false;
    button.removeAttribute('aria-busy');
    button.removeAttribute('aria-disabled');

    if (ok) {
      sent.push(topic);
      input.value = '';
      renderNote();
      status.textContent = copy.success;
      block.dispatchEvent(new CustomEvent('topic-suggest:submitted', {
        bubbles: true,
        detail: { topic },
      }));
    } else {
      status.textContent = '';
      showMessage(copy.error);
    }

    // Disabling the field can drop focus to <body>; restore it only if it was ours.
    const { activeElement } = document;
    const focusLost = !activeElement || activeElement === document.body;
    if (block.contains(activeElement) || (focusWasInside && focusLost)) input.focus();
  });
}
