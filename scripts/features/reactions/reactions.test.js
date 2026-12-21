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
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ reaction: 'love-it', previous: null }));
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
