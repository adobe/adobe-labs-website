/**
 * Sends a reader's research stance to the approved research service.
 * The endpoint comes from the `stance-slider` block's `Endpoint` row or the
 * `stance-endpoint` page metadata. With no endpoint, submitting is off.
 */
import { getMetadata } from '../aem.js';
import { toSafeHttpUrl } from '../utils/utils.js';

export const STANCE_TIMEOUT = 8000;

/**
 * @typedef {object} StanceResult
 * @property {boolean} ok True only when the service answered with a 2xx status
 * @property {number[]|null} responses Other readers' values (0-100), when the service returns them
 * @property {boolean} illustrative True when the service marks `responses` as sample data
 */

/**
 * Resolves the stance endpoint. Block config wins over page metadata.
 *
 * @param {string} [blockValue] Endpoint authored in the block
 * @returns {string} Absolute http(s) URL, or an empty string when unset or unsafe
 */
export function getStanceEndpoint(blockValue = '') {
  return toSafeHttpUrl(blockValue.trim() || getMetadata('stance-endpoint'));
}

/**
 * Keeps only finite numbers within 0-100.
 *
 * @param {unknown} value
 * @returns {number[]|null}
 */
function readResponses(value) {
  if (!Array.isArray(value)) return null;
  const responses = value.filter((item) => Number.isFinite(item) && item >= 0 && item <= 100);
  return responses.length ? responses : null;
}

/**
 * Posts a stance. Only the statement, the chosen value and the page URL are
 * sent; no personal data is collected or stored.
 *
 * @param {string} endpoint Absolute endpoint URL
 * @param {{ statement: string, value: number, answer: string }} stance
 * @param {number} [timeout] Request timeout in milliseconds
 * @returns {Promise<StanceResult>}
 */
export async function submitStance(endpoint, stance, timeout = STANCE_TIMEOUT) {
  const failed = { ok: false, responses: null, illustrative: false };
  if (!endpoint || !Number.isFinite(stance?.value)) return failed;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        statement: stance.statement || '',
        value: stance.value,
        answer: stance.answer || '',
        page: `${window.location.origin}${window.location.pathname}`,
      }),
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeout) : undefined,
    });
    if (!resp.ok) return failed;
    const data = await resp.json().catch(() => ({}));
    return {
      ok: true,
      responses: readResponses(data?.responses),
      illustrative: data?.illustrative === true,
    };
  } catch {
    return failed;
  }
}
