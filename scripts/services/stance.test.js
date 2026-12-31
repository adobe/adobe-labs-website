import { resolveStanceEndpoint, submitStance } from './stance.js';

const ENDPOINT = 'https://example.com/stance';
const json = (body, init = {}) => ({
  ok: true,
  redirected: false,
  type: 'cors',
  headers: { get: () => 'application/json; charset=utf-8' },
  json: async () => body,
  ...init,
});

describe('stance service', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  it('accepts only explicit https URLs, or http on localhost', () => {
    expect(resolveStanceEndpoint(ENDPOINT)).toBe(ENDPOINT);
    expect(resolveStanceEndpoint('http://localhost:3000/stance')).toBe('http://localhost:3000/stance');
    expect(resolveStanceEndpoint('http://example.com/stance')).toBe('');
    expect(resolveStanceEndpoint('/stance')).toBe('');
    expect(resolveStanceEndpoint('ftp://example.com/a')).toBe('');
    expect(resolveStanceEndpoint('https:placeholder')).toBe('');
    expect(resolveStanceEndpoint('https:/example.com')).toBe('');
    expect(resolveStanceEndpoint('http://localhost.evil.com/a')).toBe('');
    expect(resolveStanceEndpoint('http://127.0.0.1/a')).toBe('http://127.0.0.1/a');
  });

  it('treats placeholder, off and empty endpoints as unavailable without calling fetch', async () => {
    await Promise.all(['TBD', 'off', 'OFF', '', undefined].map(async (endpoint) => {
      expect(resolveStanceEndpoint(endpoint)).toBe('');
      await expect(submitStance({ endpoint, payload: { after: 'Agree' } })).resolves.toBe(false);
    }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('posts JSON without credentials or redirects and succeeds on a JSON 2xx', async () => {
    fetch.mockResolvedValue(json({ ok: true }));

    await expect(submitStance({ endpoint: ENDPOINT, payload: { after: 'Agree' } })).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({
      method: 'POST',
      body: '{"after":"Agree"}',
      redirect: 'error',
      credentials: 'omit',
      signal: expect.any(AbortSignal),
    }));
  });

  it.each([
    ['a redirect', json({}, { redirected: true })],
    ['an opaque redirect', json({}, { ok: false, status: 0, type: 'opaqueredirect' })],
    ['an HTML 200', json('<html></html>', { headers: { get: () => 'text/html' } })],
    ['a non-2xx', json({}, { ok: false, status: 500 })],
    ['ok: false in the body', json({ ok: false })],
    ['an error in the body', json({ error: 'nope' })],
    ['an unparsable body', json(null, { json: async () => { throw new SyntaxError('bad'); } })],
  ])('fails on %s', async (_, response) => {
    fetch.mockResolvedValue(response);
    await expect(submitStance({ endpoint: ENDPOINT, payload: {} })).resolves.toBe(false);
  });

  it('fails when the request throws', async () => {
    fetch.mockRejectedValue(new TypeError('redirect mode is error'));
    await expect(submitStance({ endpoint: ENDPOINT, payload: {} })).resolves.toBe(false);
  });

  it('aborts after 8 seconds', async () => {
    jest.useFakeTimers();
    fetch.mockImplementation((url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const result = submitStance({ endpoint: ENDPOINT, payload: {} });
    jest.advanceTimersByTime(8000);
    await expect(result).resolves.toBe(false);
    jest.useRealTimers();
  });
});
