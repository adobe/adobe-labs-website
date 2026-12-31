const BAR = '../bottom-bar/bottom-bar.js';
const MODULE = './reactions.js';

function setMeta(meta) {
  document.head.innerHTML = '';
  Object.entries(meta).forEach(([name, content]) => {
    const tag = document.createElement('meta');
    tag.name = name;
    tag.content = content;
    document.head.append(tag);
  });
}

function pointer(type, target, pointerType = 'mouse') {
  const event = new Event(type, { bubbles: type !== 'pointerenter' && type !== 'pointerleave' });
  event.pointerType = pointerType;
  target.dispatchEvent(event);
}

const key = (target, k) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
// detail 0 = keyboard activation, 1 = pointer click
const click = (target, detail = 1) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

describe('reactions fan', () => {
  let createReactions;
  let ctx;
  let release;

  beforeEach(async () => {
    jest.resetModules();
    setMeta({});
    document.body.innerHTML = '<main><button id="other">Other</button></main>';
    ({ createReactions } = await import(MODULE));
    release = jest.fn();
    ctx = { template: 'research', announce: jest.fn(), hold: jest.fn(() => release) };
    window.matchMedia = jest.fn(() => ({ matches: true }));
  });

  function mount(submit = jest.fn(async () => ({ ok: true }))) {
    const root = createReactions(ctx, { submit, getEndpoint: () => 'https://example.com/r' });
    document.body.append(root);
    return {
      root,
      submit,
      launcher: root.querySelector('.reactions__launcher'),
      fan: root.querySelector('.reactions__fan'),
      options: [...root.querySelectorAll('.reactions__option')],
    };
  }

  it('renders a launcher and five named toggle options with no counts', () => {
    const { launcher, fan, options } = mount();
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    expect(launcher).toHaveAttribute('aria-controls', fan.id);
    expect(launcher).toHaveAccessibleName('React');
    expect(fan.hidden).toBe(true);
    expect(fan).toHaveAttribute('role', 'group');
    expect(fan).toHaveAttribute('aria-label', 'React to this article');
    expect(options.map((o) => o.textContent.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '')))
      .toEqual(['Thumbs up', 'Thumbs down', 'Love it', 'Made me think', 'Mind blown']);
    options.forEach((o) => expect(o).toHaveAttribute('aria-pressed', 'false'));
    expect(fan.textContent).not.toMatch(/\d/);
  });

  it('opens from the keyboard, moves with arrow keys and closes with Escape', () => {
    const { launcher, fan, options } = mount();
    launcher.focus();
    click(launcher, 0);
    expect(fan.hidden).toBe(false);
    expect(launcher).toHaveAttribute('aria-expanded', 'true');
    expect(ctx.hold).toHaveBeenCalledWith('reactions');
    expect(document.activeElement).toBe(options[0]);

    key(options[0], 'ArrowRight');
    expect(document.activeElement).toBe(options[1]);
    key(options[1], 'ArrowLeft');
    key(options[0], 'ArrowLeft');
    expect(document.activeElement).toBe(options[4]);
    key(options[4], 'Home');
    expect(document.activeElement).toBe(options[0]);
    expect(options.filter((o) => o.tabIndex === 0)).toEqual([options[0]]);

    key(options[0], 'Escape');
    expect(fan.hidden).toBe(true);
    expect(document.activeElement).toBe(launcher);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('opens with ArrowUp on the launcher', () => {
    const { launcher, fan, options } = mount();
    launcher.focus();
    key(launcher, 'ArrowUp');
    expect(fan.hidden).toBe(false);
    expect(document.activeElement).toBe(options[0]);
  });

  it('closes on outside activation and when focus leaves, without trapping or stealing focus', () => {
    const { launcher, fan, options } = mount();
    const other = document.getElementById('other');
    click(launcher);
    expect(fan.hidden).toBe(false);
    pointer('pointerdown', other);
    expect(fan.hidden).toBe(true);
    expect(document.activeElement).not.toBe(launcher);

    launcher.focus();
    click(launcher, 0);
    options[0].focus();
    options[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: other }));
    expect(fan.hidden).toBe(true);
  });

  it('opens on fine-pointer hover without moving focus, and a click pins it', () => {
    jest.useFakeTimers();
    const { root, launcher, fan } = mount();
    pointer('pointerenter', root);
    expect(fan.hidden).toBe(false);
    expect(document.activeElement).toBe(document.body);
    pointer('pointerleave', root);
    jest.advanceTimersByTime(250);
    expect(fan.hidden).toBe(true);

    pointer('pointerenter', root);
    click(launcher);
    pointer('pointerleave', root);
    jest.advanceTimersByTime(250);
    expect(fan.hidden).toBe(false);
    jest.useRealTimers();
  });

  it('ignores touch hover; a tap toggles the fan', () => {
    const { root, launcher, fan } = mount();
    pointer('pointerenter', root, 'touch');
    expect(fan.hidden).toBe(true);
    click(launcher);
    expect(fan.hidden).toBe(false);
    click(launcher);
    expect(fan.hidden).toBe(true);
  });

  it('shows the choice only after the service confirms it, and lets a reader change it', async () => {
    const {
      launcher, fan, options, submit,
    } = mount();
    launcher.focus();
    click(launcher, 0);
    click(options[2], 0);
    expect(fan.hidden).toBe(true);
    expect(document.activeElement).toBe(launcher);
    expect(options[2]).toHaveAttribute('aria-pressed', 'false');
    await flush();
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({
      reaction: 'love-it', previous: null, requestId: expect.any(String),
    }));
    expect(options[2]).toHaveAttribute('aria-pressed', 'true');
    expect(launcher).toHaveAccessibleName('React, current: Love it');
    expect(launcher.querySelector('.reactions__launcher-icon').textContent).toBe('❤️');
    expect(ctx.announce).toHaveBeenLastCalledWith('Your love it reaction has been recorded.');

    click(launcher, 0);
    expect(document.activeElement).toBe(options[2]);
    click(options[3], 0);
    await flush();
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ reaction: 'made-me-think', previous: 'love-it' }));
    expect(options[3]).toHaveAttribute('aria-pressed', 'true');
    expect(options[2]).toHaveAttribute('aria-pressed', 'false');

    click(launcher, 0);
    click(options[3], 0);
    await flush();
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ reaction: null, previous: 'made-me-think' }));
    expect(options[3]).toHaveAttribute('aria-pressed', 'false');
    expect(launcher).toHaveAccessibleName('React');
    expect(ctx.announce).toHaveBeenLastCalledWith('Reaction removed.');
  });

  it('keeps the previous reaction and says so when saving fails', async () => {
    const submit = jest.fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error('boom'));
    const { launcher, options } = mount(submit);
    click(launcher);
    click(options[0]);
    await flush();
    click(launcher);
    click(options[1]);
    await flush();
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
    expect(options[1]).toHaveAttribute('aria-pressed', 'false');
    expect(launcher).toHaveAccessibleName('React, current: Thumbs up');
    expect(ctx.announce).toHaveBeenLastCalledWith(
      'Couldn’t save your reaction, so your previous one is unchanged. Try again.',
    );
    click(launcher);
    click(options[1]);
    await flush();
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
    expect(ctx.announce).toHaveBeenLastCalledWith('We couldn’t confirm your reaction was saved. Try again.');
  });

  it('reuses the idempotency key only when retrying the same unconfirmed change', async () => {
    const submit = jest.fn()
      .mockResolvedValueOnce({ ok: false, uncertain: true })
      .mockResolvedValueOnce({ ok: false, uncertain: true })
      .mockResolvedValueOnce({ ok: false, uncertain: true })
      .mockResolvedValueOnce({ ok: true });
    const { launcher, options } = mount(submit);
    const pick = async (index) => {
      click(launcher);
      click(options[index]);
      await flush();
    };
    await pick(2);
    expect(ctx.announce).toHaveBeenLastCalledWith('We couldn’t confirm your reaction was saved. Try again.');
    expect(options[2]).toHaveAttribute('aria-pressed', 'false');
    await pick(2);
    await pick(0);
    await pick(0);
    const keys = submit.mock.calls.map(([args]) => args.requestId);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[3]).toBe(keys[2]);
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps an unconfirmed change and its key when a retry is refused', async () => {
    const submit = jest.fn()
      .mockResolvedValueOnce({ ok: false, uncertain: true })
      .mockResolvedValueOnce({ ok: false, uncertain: false })
      .mockResolvedValueOnce({ ok: true });
    const { launcher, options } = mount(submit);
    const pick = async (index) => {
      click(launcher);
      click(options[index]);
      await flush();
    };
    await pick(2);
    await pick(2);
    expect(ctx.announce).toHaveBeenLastCalledWith('We couldn’t confirm your reaction was saved. Try again.');
    await pick(2);
    const keys = submit.mock.calls.map(([args]) => args.requestId);
    expect(new Set(keys).size).toBe(1);
    expect(options[2]).toHaveAttribute('aria-pressed', 'true');
  });

  it('hands a hover-opened fan to the keyboard instead of closing it', () => {
    const {
      root, launcher, fan, options,
    } = mount();
    pointer('pointerenter', root);
    expect(fan.hidden).toBe(false);
    launcher.focus();
    click(launcher, 0);
    expect(fan.hidden).toBe(false);
    expect(document.activeElement).toBe(options[0]);
  });

  it('still dismisses on focus loss after a cancelled pointer press', () => {
    jest.useFakeTimers();
    const { launcher, fan, options } = mount();
    launcher.focus();
    click(launcher, 0);
    pointer('pointerdown', options[1], 'touch');
    pointer('pointercancel', document, 'touch');
    jest.runOnlyPendingTimers();
    options[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.getElementById('other') }));
    expect(fan.hidden).toBe(true);
    jest.useRealTimers();
  });

  it('blocks duplicate choices while a request is pending and ignores stale responses', async () => {
    const first = deferred();
    const submit = jest.fn(() => first.promise);
    const { root, launcher, options } = mount(submit);
    click(launcher);
    click(options[0]);
    expect(root).toHaveClass('reactions--pending');
    expect(options[1]).toHaveAttribute('aria-disabled', 'true');
    click(launcher);
    click(options[1]);
    expect(submit).toHaveBeenCalledTimes(1);

    root.remove();
    first.resolve({ ok: true });
    await flush();
    expect(options[0]).toHaveAttribute('aria-pressed', 'false');
    expect(ctx.announce).not.toHaveBeenCalled();
  });

  it('does not move focus when a response arrives after the reader moved on', async () => {
    const pending = deferred();
    const { launcher, options } = mount(jest.fn(() => pending.promise));
    launcher.focus();
    click(launcher, 0);
    click(options[0], 0);
    const other = document.getElementById('other');
    other.focus();
    pending.resolve({ ok: true });
    await flush();
    expect(document.activeElement).toBe(other);
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('unregistering the React action', () => {
  it('closes an open fan, releases the bar hold and removes document listeners', async () => {
    jest.resetModules();
    let action;
    const unregister = jest.fn();
    jest.doMock(BAR, () => ({
      BOTTOM_BAR_ORDER: { react: 10 },
      registerBottomBarAction: jest.fn((def) => { action = def; return unregister; }),
    }));
    const { default: init } = await import(MODULE);
    const remove = init();
    const release = jest.fn();
    const root = action.render({ template: 'page', announce: jest.fn(), hold: () => release });
    document.body.append(root);
    const fan = root.querySelector('.reactions__fan');
    click(root.querySelector('.reactions__launcher'));
    expect(fan.hidden).toBe(false);

    const removeSpy = jest.spyOn(document, 'removeEventListener');
    remove();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(fan.hidden).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
    const removed = removeSpy.mock.calls.map(([type]) => type);
    expect(removed).toEqual(expect.arrayContaining(['pointerdown', 'keydown']));
    removeSpy.mockRestore();
    jest.dontMock(BAR);
  });
});

describe('React becoming unavailable', () => {
  it('closes an open fan and releases the hold when a refresh removes React', async () => {
    jest.resetModules();
    setMeta({ 'labs-bottom-bar': 'on', 'reactions-endpoint': 'https://example.com/r' });
    document.body.innerHTML = '<header></header><main><p>Text</p></main><footer></footer>';
    const release = jest.fn();
    jest.doMock(BAR, () => {
      const actual = jest.requireActual(BAR);
      return {
        ...actual,
        __esModule: true,
        default: actual.default,
        // Spy on the hold the bar hands to React's render(ctx).
        registerBottomBarAction: (def) => actual.registerBottomBarAction({
          ...def,
          render: (ctx) => def.render({
            ...ctx,
            hold: (reason) => {
              const releaseHold = ctx.hold(reason);
              return () => { release(); releaseHold(); };
            },
          }),
        }),
      };
    });
    const bar = await import(BAR);
    (await import(MODULE)).default();
    bar.default();
    const fan = document.querySelector('.reactions__fan');
    click(document.querySelector('.reactions__launcher'));
    expect(fan.hidden).toBe(false);
    expect(release).not.toHaveBeenCalled();

    const removeSpy = jest.spyOn(document, 'removeEventListener');
    document.querySelector('meta[name="reactions-endpoint"]').content = 'off';
    bar.refreshBottomBar();
    expect(document.querySelector('[data-bottom-bar-action="react"]')).toBeNull();
    expect(fan.hidden).toBe(true);
    expect(removeSpy.mock.calls.map(([type]) => type))
      .toEqual(expect.arrayContaining(['pointerdown', 'keydown']));
    expect(release).toHaveBeenCalledTimes(1);
    removeSpy.mockRestore();
    jest.dontMock(BAR);
  });
});

describe('forced colors styles', () => {
  it('draws keyboard focus outside the option and the selection inside it', () => {
    // eslint-disable-next-line global-require
    const fs = require('fs');
    // eslint-disable-next-line global-require
    const path = require('path');
    const css = fs.readFileSync(path.join(__dirname, '../../../styles/features/reactions.css'), 'utf8');
    const forced = css.slice(css.indexOf('@media (forced-colors: active)', css.indexOf('.reactions__option {')));
    expect(forced).toMatch(/\[aria-pressed="true"\][^}]*border-color: Highlight/);
    expect(forced).toMatch(/:focus-visible[^}]*outline:[^;]*CanvasText;[^}]*outline-offset: var\(--s2a-border-width-md\)/);
  });
});

describe('reactions bottom bar action', () => {
  async function load(meta) {
    jest.resetModules();
    setMeta({ 'labs-bottom-bar': 'on', ...meta });
    document.body.innerHTML = '<header></header><main><p>Text</p></main><footer></footer>';
    const bar = await import(BAR);
    const reactions = await import(MODULE);
    reactions.default();
    bar.default();
    return document.querySelector('[data-bottom-bar-action="react"]');
  }

  it('renders the React launcher first when an endpoint is configured', async () => {
    const item = await load({ 'reactions-endpoint': 'https://example.com/reactions' });
    expect(item).not.toBeNull();
    expect(item.querySelector('.reactions__launcher')).toHaveAccessibleName('React');
    expect(item).toHaveClass('bottom-bar__item--separator-after');
  });

  it.each(['', 'off', 'TBD', '/api/reactions', 'http://example.com/reactions'])(
    'stays unavailable for endpoint "%s"',
    async (endpoint) => {
      expect(await load({ 'reactions-endpoint': endpoint })).toBeNull();
    },
  );
});
