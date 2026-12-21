/**
 * Ask Adobe Labs service tests.
 */
import { getMetadata } from '../aem.js';
import {
  AssistantError,
  askAssistant,
  getAssistantEndpoint,
  normalizeResponse,
} from './assistant.js';

jest.mock('../aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

const ENDPOINT = 'https://assistant.example.com/ask';
const ORIGIN = window.location.origin;
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

/**
 * Mock `fetch` response.
 * @param {*} body JSON body
 * @param {number} [status]
 */
function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * `fetch` that only settles when its signal aborts.
 */
function hangingFetch() {
  return jest.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
}

afterEach(() => {
  jest.useRealTimers();
  delete global.fetch;
  getMetadata.mockReset();
  getMetadata.mockReturnValue('');
});

describe('getAssistantEndpoint', () => {
  test('is off without metadata', () => {
    expect(getAssistantEndpoint()).toBe('');
  });

  test('reads the endpoint from page metadata', () => {
    getMetadata.mockReturnValue(ENDPOINT);
    expect(getAssistantEndpoint()).toBe(ENDPOINT);
    expect(getMetadata).toHaveBeenCalledWith('labs-assistant-endpoint');
  });

  test.each([
    ['/api/ask', `${ORIGIN}/api/ask`],
    ['http://localhost:3000/ask', 'http://localhost:3000/ask'],
    ['http://example.com/ask', ''],
    ['//evil.example/ask', ''],
    [SCRIPT_URL, ''],
    ['not a url', ''],
  ])('%s → %s', (value, expected) => {
    expect(getAssistantEndpoint(value)).toBe(expected);
  });
});

describe('normalizeResponse', () => {
  const source = { title: 'Project Turntable', url: `${ORIGIN}/sneaks/turntable`, passage: 'Rotate 2D art' };

  test('keeps a cited answer', () => {
    expect(normalizeResponse({ status: 'answered', answer: ' Yes. ', sources: [source] })).toEqual({
      status: 'answered',
      answer: 'Yes.',
      sources: [{ ...source, section: '' }],
    });
  });

  test('an answer without an approved, named source becomes no-answer', () => {
    expect(normalizeResponse({ status: 'answered', answer: 'Trust me.', sources: [] }))
      .toEqual({ status: 'no-answer' });
    expect(normalizeResponse({
      status: 'answered',
      answer: 'Trust me.',
      sources: [
        { title: 'Elsewhere', url: 'https://example.com/page' },
        { title: '', url: `${ORIGIN}/a` },
        { title: 'Script', url: SCRIPT_URL },
      ],
    })).toEqual({ status: 'no-answer' });
  });

  test('accepts labs.adobe.com sources and drops duplicates', () => {
    const result = normalizeResponse({
      status: 'answered',
      answer: 'A',
      sources: [
        { title: 'One', url: 'https://labs.adobe.com/sneaks' },
        { title: 'One again', url: 'https://labs.adobe.com/sneaks' },
      ],
    });
    expect(result.sources).toHaveLength(1);
  });

  test('passes no-answer through and rejects unknown payloads', () => {
    expect(normalizeResponse({ status: 'no-answer', answer: 'ignored' })).toEqual({ status: 'no-answer' });
    expect(() => normalizeResponse({ status: 'maybe' })).toThrow(AssistantError);
    expect(() => normalizeResponse(null)).toThrow(AssistantError);
  });
});

describe('askAssistant', () => {
  test('posts the question and returns the normalized answer', async () => {
    global.fetch = jest.fn().mockResolvedValue(jsonResponse({
      status: 'answered',
      answer: 'A Sneak is an early look.',
      sources: [{ title: 'Sneaks', url: `${ORIGIN}/sneaks` }],
    }));
    const result = await askAssistant(
      { question: '  What is a Sneak? ', scope: 'all', page: '/sneaks' },
      { endpoint: ENDPOINT },
    );
    expect(result.status).toBe('answered');
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(JSON.parse(init.body)).toEqual({ question: 'What is a Sneak?', scope: 'all', page: '/sneaks' });
  });

  test('rejects without an endpoint or question, without calling fetch', async () => {
    global.fetch = jest.fn();
    await expect(askAssistant({ question: 'Hi' })).rejects.toMatchObject({ kind: 'invalid' });
    await expect(askAssistant({ question: '  ' }, { endpoint: ENDPOINT })).rejects.toMatchObject({ kind: 'invalid' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    ['http', () => Promise.resolve(jsonResponse({}, 503))],
    ['network', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['invalid', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('bad')) })],
  ])('reports %s failures', async (kind, impl) => {
    global.fetch = jest.fn(impl);
    await expect(askAssistant({ question: 'Q' }, { endpoint: ENDPOINT })).rejects.toMatchObject({ kind });
  });

  test('times out', async () => {
    jest.useFakeTimers();
    global.fetch = hangingFetch();
    const pending = askAssistant({ question: 'Q' }, { endpoint: ENDPOINT, timeout: 1000 });
    jest.advanceTimersByTime(1000);
    await expect(pending).rejects.toMatchObject({ kind: 'timeout' });
  });

  test('stops when the caller aborts', async () => {
    global.fetch = hangingFetch();
    const controller = new AbortController();
    const pending = askAssistant({ question: 'Q' }, { endpoint: ENDPOINT, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
  });
});
