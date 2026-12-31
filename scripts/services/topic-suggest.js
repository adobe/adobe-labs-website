/**
 * Sends a visitor's research topic suggestion to an authored endpoint.
 * The endpoint comes from the block's `Endpoint` row or the
 * `topic-suggest-endpoint` page metadata. Nothing is stored locally.
 */

export const TOPIC_MAX_LENGTH = 200;
export const SUBMIT_TIMEOUT_MS = 8000;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Requires an explicit absolute https URL (http only on localhost). Relative
 * strings are never resolved against the page, so placeholders such as `TBD`
 * or `off` leave the feature unavailable.
 * @param {string} value Authored endpoint
 * @returns {string} Absolute URL, or `''` when missing, a placeholder or unsafe
 */
export function resolveEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.toLowerCase() === 'off' || !/^https?:\/\//i.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.href;
  } catch {
    /* invalid URL */
  }
  return '';
}

/**
 * @param {string} value Raw input
 * @returns {string} Trimmed topic with internal whitespace collapsed
 */
export function normalizeTopic(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/**
 * Proposed contract, to be confirmed with the service owner: delivery is
 * confirmed only by a non-redirected 2xx JSON response whose body parses and
 * does not report `ok: false` or an `error`.
 * @param {Response} resp
 * @returns {Promise<boolean>}
 */
async function confirmsDelivery(resp) {
  if (!resp?.ok || resp.redirected || resp.type === 'opaqueredirect') return false;
  const type = resp.headers?.get?.('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) return false;
  const body = await resp.json();
  if (!body || typeof body !== 'object') return false;
  return body.ok !== false && !body.error;
}

/**
 * Posts a topic. Resolves true only when the service confirms delivery.
 * Redirects, non-JSON bodies, network errors and timeouts resolve false.
 * @param {string} endpoint Resolved endpoint URL
 * @param {string} topic Normalized topic
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<boolean>}
 */
export async function submitTopic(endpoint, topic, { timeout = SUBMIT_TIMEOUT_MS } = {}) {
  if (!endpoint || !topic || topic.length > TOPIC_MAX_LENGTH) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ topic, page: window.location.pathname }),
      signal: controller.signal,
    });
    return await confirmsDelivery(resp);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}
