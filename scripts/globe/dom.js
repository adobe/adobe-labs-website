/**
 * @file Small DOM helpers shared by the globe modules.
 */

/**
 * Creates an element, sets attributes, and appends children.
 * @param {string} tag Tag name
 * @param {Object<string, string>} [attributes] Attribute map
 * @param {Node|Node[]|string} [html] Child node, nodes, or HTML string
 * @param {{ parent?: Element }} [options] Optional parent to append to
 * @returns {HTMLElement}
 */
export function createTag(tag, attributes, html, options = {}) {
  const el = document.createElement(tag);
  if (html) {
    if (html instanceof Node) el.append(html);
    else if (Array.isArray(html)) el.append(...html);
    else el.insertAdjacentHTML('beforeend', html);
  }
  if (attributes) {
    Object.entries(attributes).forEach(([key, val]) => {
      if (val != null) el.setAttribute(key, val);
    });
  }
  if (options.parent) options.parent.append(el);
  return el;
}

/**
 * Resolves a content URL against a base. Absolute URLs pass through.
 * @param {string} src Source URL or path
 * @param {string} [base] Base URL
 * @returns {string|null}
 */
export function resolveContentUrl(src, base = window.location.href) {
  if (!src) return null;
  try {
    return new URL(src, base).href;
  } catch {
    return src;
  }
}
