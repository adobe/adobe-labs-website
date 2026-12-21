import { readFileSync } from 'fs';
import { join } from 'path';
import { within } from '@testing-library/dom';
import decorate from './grid-item.js';

jest.mock('../../scripts/aem.js', () => ({
  toClassName: (name) => (typeof name === 'string' ? name.toLowerCase() : ''),
  createOptimizedPicture: jest.fn(),
}));

function mount(variant, rows) {
  document.body.innerHTML = '';
  const section = document.createElement('div');
  section.className = 'section';
  const wrapper = document.createElement('div');
  wrapper.className = 'grid-item-wrapper';
  const block = document.createElement('div');
  block.className = `grid-item ${variant}`;
  rows.forEach((cells) => {
    const row = document.createElement('div');
    row.innerHTML = cells.map((html) => `<div>${html}</div>`).join('');
    block.append(row);
  });
  wrapper.append(block);
  section.append(wrapper);
  document.body.append(section);
  return block;
}

function stubMotion({ reduce = false, observer = true } = {}) {
  window.matchMedia = jest.fn().mockReturnValue({ matches: reduce });
  if (observer) {
    window.IntersectionObserver = jest.fn(function Observer(callback) {
      this.observe = (target) => callback([{ isIntersecting: true, target }]);
      this.unobserve = jest.fn();
    });
  } else {
    delete window.IntersectionObserver;
  }
}

beforeEach(() => stubMotion());

describe('grid-item coming-soon variant', () => {
  it('renders a heading and a list of upcoming questions with no action or artwork', async () => {
    const block = mount('coming-soon', [
      ['<h2>Coming soon</h2>'],
      ['Who gets credit when creatives work with AI?', '<p>The lines of <a href="/x">authorship</a> blur.</p><picture><img src="a.png" alt=""></picture>'],
      ['<h3>What will it take to start a creative career now?</h3>', 'Skills and credentials.'],
    ]);
    await decorate(block);
    const view = within(block);

    expect(view.getByRole('heading', { level: 2, name: 'Coming soon' })).toBeTruthy();
    const items = within(view.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByRole('heading', { level: 3, name: 'Who gets credit when creatives work with AI?' })).toBeTruthy();
    expect(items[0].textContent).toContain('The lines of authorship blur.');
    expect(block.querySelector('a, button, img, picture')).toBeNull();
  });

  it('hides the card and its empty section when there are no upcoming items', async () => {
    const block = mount('coming-soon', [['<h2>Coming soon</h2>']]);
    await decorate(block);
    expect(block.hidden).toBe(true);
    expect(block.parentElement.hidden).toBe(true);
    expect(block.closest('.section').hidden).toBe(true);
  });

  it('keeps the hidden empty section out of the layout despite the section flex rule', async () => {
    // jsdom cannot parse the nested sheet, so load just the top-level hidden rule from it.
    const css = readFileSync(join(__dirname, 'grid-item.css'), 'utf8');
    const hiddenRule = css.match(/^main > \.section\[hidden\][^{]*\{[^}]*\}/m)[0];
    const style = document.createElement('style');
    style.textContent = `main > .section { display: flex; }\n${hiddenRule}`;
    document.head.append(style);
    const block = mount('coming-soon', [['<h2>Coming soon</h2>']]);
    const main = document.createElement('main');
    main.append(block.closest('.section'));
    document.body.append(main);
    await decorate(block);
    expect(getComputedStyle(block.closest('.section')).display).toBe('none');
    style.remove();
  });

  it('defaults the heading to Coming soon when none is authored', async () => {
    const block = mount('coming-soon', [[''], ['Question', 'Answer']]);
    await decorate(block);
    expect(within(block).getByRole('heading', { level: 2, name: 'Coming soon' })).toBeTruthy();
  });
});

describe('grid-item research-next variant', () => {
  const rows = [
    ['<h2>What should we research next?</h2><p>Share which topics you would like to explore.</p><p class="button-wrapper"><a class="button" href="#vote-on-topics"><strong>Vote on topics</strong></a></p>'],
  ];

  it('renders its own heading, description, and a link to the voting list', async () => {
    const block = mount('research-next', rows);
    document.body.insertAdjacentHTML('beforeend', '<div id="vote-on-topics"></div>');
    await decorate(block);
    const view = within(block);

    expect(view.getByRole('heading', { level: 2, name: 'What should we research next?' })).toBeTruthy();
    expect(view.getByText('Share which topics you would like to explore.')).toBeTruthy();
    expect(block.querySelector('.grid-item__research-action').hidden).toBe(false);
    const links = view.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('#vote-on-topics');
    expect(links[0].textContent).toBe('Vote on topics');
  });

  it('moves focus to the voting list when the anchor is followed', async () => {
    const block = mount('research-next', rows);
    const target = document.createElement('div');
    target.id = 'vote-on-topics';
    document.body.append(target);
    await decorate(block);

    within(block).getByRole('link').click();
    await Promise.resolve();
    expect(target.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(target);
  });

  it('hides the CTA until its same-page target exists', async () => {
    const block = mount('research-next', rows);
    await decorate(block);
    const action = block.querySelector('.grid-item__research-action');
    expect(action.hidden).toBe(true);

    const vote = document.createElement('section');
    document.body.append(vote);
    vote.id = 'vote-on-topics';
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(action.hidden).toBe(false);
  });

  it('cancels the jump and hides the CTA when the target disappears before a click', async () => {
    const block = mount('research-next', rows);
    const target = document.createElement('div');
    target.id = 'vote-on-topics';
    document.body.append(target);
    await decorate(block);
    target.remove();

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    block.querySelector('a').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(block.querySelector('.grid-item__research-action').hidden).toBe(true);
  });

  it('renders the copy but hides the CTA when the fragment cannot be decoded', async () => {
    const block = mount('research-next', [['<h2>What should we research next?</h2><p>Share which topics you would like to explore.</p><p><a href="#vote%">Vote on topics</a></p>']]);
    await decorate(block);
    const view = within(block);
    expect(view.getByRole('heading', { level: 2, name: 'What should we research next?' })).toBeTruthy();
    expect(view.getByText('Share which topics you would like to explore.')).toBeTruthy();
    expect(block.querySelector('.grid-item__research-action').hidden).toBe(true);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    block.querySelector('a').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('hides the card when no safe link is authored', async () => {
    const block = mount('research-next', [['<h2>What should we research next?</h2><p><a href="javascript:alert(1)">Vote</a></p>']]);
    await decorate(block);
    expect(block.hidden).toBe(true);
    expect(block.parentElement.hidden).toBe(true);
  });

  it('promotes the first plain paragraph to the heading and keeps the default label', async () => {
    const block = mount('research-next', [['What should we research next?'], ['<p><a href="https://labs.adobe.com/research#vote"> </a></p>']]);
    await decorate(block);
    expect(within(block).getByRole('heading', { level: 2 }).textContent).toBe('What should we research next?');
    expect(within(block).getByRole('link').textContent).toBe('Vote on topics');
  });
});

describe('research card motion', () => {
  it('arms the reveal only when motion is allowed', async () => {
    const block = mount('coming-soon', [['Coming soon'], ['Q', 'A']]);
    await decorate(block);
    expect(block.classList.contains('grid-item--reveal')).toBe(true);
    expect(block.classList.contains('is-revealed')).toBe(true);

    stubMotion({ reduce: true });
    const still = mount('coming-soon', [['Coming soon'], ['Q', 'A']]);
    await decorate(still);
    expect(still.classList.contains('grid-item--reveal')).toBe(false);

    stubMotion({ observer: false });
    const legacy = mount('coming-soon', [['Coming soon'], ['Q', 'A']]);
    await decorate(legacy);
    expect(legacy.classList.contains('grid-item--reveal')).toBe(false);
  });

  it('leaves an already-decorated card untouched', async () => {
    const block = mount('coming-soon', [['Coming soon'], ['Q', 'A']]);
    await decorate(block);
    const html = block.innerHTML;
    await decorate(block);
    expect(block.innerHTML).toBe(html);
  });
});
