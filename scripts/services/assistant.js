/**
 * @file Ask Adobe Labs service adapter. The only place the assistant talks to
 * the network. The endpoint comes from `labs-assistant-endpoint` page metadata
 * (set per page or site-wide in bulk metadata). Without it the assistant is off.
 *
 * Request: `POST <endpoint>` with JSON `{ question, scope, page }`.
 * Response: JSON `{ status: 'answered', answer, sources: [{ title, url,
 * section?, passage? }] }` or `{ status: 'no-answer' }`.
 *
 * An answer is only returned when it cites at least one approved public Labs
 * source. Anything else is reported as "no answer", never shown uncited.
 */
import { getMetadata } from '../aem.js';
import { isExternalLink, toSafeHttpUrl } from '../utils/utils.js';

/** Page metadata key that turns the assistant on. */
export const ENDPOINT_META = 'labs-assistant-endpoint';

/** Default request timeout in milliseconds. */
export const DEFAULT_TIMEOUT = 20000;

/** Longest question sent to the service, matching the field's `maxlength`. */
export const MAX_QUESTION_LENGTH = 200;

/** Most sources shown with one answer. */
const MAX_SOURCES = 5;

/** Longest answer text accepted from the service. */
const MAX_ANSWER_LENGTH = 4000;

/**
 * Failure from the assistant service.
 * `kind` is `timeout`, `aborted`, `network`, `http`, or `invalid`.
 */
export class AssistantError extends Error {
  /**
   * @param {'timeout'|'aborted'|'network'|'http'|'invalid'} kind Failure kind
   * @param {string} [message] Developer-facing detail
   */
  constructor(kind, message = kind) {
    super(message);
    this.name = 'AssistantError';
    this.kind = kind;
  }
}

/**
 * Configured endpoint as an absolute URL, or empty when the assistant is off.
 * Accepts `https:` URLs and same-origin root-relative paths (`/api/...`).
 * Plain `http:` is allowed only for localhost development.
 *
 * @param {string} [value] Raw endpoint, defaults to page metadata
 * @returns {string}
 */
export function getAssistantEndpoint(value = getMetadata(ENDPOINT_META)) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/') && !raw.startsWith('//')) return toSafeHttpUrl(raw);
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return url.href;
  } catch { /* not a URL */ }
  return '';
}

/**
 * Whether a URL is an approved public Labs page: this site, labs.adobe.com,
 * or this project's preview/live hosts.
 *
 * @param {string} url Absolute URL
 * @returns {boolean}
 */
function isApprovedSourceUrl(url) {
  return Boolean(url) && !isExternalLink({ getAttribute: () => url });
}

/**
 * Trimmed single-line string, or empty.
 *
 * @param {*} value Candidate
 * @param {number} [max] Longest allowed length
 * @returns {string}
 */
function cleanText(value, max = 300) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Validated sources: named, approved Labs URLs only, deduplicated.
 *
 * @param {*} sources Raw `sources` from the service
 * @returns {{ title: string, url: string, section: string, passage: string }[]}
 */
export function normalizeSources(sources) {
  if (!Array.isArray(sources)) return [];
  const seen = new Set();
  return sources.flatMap((source) => {
    const title = cleanText(source?.title, 160);
    const url = toSafeHttpUrl(typeof source?.url === 'string' ? source.url : '');
    if (!title || !url || !isApprovedSourceUrl(url) || seen.has(url)) return [];
    seen.add(url);
    return [{
      title,
      url,
      section: cleanText(source.section, 120),
      passage: cleanText(source.passage, 300),
    }];
  }).slice(0, MAX_SOURCES);
}

/**
 * Turns a service payload into a cited answer or an honest "no answer".
 *
 * @param {*} payload Parsed JSON
 * @returns {{ status: 'answered', answer: string, sources: object[] }
 *   | { status: 'no-answer' }}
 * @throws {AssistantError} When the payload is not a recognized response
 */
export function normalizeResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new AssistantError('invalid', 'Response is not an object');
  }
  if (payload.status === 'no-answer') return { status: 'no-answer' };
  if (payload.status !== 'answered') {
    throw new AssistantError('invalid', 'Unknown response status');
  }
  const answer = typeof payload.answer === 'string'
    ? payload.answer.trim().slice(0, MAX_ANSWER_LENGTH)
    : '';
  const sources = normalizeSources(payload.sources);
  // Never show an uncited answer.
  if (!answer || !sources.length) return { status: 'no-answer' };
  return { status: 'answered', answer, sources };
}

/**
 * Asks the assistant a question.
 *
 * @param {{ question: string, scope?: 'page'|'all', page?: string }} query
 * @param {{ endpoint?: string, signal?: AbortSignal, timeout?: number }} [options]
 * @returns {Promise<{ status: 'answered', answer: string, sources: object[] }
 *   | { status: 'no-answer' }>}
 * @throws {AssistantError}
 */
export async function askAssistant(query, options = {}) {
  const endpoint = options.endpoint || getAssistantEndpoint();
  if (!endpoint) throw new AssistantError('invalid', 'No assistant endpoint is configured');
  const question = cleanText(query?.question, MAX_QUESTION_LENGTH);
  if (!question) throw new AssistantError('invalid', 'Question is empty');

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeout ?? DEFAULT_TIMEOUT);
  const onAbort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });

  const failure = (kind, message) => new AssistantError(timedOut ? 'timeout' : kind, message);

  try {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          question,
          scope: query.scope === 'all' ? 'all' : 'page',
          page: query.page || window.location.pathname,
        }),
        credentials: 'omit',
        signal: controller.signal,
      });
    } catch (error) {
      throw failure(controller.signal.aborted ? 'aborted' : 'network', error?.message);
    }
    if (controller.signal.aborted) throw failure('aborted');
    if (!response.ok) throw failure('http', `HTTP ${response.status}`);
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw failure(controller.signal.aborted ? 'aborted' : 'invalid', error?.message);
    }
    if (controller.signal.aborted) throw failure('aborted');
    return normalizeResponse(payload);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}
