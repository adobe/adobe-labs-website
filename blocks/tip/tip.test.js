import { within } from '@testing-library/dom';
import decorate from './tip.js';

function createBlock(html, className = 'tip') {
  const block = document.createElement('div');
  block.className = className;
  block.innerHTML = html;
  document.body.append(block);
  return block;
}

/** Section markup as decorateSections leaves it: passage wrapper, then the block wrapper. */
function mountInSection(block, passageHtml = '<p>The relevant passage.</p>') {
  const section = document.createElement('div');
  section.className = 'section';
  section.innerHTML = `<div class="default-content-wrapper">${passageHtml}</div>`;
  const wrapper = document.createElement('div');
  wrapper.className = 'tip-wrapper';
  wrapper.append(block);
  section.append(wrapper);
  document.body.append(section);
  return section;
}

const TWO_ROWS = `
  <div><div><p>Show what to change and what to keep</p></div></div>
  <div><div><p>Pair your prompt with a sketch or screenshot.</p></div></div>
`;

describe('tip block', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders an aside named by its title, visible without interaction', () => {
    const block = createBlock(TWO_ROWS);
    decorate(block);

    const aside = within(block).getByRole('complementary', { name: 'Show what to change and what to keep' });
    expect(aside).toHaveClass('tip__aside');
    expect(within(aside).getByRole('heading', { level: 3 })).toHaveClass('tip__title');
    expect(aside.querySelector('.tip__body')).toHaveTextContent('Pair your prompt with a sketch or screenshot.');
    expect(aside).not.toHaveAttribute('aria-live');
    expect(block.querySelector('details, button')).toBeNull();
  });

  it('keeps an authored heading level and id', () => {
    const block = createBlock(`
      <div><div><h4 id="authored">Authored title</h4><p>Body copy.</p></div></div>
    `);
    decorate(block);

    const heading = within(block).getByRole('heading', { level: 4, name: 'Authored title' });
    expect(heading.id).toBe('authored');
    expect(block.querySelector('aside')).toHaveAttribute('aria-labelledby', 'authored');
  });

  it('treats a single row of copy as body, labelled "Tip"', () => {
    const block = createBlock('<div><div>Only a short note.</div></div>');
    decorate(block);

    expect(within(block).getByRole('complementary', { name: 'Tip' })).toBeInTheDocument();
    expect(within(block).queryByRole('heading')).toBeNull();
    expect(block.querySelector('.tip__body p')).toHaveTextContent('Only a short note.');
  });

  it('does not turn a linked first row into a title', () => {
    const block = createBlock(`
      <div><div><p><a href="/research/x">Read the study</a></p></div></div>
      <div><div><p>More context.</p></div></div>
    `);
    decorate(block);

    expect(within(block).queryByRole('heading')).toBeNull();
    expect(within(block).getByRole('link', { name: 'Read the study' })).toBeInTheDocument();
  });

  it('removes itself and its wrapper when nothing is authored', () => {
    const block = createBlock('<div><div>  </div></div><div></div>');
    const section = mountInSection(block);
    decorate(block);

    expect(section.querySelector('.tip, .tip-wrapper')).toBeNull();
    expect(section.children).toHaveLength(1);
  });

  it('rejoins the prose on both sides when an empty tip is removed', () => {
    const section = document.createElement('div');
    section.className = 'section';
    section.innerHTML = `
      <div class="default-content-wrapper"><p>Before the tip.</p></div>
      <div class="tip-wrapper"><div class="tip"><div><div></div></div></div></div>
      <div class="default-content-wrapper"><p>After the tip.</p></div>
    `;
    document.body.append(section);
    decorate(section.querySelector('.tip'));

    const wrappers = section.querySelectorAll(':scope > .default-content-wrapper');
    expect(wrappers).toHaveLength(1);
    expect([...wrappers[0].children].map((p) => p.textContent)).toEqual(['Before the tip.', 'After the tip.']);
    expect(section.children).toHaveLength(1);
  });

  it('gives the title an id that does not collide with the page', () => {
    document.body.innerHTML = '<h2 id="tip-title">Page heading</h2><p id="tip-title-2">Other</p>';
    const block = createBlock(TWO_ROWS);
    decorate(block);

    const { id } = block.querySelector('.tip__title');
    expect(['tip-title', 'tip-title-2']).not.toContain(id);
    expect(document.querySelectorAll(`#${id}`)).toHaveLength(1);
    expect(block.querySelector('aside')).toHaveAttribute('aria-labelledby', id);
  });

  it('gives each of several tips its own title id', () => {
    const first = createBlock(TWO_ROWS);
    const second = createBlock(TWO_ROWS);
    decorate(first);
    decorate(second);

    expect(first.querySelector('.tip__title').id).not.toBe(second.querySelector('.tip__title').id);
  });

  it('gives two tips in one detached fragment different ids', () => {
    const fragment = document.createElement('main');
    fragment.innerHTML = `<div class="tip">${TWO_ROWS}</div><div class="tip">${TWO_ROWS}</div>`;
    const [first, second] = fragment.querySelectorAll('.tip');
    decorate(first);
    decorate(second);

    const ids = [...fragment.querySelectorAll('.tip__title')].map((title) => title.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('keeps ids unique across separately loaded fragments', () => {
    const load = () => {
      const fragment = document.createElement('main');
      fragment.innerHTML = `<div class="tip">${TWO_ROWS}</div>`;
      decorate(fragment.querySelector('.tip'));
      return fragment.querySelector('.tip__title').id;
    };
    expect(load()).not.toBe(load());
  });

  it('replaces an authored title id that is already used elsewhere', () => {
    document.body.innerHTML = '<h2 id="shared">Section heading</h2>';
    const block = createBlock('<div><div><h3 id="shared">Tip title</h3><p>Body.</p></div></div>');
    decorate(block);

    const title = block.querySelector('.tip__title');
    expect(title.id).not.toBe('shared');
    expect(block.querySelector('aside')).toHaveAttribute('aria-labelledby', title.id);
  });
});
