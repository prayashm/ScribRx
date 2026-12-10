import { useState, useRef, useEffect } from 'preact/hooks';
import { VoiceRecorder } from './VoiceRecorder';

interface Props {
  onSend: (text: string) => void;
  disabled?: boolean;
}

export function ChatInput({ onSend, disabled }: Props) {
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (text) el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  }, [text]);

  function handleSubmit() {
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText('');
  }

  // Dictation lands in the text box, not straight in the chat, so the doctor can
  // correct misheard drug names and doses before sending.
  function handleTranscript(transcript: string) {
    setText((current) => (current.trim() ? `${current.trimEnd()} ${transcript}` : transcript));
    textareaRef.current?.focus();
  }

  return (
    <div class="relative flex items-end gap-2 px-3 py-2 bg-white border-t">
      <textarea
        ref={textareaRef}
        class="flex-1 bg-gray-100 rounded-2xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-400 resize-none overflow-hidden"
        placeholder="Type or dictate a prescription..."
        value={text}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        disabled={disabled}
        rows={1}
        style="max-height: 120px;"
      />
      <VoiceRecorder onTranscript={handleTranscript} disabled={disabled} />
      <button
        onClick={handleSubmit}
        disabled={disabled || !text.trim()}
        style="background: #1e3a5f" class="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 disabled:bg-gray-300"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
          <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
        </svg>
      </button>
    </div>
  );
}
