/**
 * Service adapter for passage reactions sent from the highlight feature.
 *
 * The endpoint comes from page metadata (`labs-highlight-endpoint`). It must be
 * an explicit absolute https URL (http only for localhost/127.0.0.1); empty,
 * `off`, relative or placeholder values such as `TBD` leave reactions off.
 * Only the reaction, the selected passage and the page it came from are sent:
 * no identifiers, cookies or personal data.
 *
 * Proposed contract, to be confirmed with the service owner:
 * Request: `POST <endpoint>` with JSON `{ reaction, passage, path, title }`.
 * Success: a 2xx, non-redirected `application/json` response whose body parses
 * and has neither `ok: false` nor an `error`. Everything else is a failure.
 */
import { getMetadata } from '../aem.js';

export const REACTION_ENDPOINT_META = 'labs-highlight-endpoint';
export const REACTION_TIMEOUT_MS = 8000;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * @param {string} value Authored endpoint
 * @returns {string} The URL when it is explicit absolute https (or local http), else `''`
 */
export function toServiceUrl(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.toLowerCase() === 'off') return '';
  // Require the literal scheme so forms like `https:example.com` are rejected.
  if (!/^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1)(?:[:/?#]|$))/i.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.href;
  } catch {
    /* relative or invalid: unavailable */
  }
  return '';
}

/**
 * @param {Document} [doc]
 * @returns {string} Endpoint, or `''` when reactions are unavailable
 */
export function getReactionEndpoint(doc = document) {
  return toServiceUrl(getMetadata(REACTION_ENDPOINT_META, doc));
}

/**
 * Sends one passage reaction.
 *
 * @param {string} endpoint Endpoint from `getReactionEndpoint`
 * @param {{ reaction: string, passage: string, path: string, title: string }} payload
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<object>} The parsed JSON body, only on success
 * @throws {Error} On a missing endpoint, a redirect, a non-2xx or non-JSON
 *   response, an error body, a network error or a timeout
 */
export async function submitReaction(endpoint, payload, { timeout = REACTION_TIMEOUT_MS } = {}) {
  if (!endpoint) throw new Error('No reaction endpoint configured');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      body: JSON.stringify({
        reaction: payload.reaction,
        passage: payload.passage,
        path: payload.path,
        title: payload.title,
      }),
      signal: controller.signal,
    });
    if (!resp.ok || resp.redirected || resp.type === 'opaqueredirect') {
      throw new Error(`Reaction request failed: ${resp.status}`);
    }
    if (!(resp.headers?.get('content-type') || '').toLowerCase().includes('application/json')) {
      throw new Error('Reaction response was not JSON');
    }
    // Still inside the timeout: a stalled body aborts too.
    const body = await resp.json();
    if (!body || typeof body !== 'object' || body.ok === false || body.error) {
      throw new Error('Reaction service reported an error');
    }
    return body;
  } finally {
    window.clearTimeout(timer);
  }
}
