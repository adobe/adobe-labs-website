import { within } from '@testing-library/dom';
import { buildBlock, getMetadata } from '../aem.js';
import {
  buildArticleAuthorMeta,
  buildArticleMetaActions,
  buildArticlePreFooter,
  buildAuthorByline,
  buildPlayIcon,
  canShowAuthorCredits,
  ensureSkipLink,
  ensureArticleBackToTop,
  decorateArticleSections,
  decorateSectionMetadata,
  decorateVisuallyHiddenHeadings,
  formatCardDate,
  getAuthoredCells,
  getAuthorCreditRows,
  getSection,
  getSectionFromPath,
  isArticleDetailPage,
  isAuthoredVideo,
  isExternalLink,
  createExternalArrow,
  markExternalLink,
  markExternalLinks,
  watchExternalLinks,
} from './utils.js';

jest.mock('../aem.js', () => ({
  toClassName: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    : ''),
  toCamelCase: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
      .replace(/-([a-z])/g, (g) => g[1].toUpperCase())
    : ''),
  readBlockConfig: (block) => {
    const config = {};
    [...block.children].forEach((row) => {
      const cols = [...row.children];
      if (cols[1]) {
        const name = cols[0].textContent.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
        config[name] = cols[1].textContent.trim();
      }
    });
    return config;
  },
  getMetadata: jest.fn(() => ''),
  buildBlock: jest.fn(),
}));

function mockBuildBlock(blockName, content) {
  const block = document.createElement('div');
  block.className = blockName;
  const table = Array.isArray(content) ? content : [[content]];
  table.forEach((row) => {
    const rowEl = document.createElement('div');
    row.forEach((col) => {
      const colEl = document.createElement('div');
      const vals = col.elems ? col.elems : [col];
      vals.forEach((val) => {
        if (typeof val === 'string') {
          colEl.textContent += val;
        } else if (val) {
          colEl.append(val);
        }
      });
      rowEl.append(colEl);
    });
    block.append(rowEl);
  });
  return block;
}

function createKeyValueBlock(fields) {
  const block = document.createElement('div');
  Object.entries(fields).forEach(([label, html]) => {
    const row = document.createElement('div');
    row.innerHTML = `<div>${label}</div><div>${html}</div>`;
    block.append(row);
  });
  return block;
}

function mockTemplate(template, extra = {}) {
  getMetadata.mockImplementation((name) => {
    if (name === 'template') return template;
    return extra[name] || '';
  });
}

describe('getSection', () => {
  it('resolves a slug or authored name to label and path', () => {
    expect(getSection('Research')).toEqual({
      slug: 'research',
      label: 'Research',
      path: '/research/',
    });
    expect(getSection('workflows')).toEqual({
      slug: 'workflows',
      label: 'Workflows',
      path: '/workflows/',
    });
  });

  it('returns null for unknown names', () => {
    expect(getSection('')).toBeNull();
    expect(getSection('policy')).toBeNull();
  });
});

describe('getSectionFromPath', () => {
  it('uses the first path segment', () => {
    expect(getSectionFromPath('/sneaks/clip')).toEqual({
      slug: 'sneaks',
      label: 'Sneaks',
      path: '/sneaks/',
    });
  });

  it('returns null for unknown folders', () => {
    expect(getSectionFromPath('/policy/terms')).toBeNull();
  });
});

describe('formatCardDate', () => {
  it('formats a date as Month Year', () => {
    expect(formatCardDate('2026-10-21')).toBe('Oct 2026');
  });

  it('formats a date in a different year', () => {
    expect(formatCardDate('2027-10-21')).toBe('Oct 2027');
  });

  it('parses authored month-name dates', () => {
    expect(formatCardDate('August 3, 2026')).toBe('Aug 2026');
  });

  it('returns an empty string for invalid dates', () => {
    expect(formatCardDate('not a date')).toBe('');
    expect(formatCardDate('')).toBe('');
  });
});

describe('buildPlayIcon', () => {
  it('returns a hidden label and a play-icon with an inner svg', () => {
    const { label, icon } = buildPlayIcon();

    expect(label).toHaveClass('visually-hidden');
    expect(label).toHaveTextContent('Video article');
    expect(icon).toHaveClass('play-icon');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.querySelector('svg')).toBeTruthy();
    expect(label).not.toBe(icon);
  });
});

describe('isAuthoredVideo', () => {
  it.each([
    ['Is Video', 'true'],
    ['Show Video Icon', 'yes'],
    ['is-video', '1'],
  ])('is true when %s is %s', (label, value) => {
    const cells = getAuthoredCells(createKeyValueBlock({ [label]: value }));
    expect(isAuthoredVideo(cells)).toBe(true);
  });

  it('is false when the flag is not true', () => {
    const cells = getAuthoredCells(createKeyValueBlock({ 'Is Video': 'false' }));
    expect(isAuthoredVideo(cells)).toBe(false);
  });
});

describe('isArticleDetailPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
    buildBlock.mockImplementation(mockBuildBlock);
  });

  it('returns false when template metadata is empty', () => {
    expect(isArticleDetailPage()).toBe(false);
  });

  it('returns false when template metadata is unrelated', () => {
    getMetadata.mockReturnValue('home');
    expect(isArticleDetailPage()).toBe(false);
  });

  it('returns true when template metadata includes article', () => {
    getMetadata.mockReturnValue('article');
    expect(isArticleDetailPage()).toBe(true);
  });

  it('returns true when template metadata lists article among others', () => {
    getMetadata.mockReturnValue('Dark, Article');
    expect(isArticleDetailPage()).toBe(true);
  });
});

describe('buildArticlePreFooter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
    buildBlock.mockImplementation(mockBuildBlock);
    document.body.innerHTML = '';
  });

  it('does not inject when main is detached from the document', () => {
    mockTemplate('article');
    const main = document.createElement('main');

    buildArticlePreFooter(main);

    expect(main.querySelector('.fragment')).toBeNull();
    expect(buildBlock).not.toHaveBeenCalled();
  });

  it('does not inject on non-article pages', () => {
    const main = document.createElement('main');
    document.body.append(main);

    buildArticlePreFooter(main);

    expect(main.querySelector('.fragment')).toBeNull();
    expect(buildBlock).not.toHaveBeenCalled();
  });

  it('appends a fragment block for the default article pre-footer path', () => {
    mockTemplate('article');
    const main = document.createElement('main');
    document.body.append(main);

    buildArticlePreFooter(main);

    expect(buildBlock).toHaveBeenCalledWith(
      'fragment',
      expect.objectContaining({
        elems: [expect.any(HTMLAnchorElement)],
      }),
    );
    const link = main.querySelector('a[href="/fragments/article-pre-footer"]');
    expect(link).not.toBeNull();
    expect(link).toHaveTextContent('/fragments/article-pre-footer');
    expect(link).not.toBeVisible();
    expect(main.querySelector(':scope > div > .fragment')).not.toBeNull();
  });

  it('uses article-pre-footer metadata when present', () => {
    mockTemplate('article', { 'article-pre-footer': '/fragments/custom-pre-footer' });
    const main = document.createElement('main');
    document.body.append(main);

    buildArticlePreFooter(main);

    expect(main.querySelector('a[href="/fragments/custom-pre-footer"]')).not.toBeNull();
  });
});

describe('buildArticleMetaActions', () => {
  let writeText;
  let originalClipboard;
  let originalExecCommand;

  function createArticleMain({ hero = true, extraSection = false } = {}) {
    const main = document.createElement('main');
    if (hero) {
      const heroSection = document.createElement('div');
      const heroBlock = document.createElement('div');
      heroBlock.className = 'hero';
      heroSection.append(heroBlock);
      main.append(heroSection);
    }
    const body = document.createElement('div');
    const heading = document.createElement('h2');
    heading.textContent = 'Headline';
    body.append(heading);
    main.append(body);
    let extra;
    if (extraSection) {
      extra = document.createElement('div');
      const more = document.createElement('p');
      more.textContent = 'More';
      extra.append(more);
      main.append(extra);
    }
    document.body.append(main);
    return { main, body, extra };
  }

  function addArticleMeta(section, position, { byline = true } = {}) {
    const wrapper = document.createElement('div');
    const meta = document.createElement(position === 'bottom' ? 'footer' : 'aside');
    meta.className = `article-meta article-meta--${position}`;
    if (byline) {
      const authors = document.createElement('div');
      authors.className = 'article-meta__authors';
      authors.textContent = 'Words by: Adobe Labs';
      meta.append(authors);
    }
    wrapper.append(meta);
    if (position === 'bottom') section.append(wrapper);
    else section.prepend(wrapper);
    return meta;
  }

  function setCanonical(href) {
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = href;
    document.head.append(link);
    return link;
  }

  async function waitForCopy() {
    await Promise.resolve();
    await Promise.resolve();
  }

  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
    document.body.innerHTML = '';
    document.head.querySelectorAll('link[rel="canonical"]').forEach((link) => link.remove());
    originalClipboard = navigator.clipboard;
    originalExecCommand = document.execCommand;
    writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    document.body.innerHTML = '';
    document.head.querySelectorAll('link[rel="canonical"]').forEach((link) => link.remove());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
    document.execCommand = originalExecCommand;
  });

  it('does not inject when main is not a child of body', () => {
    mockTemplate('article');
    const main = document.createElement('main');

    buildArticleMetaActions(main);

    expect(main.querySelector('.article-meta__actions')).toBeNull();
  });

  it('does not inject on a fragment main nested under body', () => {
    mockTemplate('article');
    const wrapper = document.createElement('div');
    const main = document.createElement('main');
    wrapper.append(main);
    document.body.append(wrapper);

    buildArticleMetaActions(main);

    expect(main.querySelector('.article-meta__actions')).toBeNull();
  });

  it('does not inject on non-article pages', () => {
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    expect(main.querySelector('.article-meta__actions')).toBeNull();
  });

  it('injects Copy URL into fallback .article-meta shells at the top and bottom', () => {
    mockTemplate('article');
    const { main, body } = createArticleMain();

    buildArticleMetaActions(main);

    const metas = main.querySelectorAll('.article-meta');
    expect(metas).toHaveLength(2);
    expect(body.firstElementChild.className).toBe('');
    expect(body.firstElementChild.querySelector('.article-meta')).toHaveClass('article-meta--top');
    expect(body.lastElementChild.querySelector('.article-meta')).toHaveClass('article-meta--bottom');
    expect(body.firstElementChild.querySelector('.article-meta').tagName).toBe('ASIDE');
    expect(body.lastElementChild.querySelector('.article-meta').tagName).toBe('FOOTER');
    expect(main.querySelector('.article-meta--top')).toHaveAccessibleName('Article details');
    expect(main.querySelector('.article-meta--bottom')).toHaveAccessibleName('Article details');
    expect(main.querySelector('.article-meta-section')).toBeNull();

    const groups = main.querySelectorAll('.article-meta__actions');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveAttribute('role', 'group');
    expect(groups[0]).toHaveAccessibleName('Article actions');
    expect(groups[1]).toHaveAccessibleName('Article actions, bottom of article');
    groups.forEach((group) => {
      expect(group.tagName).toBe('DIV');
      expect(group.parentElement).toHaveClass('article-meta');
      expect(within(group).getByRole('button', { name: 'Copy URL' })).toBeTruthy();
      expect(group.querySelector('[data-meta-action="download"]')).toBeNull();
      const feedback = within(group).getByRole('link', { name: 'Feedback (opens email)' });
      expect(feedback.querySelector('.action-button__label').textContent).toBe('Feedback');
      expect(feedback.querySelector('.visually-hidden').textContent).toBe(' (opens email)');
      expect(feedback).toHaveAttribute('href', 'mailto:labs@adobe.com');
      expect(feedback).not.toHaveAttribute('download');
      expect([...group.children].map((el) => el.dataset.metaAction)).toEqual([
        'copy-link',
        'feedback',
      ]);
    });
    const status = main.querySelector(':scope > [data-meta-action-status]');
    expect(status).toBeTruthy();
    expect(status.parentElement).toBe(main);
    expect(groups[0].contains(status)).toBe(false);
  });

  it('places the bottom fallback on the last authored section when there are several', () => {
    mockTemplate('article');
    const { main, body, extra } = createArticleMain({ extraSection: true });

    buildArticleMetaActions(main);

    expect(body.querySelector('.article-meta--top .article-meta__actions')).toBeTruthy();
    expect(extra.querySelector('.article-meta--bottom .article-meta__actions')).toBeTruthy();
  });

  it('prepends the fallback to the first section when there is no hero', () => {
    mockTemplate('article');
    const { main, body } = createArticleMain({ hero: false });

    buildArticleMetaActions(main);

    expect(body.firstElementChild.querySelector('.article-meta--top')).toBeTruthy();
    expect(body.lastElementChild.querySelector('.article-meta--bottom')).toBeTruthy();
  });

  it('inserts the top fallback after a hero that shares its section', () => {
    mockTemplate('article');
    const section = document.createElement('div');
    const hero = document.createElement('div');
    hero.className = 'hero';
    const leadIn = document.createElement('div');
    leadIn.className = 'lead-in';
    leadIn.textContent = 'Lead in';
    section.append(hero, leadIn);
    const main = document.createElement('main');
    main.append(section);
    document.body.append(main);

    buildArticleMetaActions(main);

    expect(hero.nextElementSibling.querySelector('.article-meta--top')).toBeTruthy();
    expect(section.lastElementChild.querySelector('.article-meta--bottom')).toBeTruthy();
  });

  it('appends actions as the second child of existing .article-meta containers', () => {
    mockTemplate('article');
    const { main, body, extra } = createArticleMain({ extraSection: true });
    const topMeta = addArticleMeta(body, 'top');
    const bottomMeta = addArticleMeta(extra, 'bottom');

    buildArticleMetaActions(main);

    expect(main.querySelectorAll('.article-meta')).toHaveLength(2);
    expect(topMeta.children).toHaveLength(2);
    expect(topMeta.firstElementChild).toHaveClass('article-meta__authors');
    expect(topMeta.lastElementChild).toHaveClass('article-meta__actions');
    expect(bottomMeta.lastElementChild).toHaveClass('article-meta__actions');
    expect(topMeta).toHaveAccessibleName('Article details');
    expect(bottomMeta).toHaveAccessibleName('Article details');
    expect(body.querySelector(':scope > .article-meta__actions')).toBeNull();
  });

  it('keeps both action groups when author metadata is empty', () => {
    mockTemplate('article');
    const { main } = createArticleMain();

    buildArticleAuthorMeta(main);
    buildArticleMetaActions(main);

    expect(main.querySelector('.article-meta__authors')).toBeNull();
    expect(main.querySelectorAll('.article-meta')).toHaveLength(2);
    expect(main.querySelectorAll('.article-meta__actions')).toHaveLength(2);
  });

  it.each(['top', 'bottom'])('does not recreate a %s row that hide-metadata omitted', (position) => {
    mockTemplate('article', { 'hide-metadata': position });
    const { main } = createArticleMain();

    buildArticleAuthorMeta(main);
    buildArticleMetaActions(main);

    expect(main.querySelector(`.article-meta--${position}`)).toBeNull();
    const other = position === 'top' ? 'bottom' : 'top';
    expect(main.querySelector(`.article-meta--${other} .article-meta__actions`)).not.toBeNull();
    expect(main.querySelectorAll('.article-meta__actions')).toHaveLength(1);
  });

  it('omits both rows and the status region when hide-metadata is both', () => {
    mockTemplate('article', { author: 'Jane Doe', 'hide-metadata': 'both' });
    const { main } = createArticleMain();

    buildArticleAuthorMeta(main);
    buildArticleMetaActions(main);

    expect(main.querySelector('.article-meta')).toBeNull();
    expect(main.querySelector('.article-meta__actions')).toBeNull();
    expect(main.querySelector(':scope > [data-meta-action-status]')).toBeNull();
  });

  it('does not add a second pair of groups when called again', () => {
    mockTemplate('article');
    const { main } = createArticleMain();

    buildArticleMetaActions(main);
    buildArticleMetaActions(main);

    expect(main.querySelectorAll('.article-meta')).toHaveLength(2);
    expect(main.querySelectorAll('.article-meta__actions')).toHaveLength(2);
  });

  it('copies the canonical URL without a hash from either group', async () => {
    mockTemplate('article');
    setCanonical('https://labs.adobe.com/research/foo#intro');
    const { main } = createArticleMain();
    buildArticleMetaActions(main);

    const groups = [...main.querySelectorAll('.article-meta__actions')];
    within(groups[0]).getByRole('button', { name: 'Copy URL' }).click();
    await waitForCopy();

    expect(writeText).toHaveBeenCalledWith('https://labs.adobe.com/research/foo');
    expect(within(groups[0]).getByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(groups[0].querySelector('[data-meta-action="copy-link"] svg'))
      .toHaveAttribute('aria-hidden', 'true');
    expect(within(groups[1]).getByRole('button', { name: 'Copy URL' })).toBeTruthy();
    expect(main.querySelector(':scope > [data-meta-action-status]')).toHaveTextContent('URL copied');

    within(groups[1]).getByRole('button', { name: 'Copy URL' }).click();
    await waitForCopy();

    expect(writeText).toHaveBeenCalledTimes(2);
    expect(within(groups[1]).getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('reverts Copied back to Copy URL after the delay', async () => {
    jest.useFakeTimers();
    mockTemplate('article');
    setCanonical('https://labs.adobe.com/research/foo');
    const { main } = createArticleMain();
    buildArticleMetaActions(main);

    const button = within(main).getAllByRole('button', { name: 'Copy URL' })[0];
    button.click();
    await waitForCopy();

    expect(button).toHaveAccessibleName('Copied');
    expect(main.querySelector(':scope > [data-meta-action-status]')).toHaveTextContent('URL copied');
    jest.advanceTimersByTime(2000);
    expect(button).toHaveAccessibleName('Copy URL');
    expect(main.querySelector(':scope > [data-meta-action-status]')).toHaveTextContent('');
  });

  it('falls back to execCommand when the Clipboard API is missing', async () => {
    mockTemplate('article');
    setCanonical('https://labs.adobe.com/research/foo');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    document.execCommand = jest.fn(() => true);
    const { main } = createArticleMain();
    buildArticleMetaActions(main);

    const button = within(main).getAllByRole('button', { name: 'Copy URL' })[0];
    button.focus();
    button.click();
    await waitForCopy();

    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(document.activeElement).toBe(button);
    expect(button).toHaveAccessibleName('Copied');
  });

  it('announces failure when copying is not possible', async () => {
    mockTemplate('article');
    writeText.mockRejectedValue(new Error('denied'));
    document.execCommand = jest.fn(() => false);
    const { main } = createArticleMain();
    buildArticleMetaActions(main);

    const button = within(main).getAllByRole('button', { name: 'Copy URL' })[0];
    button.click();
    await waitForCopy();

    expect(button).toHaveAccessibleName('Copy URL');
    expect(main.querySelector(':scope > [data-meta-action-status]')).toHaveTextContent('Unable to copy URL');
  });

  it('adds Download next to Copy URL when download-link metadata is set', () => {
    mockTemplate('article', { 'download-link': 'https://example.com/data.zip' });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const groups = main.querySelectorAll('.article-meta__actions');
    expect(groups).toHaveLength(2);
    groups.forEach((group) => {
      expect(within(group).getByRole('button', { name: 'Copy URL' })).toBeTruthy();
      const download = within(group).getByRole('link', { name: 'Download' });
      expect(download).toHaveAccessibleName('Download');
      expect(download).toHaveAttribute('href', 'https://example.com/data.zip');
      expect(download).toHaveAttribute('data-meta-action', 'download');
      expect(download).toHaveAttribute('download', 'data.zip');
      expect(download).not.toHaveAttribute('target');
      expect(download).not.toHaveAttribute('rel');
      const icon = download.querySelector('.action-button__icon');
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(download.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      expect(download.querySelector('svg')).toHaveAttribute('focusable', 'false');
      const feedback = within(group).getByRole('link', { name: 'Feedback (opens email)' });
      expect(feedback).toHaveAttribute('data-meta-action', 'feedback');
      expect([...group.children].map((el) => el.dataset.metaAction)).toEqual([
        'copy-link',
        'download',
        'feedback',
      ]);
    });
  });

  it('resolves a relative download-link against the current origin', () => {
    mockTemplate('article', { 'download-link': '/media/dataset.pdf' });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const download = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Download' });
    const href = new URL(download.getAttribute('href'));
    expect(href.origin).toBe(window.location.origin);
    expect(href.pathname).toBe('/media/dataset.pdf');
    expect(download).not.toHaveAttribute('download');
    expect(download).toHaveAttribute('target', '_blank');
    expect(download).toHaveAttribute('rel', 'noopener');
  });

  it('rewrites a DA media-browser URL for this site to a same-origin file path', () => {
    mockTemplate('article', {
      'download-link': 'https://da.live/media#/adobe/adobe-labs-website/media/c4611-sample-explain.pdf ',
    });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const download = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Download' });
    const href = new URL(download.getAttribute('href'));
    expect(href.origin).toBe(window.location.origin);
    expect(href.pathname).toBe('/media/c4611-sample-explain.pdf');
    expect(download).not.toHaveAttribute('download');
    expect(download).toHaveAttribute('target', '_blank');
    expect(download).toHaveAttribute('rel', 'noopener');
  });

  it('opens a PDF download-link in a new tab instead of forcing a download', () => {
    mockTemplate('article', { 'download-link': 'https://example.com/report.PDF' });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const download = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Download' });
    expect(download).not.toHaveAttribute('download');
    expect(download).toHaveAttribute('target', '_blank');
    expect(download).toHaveAttribute('rel', 'noopener');
  });

  it('detects a PDF download-link even with a query string', () => {
    mockTemplate('article', { 'download-link': 'https://example.com/sample.pdf?timestamp=234324' });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const download = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Download' });
    expect(download).not.toHaveAttribute('download');
    expect(download).toHaveAttribute('target', '_blank');
    expect(download).toHaveAttribute('rel', 'noopener');
  });

  it('still forces a download for non-PDF files', () => {
    mockTemplate('article', { 'download-link': 'https://example.com/dataset.pdf.zip' });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const download = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Download' });
    expect(download).toHaveAttribute('download', 'dataset.pdf.zip');
    expect(download).not.toHaveAttribute('target');
    expect(download).not.toHaveAttribute('rel');
  });

  it('rewrites content.da.live and da.live edit URLs for this site', () => {
    const cases = [
      'https://content.da.live/adobe/adobe-labs-website/media/c4611-sample-explain.pdf',
      'https://da.live/edit#/adobe/adobe-labs-website/media/c4611-sample-explain.pdf',
    ];

    cases.forEach((downloadLink) => {
      document.body.innerHTML = '';
      mockTemplate('article', { 'download-link': downloadLink });
      const { main } = createArticleMain();
      buildArticleMetaActions(main);

      const download = within(main.querySelector('.article-meta__actions'))
        .getByRole('link', { name: 'Download' });
      expect(new URL(download.getAttribute('href')).pathname).toBe(
        '/media/c4611-sample-explain.pdf',
      );
    });
  });

  it('does not render Download for a DA URL from another site or a folder', () => {
    [
      'https://da.live/media#/other-org/other-site/media/file.pdf',
      'https://da.live/media#/adobe/adobe-labs-website/media',
    ].forEach((downloadLink) => {
      document.body.innerHTML = '';
      mockTemplate('article', { 'download-link': downloadLink });
      const { main } = createArticleMain();
      buildArticleMetaActions(main);

      const groups = main.querySelectorAll('.article-meta__actions');
      expect(groups).toHaveLength(2);
      groups.forEach((group) => {
        expect(within(group).queryByRole('link', { name: 'Download' })).toBeNull();
        expect(group.querySelector('[data-meta-action="download"]')).toBeNull();
        expect(within(group).getByRole('button', { name: 'Copy URL' })).toBeTruthy();
      });
    });
  });

  it('uses the metadata Title as the Feedback subject', () => {
    mockTemplate('article', {
      title: 'Ignored meta name',
      'og:title': 'How Creatives think',
    });
    document.title = 'Ignored browser title';
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const groups = main.querySelectorAll('.article-meta__actions');
    expect(groups).toHaveLength(2);
    groups.forEach((group) => {
      const feedback = within(group).getByRole('link', { name: 'Feedback (opens email)' });
      expect(feedback).toHaveAttribute(
        'href',
        'mailto:labs@adobe.com?subject=Feedback%3A%20How%20Creatives%20think',
      );
      expect(feedback).not.toHaveAttribute('download');
      expect(feedback).not.toHaveAttribute('target');
      expect(feedback).not.toHaveAttribute('rel');
    });
  });

  it('percent-encodes spaces and ampersands in the Feedback subject', () => {
    const title = 'Research & design?';
    mockTemplate('article', { 'og:title': title });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const feedback = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Feedback (opens email)' });
    expect(feedback).toHaveAttribute(
      'href',
      `mailto:labs@adobe.com?subject=${encodeURIComponent(`Feedback: ${title}`)}`,
    );
    expect(feedback.getAttribute('href')).not.toContain('&');
    expect(feedback.getAttribute('href')).toContain('%26');
    expect(feedback.getAttribute('href')).toContain('%3F');
  });

  it('omits the Feedback subject when Title is missing or whitespace', () => {
    ['', '   '].forEach((ogTitle) => {
      document.body.innerHTML = '';
      document.title = 'Browser title';
      mockTemplate('article', { title: 'Meta name title', 'og:title': ogTitle });
      const { main } = createArticleMain();
      buildArticleMetaActions(main);

      const feedback = within(main.querySelector('.article-meta__actions'))
        .getByRole('link', { name: 'Feedback (opens email)' });
      expect(feedback).toHaveAttribute('href', 'mailto:labs@adobe.com');
    });
  });

  it('uses the envelope icon on Feedback', () => {
    mockTemplate('article', { title: 'Article' });
    const { main } = createArticleMain();

    buildArticleMetaActions(main);

    const feedback = within(main.querySelector('.article-meta__actions'))
      .getByRole('link', { name: 'Feedback (opens email)' });
    const icon = feedback.querySelector('.action-button__icon');
    const svg = feedback.querySelector('svg');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
    expect(svg).toHaveAttribute('viewBox', '0 0 18 18');
    expect(svg.querySelector('path')).toHaveAttribute(
      'd',
      'M15.0749 2.69336H2.9249C1.8087 2.69336 0.899902 3.60215 0.899902 4.71836V13.2684C0.899902 14.3846 1.8087 15.2934 2.9249 15.2934H15.0749C16.1911 15.2934 17.0999 14.3846 17.0999 13.2684V4.71836C17.0999 3.60215 16.1911 2.69336 15.0749 2.69336ZM14.6963 4.04336L9.44287 8.61807C9.1915 8.83779 8.80918 8.83779 8.55606 8.61807L3.30349 4.04336H14.6963ZM15.0749 13.9434H2.9249C2.55312 13.9434 2.2499 13.6401 2.2499 13.2684V4.91523L7.66923 9.63584C8.04893 9.96631 8.52441 10.1315 8.9999 10.1315C9.47539 10.1315 9.95088 9.96631 10.3297 9.63584L15.7499 4.91523V13.2684C15.7499 13.6401 15.4467 13.9434 15.0749 13.9434Z',
    );
  });

  it('does not render Download for empty, whitespace, or non-http URLs', () => {
    const scriptUrl = ['javascript', 'alert(1)'].join(':');
    ['', '   ', scriptUrl].forEach((downloadLink) => {
      document.body.innerHTML = '';
      mockTemplate('article', { 'download-link': downloadLink });
      const { main } = createArticleMain();
      buildArticleMetaActions(main);

      expect(
        within(main.querySelector('.article-meta__actions')).queryByRole('link', { name: 'Download' }),
      ).toBeNull();
    });
  });
});

describe('ensureSkipLink', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('prepends a skip link to the site header and names main', () => {
    document.body.innerHTML = '<header></header><main></main>';

    ensureSkipLink(document);

    const skip = document.querySelector('.header__skip');
    expect(skip).toHaveTextContent('Skip to main content');
    expect(skip).toHaveAttribute('href', '#main');
    expect(document.querySelector('header').firstElementChild).toBe(skip);
    expect(document.querySelector('main')).toHaveAttribute('id', 'main');
    expect(document.querySelector('main')).toHaveAttribute('tabindex', '-1');
    expect(document.querySelector('main')).toHaveAttribute('aria-label', 'Main content');
  });

  it('names a page main that already has an id', () => {
    document.body.innerHTML = '<header></header><main id="main" tabindex="-1"></main>';

    ensureSkipLink(document);

    expect(document.querySelector('main')).toHaveAttribute('aria-label', 'Main content');
    expect(document.querySelector('main')).toHaveAttribute('tabindex', '-1');
  });

  it('does not name a main that is not the page landmark', () => {
    document.body.innerHTML = '<header></header><div><main></main></div>';

    ensureSkipLink(document);

    expect(document.querySelector('main')).not.toHaveAttribute('aria-label');
  });

  it('does not add a second skip link', () => {
    document.body.innerHTML = '<header></header><main id="main"></main>';

    ensureSkipLink(document);
    ensureSkipLink(document);

    expect(document.querySelectorAll('.header__skip')).toHaveLength(1);
  });
});

describe('ensureArticleBackToTop', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('does not inject on non-article pages', () => {
    document.body.innerHTML = '<main></main><footer></footer>';

    ensureArticleBackToTop(document);

    expect(document.querySelector('.back-to-top')).toBeNull();
  });

  it('does not inject when there is no body main', () => {
    mockTemplate('article');
    document.body.innerHTML = '<div></div>';

    ensureArticleBackToTop(document);

    expect(document.querySelector('.back-to-top')).toBeNull();
  });

  it('injects one control after main on article pages', () => {
    mockTemplate('article');
    document.body.innerHTML = '<main></main><footer></footer>';

    ensureArticleBackToTop(document);

    const control = document.querySelector('a.back-to-top');
    expect(control).toHaveAccessibleName('Back to top');
    expect(control).toHaveAttribute('href', '#top');
    expect(document.querySelector('main').nextElementSibling).toBe(control);
    expect(control.querySelector('.back-to-top__icon')).toHaveAttribute('aria-hidden', 'true');
    expect(control.querySelector('svg')).toHaveAttribute('focusable', 'false');
  });

  it('does not add a second control', () => {
    mockTemplate('article');
    document.body.innerHTML = '<main></main>';

    ensureArticleBackToTop(document);
    ensureArticleBackToTop(document);

    expect(document.querySelectorAll('.back-to-top')).toHaveLength(1);
  });
});

function createSection({ hero = false } = {}) {
  const section = document.createElement('div');
  section.className = 'section';
  if (hero) {
    const block = document.createElement('div');
    block.className = 'hero';
    section.append(block);
  }
  return section;
}

describe('decorateArticleSections', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
    document.body.innerHTML = '';
  });

  it('does not add the class on non-article pages', () => {
    const main = document.createElement('main');
    main.append(createSection(), createSection());

    decorateArticleSections(main);

    expect(main.querySelector('.section-rounded-default')).toBeNull();
  });

  it('skips the hero and adds the class to other article sections', () => {
    mockTemplate('article');
    const hero = createSection({ hero: true });
    const body = createSection();
    const preFooter = createSection();
    const main = document.createElement('main');
    main.append(hero, body, preFooter);
    document.body.append(main);

    decorateArticleSections(main);

    expect(hero).not.toHaveClass('section-rounded-default');
    expect(body).toHaveClass('section-rounded-default');
    expect(preFooter).toHaveClass('section-rounded-default');
  });

  it('adds the class to every section when there is no hero', () => {
    mockTemplate('article');
    const first = createSection();
    const second = createSection();
    const main = document.createElement('main');
    main.append(first, second);
    document.body.append(main);

    decorateArticleSections(main);

    expect(first).toHaveClass('section-rounded-default');
    expect(second).toHaveClass('section-rounded-default');
  });

  it('adds the class to all sections of a detached fragment main', () => {
    mockTemplate('article');
    const first = createSection();
    const second = createSection();
    const main = document.createElement('main');
    main.append(first, second);

    decorateArticleSections(main);

    expect(first).toHaveClass('section-rounded-default');
    expect(second).toHaveClass('section-rounded-default');
  });
});

describe('buildAuthorByline', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
  });

  it('omits the byline when there is no author metadata', () => {
    expect(buildAuthorByline()).toBeNull();
  });

  it('reads one author per name from comma-separated metadata', () => {
    getMetadata.mockReturnValue('Randy Oest, Josh Winn');

    const byline = buildAuthorByline();

    const names = [...byline.querySelectorAll('.article-meta__author-name')].map((el) => el.textContent);
    expect(names).toEqual(['Randy Oest', 'Josh Winn']);
    expect(byline.querySelectorAll('.article-meta__author')).toHaveLength(2);
  });

  it('renders multiple authors as a list', () => {
    getMetadata.mockReturnValue('Randy Oest, Josh Winn');

    const list = buildAuthorByline().querySelector('.article-meta__author-list');

    expect(list.tagName).toBe('UL');
    expect(list.querySelectorAll(':scope > li.article-meta__author')).toHaveLength(2);
  });

  it('does not render a single author as a list', () => {
    getMetadata.mockReturnValue('Adobe Labs');

    const byline = buildAuthorByline();

    expect(byline.querySelector('ul, li')).toBeNull();
    expect(byline.querySelector('.article-meta__author-list > .article-meta__author'))
      .toHaveTextContent('Adobe Labs');
  });

  it('requests each author image by slugified name and hides it until it loads', () => {
    getMetadata.mockReturnValue('Randy Oest');

    const byline = buildAuthorByline();

    const img = byline.querySelector('.article-meta__author-image');
    expect(img).toHaveAttribute('src', '/media/authors/randy-oest.png');
    expect(img).toHaveAttribute('alt', '');
    expect(img.hidden).toBe(true);
  });

  it('reveals the image on load and removes it on error', () => {
    getMetadata.mockReturnValue('Randy Oest');
    const byline = buildAuthorByline();
    const img = byline.querySelector('.article-meta__author-image');
    const item = img.closest('.article-meta__author');

    img.dispatchEvent(new Event('load'));
    expect(img.hidden).toBe(false);

    img.dispatchEvent(new Event('error'));
    expect(item.querySelector('.article-meta__author-image')).toBeNull();
    expect(item.querySelector('.article-meta__author-name')).toHaveTextContent('Randy Oest');
  });

  it('does not render authors as links', () => {
    getMetadata.mockReturnValue('Randy Oest');

    const byline = buildAuthorByline();

    expect(byline.querySelector('a')).toBeNull();
  });

  it('returns a new element on every call', () => {
    getMetadata.mockReturnValue('Randy Oest');

    expect(buildAuthorByline()).not.toBe(buildAuthorByline());
  });

  it('prefers words-by metadata over author', () => {
    mockTemplate('article', { 'words-by': 'Avery Cole', author: 'Adobe Labs' });

    expect(within(buildAuthorByline()).getByRole('link')).toHaveTextContent('Avery Cole');
  });

  it('shows only an authored portrait or initials for verified credits', () => {
    mockTemplate('article', { 'words-by': 'Avery Cole, Jordan Finch' });
    const block = document.createElement('div');
    block.innerHTML = '<div><div>Avery Cole</div><div></div><div></div><div><img src="/media/avery.jpg"></div></div>';

    const items = buildAuthorByline(block).querySelectorAll('.article-meta__author');

    expect(items[0].querySelector('img')).toHaveAttribute('src', '/media/avery.jpg');
    expect(items[1].querySelector('img')).toBeNull();
    expect(items[1].querySelector('.article-meta__author-initials')).toHaveTextContent('JF');

    mockTemplate('article', { author: 'Jordan Finch' });
    expect(buildAuthorByline().querySelector('img'))
      .toHaveAttribute('src', '/media/authors/jordan-finch.png');
  });

  it('links every verified credit and leaves legacy author names plain', () => {
    mockTemplate('article', { 'words-by': 'Avery Cole, Jordan Finch' });

    const links = within(buildAuthorByline()).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href')))
      .toEqual(['#author-avery-cole', '#author-jordan-finch']);

    mockTemplate('article', { author: 'Avery Cole' });
    expect(within(buildAuthorByline()).queryByRole('link')).toBeNull();
  });

  it('gives names that slugify alike distinct fragment ids', () => {
    mockTemplate('article', { 'words-by': 'Anne-Marie Lee, Anne Marie Lee, 李明' });

    const links = within(buildAuthorByline()).getAllByRole('link');
    expect(links.map((link) => link.dataset.authorCreditId))
      .toEqual(['author-anne-marie-lee', 'author-anne-marie-lee-2', 'author-李明']);
  });
});

describe('getAuthorCreditRows', () => {
  function createCreditsBlock(rows) {
    const block = document.createElement('div');
    block.className = 'about-the-authors';
    block.innerHTML = rows.map((cells) => `<div>${cells.map((c) => `<div>${c}</div>`).join('')}</div>`).join('');
    return block;
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps only credited rows, in credit order, with the approved spelling', () => {
    mockTemplate('article', { 'words-by': 'Jordan Finch, Avery Cole' });
    const block = createCreditsBlock([
      ['avery cole', 'Researcher'],
      ['Unverified Person', 'Co-author'],
      ['Jordan Finch', 'Design researcher'],
    ]);

    const rows = getAuthorCreditRows(block);

    expect(rows.map(({ name, id }) => [name, id])).toEqual([
      ['Jordan Finch', 'author-jordan-finch'],
      ['Avery Cole', 'author-avery-cole'],
    ]);
  });

  it('returns nothing without verified credits', () => {
    mockTemplate('article', { author: 'Avery Cole' });

    expect(getAuthorCreditRows(createCreditsBlock([['Avery Cole']]))).toEqual([]);
  });

  it('matches rows without collapsing distinct names', () => {
    mockTemplate('article', { 'words-by': 'Anne Marie Lee, 李明' });
    const block = createCreditsBlock([['Anne-Marie Lee', 'Hyphenated'], ['ANNE  MARIE LEE', 'Spaced']]);

    const rows = getAuthorCreditRows(block);

    expect(rows.map(({ name, cells }) => [name, cells[1]?.textContent])).toEqual([
      ['Anne Marie Lee', 'Spaced'],
      ['李明', undefined],
    ]);
  });
});

describe('canShowAuthorCredits', () => {
  afterEach(() => window.history.replaceState({}, '', '/'));

  it('allows article pages outside Sneaks and Playground', () => {
    mockTemplate('article');
    window.history.replaceState({}, '', '/research/sample');
    expect(canShowAuthorCredits()).toBe(true);

    window.history.replaceState({}, '', '/sneaks/sample');
    expect(canShowAuthorCredits()).toBe(false);

    mockTemplate('');
    window.history.replaceState({}, '', '/research/sample');
    expect(canShowAuthorCredits()).toBe(false);
  });
});

describe('buildArticleAuthorMeta', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMetadata.mockReturnValue('');
    document.body.innerHTML = '';
  });

  it('does not inject when main is detached from the document', () => {
    mockTemplate('article');
    const main = document.createElement('main');
    main.append(createSection());

    buildArticleAuthorMeta(main);

    expect(main.querySelector('.article-meta')).toBeNull();
  });

  it('does not inject on non-article pages', () => {
    const main = document.createElement('main');
    main.append(createSection());
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(main.querySelector('.article-meta')).toBeNull();
  });

  it('prepends the top meta and appends the bottom meta to the non-hero sections', () => {
    mockTemplate('article');
    const hero = createSection({ hero: true });
    const body = createSection();
    const paragraph = document.createElement('p');
    paragraph.textContent = 'Body copy';
    body.append(paragraph);
    const preFooter = createSection();
    const main = document.createElement('main');
    main.append(hero, body, preFooter);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(hero.querySelector('.article-meta')).toBeNull();
    expect(body.firstElementChild.querySelector('.article-meta')).not.toBeNull();
    expect(preFooter.lastElementChild.querySelector('.article-meta')).not.toBeNull();
    // The meta lives in its own classless wrapper div, not directly as the
    // section's child, so decorateSections can't merge it into a shared
    // .default-content-wrapper with neighboring content.
    expect(body.firstElementChild).not.toHaveClass('article-meta');
    expect(body.firstElementChild.className).toBe('');
    expect(body.querySelector('.article-meta').tagName).toBe('ASIDE');
  });

  it('shows verified credits once and adds an About the authors block', () => {
    mockTemplate('article', { 'words-by': 'Avery Cole, Jordan Finch' });
    const main = document.createElement('main');
    main.append(createSection());
    document.body.append(main);

    buildArticleAuthorMeta(main);

    const metas = main.querySelectorAll('.article-meta');
    expect(metas).toHaveLength(2);
    expect(main.querySelectorAll('.article-meta__authors')).toHaveLength(1);
    expect(within(metas[0]).getAllByRole('link')).toHaveLength(2);
    expect(metas[1].querySelector('.article-meta__authors')).toBeNull();
    const block = main.querySelector('.about-the-authors');
    const order = [...main.querySelectorAll('.about-the-authors, .article-meta')];
    expect(order).toEqual([metas[0], block, metas[1]]);

    buildArticleMetaActions(main);
    expect(metas[1].querySelector('.article-meta__actions')).not.toBeNull();
  });

  it('keeps an authored About the authors block and the legacy layout for author-only pages', () => {
    mockTemplate('article', { 'words-by': 'Avery Cole', 'hide-metadata': 'top' });
    const only = createSection();
    only.innerHTML = '<div class="about-the-authors"></div>';
    const main = document.createElement('main');
    main.append(only);
    document.body.append(main);

    buildArticleAuthorMeta(main);
    expect(main.querySelectorAll('.about-the-authors')).toHaveLength(1);
    expect(main.querySelector('.article-meta--bottom')).not.toBeNull();

    mockTemplate('article', { author: 'Avery Cole' });
    const legacy = document.createElement('main');
    legacy.append(createSection());
    document.body.append(legacy);
    buildArticleAuthorMeta(legacy);
    expect(legacy.querySelectorAll('.article-meta')).toHaveLength(2);
    expect(legacy.querySelector('.about-the-authors')).toBeNull();
  });

  it('places both the top and bottom meta in the only section when there is no hero', () => {
    mockTemplate('article');
    const only = createSection();
    const main = document.createElement('main');
    main.append(only);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(only.firstElementChild.querySelector('.article-meta')).not.toBeNull();
    expect(only.lastElementChild.querySelector('.article-meta')).not.toBeNull();
    expect(only.querySelectorAll('.article-meta')).toHaveLength(2);
  });

  it('marks the top and bottom instances with article-meta--top/--bottom', () => {
    mockTemplate('article');
    const hero = createSection({ hero: true });
    const body = createSection();
    const main = document.createElement('main');
    main.append(hero, body);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(body.firstElementChild.querySelector('.article-meta')).toHaveClass('article-meta--top');
    expect(body.lastElementChild.querySelector('.article-meta')).toHaveClass('article-meta--bottom');
  });

  it('inserts the top meta right after the hero when authors skip the section break after it', () => {
    mockTemplate('article');
    const section = document.createElement('div');
    section.className = 'section';
    const hero = document.createElement('div');
    hero.className = 'hero';
    const leadIn = document.createElement('div');
    leadIn.className = 'lead-in';
    leadIn.textContent = 'Lead in text';
    section.append(hero, leadIn);
    const main = document.createElement('main');
    main.append(section);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(hero.nextElementSibling.querySelector('.article-meta')).not.toBeNull();
    expect(section.lastElementChild.querySelector('.article-meta')).not.toBeNull();
    expect(section.querySelectorAll('.article-meta')).toHaveLength(2);
  });

  it('places both meta shells without a byline when author metadata is empty', () => {
    mockTemplate('article');
    const body = createSection();
    const main = document.createElement('main');
    main.append(body);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(main.querySelectorAll('.article-meta')).toHaveLength(2);
    expect(main.querySelector('.article-meta__authors')).toBeNull();
  });

  it.each([
    ['top', 'top'],
    ['bottom', ' Bottom '],
  ])('omits the %s meta row when hide-metadata is %s', (position, value) => {
    mockTemplate('article', { author: 'Jane Doe', 'hide-metadata': value });
    const hero = createSection({ hero: true });
    const body = createSection();
    const main = document.createElement('main');
    main.append(hero, body);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(main.querySelector(`.article-meta--${position}`)).toBeNull();
    const other = position === 'top' ? 'bottom' : 'top';
    expect(body.querySelector(`.article-meta--${other}`)).not.toBeNull();
    expect(main.querySelector('.article-meta__authors')).not.toBeNull();
  });

  it('omits both meta rows when hide-metadata is both', () => {
    mockTemplate('article', { author: 'Jane Doe', 'hide-metadata': 'Both' });
    const body = createSection();
    const main = document.createElement('main');
    main.append(body);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(main.querySelector('.article-meta')).toBeNull();
  });

  it('keeps both meta rows when hide-metadata is unrecognized', () => {
    mockTemplate('article', { author: 'Jane Doe', 'hide-metadata': 'none' });
    const body = createSection();
    const main = document.createElement('main');
    main.append(body);
    document.body.append(main);

    buildArticleAuthorMeta(main);

    expect(main.querySelector('.article-meta--top')).not.toBeNull();
    expect(main.querySelector('.article-meta--bottom')).not.toBeNull();
  });
});

/**
 * Mirrors the DOM shape decorateSections leaves behind: a `.section` whose
 * `Section Metadata` table sits in its own wrapper div, as `.section-metadata`.
 */
function createSectionMetadataFixture(fields) {
  const meta = createKeyValueBlock(fields);
  meta.className = 'section-metadata';
  const wrapper = document.createElement('div');
  wrapper.append(meta);
  const section = document.createElement('div');
  section.className = 'section';
  section.append(wrapper);
  return { section, meta };
}

describe('decorateSectionMetadata', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('copies metadata keys onto section.dataset and removes the table', () => {
    const { section, meta } = createSectionMetadataFixture({ Toc: 'Section 1' });
    const main = document.createElement('main');
    main.append(section);

    decorateSectionMetadata(main);

    expect(section.dataset.toc).toBe('Section 1');
    expect(section.contains(meta)).toBe(false);
  });

  it('copies a Table of Contents metadata row onto section.dataset', () => {
    const { section, meta } = createSectionMetadataFixture({ 'Table of Contents': 'Section 1' });
    const main = document.createElement('main');
    main.append(section);

    decorateSectionMetadata(main);

    expect(section.dataset.tableOfContents).toBe('Section 1');
    expect(section.dataset.toc).toBeUndefined();
    expect(section.contains(meta)).toBe(false);
  });

  it('splits the style key into one or more section classes instead of a dataset entry', () => {
    const { section } = createSectionMetadataFixture({ Style: 'section-rounded-blue, highlight' });
    const main = document.createElement('main');
    main.append(section);

    decorateSectionMetadata(main);

    expect(section).toHaveClass('section-rounded-blue');
    expect(section).toHaveClass('highlight');
    expect(section.dataset.style).toBeUndefined();
  });

  it('does not touch sections without a Section Metadata table', () => {
    const section = createSection();
    const main = document.createElement('main');
    main.append(section);

    expect(() => decorateSectionMetadata(main)).not.toThrow();
    expect(section.dataset.toc).toBeUndefined();
    expect(section.dataset.tableOfContents).toBeUndefined();
  });
});

describe('decorateVisuallyHiddenHeadings', () => {
  /**
   * Published section shape: the headline is text on the section, and the
   * first content wrapper holds the authored items.
   * @param {string} headline
   * @param {string} contentHtml
   * @returns {HTMLDivElement}
   */
  function sectionWithHeadline(headline, contentHtml) {
    const section = document.createElement('div');
    section.className = 'section';
    section.dataset.visuallyHiddenHeadline = headline;
    const wrapper = document.createElement('div');
    wrapper.className = 'default-content-wrapper';
    wrapper.innerHTML = contentHtml;
    section.append(wrapper);
    return section;
  }

  it('renders the visually hidden heading level as h2 when no heading level is set', () => {
    const section = sectionWithHeadline('Just a paragraph', '<p>Intro</p>');
    const main = document.createElement('main');
    main.append(section);

    decorateVisuallyHiddenHeadings(main);

    const heading = within(section).getByRole('heading', { name: 'Just a paragraph' });
    expect(heading.tagName).toBe('H2');
    expect(heading).toHaveClass('visually-hidden');
    expect(heading).toHaveTextContent('Just a paragraph');
    expect(heading).toBe(section.firstElementChild);
  });

  it('does not render a visually-hidden headline when the first item is a heading', () => {
    const section = sectionWithHeadline('Hidden title', '<h4>Visible title</h4><p>Body</p>');
    const main = document.createElement('main');
    main.append(section);

    decorateVisuallyHiddenHeadings(main);

    expect(within(section).getByRole('heading', { name: 'Visible title' }).tagName).toBe('H4');
    expect(within(section).queryByRole('heading', { name: 'Hidden title' })).toBeNull();
    expect(section.querySelector('.visually-hidden')).toBeNull();
  });

  it('still renders when a heading comes after the first item', () => {
    const section = sectionWithHeadline('Section label', '<p>Lead</p><h2>Later heading</h2>');
    const main = document.createElement('main');
    main.append(section);

    decorateVisuallyHiddenHeadings(main);

    expect(within(section).getByRole('heading', { name: 'Section label' })).toHaveClass('visually-hidden');
    expect(within(section).getByRole('heading', { name: 'Later heading' })).not.toHaveClass('visually-hidden');
  });

  it('ignores an empty visually-hidden headline', () => {
    const section = sectionWithHeadline('   ', '<p>Intro</p>');
    const main = document.createElement('main');
    main.append(section);

    decorateVisuallyHiddenHeadings(main);

    expect(within(section).queryByRole('heading')).toBeNull();
  });
});

describe('createExternalArrow', () => {
  it('builds a decorative arrow that inherits the surrounding text color', () => {
    const arrow = createExternalArrow();

    expect(arrow.tagName).toBe('svg');
    expect(arrow).toHaveAttribute('viewBox', '0 0 15 15');
    expect(arrow).toHaveAttribute('aria-hidden', 'true');
    expect(arrow.querySelector('path')).toHaveAttribute('fill', 'currentColor');
    expect(arrow.querySelector('path')).toHaveAttribute('d', expect.stringContaining('M3.072'));
  });
});

describe('external links', () => {
  /** @type {MutationObserver|undefined} */
  let observer;

  /**
   * @param {string} href
   * @param {Object<string, string>} [attrs]
   * @returns {HTMLAnchorElement}
   */
  function makeLink(href, attrs = {}) {
    const link = document.createElement('a');
    link.setAttribute('href', href);
    link.textContent = 'Example';
    Object.entries(attrs).forEach(([name, value]) => link.setAttribute(name, value));
    return link;
  }

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    observer?.disconnect();
    observer = undefined;
    document.body.innerHTML = '';
  });

  it('treats root-relative, production, and AEM preview links as internal', () => {
    const { hostname } = window.location;
    const internal = [
      '/research',
      'research/foo',
      '#section',
      '?q=1',
      `https://${hostname}/research`,
      'https://labs.adobe.com/research',
      'https://www.adobelabs.com/workflows',
      'https://adobelabs.com/workflows',
      'https://main--adobe-labs-website--adobe.aem.page/research',
      'https://feature--adobe-labs-website--adobe.aem.live/sneaks',
      'mailto:labs@adobe.com',
      'tel:+15551212',
    ];

    internal.forEach((href) => {
      expect(isExternalLink(makeLink(href))).toBe(false);
    });
  });

  it('treats other websites as external', () => {
    [
      'https://www.adobe.com/privacy',
      'https://research.adobe.com/',
      'https://example.com/subscribe',
      '//example.com/path',
    ].forEach((href) => {
      expect(isExternalLink(makeLink(href))).toBe(true);
    });
  });

  it('adds target, rel, and a new-tab hint on external links only', () => {
    const external = makeLink('https://research.adobe.com/');
    const internal = makeLink('https://labs.adobe.com/research');
    const root = makeLink('/research');
    document.body.append(external, internal, root);

    markExternalLinks(document.body);

    expect(external).toHaveAttribute('target', '_blank');
    expect(external).toHaveAttribute('rel', 'noopener noreferrer');
    expect(external.querySelector('.visually-hidden')).toHaveTextContent('(opens in a new tab)');
    expect(internal).not.toHaveAttribute('target');
    expect(internal).not.toHaveAttribute('rel');
    expect(internal.querySelector('.visually-hidden')).toBeNull();
    expect(root).not.toHaveAttribute('target');
  });

  it('keeps an existing rel and does not repeat the new-tab hint', () => {
    const link = makeLink('https://example.com/', { rel: 'nofollow' });
    const hint = document.createElement('span');
    hint.className = 'visually-hidden';
    hint.textContent = ' (opens in a new tab)';
    link.append(hint);

    markExternalLink(link);
    markExternalLink(link);

    expect(link).toHaveAttribute('rel', 'nofollow noopener noreferrer');
    expect(link.querySelectorAll('.visually-hidden')).toHaveLength(1);
  });

  it('extends an aria-label instead of adding a second hint', () => {
    const link = makeLink('https://example.com/', { 'aria-label': 'Adobe Research' });

    markExternalLink(link);

    expect(link).toHaveAttribute('aria-label', 'Adobe Research (opens in a new tab)');
    expect(link.querySelector('.visually-hidden')).toBeNull();
  });

  it('marks external links inserted after the watcher starts', async () => {
    observer = watchExternalLinks(document);
    const link = makeLink('https://www.adobe.com/');
    document.body.append(link);

    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
