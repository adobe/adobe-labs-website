/**
 * @file Ask Adobe Labs service adapter. The only place the assistant talks to
 * the network. The endpoint comes from `labs-assistant-endpoint` page metadata
 * (set per page or site-wide in bulk metadata). Without a valid absolute
 * endpoint the assistant is off.
 *
 * Proposed contract (to be confirmed with the service owner):
 * - Request: `POST <endpoint>` with JSON `{ question, scope, page }`.
 * - Success: 2xx, not redirected, `Content-Type: application/json`, body
 *   `{ status: 'answered', answer, sources: [{ title, url, section?, passage? }] }`
 *   or `{ status: 'no-answer' }`. A body with `ok: false` or `error` is a failure.
 *
 * An answer is only returned when it cites at least one canonical
 * `https://labs.adobe.com` page that is listed in the published `/query-index.json`
 * (not a draft, not `noindex`). Anything else is reported as "no answer".
 */
import { getMetadata } from '../aem.js';

/** Page metadata key that turns the assistant on. */
export const ENDPOINT_META = 'labs-assistant-endpoint';

/** Request timeout in milliseconds. */
export const DEFAULT_TIMEOUT = 8000;

/** Longest question sent to the service, matching the field's `maxlength`. */
export const MAX_QUESTION_LENGTH = 200;

/**
 * Published production page index used to verify citations. Always the
 * production index, so preview-only pages never verify as published.
 */
export const INDEX_URL = 'https://labs.adobe.com/query-index.json';

/** Most sources shown with one answer. */
const MAX_SOURCES = 5;

/** Longest answer text accepted from the service. */
const MAX_ANSWER_LENGTH = 4000;

/** Rows requested per query-index page, and the most pages read. */
const INDEX_PAGE_SIZE = 500;
const INDEX_MAX_PAGES = 20;

/** Index load timeout, shorter than the request's so a slow index reads as unverified. */
export const INDEX_TIMEOUT = 5000;

/** The only origin citations may point at. */
export const CANONICAL_ORIGIN = 'https://labs.adobe.com';

/**
 * Literal prefixes an endpoint must start with before it is parsed: `https://`
 * followed by a host character (so not `https:///…`), or http on localhost.
 * Mirrored inline in blocks/header/header.js, which can't import this module.
 */
const ENDPOINT_PREFIX = /^(?:https:\/\/[^\s/?#\\@:]|http:\/\/(?:localhost|127\.0\.0\.1)(?:[:/]|$))/;

/** Reserved top-level labels (RFC 2606/6761) that never name a real service. */
const RESERVED_TLDS = ['example', 'test', 'invalid', 'localhost'];

/** Reserved example domains; they and their subdomains are placeholders. */
const EXAMPLE_DOMAINS = ['example.com', 'example.net', 'example.org'];

/** Labels that mark an endpoint as not yet configured. */
const PLACEHOLDER_LABELS = ['tbd', 'todo', 'placeholder'];

/**
 * Whether a parsed endpoint names a real host. localhost and 127.0.0.1 are
 * allowed for development; single-label hosts, reserved names and hosts with
 * a placeholder label are not.
 *
 * @param {URL} url Parsed endpoint
 * @returns {boolean}
 */
function hasRealHost({ hostname }) {
  const host = hostname.toLowerCase();
  if (['localhost', '127.0.0.1'].includes(host)) return true;
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every(Boolean)) return false;
  if (RESERVED_TLDS.includes(labels.at(-1))) return false;
  if (EXAMPLE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return false;
  return !labels.some((label) => PLACEHOLDER_LABELS.includes(label));
}

/**
 * Failure from the assistant service.
 * `kind` is `unavailable`, `timeout`, `aborted`, `network`, `http`, or `invalid`.
 */
export class AssistantError extends Error {
  /**
   * @param {'unavailable'|'timeout'|'aborted'|'network'|'http'|'invalid'} kind Failure kind
   * @param {string} [message] Developer-facing detail
   */
  constructor(kind, message = kind) {
    super(message);
    this.name = 'AssistantError';
    this.kind = kind;
  }
}

/**
 * Configured endpoint, or empty when the assistant is off. Only explicit
 * absolute `https:` URLs count (`http:` only for localhost). Relative strings
 * and placeholders such as "TBD" or "off" are never resolved against the page.
 *
 * @param {string} [value] Raw endpoint, defaults to page metadata
 * @returns {string}
 */
export function getAssistantEndpoint(value = getMetadata(ENDPOINT_META)) {
  const raw = String(value || '').trim();
  if (!ENDPOINT_PREFIX.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.username || url.password || !hasRealHost(url)) return '';
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return url.href;
  } catch { /* not an absolute URL */ }
  return '';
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
 * Whether a citation origin is allowed: the canonical production origin, or
 * this page's origin when the page itself is served from it.
 *
 * @param {string} origin URL origin
 * @returns {boolean}
 */
function isCanonicalOrigin(origin) {
  return origin === CANONICAL_ORIGIN
    || (window.location.origin === CANONICAL_ORIGIN && origin === window.location.origin);
}

/**
 * Canonical citation URL, or empty. The raw value must literally start with
 * `https://labs.adobe.com/` and have no credentials, port, or query; nothing
 * is resolved against the page, and preview hosts (aem.page/live) are refused.
 *
 * @param {*} value Raw `url` from the service
 * @returns {string}
 */
export function toCitationUrl(value) {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (!raw || /\s/.test(raw) || !/^[/#]?$/.test(raw.slice(CANONICAL_ORIGIN.length, CANONICAL_ORIGIN.length + 1))
    || !raw.startsWith(CANONICAL_ORIGIN)) return '';
  let url;
  try {
    url = new URL(raw);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search) return '';
  if (!isCanonicalOrigin(url.origin)) return '';
  return url.href;
}

/**
 * Index key for a page path: no trailing slash, except the root.
 *
 * @param {string} path URL pathname
 * @returns {string}
 */
function pathKey(path) {
  return path.replace(/\/+$/, '') || '/';
}

/**
 * Structurally valid sources: named, canonical Labs URLs, deduplicated by page
 * and section. Not yet checked against the published index.
 *
 * @param {*} sources Raw `sources` from the service
 * @returns {{ title: string, url: string, section: string, passage: string }[]}
 */
export function normalizeSources(sources) {
  if (!Array.isArray(sources)) return [];
  const seen = new Set();
  return sources.flatMap((source) => {
    const title = cleanText(source?.title, 160);
    const url = toCitationUrl(source?.url);
    if (!title || !url || seen.has(url)) return [];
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
 * Turns a service payload into a candidate answer or an honest "no answer".
 *
 * @param {*} payload Parsed JSON
 * @returns {{ status: 'answered', answer: string, sources: object[] }
 *   | { status: 'no-answer' }}
 * @throws {AssistantError} When the payload is a failure or unrecognized
 */
export function normalizeResponse(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AssistantError('invalid', 'Response is not an object');
  }
  if (payload.ok === false || payload.error) {
    throw new AssistantError('http', 'Service reported an error');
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
 * Fetches JSON strictly: no redirects, no cookies, JSON content type only.
 *
 * @param {string} url Request URL
 * @param {RequestInit} init Fetch options
 * @returns {Promise<*>} Parsed body
 * @throws {Error} On any non-JSON or non-2xx response
 */
async function fetchJson(url, init) {
  const response = await fetch(url, {
    ...init,
    redirect: 'error',
    credentials: 'omit',
    headers: { Accept: 'application/json', ...init.headers },
  });
  if (response.redirected || response.type === 'opaqueredirect') {
    throw new AssistantError('http', 'Redirected');
  }
  if (!response.ok) throw new AssistantError('http', `HTTP ${response.status}`);
  const type = response.headers?.get?.('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) {
    throw new AssistantError('invalid', 'Response is not JSON');
  }
  try {
    return await response.json();
  } catch (error) {
    throw new AssistantError('invalid', error?.message);
  }
}

/** Published page paths, loaded once per page view. */
let indexPromise;

/**
 * Paths of published, indexable pages from the production
 * `https://labs.adobe.com/query-index.json`. Drafts and `noindex` pages are
 * left out. A failed load (including CORS on preview hosts) isn't cached, so
 * the next answer tries again.
 *
 * @param {number} [timeout] Load timeout in milliseconds
 * @returns {Promise<Set<string>>}
 */
export function loadPublishedPaths(timeout = INDEX_TIMEOUT) {
  indexPromise ??= (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const paths = new Set();
    let offset = 0;
    try {
      for (let page = 0; page < INDEX_MAX_PAGES; page += 1) {
        // eslint-disable-next-line no-await-in-loop
        const json = await fetchJson(
          `${INDEX_URL}?offset=${offset}&limit=${INDEX_PAGE_SIZE}`,
          { method: 'GET', signal: controller.signal },
        );
        const rows = Array.isArray(json?.data) ? json.data : null;
        if (!rows) throw new AssistantError('invalid', 'Index has no data');
        rows.forEach((row) => {
          const path = typeof row?.path === 'string' ? row.path : '';
          if (!path.startsWith('/') || /^\/drafts(\/|$)/.test(path)) return;
          if (/noindex/i.test(String(row.robots || ''))) return;
          paths.add(pathKey(path));
        });
        offset += rows.length;
        const total = Number(json.total) || 0;
        if (!rows.length || offset >= total) break;
      }
    } finally {
      clearTimeout(timer);
    }
    return paths;
  })();
  indexPromise.catch(() => { indexPromise = undefined; });
  return indexPromise;
}

/** Forgets the cached index (tests). */
export function resetPublishedPaths() {
  indexPromise = undefined;
}

/**
 * Keeps only sources on the canonical origin whose path is in the published
 * index; origin and path are checked together.
 *
 * @param {object[]} sources Normalized sources
 * @param {AbortSignal} [signal] Abort signal
 * @returns {Promise<object[]>} Verified sources; empty if the index can't load
 */
export async function verifySources(sources, signal) {
  let paths;
  try {
    // The shared index load isn't tied to one request; Stop still ends this one.
    paths = await new Promise((resolve, reject) => {
      if (signal?.aborted) reject(new AssistantError('aborted'));
      signal?.addEventListener('abort', () => reject(new AssistantError('aborted')), { once: true });
      loadPublishedPaths().then(resolve, reject);
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return [];
  }
  return sources.filter((source) => {
    let url;
    try {
      url = new URL(source.url);
    } catch {
      return false;
    }
    return isCanonicalOrigin(url.origin)
      && !/^\/drafts(\/|$)/.test(url.pathname)
      && paths.has(pathKey(url.pathname));
  });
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
  const endpoint = getAssistantEndpoint(
    options.endpoint === undefined ? getMetadata(ENDPOINT_META) : options.endpoint,
  );
  if (!endpoint) throw new AssistantError('unavailable', 'No valid assistant endpoint');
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

  const fail = (error) => {
    if (timedOut) return new AssistantError('timeout', 'Timed out');
    if (controller.signal.aborted) return new AssistantError('aborted', 'Aborted');
    if (error instanceof AssistantError) return error;
    return new AssistantError('network', error?.message);
  };

  try {
    let result;
    try {
      const payload = await fetchJson(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          scope: query.scope === 'all' ? 'all' : 'page',
          page: query.page || window.location.pathname,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw new Error('aborted');
      // The 8s deadline covers the request and body; citation checks use the
      // index's own deadline, so a slow index reads as no-answer, not timeout.
      clearTimeout(timer);
      result = normalizeResponse(payload);
      if (result.status === 'answered') {
        const sources = await verifySources(result.sources, controller.signal);
        if (controller.signal.aborted) throw new Error('aborted');
        result = sources.length ? { ...result, sources } : { status: 'no-answer' };
      }
    } catch (error) {
      throw fail(error);
    }
    return result;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}
