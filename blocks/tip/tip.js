/**
 * Tip block: an optional, always-visible guide tip beside the passage it explains.
 *
 * Authoring (all rows optional; authors may omit the block entirely):
 * - Row 1: the tip title. A heading keeps its level; a short plain line becomes an h3.
 * - Further rows: the tip body (paragraphs, lists, links).
 * A single cell whose first element is a heading also works.
 *
 * The tip is a quiet callout in the article column, right after the passage
 * it explains, on every viewport.
 *
 * No disclosure, no live region, no motion: the tip is static editorial context.
 */

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const DEFAULT_LABEL = 'Tip';
const TITLE_ID_BASE = 'tip-title';

/**
 * Whether an element other than `self` already uses `id`.
 * @param {string} id
 * @param {Element} self
 * @returns {boolean}
 */
function isIdTaken(id, self) {
  const selector = `[id="${id.replace(/["\\]/g, '\\$&')}"]`;
  return [...document.querySelectorAll(selector)].some((el) => el !== self);
}

/**
 * `tip-title`, or `tip-title-2`, `tip-title-3`, … if that id is taken.
 * @returns {string}
 */
function uniqueTitleId() {
  let id = TITLE_ID_BASE;
  for (let n = 2; document.getElementById(id); n += 1) id = `${TITLE_ID_BASE}-${n}`;
  return id;
}

/**
 * Non-empty element content of every authored cell. Bare text becomes a <p>.
 * @param {Element} block
 * @returns {Element[][]} One array of nodes per non-empty row
 */
function readRows(block) {
  return [...block.children]
    .map((row) => [...row.children].flatMap((cell) => {
      if (!cell.textContent.trim()) return [];
      if (cell.children.length) return [...cell.children].filter((el) => el.textContent.trim());
      const p = document.createElement('p');
      p.textContent = cell.textContent.trim();
      return [p];
    }))
    .filter((nodes) => nodes.length);
}

/**
 * Split authored rows into a title and body nodes.
 * @param {Element[][]} rows
 * @returns {{ title: Element|null, body: Element[] }}
 */
function splitContent(rows) {
  const nodes = rows.flat();
  const [first] = nodes;
  if (!first) return { title: null, body: [] };
  if (first.matches(HEADING_SELECTOR)) return { title: first, body: nodes.slice(1) };
  // A first row of one plain line, followed by more rows, is the title.
  if (rows.length > 1 && rows[0].length === 1 && first.tagName === 'P' && !first.querySelector('a')) {
    const h3 = document.createElement('h3');
    h3.textContent = first.textContent.trim();
    return { title: h3, body: nodes.slice(1) };
  }
  return { title: null, body: nodes };
}

/**
 * Remove an empty tip and its wrapper so it leaves no gap. The prose on
 * either side then rejoins one default-content wrapper, keeping normal
 * paragraph spacing instead of the larger gap between section children.
 * @param {Element} block
 */
function removeEmpty(block) {
  const wrapper = block.parentElement;
  block.remove();
  if (!wrapper?.classList.contains('tip-wrapper') || wrapper.children.length) return;
  const before = wrapper.previousElementSibling;
  const after = wrapper.nextElementSibling;
  wrapper.remove();
  const isProse = (el) => el?.classList.contains('default-content-wrapper');
  if (isProse(before) && isProse(after)) {
    before.append(...after.childNodes);
    after.remove();
  }
}

export default function decorate(block) {
  const { title, body } = splitContent(readRows(block));
  if (!title && !body.length) {
    removeEmpty(block);
    return;
  }

  const aside = document.createElement('aside');
  aside.className = 'tip__aside';

  if (title) {
    title.classList.add('tip__title');
    if (!title.id || isIdTaken(title.id, title)) title.id = uniqueTitleId();
    aside.setAttribute('aria-labelledby', title.id);
    aside.append(title);
  } else {
    aside.setAttribute('aria-label', DEFAULT_LABEL);
  }

  if (body.length) {
    const content = document.createElement('div');
    content.className = 'tip__body';
    content.append(...body);
    aside.append(content);
  }

  block.replaceChildren(aside);
}
