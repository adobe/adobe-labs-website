const REDUCED_MOTION_MQ = '(prefers-reduced-motion: reduce)';
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const INTERACTIVE_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]';
const REVEAL_THRESHOLD = 0.25;

/**
 * Wraps every word of the element's text nodes in a span, keeping inline
 * markup and the original whitespace so lines break as before.
 * @param {Element} el The statement element
 * @param {number} start Index of the first word, so the stagger runs across elements
 * @returns {number} Index after the last word
 */
function splitWords(el, start) {
  let index = start;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  textNodes.forEach((node) => {
    const parts = node.textContent.split(/(\s+)/);
    if (!parts.some((part) => part.trim())) return;
    const fragment = document.createDocumentFragment();
    parts.forEach((part) => {
      if (!part) return;
      if (!part.trim()) {
        fragment.append(part);
        return;
      }
      const word = document.createElement('span');
      word.className = 'grid-line-content__word';
      word.style.setProperty('--word-index', String(index));
      word.textContent = part;
      fragment.append(word);
      index += 1;
    });
    node.replaceWith(fragment);
  });
  return index;
}

/**
 * Numbers the rendered lines so each word waits for its line, not its position.
 * Measured at reveal time because line breaks depend on fonts and viewport width.
 * @param {Element[]} words Word spans in reading order
 */
function setLineIndexes(words) {
  let line = -1;
  let lineTop = -Infinity;
  words.forEach((word) => {
    const { top, height } = word.getBoundingClientRect();
    if (top - lineTop > height / 2) {
      line += 1;
      lineTop = top;
    }
    word.style.setProperty('--line-index', String(line));
  });
}

/**
 * Splits the statement into words and reveals them line by line once the block scrolls into view.
 * Screen readers get the sentence from a visually hidden copy instead of word by word.
 * @param {Element} block The grid-line-content block element
 * @param {Element} text The decorated text wrapper
 */
function setupReveal(block, text) {
  if (window.matchMedia?.(REDUCED_MOTION_MQ).matches) return;
  if (!('IntersectionObserver' in window)) return;

  const statements = text.querySelector(HEADING_SELECTOR)
    ? [...text.querySelectorAll(HEADING_SELECTOR)]
    : [...text.querySelectorAll('p')];
  // Hiding the split copy would also hide its links from assistive tech.
  const targets = statements.filter((el) => !el.querySelector(INTERACTIVE_SELECTOR));
  if (!targets.length) return;

  let index = 0;
  targets.forEach((el) => {
    const label = document.createElement('span');
    label.className = 'visually-hidden';
    label.textContent = el.textContent;

    const visual = document.createElement('span');
    visual.setAttribute('aria-hidden', 'true');
    visual.append(...el.childNodes);
    index = splitWords(visual, index);

    el.append(label, visual);
  });

  block.classList.add('grid-line-content--reveal');
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    setLineIndexes([...text.querySelectorAll('.grid-line-content__word')]);
    block.classList.add('grid-line-content--revealed');
    observer.disconnect();
  }, { threshold: REVEAL_THRESHOLD });
  observer.observe(text);
}

/**
 * Decorates the grid line content block.
 * Flattens the authored row(s)/cell(s) into a single text wrapper so the
 * block works whether authors provide one cell or several.
 * @param {Element} block The grid-line-content block element
 */
export default function decorate(block) {
  const text = document.createElement('div');
  text.className = 'grid-line-content__text';

  [...block.children].forEach((row) => {
    [...row.children].forEach((cell) => {
      while (cell.firstChild) text.append(cell.firstChild);
    });
  });

  block.replaceChildren(text);
  setupReveal(block, text);
}
