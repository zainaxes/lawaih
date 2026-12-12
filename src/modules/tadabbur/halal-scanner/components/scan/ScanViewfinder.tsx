/**
 * Taffarus Tadabbur — Live Camera Barcode Viewfinder
 *
 * Zero-CLS framing with corner reticles, flashlight toggle, manual keypad trigger,
 * OCR fallback button, and offline history trigger.
 */

import React from 'react';
import {
  CameraOff,
  Clock,
  FileText,
  Flashlight,
  FlashlightOff,
  Keyboard,
  RefreshCw,
} from 'lucide-react';
import { useBarcodeScanner } from '../../camera/useBarcodeScanner';
import type { ScannerLang } from '../../types/scanner.types';

export interface ScanViewfinderProps {
  active: boolean;
  isLookingUp: boolean;
  historyCount: number;
  lang?: ScannerLang;
  onBarcodeDetected: (barcode: string) => void;
  onOpenManualBarcode: () => void;
  onOpenManualIngredients: () => void;
  onOpenHistory: () => void;
}

export const ScanViewfinder: React.FC<ScanViewfinderProps> = ({
  active,
  isLookingUp,
  historyCount,
  lang = 'en',
  onBarcodeDetected,
  onOpenManualBarcode,
  onOpenManualIngredients,
  onOpenHistory,
}) => {
  const {
    videoRef,
    status,
    errorMessage,
    torchSupported,
    torchOn,
    toggleTorch,
    retryCamera,
  } = useBarcodeScanner({
    enabled: active && !isLookingUp,
    onBarcodeDetected,
  });

  const isUrdu = lang === 'ur';

  return (
    <div className="hs-scan-stage" data-testid="scan-viewfinder">
      <div className="hs-viewfinder-frame">
        <video
          ref={videoRef}
          className="hs-video-el"
          muted
          playsInline
          autoPlay
          aria-label="Live Barcode Camera Feed"
        />

        {status === 'active' && (
          <div className="hs-reticle-overlay" aria-hidden="true">
            <div className="hs-reticle-box">
              <span className="hs-corner hs-tl" />
              <span className="hs-corner hs-tr" />
              <span className="hs-corner hs-bl" />
              <span className="hs-corner hs-br" />
              <div className="hs-scan-line" />
            </div>
          </div>
        )}

        {(status === 'denied' || status === 'unavailable') && (
          <div className="hs-camera-fallback">
            <CameraOff size={28} aria-hidden="true" />
            <p className="hs-fallback-copy" dir={isUrdu ? 'rtl' : 'ltr'}>
              {errorMessage ||
                (isUrdu
                  ? 'کیمرہ دستیاب نہیں — نیچے بارکوڈ یا اجزاء درج کریں۔'
                  : 'Camera unavailable — enter a barcode or paste ingredients below.')}
            </p>
            <button
              type="button"
              className="hs-btn-outline hs-tap-target"
              onClick={retryCamera}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{isUrdu ? 'دوبارہ کوشش کریں' : 'Retry Camera'}</span>
            </button>
          </div>
        )}

        {isLookingUp && (
          <div className="hs-lookup-pill" role="status" aria-live="polite">
            {isUrdu ? 'جانچ جاری ہے…' : 'Checking product…'}
          </div>
        )}

        {/* Top-right floating camera controls */}
        <div className="hs-vf-top-actions">
          {torchSupported && (
            <button
              type="button"
              className={`hs-fab-btn hs-tap-target ${torchOn ? 'is-on' : ''}`}
              onClick={() => void toggleTorch()}
              aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
            >
              {torchOn ? <Flashlight size={18} /> : <FlashlightOff size={18} />}
            </button>
          )}
          <button
            type="button"
            className="hs-fab-btn hs-tap-target"
            onClick={onOpenHistory}
            aria-label="Recent scan history"
          >
            <Clock size={18} aria-hidden="true" />
            {historyCount > 0 && <span className="hs-fab-count">{historyCount}</span>}
          </button>
        </div>
      </div>

      {/* Bottom quick action dock */}
      <div className="hs-action-dock">
        <button
          type="button"
          className="hs-dock-btn hs-tap-target"
          onClick={onOpenManualBarcode}
        >
          <Keyboard size={17} aria-hidden="true" />
          <span>{isUrdu ? 'بارکوڈ درج کریں' : 'Enter Barcode'}</span>
        </button>

        <button
          type="button"
          className="hs-dock-btn hs-tap-target"
          onClick={onOpenManualIngredients}
        >
          <FileText size={17} aria-hidden="true" />
          <span>{isUrdu ? 'اجزاء / OCR اسکین' : 'Scan Label / Paste'}</span>
        </button>
      </div>
    </div>
  );
};
