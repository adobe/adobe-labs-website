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
  it('is on only while the URL has ?dials', () => {
    expect(isDialsEnabled({ search: '?dials' })).toBe(true);
    expect(isDialsEnabled({ search: '?foo=1&dials=on' })).toBe(true);
    expect(isDialsEnabled({ search: '' })).toBe(false);
    expect(isDialsEnabled({ search: '?dials=off' })).toBe(false);
  });

  it('rebuilds the byline and actions from the settings', () => {
    const main = setup();
    const design = defaultDesign();
    design.byline.label = 'By';
    design.byline.photos = false;
    design.actions.feedback.show = false;
    design.actions.download.show = true;
    design.order = ['download', 'copy-link', 'feedback'];

    applyDials(main, design, { authors: 'Linus', producedWith: '', downloadHref: '/media/x.zip' });

    const metas = main.querySelectorAll('.article-meta');
    expect(metas).toHaveLength(2);
    metas.forEach((meta) => {
      expect(meta.querySelector('.article-meta__authors-label').textContent).toBe('By');
      expect(meta.querySelector('.article-meta__author-name').textContent).toBe('Linus');
      expect(meta.querySelector('.article-meta__authors .article-meta__author-image')).toBeNull();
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

    design.producedWith.show = false;
    applyDials(main, design, { authors: 'Ada', producedWith: '', downloadHref: '' });

    const bottom = main.querySelector('.article-meta--bottom');
    expect(bottom.parentElement.hidden).toBe(true);
    expect(main.querySelector('.article-meta__authors')).toBeNull();
    expect(main.querySelector('[data-meta-action="download"]')).toBeNull();
  });

  it('adds a "Produced with" row under the byline and controls it', () => {
    const main = setup();
    const design = defaultDesign();
    design.producedWith.label = 'Made with:';
    design.producedWith.photos = false;

    applyDials(main, design, { authors: 'Ada', producedWith: 'Adobe Labs, Parsons', downloadHref: '' });

    const credits = main.querySelector('.article-meta--top .article-meta__credits');
    expect([...credits.children].map((row) => row.classList[1]))
      .toEqual(['article-meta__authors', 'article-meta__produced-with']);
    const produced = credits.querySelector('.article-meta__produced-with');
    expect(produced.querySelector('.article-meta__authors-label').textContent).toBe('Made with:');
    expect([...produced.querySelectorAll('.article-meta__author-name')].map((n) => n.textContent))
      .toEqual(['Adobe Labs', 'Parsons']);
    expect(produced.querySelector('.article-meta__author-image')).toBeNull();

    applyDials(main, design, { authors: 'Ada', producedWith: '', downloadHref: '' });
    expect([...main.querySelectorAll('.article-meta--top .article-meta__produced-with .article-meta__author-name')]
      .map((n) => n.textContent)).toEqual(['Parsons', 'Bond']);

    design.producedWith.show = false;
    applyDials(main, design, { authors: 'Ada', producedWith: 'Adobe Labs', downloadHref: '' });
    expect(main.querySelector('.article-meta__produced-with')).toBeNull();
    expect(main.querySelectorAll('.article-meta__credits')).toHaveLength(2);
  });

  it('uses the override images for Parsons and Bond', () => {
    const main = setup();
    applyDials(main, defaultDesign(), { authors: 'Bond', producedWith: 'Parsons', downloadHref: '' });

    const images = main.querySelector('.article-meta--top').querySelectorAll('.article-meta__author-image');
    expect([...images].map((img) => img.getAttribute('src'))).toEqual([
      'https://pbs.twimg.com/profile_images/1948185413224632320/a59zt-dk.jpg',
      '/media/authors/richard-example.png',
    ]);
  });

  it('marks the "Produced with" row smaller when asked', () => {
    const main = setup();
    const design = defaultDesign();
    applyDials(main, design, { authors: 'Ada', producedWith: 'Parsons', downloadHref: '' });
    expect(main.querySelector('.article-meta__credit--small')).toBeNull();

    design.producedWith.small = true;
    applyDials(main, design, { authors: 'Ada', producedWith: 'Parsons', downloadHref: '' });
    const small = main.querySelectorAll('.article-meta__credit--small');
    expect(small).toHaveLength(2);
    small.forEach((row) => expect(row).toHaveClass('article-meta__produced-with'));
  });
  describe('last modified', () => {
    let spy;
    beforeEach(() => {
      spy = jest.spyOn(document, 'lastModified', 'get').mockReturnValue('12/11/2026 09:30:00');
    });
    afterEach(() => spy.mockRestore());

    it('adds "Last modified" under the bottom credits only', () => {
      const main = setup();
      const design = defaultDesign();
      applyDials(main, design, { authors: 'Ada', producedWith: '', downloadHref: '' });
      expect(main.querySelector('.article-meta__modified')).toBeNull();

      design.lastModified.show = true;
      applyDials(main, design, { authors: 'Ada', producedWith: '', downloadHref: '' });
      expect(main.querySelector('.article-meta--top .article-meta__modified')).toBeNull();
      const credits = main.querySelector('.article-meta--bottom .article-meta__credits');
      const row = credits.lastElementChild;
      expect(row.className).toBe('article-meta__modified');
      expect(row.querySelector('.article-meta__modified-label').textContent).toBe('Last modified:');
      expect(row.querySelector('time').textContent).toBe('December 11, 2026');
      expect(row.textContent).toBe('Last modified: December 11, 2026');
    });

    it('keeps the date when the byline is off, and hides it when asked', () => {
      const main = setup();
      const design = defaultDesign();
      design.byline.show = false;
      design.producedWith.show = false;
      design.lastModified.show = true;
      applyDials(main, design, { authors: 'Ada', producedWith: '', downloadHref: '' });
      expect(main.querySelector('.article-meta--bottom .article-meta__modified')).not.toBeNull();

      design.lastModified.show = false;
      applyDials(main, design, { authors: 'Ada', producedWith: '', downloadHref: '' });
      expect(main.querySelector('.article-meta__modified')).toBeNull();
    });
  });
});
