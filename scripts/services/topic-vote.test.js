import { normalizeEndpoint, submitTopicVote } from './topic-vote.js';

jest.mock('../aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

const vote = { topics: [{ id: 'a', label: 'A' }], page: '/research' };

beforeEach(() => {
  global.fetch = jest.fn();
});

describe('topic-vote service', () => {
  it('accepts https and same-origin endpoints and rejects others', () => {
    expect(normalizeEndpoint('https://vote.example.com/api')).toBe('https://vote.example.com/api');
    expect(normalizeEndpoint('/api/vote')).toBe(`${window.location.origin}/api/vote`);
    expect(normalizeEndpoint('ftp://vote.example.com/api')).toBe('');
    expect(normalizeEndpoint('')).toBe('');
    expect(normalizeEndpoint('http://vote.example.com/api')).toBe('');
  });

  it('posts topic ids and labels without credentials', async () => {
    global.fetch.mockResolvedValue({ ok: true });
    await expect(submitTopicVote('https://vote.example.com/api', vote)).resolves.toBe(true);
    const [, init] = global.fetch.mock.calls[0];
    expect(init.credentials).toBe('omit');
    expect(JSON.parse(init.body)).toEqual({ topics: ['a'], labels: ['A'], page: '/research' });
  });

  it('resolves false when there is no endpoint or no topics', async () => {
    await expect(submitTopicVote('', vote)).resolves.toBe(false);
    await expect(submitTopicVote('https://vote.example.com/api', { topics: [] })).resolves.toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('aborts and resolves false after the timeout', async () => {
    jest.useFakeTimers();
    global.fetch.mockImplementation((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    const pending = submitTopicVote('https://vote.example.com/api', vote, { timeout: 100 });
    jest.advanceTimersByTime(100);
    await expect(pending).resolves.toBe(false);
    jest.useRealTimers();
  });
});
