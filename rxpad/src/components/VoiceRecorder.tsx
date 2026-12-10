import { useEffect, useRef, useState } from 'preact/hooks';

interface Props {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

interface SpeechResult {
  isFinal: boolean;
  0: { transcript: string };
}

const STOP_TIMEOUT_MS = 3000;

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': 'Microphone access denied. Allow it in your browser settings.',
  'service-not-allowed': 'Microphone access denied. Allow it in your browser settings.',
  'audio-capture': 'No microphone found.',
  'no-speech': "Didn't catch that. Please try again.",
};

// Browsers report 'network' when they can't reach their speech service. Some Chromium
// browsers, such as Brave, report it every time, even when the device is online.
function getNetworkErrorMessage() {
  return navigator.onLine === false
    ? 'Voice input needs an internet connection.'
    : "Couldn't reach this browser's speech service. Try Chrome or Safari, or type instead.";
}

function getSpeechRecognition() {
  return (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
}

function isRepeatOf(text: string, earlier: string) {
  return text.toLowerCase().startsWith(earlier.toLowerCase());
}

/**
 * Combines speech results into text. Android Chrome repeats everything said so
 * far in each new result, so with `cumulative` a result that extends the previous
 * one replaces it instead of being added to it.
 */
export function buildTranscript(results: ArrayLike<SpeechResult>, cumulative = false) {
  const finals: string[] = [];
  const interims: string[] = [];

  for (const result of Array.from(results)) {
    const text = result[0].transcript.trim();
    if (!text) continue;

    if (!result.isFinal) {
      interims.push(text);
    } else if (cumulative && finals.length > 0 && isRepeatOf(text, finals[finals.length - 1])) {
      finals[finals.length - 1] = text;
    } else {
      finals.push(text);
    }
  }

  const interim = interims.join(' ');
  if (cumulative && interim && finals.length > 0 && isRepeatOf(interim, finals[finals.length - 1])) {
    finals.pop();
  }

  return { final: finals.join(' '), interim };
}

function formatTime(seconds: number) {
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export function VoiceRecorder({ onTranscript, disabled }: Props) {
  const [state, setState] = useState<'idle' | 'listening' | 'stopping'>('idle');
  const [interim, setInterim] = useState('');
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef('');
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  function clearTimers() {
    if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    durationTimerRef.current = null;
    stopTimerRef.current = null;
  }

  function detach() {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
    }
    recognitionRef.current = null;
    return recognition;
  }

  // Runs once the browser has finished, so words still being processed when the
  // doctor tapped stop are included.
  function finish() {
    clearTimers();
    detach();
    setState('idle');
    setInterim('');
    setDuration(0);
    const text = transcriptRef.current.trim();
    transcriptRef.current = '';
    if (text) onTranscriptRef.current(text);
  }

  useEffect(
    () => () => {
      clearTimers();
      detach()?.abort();
    },
    []
  );

  const SpeechRecognition = getSpeechRecognition();
  if (!SpeechRecognition) return null;

  function handleStart() {
    setError('');
    transcriptRef.current = '';
    setInterim('');

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-IN';
      const cumulative = /Android/i.test(navigator.userAgent);

      recognition.onresult = (event: any) => {
        const transcript = buildTranscript(event.results, cumulative);
        transcriptRef.current = [transcript.final, transcript.interim].filter(Boolean).join(' ');
        setInterim(transcript.interim);
      };
      recognition.onerror = (event: any) => {
        console.error('Speech recognition error:', event.error);
        const message = event.error === 'network' ? getNetworkErrorMessage() : ERROR_MESSAGES[event.error];
        if (message) setError(message);
      };
      recognition.onend = finish;

      recognition.start();
      recognitionRef.current = recognition;
      setState('listening');
      setDuration(0);
      durationTimerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } catch (err) {
      console.error('Could not start speech recognition:', err);
      setError('Could not start voice input. Please try again.');
    }
  }

  function handleStop() {
    setState('stopping');
    if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    durationTimerRef.current = null;
    stopTimerRef.current = setTimeout(finish, STOP_TIMEOUT_MS);
    try {
      recognitionRef.current?.stop();
    } catch {
      finish();
    }
  }

  return (
    <>
      {(state !== 'idle' || error) && (
        <div class="absolute bottom-full left-0 right-0 px-4 py-2 bg-white border-t text-sm" aria-live="polite">
          {error ? (
            <div class="flex items-center justify-between gap-3">
              <p class="text-red-600">{error}</p>
              <button onClick={() => setError('')} class="text-gray-500 underline shrink-0">
                Dismiss
              </button>
            </div>
          ) : (
            <div class="flex items-center gap-2 text-gray-700">
              <span class="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse shrink-0" />
              <span class="font-medium shrink-0">
                {state === 'stopping' ? 'Finishing...' : `Listening ${formatTime(duration)}`}
              </span>
              {interim && <span class="text-gray-400 italic truncate">{interim}</span>}
            </div>
          )}
        </div>
      )}
      {state === 'idle' ? (
        <button
          onClick={handleStart}
          disabled={disabled}
          class="w-10 h-10 rounded-full bg-gray-100 text-gray-700 flex items-center justify-center shrink-0 disabled:opacity-40"
          aria-label="Start dictation"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        </button>
      ) : (
        <button
          onClick={handleStop}
          disabled={state === 'stopping'}
          class="w-10 h-10 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0 disabled:opacity-60"
          aria-label="Stop dictation"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
        </button>
      )}
    </>
  );
}
