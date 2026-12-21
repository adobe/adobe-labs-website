const BAR = '../bottom-bar/bottom-bar.js';
const LISTEN = './listen.js';

function setMeta(meta) {
  document.head.innerHTML = '';
  Object.entries(meta).forEach(([name, content]) => {
    const tag = document.createElement('meta');
    tag.name = name;
    tag.content = content;
    document.head.append(tag);
  });
}

const ARTICLE = { template: 'article', 'labs-bottom-bar': 'on', 'labs-listen': 'on' };
const AUDIO = 'https://example.com/media/article.mp3';
const value = (sel) => document.querySelector(sel);
/** Every holdBottomBarVisible() call made by Listen, in order. */
const holds = [];
const activeHolds = () => holds.filter((h) => !h.released).map((h) => h.reason);

/* jsdom has no media playback: emulate just enough of HTMLMediaElement. */
const media = new WeakMap();
const mediaState = (el) => {
  if (!media.has(el)) {
    media.set(el, {
      paused: true, ended: false, duration: NaN, error: null, playResult: null, slow: false,
    });
  }
  return media.get(el);
};
const proto = window.HTMLMediaElement.prototype;
const originals = {};

beforeAll(() => {
  ['paused', 'ended', 'duration', 'error'].forEach((key) => {
    originals[key] = Object.getOwnPropertyDescriptor(proto, key);
    Object.defineProperty(proto, key, {
      configurable: true,
      get() { return mediaState(this)[key]; },
    });
  });
  originals.play = proto.play;
  originals.pause = proto.pause;
  originals.load = proto.load;
  proto.play = jest.fn(function play() {
    const s = mediaState(this);
    if (s.playResult) return s.playResult;
    s.paused = false;
    s.ended = false;
    this.dispatchEvent(new Event('play'));
    // A slow source: play() is pending until the test fires `playing`.
    if (!s.slow) this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });
  proto.pause = jest.fn(function pause() {
    const s = mediaState(this);
    if (s.paused) return;
    s.paused = true;
    this.dispatchEvent(new Event('pause'));
  });
  proto.load = jest.fn(function load() {
    const s = mediaState(this);
    s.error = null;
    s.paused = true;
  });
});

afterAll(() => {
  ['paused', 'ended', 'duration', 'error'].forEach((key) => {
    if (originals[key]) Object.defineProperty(proto, key, originals[key]);
    else delete proto[key];
  });
  Object.assign(proto, { play: originals.play, pause: originals.pause, load: originals.load });
});

async function setup({ meta = {}, path = '/research/paper', body = '' } = {}) {
  setMeta({ ...ARTICLE, 'listen-audio': AUDIO, ...meta });
  window.history.pushState({}, '', path);
  document.body.innerHTML = `<header></header><main><p>Article</p>${body}</main><footer></footer>`;
  document.querySelector('main').getBoundingClientRect = () => ({ bottom: 5000 - window.scrollY });
  jest.resetModules();
  holds.length = 0;
  jest.doMock(BAR, () => {
    const actual = jest.requireActual(BAR);
    return {
      ...actual,
      __esModule: true,
      default: actual.default,
      holdBottomBarVisible: (reason) => {
        const hold = { reason, released: false };
        holds.push(hold);
        const release = actual.holdBottomBarVisible(reason);
        return () => { hold.released = true; release(); };
      },
    };
  });
  const bar = await import(BAR);
  const listen = await import(LISTEN);
  bar.default();
  const unregister = listen.default();
  const trigger = () => value('[data-bottom-bar-action="listen"] button');
  return {
    bar, listen, unregister, trigger, root: value('.bottom-bar'),
  };
}

async function open(ctx) {
  ctx.trigger().click();
  const audio = value('.bottom-bar audio');
  return {
    audio,
    state: audio && mediaState(audio),
    play: value('.listen__play'),
    seek: value('.listen__seek'),
    rate: value('.listen__rate'),
    close: value('.listen__close'),
    message: value('.listen__message'),
    retry: value('.listen__retry'),
    time: value('.listen__time'),
  };
}

function setDuration(audio, seconds) {
  mediaState(audio).duration = seconds;
  audio.dispatchEvent(new Event('durationchange'));
}

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const key = (target, k) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => {
  window.scrollY = 0;
  window.innerHeight = 800;
  window.innerWidth = 1280;
  window.scrollBy = jest.fn();
  jest.clearAllMocks();
});

afterEach(() => {
  document.body.className = '';
});

describe('formatting', () => {
  it.each([[0, '0:00'], [5.9, '0:05'], [65, '1:05'], [3725, '1:02:05'], [NaN, '–:––'], [-1, '–:––'], [Infinity, '–:––']])(
    'formatTime(%p) → %s',
    async (seconds, expected) => {
      const { formatTime } = await import(LISTEN);
      expect(formatTime(seconds)).toBe(expected);
    },
  );

  it('formats rates like the prototype', async () => {
    const { formatRate, LISTEN_RATES } = await import(LISTEN);
    expect(LISTEN_RATES.map(formatRate)).toEqual(['1.0x', '1.25x', '1.5x', '2.0x', '0.75x']);
  });
});

describe('availability', () => {
  it('renders Listen at its order on article templates with audio', async () => {
    const { trigger } = await setup();
    expect(trigger()).toHaveAccessibleName('Listen');
    expect(value('.bottom-bar audio')).toBeNull();
  });

  it.each([
    ['no audio metadata', { 'listen-audio': '' }, '/research/paper'],
    ['placeholder audio', { 'listen-audio': 'TBD' }, '/research/paper'],
    ['relative audio', { 'listen-audio': 'media/a.mp3' }, '/research/paper'],
    ['insecure audio', { 'listen-audio': 'http://cdn.example.com/a.mp3' }, '/research/paper'],
    ['script url', { 'listen-audio': `${'java'}script:alert(1)` }, '/research/paper'],
    ['a non-article template', {}, '/field-notes/note'],
  ])('hides Listen with %s', async (_, meta, path) => {
    const { trigger } = await setup({ meta, path });
    expect(trigger()).toBeNull();
  });

  it('falls back to `audio` metadata and is idempotent', async () => {
    const { listen, unregister } = await setup({ meta: { 'listen-audio': '', audio: '/media/a.mp3' } });
    expect(value('[data-bottom-bar-action="listen"]')).not.toBeNull();
    expect(listen.default()).toBe(unregister);
    unregister();
    expect(value('[data-bottom-bar-action="listen"]')).toBeNull();
  });
});

describe('player', () => {
  it('expands inside the bar, focuses Play and never autoplays', async () => {
    const ctx = await setup();
    const { audio, play, seek } = await open(ctx);
    const region = value('.bottom-bar__bar > .bottom-bar__expansion');
    expect(region).toHaveAttribute('id', 'listen-player');
    expect(region).toHaveAccessibleName('Article audio player');
    expect(region).toContainElement(audio);
    expect(document.querySelectorAll('.bottom-bar__bar')).toHaveLength(1);
    expect(ctx.trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(ctx.trigger()).toHaveAttribute('aria-controls', 'listen-player');
    expect(audio.getAttribute('src')).toBe(AUDIO);
    expect(audio.preload).toBe('metadata');
    expect(proto.play).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(play);
    expect(play).toHaveAccessibleName('Play article audio');
    expect(seek).toBeDisabled();
  });

  it('swaps the play label and holds the bar only while playing', async () => {
    const ctx = await setup();
    const { audio, play, state } = await open(ctx);
    expect(activeHolds()).toEqual([]);
    play.click();
    expect(proto.play).toHaveBeenCalledTimes(1);
    expect(play).toHaveAccessibleName('Pause article audio');
    expect(value('.listen')).toHaveClass('listen--playing');
    expect(activeHolds()).toEqual(['audio']);
    audio.dispatchEvent(new Event('timeupdate'));
    expect(holds).toHaveLength(1);

    play.click();
    expect(proto.pause).toHaveBeenCalled();
    expect(play).toHaveAccessibleName('Play article audio');
    expect(activeHolds()).toEqual([]);

    play.click();
    expect(activeHolds()).toEqual(['audio']);
    state.paused = true;
    state.ended = true;
    audio.dispatchEvent(new Event('ended'));
    expect(play).toHaveAccessibleName('Play article audio');
    expect(activeHolds()).toEqual([]);

    play.click();
    expect(activeHolds()).toEqual(['audio']);
    // Another feature taking the expansion slot closes the player: playback stops, hold released.
    ctx.bar.expandBottomBar({ label: 'Other', owner: 'other', content: (b) => { b.textContent = 'x'; } });
    expect(audio.paused).toBe(true);
    expect(activeHolds()).toEqual([]);
    expect(ctx.trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows Pause and holds the bar only once a slow source is actually playing', async () => {
    const ctx = await setup();
    const { audio, play, state } = await open(ctx);
    state.slow = true;
    play.click();
    expect(proto.play).toHaveBeenCalledTimes(1);
    expect(play).toHaveAccessibleName('Cancel loading article audio');
    expect(value('.listen')).toHaveClass('listen--loading');
    expect(value('.listen')).not.toHaveClass('listen--playing');
    expect(activeHolds()).toEqual([]);
    audio.dispatchEvent(new Event('timeupdate'));
    expect(activeHolds()).toEqual([]);

    // Cancelling while it loads stops the request and returns to Play.
    play.click();
    expect(proto.pause).toHaveBeenCalledTimes(1);
    expect(play).toHaveAccessibleName('Play article audio');
    expect(value('.listen')).not.toHaveClass('listen--loading');

    play.click();
    audio.dispatchEvent(new Event('playing'));
    expect(play).toHaveAccessibleName('Pause article audio');
    expect(value('.listen')).toHaveClass('listen--playing');
    expect(activeHolds()).toEqual(['audio']);
  });

  it('ignores a stale queued pause or ended event after a newer play request', async () => {
    const ctx = await setup();
    const { audio, play, state } = await open(ctx);
    state.slow = true;
    // Real media elements queue `pause` as a task instead of firing it synchronously.
    proto.pause.mockImplementationOnce(function queuedPause() {
      mediaState(this).paused = true;
      setTimeout(() => this.dispatchEvent(new Event('pause')), 0);
    });
    play.click();
    play.click();
    expect(play).toHaveAccessibleName('Play article audio');
    play.click();
    expect(play).toHaveAccessibleName('Cancel loading article audio');
    await flush();
    expect(play).toHaveAccessibleName('Cancel loading article audio');
    expect(value('.listen')).toHaveClass('listen--loading');

    audio.dispatchEvent(new Event('playing'));
    expect(play).toHaveAccessibleName('Pause article audio');
    audio.dispatchEvent(new Event('ended'));
    expect(play).toHaveAccessibleName('Pause article audio');
    expect(activeHolds()).toEqual(['audio']);
  });

  it.each([
    ['pointercancel on the window', () => window.dispatchEvent(new Event('pointercancel'))],
    ['pointerup outside the slider', () => document.body.dispatchEvent(new Event('pointerup', { bubbles: true }))],
  ])('ends a scrubber drag on %s and resyncs', async (_, end) => {
    const ctx = await setup();
    const { audio, seek } = await open(ctx);
    setDuration(audio, 100);
    seek.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    audio.currentTime = 30;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(seek.value).toBe('0');
    end();
    expect(seek.value).toBe('30');
    audio.currentTime = 40;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(seek.value).toBe('40');
  });

  it('seeks by keyboard with an m:ss of m:ss value', async () => {
    const ctx = await setup();
    const { audio, seek, time } = await open(ctx);
    setDuration(audio, 125);
    expect(seek).not.toBeDisabled();
    expect(seek).toHaveAttribute('aria-valuetext', '0:00 of 2:05');
    expect(time).toHaveTextContent('0:00 / 2:05');
    key(seek, 'ArrowRight');
    expect(audio.currentTime).toBe(5);
    key(seek, 'PageUp');
    expect(audio.currentTime).toBe(20);
    key(seek, 'ArrowLeft');
    expect(audio.currentTime).toBe(15);
    expect(seek).toHaveAttribute('aria-valuetext', '0:15 of 2:05');
    key(seek, 'End');
    expect(audio.currentTime).toBe(125);
    key(seek, 'PageDown');
    expect(audio.currentTime).toBe(110);
    key(seek, 'Home');
    expect(audio.currentTime).toBe(0);
    seek.value = '60';
    seek.dispatchEvent(new Event('input', { bubbles: true }));
    expect(audio.currentTime).toBe(60);
    expect(value('.listen').style.getPropertyValue('--listen-progress')).toBe('48.00%');
  });

  it('cycles speed and announces it', async () => {
    const ctx = await setup();
    const { audio, rate } = await open(ctx);
    expect(rate).toHaveAccessibleName('Speed 1.0x');
    rate.click();
    expect(audio.playbackRate).toBe(1.25);
    expect(rate).toHaveTextContent('1.25x');
    expect(value('.listen__announcer')).toHaveTextContent('Speed 1.25x');
    ['1.5x', '2.0x', '0.75x', '1.0x'].forEach((label) => {
      rate.click();
      expect(rate).toHaveAccessibleName(`Speed ${label}`);
    });
  });

  it('shows a recoverable error and no playing state when the file fails', async () => {
    const ctx = await setup();
    const {
      audio, play, state, message, retry,
    } = await open(ctx);
    expect(message).toHaveAttribute('role', 'status');
    expect(message).toBeEmptyDOMElement();
    play.click();
    state.error = { code: 4 };
    state.paused = true;
    audio.dispatchEvent(new Event('error'));
    expect(message).toHaveTextContent('Audio isn’t available right now.');
    expect(retry).toBeVisible();
    expect(play).toHaveAccessibleName('Play article audio');
    expect(value('.listen')).not.toHaveClass('listen--playing');

    retry.focus();
    retry.click();
    expect(proto.load).toHaveBeenCalledTimes(1);
    expect(message).toBeEmptyDOMElement();
    expect(retry).not.toBeVisible();
    expect(document.activeElement).toBe(play);
    expect(play).toHaveAccessibleName('Pause article audio');
  });

  it('treats a rejected play() as an error but a blocked one as paused', async () => {
    const ctx = await setup();
    const { play, state, message } = await open(ctx);
    state.playResult = Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    play.click();
    await flush();
    expect(message).toBeEmptyDOMElement();
    expect(play).toHaveAccessibleName('Play article audio');
    state.playResult = Promise.reject(Object.assign(new Error('bad'), { name: 'NotSupportedError' }));
    play.click();
    await flush();
    expect(message).toHaveTextContent('Audio isn’t available right now.');
  });

  it.each([
    ['Close', (p) => p.close.click()],
    ['Escape', (p) => key(p.seek, 'Escape')],
    ['Listen again', (p, ctx) => { ctx.trigger().click(); }],
  ])('%s pauses, closes and returns focus to Listen', async (_, act) => {
    const ctx = await setup();
    const player = await open(ctx);
    player.play.click();
    player.seek.focus();
    act(player, ctx);
    expect(player.audio.paused).toBe(true);
    expect(activeHolds()).toEqual([]);
    expect(value('.bottom-bar__expansion')).toBeNull();
    expect(ctx.root).not.toHaveClass('bottom-bar--expanded');
    expect(ctx.trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(ctx.trigger()).not.toHaveAttribute('aria-controls');
    expect(document.activeElement).toBe(ctx.trigger());
  });

  it('keeps position and speed across close and reopen', async () => {
    const ctx = await setup();
    const first = await open(ctx);
    setDuration(first.audio, 100);
    key(first.seek, 'PageUp');
    first.rate.click();
    first.close.click();
    const second = await open(ctx);
    expect(second.audio).toBe(first.audio);
    expect(second.seek).toHaveAttribute('aria-valuetext', '0:15 of 1:40');
    expect(second.rate).toHaveTextContent('1.25x');
  });

  it('drops the cached audio on unregister so a re-init uses the new source', async () => {
    const ctx = await setup();
    const first = await open(ctx);
    setDuration(first.audio, 100);
    key(first.seek, 'PageUp');
    first.play.click();
    ctx.unregister();
    expect(first.audio.paused).toBe(true);
    expect(first.audio).not.toHaveAttribute('src');
    expect(first.audio.isConnected).toBe(false);
    expect(value('[data-bottom-bar-action="listen"]')).toBeNull();

    setMeta({ ...ARTICLE, 'listen-audio': '/media/other.mp3' });
    ctx.listen.default();
    const second = await open(ctx);
    expect(second.audio).not.toBe(first.audio);
    expect(second.audio.getAttribute('src')).toBe(new URL('/media/other.mp3', window.location.href).href);
    expect(second.seek).toHaveAttribute('aria-valuetext', '0:00 of –:––');
    ctx.listen.default()();
    setMeta({ ...ARTICLE, 'listen-audio': '' });
    ctx.listen.default();
    expect(ctx.trigger()).toBeNull();
  });

  it('ignores a stale unregister callback after re-init', async () => {
    const ctx = await setup();
    const stale = ctx.unregister;
    stale();
    setMeta({ ...ARTICLE, 'listen-audio': '/media/new.mp3' });
    const current = ctx.listen.default();
    expect(current).not.toBe(stale);
    const player = await open(ctx);
    player.play.click();

    stale();
    stale();
    expect(ctx.trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(value('#listen-player')).toContainElement(player.audio);
    expect(player.audio.getAttribute('src')).toBe(new URL('/media/new.mp3', window.location.href).href);
    expect(player.audio.paused).toBe(false);
    expect(activeHolds()).toEqual(['audio']);
    expect(ctx.listen.default()).toBe(current);

    current();
    current();
    expect(ctx.trigger()).toBeNull();
    expect(activeHolds()).toEqual([]);
  });

  it('pauses on pagehide', async () => {
    const ctx = await setup();
    const { play, audio } = await open(ctx);
    play.click();
    window.dispatchEvent(new Event('pagehide'));
    expect(audio.paused).toBe(true);
    expect(activeHolds()).toEqual([]);
    expect(value('.bottom-bar__expansion')).toBeNull();
  });

  it('links to an in-page transcript only when it exists', async () => {
    let ctx = await setup({ meta: { 'listen-transcript': '#transcript' }, body: '<section id="transcript">Text</section>' });
    await open(ctx);
    expect(value('.listen__transcript')).toHaveAttribute('href', '#transcript');
    ctx.unregister();
    ctx = await setup({ meta: { 'listen-transcript': '#missing' } });
    await open(ctx);
    expect(value('.listen__transcript')).toBeNull();
    ctx.unregister();
  });
});
