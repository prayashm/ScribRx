import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GEMINI_MODEL, OPENROUTER_MODEL, parsePrescriptionUpdate } from '../lib/gemini';
import { testOpenRouterKey } from '../lib/openrouter';

const generateObjectMock = vi.hoisted(() => vi.fn());

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  generateObject: generateObjectMock,
}));

vi.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: () => (modelId: string) => ({ provider: 'gemini-model', modelId }),
}));

vi.mock('@ai-sdk/openai', () => ({
  createOpenAI: () => ({
    chat: (modelId: string) => ({ provider: 'openrouter-model', modelId }),
  }),
}));

describe('Gemini parser behavior', () => {
  beforeEach(() => {
    generateObjectMock.mockReset();
    vi.stubGlobal('window', { location: { origin: 'http://localhost' } });
  });

  it('uses a rolling model alias for each provider, not a pinned version', async () => {
    generateObjectMock.mockResolvedValue({
      object: { patient: {}, medicines: [], lab_tests: [], follow_up_questions: [] },
    });

    await parsePrescriptionUpdate('gemini', 'fake-key', null, { type: 'text', text: 'Ayush 30 M' });
    await parsePrescriptionUpdate('openrouter', 'fake-key', null, { type: 'text', text: 'Ayush 30 M' });

    expect(generateObjectMock.mock.calls[0][0].model.modelId).toBe(GEMINI_MODEL);
    expect(generateObjectMock.mock.calls[1][0].model.modelId).toBe(OPENROUTER_MODEL);
    expect(GEMINI_MODEL).toContain('latest');
    expect(OPENROUTER_MODEL).toContain('latest');
  });

  it('tests an OpenRouter key against the same model used for generation', async () => {
    generateObjectMock.mockResolvedValue({ object: { ok: true } });

    await expect(testOpenRouterKey('fake-key')).resolves.toBe(true);
    expect(generateObjectMock.mock.calls[0][0].model.modelId).toBe(OPENROUTER_MODEL);

    generateObjectMock.mockRejectedValue(new Error('401'));
    await expect(testOpenRouterKey('fake-key')).resolves.toBe(false);
  });

  it('includes explicit demographic parsing instructions in the system prompt', async () => {
    generateObjectMock.mockResolvedValue({
      object: { patient: {}, medicines: [], lab_tests: [], follow_up_questions: [] },
    });

    await parsePrescriptionUpdate('gemini', 'fake-key', null, { type: 'text', text: 'Ayush 30 M' });

    const call = generateObjectMock.mock.calls[0][0];
    expect(call.system).toContain('Name Age Gender');
    expect(call.system).toContain('Do not interpret demographics as medicine');
    expect(call.messages[0].content[1].text).toContain('Ayush 30 M');
  });

  it('corrects demographic-only text when model misclassifies it as a medicine', async () => {
    generateObjectMock.mockResolvedValue({
      object: {
        patient: {},
        medicines: [{ name: 'Ayush 30mg', dosage: '30mg' }],
        lab_tests: [],
        follow_up_questions: [],
      },
    });

    const parsed = await parsePrescriptionUpdate('gemini', 'fake-key', null, {
      type: 'text',
      text: 'Ayush 30 M',
    });

    expect(parsed.patient).toEqual({ name: 'Ayush', age: 30, gender: 'M' });
    expect(parsed.medicines).toEqual([]);
    expect(parsed.follow_up_questions).toContain('Please confirm patient name, age, and gender.');
  });
});
