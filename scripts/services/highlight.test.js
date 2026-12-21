import { getReactionEndpoint, submitReaction } from './highlight.js';

const ENDPOINT = 'https://api.example.com/react';
const PAYLOAD = {
  reaction: 'love-it', passage: 'A passage', path: '/articles/x', title: 'X',
};

afterEach(() => {
  document.head.innerHTML = '';
  delete global.fetch;
  jest.useRealTimers();
});

test('reads a safe endpoint from metadata', () => {
  expect(getReactionEndpoint()).toBe('');
  document.head.innerHTML = '<meta name="labs-highlight-endpoint" content="javascript:alert(1)">';
  expect(getReactionEndpoint()).toBe('');
  document.head.innerHTML = `<meta name="labs-highlight-endpoint" content="${ENDPOINT}">`;
  expect(getReactionEndpoint()).toBe(ENDPOINT);
});

test('rejects without an endpoint', async () => {
  global.fetch = jest.fn();
  await expect(submitReaction('', PAYLOAD)).rejects.toThrow();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('posts only the reaction fields, without credentials', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  await submitReaction(ENDPOINT, { ...PAYLOAD, extra: 'x' });
  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toBe(ENDPOINT);
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
  expect(JSON.parse(init.body)).toEqual(PAYLOAD);
});

test('rejects on a non-2xx response or a network error', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 });
  await expect(submitReaction(ENDPOINT, PAYLOAD)).rejects.toThrow('503');
  global.fetch = jest.fn().mockRejectedValue(new TypeError('offline'));
  await expect(submitReaction(ENDPOINT, PAYLOAD)).rejects.toThrow('offline');
});

test('aborts after the timeout', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
  const pending = submitReaction(ENDPOINT, PAYLOAD, { timeout: 100 });
  jest.advanceTimersByTime(100);
  await expect(pending).rejects.toThrow('Aborted');
});
