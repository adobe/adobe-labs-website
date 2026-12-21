/**
 * Service adapter for passage reactions sent from the highlight feature.
 *
 * The endpoint comes from page metadata (`labs-highlight-endpoint`). Without
 * one, `getReactionEndpoint` returns `''` and the feature hides its reaction
 * buttons. Only the reaction, the selected passage and the page it came from
 * are sent: no identifiers, cookies or personal data.
 *
 * Request: `POST <endpoint>` with JSON
 * `{ reaction, passage, path, title }`.
 * Success: any 2xx response. Everything else is an error the caller shows.
 */
import { getMetadata } from '../aem.js';
import { toSafeHttpUrl } from '../utils/utils.js';

export const REACTION_ENDPOINT_META = 'labs-highlight-endpoint';
export const REACTION_TIMEOUT_MS = 8000;

/**
 * @param {Document} [doc]
 * @returns {string} Absolute http(s) endpoint, or `''` when none is configured
 */
export function getReactionEndpoint(doc = document) {
  return toSafeHttpUrl(getMetadata(REACTION_ENDPOINT_META, doc).trim());
}

/**
 * Sends one passage reaction.
 *
 * @param {string} endpoint Absolute endpoint from `getReactionEndpoint`
 * @param {{ reaction: string, passage: string, path: string, title: string }} payload
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<void>} Resolves only on a 2xx response
 * @throws {Error} On a missing endpoint, a non-2xx response, a network error or a timeout
 */
export async function submitReaction(endpoint, payload, { timeout = REACTION_TIMEOUT_MS } = {}) {
  if (!endpoint) throw new Error('No reaction endpoint configured');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({
        reaction: payload.reaction,
        passage: payload.passage,
        path: payload.path,
        title: payload.title,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`Reaction request failed: ${resp.status}`);
  } finally {
    window.clearTimeout(timer);
  }
}
