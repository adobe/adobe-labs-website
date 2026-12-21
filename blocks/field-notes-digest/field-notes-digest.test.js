import { within } from '@testing-library/dom';
import decorate, { parseNoteDate } from './field-notes-digest.js';

const HEADING_ROW = `
  <div><div>
    <h2>Field Notes</h2>
    <p>A quick read on what’s changed in our experiments and what we’re learning along the way.</p>
  </div></div>`;

const NOTE_ROWS = `
  <div>
    <div>Playground · Feedback session</div>
    <div>2027-02-02</div>
    <div><a href="/field-notes/deep-brush-feedback">Painting in the scene: what we’re hearing about Project Deep Brush</a></div>
  </div>
  <div>
    <div>Playground · Community research</div>
    <div>2027-02-15</div>
    <div><a href="/field-notes/custom-filters-survey">What creatives are saying about custom filters</a></div>
  </div>
  <div>
    <div>Playground · Update</div>
    <div>2027-02-05</div>
    <div><a href="/field-notes/playground-feedback">More ways to tell us what you think, wherever you are</a></div>
  </div>
  <div>
    <div>Research · Update</div>
    <div>2027-01-10</div>
    <div><a href="/field-notes/older">An older note</a></div>
  </div>`;

const SEE_ALL_ROW = '<div><div><a href="/field-notes">See all notes</a></div></div>';

function createBlock(html) {
  const wrapper = document.createElement('div');
  wrapper.className = 'field-notes-digest-wrapper';
  const block = document.createElement('div');
  block.className = 'field-notes-digest';
  block.innerHTML = html;
  wrapper.append(block);
  document.body.append(wrapper);
  return block;
}

function titles(block) {
  return within(block).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
}

beforeEach(() => {
  document.body.innerHTML = '';
  window.fetch = jest.fn();
});

describe('field-notes-digest', () => {
  it('renders the three newest authored notes, newest first, with meta above titles', async () => {
    const block = createBlock(HEADING_ROW + NOTE_ROWS + SEE_ALL_ROW);
    await decorate(block);

    const list = within(block).getByRole('list', { name: 'Three latest notes' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(titles(block)).toEqual([
      'What creatives are saying about custom filters',
      'More ways to tell us what you think, wherever you are',
      'Painting in the scene: what we’re hearing about Project Deep Brush',
    ]);

    const first = within(list).getAllByRole('listitem')[0];
    const meta = first.querySelector('.field-notes-digest__meta');
    expect(meta.nextElementSibling).toHaveClass('field-notes-digest__title');
    expect(meta).toHaveTextContent('Playground · Community research');
    expect(first.querySelector('.field-notes-digest__kind')).toHaveClass('field-notes-digest__kind--playground');
    expect(first.querySelector('time')).toHaveAttribute('datetime', '2027-02-15');
    expect(within(first).getByRole('link')).toHaveAttribute('href', '/field-notes/custom-filters-survey');
    expect(block.querySelector('.field-notes-digest__item-body, .description-list__item-body')).toBeNull();
  });

  it('keeps the heading and intro on the left and puts See all notes after the list', async () => {
    const block = createBlock(HEADING_ROW + NOTE_ROWS + SEE_ALL_ROW);
    await decorate(block);

    expect(block.firstElementChild).toHaveClass('field-notes-digest__heading');
    expect(within(block).getByRole('heading', { level: 2, name: 'Field Notes' })).toBeInTheDocument();
    expect(block.querySelector('.field-notes-digest__intro')).toHaveClass('body-md');

    const seeAll = within(block).getByRole('link', { name: 'See all notes' });
    expect(seeAll).toHaveAttribute('href', '/field-notes');
    expect(seeAll.previousElementSibling.tagName).toBe('OL');
    expect(seeAll.querySelector('[aria-hidden="true"]')).toHaveTextContent('→');
  });

  it('reads a "See all" key/value row and tolerates omitted cells', async () => {
    const block = createBlock(`${HEADING_ROW}
      <div><div><a href="/field-notes/a">Only a title</a></div></div>
      <div><div>See all</div><div><a href="/field-notes">See all notes</a></div></div>`);
    await decorate(block);

    const item = within(block).getByRole('listitem');
    expect(item.querySelector('.field-notes-digest__meta')).toBeNull();
    expect(within(block).getByRole('list', { name: 'Latest note' })).toBeInTheDocument();
    expect(within(block).getByRole('link', { name: 'See all notes' })).toHaveAttribute('href', '/field-notes');
  });

  it('loads notes from an authored source index, skipping unapproved and undated entries', async () => {
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            path: '/field-notes/one', title: 'One', date: '2027-01-01', contentType: 'Research', topic: 'Update',
          },
          {
            path: '/field-notes/draft', title: 'Draft', date: '2027-03-01', status: 'draft',
          },
          {
            path: '/field-notes/three', title: 'Three', date: '2027-02-20', contentType: 'Sneaks',
          },
          { path: '/field-notes/undated', title: 'Undated' },
          { path: '/field-notes/two', title: 'Two', date: '1738713600' },
          { path: '/field-notes/four', title: 'Four', date: '2027-02-10' },
        ],
      }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div><a href="/field-notes/query-index.json">/field-notes/query-index.json</a></div></div>
      ${SEE_ALL_ROW}`);
    await decorate(block);

    expect(window.fetch).toHaveBeenCalledWith('/field-notes/query-index.json', expect.any(Object));
    expect(titles(block)).toEqual(['Three', 'Four', 'One']);
    expect(block.querySelector('.field-notes-digest__kind--sneaks')).toHaveTextContent('Sneaks');
    expect(block.querySelectorAll('.field-notes-digest__kind')[1]).toHaveTextContent('Research · Update');
  });

  it('falls back to authored rows when the source fetch fails', async () => {
    window.fetch.mockResolvedValue({ ok: false, json: async () => ({}) });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>
      ${NOTE_ROWS}`);
    await decorate(block);

    expect(titles(block)).toHaveLength(3);
    expect(titles(block)[0]).toBe('What creatives are saying about custom filters');
  });

  it('hides the block when the source rejects and nothing is authored', async () => {
    window.fetch.mockRejectedValue(new Error('offline'));
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>`);
    await decorate(block);

    expect(block.parentElement.hidden).toBe(true);
    expect(block.children).toHaveLength(0);
  });

  it('drops notes with unsafe links', async () => {
    const block = createBlock(`${HEADING_ROW}
      <div><div>Research</div><div><a href="javascript:alert(1)">Bad</a></div></div>
      <div><div>Research</div><div><a href="/field-notes/ok">Good</a></div></div>`);
    await decorate(block);

    expect(titles(block)).toEqual(['Good']);
  });
});

describe('parseNoteDate', () => {
  it('parses ISO, readable, Unix and spreadsheet dates and rejects yearless text', () => {
    expect(parseNoteDate('2027-02-15').toISOString().slice(0, 10)).toBe('2027-02-15');
    expect(parseNoteDate('Feb 15, 2027').toISOString().slice(0, 10)).toBe('2027-02-15');
    expect(parseNoteDate('1738713600').toISOString().slice(0, 10)).toBe('2025-02-05');
    expect(parseNoteDate(46433).toISOString().slice(0, 10)).toBe('2027-02-15');
    expect(parseNoteDate('Feb 15')).toBeNull();
    expect(parseNoteDate('Playground · Update')).toBeNull();
  });
});
