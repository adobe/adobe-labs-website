import { within, waitFor } from '@testing-library/dom';
import decorate from './topic-vote.js';
import { getMetadata } from '../../scripts/aem.js';
import { trackInteraction } from '../../scripts/utils/utils.js';

jest.mock('../../scripts/aem.js', () => ({
  getMetadata: jest.fn(() => ''),
}));

jest.mock('../../scripts/utils/utils.js', () => ({
  trackInteraction: jest.fn(),
}));

const TOPICS = [
  'How writers and other text-first creatives use AI tools',
  'Creative fields beyond graphic design and illustration',
  'How creatives’ attitudes to AI have shifted since 2026',
  'Visual workspaces and reference-based workflows',
];

function createBlock(rows) {
  const block = document.createElement('div');
  block.className = 'topic-vote';
  rows.forEach((cells) => {
    const row = document.createElement('div');
    cells.forEach((html) => {
      const cell = document.createElement('div');
      cell.innerHTML = html;
      row.append(cell);
    });
    block.append(row);
  });
  document.body.append(block);
  return block;
}

function authoredBlock({ endpoint = 'https://vote.example.com/api', extra = [] } = {}) {
  const rows = [
    ['<h2>What should we research next?</h2><p>Help shape the questions we explore next.</p>'],
    ...TOPICS.map((topic) => [`<p>${topic}</p>`]),
    ...extra,
  ];
  if (endpoint) rows.push(['endpoint', `<a href="${endpoint}">${endpoint}</a>`]);
  return createBlock(rows);
}

const jsonOk = (body = { ok: true }) => ({
  ok: true,
  status: 200,
  headers: { get: () => 'application/json; charset=utf-8' },
  json: async () => body,
});

const voteButton = (block, topic) => within(block).getByRole('button', { name: new RegExp(`for ${topic}`) });
const status = (block) => block.querySelector('[role="status"]');

beforeEach(() => {
  document.body.innerHTML = '';
  jest.clearAllMocks();
  getMetadata.mockReturnValue('');
  global.fetch = jest.fn();
});

describe('topic-vote block', () => {
  it('builds an intro, a labelled form and one vote button per topic', () => {
    const block = authoredBlock();
    decorate(block);

    const heading = within(block).getByRole('heading', { name: 'What should we research next?' });
    const form = block.querySelector('form');
    expect(form).toHaveAttribute('aria-labelledby', heading.id);
    expect(within(block).getAllByRole('listitem')).toHaveLength(TOPICS.length);
    expect(voteButton(block, TOPICS[0])).toHaveAttribute('aria-pressed', 'false');
    expect(block).toHaveTextContent('3 of 3 votes left');
    expect(within(block).getByRole('button', { name: 'Submit votes' })).toHaveAttribute('type', 'submit');
  });

  it('reads topics from an authored list and skips duplicates', () => {
    const block = createBlock([
      ['<ul><li>One</li><li>Two</li><li>One</li></ul>'],
      ['endpoint', 'https://vote.example.com/api'],
    ]);
    decorate(block);

    expect(within(block).getAllByRole('listitem')).toHaveLength(2);
    expect(block).toHaveClass('topic-vote--no-intro');
  });

  it('toggles a vote, marks the row and announces the count', () => {
    const block = authoredBlock();
    decorate(block);
    const button = voteButton(block, TOPICS[0]);

    button.click();
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveTextContent('Voted');
    expect(button.closest('li')).toHaveClass('topic-vote__item--voted');
    expect(status(block)).toHaveTextContent('2 of 3 votes left.');

    button.click();
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button.closest('li')).not.toHaveClass('topic-vote__item--voted');
    expect(status(block).textContent).toContain(`Removed ${TOPICS[0]} from your list.`);
  });

  it('blocks a fourth vote with a visible message and keeps the button focusable', () => {
    const block = authoredBlock();
    decorate(block);
    TOPICS.slice(0, 3).forEach((topic) => voteButton(block, topic).click());

    const fourth = voteButton(block, TOPICS[3]);
    expect(fourth).toHaveAttribute('aria-disabled', 'true');
    expect(fourth).not.toBeDisabled();
    fourth.focus();
    fourth.click();

    expect(fourth).toHaveAttribute('aria-pressed', 'false');
    expect(document.activeElement).toBe(fourth);
    const message = block.querySelector('.topic-vote__message');
    expect(message).toBeVisible();
    expect(message).toHaveTextContent('You’ve used all 3 votes. Remove one to vote again.');
    expect(fourth).toHaveAttribute('aria-describedby', message.id);

    voteButton(block, TOPICS[0]).click();
    expect(fourth).not.toHaveAttribute('aria-disabled');
    fourth.click();
    expect(fourth).toHaveAttribute('aria-pressed', 'true');
  });

  it('asks for a topic when submitting with nothing selected', () => {
    const block = authoredBlock();
    decorate(block);
    within(block).getByRole('button', { name: 'Submit votes' }).click();

    expect(global.fetch).not.toHaveBeenCalled();
    expect(block.querySelector('.topic-vote__message')).toHaveTextContent('Choose at least one topic to submit.');
  });

  it('shows success only after an OK response and locks the selection', async () => {
    global.fetch.mockResolvedValue(jsonOk());
    const block = authoredBlock();
    decorate(block);
    voteButton(block, TOPICS[1]).click();
    const submit = within(block).getByRole('button', { name: 'Submit votes' });
    submit.focus();
    submit.click();

    const result = block.querySelector('.topic-vote__result');
    await waitFor(() => expect(result).toBeVisible());
    expect(result).toHaveTextContent('Thanks for voting.');
    expect(document.activeElement).toBe(result);
    expect(status(block)).toHaveTextContent('Thanks for voting.');
    expect(block).toHaveClass('topic-vote--submitted');
    expect(voteButton(block, TOPICS[0])).toHaveAttribute('aria-disabled', 'true');
    expect(trackInteraction).toHaveBeenCalledWith('topic-vote-success', expect.any(String));

    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://vote.example.com/api');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body).topics).toEqual(['creative-fields-beyond-graphic-design-and-illustration']);
  });

  it('announces the result without stealing focus when the visitor has moved on', async () => {
    let respond;
    global.fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const block = authoredBlock();
    const elsewhere = document.createElement('a');
    elsewhere.href = '#next';
    document.body.append(elsewhere);
    decorate(block);
    voteButton(block, TOPICS[0]).click();
    const submit = within(block).getByRole('button', { name: 'Submit votes' });
    submit.focus();
    submit.click();
    elsewhere.focus();
    respond({ ok: false, status: 500 });

    const result = block.querySelector('.topic-vote__result');
    await waitFor(() => expect(result).toBeVisible());
    expect(status(block)).toHaveTextContent('We couldn’t send your votes.');
    expect(document.activeElement).toBe(elsewhere);
  });

  it('gives distinct labels with the same slug separate ids, or uses authored ids', async () => {
    global.fetch.mockResolvedValue(jsonOk());
    const block = createBlock([
      ['<p>AI &amp; Work</p>'],
      ['<p>AI + Work</p>'],
      ['<p>Craft</p>', 'craft-2027'],
      ['endpoint', 'https://vote.example.com/api'],
    ]);
    decorate(block);
    const items = within(block).getAllByRole('listitem');
    expect(new Set(items.map((li) => li.dataset.topic)).size).toBe(3);

    voteButton(block, 'AI \\+ Work').click();
    expect(voteButton(block, 'AI & Work')).toHaveAttribute('aria-pressed', 'false');
    expect(voteButton(block, 'AI \\+ Work')).toHaveAttribute('aria-pressed', 'true');
    expect(block).toHaveTextContent('2 of 3 votes left');

    voteButton(block, 'Craft').click();
    within(block).getByRole('button', { name: 'Submit votes' }).click();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).topics).toEqual(['ai-work-2', 'craft-2027']);
  });

  it('keeps the selection and allows retry after a failed response', async () => {
    global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
    const block = authoredBlock();
    decorate(block);
    const button = voteButton(block, TOPICS[2]);
    button.click();
    const submit = within(block).getByRole('button', { name: 'Submit votes' });
    submit.click();

    const result = block.querySelector('.topic-vote__result');
    await waitFor(() => expect(result).toBeVisible());
    expect(result).toHaveClass('topic-vote__result--error');
    expect(result).toHaveTextContent('We couldn’t send your votes.');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(trackInteraction).not.toHaveBeenCalled();

    global.fetch.mockResolvedValueOnce(jsonOk());
    submit.click();
    await waitFor(() => expect(result).not.toHaveClass('topic-vote__result--error'));
    expect(result).toHaveTextContent('Thanks for voting.');
  });

  it('treats a network failure as a recoverable error', async () => {
    global.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    const block = authoredBlock();
    decorate(block);
    voteButton(block, TOPICS[0]).click();
    within(block).getByRole('button', { name: 'Submit votes' }).click();

    const result = block.querySelector('.topic-vote__result');
    await waitFor(() => expect(result).toHaveClass('topic-vote__result--error'));
    expect(voteButton(block, TOPICS[0])).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables voting with an honest message when no endpoint is configured', () => {
    const block = authoredBlock({ endpoint: '' });
    decorate(block);

    expect(block).toHaveClass('topic-vote--unavailable');
    expect(block.querySelector('.topic-vote__message')).toHaveTextContent('Voting isn’t available right now.');
    const button = voteButton(block, TOPICS[0]);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.click();
    expect(button).toHaveAttribute('aria-pressed', 'false');
    within(block).getByRole('button', { name: 'Submit votes' }).click();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('never rewrites an authored id when a generated slug would take it', async () => {
    global.fetch.mockResolvedValue(jsonOk());
    const block = createBlock([
      ['<p>AI Work</p>'],
      ['<p>Craft</p>', 'ai-work'],
      ['endpoint', 'https://vote.example.com/api'],
    ]);
    decorate(block);
    const ids = within(block).getAllByRole('listitem').map((li) => li.dataset.topic);
    expect(ids).toEqual(['ai-work-2', 'ai-work']);

    voteButton(block, 'Craft').click();
    within(block).getByRole('button', { name: 'Submit votes' }).click();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).topics).toEqual(['ai-work']);
  });

  it('turns voting off with a warning when authored ids repeat', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const block = createBlock([
      ['<p>One</p>', 'same'],
      ['<p>Two</p>', 'same'],
      ['endpoint', 'https://vote.example.com/api'],
    ]);
    decorate(block);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('same'));
    expect(block).toHaveClass('topic-vote--unavailable');
    expect(block).toHaveTextContent('Voting isn’t available right now.');
    expect(within(block).getAllByRole('listitem').map((li) => li.dataset.topic)).toEqual(['same', 'same']);
    warn.mockRestore();
  });

  it('keeps voting off for an invalid or placeholder endpoint', () => {
    getMetadata.mockReturnValue('https://meta.example.com/vote');
    ['http://insecure.example.com/vote', 'TBD', '/api/vote', 'off'].forEach((endpoint) => {
      const block = createBlock([['<p>One</p>'], ['endpoint', endpoint]]);
      decorate(block);
      expect(block).toHaveClass('topic-vote--unavailable');
    });
  });

  it('falls back to page metadata when the block has no endpoint', () => {
    getMetadata.mockReturnValue('https://meta.example.com/vote');
    const block = authoredBlock({ endpoint: '' });
    decorate(block);

    expect(getMetadata).toHaveBeenCalledWith('topic-vote-endpoint');
    expect(block).not.toHaveClass('topic-vote--unavailable');
  });

  it('treats an HTML 200 as a recoverable error', async () => {
    global.fetch.mockResolvedValue({
      ok: true, status: 200, headers: { get: () => 'text/html' }, json: async () => ({}),
    });
    const block = authoredBlock();
    decorate(block);
    const button = voteButton(block, TOPICS[0]);
    button.click();
    within(block).getByRole('button', { name: 'Submit votes' }).click();

    const result = block.querySelector('.topic-vote__result');
    await waitFor(() => expect(result).toBeVisible());
    expect(result).toHaveClass('topic-vote__result--error');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(trackInteraction).not.toHaveBeenCalled();
  });

  it('sets a stable vote-on-topics anchor on the first block only', () => {
    const first = authoredBlock();
    const second = authoredBlock();
    decorate(first);
    decorate(second);

    expect(first.id).toBe('vote-on-topics');
    expect(second.id).toBe('');
    expect(document.querySelectorAll('#vote-on-topics')).toHaveLength(1);
  });

  it('uses authored success and unavailable copy', () => {
    const block = authoredBlock({ endpoint: '', extra: [['unavailable', 'Voting opens in March.']] });
    decorate(block);
    expect(block.querySelector('.topic-vote__message')).toHaveTextContent('Voting opens in March.');
  });
});
