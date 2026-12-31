import { within } from '@testing-library/dom';
import { createOptimizedPicture } from '../../scripts/aem.js';
import decorate, { TEAM_IMAGE_BREAKPOINTS } from './team.js';

jest.mock('../../scripts/aem.js', () => ({
  createOptimizedPicture: jest.fn(),
}));

/**
 * One row per person, each row's cells as HTML.
 *
 * @param {string[][]} rows
 * @returns {HTMLDivElement}
 */
function createBlock(rows) {
  const block = document.createElement('div');
  block.className = 'team';
  rows.forEach((cells) => {
    const row = document.createElement('div');
    row.innerHTML = cells.map((html) => `<div>${html}</div>`).join('');
    block.append(row);
  });
  return block;
}

const PHOTO = '<picture><img src="/media/gabi.jpg?width=2000" alt="Gabi smiling"></picture>';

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

describe('team block', () => {
  it('renders several people as a list with photo, name, role and intro', () => {
    const block = createBlock([
      [PHOTO, '<p>Gabi Duncombe</p><p>Lead researcher</p><p>Gabi studies <em>motion</em>.</p><p>More.</p>'],
      [PHOTO, '<p>Ding Li</p><p>Engineer</p>'],
    ]);

    decorate(block);

    const list = within(block).getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);

    const [gabi] = items;
    expect(gabi.querySelector('.team__name')).toHaveTextContent('Gabi Duncombe');
    expect(gabi.querySelector('.team__role')).toHaveTextContent('Lead researcher');
    const intro = gabi.querySelector('.team__intro');
    expect(intro.querySelectorAll('p')).toHaveLength(2);
    expect(intro.querySelector('em')).toHaveTextContent('motion');
    expect(within(gabi).getByAltText('Gabi smiling')).toBeTruthy();
  });

  it('does not wrap a lone person in a list', () => {
    const block = createBlock([[PHOTO, '<p>Gabi Duncombe</p><p>Lead</p>']]);

    decorate(block);

    expect(within(block).queryByRole('list')).toBeNull();
    expect(block.querySelector('div.team__member')).toHaveTextContent('Gabi Duncombe');
  });

  it('links the name when the author linked it', () => {
    const block = createBlock([[PHOTO, '<p><a href="https://example.com/ding">Ding Li</a></p>']]);

    decorate(block);

    const link = within(block).getByRole('link', { name: 'Ding Li' });
    expect(link).toHaveAttribute('href', 'https://example.com/ding');
    expect(link.closest('.team__name')).toBeTruthy();
  });

  it('leaves the name as text when it is not linked', () => {
    const block = createBlock([[PHOTO, '<p>Gabi Duncombe</p>']]);

    decorate(block);

    expect(within(block).queryByRole('link')).toBeNull();
  });

  it('drops unsafe name links', () => {
    // eslint-disable-next-line no-script-url
    const block = createBlock([[PHOTO, '<p><a href="javascript:alert(1)">Ding Li</a></p>']]);

    decorate(block);

    expect(within(block).queryByRole('link')).toBeNull();
    expect(block.querySelector('.team__name')).toHaveTextContent('Ding Li');
  });

  it('renders no role or intro elements when they are not authored', () => {
    const block = createBlock([[PHOTO, '<p>Gabi Duncombe</p>']]);

    decorate(block);

    expect(block.querySelector('.team__role')).toBeNull();
    expect(block.querySelector('.team__intro')).toBeNull();
  });

  it('reads a single-line text cell without paragraphs as the name', () => {
    const block = createBlock([[PHOTO, 'Gabi Duncombe']]);

    decorate(block);

    expect(block.querySelector('.team__name')).toHaveTextContent('Gabi Duncombe');
  });

  it('renders the text when no photo is authored', () => {
    const block = createBlock([['<p>Gabi Duncombe</p><p>Lead</p>']]);

    decorate(block);

    expect(block.querySelector('.team__photo')).toBeNull();
    expect(block.querySelector('.team__name')).toHaveTextContent('Gabi Duncombe');
    expect(createOptimizedPicture).not.toHaveBeenCalled();
  });

  it('finds the photo when the cells are swapped', () => {
    const block = createBlock([['<p>Gabi Duncombe</p>', PHOTO]]);

    decorate(block);

    expect(block.querySelector('.team__photo img')).toBeTruthy();
    expect(block.querySelector('.team__name')).toHaveTextContent('Gabi Duncombe');
  });

  it('reads name and role typed with Shift+Enter line breaks', () => {
    const block = createBlock([[PHOTO, '<p><a href="https://example.com/gabi">Gabi Duncombe</a><br>Lead</p><p>Intro.</p>']]);

    decorate(block);

    expect(within(block).getByRole('link', { name: 'Gabi Duncombe' })).toBeTruthy();
    expect(block.querySelector('.team__name')).toHaveTextContent(/^Gabi Duncombe$/);
    expect(block.querySelector('.team__role')).toHaveTextContent(/^Lead$/);
    expect(block.querySelector('.team__intro')).toHaveTextContent(/^Intro\.$/);
  });

  it('reads line breaks in a text cell without paragraphs', () => {
    const block = createBlock([[PHOTO, 'Gabi Duncombe<br>Lead']]);

    decorate(block);

    expect(block.querySelector('.team__name')).toHaveTextContent(/^Gabi Duncombe$/);
    expect(block.querySelector('.team__role')).toHaveTextContent(/^Lead$/);
  });

  it('keeps line breaks inside the intro', () => {
    const block = createBlock([[PHOTO, '<p>Gabi Duncombe</p><p>Lead</p><p>Line one<br>Line two</p>']]);

    decorate(block);

    const intro = block.querySelector('.team__intro');
    expect(intro.querySelectorAll('p')).toHaveLength(1);
    expect(intro.querySelector('br')).toBeTruthy();
  });

  it('uses the last text cell when the photo cell holds text instead of a photo', () => {
    const block = createBlock([['Kimberly Welchons', '<p>Kimberly Welchons</p><p>Researcher</p><p>Intro.</p>']]);

    decorate(block);

    expect(block.querySelector('.team__photo')).toBeNull();
    expect(block.querySelector('.team__role')).toHaveTextContent('Researcher');
    expect(block.querySelector('.team__intro')).toHaveTextContent('Intro.');
  });

  it('drops rows without a name', () => {
    const block = createBlock([
      [PHOTO, ''],
      [PHOTO, '<p>Ding Li</p>'],
    ]);

    decorate(block);

    expect(block.querySelectorAll('.team__member')).toHaveLength(1);
    expect(within(block).queryByRole('list')).toBeNull();
  });

  it('requests a small photo with the authored alt and fixed dimensions', () => {
    const block = createBlock([[PHOTO, '<p>Gabi Duncombe</p>']]);

    decorate(block);

    expect(createOptimizedPicture).toHaveBeenCalledWith(
      '/media/gabi.jpg?width=2000',
      'Gabi smiling',
      false,
      TEAM_IMAGE_BREAKPOINTS,
    );
    const img = block.querySelector('.team__photo img');
    expect(img).toHaveAttribute('width', '256');
    expect(img).toHaveAttribute('height', '256');
  });

  it('falls back to an empty alt when none is authored', () => {
    const block = createBlock([['<picture><img src="/media/ding.jpg"></picture>', '<p>Ding Li</p>']]);

    decorate(block);

    expect(createOptimizedPicture).toHaveBeenCalledWith('/media/ding.jpg', '', false, TEAM_IMAGE_BREAKPOINTS);
  });

  it('empties the block when nothing is authored', () => {
    const block = createBlock([['', '']]);

    decorate(block);

    expect(block.children).toHaveLength(0);
  });
});
