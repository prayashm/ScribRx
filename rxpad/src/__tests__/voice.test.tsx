/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { ChatInput } from '../components/ChatInput';
import { buildTranscript } from '../components/VoiceRecorder';

class FakeSpeechRecognition {
  static last: FakeSpeechRecognition;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  lang = '';
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    FakeSpeechRecognition.last = this;
  }
}

function speechResult(transcript: string, isFinal = true) {
  return { isFinal, 0: { transcript } };
}

function emit(...results: ReturnType<typeof speechResult>[]) {
  FakeSpeechRecognition.last.onresult?.({ results });
}

const textbox = () => screen.getByRole('textbox') as HTMLTextAreaElement;

describe('buildTranscript', () => {
  it('joins final results and keeps interim text separate', () => {
    const results = [speechResult('Tab Dolo 650 '), speechResult('twice daily'), speechResult('for three', false)];

    expect(buildTranscript(results)).toEqual({ final: 'Tab Dolo 650 twice daily', interim: 'for three' });
  });

  it('collapses the repeated results Android Chrome produces', () => {
    const results = [speechResult('Tab Dolo'), speechResult('Tab Dolo 650'), speechResult('Tab Dolo 650 BD', false)];

    expect(buildTranscript(results, true)).toEqual({ final: '', interim: 'Tab Dolo 650 BD' });
    expect(buildTranscript(results.slice(0, 2), true)).toEqual({ final: 'Tab Dolo 650', interim: '' });
  });

  it('keeps genuinely repeated phrases on other browsers', () => {
    expect(buildTranscript([speechResult('Tab Dolo'), speechResult('Tab Dolo 650')]).final).toBe(
      'Tab Dolo Tab Dolo 650'
    );
  });
});

describe('ChatInput dictation', () => {
  beforeEach(() => {
    vi.stubGlobal('SpeechRecognition', FakeSpeechRecognition);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits for the browser to finish so the last words are kept, and does not auto-send', async () => {
    const onSend = vi.fn();
    render(<ChatInput onSend={onSend} />);

    fireEvent.click(screen.getByLabelText('Start dictation'));
    emit(speechResult('Tab Dolo'));
    fireEvent.click(await screen.findByLabelText('Stop dictation'));

    expect(FakeSpeechRecognition.last.stop).toHaveBeenCalled();
    expect(textbox().value).toBe('');

    emit(speechResult('Tab Dolo'), speechResult('650 BD'));
    FakeSpeechRecognition.last.onend?.();

    await screen.findByLabelText('Start dictation');
    expect(textbox().value).toBe('Tab Dolo 650 BD');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('adds dictation after text the doctor already typed', async () => {
    render(<ChatInput onSend={vi.fn()} />);
    fireEvent.input(textbox(), { target: { value: 'Ayush 30 M' } });

    fireEvent.click(screen.getByLabelText('Start dictation'));
    emit(speechResult('fever two days'));
    FakeSpeechRecognition.last.onend?.();

    await screen.findByLabelText('Start dictation');
    expect(textbox().value).toBe('Ayush 30 M fever two days');
  });

  it('returns to idle if the browser never reports that it stopped', async () => {
    vi.useFakeTimers();
    render(<ChatInput onSend={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Start dictation'));
    emit(speechResult('Tab Dolo'));
    await vi.advanceTimersByTimeAsync(0);
    fireEvent.click(screen.getByLabelText('Stop dictation'));
    await vi.advanceTimersByTimeAsync(3000);

    expect(textbox().value).toBe('Tab Dolo');
    expect(screen.getByLabelText('Start dictation')).toBeTruthy();
  });

  it('explains when microphone access is denied', async () => {
    render(<ChatInput onSend={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Start dictation'));
    FakeSpeechRecognition.last.onerror?.({ error: 'not-allowed' });
    FakeSpeechRecognition.last.onend?.();

    expect(await screen.findByText(/Microphone access denied/)).toBeTruthy();
    expect(screen.getByLabelText('Start dictation')).toBeTruthy();
  });

  it('does not blame the internet when an online browser cannot reach its speech service', async () => {
    render(<ChatInput onSend={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Start dictation'));
    FakeSpeechRecognition.last.onerror?.({ error: 'network' });
    FakeSpeechRecognition.last.onend?.();

    expect(await screen.findByText(/Try Chrome or Safari, or type instead/)).toBeTruthy();
  });

  it('asks for a connection when the device is offline', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<ChatInput onSend={vi.fn()} />);

    fireEvent.click(screen.getByLabelText('Start dictation'));
    FakeSpeechRecognition.last.onerror?.({ error: 'network' });
    FakeSpeechRecognition.last.onend?.();

    expect(await screen.findByText(/needs an internet connection/)).toBeTruthy();
    onLine.mockRestore();
  });

  it('hides the mic and keeps typing available in unsupported browsers', () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    render(<ChatInput onSend={vi.fn()} />);

    expect(screen.queryByLabelText('Start dictation')).toBeNull();
    expect(textbox()).toBeTruthy();
  });
});
