import { PrescriptionDraftSchema, type PrescriptionDraft } from '../schemas/prescription';

export function getHostedAIUrl(): string | undefined {
  return import.meta.env?.VITE_AI_PROXY_URL || undefined;
}

const OWN_KEY_HINT = 'You can also add your own API key under Advanced in Settings.';

const ERROR_MESSAGES: Record<string, string> = {
  ip_limit: `You've reached today's free limit. It resets tomorrow. ${OWN_KEY_HINT}`,
  global_limit: `Free AI capacity is used up for today. Please try again tomorrow. ${OWN_KEY_HINT}`,
  capacity: `Free AI capacity is used up for today. Please try again tomorrow. ${OWN_KEY_HINT}`,
};

const GENERIC_ERROR = "Couldn't reach the AI service. Please try again.";

export async function parseWithHostedAI(
  currentState: PrescriptionDraft | null,
  text: string
): Promise<PrescriptionDraft> {
  const url = getHostedAIUrl();
  if (!url) throw new Error('ScribRx AI is not available in this build. Add your own API key in Settings.');

  let response: Response;
  try {
    response = await fetch(`${url.replace(/\/$/, '')}/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, currentState }),
    });
  } catch {
    throw new Error(GENERIC_ERROR);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(ERROR_MESSAGES[data?.error] ?? GENERIC_ERROR);
  return PrescriptionDraftSchema.parse(data.draft);
}
