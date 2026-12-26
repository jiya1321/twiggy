import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export type VoiceLanguage = 'en-IN' | 'hi-IN';
export type TtsStatus = 'idle' | 'playing' | 'paused';

export interface SpeakOptions {
  lang?: 'en' | 'hinglish' | 'hi';
  /** True when triggered automatically by the Auto-read replies toggle. */
  isAuto?: boolean;
}

/**
 * Clean markdown formatting so spoken Genie replies sound natural.
 */
function normalizeTextForSpeech(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#]+/g, '')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Snap a character index backward to the start of the current word
 * so fallback resumption never starts speaking mid-word.
 */
function snapToWordBoundary(text: string, index: number): number {
  const clamped = Math.max(0, Math.min(index, text.length));
  if (clamped === 0 || clamped >= text.length) return clamped;
  if (/\s/.test(text[clamped - 1])) return clamped;
  const prevSpace = text.lastIndexOf(' ', clamped - 1);
  return prevSpace === -1 ? 0 : prevSpace + 1;
}

function pickPreferredVoice(targetLang: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  const lower = targetLang.toLowerCase();
  const prefix = lower.slice(0, 2);
  return (
    voices.find((v) => v.lang.toLowerCase() === lower) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ??
    null
  );
}

/**
 * Detect likely Devanagari Hindi text so Genie speaks Hindi replies with the right voice.
 */
function resolveTargetLang(
  text: string,
  preferred: VoiceLanguage,
  explicit?: 'en' | 'hinglish' | 'hi'
): string {
  if (explicit === 'hi' || explicit === 'hinglish') return 'hi-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  return preferred;
}

export function useVoice(options: {
  onTranscript: (text: string) => void;
}) {
  const [sttSupported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [ttsSupported] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
  );
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [ttsStatus, setTtsStatus] = useState<TtsStatus>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>('en-IN');
  const [autoSpeak, setAutoSpeakState] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onTranscriptRef = useRef(options.onTranscript);
  onTranscriptRef.current = options.onTranscript;

  // Monotonic sequence ID prevents stale onend/onerror/onboundary events from
  // clobbering a newly started utterance when switching messages quickly.
  const sessionSeqRef = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const resumeWatchdogRef = useRef<number | null>(null);

  // Playback metadata for reliable pause/resume + boundary fallback.
  const activeIdRef = useRef<string | null>(null);
  const activeTextRef = useRef<string>('');
  const activeLangRef = useRef<string>('en-IN');
  const charOffsetRef = useRef(0);
  const charIndexRef = useRef(0);
  const isAutoTriggeredRef = useRef(false);
  const pausedByUserRef = useRef(false);
  const voiceLangRef = useRef<VoiceLanguage>(voiceLang);
  voiceLangRef.current = voiceLang;

  const clearWatchdog = useCallback(() => {
    if (resumeWatchdogRef.current !== null) {
      window.clearTimeout(resumeWatchdogRef.current);
      resumeWatchdogRef.current = null;
    }
  }, []);

  const resetPlaybackRefs = useCallback(() => {
    activeIdRef.current = null;
    activeTextRef.current = '';
    charOffsetRef.current = 0;
    charIndexRef.current = 0;
    isAutoTriggeredRef.current = false;
    pausedByUserRef.current = false;
    utteranceRef.current = null;
  }, []);

  const stopSpeaking = useCallback(() => {
    sessionSeqRef.current += 1;
    clearWatchdog();
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore browser cancel errors
      }
    }
    resetPlaybackRefs();
    setSpeakingId(null);
    setTtsStatus('idle');
  }, [clearWatchdog, resetPlaybackRefs, ttsSupported]);

  const startUtteranceFromOffset = useCallback(
    (
      cleanText: string,
      id: string,
      targetLang: string,
      offset: number,
      isAuto: boolean
    ) => {
      if (!ttsSupported) return;

      clearWatchdog();
      const safeOffset = snapToWordBoundary(cleanText, offset);
      const remaining = cleanText.slice(safeOffset).trimStart();
      if (!remaining) {
        resetPlaybackRefs();
        setSpeakingId(null);
        setTtsStatus('idle');
        return;
      }

      const actualOffset = cleanText.length - remaining.length;
      const seq = ++sessionSeqRef.current;

      activeIdRef.current = id;
      activeTextRef.current = cleanText;
      activeLangRef.current = targetLang;
      charOffsetRef.current = actualOffset;
      charIndexRef.current = actualOffset;
      isAutoTriggeredRef.current = isAuto;
      pausedByUserRef.current = false;

      const utterance = new SpeechSynthesisUtterance(remaining);
      utterance.lang = targetLang;
      utterance.rate = 1;
      const preferredVoice = pickPreferredVoice(targetLang);
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      utterance.onstart = () => {
        if (seq !== sessionSeqRef.current) return;
        setSpeakingId(id);
        setTtsStatus('playing');
      };

      utterance.onboundary = (event: SpeechSynthesisEvent) => {
        if (seq !== sessionSeqRef.current) return;
        if (typeof event.charIndex === 'number' && event.charIndex >= 0) {
          charIndexRef.current = Math.min(
            cleanText.length,
            actualOffset + event.charIndex
          );
        }
      };

      utterance.onpause = () => {
        if (seq !== sessionSeqRef.current) return;
        setTtsStatus('paused');
      };

      utterance.onresume = () => {
        if (seq !== sessionSeqRef.current) return;
        clearWatchdog();
        pausedByUserRef.current = false;
        setTtsStatus('playing');
      };

      utterance.onend = () => {
        if (seq !== sessionSeqRef.current) return;
        clearWatchdog();
        resetPlaybackRefs();
        setSpeakingId(null);
        setTtsStatus('idle');
      };

      utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
        if (seq !== sessionSeqRef.current) return;
        clearWatchdog();
        // 'canceled' and 'interrupted' happen normally on Stop or switching messages.
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          setVoiceError('Could not play audio for this message. Please try again.');
        }
        resetPlaybackRefs();
        setSpeakingId(null);
        setTtsStatus('idle');
      };

      utteranceRef.current = utterance;
      setSpeakingId(id);
      setTtsStatus('playing');
      setVoiceError(null);

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        resetPlaybackRefs();
        setSpeakingId(null);
        setTtsStatus('idle');
        setVoiceError('Text-to-speech playback failed in this browser.');
      }
    },
    [clearWatchdog, resetPlaybackRefs, ttsSupported]
  );

  /**
   * Start reading a message aloud from the beginning.
   * Stops any previously playing/paused message cleanly to prevent overlapping speech.
   */
  const speak = useCallback(
    (text: string, id: string, opts?: SpeakOptions) => {
      if (!ttsSupported) {
        setVoiceError('Text-to-speech is not supported in this browser.');
        return;
      }

      const cleanText = normalizeTextForSpeech(text);
      if (!cleanText) return;

      // Invalidate any previous utterance and cancel before starting the new one.
      sessionSeqRef.current += 1;
      clearWatchdog();
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }

      const targetLang = resolveTargetLang(cleanText, voiceLangRef.current, opts?.lang);
      const isAuto = Boolean(opts?.isAuto);

      // Small microtask gap avoids a known Chromium bug where speak() called
      // synchronously right after cancel() is occasionally swallowed silently.
      const scheduledSeq = sessionSeqRef.current;
      window.setTimeout(() => {
        if (scheduledSeq !== sessionSeqRef.current) return;
        startUtteranceFromOffset(cleanText, id, targetLang, 0, isAuto);
      }, 20);
    },
    [clearWatchdog, startUtteranceFromOffset, ttsSupported]
  );

  /**
   * Pause playback at the current reading position.
   */
  const pauseSpeaking = useCallback(
    (id?: string) => {
      if (!ttsSupported) return;
      if (!activeIdRef.current) return;
      if (id && activeIdRef.current !== id) return;

      clearWatchdog();
      pausedByUserRef.current = true;
      setTtsStatus('paused');

      try {
        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          window.speechSynthesis.pause();
        }
      } catch {
        // Even if native pause fails, we keep charIndexRef so Resume can fall back.
      }
    },
    [clearWatchdog, ttsSupported]
  );

  /**
   * Resume playback from where it was paused.
   * Uses native speechSynthesis.resume(), with a boundary-based re-speak fallback
   * for browsers where resume() stalls or drops long utterances.
   */
  const resumeSpeaking = useCallback(
    (id?: string) => {
      if (!ttsSupported) return;
      const activeId = activeIdRef.current;
      const activeText = activeTextRef.current;
      if (!activeId || !activeText) return;
      if (id && activeId !== id) return;

      clearWatchdog();
      pausedByUserRef.current = false;

      const synth = window.speechSynthesis;
      const savedIndex = charIndexRef.current;
      const savedLang = activeLangRef.current;
      const savedIsAuto = isAutoTriggeredRef.current;

      if (synth.paused && synth.speaking) {
        setTtsStatus('playing');
        const seqAtResume = sessionSeqRef.current;
        try {
          synth.resume();
        } catch {
          startUtteranceFromOffset(activeText, activeId, savedLang, savedIndex, savedIsAuto);
          return;
        }

        // Watchdog: if the browser didn't actually unpause within 250ms, fall back
        // to cancelling and continuing from the last tracked word boundary.
        resumeWatchdogRef.current = window.setTimeout(() => {
          resumeWatchdogRef.current = null;
          if (seqAtResume !== sessionSeqRef.current || pausedByUserRef.current) return;
          if (!synth.speaking || synth.paused) {
            try {
              synth.cancel();
            } catch {
              // ignore
            }
            startUtteranceFromOffset(activeText, activeId, savedLang, savedIndex, savedIsAuto);
          }
        }, 250);
        return;
      }

      // Utterance was dropped or browser lacks native pause/resume — re-speak from saved boundary.
      try {
        synth.cancel();
      } catch {
        // ignore
      }
      startUtteranceFromOffset(activeText, activeId, savedLang, savedIndex, savedIsAuto);
    },
    [clearWatchdog, startUtteranceFromOffset, ttsSupported]
  );

  /**
   * Toggle Auto-read replies ON/OFF.
   * Turning OFF immediately stops any ongoing automatic speech, while leaving
   * manual Listen playback undisturbed.
   */
  const setAutoSpeak = useCallback(
    (enabled: boolean) => {
      setAutoSpeakState(enabled);
      if (!enabled && isAutoTriggeredRef.current && activeIdRef.current !== null) {
        stopSpeaking();
      }
    },
    [stopSpeaking]
  );

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    setVoiceError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'Voice input is not supported in this browser. Try Chrome or Edge, or type your message.'
      );
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = voiceLang;
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results[lastIdx]?.[0]?.transcript?.trim();
        if (transcript) {
          onTranscriptRef.current(transcript);
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError('Microphone access was denied. Enable mic permission or type your message.');
        } else if (event.error === 'no-speech') {
          setVoiceError('No speech detected. Please tap the mic and try again.');
        } else {
          setVoiceError(`Voice recognition error (${event.error}). You can type instead.`);
        }
        setListening(false);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError('Could not start microphone listening.');
    }
  }, [voiceLang]);

  // Preload voices cleanly for browsers that load them asynchronously.
  useEffect(() => {
    if (!ttsSupported) return;
    const synth = window.speechSynthesis;
    synth.getVoices();
    const handleVoicesChanged = () => {
      synth.getVoices();
    };
    synth.addEventListener?.('voiceschanged', handleVoicesChanged);
    return () => {
      synth.removeEventListener?.('voiceschanged', handleVoicesChanged);
    };
  }, [ttsSupported]);

  // Clean up speech and recognition on unmount or page unload.
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (ttsSupported) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      sessionSeqRef.current += 1;
      clearWatchdog();
      recognitionRef.current?.abort();
      if (ttsSupported) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [clearWatchdog, ttsSupported]);

  return {
    sttSupported,
    ttsSupported,
    listening,
    speakingId,
    ttsStatus,
    voiceError,
    voiceLang,
    autoSpeak,
    setVoiceLang,
    setAutoSpeak,
    clearVoiceError: () => setVoiceError(null),
    startListening,
    stopListening,
    speak,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
  };
}
