import { within } from '@testing-library/dom';
import decorate from './field-notes.js';
import decoratePageHeader from '../page-header/page-header.js';

const row = (date, kind, copy, body = '', link = '') => `
  <div>
    <div><p>${date}</p></div>
    <div><p>${kind}</p></div>
    <div>${copy}</div>
    <div>${body}</div>
    <div>${link}</div>
  </div>`;

const NOTES = [
  row(
    '2027-01-22',
    'Research · Roundtable notes',
    '<h3 id="pricing-yourself">How six working creatives price their work</h3><p>Six creatives on pricing.</p>',
    '<h3>What we heard</h3><p>Full roundtable notes.</p>',
    '<p><a href="/research/pricing">Take the survey</a></p>',
  ),
  row(
    '2027-02-15',
    'Playground · Community research',
    '<h3>What creatives are saying about custom filters</h3><p>Insiders are trying it.</p>',
    '<p>The full survey note.</p>',
    '<p><a href="https://labs.adobe.com/playground/">Try it</a></p>',
  ),
  row(
    '2027-02-05',
    'Playground · Update',
    '<h3>More ways to tell us what you think</h3><p>Feedback options.</p>',
  ),
].join('');

function setup(html = NOTES, { withHeader = true, aside = '' } = {}) {
  document.body.innerHTML = `<main><div class="section">
    ${withHeader ? `<div class="page-header">
      <div><div><h1>Field Notes</h1></div></div>
      <div><div><p>What’s changed on Adobe Labs.</p></div><div>${aside}</div></div>
    </div>` : ''}
    <div class="field-notes">${html}</div>
  </div></main>`;
  const header = document.querySelector('.page-header');
  if (header) decoratePageHeader(header);
  const block = document.querySelector('.field-notes');
  decorate(block);
  return { block, header };
}

const visibleTitles = (block) => [...block.querySelectorAll('.field-notes__item:not([hidden]) h4')]
  .map((h) => h.textContent);

describe('field-notes block', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/field-notes');
    window.requestAnimationFrame = (cb) => cb();
    Element.prototype.scrollIntoView = jest.fn();
  });

  it('groups notes by month, newest first, with h3 months and h4 note titles', () => {
    const { block } = setup();
    const months = within(block).getAllByRole('heading', { level: 3 });
    expect(months.map((m) => m.textContent)).toEqual(['February 2027', 'January 2027']);
    expect(visibleTitles(block)).toEqual([
      'What creatives are saying about custom filters',
      'More ways to tell us what you think',
      'How six working creatives price their work',
    ]);
    expect(block.querySelector('time').getAttribute('datetime')).toBe('2027-02-15');
  });

  it('keeps authored heading ids as stable deep-link anchors and slugifies the rest', () => {
    const { block } = setup();
    expect(block.querySelector('#pricing-yourself')).toHaveClass('field-notes__note');
    expect(block.querySelector('#what-creatives-are-saying-about-custom-filters'))
      .toHaveAttribute('aria-labelledby', 'what-creatives-are-saying-about-custom-filters-title');
  });

  it('builds a disclosure only when a full note is authored, with h5 body subheads', () => {
    const { block } = setup();
    const toggles = block.querySelectorAll('details.field-notes__more');
    expect(toggles).toHaveLength(2);
    const summary = toggles[1].querySelector('summary');
    expect(summary).toHaveTextContent('Read full note');
    expect(summary).toHaveTextContent(': How six working creatives price their work');
    expect(summary.querySelector('svg path')).toHaveAttribute('d', 'M10 3.5v13M3.5 10h13');
    expect(toggles[1].querySelector('.field-notes__body h5')).toHaveTextContent('What we heard');
    expect(block.querySelectorAll('.field-notes__link')).toHaveLength(2);
  });

  it('labels the feed with a visually hidden "Latest notes" h2', () => {
    const { block } = setup();
    const latest = within(block).getByRole('heading', { level: 2, name: 'Latest notes' });
    expect(latest).toHaveClass('visually-hidden');
    expect(within(block).getByRole('region', { name: 'Latest notes' })).toHaveClass('field-notes__feed');
  });

  it('places filters in the preceding page-header row with All pressed by default', () => {
    const { header } = setup();
    const group = within(header).getByRole('group', { name: 'Filter by:' });
    expect(group.parentElement).toHaveClass('page-header__row');
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['All', 'Research', 'Playground']);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('[role="status"]')).toHaveTextContent('');
  });

  it('falls back to rendering filters in the block without a page-header', () => {
    const { block } = setup(NOTES, { withHeader: false });
    const group = within(block).getByRole('group', { name: 'Filter by:' });
    expect(group.parentElement).toHaveClass('field-notes__heading');
  });

  it.each([
    ['jump links', '<p>On this page</p><ul><li><a href="#a">A</a></li><li><a href="#b">B</a></li></ul>', '.page-header__jump'],
    ['a caption', '<p>Updated monthly</p>', '.page-header__aside'],
  ])('leaves a page-header with %s untouched and filters at the top of the feed', (_, aside, kept) => {
    const { block, header } = setup(NOTES, { aside });
    expect(header.querySelector(kept)).toBeInTheDocument();
    expect(header).not.toHaveClass('page-header--field-notes');
    expect(within(header).queryByRole('group', { name: 'Filter by:' })).toBeNull();
    const group = within(block).getByRole('group', { name: 'Filter by:' });
    expect(group.parentElement).toHaveClass('field-notes__heading');
  });

  it('reserves authored note ids before generating fallback slugs', () => {
    // The newer note slugifies to the older note's authored id, and sorts first.
    const { block } = setup([
      row('2027-01-01', 'Research · Notes', '<h3 id="pricing">Older pricing note</h3>'),
      row('2027-03-01', 'Research · Notes', '<p>Pricing</p>'),
    ].join(''));
    expect(block.querySelector('#pricing h4')).toHaveTextContent('Older pricing note');
    expect(block.querySelector('#pricing-2 h4')).toHaveTextContent('Pricing');
  });

  it('filters notes, updates pressed state, heading and polite status without moving focus', () => {
    const { block, header } = setup();
    const research = within(header).getByRole('button', { name: 'Research' });
    research.focus();
    research.click();

    expect(research).toHaveAttribute('aria-pressed', 'true');
    expect(within(header).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    expect(visibleTitles(block)).toEqual(['How six working creatives price their work']);
    expect(block.querySelector('.field-notes__month')).not.toBeVisible();
    expect(within(block).getByRole('heading', { level: 2 })).toHaveTextContent('Latest Research notes');
    expect(within(block).getByRole('status')).toHaveTextContent('1 Research note shown.');
    expect(document.activeElement).toBe(research);
    expect(block.querySelector('.field-notes__item--first h4'))
      .toHaveTextContent('How six working creatives price their work');
  });

  it('shows an empty state when a filter has no notes', () => {
    const { block, header } = setup(row('2027-02-15', 'Playground · Update', '<h3>Only playground</h3>'));
    within(header).getByRole('button', { name: 'Research' }).click();
    expect(block.querySelector('.field-notes__empty')).toHaveTextContent('No Research notes yet. Check back soon.');
    expect(within(block).getByRole('status')).toHaveTextContent('0 Research notes shown.');
  });

  it('opens and focuses a deep-linked note, resetting a hiding filter', () => {
    window.history.replaceState(null, '', '/field-notes#pricing-yourself');
    const { block } = setup();
    const article = block.querySelector('#pricing-yourself');
    expect(article.querySelector('details').open).toBe(true);
    expect(document.activeElement).toBe(article.querySelector('h4'));

    document.querySelector('[data-kind="playground"]').click();
    expect(article.closest('li').hidden).toBe(true);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(article.closest('li').hidden).toBe(false);
  });

  it('reveals a filtered-out note when a link to the current fragment is clicked', () => {
    window.history.replaceState(null, '', '/field-notes#pricing-yourself');
    const { block } = setup();
    const article = block.querySelector('#pricing-yourself');
    article.querySelector('details').open = false;
    document.querySelector('[data-kind="playground"]').click();
    expect(article.closest('li').hidden).toBe(true);

    const link = document.createElement('a');
    link.href = '#pricing-yourself';
    document.querySelector('main').append(link);
    link.click();

    expect(article.closest('li').hidden).toBe(false);
    expect(document.querySelector('[data-kind="all"]')).toHaveAttribute('aria-pressed', 'true');
    expect(article.querySelector('details').open).toBe(true);
    expect(document.activeElement).toBe(article.querySelector('h4'));
  });

  it('ignores modified clicks on same-fragment links', () => {
    window.history.replaceState(null, '', '/field-notes#pricing-yourself');
    const { block } = setup();
    document.querySelector('[data-kind="playground"]').click();
    const link = document.createElement('a');
    link.href = '#pricing-yourself';
    document.querySelector('main').append(link);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
    expect(block.querySelector('#pricing-yourself').closest('li').hidden).toBe(true);
  });

  it('skips rows without a title and tolerates missing cells', () => {
    const { block } = setup(`
      <div><div><p>2027-01-01</p></div></div>
      <div><div></div><div></div><div><p>Undated note</p></div></div>
    `);
    expect(visibleTitles(block)).toEqual(['Undated note']);
    expect(within(block).getByRole('heading', { level: 3 })).toHaveTextContent('Earlier');
  });
});
