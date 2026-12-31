import decorate from './grid-line-content.js';

function createBlock(rows) {
  const block = document.createElement('div');
  rows.forEach((cells) => {
    const row = document.createElement('div');
    cells.forEach((html) => {
      const cell = document.createElement('div');
      cell.innerHTML = html;
      row.append(cell);
    });
    block.append(row);
  });
  return block;
}

describe('grid-line-content block', () => {
  it('wraps the authored cell content in a single text wrapper', () => {
    const block = createBlock([['<p>A closing statement</p>']]);

    decorate(block);

    expect(block.children).toHaveLength(1);
    const text = block.firstElementChild;
    expect(text).toHaveClass('grid-line-content__text');
    expect(text.querySelector('p')).toHaveTextContent('A closing statement');
  });

  it('flattens multiple rows and cells into the same wrapper', () => {
    const block = createBlock([
      ['<p>First</p>'],
      ['<p>Second</p>', '<p>Third</p>'],
    ]);

    decorate(block);

    expect(block.children).toHaveLength(1);
    const text = block.firstElementChild;
    const paragraphs = text.querySelectorAll('p');
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[0]).toHaveTextContent('First');
    expect(paragraphs[1]).toHaveTextContent('Second');
    expect(paragraphs[2]).toHaveTextContent('Third');
  });

  it('preserves headings alongside paragraphs when authored', () => {
    const block = createBlock([['<h2>Statement</h2><p>Attribution</p>']]);

    decorate(block);

    const text = block.firstElementChild;
    expect(text.querySelector('h2')).toHaveTextContent('Statement');
    expect(text.querySelector('p')).toHaveTextContent('Attribution');
  });
});

describe('grid-line-content reveal', () => {
  let observers;
  let reducedMotion;

  beforeEach(() => {
    observers = [];
    reducedMotion = false;
    window.matchMedia = jest.fn((query) => ({
      matches: query.includes('reduce') ? reducedMotion : false,
      media: query,
    }));
    global.IntersectionObserver = jest.fn(function MockIntersectionObserver(callback) {
      this.callback = callback;
      this.observe = jest.fn();
      this.disconnect = jest.fn();
      observers.push(this);
    });
  });

  afterEach(() => {
    delete window.matchMedia;
    delete global.IntersectionObserver;
  });

  it('splits the statement into words and keeps the full text for screen readers', () => {
    const block = createBlock([['<p>Make  the <em>future</em> now</p>']]);

    decorate(block);

    const p = block.querySelector('p');
    expect(block).toHaveClass('grid-line-content--reveal');
    expect(p.querySelector('.visually-hidden')).toHaveTextContent('Make the future now');
    const visual = p.querySelector('[aria-hidden="true"]');
    const words = [...visual.querySelectorAll('.grid-line-content__word')];
    expect(words.map((w) => w.textContent)).toEqual(['Make', 'the', 'future', 'now']);
    expect(words.map((w) => w.style.getPropertyValue('--word-index'))).toEqual(['0', '1', '2', '3']);
    expect(visual.querySelector('em .grid-line-content__word')).toHaveTextContent('future');
    expect(visual.textContent).toBe('Make  the future now');
  });

  it('only splits headings when the author added one', () => {
    const block = createBlock([['<h2>Statement here</h2><p>Attribution</p>']]);

    decorate(block);

    expect(block.querySelectorAll('h2 .grid-line-content__word')).toHaveLength(2);
    expect(block.querySelector('p .grid-line-content__word')).toBeNull();
  });

  it('continues the word index across statements', () => {
    const block = createBlock([['<p>One two</p>'], ['<p>Three</p>']]);

    decorate(block);

    const last = [...block.querySelectorAll('.grid-line-content__word')].pop();
    expect(last.style.getPropertyValue('--word-index')).toBe('2');
  });

  it('reveals once when the text scrolls into view', () => {
    const block = createBlock([['<p>Hello world</p>']]);

    decorate(block);

    const [observer] = observers;
    expect(observer.observe).toHaveBeenCalledWith(block.firstElementChild);
    observer.callback([{ isIntersecting: false }]);
    expect(block).not.toHaveClass('grid-line-content--revealed');
    observer.callback([{ isIntersecting: true }]);
    expect(block).toHaveClass('grid-line-content--revealed');
    expect(observer.disconnect).toHaveBeenCalled();
  });

  it('groups words by rendered line when revealing', () => {
    const block = createBlock([['<p>One two three</p>'], ['<p>Four</p>']]);

    decorate(block);

    const words = [...block.querySelectorAll('.grid-line-content__word')];
    const tops = [0, 2, 40, 120];
    words.forEach((word, i) => {
      word.getBoundingClientRect = () => ({ top: tops[i], height: 32 });
    });
    observers[0].callback([{ isIntersecting: true }]);

    expect(words.map((w) => w.style.getPropertyValue('--line-index'))).toEqual(['0', '0', '1', '2']);
  });

  it('leaves statements with links untouched', () => {
    const block = createBlock([['<p>Read <a href="/x">more</a></p>']]);

    decorate(block);

    expect(block.querySelector('.grid-line-content__word')).toBeNull();
    expect(block).not.toHaveClass('grid-line-content--reveal');
    expect(observers).toHaveLength(0);
  });

  it('skips the reveal under reduced motion', () => {
    reducedMotion = true;
    const block = createBlock([['<p>Hello world</p>']]);

    decorate(block);

    expect(block.querySelector('.grid-line-content__word')).toBeNull();
    expect(block).not.toHaveClass('grid-line-content--reveal');
    expect(observers).toHaveLength(0);
  });
});
