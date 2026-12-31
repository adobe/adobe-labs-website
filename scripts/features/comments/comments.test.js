const ENDPOINT = 'https://feedback.example.com/comments';

function setMeta(meta) {
  document.head.innerHTML = '';
  Object.entries(meta).forEach(([name, content]) => {
    const tag = document.createElement('meta');
    tag.name = name;
    tag.content = content;
    document.head.append(tag);
  });
}

function jsonResponse(body = { ok: true }) {
  return {
    ok: true, status: 200, redirected: false, type: 'cors', headers: { get: () => 'application/json' }, json: () => Promise.resolve(body),
  };
}

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

const flush = () => new Promise((r) => { setTimeout(r, 0); });
const $ = (sel) => document.querySelector(sel);

const ON = { 'labs-comments': 'on' };

async function load(meta = { ...ON, 'comments-endpoint': ENDPOINT }) {
  setMeta(meta);
  document.body.innerHTML = '<header></header><main><p>Article</p></main><footer></footer>';
  jest.resetModules();
  const bar = await import('../bottom-bar/bottom-bar.js');
  const comments = await import('./comments.js');
  bar.default();
  comments.default();
  return { bar, comments };
}

const launcher = () => $('[data-bottom-bar-action="comment"] .bottom-bar__action');

function openForm() {
  launcher().click();
  return {
    panel: $('.comments-panel'),
    textarea: $('.comments__input'),
    form: $('.comments__form'),
    submit: $('.comments__submit'),
    error: $('.comments__error'),
    status: $('.comments__status'),
  };
}

function type(textarea, value) {
  textarea.value = value;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

afterEach(() => {
  delete window.fetch;
});

describe('availability', () => {
  it.each([
    [ON],
    [{ ...ON, 'comments-endpoint': 'TBD' }],
    [{ ...ON, 'comments-endpoint': 'off' }],
    [{ ...ON, 'comments-endpoint': '/api/comments' }],
    [{ ...ON, 'comments-endpoint': 'https://user:pass@feedback.example.com/c' }],
  ])(
    'does not render Comment without a valid endpoint (%o)',
    async (meta) => {
      const { comments } = await load(meta);
      expect(launcher()).toBeNull();
      expect(comments.openCommentPanel()).toBeNull();
    },
  );

  it.each([[{}], [{ 'labs-comments': 'off' }]])(
    'stays off without the labs-comments opt-in, even for external callers (%o)',
    async (meta) => {
      const { comments } = await load({ ...meta, 'comments-endpoint': ENDPOINT });
      window.fetch = jest.fn();
      expect(launcher()).toBeNull();
      expect(comments.openCommentPanel({ trigger: document.querySelector('main p'), passage: 'Quoted' })).toBeNull();
      expect($('.comments-panel')).toBeNull();
      expect(window.fetch).not.toHaveBeenCalled();
    },
  );

  it('renders Comment in the bar at its reserved order', async () => {
    await load();
    const item = $('[data-bottom-bar-action="comment"]');
    expect(item).not.toBeNull();
    expect(launcher()).toHaveTextContent('Comment');
    expect(launcher().querySelector('svg').closest('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('comment form', () => {
  it('opens a labeled form with purpose, privacy note, field and Send feedback', async () => {
    await load();
    const { panel, textarea, submit } = openForm();
    expect(panel).toHaveAttribute('role', 'dialog');
    expect(panel).toHaveAttribute('aria-label', 'Leave a comment');
    expect(panel.querySelector('h2')).toHaveTextContent('Leave a comment');
    expect(panel).toHaveTextContent('Your feedback helps us improve Adobe Labs.');
    expect(panel).toHaveTextContent('aren’t posted on this page');
    expect(textarea).toHaveAccessibleName('Your comment');
    expect(submit).toHaveTextContent('Send feedback');
    expect($('.bottom-bar__panel-close')).toHaveAttribute('aria-label', 'Close comment form');
    expect(launcher()).toHaveAttribute('aria-expanded', 'true');
    expect($('.comments__count')).toHaveTextContent('2,000 characters left');
  });

  it('rejects blank and whitespace-only comments without sending', async () => {
    await load();
    window.fetch = jest.fn();
    const { textarea, form, error } = openForm();
    type(textarea, '   \n ');
    form.requestSubmit();
    await flush();
    expect(window.fetch).not.toHaveBeenCalled();
    expect(error).toHaveTextContent('Enter a comment before sending.');
    expect(error).toHaveAttribute('role', 'alert');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(textarea);
    type(textarea, 'Real text');
    expect(error).toBeEmptyDOMElement();
    expect(textarea).not.toHaveAttribute('aria-invalid');
  });

  it('counts characters live and blocks comments over the limit', async () => {
    await load({ ...ON, 'comments-endpoint': ENDPOINT, 'comments-max-length': '10' });
    window.fetch = jest.fn();
    const { textarea, form, error } = openForm();
    type(textarea, 'abc');
    expect($('.comments__count')).toHaveTextContent('7 characters left');
    type(textarea, 'abcdefghijkl');
    expect($('.comments__count')).toHaveTextContent('2 characters over the limit');
    expect($('.comments__count-status')).toHaveTextContent('2 characters over the limit');
    form.requestSubmit();
    await flush();
    expect(window.fetch).not.toHaveBeenCalled();
    expect(error).toHaveTextContent('Shorten your comment to 10 characters or fewer.');
    expect(textarea.value).toBe('abcdefghijkl');
  });

  it('keeps the text on failure, prevents duplicates while sending, and confirms only a real OK', async () => {
    await load();
    const first = deferred();
    window.fetch = jest.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => Promise.resolve(jsonResponse()));
    const {
      textarea, form, submit, error, status,
    } = openForm();
    type(textarea, 'Loved the demo');
    form.requestSubmit();
    form.requestSubmit();
    expect(window.fetch).toHaveBeenCalledTimes(1);
    expect(textarea.readOnly).toBe(true);
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveTextContent('Sending…');
    expect(status).toBeEmptyDOMElement();

    first.resolve({ ...jsonResponse(), headers: { get: () => 'text/html' } });
    await flush();
    expect(error).toHaveTextContent('We couldn’t send your feedback. Please try again.');
    expect(status).toBeEmptyDOMElement();
    expect(textarea.value).toBe('Loved the demo');
    expect(textarea.readOnly).toBe(false);
    expect(submit).not.toHaveAttribute('aria-disabled');

    form.requestSubmit();
    await flush();
    expect(window.fetch).toHaveBeenCalledTimes(2);
    expect(status).toHaveTextContent('Thanks for sharing your feedback.');
    expect(error).toBeEmptyDOMElement();
    expect(textarea.value).toBe('');
  });

  it('keeps the draft when the service answers with a JSON array', async () => {
    await load();
    window.fetch = jest.fn(() => Promise.resolve(jsonResponse([])));
    const { textarea, form, error } = openForm();
    type(textarea, 'Keep me');
    form.requestSubmit();
    await flush();
    expect(error).toHaveTextContent('We couldn’t send your feedback. Please try again.');
    expect(textarea.value).toBe('Keep me');
  });

  it('keeps the draft in memory (not storage) across close and reopen', async () => {
    await load();
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    window.fetch = jest.fn(() => Promise.reject(new TypeError('offline')));
    const { textarea, form } = openForm();
    type(textarea, 'Draft text');
    form.requestSubmit();
    await flush();
    $('.bottom-bar__panel-close').click();
    expect($('.comments-panel')).toBeNull();
    expect(document.activeElement).toBe(launcher());
    expect(openForm().textarea.value).toBe('Draft text');
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('announces the outcome in the bar when the form closed while sending', async () => {
    await load();
    const pending = deferred();
    window.fetch = jest.fn(() => pending.promise);
    const { textarea, form } = openForm();
    type(textarea, 'Hello');
    form.requestSubmit();
    $('.bottom-bar__panel-close').click();
    pending.resolve(jsonResponse());
    await flush();
    expect($('.bottom-bar__toast')).toHaveTextContent('Thanks for sharing your feedback.');
    expect(openForm().textarea.value).toBe('');
  });

  it('returns focus to the launcher on Escape and toggles from the launcher', async () => {
    await load();
    const { panel } = openForm();
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('.comments-panel')).toBeNull();
    expect(document.activeElement).toBe(launcher());
    openForm();
    launcher().click();
    expect($('.comments-panel')).toBeNull();
    expect(launcher()).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('passage context', () => {
  it('keeps each passage draft and pending send separate', async () => {
    const { comments } = await load();
    const pending = deferred();
    window.fetch = jest.fn(() => pending.promise);
    comments.openCommentPanel({ passage: 'Passage A' });
    type($('.comments__input'), 'About A');
    $('.comments__form').requestSubmit();

    comments.openCommentPanel({ passage: 'Passage B' });
    expect($('.comments__passage-text')).toHaveTextContent('Passage B');
    expect($('.comments__input').value).toBe('');
    expect($('.comments__input').readOnly).toBe(false);
    type($('.comments__input'), 'About B');

    pending.resolve(jsonResponse());
    await flush();
    expect(JSON.parse(window.fetch.mock.calls[0][1].body)).toEqual(expect.objectContaining({ comment: 'About A', passage: 'Passage A' }));
    expect($('.bottom-bar__toast')).toHaveTextContent('Thanks for sharing your feedback on this passage.');
    expect($('.comments__passage-text')).toHaveTextContent('Passage B');
    expect($('.comments__input').value).toBe('About B');

    comments.openCommentPanel({ passage: 'Passage A' });
    expect($('.comments__input').value).toBe('');
    comments.openCommentPanel({ passage: 'Passage B' });
    expect($('.comments__input').value).toBe('About B');
  });

  it('keeps selections that share their first 1,000 characters separate', async () => {
    const { comments } = await load();
    const pending = deferred();
    window.fetch = jest.fn(() => pending.promise);
    const prefix = 'a'.repeat(1000);
    comments.openCommentPanel({ passage: `${prefix} one` });
    type($('.comments__input'), 'About one');
    $('.comments__form').requestSubmit();

    comments.openCommentPanel({ passage: `${prefix} two` });
    expect($('.comments__passage-text').textContent).toBe(prefix);
    expect($('.comments__input').value).toBe('');
    expect($('.comments__input').readOnly).toBe(false);
    type($('.comments__input'), 'About two');

    pending.resolve(jsonResponse());
    await flush();
    expect(JSON.parse(window.fetch.mock.calls[0][1].body).passage).toBe(prefix);
    expect($('.comments__input').value).toBe('About two');
    comments.openCommentPanel({ passage: `${prefix} two` });
    expect($('.comments__input').value).toBe('About two');
  });

  it('restores a failed passage draft when that passage is reopened', async () => {
    const { comments } = await load();
    window.fetch = jest.fn(() => Promise.resolve({ ...jsonResponse(), ok: false, status: 500 }));
    comments.openCommentPanel({ passage: 'Passage A' });
    type($('.comments__input'), 'About A');
    $('.comments__form').requestSubmit();
    await flush();
    comments.openCommentPanel({ passage: 'Passage B' });
    expect($('.comments__input').value).toBe('');
    comments.openCommentPanel({ passage: 'Passage A' });
    expect($('.comments__input').value).toBe('About A');
  });

  it('shows the passage as text and sends it with the comment', async () => {
    const { comments } = await load();
    window.fetch = jest.fn(() => Promise.resolve(jsonResponse()));
    const passage = '<img src=x onerror="window.pwned=1"> quoted words';
    comments.openCommentPanel({ passage });
    const quote = $('.comments__passage-text');
    expect(quote.textContent).toBe(passage);
    expect(quote.querySelector('img')).toBeNull();
    expect($('.comments__passage')).toHaveTextContent('About this passage');
    type($('.comments__input'), 'Interesting');
    $('.comments__form').requestSubmit();
    await flush();
    expect(JSON.parse(window.fetch.mock.calls[0][1].body).passage).toBe(passage);
    expect($('.comments__status')).toHaveTextContent('Thanks for sharing your feedback on this passage.');
    expect($('.comments__passage')).not.toBeVisible();
  });
});
