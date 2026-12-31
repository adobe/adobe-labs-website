/**
 * Reactions service adapter (PRD `spec-reactions`). Sends a reader's
 * reaction choice to the endpoint in the `reactions-endpoint` page
 * metadata. Without a valid endpoint, reactions stay unavailable.
 *
 * Reactions are private: counts are for the Labs team only, so this adapter
 * never reads or returns totals and the UI never shows them.
 *
 * PROVISIONAL contract (blocked on service-owner confirmation):
 * Request: `POST <endpoint>` with JSON `{ page, reaction, previous,
 * requestId }`, where `page` is the page path, `reaction` is one of
 * `REACTION_IDS` or `null` (reaction removed), `previous` is the reaction
 * this page view replaces, or `null`, and `requestId` is a random
 * idempotency key. The caller reuses the key when it retries the same
 * change after an unconfirmed attempt, so the service MUST apply each
 * `requestId` at most once, or a lost response followed by a retry can
 * double-count. No personal data, cookies or credentials are sent.
 * Response: confirmed only for a 2xx, non-redirected `application/json`
 * response whose body is a plain object with `ok: true` (and, if it echoes
 * `requestId`, the same key).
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
    if (url.username || url.password) return '';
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

/** @returns {string} A random idempotency key for one intended change. */
export function createRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isPlainObject = (value) => Boolean(value)
  && typeof value === 'object'
  && Object.getPrototypeOf(value) === Object.prototype;

/**
 * @param {{ endpoint: string, reaction: string|null, previous?: string|null,
 *   requestId: string, page?: string, timeout?: number }} options
 * @returns {Promise<{ ok: boolean, uncertain?: boolean }>} `{ ok: true }`
 *   only for a confirmed save. `{ ok: false, uncertain: false }` when the
 *   change was definitely not applied (not sent, a 4xx refusal, or a JSON
 *   object with `ok: false`);
 *   `{ ok: false, uncertain: true }` when it may have been applied but could
 *   not be confirmed (network error, timeout, redirect, 5xx, or a response
 *   that does not match the confirmation schema).
 */
export async function submitReaction({
  endpoint,
  reaction,
  previous = null,
  requestId,
  page = window.location.pathname,
  timeout = REACTIONS_TIMEOUT_MS,
}) {
  const rejected = { ok: false, uncertain: false };
  const unconfirmed = { ok: false, uncertain: true };
  const url = normalizeEndpoint(endpoint);
  if (!url || !isKnown(reaction) || !isKnown(previous)) return rejected;
  if (typeof requestId !== 'string' || !requestId) return rejected;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        page, reaction, previous, requestId,
      }),
      redirect: 'error',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!resp) return unconfirmed;
    if (!resp.ok && resp.status >= 400 && resp.status < 500) return rejected;
    if (!resp.ok || resp.redirected || resp.type === 'opaqueredirect') return unconfirmed;
    const type = resp.headers?.get?.('content-type') || '';
    if (!type.toLowerCase().includes('application/json')) return unconfirmed;
    const payload = await resp.json();
    if (!isPlainObject(payload)) return unconfirmed;
    if (payload.ok === false) return rejected;
    if (payload.ok !== true || payload.error) return unconfirmed;
    if ('requestId' in payload && payload.requestId !== requestId) return unconfirmed;
    return { ok: true };
  } catch {
    return unconfirmed;
  } finally {
    clearTimeout(timer);
  }
}
