import { getReactionEndpoint, submitReaction, toServiceUrl } from './highlight.js';

const ENDPOINT = 'https://api.example.com/react';
const PAYLOAD = {
  reaction: 'love-it', passage: 'A passage', path: '/articles/x', title: 'X',
};

function jsonResponse(body, { status = 200, type = 'application/json', ...rest } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    type: 'cors',
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? type : null) },
    json: () => (typeof body === 'string' ? Promise.reject(new SyntaxError('bad json')) : Promise.resolve(body)),
    ...rest,
  };
}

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

test.each(['TBD', 'off', 'OFF', '/api/react', 'react', 'http://api.example.com/react', 'ftp://x.test', '',
  'https:example.com', 'https:/example.com', 'http:localhost', 'http://localhost.evil.test', '//example.com/react'])(
  'treats %p as unavailable',
  (value) => {
    expect(toServiceUrl(value)).toBe('');
  },
);

test('allows http only for local hosts', () => {
  expect(toServiceUrl('http://localhost:3000/react')).toBe('http://localhost:3000/react');
  expect(toServiceUrl('http://127.0.0.1/react')).toBe('http://127.0.0.1/react');
});

test('rejects without an endpoint', async () => {
  global.fetch = jest.fn();
  await expect(submitReaction('', PAYLOAD)).rejects.toThrow();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('posts only the reaction fields, without credentials or redirects', async () => {
  global.fetch = jest.fn().mockResolvedValue(jsonResponse({ ok: true }));
  await expect(submitReaction(ENDPOINT, { ...PAYLOAD, extra: 'x' })).resolves.toEqual({ ok: true });
  const [url, init] = global.fetch.mock.calls[0];
  expect(url).toBe(ENDPOINT);
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
  expect(JSON.parse(init.body)).toEqual(PAYLOAD);
});

test.each([
  ['a redirect', jsonResponse({ ok: true }, { redirected: true })],
  ['an opaque redirect', jsonResponse({}, { status: 0, type: 'opaqueredirect' })],
  ['HTML 200', jsonResponse({ ok: true }, { type: 'text/html; charset=utf-8' })],
  ['bad JSON', jsonResponse('<html>')],
  ['ok: false', jsonResponse({ ok: false })],
  ['an error body', jsonResponse({ error: 'rate limited' })],
])('treats %s as failure', async (_, response) => {
  global.fetch = jest.fn().mockResolvedValue(response);
  await expect(submitReaction(ENDPOINT, PAYLOAD)).rejects.toThrow();
});

test('rejects on a non-2xx response or a network error', async () => {
  global.fetch = jest.fn().mockResolvedValue(jsonResponse({}, { status: 503 }));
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

test('keeps the timeout running while the body is read', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn((url, { signal }) => Promise.resolve(jsonResponse({}, {
    json: () => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }),
  })));
  const pending = submitReaction(ENDPOINT, PAYLOAD, { timeout: 100 });
  await Promise.resolve();
  jest.advanceTimersByTime(100);
  await expect(pending).rejects.toThrow('Aborted');
});
