/**
 * Topic vote service adapter. The endpoint comes from the `topic-vote` block
 * config (`endpoint` row), falling back to `topic-vote-endpoint` page metadata.
 * No endpoint means voting stays off. Nothing is stored locally.
 */
import { getMetadata } from '../aem.js';

export const TIMEOUT_MS = 8000;

/**
 * Accepts https URLs, same-origin paths, and http on localhost for local testing.
 * @param {string} value
 * @returns {string} Absolute endpoint URL, or `''` when unusable
 */
export function normalizeEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.href);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url.href;
    return '';
  } catch {
    return '';
  }
}

/**
 * @param {string} [blockEndpoint] Endpoint authored in the block
 * @returns {string}
 */
export function resolveEndpoint(blockEndpoint) {
  return normalizeEndpoint(blockEndpoint) || normalizeEndpoint(getMetadata('topic-vote-endpoint'));
}

/**
 * Posts the selected topics. Resolves true only for a 2xx response from the
 * configured endpoint itself; redirects are treated as failures.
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
    return resp.ok && !resp.redirected && resp.type !== 'opaqueredirect';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
