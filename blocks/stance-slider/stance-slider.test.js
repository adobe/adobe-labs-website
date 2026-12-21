import {
  fireEvent, screen, waitFor, within,
} from '@testing-library/dom';
import decorate, { stanceWord } from './stance-slider.js';
import { getMetadata } from '../../scripts/aem.js';

jest.mock('../../scripts/aem.js', () => ({
  toClassName: (name) => (typeof name === 'string'
    ? name.toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    : ''),
  getMetadata: jest.fn(() => ''),
}));

const ENDPOINT = 'https://research.example.com/stance';
const STATEMENT = 'A well-written prompt is enough to get what I want from generative AI.';

/**
 * @param {Object<string, string>} fields Label to cell HTML
 * @returns {HTMLDivElement}
 */
function createBlock(fields) {
  const block = document.createElement('div');
  block.className = 'stance-slider';
  Object.entries(fields).forEach(([label, html]) => {
    const row = document.createElement('div');
    row.innerHTML = `<div>${label}</div><div>${html}</div>`;
    block.append(row);
  });
  document.body.append(block);
  return block;
}

function mockFetch(response) {
  global.fetch = jest.fn(() => (response instanceof Error
    ? Promise.reject(response)
    : Promise.resolve(response)));
}

function okResponse(body = {}) {
  return {
    ok: true,
    status: 200,
    redirected: false,
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: () => Promise.resolve(body),
  };
}

function move(range, value) {
  fireEvent.input(range, { target: { value: String(value) } });
}

describe('stance-slider block', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    jest.clearAllMocks();
    delete global.fetch;
  });

  it('maps values to words at each boundary', () => {
    expect([0, 14, 15, 39, 40, 60, 61, 85, 86, 100].map(stanceWord)).toEqual([
      'Strongly disagree', 'Strongly disagree', 'Disagree', 'Disagree',
      'Not sure', 'Not sure', 'Agree', 'Agree', 'Strongly agree', 'Strongly agree',
    ]);
  });

  it('builds a labeled slider that reads its value as words', async () => {
    const block = createBlock({ Statement: STATEMENT, Endpoint: `<a href="${ENDPOINT}">Research service</a>` });
    await decorate(block);

    const range = within(block).getByRole('slider', { name: 'How strongly do you agree?' });
    expect(range).toHaveAttribute('aria-valuetext', 'Not answered');
    expect(range).toHaveAccessibleDescription(STATEMENT);
    expect(within(block).getByText('Move the slider to choose your response')).toBeInTheDocument();
    expect(within(block).getByRole('button', { name: 'Lock in my answer' })).toBeEnabled();

    move(range, 90);
    expect(range).toHaveAttribute('aria-valuetext', 'Strongly agree');
    expect(within(block).getByText('Strongly agree', { selector: '.stance-slider__readout' })).toBeInTheDocument();
  });

  it('does not submit when the slider moves', async () => {
    mockFetch(okResponse());
    const block = createBlock({ Endpoint: ENDPOINT });
    await decorate(block);

    move(within(block).getByRole('slider'), 20);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('asks for an answer and focuses the slider when submitted untouched', async () => {
    mockFetch(okResponse());
    const block = createBlock({ Endpoint: ENDPOINT });
    await decorate(block);

    fireEvent.click(within(block).getByRole('button', { name: 'Lock in my answer' }));

    const range = within(block).getByRole('slider');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(range).toHaveAttribute('aria-invalid', 'true');
    expect(range).toHaveAccessibleDescription('Move the slider to choose your answer.');
    expect(range).toHaveFocus();

    move(range, 70);
    expect(range).not.toHaveAttribute('aria-invalid');
    expect(within(block).getByRole('status')).toHaveTextContent('');
  });

  it('confirms only after the service responds OK', async () => {
    let resolve;
    global.fetch = jest.fn(() => new Promise((r) => { resolve = r; }));
    const block = createBlock({ Statement: STATEMENT, Endpoint: ENDPOINT });
    await decorate(block);

    move(within(block).getByRole('slider'), 70);
    const button = within(block).getByRole('button', { name: 'Lock in my answer' });
    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(within(block).getByRole('slider')).toBeDisabled();
    expect(within(block).getByRole('status')).toHaveTextContent('Saving your answer…');
    fireEvent.click(button);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual(expect.objectContaining({
      statement: STATEMENT, value: 70, answer: 'Agree',
    }));

    resolve(okResponse());
    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Answer saved: Agree.'));
    expect(within(block).getByRole('button', { name: 'Update my answer' })).not.toHaveAttribute('aria-disabled');
    expect(within(block).getByRole('slider')).toBeEnabled();
    expect(block.querySelector('.stance-slider__result')).not.toBeVisible();
  });

  it.each([
    ['a non-OK status', { ok: false, status: 500, json: () => Promise.resolve({}) }],
    ['a network failure', new Error('offline')],
    ['an HTML 200 page', {
      ok: true,
      status: 200,
      redirected: false,
      headers: new Headers({ 'Content-Type': 'text/html' }),
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    }],
  ])('keeps the answer and offers a retry after %s', async (_, response) => {
    mockFetch(response);
    const block = createBlock({ Endpoint: ENDPOINT });
    await decorate(block);

    const range = within(block).getByRole('slider');
    move(range, 10);
    fireEvent.click(within(block).getByRole('button'));

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('We couldn’t save your answer.'));
    expect(range).toHaveValue('10');
    expect(range).toHaveAttribute('aria-valuetext', 'Strongly disagree');
    expect(within(block).getByRole('button', { name: 'Lock in my answer' })).not.toHaveAttribute('aria-disabled');
    expect(within(block).queryByText(/Answer saved/)).not.toBeInTheDocument();
  });

  it('shows returned results with the reader marked and the illustrative note', async () => {
    mockFetch(okResponse({ responses: [10, 30, 'x', 55, 80, 120], illustrative: true }));
    const block = createBlock({ Endpoint: ENDPOINT });
    await decorate(block);

    move(within(block).getByRole('slider'), 75);
    fireEvent.click(within(block).getByRole('button'));

    const plot = await within(block).findByRole('img');
    expect(plot).toHaveAccessibleName('Example responses are mixed. Your answer: Agree.');
    expect(plot.querySelectorAll('.stance-slider__dot')).toHaveLength(4);
    expect(within(block).getByText('Where do you stand?')).toBeInTheDocument();
    expect(within(block).getByText(/These results are illustrative/)).toBeInTheDocument();
  });

  it.each([
    ['no endpoint', {}],
    ['a placeholder endpoint', { Endpoint: 'TBD' }],
    ['an "off" endpoint', { Endpoint: 'off' }],
    ['a relative link', { Endpoint: '<a href="/stance">Stance endpoint</a>' }],
    ['a linked placeholder', { Endpoint: '<a href="TBD">TBD</a>' }],
    ['an https: placeholder', { Endpoint: 'https:placeholder' }],
  ])('is disabled with an honest note for %s', async (_, fields) => {
    const block = createBlock({ Statement: STATEMENT, ...fields });
    await decorate(block);

    expect(within(block).getByRole('slider')).toBeDisabled();
    expect(within(block).getByRole('button', { name: 'Lock in my answer' })).toBeDisabled();
    expect(within(block).getByRole('status')).toHaveTextContent('Responses aren’t being collected right now.');
  });

  it('keeps the empty live region mounted', async () => {
    const block = createBlock({ Endpoint: ENDPOINT });
    await decorate(block);

    const status = within(block).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    expect(status).toBeVisible();
  });

  it('falls back to the stance-endpoint page metadata', async () => {
    getMetadata.mockReturnValue(ENDPOINT);
    mockFetch(okResponse());
    const block = createBlock({ Heading: 'Where do you land?' });
    await decorate(block);

    move(screen.getByRole('slider', { name: 'Where do you land?' }), 50);
    fireEvent.click(within(block).getByRole('button'));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(ENDPOINT, expect.any(Object)));
    expect(getMetadata).toHaveBeenCalledWith('stance-endpoint');
  });
});
