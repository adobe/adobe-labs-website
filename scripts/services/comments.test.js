import { getMetadata } from '../aem.js';
import { getCommentsEndpoint, normalizeEndpoint, submitComment } from './comments.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

const ENDPOINT = 'https://feedback.example.com/comments';

function response({
  ok = true, status = 200, type = 'application/json', body = { ok: true }, redirected = false,
} = {}) {
  return {
    ok,
    status,
    redirected,
    type: 'cors',
    headers: { get: () => type },
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body)),
  };
}

afterEach(() => {
  delete window.fetch;
  jest.useRealTimers();
  getMetadata.mockReturnValue('');
});

describe('comments endpoint', () => {
  it('accepts only absolute https endpoints, or http on localhost', () => {
    expect(normalizeEndpoint(ENDPOINT)).toBe(ENDPOINT);
    expect(normalizeEndpoint('http://127.0.0.1:3000/c')).toBe('http://127.0.0.1:3000/c');
    ['', 'off', 'Off', 'TBD', '/api/comments', 'comments', 'http://example.com/c', 'https:example.com',
      'https://user:pass@feedback.example.com/c', 'https://user@feedback.example.com/c',
      // eslint-disable-next-line no-script-url
      'javascript:alert(1)'].forEach((value) => {
      expect(normalizeEndpoint(value)).toBe('');
    });
  });

  it('reads comments-endpoint metadata; placeholders leave comments unavailable', () => {
    getMetadata.mockReturnValue('TBD');
    expect(getCommentsEndpoint()).toBe('');
    getMetadata.mockReturnValue(` ${ENDPOINT} `);
    expect(getCommentsEndpoint()).toBe(ENDPOINT);
    expect(getMetadata).toHaveBeenCalledWith('comments-endpoint');
  });
});

describe('submitComment', () => {
  it('posts only the comment, page path, title and passage, without credentials or redirects', async () => {
    window.fetch = jest.fn(() => Promise.resolve(response()));
    document.title = 'Sample article';
    window.history.pushState({}, '', '/research/sample?token=secret#top');
    const result = await submitComment({ endpoint: ENDPOINT, comment: '  Nice work  ', passage: ' Quoted ' });
    expect(result).toEqual({ ok: true });
    const [url, init] = window.fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init).toEqual(expect.objectContaining({
      method: 'POST', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: expect.any(Object),
    }));
    expect(JSON.parse(init.body)).toEqual({
      comment: 'Nice work', page: '/research/sample', title: 'Sample article', passage: 'Quoted',
    });
  });

  it('never sends blank comments or to an invalid endpoint', async () => {
    window.fetch = jest.fn();
    expect(await submitComment({ endpoint: ENDPOINT, comment: '   ' })).toEqual({ ok: false });
    expect(await submitComment({ endpoint: 'TBD', comment: 'Hi' })).toEqual({ ok: false });
    expect(window.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['a redirect', () => Promise.resolve(response({ redirected: true }))],
    ['an opaque redirect', () => Promise.resolve({ ...response(), ok: false, type: 'opaqueredirect' })],
    ['an HTML 200', () => Promise.resolve(response({ type: 'text/html', body: new Error('not json') }))],
    ['a 500', () => Promise.resolve(response({ ok: false, status: 500 }))],
    ['ok: false', () => Promise.resolve(response({ body: { ok: false } }))],
    ['a JSON array', () => Promise.resolve(response({ body: [] }))],
    ['an error body', () => Promise.resolve(response({ body: { error: 'rejected' } }))],
    ['unparseable JSON', () => Promise.resolve(response({ body: new Error('bad json') }))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('treats %s as failure', async (_, impl) => {
    window.fetch = jest.fn(impl);
    expect(await submitComment({ endpoint: ENDPOINT, comment: 'Hi' })).toEqual({ ok: false });
  });

  it('times out after the limit', async () => {
    jest.useFakeTimers();
    window.fetch = jest.fn((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const pending = submitComment({ endpoint: ENDPOINT, comment: 'Hi', timeout: 100 });
    jest.advanceTimersByTime(100);
    expect(await pending).toEqual({ ok: false });
  });
});
