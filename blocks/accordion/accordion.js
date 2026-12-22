const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/**
 * Turns the authored label cell into a heading. An authored heading keeps
 * its level; plain text becomes an h3.
 *
 * @param {HTMLElement} cell Label cell
 * @returns {HTMLElement} Heading element
 */
function buildLabel(cell) {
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

  heading.className = 'accordion__heading';
  return heading;
}

export default function decorate(block) {
  const items = [...block.children].map((row) => {
    const [labelCell, bodyCell] = row.children;
    if (!labelCell?.textContent.trim()) return null;

    const summary = document.createElement('summary');
    summary.className = 'accordion__label';
    summary.append(buildLabel(labelCell));

    const details = document.createElement('details');
    details.className = 'accordion__item';
    details.append(summary);

    if (bodyCell?.textContent.trim() || bodyCell?.querySelector('img, picture, video')) {
      bodyCell.className = 'accordion__body';
      details.append(bodyCell);
    }

    return details;
  }).filter(Boolean);

  block.replaceChildren(...items);
}
