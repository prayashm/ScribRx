import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import { parseWithModel } from '../src/lib/gemini';
import { withZeroRetention } from '../src/lib/zeroRetention';
import { PrescriptionDraftSchema } from '../src/schemas/prescription';
import type { UsageRequest, UsageResult } from './limiter';

export { UsageLimiter } from './limiter';

export interface Env {
  OPENROUTER_API_KEY: string;
  IP_HASH_SALT: string;
  MODEL: string;
  /** Comma-separated OpenRouter endpoint tags. */
  ENDPOINTS: string;
  /** Comma-separated origins allowed to call this Worker. */
  ALLOWED_ORIGINS: string;
  IP_DAILY_LIMIT: string;
  GLOBAL_DAILY_LIMIT: string;
  USAGE_LIMITER: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(url: string, init: RequestInit): Promise<Response> };
  };
}

const MAX_BODY_BYTES = 16_000;
const MAX_OUTPUT_TOKENS = 2_000;

const ParseRequestSchema = z.object({
  text: z.string().trim().min(1).max(4_000),
  currentState: PrescriptionDraftSchema.nullable(),
});

function statusOf(err: unknown): number | undefined {
  const error = err as { statusCode?: number; lastError?: { statusCode?: number } };
  return error?.statusCode ?? error?.lastError?.statusCode;
}

async function hashIp(ip: string, day: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${day}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function checkUsage(request: Request, env: Env): Promise<UsageResult> {
  const day = new Date().toISOString().slice(0, 10);
  const usage: UsageRequest = {
    day,
    ipHash: await hashIp(request.headers.get('CF-Connecting-IP') ?? 'unknown', day, env.IP_HASH_SALT),
    ipDailyLimit: Number(env.IP_DAILY_LIMIT),
    globalDailyLimit: Number(env.GLOBAL_DAILY_LIMIT),
  };
  const limiter = env.USAGE_LIMITER.get(env.USAGE_LIMITER.idFromName('global'));
  const response = await limiter.fetch('https://limiter/consume', { method: 'POST', body: JSON.stringify(usage) });
  return response.json();
}

export async function handleRequest(
  request: Request,
  env: Env,
  fetchImpl: typeof globalThis.fetch = (input, init) => globalThis.fetch(input, init)
): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!allowedOrigins.includes(origin)) return Response.json({ error: 'forbidden' }, { status: 403 });

  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
  const reply = (body: object, status = 200) => Response.json(body, { status, headers });

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/parse') {
    return reply({ error: 'not_found' }, 404);
  }

  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return reply({ error: 'too_large' }, 413);

  let input: z.infer<typeof ParseRequestSchema>;
  try {
    input = ParseRequestSchema.parse(JSON.parse(raw));
  } catch {
    return reply({ error: 'invalid_request' }, 400);
  }

  const usage = await checkUsage(request, env);
  if (!usage.allowed) return reply({ error: usage.reason }, 429);

  // The model, prompt, schema, and output limit are all fixed here so this can't be
  // used as a general-purpose AI proxy. Never log request text: it is patient data.
  const model = createOpenAI({
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: 'https://openrouter.ai/api/v1',
    headers: { 'X-Title': 'ScribRx' },
    fetch: withZeroRetention(
      {
        only: env.ENDPOINTS.split(',').map((e) => e.trim()),
        temperature: 0,
        maxTokens: MAX_OUTPUT_TOKENS,
      },
      fetchImpl
    ),
  }).chat(env.MODEL);

  try {
    const draft = await parseWithModel(model, input.currentState, { type: 'text', text: input.text });
    return reply({ draft });
  } catch (err) {
    const status = statusOf(err);
    console.error('AI request failed', status ?? 'no status');
    // OpenRouter returns these once the key's spending cap has been reached.
    if (status === 402 || status === 403) return reply({ error: 'capacity' }, 503);
    return reply({ error: 'ai_unavailable' }, 502);
  }
}

export default {
  fetch: (request: Request, env: Env) => handleRequest(request, env),
};
