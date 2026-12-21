import { getMetadata } from '../aem.js';
import {
  REACTION_IDS, getReactionsEndpoint, normalizeEndpoint, submitReaction,
} from './reactions.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

afterEach(() => {
  delete window.fetch;
  getMetadata.mockReturnValue('');
});

const response = (overrides) => ({
  ok: true,
  redirected: false,
  headers: new Map([['content-type', 'application/json; charset=utf-8']]),
  json: async () => ({ ok: true }),
  ...overrides,
});

const send = (options = {}) => submitReaction({
  endpoint: 'https://example.com/reactions', reaction: 'love-it', page: '/x', ...options,
});

describe('reactions service', () => {
  it('accepts only absolute https endpoints, or http on localhost', () => {
    expect(normalizeEndpoint('https://example.com/r')).toBe('https://example.com/r');
    expect(normalizeEndpoint('http://localhost:3000/r')).toBe('http://localhost:3000/r');
    ['http://example.com/r', '/api/r', 'TBD', 'off', 'Off', '', 'https:example.com', 'ftp://example.com']
      .forEach((value) => expect(normalizeEndpoint(value)).toBe(''));
  });

  it('reads the endpoint from reactions-endpoint metadata; placeholders are unavailable', () => {
    getMetadata.mockReturnValue('https://example.com/reactions');
    expect(getReactionsEndpoint()).toBe('https://example.com/reactions');
    expect(getMetadata).toHaveBeenCalledWith('reactions-endpoint', document);
    getMetadata.mockReturnValue('TBD');
    expect(getReactionsEndpoint()).toBe('');
  });

  it('posts only the page, reaction and previous reaction, without credentials', async () => {
    window.fetch = jest.fn(async () => response());
    await expect(send({ previous: 'thumbs-up' })).resolves.toEqual({ ok: true });
    const [url, options] = window.fetch.mock.calls[0];
    expect(url).toBe('https://example.com/reactions');
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
    expect(options.signal).toBeDefined();
    expect(JSON.parse(options.body)).toEqual({ page: '/x', reaction: 'love-it', previous: 'thumbs-up' });
  });

  it('sends a removal as a null reaction', async () => {
    window.fetch = jest.fn(async () => response());
    await expect(send({ reaction: null, previous: 'love-it' })).resolves.toEqual({ ok: true });
    expect(JSON.parse(window.fetch.mock.calls[0][1].body).reaction).toBeNull();
  });

  it('never calls the network without an endpoint or with an unknown reaction', async () => {
    window.fetch = jest.fn();
    await expect(send({ endpoint: 'TBD' })).resolves.toEqual({ ok: false });
    await expect(send({ reaction: 'clap' })).resolves.toEqual({ ok: false });
    await expect(send({ previous: 'clap' })).resolves.toEqual({ ok: false });
    expect(window.fetch).not.toHaveBeenCalled();
    expect(REACTION_IDS).toHaveLength(5);
  });

  it.each([
    ['a followed redirect', { redirected: true }],
    ['an opaque redirect', { ok: false, type: 'opaqueredirect' }],
    ['an HTML 200', { headers: new Map([['content-type', 'text/html']]) }],
    ['a 500', { ok: false, status: 500 }],
    ['ok: false in the body', { json: async () => ({ ok: false }) }],
    ['an error in the body', { json: async () => ({ error: 'nope' }) }],
    ['an unparseable body', { json: async () => { throw new SyntaxError('bad'); } }],
  ])('fails on %s', async (_, overrides) => {
    window.fetch = jest.fn(async () => response(overrides));
    await expect(send()).resolves.toEqual({ ok: false });
  });

  it('fails on network errors and times out', async () => {
    window.fetch = jest.fn(async () => { throw new TypeError('network'); });
    await expect(send()).resolves.toEqual({ ok: false });

    jest.useFakeTimers();
    window.fetch = jest.fn((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const pending = send({ timeout: 100 });
    jest.advanceTimersByTime(100);
    await expect(pending).resolves.toEqual({ ok: false });
    jest.useRealTimers();
  });
});
