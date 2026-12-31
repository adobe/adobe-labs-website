import { waitFor, within } from '@testing-library/dom';
import { getMetadata } from '../../scripts/aem.js';
import decorate from './topic-suggest.js';
import { TOPIC_MAX_LENGTH, resolveEndpoint, submitTopic } from '../../scripts/services/topic-suggest.js';

jest.mock('../../scripts/aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

const ENDPOINT = 'https://example.com/topic-suggestions';

function response(body = { ok: true }, {
  ok = true, redirected = false, type = 'basic', contentType = 'application/json',
} = {}) {
  return {
    ok,
    redirected,
    type,
    headers: new Headers({ 'content-type': contentType }),
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
  };
}

function createBlock(rows = [['Endpoint', ENDPOINT]]) {
  const block = document.createElement('div');
  block.className = 'topic-suggest';
  block.innerHTML = rows
    .map((cells) => `<div>${cells.map((cell) => `<div>${cell}</div>`).join('')}</div>`)
    .join('');
  document.body.append(block);
  return block;
}

function submit(block, value) {
  const input = within(block).getByRole('textbox', { name: 'Suggest a topic' });
  input.value = value;
  within(block).getByRole('button', { name: 'Add' }).click();
  return input;
}

beforeEach(() => {
  document.body.innerHTML = '';
  getMetadata.mockReturnValue('');
  window.fetch = jest.fn(async () => response());
});

describe('topic-suggest block', () => {
  it('renders a labeled field and submit button from defaults', () => {
    const block = createBlock();
    decorate(block);

    const input = within(block).getByRole('textbox', { name: 'Suggest a topic' });
    expect(input).toHaveAttribute('placeholder', 'e.g. How sound designers use AI');
    expect(input).toHaveAttribute('maxlength', String(TOPIC_MAX_LENGTH));
    expect(input).toBeRequired();
    expect(within(block).getByRole('button', { name: 'Add' })).toHaveAttribute('type', 'submit');
  });

  it('applies authored copy and keeps single-cell rows as intro content', () => {
    const block = createBlock([
      ['<h2>What should we research next?</h2>'],
      ['Label', 'Suggest a research topic'],
      ['Button', 'Add suggestion'],
      ['Endpoint', `<a href="${ENDPOINT}">${ENDPOINT}</a>`],
    ]);
    decorate(block);

    expect(within(block).getByRole('heading', { name: 'What should we research next?' })).toBeInTheDocument();
    expect(within(block).getByRole('textbox', { name: 'Suggest a research topic' })).toBeInTheDocument();
    expect(within(block).getByRole('button', { name: 'Add suggestion' })).toBeInTheDocument();
  });

  it('disables the form with a note when no endpoint is configured', () => {
    const block = createBlock([['Label', 'Suggest a topic']]);
    decorate(block);

    const input = within(block).getByRole('textbox', { name: 'Suggest a topic' });
    expect(input).toBeDisabled();
    expect(within(block).getByRole('button', { name: 'Add' })).toBeDisabled();
    expect(input).toHaveAccessibleDescription('Topic suggestions aren’t available right now.');
    expect(block.dataset.state).toBe('unavailable');
  });

  it('treats a plain-http endpoint as missing', () => {
    const block = createBlock([['Endpoint', 'http://example.com/topic-suggestions']]);
    decorate(block);
    expect(within(block).getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('uses the page metadata endpoint when the block has none', async () => {
    getMetadata.mockReturnValue(ENDPOINT);
    const block = createBlock([]);
    decorate(block);

    submit(block, 'Sound design');
    await waitFor(() => expect(window.fetch).toHaveBeenCalledWith(ENDPOINT, expect.any(Object)));
    expect(getMetadata).toHaveBeenCalledWith('topic-suggest-endpoint');
  });

  it('rejects a blank topic with a linked, announced message and no request', () => {
    const block = createBlock();
    decorate(block);

    const input = submit(block, '   ');

    expect(window.fetch).not.toHaveBeenCalled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a topic before adding.');
    expect(within(block).getByRole('alert')).toHaveTextContent('Enter a topic before adding.');
    expect(input).toHaveFocus();
  });

  it('clears the validation message once the visitor types a topic', () => {
    const block = createBlock();
    decorate(block);
    const input = submit(block, '');

    input.value = 'A';
    input.dispatchEvent(new Event('input'));

    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(within(block).getByRole('alert')).toBeEmptyDOMElement();
  });

  it('rejects a topic longer than the limit', () => {
    const block = createBlock();
    decorate(block);
    const input = within(block).getByRole('textbox');
    input.removeAttribute('maxlength');

    submit(block, 'x'.repeat(TOPIC_MAX_LENGTH + 1));

    expect(window.fetch).not.toHaveBeenCalled();
    expect(input).toHaveAccessibleDescription(`Keep your topic to ${TOPIC_MAX_LENGTH} characters or fewer.`);
  });

  it('sends the trimmed topic and confirms only after an OK response', async () => {
    let resolve;
    window.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    const block = createBlock();
    const onSubmitted = jest.fn();
    block.addEventListener('topic-suggest:submitted', onSubmitted);
    decorate(block);

    const input = submit(block, '  How sound   designers use AI  ');
    const button = within(block).getByRole('button', { name: 'Add' });

    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(input).toBeEnabled();
    expect(input).toHaveAttribute('readonly');
    expect(within(block).getByRole('status')).toHaveTextContent('Sending your suggestion.');
    expect(block.querySelector('.topic-suggest__note')).not.toBeVisible();

    const [url, options] = window.fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
    expect(JSON.parse(options.body)).toEqual({ topic: 'How sound designers use AI', page: '/' });

    resolve(response());
    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks for suggesting a research topic.'));
    expect(input).toHaveValue('');
    expect(button).not.toHaveAttribute('aria-busy');
    expect(block.querySelector('.topic-suggest__note')).toHaveTextContent('Your suggestion: “How sound designers use AI”');
    expect(onSubmitted.mock.calls[0][0].detail).toEqual({ topic: 'How sound designers use AI' });
  });

  it('ignores repeat submits while a request is in flight', () => {
    window.fetch = jest.fn(() => new Promise(() => {}));
    const block = createBlock();
    decorate(block);

    submit(block, 'Sound');
    within(block).getByRole('button', { name: 'Add' }).click();

    expect(window.fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the text and shows a recoverable error when the service fails', async () => {
    window.fetch = jest.fn(async () => response({ error: 'down' }, { ok: false }));
    const block = createBlock();
    decorate(block);

    const input = submit(block, 'Sound design');

    await waitFor(() => expect(within(block).getByRole('alert')).toHaveTextContent('We couldn’t send your suggestion.'));
    expect(input).toHaveValue('Sound design');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toBeEnabled();
    expect(within(block).getByRole('status')).toBeEmptyDOMElement();
    expect(block.querySelector('.topic-suggest__note')).not.toBeVisible();

    window.fetch = jest.fn(async () => response());
    within(block).getByRole('button', { name: 'Add' }).click();
    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks for suggesting a research topic.'));
    expect(within(block).getByRole('alert')).toBeEmptyDOMElement();
  });

  it('shows the error when the network request rejects', async () => {
    window.fetch = jest.fn(async () => { throw new TypeError('offline'); });
    const block = createBlock();
    decorate(block);

    submit(block, 'Sound design');

    await waitFor(() => expect(within(block).getByRole('alert')).toHaveTextContent('We couldn’t send your suggestion.'));
  });
  it.each(['TBD', 'off', '/api/topics', 'example.com/topics'])('treats the placeholder endpoint "%s" as unavailable', (value) => {
    const block = createBlock([['Endpoint', value]]);
    decorate(block);

    expect(within(block).getByRole('textbox')).toBeDisabled();
    expect(within(block).getByRole('button', { name: 'Add' })).toBeDisabled();
    expect(block.dataset.state).toBe('unavailable');
  });

  it('keeps the alert and status regions mounted and exposed while empty', () => {
    const block = createBlock();
    decorate(block);

    const alert = within(block).getByRole('alert');
    const status = within(block).getByRole('status');
    expect(alert).toBeEmptyDOMElement();
    expect(alert).toBeVisible();
    expect(alert).not.toHaveAttribute('hidden');
    expect(status).not.toHaveAttribute('hidden');
  });

  it.each([
    ['a redirect', () => response({ ok: true }, { redirected: true })],
    ['an opaque redirect', () => response({ ok: true }, { ok: false, type: 'opaqueredirect' })],
    ['an HTML 200', () => response('<html></html>', { contentType: 'text/html' })],
    ['a JSON body with ok: false', () => response({ ok: false })],
    ['a JSON body with an error', () => response({ error: 'rejected' })],
    ['an unparseable JSON body', () => response('not json')],
  ])('announces failure and keeps the text for %s', async (_, makeResponse) => {
    window.fetch = jest.fn(async () => makeResponse());
    const block = createBlock();
    decorate(block);

    const input = submit(block, 'Sound design');

    await waitFor(() => expect(within(block).getByRole('alert')).toHaveTextContent('We couldn’t send your suggestion.'));
    expect(input).toHaveValue('Sound design');
    expect(input).toBeEnabled();
    expect(block.querySelector('.topic-suggest__note')).not.toBeVisible();
  });

  it('returns focus to the field after a submit started from inside the block', async () => {
    const block = createBlock();
    decorate(block);
    const input = within(block).getByRole('textbox');
    input.focus();

    submit(block, 'Sound design');

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks'));
    expect(input).toHaveFocus();
  });

  it('keeps focus in the field while pending', async () => {
    let resolve;
    window.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    const block = createBlock();
    decorate(block);
    const input = within(block).getByRole('textbox');
    input.focus();

    submit(block, 'Sound design');

    expect(input).toHaveFocus();
    resolve(response());
    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks'));
    expect(input).toHaveFocus();
    expect(input).not.toHaveAttribute('readonly');
  });

  it('does not pull focus back after the visitor moves it to the page body', async () => {
    let resolve;
    window.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    const block = createBlock();
    decorate(block);
    const input = within(block).getByRole('textbox');
    input.focus();

    submit(block, 'Sound design');
    input.blur();
    expect(document.activeElement).toBe(document.body);
    resolve(response());

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks'));
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when the visitor has moved elsewhere', async () => {
    let resolve;
    window.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    const outside = document.createElement('button');
    document.body.append(outside);
    const block = createBlock();
    decorate(block);

    submit(block, 'Sound design');
    outside.focus();
    resolve(response());

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks'));
    expect(outside).toHaveFocus();
  });
});

describe('topic-suggest service', () => {
  it('resolves only https endpoints, or http on localhost', () => {
    expect(resolveEndpoint(ENDPOINT)).toBe(ENDPOINT);
    expect(resolveEndpoint('http://example.com/x')).toBe('');
    expect(resolveEndpoint('http://localhost:3000/x')).toBe('http://localhost:3000/x');
    expect(resolveEndpoint('')).toBe('');
    expect(resolveEndpoint('TBD')).toBe('');
    expect(resolveEndpoint('OFF')).toBe('');
    expect(resolveEndpoint('//example.com/x')).toBe('');
  });

  it('aborts and reports failure after the timeout', async () => {
    jest.useFakeTimers();
    window.fetch = jest.fn((url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    }));

    const result = submitTopic(ENDPOINT, 'Sound', { timeout: 100 });
    jest.advanceTimersByTime(100);

    await expect(result).resolves.toBe(false);
    jest.useRealTimers();
  });
});
