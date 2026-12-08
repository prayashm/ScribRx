import { afterEach, describe, expect, it, vi } from 'vitest';
import { listModels, pickLatestFlash, resolveModelId } from '../lib/models';

const store = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../lib/db', () => ({
  getConfig: async (key: string) => store.get(key) ?? null,
  saveConfig: async (key: string, value: unknown) => {
    store.set(key, value);
  },
}));

function mockFetch(body: unknown, ok = true) {
  const fn = vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const orModel = (id: string, audio = true) => ({
  id,
  name: `Google: ${id}`,
  architecture: { input_modalities: audio ? ['text', 'audio'] : ['text', 'image'] },
  supported_parameters: ['structured_outputs'],
});

afterEach(() => {
  store.clear();
  vi.unstubAllGlobals();
});

describe('model selection', () => {
  it('picks the newest stable Flash model', () => {
    const ids = ['gemini-3.5-flash', 'gemini-3.10-flash-lite', 'gemini-3.8-flash', 'gemini-4-neon', 'gemini-3-flash-preview'];
    expect(pickLatestFlash(ids.map((id) => ({ id, name: id })))).toBe('gemini-3.8-flash');
  });

  it('resolves the automatic OpenRouter model from the live list', async () => {
    mockFetch({
      data: [
        orModel('google/gemini-3.7-flash'),
        orModel('google/gemini-3.8-flash'),
        orModel('google/gemini-3.8-flash:batch'),
        orModel('google/gemini-3.9-flash', false),
        orModel('openai/gpt-x'),
      ],
    });
    expect(await resolveModelId('openrouter', 'key')).toBe('google/gemini-3.8-flash');
  });

  it('lists Gemini API models that can generate text', async () => {
    const fetchMock = mockFetch({
      models: [
        { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] },
      ],
    });
    expect(await listModels('gemini', 'key')).toEqual([{ id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' }]);
    await listModels('gemini', 'key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses the saved model when the doctor selected one', async () => {
    store.set('openrouterModel', 'google/gemini-4-neon');
    const fetchMock = mockFetch({ data: [] });
    expect(await resolveModelId('openrouter', 'key')).toBe('google/gemini-4-neon');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to a fixed model when the list is not available', async () => {
    mockFetch({}, false);
    expect(await resolveModelId('gemini', 'key')).toBe('gemini-3.8-flash');
  });
});
