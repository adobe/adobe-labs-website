/**
 * Poll service adapter. Sends one poll response to an authored endpoint.
 * The endpoint comes from the block (`Endpoint` row) or the `poll-endpoint`
 * page metadata. Without a valid one, the poll stays unavailable.
 *
 * Proposed contract (to be confirmed with the service owner):
 * Request: `POST <endpoint>` with JSON `{ pollId, choice, page }`. No
 * personal data or credentials are sent.
 * Response: recorded only for a 2xx, non-redirected `application/json`
 * response whose body parses and has neither `ok: false` nor `error`.
 * Results are shown only when the body has `results: [{ choice, percent }]`,
 * or `[{ choice, count }]` together with a `total` or a count for every
 * authored choice.
 */
import { getMetadata } from '../aem.js';

export const POLL_TIMEOUT_MS = 8000;

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/**
 * @param {string} value Authored endpoint
 * @returns {string} Absolute https URL (http only for localhost), or `''`
 */
export function normalizeEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname)) return url.href;
    return '';
  } catch {
    return '';
  }
}

/**
 * @param {string} [authored] Endpoint authored on the block
 * @returns {string} The block endpoint when one is authored (an invalid
 *   value such as `Off`, `TBD` or a relative path gives `''`); page metadata
 *   only when the block has none.
 */
export function getPollEndpoint(authored = '') {
  const raw = String(authored || '').trim();
  return raw ? normalizeEndpoint(raw) : normalizeEndpoint(getMetadata('poll-endpoint'));
}

/**
 * @typedef {object} PollResult
 * @property {string} choice Choice label as returned by the service
 * @property {number} percent Whole number, 0 to 100
 */

const sameChoice = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Accepts only well-formed service results. Service percentages are used
 * as given. Counts become percentages only when the denominator is known:
 * a service `total`, or a count for every authored choice. Anything else
 * returns `null` so nothing is shown rather than a guess.
 * @param {unknown} payload Parsed response body
 * @param {string[]} [choices] Authored choices
 * @returns {PollResult[]|null}
 */
export function normalizeResults(payload, choices = []) {
  const list = payload && typeof payload === 'object' ? payload.results : null;
  if (!Array.isArray(list) || !list.length) return null;
  if (!list.every((item) => item && typeof item.choice === 'string' && item.choice.trim())) {
    return null;
  }

  if (list.every((item) => Number.isFinite(item.percent))) {
    if (list.some((item) => item.percent < 0 || item.percent > 100)) return null;
    return list.map((item) => ({ choice: item.choice.trim(), percent: Math.round(item.percent) }));
  }

  if (!list.every((item) => Number.isFinite(item.count) && item.count >= 0)) return null;
  const sum = list.reduce((acc, item) => acc + item.count, 0);
  let total = null;
  if (Number.isFinite(payload.total) && payload.total > 0 && payload.total >= sum) {
    total = payload.total;
  } else {
    const complete = choices.length > 0
      && choices.every((choice) => list.some((item) => sameChoice(item.choice, choice)));
    if (complete && sum > 0) total = sum;
  }
  if (!total) return null;
  return list.map((item) => ({
    choice: item.choice.trim(),
    percent: Math.round((item.count / total) * 100),
  }));
}

/**
 * @param {{ endpoint: string, pollId: string, choice: string,
 *   choices?: string[], timeout?: number }} options
 * @returns {Promise<{ ok: boolean, results: PollResult[]|null }>}
 *   Every failure (network, timeout, redirect, non-JSON, `ok: false`)
 *   resolves to `{ ok: false }`.
 */
export async function submitPollResponse({
  endpoint, pollId, choice, choices = [], timeout = POLL_TIMEOUT_MS,
}) {
  const failure = { ok: false, results: null };
  const url = normalizeEndpoint(endpoint);
  if (!url || !choice) return failure;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ pollId, choice, page: window.location.pathname }),
      redirect: 'error',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!resp || !resp.ok || resp.redirected || resp.type === 'opaqueredirect') return failure;
    const type = resp.headers?.get?.('content-type') || '';
    if (!type.toLowerCase().includes('application/json')) return failure;
    const payload = await resp.json();
    if (!payload || typeof payload !== 'object') return failure;
    if (payload.ok === false || payload.error) return failure;
    return { ok: true, results: normalizeResults(payload, choices) };
  } catch {
    return failure;
  } finally {
    clearTimeout(timer);
  }
}
