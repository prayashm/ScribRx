import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultProvider, parsePrescriptionUpdate } from '../lib/gemini';

const fetchMock = vi.fn<typeof globalThis.fetch>();

describe('hosted AI', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_AI_PROXY_URL', 'https://ai.example/');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('is the default only when the build has a Worker URL', () => {
    expect(getDefaultProvider()).toBe('hosted');

    vi.stubEnv('VITE_AI_PROXY_URL', '');
    expect(getDefaultProvider()).toBe('gemini');
  });

  it('sends only the text and draft, and returns the parsed draft', async () => {
    fetchMock.mockResolvedValue(Response.json({ draft: { patient: {}, medicines: [{ name: 'Dolo 650' }] } }));

    const draft = await parsePrescriptionUpdate('hosted', '', null, { type: 'text', text: 'Tab Dolo 650' });

    expect(draft.medicines[0].name).toBe('Dolo 650');
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://ai.example/parse');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ text: 'Tab Dolo 650', currentState: null });
  });

  it.each([
    ['ip_limit', 429, /today's free limit/],
    ['global_limit', 429, /capacity is used up/],
    ['capacity', 503, /capacity is used up/],
    ['ai_unavailable', 502, /Couldn't reach/],
  ])('explains the %s error', async (error, status, message) => {
    fetchMock.mockResolvedValue(Response.json({ error }, { status }));

    await expect(parsePrescriptionUpdate('hosted', '', null, { type: 'text', text: 'x' })).rejects.toThrow(message);
  });

  it('explains network failures and refuses audio', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(parsePrescriptionUpdate('hosted', '', null, { type: 'text', text: 'x' })).rejects.toThrow(/Couldn't reach/);
    await expect(
      parsePrescriptionUpdate('hosted', '', null, { type: 'audio', data: '', mimeType: 'audio/webm' })
    ).rejects.toThrow(/text/);
  });
});
