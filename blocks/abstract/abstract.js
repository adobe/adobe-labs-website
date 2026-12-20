const DEFAULT_TITLE = 'Key findings';
const DEFAULT_STATS_TITLE = 'Key stats';
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const STAT_PARTS = ['value', 'label', 'description'];

function isNumbered(block) {
  return block.classList.contains('numbered') || block.classList.contains('ordered');
}

function decorateTitle(headingRow, defaultTitle) {
  const cell = headingRow?.firstElementChild || document.createElement('div');
  cell.className = 'abstract__title';

  const heading = cell.querySelector(HEADING_SELECTOR);
  if (heading) {
    if (!heading.textContent.trim()) heading.textContent = defaultTitle;
    return cell;
  }

  const h2 = document.createElement('h2');
  h2.textContent = cell.textContent.trim() || defaultTitle;
  cell.replaceChildren(h2);
  return cell;
}

function hasContent(el) {
  return Boolean(el?.textContent.trim());
}

function buildItem(row, number, numbered) {
  const cell = row.firstElementChild;
  const item = document.createElement('li');
  item.className = 'abstract__item';

  if (numbered) {
    const marker = document.createElement('span');
    marker.className = 'abstract__number';
    marker.setAttribute('aria-hidden', 'true');
    marker.textContent = String(number);
    item.append(marker);
  }

  cell.className = 'abstract__body';
  item.append(cell);
  return item;
}

// Authors may put value, label and description in separate cells or as paragraphs in one cell.
function getStatParts(row) {
  const cells = [...row.children].filter(hasContent);
  if (cells.length !== 1) return cells;

  const paragraphs = [...cells[0].children].filter(hasContent);
  return paragraphs.length > 1 ? paragraphs : cells;
}

function buildStat(row) {
  const item = document.createElement('li');
  item.className = 'abstract__item abstract__stat';

  getStatParts(row).slice(0, STAT_PARTS.length).forEach((source, index) => {
    const part = document.createElement('div');
    part.className = `abstract__stat-${STAT_PARTS[index]}`;
    part.append(...source.childNodes);
    item.append(part);
  });

  return item;
}

export default function decorate(block) {
  const [headingRow, ...itemRows] = [...block.children];
  const stats = block.classList.contains('stats');
  const numbered = !stats && isNumbered(block);
  const title = decorateTitle(headingRow, stats ? DEFAULT_STATS_TITLE : DEFAULT_TITLE);

  const list = document.createElement(numbered ? 'ol' : 'ul');
  list.className = 'abstract__items';

  itemRows.forEach((row) => {
    if (!hasContent(stats ? row : row.firstElementChild)) return;
    list.append(stats ? buildStat(row) : buildItem(row, list.children.length + 1, numbered));
  });

  block.replaceChildren(title, list);
}
