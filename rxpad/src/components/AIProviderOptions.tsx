import type { ComponentChildren } from 'preact';
import { getHostedAIUrl } from '../lib/hostedAI';
import type { AIProvider } from '../lib/gemini';

interface Props {
  provider: AIProvider;
  onSelectHosted: () => void;
  /** The own-key controls, shown under Advanced when hosted AI is available. */
  children: ComponentChildren;
}

export function AIProviderOptions({ provider, onSelectHosted, children }: Props) {
  if (!getHostedAIUrl()) return <>{children}</>;

  const selected = provider === 'hosted';
  return (
    <>
      <button
        type="button"
        onClick={onSelectHosted}
        aria-pressed={selected}
        class={`w-full text-left rounded-lg border p-3 mb-3 ${selected ? 'border-blue-600 bg-blue-50' : 'border-gray-300 bg-white'}`}
      >
        <span class="block text-sm font-semibold text-gray-900">ScribRx AI {selected && '✓'}</span>
        <span class="block text-xs text-gray-600 mt-1">
          Nothing to set up. Prescription text passes through ScribRx to an AI service that doesn't keep it or train on it.
        </span>
      </button>
      <details open={!selected} class="mb-3">
        <summary class="text-sm font-medium text-gray-700 cursor-pointer">Advanced: use your own API key</summary>
        <p class="text-xs text-gray-600 mt-2 mb-3">
          Free forever, with no limits from ScribRx. Prescription text goes straight from this device to your provider and
          never reaches ScribRx. Your provider's terms apply, and free keys may allow training on your data.
        </p>
        {children}
      </details>
    </>
  );
}
