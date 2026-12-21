/**
 * Topic vote. Visitors pick up to three topics and submit them to the
 * endpoint authored in the block (see scripts/services/topic-vote.js).
 *
 * Rows:
 *  - a cell with a heading: intro copy
 *  - a single text cell (or a list): one topic per row / list item
 *  - `topic | id`: a topic with an authored id sent to the service
 *  - `endpoint | URL`, `success | copy`, `error | copy`, `unavailable | copy`: config
 */
import { resolveEndpoint, submitTopicVote } from '../../scripts/services/topic-vote.js';
import { trackInteraction } from '../../scripts/utils/utils.js';

export const MAX_VOTES = 3;
export const ANCHOR_ID = 'vote-on-topics';

const CONFIG_KEYS = ['endpoint', 'success', 'error', 'unavailable'];

const COPY = {
  submit: 'Submit votes',
  submitting: 'Sending your votes…',
  success: 'Thanks for voting. Your choices have been sent.',
  error: 'We couldn’t send your votes. Your choices are still selected, so you can try again.',
  unavailable: 'Voting isn’t available right now. You can still read the topics below.',
  limit: `You’ve used all ${MAX_VOTES} votes. Remove one to vote again.`,
  empty: 'Choose at least one topic to submit.',
  left: (n) => `${n} of ${MAX_VOTES} votes left`,
  removed: (topic) => `Removed ${topic} from your list.`,
};

const ICON_VOTE = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>';
const ICON_VOTED = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="m3 8.5 3.2 3.2L13 5"/></svg>';

let blockSeq = 0;

/**
 * @param {string} text
 * @returns {string}
 */
function slugify(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * @param {Element} block
 * @returns {{
 *   intro: Element[],
 *   topics: { label: string, id?: string }[],
 *   config: Record<string, string>,
 * }}
 */
function readBlock(block) {
  const data = { intro: [], topics: [], config: {} };
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    const first = cells[0];
    if (!first) return;
    const key = first.textContent.trim().toLowerCase();
    if (cells.length > 1 && CONFIG_KEYS.includes(key)) {
      const valueCell = cells[1];
      const link = valueCell.querySelector('a[href]');
      data.config[key] = key === 'endpoint' && link
        ? link.getAttribute('href')
        : valueCell.textContent.trim();
      return;
    }
    if (first.querySelector('h1, h2, h3, h4, h5, h6')) {
      data.intro.push(...first.children);
      return;
    }
    const items = first.querySelectorAll('li');
    if (items.length) {
      items.forEach((li) => data.topics.push({ label: li.textContent.trim() }));
    } else {
      const id = cells[1]?.textContent.trim();
      data.topics.push({ label: first.textContent.trim(), ...(id ? { id } : {}) });
    }
  });
  const seen = new Set();
  data.topics = data.topics.filter(({ label }) => {
    if (!label || seen.has(label)) return false;
    seen.add(label);
    return true;
  });
  return data;
}

/**
 * Gives every topic a unique id. Authored ids are reserved first and never
 * rewritten; generated slugs avoid them, and slug collisions (e.g. "AI & Work"
 * and "AI + Work") get a numeric suffix. A duplicate authored id is an
 * authoring error, reported via `conflicts`.
 * @param {{ label: string, id?: string }[]} topics
 * @returns {{ topics: { id: string, label: string }[], conflicts: string[] }}
 */
function assignIds(topics) {
  const used = new Set();
  const conflicts = [];
  topics.forEach(({ id }) => {
    if (!id) return;
    if (used.has(id)) conflicts.push(id);
    used.add(id);
  });
  const result = topics.map(({ label, id }, index) => {
    if (id) return { id, label };
    const base = slugify(label) || `topic-${index + 1}`;
    let unique = base;
    for (let n = 2; used.has(unique); n += 1) unique = `${base}-${n}`;
    used.add(unique);
    return { id: unique, label };
  });
  return { topics: result, conflicts: [...new Set(conflicts)] };
}

/**
 * @param {string} className
 * @param {string} [text]
 * @param {string} [tag]
 * @returns {HTMLElement}
 */
function el(className, text = '', tag = 'div') {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * @param {{ id: string, label: string }} topic
 * @returns {HTMLLIElement}
 */
function buildItem(topic) {
  const item = el('topic-vote__item', '', 'li');
  item.dataset.topic = topic.id;
  const label = el('topic-vote__topic', topic.label, 'span');
  const button = el('topic-vote__vote', '', 'button');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  const icon = el('topic-vote__icon', '', 'span');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = ICON_VOTE;
  const text = el('topic-vote__vote-label', 'Vote', 'span');
  const context = el('visually-hidden', ` for ${topic.label}`, 'span');
  button.append(icon, text, context);
  item.append(label, button);
  return item;
}

/**
 * @param {Element} block
 * @returns {void}
 */
export default function decorate(block) {
  const { intro, topics: authored, config } = readBlock(block);
  const { topics, conflicts } = assignIds(authored);
  if (conflicts.length) {
    // eslint-disable-next-line no-console
    console.warn(`topic-vote: duplicate topic ids (${conflicts.join(', ')}); voting is off until they are fixed.`);
  }
  const endpoint = conflicts.length ? '' : resolveEndpoint(config.endpoint);
  const copy = {
    ...COPY,
    success: config.success || COPY.success,
    error: config.error || COPY.error,
    unavailable: config.unavailable || COPY.unavailable,
  };

  // Stable anchor for links such as the Research grid's "research next" card.
  if (!block.id && !document.getElementById(ANCHOR_ID)) block.id = ANCHOR_ID;

  blockSeq += 1;
  const uid = `topic-vote-${blockSeq}`;
  const selected = new Set();
  let state = endpoint ? 'idle' : 'unavailable';
  let requestToken = 0;

  const introEl = el('topic-vote__intro');
  introEl.append(...intro);
  const heading = introEl.querySelector('h1, h2, h3, h4, h5, h6');
  if (heading && !heading.id) heading.id = `${uid}-heading`;

  const form = el('topic-vote__form', '', 'form');
  form.noValidate = true;
  if (heading) form.setAttribute('aria-labelledby', heading.id);

  const meter = el('topic-vote__meter');
  const pips = el('topic-vote__pips', '', 'span');
  pips.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < MAX_VOTES; i += 1) pips.append(el('topic-vote__pip', '', 'i'));
  const count = el('topic-vote__count', '', 'span');
  count.id = `${uid}-count`;
  meter.append(pips, count);

  const list = el('topic-vote__list', '', 'ul');
  list.setAttribute('role', 'list');
  const items = topics.map(buildItem);
  list.append(...items);

  const message = el('topic-vote__message', '', 'p');
  message.id = `${uid}-message`;
  message.hidden = true;

  const actions = el('topic-vote__actions');
  const submit = el('button topic-vote__submit', copy.submit, 'button');
  submit.type = 'submit';
  actions.append(submit);

  const result = el('topic-vote__result', '', 'p');
  result.id = `${uid}-result`;
  result.tabIndex = -1;
  result.hidden = true;

  const status = el('topic-vote__status visually-hidden');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');

  form.append(meter, list, message, actions, result, status);
  block.replaceChildren(introEl, form);
  block.classList.toggle('topic-vote--no-intro', !intro.length);

  const announce = (text) => {
    // Repeated identical messages are not re-announced unless the text changes.
    status.textContent = status.textContent === text ? `${text}\u00a0` : text;
  };

  const showMessage = (text, tone = 'info') => {
    message.textContent = text;
    message.hidden = !text;
    message.classList.toggle('topic-vote__message--error', tone === 'error');
  };

  const sync = () => {
    const left = MAX_VOTES - selected.size;
    const locked = state !== 'idle' && state !== 'error';
    count.textContent = copy.left(left);
    [...pips.children].forEach((pip, i) => pip.classList.toggle('topic-vote__pip--used', i >= left));
    items.forEach((item, i) => {
      const on = selected.has(topics[i].id);
      const button = item.querySelector('.topic-vote__vote');
      item.classList.toggle('topic-vote__item--voted', on);
      button.setAttribute('aria-pressed', String(on));
      button.querySelector('.topic-vote__vote-label').textContent = on ? 'Voted' : 'Vote';
      button.querySelector('.topic-vote__icon').innerHTML = on ? ICON_VOTED : ICON_VOTE;
      const unavailable = locked || (!on && left === 0);
      if (unavailable) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      if (message.hidden) button.removeAttribute('aria-describedby');
      else button.setAttribute('aria-describedby', message.id);
    });
    if (locked) submit.setAttribute('aria-disabled', 'true');
    else submit.removeAttribute('aria-disabled');
  };

  if (state === 'unavailable') {
    form.addEventListener('submit', (event) => event.preventDefault());
    block.classList.add('topic-vote--unavailable');
    meter.hidden = true;
    showMessage(copy.unavailable);
    list.setAttribute('aria-describedby', message.id);
    submit.setAttribute('aria-describedby', message.id);
    sync();
    return;
  }

  list.addEventListener('click', (event) => {
    const button = event.target.closest('.topic-vote__vote');
    if (!button || state === 'submitting' || state === 'done') return;
    const item = button.closest('.topic-vote__item');
    const topic = topics[items.indexOf(item)];
    if (!topic) return;

    if (selected.has(topic.id)) {
      selected.delete(topic.id);
      item.classList.remove('topic-vote__item--just-voted');
      showMessage('');
      announce(`${copy.removed(topic.label)} ${copy.left(MAX_VOTES - selected.size)}.`);
    } else if (selected.size >= MAX_VOTES) {
      showMessage(copy.limit);
      sync();
      announce(copy.limit);
      return;
    } else {
      selected.add(topic.id);
      showMessage('');
      item.classList.remove('topic-vote__item--just-voted');
      // Restart the draw animation on repeat votes.
      item.getBoundingClientRect();
      item.classList.add('topic-vote__item--just-voted');
      announce(`${copy.left(MAX_VOTES - selected.size)}.`);
    }
    if (state === 'error') {
      state = 'idle';
      result.hidden = true;
    }
    sync();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state === 'submitting' || state === 'done') return;
    if (!selected.size) {
      showMessage(copy.empty, 'error');
      sync();
      announce(copy.empty);
      items[0]?.querySelector('.topic-vote__vote')?.focus();
      return;
    }

    state = 'submitting';
    result.hidden = true;
    showMessage('');
    submit.setAttribute('aria-busy', 'true');
    sync();
    announce(copy.submitting);

    requestToken += 1;
    const token = requestToken;
    const vote = topics.filter(({ id }) => selected.has(id));
    const ok = await submitTopicVote(endpoint, { topics: vote });
    if (token !== requestToken || state !== 'submitting') return;
    submit.removeAttribute('aria-busy');
    // Only pull focus back if the visitor is still in this block; otherwise
    // the live region alone tells them how it went.
    const active = document.activeElement;
    const focusWasHere = active === submit || (active !== document.body && block.contains(active));

    result.classList.toggle('topic-vote__result--error', !ok);
    result.textContent = ok ? copy.success : copy.error;
    result.hidden = false;
    if (ok) {
      state = 'done';
      block.classList.add('topic-vote--submitted');
      actions.hidden = true;
      trackInteraction('topic-vote-success', window.location.href);
    } else {
      state = 'error';
    }
    sync();
    announce(result.textContent);
    if (focusWasHere) result.focus();
  });

  sync();
}
