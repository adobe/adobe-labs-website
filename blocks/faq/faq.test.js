import decorate from './faq.js';

function createBlock(html) {
  const block = document.createElement('div');
  block.innerHTML = html;
  return block;
}

const PLAIN_QUESTIONS = `
  <div>
    <div>What is Adobe Labs?</div>
    <div><p>A home for research and experiments.</p></div>
  </div>
  <div>
    <div>Can I try the experiments?</div>
    <div>
      <p>Some of them.</p>
      <ul><li>Playground</li><li>Sneaks</li></ul>
    </div>
  </div>
  <div>
    <div>How do I give feedback?</div>
    <div><p>Use the <a href="mailto:labs@example.com">feedback link</a>.</p></div>
  </div>
`;

const AUTHORED_HEADING = `
  <div>
    <div><h4>Is it free?</h4></div>
    <div><p>Yes.</p></div>
  </div>
`;

const MULTI_PARAGRAPH_QUESTION = `
  <div>
    <div>
      <p>First <strong>part</strong>,</p>
      <p>second <a href="/x">part</a>?</p>
    </div>
    <div><p>Answer.</p></div>
  </div>
`;

const INCOMPLETE_ROWS = `
  <div></div>
  <div>
    <div></div>
    <div><p>Answer without a question.</p></div>
  </div>
  <div>
    <div>Question without an answer?</div>
  </div>
  <div>
    <div>Question with an empty answer?</div>
    <div></div>
  </div>
`;

describe('faq block', () => {
  it('builds a details element per authored row', () => {
    const block = createBlock(PLAIN_QUESTIONS);

    decorate(block);

    const items = block.querySelectorAll(':scope > details.faq__item');
    expect(block.children).toHaveLength(3);
    expect(items).toHaveLength(3);

    items.forEach((item) => {
      expect(item.firstElementChild.tagName).toBe('SUMMARY');
      expect(item.firstElementChild).toHaveClass('faq__question');
      expect(item.open).toBe(false);
    });

    expect(items[1].querySelector('.faq__answer')).toContainHTML('<li>Sneaks</li>');
    expect(items[2].querySelector('.faq__answer a')).toHaveAttribute('href', 'mailto:labs@example.com');
  });

  it('wraps plain-text questions in an h3', () => {
    const block = createBlock(PLAIN_QUESTIONS);

    decorate(block);

    const heading = block.querySelector('.faq__question > .faq__question-heading');
    expect(heading.tagName).toBe('H3');
    expect(heading).toHaveTextContent('What is Adobe Labs?');
  });

  it('keeps the level of an authored heading', () => {
    const block = createBlock(AUTHORED_HEADING);

    decorate(block);

    const heading = block.querySelector('.faq__question-heading');
    expect(heading.tagName).toBe('H4');
    expect(heading).toHaveTextContent('Is it free?');
  });

  it('joins multi-paragraph questions and drops links from the summary', () => {
    const block = createBlock(MULTI_PARAGRAPH_QUESTION);

    decorate(block);

    const heading = block.querySelector('.faq__question-heading');
    expect(heading).toHaveTextContent('First part, second part?');
    expect(heading.querySelector('strong')).toHaveTextContent('part');
    expect(heading.querySelector('p, a')).toBeNull();
  });

  it('skips rows without a question and keeps questions without an answer', () => {
    const block = createBlock(INCOMPLETE_ROWS);

    decorate(block);

    const items = block.querySelectorAll('.faq__item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Question without an answer?');
    expect(items[0].querySelector('.faq__answer')).toBeNull();
    expect(items[1].querySelector('.faq__answer')).toBeNull();
  });
});
