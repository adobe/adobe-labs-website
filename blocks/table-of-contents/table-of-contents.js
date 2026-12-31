import { toClassName } from '../../scripts/aem.js';

const HEADING_TEXT = 'Table of Contents';
const STICKY_HEADING_TEXT = 'Contents';
const RAIL_QUERY = '(width >= 64rem)';
/** Narrowest rail (px) that still fits section labels; below it the compact disclosure is used. */
const MIN_RAIL_INLINE_SIZE = 144;
/** Keeps anchor destinations clear of the sticky header and the docked compact control. */
const TARGET_SCROLL_MARGIN = 'var(--s2a-spacing-80, 5rem)';
const SECTION_HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const SECTION_SELECTOR = ':scope > .section[data-table-of-contents], :scope > .section[data-toc]';

/**
 * Label authored for a section. `Table of Contents` wins when both
 * Section Metadata rows are present, including when that value is blank.
 *
 * @param {Element} section A section with `dataset.tableOfContents` or `dataset.toc`
 * @returns {string}
 */
function sectionLabel(section) {
  return section.dataset.tableOfContents ?? section.dataset.toc ?? '';
}

/**
 * Deep-link anchor for a Table of Contents section. The backend already
 * assigns headings an id from their slugified text, so this reuses that id
 * when present instead of inventing a second, conflicting one. Only assigns
 * a fresh id (to the heading if there is one, otherwise the section itself)
 * as a fallback for a heading-less section.
 *
 * @param {Element} section A section with `dataset.tableOfContents` or `dataset.toc`
 * @returns {string}
 */
function resolveAnchorId(section) {
  const target = section.querySelector(SECTION_HEADING_SELECTOR) || section;
  if (target.id) return target.id;

  const base = toClassName(sectionLabel(section)) || 'section';
  let id = base;
  let n = 2;
  while (document.getElementById(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  target.id = id;
  return id;
}

/**
 * Builds one numbered Table of Contents row linking to a section's heading.
 *
 * @param {Element} section A section with `dataset.tableOfContents` or `dataset.toc`
 * @param {number} index 0-based; displayed number is `index + 1`
 * @returns {HTMLLIElement}
 */
function buildItem(section, index) {
  const li = document.createElement('li');
  li.className = 'table-of-contents__item';

  const link = document.createElement('a');
  link.className = 'table-of-contents__link';
  link.href = `#${resolveAnchorId(section)}`;

  const number = document.createElement('span');
  number.className = 'table-of-contents__number';
  number.setAttribute('aria-hidden', 'true');
  number.textContent = String(index + 1);

  const text = document.createElement('span');
  text.className = 'table-of-contents__text body-md';
  text.textContent = sectionLabel(section);

  link.append(number, text);
  li.append(link);
  return li;
}

/**
 * Removes the block: the section if the block is its only content,
 * otherwise just the block's own wrapper.
 *
 * @param {Element} block The Table of Contents block
 */
function removeBlock(block) {
  const wrapper = block.parentElement;
  const section = block.closest('.section');
  if (section && section.children.length === 1) {
    section.remove();
    return;
  }
  (wrapper || block).remove();
}

/**
 * Resolves a CSS length from a computed custom property to px. Handles the
 * `px` and `rem` units the s2a spacing tokens use.
 *
 * @param {Element} element
 * @param {string} property
 * @returns {number}
 */
function cssLengthPx(element, property) {
  const value = getComputedStyle(element).getPropertyValue(property).trim();
  const number = parseFloat(value);
  if (Number.isNaN(number)) return 0;
  if (value.endsWith('rem')) {
    return number * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  }
  return number;
}

/**
 * Index of the section being read: the last anchor target whose top has
 * passed the reading line, or the last one once the page bottom is reached.
 *
 * @param {Element[]} targets Anchor targets in document order
 * @param {number} line Viewport y of the reading line
 * @returns {number}
 */
function findActiveIndex(targets, line) {
  const tops = targets.map((target) => target.getBoundingClientRect().top);
  const scroller = document.scrollingElement || document.documentElement;
  const atEnd = scroller.scrollHeight > window.innerHeight
    && window.scrollY + window.innerHeight >= scroller.scrollHeight - 2;
  const limit = atEnd ? window.innerHeight : line;
  let active = 0;
  tops.forEach((top, index) => {
    if (top <= limit) active = index;
  });
  return active;
}

/**
 * Opt-in `sticky` variant: keeps the contents in reach while reading.
 * Desktop (64rem+, when the gutter fits): a rail docked beside the article
 * text that releases before related content. Narrower: a compact disclosure
 * that docks under the header and names the current section. Either way the
 * current section's link carries `aria-current="location"`.
 *
 * @param {Element} block The decorated Table of Contents block
 * @param {Element[]} sections Sections listed in the block, in order
 */
function setupInReach(block, sections) {
  const main = block.closest('main');
  const heading = block.querySelector('.table-of-contents__heading');
  const nav = block.querySelector('.table-of-contents__nav');
  const list = block.querySelector('.table-of-contents__list');
  const links = [...list.querySelectorAll('.table-of-contents__link')];
  const targets = sections.map((section) => section.querySelector(SECTION_HEADING_SELECTOR)
    || section);

  heading.textContent = STICKY_HEADING_TEXT;
  heading.classList.add('visually-hidden');
  list.id = 'table-of-contents-list';
  // Both overflow: the compact popover list and the desktop rail. Without this,
  // Lenis (section-scroll) swallows wheel input over them.
  [list, nav].forEach((el) => el.setAttribute('data-lenis-prevent-wheel', ''));
  targets.forEach((target) => {
    if (!target.style.scrollMarginBlockStart) {
      target.style.scrollMarginBlockStart = TARGET_SCROLL_MARGIN;
    }
  });

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'table-of-contents__toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', list.id);
  const toggleLabel = document.createElement('span');
  toggleLabel.className = 'table-of-contents__toggle-label';
  toggleLabel.textContent = STICKY_HEADING_TEXT;
  const current = document.createElement('span');
  current.className = 'table-of-contents__current';
  toggle.append(toggleLabel, ' ', current);
  nav.prepend(toggle);

  // While docked, the nav is position: fixed. A transformed or will-change
  // ancestor (section-scroll sets will-change on touch) would make it scroll
  // away with its section, so the docked nav lives in a body-level layer. The
  // layer mirrors the block's classes, state and geometry so the same CSS
  // applies; the nav moves back into the block when it isn't docked.
  const layer = document.createElement('div');
  layer.className = 'table-of-contents sticky table-of-contents-layer';
  const hosts = [block, layer];
  const setState = (key, value) => hosts.forEach((host) => { host.dataset[key] = value; });
  const setVar = (name, value) => hosts.forEach((host) => host.style.setProperty(name, value));

  setState('mode', 'compact');
  setState('dock', 'start');

  let activeIndex = -1;
  let wrappers = [];
  let frame = 0;

  const setActive = (index) => {
    if (index === activeIndex) return;
    activeIndex = index;
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    current.textContent = links[index]?.querySelector('.table-of-contents__text')?.textContent ?? '';
  };

  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
  };

  const endBoundary = () => {
    const related = [...main.querySelectorAll(':scope > .section.section-rounded-related')]
      .find((section) => !section.contains(block)
        && block.compareDocumentPosition(section) === Node.DOCUMENT_POSITION_FOLLOWING);
    if (related) return related.getBoundingClientRect().top;
    return sections[sections.length - 1].getBoundingClientRect().bottom;
  };

  /** Measures the gutter beside the article text; runs on load and resize. */
  const layout = () => {
    const blockRect = block.getBoundingClientRect();
    const text = main.querySelector('.section .default-content-wrapper');
    const wrapperStyle = getComputedStyle(block.parentElement || block);
    const padding = parseFloat(wrapperStyle.paddingInlineStart) || 0;
    const gap = cssLengthPx(block, '--table-of-contents-rail-gap');
    let railSize = 0;
    if (text) {
      const textStart = text.getBoundingClientRect().left
        + (parseFloat(getComputedStyle(text).paddingInlineStart) || 0);
      railSize = textStart - padding - gap;
    }
    const rail = window.matchMedia?.(RAIL_QUERY).matches && railSize >= MIN_RAIL_INLINE_SIZE;
    setState('mode', rail ? 'rail' : 'compact');
    setVar('--table-of-contents-rail-inline-size', `${Math.max(railSize, 0)}px`);
    setVar('--table-of-contents-rail-inline-start', `${padding}px`);
    setVar('--table-of-contents-rail-offset', `${padding - blockRect.left}px`);
    setVar('--table-of-contents-block-inline-start', `${blockRect.left}px`);
    if (rail) setOpen(false);
    wrappers = [...main.querySelectorAll(':scope > .section > div')]
      .filter((wrapper) => !wrapper.contains(block) && !wrapper.classList.contains('default-content-wrapper'))
      .map((wrapper) => ({
        wrapper,
        padding: parseFloat(getComputedStyle(wrapper).paddingInlineStart) || 0,
      }));
  };

  /** Moves the nav between the block and the body layer, keeping focus. */
  const placeNav = (docked) => {
    const host = docked ? layer : block;
    if (nav.parentElement === host) return;
    if (docked && !layer.isConnected) {
      // Right after the site header keeps the docked nav before the article in
      // tab order, as it is when undocked.
      const header = document.querySelector('body > header');
      if (header) header.after(layer);
      else document.body.prepend(layer);
    }
    const focused = nav.contains(document.activeElement) ? document.activeElement : null;
    host.append(nav);
    focused?.focus({ preventScroll: true });
  };

  let teardown = () => {};

  /** Docks, releases and highlights; runs at most once per frame while scrolling. */
  const update = () => {
    frame = 0;
    if (!block.isConnected) {
      teardown();
      return;
    }
    const rail = block.dataset.mode === 'rail';
    const header = document.querySelector('header');
    const headerBottom = Math.max(header?.getBoundingClientRect().bottom ?? 0, 0);
    const dockTop = headerBottom + cssLengthPx(block, '--table-of-contents-dock-offset');
    const gap = cssLengthPx(block, '--table-of-contents-rail-gap');
    const blockTop = block.getBoundingClientRect().top;
    const navSize = nav.offsetHeight;
    const releaseAt = endBoundary() - gap;

    let dock = 'docked';
    if (blockTop >= dockTop) dock = 'start';
    else if (releaseAt <= dockTop + navSize) dock = 'end';
    if (!rail && dock !== 'start' && block.dataset.dock === 'start') {
      block.style.setProperty('--table-of-contents-reserved-block-size', `${navSize}px`);
    }
    setState('dock', dock);
    setVar('--table-of-contents-dock-top', `${dockTop}px`);
    setVar('--table-of-contents-end-top', `${releaseAt - navSize - blockTop}px`);
    placeNav(dock === 'docked');
    if (dock !== 'docked' && !rail) setOpen(false);

    // Wider blocks (lead-in, key findings, large media) keep their width; the
    // rail steps aside while one passes beside it instead of covering it.
    let obscured = false;
    if (rail) {
      const navRect = nav.getBoundingClientRect();
      obscured = wrappers.some(({ wrapper, padding }) => {
        const rect = wrapper.getBoundingClientRect();
        return rect.height > 0 && rect.top < navRect.bottom && rect.bottom > navRect.top
          && rect.left + padding < navRect.right + gap;
      });
    }
    hosts.forEach((host) => host.classList.toggle('is-obscured', obscured));

    const marginPx = cssLengthPx(block, '--table-of-contents-target-offset');
    const line = Math.max(window.innerHeight * 0.3, headerBottom + marginPx + 8);
    setActive(findActiveIndex(targets, line));
  };

  const schedule = () => {
    if (frame) return;
    if (window.requestAnimationFrame) frame = window.requestAnimationFrame(update);
    else update();
  };
  const relayout = () => {
    if (!block.isConnected) {
      teardown();
      return;
    }
    layout();
    schedule();
  };

  toggle.addEventListener('click', () => {
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });
  links.forEach((link, index) => link.addEventListener('click', () => {
    setActive(index);
    if (block.dataset.mode === 'compact') setOpen(false);
  }));
  nav.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const index = links.indexOf(event.target);
    if (index < 0) return;
    const next = links[index + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  });
  nav.addEventListener('focusout', (event) => {
    if (!nav.contains(event.relatedTarget) && event.relatedTarget) setOpen(false);
  });
  const onPointerDown = (event) => {
    if (!nav.contains(event.target)) setOpen(false);
  };
  document.addEventListener('pointerdown', onPointerDown);

  let intersection;
  if ('IntersectionObserver' in window) {
    intersection = new IntersectionObserver(schedule, {
      rootMargin: '0px 0px -50% 0px',
      threshold: [0, 1],
    });
    [...new Set([...targets, ...sections])].forEach((el) => intersection.observe(el));
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', relayout);
  window.addEventListener('hashchange', schedule);
  window.addEventListener('load', relayout, { once: true });
  let resize;
  if ('ResizeObserver' in window) {
    resize = new ResizeObserver(relayout);
    resize.observe(main);
  }

  // A removed block takes its docked nav and layer with it.
  teardown = () => {
    teardown = () => {};
    if (frame) window.cancelAnimationFrame?.(frame);
    intersection?.disconnect();
    resize?.disconnect();
    document.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', relayout);
    window.removeEventListener('hashchange', schedule);
    window.removeEventListener('load', relayout);
    if (nav.parentElement === layer) block.append(nav);
    layer.remove();
  };

  setActive(0);
  relayout();
}

/**
 * Decorates a Table of Contents block: ignores any authored content and
 * instead builds an ordered list from sibling sections marked via
 * `Section Metadata` (see `decorateSectionMetadata` in scripts/utils/utils.js).
 * A section qualifies when its metadata row is named `Table of Contents` or
 * `TOC`. The list sits in a nav labelled by the "Table of Contents" heading.
 * Removes itself when the page has no such sections.
 *
 * @param {Element} block The Table of Contents block
 */
export default function decorate(block) {
  const main = block.closest('main');
  const sections = main ? [...main.querySelectorAll(SECTION_SELECTOR)] : [];

  if (!sections.length) {
    removeBlock(block);
    return;
  }

  const heading = document.createElement('h2');
  heading.id = 'table-of-contents-heading';
  heading.className = 'table-of-contents__heading heading-5';
  heading.textContent = HEADING_TEXT;

  const list = document.createElement('ol');
  list.className = 'table-of-contents__list';
  // Safari + VoiceOver drops list semantics when list-style is none.
  list.setAttribute('role', 'list');
  sections.forEach((section, index) => list.append(buildItem(section, index)));

  const nav = document.createElement('nav');
  nav.className = 'table-of-contents__nav';
  nav.setAttribute('aria-labelledby', heading.id);
  nav.append(list);

  block.replaceChildren(heading, nav);

  if (block.classList.contains('sticky')) setupInReach(block, sections);
}
