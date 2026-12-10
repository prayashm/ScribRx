import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CASES } from './cases';
import { formatReport, MODELS, runEval } from './run';

// Calls real models and spends real credits, so it only runs through `npm run eval`.
const apiKey = process.env.OPENROUTER_API_KEY?.trim();
const maxCostUsd = Number(process.env.EVAL_MAX_COST_USD ?? 3);

it.skipIf(!apiKey)('compares models on prescription parsing', async () => {
  if (!apiKey!.startsWith('sk-or-')) {
    throw new Error('OPENROUTER_API_KEY is not an OpenRouter key. OpenRouter keys start with "sk-or-".');
  }

  const total = CASES.length * MODELS.length * 2;
  let done = 0;

  const { results, stoppedForCost } = await runEval({
    apiKey: apiKey!,
    cases: CASES,
    models: MODELS,
    repeats: 2,
    concurrency: 4,
    maxCostUsd,
    onResult: (r) => {
      done += 1;
      const status = r.error ? 'ERROR' : r.failures.length ? `${r.failures.length} failed` : 'ok';
      console.log(`[${done}/${total}] ${r.model} ${r.caseId}: ${status}`);
    },
  });

  mkdirSync('evals/results', { recursive: true });
  writeFileSync('evals/results/latest.json', JSON.stringify(results, null, 2));
  writeFileSync('evals/results/latest.md', formatReport(results));
  console.log(`\n${formatReport(results)}`);
  if (stoppedForCost) console.log(`Stopped early at the $${maxCostUsd} cost limit.`);

  expect(results.some((r) => !r.error), 'every request failed, see the errors above').toBe(true);
});
