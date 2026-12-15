import { useState, useRef, useEffect, useCallback } from 'react';

export type VoiceLanguage = 'bn-BD' | 'en-US';

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionResultList {
  length: number;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function useVoiceRecognition(params: {
  onFinalTranscript: (text: string) => void;
  onError: (message: string) => void;
}) {
  const { onFinalTranscript, onError } = params;

  const [isSupported] = useState<boolean>(() => Boolean(getSpeechConstructor()));
  const [isListening, setIsListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>('bn-BD');
  const [interimTranscript, setInterimTranscript] = useState('');

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const keepListeningRef = useRef(false);
  const sessionIdRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<string>('');

  const clearRestartTimer = () => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const stopListening = useCallback(() => {
    keepListeningRef.current = false;
    sessionIdRef.current += 1;
    clearRestartTimer();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onstart = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore stop/abort errors
      }
      recognitionRef.current = null;
    }

    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const startSession = useCallback(
    (langCode: VoiceLanguage) => {
      const RecognitionCtor = getSpeechConstructor();
      if (!RecognitionCtor) {
        onError('আপনার ব্রাউজারে Voice-to-Text সাপোর্ট নেই। অনুগ্রহ করে Chrome বা Edge ব্যবহার করুন।');
        return;
      }

      clearRestartTimer();
      sessionIdRef.current += 1;
      const currentSessionId = sessionIdRef.current;

      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.abort();
        } catch {
          // Ignore previous session cleanup error
        }
      }

      const recognition = new RecognitionCtor();
      recognition.lang = langCode;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (sessionIdRef.current !== currentSessionId) return;
        setIsListening(true);
        setInterimTranscript('');
      };

      recognition.onresult = (event: SpeechRecognitionEvent) => {
        if (sessionIdRef.current !== currentSessionId) return;
        let finalChunk = '';
        let interimChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i]?.[0]?.transcript || '';
          if (event.results[i]?.isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }

        const cleanedFinal = finalChunk.trim();
        if (cleanedFinal && cleanedFinal !== lastCommittedRef.current) {
          lastCommittedRef.current = cleanedFinal;
          onFinalTranscript(cleanedFinal);
          setInterimTranscript('');
        } else {
          setInterimTranscript(interimChunk);
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
        if (sessionIdRef.current !== currentSessionId) return;
        if (event.error === 'no-speech' || event.error === 'aborted') return;

        onError(`ভয়েস ইনপুট ত্রুটি (${event.error}): মাইক্রোফোন পারমিশন পরীক্ষা করুন।`);
        stopListening();
      };

      recognition.onend = () => {
        if (sessionIdRef.current !== currentSessionId) return;
        setInterimTranscript('');

        if (keepListeningRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            if (keepListeningRef.current && sessionIdRef.current === currentSessionId) {
              startSession(langCode);
            }
          }, 150);
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        setIsListening(false);
      }
    },
    [onError, onFinalTranscript, stopListening]
  );

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
      return;
    }
    lastCommittedRef.current = '';
    keepListeningRef.current = true;
    startSession(voiceLang);
  }, [isListening, startSession, stopListening, voiceLang]);

  const toggleLanguage = useCallback(() => {
    const nextLang: VoiceLanguage = voiceLang === 'bn-BD' ? 'en-US' : 'bn-BD';
    setVoiceLang(nextLang);
    lastCommittedRef.current = '';
    if (isListening) {
      keepListeningRef.current = true;
      startSession(nextLang);
    }
  }, [isListening, startSession, voiceLang]);

  useEffect(() => {
    return () => stopListening();
  }, [stopListening]);

  return {
    isSupported,
    isListening,
    voiceLang,
    interimTranscript,
    toggleListening,
    toggleLanguage,
    stopListening,
  };
}
