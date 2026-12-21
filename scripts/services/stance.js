/**
 * Stance service adapter. Blocks never call `fetch` for stance responses
 * directly, so the endpoint contract lives in one place.
 *
 * Proposed contract (to be confirmed with the service owner): the endpoint
 * answers a JSON POST with 2xx, `Content-Type: application/json` and a JSON
 * body. A body with `ok: false` or an `error` is a failure. Anything else
 * (HTML 200, redirect, network error, timeout) is a failure too.
 */
import { getMetadata } from '../aem.js';

export const STANCE_TIMEOUT = 8000;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Accepts only explicit absolute https URLs (http only for localhost).
 * Relative strings, placeholders like "TBD" and "off" leave the feature off.
 *
 * @param {string} endpoint
 * @returns {string} Normalized URL, or '' when unusable
 */
export function resolveStanceEndpoint(endpoint) {
  const value = (endpoint || '').trim();
  if (!value || value.toLowerCase() === 'off') return '';
  // Require a literal scheme prefix so `https:placeholder` or `/path` never parse as URLs.
  if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)([:/?#]|$))/i.test(value)) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.href;
  } catch {
    /* not an absolute URL */
  }
  return '';
}

/**
 * Block config wins over the `stance-endpoint` page metadata.
 *
 * @param {string} [blockValue] Endpoint authored in the block
 * @returns {string}
 */
export function getStanceEndpoint(blockValue = '') {
  return resolveStanceEndpoint(blockValue.trim() || getMetadata('stance-endpoint'));
}

/**
 * @typedef {object} StanceResult
 * @property {boolean} ok True only when the service confirmed the save
 * @property {number[]|null} responses Other readers' values (0-100), when returned
 * @property {boolean} illustrative True when the service marks `responses` as sample data
 */

/**
 * @param {unknown} value
 * @returns {number[]|null}
 */
function readResponses(value) {
  if (!Array.isArray(value)) return null;
  const responses = value.filter((item) => Number.isFinite(item) && item >= 0 && item <= 100);
  return responses.length ? responses : null;
}

/**
 * Posts one stance response and returns any results the service sends back.
 * Never throws.
 *
 * @param {{ endpoint: string, payload: object, timeout?: number }} options
 * @returns {Promise<StanceResult>}
 */
export async function sendStance({ endpoint, payload, timeout = STANCE_TIMEOUT } = {}) {
  const failed = { ok: false, responses: null, illustrative: false };
  const url = resolveStanceEndpoint(endpoint);
  if (!url || !payload) return failed;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!resp.ok || resp.redirected || resp.type === 'opaqueredirect') return failed;
    if (!(resp.headers?.get('content-type') || '').includes('application/json')) return failed;
    const data = await resp.json();
    if (!data || typeof data !== 'object' || data.ok === false || data.error) return failed;
    return {
      ok: true,
      responses: readResponses(data.responses),
      illustrative: data.illustrative === true,
    };
  } catch {
    return failed;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Posts one stance response.
 *
 * @param {{ endpoint: string, payload: object }} options
 * @returns {Promise<boolean>} True only when the service confirmed the save
 */
export async function submitStance(options) {
  return (await sendStance(options)).ok;
}
