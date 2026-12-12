/**
 * Taffarus Tadabbur — Lazy On-Demand Ingredient Label OCR Hook
 *
 * CRITICAL BUNDLE HYGIENE:
 * `tesseract.js` is NEVER imported on module boot — only dynamically imported
 * when the user explicitly taps "Scan Ingredients with Camera / Photo".
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export interface OcrState {
  isRunning: boolean;
  progressPercent: number;
  errorMessage: string | null;
}

export interface UseIngredientOcrReturn extends OcrState {
  runOcrOnImage: (image: Blob | File | string) => Promise<string | null>;
  cancelOcr: () => void;
}

export function useIngredientOcr(): UseIngredientOcrReturn {
  const [isRunning, setIsRunning] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortedRef = useRef(false);
  const workerRef = useRef<{ terminate?: () => Promise<unknown> } | null>(null);

  const terminateWorker = useCallback(async () => {
    const w = workerRef.current;
    workerRef.current = null;
    if (w?.terminate) {
      try {
        await w.terminate();
      } catch {
        // Ignore termination cleanup errors
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      abortedRef.current = true;
      void terminateWorker();
    };
  }, [terminateWorker]);

  const cancelOcr = useCallback(() => {
    abortedRef.current = true;
    setIsRunning(false);
    setProgressPercent(0);
    void terminateWorker();
  }, [terminateWorker]);

  const runOcrOnImage = useCallback(
    async (image: Blob | File | string): Promise<string | null> => {
      abortedRef.current = false;
      setIsRunning(true);
      setProgressPercent(5);
      setErrorMessage(null);

      try {
        const tesseract = await import('tesseract.js');
        if (abortedRef.current) return null;

        const worker = await tesseract.createWorker('eng', 1, {
          logger: (m: { status?: string; progress?: number }) => {
            if (abortedRef.current) return;
            if (typeof m.progress === 'number') {
              setProgressPercent(Math.min(99, Math.max(10, Math.round(m.progress * 100))));
            }
          },
        });
        workerRef.current = worker;

        if (abortedRef.current) {
          await terminateWorker();
          return null;
        }

        const result = await worker.recognize(image);
        await terminateWorker();

        if (abortedRef.current) return null;

        const extracted = (result?.data?.text || '')
          .replace(/\r?\n+/g, ', ')
          .replace(/\s{2,}/g, ' ')
          .trim();

        setProgressPercent(100);
        setIsRunning(false);

        if (!extracted) {
          setErrorMessage('No readable text found. Try closer lighting or paste ingredients.');
          return null;
        }

        return extracted;
      } catch {
        await terminateWorker();
        if (!abortedRef.current) {
          setIsRunning(false);
          setProgressPercent(0);
          setErrorMessage('OCR could not read the label. Please paste ingredients manually.');
        }
        return null;
      }
    },
    [terminateWorker]
  );

  return {
    isRunning,
    progressPercent,
    errorMessage,
    runOcrOnImage,
    cancelOcr,
  };
}
