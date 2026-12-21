import init, {
  COPY, SHARE_CARD_EVENT, SHARE_CARD_READY_EVENT, SOCIAL_CARD_READY_EVENT, TIMEOUTS,
  buildAltText, buildCaption, clearLockupCache, fileName, layoutPullQuote, wrapLines,
} from './social-card.js';

const QUOTE = 'Generative tools change how people draft. They also change how people edit.';

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
};
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const button = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const key = (k, opts = {}) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
  key: k, bubbles: true, cancelable: true, ...opts,
}));

/* Each character is half the font size wide. */
function fakeContext() {
  const ctx = {
    font: '10px sans-serif',
    letterSpacing: '0px',
    measureText(t) {
      const size = Number(/(\d+)px/.exec(this.font)[1]);
      return { width: t.length * size * 0.5 };
    },
  };
  ['clearRect', 'fillRect', 'fillText', 'drawImage'].forEach((name) => { ctx[name] = jest.fn(); });
  return ctx;
}

function setMeta(name, content) {
  const meta = document.createElement('meta');
  meta.name = name;
  meta.content = content;
  document.head.append(meta);
}

let destroy;
let toBlobResult;

beforeEach(() => {
  document.head.innerHTML = '';
  document.title = 'Sample research article';
  setMeta('description', 'Labs studies how creative tools shape work.');
  document.body.innerHTML = '<main><p id="passage" tabindex="-1">Passage</p><button id="share">Share</button></main>';
  delete window.labs;
  clearLockupCache();
  toBlobResult = new Blob(['png'], { type: 'image/png' });
  HTMLCanvasElement.prototype.getContext = jest.fn(() => fakeContext());
  HTMLCanvasElement.prototype.toBlob = jest.fn((cb) => { cb(toBlobResult); });
  HTMLImageElement.prototype.decode = jest.fn(() => Promise.resolve());
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('<svg fill="currentColor"></svg>') }));
  URL.createObjectURL = jest.fn(() => 'blob:card');
  URL.revokeObjectURL = jest.fn();
  delete navigator.share;
  delete navigator.canShare;
});

afterEach(() => {
  destroy?.();
  destroy = undefined;
});

describe('pure helpers', () => {
  test('wrapLines never splits words and reports words that cannot fit', () => {
    const ctx = fakeContext();
    ctx.font = '700 10px x';
    expect(wrapLines(ctx, 'aaa bbb ccc', 30)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(wrapLines(ctx, 'aaa bbb', 35)).toEqual(['aaa bbb']);
    expect(wrapLines(ctx, 'aaaaaaaaaa', 40)).toBeNull();
  });

  test('pull quote shrinks to fit and fails for text that cannot fit at 40px', () => {
    const ctx = fakeContext();
    const fits = layoutPullQuote(ctx, { text: 'word '.repeat(60), title: 'T' });
    expect(fits.ok).toBe(true);
    expect(fits.quote.size).toBeLessThan(68);
    expect(layoutPullQuote(ctx, { text: 'word '.repeat(400), title: 'T' }).ok).toBe(false);
  });

  test('caption and alt text follow the prototype formats', () => {
    const alt = buildAltText({
      mode: 'quote', text: 'Hi', title: 'T', author: 'Ada', color: 'black',
    });
    expect(alt).toBe('Pull-quote card. Large text reads: “Hi”. Byline: Ada. Source: T. Background: black. Footer: Adobe Labs wordmark and labs.adobe.com.');
    expect(buildCaption({
      mode: 'quote', text: 'Hi', title: 'T', url: 'https://x/y', alt: 'A',
    })).toBe('“Hi”\n\nT · Adobe Labs\nhttps://x/y\n\nAlt text: A');
    expect(buildCaption({
      mode: 'statement', text: 'Hi', title: 'T', url: 'u', alt: 'A',
    })).toMatch(/^Hi\n/);
    expect(fileName({ title: 'Café Study: Part 2!', mode: 'quote', color: 'white' }))
      .toBe('adobe-labs-cafe-study-part-2-quote-white.png');
  });
});

describe('contract with highlight (06)', () => {
  test('merges into window.labs and announces readiness', () => {
    window.labs = { other: 1 };
    const ready = jest.fn();
    document.addEventListener(SHARE_CARD_READY_EVENT, ready);
    destroy = init();
    expect(window.labs.other).toBe(1);
    expect(typeof window.labs.socialCard.open).toBe('function');
    expect(ready).toHaveBeenCalledTimes(1);
    expect(init()).toBe(destroy);
    document.removeEventListener(SHARE_CARD_READY_EVENT, ready);
  });

  test('cancels labs:share-card and opens the quote card once', () => {
    destroy = init();
    const spy = jest.spyOn(window.labs.socialCard, 'open');
    const event = new CustomEvent(SHARE_CARD_EVENT, {
      cancelable: true, detail: { text: QUOTE, url: 'https://labs.adobe.com/a', title: 'Article' },
    });
    expect(document.dispatchEvent(event)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    const dialog = document.querySelector('dialog.social-card');
    expect(dialog.querySelector('h2').textContent).toBe(COPY.quoteTitle);
    expect(dialog.querySelector('blockquote').textContent).toBe(`“${QUOTE}”`);
    expect(dialog.querySelector('figcaption a').textContent).toBe('Article');
  });

  test('leaves an already-cancelled event alone', () => {
    destroy = init();
    const cancel = (e) => e.preventDefault();
    document.addEventListener(SHARE_CARD_EVENT, cancel, { capture: true, once: true });
    const detail = { text: QUOTE };
    document.dispatchEvent(new CustomEvent(SHARE_CARD_EVENT, { cancelable: true, detail }));
    expect(document.querySelector('dialog.social-card')).toBeNull();
  });

  test('announces labs:social-card-ready with a reusable open/close API for 04 Share', () => {
    const ready = jest.fn();
    const onWindow = jest.fn();
    const shareCardReady = jest.fn();
    document.addEventListener(SOCIAL_CARD_READY_EVENT, ready);
    window.addEventListener(SOCIAL_CARD_READY_EVENT, onWindow);
    document.addEventListener(SHARE_CARD_READY_EVENT, shareCardReady);
    destroy = init();
    expect(ready).toHaveBeenCalledTimes(1);
    const event = ready.mock.calls[0][0];
    // Dispatched on document and not bubbling, so 04 must listen on document.
    expect(event.target).toBe(document);
    expect(event.bubbles).toBe(false);
    expect(onWindow).not.toHaveBeenCalled();
    // The raw API is the detail, not a wrapper.
    const api = event.detail;
    expect(api).toBe(window.labs.socialCard);
    expect(Object.keys(api).sort()).toEqual(['close', 'open']);
    // 06's ready event and labs:share-card path still work on their own.
    expect(shareCardReady).toHaveBeenCalledTimes(1);
    expect(document.dispatchEvent(new CustomEvent(SHARE_CARD_EVENT, {
      cancelable: true, detail: { text: QUOTE },
    }))).toBe(false);
    expect(document.querySelector('dialog.social-card h2').textContent).toBe(COPY.quoteTitle);
    window.removeEventListener(SOCIAL_CARD_READY_EVENT, onWindow);
    document.removeEventListener(SHARE_CARD_READY_EVENT, shareCardReady);
    api.close();
    api.open({ returnTo: document.getElementById('share') });
    api.open({});
    expect(document.querySelectorAll('dialog.social-card')).toHaveLength(1);
    api.close();
    api.close();
    expect(document.querySelector('dialog.social-card')).toBeNull();
    expect(document.activeElement).toBe(document.getElementById('share'));
    destroy();
    destroy = init();
    expect(ready).toHaveBeenCalledTimes(2);
    document.removeEventListener(SOCIAL_CARD_READY_EVENT, ready);
  });

  test('renders text as text, never markup', () => {
    destroy = init();
    window.labs.socialCard.open({ text: '<img src=x onerror=alert(1)>', title: '<b>T</b>' });
    const dialog = document.querySelector('dialog.social-card');
    expect(dialog.querySelector('img')).toBeNull();
    expect(dialog.querySelector('b')).toBeNull();
    expect(dialog.querySelector('figcaption a').textContent).toBe('<b>T</b>');
  });
});

describe('dialog', () => {
  test('closing restores focus and the selection', () => {
    destroy = init();
    const passage = document.getElementById('passage');
    passage.focus();
    const restoreSelection = jest.fn();
    window.labs.socialCard.open({ text: QUOTE, restoreSelection });
    const close = document.querySelector('.social-card__close');
    expect(document.activeElement).toBe(close);
    expect(close.getAttribute('aria-label')).toBe(COPY.closeQuote);
    close.click();
    expect(document.querySelector('dialog.social-card')).toBeNull();
    expect(document.activeElement).toBe(passage);
    expect(restoreSelection).toHaveBeenCalledTimes(1);
  });

  test('Escape closes and returns focus to returnTo', () => {
    destroy = init();
    const share = document.getElementById('share');
    window.labs.socialCard.open({ returnTo: share });
    key('Escape');
    expect(document.querySelector('dialog.social-card')).toBeNull();
    expect(document.activeElement).toBe(share);
  });

  test('Tab wraps inside the dialog', async () => {
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    const dialog = document.querySelector('dialog.social-card');
    const copy = [...dialog.querySelectorAll('button')].find((b) => b.textContent === COPY.copy);
    copy.focus();
    key('Tab');
    expect(document.activeElement).toBe(dialog.querySelector('.social-card__close'));
    key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(copy);
  });

  test('statement mode uses the page description when there is no selection', async () => {
    destroy = init();
    window.labs.socialCard.open({});
    await flush();
    const dialog = document.querySelector('dialog.social-card');
    expect(dialog.querySelector('h2').textContent).toBe(COPY.statementTitle);
    expect(dialog.querySelector('blockquote').textContent).toBe('Labs studies how creative tools shape work.');
    expect(dialog.querySelector('canvas').getAttribute('aria-label')).toMatch(/^Social card for Sample research article\./);
  });
});

describe('rendering and export', () => {
  test('a successful render exposes the PNG and the alt text', async () => {
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE, title: 'Article' });
    const status = document.querySelector('.social-card__status');
    expect(status.textContent).toBe(COPY.preparing);
    await flush();
    const save = document.querySelector('.social-card__button--primary');
    const canvas = document.querySelector('canvas');
    expect(status.textContent).toBe('');
    expect(save.hidden).toBe(false);
    expect(save.getAttribute('download')).toBe('adobe-labs-article-quote-black.png');
    expect(canvas.hidden).toBe(false);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toContain('Background: black.');
    expect(document.querySelector('blockquote').getAttribute('aria-hidden')).toBe('true');
    expect(global.fetch).toHaveBeenCalledWith('/blocks/header/img/logo.svg', expect.anything());
  });

  test('changing color re-renders and revokes the old image', async () => {
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE, title: 'Article' });
    await flush();
    const white = document.querySelector('[data-color="white"]');
    white.click();
    expect(white.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-color="black"]').getAttribute('aria-pressed')).toBe('false');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:card');
    await flush();
    expect(document.querySelector('.social-card__button--primary').getAttribute('download'))
      .toBe('adobe-labs-article-quote-white.png');
    expect(document.querySelector('canvas').getAttribute('aria-label')).toContain('Background: white.');
  });

  test('a canvas failure keeps the caption path open', async () => {
    toBlobResult = null;
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    expect(document.querySelector('.social-card__status').textContent).toBe(COPY.renderError);
    expect(document.querySelector('.social-card__button--primary').hidden).toBe(true);
    expect(document.querySelector('canvas').hidden).toBe(true);
    expect(document.querySelector('blockquote').hidden).toBe(false);
  });

  test('a lockup failure is recoverable, never retyped', async () => {
    global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 404 }));
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    expect(document.querySelector('.social-card__status').textContent).toBe(COPY.renderError);
  });

  describe('slow assets', () => {
    const saved = { ...TIMEOUTS };
    afterEach(() => {
      Object.assign(TIMEOUTS, saved);
      delete document.fonts;
    });

    test('a stalled lockup fetch times out, clears busy, and retry refetches', async () => {
      TIMEOUTS.lockup = 20;
      global.fetch = jest.fn(() => new Promise(() => {}));
      destroy = init();
      window.labs.socialCard.open({ text: QUOTE });
      const dialog = document.querySelector('dialog.social-card');
      expect(dialog.getAttribute('aria-busy')).toBe('true');
      await wait(40);
      await flush();
      expect(dialog.hasAttribute('aria-busy')).toBe(false);
      expect(document.querySelector('.social-card__status').textContent).toBe(COPY.renderError);
      const retry = button(COPY.retry);
      expect(retry.hidden).toBe(false);

      global.fetch = jest.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('<svg></svg>') }));
      retry.focus();
      retry.click();
      expect(retry.hidden).toBe(true);
      expect(document.activeElement).toBe(button(COPY.copy));
      await flush();
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.social-card__button--primary').hidden).toBe(false);
      expect(document.querySelector('.social-card__status').textContent).toBe('');
    });

    test('stalled font readiness times out into the same recovery', async () => {
      TIMEOUTS.fonts = 20;
      Object.defineProperty(document, 'fonts', {
        value: { load: jest.fn(() => new Promise(() => {})), ready: Promise.resolve() },
        configurable: true,
      });
      destroy = init();
      window.labs.socialCard.open({ text: QUOTE });
      await wait(40);
      await flush();
      expect(document.querySelector('dialog.social-card').hasAttribute('aria-busy')).toBe(false);
      expect(document.querySelector('.social-card__status').textContent).toBe(COPY.renderError);
      expect(button(COPY.retry).hidden).toBe(false);
    });
  });

  test('text too long for the image says so without ellipsizing', async () => {
    destroy = init();
    window.labs.socialCard.open({ text: 'word '.repeat(400) });
    await flush();
    expect(document.querySelector('.social-card__status').textContent).toBe(COPY.quoteTooLong);
    expect(document.querySelector('.social-card__button--primary').hidden).toBe(true);
  });

  test('closing revokes the object URL', async () => {
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    document.querySelector('.social-card__close').click();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:card');
  });
});

describe('caption and share', () => {
  test('copy caption reports success', async () => {
    const writeText = jest.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE, title: 'Article', url: 'https://labs.adobe.com/a' });
    await flush();
    [...document.querySelectorAll('button')].find((b) => b.textContent === COPY.copy).click();
    await flush();
    expect(writeText.mock.calls[0][0]).toMatch(/^“Generative.*\n\nArticle · Adobe Labs\nhttps:\/\/labs\.adobe\.com\/a\n\nAlt text: Pull-quote card/s);
    expect(document.querySelector('.social-card__status').textContent).toBe(COPY.copied);
    expect(document.querySelector('textarea').hidden).toBe(true);
  });

  test('copy failure shows and selects the caption for manual copy', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: jest.fn(() => Promise.reject(new Error('denied'))) },
      configurable: true,
    });
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    button(COPY.copy).focus();
    button(COPY.copy).click();
    await flush();
    const textarea = document.querySelector('textarea');
    expect(textarea.hidden).toBe(false);
    expect(document.activeElement).toBe(textarea);
    expect(textarea.value).toContain(QUOTE);
    expect(document.querySelector('.social-card__status').textContent).toBe(COPY.copyManual);
  });

  test('a clipboard rejection that arrives after a color switch is ignored', async () => {
    let reject;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: jest.fn(() => new Promise((res, rej) => { reject = rej; })) },
      configurable: true,
    });
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    button(COPY.copy).focus();
    button(COPY.copy).click();
    const white = document.querySelector('[data-color="white"]');
    white.focus();
    white.click();
    await flush();
    reject(new Error('denied'));
    await flush();
    expect(document.querySelector('textarea').hidden).toBe(true);
    expect(document.querySelector('.social-card__status').textContent).toBe('');
    expect(document.activeElement).toBe(white);
  });

  test('copy fallback does not steal focus that moved away from the button', async () => {
    let reject;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: jest.fn(() => new Promise((res, rej) => { reject = rej; })) },
      configurable: true,
    });
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    button(COPY.copy).focus();
    button(COPY.copy).click();
    const close = document.querySelector('.social-card__close');
    close.focus();
    reject(new Error('denied'));
    await flush();
    expect(document.querySelector('textarea').hidden).toBe(false);
    expect(document.activeElement).toBe(close);
  });

  test('device share is offered only when files can be shared', async () => {
    destroy = init();
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    const shareButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent === COPY.share);
    expect(shareButton().hidden).toBe(true);
    window.labs.socialCard.close();

    navigator.canShare = jest.fn(() => true);
    navigator.share = jest.fn(() => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })));
    window.labs.socialCard.open({ text: QUOTE });
    await flush();
    expect(shareButton().hidden).toBe(false);
    shareButton().click();
    await flush();
    expect(navigator.share.mock.calls[0][0].files[0].name).toMatch(/\.png$/);
    expect(document.querySelector('.social-card__status').textContent).toBe('');

    navigator.share = jest.fn(() => Promise.reject(new Error('fail')));
    shareButton().click();
    await flush();
    expect(document.querySelector('.social-card__status').textContent).toBe(COPY.shareError);
  });
});
