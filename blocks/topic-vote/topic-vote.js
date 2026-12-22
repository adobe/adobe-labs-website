/**
 * Topic vote. Each topic is sent to the endpoint as soon as its Vote button
 * is activated (see scripts/services/topic-vote.js).
 *
 * Rows:
 *  - a cell with a heading: intro copy
 *  - a single text cell (or a list): one topic per row / list item
 *  - `topic | id`: a topic with an authored id sent to the service
 *  - `endpoint | URL`, `success | copy`, `error | copy`, `unavailable | copy`: config
 */
import { resolveEndpoint, submitTopicVote } from '../../scripts/services/topic-vote.js';
import { trackInteraction } from '../../scripts/utils/utils.js';

export const ANCHOR_ID = 'vote-on-topics';

const CONFIG_KEYS = ['endpoint', 'success', 'error', 'unavailable'];

const COPY = {
  vote: 'Vote',
  retry: 'Try again',
  submitting: 'Sending your vote…',
  success: 'Thanks for voting. Your response has been sent.',
  error: 'We couldn’t send your vote. Try again.',
  unavailable: 'Voting isn’t available right now. You can still read the topics below.',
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
  const state = endpoint ? 'idle' : 'unavailable';
  let requestToken = 0;

  const introEl = el('topic-vote__intro');
  introEl.append(...intro);
  const heading = introEl.querySelector('h1, h2, h3, h4, h5, h6');
  if (heading && !heading.id) heading.id = `${uid}-heading`;

  const form = el('topic-vote__form');
  if (heading) {
    form.setAttribute('role', 'group');
    form.setAttribute('aria-labelledby', heading.id);
  }

  const list = el('topic-vote__list', '', 'ul');
  list.setAttribute('role', 'list');
  const items = topics.map(buildItem);
  list.append(...items);

  const message = el('topic-vote__message', '', 'p');
  message.id = `${uid}-message`;
  message.hidden = true;

  const status = el('topic-vote__status visually-hidden');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');

  form.append(list, message, status);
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

  const voted = new Set();
  let sending = '';
  let failed = '';

  const sync = () => {
    items.forEach((item, i) => {
      const { id } = topics[i];
      const on = voted.has(id);
      const button = item.querySelector('.topic-vote__vote');
      item.classList.toggle('topic-vote__item--voted', on);
      button.setAttribute('aria-pressed', String(on));
      let buttonLabel = copy.vote;
      if (on) buttonLabel = 'Voted';
      else if (failed === id) buttonLabel = copy.retry;
      button.querySelector('.topic-vote__vote-label').textContent = buttonLabel;
      button.querySelector('.topic-vote__icon').innerHTML = on ? ICON_VOTED : ICON_VOTE;
      const unavailable = state === 'unavailable' || Boolean(sending) || on;
      if (unavailable) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      if (sending === id) button.setAttribute('aria-busy', 'true');
      else button.removeAttribute('aria-busy');
      if (message.hidden) button.removeAttribute('aria-describedby');
      else button.setAttribute('aria-describedby', message.id);
    });
  };

  if (state === 'unavailable') {
    block.classList.add('topic-vote--unavailable');
    showMessage(copy.unavailable);
    list.setAttribute('aria-describedby', message.id);
    announce(copy.unavailable);
    sync();
    return;
  }

  list.addEventListener('click', (event) => {
    const button = event.target.closest('.topic-vote__vote');
    if (!button || sending) return;
    const item = button.closest('.topic-vote__item');
    const topic = topics[items.indexOf(item)];
    if (!topic || voted.has(topic.id)) return;

    failed = '';
    sending = topic.id;
    showMessage(copy.submitting);
    sync();
    announce(copy.submitting);

    requestToken += 1;
    const token = requestToken;
    submitTopicVote(endpoint, { topics: [topic] }).then((ok) => {
      if (token !== requestToken || !block.isConnected) return;
      sending = '';
      if (ok) {
        voted.add(topic.id);
        failed = '';
        item.classList.remove('topic-vote__item--just-voted');
        item.getBoundingClientRect();
        item.classList.add('topic-vote__item--just-voted');
        showMessage(copy.success);
        trackInteraction('topic-vote-success', window.location.href);
      } else {
        failed = topic.id;
        showMessage(copy.error, 'error');
      }
      sync();
      announce(ok ? copy.success : copy.error);
    });
  });

  sync();
}
