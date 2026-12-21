/**
 * Sends a visitor's research topic suggestion to an authored endpoint.
 * The endpoint comes from the block's `Endpoint` row or the
 * `topic-suggest-endpoint` page metadata. Nothing is stored locally.
 */

export const TOPIC_MAX_LENGTH = 200;
export const SUBMIT_TIMEOUT_MS = 8000;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Accepts https URLs, plus http on localhost for local testing.
 * @param {string} value Authored endpoint
 * @returns {string} Absolute URL, or `''` when missing or unsafe
 */
export function resolveEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.href);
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
 * Posts a topic. Resolves true only when the service answers with a 2xx.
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, page: window.location.pathname }),
      signal: controller.signal,
    });
    return Boolean(resp?.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}
