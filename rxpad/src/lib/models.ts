import { getConfig, saveConfig } from './db';

export type AIProvider = 'gemini' | 'openrouter';

export interface ModelOption {
  id: string;
  name: string;
}

/** Stored model value that means "use the newest Flash model the provider offers". */
export const AUTO_MODEL = 'auto';

/** Used only when the live model list is not available. */
const FALLBACK_MODELS: Record<AIProvider, string> = {
  gemini: 'gemini-3.8-flash',
  openrouter: 'google/gemini-3.8-flash',
};

const MODEL_CONFIG_KEYS: Record<AIProvider, string> = {
  gemini: 'geminiModel',
  openrouter: 'openrouterModel',
};

const LIST_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NOT_TEXT_MODELS = /image|tts|embedding|live|audio|robotics|computer-use/;

interface CachedList {
  fetchedAt: number;
  models: ModelOption[];
}

function bareId(id: string): string {
  return id.replace(/^google\//, '');
}

/** "gemini-3.8-flash" -> 3.8. Returns -1 when the id has no numeric version. */
function modelVersion(id: string): number {
  const match = bareId(id).match(/^gemini-(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : -1;
}

function newestFirst(models: ModelOption[]): ModelOption[] {
  return [...models].sort((a, b) => modelVersion(b.id) - modelVersion(a.id) || a.id.localeCompare(b.id));
}

async function fetchOpenRouterModels(): Promise<ModelOption[]> {
  const res = await fetch('https://openrouter.ai/api/v1/models');
  if (!res.ok) throw new Error(`OpenRouter model list failed (${res.status})`);
  const { data } = await res.json();

  return (data as any[])
    .filter(
      (m) =>
        typeof m.id === 'string' &&
        m.id.startsWith('google/gemini-') &&
        !m.id.includes(':') &&
        // Voice notes need audio input. generateObject needs structured outputs.
        m.architecture?.input_modalities?.includes('audio') &&
        m.supported_parameters?.includes('structured_outputs')
    )
    .map((m) => ({ id: m.id, name: String(m.name || m.id).replace(/^Google:\s*/, '') }));
}

async function fetchGeminiModels(apiKey: string): Promise<ModelOption[]> {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!res.ok) throw new Error(`Gemini model list failed (${res.status})`);
  const { models } = await res.json();

  return ((models || []) as any[])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName || m.name }))
    .filter((m) => m.id.startsWith('gemini-') && !NOT_TEXT_MODELS.test(m.id));
}

/**
 * Returns the models the provider offers now, newest first.
 * The list is cached for one day. Returns an empty list if the provider cannot be reached.
 */
export async function listModels(provider: AIProvider, apiKey: string, refresh = false): Promise<ModelOption[]> {
  const cacheKey = `modelList-${provider}`;
  let cached: CachedList | null = null;
  try {
    cached = await getConfig<CachedList>(cacheKey);
  } catch {
    // No storage: continue without a cache.
  }
  if (!refresh && cached && Date.now() - cached.fetchedAt < LIST_CACHE_TTL_MS) {
    return cached.models;
  }

  try {
    const fetched = provider === 'openrouter' ? await fetchOpenRouterModels() : await fetchGeminiModels(apiKey);
    const models = newestFirst(fetched);
    if (models.length > 0) {
      await saveConfig(cacheKey, { fetchedAt: Date.now(), models }).catch(() => {});
      return models;
    }
  } catch {
    // Network or provider error: use the stale list below.
  }
  return cached?.models ?? [];
}

/** Picks the newest stable Flash model, for example "gemini-3.8-flash". */
export function pickLatestFlash(models: ModelOption[]): string | null {
  const flash = models.filter((m) => /^gemini-\d+(\.\d+)?-flash$/.test(bareId(m.id)));
  return newestFirst(flash)[0]?.id ?? null;
}

export async function getModelPreference(provider: AIProvider): Promise<string> {
  try {
    return (await getConfig<string>(MODEL_CONFIG_KEYS[provider])) || AUTO_MODEL;
  } catch {
    return AUTO_MODEL;
  }
}

export async function saveModelPreference(provider: AIProvider, modelId: string): Promise<void> {
  await saveConfig(MODEL_CONFIG_KEYS[provider], modelId);
}

/** Returns the model id to send to the provider. */
export async function resolveModelId(provider: AIProvider, apiKey: string): Promise<string> {
  const preference = await getModelPreference(provider);
  if (preference !== AUTO_MODEL) return preference;

  const models = await listModels(provider, apiKey);
  return pickLatestFlash(models) ?? FALLBACK_MODELS[provider];
}
