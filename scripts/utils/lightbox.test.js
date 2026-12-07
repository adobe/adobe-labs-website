import { within } from '@testing-library/dom';
import { loadCSS } from '../aem.js';
import { attachLightboxCrPin } from '../features/content-credentials/content-credentials.js';
import { attachLightbox, openLightbox } from './lightbox.js';

jest.mock('../aem.js', () => ({
  loadCSS: jest.fn(() => Promise.resolve()),
}));

jest.mock('../features/content-credentials/content-credentials.js', () => ({
  attachLightboxCrPin: jest.fn(() => false),
}));

// jsdom does not implement HTMLDialogElement's showModal()/close().
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  document.body.innerHTML = '';
  document.documentElement.className = '';
  window.hlx = { codeBasePath: '' };
});

function mediaWith(src, alt = 'A red rock canyon') {
  const media = document.createElement('div');
  media.innerHTML = `<picture><img src="${src}" alt="${alt}" width="1600" height="900"></picture>`;
  document.body.append(media);
  return media;
}

/**
 * A media container whose image already has a page-level CR pin, as content-credentials.js
 * leaves it.
 */
function mediaWithCrPin(src, alt = 'A red rock canyon') {
  const media = document.createElement('div');
  media.innerHTML = `<span class="cr-pin-image"><picture><img src="${src}" alt="${alt}" width="1600" height="900"></picture></span>`;
  document.body.append(media);
  return media;
}

/** Lets the dialog's `close` handler and its async removal settle. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('attachLightbox', () => {
  it('adds a trigger button inside the media container after loading the stylesheet', async () => {
    const media = mediaWith('/media_abc.jpg');

    const trigger = await attachLightbox(media);

    expect(loadCSS).toHaveBeenCalledWith('/styles/lightbox.css');
    expect(media).toHaveClass('lightbox-media');
    expect(media).toContainElement(trigger);
    expect(trigger).toHaveAccessibleName('Enlarge image: A red rock canyon');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('falls back to a generic name for an image without alt text', async () => {
    const trigger = await attachLightbox(mediaWith('/media_abc.jpg', ''));

    expect(trigger).toHaveAccessibleName('Enlarge image');
  });

  it('names an image without alt text from its figure caption', async () => {
    const figure = document.createElement('figure');
    const media = mediaWith('/media_abc.jpg', '');
    figure.append(media);
    figure.insertAdjacentHTML('beforeend', '<figcaption> Sunset over the canyon </figcaption>');
    document.body.append(figure);

    const trigger = await attachLightbox(media);
    expect(trigger).toHaveAccessibleName('Enlarge image: Sunset over the canyon');

    trigger.click();
    expect(await within(document.body).findByRole('dialog', { name: 'Enlarged image: Sunset over the canyon' })).toBeInTheDocument();
  });

  it('prefers alt text over the caption', async () => {
    const figure = document.createElement('figure');
    const media = mediaWith('/media_abc.jpg');
    figure.append(media);
    figure.insertAdjacentHTML('beforeend', '<figcaption>A caption</figcaption>');
    document.body.append(figure);

    expect(await attachLightbox(media)).toHaveAccessibleName('Enlarge image: A red rock canyon');
  });

  it('returns focus to the trigger when the lightbox closes', async () => {
    const trigger = await attachLightbox(mediaWith('/media_abc.jpg'));

    trigger.click();
    const dialog = await within(document.body).findByRole('dialog');
    within(dialog).getByRole('button', { name: 'Close' }).click();

    expect(trigger).toHaveFocus();
  });

  it('does nothing without an image', async () => {
    const media = document.createElement('div');

    expect(await attachLightbox(media)).toBeNull();
    expect(await attachLightbox(null)).toBeNull();
    expect(media.querySelector('button')).toBeNull();
  });

  it('opens the lightbox when the trigger is clicked', async () => {
    const trigger = await attachLightbox(mediaWith('/media_abc.jpg'));

    trigger.click();

    const dialog = await within(document.body).findByRole('dialog', { name: 'Enlarged image: A red rock canyon' });
    expect(dialog).toHaveAttribute('open');
  });
});

describe('openLightbox', () => {
  it('shows an EDS media image at its original size, without a width limit', async () => {
    const img = mediaWith('/media_abc.jpg?width=750&format=jpg&optimize=medium').querySelector('img');

    const dialog = await openLightbox(img);

    const { origin } = window.location;
    expect(dialog.querySelector('source')).toHaveAttribute('srcset', `${origin}/media_abc.jpg?format=webply&optimize=medium`);
    const enlarged = within(dialog).getByAltText('A red rock canyon');
    expect(enlarged).toHaveAttribute('src', `${origin}/media_abc.jpg?format=jpg&optimize=medium`);
    expect(enlarged).toHaveClass('lightbox__image');
    expect(enlarged).toHaveAttribute('width', '1600');
    expect(enlarged).toHaveAttribute('height', '900');
    expect(img).toHaveAttribute('src', '/media_abc.jpg?width=750&format=jpg&optimize=medium');
  });

  it('shows the cached page rendition until the original loads', async () => {
    const img = mediaWith('/media_abc.jpg?width=750&format=jpg&optimize=medium').querySelector('img');

    const dialog = await openLightbox(img);

    const frame = dialog.querySelector('.lightbox__frame');
    const placeholder = frame.querySelector('.lightbox__placeholder');
    expect(placeholder).toHaveAttribute('src', img.src);
    expect(placeholder).toHaveAttribute('alt', '');
    expect(placeholder).toHaveAttribute('aria-hidden', 'true');
    expect(placeholder).toHaveAttribute('width', '1600');
    expect(placeholder).toHaveAttribute('height', '900');
    expect(frame).not.toHaveClass('is-loaded');

    within(dialog).getByAltText('A red rock canyon').dispatchEvent(new Event('load'));

    expect(frame).toHaveClass('is-loaded');
  });

  it('skips the placeholder when the page image has no dimensions', async () => {
    const img = mediaWith('/media_abc.jpg').querySelector('img');
    img.removeAttribute('width');
    img.removeAttribute('height');

    const dialog = await openLightbox(img);

    expect(dialog.querySelector('.lightbox__placeholder')).toBeNull();
  });

  it('lets the loaded file set the size when the page image has no dimensions', async () => {
    const media = mediaWith('/media_abc.jpg');
    const img = media.querySelector('img');
    img.removeAttribute('width');
    img.removeAttribute('height');

    const dialog = await openLightbox(img);

    expect(within(dialog).getByAltText('A red rock canyon')).not.toHaveAttribute('width');
  });

  it('clones images that are not served from the media bus', async () => {
    const img = mediaWith('https://example.com/photo.png').querySelector('img');

    const dialog = await openLightbox(img);

    expect(dialog.querySelector('source')).toBeNull();
    expect(within(dialog).getByAltText('A red rock canyon')).toHaveAttribute('src', 'https://example.com/photo.png');
  });

  it('locks page scroll while open and removes the dialog on close', async () => {
    const dialog = await openLightbox(mediaWith('/media_abc.jpg').querySelector('img'));
    expect(document.documentElement).toHaveClass('lightbox-open');

    within(dialog).getByRole('button', { name: 'Close' }).click();
    await flush();

    expect(document.documentElement).not.toHaveClass('lightbox-open');
    expect(document.body).not.toContainElement(dialog);
  });

  it('closes on a click outside the image, but not on the image itself', async () => {
    const dialog = await openLightbox(mediaWith('/media_abc.jpg').querySelector('img'));

    within(dialog).getByAltText('A red rock canyon').click();
    expect(dialog).toHaveAttribute('open');

    dialog.click();
    expect(dialog).not.toHaveAttribute('open');
  });

  describe('CR pin', () => {
    it('gives the enlarged image a pin when the page image has one', async () => {
      attachLightboxCrPin.mockImplementationOnce((pageImg, wrapper) => {
        wrapper.classList.add('cr-pin-image');
        return true;
      });
      const img = mediaWithCrPin('/media_abc.jpg').querySelector('img');

      const dialog = await openLightbox(img);

      const frame = dialog.querySelector('.lightbox__frame');
      expect(frame).toHaveClass('cr-pin-image');
      expect(attachLightboxCrPin).toHaveBeenCalledWith(img, frame);
    });

    it('does not attach a pin when the page image has none', async () => {
      const dialog = await openLightbox(mediaWith('/media_abc.jpg').querySelector('img'));

      expect(dialog.querySelector('.lightbox__frame')).not.toHaveClass('cr-pin-image');
      expect(attachLightboxCrPin).not.toHaveBeenCalled();
    });

    it('does not close the dialog when the pin or its popover is clicked', async () => {
      attachLightboxCrPin.mockImplementationOnce((pageImg, wrapper) => {
        wrapper.classList.add('cr-pin-image');
        wrapper.insertAdjacentHTML('beforeend', '<button type="button" class="cr-pin-button">CR</button>');
        return true;
      });
      const dialog = await openLightbox(mediaWithCrPin('/media_abc.jpg').querySelector('img'));

      within(dialog).getByRole('button', { name: 'CR' }).click();

      expect(dialog).toHaveAttribute('open');
    });
  });

  describe('fit / fill-width toggle', () => {
    // jsdom has no layout: a 1000px-wide, 600px-tall content box.
    let widthSpy;
    let heightSpy;
    beforeEach(() => {
      widthSpy = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockImplementation(function width() { return this.matches('.lightbox__media') ? 1000 : 0; });
      heightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get')
        .mockImplementation(function height() { return this.matches('.lightbox__scroll') ? 600 : 0; });
    });
    afterEach(() => {
      widthSpy.mockRestore();
      heightSpy.mockRestore();
    });

    /** A 1600×1600 image, which at the full 1000px width is taller than the viewport. */
    const tallImage = () => {
      const img = mediaWith('/media_abc.jpg').querySelector('img');
      img.setAttribute('height', '1600');
      return img;
    };

    it('opens fitted, and hands the image size to the stylesheet', async () => {
      const dialog = await openLightbox(tallImage());

      expect(dialog).not.toHaveClass('is-expanded');
      expect(dialog.style.getPropertyValue('--lightbox-image-width')).toBe('1600');
      expect(dialog.style.getPropertyValue('--lightbox-image-ratio')).toBe('1');
    });

    it('offers the toggle when filling the width would be taller than the viewport', async () => {
      const dialog = await openLightbox(tallImage());
      const toggle = within(dialog).getByRole('button', { name: 'Zoom in' });

      expect(dialog).toHaveClass('is-zoomable');
      expect(toggle).toHaveAttribute('aria-pressed', 'false');

      toggle.click();
      expect(dialog).toHaveClass('is-expanded');
      expect(toggle).toHaveAttribute('aria-pressed', 'true');

      toggle.click();
      expect(dialog).not.toHaveClass('is-expanded');
      expect(toggle).toHaveAttribute('aria-pressed', 'false');
    });

    it('hides the toggle when the image already fits at full width', async () => {
      // 1600×900 at 1000px wide is 562.5px tall, under the 600px viewport.
      const dialog = await openLightbox(mediaWith('/media_abc.jpg').querySelector('img'));

      expect(dialog).not.toHaveClass('is-zoomable');
    });

    it('toggles on an image click without closing the dialog', async () => {
      const dialog = await openLightbox(tallImage());
      const image = within(dialog).getByAltText('A red rock canyon');

      image.click();
      expect(dialog).toHaveClass('is-expanded');
      expect(dialog).toHaveAttribute('open');

      image.click();
      expect(dialog).not.toHaveClass('is-expanded');
    });

    it('does not toggle on an image click when there is nothing to expand', async () => {
      const dialog = await openLightbox(mediaWith('/media_abc.jpg').querySelector('img'));

      within(dialog).getByAltText('A red rock canyon').click();

      expect(dialog).not.toHaveClass('is-expanded');
    });

    it('fits the image back when a resize leaves nothing to expand', async () => {
      const dialog = await openLightbox(tallImage());
      within(dialog).getByRole('button', { name: 'Zoom in' }).click();

      heightSpy.mockImplementation(function height() { return this.matches('.lightbox__scroll') ? 2000 : 0; });
      window.dispatchEvent(new Event('resize'));

      expect(dialog).not.toHaveClass('is-zoomable');
      expect(dialog).not.toHaveClass('is-expanded');
    });

    it('takes the size from the loaded file when the page image has no dimensions', async () => {
      const img = mediaWith('https://example.com/photo.png').querySelector('img');
      img.removeAttribute('width');
      img.removeAttribute('height');
      const dialog = await openLightbox(img);
      expect(dialog).not.toHaveClass('is-zoomable');

      const enlarged = within(dialog).getByAltText('A red rock canyon');
      Object.defineProperties(enlarged, {
        naturalWidth: { value: 2000 },
        naturalHeight: { value: 4000 },
      });
      enlarged.dispatchEvent(new Event('load'));

      expect(dialog.style.getPropertyValue('--lightbox-image-width')).toBe('2000');
      expect(dialog).toHaveClass('is-zoomable');
    });

    describe('scroll keys on the dialog buttons', () => {
      let scrollSpy;
      beforeEach(() => {
        scrollSpy = jest.spyOn(Element.prototype, 'scrollTop', 'set');
      });
      afterEach(() => scrollSpy.mockRestore());

      const press = (target, key) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
      };

      it('scrolls the image wrapper when an arrow or page key is pressed on the toggle', async () => {
        const dialog = await openLightbox(tallImage());
        const toggle = within(dialog).getByRole('button', { name: 'Zoom in' });
        toggle.click();
        scrollSpy.mockClear();

        expect(press(toggle, 'ArrowDown').defaultPrevented).toBe(true);
        expect(scrollSpy).toHaveBeenLastCalledWith(40);

        press(within(dialog).getByRole('button', { name: 'Close' }), 'PageDown');
        // 40 from the arrow, plus 87.5% of the 600px viewport.
        expect(scrollSpy).toHaveBeenLastCalledWith(565);
        // The wrapper scrolls, not the dialog, so Safari's scrollbar never covers the buttons.
        const scroller = dialog.querySelector('.lightbox__scroll');
        expect(scrollSpy.mock.contexts.every((element) => element === scroller)).toBe(true);
      });

      it('leaves other keys, and keys on other elements, alone', async () => {
        const dialog = await openLightbox(tallImage());
        const toggle = within(dialog).getByRole('button', { name: 'Zoom in' });
        scrollSpy.mockClear();

        expect(press(toggle, 'Enter').defaultPrevented).toBe(false);
        expect(press(dialog, 'ArrowDown').defaultPrevented).toBe(false);
        expect(scrollSpy).not.toHaveBeenCalled();
      });
    });
  });
});
