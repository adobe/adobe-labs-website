import { within } from '@testing-library/dom';
import decorate, {
  fetchFragmentCards,
  renderModalContent,
} from './globe-gallery.js';
import { usesCylinderGeometry } from '../../scripts/globe/core.js';

jest.mock('../../scripts/aem.js', () => ({
  loadCSS: jest.fn(() => Promise.resolve()),
}));

/**
 * Authored globe rows: one cell of HTML per row.
 * @param {string[]} rows
 * @returns {HTMLDivElement}
 */
function createBlock(rows) {
  const block = document.createElement('div');
  block.className = 'globe-gallery block';
  rows.forEach((html) => {
    const row = document.createElement('div');
    const cell = document.createElement('div');
    cell.innerHTML = html;
    row.append(cell);
    block.append(row);
  });
  return block;
}

/**
 * @param {(query: string) => boolean} matchesQuery
 */
function mockMatchMedia(matchesQuery) {
  window.matchMedia = jest.fn((query) => ({
    matches: matchesQuery(query),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMatchMedia(() => false);
  global.ResizeObserver = function ResizeObserver() {
    this.observe = () => {};
    this.disconnect = () => {};
    this.unobserve = () => {};
  };
  global.fetch = jest.fn();
});

describe('globe-gallery block', () => {
  it('hides the block when no data page is authored', async () => {
    const block = createBlock([
      '<h2>On the globe</h2><p>A short line.</p>',
      '<p>No link here</p>',
    ]);

    document.body.append(block);
    await decorate(block);

    expect(block).toHaveClass('globe-empty');
    expect(fetch).not.toHaveBeenCalled();
    expect(within(block).getByRole('button', { name: 'Close', hidden: true })).toBeInTheDocument();
    expect(within(block).getByRole('button', { name: 'Previous card', hidden: true })).toBeInTheDocument();
    expect(within(block).getByRole('button', { name: 'Next card', hidden: true })).toBeInTheDocument();
    block.remove();
  });

  it('marks the block reduced when the visitor prefers reduced motion', async () => {
    mockMatchMedia((query) => query === '(prefers-reduced-motion: reduce)');
    const block = createBlock(['<h2>On the globe</h2>', '<p>No link</p>']);

    await decorate(block);

    expect(block).toHaveClass('globe-reduced');
  });

  it('reads image, copy, and link from the data page and skips video', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => `
        <div>
          <p><picture><img src="./media_abc.jpg" alt="Ada"></picture></p>
          <p>Portrait copy</p>
          <p><a href="/people/ada">View profile</a></p>
        </div>
        <div>
          <video src="./clip.mp4"></video>
          <p>A clip</p>
        </div>
      `,
    }));

    const cards = await fetchFragmentCards('/globe/items');

    expect(fetch).toHaveBeenCalledWith('/globe/items.plain.html', undefined);
    expect(cards).toHaveLength(1);
    expect(cards[0].img).toContain('media_abc.jpg');
    expect(cards[0].alt).toBe('Ada');
    expect(cards[0].description.map((node) => node.textContent.trim())).toEqual([
      'Portrait copy',
      'View profile',
    ]);
    expect(cards[0].description[1].querySelector('a').getAttribute('href')).toBe('/people/ada');
  });

  it('does not fetch a data page on another origin', async () => {
    const cards = await fetchFragmentCards('https://example.com/globe/items');

    expect(cards).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('puts the item copy and link in the modal', async () => {
    const block = createBlock(['<h2>On the globe</h2>', '<p>No link</p>']);
    await decorate(block);
    const info = block.querySelector('.globe-modal-info');
    const copy = document.createElement('p');
    copy.textContent = 'Portrait copy';
    const link = document.createElement('p');
    link.innerHTML = '<a href="/people/ada">View profile</a>';

    renderModalContent(info, {
      role: 'Researcher',
      name: 'Ada',
      description: [copy, link],
      badges: [],
    });

    expect(info.querySelector('.globe-modal-name')).toHaveTextContent('Ada');
    expect(info.querySelector('.globe-modal-description')).toHaveTextContent('Portrait copy');
    expect(within(info).getByRole('link', { name: 'View profile', hidden: true }))
      .toHaveAttribute('href', '/people/ada');
  });

  it('keeps the block when the data page returns items', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => `
        <div>
          <p><img src="/media_abc.jpg" alt="Ada"></p>
          <p>Portrait copy</p>
          <p><a href="/people/ada">View profile</a></p>
        </div>
      `,
    }));
    const block = createBlock([
      '<h2>On the globe</h2><p>A short line.</p>',
      '<p><a href="/globe/items">Items</a></p>',
    ]);

    await decorate(block);

    expect(fetch).toHaveBeenCalledWith('/globe/items.plain.html', undefined);
    expect(block).not.toHaveClass('globe-empty');
    expect(block.querySelector('.globe-canvas')).not.toBeNull();
  });
});

describe('globe barrel layout', () => {
  it('uses the barrel on small viewports and on touch screens', () => {
    expect(usesCylinderGeometry('sm')).toBe(true);
    mockMatchMedia((query) => query === '(pointer: coarse)');
    expect(usesCylinderGeometry('md')).toBe(true);
    mockMatchMedia(() => false);
    expect(usesCylinderGeometry('md')).toBe(false);
  });
});
