import {
  resolveListenUrl,
  getListenAudioUrl,
  getListenTranscriptUrl,
} from './listen.js';

const SITE = new URL('https://labs.adobe.com/research/paper');

function setMeta(meta) {
  document.head.innerHTML = '';
  Object.entries(meta).forEach(([name, content]) => {
    const tag = document.createElement('meta');
    tag.name = name;
    tag.content = content;
    document.head.append(tag);
  });
}

describe('resolveListenUrl', () => {
  it.each([
    ['https://cdn.example.com/a.mp3', 'https://cdn.example.com/a.mp3'],
    ['  HTTPS://cdn.example.com/a.mp3?v=2 ', 'https://cdn.example.com/a.mp3?v=2'],
    ['/media/narration.mp3', 'https://labs.adobe.com/media/narration.mp3'],
    ['http://localhost:3000/media/a.mp3', 'http://localhost:3000/media/a.mp3'],
    ['http://127.0.0.1/a.mp3', 'http://127.0.0.1/a.mp3'],
  ])('accepts %s', (value, expected) => {
    expect(resolveListenUrl(value, SITE)).toBe(expected);
  });

  it.each([
    '', 'off', 'TBD', 'none', 'media/a.mp3', './a.mp3', 'a.mp3',
    '//evil.example/a.mp3', '/\\evil.example/a.mp3', '/',
    'http://cdn.example.com/a.mp3', 'http://localhost.evil.example/a.mp3',
    `${'java'}script:alert(1)`, 'data:audio/mp3;base64,AAAA', 'ftp://x.example/a.mp3',
    'https://user:pass@cdn.example.com/a.mp3', 'https://cdn.example.com/',
    'https://cdn.example.com/a b.mp3', 'https://',
  ])('rejects %p', (value) => {
    expect(resolveListenUrl(value, SITE)).toBe('');
  });

  it('rewrites a DA media link for this site to a path on the page origin', () => {
    expect(resolveListenUrl('https://content.da.live/adobe/adobe-labs-website/media/a.mp3', SITE))
      .toBe('https://labs.adobe.com/media/a.mp3');
    expect(resolveListenUrl('https://da.live/#/adobe/adobe-labs-website/media/a.mp3?v=1', SITE))
      .toBe('https://labs.adobe.com/media/a.mp3?v=1');
    expect(resolveListenUrl('https://content.da.live/someone-else/site/a.mp3', SITE)).toBe('');
  });

  it.each([
    'https://user:pass@content.da.live/adobe/adobe-labs-website/media/a.mp3',
    'https://user@da.live/#/adobe/adobe-labs-website/media/a.mp3',
    'https://content.da.live/adobe/adobe-labs-website//evil.example/a.mp3',
    'https://content.da.live/adobe/adobe-labs-website/%2F%2Fevil.example/a.mp3',
    'https://da.live/#/adobe/adobe-labs-website//evil.example/a.mp3',
    'https://da.live/#/adobe/adobe-labs-website/%5Cevil.example/a.mp3',
    'http://content.da.live/adobe/adobe-labs-website/media/a.mp3',
  ])('rejects DA link %s before or after the rewrite', (value) => {
    expect(resolveListenUrl(value, SITE)).toBe('');
  });
});

describe('metadata', () => {
  it('prefers listen-audio, falls back to audio, and an explicit off wins', () => {
    setMeta({ 'listen-audio': '/media/a.mp3', audio: '/media/b.mp3' });
    expect(getListenAudioUrl()).toMatch(/\/media\/a\.mp3$/);
    setMeta({ audio: '/media/b.mp3' });
    expect(getListenAudioUrl()).toMatch(/\/media\/b\.mp3$/);
    setMeta({ 'listen-audio': 'off', audio: '/media/b.mp3' });
    expect(getListenAudioUrl()).toBe('');
    setMeta({});
    expect(getListenAudioUrl()).toBe('');
  });

  it('accepts an in-page transcript only when the target exists', () => {
    document.body.innerHTML = '<section id="transcript"></section>';
    setMeta({ 'listen-transcript': '#transcript' });
    expect(getListenTranscriptUrl()).toBe('#transcript');
    setMeta({ 'listen-transcript': '#nope' });
    expect(getListenTranscriptUrl()).toBe('');
    setMeta({ 'listen-transcript': '#%E0%A4%A' });
    expect(getListenTranscriptUrl()).toBe('');
    setMeta({ 'listen-transcript': 'https://example.com/t.html' });
    expect(getListenTranscriptUrl()).toBe('https://example.com/t.html');
    setMeta({ 'listen-transcript': 'TBD' });
    expect(getListenTranscriptUrl()).toBe('');
  });
});
