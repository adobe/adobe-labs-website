import { waitFor, within } from '@testing-library/dom';
import { getMetadata } from '../../scripts/aem.js';
import { trackInteraction } from '../../scripts/utils/utils.js';
import decorate from './poll.js';

jest.mock('../../scripts/aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

jest.mock('../../scripts/utils/utils.js', () => ({
  trackInteraction: jest.fn(),
}));

const ENDPOINT = 'https://example.com/poll';

function createBlock({ endpoint = ENDPOINT, choices = ['Creative tools', 'New research', 'AI experiments'], extra = '' } = {}) {
  const block = document.createElement('div');
  block.className = 'poll';
  const list = choices.map((choice) => `<li>${choice}</li>`).join('');
  block.innerHTML = `
    <div><div>Question</div><div><h3 id="which-topic">Which topic would you explore next?</h3></div></div>
    <div><div>Choices</div><div><ul>${list}</ul></div></div>
    ${endpoint ? `<div><div>Endpoint</div><div><a href="${endpoint}">${endpoint}</a></div></div>` : ''}
    ${extra}
  `;
  document.body.append(block);
  return block;
}

function respond(ok, body = {}) {
  window.fetch = jest.fn(async () => ({ ok, json: async () => body }));
}

beforeEach(() => {
  jest.clearAllMocks();
  getMetadata.mockReturnValue('');
  respond(true);
});

afterEach(() => {
  document.body.innerHTML = '';
  delete window.fetch;
});

describe('poll block', () => {
  it('builds a labelled radio group from the authored choices', () => {
    const block = createBlock();
    decorate(block);

    const group = within(block).getByRole('group', { name: 'Which topic would you explore next? Choose one' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.value)).toEqual(['Creative tools', 'New research', 'AI experiments']);
    expect(radios.every((radio) => radio.name === radios[0].name)).toBe(true);
    expect(within(block).getByRole('button', { name: 'Submit response' })).toBeEnabled();
    expect(block.querySelector('form')).toHaveAttribute('aria-labelledby', 'which-topic');
  });

  it('allows only one choice at a time', () => {
    const block = createBlock();
    decorate(block);
    const [first, second] = within(block).getAllByRole('radio');

    first.click();
    second.click();

    expect(first).not.toBeChecked();
    expect(second).toBeChecked();
  });

  it('hides the block without a question or at least two choices', () => {
    const block = createBlock({ choices: ['Only one'] });
    decorate(block);
    expect(block.hidden).toBe(true);
  });

  it('reads single-cell rows, de-duplicates choices and applies copy overrides', () => {
    const block = document.createElement('div');
    block.innerHTML = `
      <div><div>Pick a format</div></div>
      <div><div><p>Video</p><p>Article</p><p>video</p></div></div>
      <div><div>Submit</div><div>Send</div></div>
      <div><div>Note</div><div>No results are shown.</div></div>
    `;
    getMetadata.mockReturnValue(ENDPOINT);
    decorate(block);

    expect(within(block).getAllByRole('radio').map((radio) => radio.value)).toEqual(['Video', 'Article']);
    expect(within(block).getByRole('button', { name: 'Send' })).toBeEnabled();
    expect(within(block).getByText('No results are shown.')).toHaveClass('poll__note');
  });

  it('disables the poll honestly when no endpoint is configured', () => {
    const block = createBlock({ endpoint: '' });
    decorate(block);

    expect(block).toHaveClass('poll--unavailable');
    expect(within(block).getByRole('button', { name: 'Submit response' })).toBeDisabled();
    within(block).getAllByRole('radio').forEach((radio) => expect(radio).toBeDisabled());
    expect(within(block).getByText('This poll isn’t accepting responses right now.')).toBeInTheDocument();
    expect(window.fetch).not.toHaveBeenCalled();
  });

  it('stays off when the block endpoint is Off, even with page metadata', () => {
    getMetadata.mockReturnValue(ENDPOINT);
    const block = createBlock({ endpoint: '', extra: '<div><div>Endpoint</div><div>Off</div></div>' });
    decorate(block);

    expect(block).toHaveClass('poll--unavailable');
    expect(within(block).getByRole('button', { name: 'Submit response' })).toBeDisabled();
  });

  it('uses the poll-endpoint page metadata when the block has none', async () => {
    getMetadata.mockReturnValue(ENDPOINT);
    const block = createBlock({ endpoint: '' });
    decorate(block);

    within(block).getAllByRole('radio')[1].click();
    within(block).getByRole('button', { name: 'Submit response' }).click();

    await waitFor(() => expect(window.fetch).toHaveBeenCalledTimes(1));
    expect(getMetadata).toHaveBeenCalledWith('poll-endpoint');
    expect(window.fetch.mock.calls[0][0]).toBe(ENDPOINT);
  });

  it('shows an actionable message when submitted without a choice', () => {
    const block = createBlock();
    decorate(block);

    within(block).getByRole('button', { name: 'Submit response' }).click();

    const group = within(block).getByRole('group');
    expect(within(block).getByRole('status')).toHaveTextContent('Choose a response before submitting.');
    expect(group).toHaveAccessibleDescription('Choose a response before submitting.');
    expect(document.activeElement).toBe(within(block).getAllByRole('radio')[0]);
    expect(window.fetch).not.toHaveBeenCalled();

    within(block).getAllByRole('radio')[2].click();
    expect(within(block).getByRole('status')).toHaveTextContent('');
    expect(group).not.toHaveAttribute('aria-describedby');
  });

  it('confirms only after an OK response and posts the choice without personal data', async () => {
    const block = createBlock({ extra: '<div><div>ID</div><div>Next topic</div></div>' });
    decorate(block);

    within(block).getByRole('radio', { name: 'New research' }).click();
    within(block).getByRole('button', { name: 'Submit response' }).click();

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Thanks for sharing your response.'));
    const [, options] = window.fetch.mock.calls[0];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ pollId: 'next-topic', choice: 'New research', page: '/' });
    expect(block).toHaveClass('poll--submitted');
    expect(block).not.toHaveClass('poll--has-results');
    expect(block.querySelector('.poll__result')).toBeNull();
    expect(within(block).getByRole('radio', { name: 'New research' })).toBeDisabled();
    expect(document.activeElement).toBe(within(block).getByRole('status'));
    expect(trackInteraction).toHaveBeenCalledWith('poll-response', window.location.href);
  });

  it('keeps the choice and offers a retry when the service fails', async () => {
    respond(false);
    const block = createBlock();
    decorate(block);
    const choice = within(block).getByRole('radio', { name: 'AI experiments' });
    const submit = within(block).getByRole('button', { name: 'Submit response' });

    choice.click();
    submit.click();

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Your response wasn’t sent.'));
    expect(choice).toBeChecked();
    expect(choice).toBeEnabled();
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(block).not.toHaveClass('poll--submitted');
    expect(trackInteraction).not.toHaveBeenCalled();

    respond(true);
    submit.click();
    await waitFor(() => expect(block).toHaveClass('poll--submitted'));
  });

  it('treats a network failure as a recoverable error', async () => {
    window.fetch = jest.fn(async () => { throw new TypeError('offline'); });
    const block = createBlock();
    decorate(block);

    within(block).getAllByRole('radio')[0].click();
    within(block).getByRole('button', { name: 'Submit response' }).click();

    await waitFor(() => expect(within(block).getByRole('status')).toHaveTextContent('Your response wasn’t sent.'));
    expect(within(block).getAllByRole('radio')[0]).toBeChecked();
  });

  it('ignores repeat submits while a response is in flight', async () => {
    let resolve;
    window.fetch = jest.fn(() => new Promise((done) => { resolve = done; }));
    const block = createBlock();
    decorate(block);
    const submit = within(block).getByRole('button', { name: 'Submit response' });

    within(block).getAllByRole('radio')[0].click();
    submit.click();
    submit.click();

    expect(window.fetch).toHaveBeenCalledTimes(1);
    expect(submit).toHaveAttribute('aria-busy', 'true');
    resolve({ ok: true, json: async () => ({}) });
    await waitFor(() => expect(block).toHaveClass('poll--submitted'));
  });

  it('shows results only for choices the service returns', async () => {
    respond(true, { results: [{ choice: 'Creative tools', count: 1 }, { choice: 'New research', count: 3 }] });
    const block = createBlock();
    decorate(block);

    within(block).getByRole('radio', { name: 'New research' }).click();
    within(block).getByRole('button', { name: 'Submit response' }).click();

    await waitFor(() => expect(block).toHaveClass('poll--has-results'));
    const [creative, research, ai] = block.querySelectorAll('.poll__choice');
    expect(creative.querySelector('.poll__result')).toHaveTextContent('25% of responses');
    expect(research.querySelector('.poll__result')).toHaveTextContent('75% of responses');
    expect(research.style.getPropertyValue('--poll-percent')).toBe('75');
    expect(ai.querySelector('.poll__result')).toBeNull();
  });

  it('shows no results when the service returns malformed results', async () => {
    respond(true, { results: [{ choice: 'Creative tools', percent: 140 }] });
    const block = createBlock();
    decorate(block);

    within(block).getAllByRole('radio')[0].click();
    within(block).getByRole('button', { name: 'Submit response' }).click();

    await waitFor(() => expect(block).toHaveClass('poll--submitted'));
    expect(block).not.toHaveClass('poll--has-results');
    expect(block.querySelector('.poll__result')).toBeNull();
  });
});
