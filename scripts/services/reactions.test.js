import { getMetadata } from '../aem.js';
import {
  REACTION_IDS, createRequestId, getReactionsEndpoint, normalizeEndpoint, submitReaction,
} from './reactions.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

afterEach(() => {
  delete window.fetch;
  getMetadata.mockReturnValue('');
});

const REJECTED = { ok: false, uncertain: false };
const UNCONFIRMED = { ok: false, uncertain: true };

const response = (overrides) => ({
  ok: true,
  redirected: false,
  headers: new Map([['content-type', 'application/json; charset=utf-8']]),
  json: async () => ({ ok: true }),
  ...overrides,
});

const send = (options = {}) => submitReaction({
  endpoint: 'https://example.com/reactions', reaction: 'love-it', page: '/x', requestId: 'key-1', ...options,
});

describe('reactions service', () => {
  it('accepts only absolute https endpoints, or http on localhost', () => {
    expect(normalizeEndpoint('https://example.com/r')).toBe('https://example.com/r');
    expect(normalizeEndpoint('http://localhost:3000/r')).toBe('http://localhost:3000/r');
    ['http://example.com/r', '/api/r', 'https://user:pass@example.com/r', 'https://user@example.com/r', 'TBD', 'off', 'Off', '', 'https:example.com', 'ftp://example.com']
      .forEach((value) => expect(normalizeEndpoint(value)).toBe(''));
  });

  it('reads the endpoint from reactions-endpoint metadata; placeholders are unavailable', () => {
    getMetadata.mockReturnValue('https://example.com/reactions');
    expect(getReactionsEndpoint()).toBe('https://example.com/reactions');
    expect(getMetadata).toHaveBeenCalledWith('reactions-endpoint', document);
    getMetadata.mockReturnValue('TBD');
    expect(getReactionsEndpoint()).toBe('');
  });

  it('creates distinct idempotency keys', () => {
    expect(createRequestId()).toMatch(/^[\w-]{16,}$/);
    expect(createRequestId()).not.toBe(createRequestId());
  });

  it('posts only the page, reaction, previous reaction and idempotency key, without credentials', async () => {
    window.fetch = jest.fn(async () => response());
    await expect(send({ previous: 'thumbs-up' })).resolves.toEqual({ ok: true });
    const [url, options] = window.fetch.mock.calls[0];
    expect(url).toBe('https://example.com/reactions');
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
    expect(options.signal).toBeDefined();
    expect(JSON.parse(options.body)).toEqual({
      page: '/x', reaction: 'love-it', previous: 'thumbs-up', requestId: 'key-1',
    });
  });

  it('sends a removal as a null reaction', async () => {
    window.fetch = jest.fn(async () => response());
    await expect(send({ reaction: null, previous: 'love-it' })).resolves.toEqual({ ok: true });
    expect(JSON.parse(window.fetch.mock.calls[0][1].body).reaction).toBeNull();
  });

  it('never calls the network without an endpoint or with an unknown reaction', async () => {
    window.fetch = jest.fn();
    await expect(send({ endpoint: 'TBD' })).resolves.toEqual(REJECTED);
    await expect(send({ endpoint: 'https://u:p@example.com/r' })).resolves.toEqual(REJECTED);
    await expect(send({ reaction: 'clap' })).resolves.toEqual(REJECTED);
    await expect(send({ previous: 'clap' })).resolves.toEqual(REJECTED);
    await expect(send({ requestId: '' })).resolves.toEqual(REJECTED);
    expect(window.fetch).not.toHaveBeenCalled();
    expect(REACTION_IDS).toHaveLength(5);
  });

  it.each([
    ['a followed redirect', { redirected: true }],
    ['an opaque redirect', { ok: false, status: 0, type: 'opaqueredirect' }],
    ['an HTML 200', { headers: new Map([['content-type', 'text/html']]) }],
    ['a 500', { ok: false, status: 500 }],
    ['a JSON array', { json: async () => [] }],
    ['an empty object', { json: async () => ({}) }],
    ['a non-boolean ok', { json: async () => ({ ok: 'yes' }) }],
    ['ok with an error', { json: async () => ({ ok: true, error: 'x' }) }],
    ['a different requestId', { json: async () => ({ ok: true, requestId: 'other' }) }],
    ['an unparseable body', { json: async () => { throw new SyntaxError('bad'); } }],
  ])('treats %s as unconfirmed', async (_, overrides) => {
    window.fetch = jest.fn(async () => response(overrides));
    await expect(send()).resolves.toEqual(UNCONFIRMED);
  });

  it.each([
    ['a 4xx', { ok: false, status: 422 }],
    ['ok: false in the body', { json: async () => ({ ok: false }) }],
  ])('treats %s as a definite refusal', async (_, overrides) => {
    window.fetch = jest.fn(async () => response(overrides));
    await expect(send()).resolves.toEqual(REJECTED);
  });

  it('confirms a matching echoed requestId', async () => {
    window.fetch = jest.fn(async () => response({ json: async () => ({ ok: true, requestId: 'key-1' }) }));
    await expect(send()).resolves.toEqual({ ok: true });
  });

  it('fails on network errors and times out', async () => {
    window.fetch = jest.fn(async () => { throw new TypeError('network'); });
    await expect(send()).resolves.toEqual(UNCONFIRMED);

    jest.useFakeTimers();
    window.fetch = jest.fn((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const pending = send({ timeout: 100 });
    jest.advanceTimersByTime(100);
    await expect(pending).resolves.toEqual(UNCONFIRMED);
    jest.useRealTimers();
  });
});
