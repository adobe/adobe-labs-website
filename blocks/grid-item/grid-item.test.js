import { readFileSync } from 'node:fs';
import path from 'node:path';
import { within } from '@testing-library/dom';
import { createOptimizedPicture } from '../../scripts/aem.js';
import decorate, { buildGridItem, GRID_ITEM_IMAGE_BREAKPOINTS } from './grid-item.js';

jest.mock('../../scripts/aem.js', () => ({
  toClassName: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    : ''),
  createOptimizedPicture: jest.fn(),
}));

function createBlock(fields) {
  const block = document.createElement('div');
  Object.entries(fields).forEach(([label, html]) => {
    const row = document.createElement('div');
    row.innerHTML = `<div>${label}</div><div>${html}</div>`;
    block.append(row);
  });
  return block;
}

const PICTURE = '<picture><img src="hero.jpg" alt="original"></picture>';

beforeEach(() => {
  createOptimizedPicture.mockReset();
  createOptimizedPicture.mockImplementation((src, alt = '') => {
    const picture = document.createElement('picture');
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;
    picture.append(img);
    return picture;
  });
});

describe('grid-item block', () => {
  it('renders a linked card with title, subhead, content type, and image', () => {
    const block = createBlock({
      Title: '<a href="https://labs.adobe.com/example">Lab project</a>',
      'Content Type': 'Research',
      Subhead: 'A short description',
      Image: PICTURE,
    });

    decorate(block);

    const view = within(block);
    const main = view.getByRole('link', { name: /Lab project/ });

    expect(main).toHaveClass('grid-item__main');
    expect(main).toHaveAttribute('href', 'https://labs.adobe.com/example');
    expect(block.querySelector('.grid-item__title')).toHaveTextContent(/^Lab project$/);
    expect(block.querySelector('.grid-item__title-underline')).toHaveAttribute('data-ghost-text', 'Lab project');
    expect(view.getByText('A short description')).toHaveClass('grid-item__subhead');
    const contentType = view.getByText('Research');
    expect(contentType).toHaveClass('grid-item__content-type-name');
    expect(contentType.closest('a')).toBe(main);
    expect(view.getAllByRole('link')).toHaveLength(1);
    expect(main).toHaveAccessibleName(/Research[\s\S]*Lab project/);
    expect(block).toHaveAttribute('data-content-type', 'research');
    expect(block.querySelector('.grid-item__image picture')).toBeTruthy();
  });

  it('accepts a legacy Category cell as the content type', () => {
    const block = createBlock({
      Title: 'Lab project',
      Category: 'Workflows',
    });

    decorate(block);

    const contentType = within(block).getByText('Workflows');
    expect(contentType).toHaveClass('grid-item__content-type-name');
    expect(contentType.closest('.grid-item__main').tagName).toBe('DIV');
    expect(within(block).queryByRole('link')).toBeNull();
    expect(block).toHaveAttribute('data-content-type', 'workflows');
  });

  it('uses a div for main when the title is not a link', () => {
    const block = createBlock({ Title: 'Lab project' });

    decorate(block);

    expect(block.querySelector('a.grid-item__main')).toBeNull();
    expect(block.querySelector('div.grid-item__main')).toBeTruthy();
    expect(within(block).queryByRole('link')).toBeNull();
  });

  it('ignores javascript URLs on the title', () => {
    const block = createBlock({
      Title: '<a href="javascript:alert(1)">Lab project</a>',
    });

    decorate(block);

    expect(block.querySelector('.grid-item__main').tagName).toBe('DIV');
    expect(block.querySelector('.grid-item__main')).not.toHaveAttribute('href');
  });

  it('omits the content-type label for unknown values', () => {
    const block = createBlock({
      Title: 'Lab project',
      'Content Type': 'Unknown',
    });

    decorate(block);

    expect(block.querySelector('.grid-item__content-type')).toBeNull();
    expect(block.dataset.contentType).toBeUndefined();
  });

  it('omits the subhead when it is empty', () => {
    const block = createBlock({ Title: 'Lab project' });

    decorate(block);

    expect(block.querySelector('.grid-item__subhead')).toBeNull();
  });

  it('omits the title when it is empty', () => {
    const block = createBlock({ Subhead: 'A short description' });

    decorate(block);

    expect(block.querySelector('.grid-item__title')).toBeNull();
  });

  it.each([
    ['Is Video', 'true'],
    ['isvideo', 'yes'],
    ['Show Video Icon', 'true'],
  ])('adds video affordances when %s is %s', (label, value) => {
    const block = createBlock({
      Title: 'Lab project',
      Image: PICTURE,
      [label]: value,
    });

    decorate(block);

    const image = block.querySelector('.grid-item__image');
    expect(within(block).getByText('Video article')).toHaveClass('visually-hidden');
    expect(image.querySelector('.play-icon')).toHaveAttribute('aria-hidden', 'true');
    expect(image.querySelector('.play-icon svg')).toBeTruthy();
    expect(image.firstElementChild.tagName).toBe('PICTURE');
  });

  it('does not add video affordances when is-video is false', () => {
    const block = createBlock({
      Title: 'Lab project',
      'Is Video': 'false',
    });

    decorate(block);

    expect(within(block).queryByText('Video article')).toBeNull();
    expect(block.querySelector('.play-icon')).toBeNull();
  });

  it('preserves alt text already on the image', () => {
    const block = createBlock({
      Title: 'Lab project',
      Image: PICTURE,
    });

    decorate(block);

    expect(block.querySelector('img')).toHaveAttribute('alt', 'original');
  });

  it('leaves the image as the only visual on a device without a fine pointer', () => {
    const block = createBlock({
      Title: 'Lab project',
      Image: PICTURE,
    });

    decorate(block);

    // jsdom has no fine-pointer match and no WebGL, so the chromatic hover
    // never mounts; this guards against it ever touching the real <img>.
    expect(block.querySelector('canvas')).toBeNull();
    expect(block.querySelector('img')).toHaveAttribute('alt', 'original');
  });
});

describe('buildGridItem', () => {
  it('builds a linked card from a plain data object', () => {
    const item = buildGridItem({
      title: 'Lab project',
      href: 'https://labs.adobe.com/example',
      subhead: 'A short description',
      contentType: 'Research',
      imageUrl: 'https://example.com/hero.jpg',
      imageAlt: 'Project thumbnail',
      isVideo: true,
    });

    const view = within(item);
    const main = view.getByRole('link', { name: /Lab project/ });

    expect(item).toHaveClass('grid-item');
    expect(item).toHaveAttribute('data-content-type', 'research');
    expect(main).toHaveClass('grid-item__main');
    expect(main).toHaveAttribute('href', 'https://labs.adobe.com/example');
    expect(view.getByText('A short description')).toHaveClass('grid-item__subhead');
    const contentType = view.getByText('Research');
    expect(contentType).toHaveClass('grid-item__content-type-name');
    expect(contentType.closest('a')).toBe(main);
    expect(view.getAllByRole('link')).toHaveLength(1);
    expect(main).toHaveAccessibleName(/Video article[\s\S]*Research[\s\S]*Lab project/);
    expect(view.getByText('Video article')).toHaveClass('visually-hidden');
    expect(createOptimizedPicture).toHaveBeenCalledWith(
      'https://example.com/hero.jpg',
      'Project thumbnail',
      false,
      GRID_ITEM_IMAGE_BREAKPOINTS,
    );
    expect(item.querySelector('img')).toHaveAttribute('alt', 'Project thumbnail');
  });
});

describe('decorate', () => {
  it('does not rebuild a card that already has grid-item__main', () => {
    const block = createBlock({
      Title: '<a href="https://labs.adobe.com/example">Lab project</a>',
      Subhead: 'A short description',
    });
    decorate(block);
    const main = block.querySelector('.grid-item__main');
    const title = block.querySelector('.grid-item__title');

    decorate(block);

    expect(block.querySelector('.grid-item__main')).toBe(main);
    expect(block.querySelector('.grid-item__title')).toBe(title);
    expect(title).toHaveTextContent('Lab project');
  });
});

describe('card actions (Peek)', () => {
  const TITLE_LINK = '<a href="https://labs.adobe.com/playground/custom-filters">Project Custom Filters</a>';
  const TRY_LINK = '<a href="https://custom-filters.adobe.com/">https://custom-filters.adobe.com/</a>';

  it('adds separate Learn more and Try now links after the card link when Try now is authored', () => {
    const block = createBlock({
      Title: TITLE_LINK,
      Subhead: 'Try a new way to explore creative possibilities.',
      Image: PICTURE,
      Status: 'Live',
      'Try now': TRY_LINK,
    });

    decorate(block);

    const view = within(block);
    const main = block.querySelector('.grid-item__main');
    const learnMore = view.getByRole('link', { name: /^Learn more\s*: Project Custom Filters$/ });
    const tryNow = view.getByRole('link', {
      name: /^Try now\s*: Project Custom Filters \(opens in a new tab\)$/,
    });

    expect(block).toHaveClass('grid-item--has-actions');
    expect(learnMore).toHaveAttribute('href', 'https://labs.adobe.com/playground/custom-filters');
    expect(learnMore).not.toHaveAttribute('target');
    expect(tryNow).toHaveAttribute('href', 'https://custom-filters.adobe.com/');
    expect(tryNow).toHaveAttribute('target', '_blank');
    expect(tryNow).toHaveAttribute('rel', 'noopener noreferrer');
    expect(tryNow.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    // Real links in DOM (= Tab) order, never nested inside the card link.
    expect(view.getAllByRole('link')).toEqual([main, learnMore, tryNow]);
    expect(main.contains(learnMore) || main.contains(tryNow)).toBe(false);
  });

  it('shows only Learn more for an upcoming card that has a public page', () => {
    const block = createBlock({
      Title: '<a href="https://labs.adobe.com/sneaks/sound-bender">Project Sound Bender</a>',
      Subhead: 'Planned for FY27',
      Status: 'Upcoming',
      'Try now': TRY_LINK,
    });

    decorate(block);

    const view = within(block);
    expect(view.getByRole('link', { name: /^Learn more\s*: Project Sound Bender$/ })).toBeTruthy();
    expect(view.queryByRole('link', { name: /Try now/ })).toBeNull();
  });

  it.each([
    ['missing', undefined],
    ['blank', ' '],
    ['Draft', 'Draft'],
    ['unknown', 'Beta'],
    ['Available soon', 'Available soon'],
    ['Planned', 'Planned'],
    ['Coming soon', 'Coming soon'],
    ['Unavailable', 'Unavailable'],
    ['Unpublished', 'Unpublished'],
  ])('shows only Learn more when the status is %s', (_, status) => {
    const block = createBlock({
      Title: TITLE_LINK,
      ...(status === undefined ? {} : { Status: status }),
      'Try now': TRY_LINK,
    });

    decorate(block);

    expect(within(block).queryByRole('link', { name: /Try now/ })).toBeNull();
    expect(within(block).getByRole('link', { name: /Learn more/ })).toBeTruthy();
  });

  it.each(['Live', 'available', 'LAUNCHED', 'Released', ' Published '])('shows Try now for launchable status %s', (status) => {
    const block = createBlock({ Title: TITLE_LINK, Status: status, 'Try now': TRY_LINK });

    decorate(block);

    expect(within(block).getByRole('link', { name: /Try now/ })).toBeTruthy();
  });

  it('opts in with the peek variant and skips actions when there is nothing to link', () => {
    const block = createBlock({ Title: 'Project Tonic', Status: 'Upcoming' });
    block.classList.add('peek');

    decorate(block);

    expect(block.querySelector('.grid-item__actions')).toBeNull();
    expect(block).not.toHaveClass('grid-item--has-actions');
  });

  it('drops an unsafe Try now URL', () => {
    const block = createBlock({
      Title: TITLE_LINK,
      Status: 'Live',
      'Try now': '<a href="javascript:alert(1)">Launch</a>',
    });

    decorate(block);

    expect(within(block).queryByRole('link', { name: /Try now/ })).toBeNull();
    expect(within(block).getByRole('link', { name: /Learn more/ })).toBeTruthy();
  });

  it('leaves cards without Try now or the peek variant unchanged', () => {
    const block = createBlock({ Title: TITLE_LINK, Status: 'Live' });

    decorate(block);

    expect(block.querySelector('.grid-item__actions')).toBeNull();
    expect(within(block).getAllByRole('link')).toHaveLength(1);
  });

  it('limits hover Peek to fine-pointer devices with no coarse pointer and hides the video badge', () => {
    const css = readFileSync(path.join(__dirname, 'grid-item.css'), 'utf8');
    const overlayAt = css.indexOf('position: absolute;\n      inset-block-start: var(--grid-item-art-top');
    const query = css.slice(0, overlayAt).match(/@media ([^{]+)\{[^@]*$/)?.[1].trim();
    const peekBlock = css.slice(overlayAt);

    // Hybrid touch laptops match (any-pointer: coarse) and keep in-flow actions.
    expect(query).toBe('(hover: hover) and (pointer: fine) and (not (any-pointer: coarse)) and (prefers-reduced-motion: no-preference)');
    expect(peekBlock).toMatch(/&:is\(:hover, :focus-within\) \{[\s\S]*\.play-icon \{\s*opacity: 0;/);
    expect(peekBlock).toMatch(/&\.grid-item--peek-dismissed \{[\s\S]*\.grid-item__action:not\(:focus-visible\) \{\s*opacity: 0;[\s\S]*\.play-icon \{\s*opacity: 1;/);
  });

  describe('Escape dismisses the Peek overlay', () => {
    let block;
    const escape = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const dismissed = () => block.classList.contains('grid-item--peek-dismissed');

    beforeEach(() => {
      block = createBlock({ Title: TITLE_LINK, Status: 'Live', 'Try now': TRY_LINK });
      document.body.append(block);
      decorate(block);
    });

    afterEach(() => block.remove());

    it('hides it from keyboard focus without moving focus, until focus re-enters from outside', () => {
      const tryNow = within(block).getByRole('link', { name: /Try now/ });
      const outside = document.createElement('button');
      document.body.append(outside);
      tryNow.focus();

      escape(tryNow);
      expect(dismissed()).toBe(true);
      expect(document.activeElement).toBe(tryNow);

      // Moving focus within the card keeps it dismissed.
      block.querySelector('.grid-item__main').focus();
      expect(dismissed()).toBe(true);

      outside.focus();
      tryNow.focus();
      expect(dismissed()).toBe(false);
      outside.remove();
    });

    it('hides it while hovered until the pointer re-enters', () => {
      block.dispatchEvent(new Event('pointerenter'));
      escape(document.body);
      expect(dismissed()).toBe(true);

      block.dispatchEvent(new Event('pointerleave'));
      block.dispatchEvent(new Event('pointerenter'));
      expect(dismissed()).toBe(false);

      block.dispatchEvent(new Event('pointerleave'));
      escape(document.body);
      expect(dismissed()).toBe(false);
    });

    it('ignores other keys', () => {
      block.querySelector('.grid-item__main').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(dismissed()).toBe(false);
    });
  });

  it('aligns the Peek overlay with the measured artwork', () => {
    const observers = [];
    window.ResizeObserver = jest.fn((callback) => {
      const observer = { observe: jest.fn(), callback };
      observers.push(observer);
      return observer;
    });
    try {
      const block = createBlock({ Title: TITLE_LINK, Image: PICTURE, 'Try now': TRY_LINK });
      decorate(block);
      const image = block.querySelector('.grid-item__image');
      block.getBoundingClientRect = () => ({ top: 100 });
      image.getBoundingClientRect = () => ({ top: 124 });
      Object.defineProperty(image, 'offsetHeight', { value: 300 });

      observers[0].callback();

      expect(observers[0].observe).toHaveBeenCalledWith(image);
      expect(block.style.getPropertyValue('--grid-item-art-top')).toBe('24px');
      expect(block.style.getPropertyValue('--grid-item-art-height')).toBe('300px');
    } finally {
      delete window.ResizeObserver;
    }
  });
});
