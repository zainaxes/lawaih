import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

export interface VoiceSearchState {
  listening: boolean;
  processing: boolean;
  error: string | null;
  level: number;
  startVoiceSearch: () => Promise<void>;
  stopVoiceSearch: () => void;
}

/**
 * Unified $0 Multilingual Voice Search Hook (Urdu, Arabic, English, Islamic terms).
 * - Uses native Android SpeechRecognizer when bridged, or MediaRecorder + 1.8s silence auto-stop
 *   sending <= 12s audio to `POST /api/search/voice` (Groq whisper-large-v3-turbo + Workers AI fallback).
 */
export function useVoiceSearch(
  onTranscript: (transcript: string, language?: string) => void
): VoiceSearchState {
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number>(0);

  const cleanupMedia = useCallback(() => {
    if (maxTimerRef.current) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    setLevel(0);
  }, []);

  const stopVoiceSearch = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        cleanupMedia();
      }
    } else {
      cleanupMedia();
    }
    setListening(false);
  }, [cleanupMedia]);

  const startVoiceSearch = useCallback(async () => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    setError(null);

    // 1. Native Android SpeechRecognizer bridge if available (instant partial feedback)
    const capPlugins = (window as unknown as {
      Capacitor?: { Plugins?: { LawaihVoice?: { startListening?: () => Promise<{ transcript?: string }> } } };
    }).Capacitor?.Plugins;
    if (capPlugins?.LawaihVoice?.startListening) {
      try {
        setListening(true);
        const res = await capPlugins.LawaihVoice.startListening();
        setListening(false);
        if (res?.transcript?.trim()) {
          onTranscript(res.transcript.trim());
          return;
        }
      } catch {
        setListening(false);
        // Fall back to MediaRecorder -> POST /api/search/voice
      }
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType: mimeCandidate });
      recorderRef.current = recorder;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const recordedMime = recorder.mimeType || mimeCandidate;
        cleanupMedia();
        setListening(false);
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: recordedMime });
        if (blob.size < 400) return;

        setProcessing(true);
        try {
          const form = new FormData();
          form.append('file', blob, recordedMime.includes('mp4') ? 'voice.m4a' : 'voice.webm');
          const res = await fetch('/api/search/voice', {
            method: 'POST',
            body: form,
          });
          const json = await res.json();
          if (res.ok && json?.ok && json?.transcript) {
            onTranscript(String(json.transcript).trim(), json.language);
          } else {
            setError(json?.error || 'Could not recognize voice query.');
          }
        } catch {
          setError('Voice search request failed.');
        } finally {
          setProcessing(false);
        }
      };

      // Silence auto-stop (1.8s) + live level meter
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          let lastSpeechAt = performance.now();
          let hadSpeech = false;

          const monitor = () => {
            if (!recorderRef.current || recorderRef.current.state !== 'recording') {
              ctx.close().catch(() => {});
              return;
            }
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i += 1) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            setLevel(Math.min(1, rms * 6));
            const now = performance.now();
            if (rms > 0.022) {
              hadSpeech = true;
              lastSpeechAt = now;
            } else if (hadSpeech && now - lastSpeechAt > 1800) {
              stopVoiceSearch();
              ctx.close().catch(() => {});
              return;
            }
            rafRef.current = window.requestAnimationFrame(monitor);
          };
          rafRef.current = window.requestAnimationFrame(monitor);
        } catch {
          // ignore level meter errors
        }
      }

      recorder.start(250);
      setListening(true);
      maxTimerRef.current = window.setTimeout(() => stopVoiceSearch(), 12000);
    } catch {
      cleanupMedia();
      setListening(false);
      setError('Microphone permission denied.');
    }
  }, [cleanupMedia, onTranscript, stopVoiceSearch]);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  return {
    listening,
    processing,
    error,
    level,
    startVoiceSearch,
    stopVoiceSearch,
  };
}
