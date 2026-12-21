import { toClassName } from '../../scripts/aem.js';
import {
  AUTHOR_CREDITS_BLOCK,
  canShowAuthorCredits,
  getAuthorCreditRows,
  getCellMedia,
  getCellText,
} from '../../scripts/utils/utils.js';

const ILLUSTRATIVE_NOTICE = 'Illustrative mock biographies, not factual author biographies.';

/**
 * Up to two initials, ignoring parenthetical suffixes such as "(PhD)".
 *
 * @param {string} name
 * @returns {string}
 */
function getInitials(name) {
  return name
    .replace(/\s*\(.*?\)/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
}

/**
 * Decorative avatar: initials, covered by an authored portrait or, once it
 * loads, the byline's `/media/authors/<slug>.png` photo. The name sits next
 * to it, so the avatar is hidden from assistive tech.
 *
 * @param {string} name
 * @param {Element} [photoCell] Optional authored portrait cell
 * @returns {HTMLSpanElement}
 */
function buildAvatar(name, photoCell) {
  const avatar = document.createElement('span');
  avatar.className = 'about-the-authors__avatar';
  avatar.setAttribute('aria-hidden', 'true');

  const initials = document.createElement('span');
  initials.className = 'about-the-authors__initials';
  initials.textContent = getInitials(name);
  avatar.append(initials);

  const authored = getCellMedia(photoCell);
  if (authored) {
    const imgs = authored.tagName === 'IMG' ? [authored] : [...authored.querySelectorAll('img')];
    imgs.forEach((img) => { img.alt = ''; });
    avatar.append(authored);
    avatar.classList.add('about-the-authors__avatar--photo');
    return avatar;
  }

  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.hidden = true;
  img.addEventListener('load', () => {
    img.hidden = false;
    avatar.classList.add('about-the-authors__avatar--photo');
  });
  img.addEventListener('error', () => img.remove());
  img.src = `/media/authors/${toClassName(name)}.png`;
  avatar.append(img);
  return avatar;
}

/**
 * One approved author entry. Role and bio render only when authored.
 *
 * @param {{ name: string, id: string, cells: Element[] }} credit
 * @param {string} tagName `li` inside a list, `div` for a lone author
 * @returns {HTMLElement}
 */
function buildEntry({ name, id, cells }, tagName) {
  const [, roleCell, bioCell, photoCell] = cells;
  const entry = document.createElement(tagName);
  entry.className = 'about-the-authors__entry';
  entry.id = id;
  entry.tabIndex = -1;
  entry.append(buildAvatar(name, photoCell));

  const body = document.createElement('div');
  body.className = 'about-the-authors__body';

  const heading = document.createElement('h3');
  heading.className = 'about-the-authors__name';
  heading.textContent = name;
  body.append(heading);

  const role = getCellText(roleCell);
  if (role) {
    const roleEl = document.createElement('p');
    roleEl.className = 'about-the-authors__role';
    roleEl.textContent = role;
    body.append(roleEl);
  }

  const bio = getCellText(bioCell);
  if (bio) {
    const bioEl = document.createElement('p');
    bioEl.className = 'about-the-authors__bio';
    bioEl.textContent = bio;
    body.append(bioEl);
  }

  entry.append(body);
  return entry;
}

/**
 * Empties the block and hides its section wrapper so nothing renders.
 *
 * @param {Element} block
 */
function renderNothing(block) {
  block.replaceChildren();
  block.hidden = true;
  const wrapper = block.closest(`.${AUTHOR_CREDITS_BLOCK}-wrapper`);
  if (wrapper) wrapper.hidden = true;
}

/**
 * Focuses the entry a byline link points to, and returns focus to that
 * link on Escape.
 *
 * @param {Element} block
 */
function bindBylineNavigation(block) {
  let lastLink = null;

  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('.article-meta__author-link');
    if (!link) return;
    const entry = block.querySelector(`[id="${link.hash.slice(1)}"]`);
    if (!entry) return;
    lastLink = link;
    entry.focus();
  });

  block.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const entry = event.target.closest('.about-the-authors__entry');
    if (!entry) return;
    const link = (lastLink?.isConnected && lastLink.hash === `#${entry.id}`)
      ? lastLink
      : document.querySelector(`.article-meta__author-link[href="#${entry.id}"]`);
    if (!link) return;
    event.preventDefault();
    link.focus();
  });
}

/**
 * About the authors: one entry per approved article credit (page `words-by`
 * or `author` metadata), linked from the byline. Rows: name | role,
 * affiliation | bio | photo. Rows for names not credited on the page are
 * never shown, and with no matching rows the block renders nothing. The
 * `illustrative` variant adds a notice that bios are not factual.
 *
 * @param {Element} block
 */
export default function decorate(block) {
  const isFirst = document.querySelector(`.${AUTHOR_CREDITS_BLOCK}`) === block;
  const credits = isFirst && canShowAuthorCredits() ? getAuthorCreditRows(block) : [];
  if (!credits.length) {
    renderNothing(block);
    return;
  }

  const titleId = `${AUTHOR_CREDITS_BLOCK}-title`;
  const title = document.createElement('h2');
  title.className = 'about-the-authors__title';
  title.id = titleId;
  title.textContent = 'About the authors';

  const isList = credits.length > 1;
  const list = document.createElement(isList ? 'ul' : 'div');
  list.className = 'about-the-authors__list';
  credits.forEach((credit) => list.append(buildEntry(credit, isList ? 'li' : 'div')));

  const content = [title];
  if (block.classList.contains('illustrative') && list.querySelector('.about-the-authors__bio')) {
    const notice = document.createElement('p');
    notice.className = 'about-the-authors__notice';
    notice.textContent = ILLUSTRATIVE_NOTICE;
    content.push(notice);
  }
  content.push(list);

  block.setAttribute('role', 'region');
  block.setAttribute('aria-labelledby', titleId);
  block.replaceChildren(...content);
  bindBylineNavigation(block);
}
