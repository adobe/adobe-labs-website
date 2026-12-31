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

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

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

  it('displays only month and day for dates from any year', async () => {
    const block = createBlock(`${HEADING_ROW}
      <div>
        <div>Research · Update</div>
        <div>2024-02-15</div>
        <div><a href="/field-notes/older">An older note</a></div>
      </div>`);
    await decorate(block);

    expect(block.querySelector('time').textContent).toBe('Feb 15');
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
    await flush();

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
    await flush();

    expect(titles(block)).toHaveLength(3);
    expect(titles(block)[0]).toBe('What creatives are saying about custom filters');
  });

  it('hides the block when the source rejects and nothing is authored', async () => {
    window.fetch.mockRejectedValue(new Error('offline'));
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>`);
    await decorate(block);
    await flush();

    expect(block.parentElement.hidden).toBe(true);
    expect(within(block.parentElement).queryAllByRole('listitem', { hidden: true })).toHaveLength(0);
  });

  it('renders authored rows without waiting for the source, then swaps in index notes', async () => {
    let resolveFetch;
    window.fetch.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve; }));
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>
      ${NOTE_ROWS}`);

    const result = decorate(block);
    expect(result).toBeUndefined();
    expect(titles(block)).toHaveLength(3);

    resolveFetch({
      ok: true,
      json: async () => ({ data: [{ path: '/field-notes/new', title: 'Fresh from the index', date: '2027-03-01' }] }),
    });
    await flush();

    expect(titles(block)).toEqual(['Fresh from the index']);
    expect(within(block).getByRole('heading', { level: 2, name: 'Field Notes' })).toBeInTheDocument();
  });

  it('validates index entries before capping at three', async () => {
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { path: 'data:text/html,unsafe', title: 'Unsafe newest', date: '2027-04-01' },
          { path: '/field-notes/untitled', title: '   ', date: '2027-03-30' },
          { path: '/field-notes/a', title: 'A', date: '2027-03-01' },
          { path: '/field-notes/b', title: 'B', date: '2027-02-01' },
          { path: '/field-notes/c', title: 'C', date: '2027-01-01' },
        ],
      }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>`);
    decorate(block);
    await flush();

    expect(block.parentElement.hidden).toBe(false);
    expect(titles(block)).toEqual(['A', 'B', 'C']);
  });

  it('falls back to authored rows when every index entry is invalid', async () => {
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ path: 'data:text/html,bad', title: 'Bad', date: '2027-04-01' }] }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>
      ${NOTE_ROWS}`);
    decorate(block);
    await flush();

    expect(titles(block)[0]).toBe('What creatives are saying about custom filters');
  });

  it('shows UTC editorial dates with month and day only, regardless of year', async () => {
    const year = new Date().getUTCFullYear();
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { path: '/field-notes/early', title: 'Early', date: `${year}-02-15T00:00:00Z` },
          { path: '/field-notes/late', title: 'Late', date: `${year}-02-15T18:30:00Z` },
          { path: '/field-notes/past', title: 'Past', date: '2020-02-15' },
        ],
      }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>`);
    decorate(block);
    await flush();

    expect(titles(block)).toEqual(['Late', 'Early', 'Past']);
    const times = block.querySelectorAll('time');
    expect(times[1]).toHaveAttribute('datetime', `${year}-02-15`);
    expect(times[1]).toHaveTextContent(/^Feb 15$/);
    expect(times[2]).toHaveAttribute('datetime', '2020-02-15');
    expect(times[2]).toHaveTextContent(/^Feb 15$/);
  });

  it('reads offset-less ISO timestamps as UTC for sort and display', async () => {
    const year = new Date().getUTCFullYear();
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { path: '/field-notes/morning', title: 'Morning', date: `${year}-12-21T00:30:00` },
          { path: '/field-notes/night', title: 'Night', date: `${year}-12-21T23:30:00` },
          { path: '/field-notes/offset', title: 'Offset', date: `${year}-12-21T12:00:00+05:00` },
        ],
      }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>`);
    decorate(block);
    await flush();

    expect(titles(block)).toEqual(['Night', 'Offset', 'Morning']);
    block.querySelectorAll('time').forEach((time) => {
      expect(time).toHaveAttribute('datetime', `${year}-12-21`);
      expect(time).toHaveTextContent(/^Dec 21$/);
    });
  });

  it('skips noindex index rows before limiting to three', async () => {
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            path: '/field-notes/hidden', title: 'Hidden', date: '2027-05-01', robots: 'noindex, nofollow',
          },
          {
            path: '/field-notes/a', title: 'A', date: '2027-03-01', robots: 'index',
          },
          { path: '/field-notes/b', title: 'B', date: '2027-02-01' },
          { path: '/field-notes/c', title: 'C', date: '2027-01-01' },
        ],
      }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>`);
    decorate(block);
    await flush();

    expect(titles(block)).toEqual(['A', 'B', 'C']);
  });

  it('keeps unchanged rows and See all mounted when the index refreshes', async () => {
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            path: '/field-notes/new', title: 'Newest', date: '2027-03-01', contentType: 'Research',
          },
          {
            path: '/field-notes/custom-filters-survey', title: 'What creatives are saying about custom filters', date: '2027-02-15', contentType: 'Playground', topic: 'Community research',
          },
          {
            path: '/field-notes/playground-feedback', title: 'More ways to tell us what you think, wherever you are', date: '2027-02-05', contentType: 'Playground', topic: 'Update',
          },
        ],
      }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>
      ${NOTE_ROWS}${SEE_ALL_ROW}`);
    decorate(block);
    const seeAll = within(block).getByRole('link', { name: 'See all notes' });
    const kept = within(block).getByRole('link', { name: 'What creatives are saying about custom filters' });
    seeAll.focus();
    await flush();

    expect(titles(block)[0]).toBe('Newest');
    expect(within(block).getByRole('link', { name: 'See all notes' })).toBe(seeAll);
    expect(within(block).getByRole('link', { name: 'What creatives are saying about custom filters' })).toBe(kept);
    expect(document.activeElement).toBe(seeAll);
  });

  it('defers replacing a focused row until focus leaves the block', async () => {
    window.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ path: '/field-notes/new', title: 'Newest', date: '2027-03-01' }] }),
    });
    const block = createBlock(`${HEADING_ROW}
      <div><div>Source</div><div>/field-notes/query-index.json</div></div>
      ${NOTE_ROWS}${SEE_ALL_ROW}`);
    const outside = document.createElement('button');
    document.body.append(outside);
    decorate(block);
    const focused = within(block).getByRole('link', { name: 'What creatives are saying about custom filters' });
    focused.focus();
    await flush();

    expect(titles(block)).toHaveLength(3);
    expect(document.activeElement).toBe(focused);

    within(block).getByRole('link', { name: 'See all notes' }).focus();
    expect(titles(block)).toHaveLength(3);

    outside.focus();
    expect(titles(block)).toEqual(['Newest']);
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
    expect(parseNoteDate('2027-02-15T00:00:00Z').toISOString()).toBe('2027-02-15T00:00:00.000Z');
    expect(parseNoteDate('2027-02-15T18:30:00Z') > parseNoteDate('2027-02-15T00:00:00Z')).toBe(true);
    expect(parseNoteDate('Feb 15')).toBeNull();
    expect(parseNoteDate('Playground · Update')).toBeNull();
  });
});
