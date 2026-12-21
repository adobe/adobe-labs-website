import { fireEvent, within } from '@testing-library/dom';
import { createOptimizedPicture } from '../../scripts/aem.js';
import decorate, { clampPercent, getBeforeAfterData } from './before-after.js';

jest.mock('../../scripts/aem.js', () => ({
  toClassName: (name) => String(name || '').toLowerCase(),
  createOptimizedPicture: jest.fn(),
}));

const BEFORE = '<picture><img src="/media_before.png" alt="Sketch of a chair"></picture>';
const AFTER = '<picture><img src="/media_after.png" alt="Rendered chair in oak"></picture>';

function createBlock(rows) {
  const block = document.createElement('div');
  block.className = 'before-after';
  block.innerHTML = rows.map((cells) => `<div>${cells.map((c) => `<div>${c}</div>`).join('')}</div>`).join('');
  document.body.append(block);
  return block;
}

function setMotion(reduce) {
  window.matchMedia = jest.fn().mockImplementation((query) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
  }));
}

let observerCallback;

beforeEach(() => {
  document.body.innerHTML = '';
  setMotion(false);
  observerCallback = null;
  window.IntersectionObserver = jest.fn((callback) => {
    observerCallback = callback;
    return { observe: jest.fn(), disconnect: jest.fn() };
  });
  createOptimizedPicture.mockReset();
  createOptimizedPicture.mockImplementation((src, alt = '') => {
    const picture = document.createElement('picture');
    const img = document.createElement('img');
    img.setAttribute('src', src);
    img.setAttribute('alt', alt);
    picture.append(img);
    return picture;
  });
});

describe('before-after block', () => {
  it('reads images in order and a caption from any text cell', () => {
    const block = createBlock([[BEFORE], [AFTER], ['Prompted material pass']]);

    const { images, caption } = getBeforeAfterData(block);

    expect(images.map(({ src, alt }) => ({ src, alt }))).toEqual([
      { src: '/media_before.png', alt: 'Sketch of a chair' },
      { src: '/media_after.png', alt: 'Rendered chair in oak' },
    ]);
    expect(caption).toBe('Prompted material pass');
  });

  it('keeps cross-origin images as authored instead of optimizing them', () => {
    const remote = '<picture><img src="https://example.com/after.png" alt="Remote after"></picture>';
    const block = createBlock([[BEFORE], [remote]]);

    decorate(block);

    expect(createOptimizedPicture).toHaveBeenCalledTimes(1);
    expect(within(block).getByRole('img', { name: 'Remote after' })).toHaveAttribute('src', 'https://example.com/after.png');
  });

  it('builds both optimized images with their alt text, labels and a labelled range', () => {
    const block = createBlock([[BEFORE, AFTER], ['Prompted material pass']]);

    decorate(block);

    expect(createOptimizedPicture).toHaveBeenCalledWith('/media_before.png', 'Sketch of a chair', false, expect.any(Array));
    expect(createOptimizedPicture).toHaveBeenCalledWith('/media_after.png', 'Rendered chair in oak', false, expect.any(Array));
    expect(within(block).getByRole('img', { name: 'Sketch of a chair' })).toBeInTheDocument();
    expect(within(block).getByRole('img', { name: 'Rendered chair in oak' })).toBeInTheDocument();
    expect(block.querySelector('.before-after__label--before')).toHaveTextContent('Before');
    expect(block.querySelector('.before-after__label--after')).toHaveTextContent('After');

    const slider = within(block).getByRole('slider', { name: 'Before and after divider' });
    expect(slider).toHaveValue('50');
    expect(slider).toHaveAttribute('aria-valuetext', '50% before');
    expect(block.style.getPropertyValue('--before-after-position')).toBe('50%');
    expect(block.querySelector('figcaption')).toHaveTextContent('Prompted material pass');
  });

  it('moves the divider when the range changes, e.g. via keyboard', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);
    const slider = within(block).getByRole('slider');

    fireEvent.input(slider, { target: { value: '100' } });

    expect(slider).toHaveAttribute('aria-valuetext', '100% before');
    expect(block.style.getPropertyValue('--before-after-position')).toBe('100%');
    expect(block.querySelector('.before-after__status')).toHaveTextContent('100% before · 0% after');

    fireEvent.input(slider, { target: { value: '0' } });
    expect(slider).toHaveAttribute('aria-valuetext', '0% before');
  });

  it('follows pointer drag across the stage and clamps to the edges', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);
    const stage = block.querySelector('.before-after__stage');
    stage.getBoundingClientRect = () => ({ left: 100, width: 200 });
    const slider = within(block).getByRole('slider');

    const pointer = (type, clientX) => stage.dispatchEvent(
      new MouseEvent(type, { bubbles: true, clientX, button: 0 }),
    );

    pointer('pointerdown', 150);
    expect(slider).toHaveValue('25');
    pointer('pointermove', 400);
    expect(slider).toHaveValue('100');
    pointer('pointerup', 400);
    pointer('pointermove', 100);
    expect(slider).toHaveValue('100');
  });

  it('shows a single image without a control', () => {
    const block = createBlock([[AFTER], ['Only one approved image']]);

    decorate(block);

    expect(block).toHaveClass('before-after--single');
    expect(within(block).getByRole('img', { name: 'Rendered chair in oak' })).toBeInTheDocument();
    expect(within(block).queryByRole('slider')).toBeNull();
    expect(block.querySelector('figcaption')).toHaveTextContent('Only one approved image');
  });

  it('hides the block when no images are authored', () => {
    const block = createBlock([['Just text']]);

    decorate(block);

    expect(block.hidden).toBe(true);
    expect(block.children).toHaveLength(0);
  });

  it('keeps the alt text visible when an image fails to load', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);
    const img = within(block).getByRole('img', { name: 'Sketch of a chair' });

    fireEvent.error(img);

    expect(block.querySelector('.before-after__fallback')).toHaveTextContent('Sketch of a chair');
    expect(within(block).getByRole('slider')).toBeInTheDocument();
  });

  it('plays the intro hint when visible and motion is allowed', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);

    observerCallback([{ isIntersecting: true }]);

    expect(block).toHaveClass('before-after--intro');
  });

  it('skips the intro when the reader prefers reduced motion', () => {
    setMotion(true);
    const block = createBlock([[BEFORE], [AFTER]]);

    decorate(block);

    expect(window.IntersectionObserver).not.toHaveBeenCalled();
    expect(block).not.toHaveClass('before-after--intro');
  });

  it('skips the intro once the reader has interacted', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);

    fireEvent.input(within(block).getByRole('slider'), { target: { value: '30' } });
    observerCallback([{ isIntersecting: true }]);

    expect(block).not.toHaveClass('before-after--intro');
  });

  it('clamps and rounds percentages', () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(120)).toBe(100);
    expect(clampPercent(33.6)).toBe(34);
    expect(clampPercent(Number.NaN)).toBe(50);
  });
});
