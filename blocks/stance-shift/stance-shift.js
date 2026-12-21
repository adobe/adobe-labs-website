/**
 * Stance shift. Authors place the same statement twice: `Stance shift (before)`
 * above the lead-in and `Stance shift (after)` at the end of the article.
 * Readers choose Agree, Not sure or Disagree each time; the after instance
 * compares the two answers. Answers live in sessionStorage only. When an
 * endpoint is configured (block `Endpoint` row or `stance-endpoint` page
 * metadata), the after answer is sent with the before answer through
 * `scripts/services/stance.js`.
 */
import { getMetadata } from '../../scripts/aem.js';
import { resolveStanceEndpoint, submitStance } from '../../scripts/services/stance.js';

const CHOICES = ['Agree', 'Not sure', 'Disagree'];
const STORAGE_PREFIX = 'labs-stance-shift';
const CHANGE_EVENT = 'stance-shift:change';
const CONFIG_KEYS = ['statement', 'id', 'endpoint'];
const memoryStore = new Map();

let instanceCount = 0;

const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * Reads the statement and optional key/value rows. Authors may omit cells.
 * @param {Element} block
 * @returns {{ statement: string, id: string, endpoint: string }}
 */
function readConfig(block) {
  const config = { statement: '', id: '', endpoint: '' };
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    const key = cells[0]?.textContent.trim().toLowerCase() || '';
    if (cells.length > 1 && CONFIG_KEYS.includes(key)) {
      const valueCell = cells[1];
      const link = valueCell.querySelector('a[href]');
      config[key] = key === 'endpoint' && link ? link.getAttribute('href') : valueCell.textContent.trim();
      return;
    }
    if (!config.statement) {
      config.statement = cells.map((cell) => cell.textContent.trim()).find(Boolean) || '';
    }
  });
  return config;
}

/**
 * @param {Element} block
 * @returns {'before'|'after'}
 */
function readVariant(block) {
  if (block.classList.contains('before')) return 'before';
  if (block.classList.contains('after')) return 'after';
  const others = [...document.querySelectorAll('.stance-shift')].filter((node) => node !== block);
  return others.some((node) => node.dataset.stanceVariant === 'before') ? 'after' : 'before';
}

const storageKey = (id) => `${STORAGE_PREFIX}:${window.location.pathname}:${id}`;

/**
 * @param {string} id
 * @returns {{ before?: string, after?: string }}
 */
function readAnswers(id) {
  const key = storageKey(id);
  let raw;
  try {
    raw = window.sessionStorage.getItem(key);
  } catch {
    // Storage blocked: fall back to this page view only.
    raw = memoryStore.get(key);
  }
  try {
    const parsed = JSON.parse(raw || '{}');
    return {
      ...(CHOICES.includes(parsed.before) && { before: parsed.before }),
      ...(CHOICES.includes(parsed.after) && { after: parsed.after }),
    };
  } catch {
    return {};
  }
}

/**
 * Stores only the chosen labels, never anything that identifies the reader.
 * @param {string} id
 * @param {'before'|'after'} phase
 * @param {string} value
 */
function writeAnswer(id, phase, value) {
  const key = storageKey(id);
  const raw = JSON.stringify({ ...readAnswers(id), [phase]: value });
  try {
    window.sessionStorage.setItem(key, raw);
  } catch {
    memoryStore.set(key, raw);
  }
  document.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { id, phase } }));
}

/**
 * @param {{ before?: string, after?: string }} answers
 * @returns {string} Comparison in words, or '' when there is nothing to compare
 */
export function describeShift({ before, after }) {
  if (!before || !after) return '';
  return before === after
    ? `Your view held: ${after}.`
    : `Your view moved: ${before} to ${after}.`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function buildChoices(labelledBy) {
  const choices = el('div', 'stance-shift__choices');
  if (labelledBy) {
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-labelledby', labelledBy);
  }
  CHOICES.forEach((value) => {
    const button = el('button', 'stance-shift__choice', value);
    button.type = 'button';
    button.dataset.value = value;
    button.setAttribute('aria-pressed', 'false');
    choices.append(button);
  });
  return choices;
}

function syncPressed(choices, value) {
  choices.querySelectorAll('.stance-shift__choice').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.value === value));
  });
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const findBefore = (id) => [...document.querySelectorAll('.stance-shift[data-stance-variant="before"]')]
  .find((node) => node.dataset.stanceId === id);

/**
 * Moves to the before prompt without inventing a comparison.
 * @param {Element} target
 */
function goToBefore(target) {
  target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
  target.focus({ preventScroll: true });
}

function decorateBefore(block, { id, statement, promptId }) {
  const prompt = el('p', 'stance-shift__prompt');
  prompt.id = promptId;
  prompt.append(el('strong', '', 'Before you read:'), ` ${statement}`);
  // The block is the labelled group and the target of "Go to the first question".
  const choices = buildChoices();
  const status = el('p', 'stance-shift__status visually-hidden');
  status.setAttribute('role', 'status');

  block.setAttribute('role', 'group');
  block.setAttribute('aria-labelledby', promptId);
  block.tabIndex = -1;
  block.replaceChildren(prompt, choices, status);

  const refresh = () => syncPressed(choices, readAnswers(id).before);
  refresh();

  choices.addEventListener('click', (event) => {
    const button = event.target.closest('.stance-shift__choice');
    if (!button) return;
    writeAnswer(id, 'before', button.dataset.value);
    status.textContent = `Before reading: ${button.dataset.value}. We’ll ask again at the end.`;
  });
  document.addEventListener(CHANGE_EVENT, (event) => {
    if (event.detail?.id === id) refresh();
  });
}

function decorateAfter(block, {
  id, statement, promptId, endpoint,
}) {
  const heading = el('h3', 'stance-shift__heading', 'Has your view changed?');
  heading.id = promptId;
  const statementText = el('p', 'stance-shift__statement visually-hidden', `Now that you’ve read it: ${statement}`);
  statementText.id = `${promptId}-statement`;
  const choices = buildChoices(promptId);
  choices.setAttribute('aria-describedby', statementText.id);

  const result = el('div', 'stance-shift__result');
  result.setAttribute('role', 'status');

  const note = el('p', 'stance-shift__note', endpoint
    ? 'Your response helps us understand what matters to you.'
    : 'Nothing is sent. Your answers stay in this browser tab so you can compare.');

  const send = el('div', 'stance-shift__send');
  const sendStatus = el('p', 'stance-shift__send-status');
  sendStatus.setAttribute('role', 'status');
  sendStatus.tabIndex = -1;
  const retry = el('button', 'stance-shift__retry', 'Try again');
  retry.type = 'button';
  retry.hidden = true;
  send.append(sendStatus, retry);

  block.replaceChildren(heading, statementText, choices, result, note);
  if (endpoint) block.append(send);

  const renderResult = (animate) => {
    const answers = readAnswers(id);
    syncPressed(choices, answers.after);
    const words = describeShift(answers);
    result.classList.toggle('stance-shift__result--animate', Boolean(animate && words));
    if (words) {
      const visual = el('p', 'stance-shift__comparison');
      visual.setAttribute('aria-hidden', 'true');
      visual.append(
        el('span', 'stance-shift__from', answers.before),
        el('span', 'stance-shift__arrow', '→'),
        el('span', 'stance-shift__to', answers.after),
      );
      result.replaceChildren(visual, el('span', 'visually-hidden', words));
    } else if (answers.after) {
      const skipped = el('p', 'stance-shift__skipped', 'No answer before reading. ');
      const before = findBefore(id);
      if (before) {
        const link = el('a', 'stance-shift__back', 'Go to the first question');
        link.href = `#${before.id}`;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          goToBefore(before);
        });
        skipped.append(link, ' to compare.');
      }
      result.replaceChildren(skipped);
    } else {
      result.replaceChildren();
    }
  };

  let attempt = 0;
  const sendAnswers = async () => {
    attempt += 1;
    const current = attempt;
    const answers = readAnswers(id);
    retry.setAttribute('aria-disabled', 'true');
    sendStatus.textContent = 'Sending your response…';
    const ok = await submitStance({
      endpoint,
      payload: {
        statementId: id,
        statement,
        page: window.location.pathname,
        before: answers.before ?? null,
        after: answers.after,
      },
    });
    if (current !== attempt) return;
    sendStatus.textContent = ok
      ? 'Response sent. Thank you.'
      : 'We couldn’t send your response. Your answers are still saved in this tab.';
    retry.removeAttribute('aria-disabled');
    // Keep focus on the page when the retry button it sat on disappears.
    if (ok && document.activeElement === retry) sendStatus.focus();
    retry.hidden = ok;
  };

  renderResult(false);

  choices.addEventListener('click', (event) => {
    const button = event.target.closest('.stance-shift__choice');
    if (!button) return;
    writeAnswer(id, 'after', button.dataset.value);
    if (endpoint) sendAnswers();
  });
  retry.addEventListener('click', () => {
    if (retry.getAttribute('aria-disabled') !== 'true') sendAnswers();
  });
  document.addEventListener(CHANGE_EVENT, (event) => {
    if (event.detail?.id === id) renderResult(!prefersReducedMotion());
  });
}

/**
 * @param {Element} block
 * @returns {void}
 */
export default function decorate(block) {
  const config = readConfig(block);
  const variant = readVariant(block);
  // Only an after block may borrow the statement from its before block.
  const pairId = slugify(config.id);
  const fallback = variant === 'after' && [...document.querySelectorAll('.stance-shift--before')]
    .find((node) => !pairId || node.dataset.stanceId === pairId);
  const statement = config.statement || fallback?.dataset?.stanceStatement || '';
  if (!statement) {
    block.replaceChildren();
    block.hidden = true;
    return;
  }

  const id = slugify(config.id) || slugify(statement) || 'stance';
  instanceCount += 1;
  const promptId = `stance-shift-${id}-${variant}-${instanceCount}`;
  block.dataset.stanceVariant = variant;
  block.dataset.stanceId = id;
  block.dataset.stanceStatement = statement;
  block.classList.add(`stance-shift--${variant}`);

  if (variant === 'before') {
    block.id = `${promptId}-target`;
    decorateBefore(block, { id, statement, promptId });
    return;
  }

  const endpoint = resolveStanceEndpoint(config.endpoint || getMetadata('stance-endpoint'));
  decorateAfter(block, {
    id, statement, promptId, endpoint,
  });
}
