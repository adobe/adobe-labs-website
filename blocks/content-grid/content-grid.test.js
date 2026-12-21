import { within } from '@testing-library/dom';
import {
  decorateBlock,
  getMetadata,
  loadBlock,
  readBlockConfig,
} from '../../scripts/aem.js';
import { buildGridItem } from '../grid-item/grid-item.js';
import dataStore from '../../scripts/utils/dataStore.js';
import decorate, { wireStackedGridPagers } from './content-grid.js';

jest.mock('../../scripts/aem.js', () => ({
  readBlockConfig: jest.fn(),
  decorateBlock: jest.fn(),
  loadBlock: jest.fn(),
  getMetadata: jest.fn(() => ''),
  toClassName: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    : ''),
  createOptimizedPicture: jest.fn(),
}));

jest.mock('../grid-item/grid-item.js', () => ({
  buildGridItem: jest.fn(),
}));

jest.mock('../../scripts/utils/dataStore.js', () => ({
  __esModule: true,
  default: {
    getData: jest.fn(),
    commonEndpoints: {
      allPages: '/query-index.json',
      allContent: '/content.json',
      research: '/research/content.json',
      workflows: '/workflows/content.json',
      sneaks: '/sneaks/content.json',
      playground: '/playground/content.json',
    },
  },
}));

function createBlock(fields) {
  const wrapper = document.createElement('div');
  wrapper.className = 'content-grid-wrapper';
  const block = document.createElement('div');
  block.className = 'content-grid four-up';
  Object.entries(fields).forEach(([label, value]) => {
    const row = document.createElement('div');
    row.innerHTML = `<div>${label}</div><div>${value}</div>`;
    block.append(row);
  });
  wrapper.append(block);
  return block;
}

const INDEX = {
  data: [
    {
      path: '/research/newer',
      title: 'Newer research',
      category: 'Research',
      contentType: 'article',
      description: 'Latest',
      image: '/newer.jpg',
      publicationDate: '2026-08-20',
      robots: '',
    },
    {
      path: '/research/older',
      title: 'Older research',
      category: ['Research', 'Future of Creative Work'],
      contentType: 'article',
      description: 'Earlier',
      image: '/older.jpg',
      publicationDate: '2026-01-01',
      robots: '',
    },
    {
      path: '/workflows/clip',
      title: 'Workflow video',
      category: 'Workflows',
      contentType: 'video',
      description: 'A clip',
      image: '/clip.jpg',
      publicationDate: '2026-07-01',
      robots: '',
    },
    {
      path: '/sneaks/hidden',
      title: 'Noindex sneak',
      contentType: 'article',
      publicationDate: '2026-08-21',
      robots: 'noindex, nofollow',
    },
    {
      path: '/',
      title: 'Homepage',
      contentType: 'article',
      publicationDate: '2026-08-22',
    },
    {
      path: '/research/',
      title: 'Research index',
      contentType: 'article',
      publicationDate: '2026-08-23',
    },
    {
      path: '/workflows/index',
      title: 'Workflows index',
      contentType: 'article',
      publicationDate: '2026-08-23',
    },
  ],
};

function titlesFromCards() {
  return buildGridItem.mock.calls.map(([data]) => data.title);
}

function dataFromCall(callIndex) {
  return buildGridItem.mock.calls[callIndex][0];
}

function mockCategory(category) {
  getMetadata.mockImplementation((name) => (name === 'category' ? category : ''));
}

describe('content-grid block', () => {
  let consoleError;

  beforeEach(() => {
    jest.clearAllMocks();
    window.history.pushState({}, '', '/');
    dataStore.getData.mockResolvedValue(INDEX);
    getMetadata.mockReturnValue('');
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    readBlockConfig.mockImplementation((block) => {
      const config = {};
      [...block.children].forEach((row) => {
        const [label, cell] = row.children;
        if (!label || !cell) return;
        const name = label.textContent
          .trim()
          .toLowerCase()
          .replace(/[^0-9a-z]/gi, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '');
        config[name] = cell.textContent.trim();
      });
      return config;
    });

    decorateBlock.mockImplementation((block) => {
      block.classList.add('block');
      block.dataset.blockName = 'grid-item';
      block.parentElement?.classList.add('grid-item-wrapper');
    });

    loadBlock.mockImplementation(async (block) => block);

    buildGridItem.mockImplementation((data = {}) => {
      const el = document.createElement('div');
      el.className = 'grid-item';
      if (data.title) {
        const title = document.createElement('p');
        title.className = 'grid-item__title';
        title.textContent = data.title;
        el.append(title);
      }
      if (data.contentType) {
        const contentType = document.createElement('span');
        contentType.className = 'grid-item__content-type';
        contentType.textContent = data.contentType;
        el.append(contentType);
      }
      if (data.subhead) {
        const subhead = document.createElement('p');
        subhead.className = 'grid-item__subhead';
        subhead.textContent = data.subhead;
        el.append(subhead);
      }
      if (data.isVideo) {
        const play = document.createElement('span');
        play.className = 'play-icon';
        el.append(play);
      }
      return el;
    });
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('replaces the config table with a list of grid-item cards', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    const list = within(block).getByRole('list');
    expect(list).toHaveClass('content-grid__list');
    expect(list).toHaveAttribute('role', 'list');
    expect(list.children).toHaveLength(3);
    expect(list.querySelectorAll('.grid-item')).toHaveLength(3);
    expect(list.querySelector('.grid-item')).toHaveClass('aspect-1-1');
    expect(list.querySelector('li')).toHaveClass('content-grid__item', 'grid-item-wrapper');
    expect(buildGridItem).toHaveBeenCalledTimes(3);
    expect(decorateBlock).toHaveBeenCalledTimes(3);
    expect(loadBlock).toHaveBeenCalledTimes(3);
    expect(dataStore.getData).toHaveBeenCalledWith('/content.json');
    expect(block.parentElement.hidden).toBe(false);
    expect(block).not.toHaveTextContent('Content Type:');
  });

  it('orders matching items by publicationDate descending', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual([
      'Newer research',
      'Workflow video',
      'Older research',
    ]);
  });

  it('excludes noindex, homepage, and section index paths', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).not.toEqual(
      expect.arrayContaining([
        'Noindex sneak',
        'Homepage',
        'Research index',
        'Workflows index',
      ]),
    );
  });

  it('fetches the research content index for Content Type Research', async () => {
    const block = createBlock({
      'Content Type:': 'Research',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
  });

  it('fetches all content when Content Type is omitted', async () => {
    const block = createBlock({
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(dataStore.getData).toHaveBeenCalledWith('/content.json');
  });

  it('filters by category after fetch', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'Research',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Newer research', 'Older research']);
  });

  it('matches category after trim and lowercase', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': '  research ',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Newer research', 'Older research']);
  });

  it('matches a comma-separated category list on the index row', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/practices',
        title: 'Standards research',
        category: 'Future of Creative Work, Standards & Practices',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'standards & practices',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Standards research']);
  });

  it('splits comma-separated strings inside a category array', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/nested',
        title: 'Nested categories',
        category: ['Future of Creative Work, Another Category'],
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'Another Category',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Nested categories']);
  });

  it('omits the content-type label on grid-item by default', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(dataFromCall(0).contentType).toBe('');
  });

  it('passes the content-type label to grid-item when show-content-type is set', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });
    block.classList.add('show-content-type');

    await decorate(block);

    expect(dataFromCall(0).contentType).toBe('Research');
  });

  it('filters by JSON category independently of the page path', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/workflows/override',
        title: 'Filed under workflows',
        category: 'Research',
        contentType: 'article',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'Research',
      'Count:': '8',
    });
    block.classList.add('show-content-type');

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Filed under workflows']);
    expect(dataFromCall(0).contentType).toBe('Workflows');
  });

  it('omits the content-type label for unknown path folders', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/policy/terms',
        title: 'Terms',
        contentType: 'article',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Terms']);
    expect(dataFromCall(0).contentType).toBe('');
  });

  it('fetches the workflows endpoint for Content Type Workflows', async () => {
    const block = createBlock({
      'Content Type:': 'Workflows',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(dataStore.getData).toHaveBeenCalledWith('/workflows/content.json');
    expect(titlesFromCards()).toEqual(['Newer research', 'Workflow video', 'Older research']);
  });

  it('marks items with isVideo true even when contentType is article', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/talk',
        title: 'Talk article',
        contentType: 'article',
        isVideo: 'true',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(titlesFromCards()).toEqual(['Talk article']);
    expect(dataFromCall(0).isVideo).toBe(true);
  });

  it('marks sneaks as video when isVideo is omitted from the index', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/sneaks/clip',
        title: 'Sneak clip',
        contentType: 'article',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(dataFromCall(0).isVideo).toBe(true);
  });

  it('does not mark sneaks when isVideo is explicitly false', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/sneaks/writeup',
        title: 'Sneak writeup',
        isVideo: 'false',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(dataFromCall(0).isVideo).toBe(false);
  });

  it('slices results to the authored count', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '2',
    });

    await decorate(block);

    expect(within(block).getByRole('list').children).toHaveLength(2);
    expect(titlesFromCards()).toEqual(['Newer research', 'Workflow video']);
  });

  it('defaults count to 8 when the value is missing or invalid', async () => {
    dataStore.getData.mockResolvedValue({
      data: Array.from({ length: 10 }, (_, i) => ({
        path: `/research/item-${i}`,
        title: `Item ${i}`,
        contentType: 'article',
        publicationDate: `2026-08-${String(10 - i).padStart(2, '0')}`,
      })),
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': 'n/a',
    });

    await decorate(block);

    expect(within(block).getByRole('list').children).toHaveLength(8);
  });

  it.each([
    ['1:1', 'aspect-1-1'],
    ['4/5', 'aspect-4-5'],
    ['3-2', 'aspect-3-2'],
    ['aspect-2-3', 'aspect-2-3'],
  ])('applies Image Aspect %s as %s', async (imageAspect, className) => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/ratio',
        title: 'Ratio card',
        contentType: 'article',
        publicationDate: '2026-08-20',
        imageAspect,
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(block.querySelector('.grid-item')).toHaveClass(className);
  });

  it('reads image-aspect when the index uses a kebab-case column', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/ratio',
        title: 'Ratio card',
        contentType: 'article',
        publicationDate: '2026-08-20',
        'image-aspect': '4:5',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(block.querySelector('.grid-item')).toHaveClass('aspect-4-5');
  });

  it('defaults Image Aspect to 1:1 when the value is missing or unknown', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/ratio',
        title: 'Ratio card',
        contentType: 'article',
        publicationDate: '2026-08-20',
        imageAspect: '16:9',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(block.querySelector('.grid-item')).toHaveClass('aspect-1-1');
    expect(block.querySelector('.grid-item')).not.toHaveClass('aspect-3-2');
  });

  it('defaults Image Aspect to 1:1 when the index omits the field', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/ratio',
        title: 'Ratio card',
        contentType: 'article',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(block.querySelector('.grid-item')).toHaveClass('aspect-1-1');
  });

  it('maps index fields onto the generated grid-item', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 7, 25));
    try {
      const block = createBlock({
        'Content Type:': 'All',
        'Category:': 'Research',
        'Count:': '1',
      });

      await decorate(block);

      expect(dataFromCall(0)).toEqual(expect.objectContaining({
        title: 'Newer research',
        href: expect.stringMatching(/\/research\/newer$/),
        subhead: 'Aug 2026',
        contentType: '',
        imageUrl: '/newer.jpg',
        imageAlt: '',
        isVideo: false,
      }));
    } finally {
      jest.useRealTimers();
    }
  });

  it('passes descriptions to grid-item when subhead-description is set', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'Research',
      'Count:': '1',
    });
    block.classList.add('subhead-description');

    await decorate(block);

    expect(dataFromCall(0).subhead).toBe('Latest');
    expect(block.querySelector('.grid-item')).not.toHaveClass('subhead-description');
  });

  it('passes empty image alt when the card has a title', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'Research',
      'Count:': '1',
    });

    await decorate(block);

    expect(dataFromCall(0).imageAlt).toBe('');
  });

  it('uses the description as image alt when the title is missing', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/untitled',
        contentType: 'article',
        description: 'A short description',
        image: '/untitled.jpg',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(dataFromCall(0).title).toBe('');
    expect(dataFromCall(0).imageAlt).toBe('A short description');
  });

  it('uses a fallback image alt when title and description are missing', async () => {
    dataStore.getData.mockResolvedValue({
      data: [{
        path: '/research/untitled',
        contentType: 'article',
        image: '/untitled.jpg',
        publicationDate: '2026-08-20',
      }],
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
    });

    await decorate(block);

    expect(dataFromCall(0).imageAlt).toBe('Article');
  });

  it('leaves the grid card-only when Intro is missing or empty', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
      Intro: '   ',
    });

    await decorate(block);

    expect(block).not.toHaveClass('content-grid--has-intro');
    expect(block.querySelector('.content-grid__intro')).toBeNull();
    expect(within(block).getByRole('list').children).toHaveLength(3);
  });

  it('prepends authored Intro content without reducing Count', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '2',
      Intro: '<h2>Future of Creative Work</h2><p>How AI is reshaping creative roles.</p>',
    });

    await decorate(block);

    const intro = block.querySelector('.content-grid__intro');
    expect(block).toHaveClass('content-grid--has-intro');
    expect(block.firstElementChild).toBe(intro);
    expect(intro.querySelector('h2')).toHaveTextContent('Future of Creative Work');
    expect(intro.querySelector('p')).toHaveTextContent('How AI is reshaping creative roles.');
    expect(intro.querySelector('p')).toHaveClass('body-lg');
    expect(within(block).getByRole('list').children).toHaveLength(2);
    expect(buildGridItem).toHaveBeenCalledTimes(2);
  });

  it('turns an all-italic intro heading into the small heading style', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
      Intro: '<h2><em>Coming soon</em></h2><p>More to explore.</p>',
    });

    await decorate(block);

    const heading = block.querySelector('.content-grid__intro h2');
    expect(heading).toHaveClass('content-grid__intro-heading--small');
    expect(heading).toHaveTextContent('Coming soon');
    expect(heading.querySelector('em')).toBeNull();
  });

  it('keeps a plain or partly italic intro heading unchanged', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
      Intro: '<h2>Future of Creative Work</h2><h3>The <em>human</em> side</h3>',
    });

    await decorate(block);

    const [h2, h3] = block.querySelectorAll('.content-grid__intro :is(h2, h3)');
    expect(h2).not.toHaveClass('content-grid__intro-heading--small');
    expect(h3).not.toHaveClass('content-grid__intro-heading--small');
    expect(h3.querySelector('em')).toHaveTextContent('human');
  });

  it('does not pass Intro to readBlockConfig', async () => {
    const labels = [];
    readBlockConfig.mockImplementation((el) => {
      [...el.children].forEach((row) => {
        const [label, cell] = row.children;
        if (!label || !cell) return;
        const name = label.textContent
          .trim()
          .toLowerCase()
          .replace(/[^0-9a-z]/gi, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '');
        labels.push(name);
      });
      return { 'content-type': 'All', category: 'All', count: '1' };
    });
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '1',
      Intro: '<h2>Explore Workflows</h2>',
    });

    await decorate(block);

    expect(labels).not.toContain('intro');
    expect(block).toHaveClass('content-grid--has-intro');
  });

  it('leaves the block empty and hides the wrapper when the index request fails', async () => {
    dataStore.getData.mockResolvedValue(null);
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
    });

    await decorate(block);

    expect(block.children).toHaveLength(0);
    expect(block.parentElement.hidden).toBe(true);
    expect(buildGridItem).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
  });

  it('hides the block and intro when the index request fails', async () => {
    dataStore.getData.mockResolvedValue(null);
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'All',
      'Count:': '8',
      Intro: '<h2>Future of Creative Work</h2>',
    });

    await decorate(block);

    expect(block.children).toHaveLength(0);
    expect(block).not.toHaveClass('content-grid--has-intro');
    expect(block.parentElement.hidden).toBe(true);
    expect(within(block).queryByRole('heading', { name: 'Future of Creative Work' })).toBeNull();
    expect(buildGridItem).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
  });

  it('hides the block when no items match, including authored Intro', async () => {
    const block = createBlock({
      'Content Type:': 'All',
      'Category:': 'Playground',
      'Count:': '8',
      Intro: '<h2>Playground</h2>',
    });

    await decorate(block);

    expect(block.children).toHaveLength(0);
    expect(block).not.toHaveClass('content-grid--has-intro');
    expect(block.parentElement.hidden).toBe(true);
    expect(buildGridItem).not.toHaveBeenCalled();
  });

  describe('date subhead', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 7, 25));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('fills the subhead with a formatted date by default', async () => {
      const block = createBlock({
        'Content Type:': 'All',
        'Category:': 'Research',
        'Count:': '1',
      });

      await decorate(block);

      expect(dataFromCall(0).subhead).toBe('Aug 2026');
    });

    it('formats a date in a different year', async () => {
      dataStore.getData.mockResolvedValue({
        data: [{
          path: '/research/future',
          title: 'Future research',
          contentType: 'article',
          publicationDate: '2027-10-21',
        }],
      });
      const block = createBlock({
        'Content Type:': 'All',
        'Category:': 'All',
        'Count:': '1',
      });

      await decorate(block);

      expect(dataFromCall(0).subhead).toBe('Oct 2027');
    });

    it('prefers the formatted date over the description by default', async () => {
      const block = createBlock({
        'Content Type:': 'All',
        'Category:': 'Research',
        'Count:': '1',
      });

      await decorate(block);

      expect(dataFromCall(0).subhead).toBe('Aug 2026');
    });

    it('uses the description when a date is missing', async () => {
      dataStore.getData.mockResolvedValue({
        data: [{
          path: '/research/undated',
          title: 'Undated research',
          contentType: 'article',
          description: 'A short description',
        }],
      });
      const block = createBlock({
        'Content Type:': 'All',
        'Category:': 'All',
        'Count:': '1',
      });

      await decorate(block);

      expect(dataFromCall(0).subhead).toBe('A short description');
    });
  });

  describe('Related content: true (related content)', () => {
    const RELATED_INDEX = {
      data: [
        {
          path: '/research/current',
          title: 'Current article',
          category: 'Future of Creative Work',
          publicationDate: '2026-08-20',
        },
        {
          path: '/research/shared-category',
          title: 'Shares a category',
          category: ['Future of Creative Work', 'Another Category'],
          publicationDate: '2026-08-18',
        },
        {
          path: '/research/no-shared-category',
          title: 'No shared category',
          category: 'Standards & Practices',
          publicationDate: '2026-08-19',
        },
      ],
    };

    it('derives the endpoint from the current page path when Related content is true', async () => {
      window.history.pushState({}, '', '/research/current');
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
    });

    it('ignores an authored Content Type value when Related content is true', async () => {
      window.history.pushState({}, '', '/research/current');
      const block = createBlock({ 'Related content:': 'true', 'Content Type:': 'Workflows', 'Count:': '8' });

      await decorate(block);

      expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
    });

    it('derives the category from page metadata instead of an authored value when Related content is true', async () => {
      window.history.pushState({}, '', '/research/current');
      mockCategory('Future of Creative Work');
      dataStore.getData.mockResolvedValue(RELATED_INDEX);
      const block = createBlock({
        'Related content:': 'true', 'Content Type:': 'Research', 'Category:': 'Standards & Practices', 'Count:': '8',
      });

      await decorate(block);

      expect(getMetadata).toHaveBeenCalledWith('category');
      expect(titlesFromCards()).toEqual(['Shares a category']);
    });

    it('excludes the current page from its own results when Related content is true', async () => {
      window.history.pushState({}, '', '/research/current');
      mockCategory('Future of Creative Work');
      dataStore.getData.mockResolvedValue(RELATED_INDEX);
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(titlesFromCards()).not.toContain('Current article');
    });

    it('excludes the current page even when the URL and the index disagree about a trailing slash', async () => {
      window.history.pushState({}, '', '/research/current/');
      mockCategory('Future of Creative Work');
      dataStore.getData.mockResolvedValue(RELATED_INDEX);
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(titlesFromCards()).not.toContain('Current article');
    });

    it('does not exclude the current page when Related content is not set', async () => {
      window.history.pushState({}, '', '/research/current');
      dataStore.getData.mockResolvedValue(RELATED_INDEX);
      const block = createBlock({ 'Content Type:': 'Research', 'Category:': 'All', 'Count:': '8' });

      await decorate(block);

      expect(titlesFromCards()).toContain('Current article');
    });

    it('falls back to the same content type when Related content matches no category', async () => {
      window.history.pushState({}, '', '/research/current');
      mockCategory('A Topic Nothing Has');
      dataStore.getData.mockResolvedValue(RELATED_INDEX);
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(titlesFromCards().sort()).toEqual(
        ['Shares a category', 'No shared category'].sort(),
      );
    });

    it('hides the block when the Related content fallback also has nothing to show', async () => {
      window.history.pushState({}, '', '/research/current');
      mockCategory('A Topic Nothing Has');
      dataStore.getData.mockResolvedValue({
        data: [{
          path: '/research/current',
          title: 'Current article',
          category: 'Future of Creative Work',
          publicationDate: '2026-08-20',
        }],
      });
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block.children).toHaveLength(0);
      expect(block.parentElement.hidden).toBe(true);
    });

    describe('Related Articles metadata (pinned picks)', () => {
      const ALL_CONTENT = {
        data: [
          ...RELATED_INDEX.data,
          {
            path: '/sneaks/pinned-sneak',
            title: 'Pinned sneak',
            category: 'Sneaks',
            publicationDate: '2025-01-01',
          },
          {
            path: '/playground/pinned-playground',
            title: 'Pinned playground',
            category: 'Playground',
            publicationDate: '2025-02-01',
          },
          {
            path: '/workflows/hidden-pick',
            title: 'Noindex pick',
            publicationDate: '2025-03-01',
            robots: 'noindex',
          },
        ],
      };

      function mockMetadata(values) {
        getMetadata.mockImplementation((name) => values[name] || '');
      }

      beforeEach(() => {
        window.history.pushState({}, '', '/research/current');
        dataStore.getData.mockImplementation(async (endpoint) => (
          endpoint === '/content.json' ? ALL_CONTENT : RELATED_INDEX
        ));
      });

      it('does not fetch all content when no picks are authored', async () => {
        mockMetadata({ category: 'Future of Creative Work' });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '3' });

        await decorate(block);

        expect(dataStore.getData).toHaveBeenCalledTimes(1);
        expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
        expect(titlesFromCards()).toEqual(['Shares a category']);
        expect(dataFromCall(0).contentType).toBe('');
      });

      it('shows picks from any content type in authored order, from the all-content index only', async () => {
        mockMetadata({
          category: 'Future of Creative Work',
          'related-articles': '/playground/pinned-playground, /sneaks/pinned-sneak, /research/no-shared-category',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '3' });

        await decorate(block);

        expect(dataStore.getData).toHaveBeenCalledTimes(1);
        expect(dataStore.getData).toHaveBeenCalledWith('/content.json');
        expect(titlesFromCards()).toEqual(['Pinned playground', 'Pinned sneak', 'No shared category']);
      });

      it('caps picks at the authored count', async () => {
        mockMetadata({
          'related-articles': '/sneaks/pinned-sneak /playground/pinned-playground /research/shared-category',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '2' });

        await decorate(block);

        expect(titlesFromCards()).toEqual(['Pinned sneak', 'Pinned playground']);
      });

      it('shows only the picks, without automatic results, when there are fewer than the count', async () => {
        mockMetadata({
          category: 'Future of Creative Work',
          'related-articles': '/sneaks/pinned-sneak',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '3' });

        await decorate(block);

        expect(titlesFromCards()).toEqual(['Pinned sneak']);
      });

      it('does not replace a skipped pick with an automatic result', async () => {
        mockMetadata({
          category: 'Future of Creative Work',
          'related-articles': '/sneaks/pinned-sneak, /research/does-not-exist',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '3' });

        await decorate(block);

        expect(titlesFromCards()).toEqual(['Pinned sneak']);
      });

      it('skips duplicates, missing, noindex, and current-page picks', async () => {
        mockMetadata({
          'related-articles': [
            '/sneaks/pinned-sneak',
            '/sneaks/pinned-sneak/',
            '/research/does-not-exist',
            '/workflows/hidden-pick',
            '/research/current',
          ].join(','),
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '1' });

        await decorate(block);

        expect(titlesFromCards()).toEqual(['Pinned sneak']);
      });

      it.each([
        ['a DA editor URL', 'https://da.live/edit#/adobe/adobe-labs-website/sneaks/pinned-sneak'],
        ['a preview URL', 'https://main--adobe-labs-website--adobe.aem.page/sneaks/pinned-sneak'],
        ['a live URL with a query string', 'https://main--adobe-labs-website--adobe.aem.live/sneaks/pinned-sneak?x=1'],
        ['a path without a leading slash', 'sneaks/pinned-sneak'],
        ['an .html path', '/sneaks/pinned-sneak.html'],
      ])('resolves a pick authored as %s', async (_, link) => {
        mockMetadata({ 'related-articles': link });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '1' });

        await decorate(block);

        expect(titlesFromCards()).toEqual(['Pinned sneak']);
      });

      it('labels every card when picks mix content types', async () => {
        mockMetadata({
          'related-articles': '/sneaks/pinned-sneak, /research/shared-category',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '2' });

        await decorate(block);

        expect(dataFromCall(0).contentType).toBe('Sneaks');
        expect(dataFromCall(1).contentType).toBe('Research');
      });

      it('labels picks that all share a content type other than the current page', async () => {
        mockMetadata({
          'related-articles': '/sneaks/pinned-sneak, /playground/pinned-playground',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '1' });

        await decorate(block);

        expect(dataFromCall(0).contentType).toBe('Sneaks');
      });

      it('omits labels when every pick matches the current page content type', async () => {
        mockMetadata({
          'related-articles': '/research/shared-category, /research/no-shared-category',
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '2' });

        await decorate(block);

        expect(dataFromCall(0).contentType).toBe('');
        expect(dataFromCall(1).contentType).toBe('');
      });

      it('keeps labels on same-type picks when show-content-type is set', async () => {
        mockMetadata({ 'related-articles': '/research/shared-category' });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '1' });
        block.classList.add('show-content-type');

        await decorate(block);

        expect(dataFromCall(0).contentType).toBe('Research');
      });

      it('labels picks on a page outside any content type', async () => {
        window.history.pushState({}, '', '/drafts/article-test');
        mockMetadata({ 'related-articles': '/research/shared-category' });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '1' });

        await decorate(block);

        expect(dataFromCall(0).contentType).toBe('Research');
      });

      it.each([
        ['a missing article', '/research/does-not-exist'],
        ['a noindex article', '/workflows/hidden-pick'],
        ['the current article', '/research/current'],
        ['a link with custom text', 'Beyond the prompt'],
      ])('hides the section when the only pick is %s', async (_, link) => {
        mockMetadata({
          category: 'Future of Creative Work',
          'related-articles': link,
        });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '3' });

        await decorate(block);

        expect(buildGridItem).not.toHaveBeenCalled();
        expect(block.children).toHaveLength(0);
        expect(block.parentElement.hidden).toBe(true);
      });

      it('keeps the current page surface when picks are another content type', async () => {
        mockMetadata({ 'related-articles': '/sneaks/pinned-sneak' });
        const block = createBlock({ 'Related content:': 'true', 'Count:': '3' });

        await decorate(block);

        expect(block.dataset.contentType).toBe('research');
      });

      it('ignores Related Articles on a grid without Related content', async () => {
        mockMetadata({ 'related-articles': '/sneaks/pinned-sneak' });
        const block = createBlock({ 'Content Type:': 'Research', 'Category:': 'All', 'Count:': '8' });

        await decorate(block);

        expect(dataStore.getData).toHaveBeenCalledTimes(1);
        expect(titlesFromCards()).not.toContain('Pinned sneak');
      });
    });

    describe('navigation landmark', () => {
      beforeEach(() => {
        window.history.pushState({}, '', '/research/current');
        mockCategory('Future of Creative Work');
        dataStore.getData.mockResolvedValue(RELATED_INDEX);
      });

      afterEach(() => {
        document.body.replaceChildren();
      });

      it('wraps related cards in a nav named by the intro heading', async () => {
        getMetadata.mockImplementation((name) => {
          if (name === 'related-heading') return 'Related Research';
          return name === 'category' ? 'Future of Creative Work' : '';
        });
        const block = createBlock({
          'Related content:': 'true', 'Count:': '8', Intro: '<h2>Related content</h2>',
        });
        document.body.append(block.parentElement);

        await decorate(block);

        const nav = within(block).getByRole('navigation', { name: 'Related Research' });
        expect(nav).toHaveClass('content-grid__nav');
        expect(within(nav).getByRole('list').children).toHaveLength(1);
      });

      it('keeps an authored heading id as the nav label', async () => {
        const block = createBlock({
          'Related content:': 'true', 'Count:': '8', Intro: '<h2 id="related-content">Related content</h2>',
        });
        document.body.append(block.parentElement);

        await decorate(block);

        expect(block.querySelector('.content-grid__nav'))
          .toHaveAttribute('aria-labelledby', 'related-content');
      });

      it('falls back to a Related content label without an intro heading', async () => {
        const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });
        document.body.append(block.parentElement);

        await decorate(block);

        expect(within(block).getByRole('navigation', { name: 'Related content' })).toBeTruthy();
      });

      it('does not add a nav to a grid without Related content', async () => {
        dataStore.getData.mockResolvedValue(INDEX);
        const block = createBlock({
          'Content Type:': 'All', 'Count:': '8', Intro: '<h2>Explore</h2>',
        });

        await decorate(block);

        expect(block.querySelector('nav')).toBeNull();
        expect(block.querySelector(':scope > .content-grid__list')).toBeTruthy();
      });
    });

    describe('Related Heading metadata', () => {
      beforeEach(() => {
        window.history.pushState({}, '', '/sneaks/current');
        dataStore.getData.mockResolvedValue(RELATED_INDEX);
      });

      it('replaces the intro heading text and keeps its level and id', async () => {
        getMetadata.mockImplementation((name) => (name === 'related-heading' ? ' Latest Sneaks ' : ''));
        const block = createBlock({
          'Related content:': 'true',
          'Count:': '8',
          Intro: '<h2 id="related-content">Related content</h2><p>More to explore.</p>',
        });

        await decorate(block);

        const heading = block.querySelector('.content-grid__intro h2');
        expect(heading).toHaveTextContent(/^Latest Sneaks$/);
        expect(heading).toHaveAttribute('id', 'related-content');
        expect(block.querySelector('.content-grid__intro p')).toHaveTextContent('More to explore.');
      });

      it('keeps the small heading style', async () => {
        getMetadata.mockImplementation((name) => (name === 'related-heading' ? 'Latest Sneaks' : ''));
        const block = createBlock({
          'Related content:': 'true', 'Count:': '8', Intro: '<h3><em>Related content</em></h3>',
        });

        await decorate(block);

        const heading = block.querySelector('.content-grid__intro h3');
        expect(heading).toHaveClass('content-grid__intro-heading--small');
        expect(heading).toHaveTextContent('Latest Sneaks');
      });

      it('keeps the authored heading when the metadata is empty', async () => {
        const block = createBlock({
          'Related content:': 'true', 'Count:': '8', Intro: '<h2>Related content</h2>',
        });

        await decorate(block);

        expect(block.querySelector('.content-grid__intro h2')).toHaveTextContent('Related content');
      });

      it('leaves an intro without a heading unchanged', async () => {
        getMetadata.mockImplementation((name) => (name === 'related-heading' ? 'Latest Sneaks' : ''));
        const block = createBlock({
          'Related content:': 'true', 'Count:': '8', Intro: '<p>More to explore.</p>',
        });

        await decorate(block);

        const intro = block.querySelector('.content-grid__intro');
        expect(intro).toHaveTextContent(/^More to explore\.$/);
      });

      it('ignores the metadata on a grid without Related content', async () => {
        getMetadata.mockImplementation((name) => (name === 'related-heading' ? 'Latest Sneaks' : ''));
        const block = createBlock({
          'Content Type:': 'All', 'Count:': '8', Intro: '<h2>Explore Workflows</h2>',
        });

        await decorate(block);

        expect(block.querySelector('.content-grid__intro h2')).toHaveTextContent('Explore Workflows');
      });
    });

    it('adds content-grid--related for the fixed intro heading style, and removes it otherwise', async () => {
      window.history.pushState({}, '', '/research/current');
      dataStore.getData.mockResolvedValue(RELATED_INDEX);
      const related = createBlock({ 'Related content:': 'true', 'Count:': '8' });
      await decorate(related);
      expect(related).toHaveClass('content-grid--related');

      const plain = createBlock({ 'Content Type:': 'All', 'Category:': 'All', 'Count:': '8' });
      await decorate(plain);
      expect(plain).not.toHaveClass('content-grid--related');
    });

    it.each([
      ['/research/current', 'research'],
      ['/workflows/clip', 'workflows'],
      ['/sneaks/clip', 'sneaks'],
      ['/playground/demo', 'playground'],
    ])('marks a related grid on %s as %s', async (path, slug) => {
      window.history.pushState({}, '', path);
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block).toHaveAttribute('data-content-type', slug);
    });

    it('does not mark a content type when Related content is not set', async () => {
      window.history.pushState({}, '', '/research/current');
      const block = createBlock({ 'Content Type:': 'Research', 'Category:': 'All', 'Count:': '8' });

      await decorate(block);

      expect(block).not.toHaveAttribute('data-content-type');
    });

    it('leaves a related grid unmarked when the page is not a known section', async () => {
      window.history.pushState({}, '', '/policy/terms');
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block).not.toHaveAttribute('data-content-type');
    });

    it.each([
      ['Future of Creative Work', 'future-of-creative-work'],
      ['Economic Impact', 'economic-impact'],
      ['Research', 'research'],
      ['Human Side of AI', 'human-side-of-ai'],
      ['Standards and Practices', 'standards-and-practices'],
      ['Standards & Practices', 'standards-and-practices'],
    ])('marks a research related grid in %s as %s', async (category, slug) => {
      window.history.pushState({}, '', '/research/current');
      mockCategory(category);
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block).toHaveAttribute('data-content-type', 'research');
      expect(block).toHaveAttribute('data-category', slug);
    });

    it('uses the first category when a research article lists several', async () => {
      window.history.pushState({}, '', '/research/current');
      mockCategory('Standards and Practices, Economic Impact');
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block).toHaveAttribute('data-category', 'standards-and-practices');
    });

    it('marks any category on a research related grid', async () => {
      window.history.pushState({}, '', '/research/current');
      mockCategory('Something Else');
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block).toHaveAttribute('data-content-type', 'research');
      expect(block).toHaveAttribute('data-category', 'something-else');
    });

    it('marks the category on a non-research related grid', async () => {
      window.history.pushState({}, '', '/workflows/clip');
      mockCategory('Future of Creative Work');
      const block = createBlock({ 'Related content:': 'true', 'Count:': '8' });

      await decorate(block);

      expect(block).toHaveAttribute('data-content-type', 'workflows');
      expect(block).toHaveAttribute('data-category', 'future-of-creative-work');
    });

    it('marks the authored category on a grid without Related content', async () => {
      window.history.pushState({}, '', '/research/current');
      const block = createBlock({ 'Content Type:': 'Research', 'Category:': 'Economic Impact', 'Count:': '8' });

      await decorate(block);

      expect(block).not.toHaveAttribute('data-content-type');
      expect(block).toHaveAttribute('data-category', 'economic-impact');
    });

    it.each(['All', ''])('leaves the category unmarked when it is %j', async (category) => {
      window.history.pushState({}, '', '/research/current');
      const block = createBlock({ 'Content Type:': 'Research', 'Category:': category, 'Count:': '8' });

      await decorate(block);

      expect(block).not.toHaveAttribute('data-category');
    });
  });

  describe('Articles row (picked articles)', () => {
    const ALL_CONTENT = {
      data: [
        ...INDEX.data,
        {
          path: '/sneaks/picked-sneak',
          title: 'Picked sneak',
          publicationDate: '2025-01-01',
        },
        {
          path: '/playground/picked-playground',
          title: 'Picked playground',
          publicationDate: '2025-02-01',
        },
      ],
    };

    beforeEach(() => {
      dataStore.getData.mockImplementation(async (endpoint) => (
        endpoint === '/content.json' ? ALL_CONTENT : INDEX
      ));
    });

    it('shows picks from any content type in authored order, from the all-content index', async () => {
      const block = createBlock({
        'Content Type': 'Research',
        Category: 'Research',
        Count: '8',
        Articles: '/playground/picked-playground, /research/older, /sneaks/picked-sneak',
      });

      await decorate(block);

      expect(dataStore.getData).toHaveBeenCalledTimes(1);
      expect(dataStore.getData).toHaveBeenCalledWith('/content.json');
      expect(titlesFromCards()).toEqual(['Picked playground', 'Older research', 'Picked sneak']);
    });

    it('reads links by href from a bulleted list, ignoring link text', async () => {
      const block = createBlock({
        Count: '8',
        Articles: '<ul><li><a href="/sneaks/picked-sneak">Picked sneak</a></li>'
          + '<li><a href="https://main--adobe-labs-website--adobe.aem.page/research/newer">Beyond the prompt</a></li></ul>',
      });

      await decorate(block);

      expect(titlesFromCards()).toEqual(['Picked sneak', 'Newer research']);
    });

    it('keeps adjacent paragraphs and plain-text paths apart', async () => {
      const block = createBlock({
        Count: '8',
        Articles: '<p>/sneaks/picked-sneak</p><p><a href="/research/older">Older</a></p><p>playground/picked-playground</p>',
      });

      await decorate(block);

      expect(titlesFromCards()).toEqual(['Picked sneak', 'Older research', 'Picked playground']);
    });

    it('caps picks at the authored count', async () => {
      const block = createBlock({
        Count: '2',
        Articles: '/sneaks/picked-sneak /playground/picked-playground /research/newer',
      });

      await decorate(block);

      expect(titlesFromCards()).toEqual(['Picked sneak', 'Picked playground']);
    });

    it('shows only the picks, without automatic results, when some are skipped', async () => {
      const block = createBlock({
        Count: '8',
        Articles: [
          '/sneaks/picked-sneak',
          '/sneaks/picked-sneak/',
          '/research/does-not-exist',
          '/sneaks/hidden',
          '/research/',
        ].join(','),
      });

      await decorate(block);

      expect(titlesFromCards()).toEqual(['Picked sneak']);
    });

    it.each([
      ['a missing article', '/research/does-not-exist'],
      ['site root URLs', 'https://google.com, https://adobe.com, https://labs.adobe.com'],
      ['a root link', '<a href="https://labs.adobe.com/">Adobe Labs</a>'],
      ['plain text that is not a path', 'Some article'],
    ])('hides the grid instead of going automatic when the only pick is %s', async (_, articles) => {
      const block = createBlock({ Count: '18', Articles: articles });

      await decorate(block);

      expect(buildGridItem).not.toHaveBeenCalled();
      expect(block.children).toHaveLength(0);
      expect(block.parentElement.hidden).toBe(true);
    });

    it('shows only the resolvable picks when others are site roots', async () => {
      const block = createBlock({ Count: '8', Articles: 'https://google.com, /research/older' });

      await decorate(block);

      expect(titlesFromCards()).toEqual(['Older research']);
    });

    it.each([
      ['whitespace', '   '],
      ['an empty paragraph', '<p></p>'],
    ])('stays automatic when the Articles row holds only %s', async (_, articles) => {
      const block = createBlock({ 'Content Type': 'Research', Count: '8', Articles: articles });

      await decorate(block);

      expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
      expect(titlesFromCards()).toEqual(['Newer research', 'Workflow video', 'Older research']);
    });

    it('does not treat the Articles row as a config filter', async () => {
      const block = createBlock({ Count: '8', Articles: '/sneaks/picked-sneak' });

      await decorate(block);

      expect(readBlockConfig.mock.calls[0][0].textContent).not.toContain('picked-sneak');
    });

    it('leaves labels off picks from mixed content types', async () => {
      const block = createBlock({ Count: '8', Articles: '/sneaks/picked-sneak, /research/newer' });

      await decorate(block);

      expect(dataFromCall(0).contentType).toBe('');
      expect(dataFromCall(1).contentType).toBe('');
    });

    it('labels picks when show-content-type is set', async () => {
      const block = createBlock({ Count: '8', Articles: '/sneaks/picked-sneak, /research/newer' });
      block.classList.add('show-content-type');

      await decorate(block);

      expect(dataFromCall(0).contentType).toBe('Sneaks');
      expect(dataFromCall(1).contentType).toBe('Research');
    });

    it('stays automatic when the Articles row is empty', async () => {
      const block = createBlock({ 'Content Type': 'Research', Count: '8', Articles: '' });

      await decorate(block);

      expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
      expect(titlesFromCards()).toEqual(['Newer research', 'Workflow video', 'Older research']);
    });

    it('ignores the Articles row on a related content grid', async () => {
      window.history.pushState({}, '', '/research/current');
      const block = createBlock({ 'Related content': 'true', Count: '8', Articles: '/sneaks/picked-sneak' });

      await decorate(block);

      expect(dataStore.getData).toHaveBeenCalledWith('/research/content.json');
      expect(titlesFromCards()).not.toContain('Picked sneak');
    });
  });

  describe('stacked jump links', () => {
    function createStackedPage(specs) {
      const main = document.createElement('main');
      const blocks = specs.map((spec) => {
        if (spec === 'break') {
          const section = document.createElement('div');
          section.className = 'section';
          const wrap = document.createElement('div');
          wrap.className = 'default-content-wrapper';
          wrap.innerHTML = '<h2>Other section</h2>';
          section.append(wrap);
          main.append(section);
          return null;
        }
        const section = document.createElement('div');
        section.className = 'section content-grid-container';
        const fields = {
          'Content Type:': spec.contentType || 'All',
          'Category:': spec.category || 'All',
          'Count:': spec.count || '8',
        };
        if (spec.intro) fields.Intro = spec.intro;
        if (spec.related) fields['Related content:'] = 'true';
        const block = createBlock(fields);
        if (spec.notFirst) {
          const extra = document.createElement('div');
          extra.className = 'default-content-wrapper';
          extra.textContent = 'before';
          section.append(extra, block.parentElement);
        } else {
          section.append(block.parentElement);
        }
        main.append(section);
        return block;
      });
      document.body.append(main);
      return { main, blocks };
    }

    afterEach(() => {
      document.body.replaceChildren();
    });

    it('adds Next only, both, then Previous only across a stack of three', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        { intro: '<h2>Two</h2>' },
        { intro: '<h2>Three</h2>' },
      ]);

      await decorate(blocks[0]);
      expect(within(blocks[0]).queryByRole('navigation')).toBeNull();

      await decorate(blocks[1]);
      await decorate(blocks[2]);

      const first = within(blocks[0]);
      expect(first.queryByRole('link', { name: 'Previous: One' })).toBeNull();
      expect(first.getByRole('link', { name: 'Next: Two' })).toHaveAttribute('href', '#two');
      expect(first.getByRole('navigation')).toHaveAttribute('aria-label', 'One section');
      expect(blocks[0].querySelector('.content-grid__pager-icon')).toHaveAttribute('aria-hidden', 'true');
      expect(document.getElementById('two')).toHaveClass('section');

      const middle = within(blocks[1]);
      expect(middle.getByRole('link', { name: 'Previous: One' })).toHaveAttribute('href', '#one');
      expect(middle.getByRole('link', { name: 'Next: Three' })).toHaveAttribute('href', '#three');
      expect(middle.getByRole('navigation')).toHaveAttribute('aria-label', 'Two section');

      const last = within(blocks[2]);
      expect(last.getByRole('link', { name: 'Previous: Two' })).toHaveAttribute('href', '#two');
      expect(last.queryByRole('link', { name: /Next:/ })).toBeNull();
    });

    it('does not add a pager to an isolated content grid', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>Only</h2>' },
      ]);

      await decorate(blocks[0]);

      expect(within(blocks[0]).queryByRole('navigation')).toBeNull();
    });

    it('does not link grids across a non-grid section', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        'break',
        { intro: '<h2>Three</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[2]);

      expect(within(blocks[0]).queryByRole('navigation')).toBeNull();
      expect(within(blocks[2]).queryByRole('navigation')).toBeNull();
    });

    it('skips a hidden empty grid and still links neighbors', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        { intro: '<h2>Empty</h2>', category: 'Playground' },
        { intro: '<h2>Three</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);
      await decorate(blocks[2]);

      expect(blocks[1].parentElement.hidden).toBe(true);
      expect(within(blocks[0]).getByRole('link', { name: 'Next: Three' })).toHaveAttribute('href', '#three');
      expect(within(blocks[2]).getByRole('link', { name: 'Previous: One' })).toHaveAttribute('href', '#one');
      expect(within(blocks[1]).queryByRole('navigation')).toBeNull();
    });

    it('skips a grid with no intro heading and is not a jump target', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        {},
        { intro: '<h2>Three</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);
      await decorate(blocks[2]);

      expect(within(blocks[0]).getByRole('link', { name: 'Next: Three' })).toHaveAttribute('href', '#three');
      expect(within(blocks[1]).queryByRole('navigation')).toBeNull();
      expect(blocks[1].querySelector('h1, h2, h3, h4, h5, h6')).toBeNull();
      expect(within(blocks[2]).getByRole('link', { name: 'Previous: One' })).toHaveAttribute('href', '#one');
    });

    it('slugs the heading text onto the section for the jump target', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>Future of Creative Work</h2>' },
        { intro: '<h2>Standards</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);

      expect(blocks[0].closest('.section')).toHaveAttribute('id', 'future-of-creative-work');
      expect(blocks[1].closest('.section')).toHaveAttribute('id', 'standards');
      expect(within(blocks[0]).getByRole('link', { name: 'Next: Standards' }))
        .toHaveAttribute('href', '#standards');
      expect(document.getElementById('standards')).toHaveClass('section');
    });

    it('keeps the related nav label when the pager moves the heading id', async () => {
      window.history.pushState({}, '', '/research/current');
      dataStore.getData.mockResolvedValue({
        data: [{ path: '/research/other', title: 'Other', publicationDate: '2026-08-20' }],
      });
      const { blocks } = createStackedPage([
        { intro: '<h2 id="one">One</h2>', related: true },
        { intro: '<h2 id="two">Two</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);

      const nav = blocks[0].querySelector('.content-grid__nav');
      expect(nav).toHaveAttribute('aria-labelledby', 'one-title');
      expect(within(blocks[0]).getByRole('navigation', { name: 'One' })).toBe(nav);
    });

    it('moves an AEM heading slug onto the section so the jump target is the section', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2 id="one">One</h2>' },
        { intro: '<h2 id="two">Two</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);

      expect(blocks[0].closest('.section')).toHaveAttribute('id', 'one');
      expect(blocks[1].closest('.section')).toHaveAttribute('id', 'two');
      expect(within(blocks[0]).getByRole('heading', { name: 'One' })).toHaveAttribute('id', 'one-title');
      expect(within(blocks[0]).getByRole('link', { name: 'Next: Two' })).toHaveAttribute('href', '#two');
      expect(document.getElementById('two')).toHaveClass('section');
      expect(within(blocks[0]).getByRole('navigation')).toHaveAttribute('aria-label', 'One section');
    });

    it('keeps an authored heading id on the heading, not the jump target', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2 id="custom-one">One</h2>' },
        { intro: '<h2 id="custom-two">Two</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);

      expect(within(blocks[0]).getByRole('link', { name: 'Next: Two' })).toHaveAttribute('href', '#two');
      expect(within(blocks[1]).getByRole('link', { name: 'Previous: One' })).toHaveAttribute('href', '#one');
      expect(within(blocks[0]).getByRole('navigation')).toHaveAttribute('aria-label', 'One section');
      expect(within(blocks[0]).getByRole('heading', { name: 'One' })).toHaveAttribute('id', 'custom-one');
      expect(blocks[0].closest('.section')).toHaveAttribute('id', 'one');
      expect(blocks[1].closest('.section')).toHaveAttribute('id', 'two');
    });

    it('gives unique section ids when titles repeat', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>Standards</h2>' },
        { intro: '<h2>Standards</h2>' },
        { intro: '<h2>Standards</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);
      await decorate(blocks[2]);

      const sectionIds = blocks.map((block) => block.closest('.section').id);
      expect(sectionIds).toEqual(['standards', 'standards-section', 'standards-section-2']);
      expect(blocks.map((block) => block.querySelector('h2').id)).toEqual(['', '', '']);
      expect(within(blocks[0]).getByRole('link', { name: 'Next: Standards' }))
        .toHaveAttribute('href', '#standards-section');
      expect(within(blocks[1]).getByRole('link', { name: 'Next: Standards' }))
        .toHaveAttribute('href', '#standards-section-2');
    });

    it('focuses the destination heading on pager click without changing the hash target', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        { intro: '<h2>Two</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);

      const next = within(blocks[0]).getByRole('link', { name: 'Next: Two' });
      expect(next).toHaveAttribute('href', '#two');
      next.click();
      await Promise.resolve();

      const destinationHeading = within(blocks[1]).getByRole('heading', { name: 'Two' });
      expect(destinationHeading).toHaveAttribute('tabindex', '-1');
      expect(destinationHeading).toHaveFocus();
      expect(document.getElementById('two')).toHaveClass('section');
      expect(document.getElementById('two')).not.toHaveAttribute('tabindex');
    });

    it('does not add a pager when the grid is not the section first child', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        { intro: '<h2>Two</h2>', notFirst: true },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);

      expect(within(blocks[0]).queryByRole('navigation')).toBeNull();
      expect(within(blocks[1]).queryByRole('navigation')).toBeNull();
    });

    it('removes a stale pager when a neighbor later hides', async () => {
      const { blocks } = createStackedPage([
        { intro: '<h2>One</h2>' },
        { intro: '<h2>Two</h2>' },
      ]);

      await decorate(blocks[0]);
      await decorate(blocks[1]);
      expect(within(blocks[0]).getByRole('link', { name: 'Next: Two' })).toBeTruthy();

      blocks[1].parentElement.hidden = true;
      wireStackedGridPagers(blocks[1]);

      expect(within(blocks[0]).queryByRole('navigation')).toBeNull();
    });
  });

  describe('card stagger', () => {
    /** @type {Array<{ callback: Function, observe: jest.Mock, disconnect: jest.Mock }>} */
    let resizes;
    let reducedMotion;
    let supportsView;

    beforeEach(() => {
      resizes = [];
      reducedMotion = false;
      supportsView = true;
      window.matchMedia = jest.fn((query) => ({
        get matches() {
          return String(query).includes('prefers-reduced-motion') ? reducedMotion : false;
        },
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }));
      CSS.supports = jest.fn(() => supportsView);
      global.ResizeObserver = jest.fn(function MockResizeObserver(callback) {
        this.callback = callback;
        this.observe = jest.fn();
        this.disconnect = jest.fn();
        resizes.push(this);
      });
    });

    afterEach(() => {
      delete window.matchMedia;
      delete CSS.supports;
      delete global.ResizeObserver;
      document.documentElement.classList.remove('hero-intro', 'hero-intro--body');
    });

    function cards(block) {
      return [...block.querySelectorAll('.content-grid__item')];
    }

    function staggerIndex(item) {
      return item.style.getPropertyValue('--content-grid-stagger-index');
    }

    /**
     * Place cards in visual rows. Each entry is `{ top, height, count }`.
     * @param {Element} block
     * @param {{ top: number, height: number, count: number }[]} rows
     */
    function stubRows(block, rows) {
      const items = cards(block);
      let index = 0;
      rows.forEach((row) => {
        for (let i = 0; i < row.count; i += 1) {
          const item = items[index];
          index += 1;
          const { top, height } = row;
          Object.defineProperty(item, 'offsetTop', { configurable: true, get: () => top });
          item.getBoundingClientRect = () => ({
            top,
            bottom: top + height,
            left: i * 100,
            right: (i * 100) + 80,
            width: 80,
            height,
            x: i * 100,
            y: top,
            toJSON() { return this; },
          });
        }
      });
    }

    function viewportHeight() {
      return window.innerHeight || document.documentElement.clientHeight || 768;
    }

    it('does not assign steps before the grid has a layout box', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);

      expect(staggerIndex(cards(block)[0])).toBe('');
      expect(cards(block)[0]).not.toHaveClass('content-grid__item--stagger');
      expect(resizes[0].observe).toHaveBeenCalled();
    });

    it('assigns a left-to-right column step to rows below the viewport', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [{ top: viewportHeight() + 80, height: 360, count: items.length }]);

      resizes[0].callback();

      expect(staggerIndex(items[0])).toBe('1.5');
      expect(staggerIndex(items[1])).toBe('3.25');
      expect(staggerIndex(items[2])).toBe('5.5');
      expect(items[0]).toHaveClass('content-grid__item--stagger');
      expect(items[2]).toHaveClass('content-grid__item--stagger');
    });

    it('leaves the first visible row still and staggers the rows below it', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [
        { top: 40, height: 360, count: 2 },
        { top: viewportHeight() + 80, height: 360, count: items.length - 2 },
      ]);

      resizes[0].callback();

      expect(items[0]).not.toHaveClass('content-grid__item--stagger');
      expect(items[1]).not.toHaveClass('content-grid__item--stagger');
      expect(staggerIndex(items[0])).toBe('1.5');
      expect(items[2]).toHaveClass('content-grid__item--stagger');
      expect(staggerIndex(items[2])).toBe('1.5');
    });

    it('staggers the second row even when it is also in the viewport', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [
        { top: 40, height: 200, count: 2 },
        { top: 280, height: 200, count: items.length - 2 },
      ]);

      resizes[0].callback();

      expect(items[0]).not.toHaveClass('content-grid__item--stagger');
      expect(items[1]).not.toHaveClass('content-grid__item--stagger');
      expect(items[2]).toHaveClass('content-grid__item--stagger');
    });

    it('uses the hero resting position so the second row still staggers', async () => {
      const vh = viewportHeight();
      const main = document.createElement('main');
      main.innerHTML = `
        <div class="section hero-container"><div class="hero hero-full-screen"></div></div>
        <div class="section"></div>
      `;
      const parked = main.querySelectorAll('.section')[1];
      parked.style.marginTop = `${vh + 200}px`;
      parked.style.setProperty('--hero-margin-negative-offset', '0px');
      document.body.append(main);
      document.documentElement.classList.add('hero-intro');

      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [
        { top: vh + 80, height: 180, count: 2 },
        { top: vh + 300, height: 180, count: items.length - 2 },
      ]);
      resizes[0].callback();

      expect(items[0]).not.toHaveClass('content-grid__item--stagger');
      expect(items[2]).toHaveClass('content-grid__item--stagger');

      main.remove();
    });

    it('restarts the column step on the next visual row', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [
        { top: 80, height: 360, count: 2 },
        { top: 900, height: 360, count: items.length - 2 },
      ]);

      resizes[0].callback();

      expect(staggerIndex(items[0])).toBe('1.5');
      expect(staggerIndex(items[1])).toBe('3.25');
      expect(staggerIndex(items[2])).toBe('1.5');
    });

    it('puts a single wrapped row back on the first step', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [
        { top: 80, height: 360, count: 2 },
        { top: 900, height: 360, count: items.length - 2 },
      ]);
      resizes[0].callback();

      stubRows(block, [{ top: 80, height: 360, count: items.length }]);
      resizes[0].callback();

      expect(staggerIndex(items[2])).toBe('5.5');
    });

    it('does not assign steps when reduced motion is preferred', async () => {
      reducedMotion = true;
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);

      expect(staggerIndex(cards(block)[0])).toBe('');
      expect(global.ResizeObserver).not.toHaveBeenCalled();
    });

    it('clears the steps when reduced motion is turned on', async () => {
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);
      const items = cards(block);
      stubRows(block, [{ top: viewportHeight() + 80, height: 360, count: items.length }]);
      resizes[0].callback();
      expect(items[0]).toHaveClass('content-grid__item--stagger');

      const motion = window.matchMedia.mock.results[0].value;
      reducedMotion = true;
      const change = motion.addEventListener.mock.calls.find(([event]) => event === 'change');
      change[1]();

      expect(resizes[0].disconnect).toHaveBeenCalled();
      expect(items[0]).not.toHaveClass('content-grid__item--stagger');
      expect(staggerIndex(items[0])).toBe('');
    });

    it('does not assign steps without a view timeline', async () => {
      supportsView = false;
      const block = createBlock({ 'Content Type:': 'All' });
      await decorate(block);

      expect(staggerIndex(cards(block)[0])).toBe('');
      expect(global.ResizeObserver).not.toHaveBeenCalled();
    });
  });

  describe('Filters row (topic and year filters)', () => {
    const SNEAKS = {
      data: [
        {
          path: '/sneaks/deep-brush', title: 'Deep Brush', category: 'Sneaks', topics: 'Image', eventYear: '2027', publicationDate: '2027-03-01',
        },
        {
          path: '/sneaks/screen-test', title: 'Screen Test', category: 'Sneaks', topics: '["Film"]', eventYear: 2027, publicationDate: '2027-02-01',
        },
        {
          path: '/sneaks/sound-bender', title: 'Sound Bender', category: 'Sneaks', topics: ['Sound', 'Film'], eventYear: '2026', publicationDate: '2026-10-01',
        },
        {
          path: '/sneaks/live-set', title: 'Live Set', category: 'Sneaks', topics: 'Film', eventYear: '2026', publicationDate: '2026-09-01',
        },
        {
          path: '/sneaks/untagged', title: 'Untagged', category: 'Sneaks', publicationDate: '2025-09-01',
        },
      ],
    };

    function visibleTitles(block) {
      return [...block.querySelectorAll('.content-grid__item')]
        .filter((item) => !item.hidden)
        .map((item) => item.querySelector('.grid-item__title').textContent);
    }

    function filterBlock(fields = {}) {
      const block = createBlock({
        'Content Type:': 'Sneaks',
        'Filters:': 'Topic, Year',
        ...fields,
      });
      document.body.append(block.parentElement);
      return block;
    }

    beforeEach(() => {
      dataStore.getData.mockResolvedValue(SNEAKS);
      window.history.replaceState({}, '', '/sneaks');
    });

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('leaves the grid unchanged without a Filters row', async () => {
      const block = createBlock({ 'Content Type:': 'Sneaks' });
      await decorate(block);

      expect(block.querySelector('.content-grid__filters')).toBeNull();
      expect(block.querySelector('.content-grid__empty')).toBeNull();
      expect(block).not.toHaveClass('content-grid--filterable');
      expect(within(block).queryByRole('group')).toBeNull();
    });

    it('offers All plus only the topics and years present, in separate groups', async () => {
      const block = filterBlock();
      await decorate(block);

      const topics = within(block).getByRole('group', { name: 'Filter by topic' });
      const years = within(block).getByRole('group', { name: 'Filter by year' });
      expect(within(topics).getAllByRole('button').map((b) => b.textContent))
        .toEqual(['All', 'Film', 'Image', 'Sound']);
      expect(within(years).getAllByRole('button').map((b) => b.textContent))
        .toEqual(['All years', '2027', '2026']);
      expect(within(topics).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
      expect(within(years).getByRole('button', { name: 'All years' })).toHaveAttribute('aria-pressed', 'true');
      expect(block).not.toHaveTextContent('Filters:');
      expect(visibleTitles(block)).toHaveLength(5);
    });

    it('omits the year row when only Topic is authored', async () => {
      const block = filterBlock({ 'Filters:': 'Topic' });
      await decorate(block);

      expect(within(block).getByRole('group', { name: 'Filter by topic' })).toBeInTheDocument();
      expect(within(block).queryByRole('group', { name: 'Filter by year' })).toBeNull();
    });

    it('combines topic and year with AND and announces the count politely', async () => {
      const block = filterBlock();
      await decorate(block);
      const status = within(block).getByRole('status');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveTextContent('');

      within(block).getByRole('button', { name: 'Film' }).click();
      expect(visibleTitles(block)).toEqual(['Screen Test', 'Sound Bender', 'Live Set']);
      expect(status).toHaveTextContent('Showing 3 results for Film.');

      within(block).getByRole('button', { name: '2026' }).click();
      expect(visibleTitles(block)).toEqual(['Sound Bender', 'Live Set']);
      expect(within(block).getByRole('button', { name: 'Film' })).toHaveAttribute('aria-pressed', 'true');
      expect(within(block).getByRole('button', { name: '2026' })).toHaveAttribute('aria-pressed', 'true');
      expect(within(block).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
      expect(status).toHaveTextContent('Showing 2 results for Film, 2026.');
      expect(window.location.search).toBe('?topic=film&year=2026');
    });

    it('shows an empty state that keeps the controls and resets with Show all', async () => {
      const block = filterBlock();
      await decorate(block);

      within(block).getByRole('button', { name: 'Image' }).click();
      within(block).getByRole('button', { name: '2026' }).click();

      const list = block.querySelector('.content-grid__list');
      const empty = block.querySelector('.content-grid__empty');
      expect(list.hidden).toBe(true);
      expect(empty.hidden).toBe(false);
      expect(empty).toHaveTextContent('No results match these filters.');
      expect(within(block).getByRole('status'))
        .toHaveTextContent('No results match these filters. Change your filters or choose Show all.');
      expect(within(block).getByRole('group', { name: 'Filter by topic' })).toBeVisible();

      within(block).getByRole('button', { name: 'Show all' }).click();
      expect(list.hidden).toBe(false);
      expect(empty.hidden).toBe(true);
      expect(visibleTitles(block)).toHaveLength(5);
      expect(document.activeElement).toBe(within(block).getByRole('button', { name: 'All' }));
      expect(window.location.search).toBe('');
    });

    it('restores the selection from a direct link and ignores unknown values', async () => {
      window.history.replaceState({}, '', '/sneaks?topic=film&year=1999');
      const block = filterBlock();
      await decorate(block);

      expect(within(block).getByRole('button', { name: 'Film' })).toHaveAttribute('aria-pressed', 'true');
      expect(within(block).getByRole('button', { name: 'All years' })).toHaveAttribute('aria-pressed', 'true');
      expect(visibleTitles(block)).toEqual(['Screen Test', 'Sound Bender', 'Live Set']);
    });

    it('follows browser Back and Forward', async () => {
      const block = filterBlock();
      await decorate(block);

      within(block).getByRole('button', { name: 'Sound' }).click();
      expect(visibleTitles(block)).toEqual(['Sound Bender']);

      window.history.replaceState({}, '', '/sneaks');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(visibleTitles(block)).toHaveLength(5);
      expect(within(block).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('moves focus within a row with arrow, Home, and End keys', async () => {
      const block = filterBlock();
      await decorate(block);
      const [all, film, , sound] = within(within(block).getByRole('group', { name: 'Filter by topic' }))
        .getAllByRole('button');

      all.focus();
      all.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(document.activeElement).toBe(film);
      film.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      expect(document.activeElement).toBe(sound);
      sound.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      expect(document.activeElement).toBe(all);
      // Moving focus does not change the selection.
      expect(all).toHaveAttribute('aria-pressed', 'true');
      expect(visibleTitles(block)).toHaveLength(5);
    });

    it('uses an authored Topics row as the governed list and order', async () => {
      const block = filterBlock({ 'Filters:': 'Topic', 'Topics:': '<p>Sound</p><p>Film</p><p>3D</p>' });
      await decorate(block);

      const topics = within(block).getByRole('group', { name: 'Filter by topic' });
      expect(within(topics).getAllByRole('button').map((b) => b.textContent))
        .toEqual(['All', 'Sound', 'Film']);
    });

    it('places the controls in the intro when one is authored', async () => {
      const block = filterBlock({ 'Intro:': '<h2>Explore Sneaks</h2>' });
      await decorate(block);

      expect(block.querySelector('.content-grid__intro .content-grid__filters')).not.toBeNull();
      expect(block.querySelector('.content-grid__list').nextElementSibling)
        .toHaveClass('content-grid__empty');
    });

    it('never falls back to category or publication date', async () => {
      dataStore.getData.mockResolvedValue({
        data: SNEAKS.data.map(({ topics, eventYear, ...rest }) => ({ ...rest, category: 'Image' })),
      });
      const block = filterBlock();
      await decorate(block);

      expect(block.querySelector('.content-grid__filters')).toBeNull();
      expect(block).not.toHaveClass('content-grid--filterable');
      expect(visibleTitles(block)).toHaveLength(5);
    });

    it('keeps cards without topics or event year under All only', async () => {
      const block = filterBlock();
      await decorate(block);

      expect(visibleTitles(block)).toContain('Untagged');
      within(block).getByRole('button', { name: 'Film' }).click();
      expect(visibleTitles(block)).not.toContain('Untagged');
      within(block).getByRole('button', { name: 'All' }).click();
      within(block).getByRole('button', { name: '2026' }).click();
      expect(visibleTitles(block)).not.toContain('Untagged');
      expect(within(within(block).getByRole('group', { name: 'Filter by year' }))
        .getAllByRole('button').map((b) => b.textContent)).toEqual(['All years', '2027', '2026']);
    });

    it('drops only the row with no governed values', async () => {
      dataStore.getData.mockResolvedValue({
        data: SNEAKS.data.map(({ eventYear, ...rest }) => rest),
      });
      const block = filterBlock();
      await decorate(block);

      expect(within(block).getByRole('group', { name: 'Filter by topic' })).toBeInTheDocument();
      expect(within(block).queryByRole('group', { name: 'Filter by year' })).toBeNull();
    });

    it('gives each filtered grid its own URL parameters', async () => {
      window.history.replaceState({}, '', '/sneaks?topic-2=sound');
      const first = filterBlock();
      const second = filterBlock();
      const named = filterBlock({ 'Filter Id:': 'MAX' });
      await decorate(second);
      await decorate(first);
      await decorate(named);

      expect(visibleTitles(first)).toHaveLength(5);
      expect(visibleTitles(second)).toEqual(['Sound Bender']);

      within(first).getByRole('button', { name: 'Film' }).click();
      within(named).getByRole('button', { name: '2027' }).click();
      expect(window.location.search).toBe('?topic-2=sound&topic=film&max-year=2027');
      expect(visibleTitles(second)).toEqual(['Sound Bender']);

      window.history.replaceState({}, '', '/sneaks?topic=image&topic-2=film');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(visibleTitles(first)).toEqual(['Deep Brush']);
      expect(visibleTitles(second)).toEqual(['Screen Test', 'Sound Bender', 'Live Set']);
      expect(visibleTitles(named)).toHaveLength(5);
    });

    it('gives topics that slug alike distinct URL values and restores each one', async () => {
      dataStore.getData.mockResolvedValue({
        data: [
          {
            path: '/sneaks/a', title: 'Slash', topics: 'AI / Design', publicationDate: '2027-01-01',
          },
          {
            path: '/sneaks/b', title: 'Plus', topics: 'AI + Design', publicationDate: '2027-01-02',
          },
        ],
      });
      const block = filterBlock({ 'Filters:': 'Topic' });
      await decorate(block);

      within(block).getByRole('button', { name: 'AI / Design' }).click();
      expect(window.location.search).toBe('?topic=ai-design');
      within(block).getByRole('button', { name: 'AI + Design' }).click();
      expect(window.location.search).toBe('?topic=ai-design-2');

      window.history.replaceState({}, '', '/sneaks?topic=ai-design');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(visibleTitles(block)).toEqual(['Slash']);
      window.history.replaceState({}, '', '/sneaks?topic=ai-design-2');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(visibleTitles(block)).toEqual(['Plus']);

      document.body.innerHTML = '';
      const reloaded = filterBlock({ 'Filters:': 'Topic' });
      await decorate(reloaded);
      expect(within(reloaded).getByRole('button', { name: 'AI + Design' })).toHaveAttribute('aria-pressed', 'true');
      expect(visibleTitles(reloaded)).toEqual(['Plus']);
    });

    it('ignores the Filters row on a related content grid', async () => {
      const block = filterBlock({ 'Related content:': 'true' });
      window.history.replaceState({}, '', '/sneaks/deep-brush');
      await decorate(block);

      expect(block.querySelector('.content-grid__filters')).toBeNull();
    });
  });
});
