/**
 * Tip block: an optional, always-visible guide tip beside the passage it explains.
 *
 * Authoring (all rows optional; authors may omit the block entirely):
 * - Row 1: the tip title. A heading keeps its level; a short plain line becomes an h3.
 * - Further rows: the tip body (paragraphs, lists, links).
 * A single cell whose first element is a heading also works.
 *
 * Variants:
 * - (default) inline: a quiet callout in the article column, after the passage.
 * - `margin`: on wide screens the tip sits in the gutter beside the passage
 *   it follows; below that it stays inline in the article column.
 *
 * No disclosure, no live region, no motion: the tip is static editorial context.
 */

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const DEFAULT_LABEL = 'Tip';
let tipCount = 0;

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
 * Remove an empty tip and its wrapper so it leaves no gap.
 * @param {Element} block
 */
function removeEmpty(block) {
  const wrapper = block.parentElement;
  block.remove();
  if (wrapper?.classList.contains('tip-wrapper') && !wrapper.children.length) wrapper.remove();
}

/**
 * Margin variant: pair the tip with the passage just before it so wide
 * layouts can place it in the gutter beside that passage. Without a
 * preceding passage the tip falls back to inline.
 * @param {Element} block
 */
function pairWithPassage(block) {
  const wrapper = block.parentElement;
  const previous = wrapper?.previousElementSibling;
  const passage = previous?.classList.contains('default-content-wrapper')
    ? previous.lastElementChild
    : null;
  if (!passage || passage.matches(HEADING_SELECTOR)) {
    block.classList.remove('margin');
    return;
  }
  const group = document.createElement('div');
  group.className = 'tip__group';
  passage.replaceWith(group);
  group.append(passage, block);
  if (wrapper.classList.contains('tip-wrapper') && !wrapper.children.length) wrapper.remove();
}

export default function decorate(block) {
  const { title, body } = splitContent(readRows(block));
  if (!title && !body.length) {
    removeEmpty(block);
    return;
  }

  tipCount += 1;
  const aside = document.createElement('aside');
  aside.className = 'tip__aside';

  if (title) {
    title.classList.add('tip__title');
    title.id ||= `tip-title-${tipCount}`;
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
  if (block.classList.contains('margin')) pairWithPassage(block);
}
