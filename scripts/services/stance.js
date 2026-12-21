/**
 * Stance service adapter. Blocks never call `fetch` for stance responses
 * directly, so the endpoint contract lives in one place.
 */

const TIMEOUT_MS = 8000;

/**
 * Accepts only absolute http(s) URLs or same-origin paths.
 * @param {string} endpoint
 * @returns {string} Resolved URL, or '' when unusable
 */
export function resolveStanceEndpoint(endpoint) {
  const value = (endpoint || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

/**
 * Posts one stance response as JSON.
 * @param {{ endpoint: string, payload: object }} options
 * @returns {Promise<boolean>} True only when the endpoint answers with a 2xx status
 */
export async function submitStance({ endpoint, payload } = {}) {
  const url = resolveStanceEndpoint(endpoint);
  if (!url || !payload) return false;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      ...(typeof AbortSignal?.timeout === 'function' && { signal: AbortSignal.timeout(TIMEOUT_MS) }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}
