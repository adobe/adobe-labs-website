import initHighlight, {
  MAX_CHARS, COPY, SHARE_CARD_EVENT, SHARE_CARD_READY_EVENT,
  buildKeyboardPassages, charCount, fragmentUrl, getPassageBlocks, readPassage,
} from './highlight.js';

const SHORT = 'Generative tools change how people draft. They also change how people edit.';
const LONG = 'word '.repeat(80).trim();

function setMeta(name, content) {
  const meta = document.createElement('meta');
  meta.name = name;
  meta.content = content;
  document.head.append(meta);
}

function buildPage({ highlight = 'on', template = 'article', endpoint = 'https://api.example.com/react' } = {}) {
  document.head.innerHTML = '';
  if (template) setMeta('template', template);
  if (highlight) setMeta('labs-highlight', highlight);
  if (endpoint) setMeta('labs-highlight-endpoint', endpoint);
  document.body.innerHTML = `
    <header><nav><a href="/">Labs</a></nav></header>
    <main>
      <div class="section article-meta-section"><div class="default-content-wrapper"><p id="meta">By Labs</p></div></div>
      <div class="section">
        <div class="default-content-wrapper">
          <p id="one">${SHORT}</p>
          <p id="two">Second paragraph with <code id="code">inline code</code> inside.</p>
          <ul><li id="item">A list item worth quoting.</li></ul>
          <p id="long">${LONG}</p>
          <pre id="pre">const x = 1;</pre>
          <figure class="blockquote-figure"><blockquote id="quote">A quoted line.</blockquote><figcaption id="cap">Someone</figcaption></figure>
        </div>
      </div>
    </main>`;
}

function select(startNode, startOffset, endNode, endOffset) {
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return range;
}

const text = (id) => document.getElementById(id).firstChild;
const key = (target, k, opts = {}) => target.dispatchEvent(new KeyboardEvent('keydown', {
  key: k, bubbles: true, cancelable: true, ...opts,
}));
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const jsonOk = () => ({
  ok: true,
  status: 200,
  redirected: false,
  headers: { get: () => 'application/json' },
  json: () => Promise.resolve({ ok: true }),
});

let controller;

beforeEach(() => {
  buildPage();
  delete window.labs;
});

afterEach(() => {
  controller?.destroy();
  controller = null;
  window.getSelection().removeAllRanges();
  jest.restoreAllMocks();
  delete global.fetch;
});

describe('helpers', () => {
  test('charCount counts code points', () => {
    expect(charCount('🤯ab')).toBe(3);
  });

  test('fragmentUrl shortens long passages to first and last four words', () => {
    expect(fragmentUrl('one two three four five six seven eight nine', 'https://x.test/a#top'))
      .toBe('https://x.test/a#:~:text=one%20two%20three%20four,six%20seven%20eight%20nine');
    expect(fragmentUrl('state-of-the-art', 'https://x.test/a'))
      .toBe('https://x.test/a#:~:text=state%2Dof%2Dthe%2Dart');
  });

  test('fragmentUrl uses start,end terms for a short passage across blocks', () => {
    const range = document.createRange();
    range.setStart(text('two'), 7);
    range.setEnd(text('item'), 6);
    const passage = readPassage(range, document.querySelector('main'));
    expect(passage.parts).toEqual(['paragraph with inside.', 'A list']);
    expect(fragmentUrl(passage, 'https://x.test/a'))
      .toBe('https://x.test/a#:~:text=paragraph%20with%20inside.,A%20list');
  });

  test('passage blocks skip the article meta section', () => {
    const ids = getPassageBlocks(document.querySelector('main')).map((b) => b.id);
    expect(ids).toEqual(['one', 'two', 'item', 'long', 'quote']);
  });

  test('readPassage drops non-article text between two passages', () => {
    const range = document.createRange();
    range.setStart(text('two'), 0);
    range.setEnd(text('item'), 6);
    const passage = readPassage(range, document.querySelector('main'));
    expect(passage.text).toBe('Second paragraph with inside. A list');
    expect(passage.block.id).toBe('two');
  });

  test('readPassage keeps whitespace-only nodes between words', () => {
    const main = document.querySelector('main');
    const p = document.getElementById('one');
    p.innerHTML = 'Adobe <em>Labs</em> research';
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.lastChild, 9);
    expect(readPassage(range, main).text).toBe('Adobe Labs research');
    p.innerHTML = '<em>Adobe</em> <strong>Labs</strong> research';
    range.setStart(p.firstChild.firstChild, 0);
    range.setEnd(p.lastChild, 9);
    const passage = readPassage(range, main);
    expect(passage.text).toBe('Adobe Labs research');
    expect(fragmentUrl(passage, 'https://x.test/a'))
      .toBe('https://x.test/a#:~:text=Adobe%20Labs%20research');
  });

  test('readPassage rejects selections that start or end outside the article body', () => {
    const main = document.querySelector('main');
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('cap'));
    expect(readPassage(range, main)).toBeNull();
    range.setStart(text('quote'), 0);
    range.setEnd(text('cap'), 4);
    expect(readPassage(range, main)).toBeNull();
    range.selectNodeContents(document.getElementById('code'));
    expect(readPassage(range, main)).toBeNull();
  });

  test('keyboard passages are sentences of at most 280 characters', () => {
    const passages = buildKeyboardPassages(getPassageBlocks(document.querySelector('main')));
    const texts = passages.map(({ range }) => range.toString());
    expect(texts.slice(0, 2)).toEqual([
      'Generative tools change how people draft.',
      'They also change how people edit.',
    ]);
    passages.forEach(({ range }) => {
      expect(charCount(range.toString())).toBeLessThanOrEqual(MAX_CHARS);
    });
  });
});

describe('initHighlight', () => {
  test('does nothing unless the article opts in', () => {
    buildPage({ highlight: '' });
    expect(initHighlight()).toBeNull();
    buildPage({ template: 'default' });
    expect(initHighlight()).toBeNull();
    expect(document.querySelector('.highlight-toolbar')).toBeNull();
  });

  test('shows the toolbar for a valid selection and hides it when cleared', () => {
    controller = initHighlight();
    const { toolbar } = controller;
    expect(toolbar).toHaveAttribute('role', 'toolbar');
    select(text('one'), 0, text('one'), 20);
    controller.update();
    expect(toolbar).toBeVisible();
    expect(toolbar).toHaveAccessibleName(COPY.toolbar);
    expect(toolbar.querySelectorAll('[data-reaction]')).toHaveLength(5);
    expect(toolbar.querySelector('[aria-label="Mind blown"]')).not.toBeNull();
    window.getSelection().removeAllRanges();
    controller.update();
    expect(toolbar).not.toBeVisible();
  });

  test('ignores selections in code and captions', () => {
    controller = initHighlight();
    select(text('pre'), 0, text('pre'), 5);
    controller.update();
    expect(controller.toolbar).not.toBeVisible();
    select(text('cap'), 0, text('cap'), 4);
    controller.update();
    expect(controller.toolbar).not.toBeVisible();
  });

  test('rejects selections over 280 characters with a next step, once', () => {
    controller = initHighlight();
    select(text('long'), 0, text('long'), LONG.length);
    controller.update();
    expect(controller.toolbar).not.toBeVisible();
    expect(controller.status).toHaveTextContent(COPY.tooLong);
    controller.status.textContent = '';
    controller.update();
    expect(controller.status).toHaveTextContent('');
  });

  test.each(['', 'TBD', 'off', '/api/react'])('renders no reactions and sends nothing for endpoint %p', (endpoint) => {
    global.fetch = jest.fn();
    buildPage({ endpoint });
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    expect(controller.toolbar.querySelector('[data-reaction]')).toBeNull();
    expect(controller.toolbar.querySelector('[data-action="copy-link"]')).toBeVisible();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('mounts the keyboard entry outside the article prose', () => {
    controller = initHighlight();
    const main = document.querySelector('main');
    expect(main.contains(controller.entry)).toBe(false);
    expect(main.previousElementSibling).toBe(controller.entry);
    expect(document.getElementById('one').matches(':first-child')).toBe(true);
  });

  test('ignores a reaction that completes after the reader moved on', async () => {
    let resolve;
    global.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    const button = controller.toolbar.querySelector('[data-reaction="love-it"]');
    button.click();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    select(text('item'), 0, text('item'), 6);
    controller.update();
    expect(button).not.toHaveAttribute('aria-disabled');
    controller.status.textContent = '';
    resolve(jsonOk());
    await flush();
    await flush();
    expect(controller.toolbar).toBeVisible();
    expect(window.getSelection().toString()).toBe('A list');
    expect(controller.status).toHaveTextContent('');
  });

  test('a selection change retires a pending reaction before the redraw', async () => {
    let resolve;
    global.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    controller.toolbar.querySelector('[data-reaction="love-it"]').click();
    select(text('item'), 0, text('item'), 6);
    document.dispatchEvent(new Event('selectionchange'));
    controller.status.textContent = '';
    resolve(jsonOk());
    await flush();
    await flush();
    expect(window.getSelection().toString()).toBe('A list');
    expect(controller.status).toHaveTextContent('');
  });

  test('ignores a copy that completes after the toolbar was dismissed', async () => {
    let reject;
    const writeText = jest.fn(() => new Promise((_, r) => { reject = r; }));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    controller.toolbar.querySelector('[data-action="copy-link"]').click();
    key(document.body, 'Escape');
    controller.status.textContent = '';
    reject(new Error('late'));
    await flush();
    expect(controller.status).toHaveTextContent('');
  });

  test('sends a reaction and announces it', async () => {
    global.fetch = jest.fn().mockResolvedValue(jsonOk());
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    controller.toolbar.querySelector('[data-reaction="mind-blown"]').click();
    await flush();
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.example.com/react');
    expect(JSON.parse(init.body)).toMatchObject({ reaction: 'mind-blown', passage: 'Generative tools' });
    expect(controller.toolbar).not.toBeVisible();
    expect(controller.status).toHaveTextContent(COPY.reacted('Mind blown'));
  });

  test('keeps the toolbar and selection when a reaction fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    const button = controller.toolbar.querySelector('[data-reaction="love-it"]');
    button.click();
    await flush();
    expect(controller.toolbar).toBeVisible();
    expect(controller.status).toHaveTextContent(COPY.reactError);
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(window.getSelection().toString()).toBe('Generative tools');
  });

  test('copies a text fragment link', async () => {
    const writeText = jest.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    controller.toolbar.querySelector('[data-action="copy-link"]').click();
    await flush();
    expect(writeText.mock.calls[0][0]).toMatch(/#:~:text=Generative%20tools$/);
    expect(controller.status).toHaveTextContent(COPY.copied);
  });

  test('reports a copy failure and keeps the toolbar', async () => {
    const writeText = jest.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    controller = initHighlight();
    select(text('one'), 0, text('one'), 16);
    controller.update();
    controller.toolbar.querySelector('[data-action="copy-link"]').click();
    await flush();
    expect(controller.toolbar).toBeVisible();
    expect(controller.status).toHaveTextContent(COPY.copyError);
  });

  describe('quote card contract', () => {
    test('is hidden until a social card feature is present', () => {
      controller = initHighlight();
      select(text('one'), 0, text('one'), 16);
      controller.update();
      const card = controller.toolbar.querySelector('[data-action="quote-card"]');
      expect(card).not.toBeVisible();
      document.dispatchEvent(new CustomEvent(SHARE_CARD_READY_EVENT));
      expect(card).toBeVisible();
    });

    test('dispatches labs:share-card with the passage', () => {
      window.labs = { socialCard: {} };
      controller = initHighlight();
      const listener = jest.fn((event) => event.preventDefault());
      document.addEventListener(SHARE_CARD_EVENT, listener);
      document.title = 'Article title';
      select(text('one'), 0, text('one'), 16);
      controller.update();
      controller.toolbar.querySelector('[data-action="quote-card"]').click();
      document.removeEventListener(SHARE_CARD_EVENT, listener);
      const { detail } = listener.mock.calls[0][0];
      expect(detail).toMatchObject({ text: 'Generative tools', title: 'Article title', url: window.location.href.split('#')[0] });
      expect(typeof detail.restoreSelection).toBe('function');
      expect(controller.toolbar).not.toBeVisible();
    });

    test('falls back to window.labs.socialCard.open when no listener claims it', () => {
      const open = jest.fn();
      window.labs = { socialCard: { open } };
      controller = initHighlight();
      select(text('one'), 0, text('one'), 16);
      controller.update();
      controller.toolbar.querySelector('[data-action="quote-card"]').click();
      expect(open).toHaveBeenCalledWith(expect.objectContaining({ text: 'Generative tools' }));
    });
  });

  describe('keyboard', () => {
    test('Tab moves into the toolbar, arrows rove and Escape restores the passage', () => {
      controller = initHighlight();
      const range = select(text('one'), 0, text('one'), 16);
      controller.update();
      const buttons = [...controller.toolbar.querySelectorAll('button')].filter((b) => !b.hidden);
      expect(key(document.body, 'Tab')).toBe(false);
      expect(document.activeElement).toBe(buttons[0]);
      key(buttons[0], 'ArrowRight');
      expect(document.activeElement).toBe(buttons[1]);
      expect(buttons[1].tabIndex).toBe(0);
      key(buttons[1], 'ArrowLeft');
      key(buttons[0], 'ArrowLeft');
      expect(document.activeElement).toBe(buttons.at(-1));
      key(document.activeElement, 'Escape');
      expect(controller.toolbar).not.toBeVisible();
      expect(document.activeElement).toBe(document.getElementById('one'));
      expect(window.getSelection().toString()).toBe(range.toString());
      controller.update();
      expect(controller.toolbar).not.toBeVisible();
      key(document.activeElement, 'Enter');
      expect(controller.toolbar).toBeVisible();
      expect(controller.toolbar.contains(document.activeElement)).toBe(true);
    });

    test('the entry button steps through sentences and opens the toolbar', () => {
      controller = initHighlight();
      const { entry } = controller;
      expect(entry).toHaveTextContent(COPY.entry);
      entry.focus();
      entry.click();
      const first = document.getElementById('one');
      expect(document.activeElement).toBe(first);
      expect(window.getSelection().toString()).toBe('Generative tools change how people draft.');
      expect(controller.toolbar).toBeVisible();
      key(first, 'ArrowDown');
      expect(window.getSelection().toString()).toBe('They also change how people edit.');
      key(first, 'Enter');
      expect(controller.toolbar.contains(document.activeElement)).toBe(true);
      key(document.activeElement, 'Escape');
      expect(document.activeElement).toBe(first);
      key(first, 'Enter');
      expect(controller.toolbar.contains(document.activeElement)).toBe(true);
      key(document.activeElement, 'Escape');
      key(first, 'Escape');
      expect(document.activeElement).toBe(entry);
      expect(controller.toolbar).not.toBeVisible();
    });
  });
});
