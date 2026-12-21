import { getMetadata } from '../aem.js';
import {
  getPollEndpoint, normalizeEndpoint, normalizeResults, submitPollResponse,
} from './poll.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

afterEach(() => {
  delete window.fetch;
});

describe('poll service', () => {
  it('accepts only absolute https endpoints, or http on localhost', () => {
    expect(normalizeEndpoint('https://example.com/poll')).toBe('https://example.com/poll');
    expect(normalizeEndpoint('http://localhost:3000/poll')).toBe('http://localhost:3000/poll');
    expect(normalizeEndpoint('http://example.com/poll')).toBe('');
    expect(normalizeEndpoint('/api/poll')).toBe('');
    expect(normalizeEndpoint('TBD')).toBe('');
    expect(normalizeEndpoint('Off')).toBe('');
    expect(normalizeEndpoint('https:example.com/poll')).toBe('');
    expect(normalizeEndpoint('https:/example.com/poll')).toBe('');
    expect(normalizeEndpoint('HTTPS://example.com/poll')).toBe('https://example.com/poll');
    // eslint-disable-next-line no-script-url
    expect(normalizeEndpoint('javascript:alert(1)')).toBe('');
    expect(normalizeEndpoint('')).toBe('');
  });

  it('keeps valid percentages and rejects partial or empty results', () => {
    expect(normalizeResults({ results: [{ choice: ' Agree ', percent: 33.6 }] }))
      .toEqual([{ choice: 'Agree', percent: 34 }]);
    expect(normalizeResults({ results: [{ choice: 'Agree', count: 0 }] })).toBeNull();
    expect(normalizeResults({ results: [{ choice: 'Agree' }] })).toBeNull();
    expect(normalizeResults({})).toBeNull();
  });

  it('falls back to page metadata only when the block endpoint is empty', () => {
    getMetadata.mockReturnValue('https://example.com/page-poll');
    expect(getPollEndpoint('')).toBe('https://example.com/page-poll');
    expect(getPollEndpoint('  ')).toBe('https://example.com/page-poll');
    ['TBD', 'Off', '/api/poll', 'https:foo', 'http://example.com/poll'].forEach((value) => {
      expect(getPollEndpoint(value)).toBe('');
    });
    expect(getPollEndpoint('https://example.com/block-poll')).toBe('https://example.com/block-poll');
    getMetadata.mockReturnValue('');
  });

  it('derives percentages from counts only with a known denominator', () => {
    const partial = { results: [{ choice: 'A', count: 1 }, { choice: 'B', count: 3 }] };
    expect(normalizeResults(partial, ['A', 'B', 'C'])).toBeNull();
    expect(normalizeResults(partial, ['A', 'B'])).toEqual([{ choice: 'A', percent: 25 }, { choice: 'B', percent: 75 }]);
    expect(normalizeResults({ ...partial, total: 8 }, ['A', 'B', 'C']))
      .toEqual([{ choice: 'A', percent: 13 }, { choice: 'B', percent: 38 }]);
    expect(normalizeResults({ ...partial, total: 2 }, ['A', 'B', 'C'])).toBeNull();
    expect(normalizeResults(null)).toBeNull();
  });

  it('does not call the network without an endpoint or choice', async () => {
    window.fetch = jest.fn();
    await expect(submitPollResponse({ endpoint: '', pollId: 'p', choice: 'A' }))
      .resolves.toEqual({ ok: false, results: null });
    await expect(submitPollResponse({ endpoint: 'https://example.com', pollId: 'p', choice: '' }))
      .resolves.toEqual({ ok: false, results: null });
    expect(window.fetch).not.toHaveBeenCalled();
  });

  const send = () => submitPollResponse({ endpoint: 'https://example.com', pollId: 'p', choice: 'A' });
  const response = (overrides) => ({
    ok: true,
    redirected: false,
    headers: new Map([['content-type', 'application/json; charset=utf-8']]),
    json: async () => ({}),
    ...overrides,
  });

  it('succeeds only on a 2xx JSON response and sends no credentials', async () => {
    window.fetch = jest.fn(async () => response());
    await expect(send()).resolves.toEqual({ ok: true, results: null });
    const [, options] = window.fetch.mock.calls[0];
    expect(options).toMatchObject({ redirect: 'error', credentials: 'omit' });
    expect(options.signal).toBeDefined();
  });

  it.each([
    ['HTML 200', { headers: new Map([['content-type', 'text/html']]) }],
    ['redirected', { redirected: true }],
    ['opaque redirect', { type: 'opaqueredirect', ok: false }],
    ['unparsable JSON', { json: async () => { throw new SyntaxError('bad'); } }],
    ['error body', { json: async () => ({ error: 'closed' }) }],
    ['non-2xx', { ok: false }],
  ])('treats %s as a failure', async (_, overrides) => {
    window.fetch = jest.fn(async () => response(overrides));
    await expect(send()).resolves.toEqual({ ok: false, results: null });
  });
});
