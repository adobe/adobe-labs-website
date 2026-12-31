/**
 * Topic vote service adapter. The endpoint comes from the `topic-vote` block
 * config (`endpoint` row), falling back to `topic-vote-endpoint` page metadata.
 * No endpoint means voting stays off. Nothing is stored locally.
 */
import { getMetadata } from '../aem.js';

export const TIMEOUT_MS = 8000;

const OFF_VALUES = ['', 'off', 'none', 'false', 'disabled'];

/**
 * Accepts only explicit absolute https URLs, plus http on localhost for local
 * testing. Relative strings are never resolved against the page, so
 * placeholders such as "TBD" leave voting off.
 * @param {string} value
 * @returns {string} Absolute endpoint URL, or `''` when unusable
 */
export function normalizeEndpoint(value) {
  const raw = String(value || '').trim();
  if (OFF_VALUES.includes(raw.toLowerCase())) return '';
  try {
    const url = new URL(raw);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url.href;
    return '';
  } catch {
    return '';
  }
}

/**
 * The block endpoint wins; an explicit "off" in the block keeps voting off
 * even if page metadata has an endpoint.
 * @param {string} [blockEndpoint] Endpoint authored in the block
 * @returns {string}
 */
export function resolveEndpoint(blockEndpoint) {
  const authored = String(blockEndpoint || '').trim();
  if (authored) return normalizeEndpoint(authored);
  return normalizeEndpoint(getMetadata('topic-vote-endpoint'));
}

/**
 * Posts the selected topics. Proposed contract (to be confirmed with the
 * service owner): success only for a non-redirected 2xx JSON response whose
 * body parses and doesn't carry `ok: false` or an `error`. Everything else,
 * including an HTML 200, is a failure.
 * @param {string} endpoint
 * @param {{ topics: { id: string, label: string }[], page?: string }} vote
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<boolean>}
 */
export async function submitTopicVote(endpoint, vote, { timeout = TIMEOUT_MS } = {}) {
  if (!endpoint || !vote?.topics?.length) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      // A redirect could land on any 200 page; only the configured endpoint counts.
      redirect: 'error',
      body: JSON.stringify({
        topics: vote.topics.map(({ id }) => id),
        labels: vote.topics.map(({ label }) => label),
        page: vote.page || window.location.pathname,
      }),
      signal: controller.signal,
    });
    if (!resp.ok || resp.redirected || resp.type === 'opaqueredirect') return false;
    const type = resp.headers?.get?.('content-type') || '';
    if (!type.toLowerCase().includes('application/json')) return false;
    const body = await resp.json();
    if (body && typeof body === 'object' && (body.ok === false || body.error)) return false;
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
