/**
 * Poll service adapter. Sends one poll response to an authored endpoint.
 * The endpoint comes from the block (`Endpoint` row) or the `poll-endpoint`
 * page metadata. Without one, the poll stays unavailable.
 *
 * Request: `POST <endpoint>` with JSON `{ pollId, choice, page }`. No
 * personal data is sent or stored.
 * Response: any 2xx is a recorded response. Results are shown only when the
 * JSON body has `results: [{ choice, percent }]` or `[{ choice, count }]`.
 */
import { getMetadata } from '../aem.js';

export const POLL_TIMEOUT_MS = 8000;

/**
 * @param {string} value Authored endpoint
 * @returns {string} Absolute http(s) URL, or `''`
 */
export function normalizeEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

/**
 * @param {string} [authored] Endpoint authored on the block
 * @returns {string} Block endpoint, else page metadata, else `''`
 */
export function getPollEndpoint(authored = '') {
  return normalizeEndpoint(authored) || normalizeEndpoint(getMetadata('poll-endpoint'));
}

/**
 * @typedef {object} PollResult
 * @property {string} choice Choice label as returned by the service
 * @property {number} percent Whole number, 0 to 100
 */

/**
 * Accepts only well-formed service results. Anything partial or invalid
 * returns `null` so nothing is shown rather than a guess.
 * @param {unknown} payload Parsed response body
 * @returns {PollResult[]|null}
 */
export function normalizeResults(payload) {
  const list = payload && typeof payload === 'object' ? payload.results : null;
  if (!Array.isArray(list) || !list.length) return null;
  const valid = list.every((item) => item && typeof item.choice === 'string' && item.choice.trim()
    && (Number.isFinite(item.percent) || Number.isFinite(item.count)));
  if (!valid) return null;

  if (list.every((item) => Number.isFinite(item.percent))) {
    if (list.some((item) => item.percent < 0 || item.percent > 100)) return null;
    return list.map((item) => ({ choice: item.choice.trim(), percent: Math.round(item.percent) }));
  }
  if (!list.every((item) => Number.isFinite(item.count) && item.count >= 0)) return null;
  const total = list.reduce((sum, item) => sum + item.count, 0);
  if (!total) return null;
  return list.map((item) => ({
    choice: item.choice.trim(),
    percent: Math.round((item.count / total) * 100),
  }));
}

/**
 * @param {{ endpoint: string, pollId: string, choice: string, timeout?: number }} options
 * @returns {Promise<{ ok: boolean, results: PollResult[]|null }>}
 *   `ok` is true only for a 2xx response. Network errors and timeouts
 *   resolve to `{ ok: false }`.
 */
export async function submitPollResponse({
  endpoint, pollId, choice, timeout = POLL_TIMEOUT_MS,
}) {
  const url = normalizeEndpoint(endpoint);
  if (!url || !choice) return { ok: false, results: null };
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ pollId, choice, page: window.location.pathname }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!resp.ok) return { ok: false, results: null };
    const payload = await resp.json().catch(() => null);
    return { ok: true, results: normalizeResults(payload) };
  } catch {
    return { ok: false, results: null };
  }
}
