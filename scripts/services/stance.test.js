import {
  getStanceEndpoint, resolveStanceEndpoint, sendStance, submitStance,
} from './stance.js';
import { getMetadata } from '../aem.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

const ENDPOINT = 'https://research.example.com/stance';
const OPTIONS = { endpoint: ENDPOINT, payload: { value: 70, answer: 'Agree' } };

function response({
  ok = true, redirected = false, type = 'application/json', body = {},
} = {}) {
  return {
    ok,
    redirected,
    headers: new Headers({ 'Content-Type': type }),
    json: () => (typeof body === 'string' ? Promise.reject(new SyntaxError('bad json')) : Promise.resolve(body)),
  };
}

describe('stance service', () => {
  afterEach(() => {
    delete global.fetch;
    jest.clearAllMocks();
  });

  it('accepts only explicit https endpoints, or http on localhost', () => {
    expect(resolveStanceEndpoint(ENDPOINT)).toBe(ENDPOINT);
    expect(resolveStanceEndpoint('http://localhost:3000/stance')).toBe('http://localhost:3000/stance');
    ['', 'off', 'OFF', 'TBD', '/api/stance', 'https:placeholder', 'https:/research.example.com',
      'http://localhost.evil.com/stance', '//research.example.com/stance', 'http://research.example.com/stance', 'ftp://example.com/a']
      .forEach((value) => expect(resolveStanceEndpoint(value)).toBe(''));
    // eslint-disable-next-line no-script-url
    expect(resolveStanceEndpoint('javascript:alert(1)')).toBe('');
  });

  it('prefers the block value over page metadata', () => {
    getMetadata.mockReturnValue('https://meta.example.com/stance');
    expect(getStanceEndpoint('https://block.example.com/stance')).toBe('https://block.example.com/stance');
    expect(getStanceEndpoint('')).toBe('https://meta.example.com/stance');
  });

  it('posts JSON without credentials or redirects and returns results', async () => {
    global.fetch = jest.fn(() => Promise.resolve(response({ body: { responses: [10, 'x', 90], illustrative: true } })));
    await expect(sendStance(OPTIONS)).resolves.toEqual({
      ok: true, responses: [10, 90], illustrative: true,
    });
    expect(global.fetch).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      body: JSON.stringify(OPTIONS.payload),
      signal: expect.any(AbortSignal),
    }));
    await expect(submitStance(OPTIONS)).resolves.toBe(true);
  });

  it.each([
    ['a redirect', () => Promise.resolve(response({ redirected: true }))],
    ['an opaque redirect', () => Promise.resolve({ ...response(), type: 'opaqueredirect' })],
    ['a blocked redirect', () => Promise.reject(new TypeError('redirect'))],
    ['an HTML 200 page', () => Promise.resolve(response({ type: 'text/html', body: '<html>' }))],
    ['unparseable JSON', () => Promise.resolve(response({ body: 'oops' }))],
    ['a non-2xx status', () => Promise.resolve(response({ ok: false }))],
    ['a body with ok: false', () => Promise.resolve(response({ body: { ok: false } }))],
    ['a body with an error', () => Promise.resolve(response({ body: { error: 'nope' } }))],
  ])('treats %s as failure', async (_, impl) => {
    global.fetch = jest.fn(impl);
    await expect(sendStance(OPTIONS)).resolves.toEqual(expect.objectContaining({ ok: false }));
    await expect(submitStance(OPTIONS)).resolves.toBe(false);
  });

  it('does not call fetch for a placeholder endpoint', async () => {
    global.fetch = jest.fn();
    await expect(submitStance({ endpoint: 'TBD', payload: {} })).resolves.toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('times out as a failure', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const pending = sendStance({ ...OPTIONS, timeout: 50 });
    jest.advanceTimersByTime(50);
    await expect(pending).resolves.toEqual(expect.objectContaining({ ok: false }));
    jest.useRealTimers();
  });
});
