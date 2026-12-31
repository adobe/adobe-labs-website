/**
 * Research stance slider.
 *
 * Authors a key/value table (every row optional):
 * - Heading: visible label for the slider. Defaults to "How strongly do you agree?"
 * - Statement: the research statement readers respond to
 * - Endpoint: research service URL. Falls back to `stance-endpoint` page metadata.
 *
 * Moving the slider only chooses an answer. Readers must press the button to
 * submit, and success shows only after the service confirms it.
 */
import { getAuthoredCells, getCellText } from '../../scripts/utils/utils.js';
import { getStanceEndpoint, sendStance } from '../../scripts/services/stance.js';

const COPY = {
  heading: 'How strongly do you agree?',
  prompt: 'Move the slider to choose your response',
  notAnswered: 'Not answered',
  min: 'Strongly disagree',
  max: 'Strongly agree',
  lock: 'Lock in my answer',
  update: 'Update my answer',
  validation: 'Move the slider to choose your answer.',
  saving: 'Saving your answer…',
  saved: (word) => `Answer saved: ${word}.`,
  error: 'We couldn’t save your answer. Your choice is kept, so try again.',
  unavailable: 'Responses aren’t being collected right now.',
  you: 'Where do you stand?',
  illustrative: 'These results are illustrative and do not represent actual responses.',
};

const MAX_DOTS = 48;

let instance = 0;

/**
 * @param {number} value 0-100
 * @returns {string}
 */
export function stanceWord(value) {
  if (value < 15) return 'Strongly disagree';
  if (value < 40) return 'Disagree';
  if (value <= 60) return 'Not sure';
  if (value <= 85) return 'Agree';
  return 'Strongly agree';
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
 * Evenly spaced subset so a large result set stays readable.
 * @param {number[]} values
 * @returns {number[]}
 */
function sampleResponses(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length <= MAX_DOTS) return sorted;
  const step = (sorted.length - 1) / (MAX_DOTS - 1);
  return Array.from({ length: MAX_DOTS }, (_, i) => sorted[Math.round(i * step)]);
}

/**
 * @param {number[]} responses
 * @returns {string}
 */
function describeLean(responses) {
  const mean = responses.reduce((sum, value) => sum + value, 0) / responses.length;
  if (mean < 40) return 'lean toward disagree';
  if (mean > 60) return 'lean toward agree';
  return 'are mixed';
}

/**
 * Dot plot of the service's responses, with the reader's answer marked.
 * @param {number} saved Reader's saved value
 * @param {number[]} responses
 * @param {boolean} illustrative
 * @returns {DocumentFragment}
 */
function buildResult(saved, responses, illustrative) {
  const fragment = document.createDocumentFragment();
  const dots = el('div', 'stance-slider__dots');
  dots.setAttribute('role', 'img');
  dots.setAttribute(
    'aria-label',
    `${illustrative ? 'Example responses' : 'Responses'} ${describeLean(responses)}. Your answer: ${stanceWord(saved)}.`,
  );
  sampleResponses(responses).forEach((value, i) => {
    const dot = el('i', 'stance-slider__dot');
    dot.style.setProperty('--x', value);
    dot.style.setProperty('--i', i);
    dot.style.setProperty('--row', i % 2);
    dots.append(dot);
  });
  const you = el('b', 'stance-slider__you', COPY.you);
  you.style.setProperty('--x', saved);
  dots.append(you);
  fragment.append(dots);
  if (illustrative) fragment.append(el('p', 'stance-slider__note', COPY.illustrative));
  return fragment;
}

/**
 * @param {Element} block
 * @returns {Promise<void>}
 */
export default async function decorate(block) {
  const cells = getAuthoredCells(block);
  const heading = getCellText(cells.heading) || COPY.heading;
  const statement = getCellText(cells.statement);
  // Raw href, not `.href`, so relative or placeholder links don't resolve against the page.
  const linkHref = cells.endpoint?.querySelector('a[href]')?.getAttribute('href') || '';
  const authoredEndpoint = linkHref.trim() || getCellText(cells.endpoint);
  const endpoint = getStanceEndpoint(authoredEndpoint);

  instance += 1;
  const id = `stance-slider-${instance}`;

  const form = el('form', 'stance-slider__form');
  form.noValidate = true;

  let statementEl;
  if (statement) {
    statementEl = el('p', 'stance-slider__statement', statement);
    statementEl.id = `${id}-statement`;
    form.append(statementEl);
  }

  const control = el('div', 'stance-slider__control');
  control.style.setProperty('--v', 50);
  const label = el('label', 'stance-slider__label', heading);
  label.htmlFor = `${id}-range`;
  const readout = el('p', 'stance-slider__readout', COPY.prompt);
  readout.setAttribute('aria-hidden', 'true');
  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'stance-slider__range';
  range.id = `${id}-range`;
  range.name = 'stance';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  range.value = '50';
  range.setAttribute('aria-valuetext', COPY.notAnswered);
  const describedBy = statementEl ? statementEl.id : '';
  if (describedBy) range.setAttribute('aria-describedby', describedBy);
  const ends = el('div', 'stance-slider__ends');
  ends.setAttribute('aria-hidden', 'true');
  ends.append(el('span', '', COPY.min), el('span', '', COPY.max));
  control.append(label, readout, range, ends);

  const actions = el('div', 'stance-slider__actions');
  const submit = el('button', 'button stance-slider__submit', COPY.lock);
  submit.type = 'submit';
  const feedback = el('p', 'stance-slider__feedback');
  feedback.id = `${id}-feedback`;
  feedback.setAttribute('role', 'status');
  actions.append(submit, feedback);

  const result = el('div', 'stance-slider__result');
  result.hidden = true;

  form.append(control, actions, result);
  block.replaceChildren(form);

  if (!endpoint) {
    block.classList.add('stance-slider--unavailable');
    range.disabled = true;
    submit.disabled = true;
    readout.hidden = true;
    feedback.textContent = COPY.unavailable;
    return;
  }

  let answered = false;
  let saved = null;
  let submitting = false;
  let requestId = 0;

  const clearInvalid = () => {
    range.removeAttribute('aria-invalid');
    if (describedBy) range.setAttribute('aria-describedby', describedBy);
    else range.removeAttribute('aria-describedby');
  };

  const onMove = () => {
    const value = Number(range.value);
    const word = stanceWord(value);
    answered = true;
    control.style.setProperty('--v', value);
    range.setAttribute('aria-valuetext', word);
    if (readout.textContent !== word) {
      readout.textContent = word;
      readout.classList.remove('is-changed');
      // Restart the pop animation.
      // eslint-disable-next-line no-void
      void readout.offsetWidth;
      readout.classList.add('is-changed');
    }
    clearInvalid();
    if (!submitting) feedback.textContent = '';
  };
  range.addEventListener('input', onMove);
  range.addEventListener('change', onMove);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!answered) {
      range.setAttribute('aria-invalid', 'true');
      range.setAttribute('aria-describedby', [describedBy, feedback.id].filter(Boolean).join(' '));
      feedback.textContent = COPY.validation;
      block.classList.add('stance-slider--invalid');
      range.focus();
      return;
    }

    block.classList.remove('stance-slider--invalid', 'stance-slider--error');
    const value = Number(range.value);
    const answer = stanceWord(value);
    submitting = true;
    requestId += 1;
    const token = requestId;
    // Disabling a focused slider drops focus, so keep it on the button.
    if (document.activeElement === range) submit.focus();
    range.disabled = true;
    submit.setAttribute('aria-disabled', 'true');
    submit.setAttribute('aria-busy', 'true');
    feedback.textContent = COPY.saving;

    const response = await sendStance({
      endpoint,
      payload: {
        statement,
        value,
        answer,
        page: `${window.location.origin}${window.location.pathname}`,
      },
    });
    if (token !== requestId) return;

    submitting = false;
    range.disabled = false;
    submit.removeAttribute('aria-disabled');
    submit.removeAttribute('aria-busy');

    if (!response.ok) {
      block.classList.add('stance-slider--error');
      feedback.textContent = COPY.error;
      return;
    }

    saved = value;
    submit.textContent = COPY.update;
    feedback.textContent = COPY.saved(answer);
    if (response.responses) {
      result.replaceChildren(buildResult(saved, response.responses, response.illustrative));
      result.hidden = false;
    } else {
      result.replaceChildren();
      result.hidden = true;
    }
  });
}
