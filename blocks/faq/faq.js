const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/**
 * Turns the authored question cell into a heading. An authored heading keeps
 * its level; plain text becomes an h3.
 * @param {HTMLElement} cell Question cell
 * @returns {HTMLElement} Heading element
 */
function buildQuestion(cell) {
  let heading = cell.querySelector(HEADINGS);

  if (!heading) {
    heading = document.createElement('h3');
    const paragraphs = cell.querySelectorAll(':scope > p');
    if (paragraphs.length) {
      paragraphs.forEach((p, i) => {
        if (i) heading.append(' ');
        heading.append(...p.childNodes);
      });
    } else {
      heading.append(...cell.childNodes);
    }
  }

  // Links inside <summary> would compete with the toggle, so keep only their text.
  heading.querySelectorAll('a').forEach((a) => a.replaceWith(...a.childNodes));

  heading.className = 'faq__question-heading';
  return heading;
}

export default function decorate(block) {
  const items = [...block.children].map((row) => {
    const [questionCell, answerCell] = row.children;
    if (!questionCell?.textContent.trim()) return null;

    const summary = document.createElement('summary');
    summary.className = 'faq__question';
    summary.append(buildQuestion(questionCell));

    const details = document.createElement('details');
    details.className = 'faq__item';
    details.append(summary);

    if (answerCell?.textContent.trim() || answerCell?.querySelector('img, picture, video')) {
      answerCell.className = 'faq__answer';
      details.append(answerCell);
    }

    return details;
  }).filter(Boolean);

  block.replaceChildren(...items);
}
