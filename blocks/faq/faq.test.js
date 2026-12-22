import { within } from '@testing-library/dom';
import { readFileSync } from 'fs';
import path from 'path';
import decorate, { searchWords, searchTerms } from './faq.js';
import { getMetadata } from '../../scripts/aem.js';

jest.mock('../../scripts/aem.js', () => ({
  getMetadata: jest.fn(() => ''),
  toClassName: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    : ''),
}));

const ENDPOINT = 'https://example.com/faq-question';

function buildBlock(rows) {
  const wrapper = document.createElement('div');
  wrapper.className = 'faq-wrapper';
  const block = document.createElement('div');
  block.className = 'faq block';
  block.innerHTML = rows.map((cells) => `<div>${cells.map((c) => `<div>${c}</div>`).join('')}</div>`).join('');
  wrapper.append(block);
  document.body.append(wrapper);
  return block;
}

const QA = [
  ['Do I need to sign in?', '<p>You can read this page without signing in.</p>'],
  ['How do I share feedback?', '<p>Use Comment in the bar at the bottom of the page.</p>'],
  ['How do I cite it?', '<p>Select Share, then open <a href="#cite">Cite this article</a>.</p>'],
];

function type(input, value) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.head.querySelectorAll('script[data-faq-schema]').forEach((script) => script.remove());
  getMetadata.mockReturnValue('');
  global.fetch = jest.fn();
});

describe('faq decoration', () => {
  it('builds a disclosure per authored question with a plus icon', () => {
    const block = buildBlock(QA);
    decorate(block);
    const items = block.querySelectorAll('details.faq__item');
    expect(items).toHaveLength(3);
    expect(items[0].querySelector('summary')).toHaveTextContent('Do I need to sign in?');
    expect(items[0].querySelector('summary svg')).toHaveAttribute('aria-hidden', 'true');
    expect(items[2].querySelector('.faq__answer a')).toHaveAttribute('href', '#cite');
    expect(within(block).getByRole('searchbox', { name: 'Search the FAQ' })).toBeInTheDocument();
  });

  it('emits FAQPage structured data from authored questions and plain-text answers', () => {
    const block = buildBlock([
      ['What is Labs?', '<p>Research &amp; experimentation.</p>'],
      ['Can I ask?', '<p>Only <strong>approved</strong> questions are sent.</p>'],
    ]);
    decorate(block);

    const script = document.head.querySelector('script[data-faq-schema]');
    const schema = JSON.parse(script.textContent);
    expect(script).toHaveAttribute('type', 'application/ld+json');
    expect(schema['@type']).toBe('FAQPage');
    expect(schema.mainEntity).toEqual([
      {
        '@type': 'Question',
        name: 'What is Labs?',
        acceptedAnswer: { '@type': 'Answer', text: 'Research & experimentation.' },
      },
      {
        '@type': 'Question',
        name: 'Can I ask?',
        acceptedAnswer: { '@type': 'Answer', text: 'Only approved questions are sent.' },
      },
    ]);
  });

  it('keeps an authored heading row and skips rows missing a question or answer', () => {
    const block = buildBlock([['<h2>FAQ</h2>'], ...QA, ['', '<p>Orphan</p>'], ['No answer?']]);
    decorate(block);
    expect(block.querySelector('.faq__heading h2')).toHaveTextContent('FAQ');
    expect(block.querySelectorAll('.faq__item')).toHaveLength(3);
  });

  it('removes the block when no Q&A is authored', () => {
    const block = buildBlock([['<h2>FAQ</h2>']]);
    decorate(block);
    expect(document.querySelector('.faq-wrapper')).toBeNull();
  });

  it('does not offer Ask the Labs team without an endpoint', () => {
    const block = buildBlock(QA);
    decorate(block);
    type(block.querySelector('input'), 'printable worksheet');
    expect(within(block).getByRole('status')).toHaveTextContent('No answer matches your search.');
    expect(within(block).queryByRole('button', { name: 'Ask the Labs team' })).toBeNull();
  });
});

describe('faq search', () => {
  it('ignores short words and stop words', () => {
    expect(searchWords('How do I cite it?')).toEqual(['cite']);
  });

  it('falls back to the trimmed query when every word is short', () => {
    expect(searchTerms('  AI ')).toEqual(['ai']);
    expect(searchTerms('   ')).toEqual([]);
  });

  it('filters on a short query such as "AI" instead of ignoring it', () => {
    const block = buildBlock([...QA, ['What does AI mean here?', '<p>Generative models.</p>']]);
    decorate(block);
    type(block.querySelector('input'), 'AI');
    const visible = [...block.querySelectorAll('.faq__item:not([hidden])')];
    expect(visible).toHaveLength(1);
    expect(visible[0].querySelector('mark')).toHaveTextContent('AI');
    expect(block.querySelector('.faq__status')).toHaveTextContent('1 of 4 questions match.');
    type(block.querySelector('input'), 'zz');
    expect(block.querySelector('.faq__status')).toHaveTextContent('No answer matches your search.');
  });

  it('never hides the live regions with display:none', () => {
    const css = readFileSync(path.resolve(__dirname, 'faq.css'), 'utf8');
    expect(css).not.toMatch(/:empty\s*\{\s*display:\s*none/);
  });

  it('filters, highlights, opens the first match and announces the count without moving focus', () => {
    const block = buildBlock(QA);
    decorate(block);
    const input = block.querySelector('input');
    input.focus();
    type(input, 'feedback');
    const items = [...block.querySelectorAll('.faq__item')];
    expect(items.map((d) => d.hidden)).toEqual([true, false, true]);
    expect(items[1].open).toBe(true);
    expect(items[1].querySelector('mark')).toHaveTextContent('feedback');
    expect(block.querySelector('.faq__status')).toHaveTextContent('1 of 3 questions match.');
    expect(document.activeElement).toBe(input);
  });

  it('matches answer text and restores everything when cleared', () => {
    const block = buildBlock(QA);
    decorate(block);
    const input = block.querySelector('input');
    type(input, 'article');
    expect([...block.querySelectorAll('.faq__item')].filter((d) => !d.hidden)).toHaveLength(1);
    expect(block.querySelector('.faq__answer a mark')).toHaveTextContent('article');
    type(input, '');
    expect(block.querySelectorAll('.faq__item:not([hidden])')).toHaveLength(3);
    expect(block.querySelector('mark')).toBeNull();
    expect(block.querySelector('.faq__status')).toBeEmptyDOMElement();
  });
});

describe('faq question submission', () => {
  it('stays unavailable even when an endpoint is configured', () => {
    getMetadata.mockReturnValue(ENDPOINT);
    const block = buildBlock([...QA, ['Question endpoint', ENDPOINT]]);
    decorate(block);
    type(block.querySelector('input'), 'printable worksheet');
    expect(block.querySelector('.faq__status')).toHaveTextContent('No answer matches your search.');
    expect(within(block).queryByRole('button', { name: 'Ask the Labs team' })).toBeNull();
    expect(block.querySelector('dialog')).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
