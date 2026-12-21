import { within } from '@testing-library/dom';
import decorate, { describeShift } from './stance-shift.js';
import { submitStance } from '../../scripts/services/stance.js';

jest.mock('../../scripts/aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

jest.mock('../../scripts/services/stance.js', () => ({
  ...jest.requireActual('../../scripts/services/stance.js'),
  submitStance: jest.fn(),
}));

const { getMetadata } = jest.requireMock('../../scripts/aem.js');

const STATEMENT = 'A well-written prompt is enough to get what I want from generative AI.';

function createBlock(variant, rows = [[STATEMENT]]) {
  const block = document.createElement('div');
  block.className = ['stance-shift', variant].filter(Boolean).join(' ');
  block.innerHTML = rows
    .map((cells) => `<div>${cells.map((cell) => `<div>${cell}</div>`).join('')}</div>`)
    .join('');
  document.body.append(block);
  return block;
}

const choose = (block, name) => within(block).getByRole('button', { name }).click();
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

beforeEach(() => {
  document.body.innerHTML = '';
  window.sessionStorage.clear();
  jest.clearAllMocks();
  getMetadata.mockReturnValue('');
  window.matchMedia = jest.fn(() => ({ matches: true }));
  Element.prototype.scrollIntoView = jest.fn();
});

describe('describeShift', () => {
  it('states a held view and a moved view in words', () => {
    expect(describeShift({ before: 'Agree', after: 'Agree' })).toBe('Your view held: Agree.');
    expect(describeShift({ before: 'Agree', after: 'Disagree' })).toBe('Your view moved: Agree to Disagree.');
    expect(describeShift({ after: 'Agree' })).toBe('');
  });
});

describe('stance-shift block', () => {
  it('renders the before prompt with three unpressed choices', () => {
    const block = createBlock('before');
    decorate(block);

    expect(block).toHaveTextContent(`Before you read: ${STATEMENT}`);
    expect(block).toHaveAttribute('role', 'group');
    const buttons = within(block).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Agree', 'Not sure', 'Disagree']);
    buttons.forEach((button) => expect(button).toHaveAttribute('aria-pressed', 'false'));
  });

  it('hides an empty block so it adds no space', () => {
    const block = createBlock('before', [['']]);
    decorate(block);

    expect(block.hidden).toBe(true);
    expect(block.children).toHaveLength(0);
  });

  it('presses one choice, keeps focus, and announces it', () => {
    const block = createBlock('before');
    decorate(block);
    const agree = within(block).getByRole('button', { name: 'Agree' });
    agree.focus();
    agree.click();

    expect(agree).toHaveAttribute('aria-pressed', 'true');
    expect(document.activeElement).toBe(agree);
    expect(within(block).getByRole('status')).toHaveTextContent('Before reading: Agree.');

    choose(block, 'Not sure');
    expect(agree).toHaveAttribute('aria-pressed', 'false');
    expect(within(block).getByRole('button', { name: 'Not sure' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('stores only the chosen label in sessionStorage', () => {
    const block = createBlock('before');
    decorate(block);
    choose(block, 'Disagree');

    const store = window.sessionStorage;
    const values = Object.keys(store).map((key) => store.getItem(key));
    expect(values).toHaveLength(1);
    expect(Object.keys(JSON.parse(values[0])).sort()).toEqual(['before', 'responseId']);
    expect(JSON.parse(values[0]).before).toBe('Disagree');
  });

  it('compares a moved view and states that nothing is sent without an endpoint', () => {
    const before = createBlock('before');
    const after = createBlock('after');
    decorate(before);
    decorate(after);

    expect(after).toHaveTextContent('Nothing is sent.');
    choose(before, 'Agree');
    choose(after, 'Disagree');

    expect(within(after).getByText('Your view moved: Agree to Disagree.')).toBeInTheDocument();
    expect(submitStance).not.toHaveBeenCalled();
  });

  it('says when a view held', () => {
    const before = createBlock('before');
    const after = createBlock('after');
    decorate(before);
    decorate(after);
    choose(before, 'Not sure');
    choose(after, 'Not sure');

    expect(within(after).getByText('Your view held: Not sure.')).toBeInTheDocument();
  });

  it('restores answers from this tab on reload', () => {
    const first = createBlock('before');
    decorate(first);
    choose(first, 'Agree');
    document.body.innerHTML = '';

    const before = createBlock('before');
    const after = createBlock('after');
    decorate(before);
    decorate(after);

    expect(within(before).getByRole('button', { name: 'Agree' })).toHaveAttribute('aria-pressed', 'true');
    choose(after, 'Agree');
    expect(within(after).getByText('Your view held: Agree.')).toBeInTheDocument();
  });

  it('offers a way back when the first answer was skipped, without inventing a comparison', () => {
    const before = createBlock('before');
    const after = createBlock('after');
    decorate(before);
    decorate(after);
    choose(after, 'Agree');

    expect(after).toHaveTextContent('No answer before reading.');
    expect(after).not.toHaveTextContent('Your view');
    within(after).getByRole('link', { name: 'Go to the first question' }).click();
    expect(document.activeElement).toBe(before);

    choose(before, 'Disagree');
    expect(within(after).getByText('Your view moved: Disagree to Agree.')).toBeInTheDocument();
  });

  it('takes the statement from the before block when the after block omits it', () => {
    const before = createBlock('before');
    const after = createBlock('after', [['']]);
    decorate(before);
    decorate(after);

    expect(after.hidden).toBe(false);
    expect(after).toHaveTextContent(STATEMENT);
  });

  it('never gives an empty before block a statement from another block', () => {
    const first = createBlock('before');
    const empty = createBlock('before', [[''], ['Id', 'other']]);
    decorate(first);
    decorate(empty);

    expect(empty.hidden).toBe(true);
  });

  it('infers the variant from order when authors omit it', () => {
    const first = createBlock('');
    const second = createBlock('');
    decorate(first);
    decorate(second);

    expect(first).toHaveClass('stance-shift--before');
    expect(second).toHaveClass('stance-shift--after');
  });

  it('shows success only after the endpoint answers OK', async () => {
    submitStance.mockResolvedValue(true);
    const before = createBlock('before');
    const after = createBlock('after', [[STATEMENT], ['Endpoint', 'https://example.com/stance']]);
    decorate(before);
    decorate(after);
    expect(after).toHaveTextContent('Your response helps us understand what matters to you.');

    choose(before, 'Agree');
    choose(after, 'Disagree');
    expect(after).toHaveTextContent('Sending your response');
    await flush();

    expect(submitStance).toHaveBeenCalledWith({
      endpoint: 'https://example.com/stance',
      payload: expect.objectContaining({ before: 'Agree', after: 'Disagree' }),
    });
    expect(after).toHaveTextContent('Response sent. Thank you.');
    expect(within(after).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps answers and offers a retry when sending fails', async () => {
    submitStance.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    getMetadata.mockReturnValue('https://example.com/meta-endpoint');
    const after = createBlock('after');
    decorate(after);

    choose(after, 'Agree');
    await flush();

    expect(getMetadata).toHaveBeenCalledWith('stance-endpoint');
    expect(after).toHaveTextContent('We couldn’t send your response.');
    expect(submitStance.mock.calls[0][0].payload.before).toBeNull();
    expect(within(after).getByRole('button', { name: 'Agree' })).toHaveAttribute('aria-pressed', 'true');

    within(after).getByRole('button', { name: 'Try again' }).click();
    await flush();
    expect(submitStance).toHaveBeenCalledTimes(2);
    expect(after).toHaveTextContent('Response sent. Thank you.');
  });

  it('shows the statement above the after choices and labels the group with it', () => {
    const after = createBlock('after');
    decorate(after);

    const statement = within(after).getByText(STATEMENT);
    expect(statement).not.toHaveClass('visually-hidden');
    const group = within(after).getByRole('group');
    expect(group.getAttribute('aria-labelledby').split(' ')).toContain(statement.id);
    expect(group).toHaveAccessibleName(`Has your view changed? ${STATEMENT}`);
  });

  it('keeps empty live regions mounted', () => {
    const after = createBlock('after', [[STATEMENT], ['Endpoint', 'https://example.com/stance']]);
    decorate(after);

    const regions = within(after).getAllByRole('status');
    expect(regions).toHaveLength(2);
    regions.forEach((region) => {
      expect(region).toBeEmptyDOMElement();
      expect(region.hidden).toBe(false);
    });
  });

  it('marks the choices unavailable while a response is sending', async () => {
    let resolve;
    submitStance.mockReturnValue(new Promise((r) => { resolve = r; }));
    const before = createBlock('before');
    const after = createBlock('after', [[STATEMENT], ['Endpoint', 'https://example.com/stance']]);
    decorate(before);
    decorate(after);
    choose(after, 'Agree');

    within(before).getAllByRole('button').forEach((b) => expect(b).toHaveAttribute('aria-disabled', 'true'));
    choose(after, 'Disagree');
    choose(before, 'Disagree');
    expect(submitStance).toHaveBeenCalledTimes(1);
    expect(within(after).getByRole('button', { name: 'Agree' })).toHaveAttribute('aria-pressed', 'true');

    resolve(true);
    await flush();
    within(after).getAllByRole('button').forEach((b) => expect(b).not.toHaveAttribute('aria-disabled'));
  });

  it('resends the completed pair under the same response id when the before answer comes later', async () => {
    submitStance.mockResolvedValue(true);
    const before = createBlock('before');
    const after = createBlock('after', [[STATEMENT], ['Endpoint', 'https://example.com/stance']]);
    decorate(before);
    decorate(after);

    choose(after, 'Agree');
    await flush();
    choose(before, 'Disagree');
    await flush();

    expect(submitStance).toHaveBeenCalledTimes(2);
    const [first, second] = submitStance.mock.calls.map(([options]) => options.payload);
    expect(first).toEqual(expect.objectContaining({ before: null, after: 'Agree' }));
    expect(second).toEqual(expect.objectContaining({ before: 'Disagree', after: 'Agree' }));
    expect(first.responseId).toMatch(/^[a-z0-9-]{8,64}$/);
    expect(second.responseId).toBe(first.responseId);
    expect(after).toHaveTextContent('Response sent. Thank you.');
  });

  it('does not send a before-only answer', async () => {
    const before = createBlock('before');
    const after = createBlock('after', [[STATEMENT], ['Endpoint', 'https://example.com/stance']]);
    decorate(before);
    decorate(after);
    choose(before, 'Agree');
    await flush();

    expect(submitStance).not.toHaveBeenCalled();
  });

  it('reads the newer in-memory answers when sessionStorage writes fail', async () => {
    submitStance.mockResolvedValue(true);
    const before = createBlock('before');
    const after = createBlock('after', [[STATEMENT], ['Endpoint', 'https://example.com/stance']]);
    decorate(before);
    decorate(after);
    choose(before, 'Agree');

    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    try {
      choose(before, 'Disagree');
      choose(after, 'Not sure');
      await flush();
    } finally {
      setItem.mockRestore();
    }

    expect(within(before).getByRole('button', { name: 'Disagree' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(after).getByText('Your view moved: Disagree to Not sure.')).toBeInTheDocument();
    const { payload } = submitStance.mock.calls[0][0];
    expect(payload).toEqual(expect.objectContaining({ before: 'Disagree', after: 'Not sure' }));
    expect(payload.responseId).toMatch(/^[a-z0-9-]{8,64}$/);
  });

  it('never sends without a response id', async () => {
    const after = createBlock('after', [
      [STATEMENT], ['Id', 'no-response-id'], ['Endpoint', 'https://example.com/stance'],
    ]);
    decorate(after);
    const storageKey = `labs-stance-shift:${window.location.pathname}:${after.dataset.stanceId}`;
    window.sessionStorage.setItem(storageKey, '{"before":"Agree","after":"Agree"}');

    after.querySelector('.stance-shift__retry').click();
    await flush();
    expect(submitStance).not.toHaveBeenCalled();
  });

  it('uses the authored link href for an endpoint cell', async () => {
    submitStance.mockResolvedValue(true);
    const after = createBlock('after', [[STATEMENT], ['Endpoint', '<a href="https://example.com/linked">Stance API</a>']]);
    decorate(after);
    choose(after, 'Agree');
    await flush();

    expect(submitStance.mock.calls[0][0].endpoint).toBe('https://example.com/linked');
  });

  it.each([
    ['blank', ''],
    ['invalid', 'TBD'],
    ['value-less', null],
  ])('keeps a %s Endpoint row local-only even when page metadata has one', async (_, value) => {
    getMetadata.mockReturnValue('https://example.com/meta-endpoint');
    const after = createBlock('after', [[STATEMENT], value === null ? ['Endpoint'] : ['Endpoint', value]]);
    decorate(after);
    choose(after, 'Agree');
    await flush();

    expect(after).toHaveTextContent('Nothing is sent.');
    expect(submitStance).not.toHaveBeenCalled();
  });

  it('uses page metadata when no Endpoint row is authored', async () => {
    submitStance.mockResolvedValue(true);
    getMetadata.mockReturnValue('https://example.com/meta-endpoint');
    const after = createBlock('after', [[STATEMENT], ['Id', 'meta-only']]);
    decorate(after);
    choose(after, 'Agree');
    await flush();

    expect(submitStance.mock.calls[0][0].endpoint).toBe('https://example.com/meta-endpoint');
  });
});
