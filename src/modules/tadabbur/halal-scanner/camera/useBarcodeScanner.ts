/**
 * Taffarus Tadabbur — Live Camera Barcode Scanner Hook
 *
 * Platform-safe camera lifecycle:
 * - Zero hardware leaks (always stops every MediaStreamTrack on unmount/tab switch/pause).
 * - Native BarcodeDetector fast-path with lazy `await import('@zxing/browser')` fallback.
 * - Deterministic 1500ms per-barcode debounce guard.
 * - Safe rear-torch capability check & toggle.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export const BARCODE_COOLDOWN_MS = 1500;

export type CameraPermissionStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'unavailable';

export interface BarcodeCooldownTracker {
  lastCode: string | null;
  lastTimestampMs: number;
}

export function shouldAcceptBarcodeScan(
  tracker: BarcodeCooldownTracker,
  incomingCode: string,
  nowMs: number = Date.now(),
  cooldownMs: number = BARCODE_COOLDOWN_MS
): boolean {
  const clean = (incomingCode || '').trim();
  if (!clean) return false;
  if (tracker.lastCode === clean && nowMs - tracker.lastTimestampMs < cooldownMs) {
    return false;
  }
  tracker.lastCode = clean;
  tracker.lastTimestampMs = nowMs;
  return true;
}

export function stopAllMediaTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    const tracks = stream.getTracks();
    for (const track of tracks) {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped track errors
      }
    }
  } catch {
    // Ignore stream disposal errors
  }
}

export interface UseBarcodeScannerOptions {
  enabled: boolean;
  onBarcodeDetected: (barcode: string) => void;
}

export interface UseBarcodeScannerReturn {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  status: CameraPermissionStatus;
  errorMessage: string | null;
  torchSupported: boolean;
  torchOn: boolean;
  toggleTorch: () => Promise<void>;
  retryCamera: () => void;
  captureSnapshotBlob: () => Promise<Blob | null>;
}

interface NativeBarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

export function useBarcodeScanner({
  enabled,
  onBarcodeDetected,
}: UseBarcodeScannerOptions): UseBarcodeScannerReturn {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const zxingControlsRef = useRef<{ stop?: () => void } | null>(null);
  const cooldownRef = useRef<BarcodeCooldownTracker>({
    lastCode: null,
    lastTimestampMs: 0,
  });
  const onDetectRef = useRef(onBarcodeDetected);
  onDetectRef.current = onBarcodeDetected;

  const [status, setStatus] = useState<CameraPermissionStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const cleanupCamera = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (zxingControlsRef.current?.stop) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      zxingControlsRef.current = null;
    }
    stopAllMediaTracks(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // Ignore cleanup errors
      }
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => {
    if (!enabled) {
      cleanupCamera();
      setStatus('idle');
      return;
    }

    let cancelled = false;

    async function start() {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setStatus('unavailable');
          setErrorMessage('Camera unavailable on this device. Use manual barcode or paste ingredients.');
        }
        return;
      }

      setStatus('requesting');
      setErrorMessage(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stopAllMediaTracks(stream);
          return;
        }

        streamRef.current = stream;

        // Check torch capability safely
        const [videoTrack] = stream.getVideoTracks();
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
          };
          setTorchSupported(Boolean(caps?.torch));
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', 'true');
          await video.play().catch(() => {});
        }

        if (!cancelled) {
          setStatus('active');
        }

        const emitCode = (raw: string) => {
          const clean = raw.replace(/\s+/g, '').trim();
          if (shouldAcceptBarcodeScan(cooldownRef.current, clean)) {
            onDetectRef.current(clean);
          }
        };

        // Fast-path: Native browser BarcodeDetector API
        const BarcodeDetectorCtor = (
          globalThis as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => NativeBarcodeDetectorLike;
          }
        ).BarcodeDetector;

        if (BarcodeDetectorCtor && video) {
          const detector = new BarcodeDetectorCtor({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
          });

          const loop = async () => {
            if (cancelled || !videoRef.current) return;
            try {
              if (videoRef.current.readyState >= 2) {
                const hits = await detector.detect(videoRef.current);
                if (hits.length > 0 && hits[0]?.rawValue) {
                  emitCode(hits[0].rawValue);
                }
              }
            } catch {
              // Ignore single-frame detection hiccups
            }
            if (!cancelled && typeof requestAnimationFrame === 'function') {
              rafRef.current = requestAnimationFrame(() => {
                void loop();
              });
            }
          };

          void loop();
        } else if (video) {
          // Lazy fallback: @zxing/browser loaded ONLY when native BarcodeDetector is absent
          try {
            const zxing = await import('@zxing/browser');
            if (cancelled || !videoRef.current) return;
            const reader = new zxing.BrowserMultiFormatReader();
            const controls = await reader.decodeFromStream(
              stream,
              videoRef.current,
              (result) => {
                if (!cancelled && result) {
                  emitCode(result.getText());
                }
              }
            );
            if (cancelled) {
              controls?.stop?.();
            } else {
              zxingControlsRef.current = controls;
            }
          } catch {
            // Camera remains active for visual framing + manual/OCR capture
          }
        }
      } catch (err) {
        if (!cancelled) {
          const errName = err instanceof Error ? err.name : '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            setStatus('denied');
            setErrorMessage('Camera permission denied. Enter barcode or paste ingredients below.');
          } else {
            setStatus('unavailable');
            setErrorMessage('Could not access camera. Use manual barcode or OCR upload.');
          }
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      cleanupCamera();
    };
  }, [enabled, retryTick, cleanupCamera]);

  const toggleTorch = useCallback(async () => {
    const stream = streamRef.current;
    if (!stream) return;
    const [track] = stream.getVideoTracks();
    if (!track || typeof track.applyConstraints !== 'function') return;
    const nextState = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextState } as MediaTrackConstraintSet],
      });
      setTorchOn(nextState);
    } catch {
      setTorchSupported(false);
    }
  }, [torchOn]);

  const retryCamera = useCallback(() => {
    setRetryTick((t) => t + 1);
  }, []);

  const captureSnapshotBlob = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
    if (typeof document === 'undefined') return null;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.88);
    });
  }, []);

  return {
    videoRef,
    status,
    errorMessage,
    torchSupported,
    torchOn,
    toggleTorch,
    retryCamera,
    captureSnapshotBlob,
  };
}
