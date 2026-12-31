/**
 * Stance service adapter. Blocks never call `fetch` for stance responses
 * directly, so the endpoint contract lives in one place.
 *
 * Proposed contract (to be confirmed with the service owner): POST JSON,
 * answer 2xx with `application/json`. A body with `ok: false` or `error`
 * is a failure. Responses carrying the same `responseId` are upserts.
 */

const TIMEOUT_MS = 8000;
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/**
 * Accepts only explicit absolute https URLs (http only for localhost).
 * Relative strings and placeholders such as "TBD" or "off" are unavailable.
 * @param {string} endpoint
 * @returns {string} URL, or '' when unavailable
 */
export function resolveStanceEndpoint(endpoint) {
  const value = String(endpoint || '').trim();
  if (!value || value.toLowerCase() === 'off') return '';
  // Require the literal scheme so strings such as "https:placeholder" never parse as URLs.
  if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$))/i.test(value)) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname)) return url.href;
  } catch {
    // Not an absolute URL.
  }
  return '';
}

/**
 * Posts one stance response as JSON.
 * @param {{ endpoint: string, payload: object }} options
 * @returns {Promise<boolean>} True only for a confirmed JSON success response
 */
export async function submitStance({ endpoint, payload } = {}) {
  const url = resolveStanceEndpoint(endpoint);
  if (!url || !payload) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!resp.ok || resp.redirected || resp.type === 'opaqueredirect') return false;
    if (!(resp.headers?.get('content-type') || '').includes('application/json')) return false;
    const body = await resp.json();
    return !!body && typeof body === 'object' && body.ok !== false && !body.error;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
