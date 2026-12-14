import { buildArticleAuthorMeta, buildArticleMetaActions } from '../../utils/utils.js';
import { applyDials, defaultDesign, isDialsEnabled } from './article-dials.js';

function setup(metas = '') {
  document.head.innerHTML = `<meta name="template" content="article"><meta name="author" content="Ada, Grace">${metas}`;
  document.body.innerHTML = '<main><div><div class="hero"></div></div><div><p>Body</p></div><div><p>End</p></div></main>';
  const main = document.querySelector('main');
  buildArticleAuthorMeta(main);
  buildArticleMetaActions(main);
  return main;
}

describe('article dials', () => {
  it('turns on with ?dials and off with ?dials=off', () => {
    sessionStorage.clear();
    expect(isDialsEnabled({ search: '' }, sessionStorage)).toBe(false);
    expect(isDialsEnabled({ search: '?dials' }, sessionStorage)).toBe(true);
    expect(isDialsEnabled({ search: '' }, sessionStorage)).toBe(true);
    expect(isDialsEnabled({ search: '?dials=off' }, sessionStorage)).toBe(false);
    expect(isDialsEnabled({ search: '' }, sessionStorage)).toBe(false);
  });

  it('rebuilds the byline and actions from the settings', () => {
    const main = setup();
    const design = defaultDesign();
    design.byline.label = 'By';
    design.byline.photos = false;
    design.actions.feedback.show = false;
    design.actions.download.show = true;
    design.order = ['download', 'copy-link', 'feedback'];

    applyDials(main, design, { authors: 'Linus', downloadHref: '/media/x.zip' });

    const metas = main.querySelectorAll('.article-meta');
    expect(metas).toHaveLength(2);
    metas.forEach((meta) => {
      expect(meta.querySelector('.article-meta__authors-label').textContent).toBe('By');
      expect(meta.querySelector('.article-meta__author-name').textContent).toBe('Linus');
      expect(meta.querySelector('.article-meta__author-image')).toBeNull();
      expect(meta.querySelector('[data-meta-action="feedback"]')).toBeNull();
      const download = meta.querySelector('[data-meta-action="download"]');
      expect(download.getAttribute('href')).toContain('/media/x.zip');
      expect(download.style.order).toBe('0');
      const copy = meta.querySelector('[data-meta-action="copy-link"]');
      expect(copy.textContent).toContain('Copy URL');
    });
  });

  it('hides a row and removes the byline when turned off', () => {
    const main = setup();
    const design = defaultDesign();
    design.rows.bottom = false;
    design.byline.show = false;

    applyDials(main, design, { authors: 'Ada', downloadHref: '' });

    const bottom = main.querySelector('.article-meta--bottom');
    expect(bottom.parentElement.hidden).toBe(true);
    expect(main.querySelector('.article-meta__authors')).toBeNull();
    expect(main.querySelector('[data-meta-action="download"]')).toBeNull();
  });
});
