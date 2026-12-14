import decorate from './accordion.js';

function createBlock(html) {
  const block = document.createElement('div');
  block.innerHTML = html;
  return block;
}

const PLAIN_LABELS = `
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

const MULTI_PARAGRAPH_LABEL = `
  <div>
    <div>
      <p>First <strong>part</strong>,</p>
      <p>second <a href="/x">part</a>?</p>
    </div>
    <div><p>Body.</p></div>
  </div>
`;

const INCOMPLETE_ROWS = `
  <div></div>
  <div>
    <div></div>
    <div><p>Body without a label.</p></div>
  </div>
  <div>
    <div>Label without a body</div>
  </div>
  <div>
    <div>Label with an empty body</div>
    <div></div>
  </div>
`;

describe('accordion block', () => {
  it('builds a details element per authored row', () => {
    const block = createBlock(PLAIN_LABELS);

    decorate(block);

    const items = block.querySelectorAll(':scope > details.accordion__item');
    expect(block.children).toHaveLength(3);
    expect(items).toHaveLength(3);

    items.forEach((item) => {
      expect(item.firstElementChild.tagName).toBe('SUMMARY');
      expect(item.firstElementChild).toHaveClass('accordion__label');
      expect(item.open).toBe(false);
    });

    expect(items[1].querySelector('.accordion__body')).toContainHTML('<li>Sneaks</li>');
    expect(items[2].querySelector('.accordion__body a')).toHaveAttribute('href', 'mailto:labs@example.com');
  });

  it('wraps plain-text labels in an h3', () => {
    const block = createBlock(PLAIN_LABELS);

    decorate(block);

    const heading = block.querySelector('.accordion__label > .accordion__heading');
    expect(heading.tagName).toBe('H3');
    expect(heading).toHaveTextContent('What is Adobe Labs?');
  });

  it('keeps the level of an authored heading', () => {
    const block = createBlock(AUTHORED_HEADING);

    decorate(block);

    const heading = block.querySelector('.accordion__heading');
    expect(heading.tagName).toBe('H4');
    expect(heading).toHaveTextContent('Is it free?');
  });

  it('joins multi-paragraph labels and drops links from the summary', () => {
    const block = createBlock(MULTI_PARAGRAPH_LABEL);

    decorate(block);

    const heading = block.querySelector('.accordion__heading');
    expect(heading).toHaveTextContent('First part, second part?');
    expect(heading.querySelector('strong')).toHaveTextContent('part');
    expect(heading.querySelector('p, a')).toBeNull();
  });

  it('skips rows without a label and keeps labels without a body', () => {
    const block = createBlock(INCOMPLETE_ROWS);

    decorate(block);

    const items = block.querySelectorAll('.accordion__item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Label without a body');
    expect(items[0].querySelector('.accordion__body')).toBeNull();
    expect(items[1].querySelector('.accordion__body')).toBeNull();
  });
});
