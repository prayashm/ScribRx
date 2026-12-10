import { createOpenAI } from '@ai-sdk/openai';
import { parseWithModel } from '../src/lib/gemini';
import { mergeDraft } from '../src/pages/NewRx';
import type { EvalCase } from './cases';
import { scoreDraft, type Failure } from './score';

export interface ModelConfig {
  label: string;
  id: string;
  /** OpenRouter endpoint tag, so the run uses exactly one host. */
  endpoint: string;
  /** USD per million tokens, for cost tracking. */
  inputPrice: number;
  outputPrice: number;
}

// Cheapest first, so a run stopped by the cost limit still covers the most candidates.
// Every model except the Gemini baseline has no safety retention on this endpoint.
export const MODELS: ModelConfig[] = [
  { label: 'Claude Haiku 5.5 / Vertex', id: 'anthropic/claude-haiku-5.5', endpoint: 'google-vertex/global', inputPrice: 0.1, outputPrice: 0.5 },
  { label: 'DeepSeek V4.1 Flash / DeepInfra', id: 'deepseek/deepseek-v4.1-flash', endpoint: 'deepinfra/fp8', inputPrice: 0.14, outputPrice: 0.42 },
  { label: 'DeepSeek V4 Pro / DeepInfra', id: 'deepseek/deepseek-v4-pro', endpoint: 'deepinfra/fp8/flex', inputPrice: 1.04, outputPrice: 2.08 },
  { label: 'Gemini 3.8 Flash / Vertex (baseline, has safety retention)', id: 'google/gemini-3.8-flash', endpoint: 'google-vertex/global', inputPrice: 0.75, outputPrice: 3.75 },
  { label: 'GPT-6.1 Terra / Azure', id: 'openai/gpt-6.1-terra', endpoint: 'azure', inputPrice: 1, outputPrice: 5 },
  { label: 'Claude Sonnet 5.5 / Vertex', id: 'anthropic/claude-sonnet-5.5', endpoint: 'google-vertex/global', inputPrice: 2, outputPrice: 10 },
];

export interface CaseResult {
  model: string;
  caseId: string;
  category: EvalCase['category'];
  repeat: number;
  failures: Failure[];
  error?: string;
  servedBy?: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  output?: unknown;
}

export interface RunOptions {
  apiKey: string;
  cases: EvalCase[];
  models: ModelConfig[];
  repeats: number;
  concurrency: number;
  maxCostUsd: number;
  fetch?: typeof globalThis.fetch;
  onResult?: (result: CaseResult) => void;
}

async function runCase(
  options: RunOptions,
  config: ModelConfig,
  evalCase: EvalCase,
  repeat: number
): Promise<CaseResult> {
  const baseFetch = options.fetch ?? globalThis.fetch;
  const usage = { input: 0, output: 0, servedBy: undefined as string | undefined };

  // The AI SDK has no option for OpenRouter's routing settings, so add them to the
  // request here and read the serving host and token usage from the response.
  const routedFetch: typeof globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    const response = await baseFetch(url, {
      ...init,
      body: JSON.stringify({
        ...body,
        temperature: 0,
        provider: {
          zdr: true,
          data_collection: 'deny',
          only: [config.endpoint],
          allow_fallbacks: false,
          require_parameters: true,
        },
      }),
    });
    if (response.ok) {
      const data = await response.clone().json();
      usage.input += data.usage?.prompt_tokens ?? 0;
      usage.output += data.usage?.completion_tokens ?? 0;
      usage.servedBy = data.provider ?? usage.servedBy;
    }
    return response;
  };

  const model = createOpenAI({
    apiKey: options.apiKey,
    baseURL: 'https://openrouter.ai/api/v1',
    headers: { 'X-Title': 'ScribRx eval' },
    fetch: routedFetch,
  }).chat(config.id);

  const started = Date.now();
  let failures: Failure[] = [];
  let error: string | undefined;
  let output: unknown;

  try {
    const parsed = await parseWithModel(model, evalCase.current ?? null, { type: 'text', text: evalCase.input });
    const draft = evalCase.current ? mergeDraft(evalCase.current, parsed) : parsed;
    output = draft;
    failures = scoreDraft(evalCase.expect, draft);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  return {
    model: config.label,
    caseId: evalCase.id,
    category: evalCase.category,
    repeat,
    failures,
    error,
    servedBy: usage.servedBy,
    latencyMs: Date.now() - started,
    inputTokens: usage.input,
    outputTokens: usage.output,
    costUsd: (usage.input * config.inputPrice + usage.output * config.outputPrice) / 1_000_000,
    output,
  };
}

export async function runEval(options: RunOptions): Promise<{ results: CaseResult[]; stoppedForCost: boolean }> {
  const queue = options.models.flatMap((config) =>
    options.cases.flatMap((evalCase) =>
      Array.from({ length: options.repeats }, (_, repeat) => ({ config, evalCase, repeat }))
    )
  );
  const results: CaseResult[] = [];
  let spent = 0;
  let stoppedForCost = false;

  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) {
      if (spent >= options.maxCostUsd) {
        stoppedForCost = true;
        return;
      }
      const result = await runCase(options, item.config, item.evalCase, item.repeat);
      spent += result.costUsd;
      results.push(result);
      options.onResult?.(result);
    }
  }

  await Promise.all(Array.from({ length: options.concurrency }, worker));
  return { results, stoppedForCost };
}

export function summarize(results: CaseResult[]) {
  const labels = [...new Set(results.map((r) => r.model))];
  return labels.map((model) => {
    const rows = results.filter((r) => r.model === model);
    const completed = rows.filter((r) => !r.error);
    const count = (severity: Failure['severity']) =>
      rows.reduce((total, r) => total + r.failures.filter((f) => f.severity === severity).length, 0);
    const average = (value: (r: CaseResult) => number) =>
      completed.length ? completed.reduce((total, r) => total + value(r), 0) / completed.length : 0;

    return {
      model,
      runs: rows.length,
      clean: rows.filter((r) => !r.error && r.failures.length === 0).length,
      noCritical: rows.filter((r) => !r.error && !r.failures.some((f) => f.severity === 'critical')).length,
      errors: rows.length - completed.length,
      critical: count('critical'),
      major: count('major'),
      minor: count('minor'),
      avgLatencyMs: Math.round(average((r) => r.latencyMs)),
      avgCostPerMessageUsd: average((r) => r.costUsd),
      totalCostUsd: rows.reduce((total, r) => total + r.costUsd, 0),
      servedBy: [...new Set(rows.map((r) => r.servedBy).filter(Boolean))],
    };
  });
}

export function formatReport(results: CaseResult[]): string {
  const lines = ['# Prescription parsing eval', ''];

  for (const s of summarize(results)) {
    lines.push(
      `## ${s.model}`,
      `- Served by: ${s.servedBy.join(', ') || 'none'}`,
      `- No critical failure: ${s.noCritical}/${s.runs} (fully clean: ${s.clean}, errors: ${s.errors})`,
      `- Failures: ${s.critical} critical, ${s.major} major, ${s.minor} minor`,
      `- Average: ${s.avgLatencyMs} ms, $${s.avgCostPerMessageUsd.toFixed(5)} per message (total $${s.totalCostUsd.toFixed(3)})`,
      ''
    );
    for (const r of results.filter((row) => row.model === s.model)) {
      if (r.error) lines.push(`- ERROR ${r.caseId} #${r.repeat}: ${r.error.slice(0, 300)}`);
      for (const f of r.failures) lines.push(`- ${f.severity} ${r.caseId} #${r.repeat}: ${f.message}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
