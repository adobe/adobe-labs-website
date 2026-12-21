/**
 * Sends a reader's FAQ question to the Labs team.
 * The endpoint comes from the `faq` block's `Question endpoint` row or the
 * `faq-question-endpoint` page metadata. With no endpoint, the feature is off.
 */
import { getMetadata } from '../aem.js';
import { toSafeHttpUrl } from '../utils/utils.js';

export const FAQ_QUESTION_TIMEOUT = 8000;

/**
 * Resolves the question endpoint. Block config wins over page metadata.
 *
 * @param {string} [blockValue] Endpoint authored in the block
 * @returns {string} Absolute http(s) URL, or an empty string when unset or unsafe
 */
export function getFaqQuestionEndpoint(blockValue = '') {
  return toSafeHttpUrl(blockValue.trim() || getMetadata('faq-question-endpoint'));
}

/**
 * Posts a question. Only the question text and page URL are sent; no
 * personal data is collected or stored.
 *
 * @param {string} endpoint Absolute endpoint URL
 * @param {string} question Question text
 * @param {number} [timeout] Request timeout in milliseconds
 * @returns {Promise<boolean>} True only when the service answers with a 2xx status
 */
export async function sendFaqQuestion(endpoint, question, timeout = FAQ_QUESTION_TIMEOUT) {
  if (!endpoint || !question) return false;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        page: `${window.location.origin}${window.location.pathname}`,
      }),
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeout) : undefined,
    });
    return resp.ok;
  } catch {
    return false;
  }
}
