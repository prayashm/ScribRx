export interface ZeroRetentionOptions {
  /** OpenRouter endpoint tags. When set, no other host may serve the request. */
  only?: string[];
  temperature?: number;
  maxTokens?: number;
}

/**
 * The AI SDK has no option for OpenRouter's routing settings, so this adds them to
 * each request. It restricts routing to hosts that keep no prompts and don't train
 * on them. Strict schema mode is off because the prescription schema has optional
 * fields, which some hosts reject in strict mode.
 */
export function withZeroRetention(
  options: ZeroRetentionOptions = {},
  baseFetch: typeof globalThis.fetch = (input, init) => globalThis.fetch(input, init)
): typeof globalThis.fetch {
  return (input, init) => {
    if (typeof init?.body !== 'string') return baseFetch(input, init);

    const body = JSON.parse(init.body);
    if (body.response_format?.json_schema) body.response_format.json_schema.strict = false;
    if (options.temperature !== undefined) body.temperature = options.temperature;
    if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
    body.provider = {
      zdr: true,
      data_collection: 'deny',
      require_parameters: true,
      ...(options.only ? { only: options.only, allow_fallbacks: false } : {}),
    };

    return baseFetch(input, { ...init, body: JSON.stringify(body) });
  };
}
