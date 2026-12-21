import { getFaqQuestionEndpoint, normalizeEndpoint, sendFaqQuestion } from './faq-question.js';
import { getMetadata } from '../aem.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

const ENDPOINT = 'https://example.com/faq-question';

function response(init = {}) {
  return {
    ok: true,
    redirected: false,
    type: 'cors',
    headers: { get: () => 'application/json' },
    json: async () => ({ ok: true }),
    ...init,
  };
}

beforeEach(() => {
  getMetadata.mockReturnValue('');
  global.fetch = jest.fn();
});

describe('faq question endpoint', () => {
  it.each(['', 'TBD', 'off', 'OFF', '/faq', 'http://example.com/q', 'https:collector.example', 'https:/collector.example', 'HTTPS:///x', 'http:localhost/q', 'http://localhost.evil.example/q', ' //collector.example/q'])('treats %p as unavailable', (value) => {
    expect(normalizeEndpoint(value)).toBe('');
  });

  it('accepts https and local http', () => {
    expect(normalizeEndpoint(ENDPOINT)).toBe(ENDPOINT);
    expect(normalizeEndpoint('http://localhost:3000/q')).toBe('http://localhost:3000/q');
    expect(normalizeEndpoint('http://127.0.0.1/q')).toBe('http://127.0.0.1/q');
  });

  it('prefers the block value, so off on the block wins over metadata', () => {
    getMetadata.mockReturnValue(ENDPOINT);
    expect(getFaqQuestionEndpoint('')).toBe(ENDPOINT);
    expect(getFaqQuestionEndpoint('off')).toBe('');
  });
});

describe('sendFaqQuestion', () => {
  it('posts without credentials or redirects and succeeds on a JSON 2xx', async () => {
    global.fetch.mockResolvedValue(response());
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(true);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(options.body)).toEqual(expect.objectContaining({ question: 'Hi?' }));
  });

  it('fails on a redirect', async () => {
    global.fetch.mockRejectedValueOnce(new TypeError('redirect'));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
    global.fetch.mockResolvedValueOnce(response({ redirected: true }));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
    global.fetch.mockResolvedValueOnce(response({ ok: false, type: 'opaqueredirect' }));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
  });

  it('fails on an HTML 200', async () => {
    global.fetch.mockResolvedValue(response({ headers: { get: () => 'text/html' } }));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
  });

  it('fails on unparseable JSON or an error body', async () => {
    global.fetch.mockResolvedValueOnce(response({ json: async () => { throw new SyntaxError('bad'); } }));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
    global.fetch.mockResolvedValueOnce(response({ json: async () => ({ ok: false }) }));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
    global.fetch.mockResolvedValueOnce(response({ json: async () => ({ error: 'spam' }) }));
    await expect(sendFaqQuestion(ENDPOINT, 'Hi?')).resolves.toBe(false);
  });

  it('does not call fetch for a placeholder endpoint', async () => {
    await expect(sendFaqQuestion('TBD', 'Hi?')).resolves.toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('aborts after the timeout', async () => {
    jest.useFakeTimers();
    global.fetch.mockImplementation((url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const pending = sendFaqQuestion(ENDPOINT, 'Hi?', 8000);
    jest.advanceTimersByTime(8000);
    await expect(pending).resolves.toBe(false);
    jest.useRealTimers();
  });
});
