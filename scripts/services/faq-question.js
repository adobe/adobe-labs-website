/**
 * Sends a reader's FAQ question to the Labs team.
 * The endpoint comes from the `faq` block's `Question endpoint` row or the
 * `faq-question-endpoint` page metadata. With no valid endpoint the feature
 * is off.
 *
 * Proposed contract (to be confirmed with the service owner):
 * `POST <endpoint>` with JSON `{ question, page }`. Success is a 2xx,
 * non-redirected response with a JSON body that does not contain
 * `ok: false` or an `error`. Anything else is a failure.
 */
import { getMetadata } from '../aem.js';

export const FAQ_QUESTION_TIMEOUT = 8000;

// Literal forms only: `new URL()` would rewrite e.g. `https:collector.example`.
const HTTPS_FORM = /^https:\/\/[^/]/i;
const LOCAL_HTTP_FORM = /^http:\/\/(localhost|127\.0\.0\.1)(?=[:/?#]|$)/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Accepts only an explicit absolute https URL (http for localhost only).
 * Relative strings, placeholders such as "TBD", and "off" are unavailable.
 *
 * @param {string} value Authored endpoint
 * @returns {string} Endpoint URL, or `''`
 */
export function normalizeEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.toLowerCase() === 'off') return '';
  if (!HTTPS_FORM.test(raw) && !LOCAL_HTTP_FORM.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.href;
  } catch {
    /* not an absolute URL */
  }
  return '';
}

/**
 * Resolves the question endpoint. A block value, when authored, wins over
 * page metadata (so `off` on the block turns the feature off).
 *
 * @param {string} [blockValue] Endpoint authored in the block
 * @returns {string}
 */
export function getFaqQuestionEndpoint(blockValue = '') {
  const authored = String(blockValue || '').trim();
  return normalizeEndpoint(authored || getMetadata('faq-question-endpoint'));
}

/**
 * Posts a question. Only the question text and page URL are sent; no
 * personal data is collected or stored.
 *
 * @param {string} endpoint Endpoint URL
 * @param {string} question Question text
 * @param {number} [timeout] Request timeout in milliseconds
 * @returns {Promise<boolean>} True only when the contract above is met
 */
export async function sendFaqQuestion(endpoint, question, timeout = FAQ_QUESTION_TIMEOUT) {
  const url = normalizeEndpoint(endpoint);
  if (!url || !question) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        question,
        page: `${window.location.origin}${window.location.pathname}`,
      }),
      redirect: 'error',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!resp.ok || resp.redirected || resp.type === 'opaqueredirect') return false;
    const type = resp.headers?.get?.('content-type') || '';
    if (!type.toLowerCase().includes('application/json')) return false;
    const body = await resp.json();
    if (!body || typeof body !== 'object') return false;
    return body.ok !== false && !body.error;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
