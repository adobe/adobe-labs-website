/**
 * Section cover classification and the motion opt-in lifecycle.
 *
 * Predicates and geometry are covered in `config-and-utils.test.js`, the
 * garage door in `footer-reveal.test.js`, focus reveal in
 * `focus-reveal.test.js`, and the shared entry math in
 * `../utils/entry-progress.test.js`. What is left here is which sections get
 * paired, and what GSAP is asked to do once motion starts.
 */
import { loadCSS } from '../aem.js';
import { gsap, ScrollTrigger } from '../../deps/gsap/dist/index.js';
import Lenis from '../../deps/lenis/dist/index.js';
import {
  COVER_START_VH,
  HEADER_FADE_VH,
  HEADER_FADE_VH_SMALL,
  HERO_TEXT_SPEED,
  INTRO_LAG,
  OVERLAY_DIM,
  VAR_HERO_TEXT_Y,
  roundedParallax,
} from './config-and-utils.js';
import {
  classifySectionScroll,
  initSectionScroll,
  refreshFooterReveal,
  teardownSectionScroll,
} from './init.js';

jest.mock('../aem.js', () => ({
  loadCSS: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../deps/gsap/dist/index.js', () => {
  const motionCtx = { revert: jest.fn() };
  const mockGsap = {
    context: jest.fn((fn) => {
      fn();
      return motionCtx;
    }),
    // A fresh timeline per call, so a test can tell one cover group from another.
    timeline: jest.fn(() => ({
      fromTo: jest.fn().mockReturnThis(),
      to: jest.fn().mockReturnThis(),
    })),
    fromTo: jest.fn(),
    ticker: {
      add: jest.fn(),
      remove: jest.fn(),
      lagSmoothing: jest.fn(),
    },
  };
  const mockScrollTrigger = {
    update: jest.fn(),
    refresh: jest.fn(),
    maxScroll: jest.fn(() => 1000),
    create: jest.fn(),
  };
  return { __esModule: true, gsap: mockGsap, ScrollTrigger: mockScrollTrigger };
});

jest.mock('../../deps/lenis/dist/index.js', () => {
  const instance = {
    on: jest.fn(),
    off: jest.fn(),
    resize: jest.fn(),
    destroy: jest.fn(),
    raf: jest.fn(),
    scroll: 0,
    actualScroll: 0,
    scrollTo: jest.fn(),
    stop: jest.fn(),
    start: jest.fn(),
  };
  const MockLenis = jest.fn(() => instance);
  return { __esModule: true, default: MockLenis };
});

/**
 * Builds a main fixture on document.body.
 *
 * @param {string} mainHtml Sections inside main
 * @returns {HTMLElement}
 */
function mountMain(mainHtml) {
  document.body.innerHTML = `<main>${mainHtml}</main>`;
  return document.querySelector('main');
}

/**
 * Builds a main + footer fixture on document.body.
 *
 * @param {string} mainHtml Sections inside main
 * @returns {{ main: HTMLElement, footer: HTMLElement }}
 */
function mountPage(mainHtml) {
  document.body.innerHTML = `<main>${mainHtml}</main><footer><div class="footer"><div class="footer__inner"><div class="footer__content"></div></div></div></footer>`;
  return {
    main: document.querySelector('main'),
    footer: document.querySelector('body > footer'),
  };
}

/**
 * @param {boolean} motionMatches
 * @param {{ small?: boolean, touch?: boolean }} [options]
 * @returns {void}
 */
function mockMatchMedia(motionMatches, { small = false, touch = false } = {}) {
  window.matchMedia = jest.fn((query) => {
    let matches = false;
    if (query.includes('prefers-reduced-motion')) matches = motionMatches;
    else if (query.includes('width < 48rem')) matches = small;
    else if (query.includes('pointer: coarse')) matches = touch;
    return {
      matches,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };
  });
}

/**
 * Every timeline created, paired with the config it was created from.
 *
 * @returns {Array<{ config: object, timeline: object }>}
 */
function timelines() {
  return gsap.timeline.mock.calls.map((call, index) => ({
    config: call[0],
    timeline: gsap.timeline.mock.results[index].value,
  }));
}

/**
 * The timeline that tweened `target`. Tweens sharing a scroll range share one
 * timeline, so this is how a test asserts they were grouped.
 *
 * @param {Element} target
 * @returns {{ config: object, timeline: object } | undefined}
 */
function timelineTweening(target) {
  /**
   * @param {Array<Array>} calls
   * @returns {boolean}
   */
  const hits = (calls) => calls.some(([subject]) => subject === target
    || (Array.isArray(subject) && subject.includes(target)));
  return timelines().find(({ timeline }) => (
    hits(timeline.fromTo.mock.calls) || hits(timeline.to.mock.calls)
  ));
}

/**
 * The `to` vars a timeline tweened a target with.
 *
 * @param {object} timeline
 * @param {Element} target
 * @returns {object | undefined}
 */
function tweenVars(timeline, target) {
  const call = timeline.fromTo.mock.calls.find(([subject]) => subject === target
    || (Array.isArray(subject) && subject.includes(target)));
  return call?.[2];
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMatchMedia(false);
  window.hlx = { codeBasePath: '' };
  document.body.innerHTML = '';
  document.body.style.margin = '0';
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
});

afterEach(() => {
  teardownSectionScroll();
  document.body.innerHTML = '';
  document.documentElement.classList.remove('header-scroll-lock');
});

describe('classifySectionScroll', () => {
  it('slows a rounded section when the next rounded section arrives', () => {
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    const [previous, next] = main.children;
    expect(previous).toHaveClass('section-scroll-slow');
    expect(previous).not.toHaveClass('section-scroll-intro');
    expect(next).toHaveClass('section-scroll-next');
    expect(next).not.toHaveClass('section-scroll-slow');
  });

  it('does not slow adjacent default sections', () => {
    const main = mountMain(`
      <div class="section section-rounded-default"></div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    expect(main.children[0]).not.toHaveClass('section-scroll-slow');
    expect(main.children[1]).not.toHaveClass('section-scroll-next');
  });

  it('slows a full-screen hero behind a rounded section', () => {
    const main = mountMain(`
      <div class="section hero-container">
        <div class="hero hero-full-screen"></div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    expect(main.children[0]).toHaveClass('section-scroll-slow');
    expect(main.children[0]).not.toHaveClass('section-scroll-intro');
    expect(main.children[1]).toHaveClass('section-scroll-next');
    expect(main.children[0].style.getPropertyValue('--section-scroll-slow-top')).toBe('0px');
  });

  it('pins a full-screen hero overlay at the top even when taller than the viewport', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section hero-container">
        <div class="hero hero-full-screen"></div>
      </div>
      <div class="section section-rounded-default"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 1200 });

    classifySectionScroll();

    expect(main.children[0].style.getPropertyValue('--section-scroll-slow-top')).toBe('0px');
  });

  it('slows a page-header behind the first rounded section without pinning', () => {
    const main = mountMain(`
      <div class="section page-header-container hero-container">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    const [header, blue, next] = main.children;
    expect(header).toHaveClass('section-scroll-slow');
    expect(header).toHaveClass('section-scroll-intro');
    expect(header.style.getPropertyValue('--section-scroll-slow-top')).toBe('');
    expect(header.style.getPropertyValue('--section-scroll-intro-lag')).toBe('');
    expect(header.querySelector('.page-header-wrapper')).toHaveClass('section-scroll-fade');
    expect(blue).toHaveClass('section-scroll-next');
    expect(blue).toHaveClass('section-scroll-slow');
    expect(blue).not.toHaveClass('section-scroll-intro');
    expect(next).toHaveClass('section-scroll-next');
  });

  it('sticks a page header under its hero when the next section is plain', () => {
    const main = mountMain(`
      <div class="section">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
        <div class="hero-wrapper">
          <div class="hero"></div>
        </div>
      </div>
      <div class="section"></div>
    `);

    classifySectionScroll();

    const [intro, next] = main.children;
    expect(intro).not.toHaveClass('section-scroll-slow');
    expect(intro).toHaveClass('section-scroll-intro');
    expect(intro.querySelector('.page-header-wrapper')).toHaveClass('section-scroll-fade');
    expect(next).not.toHaveClass('section-scroll-next');
  });

  it('lags an intro hero across the cover on a coarse pointer', () => {
    mockMatchMedia(true, { touch: true });
    window.CSS = { supports: () => true };
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section page-header-container hero-container">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
        <div class="hero-wrapper">
          <div class="hero"></div>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 400 });
    Object.defineProperty(main.children[0], 'offsetTop', { configurable: true, value: 0 });
    Object.defineProperty(main.children[1], 'offsetTop', { configurable: true, value: 464 });

    classifySectionScroll();

    const header = main.children[0];
    const from = parseFloat(header.style.getPropertyValue('--section-scroll-intro-from'));
    const to = parseFloat(header.style.getPropertyValue('--section-scroll-intro-to'));
    const shift = parseFloat(header.style.getPropertyValue('--section-scroll-intro-shift'));
    expect(header).toHaveClass('section-scroll-intro');
    expect(header.style.getPropertyValue('--section-scroll-slow-top')).toBe('');
    // Gap plus lag, and always less than the cover, so the hero keeps moving.
    expect(shift).toBe(64 + 400 * INTRO_LAG);
    expect(to - from).toBe(400);
    expect(shift).toBeLessThan(to - from);
    delete window.CSS;
  });

  it('stacks slow/next through a color/default chain', () => {
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
      <div class="section section-rounded-pink"></div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    expect(main.children[0]).toHaveClass('section-scroll-slow');
    expect(main.children[1]).toHaveClass('section-scroll-next');
    expect(main.children[1]).toHaveClass('section-scroll-slow');
    expect(main.children[2]).toHaveClass('section-scroll-next');
    expect(main.children[2]).toHaveClass('section-scroll-slow');
    expect(main.children[3]).toHaveClass('section-scroll-next');
    expect(main.children[3]).not.toHaveClass('section-scroll-slow');
  });

  it('does not cover a trailing default section such as Coming Soon', () => {
    const { main } = mountPage(`
      <div class="section section-rounded-pink"></div>
      <div class="section section-rounded-default"></div>
      <div class="section section-rounded-default">
        <h2>Coming Soon</h2>
      </div>
    `);

    classifySectionScroll();

    const comingSoon = main.children[2];
    expect(main.children[0]).toHaveClass('section-scroll-slow');
    expect(main.children[1]).toHaveClass('section-scroll-next');
    expect(comingSoon).not.toHaveClass('section-scroll-slow');
    expect(comingSoon).not.toHaveClass('section-scroll-next');
    expect(comingSoon).toHaveClass('section-scroll-reveal');
  });

  it('garage-doors the footer behind the last rounded section', () => {
    const { main, footer } = mountPage(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    expect(main).toHaveClass('section-scroll-reveal-main');
    expect(main.children[1]).toHaveClass('section-scroll-reveal');
    expect(footer).toHaveClass('section-scroll-under');
  });

  it('pins the outgoing section when the next section reaches COVER_START_VH', () => {
    const vh = 800;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: vh });
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 1200 });

    classifySectionScroll();

    expect(main.children[0].style.getPropertyValue('--section-scroll-slow-top'))
      .toBe(`${vh * COVER_START_VH - 1200}px`);
    expect(main.children[1]).not.toHaveClass('section-scroll-seam');
  });

  it('pins a short outgoing card at the top of a tall viewport', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 400 });

    classifySectionScroll();

    expect(main.children[0].style.getPropertyValue('--section-scroll-slow-top')).toBe('0px');
    // The next card overlaps by another radius so the rounded bottom stays covered.
    expect(main.children[1]).toHaveClass('section-scroll-seam');
  });

  it('does not bind GSAP until motion has started', () => {
    mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    classifySectionScroll();

    expect(gsap.context).not.toHaveBeenCalled();
    expect(document.querySelector('.section-scroll-overlay')).toBeNull();
  });
});

describe('initSectionScroll', () => {
  it('does not load CSS or classify when motion is not opted in', async () => {
    mockMatchMedia(false);
    mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    expect(loadCSS).not.toHaveBeenCalled();
    expect(Lenis).not.toHaveBeenCalled();
    expect(gsap.context).not.toHaveBeenCalled();
    expect(document.querySelector('.section-scroll-slow')).toBeNull();
  });

  it('loads CSS, starts GSAP and Lenis, and classifies when no-preference matches', async () => {
    mockMatchMedia(true);
    mountMain(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    expect(loadCSS).toHaveBeenCalledWith('/styles/features/section-scroll.css');
    expect(loadCSS).toHaveBeenCalledWith('/deps/lenis/dist/lenis.css');
    expect(Lenis).toHaveBeenCalledWith({
      autoRaf: false,
      anchors: true,
      prevent: expect.any(Function),
    });
    expect(Lenis.mock.results[0].value.on).toHaveBeenCalledWith('scroll', ScrollTrigger.update);
    expect(gsap.ticker.add).toHaveBeenCalled();
    expect(gsap.ticker.lagSmoothing).toHaveBeenCalledWith(0);
    expect(gsap.context).toHaveBeenCalled();
    expect(document.querySelector('.section-rounded-blue')).toHaveClass('section-scroll-slow');
  });

  it('pauses Lenis while the mobile menu scroll lock is on', async () => {
    mockMatchMedia(true);
    mountMain(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();
    const instance = Lenis.mock.results[0].value;
    expect(instance.stop).not.toHaveBeenCalled();

    document.documentElement.classList.add('header-scroll-lock');
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(instance.stop).toHaveBeenCalledTimes(1);
    expect(instance.start).not.toHaveBeenCalled();

    document.documentElement.classList.remove('header-scroll-lock');
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(instance.start).toHaveBeenCalledTimes(1);
  });

  it('pauses Lenis when the mobile menu locked the page before Lenis loaded', async () => {
    mockMatchMedia(true);
    document.documentElement.classList.add('header-scroll-lock');
    mountMain(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    expect(Lenis.mock.results[0].value.stop).toHaveBeenCalledTimes(1);
    expect(Lenis.mock.results[0].value.start).not.toHaveBeenCalled();
  });

  it('smooth-scrolls an in-page hash to the target layout offset, not its sticky box', async () => {
    mockMatchMedia(true);
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <a href="#two">Next</a>
      </div>
      <div class="section section-rounded-default" id="two"></div>
    `);
    const previous = `${window.location.pathname}${window.location.search}`;

    await initSectionScroll();
    const instance = Lenis.mock.results[0].value;
    const dest = document.getElementById('two');
    const previousSection = main.children[0];
    Object.defineProperty(previousSection, 'offsetHeight', { configurable: true, value: 2400 });
    // Sticky lie: Chrome reports the pinned box, which would stop the pager short.
    Object.defineProperty(dest, 'offsetTop', { configurable: true, value: 1500 });
    dest.getBoundingClientRect = () => ({
      top: -640, bottom: 160, left: 0, right: 400, width: 400, height: 800, x: 0, y: -640,
    });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    main.querySelector('a').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(instance.scrollTo).toHaveBeenCalledWith(2400);
    expect(window.location.hash).toBe('#two');
    window.history.pushState(null, '', previous);
  });

  it('lands an in-page hash above the destination by its scroll-margin, like a native jump', async () => {
    mockMatchMedia(true);
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <a href="#two">Next</a>
      </div>
      <div class="section section-rounded-default" id="two" style="scroll-margin-block-start: 80px"></div>
    `);
    const previous = `${window.location.pathname}${window.location.search}`;

    await initSectionScroll();
    const instance = Lenis.mock.results[0].value;
    const dest = document.getElementById('two');
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 2400 });
    Object.defineProperty(dest, 'offsetTop', { configurable: true, value: 1500 });
    dest.getBoundingClientRect = () => ({
      top: -640, bottom: 160, left: 0, right: 400, width: 400, height: 800, x: 0, y: -640,
    });
    expect(getComputedStyle(dest).scrollMarginBlockStart).toBe('80px');
    main.querySelector('a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(instance.scrollTo).toHaveBeenCalledWith(2400 - 80);
    window.history.pushState(null, '', previous);
  });

  it('scrolls a previous-section jump until the dim overlay is gone', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-default"></div>
      <div class="section section-rounded-blue" id="one"></div>
      <div class="section section-rounded-pink">
        <a href="#one">Previous</a>
      </div>
    `);
    const previous = `${window.location.pathname}${window.location.search}`;
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 3000 });
    Object.defineProperty(main.children[1], 'offsetHeight', { configurable: true, value: 400 });

    await initSectionScroll();
    const overlay = main.querySelector('#one .section-scroll-overlay');
    overlay.style.opacity = '0.6';
    const instance = Lenis.mock.results[0].value;
    main.querySelector('a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // The section top is still inside the dim. #one is shorter than the 60vh
    // line, so the overlay is clear once the following section reaches the
    // card's own bottom.
    expect(instance.scrollTo).toHaveBeenCalledWith(3400 - 400);
    window.history.pushState(null, '', previous);
  });

  it('moves focus to the destination heading so Tab continues in that section', async () => {
    mockMatchMedia(true);
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <a href="#two">Next</a>
      </div>
      <div class="section section-rounded-default" id="two">
        <h2>Two</h2>
        <a href="/card">Card</a>
      </div>
    `);
    const previous = `${window.location.pathname}${window.location.search}`;
    const link = main.querySelector('a[href="#two"]');
    const heading = main.querySelector('h2');
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 2400 });

    await initSectionScroll();
    link.focus();
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await Promise.resolve();

    expect(document.activeElement).toBe(heading);
    expect(heading).toHaveAttribute('tabindex', '-1');
    window.history.pushState(null, '', previous);
  });

  it('leaves native hash clicks alone on touch, where Lenis is not driving', async () => {
    mockMatchMedia(true, { touch: true });
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <a href="#two">Next</a>
      </div>
      <div class="section section-rounded-default" id="two"></div>
    `);

    await initSectionScroll();
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    main.querySelector('a').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(Lenis).not.toHaveBeenCalled();
  });

  it('binds a rounded parallax timeline that recedes from rest with the dim', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const inner = main.querySelector('.inner');
    const { config, timeline } = timelineTweening(inner);
    expect(config).toMatchObject({
      defaults: { ease: 'none' },
      scrollTrigger: expect.objectContaining({
        trigger: main.children[1],
        scrub: true,
        end: 'top top',
        invalidateOnRefresh: true,
      }),
    });
    expect(config.scrollTrigger.start()).toBe(`clamp(top ${800 * COVER_START_VH}px)`);

    expect(timeline.fromTo).toHaveBeenCalledWith(
      expect.arrayContaining([inner]),
      { y: 0 },
      expect.objectContaining({ duration: 1 }),
    );
    expect(timeline.fromTo.mock.calls[0][2].y()).toBe(roundedParallax(800));
    expect(timeline.to).not.toHaveBeenCalled();
  });

  it('holds rounded content still until the outgoing card pins', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);
    const slow = main.children[0];
    const next = main.children[1];
    // Cover line is 480px. The next card starts 240px above this card's bottom.
    Object.defineProperty(slow, 'offsetTop', { configurable: true, value: 0 });
    Object.defineProperty(slow, 'offsetHeight', { configurable: true, value: 1000 });
    Object.defineProperty(next, 'offsetTop', { configurable: true, value: 760 });

    await initSectionScroll();

    const { config, timeline } = timelineTweening(main.querySelector('.inner'));
    const { ease } = tweenVars(timeline, main.querySelector('.inner'));
    expect(ease(0.5)).toBe(0);
    expect(ease(0.75)).toBe(0.5);
    expect(ease(1)).toBe(1);

    Object.defineProperty(next, 'offsetTop', { configurable: true, value: 1000 });
    config.scrollTrigger.onRefresh();
    expect(ease(0.5)).toBe(0.5);
  });

  it('dims the outgoing card from the cover line, on the parallax timeline', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const overlay = main.querySelector('.section-scroll-overlay');
    expect(overlay.parentElement).toBe(main.children[0]);
    expect(overlay.tagName).toBe('SPAN');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');

    // One trigger for the pair: the dim and the recede share the cover line.
    expect(timelineTweening(overlay).timeline)
      .toBe(timelineTweening(main.querySelector('.inner')).timeline);
    expect(gsap.timeline).toHaveBeenCalledTimes(1);
    expect(timelineTweening(overlay).timeline.fromTo).toHaveBeenCalledWith(
      overlay,
      { opacity: 0 },
      { opacity: OVERLAY_DIM, duration: 1 },
      0,
    );
  });

  it('gives the dim its own trigger when there is no inner content to lag', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const overlay = main.querySelector('.section-scroll-overlay');
    const { config, timeline } = timelineTweening(overlay);
    expect(config.scrollTrigger).toMatchObject({
      trigger: main.children[1],
      end: 'top top',
      scrub: true,
    });
    expect(config.scrollTrigger.start()).toBe(`clamp(top ${800 * COVER_START_VH}px)`);
    expect(timeline.fromTo).toHaveBeenCalledWith(
      overlay,
      { opacity: 0 },
      { opacity: OVERLAY_DIM, duration: 1 },
      0,
    );
  });

  it('fades hero copy on the same timeline as the dim', async () => {
    mockMatchMedia(true);
    const main = mountMain(`
      <div class="section hero-container">
        <div class="hero hero-full-screen">
          <div class="hero__content"><h2 class="hero__headline">Headline</h2></div>
        </div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const overlay = main.querySelector('.section-scroll-overlay');
    const heroText = main.querySelector('.hero__content');
    const { timeline } = timelineTweening(heroText);
    expect(timeline).toBe(timelineTweening(overlay).timeline);
    expect(timeline.fromTo).toHaveBeenCalledWith(
      heroText,
      { opacity: 1 },
      { opacity: 0, duration: 1 },
      0,
    );
    // Not autoAlpha: that adds visibility: hidden and would drop the hero's
    // heading out of the accessibility tree once the page scrolls past it.
    expect(timeline.fromTo.mock.calls.some(([, from]) => 'autoAlpha' in from)).toBe(false);
  });

  it('quickly fades the page-header wrapper and lags remaining intro content', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section page-header-container hero-container">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
        <div class="hero-wrapper">
          <div class="hero">
            <div class="hero__content">
              <h2 class="hero__headline">Headline</h2>
            </div>
          </div>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 400 });

    await initSectionScroll();

    const header = main.children[0];
    const headerWrap = header.querySelector('.page-header-wrapper');
    const heroWrap = header.querySelector('.hero-wrapper');
    const overlay = header.querySelector('.section-scroll-overlay');
    expect(headerWrap).toHaveClass('section-scroll-fade');
    expect(overlay.parentElement).toHaveClass('hero');
    expect(header.querySelector(':scope > .section-scroll-overlay')).toBeNull();

    // The wrapper fade runs from the top of the page, so it is not on the cover
    // timeline.
    expect(gsap.fromTo).toHaveBeenCalledWith(
      headerWrap,
      { opacity: 1 },
      expect.objectContaining({
        opacity: 0,
        ease: 'none',
        scrollTrigger: expect.objectContaining({ start: 0, scrub: true }),
      }),
    );
    const fadeTween = gsap.fromTo.mock.calls.find(([subject]) => subject === headerWrap);
    expect(fadeTween[2].scrollTrigger.end()).toBe(800 * HEADER_FADE_VH);

    // Everything else in the section lags and dims together.
    const cover = timelineTweening(heroWrap);
    expect(cover.timeline).toBe(timelineTweening(overlay).timeline);
    expect(cover.config.scrollTrigger.start()).toBe('clamp(top 400px)');
    expect(tweenVars(cover.timeline, heroWrap).y()).toBe(400 * INTRO_LAG);
    expect(timelineTweening(headerWrap)).toBeUndefined();
  });

  it('lags an intro hero with GSAP y on a coarse pointer without scroll-driven CSS', async () => {
    mockMatchMedia(true, { touch: true });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section page-header-container hero-container">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
        <div class="hero-wrapper">
          <div class="hero">
            <div class="hero__content">
              <h2 class="hero__headline">Headline</h2>
            </div>
          </div>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 400 });

    await initSectionScroll();

    const heroWrap = main.querySelector('.hero-wrapper');
    const overlay = main.querySelector('.section-scroll-overlay');
    const cover = timelineTweening(heroWrap);
    expect(cover.timeline).toBe(timelineTweening(overlay).timeline);
    expect(tweenVars(cover.timeline, heroWrap).y()).toBe(400 * INTRO_LAG);

    // A gap to the next section adds a hold before the lag.
    Object.defineProperty(main.children[1], 'offsetTop', { configurable: true, value: 464 });
    const vars = tweenVars(cover.timeline, heroWrap);
    expect(vars.y()).toBe(64 + 400 * INTRO_LAG);
    expect(vars.ease(64 / 400) * vars.y()).toBeCloseTo(64);
    expect(Lenis).not.toHaveBeenCalled();
    expect(gsap.ticker.add).not.toHaveBeenCalled();
    expect(loadCSS).toHaveBeenCalledWith('/styles/features/section-scroll.css');
    expect(loadCSS).not.toHaveBeenCalledWith('/deps/lenis/dist/lenis.css');
    expect(main.children[0].style.getPropertyValue('--section-scroll-intro-lag')).toBe('');

    // The dim still runs: it is opacity, not a translate fighting native scroll.
    expect(timelineTweening(overlay)).toBeDefined();
    expect(timelineTweening(main.querySelector('.hero__content'))).toBeDefined();
  });

  it('recedes full-screen hero text but does not lag rounded cards on a coarse pointer', async () => {
    mockMatchMedia(true, { touch: true });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section hero-container">
        <div class="hero hero-full-screen">
          <div class="hero__content">
            <h2 class="hero__headline">Headline</h2>
            <p class="hero__cta-text">Read</p>
          </div>
        </div>
      </div>
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    // Without scroll-driven CSS, GSAP recedes the copy on touch too.
    const heroY = gsap.fromTo.mock.calls.find(([, from]) => from?.[VAR_HERO_TEXT_Y] === '0px');
    expect(heroY[0]).toBe(main.children[0]);
    expect(timelineTweening(main.querySelector('.inner'))).toBeUndefined();
    expect(Lenis).not.toHaveBeenCalled();
    expect(timelineTweening(main.children[0].querySelector('.hero__content'))).toBeDefined();
    expect(main.querySelector('.section-rounded-blue > .section-scroll-overlay')).toBeTruthy();
  });

  it('fades the page-header wrapper over a longer scroll on small screens', async () => {
    mockMatchMedia(true, { small: true });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    mountMain(`
      <div class="section page-header-container">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);

    await initSectionScroll();

    const headerWrap = document.querySelector('.page-header-wrapper');
    const fadeTween = gsap.fromTo.mock.calls.find(([subject]) => subject === headerWrap);
    expect(fadeTween[2].scrollTrigger.end()).toBe(800 * HEADER_FADE_VH_SMALL);
  });

  it('dims a full-screen hero and recedes its copy without shifting the card', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section hero-container">
        <div class="hero-wrapper">
          <div class="hero hero-full-screen">
            <div class="hero__content">
              <div class="hero__copy">
                <p class="hero__category">Future of Creative Work</p>
                <h2 class="hero__headline">Headline</h2>
              </div>
              <p class="hero__cta-text">Read</p>
            </div>
          </div>
        </div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    // No inner shift: the card itself stays put, only the copy recedes.
    expect(timelineTweening(main.querySelector('.hero-wrapper'))).toBeUndefined();
    const heroY = gsap.fromTo.mock.calls.find(([, from, to]) => (
      from?.[VAR_HERO_TEXT_Y] === '0px' && to?.scrollTrigger?.end === 'max'
    ));
    expect(heroY[0]).toBe(main.children[0]);
    expect(heroY[2][VAR_HERO_TEXT_Y]()).toBe(`${-1000 * HERO_TEXT_SPEED}px`);

    const overlay = main.querySelector('.section-scroll-overlay');
    expect(overlay.parentElement).toHaveClass('hero');
    expect(main.children[0].querySelector(':scope > .section-scroll-overlay')).toBeNull();
    expect(timelineTweening(overlay).config.scrollTrigger)
      .toMatchObject({ trigger: main.children[1], end: 'top top', scrub: true });
  });

  it('clamps the cover start so a short hero rests undimmed and unshifted', async () => {
    mockMatchMedia(true);
    const vh = 800;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: vh });
    const main = mountMain(`
      <div class="section hero-container">
        <div class="hero-wrapper">
          <div class="hero hero-full-screen"></div>
        </div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const overlay = main.querySelector('.section-scroll-overlay');
    expect(timelineTweening(overlay).config.scrollTrigger.start())
      .toBe(`clamp(top ${vh * COVER_START_VH}px)`);
  });

  it('does not pin or tween the footer', async () => {
    mockMatchMedia(true);
    mountPage('<div class="section section-rounded-default"></div>');

    await initSectionScroll();

    expect(ScrollTrigger.create).not.toHaveBeenCalled();
    expect(gsap.fromTo).not.toHaveBeenCalled();
    expect(gsap.timeline).not.toHaveBeenCalled();
  });

  it('destroys Lenis and reverts GSAP on teardown', async () => {
    mockMatchMedia(true);
    mountPage(`
      <div class="section section-rounded-blue">
        <div class="inner">Card</div>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();
    const instance = Lenis.mock.results[0].value;
    teardownSectionScroll();

    expect(gsap.context.mock.results[0].value.revert).toHaveBeenCalled();
    expect(gsap.ticker.remove).toHaveBeenCalled();
    expect(instance.off).toHaveBeenCalledWith('scroll', ScrollTrigger.update);
    expect(instance.destroy).toHaveBeenCalled();
    // Lag smoothing is global to GSAP's ticker, so a teardown that left it off
    // would follow the visitor into every other animation on the page.
    expect(gsap.ticker.lagSmoothing).toHaveBeenLastCalledWith(500, 33);
    expect(document.querySelector('.section-scroll-overlay')).toBeNull();
    expect(document.querySelector('.section-scroll-slow')).toBeNull();
  });

  it('keeps a covered card in the tab order', async () => {
    mockMatchMedia(true);
    const main = mountMain(`
      <div class="section section-rounded-blue">
        <h2>Covered heading</h2>
        <a href="/x">Buried link</a>
      </div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const link = main.querySelector('a');
    expect(link).not.toHaveAttribute('tabindex');
    expect(main.children[0]).not.toHaveAttribute('inert');
    expect(main.querySelector('h2')).toBeInTheDocument();
  });

  it('scrolls a covered control into view without removing it from the tab order', async () => {
    mockMatchMedia(true);
    const main = mountMain(`
      <div class="section section-rounded-blue"><a href="/x">Buried link</a></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    const link = main.querySelector('a');
    const slow = main.children[0];
    const next = main.children[1];
    const instance = Lenis.mock.results[0].value;
    instance.actualScroll = 2500;
    slow.style.position = 'sticky';
    slow.style.top = '-100px';
    slow.getBoundingClientRect = () => ({
      top: -100, bottom: 500, left: 0, right: 400, width: 400, height: 600, x: 0, y: -100,
    });
    link.getBoundingClientRect = () => ({
      top: 400, bottom: 420, left: 10, right: 100, width: 90, height: 20, x: 10, y: 400,
    });
    next.getBoundingClientRect = () => ({
      top: 300, bottom: 900, left: 0, right: 400, width: 400, height: 600, x: 0, y: 300,
    });
    Object.defineProperty(next, 'offsetTop', { configurable: true, value: 2800 });
    Object.defineProperty(next, 'offsetParent', { configurable: true, value: null });
    document.documentElement.style.setProperty('--nav-height', '80px');
    const originalHitTest = document.elementsFromPoint;
    document.elementsFromPoint = () => [];
    const frames = [];
    const originalRaf = window.requestAnimationFrame;
    const originalCancel = window.cancelAnimationFrame;
    window.requestAnimationFrame = (cb) => {
      frames.push(cb);
      return frames.length;
    };
    window.cancelAnimationFrame = jest.fn();

    try {
      link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      frames[0](0);

      // Next section top 300, link bottom 420, plus 12px of clearance.
      expect(instance.scrollTo).toHaveBeenCalledWith(2368, { immediate: true });
      expect(link).not.toHaveAttribute('tabindex');
    } finally {
      instance.actualScroll = 0;
      document.elementsFromPoint = originalHitTest;
      document.documentElement.style.removeProperty('--nav-height');
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancel;
    }
  });

  it('uncovers the footer from the live scroll when the browser scrolled before focusin', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const { main, footer } = mountPage(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);
    const inner = footer.querySelector('.footer__inner');
    footer.querySelector('.footer__content').innerHTML = '<a href="/subscribe">Subscribe</a>';

    await initSectionScroll();

    const instance = Lenis.mock.results[0].value;
    // Firefox has already scrolled to the link; Lenis has not synced yet.
    instance.scroll = 2283;
    instance.actualScroll = 3398;
    Object.defineProperty(inner, 'offsetHeight', { configurable: true, value: 400 });
    inner.getBoundingClientRect = () => ({
      top: 400, bottom: 800, left: 0, right: 400, width: 400, height: 400, x: 0, y: 400,
    });
    main.children[1].getBoundingClientRect = () => ({
      top: -500, bottom: 700, left: 0, right: 400, width: 400, height: 1200, x: 0, y: -500,
    });
    refreshFooterReveal();

    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      footer.querySelector('a').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

      // Card bottom 700 against the menu's fully-in line at 800 - 400.
      expect(instance.scrollTo).toHaveBeenCalledWith(3398 + 300, { immediate: true });
    } finally {
      instance.scroll = 0;
      instance.actualScroll = 0;
    }
  });

  it('fades the page-header wrapper without taking it out of the tab order', async () => {
    mockMatchMedia(true);
    mountMain(`
      <div class="section page-header-container">
        <div class="page-header-wrapper">
          <h1>Page title</h1>
          <a href="/y">Header link</a>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);

    await initSectionScroll();

    const headerWrap = document.querySelector('.page-header-wrapper');
    const link = headerWrap.querySelector('a');
    const fade = gsap.fromTo.mock.calls.find(([subject]) => subject === headerWrap);
    expect(fade[1]).toEqual({ opacity: 1 });
    expect(link).not.toHaveAttribute('tabindex');
    expect(headerWrap.querySelector('h1')).toBeInTheDocument();
  });

  it('rewires Lenis when motion is opted back in after a teardown', async () => {
    mockMatchMedia(true);
    mountMain(`
      <div class="section section-rounded-blue"><div class="inner">Card</div></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();
    teardownSectionScroll();
    await initSectionScroll();

    // GSAP and the tweens are already in the module cache; Lenis was destroyed,
    // so a fresh instance has to be built and rewired to the ticker.
    expect(Lenis).toHaveBeenCalledTimes(2);
    expect(Lenis.mock.results[1].value.on).toHaveBeenCalledWith('scroll', ScrollTrigger.update);
    expect(gsap.ticker.add).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.section-rounded-blue')).toHaveClass('section-scroll-slow');
  });

  it('fades a coarse pointer in CSS when scroll-driven animations exist', async () => {
    mockMatchMedia(true, { touch: true });
    window.CSS = { supports: () => true };
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 1200 });
    main.children[1].getBoundingClientRect = () => ({ top: 1200 });

    await initSectionScroll();

    expect(gsap.timeline).not.toHaveBeenCalled();
    expect(gsap.context).not.toHaveBeenCalled();
    expect(Lenis).not.toHaveBeenCalled();
    expect(loadCSS).toHaveBeenCalledWith('/styles/features/section-scroll.css');
    expect(main).toHaveClass('section-scroll-css-cover');
    expect(main.style.getPropertyValue('timeline-scope')).toBe('--section-scroll-cover-0');
    expect(main.children[1].style.getPropertyValue('view-timeline-name')).toBe('--section-scroll-cover-0');
    expect(main.children[0].style.getPropertyValue('--section-scroll-dim-start')).toBe('320px');
    expect(main.children[0].style.getPropertyValue('--section-scroll-dim-end')).toBe('800px');
    expect(main.children[0].style.getPropertyValue('--section-scroll-dim-timeline')).toBe('--section-scroll-cover-0');
    const overlay = main.querySelector('.section-scroll-overlay');
    expect(overlay).toBeTruthy();
    expect(overlay.style.getPropertyValue('animation-timeline')).toBe('--section-scroll-cover-0');

    teardownSectionScroll();
    expect(main).not.toHaveClass('section-scroll-css-cover');
    expect(main.style.getPropertyValue('timeline-scope')).toBe('');
    expect(document.querySelector('.section-scroll-overlay')).toBeNull();
    delete window.CSS;
  });

  it('overlaps an intro hero in CSS on a coarse pointer with scroll-driven animations', async () => {
    mockMatchMedia(true, { touch: true });
    window.CSS = { supports: () => true };
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section page-header-container hero-container">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
        <div class="hero-wrapper">
          <div class="hero"></div>
        </div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 400 });

    await initSectionScroll();

    expect(gsap.timeline).not.toHaveBeenCalled();
    expect(main.children[0]).toHaveClass('section-scroll-intro');
    const shift = parseFloat(main.children[0].style.getPropertyValue('--section-scroll-intro-shift'));
    const from = parseFloat(main.children[0].style.getPropertyValue('--section-scroll-intro-from'));
    const to = parseFloat(main.children[0].style.getPropertyValue('--section-scroll-intro-to'));
    expect(shift).toBeGreaterThan(0);
    expect(shift).toBeLessThanOrEqual((to - from) / 2);
    delete window.CSS;
  });

  it('keeps GSAP on a fine pointer even when scroll-driven animations exist', async () => {
    mockMatchMedia(true);
    window.CSS = { supports: () => true };
    mountMain(`
      <div class="section section-rounded-blue"><div class="inner">Card</div></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();

    expect(gsap.timeline).toHaveBeenCalled();
    expect(document.querySelector('main')).not.toHaveClass('section-scroll-css-cover');
    delete window.CSS;
  });

  it('does not build Lenis on touch even once GSAP is cached', async () => {
    mockMatchMedia(true);
    mountMain(`
      <div class="section section-rounded-blue"><div class="inner">Card</div></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();
    expect(Lenis).toHaveBeenCalledTimes(1);
    teardownSectionScroll();

    mockMatchMedia(true, { touch: true });
    await initSectionScroll();

    expect(Lenis).toHaveBeenCalledTimes(1);
  });

  it('garage-doors a plain last section without loading GSAP or Lenis', async () => {
    mockMatchMedia(true);
    const { main, footer } = mountPage(`
      <div class="section"></div>
      <div class="section"></div>
    `);

    await initSectionScroll();

    expect(loadCSS).toHaveBeenCalledWith('/styles/features/section-scroll.css');
    expect(loadCSS).not.toHaveBeenCalledWith('/deps/lenis/dist/lenis.css');
    expect(Lenis).not.toHaveBeenCalled();
    expect(gsap.context).not.toHaveBeenCalled();
    expect(gsap.ticker.add).not.toHaveBeenCalled();
    expect(main).toHaveClass('section-scroll-reveal-main');
    expect(main.children[0]).not.toHaveClass('section-scroll-reveal');
    expect(main.children[1]).toHaveClass('section-scroll-reveal');
    expect(footer).toHaveClass('section-scroll-under');
  });

  it('fades the page header without covering the next section', async () => {
    mockMatchMedia(true);
    const { main } = mountPage(`
      <div class="section">
        <div class="page-header-wrapper">
          <div class="page-header"></div>
        </div>
        <div class="hero-wrapper">
          <div class="hero"></div>
        </div>
      </div>
      <div class="section"></div>
    `);

    await initSectionScroll();

    expect(loadCSS).toHaveBeenCalledWith('/styles/features/section-scroll.css');
    expect(loadCSS).toHaveBeenCalledWith('/deps/lenis/dist/lenis.css');
    expect(Lenis).toHaveBeenCalled();
    expect(gsap.fromTo).toHaveBeenCalledWith(
      main.querySelector('.page-header-wrapper'),
      { opacity: 1 },
      expect.objectContaining({ opacity: 0 }),
    );
    expect(main.children[0]).toHaveClass('section-scroll-intro');
    expect(main.children[0]).not.toHaveClass('section-scroll-slow');
    expect(main.children[1]).not.toHaveClass('section-scroll-next');
    expect(main.querySelector('.section-scroll-overlay')).toBeNull();
    expect(main.querySelector('.page-header-wrapper')).toHaveClass('section-scroll-fade');
  });

  it('strips footer reveal classes on teardown', async () => {
    mockMatchMedia(true);
    const { main, footer } = mountPage('<div class="section section-rounded-default"></div>');

    await initSectionScroll();
    expect(footer).toHaveClass('section-scroll-under');

    teardownSectionScroll();

    expect(footer).not.toHaveClass('section-scroll-under');
    expect(footer).not.toHaveClass('section-scroll-logo');
    expect(main).not.toHaveClass('section-scroll-reveal-main');
    expect(main.children[0]).not.toHaveClass('section-scroll-reveal');
    expect(footer.querySelector('.footer__inner').style.getPropertyValue('--section-scroll-inner-progress')).toBe('');
  });
});

describe('resize', () => {
  /**
   * @returns {void}
   */
  function resize() {
    jest.useFakeTimers();
    window.dispatchEvent(new Event('resize'));
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  }

  it('refreshes triggers and re-measures instead of rebuilding them', async () => {
    mockMatchMedia(true);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);
    Object.defineProperty(main.children[0], 'offsetHeight', { configurable: true, value: 1200 });

    await initSectionScroll();
    const timelinesBefore = gsap.timeline.mock.calls.length;
    const overlay = main.querySelector('.section-scroll-overlay');
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
    resize();

    expect(ScrollTrigger.refresh).toHaveBeenCalled();
    expect(Lenis.mock.results[0].value.resize).toHaveBeenCalled();
    // Tweens are untouched, and the overlay node survives.
    expect(gsap.timeline.mock.calls).toHaveLength(timelinesBefore);
    expect(gsap.context).toHaveBeenCalledTimes(1);
    expect(main.querySelector('.section-scroll-overlay')).toBe(overlay);
    // Geometry CSS reads is recomputed for the new viewport.
    expect(main.children[0].style.getPropertyValue('--section-scroll-slow-top'))
      .toBe(`${1000 * COVER_START_VH - 1200}px`);
  });

  it('rebuilds when touch scrolling changes, because work moves to CSS', async () => {
    mockMatchMedia(true);
    mountMain(`
      <div class="section page-header-container">
        <div class="page-header-wrapper"><div class="page-header"></div></div>
      </div>
      <div class="section section-rounded-blue"></div>
    `);

    await initSectionScroll();
    expect(gsap.context).toHaveBeenCalledTimes(1);

    mockMatchMedia(true, { touch: true });
    resize();

    expect(gsap.context).toHaveBeenCalledTimes(2);
    expect(ScrollTrigger.refresh).not.toHaveBeenCalled();
  });

  it('moves a coarse pointer onto CSS fades without building another GSAP context', async () => {
    mockMatchMedia(true);
    window.CSS = { supports: () => true };
    const main = mountMain(`
      <div class="section section-rounded-blue"></div>
      <div class="section section-rounded-default"></div>
    `);

    await initSectionScroll();
    expect(gsap.context).toHaveBeenCalledTimes(1);

    mockMatchMedia(true, { touch: true });
    resize();

    expect(gsap.context).toHaveBeenCalledTimes(1);
    expect(main).toHaveClass('section-scroll-css-cover');
    expect(ScrollTrigger.refresh).not.toHaveBeenCalled();
    delete window.CSS;
  });
});
