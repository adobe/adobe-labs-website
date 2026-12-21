/**
 * Reactions service adapter (PRD `spec-reactions`). Sends a reader's
 * reaction choice to the endpoint in the `reactions-endpoint` page
 * metadata. Without a valid endpoint, reactions stay unavailable.
 *
 * Reactions are private: counts are for the Labs team only, so this adapter
 * never reads or returns totals and the UI never shows them.
 *
 * Proposed contract (to be confirmed with the service owner):
 * Request: `POST <endpoint>` with JSON `{ page, reaction, previous }`, where
 * `page` is the page path, `reaction` is one of `REACTION_IDS` or `null`
 * (reaction removed), and `previous` is the reaction this page view
 * replaces, or `null`. No personal data, cookies or credentials are sent.
 * Response: saved only for a 2xx, non-redirected `application/json` response
 * whose body parses to an object with neither `ok: false` nor `error`.
 */
import { getMetadata } from '../aem.js';

export const REACTIONS_TIMEOUT_MS = 8000;

/** Stable ids for the shared reaction set, in display order. */
export const REACTION_IDS = Object.freeze([
  'thumbs-up',
  'thumbs-down',
  'love-it',
  'made-me-think',
  'mind-blown',
]);

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/**
 * @param {string} value Authored endpoint
 * @returns {string} Absolute https URL (http only for localhost), or `''`
 *   for anything else (`off`, `TBD`, relative paths, other schemes).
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
 * @param {Document} [doc]
 * @returns {string} Endpoint from `reactions-endpoint` metadata, or `''`
 */
export function getReactionsEndpoint(doc = document) {
  return normalizeEndpoint(getMetadata('reactions-endpoint', doc));
}

const isKnown = (id) => id === null || REACTION_IDS.includes(id);

/**
 * @param {{ endpoint: string, reaction: string|null, previous?: string|null,
 *   page?: string, timeout?: number }} options
 * @returns {Promise<{ ok: boolean }>} Every failure (network, timeout,
 *   redirect, non-JSON, `ok: false`, unknown reaction) resolves to
 *   `{ ok: false }`.
 */
export async function submitReaction({
  endpoint,
  reaction,
  previous = null,
  page = window.location.pathname,
  timeout = REACTIONS_TIMEOUT_MS,
}) {
  const failure = { ok: false };
  const url = normalizeEndpoint(endpoint);
  if (!url || !isKnown(reaction) || !isKnown(previous)) return failure;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ page, reaction, previous }),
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
    return { ok: true };
  } catch {
    return failure;
  } finally {
    clearTimeout(timer);
  }
}
