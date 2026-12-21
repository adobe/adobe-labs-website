/* eslint-disable max-classes-per-file */
import { readFileSync } from 'fs';
import { join } from 'path';

const MODULE = './bottom-bar.js';

let onConnected = () => {};
customElements.define('bb-close-on-connect', class extends HTMLElement {
  connectedCallback() { onConnected(this); }
});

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

  it('keeps an in-page Download in flow and does not duplicate it', async () => {
    const { mod, main } = await load({ meta: { ...ARTICLE, 'download-link': '/docs/paper.pdf' }, path: '/research/p' });
    main.insertAdjacentHTML('afterbegin', '<div class="article-meta__actions"><a data-meta-action="download" href="/docs/paper.pdf">Download</a></div>');
    mod.default();
    expect(actionIds()).toEqual([]);
    expect(value('[data-meta-action="download"]')).toBeVisible();
  });

  it.each([
    ['https://example.com/paper.pdf', ''],
    ['/research/paper', ''],
    ['https://da.live/#/adobe/adobe-labs-website/docs/paper.pdf', 'http://localhost/docs/paper.pdf'],
    ['https://content.da.live/adobe/adobe-labs-website/docs/paper.pdf', 'http://localhost/docs/paper.pdf'],
    ['https://content.da.live/other/site/docs/paper.pdf', ''],
  ])('Download link %s → %j', async (link, expected) => {
    const { mod } = await load({ meta: { ...ARTICLE, 'download-link': link }, path: '/research/p' });
    mod.default();
    const href = value('[data-bottom-bar-action="download"] a')?.getAttribute('href') || '';
    expect(href).toBe(expected);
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
    expect(value('[data-bottom-bar-action="react"]')).toHaveClass('bottom-bar__item--separator-after');

    const unregister = mod.registerBottomBarAction({ id: 'comment', label: 'Comment', order: mod.BOTTOM_BAR_ORDER.comment });
    expect(actionIds()).toEqual(['react', 'comment', 'share', 'try-now']);
    unregister();
    mod.unregisterBottomBarAction('react');
    expect(actionIds()).toEqual(['share', 'try-now']);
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
      id: 'share', template: 'page', openPanel: expect.any(Function), expand: expect.any(Function),
    }));
    expect(value('.bottom-bar__bar')).toHaveAttribute('aria-label', 'Page actions');
  });
});

describe('reserved and duplicate ids', () => {
  it.each([['before', false], ['after', true]])('rejects collisions %s ready', async (_, ready) => {
    const { mod } = await load();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    if (ready) mod.default();
    expect(mod.BOTTOM_BAR_RESERVED_IDS).toEqual(['download', 'try-now']);
    expect(mod.registerBottomBarAction({ id: 'download', label: 'Mine' })).toBe(false);
    expect(mod.registerBottomBarAction({ id: 'try-now', label: 'Mine' })).toBe(false);
    const first = mod.registerBottomBarAction({ id: 'share', label: 'Share' });
    expect(typeof first).toBe('function');
    expect(mod.registerBottomBarAction({ id: 'share', label: 'Other' })).toBe(false);
    expect(warn).toHaveBeenCalledTimes(3);
    if (!ready) mod.default();
    expect(value('[data-bottom-bar-action="share"]')).toHaveTextContent('Share');
    first();
    expect(typeof mod.registerBottomBarAction({ id: 'share', label: 'Again' })).toBe('function');
    warn.mockRestore();
  });
});

describe('reconciliation and ownership', () => {
  async function setup() {
    const { mod } = await load();
    mod.default();
    let available = true;
    const unregister = mod.registerBottomBarAction({
      id: 'share', label: 'Share', isAvailable: () => available,
    });
    mod.registerBottomBarAction({ id: 'react', label: 'React', order: 10 });
    return {
      mod, unregister, setAvailable: (v) => { available = v; }, item: (id) => value(`[data-bottom-bar-action="${id}"]`),
    };
  }

  it('keeps unchanged nodes and focus across refreshes and registrations', async () => {
    const { mod, item } = await setup();
    const share = item('share');
    const button = share.querySelector('button');
    button.focus();
    mod.registerBottomBarAction({ id: 'comment', label: 'Comment', order: 20 });
    mod.refreshBottomBar();
    expect(actionIds()).toEqual(['react', 'comment', 'share']);
    expect(item('share')).toBe(share);
    expect(document.activeElement).toBe(button);
  });

  it('keeps a panel open across refreshes and closes it once when its owner goes away', async () => {
    const { mod, setAvailable, item } = await setup();
    const onClose = jest.fn();
    const trigger = item('share').querySelector('button');
    trigger.focus();
    const panel = mod.openBottomBarPanel({ trigger, label: 'Share', onClose });
    mod.registerBottomBarAction({ id: 'other', label: 'Other' });
    expect(panel.element).toBeInTheDocument();
    expect(document.activeElement).toBe(panel.element);

    setAvailable(false);
    mod.refreshBottomBar();
    expect(panel.element).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement.isConnected).toBe(true);
    expect(document.activeElement).toBe(item('react').querySelector('button'));
    panel.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('tears down an owned expansion once when its owner unregisters', async () => {
    const { mod, unregister, item } = await setup();
    const onClose = jest.fn();
    let ctx;
    mod.unregisterBottomBarAction('react');
    mod.registerBottomBarAction({
      id: 'listen',
      label: 'Listen',
      onActivate: (event, c) => { ctx = c; },
    });
    item('listen').querySelector('button').click();
    const expansion = ctx.expand({
      label: 'Player',
      focus: true,
      onClose,
      content: (body) => { body.innerHTML = '<button type="button">Play</button>'; },
    });
    unregister();
    expect(expansion.element).toBeInTheDocument();
    mod.unregisterBottomBarAction('listen');
    expect(expansion.element).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(value('.bottom-bar').hidden).toBe(true);
    expect(document.activeElement).toBe(value('main'));
    expansion.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('serialized refresh', () => {
  it('re-reconciles when a teardown unregisters another action', async () => {
    const { mod } = await load();
    mod.default();
    const offA = mod.registerBottomBarAction({ id: 'a', label: 'A' });
    const offB = mod.registerBottomBarAction({ id: 'b', label: 'B' });
    mod.registerBottomBarAction({ id: 'c', label: 'C' });
    const onClose = jest.fn(offB);
    mod.openBottomBarPanel({ owner: 'a', label: 'P', onClose });
    offA();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(actionIds()).toEqual(['c']);
    expect(document.body.dataset.bottomBarActions).toBe('c');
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

  it('expands the bar inline; close restores focus only from inside or on request', async () => {
    const { mod, trigger } = await setup();
    const onClose = jest.fn();
    const expansion = mod.expandBottomBar({
      trigger, label: 'Audio player', content: (body) => body.append('Player'), onClose,
    });
    expect(value('.bottom-bar__bar .bottom-bar__expansion')).toHaveTextContent('Player');
    expect(value('.bottom-bar')).toHaveClass('bottom-bar--expanded');
    const link = value('main a');
    link.focus();
    expansion.close();
    expansion.close();
    expect(value('.bottom-bar__expansion')).not.toBeInTheDocument();
    expect(value('.bottom-bar')).not.toHaveClass('bottom-bar--expanded');
    expect(document.activeElement).toBe(link);
    expect(onClose).toHaveBeenCalledTimes(1);

    const forced = mod.expandBottomBar({ trigger, label: 'Audio player' });
    forced.close({ restoreFocus: true });
    expect(document.activeElement).toBe(trigger);

    const inside = mod.expandBottomBar({
      trigger,
      label: 'Audio player',
      focus: true,
      content: (body) => { body.innerHTML = '<button type="button">Play</button>'; },
    });
    expect(document.activeElement).toHaveTextContent('Play');
    inside.close();
    expect(document.activeElement).toBe(trigger);
  });

  it('moves focus into an expansion only after keyboard activation', async () => {
    const { mod, trigger } = await setup();
    const content = (body) => { body.innerHTML = '<button type="button">Play</button>'; };
    trigger.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    mod.expandBottomBar({ trigger, label: 'Player', content });
    expect(document.activeElement).toBe(trigger);

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    mod.expandBottomBar({ trigger, label: 'Player', content });
    expect(document.activeElement).toHaveTextContent('Play');

    mod.expandBottomBar({ trigger, label: 'Empty' });
    expect(document.activeElement).toBe(value('.bottom-bar__expansion'));
  });

  it('hands off from a panel to a nested panel and returns focus to the bar launcher', async () => {
    const { mod, trigger } = await setup();
    const firstClose = jest.fn();
    const first = mod.openBottomBarPanel({
      trigger,
      label: 'Share',
      onClose: firstClose,
      content: (body) => { body.innerHTML = '<button type="button" class="cite">Cite</button>'; },
    });
    const cite = first.body.querySelector('.cite');
    cite.focus();
    const second = mod.openBottomBarPanel({ trigger: cite, label: 'Cite' });
    expect(first.element).not.toBeInTheDocument();
    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', second.element.id);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(second.element).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it.each(['panel', 'expansion'])('%s: closing during render mounts nothing and tears down once', async (kind) => {
    const { mod, trigger } = await setup();
    const onClose = jest.fn();
    const open = kind === 'panel' ? mod.openBottomBarPanel : mod.expandBottomBar;
    const result = open({
      trigger, label: 'X', onClose, content: (body, handle) => handle.close(),
    });
    expect(result).toBeNull();
    expect(value('.bottom-bar__panel, .bottom-bar__expansion')).not.toBeInTheDocument();
    expect(value('.bottom-bar')).not.toHaveClass('bottom-bar--expanded');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it.each(['panel', 'expansion'])('%s: a throwing builder rolls back, tears down once and rethrows', async (kind) => {
    const { mod, trigger } = await setup();
    const onClose = jest.fn();
    const open = kind === 'panel' ? mod.openBottomBarPanel : mod.expandBottomBar;
    expect(() => open({
      trigger, label: 'X', onClose, content: () => { throw new Error('boom'); },
    })).toThrow('boom');
    expect(value('.bottom-bar__panel, .bottom-bar__expansion')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
    const next = open({ trigger, label: 'Y' });
    expect(next.element).toBeInTheDocument();
    next.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('rolls back a throwing handoff and returns focus to the bar launcher', async () => {
    const { mod, trigger } = await setup();
    const first = mod.openBottomBarPanel({
      trigger, label: 'Share', content: (body) => { body.innerHTML = '<button type="button">Cite</button>'; },
    });
    const cite = first.body.querySelector('button');
    cite.focus();
    expect(() => mod.openBottomBarPanel({ trigger: cite, label: 'Cite', content: () => { throw new Error('x'); } })).toThrow('x');
    expect(value('.bottom-bar__panel')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('applies the panel focus policy', async () => {
    const { mod, trigger } = await setup();
    const content = (body) => { body.innerHTML = '<button type="button">Copy</button>'; };
    const hover = mod.openBottomBarPanel({
      trigger, label: 'Preview', content, focus: 'none',
    });
    expect(document.activeElement).toBe(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const link = value('main a');
    link.focus();
    expect(hover.element).not.toBeInTheDocument();

    const quiet = mod.openBottomBarPanel({
      trigger, label: 'Preview', content, focus: 'none',
    });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(quiet.element).not.toBeInTheDocument();
    expect(document.activeElement).toBe(link);

    const first = mod.openBottomBarPanel({
      trigger, label: 'Share', content, focus: 'first',
    });
    expect(document.activeElement).toBe(first.body.querySelector('button'));
    const auto = mod.openBottomBarPanel({ trigger, label: 'Share', content });
    expect(document.activeElement).toBe(auto.element);
  });

  it('sizes the panel from the dock top edge and updates it on expand', async () => {
    const { mod, trigger } = await setup();
    const panel = mod.openBottomBarPanel({ trigger, label: 'Share' });
    const root = value('.bottom-bar');
    panel.element.getBoundingClientRect = rect({ bottom: 640 });
    mod.syncBottomBar();
    expect(root.style.getPropertyValue('--bottom-bar-top')).toBe('640px');
    panel.element.getBoundingClientRect = rect({ bottom: 480 });
    mod.expandBottomBar({ trigger, label: 'Player', focus: false });
    expect(root.style.getPropertyValue('--bottom-bar-top')).toBe('480px');
    panel.close();
    expect(root.style.getPropertyValue('--bottom-bar-top')).toBe('');
  });

  it.each(['panel', 'expansion'])('%s: an outgoing teardown that opens another entry supersedes the incoming one', async (kind) => {
    const { mod, trigger } = await setup();
    const open = kind === 'panel' ? mod.openBottomBarPanel : mod.expandBottomBar;
    const selector = kind === 'panel' ? '.bottom-bar__panel' : '.bottom-bar__expansion';
    const added = [];
    const removed = [];
    const add = jest.spyOn(document, 'addEventListener');
    const remove = jest.spyOn(document, 'removeEventListener');
    let reopened;
    const reopenedClose = jest.fn();
    open({
      trigger, label: 'A', onClose: () => { reopened = open({ trigger, label: 'C', onClose: reopenedClose }); },
    });
    const incomingClose = jest.fn();
    expect(open({ trigger, label: 'B', onClose: incomingClose })).toBeNull();
    expect(incomingClose).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(selector)).toHaveLength(1);
    expect(reopened.element).toBeInTheDocument();
    expect(reopened.element).toHaveAttribute('aria-label', 'C');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    reopened.close();
    expect(document.querySelectorAll(selector)).toHaveLength(0);
    expect(reopenedClose).toHaveBeenCalledTimes(1);
    add.mock.calls.filter(([type]) => type === 'pointerdown').forEach(([, fn]) => added.push(fn));
    remove.mock.calls.filter(([type]) => type === 'pointerdown').forEach(([, fn]) => removed.push(fn));
    added.forEach((fn) => expect(removed).toContain(fn));
    add.mockRestore();
    remove.mockRestore();
  });

  it("'none' never moves focus unless the bar displaced it", async () => {
    const { mod, trigger } = await setup();
    document.activeElement.blur();
    mod.openBottomBarPanel({ trigger, label: 'Preview', focus: 'none' });
    expect(document.activeElement).toBe(document.body);
    expect(() => mod.openBottomBarPanel({
      trigger, label: 'Preview', focus: 'none', content: () => { throw new Error('x'); },
    })).toThrow('x');
    expect(document.activeElement).toBe(document.body);

    const share = mod.openBottomBarPanel({
      trigger, label: 'Share', content: (body) => { body.innerHTML = '<button type="button">Cite</button>'; },
    });
    const cite = share.body.querySelector('button');
    cite.focus();
    mod.openBottomBarPanel({ trigger: cite, label: 'Cite', focus: 'none' });
    expect(document.activeElement).toBe(trigger);
  });

  it("'first' skips controls that cannot take focus and falls back to the dialog", async () => {
    const { mod, trigger } = await setup();
    const skipped = `
      <button type="button" hidden>Hidden</button>
      <button type="button" disabled>Disabled</button>
      <button type="button" style="display: none">None</button>
      <div style="display: none"><button type="button">Ancestor none</button></div>
      <button type="button" style="visibility: hidden">Invisible</button>
      <div inert><button type="button">Inert</button></div>
      <button type="button" tabindex="-1">Programmatic</button>`;
    const first = mod.openBottomBarPanel({
      trigger, label: 'Share', focus: 'first', content: (body) => { body.innerHTML = `${skipped}<a href="#ok">Ok</a>`; },
    });
    expect(document.activeElement).toBe(first.body.querySelector('a'));
    const none = mod.openBottomBarPanel({
      trigger, label: 'Share', focus: 'first', content: (body) => { body.innerHTML = skipped; },
    });
    expect(document.activeElement).toBe(none.element);
  });

  it('does not dismiss a reserved panel when the outgoing teardown focuses the page', async () => {
    const { mod, trigger } = await setup();
    const link = value('main a');
    mod.openBottomBarPanel({ trigger, label: 'A', onClose: () => link.focus() });
    const next = mod.openBottomBarPanel({ trigger, label: 'B', focus: 'none' });
    expect(next).not.toBeNull();
    expect(next.element).toBeInTheDocument();
    expect(document.activeElement).toBe(link);
  });

  it.each(['panel', 'expansion'])('%s: closing on insertion (connectedCallback) returns null without wiring', async (kind) => {
    const { mod, trigger } = await setup();
    const open = kind === 'panel' ? mod.openBottomBarPanel : mod.expandBottomBar;
    const add = jest.spyOn(document, 'addEventListener');
    const onClose = jest.fn();
    const result = open({
      trigger,
      label: 'X',
      onClose,
      content: (body, handle) => {
        onConnected = () => handle.close();
        body.append(document.createElement('bb-close-on-connect'));
      },
    });
    onConnected = () => {};
    expect(result).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(value('.bottom-bar__panel, .bottom-bar__expansion')).not.toBeInTheDocument();
    expect(value('.bottom-bar')).not.toHaveClass('bottom-bar--expanded');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(add.mock.calls.filter(([type]) => type === 'pointerdown')).toHaveLength(0);
    add.mockRestore();
  });

  it("'none' restores focus only when the open detached the focused node", async () => {
    const { mod, trigger } = await setup();
    const link = value('main a');
    link.focus();
    mod.openBottomBarPanel({
      trigger, label: 'A', focus: 'none', onClose: () => document.activeElement.blur(),
    });
    mod.openBottomBarPanel({ trigger, label: 'B', focus: 'none' });
    expect(link).toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });

  it("'first' includes native targets and keeps the first where focus lands", async () => {
    const { mod, trigger } = await setup();
    const panel = mod.openBottomBarPanel({
      trigger,
      label: 'Share',
      focus: 'first',
      content: (body) => {
        body.innerHTML = '<button type="button">Stub</button><audio controls></audio><details><summary>More</summary></details>';
        body.querySelector('button').focus = () => {};
      },
    });
    expect(document.activeElement).toBe(panel.body.querySelector('summary'));
    const editable = mod.openBottomBarPanel({
      trigger, label: 'Note', focus: 'first', content: (body) => { body.innerHTML = '<div contenteditable="true">Edit</div>'; },
    });
    expect(document.activeElement).toBe(editable.body.querySelector('[contenteditable]'));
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

describe('narrow layout', () => {
  const read = (file) => readFileSync(join(process.cwd(), file), 'utf8');
  const tokens = {};
  [
    'styles/lib/s2a-tokens-0.0.21/dev/tokens.primitives.css',
    'styles/lib/s2a-tokens-0.0.21/dev/tokens.semantic.css',
  ].forEach((file) => {
    [...read(file).matchAll(/(--[\w-]+):\s*([^;]+);/g)].forEach(([, name, val]) => {
      tokens[name] ??= val.trim();
    });
  });
  const css = read('styles/features/bottom-bar.css');
  const narrowAt = css.indexOf('@media (width < 22.5rem) {\n  .bottom-bar {');
  const narrow = css.slice(narrowAt, css.indexOf('@media (prefers-reduced-motion', narrowAt));

  /** Resolves a single length (px, rem or var()) to px. */
  function px(expr) {
    const v = expr.trim();
    const ref = v.match(/^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/);
    if (ref) return px(tokens[ref[1]] ?? ref[2]);
    if (v.endsWith('rem')) return parseFloat(v) * 16;
    return parseFloat(v);
  }
  /** Value of `prop` inside the first `selector {` block of `source`. */
  function decl(source, selector, prop) {
    const at = source.indexOf(`${selector} {`);
    const block = source.slice(at, source.indexOf('}', at));
    return block.match(new RegExp(`\\s${prop}:\\s*([^;]+);`))[1];
  }

  it('fits React, Comment, Share, Listen and Try now at 320px with 44px targets', () => {
    expect(narrowAt).toBeGreaterThan(-1);
    const item = px(decl(css, ':root', '--bottom-bar-item-size'));
    expect(item).toBe(44);
    const rootPadding = px(decl(narrow, '.bottom-bar', 'padding-inline'));
    const barPadding = px(css.match(/@media \(width < 22\.5rem\) \{\s*--bottom-bar-padding-inline:\s*([^;]+);/)[1]);
    const gap = px(decl(narrow, '.bottom-bar__actions', 'gap'));
    const separator = 1 + 2 * px(decl(narrow, '::after', 'margin-inline'));
    const primaryPadding = px(decl(narrow, '.bottom-bar__action--primary', 'padding-inline'));
    expect(decl(narrow, '.bottom-bar__icon', 'display')).toBe('none');
    // "Try now" in bold at 16px, measured ~55px in Chromium; budget 0.62em per glyph.
    const tryNow = Math.max(item, 2 * primaryPadding + 'Try now'.length * 0.62 * 16);
    const actions = 4 * item + separator + tryNow + 4 * gap;
    const total = 2 * rootPadding + 2 * barPadding + actions;
    expect(total).toBeLessThanOrEqual(320);
  });

  it('keeps secondary labels as accessible names when icon-only', async () => {
    const { mod } = await load({ meta: { ...ARTICLE, 'try-now-link': 'https://example.com/' }, path: '/playground/x' });
    ['react', 'comment', 'share', 'listen'].forEach((id, i) => {
      mod.registerBottomBarAction({ id, label: id[0].toUpperCase() + id.slice(1), order: 10 + i });
    });
    mod.default();
    expect(actionIds()).toEqual(['react', 'comment', 'share', 'listen', 'try-now']);
    expect(value('[data-bottom-bar-action="listen"] button')).toHaveAccessibleName('Listen');
    expect(css).toMatch(/\.bottom-bar__action:not\(\.bottom-bar__action--primary\) \{\s*padding: 0;\s*\.bottom-bar__label \{\s*position: absolute;\s*clip-path: inset\(50%\)/);
  });
});

describe('resize observation', () => {
  afterEach(() => {
    delete window.ResizeObserver;
    jest.restoreAllMocks();
  });

  it('updates --bottom-bar-top when the bar or toast resizes, and disconnects on pagehide', async () => {
    const observers = [];
    window.ResizeObserver = class {
      constructor(callback) {
        this.callback = callback;
        this.targets = [];
        this.disconnect = jest.fn(() => { this.targets = []; });
        observers.push(this);
      }

      observe(target) { this.targets.push(target); }
    };
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(); return 0; });
    const { mod } = await load();
    mod.default();
    mod.registerBottomBarAction({ id: 'share', label: 'Share' });
    const [observer] = observers;
    expect(observer.targets).toEqual([value('.bottom-bar__bar'), value('.bottom-bar__toast')]);

    const panel = mod.openBottomBarPanel({ owner: 'share', label: 'Share' });
    panel.element.getBoundingClientRect = rect({ bottom: 520 });
    observer.callback([]);
    expect(value('.bottom-bar').style.getPropertyValue('--bottom-bar-top')).toBe('520px');

    window.dispatchEvent(new Event('pagehide'));
    expect(observer.disconnect).toHaveBeenCalled();
    const show = new Event('pageshow');
    show.persisted = true;
    window.dispatchEvent(show);
    expect(observer.targets).toHaveLength(2);
  });
});
