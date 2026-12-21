import { within } from '@testing-library/dom';
import { getMetadata } from '../../scripts/aem.js';
import decorate from './about-the-authors.js';

jest.mock('../../scripts/aem.js', () => ({
  toClassName: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    : ''),
  toCamelCase: (name) => name,
  readBlockConfig: () => ({}),
  buildBlock: jest.fn(),
  getMetadata: jest.fn(() => ''),
}));

const ROWS = [
  ['Avery Cole', 'Researcher', 'Avery studies how people make and revise creative decisions.'],
  ['Jordan Finch', 'Design researcher', ''],
  ['Unverified Person', 'Co-author', 'Should never render.'],
];

function mockPage({ template = 'article', wordsBy = 'Avery Cole, Jordan Finch' } = {}) {
  getMetadata.mockImplementation((name) => {
    if (name === 'template') return template;
    if (name === 'words-by') return wordsBy;
    return '';
  });
}

function createBlock(rows = ROWS, variant = '') {
  const wrapper = document.createElement('div');
  wrapper.className = 'about-the-authors-wrapper';
  const block = document.createElement('div');
  block.className = `about-the-authors ${variant}`.trim();
  block.innerHTML = rows
    .map((cells) => `<div>${cells.map((cell) => `<div>${cell}</div>`).join('')}</div>`)
    .join('');
  wrapper.append(block);
  document.body.append(wrapper);
  return block;
}

function addBylineLink(name, id) {
  const meta = document.createElement('aside');
  meta.className = 'article-meta';
  meta.innerHTML = `<a class="article-meta__author-link" href="#${id}">${name}</a>`;
  document.body.prepend(meta);
  return meta.querySelector('a');
}

describe('about-the-authors block', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/research/sample');
    mockPage();
  });

  it('renders one entry per approved credit and drops unverified names', () => {
    const block = createBlock();

    decorate(block);

    expect(within(block).getByRole('heading', { level: 2, name: 'About the authors' })).toBeInTheDocument();
    const names = within(block).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(names).toEqual(['Avery Cole', 'Jordan Finch']);
    expect(block).not.toHaveTextContent('Unverified Person');
    expect(block).toHaveAttribute('role', 'region');
    expect(block.querySelector('#author-avery-cole')).toHaveAttribute('tabindex', '-1');
  });

  it('omits the bio field when no bio is authored', () => {
    const block = createBlock();

    decorate(block);

    expect(block.querySelector('#author-avery-cole .about-the-authors__bio')).toHaveTextContent('Avery studies');
    expect(block.querySelector('#author-jordan-finch .about-the-authors__bio')).toBeNull();
    expect(block.querySelector('#author-jordan-finch .about-the-authors__role')).toHaveTextContent('Design researcher');
  });

  it('shows the illustrative notice only for the illustrative variant', () => {
    const plain = createBlock();
    decorate(plain);
    expect(plain.querySelector('.about-the-authors__notice')).toBeNull();

    document.body.innerHTML = '';
    const illustrative = createBlock(ROWS, 'illustrative');
    decorate(illustrative);
    expect(illustrative.querySelector('.about-the-authors__notice'))
      .toHaveTextContent('Illustrative mock biographies, not factual author biographies.');
  });

  it('renders nothing without approved credit data', () => {
    mockPage({ wordsBy: '' });
    const block = createBlock();

    decorate(block);

    expect(block).toBeEmptyDOMElement();
    expect(block.hidden).toBe(true);
    expect(block.parentElement.hidden).toBe(true);
  });

  it('renders nothing on Sneaks pages or non-article templates', () => {
    window.history.replaceState({}, '', '/sneaks/sample');
    const sneak = createBlock();
    decorate(sneak);
    expect(sneak).toBeEmptyDOMElement();

    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/research/sample');
    mockPage({ template: '' });
    const page = createBlock();
    decorate(page);
    expect(page).toBeEmptyDOMElement();
  });

  it('renders only the first block on a page', () => {
    const first = createBlock();
    const second = createBlock();

    decorate(first);
    decorate(second);

    expect(first.querySelectorAll('.about-the-authors__entry')).toHaveLength(2);
    expect(second).toBeEmptyDOMElement();
  });

  it('shows initials until a photo loads', () => {
    const block = createBlock();

    decorate(block);

    const avatar = block.querySelector('#author-avery-cole .about-the-authors__avatar');
    expect(avatar).toHaveAttribute('aria-hidden', 'true');
    expect(avatar).toHaveTextContent('AC');
    const img = avatar.querySelector('img');
    expect(img).toHaveAttribute('src', '/media/authors/avery-cole.png');
    img.dispatchEvent(new Event('load'));
    expect(avatar).toHaveClass('about-the-authors__avatar--photo');
  });

  it('focuses the entry from the byline and returns focus on Escape', () => {
    const link = addBylineLink('Avery Cole', 'author-avery-cole');
    const block = createBlock();
    decorate(block);
    const entry = block.querySelector('#author-avery-cole');

    link.click();
    expect(entry).toHaveFocus();

    entry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(link).toHaveFocus();
  });
});
