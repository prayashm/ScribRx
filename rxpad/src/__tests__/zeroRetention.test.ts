import { describe, expect, it, vi } from 'vitest';
import { withZeroRetention } from '../lib/zeroRetention';

const send = async (options: Parameters<typeof withZeroRetention>[0], body: object) => {
  const baseFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response('{}'));
  await withZeroRetention(options, baseFetch)('https://example.test', { method: 'POST', body: JSON.stringify(body) });
  return JSON.parse(String(baseFetch.mock.calls[0][1]?.body));
};

describe('withZeroRetention', () => {
  it('blocks retention and training on every request', async () => {
    const body = await send({}, { model: 'm' });

    expect(body.model).toBe('m');
    expect(body.provider).toEqual({ zdr: true, data_collection: 'deny', require_parameters: true });
  });

  it('pins hosts without fallbacks and applies model settings', async () => {
    const body = await send({ only: ['deepinfra/fp8'], temperature: 0, maxTokens: 100 }, {});

    expect(body.provider).toMatchObject({ only: ['deepinfra/fp8'], allow_fallbacks: false, zdr: true });
    expect(body.temperature).toBe(0);
    expect(body.max_tokens).toBe(100);
  });

  it('turns off strict schema mode', async () => {
    const body = await send({}, { response_format: { type: 'json_schema', json_schema: { strict: true, name: 'x' } } });

    expect(body.response_format.json_schema).toEqual({ strict: false, name: 'x' });
  });

  it('passes through requests without a JSON body', async () => {
    const baseFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response('{}'));

    await withZeroRetention({}, baseFetch)('https://example.test');

    expect(baseFetch).toHaveBeenCalledWith('https://example.test', undefined);
  });
});
