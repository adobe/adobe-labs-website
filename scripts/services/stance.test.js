import { getStanceEndpoint } from './stance.js';
import { getMetadata } from '../aem.js';

jest.mock('../aem.js', () => ({ getMetadata: jest.fn(() => '') }));

describe('getStanceEndpoint', () => {
  it('prefers the block value over page metadata', () => {
    getMetadata.mockReturnValue('https://meta.example.com/stance');
    expect(getStanceEndpoint('https://block.example.com/stance')).toBe('https://block.example.com/stance');
  });

  it('rejects non-http endpoints', () => {
    getMetadata.mockReturnValue('');
    // eslint-disable-next-line no-script-url
    expect(getStanceEndpoint('javascript:alert(1)')).toBe('');
  });
});
