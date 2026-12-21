/**
 * Comments service adapter. Sends one reader comment to the feedback
 * endpoint named by the `comments-endpoint` page metadata. Without a valid
 * endpoint the Comment action is not offered.
 *
 * Proposed contract (to be confirmed with the service owner):
 * Request: `POST <endpoint>` with JSON
 * `{ comment, page, title, passage? }`. `page` is the path only (no query
 * or hash) and no Referer is sent. No name, email, account, cookie or other personal data is sent,
 * and nothing is stored on the device.
 * Response: delivered only for a 2xx, non-redirected `application/json`
 * response whose body parses to an object (not an array) and has neither `ok: false` nor `error`.
 * Comments are private feedback to the Labs team; there is no read endpoint
 * and other readers' comments are never shown.
 */
import { getMetadata } from '../aem.js';

export const COMMENTS_TIMEOUT_MS = 8000;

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
    // Fetch rejects URLs with embedded credentials.
    if (url.username || url.password) return '';
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname)) return url.href;
    return '';
  } catch {
    return '';
  }
}

/**
 * @returns {string} Valid endpoint from `comments-endpoint` metadata, or `''`
 *   (empty, `off`, `TBD`, relative paths and plain http are unavailable).
 */
export function getCommentsEndpoint() {
  return normalizeEndpoint(getMetadata('comments-endpoint'));
}

/**
 * @param {{ endpoint: string, comment: string, passage?: string,
 *   timeout?: number }} options
 * @returns {Promise<{ ok: boolean }>} Every failure (network, timeout,
 *   redirect, non-JSON, `ok: false`, `error`) resolves to `{ ok: false }`.
 */
export async function submitComment({
  endpoint, comment, passage = '', timeout = COMMENTS_TIMEOUT_MS,
}) {
  const failure = { ok: false };
  const url = normalizeEndpoint(endpoint);
  const text = String(comment || '').trim();
  if (!url || !text) return failure;

  const payload = { comment: text, page: window.location.pathname, title: document.title };
  const context = String(passage || '').trim();
  if (context) payload.passage = context;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!resp || !resp.ok || resp.redirected || resp.type === 'opaqueredirect') return failure;
    const type = resp.headers?.get?.('content-type') || '';
    if (!type.toLowerCase().includes('application/json')) return failure;
    const body = await resp.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return failure;
    if (body.ok === false || body.error) return failure;
    return { ok: true };
  } catch {
    return failure;
  } finally {
    clearTimeout(timer);
  }
}
