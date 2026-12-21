import { normalizeEndpoint, normalizeResults, submitPollResponse } from './poll.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

afterEach(() => {
  delete window.fetch;
});

describe('poll service', () => {
  it('accepts only http and https endpoints', () => {
    expect(normalizeEndpoint('https://example.com/poll')).toBe('https://example.com/poll');
    expect(normalizeEndpoint('/api/poll')).toBe(`${window.location.origin}/api/poll`);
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

  it('reports OK without results when the body is not JSON', async () => {
    window.fetch = jest.fn(async () => ({ ok: true, json: async () => { throw new Error('no body'); } }));
    await expect(submitPollResponse({ endpoint: 'https://example.com', pollId: 'p', choice: 'A' }))
      .resolves.toEqual({ ok: true, results: null });
    expect(window.fetch.mock.calls[0][1].signal).toBeDefined();
  });
});
