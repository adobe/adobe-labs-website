const MODULE = './bottom-bar.js';

/**
 * @param {Object<string, string>} meta
 */
function setMeta(meta) {
  document.head.innerHTML = '';
  Object.entries(meta).forEach(([name, content]) => {
    const tag = document.createElement('meta');
    tag.name = name;
    tag.content = content;
    document.head.append(tag);
  });
}

/**
 * @param {{ hero?: boolean }} [options]
 * @returns {HTMLElement} main
 */
function setPage({ hero = false } = {}) {
  document.body.innerHTML = `<header></header><main>${hero ? '<div class="hero"></div>' : ''}<p><a href="#x">Link</a></p></main><footer></footer>`;
  return document.querySelector('main');
}

function rect(values) {
  return () => ({
    top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, ...values,
  });
}

/**
 * @param {number} y scrollY
 * @param {object} mod bottom-bar module
 */
function scrollTo(y, mod) {
  window.scrollY = y;
  mod.syncBottomBar();
}

async function load({ meta = {}, path = '/', hero = false } = {}) {
  setMeta(meta);
  window.history.pushState({}, '', path);
  const main = setPage({ hero });
  main.getBoundingClientRect = rect({ bottom: 5000 - window.scrollY });
  jest.resetModules();
  const mod = await import(MODULE);
  return { mod, main };
}

const ARTICLE = { template: 'article' };
const value = (sel) => document.querySelector(sel);
const actionIds = () => [...document.querySelectorAll('[data-bottom-bar-action]')]
  .map((el) => el.dataset.bottomBarAction);

beforeEach(() => {
  window.scrollY = 0;
  window.innerHeight = 800;
  window.innerWidth = 1280;
  window.scrollBy = jest.fn();
});

afterEach(() => {
  document.body.className = '';
  document.documentElement.className = '';
});

describe('template resolution', () => {
  it.each([
    [{}, '/', 'page'],
    [{}, '/research/paper', 'page'],
    [ARTICLE, '/research/paper', 'research'],
    [ARTICLE, '/workflows/flow', 'research'],
    [ARTICLE, '/playground/tool', 'experiment'],
    [ARTICLE, '/sneaks/thing', 'sneak'],
    [ARTICLE, '/field-notes/note', 'page'],
    [{ template: 'article, experiment' }, '/research/x', 'experiment'],
    [{ ...ARTICLE, 'labs-bottom-bar-template': 'Sneak' }, '/research/x', 'sneak'],
    [{ ...ARTICLE, 'labs-bottom-bar-template': 'bogus' }, '/playground/x', 'experiment'],
  ])('meta %j at %s → %s', async (meta, path, expected) => {
    const { mod } = await load({ meta, path });
    expect(mod.getBottomBarTemplate()).toBe(expected);
    mod.default();
    expect(value('.bottom-bar').dataset.template).toBe(expected);
  });
});

describe('built-in actions', () => {
  it('renders nothing when no action applies, but still signals ready', async () => {
    const { mod } = await load();
    const listener = jest.fn();
    document.addEventListener(mod.BOTTOM_BAR_READY_EVENT, listener);
    mod.default();
    expect(value('.bottom-bar').hidden).toBe(true);
    expect(document.body).not.toHaveClass('has-bottom-bar');
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(mod.whenBottomBarReady()).resolves.toEqual(expect.objectContaining({ template: 'page' }));
    document.removeEventListener(mod.BOTTOM_BAR_READY_EVENT, listener);
  });

  it('shows Download only on research with a real file; PDFs open in a new tab', async () => {
    const { mod } = await load({ meta: { ...ARTICLE, 'download-link': '/docs/paper.pdf' }, path: '/research/p' });
    mod.default();
    const link = value('[data-bottom-bar-action="download"] a');
    expect(link).toHaveAttribute('href', 'http://localhost/docs/paper.pdf');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).not.toHaveAttribute('download');
    expect(link).toHaveTextContent('PDF (opens in a new tab)');
    expect(document.body.dataset.bottomBarActions).toBe('download');
    expect(document.body).toHaveClass('has-bottom-bar');
  });

  it('forces a download for non-PDF files', async () => {
    const { mod } = await load({ meta: { ...ARTICLE, 'download-link': '/docs/data%20set.zip' }, path: '/research/p' });
    mod.default();
    const link = value('[data-bottom-bar-action="download"] a');
    expect(link).toHaveAttribute('download', 'data set.zip');
    expect(link).not.toHaveAttribute('target');
  });

  it('never shows Download on experiments, even with a link', async () => {
    const { mod } = await load({
      meta: { ...ARTICLE, 'download-link': '/docs/paper.pdf', 'try-now-link': 'https://firefly.adobe.com/' },
      path: '/playground/x',
    });
    mod.default();
    expect(actionIds()).toEqual(['try-now']);
    const tryNow = value('[data-bottom-bar-action="try-now"] a');
    expect(tryNow).toHaveClass('bottom-bar__action--primary');
    expect(tryNow).toHaveAttribute('rel', 'noopener');
  });

  it('rejects unsafe Try now links', async () => {
    // eslint-disable-next-line no-script-url
    const { mod } = await load({ meta: { ...ARTICLE, 'try-now-link': 'javascript:alert(1)' }, path: '/sneaks/x' });
    mod.default();
    expect(actionIds()).toEqual([]);
    expect(value('.bottom-bar').hidden).toBe(true);
  });
});

describe('registration API', () => {
  it('orders actions, filters by template and availability, and supports late registration', async () => {
    const { mod } = await load({ meta: { ...ARTICLE, 'try-now-link': 'https://example.com/' }, path: '/playground/x' });
    mod.registerBottomBarAction({ id: 'share', label: 'Share', order: mod.BOTTOM_BAR_ORDER.share });
    mod.registerBottomBarAction({
      id: 'react', label: 'React', order: mod.BOTTOM_BAR_ORDER.react, separatorAfter: true,
    });
    mod.registerBottomBarAction({ id: 'research-only', label: 'X', templates: ['research'] });
    mod.registerBottomBarAction({ id: 'no-audio', label: 'Listen', isAvailable: () => false });
    mod.default();
    expect(actionIds()).toEqual(['react', 'share', 'try-now']);
    expect(value('.bottom-bar__separator')).toBeInTheDocument();

    const unregister = mod.registerBottomBarAction({ id: 'comment', label: 'Comment', order: mod.BOTTOM_BAR_ORDER.comment });
    expect(actionIds()).toEqual(['react', 'comment', 'share', 'try-now']);
    unregister();
    mod.unregisterBottomBarAction('react');
    expect(actionIds()).toEqual(['share', 'try-now']);
    expect(value('.bottom-bar__separator')).not.toBeInTheDocument();
  });

  it('isolates failing actions and validates input', async () => {
    const { mod } = await load();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    mod.default();
    mod.registerBottomBarAction({ id: 'boom', label: 'Boom', render: () => { throw new Error('x'); } });
    mod.registerBottomBarAction({ id: 'ok', label: 'OK' });
    expect(actionIds()).toEqual(['ok']);
    expect(() => mod.registerBottomBarAction({ id: 'nolabel' })).toThrow(TypeError);
    error.mockRestore();
  });

  it('calls onActivate with context and renders accessible buttons', async () => {
    const { mod } = await load();
    mod.default();
    const onActivate = jest.fn();
    mod.registerBottomBarAction({
      id: 'share', label: 'Share', icon: '<svg></svg>', onActivate,
    });
    const button = value('[data-bottom-bar-action="share"] button');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAccessibleName('Share');
    expect(value('.bottom-bar__icon')).toHaveAttribute('aria-hidden', 'true');
    button.click();
    expect(onActivate).toHaveBeenCalledWith(expect.any(Event), expect.objectContaining({
      template: 'page', openPanel: mod.openBottomBarPanel,
    }));
    expect(value('.bottom-bar__bar')).toHaveAttribute('aria-label', 'Page actions');
  });
});

describe('panels', () => {
  async function setup() {
    const { mod } = await load();
    mod.default();
    mod.registerBottomBarAction({ id: 'share', label: 'Share' });
    const trigger = value('[data-bottom-bar-action="share"] button');
    trigger.focus();
    return { mod, trigger };
  }

  it('opens a labelled dialog, closes on Escape and returns focus', async () => {
    const { mod, trigger } = await setup();
    const onClose = jest.fn();
    const content = document.createElement('a');
    content.href = '#copy';
    const panel = mod.openBottomBarPanel({
      trigger, label: 'Share this page', content, onClose,
    });
    expect(panel.element).toHaveAttribute('role', 'dialog');
    expect(panel.element).toHaveAccessibleName('Share this page');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', panel.element.id);
    expect(document.activeElement).toBe(panel.element);
    expect(value('.bottom-bar')).toHaveClass('bottom-bar--visible');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.element).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on outside pointer down and when a second panel opens', async () => {
    const { mod, trigger } = await setup();
    const first = mod.openBottomBarPanel({ trigger, label: 'One' });
    const second = mod.openBottomBarPanel({ trigger, label: 'Two' });
    expect(first.element).not.toBeInTheDocument();
    expect(document.querySelectorAll('.bottom-bar__panel')).toHaveLength(1);

    document.querySelector('main p').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(second.element).not.toBeInTheDocument();
  });

  it('closes when focus moves outside the bar', async () => {
    const { mod, trigger } = await setup();
    const panel = mod.openBottomBarPanel({ trigger, label: 'One' });
    value('main a').focus();
    expect(panel.element).not.toBeInTheDocument();
    expect(document.activeElement).toBe(value('main a'));
  });

  it('expands the bar inline and restores focus on close', async () => {
    const { mod, trigger } = await setup();
    const expansion = mod.expandBottomBar({ trigger, label: 'Audio player', content: (body) => body.append('Player') });
    expect(value('.bottom-bar__bar .bottom-bar__expansion')).toHaveTextContent('Player');
    expect(value('.bottom-bar')).toHaveClass('bottom-bar--expanded');
    value('main a').focus();
    expansion.close();
    expect(value('.bottom-bar__expansion')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('announces outcomes politely', async () => {
    jest.useFakeTimers();
    const { mod } = await setup();
    mod.announceBottomBar('Link copied.');
    jest.advanceTimersByTime(60);
    expect(value('.bottom-bar [role="status"]')).toHaveTextContent('Link copied.');
    expect(value('.bottom-bar__toast')).toHaveClass('bottom-bar__toast--visible');
    jest.useRealTimers();
  });
});

describe('scroll behaviour', () => {
  async function setup({ hero = false, end = 4000 } = {}) {
    const { mod, main } = await load({ hero });
    main.getBoundingClientRect = () => ({ bottom: end + window.innerHeight - window.scrollY });
    mod.default();
    mod.registerBottomBarAction({ id: 'share', label: 'Share' });
    return { mod, main, root: value('.bottom-bar') };
  }

  it('stays hidden above the threshold, tucks on scroll down and returns on scroll up', async () => {
    const { mod, root } = await setup();
    const visibility = jest.fn();
    document.addEventListener(mod.BOTTOM_BAR_VISIBILITY_EVENT, visibility);
    scrollTo(100, mod);
    expect(root).not.toHaveClass('bottom-bar--visible');
    scrollTo(600, mod);
    expect(root).not.toHaveClass('bottom-bar--visible');
    scrollTo(500, mod);
    expect(root).toHaveClass('bottom-bar--visible');
    expect(visibility).toHaveBeenLastCalledWith(expect.objectContaining({
      detail: expect.objectContaining({ visible: true }),
    }));
    scrollTo(503, mod);
    expect(root).toHaveClass('bottom-bar--visible');
    scrollTo(700, mod);
    expect(root).not.toHaveClass('bottom-bar--visible');
    scrollTo(200, mod);
    expect(root).not.toHaveClass('bottom-bar--visible');
    document.removeEventListener(mod.BOTTOM_BAR_VISIBILITY_EVENT, visibility);
  });

  it('stays visible near the end of main and while held', async () => {
    const { mod, root } = await setup();
    scrollTo(300, mod);
    scrollTo(3900, mod);
    expect(root).toHaveClass('bottom-bar--visible');
    scrollTo(1000, mod);
    const release = mod.holdBottomBarVisible('audio');
    scrollTo(1500, mod);
    expect(root).toHaveClass('bottom-bar--visible');
    release();
    scrollTo(2000, mod);
    expect(root).not.toHaveClass('bottom-bar--visible');
  });

  it('waits for the hero to clear', async () => {
    const { mod, main, root } = await setup({ hero: true });
    main.querySelector('.hero').getBoundingClientRect = () => ({ bottom: 700 - window.scrollY });
    scrollTo(300, mod);
    scrollTo(250, mod);
    expect(root).not.toHaveClass('bottom-bar--visible');
    scrollTo(500, mod);
    scrollTo(400, mod);
    expect(root).toHaveClass('bottom-bar--visible');
  });

  it('shows immediately on short pages', async () => {
    const { mod, root } = await setup({ end: 100 });
    scrollTo(0, mod);
    expect(root).toHaveClass('bottom-bar--visible');
    expect(root.style.getPropertyValue('--bottom-bar-progress')).toBe('0.0000');
  });

  it('clamps progress to main content', async () => {
    const { mod, root } = await setup({ end: 1000 });
    scrollTo(500, mod);
    expect(root.style.getPropertyValue('--bottom-bar-progress')).toBe('0.5000');
    scrollTo(5000, mod);
    expect(root.style.getPropertyValue('--bottom-bar-progress')).toBe('1.0000');
  });

  it('keeps focused page content out from under the bar', async () => {
    const { mod, root } = await setup();
    scrollTo(400, mod);
    scrollTo(300, mod);
    root.querySelector('.bottom-bar__bar').getBoundingClientRect = () => ({
      top: 720, bottom: 780, left: 500, right: 780, height: 60,
    });
    const link = value('main a');
    link.getBoundingClientRect = () => ({
      top: 740, bottom: 760, left: 600, right: 700,
    });
    link.focus();
    expect(window.scrollBy).toHaveBeenCalledWith({ top: 56, behavior: 'instant' });
  });

  it('stays visible while focus is inside the bar', async () => {
    const { mod, root } = await setup();
    scrollTo(300, mod);
    value('[data-bottom-bar-action="share"] button').focus();
    scrollTo(1200, mod);
    expect(root).toHaveClass('bottom-bar--visible');
  });
});
