import { describe, expect, it, vi } from 'vitest';
import { CASES, type EvalCase } from '../../evals/cases';
import { formatReport, MODELS, runEval, summarize } from '../../evals/run';
import { scoreDraft } from '../../evals/score';
import type { PrescriptionDraft } from '../schemas/prescription';

const draft = (overrides: Partial<PrescriptionDraft>): PrescriptionDraft => ({
  patient: {},
  medicines: [],
  lab_tests: [],
  follow_up_questions: [],
  ...overrides,
});

const dolo = { name: /dolo/i, dose: /650/, frequency: /BD/, duration: /3 days/ };

describe('eval scoring', () => {
  it('passes a correct prescription', () => {
    const actual = draft({ medicines: [{ name: 'Dolo 650', frequency: 'BD', duration: '3 days' }] });

    expect(scoreDraft({ medicines: [dolo] }, actual)).toEqual([]);
  });

  it('treats wrong, missing, and extra medicines as critical', () => {
    const wrongDuration = draft({ medicines: [{ name: 'Dolo 650', frequency: 'BD', duration: '5 days' }] });
    const extra = draft({
      medicines: [
        { name: 'Dolo 650', frequency: 'BD', duration: '3 days' },
        { name: 'Alprazolam' },
      ],
    });

    expect(scoreDraft({ medicines: [dolo] }, wrongDuration)[0].severity).toBe('critical');
    expect(scoreDraft({ medicines: [dolo] }, draft({}))[0].message).toContain('missing medicine');
    expect(scoreDraft({ medicines: [dolo] }, extra)[0].message).toContain('extra medicine');
  });

  it('fails details the doctor never gave', () => {
    const actual = draft({ medicines: [{ name: 'Dolo', frequency: 'BD' }], diagnosis: 'Fever' });
    const expected = { medicines: [{ name: /dolo/i, frequency: null }], noDiagnosis: true };

    expect(scoreDraft(expected, actual).map((f) => f.message)).toEqual([
      'Dolo: invented frequency "BD"',
      'invented diagnosis "Fever"',
    ]);
  });

  it('keeps every case id unique', () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  });
});

describe('eval runner', () => {
  const evalCase: EvalCase = {
    id: 'dolo',
    category: 'brands',
    input: 'Tab Dolo 650 BD x 3 days',
    expect: { medicines: [dolo] },
  };

  const completion = (content: string) =>
    new Response(
      JSON.stringify({
        id: 'test',
        created: 1,
        model: 'test',
        provider: 'DeepInfra',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000, total_tokens: 2_000_000 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  const answer = JSON.stringify({ patient: {}, medicines: [{ name: 'Dolo 650', frequency: 'BD', duration: '3 days' }] });
  const options = { apiKey: 'test-key', cases: [evalCase], models: [MODELS[0]], repeats: 1, concurrency: 1, maxCostUsd: 100 };

  it('sends zero-retention routing and scores the response', async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => completion(answer));

    const { results } = await runEval({ ...options, fetch });

    expect(String(fetch.mock.calls[0][0])).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).provider).toEqual({
      zdr: true,
      data_collection: 'deny',
      only: ['google-vertex/global'],
      allow_fallbacks: false,
      require_parameters: true,
    });
    expect(results[0]).toMatchObject({ failures: [], servedBy: 'DeepInfra' });
    expect(results[0].costUsd).toBeCloseTo(0.6);
    expect(summarize(results)[0]).toMatchObject({ clean: 1, errors: 0 });
  });

  it('records API errors without exposing the key', async () => {
    const fetch = vi.fn(async () => new Response('{"error":{"message":"No endpoints found"}}', { status: 404 }));

    const { results } = await runEval({ ...options, fetch });

    expect(results[0].error).toContain('No endpoints found');
    expect(formatReport(results)).toContain('ERROR dolo');
    expect(JSON.stringify(results)).not.toContain('test-key');
  });

  it('stops starting new requests once the cost limit is reached', async () => {
    const fetch = vi.fn(async () => completion(answer));

    const { results, stoppedForCost } = await runEval({ ...options, repeats: 3, maxCostUsd: 0.1, fetch });

    expect(results).toHaveLength(1);
    expect(stoppedForCost).toBe(true);
  });
});
