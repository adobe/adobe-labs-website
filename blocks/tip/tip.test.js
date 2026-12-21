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

  describe('margin variant', () => {
    it('pairs the tip with the passage before it', () => {
      const block = createBlock(TWO_ROWS, 'tip margin');
      const section = mountInSection(block, '<h2>Heading</h2><p>The relevant passage.</p>');
      decorate(block);

      const group = section.querySelector('.default-content-wrapper > .tip__group');
      expect(group).not.toBeNull();
      expect(group.firstElementChild).toHaveTextContent('The relevant passage.');
      expect(group.lastElementChild).toBe(block);
      expect(block).toHaveClass('margin');
      expect(section.querySelector('.tip-wrapper')).toBeNull();
    });

    it('falls back to inline when no passage precedes it', () => {
      const block = createBlock(TWO_ROWS, 'tip margin');
      const section = document.createElement('div');
      const wrapper = document.createElement('div');
      wrapper.className = 'tip-wrapper';
      wrapper.append(block);
      section.append(wrapper);
      document.body.append(section);
      decorate(block);

      expect(block).not.toHaveClass('margin');
      expect(block.parentElement).toBe(wrapper);
    });

    it('falls back to inline when the previous element is a heading', () => {
      const block = createBlock(TWO_ROWS, 'tip margin');
      const section = mountInSection(block, '<h2>Heading only</h2>');
      decorate(block);

      expect(block).not.toHaveClass('margin');
      expect(section.querySelector('.tip__group')).toBeNull();
    });
  });
});
