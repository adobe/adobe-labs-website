import { resolveStanceEndpoint, submitStance } from './stance.js';

describe('stance service', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  it('rejects non-http endpoints', () => {
    expect(resolveStanceEndpoint('')).toBe('');
    expect(resolveStanceEndpoint('ftp://example.com/a')).toBe('');
    expect(resolveStanceEndpoint('https://example.com/a')).toBe('https://example.com/a');
  });

  it('returns false without calling fetch when no endpoint is set', async () => {
    await expect(submitStance({ endpoint: '', payload: { after: 'Agree' } })).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('posts JSON and reports true only for an OK response', async () => {
    fetch.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
    const options = { endpoint: 'https://example.com/stance', payload: { after: 'Agree' } };

    await expect(submitStance(options)).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith('https://example.com/stance', expect.objectContaining({
      method: 'POST',
      body: '{"after":"Agree"}',
    }));
    await expect(submitStance(options)).resolves.toBe(false);
  });

  it('returns false when the request throws', async () => {
    fetch.mockRejectedValue(new Error('offline'));
    await expect(submitStance({ endpoint: 'https://example.com', payload: {} })).resolves.toBe(false);
  });
});
