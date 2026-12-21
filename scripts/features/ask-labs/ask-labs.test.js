/**
 * Ask Adobe Labs panel tests.
 */
import { getByRole, within } from '@testing-library/dom';
import { getMetadata } from '../../aem.js';
import { askAssistant, AssistantError } from '../../services/assistant.js';
import {
  MARK_CLASS, findSourceTarget, openAskLabs, sourceHref,
} from './ask-labs.js';

jest.mock('../../aem.js', () => ({
  getMetadata: jest.fn(() => ''),
  loadCSS: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../services/assistant.js', () => ({
  ...jest.requireActual('../../services/assistant.js'),
  askAssistant: jest.fn(),
}));

const ENDPOINT = 'https://assistant.example.com/ask';
const ORIGIN = window.location.origin;
const PAGE = window.location.pathname;

/** Lets pending promises settle. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/**
 * Opens the panel from a launcher button.
 * @returns {{ launcher: HTMLButtonElement, dialog: HTMLDialogElement }}
 */
function open() {
  const launcher = document.createElement('button');
  launcher.textContent = 'Ask Adobe Labs';
  launcher.setAttribute('aria-expanded', 'false');
  document.body.prepend(launcher);
  launcher.focus();
  const { dialog } = openAskLabs({ launcher, endpoint: ENDPOINT });
  return { launcher, dialog };
}

/**
 * Types a question and submits the form.
 * @param {HTMLDialogElement} dialog
 * @param {string} question
 */
function submit(dialog, question) {
  const input = getByRole(dialog, 'textbox', { name: 'Ask a question' });
  input.value = question;
  dialog.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

/**
 * Escape keydown on the focused element.
 */
function pressEscape() {
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

/**
 * Service promise the test settles by hand.
 * @returns {{ resolve: Function, reject: Function }}
 */
function deferAnswer() {
  const handles = {};
  askAssistant.mockImplementation((query, { signal }) => new Promise((resolve, reject) => {
    Object.assign(handles, { resolve, reject });
    signal.addEventListener('abort', () => reject(new AssistantError('aborted')));
  }));
  return handles;
}

beforeEach(() => {
  document.body.innerHTML = `
    <main>
      <h2 id="how-it-works">How it works</h2>
      <p>Turntable rotates flat 2D art in three dimensions.</p>
    </main>`;
  getMetadata.mockImplementation(() => '');
  askAssistant.mockReset();
});

describe('Ask Adobe Labs panel', () => {
  test('opens as a labelled dialog with focus in the question field', () => {
    const { launcher, dialog } = open();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe('ask-labs-title');
    expect(dialog.querySelector('#ask-labs-title').textContent).toBe('Ask Adobe Labs');
    expect(document.activeElement).toBe(getByRole(dialog, 'textbox', { name: 'Ask a question' }));
    expect(launcher.getAttribute('aria-expanded')).toBe('true');
  });

  test('shows authored suggested questions and the page scope', () => {
    getMetadata.mockImplementation((name) => ({
      'labs-assistant-questions': 'What is Turntable? | Can I try it?',
      'labs-assistant-scope': 'Project Turntable',
    })[name] || '');
    const { dialog } = open();
    const list = getByRole(dialog, 'list', { name: 'Suggested questions' });
    expect(within(list).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['What is Turntable?', 'Can I try it?']);
    const page = getByRole(dialog, 'button', { name: 'Project Turntable' });
    expect(page.getAttribute('aria-pressed')).toBe('true');
    expect(dialog.querySelector('input').placeholder).toBe('Ask about Project Turntable');
    getByRole(dialog, 'button', { name: 'All of Labs' }).click();
    expect(page.getAttribute('aria-pressed')).toBe('false');
    expect(dialog.querySelector('input').placeholder).toBe('Ask about anything on Labs');
  });

  test('Escape closes and returns focus to the launcher', () => {
    const { launcher, dialog } = open();
    pressEscape();
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(launcher);
    expect(launcher.getAttribute('aria-expanded')).toBe('false');
  });

  test('Escape stops a running answer first and keeps the question', async () => {
    deferAnswer();
    const { dialog } = open();
    submit(dialog, 'What is Turntable?');
    expect(getByRole(dialog, 'button', { name: 'Stop' })).toBeTruthy();
    pressEscape();
    await flush();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('.ask-labs__meta').textContent).toBe('Stopped');
    expect(dialog.querySelector('input').value).toBe('What is Turntable?');
    expect(getByRole(dialog, 'button', { name: 'Ask' })).toBeTruthy();
  });

  test('Tab wraps inside the panel', () => {
    const { dialog } = open();
    const close = getByRole(dialog, 'button', { name: 'Close Ask Adobe Labs' });
    const send = getByRole(dialog, 'button', { name: 'Ask' });
    send.focus();
    send.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(dialog.querySelector('.ask-labs__new'));
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
    }));
    expect(document.activeElement).toBe(send);
    expect(close).toBeTruthy();
  });

  test('renders answer text literally with named sources and Show on page', async () => {
    askAssistant.mockResolvedValue({
      status: 'answered',
      answer: '<img src=x onerror="window.pwned=1">Turntable rotates 2D art.\n\nIt is a Sneak.',
      sources: [
        {
          title: 'Project Turntable', url: `${ORIGIN}${PAGE}#how-it-works`, section: 'How it works', passage: '',
        },
        {
          title: 'Sneaks', url: `${ORIGIN}/sneaks`, section: '', passage: 'Early looks at research',
        },
      ],
    });
    const { launcher, dialog } = open();
    submit(dialog, 'What is Turntable?');
    await flush();

    const answer = dialog.querySelector('.ask-labs__answer');
    expect(answer.querySelector('img')).toBeNull();
    expect(answer.querySelectorAll('p')).toHaveLength(2);
    expect(answer.textContent).toContain('<img src=x');
    expect(dialog.querySelector('.ask-labs__meta').textContent).toBe('Answer · 2 sources');
    expect(dialog.querySelector('[role="status"]').textContent).toBe('Answer ready with 2 sources.');

    const crossPage = getByRole(dialog, 'link', { name: 'Sneaks' });
    expect(crossPage.getAttribute('href')).toBe(`${ORIGIN}/sneaks#:~:text=Early%20looks%20at%20research`);
    expect(askAssistant.mock.calls[0][0]).toEqual({ question: 'What is Turntable?', scope: 'page', page: PAGE });

    getByRole(dialog, 'button', { name: 'Show on page: Project Turntable' }).click();
    const target = document.getElementById('how-it-works');
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(target.classList.contains(MARK_CLASS)).toBe(true);
    expect(document.activeElement).toBe(target);
    expect(launcher.getAttribute('aria-expanded')).toBe('false');
  });

  test('finds a same-page source by its passage', async () => {
    askAssistant.mockResolvedValue({
      status: 'answered',
      answer: 'It rotates art.',
      sources: [{
        title: 'This page', url: `${ORIGIN}${PAGE}`, section: '', passage: 'rotates flat 2D art',
      }],
    });
    const { dialog } = open();
    submit(dialog, 'What does it do?');
    await flush();
    getByRole(dialog, 'button', { name: 'Show on page: This page' }).click();
    expect(document.activeElement.textContent).toContain('rotates flat 2D art');
  });

  test('no-answer offers suggested questions instead of an answer', async () => {
    askAssistant.mockResolvedValue({ status: 'no-answer' });
    const { dialog } = open();
    submit(dialog, 'Who wins the World Cup?');
    await flush();
    expect(dialog.querySelector('.ask-labs__meta').textContent).toBe('No matching answer');
    expect(dialog.querySelector('.ask-labs__answer')).toBeNull();
    expect(dialog.querySelectorAll('.ask-labs__turn .ask-labs__suggestion').length).toBeGreaterThan(0);
  });

  test('a failure keeps the question and retries it', async () => {
    askAssistant.mockRejectedValueOnce(new AssistantError('network'));
    const { dialog } = open();
    submit(dialog, 'What is a Sneak?');
    await flush();
    expect(dialog.querySelector('.ask-labs__message').textContent).toMatch(/isn’t available right now/);
    expect(dialog.querySelector('input').value).toBe('What is a Sneak?');

    askAssistant.mockResolvedValueOnce({ status: 'no-answer' });
    getByRole(dialog, 'button', { name: 'Try again' }).click();
    await flush();
    expect(askAssistant).toHaveBeenCalledTimes(2);
    expect(askAssistant.mock.calls[1][0].question).toBe('What is a Sneak?');
    expect(dialog.querySelectorAll('.ask-labs__turn')).toHaveLength(1);
  });

  test('a suggested question asks it; New conversation clears the thread', async () => {
    askAssistant.mockResolvedValue({ status: 'no-answer' });
    const { dialog } = open();
    getByRole(dialog, 'button', { name: 'What is a Sneak?' }).click();
    await flush();
    expect(dialog.querySelector('.ask-labs__question').textContent).toBe('What is a Sneak?');
    expect(dialog.querySelector('.ask-labs__empty').hidden).toBe(true);

    getByRole(dialog, 'button', { name: 'New conversation' }).click();
    expect(dialog.querySelectorAll('.ask-labs__turn')).toHaveLength(0);
    expect(dialog.querySelector('.ask-labs__empty').hidden).toBe(false);
  });

  test('ignores an empty question', () => {
    const { dialog } = open();
    submit(dialog, '   ');
    expect(askAssistant).not.toHaveBeenCalled();
  });

  test('locks question and scope controls while pending, keeping Stop, Close and New', async () => {
    deferAnswer();
    const { dialog } = open();
    const input = dialog.querySelector('input');
    input.focus();
    submit(dialog, 'What is Turntable?');
    const locked = [input, ...dialog.querySelectorAll('.ask-labs__scope-option, .ask-labs__suggestion')];
    expect(locked.every((el) => el.disabled)).toBe(true);
    const stop = getByRole(dialog, 'button', { name: 'Stop' });
    expect(document.activeElement).toBe(stop);
    expect(stop.disabled).toBe(false);
    expect(getByRole(dialog, 'button', { name: 'Close Ask Adobe Labs' }).disabled).toBe(false);
    expect(getByRole(dialog, 'button', { name: 'New conversation' }).disabled).toBe(false);

    dialog.querySelector('.ask-labs__suggestion').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(askAssistant).toHaveBeenCalledTimes(1);

    stop.click();
    await flush();
    expect(locked.every((el) => !el.disabled)).toBe(true);
  });

  test('closing invalidates the pending request so a late answer is ignored', async () => {
    const handles = {};
    askAssistant.mockImplementation(() => new Promise((resolve) => { handles.resolve = resolve; }));
    const { dialog } = open();
    submit(dialog, 'What is Turntable?');
    getByRole(dialog, 'button', { name: 'Close Ask Adobe Labs' }).click();
    expect(askAssistant.mock.calls[0][1].signal.aborted).toBe(true);
    handles.resolve({
      status: 'answered', answer: 'Late.', sources: [{ title: 'Late', url: `${ORIGIN}/sneaks`, passage: '' }],
    });
    await flush();
    expect(dialog.querySelector('.ask-labs__answer')).toBeNull();
    expect(dialog.querySelector('.ask-labs__meta').textContent).toBe('Stopped');
    expect(dialog.querySelector('input').disabled).toBe(false);
  });

  test('an undecodable section hash does not throw and the answer still renders', async () => {
    expect(() => findSourceTarget({ url: `${ORIGIN}${PAGE}#100%`, passage: '' })).not.toThrow();
    askAssistant.mockResolvedValue({
      status: 'answered',
      answer: 'It rotates art.',
      sources: [
        { title: 'Broken', url: `${ORIGIN}${PAGE}#100%`, passage: 'rotates flat 2D art' },
        { title: 'Sneaks', url: `${ORIGIN}/sneaks`, passage: '' },
      ],
    });
    const { dialog } = open();
    submit(dialog, 'What does it do?');
    await flush();
    expect(dialog.querySelector('.ask-labs__answer').textContent).toBe('It rotates art.');
    expect(dialog.querySelectorAll('.ask-labs__source')).toHaveLength(2);
    expect(getByRole(dialog, 'button', { name: 'Show on page: Broken' })).toBeTruthy();
  });

  test('a render failure shows a retryable error instead of throwing', async () => {
    askAssistant.mockResolvedValueOnce({ status: 'answered', answer: 'A', sources: null });
    const { dialog } = open();
    submit(dialog, 'What is a Sneak?');
    await flush();
    expect(dialog.querySelector('.ask-labs__meta').textContent).toBe('Couldn’t get an answer');
    expect(dialog.querySelector('input').value).toBe('What is a Sneak?');
    askAssistant.mockResolvedValueOnce({ status: 'no-answer' });
    getByRole(dialog, 'button', { name: 'Try again' }).click();
    await flush();
    expect(dialog.querySelector('.ask-labs__meta').textContent).toBe('No matching answer');
  });
});

describe('sourceHref', () => {
  test('adds start,end text fragments and keeps a section hash', () => {
    const passage = 'Turntable lets you rotate flat 2D vector art, like a character, in 3D space.';
    expect(sourceHref({ url: 'https://labs.adobe.com/sneaks/turntable#how-it-works', passage }))
      .toBe('https://labs.adobe.com/sneaks/turntable#how-it-works:~:text=Turntable%20lets%20you%20rotate,character%2C%20in%203D%20space.');
  });

  test('encodes dashes, commas and ampersands in short passages', () => {
    expect(sourceHref({ url: 'https://labs.adobe.com/a', passage: 'Text-to-image, R&D' }))
      .toBe('https://labs.adobe.com/a#:~:text=Text%2Dto%2Dimage%2C%20R%26D');
  });

  test('leaves the URL alone without a passage', () => {
    expect(sourceHref({ url: 'https://labs.adobe.com/a', passage: '' })).toBe('https://labs.adobe.com/a');
  });
});
