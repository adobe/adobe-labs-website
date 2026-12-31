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
const status = (block) => block.querySelector('.topic-vote__message');

beforeEach(() => {
  document.body.innerHTML = '';
  jest.clearAllMocks();
  getMetadata.mockReturnValue('');
  global.fetch = jest.fn();
});

describe('topic-vote block', () => {
  it('builds a labelled topic list without a selection meter or submit step', () => {
    const block = authoredBlock();
    decorate(block);

    const heading = within(block).getByRole('heading', { name: 'What should we research next?' });
    expect(block.querySelector('[role="group"]')).toHaveAttribute('aria-labelledby', heading.id);
    expect(within(block).getAllByRole('listitem')).toHaveLength(TOPICS.length);
    expect(voteButton(block, TOPICS[0])).toHaveAttribute('aria-pressed', 'false');
    expect(within(block).queryByRole('button', { name: 'Submit votes' })).toBeNull();
    expect(block).not.toHaveTextContent(/\d of \d votes left/);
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

  it('sends one topic immediately and permits a separate later vote', async () => {
    global.fetch.mockResolvedValue(jsonOk());
    const block = authoredBlock();
    decorate(block);

    const first = voteButton(block, TOPICS[0]);
    first.click();
    await waitFor(() => expect(first).toHaveAttribute('aria-pressed', 'true'));

    expect(first).toHaveTextContent('Voted');
    expect(status(block)).toHaveTextContent('Thanks for voting.');
    expect(trackInteraction).toHaveBeenCalledWith('topic-vote-success', expect.any(String));
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe('https://vote.example.com/api');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body).topics).toEqual(['how-writers-and-other-text-first-creatives-use-ai-tools']);

    const second = voteButton(block, TOPICS[1]);
    second.click();
    await waitFor(() => expect(second).toHaveAttribute('aria-pressed', 'true'));
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(global.fetch.mock.calls[1][1].body).topics).toEqual([
      'creative-fields-beyond-graphic-design-and-illustration',
    ]);
  });

  it('keeps focus on the vote button while the request is pending', async () => {
    let respond;
    global.fetch.mockImplementation(() => new Promise((resolve) => { respond = resolve; }));
    const block = authoredBlock();
    decorate(block);
    const button = voteButton(block, TOPICS[0]);
    button.focus();
    button.click();

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(status(block)).toHaveTextContent('Sending your vote…');
    expect(document.activeElement).toBe(button);

    respond(jsonOk());
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    expect(document.activeElement).toBe(button);
  });

  it('keeps a failed vote retryable and records it only after success', async () => {
    global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
    const block = authoredBlock();
    decorate(block);
    const button = voteButton(block, TOPICS[2]);
    button.click();

    await waitFor(() => expect(status(block)).toHaveTextContent('We couldn’t send your vote.'));
    expect(button).toHaveTextContent('Try again');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(trackInteraction).not.toHaveBeenCalled();

    global.fetch.mockResolvedValueOnce(jsonOk());
    button.click();
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    expect(status(block)).toHaveTextContent('Thanks for voting.');
  });

  it('treats an HTML 200 as a recoverable error', async () => {
    global.fetch.mockResolvedValue({
      ok: true, status: 200, headers: { get: () => 'text/html' }, json: async () => ({}),
    });
    const block = authoredBlock();
    decorate(block);
    const button = voteButton(block, TOPICS[0]);
    button.click();

    await waitFor(() => expect(status(block)).toHaveTextContent('We couldn’t send your vote.'));
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveTextContent('Try again');
    expect(trackInteraction).not.toHaveBeenCalled();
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
    expect(global.fetch).not.toHaveBeenCalled();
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

  it('keeps authored topic ids stable and avoids generated slug collisions', async () => {
    global.fetch.mockResolvedValue(jsonOk());
    const block = createBlock([
      ['<p>AI Work</p>'],
      ['<p>Craft</p>', 'ai-work'],
      ['endpoint', 'https://vote.example.com/api'],
    ]);
    decorate(block);
    const items = within(block).getAllByRole('listitem');
    expect(items.map((li) => li.dataset.topic)).toEqual(['ai-work-2', 'ai-work']);

    voteButton(block, 'Craft').click();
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

  it('sets a stable vote-on-topics anchor on the first block only', () => {
    const first = authoredBlock();
    const second = authoredBlock();
    decorate(first);
    decorate(second);

    expect(first.id).toBe('vote-on-topics');
    expect(second.id).toBe('');
    expect(document.querySelectorAll('#vote-on-topics')).toHaveLength(1);
  });

  it('uses authored success and unavailable copy', async () => {
    const block = authoredBlock({
      extra: [['success', 'Your vote was received.']],
    });
    decorate(block);
    global.fetch.mockResolvedValue(jsonOk());
    voteButton(block, TOPICS[0]).click();

    await waitFor(() => expect(status(block)).toHaveTextContent('Your vote was received.'));
  });
});
