/**
 * Page startup for this project. Runs on every page.
 *
 * This file owns the page lifecycle: it converts authored document content
 * into the markup this site expects (decorateMain), then loads the page in
 * three passes — what the visitor sees first (eager), the rest of the page
 * (lazy), and non-essential extras a few seconds later (delayed).
 *
 * It does that work using the toolbox of functions provided by aem.js
 * (aem.js should not be edited; project-specific behavior goes here).
 */
import {
  loadHeader,
  loadFooter,
  decorateIcons,
  decorateSections,
  decorateBlocks,
  decorateTemplateAndTheme,
  waitForFirstImage,
  loadSection,
  loadSections,
  loadCSS,
  buildBlock,
  getMetadata,
} from './aem.js';
import {
  addMarkdownAlternate,
  addStructuredData,
  buildArticleAuthorMeta,
  buildArticleMetaActions,
  buildArticlePreFooter,
  debounce,
  ensureSkipLink,
  decorateArticleMetaSections,
  ensureArticleBackToTop,
  decorateArticleSections,
  decorateSectionMetadata,
  decorateVisuallyHiddenHeadings,
  decorateBlockquotes,
  decorateCodeBlocks,
  isArticleDetailPage,
  isReducedDataOff,
  watchExternalLinks,
} from './utils/utils.js';

if (window.trustedTypes && window.trustedTypes.createPolicy) {
  const innerTT = window.trustedTypes.createPolicy('tt-inner', {
    createHTML: (s) => s, // avoid stack overflow
  });

  window.trustedTypes.createPolicy('default', {
    createHTML: (input, type, sink) => {
      let processedInput = input;
      if (/srcdoc\s*=/i.test(processedInput)) {
        const doc = new DOMParser().parseFromString(innerTT.createHTML(processedInput), 'text/html');
        doc.querySelectorAll('iframe[srcdoc]').forEach((el) => el.removeAttribute('srcdoc'));
        processedInput = doc.body.innerHTML;
      }
      if (sink.includes('createContextualFragment') || sink.includes('Document write')) {
        const doc = new DOMParser().parseFromString(innerTT.createHTML(processedInput), 'text/html');
        doc.querySelectorAll('script').forEach((el) => el.remove());
        processedInput = doc.body.innerHTML;
      }
      return processedInput;
    },
    createScriptURL: (input) => input,
    createScript: (input) => input,
  });
}

/**
 * Turns `/widgets/...` links into widget blocks.
 * @param {Element} main The container element
 */
function buildWidgetAutoBlocks(main) {
  const widgetLinks = [...main.querySelectorAll('a[href*="/widgets/"]')];
  widgetLinks.forEach((link) => {
    if (link.closest('.widget')) return;
    const newLink = link.cloneNode(true);
    const widgetBlock = buildBlock('widget', { elems: [newLink] });
    const p = link.closest('p');
    if (
      p
      && p.querySelectorAll('a').length === 1
      && p.querySelector('a') === link
      && p.textContent.trim() === link.textContent.trim()
    ) {
      p.replaceWith(widgetBlock);
    } else {
      link.replaceWith(widgetBlock);
    }
  });
}

/**
 * Builds all synthetic blocks in a container element.
 * @param {Element} main The container element
 */
function buildAutoBlocks(main) {
  try {
    buildArticleAuthorMeta(main);
    buildArticleMetaActions(main);
    buildArticlePreFooter(main);
    // auto load `*/fragments/*` references
    // The globe block fetches its own data page. Leave that link in place.
    const fragments = [...main.querySelectorAll('a[href*="/fragments/"]')]
      .filter((anchor) => !anchor.closest('.fragment') && !anchor.closest('.globe-gallery'));
    if (fragments.length > 0) {
      // eslint-disable-next-line import/no-cycle
      import('../blocks/fragment/fragment.js').then(({ loadFragment }) => {
        fragments.forEach(async (fragment) => {
          try {
            const { pathname } = new URL(fragment.href);
            const frag = await loadFragment(pathname);
            fragment.parentElement.replaceWith(...frag.children);
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('Fragment loading failed', error);
          }
        });
      });
    }
    buildWidgetAutoBlocks(main);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Auto Blocking failed', error);
  }
}

/**
 * Opens `/modals/` links as a modal; listens on `doc`, not `main`, for header/footer CTAs.
 * @param {Document} doc The document to listen on
 */
function bindModalLinks(doc) {
  doc.addEventListener('click', async (event) => {
    const link = event.target.closest('a[href*="/modals/"]');
    if (!link) return;
    event.preventDefault();
    const { openModal } = await import(`${window.hlx.codeBasePath}/blocks/modal/modal.js`);
    openModal(link.href);
  });
}

/**
 * Decorates formatted links to style them as buttons.
 * @param {HTMLElement} main The main container element
 */
function decorateButtons(main) {
  main.querySelectorAll('p a[href]').forEach((a) => {
    const p = a.closest('p');
    const text = a.textContent.trim();

    // quick structural checks
    if (a.querySelector('img') || p.textContent.trim() !== text) return;

    // skip URL display links
    try {
      if (new URL(a.href).href === new URL(text, window.location).href) return;
    } catch { /* continue */ }

    // require authored formatting for buttonization
    const strong = a.closest('strong');
    const em = a.closest('em');
    if (!strong && !em) return;

    p.className = 'button-wrapper';
    a.className = 'button';
    if (a.getAttribute('aria-disabled') === 'true') {
      a.tabIndex = -1;
      a.addEventListener('click', (event) => event.preventDefault());
    }
    if (strong && em) { // high-impact call-to-action
      a.classList.add('accent');
      const outer = strong.contains(em) ? strong : em;
      outer.replaceWith(a);
    } else if (strong) {
      a.classList.add('primary');
      strong.replaceWith(a);
    } else {
      a.classList.add('secondary');
      em.replaceWith(a);
    }
  });
}

/**
 * Decorates the main element.
 * @param {Element} main The main element
 */
// eslint-disable-next-line import/prefer-default-export
export function decorateMain(main) {
  if (main.parentElement === document.body && !main.id) {
    main.id = 'main';
    if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
  }
  decorateIcons(main);
  buildAutoBlocks(main);
  decorateSections(main);
  decorateSectionMetadata(main);
  decorateVisuallyHiddenHeadings(main);
  decorateArticleSections(main);
  decorateArticleMetaSections(main);
  decorateBlocks(main);
  decorateButtons(main);
  decorateBlockquotes(main);
  decorateCodeBlocks(main);
}

/**
 * Applies the dark or light mode theme attribute to the HTML tag, that is used by
 * color tokens and scripts. It is applied either by the existence of page
 * metadata (i.e. dark mode is forced) or a user's preferred color scheme.
 */
function decorateDarkMode() {
  const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const updateColorTheme = (useDark) => {
    document.documentElement.dataset.theme = (useDark ? 'dark' : 'light');
  };

  // Prefers dark mode, or page is always dark mode.
  updateColorTheme(darkModeQuery.matches || getMetadata('dark-mode')?.toLowerCase() === 'true');

  // Listen for any browser/OS change to prefers-color-scheme, and update.
  darkModeQuery.addEventListener('change', (event) => {
    updateColorTheme(event.matches || getMetadata('dark-mode')?.toLowerCase() === 'true');
  });
}

/**
 * Load Typekit after LCP. Adobe Fonts is a second origin; connecting
 * to it in `<head>` competes with first-party CSS and the LCP image.
 */
async function loadFonts() {
  await loadCSS('https://use.typekit.net/xsh2otx.css');
  try {
    if (!window.location.hostname.includes('localhost')) sessionStorage.setItem('fonts-loaded', 'true');
  } catch (e) {
    // sessionStorage can throw in some privacy modes
  }
}

/**
 * Loads everything needed to get to LCP.
 * @param {Element} doc The container element
 */
async function loadEager(doc) {
  document.documentElement.lang = 'en';
  addStructuredData(doc);
  addMarkdownAlternate(doc);
  decorateDarkMode();
  decorateTemplateAndTheme();
  const main = doc.querySelector('main');
  if (main) {
    decorateMain(main);
  }
  ensureSkipLink(doc);
  ensureArticleBackToTop(doc);

  const isInIframe = window.self !== window.top;
  if (!isInIframe) {
    watchExternalLinks(doc);
  }

  if (main) {
    document.body.classList.add('appear');
    await loadSection(main.querySelector('.section'), waitForFirstImage);
  }

  try {
    /* if desktop (proxy for fast connection) or fonts already loaded, load Typekit */
    if (window.innerWidth >= 900 || sessionStorage.getItem('fonts-loaded')) {
      loadFonts();
    }
  } catch (e) {
    // do nothing
  }
}

/**
 * Down state: include inline and block sizes for elements that use S2 calculated perspective.
 * Sets custom property values used by the perspective CSS.
 */
function setCalculatedPerspective() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }
  const elements = document.querySelectorAll('.button, .filter-group__button');
  elements.forEach((el) => {
    if (el.offsetWidth === 0 || el.offsetHeight === 0) return;
    el.style.setProperty('--active-downstate-inline-size', `${el.offsetWidth}px`);
    el.style.setProperty('--active-downstate-block-size', `${el.offsetHeight}px`);
  });
}

/**
 * Warms a module that is about to be dynamically imported by another module.
 *
 * A dynamic `import()` inside a module cannot be requested until that module's
 * own dependency graph has resolved, so a vendored bundle sitting behind one
 * starts downloading several round trips late. This hint starts it immediately
 * without putting it in any static import graph, which is why it stays a hint
 * and never becomes an import. Browsers without `modulepreload` ignore it.
 *
 * @param {string} path Module path relative to the code base
 * @returns {void}
 */
function modulePreload(path) {
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = `${window.hlx.codeBasePath}${path}`;
  document.head.append(link);
}

/**
 * Loads everything that doesn't need to be delayed.
 * @param {Element} doc The container element
 */
async function loadLazy(doc) {
  loadHeader(doc.querySelector('body > header'));
  bindModalLinks(doc);

  const main = doc.querySelector('main');
  await loadSections(main);

  const { hash } = window.location;
  const element = hash ? doc.getElementById(hash.substring(1)) : false;
  // `instant` rather than the `scroll-behavior: smooth` that `styles.css` sets:
  // a load-time deep link has nothing to animate from, and on motion pages
  // Lenis attaches mid-flight and takes over the scroll position, stranding an
  // in-progress smooth scroll short of the anchor.
  if (hash && element) element.scrollIntoView({ behavior: 'instant' });

  loadFooter(doc.querySelector('body > footer'));

  loadCSS(`${window.hlx.codeBasePath}/styles/lazy-styles.css`);
  loadFonts();

  // Bottom bar (PRD spec-dock): opt-in per page while the stacked actions land.
  if (getMetadata('labs-bottom-bar').trim().toLowerCase() === 'on') {
    Promise.all([
      loadCSS(`${window.hlx.codeBasePath}/styles/features/bottom-bar.css`),
      import('./features/bottom-bar/bottom-bar.js'),
    ])
      .then(([, mod]) => mod.default())
      // eslint-disable-next-line no-console
      .catch((error) => console.error('Bottom bar failed to load:', error));
  }

  // Social card (PRD spec-social-card): the Quote card / Share → Social card dialog.
  // Outside the bottom-bar block because highlight pages need it without the bar.
  if (getMetadata('labs-social-card').trim().toLowerCase() === 'on') {
    Promise.all([
      loadCSS(`${window.hlx.codeBasePath}/styles/features/social-card.css`),
      import('./features/social-card/social-card.js'),
    ])
      .then(([, mod]) => mod.default())
      // eslint-disable-next-line no-console
      .catch((error) => console.error('Social card failed to load:', error));
  }

  // Down state: include inline and block sizes for elements that use S2 calculated perspective.
  setCalculatedPerspective();
  const setCalcPerspectiveDebounced = debounce(setCalculatedPerspective);
  window.addEventListener('resize', setCalcPerspectiveDebounced);

  // Footer garage door, plus section cover motion when a later section covers
  // the one before it. Guarded here so reduced-motion requests fetch none of
  // it; the module then owns the change listener, so turning reduced motion
  // *on* later still stops the animation. Turning it off later needs a
  // reload, which is the safe asymmetry. A last section with no
  // `section-rounded-*` class still covers the footer, because CSS rounds it
  // with `:last-child`. A full-screen hero does not. GSAP is preloaded when a
  // rounded section can cover the one before it, and when a page header and
  // default hero share a section so the header can fade.
  const sections = [...(main?.querySelectorAll(':scope > .section') ?? [])];
  const rounded = sections.some((section) => (
    typeof section.className === 'string' && section.className.includes('section-rounded-')
  ));
  const headerHeroFade = sections.some((section) => (
    section.querySelector('.page-header')
    && section.querySelector('.hero:not(.hero-full-screen)')
  ));
  const last = sections.at(-1);
  const lastIsFullScreenHero = Boolean(
    last?.classList.contains('hero-container') && last.querySelector('.hero-full-screen'),
  );
  const footerCover = rounded || (last && !lastIsFullScreenHero);
  if (footerCover && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    // GSAP is the largest asset these pages load and it sits two levels deep
    // behind `section-scroll/init.js`. Warm it here so it downloads alongside that
    // module's imports instead of after them. Lenis is small and is fetched in
    // parallel with GSAP, so it needs no hint. A coarse pointer that can fade
    // in CSS never uses the bundle; `config-and-utils.js` knows that and is already a
    // dependency of the module below, so the check does not add a request.
    // A page that only garage-doors the footer never uses the bundle.
    const scrollReady = import('./section-scroll/init.js');
    if (rounded || headerHeroFade) {
      import('./section-scroll/config-and-utils.js')
        .then(({ usesCssCover }) => {
          if (!usesCssCover()) modulePreload('/deps/gsap/dist/index.js');
        })
        .catch(() => { /* the scroll import below reports the failure */ });
    }
    scrollReady
      .then((mod) => mod.initSectionScroll())
      .catch(() => { /* motion is optional: leave the static layout in place */ });
  }
}

/**
 * Loads everything that happens a lot later,
 * without impacting the user experience.
 */
function loadDelayed() {
  window.setTimeout(() => {
    // Adobe Privacy Library and the additional scripts it loads that are tied to cookie consent.
    import('./features/consent-check.js')
      .then(({ default: initPrivacyLibrary }) => initPrivacyLibrary())
      .catch((error) => {
        /* eslint-disable-next-line no-console */
        console.error('The Adobe Privacy library encountered an error:', error);
      });

    // Adobe Experience Platform "marketingtech" scripts. Loaded after the Privacy library has
    // started, since this reads cookie consent from its events.
    import('./features/marketing-tech.js')
      .then(({ default: loadMarketingTech }) => loadMarketingTech())
      .catch((error) => {
        /* eslint-disable-next-line no-console */
        console.error('Adobe marketingtech encountered an error:', error);
      });

    // Content Credentials (CR Pin): Read images to look for content credentials,
    // and add CR pins to any that have them. Only article pages show CR pins.
    // Since the c2pa library is large, loading is skipped when the visitor has asked to save data.
    if (isArticleDetailPage() && isReducedDataOff()) {
      loadCSS(`${window.hlx.codeBasePath}/styles/features/content-credentials.css`);
      import('./features/content-credentials/content-credentials.js')
        .then(({ default: initContentCredentials }) => initContentCredentials())
        .catch((error) => {
          /* eslint-disable-next-line no-console */
          console.error('The Content Credentials library encountered an error:', error);
        });
    }
  }, 3000);
}

async function loadPage() {
  await loadEager(document);
  await loadLazy(document);
  loadDelayed();
}

loadPage();
