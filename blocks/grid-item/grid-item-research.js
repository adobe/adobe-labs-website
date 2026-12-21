import { toSafeHttpUrl } from '../../scripts/utils/utils.js';

/**
 * Opt-in grid-item variants for the Research landing peer cards.
 * `Grid Item (coming-soon)` lists upcoming research questions with no action.
 * `Grid Item (research-next)` invites readers to the topic-voting list.
 */
export const RESEARCH_CARD_VARIANTS = ['coming-soon', 'research-next'];

const DEFAULT_HEADINGS = {
  'coming-soon': 'Coming soon',
  'research-next': 'What should we research next?',
};
const DEFAULT_CTA_TEXT = 'Vote on topics';
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const REDUCED_MOTION_MQ = '(prefers-reduced-motion: reduce)';

/**
 * The research card variant on `block`, or '' when it is a regular card.
 * @param {Element} block
 * @returns {string}
 */
export function getResearchCardVariant(block) {
  return RESEARCH_CARD_VARIANTS.find((name) => block.classList.contains(name)) || '';
}

/**
 * Whether a node carries visible content.
 * @param {Node} node
 * @returns {boolean}
 */
function hasContent(node) {
  if (node.nodeType === Node.TEXT_NODE) return Boolean(node.textContent.trim());
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  return Boolean(node.textContent.trim()) || node.matches('a[href]') || Boolean(node.querySelector('a[href]'));
}

/**
 * Element-wrapped child nodes of `cells`, with loose text wrapped in a `<p>`.
 * Media is dropped: these cards are text only, so "Coming soon" never ships in artwork.
 * @param {Element[]} cells
 * @returns {Element[]}
 */
function collectNodes(cells) {
  const nodes = [];
  cells.forEach((cell) => {
    let loose = null;
    [...cell.childNodes].forEach((node) => {
      if (node.nodeType === Node.ELEMENT_NODE && !['A', 'STRONG', 'EM', 'SPAN', 'BR', 'B', 'I'].includes(node.tagName)) {
        loose = null;
        node.querySelectorAll('picture, img, video, svg').forEach((media) => media.remove());
        if (node.matches('picture, img, video, svg')) return;
        if (hasContent(node)) nodes.push(node);
        return;
      }
      if (!hasContent(node) && node.nodeName !== 'BR') return;
      if (!loose) {
        loose = document.createElement('p');
        nodes.push(loose);
      }
      loose.append(node);
    });
  });
  return nodes;
}

/**
 * A heading element with `text`, at `level` (clamped to 2-6).
 * @param {number} level
 * @param {string} text
 * @returns {HTMLHeadingElement}
 */
function createHeading(level, text) {
  const heading = document.createElement(`h${Math.min(Math.max(level, 2), 6)}`);
  heading.textContent = text;
  return heading;
}

/**
 * Split authored nodes into a heading and the remaining body nodes.
 * Without an authored heading, the first plain paragraph is promoted; failing
 * that, the variant's default heading is used.
 * @param {Element[]} nodes
 * @param {string} fallback
 * @returns {{ heading: HTMLHeadingElement, body: Element[] }}
 */
function takeHeading(nodes, fallback) {
  const index = nodes.findIndex((node) => node.matches(HEADING_SELECTOR));
  if (index >= 0) {
    const [heading] = nodes.splice(index, 1);
    return { heading, body: nodes };
  }
  const promote = nodes.findIndex((node) => node.tagName === 'P' && !node.querySelector('a'));
  if (promote >= 0) {
    const [paragraph] = nodes.splice(promote, 1);
    return { heading: createHeading(2, paragraph.textContent.trim()), body: nodes };
  }
  return { heading: createHeading(2, fallback), body: nodes };
}

/**
 * Replace every link inside `root` with its text. Coming soon has nothing to open yet.
 * @param {Element} root
 */
function unwrapLinks(root) {
  root.querySelectorAll('a').forEach((a) => {
    const wrapper = a.closest('.button-wrapper');
    if (wrapper) wrapper.classList.remove('button-wrapper');
    a.replaceWith(...a.childNodes);
  });
  root.querySelectorAll('button').forEach((button) => button.remove());
}

/**
 * Card shell shared by both variants.
 * @param {string} variant
 * @param {HTMLHeadingElement} heading
 * @param {Element[]} intro Extra header nodes
 * @returns {{ card: HTMLDivElement, header: HTMLDivElement }}
 */
function createCard(variant, heading, intro = []) {
  const card = document.createElement('div');
  card.className = `grid-item__research grid-item__research--${variant}`;
  const header = document.createElement('div');
  header.className = 'grid-item__research-header';
  heading.classList.add('grid-item__research-heading');
  header.append(heading, ...intro);
  card.append(header);
  return card;
}

/**
 * Coming soon item from an authored row: question cell, then description cell.
 * @param {Element} row
 * @param {number} level Heading level for the question
 * @returns {HTMLLIElement|null}
 */
function createComingSoonItem(row, level) {
  const [termCell, ...descriptionCells] = [...row.children];
  if (!termCell) return null;
  const termNodes = collectNodes([termCell]);
  const descriptionNodes = collectNodes(descriptionCells);
  if (!termNodes.length && !descriptionNodes.length) return null;

  const li = document.createElement('li');
  li.className = 'grid-item__research-item';

  const term = document.createElement('div');
  term.className = 'grid-item__research-term';
  const authoredHeading = termNodes.find((node) => node.matches(HEADING_SELECTOR));
  if (authoredHeading) term.append(authoredHeading);
  else if (termNodes.length) {
    term.append(createHeading(level, termNodes.map((node) => node.textContent.trim()).join(' ')));
  }
  if (term.childElementCount) li.append(term);

  if (descriptionNodes.length) {
    const description = document.createElement('div');
    description.className = 'grid-item__research-description';
    description.append(...descriptionNodes);
    li.append(description);
  }
  unwrapLinks(li);
  return li;
}

/**
 * Build the Coming soon card, or null when there are no upcoming items.
 * Row 1 is the heading (and optional intro); every later row is one question.
 * @param {Element} block
 * @returns {HTMLDivElement|null}
 */
function buildComingSoon(block) {
  const [headerRow, ...itemRows] = [...block.children];
  const { heading, body } = takeHeading(
    collectNodes(headerRow ? [...headerRow.children] : []),
    DEFAULT_HEADINGS['coming-soon'],
  );
  const level = Number(heading.tagName.slice(1)) + 1;

  const items = itemRows.map((row) => createComingSoonItem(row, level)).filter(Boolean);
  if (!items.length) return null;

  const card = createCard('coming-soon', heading, body);
  unwrapLinks(card);
  const list = document.createElement('ul');
  list.className = 'grid-item__research-list';
  list.setAttribute('role', 'list');
  items.forEach((item, index) => {
    item.style.setProperty('--grid-item-research-index', index);
    list.append(item);
  });
  card.append(list);
  return card;
}

/**
 * Id of the same-page fragment `link` points to, '' for any other URL,
 * or null when the fragment cannot be decoded (an unavailable target).
 * @param {HTMLAnchorElement} link
 * @returns {string|null}
 */
function getSamePageFragment(link) {
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname !== window.location.pathname) return '';
  if (!url.hash) return '';
  try {
    return decodeURIComponent(url.hash.slice(1));
  } catch {
    return null;
  }
}

/**
 * Keep a same-page CTA honest: it shows only while its fragment target exists.
 * Later sections (e.g. topic-vote setting `id="vote-on-topics"` on itself) can
 * decorate after this card, so watch the DOM until the target appears, then stop.
 * @param {HTMLAnchorElement} link
 * @param {HTMLElement} action The element hidden while the target is missing
 */
function guardAnchorTarget(link, action) {
  const id = getSamePageFragment(link);
  if (id === null) {
    action.hidden = true;
    return;
  }
  if (!id) return;
  const sync = () => {
    const found = Boolean(document.getElementById(id));
    action.hidden = !found;
    return found;
  };
  if (sync()) return;
  const observer = new MutationObserver(() => {
    if (sync()) observer.disconnect();
  });
  observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['id'] });
}

/**
 * Move focus to an in-page anchor target after the browser jumps to it.
 * A missing target cancels the jump and hides the action.
 * @param {HTMLAnchorElement} link
 * @param {HTMLElement} action
 */
function focusAnchorTarget(link, action) {
  link.addEventListener('click', (event) => {
    const id = getSamePageFragment(link);
    if (id === '') return;
    const target = id && document.getElementById(id);
    if (!target) {
      event.preventDefault();
      action.hidden = true;
      return;
    }
    if (!target.matches('a[href], button, input, select, textarea, [tabindex]')) target.tabIndex = -1;
    queueMicrotask(() => target.focus({ preventScroll: true }));
  });
}

/**
 * Build the research-next card, or null when no safe link to the voting list was authored.
 * Content: heading, description, and one link (its text is the action label).
 * @param {Element} block
 * @returns {HTMLDivElement|null}
 */
function buildResearchNext(block) {
  const nodes = collectNodes([...block.children].flatMap((row) => [...row.children]));
  const linkNode = nodes.find((node) => node.querySelector('a[href]') || node.matches('a[href]'));
  const authoredLink = linkNode?.matches('a[href]') ? linkNode : linkNode?.querySelector('a[href]');
  const href = toSafeHttpUrl(authoredLink?.getAttribute('href'));
  if (!href) return null;

  const label = authoredLink.textContent.trim() || DEFAULT_CTA_TEXT;
  // Drop the paragraph that only held the link; keep any copy that surrounds an inline link.
  if (linkNode.textContent.trim() === authoredLink.textContent.trim()) {
    nodes.splice(nodes.indexOf(linkNode), 1);
  } else {
    authoredLink.replaceWith(...authoredLink.childNodes);
  }

  const { heading, body } = takeHeading(nodes, DEFAULT_HEADINGS['research-next']);
  const card = createCard('research-next', heading);

  const content = document.createElement('div');
  content.className = 'grid-item__research-body';
  body.forEach((node) => node.classList.add('body-lg'));
  content.append(...body);

  const action = document.createElement('p');
  action.className = 'grid-item__research-action';
  const cta = document.createElement('a');
  const authoredHref = authoredLink.getAttribute('href');
  // Keep same-page anchors relative so the jump stays in page.
  cta.href = authoredHref.startsWith('#') ? authoredHref : href;
  cta.className = 'button button--outline grid-item__research-cta';
  const text = document.createElement('span');
  text.textContent = label;
  const icon = document.createElement('span');
  icon.className = 'grid-item__research-cta-icon';
  icon.setAttribute('aria-hidden', 'true');
  cta.append(text, icon);
  if (cta.getAttribute('href').startsWith('#')) cta.classList.add('grid-item__research-cta--anchor');
  focusAnchorTarget(cta, action);
  guardAnchorTarget(cta, action);
  action.append(cta);
  content.append(action);

  card.append(content);
  return card;
}

/**
 * Hide the block and its wrapper; also hide the section when nothing else in it is visible.
 * @param {Element} block
 */
function hideCard(block) {
  block.replaceChildren();
  block.hidden = true;
  const wrapper = block.parentElement;
  if (!wrapper) return;
  wrapper.hidden = true;
  const section = wrapper.closest('.section');
  if (section && ![...section.children].some((child) => !child.hidden)) section.hidden = true;
}

/**
 * Reveal the card once it scrolls into view (FAQ-style draw and rise).
 * Skipped under reduced motion or without IntersectionObserver, so the card stays static.
 * @param {Element} block
 */
function armReveal(block) {
  if (typeof window.IntersectionObserver !== 'function') return;
  if (window.matchMedia?.(REDUCED_MOTION_MQ).matches) return;
  block.classList.add('grid-item--reveal');
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-revealed');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.15 });
  observer.observe(block);
}

/**
 * Decorate a research card variant. Returns false when `block` is a regular grid item.
 * @param {Element} block
 * @returns {boolean}
 */
export default function decorateResearchCard(block) {
  const variant = getResearchCardVariant(block);
  if (!variant) return false;
  if (block.querySelector('.grid-item__research')) return true;

  const card = variant === 'coming-soon' ? buildComingSoon(block) : buildResearchNext(block);
  if (!card) {
    hideCard(block);
    return true;
  }
  block.classList.add('grid-item', 'grid-item--research');
  block.replaceChildren(card);
  armReveal(block);
  return true;
}
