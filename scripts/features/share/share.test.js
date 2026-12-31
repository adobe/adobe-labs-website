import { fireEvent } from '@testing-library/dom';

/**
 * @param {Object<string, string>} meta
 */
function setMeta(meta) {
  document.head.innerHTML = '';
  Object.entries(meta).forEach(([name, content]) => {
    const tag = document.createElement('meta');
    if (name.includes(':')) tag.setAttribute('property', name);
    else tag.name = name;
    tag.content = content;
    document.head.append(tag);
  });
}

const RESEARCH = {
  template: 'article, research',
  'labs-bottom-bar': 'on',
  'og:title': 'Example article: a study of creative practice',
  author: 'Maya Lee, Ray Chen (Adobe Research)',
  'publication-date': '2026-01-15',
};

async function load({ meta = RESEARCH, path = '/research/sample-article' } = {}) {
  setMeta(meta);
  window.history.pushState({}, '', path);
  document.body.innerHTML = '<header></header><main><p>Body</p></main><footer></footer>';
  jest.resetModules();
  const bar = await import('../bottom-bar/bottom-bar.js');
  const share = await import('./share.js');
  bar.default();
  share.default();
  bar.refreshBottomBar();
  return { bar, share };
}

const launcher = () => document.querySelector('[data-bottom-bar-action="share"] button');
const panel = () => document.querySelector('.share-panel');
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function open() {
  launcher().click();
  return panel();
}

beforeEach(() => {
  window.scrollY = 0;
  window.innerHeight = 800;
  window.innerWidth = 1280;
  window.scrollBy = jest.fn();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: jest.fn(() => Promise.resolve()) }, configurable: true });
  delete navigator.share;
  document.execCommand = jest.fn(() => false);
});

describe('citation formats', () => {
  let share;
  beforeEach(async () => { ({ share } = await load()); });

  it('builds APA, Chicago, BibTeX and RIS from page metadata', () => {
    const data = share.getCitationData();
    const url = 'http://localhost/research/sample-article';
    expect(share.formatApa(data)).toBe(`Lee, M., & Chen, R. (2026, January 15). Example article: a study of creative practice. Adobe Labs. ${url}`);
    expect(share.formatChicago(data)).toBe(`Lee, Maya and Ray Chen. “Example article: a study of creative practice.” Adobe Labs, January 15, 2026. ${url}.`);
    expect(share.formatBibtex(data)).toBe([
      '@misc{adobelabs-sample-article-2026,',
      '  title     = {Example article: a study of creative practice},',
      '  author    = {Lee, Maya and Chen, Ray},',
      '  year      = {2026},',
      '  month     = jan,',
      '  publisher = {Adobe Labs},',
      `  url       = {${url}}`,
      '}',
    ].join('\n'));
    expect(share.formatRis(data)).toBe([
      'TY  - ELEC', 'AU  - Lee, Maya', 'AU  - Chen, Ray',
      'TI  - Example article: a study of creative practice',
      'PY  - 2026', 'DA  - 2026/01/15', 'PB  - Adobe Labs', `UR  - ${url}`, 'ER  - ', '',
    ].join('\r\n'));
  });

  it('degrades without authors or date and never prints "undefined"', () => {
    const data = { ...share.getCitationData(), authors: [], date: null };
    const outputs = share.CITATION_FORMATS.map((f) => share.formatCitation(f, data))
      .concat(share.formatRis(data));
    outputs.forEach((text) => {
      expect(text).not.toMatch(/undefined|null|\(\)|NaN/);
    });
    expect(outputs[0]).toMatch(/^Adobe Labs\. \(n\.d\.\)\. Example article/);
    expect(outputs[0]).not.toMatch(/Adobe Labs\..*Adobe Labs\./);
    expect(outputs[1]).toMatch(/^Adobe Labs\. “Example article: a study of creative practice\.” http/);
    expect(outputs[2]).not.toMatch(/author|year|month/);
  });

  it('joins three or more authors per style', () => {
    const data = {
      ...share.getCitationData(),
      authors: share.getCitationData().authors.concat({
        full: 'Ana Ruiz', first: ['Ana'], last: 'Ruiz', group: false,
      }),
    };
    expect(share.formatApa(data)).toMatch(/^Lee, M\., Chen, R\., & Ruiz, A\. \(/);
    expect(share.formatChicago(data)).toMatch(/^Lee, Maya, Ray Chen, and Ana Ruiz\. /);
  });

  it('builds encoded LinkedIn and X targets only', () => {
    const targets = share.buildShareTargets({ url: 'https://labs.adobe.com/a?b=1&c', title: 'A & B' });
    expect(targets.map((t) => t.id)).toEqual(['linkedin', 'x']);
    expect(targets[0].href).toBe('https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Flabs.adobe.com%2Fa%3Fb%3D1%26c');
    expect(targets[1].href).toBe('https://x.com/intent/post?text=A%20%26%20B&url=https%3A%2F%2Flabs.adobe.com%2Fa%3Fb%3D1%26c');
  });
});

describe('share action', () => {
  it('registers once at the share order on every template', async () => {
    const { share, bar } = await load({ meta: { 'labs-bottom-bar': 'on' }, path: '/' });
    expect(launcher()).toBeTruthy();
    expect(launcher().textContent).toContain('Share');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(share.default()).toBe(false);
    warn.mockRestore();
    expect(bar.BOTTOM_BAR_ORDER.share).toBe(30);
  });

  it('shows only the Share pane on non-research pages', async () => {
    await load({ meta: { 'labs-bottom-bar': 'on', 'og:title': 'Home' }, path: '/' });
    const el = open();
    expect(el.getAttribute('aria-label')).toBe('Share');
    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.querySelector('.share-panel__copy-link')).toBeTruthy();
    expect(el.querySelector('[data-share-social-card]')).toBeNull();
    expect(launcher().getAttribute('aria-expanded')).toBe('true');
  });

  it('toggles closed from its launcher', async () => {
    await load();
    open();
    launcher().click();
    expect(panel()).toBeNull();
    expect(launcher().getAttribute('aria-expanded')).toBe('false');
  });

  it('renders Share / Cite tabs on research articles with keyboard support', async () => {
    await load();
    const el = open();
    expect(el.getAttribute('aria-label')).toBe('Share and cite');
    const tabs = [...el.querySelectorAll('[role="tab"]')];
    expect(el.querySelector('[role="tablist"]').getAttribute('aria-label')).toBe('Share or cite');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1]);
    const cite = document.getElementById(tabs[1].getAttribute('aria-controls'));
    expect(cite.getAttribute('aria-labelledby')).toBe(tabs[1].id);
    expect(cite.hidden).toBe(true);

    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[1]);
    expect(cite.hidden).toBe(false);
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[0]);
    fireEvent.keyDown(tabs[0], { key: 'End' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tabs[1], { key: 'Home' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
  });

  it('skips the Cite tab when the article has no title', async () => {
    await load({ meta: { ...RESEARCH, 'og:title': '' } });
    document.title = '';
    expect(open().querySelector('[role="tablist"]')).toBeNull();
  });
});

describe('copy link', () => {
  it('copies the canonical URL and shows and announces "Copied"', async () => {
    jest.useFakeTimers();
    try {
      await load();
      const link = document.createElement('link');
      link.rel = 'canonical';
      link.href = 'https://labs.adobe.com/research/sample-article#top';
      document.head.append(link);
      const el = open();
      const button = el.querySelector('.share-panel__copy-link');
      button.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://labs.adobe.com/research/sample-article');
      expect(button.textContent).toBe('Copied');
      expect(el.querySelector('.share-panel__status--link').textContent).toBe('Link copied.');
      expect(document.querySelector('.bottom-bar__toast').textContent).toBe('Link copied.');
      jest.advanceTimersByTime(2000);
      expect(button.textContent).toBe('Copy link');
      expect(el.querySelector('.share-panel__status--link').textContent).toBe('');
    } finally {
      jest.useRealTimers();
    }
  });

  it('falls back to selection copy when the Clipboard API rejects', async () => {
    navigator.clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
    document.execCommand = jest.fn(() => true);
    await load();
    const el = open();
    el.querySelector('.share-panel__copy-link').click();
    await flush();
    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(el.querySelector('.share-panel__offscreen')).toBeNull();
    expect(el.querySelector('.share-panel__copy-link').textContent).toBe('Copied');
  });

  it('reveals a focused, selected recovery field when copying fails, then hides it on success', async () => {
    navigator.clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
    await load();
    const el = open();
    const button = el.querySelector('.share-panel__copy-link');
    button.focus();
    button.click();
    await flush();
    const field = el.querySelector('.share-panel__recovery-field');
    expect(field.closest('.share-panel__recovery').hidden).toBe(false);
    expect(field.labels[0].textContent).toBe('Page link');
    expect(field.value).toBe('http://localhost/research/sample-article');
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    expect(el.querySelector('.share-panel__status--link').textContent).toBe('Couldn’t copy automatically. Copy the selected link.');
    expect(panel()).toBe(el);

    button.click();
    await flush();
    expect(field.closest('.share-panel__recovery').hidden).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('ignores a copy result that arrives after the panel closed', async () => {
    let resolve;
    navigator.clipboard.writeText
      .mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    await load();
    const el = open();
    const button = el.querySelector('.share-panel__copy-link');
    button.click();
    launcher().click();
    resolve();
    await flush();
    expect(button.textContent).toBe('Copy link');
    expect(document.querySelector('.bottom-bar__toast').textContent).toBe('');
  });

  it('drops a late Clipboard API rejection after the user switches tabs', async () => {
    let reject;
    navigator.clipboard.writeText
      .mockImplementationOnce(() => new Promise((_, r) => { reject = r; }));
    document.execCommand = jest.fn(() => true);
    await load();
    const el = open();
    el.querySelector('.share-panel__copy-link').click();
    const citeTab = el.querySelectorAll('[role="tab"]')[1];
    citeTab.click();
    citeTab.focus();
    reject(new Error('denied'));
    await flush();
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(el.querySelector('.share-panel__recovery').hidden).toBe(true);
    expect(document.activeElement).toBe(citeTab);
  });
});

describe('more', () => {
  it('toggles LinkedIn and X links that open safely in a new tab', async () => {
    await load();
    const el = open();
    const more = [...el.querySelectorAll('.share-panel__secondary')]
      .find((b) => b.textContent === 'More');
    const section = document.getElementById(more.getAttribute('aria-controls'));
    expect(section.hidden).toBe(true);
    more.click();
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(section.hidden).toBe(false);
    const links = [...section.querySelectorAll('ul[aria-label="More places to share"] a')];
    expect(links.map((a) => a.dataset.shareTarget)).toEqual(['linkedin', 'x']);
    links.forEach((a) => {
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer');
      expect(a.textContent).toContain('(opens in a new tab)');
    });
    expect(section.querySelector('.share-panel__device')).toBeNull();
    more.click();
    expect(section.hidden).toBe(true);
  });

  it('opens device sharing, stays silent on cancel and reports real failures', async () => {
    navigator.share = jest.fn()
      .mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }))
      .mockRejectedValueOnce(new Error('boom'));
    await load();
    const el = open();
    const device = el.querySelector('.share-panel__device');
    const deviceStatus = el.querySelector('.share-panel__status--device');
    device.click();
    await flush();
    expect(navigator.share).toHaveBeenCalledWith({ title: RESEARCH['og:title'], url: 'http://localhost/research/sample-article' });
    expect(deviceStatus.textContent).toBe('');
    device.click();
    await flush();
    expect(deviceStatus.textContent).toBe('Couldn’t open device sharing. Choose LinkedIn or X, or copy the link.');
  });

  it('renders Social card only when a handler is registered', async () => {
    const { share } = await load();
    const handler = jest.fn();
    const unregister = share.registerShareSocialCard(handler);
    const social = open().querySelector('[data-share-social-card]');
    social.click();
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ trigger: social, url: 'http://localhost/research/sample-article' }));
    launcher().click();
    unregister();
    expect(open().querySelector('[data-share-social-card]')).toBeNull();
  });
});

describe('social card handshake', () => {
  const READY = 'labs:social-card-ready';
  const makeApi = () => ({ open: jest.fn(), close: jest.fn() });
  // Matches 05: dispatched on document, non-bubbling.
  const ready = (detail) => {
    document.dispatchEvent(new CustomEvent(READY, { detail, bubbles: false }));
  };
  let teardown;

  async function loadWithTeardown() {
    setMeta(RESEARCH);
    window.history.pushState({}, '', '/research/sample-article');
    document.body.innerHTML = '<main></main>';
    jest.resetModules();
    const bar = await import('../bottom-bar/bottom-bar.js');
    const share = await import('./share.js');
    bar.default();
    teardown = share.default();
    bar.refreshBottomBar();
    return share;
  }

  afterEach(() => {
    if (typeof teardown === 'function') teardown();
    teardown = null;
    delete window.labs;
  });

  it('adopts an API that was ready before Share init and passes the launcher as returnTo', async () => {
    const api = makeApi();
    window.labs = { socialCard: api };
    await loadWithTeardown();
    open().querySelector('[data-share-social-card]').click();
    expect(api.open).toHaveBeenCalledTimes(1);
    expect(api.open).toHaveBeenCalledWith({
      returnTo: launcher(),
      url: 'http://localhost/research/sample-article',
      title: RESEARCH['og:title'],
    });
  });

  it('adopts a later ready event once, swaps APIs, stops listening on teardown', async () => {
    const share = await loadWithTeardown();
    expect(open().querySelector('[data-share-social-card]')).toBeNull();
    launcher().click();
    const api = makeApi();
    ready({ socialCard: api });
    ready(api);
    ready({ socialCard: api });
    open().querySelector('[data-share-social-card]').click();
    expect(api.open).toHaveBeenCalledTimes(1);
    launcher().click();
    const next = makeApi();
    ready(next);
    open().querySelector('[data-share-social-card]').click();
    expect(next.open).toHaveBeenCalledTimes(1);
    expect(api.open).toHaveBeenCalledTimes(1);
    launcher().click();

    teardown();
    ready(makeApi());
    ready({ socialCard: makeApi() });
    const bar = await import('../bottom-bar/bottom-bar.js');
    teardown = share.default();
    bar.refreshBottomBar();
    expect(open().querySelector('[data-share-social-card]')).toBeNull();
  });

  it.each([
    ['raw API', (api) => api],
    ['{ socialCard: api }', (api) => ({ socialCard: api })],
  ])('adopts a non-bubbling document event with a %s payload after init', async (_, payload) => {
    await loadWithTeardown();
    const api = makeApi();
    ready(payload(api));
    open().querySelector('[data-share-social-card]').click();
    expect(api.open).toHaveBeenCalledWith(expect.objectContaining({ returnTo: launcher() }));
  });

  it('ignores the same event on window (05 dispatches on document only)', async () => {
    await loadWithTeardown();
    window.dispatchEvent(new CustomEvent(READY, { detail: makeApi() }));
    expect(open().querySelector('[data-share-social-card]')).toBeNull();
  });

  it('unregisters the card hook on teardown so a re-init renders no stale button', async () => {
    window.labs = { socialCard: makeApi() };
    const share = await loadWithTeardown();
    teardown();
    teardown = null;
    delete window.labs;
    const bar = await import('../bottom-bar/bottom-bar.js');
    teardown = share.default();
    bar.refreshBottomBar();
    expect(open().querySelector('[data-share-social-card]')).toBeNull();
  });
});

describe('cite', () => {
  it('switches formats and offers RIS and BibTeX downloads', async () => {
    await load();
    const el = open();
    const output = el.querySelector('.share-panel__citation');
    expect(output.textContent).toMatch(/^Lee, M\., & Chen, R\./);
    const bib = el.querySelector('.share-panel__format[data-format="bibtex"]');
    bib.click();
    expect(bib.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('[data-format="apa"]').getAttribute('aria-pressed')).toBe('false');
    expect(output.textContent).toMatch(/^@misc\{/);
    expect(output.classList.contains('share-panel__citation--code')).toBe(true);
    const [ris, bibFile] = el.querySelectorAll('.share-panel__download');
    expect(ris.getAttribute('download')).toBe('adobe-labs-sample-article.ris');
    expect(ris.getAttribute('href')).toMatch(/^data:application\/x-research-info-systems;charset=utf-8,TY%20%20-%20ELEC/);
    expect(bibFile.getAttribute('download')).toBe('adobe-labs-sample-article.bib');
    expect(decodeURIComponent(bibFile.getAttribute('href').split(',').slice(1).join(','))).toMatch(/^@misc\{adobelabs-sample-article-2026/);
  });

  it('copies the selected format and selects the text when copying fails', async () => {
    await load();
    const el = open();
    el.querySelector('[data-format="chicago"]').click();
    const copy = el.querySelector('.share-panel__primary');
    const citeStatus = el.querySelector('.share-panel__status--cite');
    copy.click();
    await flush();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringMatching(/^Lee, Maya and Ray Chen\./));
    expect(citeStatus.textContent).toBe('Chicago citation copied.');

    navigator.clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
    copy.click();
    await flush();
    expect(citeStatus.textContent).toBe('Couldn’t copy automatically. Copy the selected citation.');
    expect(window.getSelection().toString()).toBe(el.querySelector('.share-panel__citation').textContent);
  });

  it('drops a late citation copy rejection after the format changes', async () => {
    let reject;
    navigator.clipboard.writeText
      .mockImplementationOnce(() => new Promise((_, r) => { reject = r; }));
    document.execCommand = jest.fn(() => true);
    await load();
    const el = open();
    el.querySelector('.share-panel__primary').click();
    el.querySelector('[data-format="bibtex"]').click();
    window.getSelection().removeAllRanges();
    reject(new Error('denied'));
    await flush();
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(window.getSelection().toString()).toBe('');
    expect(el.querySelector('.share-panel__status--cite').textContent).toBe('');
  });

  it('keeps the BibTeX url field balanced and the query intact for braces', async () => {
    const { share } = await load({ path: '/research/sample-article?q=a%7Bb&x={y}}z' });
    const data = share.getCitationData();
    const bib = share.formatBibtex(data);
    // Minimal BibTeX reader: brace-delimited value of the url field.
    const start = bib.indexOf('url') + bib.slice(bib.indexOf('url')).indexOf('{') + 1;
    let depth = 1;
    let end = start;
    while (depth > 0 && end < bib.length) {
      if (bib[end] === '{') depth += 1;
      if (bib[end] === '}') depth -= 1;
      end += 1;
    }
    const imported = bib.slice(start, end - 1);
    expect(bib.slice(end).trim()).toBe('}');
    expect(imported).not.toMatch(/[{}]/);
    const original = new URL(data.url);
    const parsed = new URL(imported);
    expect(parsed.pathname).toBe(original.pathname);
    expect([...parsed.searchParams]).toEqual([...original.searchParams]);
    expect(parsed.searchParams.get('x')).toBe('{y}}z');
  });
});
