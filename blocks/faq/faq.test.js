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

function jsonResponse(body = { ok: true }, init = {}) {
  return {
    ok: true,
    redirected: false,
    type: 'cors',
    headers: { get: () => 'application/json; charset=utf-8' },
    json: async () => body,
    ...init,
  };
}

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  document.body.innerHTML = '';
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

describe('faq ask the Labs team', () => {
  function setup() {
    const block = buildBlock([...QA, ['Question endpoint', ENDPOINT]]);
    decorate(block);
    const input = block.querySelector('input');
    type(input, 'Printable worksheet?');
    const ask = within(block).getByRole('button', { name: 'Ask the Labs team' });
    return {
      block, input, ask, dialog: block.querySelector('dialog'),
    };
  }

  it('shows one no-match message with the button, and hides the panel when matches return', () => {
    const { block, input, ask } = setup();
    expect(block.querySelector('.faq__list').hidden).toBe(true);
    expect(block.querySelector('.faq__result')).toHaveClass('faq__result--empty');
    expect(ask.hidden).toBe(false);
    type(input, 'feedback');
    expect(ask.hidden).toBe(true);
    expect(block.querySelector('.faq__result')).not.toHaveClass('faq__result--empty');
  });

  it.each(['TBD', 'off', '/relative/path', 'http://example.com/q'])('treats %s as unavailable', (value) => {
    const block = buildBlock([...QA, ['Question endpoint', value]]);
    decorate(block);
    type(block.querySelector('input'), 'worksheet');
    expect(within(block).queryByRole('button', { name: 'Ask the Labs team' })).toBeNull();
  });

  it('ignores a late response from a closed session and keeps the new draft', async () => {
    const { block, ask, dialog } = setup();
    let resolveFirst;
    global.fetch.mockReturnValueOnce(new Promise((r) => { resolveFirst = r; }));
    ask.click();
    const field = within(dialog).getByLabelText('Your question');
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    expect(field.readOnly).toBe(true);
    dialog.close();
    ask.click();
    expect(field.readOnly).toBe(false);
    field.value = 'A new draft';
    resolveFirst(jsonResponse());
    await flush();
    expect(dialog.open).toBe(true);
    expect(field).toHaveValue('A new draft');
    expect(block.querySelector('.faq__confirmation')).toBeEmptyDOMElement();
  });

  it('does not POST the same question again after close/reopen while it is pending', async () => {
    const { block, ask, dialog } = setup();
    let finish;
    global.fetch.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    ask.click();
    const field = within(dialog).getByLabelText('Your question');
    field.value = 'Same question';
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    dialog.close();
    ask.click();
    field.value = '  Same question ';
    dialog.querySelector('.faq__send').click();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector('.faq__form-status')).toHaveTextContent('Sending your question.');
    expect(field.readOnly).toBe(true);
    finish(jsonResponse());
    await flush();
    expect(dialog.open).toBe(false);
    expect(block.querySelector('.faq__confirmation')).toHaveTextContent('Thanks for your question.');
    ask.click();
    field.value = 'Same question';
    global.fetch.mockResolvedValueOnce(jsonResponse());
    dialog.querySelector('.faq__send').click();
    await flush();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('disables the question while the request is pending', async () => {
    const { ask, dialog } = setup();
    let finish;
    global.fetch.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    ask.click();
    const field = within(dialog).getByLabelText('Your question');
    const send = within(dialog).getByRole('button', { name: 'Send question' });
    send.click();
    expect(field.readOnly).toBe(true);
    expect(send).toHaveAttribute('aria-disabled', 'true');
    send.click();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    finish(jsonResponse());
    await flush();
    expect(field.readOnly).toBe(false);
  });

  it('treats an HTML 200 as a failure', async () => {
    const { block, ask, dialog } = setup();
    global.fetch.mockResolvedValue(jsonResponse(null, { headers: { get: () => 'text/html' } }));
    ask.click();
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    await flush();
    expect(dialog.open).toBe(true);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Your question wasn’t sent. Try again.');
    expect(block.querySelector('.faq__confirmation')).toBeEmptyDOMElement();
  });

  it('reads the endpoint from page metadata', () => {
    getMetadata.mockImplementation((name) => (name === 'faq-question-endpoint' ? ENDPOINT : ''));
    const block = buildBlock(QA);
    decorate(block);
    type(block.querySelector('input'), 'worksheet');
    expect(within(block).getByRole('button', { name: 'Ask the Labs team' })).toBeVisible();
  });

  it('opens the dialog with the search text prefilled and editable', () => {
    const { ask, dialog } = setup();
    ask.click();
    expect(dialog.open).toBe(true);
    const field = within(dialog).getByLabelText('Your question');
    expect(field).toHaveValue('Printable worksheet?');
    expect(field).not.toHaveAttribute('readonly');
  });

  it('confirms only after the service accepts, and returns focus to the button', async () => {
    const { block, ask, dialog } = setup();
    global.fetch.mockResolvedValue(jsonResponse());
    ask.click();
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    await flush();
    expect(global.fetch).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).question).toBe('Printable worksheet?');
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(ask);
    expect(block.querySelector('.faq__confirmation')).toHaveTextContent('Thanks for your question.');
  });

  it('keeps the question editable and offers a retry on failure', async () => {
    const { block, ask, dialog } = setup();
    global.fetch.mockResolvedValue(jsonResponse({ error: 'nope' }, { ok: false, status: 500 }));
    ask.click();
    const field = within(dialog).getByLabelText('Your question');
    field.value = 'Edited question';
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    await flush();
    expect(dialog.open).toBe(true);
    expect(field).toHaveValue('Edited question');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Your question wasn’t sent. Try again.');
    expect(block.querySelector('.faq__confirmation')).toBeEmptyDOMElement();

    dialog.close();
    ask.click();
    expect(field).toHaveValue('Edited question');

    global.fetch.mockResolvedValue(jsonResponse());
    within(dialog).getByRole('button', { name: 'Try again' }).click();
    await flush();
    expect(block.querySelector('.faq__confirmation')).toHaveTextContent('Thanks for your question.');
  });

  it('treats a network error as a failure', async () => {
    const { ask, dialog } = setup();
    global.fetch.mockRejectedValue(new Error('offline'));
    ask.click();
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    await flush();
    expect(dialog.open).toBe(true);
    expect(within(dialog).getByRole('alert')).not.toBeEmptyDOMElement();
  });

  it('does not send an empty question', () => {
    const { ask, dialog } = setup();
    ask.click();
    within(dialog).getByLabelText('Your question').value = '  ';
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a question.');
  });

  it('clears the confirmation when the search changes or the dialog reopens', async () => {
    const {
      block, input, ask, dialog,
    } = setup();
    global.fetch.mockResolvedValue(jsonResponse());
    const confirmation = block.querySelector('.faq__confirmation');
    ask.click();
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    await flush();
    expect(confirmation).not.toBeEmptyDOMElement();
    ask.click();
    expect(confirmation).toBeEmptyDOMElement();
    within(dialog).getByRole('button', { name: 'Send question' }).click();
    await flush();
    type(input, 'Printable worksheets?');
    expect(confirmation).toBeEmptyDOMElement();
  });
});
