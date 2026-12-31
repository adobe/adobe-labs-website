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

let observerCallback;

beforeEach(() => {
  document.body.innerHTML = '';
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
    expect(block.querySelector('.before-after__layer--after')).toContainElement(
      within(block).getByRole('img', { name: 'Rendered chair in oak' }),
    );
    expect(block.querySelector('.before-after__label--before')).toHaveTextContent('Before');
    expect(block.querySelector('.before-after__label--after')).toHaveTextContent('After');

    const slider = within(block).getByRole('slider', { name: 'Reveal the after image' });
    expect(slider).toHaveValue('50');
    expect(slider).toHaveAttribute('aria-valuetext', '50% revealed');
    expect(block.querySelector('.before-after__status')).toHaveTextContent('50% revealed');
    expect(block.style.getPropertyValue('--before-after-position')).toBe('50%');
    expect(block.querySelector('figcaption')).toHaveTextContent('Prompted material pass');
  });

  it('gives each slider a unique id for its visible label', () => {
    const first = createBlock([[BEFORE], [AFTER]]);
    const second = createBlock([[BEFORE], [AFTER]]);
    decorate(first);
    decorate(second);

    expect(first.querySelector('input').id).not.toBe(second.querySelector('input').id);
  });

  it('reveals more of the after image as the range increases, e.g. via keyboard', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);
    const slider = within(block).getByRole('slider');

    fireEvent.input(slider, { target: { value: '100' } });

    expect(slider).toHaveAttribute('aria-valuetext', '100% revealed');
    expect(block.style.getPropertyValue('--before-after-position')).toBe('100%');
    expect(block.querySelector('.before-after__status')).toHaveTextContent('100% revealed');

    fireEvent.input(slider, { target: { value: '0' } });
    expect(slider).toHaveAttribute('aria-valuetext', '0% revealed');
  });

  describe('pointer input', () => {
    let block;
    let stage;
    let slider;
    const pointer = (type, init) => stage.dispatchEvent(Object.assign(
      new MouseEvent(type, {
        bubbles: true, clientX: init.x, clientY: init.y ?? 0, button: 0,
      }),
      { pointerId: init.id ?? 1, pointerType: init.type || 'mouse' },
    ));

    beforeEach(() => {
      block = createBlock([[BEFORE], [AFTER]]);
      decorate(block);
      stage = block.querySelector('.before-after__stage');
      stage.getBoundingClientRect = () => ({ left: 100, width: 200 });
      slider = within(block).getByRole('slider');
    });

    it('follows a mouse drag rightwards and clamps to the edges', () => {
      pointer('pointerdown', { x: 150 });
      expect(slider).toHaveValue('25');
      pointer('pointermove', { x: 400 });
      expect(slider).toHaveValue('100');
      pointer('pointerup', { x: 400 });
      pointer('pointermove', { x: 100 });
      expect(slider).toHaveValue('100');
    });

    it('leaves the split alone on a vertical touch swipe', () => {
      pointer('pointerdown', { type: 'touch', x: 150, y: 100 });
      expect(slider).toHaveValue('50');
      pointer('pointermove', { type: 'touch', x: 152, y: 140 });
      pointer('pointermove', { type: 'touch', x: 260, y: 200 });
      pointer('pointerup', { type: 'touch', x: 260, y: 200 });

      expect(slider).toHaveValue('50');
    });

    it('moves on a horizontal touch drag once recognized', () => {
      pointer('pointerdown', { type: 'touch', x: 200, y: 100 });
      pointer('pointermove', { type: 'touch', x: 203, y: 100 });
      expect(slider).toHaveValue('50');
      pointer('pointermove', { type: 'touch', x: 260, y: 102 });
      expect(slider).toHaveValue('80');
      pointer('pointerup', { type: 'touch', x: 260, y: 102 });
      expect(slider).toHaveValue('80');
    });

    it('commits a touch tap where it lands', () => {
      pointer('pointerdown', { type: 'touch', x: 140, y: 100 });
      pointer('pointerup', { type: 'touch', x: 140, y: 101 });

      expect(slider).toHaveValue('20');
    });

    it('restores the split when the browser cancels the gesture', () => {
      pointer('pointerdown', { type: 'touch', x: 200, y: 100 });
      pointer('pointermove', { type: 'touch', x: 260, y: 100 });
      expect(slider).toHaveValue('80');
      pointer('pointercancel', { type: 'touch', x: 260, y: 100 });

      expect(slider).toHaveValue('50');
      expect(slider).toHaveAttribute('aria-valuetext', '50% revealed');
    });

    it('never moves the divider during a two-finger pinch', () => {
      pointer('pointerdown', { type: 'touch', x: 200, y: 100 });
      pointer('pointermove', { type: 'touch', x: 260, y: 100 });
      expect(slider).toHaveValue('80');
      pointer('pointerdown', {
        type: 'touch', id: 2, x: 140, y: 100,
      });
      expect(slider).toHaveValue('50');

      pointer('pointermove', { type: 'touch', x: 290, y: 100 });
      pointer('pointermove', {
        type: 'touch', id: 2, x: 120, y: 100,
      });
      pointer('pointerup', { type: 'touch', x: 290, y: 100 });
      pointer('pointerdown', { type: 'touch', x: 160, y: 100 });
      pointer('pointerup', { type: 'touch', x: 160, y: 100 });
      pointer('pointerup', {
        type: 'touch', id: 2, x: 120, y: 100,
      });
      expect(slider).toHaveValue('50');

      pointer('pointerdown', { type: 'touch', x: 140, y: 100 });
      pointer('pointerup', { type: 'touch', x: 140, y: 100 });
      expect(slider).toHaveValue('20');
    });
  });

  it('shows a single image without a control', () => {
    const block = createBlock([[AFTER], ['Only one approved image']]);

    decorate(block);

    expect(block).toHaveClass('before-after--single');
    expect(within(block).getByRole('img', { name: 'Rendered chair in oak' })).toBeInTheDocument();
    expect(within(block).queryByRole('slider')).toBeNull();
    expect(block.querySelector('figcaption')).toHaveTextContent('Only one approved image');
  });

  it('contains the single-image fallback inside its media wrapper', () => {
    const block = createBlock([[AFTER]]);
    decorate(block);

    fireEvent.error(within(block).getByRole('img', { name: 'Rendered chair in oak' }));

    const media = block.querySelector('.before-after__media');
    expect(media).toHaveClass('before-after__layer--broken');
    expect(media.querySelector('.before-after__fallback')).toHaveTextContent('Rendered chair in oak');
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

  it('leaves the split unchanged when the block enters the viewport', () => {
    const block = createBlock([[BEFORE], [AFTER]]);
    decorate(block);

    observerCallback?.([{ isIntersecting: true, target: block }]);
    block.dispatchEvent(new Event('animationend'));

    expect(window.IntersectionObserver).not.toHaveBeenCalled();
    expect(within(block).getByRole('slider')).toHaveValue('50');
    expect(block.style.getPropertyValue('--before-after-position')).toBe('50%');
    expect(block.className).toBe('before-after');
  });

  it('clamps and rounds percentages', () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(120)).toBe(100);
    expect(clampPercent(33.6)).toBe(34);
    expect(clampPercent(Number.NaN)).toBe(50);
  });
});
