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
  meta.innerHTML = `<a class="article-meta__author-link" href="#${id}" data-author-credit-id="${id}">${name}</a>`;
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

  it('uses only an authored portrait, otherwise initials', () => {
    const block = createBlock([
      ['Avery Cole', '', '', ''],
      ['Jordan Finch', '', '', '<img src="/media/jordan.jpg" alt="Jordan">'],
    ]);

    decorate(block);

    const avery = block.querySelector('#author-avery-cole .about-the-authors__avatar');
    expect(avery).toHaveAttribute('aria-hidden', 'true');
    expect(avery).toHaveTextContent('AC');
    expect(avery.querySelector('img')).toBeNull();
    const jordan = block.querySelector('#author-jordan-finch .about-the-authors__avatar img');
    expect(jordan).toHaveAttribute('src', '/media/jordan.jpg');
    expect(jordan).toHaveAttribute('alt', '');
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

  it('returns focus to the followed link when a capture handler stops the click', () => {
    addBylineLink('Avery Cole', 'author-avery-cole');
    const followed = addBylineLink('Avery Cole', 'author-avery-cole');
    const block = createBlock();
    decorate(block);
    const entry = block.querySelector('#author-avery-cole');
    // Stands in for section-scroll's Lenis hash handler, which focuses the target itself.
    const stop = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      entry.focus();
    };
    document.addEventListener('click', stop, true);

    followed.click();
    document.removeEventListener('click', stop, true);
    entry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(followed).toHaveFocus();
  });

  it('adds a name-only entry for a verified credit without a row', () => {
    mockPage({ wordsBy: 'Avery Cole, Riley Chen' });
    const block = createBlock();

    decorate(block);

    const riley = block.querySelector('#author-riley-chen');
    expect(riley).toHaveTextContent('Riley Chen');
    expect(riley.querySelector('.about-the-authors__role, .about-the-authors__bio')).toBeNull();
  });

  it('keeps distinct names apart and preserves non-Latin names', () => {
    mockPage({ wordsBy: 'Anne-Marie Lee, Anne Marie Lee, 李明' });
    const block = createBlock([
      ['Anne Marie Lee', 'Spaced'],
      ['李明', 'Researcher'],
      ['Anne-Marie Lee', 'Hyphenated'],
    ]);

    decorate(block);

    const entries = [...block.querySelectorAll('.about-the-authors__entry')];
    expect(entries.map((entry) => [entry.id, entry.querySelector('.about-the-authors__role').textContent]))
      .toEqual([
        ['author-anne-marie-lee', 'Hyphenated'],
        ['author-anne-marie-lee-2', 'Spaced'],
        ['author-李明', 'Researcher'],
      ]);
    expect(entries[2].querySelector('img')).toBeNull();
  });
});
