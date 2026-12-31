import { normalizeEndpoint, submitTopicVote } from './topic-vote.js';

jest.mock('../aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

const jsonOk = (body = { ok: true }) => ({
  ok: true,
  status: 200,
  headers: { get: () => 'application/json' },
  json: async () => body,
});

const vote = { topics: [{ id: 'a', label: 'A' }], page: '/research' };

beforeEach(() => {
  global.fetch = jest.fn();
});

describe('topic-vote service', () => {
  it('accepts https and same-origin endpoints and rejects others', () => {
    expect(normalizeEndpoint('https://vote.example.com/api')).toBe('https://vote.example.com/api');
    expect(normalizeEndpoint('http://localhost:3000/vote')).toBe('http://localhost:3000/vote');
    expect(normalizeEndpoint('/api/vote')).toBe('');
    expect(normalizeEndpoint('TBD')).toBe('');
    expect(normalizeEndpoint('off')).toBe('');
    expect(normalizeEndpoint('ftp://vote.example.com/api')).toBe('');
    expect(normalizeEndpoint('')).toBe('');
    expect(normalizeEndpoint('http://vote.example.com/api')).toBe('');
  });

  it('posts topic ids and labels without credentials', async () => {
    global.fetch.mockResolvedValue(jsonOk());
    await expect(submitTopicVote('https://vote.example.com/api', vote)).resolves.toBe(true);
    const [, init] = global.fetch.mock.calls[0];
    expect(init.redirect).toBe('error');
    expect(init.credentials).toBe('omit');
    expect(JSON.parse(init.body)).toEqual({ topics: ['a'], labels: ['A'], page: '/research' });
  });

  it('refuses redirects so only the configured endpoint can confirm a vote', async () => {
    global.fetch.mockResolvedValue({ ...jsonOk(), redirected: true });
    await expect(submitTopicVote('https://vote.example.com/api', vote)).resolves.toBe(false);
    expect(global.fetch.mock.calls[0][1].redirect).toBe('error');

    global.fetch.mockResolvedValue({ ok: false, status: 0, type: 'opaqueredirect' });
    await expect(submitTopicVote('https://vote.example.com/api', vote)).resolves.toBe(false);

    global.fetch.mockRejectedValue(new TypeError('redirect mode is "error"'));
    await expect(submitTopicVote('https://vote.example.com/api', vote)).resolves.toBe(false);
  });

  it('fails unless a 2xx JSON body parses without an error', async () => {
    const endpoint = 'https://vote.example.com/api';
    global.fetch.mockResolvedValue({ ...jsonOk(), headers: { get: () => 'text/html' } });
    await expect(submitTopicVote(endpoint, vote)).resolves.toBe(false);
    global.fetch.mockResolvedValue({ ...jsonOk(), json: async () => { throw new SyntaxError('bad'); } });
    await expect(submitTopicVote(endpoint, vote)).resolves.toBe(false);
    global.fetch.mockResolvedValue(jsonOk({ ok: false }));
    await expect(submitTopicVote(endpoint, vote)).resolves.toBe(false);
    global.fetch.mockResolvedValue(jsonOk({ error: 'closed' }));
    await expect(submitTopicVote(endpoint, vote)).resolves.toBe(false);
    global.fetch.mockResolvedValue({ ...jsonOk(), ok: false, status: 500 });
    await expect(submitTopicVote(endpoint, vote)).resolves.toBe(false);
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
