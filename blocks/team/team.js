import { createOptimizedPicture } from '../../scripts/aem.js';
import { getCellMedia, getCellText, toSafeHttpUrl } from '../../scripts/utils/utils.js';

/**
 * One row per person: photo | name (optionally linked), role, intro.
 * The photo cell is found by its content, so swapped or missing cells still render.
 */

// The photo shows at 8rem at most; 256px covers 2x screens.
export const TEAM_IMAGE_BREAKPOINTS = [{ width: '256' }];

/**
 * @typedef {object} TeamMember
 * @property {Element|null} picture
 * @property {string} name
 * @property {string} href Sanitized http(s) URL, or empty
 * @property {string} role
 * @property {Element[]} intro
 */

/**
 * @param {Element} paragraph
 * @returns {Element[]} One paragraph per line, keeping links
 */
function splitOnBreaks(paragraph) {
  const lines = [document.createElement('p')];
  [...paragraph.childNodes].forEach((node) => {
    if (node.nodeName === 'BR') {
      lines.push(document.createElement('p'));
    } else {
      lines[lines.length - 1].append(node);
    }
  });
  return lines.filter((line) => getCellText(line));
}

/**
 * A single-line cell has no `<p>`, so its text is wrapped in one. Name and
 * role may be split by Shift+Enter (`<br>`); breaks in the intro are kept.
 *
 * @param {Element} cell
 * @returns {Element[]}
 */
function getLines(cell) {
  let blocks = [...cell.children].filter((el) => !el.matches('picture, img') && getCellText(el));
  if (!blocks.length && getCellText(cell)) {
    const p = document.createElement('p');
    p.append(...cell.childNodes);
    blocks = [p];
  }

  return blocks.reduce((lines, el) => {
    if (lines.length < 2 && el.matches('p') && el.querySelector('br')) {
      return [...lines, ...splitOnBreaks(el)];
    }
    return [...lines, el];
  }, []);
}

/**
 * @param {Element} row
 * @returns {TeamMember}
 */
function getMember(row) {
  const cells = [...row.children];
  const mediaCell = cells.find((cell) => getCellMedia(cell));
  // Last, so a placeholder typed in an empty photo cell doesn't win.
  const textCell = cells.filter((cell) => cell !== mediaCell && getCellText(cell)).at(-1);
  const [nameLine, roleLine, ...intro] = textCell ? getLines(textCell) : [];

  return {
    picture: getCellMedia(mediaCell),
    name: getCellText(nameLine),
    href: toSafeHttpUrl(nameLine?.querySelector('a[href]')?.getAttribute('href')),
    role: getCellText(roleLine),
    intro,
  };
}

/**
 * Rows without a name are dropped.
 *
 * @param {Element} block
 * @returns {TeamMember[]}
 */
export function getTeamMembers(block) {
  return [...block.children].map(getMember).filter(({ name }) => name);
}

/**
 * Rebuilt small: the authored `<picture>` requests full-column sizes.
 *
 * @param {Element} picture
 * @returns {Element|null}
 */
function buildPhoto(picture) {
  const img = picture.matches('img') ? picture : picture.querySelector('img');
  if (!img?.getAttribute('src')) return null;

  const optimized = createOptimizedPicture(
    img.getAttribute('src'),
    img.getAttribute('alt') || '',
    false,
    TEAM_IMAGE_BREAKPOINTS,
  );
  const optimizedImg = optimized.querySelector('img');
  optimizedImg.width = 256;
  optimizedImg.height = 256;

  const media = document.createElement('div');
  media.className = 'team__photo';
  media.append(optimized);
  return media;
}

/**
 * @param {TeamMember} member
 * @param {string} tagName `li` inside a list, `div` for a lone person
 * @returns {HTMLElement}
 */
function buildMember(member, tagName) {
  const item = document.createElement(tagName);
  item.className = 'team__member';

  const photo = member.picture && buildPhoto(member.picture);
  if (photo) item.append(photo);

  const header = document.createElement('div');
  header.className = 'team__header';

  const name = document.createElement('p');
  name.className = 'team__name heading-6';
  if (member.href) {
    const link = document.createElement('a');
    link.href = member.href;
    link.textContent = member.name;
    name.append(link);
  } else {
    name.textContent = member.name;
  }
  header.append(name);

  if (member.role) {
    const role = document.createElement('p');
    role.className = 'team__role body-sm';
    role.textContent = member.role;
    header.append(role);
  }
  item.append(header);

  if (member.intro.length) {
    const intro = document.createElement('div');
    intro.className = 'team__intro';
    intro.append(...member.intro);
    item.append(intro);
  }

  return item;
}

/**
 * A lone person isn't wrapped in a list, so screen readers don't announce "list, 1 item".
 *
 * @param {Element} block
 */
export default function decorate(block) {
  const members = getTeamMembers(block);
  if (members.length < 2) {
    block.replaceChildren(...members.map((member) => buildMember(member, 'div')));
    return;
  }

  const list = document.createElement('ul');
  list.className = 'team__list';
  members.forEach((member) => list.append(buildMember(member, 'li')));
  block.replaceChildren(list);
}
