/**
 * Ask Adobe Labs service tests.
 */
import { getMetadata } from '../aem.js';
import {
  AssistantError,
  DEFAULT_TIMEOUT,
  INDEX_TIMEOUT,
  askAssistant,
  getAssistantEndpoint,
  normalizeResponse,
  resetPublishedPaths,
  toCitationUrl,
} from './assistant.js';

jest.mock('../aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

const ENDPOINT = 'https://assistant.adobe.io/ask';
const LABS = 'https://labs.adobe.com';
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

/**
 * Mock `fetch` response.
 * @param {*} body JSON body
 * @param {object} [overrides] Response fields
 */
function jsonResponse(body, overrides = {}) {
  const { status = 200, type = 'application/json; charset=utf-8', ...rest } = overrides;
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    type: 'basic',
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? type : null) },
    json: async () => body,
    ...rest,
  };
}

const INDEX = {
  total: 4,
  data: [
    { path: '/sneaks' },
    { path: '/sneaks/turntable/' },
    { path: '/drafts/secret' },
    { path: '/hidden', robots: 'noindex, nofollow' },
  ],
};

/**
 * `fetch` that serves the query index and one assistant payload.
 * @param {*} payload Assistant JSON
 * @param {*} [index] Index JSON, or a function returning a response
 */
function serviceFetch(payload, index = INDEX) {
  return jest.fn(async (url) => {
    if (String(url).startsWith(`${LABS}/query-index.json?`)) {
      return typeof index === 'function' ? index() : jsonResponse(index);
    }
    return jsonResponse(payload);
  });
}

/**
 * `fetch` that only settles when its signal aborts.
 */
function hangingFetch() {
  return jest.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
}

const ask = (endpoint = ENDPOINT) => askAssistant({ question: 'Q' }, { endpoint });

afterEach(() => {
  jest.useRealTimers();
  delete global.fetch;
  resetPublishedPaths();
  getMetadata.mockReset();
  getMetadata.mockReturnValue('');
});

describe('getAssistantEndpoint', () => {
  test('is off without metadata', () => {
    expect(getAssistantEndpoint()).toBe('');
  });

  test('reads the endpoint from page metadata', () => {
    getMetadata.mockReturnValue(ENDPOINT);
    expect(getAssistantEndpoint()).toBe(ENDPOINT);
    expect(getMetadata).toHaveBeenCalledWith('labs-assistant-endpoint');
  });

  test.each([
    ['http://localhost:3000/ask', 'http://localhost:3000/ask'],
    ['http://127.0.0.1/ask', 'http://127.0.0.1/ask'],
    [' https://assistant.adobe.io/ask ', 'https://assistant.adobe.io/ask'],
    ['HTTPS://assistant.adobe.io/ask', ''],
    ['https:assistant.adobe.io/ask', ''],
    ['https:/assistant.adobe.io/ask', ''],
    ['http://localhost.evil.example/ask', ''],
    ['http://127.0.0.1.evil.example/ask', ''],
    ['https://', ''],
    ['https://tbd/ask', ''],
    ['https://TBD', ''],
    ['https://example/ask', ''],
    ['https://placeholder.', ''],
    ['https:///assistant.adobe.io/ask', ''],
    ['https://?x', ''],
    ['https://#x', ''],
    ['https://@assistant.adobe.io/ask', ''],
    ['https://api.example', ''],
    ['https://api.test/ask', ''],
    ['https://api.invalid/ask', ''],
    ['https://api.localhost/ask', ''],
    ['https://example.com/ask', ''],
    ['https://assistant.example.net/ask', ''],
    ['https://a.b.example.org/ask', ''],
    ['https://tbd.adobe.io/ask', ''],
    ['https://ask.todo.adobe.io', ''],
    ['https://host.adobe.com/ask', 'https://host.adobe.com/ask'],
    ['https://example-labs.adobe.io/ask', 'https://example-labs.adobe.io/ask'],
    ['https://examples.com/ask', 'https://examples.com/ask'],
    ['https://localhost/ask', 'https://localhost/ask'],
    ['/api/ask', ''],
    ['api/ask', ''],
    ['TBD', ''],
    ['off', ''],
    ['OFF', ''],
    ['http://example.com/ask', ''],
    ['https://user:pw@example.com/ask', ''],
    ['//evil.example/ask', ''],
    [SCRIPT_URL, ''],
    ['not a url', ''],
  ])('%s → %s', (value, expected) => {
    expect(getAssistantEndpoint(value)).toBe(expected);
  });
});

describe('toCitationUrl', () => {
  test.each([
    [`${LABS}/sneaks#turntable`, `${LABS}/sneaks#turntable`],
    [LABS, `${LABS}/`],
    ['https://main--adobe-labs-website--adobe.aem.live/sneaks', ''],
    ['https://main--adobe-labs-website--adobe.aem.page/sneaks', ''],
    ['https://adobelabs.com/sneaks', ''],
    ['https://www.adobelabs.com/sneaks', ''],
    [`${window.location.origin}/sneaks`, ''],
    ['HTTPS://labs.adobe.com/sneaks', ''],
    ['', ''],
    ['   ', ''],
    ['/sneaks', ''],
    ['sneaks', ''],
    ['http://labs.adobe.com/sneaks', ''],
    [`${LABS}:8443/sneaks`, ''],
    [`${LABS}/sneaks?x=1`, ''],
    ['https://user@labs.adobe.com/sneaks', ''],
    ['https://example.com/sneaks', ''],
    ['https://labs.adobe.com.evil.example/sneaks', ''],
    ['https://labs.adobe.comevil.example/sneaks', ''],
    ['https://lab s.adobe.com/x', ''],
    [SCRIPT_URL, ''],
    [42, ''],
  ])('%s → %s', (value, expected) => {
    expect(toCitationUrl(value)).toBe(expected);
  });
});

describe('normalizeResponse', () => {
  const source = { title: 'Project Turntable', url: `${LABS}/sneaks/turntable`, passage: 'Rotate 2D art' };

  test('keeps a cited answer', () => {
    expect(normalizeResponse({ status: 'answered', answer: ' Yes. ', sources: [source] })).toEqual({
      status: 'answered',
      answer: 'Yes.',
      sources: [{ ...source, section: '' }],
    });
  });

  test('an answer without a canonical, named source becomes no-answer', () => {
    expect(normalizeResponse({ status: 'answered', answer: 'Trust me.', sources: [] }))
      .toEqual({ status: 'no-answer' });
    expect(normalizeResponse({
      status: 'answered',
      answer: 'Trust me.',
      sources: [
        { title: 'Elsewhere', url: 'https://example.com/page' },
        { title: 'Relative', url: '/sneaks' },
        { title: 'Blank', url: ' ' },
        { title: '', url: `${LABS}/a` },
        { title: 'Script', url: SCRIPT_URL },
      ],
    })).toEqual({ status: 'no-answer' });
  });

  test('drops duplicate sources', () => {
    const result = normalizeResponse({
      status: 'answered',
      answer: 'A',
      sources: [{ title: 'One', url: `${LABS}/sneaks` }, { title: 'Again', url: `${LABS}/sneaks` }],
    });
    expect(result.sources).toHaveLength(1);
  });

  test('treats ok:false and error payloads as failures, never answers', () => {
    const answer = { status: 'answered', answer: 'A', sources: [source] };
    expect(() => normalizeResponse({ ...answer, ok: false })).toThrow(AssistantError);
    expect(() => normalizeResponse({ ...answer, error: 'quota' })).toThrow(AssistantError);
  });

  test('passes no-answer through and rejects unknown payloads', () => {
    expect(normalizeResponse({ status: 'no-answer', answer: 'ignored' })).toEqual({ status: 'no-answer' });
    expect(() => normalizeResponse({ status: 'maybe' })).toThrow(AssistantError);
    expect(() => normalizeResponse(null)).toThrow(AssistantError);
    expect(() => normalizeResponse([])).toThrow(AssistantError);
  });
});

describe('askAssistant', () => {
  const answered = (...paths) => ({
    status: 'answered',
    answer: 'A Sneak is an early look.',
    sources: paths.map((path) => ({ title: path, url: `${LABS}${path}` })),
  });

  test('times out after 8 seconds by default', () => {
    expect(DEFAULT_TIMEOUT).toBe(8000);
  });

  test('posts the question strictly and keeps sources listed in the index', async () => {
    global.fetch = serviceFetch(answered('/sneaks', '/sneaks/turntable', '/not-published'));
    const result = await askAssistant(
      { question: '  What is a Sneak? ', scope: 'all', page: '/sneaks' },
      { endpoint: ENDPOINT },
    );
    expect(result.status).toBe('answered');
    expect(result.sources.map((s) => s.url)).toEqual([`${LABS}/sneaks`, `${LABS}/sneaks/turntable`]);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
    expect(JSON.parse(init.body)).toEqual({ question: 'What is a Sneak?', scope: 'all', page: '/sneaks' });
    const [indexUrl, indexInit] = global.fetch.mock.calls[1];
    expect(indexUrl).toMatch(/^https:\/\/labs\.adobe\.com\/query-index\.json\?offset=0&limit=\d+$/);
    expect(indexInit).toMatchObject({ redirect: 'error', credentials: 'omit' });
  });

  test('checks origin and path together: an indexed path on a preview host is dropped', async () => {
    global.fetch = serviceFetch({
      status: 'answered',
      answer: 'A',
      sources: [
        { title: 'Preview', url: 'https://main--adobe-labs-website--adobe.aem.page/sneaks' },
        { title: 'Live', url: 'https://main--adobe-labs-website--adobe.aem.live/sneaks' },
      ],
    });
    await expect(ask()).resolves.toEqual({ status: 'no-answer' });
  });

  test('never uses the relative (preview) index', async () => {
    global.fetch = serviceFetch(answered('/sneaks'));
    await ask();
    expect(global.fetch.mock.calls.some(([url]) => String(url).startsWith('/'))).toBe(false);
  });

  test('times out a hanging index load → no-answer', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((url, init) => (String(url).startsWith(`${LABS}/query-index.json`)
      ? hangingFetch()(url, init)
      : Promise.resolve(jsonResponse(answered('/sneaks')))));
    const pending = ask();
    await jest.advanceTimersByTimeAsync(INDEX_TIMEOUT);
    await expect(pending).resolves.toEqual({ status: 'no-answer' });
  });

  test('a slow index past the request deadline is no-answer, not a timeout', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((url, init) => (String(url).startsWith(`${LABS}/query-index.json`)
      ? hangingFetch()(url, init)
      : Promise.resolve(jsonResponse(answered('/sneaks')))));
    const pending = askAssistant({ question: 'Q' }, { endpoint: ENDPOINT, timeout: 1000 });
    const settled = jest.fn();
    pending.then(settled, settled);
    await jest.advanceTimersByTimeAsync(1000);
    expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(INDEX_TIMEOUT);
    await expect(pending).resolves.toEqual({ status: 'no-answer' });
  });

  test('a caller abort during the index load still reports aborted', async () => {
    global.fetch = jest.fn((url, init) => (String(url).startsWith(`${LABS}/query-index.json`)
      ? hangingFetch()(url, init)
      : Promise.resolve(jsonResponse(answered('/sneaks')))));
    const controller = new AbortController();
    const pending = askAssistant({ question: 'Q' }, { endpoint: ENDPOINT, signal: controller.signal });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
  });

  test('loads the index once and reuses it', async () => {
    global.fetch = serviceFetch(answered('/sneaks'));
    await ask();
    await ask();
    const indexCalls = global.fetch.mock.calls.filter(([url]) => url.startsWith(`${LABS}/query-index.json`));
    expect(indexCalls).toHaveLength(1);
  });

  test.each([
    ['a draft', '/drafts/secret'],
    ['a noindex page', '/hidden'],
    ['a page missing from the index', '/nowhere'],
  ])('citing only %s is no-answer', async (label, path) => {
    global.fetch = serviceFetch(answered(path));
    await expect(ask()).resolves.toEqual({ status: 'no-answer' });
  });

  test.each([
    ['fails', () => jsonResponse({}, { status: 500 })],
    ['is HTML', () => jsonResponse({}, { type: 'text/html' })],
    ['redirects', () => jsonResponse(INDEX, { redirected: true })],
    ['is blocked by CORS', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['has no rows', () => jsonResponse({ total: 0 })],
  ])('when the index %s, citations are unverified → no-answer, and it retries later', async (label, index) => {
    global.fetch = serviceFetch(answered('/sneaks'), index);
    await expect(ask()).resolves.toEqual({ status: 'no-answer' });
    global.fetch = serviceFetch(answered('/sneaks'));
    await expect(ask()).resolves.toMatchObject({ status: 'answered' });
  });

  test.each(['', '/api/ask', 'TBD', 'off', 'http://example.com/ask'])(
    'endpoint %p is unavailable and never fetched, even via options',
    async (endpoint) => {
      global.fetch = jest.fn();
      await expect(ask(endpoint)).rejects.toMatchObject({ kind: 'unavailable' });
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  test('falls back to validated page metadata', async () => {
    global.fetch = jest.fn();
    getMetadata.mockReturnValue('/api/ask');
    await expect(askAssistant({ question: 'Q' })).rejects.toMatchObject({ kind: 'unavailable' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('rejects an empty question without calling fetch', async () => {
    global.fetch = jest.fn();
    await expect(askAssistant({ question: '  ' }, { endpoint: ENDPOINT })).rejects.toMatchObject({ kind: 'invalid' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    ['http', 'a 503', () => Promise.resolve(jsonResponse({}, { status: 503 }))],
    ['http', 'a redirect', () => Promise.resolve(jsonResponse(answered('/sneaks'), { redirected: true }))],
    ['http', 'an opaque redirect', () => Promise.resolve(jsonResponse({}, { ok: false, status: 0, type: 'opaqueredirect' }))],
    ['invalid', 'HTML with 200', () => Promise.resolve(jsonResponse(answered('/sneaks'), { type: 'text/html' }))],
    ['invalid', 'a missing content type', () => Promise.resolve(jsonResponse(answered('/sneaks'), { type: '' }))],
    ['invalid', 'an unparsable body', () => Promise.resolve(jsonResponse(null, { json: () => Promise.reject(new SyntaxError('bad')) }))],
    ['http', 'ok:false', () => Promise.resolve(jsonResponse({ ...answered('/sneaks'), ok: false }))],
    ['http', 'an error payload', () => Promise.resolve(jsonResponse({ error: 'Rate limited' }))],
    ['network', 'a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('reports %s for %s', async (kind, label, impl) => {
    global.fetch = jest.fn(impl);
    await expect(ask()).rejects.toMatchObject({ kind });
  });

  test('times out', async () => {
    jest.useFakeTimers();
    global.fetch = hangingFetch();
    const pending = askAssistant({ question: 'Q' }, { endpoint: ENDPOINT, timeout: 1000 });
    jest.advanceTimersByTime(1000);
    await expect(pending).rejects.toMatchObject({ kind: 'timeout' });
  });

  test('stops when the caller aborts', async () => {
    global.fetch = hangingFetch();
    const controller = new AbortController();
    const pending = askAssistant({ question: 'Q' }, { endpoint: ENDPOINT, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
  });
});
